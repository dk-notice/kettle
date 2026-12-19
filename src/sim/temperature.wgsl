// The temperature update, two ways: as a D3Q7 lattice (seven values a cell) on a periodic grid, or
// as a single finite-difference field (one value a cell), which the simulation uses and which has
// walls. temperature.js writes in front of this file: `Pop`, WORKGROUP, the Cell helpers from
// cell.wgsl, and the per-direction functions from unrolled.js: for D3Q7 gather_two_buffer,
// store_two_buffer, moments and relax, and for the finite-difference update carried and, for
// its latent heat, divergence.
//
// Both read the velocity from the flow field the forced collide-and-stream kernel writes; the
// finite-difference update reads the density there too.
//
// The finite-difference update has the latent-heat term, -(T / rho cv)(dp/dT) div u (Li et al.
// 2015, Eq. 16), when LATENT is set. The D3Q7 kernel is a cost stand-in with one diffusivity
// everywhere and no latent heat.

struct Params {
  nx: u32,
  ny: u32,
  nz: u32,
  cells: u32,
  // D3Q7: its relaxation rate.
  omega: f32,
  // Finite difference: the specific heat cv, and the conductivity lambda + lambda_per_rho * rho.
  cv: f32,
  lambda: f32,
  lambda_per_rho: f32,
  // Finite difference with LATENT: the fluid's equation of state, as the flow's kernel has it
  // (collide_stream.wgsl), and the reference the field holds each temperature less.
  r: f32,
  a: f32,
  b: f32,
  kappa: f32,
  tc: f32,
  t_reference: f32,
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> src: array<Pop>;
@group(0) @binding(2) var<storage, read_write> dst: array<Pop>;
@group(0) @binding(3) var<storage, read> flow: array<vec4f>;
@group(0) @binding(4) var<storage, read> t_in: array<f32>;
@group(0) @binding(5) var<storage, read_write> t_out: array<f32>;
// The temperature's own wall mask per cell (heatWalls in temperature.js), read by the
// finite-difference update when WALLS is set: bit i - 1 (i from 1 to 18, the directions of D3Q19:
// first +x, -x, +y, -y, +z, -z, then the diagonals), the neighbour that way is solid; bit 20 + k
// (k from 0 to 5, the six along the axes), it is an insulating wall; bit 31, the cell keeps its
// temperature: it is solid, or fluid at the open edge.
@group(0) @binding(6) var<storage, read> wall_mask: array<u32>;

// Set per pipeline, so the compiler drops the wall branches where there are no walls.
override WALLS: bool = false;
// Set per pipeline: the finite-difference update has its latent-heat term.
override LATENT: bool = false;

// The cell keeps its temperature: solid, or fluid at the open edge.
const KEPT: u32 = 0x80000000u;
const ANY_NEIGHBOUR: u32 = 0x3ffffu;
const INSULATING: u32 = 0x100000u;

// D3Q7, two buffers, pull: gather, relax towards w_i T (1 + c_i . u / cs²), write to the cell's
// own place. Also writes the temperature to a field of its own.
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

// The conductivity at a density: constant, proportional to the density (a constant diffusivity),
// or between the two.
fn conductivity(rho: f32) -> f32 {
  return params.lambda + params.lambda_per_rho * rho;
}

// T (dp/dT) at constant density of the Peng-Robinson equation of state, as heatOfExpansion in
// src/physics/peng_robinson.js: the heat a unit of fluid takes up for each unit its volume grows
// by. `stored` is the cell's temperature as the field holds it, less the reference; a temperature
// below zero counts as zero, as in the flow's equation of state (eos_at in collide_stream.wgsl).
// With alpha'(T) = -kappa s / sqrt(T Tc) the product T alpha' needs no division by sqrt(T).
fn heat_of_expansion(rho: f32, stored: f32) -> f32 {
  let t = max(params.t_reference + stored, 0.0);
  let root = sqrt(t / params.tc);
  let s = 1.0 + params.kappa * (1.0 - root);
  let b_rho = params.b * rho;
  return rho * params.r * t / (1.0 - b_rho)
    + params.a * params.kappa * s * root * rho * rho / (1.0 + 2.0 * b_rho - b_rho * b_rho);
}

// One neighbour of a fluid cell, for the finite-difference update: vec2f(T, lambda_face), the
// temperature to difference against and the conductivity of the face between the two cells.
//
// Between two fluid cells the face's conductivity is the harmonic mean of the cells', which is
// what keeps the heat flux continuous where the conductivity jumps (Patankar 1980, "Numerical
// Heat Transfer and Fluid Flow", section 4.2-3).
//
// A solid neighbour is a wall halfway to it, where the flow's bounce-back puts it. A solid cell
// holds the wall's temperature, and the value returned is the one that makes the straight line
// through the cell's own temperature pass through it at the wall, 2 T_wall - T. For an
// insulating wall the cell's own temperature comes back, so no heat crosses.
//
// `wall` is the cell's mask shifted so the neighbour's solid bit is bit 0 and its insulating
// bit is bit 20.
fn neighbour(n: u32, wall: u32, t_here: f32, lambda_here: f32) -> vec2f {
  let t = t_in[n];
  if ((wall & 1u) != 0u) {
    return vec2f(select(2.0 * t - t_here, t_here, (wall & INSULATING) != 0u), lambda_here);
  }
  let lambda_there = conductivity(flow[n].w);
  return vec2f(t, 2.0 * lambda_here * lambda_there / (lambda_here + lambda_there));
}

// Finite difference, one explicit step with central differences:
// T' = T - u . grad T + div(lambda grad T) / (rho cv) - (T / rho cv)(dp/dT) div u (Li et al.
// 2015, Eq. 16). What the flow carries is second order in time (carried, generated by
// unrolled.js): to first order, explicit Euler spreads heat too slowly, by u²/2 off the
// diffusivity, and long waves grow once u² > 2 chi. The conduction is in conservative form: the
// sum over the cell's six faces of the heat crossing each. Solid cells and the open edge's keep
// their temperature.
//
// The last term, with LATENT, is the latent heat: fluid that expands (liquid becoming vapor)
// cools, fluid that is squeezed warms. div u is taken over the 18 neighbours the flow's
// pseudopotential force uses, with its weights (divergence, generated by unrolled.js): with the
// six along the axes alone, the force and the latent heat disagree about the sign of short
// diagonal ripples, each feeds the other, and liquid at rest blows up within 200 steps.
//
// The field holds each temperature less a reference the host code chose (temperature.js). Every
// term but the latent heat is a difference of temperatures, the same for either; the latent heat
// adds the reference back.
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
  var walls = 0u;
  if (WALLS) {
    walls = wall_mask[c.n];
  }
  if ((walls & KEPT) != 0u) {
    t_out[c.n] = t;
    return;
  }
  let here = flow[c.n];
  let l = conductivity(here.w);
  let xp = neighbour(index(c.xp, c.y, c.z), walls >> 0u, t, l);
  let xm = neighbour(index(c.xm, c.y, c.z), walls >> 1u, t, l);
  let yp = neighbour(index(c.x, c.yp, c.z), walls >> 2u, t, l);
  let ym = neighbour(index(c.x, c.ym, c.z), walls >> 3u, t, l);
  let zp = neighbour(index(c.x, c.y, c.zp), walls >> 4u, t, l);
  let zm = neighbour(index(c.x, c.y, c.zm), walls >> 5u, t, l);
  var heat = xp.y * (xp.x - t) + xm.y * (xm.x - t) + yp.y * (yp.x - t) + ym.y * (ym.x - t)
    + zp.y * (zp.x - t) + zm.y * (zm.x - t);
  if (LATENT) {
    heat -= heat_of_expansion(here.w, t) * divergence(c, walls, here.xyz);
  }
  // Beside a wall, where the flow is slow, the six along the axes, first order in time: the mask
  // does not say what temperature a wall on the diagonal shows.
  var moved = 0.0;
  if ((walls & ANY_NEIGHBOUR) == 0u) {
    moved = carried(c, here.xyz, t);
  } else {
    moved = -0.5 * dot(here.xyz, vec3f(xp.x - xm.x, yp.x - ym.x, zp.x - zm.x));
  }
  t_out[c.n] = t + moved + heat / (here.w * params.cv);
}
