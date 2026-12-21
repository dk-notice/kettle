// The temperature of Kettle's liquid, in degrees above boiling: one number a cell, carried by the
// flow, conducted from cell to cell, taken in from a hot plate in the floor and given up to the
// particle bubbles that grow in it. liquid_heat.js dispatches this once a step, after the phase
// field's passes (phase_field.wgsl), and writes cell.wgsl in front of it.
//
// Kettle's own update, not Kettle Lab's (temperature.wgsl), for two reasons. Only the liquid has a
// temperature here: the gas is steam, always at boiling. And this one never overshoots: it makes
// no cell hotter than the hottest round it, where a wiggle would set off bubbles that the heat
// itself does not.

struct Params {
  nx: u32,
  ny: u32,
  nz: u32,
  cells: u32,
  // The liquid's thermal diffusivity.
  diffusivity: f32,
  // The hot plate's temperature.
  plate: f32,
  // How much lighter liquid is for each degree it is warmer than boiling, as a share of the
  // difference between the two fluids' densities.
  expansion: f32,
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> t_in: array<f32>;
@group(0) @binding(2) var<storage, read_write> t_out: array<f32>;
// Velocity and phase field, vec4f(u, phi) a cell.
@group(0) @binding(3) var<storage, read> flow: array<vec4f>;
// The heat bubbles have taken from each cell this step, in units of 1 / HEAT_SCALE of a degree
// in one cell (particle_bubbles.wgsl); cleared here.
@group(0) @binding(4) var<storage, read_write> taken: array<i32>;
// What is round each cell (heatMask in liquid_heat.js), the six ways in the order +x, -x, +y, -y,
// +z, -z: bits 0 to 5, the neighbour is solid; 6 to 11, it is the hot plate; 12 to 17, the
// cell beyond it is solid; bit 31, the cell itself is solid.
@group(0) @binding(5) var<storage, read> round_it: array<u32>;
// The lift the fluid's flow pass reads as liquid made lighter (phase_field.wgsl), in units of
// 1 / LIFT_SCALE of a cell. Warm liquid is lighter (the Boussinesq approximation: only in the
// weight; Boussinesq 1903, as in Gray & Giorgini 1976): this pass writes each cell's share for the
// next step, after the flow pass has cleared it and before the particle bubbles add theirs. It goes
// through the bubbles' lift, not a binding of its own in the flow pass, because the flow pass
// with one more binding failed to compile in Safari on the iPhone (docs/bugs.md, K5a).
@group(0) @binding(6) var<storage, read_write> lift: array<i32>;

const LIFT_SCALE: f32 = 65536.0;

const HEAT_SCALE: f32 = 16777216.0;
const SELF_SOLID: u32 = 0x80000000u;

fn is_liquid(n: u32) -> bool {
  return flow[n].w >= 0.5;
}

// Van Leer's limited slope: what to add, twice over, to the cell upstream of a face. Between two
// differences of one sign their harmonic mean, and nothing at a peak, which is what keeps the
// update from overshooting (van Leer, J. Comput. Phys. 14, 361 (1974)).
fn slope(a: f32, b: f32) -> f32 {
  let product = a * b;
  return select(0.0, 2.0 * product / (a + b), product > 0.0);
}

// What crosses one face of a liquid cell, as a change of its temperature. `there` is the
// neighbour across the face, `beyond` the one after it, `behind` the one on the cell's other
// side; `out` the direction the face looks.
fn face(
  t: f32,
  u: vec3f,
  out: vec3f,
  there: u32,
  beyond: u32,
  behind: u32,
  walls: u32,
  behind_solid: bool,
) -> f32 {
  if ((walls & 1u) != 0u) {
    // A wall lets nothing through; the plate's surface is halfway to its cell.
    return select(0.0, 2.0 * params.diffusivity * (params.plate - t), (walls & 64u) != 0u);
  }
  if (!is_liquid(there)) {
    // The liquid's own surface, halfway to the gas cell. Liquid hotter than boiling evaporates
    // there and is held at boiling; colder liquid keeps its heat, as it would under air.
    return -2.0 * params.diffusivity * max(t, 0.0);
  }
  let t_there = t_in[there];
  let speed = 0.5 * dot(u + flow[there].xyz, out);
  // The temperature carried through the face: the upstream cell's, moved towards the downstream
  // one's by the limited slope (second order in space and time where the field is smooth).
  var carried = t;
  if (speed > 0.0) {
    if (!behind_solid) {
      carried += 0.5 * (1.0 - speed) * slope(t_there - t, t - t_in[behind]);
    }
  } else {
    carried = t_there;
    if ((walls & 4096u) == 0u) {
      carried += 0.5 * (1.0 + speed) * slope(t - t_there, t_there - t_in[beyond]);
    }
  }
  // Less the cell's own temperature: a flow that squeezes a little, as this model's does, would
  // otherwise heat liquid that is all at one temperature.
  return params.diffusivity * (t_there - t) - speed * (carried - t);
}

// Leave a cell's warm liquid's lightness in the lift, measured from boiling: liquid below boiling
// is heavier. The flow pass weighs it by the cell's liquid share.
fn warm_lift(n: u32, t: f32) {
  if (params.expansion != 0.0) {
    lift[n] = i32(round(params.expansion * t * LIFT_SCALE));
  }
}

@compute @workgroup_size(WORKGROUP)
fn heat_step(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) groups: vec3u) {
  let c = cell_at(gid, groups);
  if (c.n >= params.cells) {
    return;
  }
  let walls = round_it[c.n];
  if ((walls & SELF_SOLID) != 0u) {
    return;
  }
  let here = flow[c.n];
  let xp = index(c.xp, c.y, c.z);
  let xm = index(c.xm, c.y, c.z);
  let yp = index(c.x, c.yp, c.z);
  let ym = index(c.x, c.ym, c.z);
  let zp = index(c.x, c.y, c.zp);
  let zm = index(c.x, c.y, c.zm);

  let bubbles = f32(taken[c.n]) / HEAT_SCALE;
  taken[c.n] = 0;

  if (here.w < 0.5) {
    // Gas. Beside liquid it carries that liquid's temperature, so that a cell the surface moves
    // into starts with it; elsewhere it is at boiling.
    var sum = 0.0;
    var count = 0.0;
    let near = array<u32, 6>(xp, xm, yp, ym, zp, zm);
    for (var k = 0u; k < 6u; k++) {
      if (((walls >> k) & 1u) == 0u && is_liquid(near[k])) {
        sum += t_in[near[k]];
        count += 1.0;
      }
    }
    t_out[c.n] = sum / max(count, 1.0);
    warm_lift(c.n, t_out[c.n]);
    return;
  }

  let t = t_in[c.n];
  let xpp = index((c.x + 2u) % params.nx, c.y, c.z);
  let xmm = index((c.x + params.nx - 2u) % params.nx, c.y, c.z);
  let ypp = index(c.x, (c.y + 2u) % params.ny, c.z);
  let ymm = index(c.x, (c.y + params.ny - 2u) % params.ny, c.z);
  let zpp = index(c.x, c.y, (c.z + 2u) % params.nz);
  let zmm = index(c.x, c.y, (c.z + params.nz - 2u) % params.nz);
  let u = here.xyz;
  let x = vec3f(1.0, 0.0, 0.0);
  let y = vec3f(0.0, 1.0, 0.0);
  let z = vec3f(0.0, 0.0, 1.0);
  let change = face(t, u, x, xp, xpp, xm, walls, (walls & 2u) != 0u)
    + face(t, u, -x, xm, xmm, xp, walls >> 1u, (walls & 1u) != 0u)
    + face(t, u, y, yp, ypp, ym, walls >> 2u, (walls & 8u) != 0u)
    + face(t, u, -y, ym, ymm, yp, walls >> 3u, (walls & 4u) != 0u)
    + face(t, u, z, zp, zpp, zm, walls >> 4u, (walls & 32u) != 0u)
    + face(t, u, -z, zm, zmm, zp, walls >> 5u, (walls & 16u) != 0u);
  t_out[c.n] = t + change - bubbles;
  warm_lift(c.n, t_out[c.n]);
}
