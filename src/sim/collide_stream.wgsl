// D3Q19 BGK collide-and-stream on a periodic grid, in two streaming schemes. The velocity set (Q,
// CX, CY, CZ, W, OPP) and WORKGROUP are prepended by collide_stream.js from src/physics/d3q19.js.
//
// Populations are stored direction by direction: index i * cells + n, n = x + nx * (y + ny * z),
// so neighbouring threads read neighbouring addresses.
//
// The collision is BGK for now: step 1 measures speed, which at these grid sizes is set by memory
// traffic, not arithmetic. Step 2 replaces it with the cascaded collision.

struct Params {
  nx: u32,
  ny: u32,
  nz: u32,
  // Esoteric Pull's step parity: which half of the in-place pattern this step uses.
  parity: u32,
  omega: f32,
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> src: array<f32>;
@group(0) @binding(2) var<storage, read_write> dst: array<f32>;
@group(0) @binding(3) var<storage, read_write> lattice: array<f32>;

fn cellCount() -> u32 {
  return params.nx * params.ny * params.nz;
}

// Dispatches are two-dimensional, as one dimension holds at most 65535 workgroups.
fn cellOf(gid: vec3u, groups: vec3u) -> u32 {
  return gid.x + gid.y * groups.x * WORKGROUP;
}

// The cell one step from (x, y, z) in direction i, wrapping round the grid's edges.
fn neighbour(x: i32, y: i32, z: i32, i: u32) -> u32 {
  let nx = i32(params.nx);
  let ny = i32(params.ny);
  let nz = i32(params.nz);
  let tx = (x + CX[i] + nx) % nx;
  let ty = (y + CY[i] + ny) % ny;
  let tz = (z + CZ[i] + nz) % nz;
  return u32(tx + nx * (ty + ny * tz));
}

// Relax every population towards the standard BGK equilibrium (Qian, d'Humières & Lallemand
// 1992; Li et al. 2016 review, Eq. 9), the same as src/reference/collide_stream.js.
fn collide(f: ptr<function, array<f32, 19>>) {
  var rho = 0.0;
  var j = vec3f(0.0);
  for (var i = 0u; i < Q; i++) {
    rho += (*f)[i];
    j += (*f)[i] * vec3f(f32(CX[i]), f32(CY[i]), f32(CZ[i]));
  }
  let u = j / rho;
  let uu = dot(u, u);
  for (var i = 0u; i < Q; i++) {
    let cu = dot(vec3f(f32(CX[i]), f32(CY[i]), f32(CZ[i])), u);
    let feq = W[i] * rho * (1.0 + 3.0 * cu + 4.5 * cu * cu - 1.5 * uu);
    (*f)[i] += params.omega * (feq - (*f)[i]);
  }
}

// Two buffers, pull: each cell gathers what its neighbours sent it last step from `src`, collides,
// and writes the result to its own place in `dst`. The buffers swap every step.
@compute @workgroup_size(WORKGROUP)
fn two_buffer(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) groups: vec3u) {
  let n = cellOf(gid, groups);
  let cells = cellCount();
  if (n >= cells) {
    return;
  }
  let x = i32(n % params.nx);
  let y = i32((n / params.nx) % params.ny);
  let z = i32(n / (params.nx * params.ny));
  var f: array<f32, 19>;
  for (var i = 0u; i < Q; i++) {
    f[i] = src[i * cells + neighbour(x, y, z, OPP[i])];
  }
  collide(&f);
  for (var i = 0u; i < Q; i++) {
    dst[i * cells + n] = f[i];
  }
}

// Esoteric Pull (Lehmann 2022, "Esoteric Pull and Esoteric Push", Computation 10:92): one buffer,
// streamed in place. Each cell reads and writes the same memory locations within a step, so cells
// never race. Direction i + 1 is the reverse of odd direction i; on even steps the pair is read
// swapped from the cell's own slots and the neighbour's, on odd steps unswapped. The pattern
// follows FluidX3D's load_f and store_f.
@compute @workgroup_size(WORKGROUP)
fn esoteric_pull(
  @builtin(global_invocation_id) gid: vec3u,
  @builtin(num_workgroups) groups: vec3u,
) {
  let n = cellOf(gid, groups);
  let cells = cellCount();
  if (n >= cells) {
    return;
  }
  let x = i32(n % params.nx);
  let y = i32((n / params.nx) % params.ny);
  let z = i32(n / (params.nx * params.ny));
  let even = params.parity == 0u;
  var f: array<f32, 19>;
  f[0] = lattice[n];
  for (var i = 1u; i < Q; i += 2u) {
    let j = neighbour(x, y, z, i);
    if (even) {
      f[i] = lattice[(i + 1u) * cells + n];
      f[i + 1u] = lattice[i * cells + j];
    } else {
      f[i] = lattice[i * cells + n];
      f[i + 1u] = lattice[(i + 1u) * cells + j];
    }
  }
  collide(&f);
  lattice[n] = f[0];
  for (var i = 1u; i < Q; i += 2u) {
    let j = neighbour(x, y, z, i);
    if (even) {
      lattice[i * cells + j] = f[i];
      lattice[(i + 1u) * cells + n] = f[i + 1u];
    } else {
      lattice[(i + 1u) * cells + j] = f[i];
      lattice[i * cells + n] = f[i + 1u];
    }
  }
}
