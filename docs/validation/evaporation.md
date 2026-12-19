# Evaporation

Step 7c2's check of evaporation against theory, with step 7c3's account of why droplets are
faster. Liquid in hotter vapor takes heat from it and
turns to vapor, at a rate that can be worked out from the heat conducted to its surface. Two
shapes: a flat layer, where the theory's assumptions hold, and a droplet, whose diameter squared
should fall in a straight line (the D² law). The droplet's setup is Li, Yu & Luo 2022's
(arXiv 2201.06039, Sec. IV A): 50 cells across at the start, in vapor at 1.00 Tc
with boiling at 0.86 Tc, c_v = 5, a conductivity of 0.2 everywhere, viscosity 0.1.
They hold the faces of a box 100 cells across at 1.00 Tc and start in hot vapor; here an open
edge surrounds the droplet, which rests before the vapor is hot, and the equation of state's a is
2/49, not their 1/49. They show the straight line and compare their model with two others; they do
not compare its slope with theory's. Written by `tests/validation/evaporation_test.js`
(`scripts/test.sh validation`); values in lattice units.

## Summary

**A flat layer evaporates at theory's rate; droplets evaporate
25% to 65% faster than it.** Li, Yu & Luo's
droplet is 37% faster, one half as large again 31% faster. Three measured effects
account for it to within 8% (below): at a droplet's surface the latent-heat term
takes up 12% to 19% less heat than the evaporation needs, the heat is taken up
1.3 to 1.6 cells outside the surface, and the surface is colder than theory takes it to
be. The droplets' rates carry no pass mark; the shortfall and what the three effects leave over
do. Only the shortfall's guards the simulation: what is left over is worked out from the run's own
measurements, so its mark says the account still adds up, not that the droplet is right. The
marks are proposed (steps 7c2 and 7c3), for the engineer reviewing the physics to approve.

| Test | Found | Pass mark (proposed) | Result |
| --- | --- | --- | --- |
| Flat layer, 65 cells from the open edge: rate against theory | 1.2% faster | within 10% | pass |
| Straightness of Li, Yu & Luo's droplet's line: furthest point off it, as a share of its fall | 0.72% | within 2% | pass |
| Li, Yu & Luo's droplet: rate against theory | 37.0% faster | none | reported |
| Li, Yu & Luo's droplet: latent heat taken up, short of what its evaporation needs | 14.1% | under 20% | pass |
| Li, Yu & Luo's droplet: rate left over once the measured effects are counted | 4.9% faster | within 10% | pass |

## The theory

Heat is conducted inwards from the hot vapor to the surface, and the vapor made there flows
outwards against it. In steady state the heat crossing any surface is what the vapor crossing it
has taken up since it was liquid, q. So a flat layer loses λ/gap ∫dT/q of mass a step for each
cell of surface, and a droplet's D² falls at K = 8λ/ρ_L ∫dT/q, both from the boiling temperature
to the vapor's. Here q is worked out from the equation of state along the way out at one
pressure: the latent heat at the surface, then c_v dT + T(∂p/∂T)_ρ d(1/ρ), the heat the
simulation's own temperature equation gives. Nothing is fitted. The theory takes the surface to
be infinitely thin and at the boiling temperature, the conductivity constant, and everything
steady.

The vapor is held at its temperature and at the pressure of boiling at 0.86 Tc beyond some
distance, the open edge (`docs/features/heated-fluid.md`). An edge that near a droplet speeds
evaporation up by 1/(1 − D/2R), R its radius, so what falls in a straight line is D² − D³/3R,
and that is what is fitted. In a closed box the vapor made would raise the pressure and slow its
own making.

## A flat layer

A layer of liquid that starts 28 cells thick, held in place by a thin insulating plate
in its middle, with vapor and an open edge on each side. The rate is read from the vapor flowing
out.

| Gap to the edge | Vapor | Rate | Theory's | Against theory | Liquid's temperature | Latent heat taken up, against needed | Taken up, cells outside the surface |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 13.5 | 1.00 Tc | 3.85e-4 | 3.61e-4 | 6.6% faster | 0.8464 Tc | 2.4% more | 0.74 |
| 36.8 | 1.00 Tc | 1.36e-4 | 1.33e-4 | 2.3% faster | 0.8562 Tc | 0.9% more | 0.80 |
| 65.2 | 1.00 Tc | 7.59e-5 | 7.50e-5 | 1.2% faster | 0.8581 Tc | 0.3% more | 0.82 |
| 36.1 | 0.93 Tc | 7.39e-5 | 7.06e-5 | 4.6% faster | 0.8582 Tc | 0.2% more | 0.83 |

The liquid is colder than the 0.86 Tc it boils at, and the faster it evaporates the colder it is:
by 0.014 Tc at the narrowest gap and
0.002 Tc at the widest. The surface is about five cells thick and
takes up heat through all of it, so the temperature still falls on the way in through it; that is
the likely reason, not a tested one. The rate is off by more the narrower the gap, as if the heat were
taken up about a cell outside the surface, and it is: the last column is where the latent heat
is taken up, on average, measured outwards from where the density crosses the mean of liquid's
and vapor's (how both columns are measured: "Why droplets evaporate faster").

## Droplets

![The diameter squared, corrected for the edge, over time](evaporation-line.svg)

| Droplet | Diameter while measured | Edge's radius | Vapor | Pressure | Rate K | Theory's K | Against theory | Furthest off its line | Droplet's temperature |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Two thirds the size | 25.9 to 23.0 | 30.7 | 1.00 Tc | 1.00 | 9.15e-3 | 6.02e-3 | 52.0% faster | 1.87% | 0.822 to 0.812 Tc |
| Li, Yu & Luo's droplet | 41.0 to 37.4 | 46 | 1.00 Tc | 1.00 | 8.25e-3 | 6.02e-3 | 37.0% faster | 0.72% | 0.837 to 0.832 Tc |
| Half as large again | 64.8 to 61.3 | 69 | 1.00 Tc | 1.00 | 7.91e-3 | 6.02e-3 | 31.3% faster | 0.61% | 0.847 to 0.844 Tc |
| Half the superheat | 43.3 to 41.0 | 46 | 0.93 Tc | 1.00 | 5.18e-3 | 3.14e-3 | 64.9% faster | 0.77% | 0.843 to 0.839 Tc |
| A higher pressure | 42.0 to 38.6 | 46 | 1.00 Tc | 1.14 | 7.78e-3 | 6.21e-3 | 25.3% faster | 0.48% | 0.850 to 0.847 Tc |
| A wider open edge | 37.5 to 34.2 | 62 | 1.00 Tc | 1.00 | 8.27e-3 | 6.02e-3 | 37.4% faster | 0.89% | 0.837 to 0.831 Tc |

The pressure is a share of that of boiling at 0.86 Tc. Each droplet rests 4,000 steps in a closed box first, then settles in the hot vapor
(30,000 steps for Li, Yu & Luo's), then is measured
(20,000 steps); other sizes' waits go roughly with their size
squared, and the largest is measured over 30,000 steps. The pressure by the edge stayed within
0.01% of what it is held at, the fastest flow was
2.4e-3 cells a step, and no droplet moved
more than 0.9 cells from the middle.

## Why droplets evaporate faster

The theory takes the surface to be thin and at the boiling temperature, and every unit of liquid
to take its whole latent heat from the heat conducted to it. On a simulated droplet none of the
three holds, and each can be measured. At the end of each run the temperature update's own
latent-heat term, T(∂p/∂T)_ρ ∇·u, is summed over the cells within 8 of the surface (where the
density crosses the mean of liquid's and vapor's). That is the heat taken up. What the evaporation
needs is the same sum on a smooth flow straight outwards, ∫T(∂p/∂T)_ρ d(1/ρ) along the
droplet's own densities and temperatures, times the liquid crossing the surface, from the fitted
line.

- **The latent-heat term takes up too little.** On a droplet it takes up
  12% to 19% less than the evaporation needs; on a flat layer, 0% to 2% more. The liquid evaporates all the same, so less heat has to be conducted to it. This is
  the false heat of a droplet at rest ([false heat](false-heat.md)), and more of it. With no
  superheat, at the higher pressure, the term does not take heat up but makes it,
  0.023 a step, and the droplet's D² still falls, at 2.7e-4, which needs 0.049 taken up: short by 0.072 a step, 1.0e-5 for each cell of surface. The same droplet in vapor at 1.00 Tc is short by 0.123 a step, 2.6e-5 for each cell of
  surface.
- **Not the speed of the spurious currents.** At half the viscosity the fastest flow is 3.1e-3 against 1.4e-3, and the droplet is short by 11.5% against 11.6% and 24.7% faster than theory against 25.3% faster.
- **The heat is taken up outside the surface**, 1.3 to 1.6 cells outside on a droplet, against 0.7 to 0.8 on a flat layer. Round a droplet most of the temperature's fall is close to the surface: the
  heat reaching Li, Yu & Luo's droplet is that of a flat gap 11 cells wide, so a cell matters.
- **The surface is colder than the boiling temperature.** This model keeps denser vapor round a
  small droplet than over a flat surface ([static droplet](static-droplet.md)), so at the pressure
  of boiling a droplet has to cool before it stops evaporating, and the hot vapor is then further
  above it. With the edge held at the pressure such a droplet has at rest, 1.142 times
  higher, the droplet is warmer (0.847 Tc at the end, against
  0.832) and 25% faster than theory, against
  37% faster.
- **Not the edge's distance:** with the edge a third further out the droplet is
  37% faster than theory.

Each effect as the factor it multiplies theory's rate by, from theory worked out again with what
was measured: the surface's temperature in place of the boiling temperature (with the latent heat
needed there), the surface moved out to where the heat is taken up, and the latent heat taken up
in place of the latent heat needed. The liquid is also denser than theory takes it to be, which
slows D² a little. What is left over is not explained; a droplet still cooling gives up heat that
the theory, which takes everything as steady, leaves out.

| Droplet | Against theory | Surface's temperature | its effect | Denser liquid | Heat taken up outside | its effect | Latent heat short by | its effect | Together | Left over |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Two thirds the size | ×1.52 | 0.829 Tc | ×1.12 | ×0.91 | 1.29 cells | ×1.19 | 15.3% | ×1.16 | ×1.41 | ×1.08 |
| Li, Yu & Luo's droplet | ×1.37 | 0.841 Tc | ×1.07 | ×0.94 | 1.35 cells | ×1.13 | 14.1% | ×1.15 | ×1.31 | ×1.05 |
| Half as large again | ×1.31 | 0.847 Tc | ×1.05 | ×0.97 | 1.48 cells | ×1.09 | 15.3% | ×1.16 | ×1.29 | ×1.02 |
| Half the superheat | ×1.65 | 0.843 Tc | ×1.19 | ×0.96 | 1.62 cells | ×1.15 | 19.5% | ×1.23 | ×1.60 | ×1.03 |
| A higher pressure | ×1.25 | 0.855 Tc | ×0.98 | ×0.97 | 1.30 cells | ×1.12 | 11.6% | ×1.12 | ×1.19 | ×1.05 |
| A wider open edge | ×1.37 | 0.840 Tc | ×1.08 | ×0.94 | 1.41 cells | ×1.12 | 15.8% | ×1.17 | ×1.33 | ×1.03 |
| A higher pressure, half the viscosity | ×1.25 | 0.855 Tc | ×0.98 | ×0.97 | 1.30 cells | ×1.12 | 11.5% | ×1.12 | ×1.19 | ×1.04 |

For the kettle: expect small droplets to evaporate markedly faster than a real fluid's would. The
largest part is the latent-heat term on a curved surface; a divergence taken another way is
untried.

## Not covered here

- Other conductivities: 0.2 everywhere is Li, Yu & Luo's choice. Li et al. 2015's, 0.028 times the
  density, gives liquid about the same and vapor about a nineteenth of it.
- A droplet on a wall, or falling, or a bubble.
- Condensation.
- The theory's own error from taking everything as steady: not separated out.
- Why the latent-heat term falls short on a curved surface and not on a flat one.
- A cylinder of liquid, curved one way only: not run.

## Against the last approved run

Each number with a pass mark, as how far it is from where it should be, beside the same
number from the last approved run (commit 2eb76a8, with no uncommitted changes, on NVIDIA GeForce RTX 4090).
The suite fails when one is more than 2 times as far off as approved, however much
room its pass mark leaves (`docs/features/validation-report.md`, "The guard").

| Number | Approved | This run |  |
| --- | --- | --- | --- |
| flat layer, rate off theory | 0.0121 | 0.0121 | ok |
| straightness of Li, Yu & Luo's droplet's line | 0.00719 | 0.00719 | ok |
| Li, Yu & Luo's droplet, latent heat short of needed | none | 0.141 | new |
| Li, Yu & Luo's droplet, rate left over | none | 0.0485 | new |

---

*Produced at commit 0880af9, with no uncommitted changes, on NVIDIA GeForce RTX 4090.*
