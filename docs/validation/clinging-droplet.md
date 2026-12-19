# Clinging droplet: a droplet on a vertical wall, held and sliding under gravity

Step 5e's validation of droplets on the column's glass: the contact angle on a side wall, and a
droplet held on it by contact-angle hysteresis against gravity
([contact angle](../features/contact-angle.md)). On the GPU with the simulation's own kernel, in
float32. Written by `tests/validation/clinging_droplet_test.js` (`scripts/test.sh validation`);
all values in lattice units.

The box is 48 × 96 × 128 cells and wraps round along y and z; the wall is its 2
layers at the low end of x, and gravity pulls along −z, down the wall. It is the
[hysteresis suite](hysteresis.md)'s box turned on its side. The fluid is the papers' at 0.86 Tc,
viscosity 0.1, s_b = 0.8, s_3 = s_4 = 1.2, σ = 0.111. Every droplet has
the volume of a sphere of radius 20.

## Summary

The pass marks are approved (step 5e; engineer, 2026-12-18); they are
listed in `docs/testing.md`, "Opt-in tests".

|  | Found | Pass mark (approved) | Result |
| --- | --- | --- | --- |
| Wall at 60°, no gravity: settled angle | 59.73° | within 3° | pass |
| Wall at 90°, no gravity: settled angle | 90.03° | within 3° | pass |
| Wall at 120°, no gravity: settled angle | 120.02° | within 3° | pass |
| Pulled at 0.5× Furmidge's weight: distance moved over the last 12,000 steps | 0.000 cells | below 1 cell | pass |
| Pulled at 0.5× Furmidge's weight: liquid kept over the run | 99.95% | within 2% of the start | pass |
| Pulled at 2× Furmidge's weight: distance moved over the last 12,000 steps | 140.2 cells | above 10 cells | pass |

Under gravity the droplet breaks free between 1.1 and 1.3 times Furmidge's weight with k = 1, as it does pushed
along a floor by the same buoyancy; pushed from the fluid's mean density it holds harder, against
a headwind of vapor ([hysteresis report](hysteresis.md), step 5f).

## The contact angle on a wall across x

No gravity. Each droplet starts as a cap 15° from its angle, towards 90°, and runs
20,000 steps; the angle is read from a sphere fitted to its
surface, as in the [contact-angle report](contact-angle.md).

| Wall | Settled angle | Difference | Base width | Fit residual (cells) |
| --- | --- | --- | --- | --- |
| 60° | 59.73° | -0.27° | 61.5 | 0.017 |
| 90° | 90.03° | 0.03° | 47.0 | 0.011 |
| 120° | 120.02° | 0.02° | 33.6 | 0.011 |

![Angle against steps](clinging-droplet-angles.svg)

## Pulled down the wall

A hemisphere settles for 8,000 steps on the wall at a fixed
90°; every pull starts from that state, with a 70°–110° window on the
wall. Gravity is applied as buoyancy measured from the vapor's density, −(ρ − ρ_v) g with
ρ_v = 0.3796, so the vapor feels no force
([sealed column](sealed-column.md)). Furmidge's force with k = 1 is σ w (cos θR − cos θA) =
0.068 × 47 × 0.6840 = 2.186, with w
the settled base's width across the pull; the droplet's Σ(ρ − ρ_v) is 155869, so it weighs that much at g = 1.403e-5. Each pull runs 24,000 steps; the droplet sags in the first few thousand, so only the last 12,000 are judged for
movement. The liquid is Σ(ρ − ρ_v) over the cells denser than the mid density, against its value
when the pull began: a droplet losing liquid is evaporating, not sliding.

| Pull | g | Moved, last stretch | Moved, all | Liquid kept | Base width (y) at the end |
| --- | --- | --- | --- | --- | --- |
| 0× | 0.00e+0 | 0.00 cells | 0.00 cells | 100.04% | 47 |
| 0.5× | 7.01e-6 | 0.00 cells | 1.52 cells | 99.95% | 47 |
| 1× | 1.40e-5 | 0.00 cells | 3.59 cells | 99.96% | 47 |
| 1.1× | 1.54e-5 | 0.00 cells | 4.81 cells | 99.93% | 47 |
| 1.2× | 1.68e-5 | 8.18 cells | 18.70 cells | 99.09% | 43 |
| 1.3× | 1.82e-5 | 45.87 cells | 69.87 cells | 98.27% | 37 |
| 1.5× | 2.10e-5 | 78.07 cells | 133.99 cells | 98.09% | 35 |
| 2× | 2.81e-5 | 140.16 cells | 259.16 cells | 97.80% | 35 |
| 3× | 4.21e-5 | 229.94 cells | 442.94 cells | 96.64% | 31 |

![Distance moved down the wall against steps](clinging-droplet-fall.svg)

![Liquid kept against steps](clinging-droplet-liquid.svg)

## Not covered here

- Several droplets in one box, which feed one another through the vapor (the app's Glass column
  scene: [app.md](../features/app.md), "Known limits").
- Buoyancy measured from the fluid's mean density under gravity; other windows and droplet sizes;
  the angles at a sliding droplet's front and back.
- Walls that meet, and other temperatures.

## Against the last approved run

Each number with a pass mark, as how far it is from where it should be, beside the same
number from the last approved run (commit 18d8cfd, with no uncommitted changes, on NVIDIA GeForce RTX 4090).
The suite fails when one is more than 2 times as far off as approved, however much
room its pass mark leaves (`docs/features/validation-report.md`, "The guard").

| Number | Approved | This run |  |
| --- | --- | --- | --- |
| wall at 60°: settled angle, degrees off | 0.271 | 0.271 | ok |
| wall at 90°: settled angle, degrees off | 0.0262 | 0.0262 | ok |
| wall at 120°: settled angle, degrees off | 0.0178 | 0.0178 | ok |
| held: cells moved | 0 | 0 | ok |
| held: liquid lost or gained | 5.13e-4 | 5.13e-4 | ok |
| sliding: least distance over distance moved | 0.0713 | 0.0713 | ok |

---

*Produced at commit e3ce6b3, with no uncommitted changes, on NVIDIA GeForce RTX 4090.*
