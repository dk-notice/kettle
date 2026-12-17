// D3Q19 BGK collide-and-stream on a periodic grid, in two streaming schemes, with or without the
// pseudopotential force. collide_stream.js writes in front of this file: `Pop` (the stored type,
// f32 or f16), WORKGROUP, and the per-direction functions from unrolled.js (gather_two_buffer,
// store_two_buffer, load_esoteric, store_esoteric, moments, relax, interaction).
//
// Populations are stored direction by direction: index i * cells + n, n = x + nx * (y + ny * z),
// so neighbouring threads read neighbouring addresses.
//
// The collision is BGK for now: step 1 measures speed, which at these grid sizes is set by memory
// traffic, not arithmetic. Step 2 replaces it with the cascaded collision.
//
// With the force on, a step is two dispatches: a density pass writes psi for every cell from its
// post-stream populations, then the collide-and-stream pass reads the neighbours' psi. The force
// needs the neighbours' density after streaming, which no single pass has.

struct Params {
  nx: u32,
  ny: u32,
  nz: u32,
  cells: u32,
  omega: f32,
  // Interaction strength G of the pseudopotential force.
  g: f32,
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> src: array<Pop>;
@group(0) @binding(2) var<storage, read_write> dst: array<Pop>;
@group(0) @binding(3) var<storage, read_write> lattice: array<Pop>;
@group(0) @binding(4) var<storage, read> psi: array<f32>;
@group(0) @binding(5) var<storage, read_write> psi_out: array<f32>;
// Velocity and density of each cell, vec4f(u, rho), for the temperature update to read.
@group(0) @binding(6) var<storage, read_write> flow: array<vec4f>;

// Set per pipeline, so the compiler drops the branches not taken: whether the force is on, and
// which half of Esoteric Pull's in-place pattern this step uses.
override FORCED: bool = false;
override EVEN: bool = true;

// A cell and the coordinates of its neighbours one step either way, wrapped round the grid.
struct Cell {
  n: u32,
  x: u32,
  y: u32,
  z: u32,
  xp: u32,
  xm: u32,
  yp: u32,
  ym: u32,
  zp: u32,
  zm: u32,
}

fn index(x: u32, y: u32, z: u32) -> u32 {
  return x + params.nx * (y + params.ny * z);
}

// Dispatches are two-dimensional, as one dimension holds at most 65535 workgroups.
fn cell_at(gid: vec3u, groups: vec3u) -> Cell {
  let n = gid.x + gid.y * groups.x * WORKGROUP;
  let x = n % params.nx;
  let y = (n / params.nx) % params.ny;
  let z = n / (params.nx * params.ny);
  return Cell(
    n, x, y, z,
    select(x + 1u, 0u, x + 1u == params.nx), select(x - 1u, params.nx - 1u, x == 0u),
    select(y + 1u, 0u, y + 1u == params.ny), select(y - 1u, params.ny - 1u, y == 0u),
    select(z + 1u, 0u, z + 1u == params.nz), select(z - 1u, params.nz - 1u, z == 0u),
  );
}

// Stand-in pseudopotential (Shan & Chen 1993), as src/physics/pseudopotential.js: step 2 brings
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
  let u = (m.yzw + 0.5 * force) / rho;
  if (FORCED) {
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
