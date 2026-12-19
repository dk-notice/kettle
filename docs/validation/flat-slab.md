# Flat slab: coexistence densities

Step 3a's validation of the force that separates liquid from vapor: the pseudopotential
interaction with ψ from the Peng-Robinson equation of state and the thermodynamic-consistency
term (Li, Luo & Li 2013, in the cascaded form of Fei et al. 2020), with the simulation's own
kernel, in float32 on the GPU. Written by `tests/validation/flat_slab_test.js`
(`scripts/test.sh validation`); all values in lattice units.

A slab of liquid 100 cells thick sits in its vapor in a periodic box 4 ×
4 × 200, started at rest at the Maxwell construction's densities with a
tanh profile 5 cells wide, and run 30,000 steps. A flat
interface has no Laplace pressure, so the two bulk densities should be exactly the
[Maxwell construction](equation-of-state.md)'s. Each bulk density is the mean over the middle
half of its phase. Settings are Fei et al. 2020's: viscosity 0.1, s_b = 0.8, s_3 =
s_4 = 1.2, fluid a = 2/49, b = 2/21, acentric factor 0.344. The tuning number σ is 0.111,
this project's own (see "Choosing σ").

## Summary

Pass marks are approved (step 3a; engineer, 2026-12-18); they are listed
in `docs/testing.md`, "Opt-in tests".

| At 0.86 Tc | Simulated | Maxwell | Difference | Pass mark (approved) | Result |
| --- | --- | --- | --- | --- | --- |
| Liquid density ρl | 6.4990 | 6.4992 | −0.003% | within 2% | pass |
| Vapor density ρv | 0.37889 | 0.37960 | −0.19% | within 5% | pass |

The interface at 0.86 Tc is 4.05 cells wide (the W of a tanh(2z/W) profile
with the same 10–90% rise; Fei et al. 2020 measure 3.96 on a droplet), and the largest velocity
left anywhere is 1.9e-5.

![Density across the slab at 0.86 Tc](flat-slab-profile.svg)

## Other temperatures

The same σ at every temperature; no pass mark, since σ is tuned at 0.86 Tc. The last column
is the largest change of either density over the final 5,000
steps: the run at 0.86 Tc must be under 0.0001; some of the colder runs, with thinner
interfaces and larger leftover velocities, are still moving a little more than that.

| T/Tc | ρl | against Maxwell | ρv | against Maxwell | ρl / ρv | W | max speed | Still changing by |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0.65 | 8.4249 | −0.005% | 0.02544 | −0.81% | 331 | 2.33 | 1.3e-3 | 4.4e-4 |
| 0.7 | 8.0807 | +0.003% | 0.05417 | −2.61% | 149 | 2.50 | 3.6e-4 | 8.3e-5 |
| 0.75 | 7.6787 | −0.003% | 0.1064 | −2.08% | 72.2 | 2.71 | 7.3e-5 | 1.5e-4 |
| 0.8 | 7.2040 | −0.001% | 0.1950 | −1.08% | 37.0 | 3.28 | 2.0e-5 | 3.2e-5 |
| 0.86 | 6.4990 | −0.003% | 0.3789 | −0.19% | 17.2 | 4.05 | 1.9e-5 | 1.2e-5 |
| 0.9 | 5.9084 | +0.003% | 0.5805 | +0.091% | 10.2 | 4.82 | 1.4e-5 | 2.1e-6 |
| 0.95 | 4.9293 | +0.013% | 1.014 | +0.13% | 4.86 | 7.13 | 1.5e-5 | 2.9e-6 |

![Simulated densities on the coexistence curve](flat-slab-coexistence.svg)

## Choosing σ

σ scales the consistency term; the method tunes it until the simulated densities match Maxwell's.
At 0.86 Tc the vapor density moves by about 0.55% for each
0.001 of σ, the liquid's hardly at all. The last column is what the mechanical stability
condition of Li, Luo & Li 2013 predicts for the vapor: the integral that fixes a flat
interface's densities for a given σ (here ε = 16σ), evaluated numerically for this fluid. It
is worked out from the equation of state alone, so it checks the simulated force independently.

| σ | ρl against Maxwell | ρv against Maxwell | ρv predicted by theory |
| --- | --- | --- | --- |
| 0.095 | −0.13% | −9.11% | −8.55% |
| 0.102 (Fei et al. 2020) | −0.074% | −5.16% | −4.59% |
| 0.108 | −0.025% | −1.83% | −1.27% |
| **0.111** (used) | −0.003% | −0.19% | +0.37% |
| 0.114 | +0.020% | +1.44% | +1.99% |
| 0.12 | +0.064% | +4.65% | +5.19% |

![Vapor density error against σ](flat-slab-sigma.svg)

Fei et al. 2020 give σ = 0.102 for this fluid at 0.86 Tc. On this flat slab that
leaves the vapor −5.16% from Maxwell, and further off at lower temperatures:

| T/Tc | ρv against Maxwell, σ = 0.102 | σ = 0.111 |
| --- | --- | --- |
| 0.65 | −46.11% | −0.81% |
| 0.7 | −32.24% | −2.61% |
| 0.75 | −20.43% | −2.08% |
| 0.8 | −11.76% | −1.08% |
| 0.86 | −5.16% | −0.19% |
| 0.9 | −2.55% | +0.091% |
| 0.95 | −0.72% | +0.13% |

The paper does not say how its value was tuned. Theory and simulation agree that 0.102
is too low for a flat interface (the table above); Li, Luo & Li 2013 themselves use σ = 0.11
and 0.114 in their own tests, with another equation of state.

## Not covered here

- Curved interfaces (the Laplace law, surface tension, spurious currents) and mass drift: the
  [static droplet](static-droplet.md) page.
- A temperature that varies across the grid: [pressure and temperature](saturation.md). Here it
  is one value for the whole box.
- Lower viscosities, and below 0.65 Tc.

## Against the last approved run

Each number with a pass mark, as how far it is from where it should be, beside the same
number from the last approved run (commit 18d8cfd, with no uncommitted changes, on NVIDIA GeForce RTX 4090).
The suite fails when one is more than 2 times as far off as approved, however much
room its pass mark leaves; a number that is rounding noise (a run come to rest, the mass over a
long run) may be 10 times as far off (`docs/features/validation-report.md`, "The guard").

| Number | Approved | This run |  |
| --- | --- | --- | --- |
| liquid density from Maxwell | 2.62e-5 | 2.62e-5 | ok |
| vapor density from Maxwell | 0.00186 | 0.00186 | ok |
| settled: last change | 1.17e-5 | 1.17e-5 | ok (rounding noise) |

---

*Produced at commit ba92987, with no uncommitted changes, on NVIDIA GeForce RTX 4090.*
