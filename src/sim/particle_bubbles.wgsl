// Kettle's small bubbles: too small for the grid to hold as gas (the phase field's boundary alone
// is 4 cells wide), so each is a point with a radius, moved through the liquid's flow. The
// point-bubble (Euler-Lagrange) method. particle_bubbles.js dispatches this once a step, before
// the phase field's three passes (phase_field.wgsl).
//
// A step, for each slot at once, reading last step's bubbles and writing this step's:
// - a dead slot may make a new bubble at its site (born);
// - bubbles that touch merge into the larger (absorber);
// - a bubble is pushed up by its buoyancy and held back by the liquid's drag, and moves;
// - a bubble whose centre is no longer in liquid has burst, and is gone;
// - it leaves its volume in the cells round it (deposit), which makes the liquid there lighter:
//   the flow pass reads that as a force and clears it.
//
// Positions are in cells, a cell's centre at its whole-number coordinates.

struct Params {
  nx: u32,
  ny: u32,
  nz: u32,
  slots: u32,
  // Each site owns this many slots in a row: site s has slots s * slots_per_site onwards.
  slots_per_site: u32,
  // The chance a step that a site with room releases a bubble.
  rate: f32,
  // The smallest and largest diameter a bubble is born with, in cells.
  smallest: f32,
  largest: f32,
  // The fluid's space: where the walls' surfaces are.
  low: vec3f,
  // The liquid's kinematic viscosity.
  viscosity: f32,
  high: vec3f,
  // The share of the liquid's weight a bubble's buoyancy is: 1 - rho_gas / rho_liquid.
  density_share: f32,
  // Gravity's acceleration, as the grid has it.
  gravity: vec3f,
  // How many times stronger than the grid's gravity the bubbles' buoyancy is, on the bubbles
  // and on the liquid alike. Not physical: see docs/features/particle-bubbles.md.
  boost: f32,
}

struct Bubble {
  position: vec3f,
  // Zero: the slot is empty.
  radius: f32,
  velocity: vec3f,
  // The slot's own random number, new each step.
  seed: u32,
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> bubbles_in: array<Bubble>;
@group(0) @binding(2) var<storage, read_write> bubbles_out: array<Bubble>;
// The grid's velocity and phase field as of the last step, vec4f(u, phi) a cell; zeros in solid
// cells.
@group(0) @binding(3) var<storage, read> flow: array<vec4f>;
// The bubbles' volume in each cell, times boost, in units of 1 / LIFT_SCALE: whole numbers, so
// that bubbles adding to one cell at once (atomically) lose nothing.
@group(0) @binding(4) var<storage, read_write> lift: array<atomic<i32>>;
// Where each site is: xyz, on the floor.
@group(0) @binding(5) var<storage, read> sites: array<vec4f>;

const LIFT_SCALE: f32 = 65536.0;
// How far a site's last bubble must have gone before the next is made, in cells beyond touching.
const CLEARANCE: f32 = 1.0;
// A bubble's volume is spread over cells within this many of its centre: its radius, but at
// least 1 (a point between cells is shared among its neighbours) and at most 4.
const WIDEST_REACH: f32 = 4.0;

// A random number from another (PCG: Jarzynski & Olano, "Hash Functions for GPU Rendering",
// JCGT 2020).
fn pcg(v: u32) -> u32 {
  let state = v * 747796405u + 2891336453u;
  let word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
  return (word >> 22u) ^ word;
}

// From 0 up to, not including, 1.
fn unit(v: u32) -> f32 {
  return f32(v >> 8u) / 16777216.0;
}

fn touching(a: Bubble, b: Bubble) -> bool {
  return a.radius > 0.0 && b.radius > 0.0 &&
    distance(a.position, b.position) < a.radius + b.radius;
}

// Of two bubbles the larger absorbs the smaller; of two the same size, the one in the lower slot.
fn outranks(a: Bubble, ia: u32, b: Bubble, ib: u32) -> bool {
  return a.radius > b.radius || (a.radius == b.radius && ia < ib);
}

// The slot of the bubble that would absorb bubble i: the highest-ranking one it touches that
// outranks it. None: -1.
fn absorber(i: u32) -> i32 {
  let me = bubbles_in[i];
  var best = i;
  var best_bubble = me;
  for (var j = 0u; j < params.slots; j++) {
    let other = bubbles_in[j];
    if (j != i && touching(me, other) && outranks(other, j, best_bubble, best)) {
      best = j;
      best_bubble = other;
    }
  }
  return select(i32(best), -1, best == i);
}

fn cell_index(c: vec3i) -> u32 {
  let dims = vec3i(i32(params.nx), i32(params.ny), i32(params.nz));
  let q = clamp(c, vec3i(0), dims - vec3i(1));
  return u32(q.x + dims.x * (q.y + dims.y * q.z));
}

// The liquid's velocity at a point, between the eight cells round it. Solid cells hold zero, so
// it falls away towards a wall.
fn velocity_at(p: vec3f) -> vec3f {
  let base = vec3i(floor(p));
  let f = p - floor(p);
  var u = vec3f(0.0);
  for (var k = 0; k < 8; k++) {
    let off = vec3i(k & 1, (k >> 1) & 1, k >> 2);
    let w = mix(vec3f(1.0) - f, f, vec3f(off));
    u += w.x * w.y * w.z * flow[cell_index(base + off)].xyz;
  }
  return u;
}

// What a dead slot becomes: a new bubble at its site, or itself. A site makes a bubble in its
// lowest empty slot, when chance has it and its last bubble has cleared. Without heat (a later
// step) nothing can say when a site should fire: chance at a set rate stands in for it.
fn born(i: u32, slot: Bubble) -> Bubble {
  let site = i / params.slots_per_site;
  for (var k = site * params.slots_per_site; k < i; k++) {
    if (bubbles_in[k].radius == 0.0) {
      return slot;
    }
  }
  if (unit(slot.seed) >= params.rate) {
    return slot;
  }
  let size = pcg(slot.seed ^ 0x9e3779b9u);
  let across = pcg(size);
  let along = pcg(across);
  let radius = 0.5 * mix(params.smallest, params.largest, unit(size));
  // A site is a spot a cell across, not a point: bubbles in a row would hide each other.
  let position = sites[site].xyz + vec3f(unit(across) - 0.5, unit(along) - 0.5, radius);
  for (var j = 0u; j < params.slots; j++) {
    let other = bubbles_in[j];
    if (
      other.radius > 0.0 &&
      distance(other.position, position) < other.radius + radius + CLEARANCE
    ) {
      return slot;
    }
  }
  return Bubble(position, radius, vec3f(0.0), slot.seed);
}

// Leave a bubble's volume in the cells round it, shared out by distance (a tent as wide as the
// bubble along each axis), so that the shares add up to the volume whatever the position.
fn deposit(b: Bubble) {
  let reach = clamp(b.radius, 1.0, WIDEST_REACH);
  let span = i32(ceil(reach));
  let centre = vec3i(round(b.position));
  var weights: array<vec3f, 9>;
  var sum = vec3f(0.0);
  for (var k = 0; k <= 2 * span; k++) {
    let away = abs(vec3f(centre + vec3i(k - span)) - b.position);
    weights[k] = max(vec3f(0.0), vec3f(1.0) - away / reach);
    sum += weights[k];
  }
  let volume = 4.1887902 * b.radius * b.radius * b.radius;
  let amount = volume * params.boost * LIFT_SCALE / (sum.x * sum.y * sum.z);
  let dims = vec3i(i32(params.nx), i32(params.ny), i32(params.nz));
  for (var kz = 0; kz <= 2 * span; kz++) {
    for (var ky = 0; ky <= 2 * span; ky++) {
      for (var kx = 0; kx <= 2 * span; kx++) {
        let c = centre + vec3i(kx, ky, kz) - vec3i(span);
        let share = i32(round(amount * weights[kx].x * weights[ky].y * weights[kz].z));
        if (share != 0 && all(c >= vec3i(0)) && all(c < dims)) {
          atomicAdd(&lift[cell_index(c)], share);
        }
      }
    }
  }
}

@compute @workgroup_size(64)
fn move_bubbles(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= params.slots) {
    return;
  }
  var me = bubbles_in[i];
  me.seed = pcg(me.seed);
  if (me.radius == 0.0) {
    bubbles_out[i] = born(i, me);
    return;
  }

  // Merging. Every slot works this out at once from last step's bubbles, so the rule must give
  // one answer from both sides: a bubble is absorbed only by a bubble that is not itself being
  // absorbed this step, and no volume is lost down a chain of three.
  let into = absorber(i);
  if (into >= 0) {
    if (absorber(u32(into)) < 0) {
      bubbles_out[i] = Bubble(vec3f(0.0), 0.0, vec3f(0.0), me.seed);
      return;
    }
  } else {
    let own = me;
    var volume = own.radius * own.radius * own.radius;
    var centre = volume * own.position;
    var motion = volume * own.velocity;
    for (var j = 0u; j < params.slots; j++) {
      let other = bubbles_in[j];
      if (j != i && touching(own, other) && absorber(j) == i32(i)) {
        let v = other.radius * other.radius * other.radius;
        volume += v;
        centre += v * other.position;
        motion += v * other.velocity;
      }
    }
    me.radius = pow(volume, 1.0 / 3.0);
    me.position = centre / volume;
    me.velocity = motion / volume;
  }

  // Motion. A bubble weighs almost nothing: what it has to move is the liquid round it, half its
  // own volume of it (the added mass of a sphere). Buoyancy pushes that, and drag pulls it
  // towards the liquid's own velocity: Stokes's drag on a rigid sphere with Schiller & Naumann's
  // correction for speed, 1 + 0.15 Re^0.687 (Clift, Grace & Weber 1978, Table 5.2), as small
  // bubbles in water that is not perfectly clean behave. Together they give the time the
  // bubble takes to take up the liquid's velocity, r² / (9 nu f); the step is taken implicitly
  // in the drag, since that time can be shorter than a step.
  let u = velocity_at(me.position);
  let reynolds = 2.0 * me.radius * length(me.velocity - u) / params.viscosity;
  let correction = 1.0 + 0.15 * pow(max(reynolds, 1e-9), 0.687);
  let steps = me.radius * me.radius / (9.0 * params.viscosity * correction);
  let push = -2.0 * params.boost * params.density_share * params.gravity;
  me.velocity = (me.velocity + push + u / steps) / (1.0 + 1.0 / steps);
  me.position += me.velocity;

  // Walls stop it.
  let low = params.low + vec3f(me.radius);
  let high = params.high - vec3f(me.radius);
  let held = clamp(me.position, low, high);
  me.velocity = select(vec3f(0.0), me.velocity, held == me.position);
  me.position = held;

  // Out of the liquid, at the pool's surface or into a bubble the grid holds: it has burst.
  if (flow[cell_index(vec3i(round(me.position)))].w < 0.5) {
    bubbles_out[i] = Bubble(vec3f(0.0), 0.0, vec3f(0.0), me.seed);
    return;
  }
  bubbles_out[i] = me;
  deposit(me);
}
