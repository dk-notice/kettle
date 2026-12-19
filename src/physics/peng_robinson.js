// The Peng-Robinson equation of state in lattice units, as the pseudopotential boiling papers use
// it (Peng & Robinson 1976; in lattice form Yuan & Schaefer 2006, Eq. 9; Li, Yu & Luo 2022):
//
//   p = rho R T / (1 - b rho) - a alpha(T) rho² / (1 + 2 b rho - b² rho²)
//   alpha(T) = [1 + (0.37464 + 1.54226 omega - 0.26992 omega²)(1 - sqrt(T / Tc))]²
//
// With b fixed, a only scales the temperature and pressure: the densities at a given T/Tc depend
// on b and omega alone. So the papers' choices of a (1/49 to 3/49) all give the same liquid and
// vapor densities at 0.86 Tc. The coexisting densities themselves are in maxwell.js.

/**
 * The constants of one Peng-Robinson fluid. `omega` is the acentric factor, not the collision rate.
 * @typedef {object} Fluid
 * @property {number} a attraction
 * @property {number} b co-volume
 * @property {number} R gas constant
 * @property {number} omega acentric factor
 */

/** The papers' model fluid (Li, Yu & Luo 2022; Fei 2018; research/methods.md). */
export const PAPERS_FLUID = Object.freeze({ a: 2 / 49, b: 2 / 21, R: 1, omega: 0.344 });

// The critical point of Peng-Robinson in closed form. Setting dp/drho = d²p/drho² = 0 gives, for
// eta = b rho_c, the cubic eta³ + eta² + eta = 1/3, whose real root by Cardano's formula is below
// (Peng & Robinson 1976 give the resulting constants: Zc = 0.307, Omega_b = 0.07780,
// Omega_a = 0.45724).
const ETA_C = 1 / (1 + Math.cbrt(4 - Math.SQRT2 * 2) + Math.cbrt(4 + Math.SQRT2 * 2));
// T_c b R / a, from dp/drho = 0 at eta_c with alpha = 1: the derivative of the attraction term
// a eta² / (b² (1 + 2 eta - eta²)) balanced against R T / (b (1 - eta)²).
const TC_SCALED = 2 * ETA_C * (1 + ETA_C) * (1 - ETA_C) ** 2 / (1 + 2 * ETA_C - ETA_C ** 2) ** 2;

/**
 * Critical temperature, pressure and density.
 * @param {Fluid} fluid
 * @returns {{ Tc: number, pc: number, rhoC: number }}
 */
export function criticalPoint({ a, b, R }) {
  const Tc = TC_SCALED * a / (b * R);
  const rhoC = ETA_C / b;
  return { Tc, pc: pressureAtAlpha(rhoC, Tc, 1, { a, b, R }), rhoC };
}

/**
 * The temperature factor alpha(T) (Peng & Robinson 1976, Eq. 17-18).
 * @param {number} T
 * @param {Fluid} fluid
 * @returns {number}
 */
export function alpha(T, fluid) {
  const s = 1 + kappa(fluid) * (1 - Math.sqrt(T / criticalPoint(fluid).Tc));
  return s * s;
}

/**
 * The slope kappa of alpha(T) = [1 + kappa (1 - sqrt(T / Tc))]², from the acentric factor (Peng &
 * Robinson 1976, Eq. 18).
 * @param {Fluid} fluid
 * @returns {number}
 */
export function kappa(fluid) {
  return 0.37464 + 1.54226 * fluid.omega - 0.26992 * fluid.omega ** 2;
}

/**
 * Pressure for a given density and temperature.
 * @param {number} rho density, below 1/b
 * @param {number} T
 * @param {Fluid} fluid
 * @returns {number}
 */
export function pressure(rho, T, fluid) {
  return pressureAtAlpha(rho, T, alpha(T, fluid), fluid);
}

/**
 * @param {number} rho @param {number} T @param {number} al alpha(T)
 * @param {{ a: number, b: number, R: number }} fluid
 * @returns {number}
 */
function pressureAtAlpha(rho, T, al, { a, b, R }) {
  return rho * R * T / (1 - b * rho) - a * al * rho * rho / (1 + 2 * b * rho - b * b * rho * rho);
}

/**
 * Chemical potential per unit mass, up to a function of T alone (which cancels between phases at
 * one temperature): mu = f + p / rho, with the Helmholtz energy per mass f from integrating
 * Peng-Robinson's pressure over specific volume, f = -∫ p dv (Peng & Robinson 1976, Eq. 15 is the
 * same integral as a fugacity). Equal mu and equal p is the Maxwell equal-area rule.
 * @param {number} rho
 * @param {number} T
 * @param {Fluid} fluid
 * @returns {number}
 */
export function chemicalPotential(rho, T, fluid) {
  const { a, b, R } = fluid;
  const al = alpha(T, fluid);
  const v = 1 / rho;
  const s2 = Math.SQRT2;
  // p = R T / (v - b) - a alpha / (v² + 2 b v - b²); the second term by partial fractions, since
  // v² + 2 b v - b² = (v + b)² - 2 b².
  const f = -R * T * Math.log(v - b) +
    a * al / (2 * s2 * b) * Math.log((v + b - s2 * b) / (v + b + s2 * b));
  return f + pressureAtAlpha(rho, T, al, fluid) * v;
}

/**
 * The heat a unit of fluid takes up for each unit its volume grows by at a fixed temperature,
 * T (dp/dT) at constant density (from Maxwell's relation (ds/dv)_T = (dp/dT)_v). It is the
 * factor of the latent-heat term of the temperature equation, -(T / rho cv)(dp/dT) div u (Li et
 * al. 2015, Eq. 16), and its integral over the volume from saturated liquid to saturated vapor is
 * the latent heat. With alpha'(T) = -kappa s / sqrt(T Tc), s = 1 + kappa (1 - sqrt(T / Tc)):
 *
 *   T dp/dT = rho R T / (1 - b rho) + a kappa s sqrt(T / Tc) rho² / (1 + 2 b rho - b² rho²)
 *
 * Multiplied through by T it needs no division by sqrt(T), so it is finite down to T = 0.
 * @param {number} rho density, below 1/b
 * @param {number} T
 * @param {Fluid} fluid
 * @returns {number}
 */
export function heatOfExpansion(rho, T, fluid) {
  const { a, b, R } = fluid;
  const k = kappa(fluid);
  const root = Math.sqrt(T / criticalPoint(fluid).Tc);
  const s = 1 + k * (1 - root);
  return rho * R * T / (1 - b * rho) +
    a * k * s * root * rho * rho / (1 + 2 * b * rho - b * b * rho * rho);
}

/**
 * Internal energy per unit mass of a fluid with a constant specific heat cv, up to a constant:
 * du = cv dT + (T dp/dT - p) dv, integrated from the ideal gas (v to infinity) at T. For
 * Peng-Robinson T dp/dT - p = a (alpha - T alpha') / (v² + 2 b v - b²), and
 * alpha - T alpha' = s (1 + kappa), so
 *
 *   u = cv T + a s (1 + kappa) / (2 sqrt(2) b) ln((v + b - sqrt(2) b) / (v + b + sqrt(2) b))
 *
 * This is the energy the temperature equation with its latent-heat term conserves, but for the
 * heat friction makes and the energy of the interfaces.
 * @param {number} rho
 * @param {number} T
 * @param {Fluid} fluid
 * @param {number} cv
 * @returns {number}
 */
export function internalEnergy(rho, T, fluid, cv) {
  const { a, b } = fluid;
  const k = kappa(fluid);
  const s = 1 + k * (1 - Math.sqrt(T / criticalPoint(fluid).Tc));
  const v = 1 / rho;
  const s2 = Math.SQRT2;
  return cv * T +
    a * s * (1 + k) / (2 * s2 * b) * Math.log((v + b - s2 * b) / (v + b + s2 * b));
}
