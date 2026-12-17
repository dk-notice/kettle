// The Maxwell construction: the liquid and vapor densities that can coexist at a temperature
// below critical, and their shared (saturation) pressure. The two phases have equal pressure and
// equal chemical potential, which is the equal-area rule on the p-v loop (Maxwell 1875; as used
// for pseudopotential coexistence in Yuan & Schaefer 2006 and Li, Luo & Li 2013).
//
// Method: bracket the pressure between the loop's two turning points (the spinodals), find each
// phase's density at a trial pressure, and bisect on the pressure until the chemical potentials
// match. Slow but sure: no starting guess to get wrong, and it runs once per temperature.

import { chemicalPotential, criticalPoint, pressure } from "./peng_robinson.js";

/** @typedef {import("./peng_robinson.js").Fluid} Fluid */

/**
 * dp/drho at constant T, by central difference: the turning points only need to be bracketed,
 * not known exactly.
 * @param {number} rho @param {number} T @param {Fluid} fluid
 * @returns {number}
 */
function slope(rho, T, fluid) {
  const h = 1e-7 / fluid.b;
  return (pressure(rho + h, T, fluid) - pressure(rho - h, T, fluid)) / (2 * h);
}

/**
 * Bisection for a root of f between x0 and x1. Throws if f has the same sign at both ends, so a
 * bad bracket is an error rather than a quietly wrong answer.
 * @param {(x: number) => number} f @param {number} x0 @param {number} x1
 * @returns {number}
 */
function bisect(f, x0, x1) {
  let f0 = f(x0);
  const f1 = f(x1);
  if ((f0 > 0 && f1 > 0) || (f0 < 0 && f1 < 0)) {
    throw new Error(`no sign change between ${x0} and ${x1} (f = ${f0}, ${f1})`);
  }
  for (let i = 0; i < 200; i++) {
    const m = 0.5 * (x0 + x1);
    if (m === x0 || m === x1) break;
    const fm = f(m);
    if ((fm > 0) === (f0 > 0)) {
      x0 = m;
      f0 = fm;
    } else {
      x1 = m;
    }
  }
  return 0.5 * (x0 + x1);
}

/**
 * The spinodal densities: where the pressure stops rising with density (vapor side) and starts
 * again (liquid side). Between them the fluid is unstable.
 * @param {number} T @param {Fluid} fluid
 * @returns {{ vapor: number, liquid: number }}
 */
export function spinodals(T, fluid) {
  // Scan the slope for its most negative point, which lies between the two turning points.
  const rhoMax = 1 / fluid.b;
  const n = 4000;
  let iMin = 1;
  for (let i = 1; i < n; i++) {
    if (slope(rhoMax * i / n, T, fluid) < slope(rhoMax * iMin / n, T, fluid)) iMin = i;
  }
  const rhoMid = rhoMax * iMin / n;
  if (slope(rhoMid, T, fluid) >= 0) {
    // Either T >= Tc, or T is so close to Tc (within about 1e-7 of it) that the unstable region
    // is narrower than the scan's spacing.
    throw new Error(`no two-phase region found at T = ${T}: at or too near the critical point`);
  }
  const f = (/** @type {number} */ rho) => slope(rho, T, fluid);
  return {
    vapor: bisect(f, 1e-12 * rhoMax, rhoMid),
    // Stop short of 1/b by more than the slope's difference step, which would otherwise straddle
    // the pole there; the pressure is already steeply rising this close to it.
    liquid: bisect(f, rhoMid, rhoMax * (1 - 1e-4)),
  };
}

/**
 * Coexisting liquid and vapor densities and the saturation pressure at temperature T.
 * @param {number} T below the critical temperature
 * @param {Fluid} fluid
 * @returns {{ rhoL: number, rhoV: number, pSat: number }}
 */
export function coexistence(T, fluid) {
  if (!(T > 0 && T < criticalPoint(fluid).Tc)) {
    throw new Error(`coexistence needs 0 < T < Tc; got T = ${T}`);
  }
  const sp = spinodals(T, fluid);
  const rhoMax = 1 / fluid.b;
  /** @param {number} P @returns {{ rhoV: number, rhoL: number }} */
  const densitiesAt = (P) => ({
    rhoV: bisect((rho) => pressure(rho, T, fluid) - P, 0, sp.vapor),
    rhoL: bisect((rho) => pressure(rho, T, fluid) - P, sp.liquid, rhoMax * (1 - 1e-12)),
  });
  // Above the vapor turning point's pressure there is no vapor; below the liquid turning point's
  // (or zero, if that is negative) no liquid. Between them, raising the pressure raises the
  // vapor's chemical potential faster than the liquid's, so the difference has one root.
  let lo = Math.max(pressure(sp.liquid, T, fluid), 0);
  let hi = pressure(sp.vapor, T, fluid);
  const gap = (/** @type {number} */ P) => {
    const { rhoV, rhoL } = densitiesAt(P);
    return chemicalPotential(rhoV, T, fluid) - chemicalPotential(rhoL, T, fluid);
  };
  // If the liquid turning point's pressure is negative, the bracket's low end is zero, where the
  // vapor's chemical potential is -infinity. Far below Tc the saturation pressure can be many
  // decades smaller than the turning point's, so step down a decade at a time until the gap
  // changes sign, then bisect within that decade.
  if (lo === 0) {
    lo = hi;
    while (gap(lo) > 0) {
      hi = lo;
      lo /= 10;
      if (lo < 1e-300) throw new Error(`saturation pressure below 1e-300 at T = ${T}`);
    }
  }
  const pSat = bisect(gap, lo, hi);
  return { ...densitiesAt(pSat), pSat };
}
