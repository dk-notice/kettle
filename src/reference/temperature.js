// Slow CPU copies of the two temperature updates (src/sim/temperature.js) on a periodic grid, to
// check the GPU kernels against. The flow field is vec4(u, rho) per cell, as the GPU's.

import { C, Q, W } from "../physics/d3q19.js";
import { C7, omegaForDiffusivity, Q7, temperatureEquilibrium } from "../physics/d3q7.js";
import { heatOfExpansion } from "../physics/peng_robinson.js";
import { interactionWeight } from "../physics/pseudopotential.js";

/** @typedef {{ nx: number, ny: number, nz: number }} Dims */

/**
 * The cell one step from cell n along (dx, dy, dz), wrapping round the grid's edges.
 * @param {Dims} dims @param {number} n @param {number} dx @param {number} dy @param {number} dz
 * @returns {number}
 */
function shifted({ nx, ny, nz }, n, dx, dy, dz) {
  const x = n % nx, y = Math.floor(n / nx) % ny, z = Math.floor(n / (nx * ny));
  return (x + dx + nx) % nx + nx * ((y + dy + ny) % ny + ny * ((z + dz + nz) % nz));
}

/**
 * One D3Q7 step: relax each cell towards w_i T (1 + c_i . u / cs²), then stream.
 * @param {Float32Array} g post-stream populations, g[i * cells + n]
 * @param {Float32Array} flow vec4(u, rho) per cell
 * @param {Dims} dims
 * @param {number} kappa thermal diffusivity
 * @returns {Float32Array} post-stream populations after the step
 */
export function d3q7Step(g, flow, dims, kappa) {
  const cells = dims.nx * dims.ny * dims.nz;
  const omega = omegaForDiffusivity(kappa);
  const next = new Float32Array(g.length);
  for (let n = 0; n < cells; n++) {
    let t = 0;
    for (let i = 0; i < Q7; i++) t += g[i * cells + n];
    const [ux, uy, uz] = flow.subarray(4 * n, 4 * n + 3);
    for (let i = 0; i < Q7; i++) {
      const gi = g[i * cells + n];
      const post = gi + omega * (temperatureEquilibrium(i, t, ux, uy, uz) - gi);
      next[i * cells + shifted(dims, n, ...C7[i])] = post;
    }
  }
  return next;
}

/**
 * One explicit finite-difference step with central differences:
 * T' = T - u . grad T + div(lambda grad T) / (rho cv) - (T / rho cv)(dp/dT) div u (Li et al.
 * 2015, Eq. 16), with lambda = conduction.lambda + conduction.lambdaPerRho * rho. The
 * conduction is the sum over a cell's six faces of the heat crossing each; a face between two
 * fluid cells conducts with the harmonic mean of theirs (Patankar 1980, section 4.2-3).
 *
 * A solid cell keeps its temperature and is a wall halfway to its fluid neighbours, held at that
 * temperature, or insulating. Every term but the last is a difference of temperatures, so `t`
 * may as well be the temperatures less a reference, as the GPU holds them.
 *
 * What the flow carries is taken to second order in time (Lax & Wendroff 1960), -u . grad T +
 * (1/2) (u . grad)² T, over the 18 neighbours of the flow's lattice, except in a cell with a solid
 * neighbour among them: there -u . grad T over the six along the axes.
 *
 * The last term, the latent heat, is there only with `latent`: fluid that expands cools and fluid
 * that is squeezed warms, by T (dp/dT) of the equation of state for each unit of div u. It needs
 * the temperature itself, so it adds the reference back (and counts a temperature below zero as
 * zero, as the equation of state does). div u is sum_i w_i c_i . u(x + c_i) over the 18
 * neighbours and weights of the pseudopotential force, so the two agree about where the fluid
 * spreads; a solid neighbour's velocity is the mirror of the cell's own, which puts the flow's
 * wall, where nothing crosses, halfway between them.
 * @param {Float32Array} t temperature per cell
 * @param {Float32Array} flow vec4(u, rho) per cell; solid cells' are not read
 * @param {Dims} dims
 * @param {{ cv: number, lambda?: number, lambdaPerRho?: number }} conduction
 * @param {ArrayLike<number>} [solid] 0 where a cell is fluid, 1 where it is a wall held at its
 *   temperature, 2 where it is an insulating wall, 3 where it is fluid at the open
 *   edge, kept at its temperature (HELD, INSULATING and OPEN in src/sim/temperature.js); no walls unless given
 * @param {{ fluid: import("../physics/peng_robinson.js").Fluid, reference: number }} [latent]
 *   the fluid whose equation of state gives the latent heat, and what `t` is held less; no
 *   latent-heat term unless given
 * @returns {Float32Array}
 */
export function finiteDifferenceStep(t, flow, dims, conduction, solid, latent) {
  const { cv, lambda = 0, lambdaPerRho = 0 } = conduction;
  const cells = dims.nx * dims.ny * dims.nz;
  const next = new Float32Array(cells);
  const f = Math.fround;
  /** @param {number} n a wall to its neighbours; the open edge is not */
  const wall = (n) => solid !== undefined && solid[n] !== 0 && solid[n] !== 3;
  /** @param {number} n */
  const conductivity = (n) => f(lambda + lambdaPerRho * flow[4 * n + 3]);
  for (let n = 0; n < cells; n++) {
    if (solid?.[n]) {
      next[n] = t[n];
      continue;
    }
    const here = conductivity(n);
    let advect = 0, heat = 0;
    for (let k = 0; k < 3; k++) {
      const d = [0, 0, 0];
      d[k] = 1;
      /** @type {number[]} the temperatures to difference against, forward and back */
      const seen = [];
      for (const side of [1, -1]) {
        const m = shifted(dims, n, side * d[0], side * d[1], side * d[2]);
        let there = t[m], face = here;
        if (wall(m)) {
          there = solid?.[m] === 2 ? t[n] : 2 * t[m] - t[n];
        } else {
          const other = conductivity(m);
          face = 2 * here * other / (here + other);
        }
        seen.push(there);
        heat += face * (there - t[n]);
      }
      advect += flow[4 * n + k] * (seen[0] - seen[1]) / 2;
    }
    const around = C.slice(1).map((c) => shifted(dims, n, ...c));
    if (!around.some(wall)) {
      // The gradient and the matrix of second derivatives of the lattice's own neighbours,
      // sum w c T / cs² and sum w c c (T' - T) / cs⁴ less its trace's share; their products with u.
      const u = flow.subarray(4 * n, 4 * n + 3);
      let first = 0, along = 0, laplacian = 0;
      around.forEach((m, k) => {
        const w = W[k + 1], cu = C[k + 1].reduce((s, c, a) => s + c * u[a], 0);
        first += 3 * w * cu * t[m];
        along += 9 * w * cu * cu * (t[m] - t[n]);
        laplacian += 6 * w * (t[m] - t[n]);
      });
      const uu = u[0] ** 2 + u[1] ** 2 + u[2] ** 2;
      advect = first - (along - uu * laplacian / 2) / 2;
    }
    if (latent) {
      let divergence = 0;
      for (let i = 1; i < Q; i++) {
        const m = shifted(dims, n, ...C[i]);
        const sign = wall(m) ? -1 : 1, from = wall(m) ? n : m;
        for (let k = 0; k < 3; k++) {
          divergence += interactionWeight(i) * C[i][k] * sign * flow[4 * from + k];
        }
      }
      const T = Math.max(latent.reference + t[n], 0);
      heat -= heatOfExpansion(flow[4 * n + 3], T, latent.fluid) * divergence;
    }
    next[n] = t[n] - advect + heat / (flow[4 * n + 3] * cv);
  }
  return next;
}
