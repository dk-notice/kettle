// The pseudopotential interaction and Guo's forcing term, as the CPU reference and the WGSL
// kernels (src/sim/unrolled.js, collide_stream.wgsl) both compute them.
//
// The pseudopotential here is a cost stand-in: the original Shan-Chen form, psi = 1 - exp(-rho)
// (Shan & Chen 1993). Step 2 replaces it with the one that gives the Peng-Robinson equation of
// state, which also reads the temperature. The force pass costs the same memory traffic either
// way, which is what step 1 measures.

import { C, W } from "./d3q19.js";

/**
 * Stand-in pseudopotential (Shan & Chen 1993, with rho0 = 1).
 * @param {number} rho
 * @returns {number}
 */
export function psiStandIn(rho) {
  return 1 - Math.exp(-rho);
}

/**
 * Weight of direction i in the interaction force sum: 1/6 along the axes, 1/12 along the
 * diagonals for D3Q19 nearest-neighbour interactions, which is 3 times the lattice weight.
 * @param {number} i
 * @returns {number}
 */
export function interactionWeight(i) {
  return 3 * W[i];
}

/**
 * Guo's forcing term for direction i, without its (1 - omega/2) factor (Guo, Zheng & Shi 2002, as
 * written in Li et al. 2016 review, Eq. 25, with cs² = 1/3):
 * w_i [3 (c_i - u) . F + 9 (c_i . u)(c_i . F)].
 * @param {number} i
 * @param {number} ux @param {number} uy @param {number} uz velocity, (j + F/2) / rho (Eq. 26)
 * @param {number} fx @param {number} fy @param {number} fz force
 * @returns {number}
 */
export function guoSource(i, ux, uy, uz, fx, fy, fz) {
  const [cx, cy, cz] = C[i];
  const cu = cx * ux + cy * uy + cz * uz;
  const cf = cx * fx + cy * fy + cz * fz;
  return W[i] * (3 * ((cx - ux) * fx + (cy - uy) * fy + (cz - uz) * fz) + 9 * cu * cf);
}
