// A cell of the grid and its neighbours, shared by the kernels: written in front of each kernel's
// source by its JavaScript. Expects `params` with nx, ny, nz, and WORKGROUP.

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
