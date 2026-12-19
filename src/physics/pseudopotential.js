// The pseudopotential interaction that separates liquid from vapor, with the term that makes the
// two densities thermodynamically consistent, and Guo's forcing term for the BGK collision; as
// the CPU reference and the WGSL kernels (src/sim/unrolled.js, collide_stream.wgsl) compute them.
//
// Each cell attracts its neighbours with the force F = -G psi(x) sum_i w_i psi(x + c_i) c_i (Shan
// & Chen 1993). Its continuum limit adds (G/2) psi² to the lattice's ideal-gas pressure rho cs²,
// so choosing psi from an equation of state gives the fluid that pressure (Yuan & Schaefer 2006).

import { CS2 } from "./cascaded.js";
import { C, W } from "./d3q19.js";
import { alpha, criticalPoint, kappa, pressure } from "./peng_robinson.js";

/**
 * Interaction strength. With psi built from an equation of state its size cancels out; only its
 * sign matters, negative so the square root in psi is real (Fei et al. 2020, Eq. 13).
 */
export const G = -1;

/**
 * The sigma that brings a flat interface's densities to the Maxwell construction's for the
 * papers' fluid: tuned at 0.86 Tc on the flat slab of tests/validation/flat_slab_test.js, where it
 * puts the vapor density within 0.2% (step 3a). Fei et al. 2020 give 0.102, which leaves the
 * slab's vapor 5.2% thin at 0.86 Tc and 20% thin at 0.75 Tc.
 */
export const SIGMA = 0.111;

/**
 * What the force is built from: the fluid, its temperature, and sigma, which tunes the coexisting
 * densities towards the Maxwell construction (cascaded collision only; SIGMA above). The
 * temperature is one value for the whole grid; a fluid with a temperature field
 * (src/sim/heated_fluid.js) takes each cell's own in its place.
 * @typedef {object} Phase
 * @property {import("./peng_robinson.js").Fluid} fluid
 * @property {number} temperature
 * @property {number} [sigma] 0 unless given
 */

/**
 * The pseudopotential that gives the lattice the Peng-Robinson pressure:
 * psi = sqrt(2 (p_EOS - rho cs²) / G) (Yuan & Schaefer 2006; Fei et al. 2020, Eq. 13, with c = 1).
 * Zero where the equation of state's pressure exceeds rho cs² (a liquid squeezed far beyond its
 * coexistence density), where no real psi exists.
 * @param {number} rho
 * @param {Phase} phase
 * @returns {number}
 */
export function psi(rho, { fluid, temperature }) {
  // alpha(T) takes sqrt(T / Tc): a temperature below zero, which only a run gone wrong reaches,
  // counts as zero (Gemini's review, 2026-12-17).
  const T = Math.max(0, temperature);
  return Math.sqrt(Math.max(0, 2 * (pressure(rho, T, fluid) - rho * CS2) / G));
}

/**
 * The equation of state at one temperature as the three numbers the GPU kernel needs:
 * p = rho rt / (1 - b rho) - aAlpha rho² / (1 + 2 b rho - b² rho²).
 * @param {Phase} phase
 * @returns {{ rt: number, aAlpha: number, b: number }}
 */
export function pressureConstants({ fluid, temperature }) {
  return {
    rt: fluid.R * temperature,
    aAlpha: fluid.a * alpha(temperature, fluid),
    b: fluid.b,
  };
}

/**
 * The equation of state as the numbers the GPU kernel needs to work the pressure out from a
 * cell's own temperature: p = rho r T / (1 - b rho) - a alpha(T) rho² / (1 + 2 b rho - b² rho²),
 * alpha(T) = [1 + kappa (1 - sqrt(T / tc))]².
 * @param {import("./peng_robinson.js").Fluid} fluid
 * @returns {{ r: number, a: number, kappa: number, tc: number }}
 */
export function fluidConstants(fluid) {
  return { r: fluid.R, a: fluid.a, kappa: kappa(fluid), tc: criticalPoint(fluid).Tc };
}

/**
 * The thermodynamic-consistency term eta of the cascaded forcing (Li, Luo & Li 2013's idea in the
 * form of Fei et al. 2020, Eq. 15): eta = 2 sigma |F_int|² / (psi² (1/s_b - 1/2)), added to the
 * force's diagonal second moments. It adds -2 G² sigma ∇·(|∇psi|² I) to the momentum equation,
 * which shifts the densities the interface settles at; sigma is tuned until they match Maxwell's.
 * (The paper writes the rate as s_e; it is the rate of the trace, this project's bulk rate.)
 * @param {number} sigma
 * @param {number} fx @param {number} fy @param {number} fz the interaction force alone
 * @param {number} psiHere psi of the cell
 * @param {number} bulkRate s_b
 * @returns {number}
 */
export function consistencyEta(sigma, fx, fy, fz, psiHere, bulkRate) {
  if (sigma === 0 || psiHere === 0) return 0;
  return 2 * sigma * (fx * fx + fy * fy + fz * fz) / (psiHere * psiHere * (1 / bulkRate - 0.5));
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
