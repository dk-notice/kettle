// D3Q19 collide-and-stream on a grid that wraps round unless walls close it, in two streaming schemes, BGK or cascaded, with or
// without the pseudopotential force, gravity, an external force field and walls. collide_stream.js writes in
// front of this file: `Pop` (the stored type, f32 or f16), WORKGROUP, the Cell helpers from
// cell.wgsl, and the per-direction functions from unrolled.js (gather_two_buffer,
// store_two_buffer, load_esoteric, store_esoteric, moments, interaction, and `relax`: BGK or
// cascaded, chosen when the source is written), and wetting.wgsl's wall_psi after it.
//
// Populations are stored direction by direction: index i * cells + n, n = x + nx * (y + ny * z),
// so neighbouring threads read neighbouring addresses.
//
// With the force on, a step is two dispatches: a density pass writes psi for every cell from its
// post-stream populations, then the collide-and-stream pass reads the neighbours' psi. The force
// needs the neighbours' density after streaming, which no single pass has. With walls as well, a
// third pass between them gives the solid cells next to fluid a psi of their own (wall_psi), which
// sets the contact angle.
//
// The equation of state takes one temperature for the whole grid, or, with a temperature field
// (THERMAL; src/sim/heated_fluid.js), each cell's own: the density and wall passes read the field
// the temperature update (temperature.wgsl) writes.
//
// Walls: each cell reads its wall mask (src/sim/walls.js), which says which neighbours are solid.
// Solid cells don't collide; populations sent into them come back the opposite way (halfway
// bounce-back, in the loads). Their flow-field entries stay as created, zero.

struct Params {
  nx: u32,
  ny: u32,
  nz: u32,
  cells: u32,
  // Shear relaxation rate, 1/tau, of either collision.
  omega: f32,
  // Interaction strength G of the pseudopotential force.
  g: f32,
  // The cascaded collision's other rates: bulk, third and fourth moments (Fei 2018, Eq. A3).
  omega_bulk: f32,
  omega_third: f32,
  omega_fourth: f32,
  // Factor on the external force field, so a test can vary it in time without rewriting it.
  external_scale: f32,
  // The Peng-Robinson pressure at the grid's temperature (pressureConstants in
  // src/physics/pseudopotential.js): p = rho rt / (1 - b rho) - a_alpha rho² / (1 + 2 b rho - b² rho²).
  rt: f32,
  a_alpha: f32,
  b: f32,
  // Tunes the coexisting densities towards the Maxwell construction (Fei et al. 2020, Eq. 15).
  sigma: f32,
  // The mean density of the fluid cells, which gravity's buoyancy is measured from.
  rho_mean: f32,
  // With a temperature field: the fluid itself, for the pressure at each cell's own temperature
  // (fluidConstants in src/physics/pseudopotential.js): gas constant, attraction, the slope
  // kappa of alpha(T) = [1 + kappa (1 - sqrt(T / tc))]², and the critical temperature.
  r: f32,
  a: f32,
  kappa: f32,
  tc: f32,
  // What the temperature field's values are held less (temperature.js, `reference`).
  t_reference: f32,
  // With VAPOR_VISCOSITY: the viscosity is nu_vapor at rho_vapor and rises by nu_per_rho a unit
  // of density up to rho_liquid, where it is the liquid's, 1/omega's.
  nu_vapor: f32,
  nu_per_rho: f32,
  rho_vapor: f32,
  rho_liquid: f32,
  // With OPEN_EDGE: the density the cells of the open edge are held at.
  rho_edge: f32,
  // Gravity's acceleration as a vector, applied as buoyancy, (rho - rho_mean) g (Fei et al. 2020,
  // Eq. 21; Li et al. 2015, Eq. 9): (0, 0, -g) for gravity along -z; sideways to push a droplet
  // along a floor.
  gravity: vec3f,
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> src: array<Pop>;
@group(0) @binding(2) var<storage, read_write> dst: array<Pop>;
@group(0) @binding(3) var<storage, read_write> lattice: array<Pop>;
@group(0) @binding(4) var<storage, read> psi: array<f32>;
@group(0) @binding(5) var<storage, read_write> psi_out: array<f32>;
// Velocity and density of each cell, vec4f(u, rho), for the temperature update to read.
@group(0) @binding(6) var<storage, read_write> flow: array<vec4f>;
// External force per cell, vec4f(F, unused), times params.external_scale: for validation flows.
@group(0) @binding(7) var<storage, read> external_force: array<vec4f>;
// Wall mask per cell (src/sim/walls.js): bit i, the neighbour in direction i is solid; bit 31,
// the cell is; bit 30, the cell is at the open edge.
@group(0) @binding(8) var<storage, read> wall_mask: array<u32>;
// The contact angle's hysteresis window per cell, vec2f(cot θR, cot θA), both ends equal for a
// fixed angle (wall_psi); read in solid cells only.
@group(0) @binding(9) var<storage, read> wall_cot: array<vec2f>;
// The density of each fluid cell, written by the density pass for the wall pass (wetting.wgsl)
// when there are walls. A solid cell's entry is the wall pass's own: the density it last showed,
// which a hysteresis window holds.
@group(0) @binding(10) var<storage, read_write> wall_rho: array<f32>;
// The temperature of each cell less params.t_reference, as the temperature update holds it; read
// with THERMAL only.
@group(0) @binding(11) var<storage, read> temperature: array<f32>;

// Set per pipeline, so the compiler drops the branches not taken: whether the pseudopotential
// force is on, whether the external force field is, whether gravity is, whether there are walls,
// whether the pressure follows a temperature field, whether the vapor has a viscosity of its own, and which half of Esoteric Pull's in-place
// pattern this step uses.
override FORCED: bool = false;
override EXTERNAL: bool = false;
override GRAVITY: bool = false;
override WALLS: bool = false;
override THERMAL: bool = false;
override VAPOR_VISCOSITY: bool = false;
// Whether some cells are an open edge, held at a density.
override OPEN_EDGE: bool = false;
override ANY_FORCE: bool = FORCED || EXTERNAL || GRAVITY;
override EVEN: bool = true;

const SELF_SOLID: u32 = 0x80000000u;
const AT_EDGE: u32 = 0x40000000u;

// The cell's wall mask; 0 (no solid anywhere) without walls, read from nowhere.
fn walls_of(c: Cell) -> u32 {
  if (WALLS) {
    return wall_mask[c.n];
  }
  return 0u;
}

// The factor that brings a cell of this density to the open edge's, if it is there: fluid leaves
// the grid or comes in, and its velocity stays. 1 in any other cell.
fn edge_factor(n: u32, rho: f32) -> f32 {
  if (OPEN_EDGE) {
    return select(1.0, params.rho_edge / rho, (wall_mask[n] & AT_EDGE) != 0u);
  }
  return 1.0;
}

// A cell's temperature as the field holds it, less the reference; 0, read from nowhere, without
// a temperature field.
fn stored_temperature(n: u32) -> f32 {
  if (THERMAL) {
    return temperature[n];
  }
  return 0.0;
}

// The two numbers of the equation of state that depend on the temperature, vec2f(R T,
// a alpha(T)): the grid's own without a temperature field, and with one worked out from a stored
// temperature (Peng & Robinson 1976, Eq. 17-18). A temperature below zero, which only a run gone
// wrong reaches, counts as zero, so the square root stays real, as psi in
// src/physics/pseudopotential.js.
fn eos_at(stored: f32) -> vec2f {
  if (THERMAL) {
    let t = max(params.t_reference + stored, 0.0);
    let s = 1.0 + params.kappa * (1.0 - sqrt(t / params.tc));
    return vec2f(params.r * t, params.a * s * s);
  }
  return vec2f(params.rt, params.a_alpha);
}

// The pseudopotential that gives the lattice the Peng-Robinson pressure, as psi in
// src/physics/pseudopotential.js: sqrt(2 (p_EOS - rho cs²) / G) (Fei et al. 2020, Eq. 13). `eos`
// is eos_at of the temperature.
fn psi_of(rho: f32, eos: vec2f) -> f32 {
  let b_rho = params.b * rho;
  let p = rho * eos.x / (1.0 - b_rho) - eos.y * rho * rho / (1.0 + 2.0 * b_rho - b_rho * b_rho);
  return sqrt(max(0.0, 2.0 * (p - rho / 3.0) / params.g));
}

// The shear relaxation rate of a cell, which `relax` asks for: one for the grid, or, with a vapor
// viscosity, that of a viscosity that follows the density in a straight line between the
// vapor's and the liquid's (shearRateAt in src/physics/cascaded.js; Li et al. 2015, Sec. 3.1,
// give the two ends).
fn shear_rate(rho: f32) -> f32 {
  if (VAPOR_VISCOSITY) {
    let nu = params.nu_vapor
      + params.nu_per_rho * (clamp(rho, params.rho_vapor, params.rho_liquid) - params.rho_vapor);
    return 1.0 / (3.0 * nu + 0.5);
  }
  return params.omega;
}

// Collide one cell's post-stream populations in place.
fn collide(f: ptr<function, array<f32, 19>>, c: Cell) {
  var m = moments(*f);
  if (OPEN_EDGE) {
    let factor = edge_factor(c.n, m.x);
    for (var i = 0u; i < 19u; i++) {
      (*f)[i] *= factor;
    }
    m *= factor;
  }
  let rho = m.x;
  var force = vec3f(0.0);
  var eta = 0.0;
  if (FORCED) {
    // Li et al. 2016 review, Eq. 75.
    let s = interaction(c);
    let psi_here = psi[c.n];
    force = -params.g * psi_here * s;
    // The consistency term (Fei et al. 2020, Eq. 15): 2 sigma |F|² / (psi² (1/s_b - 1/2)), where
    // |F|² / psi² is G² |s|², so no division by psi; zero where psi is zero, as consistencyEta
    // in src/physics/pseudopotential.js. Cascaded only.
    eta = select(
      2.0 * params.sigma * params.g * params.g * dot(s, s) / (1.0 / params.omega_bulk - 0.5),
      0.0,
      psi_here == 0.0,
    );
  }
  if (EXTERNAL) {
    force += params.external_scale * external_force[c.n].xyz;
  }
  if (GRAVITY) {
    // Fei et al. 2020, Eq. 21.
    force += (rho - params.rho_mean) * params.gravity;
  }
  let u = (m.yzw + 0.5 * force) / rho;
  if (ANY_FORCE) {
    flow[c.n] = vec4f(u, rho);
  }
  relax(f, rho, u, force, eta);
}

// Two buffers, pull: each cell gathers what its neighbours sent it last step from `src`, collides,
// and writes the result to its own place in `dst`. The buffers swap every step.
@compute @workgroup_size(WORKGROUP)
fn two_buffer(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) groups: vec3u) {
  let c = cell_at(gid, groups);
  if (c.n >= params.cells) {
    return;
  }
  let walls = walls_of(c);
  if ((walls & SELF_SOLID) != 0u) {
    return;
  }
  var f = gather_two_buffer(c, walls);
  collide(&f, c);
  store_two_buffer(c.n, f);
}

// Esoteric Pull (Lehmann 2022, "Esoteric Pull and Esoteric Push", Computation 10:92): one buffer,
// streamed in place. Each cell reads and writes the same memory locations within a step, so cells
// never race. Even and odd steps are separate pipelines (EVEN).
@compute @workgroup_size(WORKGROUP)
fn esoteric_pull(
  @builtin(global_invocation_id) gid: vec3u,
  @builtin(num_workgroups) groups: vec3u,
) {
  let c = cell_at(gid, groups);
  if (c.n >= params.cells) {
    return;
  }
  let walls = walls_of(c);
  if ((walls & SELF_SOLID) != 0u) {
    return;
  }
  var f = load_esoteric(c, walls);
  collide(&f, c);
  store_esoteric(c, f);
}

// The density passes: psi of each cell's post-stream density, for the force in the next pass; with
// walls, also the density itself, for the wall pass.
@compute @workgroup_size(WORKGROUP)
fn two_buffer_density(
  @builtin(global_invocation_id) gid: vec3u,
  @builtin(num_workgroups) groups: vec3u,
) {
  let c = cell_at(gid, groups);
  if (c.n >= params.cells) {
    return;
  }
  let walls = walls_of(c);
  if ((walls & SELF_SOLID) != 0u) {
    return;
  }
  var rho = moments(gather_two_buffer(c, walls)).x;
  rho *= edge_factor(c.n, rho);
  psi_out[c.n] = psi_of(rho, eos_at(stored_temperature(c.n)));
  if (WALLS) {
    wall_rho[c.n] = rho;
  }
}

@compute @workgroup_size(WORKGROUP)
fn esoteric_pull_density(
  @builtin(global_invocation_id) gid: vec3u,
  @builtin(num_workgroups) groups: vec3u,
) {
  let c = cell_at(gid, groups);
  if (c.n >= params.cells) {
    return;
  }
  let walls = walls_of(c);
  if ((walls & SELF_SOLID) != 0u) {
    return;
  }
  var rho = moments(load_esoteric(c, walls)).x;
  rho *= edge_factor(c.n, rho);
  psi_out[c.n] = psi_of(rho, eos_at(stored_temperature(c.n)));
  if (WALLS) {
    wall_rho[c.n] = rho;
  }
}

// The wall pass, after either density pass: each solid cell takes a psi from its fluid neighbours
// (wall_psi), so the force on the fluid next to it sees a wall at the cell's contact angle, and
// records the density it showed in its own entry of wall_rho. Fluid cells only read here.
@compute @workgroup_size(WORKGROUP)
fn wall_psi_pass(
  @builtin(global_invocation_id) gid: vec3u,
  @builtin(num_workgroups) groups: vec3u,
) {
  let c = cell_at(gid, groups);
  if (c.n >= params.cells) {
    return;
  }
  let walls = walls_of(c);
  if ((walls & SELF_SOLID) == 0u) {
    return;
  }
  psi_out[c.n] = wall_psi(c, walls);
}
