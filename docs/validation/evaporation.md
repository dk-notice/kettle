# Evaporation

Step 7c2's check of evaporation against theory. Liquid in hotter vapor takes heat from it and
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
droplet is 37% faster, one half as large again 31% faster. Part of that is
the denser vapor this model keeps round a droplet; the larger part is not explained (below). The
droplets' rates therefore carry no pass mark. The marks are proposed (step 7c2), for the engineer
reviewing the physics to approve.

| Test | Found | Pass mark (proposed) | Result |
| --- | --- | --- | --- |
| Flat layer, 65 cells from the open edge: rate against theory | 1.2% faster | within 10% | pass |
| Straightness of Li, Yu & Luo's droplet's line: furthest point off it, as a share of its fall | 0.72% | within 2% | pass |
| Li, Yu & Luo's droplet: rate against theory | 37.0% faster | none | reported |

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

| Gap to the edge | Vapor | Rate | Theory's | Against theory | Liquid's temperature |
| --- | --- | --- | --- | --- | --- |
| 13.5 | 1.00 Tc | 3.85e-4 | 3.61e-4 | 6.6% faster | 0.8464 Tc |
| 36.8 | 1.00 Tc | 1.36e-4 | 1.33e-4 | 2.3% faster | 0.8562 Tc |
| 65.2 | 1.00 Tc | 7.59e-5 | 7.50e-5 | 1.2% faster | 0.8581 Tc |
| 36.1 | 0.93 Tc | 7.39e-5 | 7.06e-5 | 4.6% faster | 0.8582 Tc |

The liquid is colder than the 0.86 Tc it boils at, and the faster it evaporates the colder it is:
by 0.014 Tc at the narrowest gap and
0.002 Tc at the widest. The surface is about five cells thick and
takes up heat through all of it, so the temperature still falls on the way in through it; that is
the likely reason, not a tested one. The rate is off by more the narrower the gap, as if the heat were
taken up about a cell outside the surface.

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

- **Denser vapor round a droplet: part of it.** This model keeps denser vapor round a small droplet
  than over a flat surface ([static droplet](static-droplet.md)), so at the pressure of boiling a
  droplet has to cool before it stops evaporating, and the hot vapor is then further above it.
  With the edge held at the pressure such a droplet has at rest, 1.142 times higher,
  the droplet is warmer (0.847 Tc at the end, against
  0.832) and 25% faster than theory, against
  37% faster.
- **The false heat: a few percent, by estimate.** A droplet at rest makes a little heat of its own
  ([false heat](false-heat.md)). Measured by hand with this page's conductivity and c_v, not by
  this suite, it comes to 6 to 8×10⁻⁶ a step for each cell of surface, 2 to 6% of the heat these
  droplets take up.
- **Not the edge's distance:** with the edge a third further out the droplet is
  37% faster than theory.
- **The rest is not explained.** It is the larger part, and it does not show on a flat layer, so
  it has to do with the surface being curved.

For the kettle: expect small droplets to evaporate markedly faster than a real fluid's would.

## Not covered here

- Other conductivities: 0.2 everywhere is Li, Yu & Luo's choice. Li et al. 2015's, 0.028 times the
  density, gives liquid about the same and vapor about a nineteenth of it.
- A droplet on a wall, or falling, or a bubble.
- Condensation.
- The theory's own error from taking everything as steady: not separated out.

## Against the last approved run

Each number with a pass mark, as how far it is from where it should be, beside the same
number from the last approved run (commit 2eb76a8, with no uncommitted changes, on NVIDIA GeForce RTX 4090).
The suite fails when one is more than 2 times as far off as approved, however much
room its pass mark leaves (`docs/features/validation-report.md`, "The guard").

| Number | Approved | This run |  |
| --- | --- | --- | --- |
| flat layer, rate off theory | 0.0121 | 0.0121 | ok |
| straightness of Li, Yu & Luo's droplet's line | 0.00719 | 0.00719 | ok |

---

*Produced at commit c86a175, with uncommitted changes, on NVIDIA GeForce RTX 4090.*
