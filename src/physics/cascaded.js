// The cascaded (central-moment) collision on D3Q19 with its consistent forcing scheme, as Fei, Luo
// & Li 2018 define it ("Three-dimensional cascaded lattice Boltzmann method: improved
// implementation and consistent forcing scheme", PRE 97, 053309; arXiv 1801.04586), Appendix A.
//
// A cell's 19 populations are turned into 19 central moments: sums of f_i (c_i - u)^m..., moments
// taken in the frame moving with the fluid. Each moment relaxes towards its equilibrium at its own
// rate, the force enters as moments of its own, and the populations are rebuilt from the result.
// Relaxing in the moving frame is what makes the model stable at low viscosity.
//
// This file holds the definition as plain numbers: the moment set, the relaxation rates, the
// collision of the central moments, and the matrices that move between populations and raw
// moments. The CPU copy (src/reference/) and the generated WGSL (src/sim/unrolled.js) both follow
// it, by different routes, so a test comparing them checks both.

import { C, Q } from "./d3q19.js";

/** Lattice sound speed squared. */
export const CS2 = 1 / 3;

/**
 * Exponents [m, n, p] of the central moments k̃_mnp = Σ f_i (cx - ux)^m (cy - uy)^n (cz - uz)^p, in
 * the order of Fei 2018, Eq. A2. (The paper's tenth entry reads k̃020 twice; the second is k̃002,
 * as Eq. 12 and the relaxation matrix A3 show.)
 * @type {ReadonlyArray<readonly [number, number, number]>}
 */
export const MOMENTS = [
  [0, 0, 0],
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
  [1, 1, 0],
  [1, 0, 1],
  [0, 1, 1],
  [2, 0, 0],
  [0, 2, 0],
  [0, 0, 2],
  [1, 2, 0],
  [1, 0, 2],
  [2, 1, 0],
  [2, 0, 1],
  [0, 1, 2],
  [0, 2, 1],
  [2, 2, 0],
  [2, 0, 2],
  [0, 2, 2],
];

/**
 * Relaxation rates of the moment groups (Fei 2018, Eq. A3).
 * @typedef {object} Rates
 * @property {number} shear s_ν, of the off-diagonal second moments and the normal-stress
 *   differences: kinematic viscosity ν = (1/s_ν - 1/2) c_s²
 * @property {number} bulk s_b, of the trace k̃200 + k̃020 + k̃002: bulk viscosity
 *   ξ = (2/3)(1/s_b - 1/2) c_s²
 * @property {number} third s_3, of the six third-order moments
 * @property {number} fourth s_4, of the three fourth-order moments
 */

/**
 * The rates for a shear rate omega, the others 1 unless given, as Fei 2018 sets them in its tests
 * ("unless otherwise specified ... set to be 1.0", Sec. III).
 * @param {number} omega shear relaxation rate, 1/tau
 * @param {Partial<Omit<Rates, "shear">>} [others]
 * @returns {Rates}
 */
export function ratesFor(omega, others = {}) {
  return { shear: omega, bulk: 1, third: 1, fourth: 1, ...others };
}

/**
 * Kinematic viscosity of a shear relaxation rate, ν = (1/ω - 1/2) c_s², and back.
 * @param {number} omega @returns {number}
 */
export function viscosityOf(omega) {
  return (1 / omega - 0.5) * CS2;
}

/** @param {number} nu kinematic viscosity, lattice units @returns {number} shear rate ω */
export function omegaFor(nu) {
  return 1 / (nu / CS2 + 0.5);
}

/**
 * A vapor viscosity apart from the liquid's: the viscosity follows the density in a straight
 * line from `nu` at `rhoVapor` to the liquid's own (the lattice's omega) at `rhoLiquid`, and
 * stays at either end beyond. Li et al. 2015 (Sec. 3.1) give their liquid 0.1 and their vapor
 * 0.5/3 without saying what lies between; a straight line in the density is the usual choice.
 * @typedef {object} VaporViscosity
 * @property {number} nu the vapor's kinematic viscosity
 * @property {number} rhoVapor the density that has it
 * @property {number} rhoLiquid the density that has the liquid's
 */

/**
 * The shear relaxation rate of a cell of density rho: omega itself, or with a vapor viscosity
 * the rate of the viscosity at that density.
 * @param {number} omega the liquid's shear rate
 * @param {number} rho
 * @param {VaporViscosity} [vapor]
 * @returns {number}
 */
export function shearRateAt(omega, rho, vapor) {
  if (!vapor) return omega;
  const { nu, rhoVapor, rhoLiquid } = vapor;
  const perRho = (viscosityOf(omega) - nu) / (rhoLiquid - rhoVapor);
  return omegaFor(nu + perRho * (Math.min(Math.max(rho, rhoVapor), rhoLiquid) - rhoVapor));
}

/**
 * Equilibrium central moments: those of the continuous Maxwell-Boltzmann distribution (Fei 2018,
 * Eq. A5): ρ, then ρc_s² on the diagonal second moments, ρc_s⁴ on the fourth, zero elsewhere.
 * @param {number} rho
 * @returns {number[]}
 */
export function centralEquilibrium(rho) {
  return MOMENTS.map(([m, n, p]) => {
    const order = m + n + p;
    if (order === 0) return rho;
    if (order === 2 && (m === 2 || n === 2 || p === 2)) return rho * CS2;
    if (order === 4) return rho * CS2 * CS2;
    return 0;
  });
}

/**
 * The force in central-moment space (Fei 2018, Eq. A6): F on the first moments, and F_a c_s² on
 * each third moment, where a is the axis whose exponent is 1 (k̃120 and k̃102 take F_x). With the
 * pseudopotential force, eta on the three diagonal second moments (Fei et al. 2020, Eq. 14; eta is
 * consistencyEta in pseudopotential.js).
 * @param {number} fx @param {number} fy @param {number} fz
 * @param {number} [eta]
 * @returns {number[]}
 */
export function centralForce(fx, fy, fz, eta = 0) {
  const f = [fx, fy, fz];
  return MOMENTS.map((e) => {
    const order = e[0] + e[1] + e[2];
    if (order === 1) return f[e.indexOf(1)];
    if (order === 2 && e.includes(2)) return eta;
    if (order === 3) return f[e.indexOf(1)] * CS2;
    return 0;
  });
}

/**
 * The collision in central-moment space (Fei 2018, Eq. 5):
 * k̃* = (I - S) k̃ + S k̃eq + (I - S/2) C, with S block-diagonal: the three diagonal second moments
 * relax as their trace (rate s_b) and their differences from a third of it (rate s_ν). The
 * conserved density keeps its value; the first moments relax at rate 1, which leaves them at F/2.
 * @param {ReadonlyArray<number>} k central moments, in MOMENTS order
 * @param {number} rho density
 * @param {readonly [number, number, number]} force
 * @param {Rates} rates
 * @param {number} [eta] the pseudopotential force's consistency term, 0 unless given
 * @returns {number[]} post-collision central moments
 */
export function collideCentral(k, rho, force, rates, eta = 0) {
  const eq = centralEquilibrium(rho);
  const src = centralForce(...force, eta);
  /** @param {number} j @param {number} s */
  const relax = (j, s) => (1 - s) * k[j] + s * eq[j] + (1 - s / 2) * src[j];
  const rate = [1, 1, 1, 1, ...Array(3).fill(rates.shear), 0, 0, 0, ...Array(6).fill(rates.third)]
    .concat(Array(3).fill(rates.fourth));
  const post = k.map((_, j) => relax(j, rate[j]));
  // Diagonal second moments, k̃200, k̃020, k̃002 at 7, 8, 9: trace and deviatoric parts.
  const trace = k[7] + k[8] + k[9];
  const tracePost = (1 - rates.bulk) * trace + rates.bulk * (eq[7] + eq[8] + eq[9]) +
    (1 - rates.bulk / 2) * (src[7] + src[8] + src[9]);
  for (const j of [7, 8, 9]) {
    post[j] = tracePost / 3 + (1 - rates.shear) * (k[j] - trace / 3);
  }
  post[0] = rho;
  return post;
}

/**
 * The raw-moment matrix M (Fei 2018, Eq. 4 and A4, in this project's direction order):
 * M[j][i] = cx^m cy^n cz^p for moment j and direction i, so raw moments are M f.
 * @returns {number[][]}
 */
export function rawMomentMatrix() {
  return MOMENTS.map(([m, n, p]) => C.map(([x, y, z]) => x ** m * y ** n * z ** p));
}

/**
 * The inverse of a square matrix, by Gauss-Jordan elimination with partial pivoting, in float64.
 * @param {ReadonlyArray<ReadonlyArray<number>>} a
 * @returns {number[][]}
 */
export function inverse(a) {
  const n = a.length;
  const m = a.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r;
    }
    if (Math.abs(m[pivot][col]) < 1e-12) throw new Error("matrix is singular");
    [m[col], m[pivot]] = [m[pivot], m[col]];
    const p = m[col][col];
    for (let c = 0; c < 2 * n; c++) m[col][c] /= p;
    for (let r = 0; r < n; r++) {
      if (r === col || m[r][col] === 0) continue;
      const factor = m[r][col];
      for (let c = 0; c < 2 * n; c++) m[r][c] -= factor * m[col][c];
    }
  }
  return m.map((row) => row.slice(n));
}

/**
 * The populations from raw moments: M⁻¹, its entries rounded to the nearest 1/64 (they are exact
 * small fractions; rounding removes float64 noise from the generated constants).
 * @returns {number[][]}
 */
export function populationsFromRaw() {
  return inverse(rawMomentMatrix()).map((row) => row.map((v) => Math.round(v * 64) / 64));
}

/** @param {number} n @param {number} k @returns {number} binomial coefficient C(n, k) */
function choose(n, k) {
  let c = 1;
  for (let i = 1; i <= k; i++) c = c * (n - k + i) / i;
  return c;
}

/**
 * One term of a binomial shift between raw and central moments.
 * @typedef {object} ShiftTerm
 * @property {number} coefficient
 * @property {[number, number, number]} power powers of ux, uy, uz
 * @property {number} from index into MOMENTS of the moment it multiplies
 */

/**
 * The binomial shift of moment j (Fei 2018, Eq. 15 and its shift matrix N): with sign -1, a central
 * moment from raw ones, k̃_mnp = Σ C(m,a) C(n,b) C(p,c) (-ux)^(m-a) (-uy)^(n-b) (-uz)^(p-c) k_abc;
 * with sign +1, a raw moment from central ones, the same sum with +u. The moment set is closed
 * downwards (every k_abc with a ≤ m, b ≤ n, c ≤ p is in it), so the sum needs no other moments.
 * @param {number} j @param {1 | -1} sign
 * @returns {ShiftTerm[]}
 */
export function shiftTerms(j, sign) {
  const [m, n, p] = MOMENTS[j];
  /** @type {ShiftTerm[]} */
  const terms = [];
  for (let a = 0; a <= m; a++) {
    for (let b = 0; b <= n; b++) {
      for (let c = 0; c <= p; c++) {
        const from = MOMENTS.findIndex(([x, y, z]) => x === a && y === b && z === c);
        if (from < 0) throw new Error(`moment ${[a, b, c]} is not in the set`);
        const power = /** @type {[number, number, number]} */ ([m - a, n - b, p - c]);
        const coefficient = choose(m, a) * choose(n, b) * choose(p, c) *
          sign ** (power[0] + power[1] + power[2]);
        terms.push({ coefficient, power, from });
      }
    }
  }
  return terms;
}

/** Number of central moments, equal to the number of directions. */
export const MOMENT_COUNT = MOMENTS.length;
if (MOMENT_COUNT !== Q) throw new Error("the cascaded moment set must match the velocity set");
