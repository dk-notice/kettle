// Kettle's fluid: two fluids that do not mix, a liquid and a gas, told apart by a phase field phi
// (1 in the liquid, 0 in the gas) whose boundary is kept a few cells wide. A conservative
// Allen-Cahn phase-field lattice Boltzmann model: Fakhari, Mitchell, Leonardi & Bolster, Phys.
// Rev. E 96, 053301 (2017), whose equation numbers are used here, in three dimensions as Mitchell,
// Leonardi & Fakhari, Int. J. Multiphase Flow 107 (2018). research/phase-field.md has the scheme.
//
// Two D3Q19 lattices, both streamed in place by Esoteric Pull: the flow's, whose populations carry
// the normalized pressure p* = p / (rho cs²) and the velocity, and the phase field's, stored less
// the lattice weights. phase_field.js writes in front of this file: `Pop`, WORKGROUP, the Cell
// helpers and the per-direction functions from unrolled.js.
//
// A step is three dispatches. The phi pass sums each cell's phase populations after streaming.
// The flow pass reads the neighbours' phi for the forces, collides and streams the flow, and
// writes the velocity. The phase pass reads that velocity and the neighbours' phi, collides and
// streams the phase field.
//
// Walls are halfway bounce-back on both lattices, and meet the boundary at 90 degrees.

struct Params {
  nx: u32,
  ny: u32,
  nz: u32,
  cells: u32,
  // Relaxation times of the liquid and the gas, viscosity / cs² (Eq. 21).
  tau_liquid: f32,
  tau_gas: f32,
  // Surface tension, and the boundary's width in cells.
  sigma: f32,
  width: f32,
  // The rate the phase field's first moments relax at, 1 / (mobility / cs² + 1/2) (Eq. 11).
  mobility_rate: f32,
  rho_liquid: f32,
  rho_gas: f32,
  // The height, in cells, below which gravity is measured from the liquid's density and above
  // which from the gas's (flow_step).
  surface_z: f32,
  gravity: vec3f,
  // How much lighter liquid is for each degree it is warmer than boiling, as a share of the
  // difference between the two fluids' densities (flow_step).
  expansion: f32,
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read_write> flow_lattice: array<Pop>;
@group(0) @binding(2) var<storage, read_write> phase_lattice: array<Pop>;
@group(0) @binding(3) var<storage, read> phi: array<f32>;
@group(0) @binding(4) var<storage, read_write> phi_out: array<f32>;
// Velocity and phase field of each cell, vec4f(u, phi): the flow pass writes it, the phase pass
// and the renderer read it.
@group(0) @binding(5) var<storage, read_write> flow: array<vec4f>;
// Wall mask per cell (walls.js).
@group(0) @binding(6) var<storage, read> wall_mask: array<u32>;

// The particle bubbles' volume in each cell (particle_bubbles.wgsl), in units of 1 / LIFT_SCALE:
// the flow pass reads it as a force and clears it.
@group(0) @binding(7) var<storage, read_write> lift: array<i32>;

// The liquid's temperature as of this step's start, in degrees above boiling (liquid_heat.wgsl).
@group(0) @binding(8) var<storage, read> temperature: array<f32>;

const LIFT_SCALE: f32 = 65536.0;

override WALLS: bool = false;
// Whether the fluid has particle bubbles.
override PARTICLES: bool = false;
// Whether its liquid has a temperature.
override HEAT: bool = false;
override EVEN: bool = true;

const SELF_SOLID: u32 = 0x80000000u;

fn walls_of(c: Cell) -> u32 {
  if (WALLS) {
    return wall_mask[c.n];
  }
  return 0u;
}

// The phi pass: phi after streaming, for the neighbours' stencils in the two passes that follow.
@compute @workgroup_size(WORKGROUP)
fn phi_pass(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) groups: vec3u) {
  let c = cell_at(gid, groups);
  if (c.n >= params.cells) {
    return;
  }
  let walls = walls_of(c);
  if ((walls & SELF_SOLID) != 0u) {
    return;
  }
  phi_out[c.n] = 1.0 + moments(load_esoteric_phase(c, walls)).x;
}

// The flow pass.
@compute @workgroup_size(WORKGROUP)
fn flow_step(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) groups: vec3u) {
  let c = cell_at(gid, groups);
  if (c.n >= params.cells) {
    return;
  }
  let walls = walls_of(c);
  if ((walls & SELF_SOLID) != 0u) {
    return;
  }
  var g = load_esoteric_flow(c, walls);
  let m = moments(g);
  let p = m.x;
  let phi_here = phi[c.n];
  let stencil = phi_stencil(c, walls, phi_here);
  let grad = stencil.xyz;
  let drho = params.rho_liquid - params.rho_gas;
  let rho = params.rho_gas + phi_here * drho;

  // Surface tension, as the chemical potential times the gradient (Eqs. 4-5).
  let beta = 12.0 * params.sigma / params.width;
  let kappa = 1.5 * params.sigma * params.width;
  let mu = 4.0 * beta * phi_here * (phi_here - 1.0) * (phi_here - 0.5) - kappa * stencil.w;
  // Gravity as buoyancy, (rho - rho_ref) g. In a flow that does not compress, any rho_ref gives
  // the same motion: it only moves a hydrostatic part between the force and the pressure. But
  // this model's gas does compress, by a volume fraction of p* for a pressure p* (the populations'
  // sum plays the part density plays in an ordinary lattice), and at a density ratio of 100 the
  // liquid's weight over a pool's depth is several times the gas's p* scale: measured from zero,
  // a bubble at the bottom would be squeezed to a fraction of its size. Measured from the
  // liquid's density below the pool's surface and from the gas's above it, a pool at rest has no
  // pressure anywhere, and a bubble keeps its pressure as it rises.
  let rho_ref = select(params.rho_gas, params.rho_liquid, f32(c.z) < params.surface_z);
  // The pressure term (Eq. 19) makes up for carrying p / rho in place of p.
  // Particle bubbles make the liquid they sit in lighter by the liquid they displace: the mixture
  // model's buoyancy, in place of the drag each bubble feels, which it equals once a bubble has
  // reached its speed. Only the liquid takes it: the same force on a cell of gas, a hundredth
  // as heavy, would throw it.
  var weighed = rho;
  if (PARTICLES) {
    let volume = lift[c.n];
    if (volume != 0) {
      lift[c.n] = 0;
      weighed -= f32(volume) / LIFT_SCALE * phi_here * drho;
    }
  }
  // Warm liquid is lighter, by the Boussinesq approximation: only in the weight, and only in the
  // liquid's share of a cell. Measured from boiling, so a pool at boiling weighs what it would
  // without heat.
  if (HEAT) {
    weighed -= params.expansion * temperature[c.n] * phi_here * drho;
  }
  var force = mu * grad + (weighed - rho_ref) * params.gravity - p / 3.0 * drho * grad;

  // The viscous term (Eq. 20), from the cell's own non-equilibrium second moment in place of
  // velocity differences (Eq. 31): the shear part was relaxed at the shear rate, the trace at 1.
  // It depends on the velocity, which depends on the force: one pass, without iterating, as the
  // papers do.
  let tau = params.tau_gas + phi_here * (params.tau_liquid - params.tau_gas);
  let rate = 1.0 / (tau + 0.5);
  let second = second_moments(g);
  let u0 = m.yzw + 0.5 * force / rho;
  let trace0 = (second.diagonal.x + second.diagonal.y + second.diagonal.z - p - dot(u0, u0)) / 3.0;
  let sd0 = second.diagonal - p / 3.0 - u0 * u0 - trace0;
  let so0 = second.off - vec3f(u0.x * u0.y, u0.x * u0.z, u0.y * u0.z);
  let stress_grad = vec3f(
    sd0.x * grad.x + so0.x * grad.y + so0.y * grad.z,
    so0.x * grad.x + sd0.y * grad.y + so0.z * grad.z,
    so0.y * grad.x + so0.z * grad.y + sd0.z * grad.z,
  );
  force -= tau * drho * (rate * stress_grad + trace0 * grad);

  // Eq. 32.
  let u = m.yzw + 0.5 * force / rho;
  flow[c.n] = vec4f(u, phi_here);
  let trace = (second.diagonal.x + second.diagonal.y + second.diagonal.z - p - dot(u, u)) / 3.0;
  let sd = second.diagonal - p / 3.0 - u * u - trace;
  let so = second.off - vec3f(u.x * u.y, u.x * u.z, u.y * u.z);
  relax_flow(&g, p, u, force / rho, sd, so, 1.0 - rate);
  store_esoteric_flow(c, g);
}

// The phase pass.
@compute @workgroup_size(WORKGROUP)
fn phase_step(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) groups: vec3u) {
  let c = cell_at(gid, groups);
  if (c.n >= params.cells) {
    return;
  }
  let walls = walls_of(c);
  if ((walls & SELF_SOLID) != 0u) {
    return;
  }
  var h = load_esoteric_phase(c, walls);
  let m = moments(h);
  let phi_here = phi[c.n];
  let u = flow[c.n].xyz;
  let grad = phi_stencil(c, walls, phi_here).xyz;
  let steepness = length(grad);
  // The boundary's direction; none where phi is flat, in the bulk of either fluid.
  let normal = select(vec3f(0.0), grad / steepness, steepness > 1e-9);
  // What pulls the boundary back to its width (Eq. 7), with the factor that goes with a force
  // applied half before and half after the collision (Eqs. 6, 9).
  let rate = params.mobility_rate;
  let sharpen = 4.0 * phi_here * (1.0 - phi_here) / params.width;
  let push = 3.0 * (1.0 - rate) * (m.yzw - phi_here * u) + (1.0 - 0.5 * rate) * sharpen * normal;
  relax_phase(&h, phi_here - 1.0, phi_here, u, push);
  store_esoteric_phase(c, h);
}
