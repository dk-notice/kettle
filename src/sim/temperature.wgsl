// The temperature update, two ways, on a periodic grid: as a D3Q7 lattice (seven values a cell) or
// as a single finite-difference field (one value a cell). temperature.js writes in front of this
// file: `Pop`, WORKGROUP, the Cell helpers from cell.wgsl, and the per-direction functions from
// unrolled.js for D3Q7 (gather_two_buffer, store_two_buffer, moments, relax).
//
// Both read the velocity from the flow field the forced collide-and-stream kernel writes.
//
// Cost stand-ins: both carry the temperature with the flow and diffuse it, but leave out the
// latent-heat term, -(T / rho cv)(dp/dT) div u (Li et al. 2015, Eq. 16), which step 7 adds. That
// term reads the neighbours' velocities, the same extra traffic for either way.

struct Params {
  nx: u32,
  ny: u32,
  nz: u32,
  cells: u32,
  // D3Q7: relaxation rate. Finite difference: thermal diffusivity.
  omega: f32,
  kappa: f32,
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> src: array<Pop>;
@group(0) @binding(2) var<storage, read_write> dst: array<Pop>;
@group(0) @binding(3) var<storage, read> flow: array<vec4f>;
@group(0) @binding(4) var<storage, read> t_in: array<f32>;
@group(0) @binding(5) var<storage, read_write> t_out: array<f32>;

// D3Q7, two buffers, pull: gather, relax towards w_i T (1 + c_i . u / cs²), write to the cell's
// own place. Also writes the temperature, which the equation of state will read in step 7.
@compute @workgroup_size(WORKGROUP)
fn d3q7(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) groups: vec3u) {
  let c = cell_at(gid, groups);
  if (c.n >= params.cells) {
    return;
  }
  var g = gather_two_buffer(c);
  let t = moments(g).x;
  relax(&g, t, flow[c.n].xyz);
  store_two_buffer(c.n, g);
  t_out[c.n] = t;
}

// Finite difference, explicit Euler with central differences:
// T' = T - u . grad T + kappa lap T (Li et al. 2015, Eq. 16, without the latent-heat term).
@compute @workgroup_size(WORKGROUP)
fn finite_difference(
  @builtin(global_invocation_id) gid: vec3u,
  @builtin(num_workgroups) groups: vec3u,
) {
  let c = cell_at(gid, groups);
  if (c.n >= params.cells) {
    return;
  }
  let t = t_in[c.n];
  let xp = t_in[index(c.xp, c.y, c.z)];
  let xm = t_in[index(c.xm, c.y, c.z)];
  let yp = t_in[index(c.x, c.yp, c.z)];
  let ym = t_in[index(c.x, c.ym, c.z)];
  let zp = t_in[index(c.x, c.y, c.zp)];
  let zm = t_in[index(c.x, c.y, c.zm)];
  let grad = 0.5 * vec3f(xp - xm, yp - ym, zp - zm);
  let lap = xp + xm + yp + ym + zp + zm - 6.0 * t;
  t_out[c.n] = t - dot(flow[c.n].xyz, grad) + params.kappa * lap;
}
