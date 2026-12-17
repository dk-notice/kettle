// Slow CPU copy of one D3Q19 BGK collide-and-stream step on a periodic grid, with or without the
// pseudopotential force, to check the GPU kernels in src/sim/collide_stream.js against.
//
// The state is the populations a cell sees after streaming and before collision ("post-stream"),
// laid out direction by direction: f[i * cells + n], with n = x + nx * (y + ny * z). This is the
// form both GPU schemes read back to, whatever their own memory layout.
//
// Arithmetic is in float64 and rounded to float32 when stored; the GPU computes in float32
// throughout, so the match is to a relative tolerance, not bit for bit (docs/plan.md, Part 1).

import { C, equilibrium, Q } from "../physics/d3q19.js";
import { guoSource, interactionWeight, psiStandIn } from "../physics/pseudopotential.js";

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
 * Density and the pseudopotential force on every cell, from post-stream populations: the force
 * is F = -G psi(x) sum_i w_i psi(x + c_i) c_i (Shan & Chen 1993; Li et al. 2016 review, Eq. 75).
 * @param {Float32Array} f @param {Dims} dims @param {number} g interaction strength G
 * @returns {{ rho: Float64Array, force: Float64Array }} force as [fx, fy, fz] per cell
 */
function densityAndForce(f, dims, g) {
  const cells = dims.nx * dims.ny * dims.nz;
  const rho = new Float64Array(cells);
  for (let i = 0; i < Q; i++) {
    for (let n = 0; n < cells; n++) rho[n] += f[i * cells + n];
  }
  const psi = rho.map(psiStandIn);
  const force = new Float64Array(3 * cells);
  if (g === 0) return { rho, force };
  for (let n = 0; n < cells; n++) {
    for (let i = 1; i < Q; i++) {
      const [cx, cy, cz] = C[i];
      const p = interactionWeight(i) * psi[shifted(dims, n, cx, cy, cz)];
      force[3 * n] += p * cx;
      force[3 * n + 1] += p * cy;
      force[3 * n + 2] += p * cz;
    }
    for (let k = 0; k < 3; k++) force[3 * n + k] *= -g * psi[n];
  }
  return { rho, force };
}

/**
 * Velocity and density of every cell, as the GPU's flow buffer holds them: [ux, uy, uz, rho],
 * with u = (j + F/2) / rho (Guo et al. 2002; Li et al. 2016 review, Eq. 26).
 * @param {Float32Array} f post-stream populations
 * @param {Dims} dims
 * @param {number} [g] interaction strength G; 0 for no force
 * @returns {Float32Array}
 */
export function flowOf(f, dims, g = 0) {
  const cells = dims.nx * dims.ny * dims.nz;
  const { rho, force } = densityAndForce(f, dims, g);
  const flow = new Float32Array(4 * cells);
  for (let n = 0; n < cells; n++) {
    for (let k = 0; k < 3; k++) {
      let j = 0;
      for (let i = 0; i < Q; i++) j += f[i * cells + n] * C[i][k];
      flow[4 * n + k] = (j + force[3 * n + k] / 2) / rho[n];
    }
    flow[4 * n + 3] = rho[n];
  }
  return flow;
}

/**
 * One time step: collide every cell towards its BGK equilibrium, with Guo's forcing term when the
 * pseudopotential force is on (Li et al. 2016 review, Eq. 25), then stream each population to the
 * neighbour in its direction, wrapping round the grid's edges.
 * @param {Float32Array} f post-stream populations before the step
 * @param {Dims} dims grid size
 * @param {number} omega relaxation rate 1/tau
 * @param {number} [g] interaction strength G; 0 for no force
 * @returns {Float32Array} post-stream populations after the step
 */
export function collideAndStream(f, dims, omega, g = 0) {
  const cells = dims.nx * dims.ny * dims.nz;
  const flow = flowOf(f, dims, g);
  const { force } = densityAndForce(f, dims, g);
  const next = new Float32Array(f.length);
  for (let n = 0; n < cells; n++) {
    const ux = flow[4 * n], uy = flow[4 * n + 1], uz = flow[4 * n + 2], rho = flow[4 * n + 3];
    const fx = force[3 * n], fy = force[3 * n + 1], fz = force[3 * n + 2];
    for (let i = 0; i < Q; i++) {
      const fi = f[i * cells + n];
      const post = fi + omega * (equilibrium(i, rho, ux, uy, uz) - fi) +
        (1 - omega / 2) * guoSource(i, ux, uy, uz, fx, fy, fz);
      next[i * cells + shifted(dims, n, ...C[i])] = post;
    }
  }
  return next;
}
