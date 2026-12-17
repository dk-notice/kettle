# Equation of state

## What it does

Gives the model fluid's pressure for any density and temperature (the Peng-Robinson equation of
state), and from it the liquid and vapor densities that can coexist at a temperature below
critical, with their saturation pressure (the Maxwell construction). Both run on the CPU, in plain
JavaScript.

For the papers' fluid (a = 2/49, b = 2/21, R = 1, ω = 0.344) at 0.86 Tc:

| Quantity | Computed | Published |
|---|---|---|
| Liquid density ρl | 6.4992 | 6.5 |
| Vapor density ρv | 0.37960 | 0.38 |
| Saturation pressure | 0.018487 | 0.0185 |
| Tc, pc | 0.072919, 0.059565 | 0.07292, 0.05957 |

The whole coexistence curve, 0.5 to 0.999 Tc, is on the
[equation of state report page](../validation/equation-of-state.md).

## How to use it

```js
import { criticalPoint, PAPERS_FLUID, pressure } from "../src/physics/peng_robinson.js";
import { coexistence } from "../src/physics/maxwell.js";

const { Tc } = criticalPoint(PAPERS_FLUID);
const { rhoL, rhoV, pSat } = coexistence(0.86 * Tc, PAPERS_FLUID);
const p = pressure(3.0, 0.9 * Tc, PAPERS_FLUID);
```

A fluid is `{ a, b, R, omega }`; `omega` is the acentric factor, not a collision rate.

## How it works

- **Pressure:** p = ρRT / (1 − bρ) − a α(T) ρ² / (1 + 2bρ − b²ρ²), with
  α(T) = [1 + (0.37464 + 1.54226ω − 0.26992ω²)(1 − √(T/Tc))]² (Peng & Robinson 1976).
- **Critical point** in closed form: η = bρc is the real root of η³ + η² + η = 1/3, and Tc
  follows from dp/dρ = 0 there. This gives Zc = 0.30740, Peng-Robinson's known value.
- **Chemical potential** per unit mass, μ = f + p/ρ, where f is the Helmholtz energy from
  integrating the pressure over specific volume. The integral is done exactly, by partial
  fractions, so no numerical quadrature is needed.
- **Maxwell construction:** the two phases have equal pressure and equal μ, which is the
  equal-area rule on the p-v loop. The code scans dp/dρ to bracket the loop's two turning points
  (the spinodals). At a trial pressure, it bisects for the vapor density below the first turning
  point and the liquid density above the second. Then it bisects on the pressure until the two
  chemical potentials agree. It takes under 2 ms per temperature, and no starting guess is
  needed.
- With b fixed, a only scales Tc and pc. So the densities at a given T/Tc are the same for every
  a the papers use (1/49, 2/49, 3/49); a sets the interface width once the simulation runs.

## Files

- `src/physics/peng_robinson.js`: the pressure, α(T), the critical point, the chemical potential
- `src/physics/maxwell.js`: the spinodals and the coexisting densities
- `tests/equation_of_state_test.js`: the critical point and the 0.86 Tc values, for three a
- `tests/validation/equation_of_state_test.js`: the coexistence curve and its report page

## Known limits

- **Valid range:** 0 < T < Tc. At or above Tc, `coexistence` throws an error. Checked from 0.4 to
  0.999 Tc. At 0.4 Tc the vapor density is 1.4×10⁻⁵: no simulation could hold that ratio.
- **Near Tc** the gap ρl − ρv closes as (1 − T/Tc)^½, as with any cubic equation of state. A
  real fluid's exponent is about 0.33. This matters only very close to Tc, far from the 0.86 Tc
  the kettle boils at.
- **Not yet used by the simulation:** the GPU force still uses step 1b's stand-in
  pseudopotential. Step 3 builds ψ from this equation of state, and its flat-slab test compares
  the simulated densities with this curve.

## Decisions

- **Exact critical constants, not the papers' rounded ones** (step 2b): the papers work pc out
  from Peng-Robinson's constant rounded to 0.0778, which gives 0.05957. The exact constant gives
  0.059565, a 0.01% difference. The tests allow for it.
- **Bisection over Newton's method** for the Maxwell construction (step 2b): it needs no starting
  guess and can't wander off the loop near Tc or at low T, where the vapor density is tiny. It
  runs once per temperature, so its speed doesn't matter.
- **Pass marks, proposed for the engineer to approve:** the 0.86 Tc values match the papers to
  the digits they publish, about 1% (recommended, owner OK'd, 2026-12-17). The fitted exponent
  near Tc is within 0.02 of the mean-field 0.5; this mark was added while building the step, as
  a check near Tc where the construction is hardest (step 2b).
