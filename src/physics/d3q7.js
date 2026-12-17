// The D3Q7 velocity set, for the temperature carried as a lattice: rest plus the six axis
// directions, in opposite pairs like D3Q19 (direction i + 1 reverses odd direction i).
//
// Weights 1/4 at rest and 1/8 on each axis, so the lattice sound speed squared is 1/4. This is a
// common choice for advection-diffusion on D3Q7; the thermal diffusivity is
// kappa = cs² (tau - 1/2) (the temperature-based model in Li et al. 2016 review, Eq. 66 and below).

/** Lattice velocities [cx, cy, cz] of the 7 directions. @type {ReadonlyArray<[number, number, number]>} */
export const C7 = [
  [0, 0, 0],
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

/** Weights. @type {ReadonlyArray<number>} */
export const W7 = C7.map((_, i) => (i === 0 ? 1 / 4 : 1 / 8));

/** The direction opposite each direction. @type {ReadonlyArray<number>} */
export const OPPOSITE7 = C7.map((_, i) => (i === 0 ? 0 : i % 2 === 1 ? i + 1 : i - 1));

/** Sound speed squared of this set. */
export const CS2_7 = 1 / 4;

/** Number of directions. */
export const Q7 = 7;

/**
 * Relaxation rate that gives thermal diffusivity kappa (lattice units).
 * @param {number} kappa
 * @returns {number}
 */
export function omegaForDiffusivity(kappa) {
  return 1 / (kappa / CS2_7 + 0.5);
}

/**
 * Equilibrium of direction i for temperature T carried by velocity u: first order in u, which is
 * all advection-diffusion needs.
 * @param {number} i @param {number} T @param {number} ux @param {number} uy @param {number} uz
 * @returns {number}
 */
export function temperatureEquilibrium(i, T, ux, uy, uz) {
  const [cx, cy, cz] = C7[i];
  return W7[i] * T * (1 + (cx * ux + cy * uy + cz * uz) / CS2_7);
}
