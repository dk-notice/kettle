// The field the renderer samples, written once a picture from the simulation's flow field and the
// scene's material map: a 3D texture whose texels are the cells, so the raymarch reads everything
// it needs at a point with one hardware-interpolated sample instead of 8 to 24 buffer reads.
//   r: the density. A solid cell holds no density of its own: it takes the mean of its fluid face
//      neighbours', or, with none (the edge of an inside corner), of its fluid edge neighbours',
//      as the simulation gives a 90-degree wall its psi, so the liquid's surface meets a wall
//      without a gap of vapor.
//   g: 1 in a solid cell (glass or metal), 0 in fluid.
//   b: 1 in a metal cell, 0 elsewhere.
//   a: the liquid's temperature, in degrees above boiling, in a scene that has one (0 in a scene
//      without). A solid cell takes the mean of the same neighbours' as for density, so the
//      temperature runs on into a wall with no step: the shimmer bends light by its gradient, and
//      a wall held at 0 would look like a cold layer along every wall and over the hot plate.
// Interpolated, g's and b's half levels are the walls' surfaces: on a flat wall exactly halfway
// between the last fluid cell and the first solid one, where the simulation's bounce-back puts it.

// The simulation's flow field, vec4f(u, rho) a cell: only rho is read. Solid cells hold nothing.
@group(0) @binding(0) var<storage, read> flow: array<vec4f>;
// What each cell is made of (0 fluid, 1 glass, 2 metal: MATERIAL in surface.js), one byte a cell,
// four to a word.
@group(0) @binding(1) var<storage, read> materials: array<u32>;
@group(0) @binding(2) var field: texture_storage_3d<rgba16float, write>;
// The liquid's temperature a cell (src/sim/liquid_heat.wgsl); a scene without one binds a single
// value, which is not read.
@group(0) @binding(3) var<storage, read> temperature: array<f32>;

fn index_of_cell(c: vec3i, dims: vec3i) -> u32 {
  return u32(c.x + dims.x * (c.y + dims.y * c.z));
}

fn material_at(c: vec3i, dims: vec3i) -> u32 {
  let n = index_of_cell(c, dims);
  return (materials[n >> 2u] >> (8u * (n & 3u))) & 0xffu;
}

@compute @workgroup_size(4, 4, 4)
fn fill(@builtin(global_invocation_id) id: vec3u) {
  let dims = vec3i(textureDimensions(field));
  let c = vec3i(id);
  if (any(c >= dims)) {
    return;
  }
  let m = material_at(c, dims);
  let n = index_of_cell(c, dims);
  var rho = flow[n].w;
  let heated = arrayLength(&temperature) > 1u;
  var warmth = select(0.0, temperature[n], m == 0u && heated);
  if (m != 0u) {
    var sum = 0.0;
    var warm_sum = 0.0;
    var count = 0.0;
    for (var k = 0; k < 6; k++) {
      var off = vec3i(0);
      off[k / 2] = select(-1, 1, (k & 1) == 1);
      let q = c + off;
      if (all(q >= vec3i(0)) && all(q < dims) && material_at(q, dims) == 0u) {
        sum += flow[index_of_cell(q, dims)].w;
        warm_sum += select(0.0, temperature[index_of_cell(q, dims)], heated);
        count += 1.0;
      }
    }
    // No fluid face neighbour: the edge neighbours, two of the three offsets nonzero.
    if (count == 0.0) {
      for (var k = 0; k < 27; k++) {
        let off = vec3i(k % 3, (k / 3) % 3, k / 9) - vec3i(1);
        let q = c + off;
        let along = abs(off.x) + abs(off.y) + abs(off.z);
        if (
          along == 2 && all(q >= vec3i(0)) && all(q < dims) && material_at(q, dims) == 0u
        ) {
          sum += flow[index_of_cell(q, dims)].w;
          warm_sum += select(0.0, temperature[index_of_cell(q, dims)], heated);
          count += 1.0;
        }
      }
    }
    rho = select(0.0, sum / max(count, 1.0), count > 0.0);
    warmth = warm_sum / max(count, 1.0);
  }
  textureStore(
    field,
    c,
    vec4f(rho, select(0.0, 1.0, m != 0u), select(0.0, 1.0, m == 2u), warmth),
  );
}
