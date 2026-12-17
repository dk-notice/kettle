// Slow CPU copies of the two temperature updates (src/sim/temperature.js) on a periodic grid, to
// check the GPU kernels against. Both are cost stand-ins without the latent-heat term (see
// temperature.wgsl). The flow field is vec4(u, rho) per cell, as the GPU's.

import { C7, omegaForDiffusivity, Q7, temperatureEquilibrium } from "../physics/d3q7.js";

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
 * One finite-difference step, explicit Euler with central differences:
 * T' = T - u . grad T + kappa lap T (Li et al. 2015, Eq. 16, without the latent-heat term).
 * @param {Float32Array} t temperature per cell
 * @param {Float32Array} flow vec4(u, rho) per cell
 * @param {Dims} dims
 * @param {number} kappa thermal diffusivity
 * @returns {Float32Array}
 */
export function finiteDifferenceStep(t, flow, dims, kappa) {
  const cells = dims.nx * dims.ny * dims.nz;
  const next = new Float32Array(cells);
  for (let n = 0; n < cells; n++) {
    let advect = 0, lap = -6 * t[n];
    for (let k = 0; k < 3; k++) {
      const d = [0, 0, 0];
      d[k] = 1;
      const plus = t[shifted(dims, n, d[0], d[1], d[2])];
      const minus = t[shifted(dims, n, -d[0], -d[1], -d[2])];
      advect += flow[4 * n + k] * (plus - minus) / 2;
      lap += plus + minus;
    }
    next[n] = t[n] - advect + kappa * lap;
  }
  return next;
}
