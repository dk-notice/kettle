// The contact angle at walls: the psi a solid cell shows its fluid neighbours' interaction sums,
// by the geometric wetting condition with characteristic lines (Liu & Ding 2015; in the
// pseudopotential model, Li, Yu & Luo 2019, Phys. Rev. E 100, 053313, Eq. 11; Qin et al. 2021,
// Eq. 5), on walls that are flat and along the grid's axes (src/physics/wetting.js).
//
// For each fluid face neighbour f of the solid cell: two lines leave the solid cell, tilted
// π/2 − θ either way from the wall's normal, in the plane of the normal and the density's gradient
// along the wall at f. They cross the layer of f (one cell out) |cot θ| cells either side of f.
// The density there, interpolated between the cells of that layer, is read on both lines; the
// larger is the wall's density below 90°, the smaller above. Reading the fluid's own densities,
// never extrapolating, keeps the wall's density one the fluid has. The cell's psi is the mean of
// psi of those densities over its fluid faces. A solid cell with no fluid face neighbour (the edge
// of a concave corner) takes the mean psi of its fluid edge neighbours, at 90°; with none, 0.
//
// At 90° (cot θ = 0) each face gives its neighbour's own psi: the fluid mirrored across the wall.
//
// Written as loops, not generated direction by direction as the collision is: this runs only in
// solid cells, a thin layer of the grid, in a pass of its own.
//
// Expects, from collide_stream.wgsl: params, psi_out, wall_rho (the density of every fluid cell),
// wall_mask, wall_cot, psi_of, SELF_SOLID and the Cell helpers.

// The cell at an offset from (x, y, z), wrapped round the grid.
fn offset_index(x: u32, y: u32, z: u32, d: vec3i) -> u32 {
  let size = vec3i(i32(params.nx), i32(params.ny), i32(params.nz));
  let p = (vec3i(i32(x), i32(y), i32(z)) + d % size + size) % size;
  return index(u32(p.x), u32(p.y), u32(p.z));
}

fn is_solid(n: u32) -> bool {
  return (wall_mask[n] & SELF_SOLID) != 0u;
}

// The density at a cell, or `fallback` if the cell is solid.
fn fluid_rho(n: u32, fallback: f32) -> f32 {
  return select(wall_rho[n], fallback, is_solid(n));
}

// The density in the layer of face neighbour f (at `face`), `along` cells from it along the
// wall's two axes `a` and `b`, by bilinear interpolation; solid cells count as f's density.
fn layer_rho(c: Cell, face: vec3i, a: vec3i, b: vec3i, along: vec2f, rho_f: f32) -> f32 {
  let low = floor(along);
  let t = along - low;
  let i = vec2i(low);
  let base = face + i.x * a + i.y * b;
  let r00 = fluid_rho(offset_index(c.x, c.y, c.z, base), rho_f);
  let r10 = fluid_rho(offset_index(c.x, c.y, c.z, base + a), rho_f);
  let r01 = fluid_rho(offset_index(c.x, c.y, c.z, base + b), rho_f);
  let r11 = fluid_rho(offset_index(c.x, c.y, c.z, base + a + b), rho_f);
  return mix(mix(r00, r10, t.x), mix(r01, r11, t.x), t.y);
}

// The density's derivative along axis `a` at face neighbour f: central, one-sided next to a solid
// cell, zero between two.
fn along_gradient(c: Cell, face: vec3i, a: vec3i, rho_f: f32) -> f32 {
  let plus = offset_index(c.x, c.y, c.z, face + a);
  let minus = offset_index(c.x, c.y, c.z, face - a);
  let both = !is_solid(plus) && !is_solid(minus);
  return (fluid_rho(plus, rho_f) - fluid_rho(minus, rho_f)) * select(1.0, 0.5, both);
}

fn wall_psi(c: Cell) -> f32 {
  let cot = wall_cot[c.n];
  var face_sum = 0.0;
  var faces = 0.0;
  for (var k = 0; k < 3; k++) {
    // The wall's two axes for a face along axis k.
    let a = vec3i(vec3<bool>(k == 1, k == 2, k == 0));
    let b = vec3i(vec3<bool>(k == 2, k == 0, k == 1));
    let normal = vec3i(vec3<bool>(k == 0, k == 1, k == 2));
    for (var side = -1; side <= 1; side += 2) {
      let face = side * normal;
      let f = offset_index(c.x, c.y, c.z, face);
      if (is_solid(f)) {
        continue;
      }
      let rho_f = wall_rho[f];
      var rho_wall = rho_f;
      let gradient = vec2f(along_gradient(c, face, a, rho_f), along_gradient(c, face, b, rho_f));
      let size = length(gradient);
      if (cot != 0.0 && size > 0.0) {
        let reach = abs(cot) * gradient / size;
        let up = layer_rho(c, face, a, b, reach, rho_f);
        let down = layer_rho(c, face, a, b, -reach, rho_f);
        rho_wall = select(min(up, down), max(up, down), cot > 0.0);
      }
      face_sum += psi_of(rho_wall);
      faces += 1.0;
    }
  }
  if (faces > 0.0) {
    return face_sum / faces;
  }
  // No fluid face: the mean psi of the fluid edge neighbours (two axes off by one).
  var edge_sum = 0.0;
  var edges = 0.0;
  for (var k = 0; k < 3; k++) {
    let a = vec3i(vec3<bool>(k == 1, k == 2, k == 0));
    let b = vec3i(vec3<bool>(k == 2, k == 0, k == 1));
    for (var s = -1; s <= 1; s += 2) {
      for (var t = -1; t <= 1; t += 2) {
        let n = offset_index(c.x, c.y, c.z, s * a + t * b);
        if (!is_solid(n)) {
          edge_sum += psi_out[n];
          edges += 1.0;
        }
      }
    }
  }
  return select(0.0, edge_sum / edges, edges > 0.0);
}
