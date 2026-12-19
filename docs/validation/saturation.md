# Pressure and temperature

Step 7b1's validation of the fluid feeling its temperature: the pressure of every cell is
worked out from that cell's own temperature, read from the temperature field, where before the
whole grid shared one. The kernels are the simulation's own (Esoteric Pull, the cascaded
collision, the Peng-Robinson force, the finite-difference temperature), coupled as the
simulation couples them. Written by `tests/validation/saturation_test.js`
(`scripts/test.sh validation`); all values in lattice units.

The temperature's latent-heat term is switched off here, so nothing evaporates or condenses
because of heat and each slab stays at the temperature its pressure is compared at: this page
checks the pressure alone. The term has [a page of its own](latent-heat.md).

## Summary

The pass marks are approved (step 7b1; engineer, 2026-12-19).

| Test | Found | Pass mark (approved) | Result |
| --- | --- | --- | --- |
| Saturation pressure at 0.8 Tc | 0.910% from the equation of state's | within 2% | pass |
| Saturation pressure at 0.86 Tc | 0.137% from the equation of state's | within 2% | pass |
| Saturation pressure at 0.9 Tc | 0.057% from the equation of state's | within 2% | pass |
| Saturation pressure at 0.92 Tc | 0.080% from the equation of state's | within 2% | pass |
| Saturation pressure at 0.95 Tc | 0.057% from the equation of state's | within 2% | pass |
| Slab densities, a temperature per cell against one for the grid | within 2.7e-6 of each other | within 10⁻⁴ | pass |
| Vapor between a hot and a cold wall: density | 0.582% at most from the equation of state's | within 1% | pass |
| Liquid between a hot and a cold wall: density | 0.150% at most from the equation of state's | within 1% | pass |

## Saturation pressure against temperature

A flat slab of liquid in its vapor in a box 200 cells long, as on the
[flat-slab page](flat-slab.md), run 30,000 steps at each of
5 temperatures. The temperature field holds the slab's temperature in every
cell; the GPU keeps it less a reference of 0.86 Tc, the same for all five, and adds the
reference back to work out the pressure. The pressure a slab settles at is read from its vapor's
density through the equation of state, and compared with the saturation pressure of the Maxwell
construction.

![Saturation pressure against temperature](saturation-curve.svg)

| T/Tc | Liquid density | Vapor density | Pressure | Maxwell's saturation pressure | Difference | Against one temperature for the grid |
| --- | --- | --- | --- | --- | --- | --- |
| 0.8 | 7.2040 | 0.19496 | 0.009803 | 0.009893 | 0.910% | 2.1e-6 |
| 0.86 | 6.4990 | 0.37889 | 0.018462 | 0.018487 | 0.137% | 9.7e-7 |
| 0.9 | 5.9084 | 0.58050 | 0.026769 | 0.026754 | 0.057% | 0.0e+0 |
| 0.92 | 5.5588 | 0.72058 | 0.031831 | 0.031806 | 0.080% | 2.5e-6 |
| 0.95 | 4.9293 | 1.01426 | 0.040720 | 0.040697 | 0.057% | 2.7e-6 |

The last column is the larger relative difference of the two densities from the same slab run
with one temperature for the whole grid, the path every earlier page uses: the two paths should
agree to rounding.

## A fluid between a hot and a cold wall

A gap of 32 cells between a hot wall and a cold one, filled with one phase at one density,
the temperature falling in a straight line from wall to wall. Nothing pushes the fluid but its
own pressure, so it comes to rest where the pressure is the same at every height: thinner by
the hot wall, denser by the cold one. Each cell's density is compared with the density the
equation of state gives at that cell's temperature and the gap's pressure (the mean over the
gap's middle half). Run 30,000 steps, with one diffusivity of 0.1 so
the temperature settles quickly; with a conductivity that follows the density the settled
temperature is no longer a straight line, which the comparison allows for by using each cell's
own temperature.

![Density across the gap](saturation-gap.svg)

| Fluid | Walls (T/Tc) | Starting density | Largest density error | 10 cells or more from a wall | Largest pressure difference | Change over the last 5,000 steps | Mass's change |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Vapor | 0.96 and 0.86 | 0.25 | 0.582% | 3.5e-6 | 0.476% | 2.5e-6 | -7.9e-6 |
| Liquid | 0.86 and 0.8 | 7 | 0.150% | 2.6e-6 | 4.297% | 2.1e-6 | -2.2e-5 |

The error is largest in the cell next to each wall and falls away over the cells after it: ten
cells or more from a wall it is 3.5e-6 at
most. A wall at 90° shows the fluid
its own neighbour mirrored: the same density at the same temperature. That is right where
nothing changes towards the wall, but here the temperature does, so the wall's side of the
balance is slightly off and the fluid next to it settles at a slightly different density. The
liquid's pressure differs far more than its density because liquid is stiff: a small change of
density is a large change of pressure.

## Not covered here

- Latent heat, and so evaporation and condensation driven by heat: the
  [latent-heat page](latent-heat.md).
- A liquid-vapor interface in a temperature gradient: the [evaporation page](evaporation.md).
- Walls at a contact angle other than 90°, and hysteresis, at uneven temperatures: the kernel
  tests compare those with the CPU copy; no physical result is checked.

## Against the last approved run

Each number with a pass mark, as how far it is from where it should be, beside the same
number from the last approved run (commit 3232a3e, with no uncommitted changes, on NVIDIA GeForce RTX 4090).
The suite fails when one is more than 2 times as far off as approved, however much
room its pass mark leaves; a number that is rounding noise (a run come to rest, the mass over a
long run) may be 10 times as far off (`docs/features/validation-report.md`, "The guard").

| Number | Approved | This run |  |
| --- | --- | --- | --- |
| saturation pressure at 0.8 Tc | 0.0091 | 0.0091 | ok |
| saturation pressure at 0.86 Tc | 0.00137 | 0.00137 | ok |
| saturation pressure at 0.9 Tc | 5.72e-4 | 5.72e-4 | ok |
| saturation pressure at 0.92 Tc | 7.96e-4 | 7.96e-4 | ok |
| saturation pressure at 0.95 Tc | 5.75e-4 | 5.75e-4 | ok |
| slab densities: per-cell against one temperature | 2.65e-6 | 2.65e-6 | ok (rounding noise) |
| vapor between walls: density | 0.00582 | 0.00582 | ok |
| liquid between walls: density | 0.0015 | 0.0015 | ok |

---

*Produced at commit c86a175, with uncommitted changes, on NVIDIA GeForce RTX 4090.*
