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
// psi of those densities, each at its face neighbour's temperature, over its fluid faces. A solid
// cell with no fluid face neighbour (the edge of a concave corner) takes the mean psi of its fluid
// edge neighbours, at 90°; with none, 0.
//
// At 90° (cot θ = 0) each face gives its neighbour's own psi: the fluid mirrored across the wall.
//
// Hysteresis (the window of Ding & Spelt 2008 and Wang, Huang & Lu 2013, Phys. Rev. E 87, 013301,
// held as in Zhang et al. 2024, Phys. Fluids 36, 012130, Sec. II C): each solid cell has a window
// (θR, θA). At each face the angle the interface meets the wall at now is measured, cot θ' =
// -(density's change out from the wall) / (its gradient along the wall). If the faces that can be
// judged all measure inside the window, the cell keeps its density from the step before, and the
// contact line can't move across it. Otherwise the density is worked out again at the measured
// angle clamped into the window, and the line moves. A fixed angle is a window with both ends at
// it, which needs no measuring.
//
// What is kept is a density, not a psi (step 7b1): psi depends on the temperature too, and a wall
// that kept its psi would be right at one temperature only. A cell with a window shows psi of the
// mean density of its faces at their mean temperature. Every cell records the density it shows in
// its own entry of wall_rho, which the density pass never writes, so a window set later
// (setContactAngle) starts from what the wall showed; negative means none yet.
//
// Written as loops, not generated direction by direction as the collision is: this runs only in
// solid cells, a thin layer of the grid, in a pass of its own.
//
// Expects, from collide_stream.wgsl: params, psi_out, wall_rho (the density of every fluid cell),
// wall_mask, wall_cot, psi_of, eos_at, stored_temperature, SELF_SOLID and the Cell helpers; from
// unrolled.js (wallDirections): FACE_DIRS, FACE_BITS, EDGE_DIRS and EDGE_BITS, the velocity set's
// directions and wall-mask bits.

// The cell at an offset from (x, y, z), wrapped round the grid. The offset can be negative and
// longer than the grid (a shallow angle reads far along the wall). Its remainder is taken of its
// size and given its sign back, which is what `d % size` means in WGSL: a software GPU (Mesa's
// llvmpipe) got the remainder of a negative vector wrong (docs/features/contact-angle.md).
fn offset_index(x: u32, y: u32, z: u32, d: vec3i) -> u32 {
  let size = vec3i(i32(params.nx), i32(params.ny), i32(params.nz));
  let p = (vec3i(i32(x), i32(y), i32(z)) + sign(d) * (abs(d) % size) + size) % size;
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

// The density's change out from the wall at face neighbour f: to the next cell out, or zero if
// that is solid. Its ratio to the gradient along the wall is the angle the interface meets the
// wall at, as cot θ (with the sign of wettingSlope in src/physics/wetting.js: the liquid hugs a
// wetting wall, so the density falls out from it).
fn outward_change(c: Cell, face: vec3i, rho_f: f32) -> f32 {
  return fluid_rho(offset_index(c.x, c.y, c.z, 2 * face), rho_f) - rho_f;
}

// The density's derivative along axis `a` at face neighbour f: central, one-sided next to a solid
// cell, zero between two.
fn along_gradient(c: Cell, face: vec3i, a: vec3i, rho_f: f32) -> f32 {
  let plus = offset_index(c.x, c.y, c.z, face + a);
  let minus = offset_index(c.x, c.y, c.z, face - a);
  let both = !is_solid(plus) && !is_solid(minus);
  return (fluid_rho(plus, rho_f) - fluid_rho(minus, rho_f)) * select(1.0, 0.5, both);
}

// Below this gradient along the wall (density per cell), a face is in a still bulk region, not an
// interface: its measured angle is a ratio of rounding errors, so it neither holds nor releases.
// Across the interface the gradient is about 1.
const JUDGED_GRADIENT: f32 = 1e-3;

// `walls` is the cell's own wall mask: which neighbours are solid, read once.
fn wall_psi(c: Cell, walls: u32) -> f32 {
  // x: cot θR, y: cot θA; cot falls as the angle grows, so x >= y.
  let window = wall_cot[c.n];
  let fixed = window.x == window.y;
  var face_sum = 0.0;
  var faces = 0.0;
  // The faces' wall densities and (stored) temperatures, summed.
  var rho_sum = 0.0;
  var t_sum = 0.0;
  // With a window: faces whose measured angle lies inside it, and outside it.
  var inside = 0u;
  var outside = 0u;
  for (var i = 0u; i < 6u; i++) {
    if ((walls & FACE_BITS[i]) != 0u) {
      continue;
    }
    let face = FACE_DIRS[i];
    // The wall's two axes: the face's own axis turned to the next two.
    let a = abs(face).zxy;
    let b = abs(face).yzx;
    let f = offset_index(c.x, c.y, c.z, face);
    faces += 1.0;
    let rho_f = wall_rho[f];
    // At 90° the wall mirrors its neighbour: its psi and its density, no lines to read. Most
    // walls are at 90°, and the pass then costs about what step 5a's did.
    if (fixed && window.x == 0.0) {
      face_sum += psi_out[f];
      rho_sum += rho_f;
      continue;
    }
    var rho_wall = rho_f;
    let gradient = vec2f(along_gradient(c, face, a, rho_f), along_gradient(c, face, b, rho_f));
    let size = length(gradient);
    if (size > 0.0) {
      var cot = window.x;
      if (!fixed) {
        let measured = -outward_change(c, face, rho_f) / size;
        cot = clamp(measured, window.y, window.x);
        if (size > JUDGED_GRADIENT) {
          if (cot == measured) {
            inside++;
          } else {
            outside++;
          }
        }
      }
      let reach = abs(cot) * gradient / size;
      let up = layer_rho(c, face, a, b, reach, rho_f);
      let down = layer_rho(c, face, a, b, -reach, rho_f);
      rho_wall = select(min(up, down), max(up, down), cot > 0.0);
    }
    rho_sum += rho_wall;
    let t_f = stored_temperature(f);
    t_sum += t_f;
    if (fixed) {
      face_sum += psi_of(rho_wall, eos_at(t_f));
    }
  }
  if (faces > 0.0) {
    var rho_shown = rho_sum / faces;
    if (fixed) {
      wall_rho[c.n] = rho_shown;
      return face_sum / faces;
    }
    // Hysteresis (Zhang et al. 2024, Phys. Fluids 36, 012130, Sec. II C): where the interface
    // meets the wall inside the window, the wall keeps the density it had (negative until it has
    // one), and the contact line stays where it is; only where an angle leaves the window is it
    // worked out again, at the nearer end, and the line moves.
    if (inside > 0u && outside == 0u) {
      let held = wall_rho[c.n];
      if (held >= 0.0) {
        rho_shown = held;
      }
    }
    wall_rho[c.n] = rho_shown;
    return psi_of(rho_shown, eos_at(t_sum / faces));
  }
  // No fluid face: the mean psi of the fluid edge neighbours.
  var edge_sum = 0.0;
  var edges = 0.0;
  for (var e = 0u; e < 12u; e++) {
    if ((walls & EDGE_BITS[e]) == 0u) {
      edge_sum += psi_out[offset_index(c.x, c.y, c.z, EDGE_DIRS[e])];
      edges += 1.0;
    }
  }
  return select(0.0, edge_sum / edges, edges > 0.0);
}
