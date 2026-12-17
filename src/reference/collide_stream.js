// Slow CPU copy of one D3Q19 BGK collide-and-stream step on a periodic grid, to check the GPU
// kernels in src/sim/collide_stream.js against.
//
// The state is the populations a cell sees after streaming and before collision ("post-stream"),
// laid out direction by direction: f[i * cells + n], with n = x + nx * (y + ny * z). This is the
// form both GPU schemes read back to, whatever their own memory layout.
//
// Arithmetic is in float64 and rounded to float32 when stored; the GPU computes in float32
// throughout, so the match is to a relative tolerance, not bit for bit (docs/plan.md, Part 1).

import { C, equilibrium, Q } from "../physics/d3q19.js";

/** @typedef {{ nx: number, ny: number, nz: number }} Dims */

/**
 * One time step: collide every cell towards its BGK equilibrium, then stream each population to
 * the neighbour in its direction, wrapping round the grid's edges.
 * @param {Float32Array} f post-stream populations before the step
 * @param {Dims} dims grid size
 * @param {number} omega relaxation rate 1/tau
 * @returns {Float32Array} post-stream populations after the step
 */
export function collideAndStream(f, { nx, ny, nz }, omega) {
  const cells = nx * ny * nz;
  const next = new Float32Array(f.length);
  for (let z = 0; z < nz; z++) {
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        const n = x + nx * (y + ny * z);
        let rho = 0, jx = 0, jy = 0, jz = 0;
        for (let i = 0; i < Q; i++) {
          const fi = f[i * cells + n];
          rho += fi;
          jx += fi * C[i][0];
          jy += fi * C[i][1];
          jz += fi * C[i][2];
        }
        const ux = jx / rho, uy = jy / rho, uz = jz / rho;
        for (let i = 0; i < Q; i++) {
          const fi = f[i * cells + n];
          const post = fi + omega * (equilibrium(i, rho, ux, uy, uz) - fi);
          const tx = (x + C[i][0] + nx) % nx;
          const ty = (y + C[i][1] + ny) % ny;
          const tz = (z + C[i][2] + nz) % nz;
          next[i * cells + tx + nx * (ty + ny * tz)] = post;
        }
      }
    }
  }
  return next;
}
