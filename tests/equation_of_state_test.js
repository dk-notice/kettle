// The Peng-Robinson equation of state and its Maxwell construction (docs/features/equation-of-state.md),
// against the values the pseudopotential boiling papers publish for their model fluid
// (research/validation.md, "Reference model fluid"; research/methods.md).

import { coexistence } from "../src/physics/maxwell.js";
import {
  chemicalPotential,
  criticalPoint,
  heatOfExpansion,
  internalEnergy,
  PAPERS_FLUID,
  pressure,
} from "../src/physics/peng_robinson.js";

/**
 * Fail unless |found - expected| <= tolerance.
 * @param {string} what @param {number} found @param {number} expected @param {number} tolerance
 */
function near(what, found, expected, tolerance) {
  if (!(Math.abs(found - expected) <= tolerance)) {
    throw new Error(`${what}: expected ${expected} ± ${tolerance}, found ${found}`);
  }
}

Deno.test("the critical point is where the pressure curve turns flat, at the published Tc and pc", () => {
  // Fei 2018 and Gabbana et al. 2025 give Tc = 0.07292, pc = 0.05957 for a = 2/49, b = 2/21
  // (research/methods.md); Peng & Robinson 1976 give the critical compressibility 0.307. The
  // papers work pc out from Peng-Robinson's constant rounded to 0.0778 (pc = 0.0778 R Tc / b =
  // 0.059568); the exact constant gives 0.059565, hence 1e-5 rather than half the last digit.
  const { Tc, pc, rhoC } = criticalPoint(PAPERS_FLUID);
  near("Tc", Tc, 0.07292, 0.000005);
  near("pc", pc, 0.05957, 0.00001);
  near("Zc = pc / (rhoC R Tc)", pc / (rhoC * Tc), 0.3074, 0.00005);
  // At the critical point both dp/drho and d²p/drho² vanish (relative to pc/rhoC).
  const h = 1e-3 * rhoC;
  const p = (/** @type {number} */ rho) => pressure(rho, Tc, PAPERS_FLUID);
  const scale = pc / rhoC;
  near("dp/drho at the critical point", (p(rhoC + h) - p(rhoC - h)) / (2 * h) / scale, 0, 1e-6);
  near(
    "d²p/drho² at the critical point",
    (p(rhoC + h) - 2 * p(rhoC) + p(rhoC - h)) / (h * h) / (scale / rhoC),
    0,
    1e-4,
  );
});

Deno.test("the Maxwell construction finds true coexistence far below the papers' temperature, down to 0.15 Tc", () => {
  // Far below Tc the saturation pressure is tiny and the liquid's turning point has negative
  // pressure, so the search must reach very low pressures: it once stopped at 1e-12 of the vapor
  // turning point's pressure and returned unequal chemical potentials at 0.2 Tc, without an error.
  const { Tc } = criticalPoint(PAPERS_FLUID);
  for (const t of [0.15, 0.2, 0.3]) {
    const T = t * Tc;
    const { rhoL, rhoV, pSat } = coexistence(T, PAPERS_FLUID);
    near(`${t} Tc: vapor pressure / pSat`, pressure(rhoV, T, PAPERS_FLUID) / pSat, 1, 1e-9);
    near(
      `${t} Tc: chemical potential difference / (R T)`,
      (chemicalPotential(rhoL, T, PAPERS_FLUID) - chemicalPotential(rhoV, T, PAPERS_FLUID)) / T,
      0,
      1e-9,
    );
  }
});

Deno.test("the Maxwell construction gives the papers' coexisting densities at 0.86 Tc for each published a", () => {
  // Published to the digits checked here: rhoL ≈ 6.5, rhoV ≈ 0.38, p_sat ≈ 0.0185 at 0.86 Tc with
  // a = 2/49 (Li, Yu & Luo 2022). a only scales Tc and pc, so a = 1/49 and 3/49, which other runs
  // of the same papers use, must give the same densities: a hard-coded Tc would break that.
  for (const a of [1 / 49, 2 / 49, 3 / 49]) {
    const fluid = { ...PAPERS_FLUID, a };
    const { Tc, pc } = criticalPoint(fluid);
    const T = 0.86 * Tc;
    const { rhoL, rhoV, pSat } = coexistence(T, fluid);
    const label = `a = ${a.toFixed(4)}`;
    near(`${label}: liquid density`, rhoL, 6.5, 0.05);
    near(`${label}: vapor density`, rhoV, 0.38, 0.005);
    near(`${label}: saturation pressure / pc`, pSat / pc, 0.0185 / 0.05957, 0.00005 / 0.05957);
    // The two conditions that define coexistence hold to rounding.
    near(`${label}: liquid pressure / pSat`, pressure(rhoL, T, fluid) / pSat, 1, 1e-9);
    near(`${label}: vapor pressure / pSat`, pressure(rhoV, T, fluid) / pSat, 1, 1e-9);
    near(
      `${label}: chemical potential difference / (R T)`,
      (chemicalPotential(rhoL, T, fluid) - chemicalPotential(rhoV, T, fluid)) / T,
      0,
      1e-9,
    );
  }
});

Deno.test("the latent heat the temperature equation's term gives from liquid to vapor is Clausius-Clapeyron's, from 0.65 to 0.95 Tc", () => {
  // Two routes to the latent heat that share nothing but the pressure: the integral of
  // T (dp/dT) over the volume from saturated liquid to saturated vapor, which is the heat the
  // term takes from fluid crossing over at a fixed temperature; and L = T (v_v - v_l) dp_sat/dT,
  // from the slope of the Maxwell construction's saturation pressure. A slip in alpha'(T), or
  // the term's sign or factor of T, breaks the match.
  const { Tc } = criticalPoint(PAPERS_FLUID);
  for (const fraction of [0.65, 0.8, 0.86, 0.95]) {
    const T = fraction * Tc;
    const { rhoL, rhoV } = coexistence(T, PAPERS_FLUID);
    // Simpson's rule in ln v: the integrand is smooth there from liquid to vapor.
    const from = Math.log(1 / rhoL), to = Math.log(1 / rhoV);
    const steps = 2000, h = (to - from) / steps;
    let sum = 0;
    for (let k = 0; k <= steps; k++) {
      const v = Math.exp(from + k * h);
      const weight = k === 0 || k === steps ? 1 : k % 2 ? 4 : 2;
      sum += weight * heatOfExpansion(1 / v, T, PAPERS_FLUID) * v;
    }
    const term = sum * h / 3;
    const dT = 1e-4 * Tc;
    const slope =
      (coexistence(T + dT, PAPERS_FLUID).pSat - coexistence(T - dT, PAPERS_FLUID).pSat) /
      (2 * dT);
    const clausius = T * (1 / rhoV - 1 / rhoL) * slope;
    near(`latent heat at ${fraction} Tc`, term / clausius, 1, 1e-5);
  }
});

Deno.test("the internal energy changes with volume by T dp/dT - p and with temperature by cv", () => {
  // du = cv dT + (T dp/dT - p) dv: the energy a sealed, insulated box must keep, which the
  // latent-heat validation suite balances its heat with.
  const { Tc } = criticalPoint(PAPERS_FLUID);
  const cv = 6, T = 0.86 * Tc;
  for (const rho of [0.38, 2, 6.5]) {
    const v = 1 / rho, dv = 1e-6 * v;
    const byVolume = (internalEnergy(1 / (v + dv), T, PAPERS_FLUID, cv) -
      internalEnergy(1 / (v - dv), T, PAPERS_FLUID, cv)) / (2 * dv);
    const expected = heatOfExpansion(rho, T, PAPERS_FLUID) - pressure(rho, T, PAPERS_FLUID);
    near(`du/dv at density ${rho}`, byVolume / expected, 1, 1e-6);
  }
  // At a fixed volume the attraction's energy changes with temperature too, through alpha(T):
  // cv is the ideal-gas part alone, so the slope is cv only as the density goes to zero.
  const dT = 1e-6 * Tc;
  const byTemperature = (internalEnergy(1e-9, T + dT, PAPERS_FLUID, cv) -
    internalEnergy(1e-9, T - dT, PAPERS_FLUID, cv)) / (2 * dT);
  near("du/dT of a thin gas", byTemperature, cv, 1e-6);
});
