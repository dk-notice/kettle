// Kettle's small bubbles: too small for the grid to hold as gas (the phase field's boundary alone
// is 4 cells wide), so each is a point with a radius, moved through the liquid's flow. The
// point-bubble (Euler-Lagrange) method. particle_bubbles.js dispatches its two passes once a step, before
// the phase field's three passes (phase_field.wgsl).
//
// A step, for each slot at once, reading last step's bubbles and writing this step's:
// - a dead slot makes a new bubble at its site when the liquid there is hot enough (born);
// - bubbles that touch merge into the larger (absorber);
// - a bubble grows in liquid hotter than boiling and shrinks in colder (grow), taking its
//   latent heat from the cells round it: the heat pass (liquid_heat.wgsl) reads that and clears it;
// - a bubble is pushed up by its buoyancy and held back by the liquid's drag, and moves;
// - a bubble whose centre is no longer in liquid has burst, and is gone, leaving its slot marked
//   for one step (a negative radius);
// - it leaves its volume in the cells round it (lift_liquid), which makes the liquid there lighter:
//   the flow pass reads that as a force and clears it. A bubble that has just burst pushes the
//   liquid round it down instead, once, which sets the surface rippling.
//
// Positions are in cells, a cell's centre at its whole-number coordinates.

struct Params {
  nx: u32,
  ny: u32,
  nz: u32,
  slots: u32,
  // Each site owns this many slots in a row: site s has slots s * slots_per_site onwards.
  slots_per_site: u32,
  // The liquid's thermal diffusivity.
  diffusivity: f32,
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
  // How far a cell of liquid cools, in degrees, to give one cell of vapor.
  latent_heat: f32,
  // How many steps of its unboosted lift (its buoyancy at the grid's gravity) a bursting bubble
  // gives the liquid round it, downward, in one step, whatever boost is. Not physical: see
  // docs/features/particle-bubbles.md.
  ripple: f32,
}

struct Bubble {
  position: vec3f,
  // Zero: the slot is empty. Negative: empty, its bubble burst last step at this radius.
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
// Where each site is: xyz, on the floor; and w, how hot the liquid on it must be for a bubble to
// form, in degrees above boiling.
@group(0) @binding(5) var<storage, read> sites: array<vec4f>;
// The liquid's temperature as of the last step, in degrees above boiling.
@group(0) @binding(6) var<storage, read> temperature: array<f32>;
// The heat bubbles take from each cell, in units of 1 / HEAT_SCALE of a degree in one cell:
// whole numbers, added atomically, as the lift is.
@group(0) @binding(7) var<storage, read_write> taken: array<atomic<i32>>;

const LIFT_SCALE: f32 = 65536.0;
const HEAT_SCALE: f32 = 16777216.0;
// A sphere's volume over its radius cubed, 4 pi / 3.
const SPHERE: f32 = 4.1887902;
// A bubble that has shrunk to this radius is gone, and gives back the heat it still holds.
const VANISHED: f32 = 0.25;
// How far a site's last bubble must have gone before the next is made, in cells beyond touching.
const CLEARANCE: f32 = 1.0;
// A bubble's lift is spread over cells within this many of its centre: twice its radius, but at
// least 1 (a point between cells is shared among its neighbours) and at most 8. Spread over its
// radius alone, its middle cells would be made lighter by four times their own weight, times
// boost, and a large bubble shot jets through the pool.
const LIFT_REACH: f32 = 8.0;
// The layers of cells, bottom to top, a lift can span: 2 LIFT_REACH + 1.
const LIFT_LAYERS: u32 = 17u;
// The heat comes from nearer: within its radius, at least 1 and at most 3.
const HEAT_REACH: f32 = 3.0;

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
// lowest empty slot, when the liquid on it is hot enough and its last bubble has cleared. Real
// sites differ too: each is a pit in the metal, and a smaller one needs hotter liquid.
fn born(i: u32, slot: Bubble) -> Bubble {
  let site = i / params.slots_per_site;
  for (var k = site * params.slots_per_site; k < i; k++) {
    if (bubbles_in[k].radius <= 0.0) {
      return slot;
    }
  }
  let spot = cell_index(vec3i(round(sites[site].xyz + vec3f(0.0, 0.0, 0.5))));
  if (flow[spot].w < 0.5 || temperature[spot] < sites[site].w) {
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

// How a bubble is shared among the cells round it: by distance, a tent `reach` cells wide either
// way along each axis. A cell's weight is the product of its three.
struct Spread {
  centre: vec3i,
  span: i32,
  weights: array<vec3f, LIFT_LAYERS>,
  // Each axis's weights added up.
  sum: vec3f,
}

fn spread_of(b: Bubble, reach: f32) -> Spread {
  var s: Spread;
  s.span = i32(ceil(reach));
  s.centre = vec3i(round(b.position));
  for (var k = 0; k <= 2 * s.span; k++) {
    let at = vec3f(s.centre + vec3i(k - s.span));
    let weight = max(vec3f(0.0), vec3f(1.0) - abs(at - b.position) / reach);
    // Nothing for the walls' cells: what they were given would be lost.
    s.weights[k] = select(vec3f(0.0), weight, (at > params.low) & (at < params.high));
    s.sum += s.weights[k];
  }
  return s;
}

fn heat_spread(b: Bubble) -> Spread {
  return spread_of(b, clamp(b.radius, 1.0, HEAT_REACH));
}

fn in_box(c: vec3i) -> bool {
  return all(c >= vec3i(0)) && all(c < vec3i(i32(params.nx), i32(params.ny), i32(params.nz)));
}

// The liquid round a bubble: the weights of the cells that are liquid added up (solid cells hold
// a phase field of 0), and their temperature, averaged by weight.
struct Surroundings {
  weight: f32,
  temperature: f32,
}

fn surroundings(s: ptr<function, Spread>) -> Surroundings {
  var weight = 0.0;
  var heat = 0.0;
  for (var kz = 0; kz <= 2 * (*s).span; kz++) {
    for (var ky = 0; ky <= 2 * (*s).span; ky++) {
      for (var kx = 0; kx <= 2 * (*s).span; kx++) {
        let c = (*s).centre + vec3i(kx, ky, kz) - vec3i((*s).span);
        let n = cell_index(c);
        if (in_box(c) && flow[n].w >= 0.5) {
          let w = (*s).weights[kx].x * (*s).weights[ky].y * (*s).weights[kz].z;
          weight += w;
          heat += w * temperature[n];
        }
      }
    }
  }
  return Surroundings(weight, select(0.0, heat / weight, weight > 0.0));
}

// Take heat from the liquid round a bubble (give it back, if negative), shared by weight. Returns
// what was taken, in whole units, so that a bubble grows by exactly what the liquid lost.
fn take(s: ptr<function, Spread>, weight: f32, heat: f32) -> f32 {
  if (weight <= 0.0) {
    return 0.0;
  }
  let amount = heat * HEAT_SCALE / weight;
  var total = 0;
  for (var kz = 0; kz <= 2 * (*s).span; kz++) {
    for (var ky = 0; ky <= 2 * (*s).span; ky++) {
      for (var kx = 0; kx <= 2 * (*s).span; kx++) {
        let c = (*s).centre + vec3i(kx, ky, kz) - vec3i((*s).span);
        let n = cell_index(c);
        if (in_box(c) && flow[n].w >= 0.5) {
          let w = (*s).weights[kx].x * (*s).weights[ky].y * (*s).weights[kz].z;
          let share = i32(round(amount * w));
          atomicAdd(&taken[n], share);
          total += share;
        }
      }
    }
  }
  return f32(total) / HEAT_SCALE;
}

// A bubble's radius a step on. Its inside is at boiling, so heat flows in from hotter liquid and
// turns liquid into vapor at its surface, and flows out into colder liquid and condenses it.
// The flow of heat is a sphere's in a stream, 2 pi r alpha Nu (T - T_boiling), with Ranz and
// Marshall's Nu = 2 + 0.6 Re^1/2 Pr^1/3 (Chem. Eng. Prog. 48, 141 (1952)). Zero: it has vanished.
fn grow(b: Bubble, reynolds: f32) -> f32 {
  var s = heat_spread(b);
  let near = surroundings(&s);
  let prandtl = params.viscosity / params.diffusivity;
  let nusselt = 2.0 + 0.6 * sqrt(reynolds) * pow(prandtl, 1.0 / 3.0);
  let heat = 6.2831853 * b.radius * params.diffusivity * nusselt * near.temperature;
  let volume = SPHERE * b.radius * b.radius * b.radius;
  if (volume + heat / params.latent_heat <= SPHERE * VANISHED * VANISHED * VANISHED) {
    take(&s, near.weight, -volume * params.latent_heat);
    return 0.0;
  }
  let gained = take(&s, near.weight, heat) / params.latent_heat;
  // At boiling nothing changes: the radius is not worked out again, which would let it drift.
  return select(pow((volume + gained) / SPHERE, 1.0 / 3.0), b.radius, gained == 0.0);
}

@compute @workgroup_size(64)
fn move_bubbles(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= params.slots) {
    return;
  }
  var me = bubbles_in[i];
  me.seed = pcg(me.seed);
  if (me.radius <= 0.0) {
    // A burst's mark lasts one step.
    me.radius = 0.0;
    let made = born(i, me);
    if (made.radius > 0.0) {
      var s = heat_spread(made);
      let volume = SPHERE * made.radius * made.radius * made.radius;
      take(&s, surroundings(&s).weight, volume * params.latent_heat);
    }
    bubbles_out[i] = made;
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
  me.radius = grow(me, reynolds);
  if (me.radius == 0.0) {
    bubbles_out[i] = Bubble(vec3f(0.0), 0.0, vec3f(0.0), me.seed);
    return;
  }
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

  // Out of the liquid, at the pool's surface or into a bubble the grid holds: it has burst, and
  // its slot holds where and how large for the lift's pass.
  if (flow[cell_index(vec3i(round(me.position)))].w < 0.5) {
    bubbles_out[i] = Bubble(me.position, -me.radius, vec3f(0.0), me.seed);
    return;
  }
  bubbles_out[i] = me;
}

// Second pass: each bubble leaves its volume in the cells round it, so that the shares add up to
// the volume whatever the position. A thread for each layer of cells a bubble can span, as one
// thread over a large bubble's thousands of cells would hold the whole step up.
@compute @workgroup_size(64)
fn lift_liquid(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x / LIFT_LAYERS;
  let layer = i32(gid.x % LIFT_LAYERS);
  if (i >= params.slots) {
    return;
  }
  var b = bubbles_out[i];
  if (b.radius == 0.0) {
    return;
  }
  // A bubble that has just burst at the surface pushes the liquid it was lifting down, `ripple`
  // steps of its unboosted lift at once (not scaled by boost, so the Buoyancy slider leaves the
  // burst as it was tried): the surface dips there, and gravity and surface tension make the
  // rings that spread from it. Real bursts set off a collapse of the cavity and a jet; this
  // stands in for them.
  var push = params.boost;
  if (b.radius < 0.0) {
    b.radius = -b.radius;
    push = -params.ripple;
  }
  var s = spread_of(b, clamp(2.0 * b.radius, 1.0, LIFT_REACH));
  if (layer > 2 * s.span) {
    return;
  }
  let volume = SPHERE * b.radius * b.radius * b.radius;
  let amount = volume * push * LIFT_SCALE / (s.sum.x * s.sum.y * s.sum.z) * s.weights[layer].z;
  for (var ky = 0; ky <= 2 * s.span; ky++) {
    for (var kx = 0; kx <= 2 * s.span; kx++) {
      let c = s.centre + vec3i(kx, ky, layer) - vec3i(s.span);
      let share = i32(round(amount * s.weights[kx].x * s.weights[ky].y));
      if (share != 0 && in_box(c)) {
        atomicAdd(&lift[cell_index(c)], share);
      }
    }
  }
}
