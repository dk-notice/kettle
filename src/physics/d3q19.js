// The D3Q19 velocity set: 19 directions, each a lattice velocity and a weight.
//
// Ordered in opposite pairs, as in FluidX3D (Lehmann 2022): direction 0 is rest, and for every odd
// i, direction i + 1 is the reverse of i. The in-place Esoteric Pull scheme (src/sim/) relies on
// this order; so does OPPOSITE below.

/** Lattice velocities [cx, cy, cz] of the 19 directions. @type {ReadonlyArray<[number, number, number]>} */
export const C = [
  [0, 0, 0],
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
  [1, 1, 0],
  [-1, -1, 0],
  [1, 0, 1],
  [-1, 0, -1],
  [0, 1, 1],
  [0, -1, -1],
  [1, -1, 0],
  [-1, 1, 0],
  [1, 0, -1],
  [-1, 0, 1],
  [0, 1, -1],
  [0, -1, 1],
];

/** Weights: 1/3 at rest, 1/18 along the axes, 1/36 along the diagonals. @type {ReadonlyArray<number>} */
export const W = C.map(([x, y, z]) => {
  const len2 = x * x + y * y + z * z;
  return len2 === 0 ? 1 / 3 : len2 === 1 ? 1 / 18 : 1 / 36;
});

/** The direction opposite each direction. @type {ReadonlyArray<number>} */
export const OPPOSITE = C.map((_, i) => (i === 0 ? 0 : i % 2 === 1 ? i + 1 : i - 1));

/** Number of directions. */
export const Q = 19;

/**
 * BGK equilibrium of direction i for density rho and velocity u, to second order in u.
 * The standard lattice BGK equilibrium with sound speed squared 1/3 (Qian, d'Humières &
 * Lallemand 1992), written out in Li et al. 2016 (multiphase LB review), Eq. 9.
 * @param {number} i direction
 * @param {number} rho density
 * @param {number} ux @param {number} uy @param {number} uz velocity
 * @returns {number}
 */
export function equilibrium(i, rho, ux, uy, uz) {
  const [cx, cy, cz] = C[i];
  const cu = cx * ux + cy * uy + cz * uz;
  const uu = ux * ux + uy * uy + uz * uz;
  return W[i] * rho * (1 + 3 * cu + 4.5 * cu * cu - 1.5 * uu);
}
