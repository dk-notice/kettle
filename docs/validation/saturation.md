# Pressure and temperature

Step 7b1's validation of the fluid feeling its temperature: the pressure of every cell is
worked out from that cell's own temperature, read from the temperature field, where before the
whole grid shared one. The kernels are the simulation's own (Esoteric Pull, the cascaded
collision, the Peng-Robinson force, the finite-difference temperature), coupled as the
simulation couples them. Written by `tests/validation/saturation_test.js`
(`scripts/test.sh validation`); all values in lattice units.

The temperature has no latent-heat term yet (step 7b2): nothing here evaporates or condenses
because of heat.

## Summary

The pass marks are proposed (step 7b1), for the engineer reviewing the physics to approve.

| Test | Found | Pass mark (proposed) | Result |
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

| Fluid | Walls (T/Tc) | Starting density | Largest density error | 5 cells or more from a wall | Largest pressure difference | Change over the last 5,000 steps | Mass's change |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Vapor | 0.96 and 0.86 | 0.25 | 0.582% | 2.6e-4 | 0.476% | 7.9e-7 | -9.0e-7 |
| Liquid | 0.86 and 0.8 | 7 | 0.150% | 6.6e-6 | 4.292% | 1.3e-6 | -9.5e-6 |

Away from the walls the density follows the equation of state to a few parts in a million. The
largest errors are in the three or four cells next to each wall. A wall at 90° shows the fluid
its own neighbour mirrored: the same density at the same temperature. That is right where
nothing changes towards the wall, but here the temperature does, so the wall's side of the
balance is slightly off and the fluid next to it settles at a slightly different density. The
liquid's pressure differs far more than its density because liquid is stiff: a small change of
density is a large change of pressure.

## Not covered here

- Latent heat, and so evaporation and condensation driven by heat: step 7b2.
- A liquid-vapor interface in a temperature gradient: without latent heat, the heat an
  interface should take up or give off is missing, so such a run would not mean much yet.
- Walls at a contact angle other than 90°, and hysteresis, at uneven temperatures: the kernel
  tests compare those with the CPU copy; no physical result is checked.

## Against the last approved run

This suite has no approved numbers on file yet, so nothing was compared
(`docs/features/validation-report.md`, "The guard").

| Number | Approved | This run |  |
| --- | --- | --- | --- |
| saturation pressure at 0.8 Tc | none | 0.0091 | new |
| saturation pressure at 0.86 Tc | none | 0.00137 | new |
| saturation pressure at 0.9 Tc | none | 5.72e-4 | new |
| saturation pressure at 0.92 Tc | none | 7.96e-4 | new |
| saturation pressure at 0.95 Tc | none | 5.75e-4 | new |
| slab densities: per-cell against one temperature | none | 2.65e-6 | new (rounding noise) |
| vapor between walls: density | none | 0.00582 | new |
| liquid between walls: density | none | 0.0015 | new |

---

*Produced at commit 88eeaa9, with no uncommitted changes, on NVIDIA GeForce RTX 4090.*
