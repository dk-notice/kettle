// D3Q19 collide-and-stream on a periodic grid, in two streaming schemes, BGK or cascaded, with or
// without the pseudopotential force and an external force field. collide_stream.js writes in
// front of this file: `Pop` (the stored type, f32 or f16), WORKGROUP, the Cell helpers from
// cell.wgsl, and the per-direction functions from unrolled.js (gather_two_buffer,
// store_two_buffer, load_esoteric, store_esoteric, moments, interaction, and `relax`: BGK or
// cascaded, chosen when the source is written).
//
// Populations are stored direction by direction: index i * cells + n, n = x + nx * (y + ny * z),
// so neighbouring threads read neighbouring addresses.
//
// With the force on, a step is two dispatches: a density pass writes psi for every cell from its
// post-stream populations, then the collide-and-stream pass reads the neighbours' psi. The force
// needs the neighbours' density after streaming, which no single pass has.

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

// Set per pipeline, so the compiler drops the branches not taken: whether the pseudopotential
// force is on, whether the external force field is, and which half of Esoteric Pull's in-place
// pattern this step uses.
override FORCED: bool = false;
override EXTERNAL: bool = false;
override ANY_FORCE: bool = FORCED || EXTERNAL;
override EVEN: bool = true;

// Stand-in pseudopotential (Shan & Chen 1993), as src/physics/pseudopotential.js: step 3 brings
// the Peng-Robinson one.
fn psi_of(rho: f32) -> f32 {
  return 1.0 - exp(-rho);
}

// Collide one cell's post-stream populations in place.
fn collide(f: ptr<function, array<f32, 19>>, c: Cell) {
  let m = moments(*f);
  let rho = m.x;
  var force = vec3f(0.0);
  if (FORCED) {
    // Li et al. 2016 review, Eq. 75.
    force = -params.g * psi[c.n] * interaction(c);
  }
  if (EXTERNAL) {
    force += params.external_scale * external_force[c.n].xyz;
  }
  let u = (m.yzw + 0.5 * force) / rho;
  if (ANY_FORCE) {
    flow[c.n] = vec4f(u, rho);
  }
  relax(f, rho, u, force);
}

// Two buffers, pull: each cell gathers what its neighbours sent it last step from `src`, collides,
// and writes the result to its own place in `dst`. The buffers swap every step.
@compute @workgroup_size(WORKGROUP)
fn two_buffer(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) groups: vec3u) {
  let c = cell_at(gid, groups);
  if (c.n >= params.cells) {
    return;
  }
  var f = gather_two_buffer(c);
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
  var f = load_esoteric(c);
  collide(&f, c);
  store_esoteric(c, f);
}

// The density passes: psi of each cell's post-stream density, for the force in the next pass.
@compute @workgroup_size(WORKGROUP)
fn two_buffer_density(
  @builtin(global_invocation_id) gid: vec3u,
  @builtin(num_workgroups) groups: vec3u,
) {
  let c = cell_at(gid, groups);
  if (c.n >= params.cells) {
    return;
  }
  psi_out[c.n] = psi_of(moments(gather_two_buffer(c)).x);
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
  psi_out[c.n] = psi_of(moments(load_esoteric(c)).x);
}
