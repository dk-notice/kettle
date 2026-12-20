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
  chemical potentials agree. Far below Tc, where the liquid's turning point has negative pressure,
  it first steps the pressure down a decade at a time until it brackets the answer. It takes
  about 0.5 ms per temperature, and no starting guess is needed. A bisection whose two ends
  don't bracket a root throws an error.
- With b fixed, a only scales Tc and pc. So the densities at a given T/Tc are the same for every
  a the papers use (1/49, 2/49, 3/49). The papers choose a for the interface width it gives in
  the simulation (`research/methods.md`): about 4 cells at 0.86 Tc with a = 2/49
  ([flat-slab report page](../validation/flat-slab.md)).

## Files

- `src/physics/peng_robinson.js`: the pressure, α(T), the critical point, the chemical
  potential, T(∂p/∂T)_ρ for the latent heat ([temperature.md](temperature.md)), and the internal
  energy, for the kettle's heat account ([kettle.md](kettle.md))
- `src/physics/maxwell.js`: the spinodals and the coexisting densities
- `tests/equation_of_state_test.js`: the critical point and the 0.86 Tc values, for three a
- `tests/validation/equation_of_state_test.js`: the coexistence curve and its report page

## Known limits

- **Valid range:** 0.1 Tc to within about 10⁻⁷ of Tc. Outside it, `coexistence` throws an
  error rather than return a wrong answer: at or above Tc; so near Tc that the scan can't find the
  unstable region; or below about 0.07 Tc, where the saturation pressure falls under 10⁻³⁰⁰. The
  tests cover 0.15 to 0.3 Tc and 0.5 to 0.999 Tc. Below about 0.5 Tc the density ratio is beyond
  anything a simulation could hold (10⁴ at 0.5 Tc, 10¹⁰ at 0.25 Tc).
- **Near Tc** the gap ρl − ρv closes as (1 − T/Tc)^½, as with any cubic equation of state. A
  real fluid's exponent is about 0.33. This matters only very close to Tc, far from the 0.86 Tc
  the kettle boils at.
- **The simulation uses it at one temperature per run:** the force
  ([liquid-vapor-force.md](liquid-vapor-force.md)) gets the pressure curve for the grid's
  temperature as three numbers. With a temperature field the kernel works the pressure out at
  each cell's own temperature ([heated-fluid.md](heated-fluid.md)).

## Decisions

- **Exact critical constants, not the papers' rounded ones** (step 2b): the papers work pc out
  from Peng-Robinson's constant rounded to 0.0778, which gives 0.05957. The exact constant gives
  0.059565, under 0.01% apart. The tests allow for it.
- **Bisection over Newton's method** for the Maxwell construction (step 2b): it needs no starting
  guess and can't wander off the loop near Tc or at low T, where the vapor density is tiny. It
  runs once per temperature, so its speed doesn't matter.
- **Pass marks, approved by the engineer (2026-12-18):** the 0.86 Tc values match the papers to
  the digits they publish: half the last digit, which is 0.8% for ρl, 1.3% for ρv and 0.3% for
  p_sat (recommended, owner OK'd, 2026-12-17). The fitted exponent
  near Tc is within 0.02 of the mean-field 0.5; this mark was added while building the step, as
  a check near Tc where the construction is hardest (step 2b).
