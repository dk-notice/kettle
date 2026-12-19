# Hydrostatic pool

Step 5a's validation of gravity: a still liquid pool under its own vapor, between a solid floor
and ceiling, with gravity as buoyancy, F = −(ρ − ρ̄)g along −z (ρ̄ the mean density of the
fluid, as in Li et al. 2015 and Fei et al. 2020). In a fluid at rest the pressure must then
obey dp/dz = −(ρ − ρ̄)g: falling with height in the liquid, rising in the vapor. Written by
`tests/validation/hydrostatic_test.js` (`scripts/test.sh validation`); all values in lattice
units.

## Summary

The pass mark is approved (step 5a; engineer, 2026-12-18); it is listed
in `docs/testing.md`, "Opt-in tests".

| Test | g | Measured dp/dz | Expected | Difference | Pass mark (approved) | Result |
| --- | --- | --- | --- | --- | --- | --- |
| Liquid | 3e-5 | -1.0995e-4 | -1.0991e-4 | +0.042% | within 1% | pass |
| Vapor | 3e-5 | 7.1150e-5 | 7.1164e-5 | -0.021% | within 1% | pass |

## The column

A 4 × 4 × 160 grid, wrapping round along x and y, with solid cells at z = 0 and
z = 159 (halfway bounce-back; at a two-phase wall they act at 90°). The papers' fluid at
0.86 Tc, viscosity 0.1, s_b = 0.8, s_3 = s_4 = 1.2, σ = 0.111. Started at rest with liquid up
to z = 64.5 at the Maxwell construction's densities, joined to the vapor by a tanh
profile 5 cells wide, and run 100,000 steps.

The pressure is the equation of state's, p_EOS(ρ), from the density averaged across the column.
That is the fluid's pressure where the density is uniform, so it is read only in the bulk of each
phase: 6 cells are left out next to each wall and 12 next to the
interface. A straight line fitted to p against z gives dp/dz; the expected value uses the mean
density over the same cells.

![Pressure against height at g = 3×10⁻⁵](hydrostatic-pressure.svg)

## Three gravities

| g | ρ̄ | Liquid dp/dz | Difference | Vapor dp/dz | Difference | Surface z | Gradient change, last 20,000 | Largest |u| |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1e-5 | 2.8584 | -3.6478e-5 | -0.019% | 2.4419e-5 | -0.192% | 63.76 | 1.2e-3 | 1.6e-5 |
| 3e-5 | 2.8584 | -1.0995e-4 | +0.042% | 7.1150e-5 | -0.021% | 62.47 | 7.5e-4 | 1.4e-5 |

"Gradient change" is the largest relative change of either fitted gradient over the run's last
20,000 steps: a check that the column had come to rest. The
marked run must be at rest for its result to count: gradient change below 0.001 and no speed
above 0.0001 (it was).

At g = 6e-5 the run failed (the density stopped being finite). The vapor is lighter than the mean density, so
buoyancy pushes it up, and its pressure rises with height, by (ρ̄ − ρ_v)g per cell. Over a tall
vapor column that compresses the vapor under the ceiling past the density where it must condense,
and the run breaks down. The papers' columns are open at the top (constant pressure there), so
they don't meet this; a sealed column does.

![Density against height](hydrostatic-density.svg)

The density chart shows the same effect, milder, at the gravities that hold: the vapor is denser
under the ceiling than next to the liquid.

## Not covered here

- The size of gravity the kettle will use, and whether the hydrostatic pressure at the bottom of
  a deep pool stays below the vapor pressure (the reason for g near 2–4×10⁻⁵): step 8, with the
  column's height.
- Walls at angles other than 90°: the [contact angle](contact-angle.md) page.

## Against the last approved run

Each number with a pass mark, as how far it is from where it should be, beside the same
number from the last approved run (commit 18d8cfd, with no uncommitted changes, on NVIDIA GeForce RTX 4090).
The suite fails when one is more than 2 times as far off as approved, however much
room its pass mark leaves; a number that is rounding noise (a run come to rest, the mass over a
long run) may be 10 times as far off (`docs/features/validation-report.md`, "The guard").

| Number | Approved | This run |  |
| --- | --- | --- | --- |
| liquid: dp/dz from expected | 4.21e-4 | 4.21e-4 | ok |
| vapor: dp/dz from expected | 2.07e-4 | 2.07e-4 | ok |
| at rest: last change of the gradient | 7.49e-4 | 7.49e-4 | ok (rounding noise) |
| at rest: largest speed | 1.44e-5 | 1.44e-5 | ok (rounding noise) |

---

*Produced at commit 3232a3e, with no uncommitted changes, on NVIDIA GeForce RTX 4090.*
