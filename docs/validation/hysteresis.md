# Contact-angle hysteresis: a droplet held and pushed on a floor

Step 5c's validation of contact-angle hysteresis: a wall with a window of angles (θR, θA), the
receding and the advancing angle, inside which a contact line stays where it is. On the GPU with
the simulation's own kernel, in float32. The wall rule: the geometric wetting condition with
characteristic lines (Li, Yu & Luo 2019, Eq. 11) at the angle measured at each wall cell, clamped
into the window, where a wall cell whose angles all lie inside the window keeps its value from
the step before (Zhang et al. 2024, Phys. Fluids 36, 012130, Sec. II C;
[contact angle](../features/contact-angle.md)). Written by
`tests/validation/hysteresis_test.js` (`scripts/test.sh validation`); all values in lattice
units.

The box is 128 × 96 × 48 cells and wraps round along x and y; the floor is its bottom
2 layers. The fluid is the papers' at 0.86 Tc, viscosity 0.1, s_b = 0.8,
s_3 = s_4 = 1.2, σ = 0.111. One droplet, with the volume of a sphere of radius
20, first settles for 8,000 steps on the floor at a fixed 90°, where it meets the floor at 90.03° on a base 47 cells wide. Every run starts from that state. Not from the starting
profile: the droplet loses about a tenth of its liquid in its first thousand steps as its
densities settle, and a pinned droplet that shrinks gets flatter (step 5c, when trying the rule).

## Summary

The pass marks are approved (step 5c; engineer, 2026-12-18); they are
listed in `docs/testing.md`, "Opt-in tests".

|  | Found | Pass mark (approved) | Result |
| --- | --- | --- | --- |
| Held (70°–110°): distance moved | 0.002 cells | below 1 cell | pass |
| Held (70°–110°): change of angle from the settled 90° droplet | 0.20° | below 1° | pass |
| Window 40°–80°: settled angle against 80° | 81.34° | within 3° | pass |
| Window 100°–140°: settled angle against 100° | 99.13° | within 3° | pass |
| Pushed at 0.5× Furmidge's force: distance moved over the last 12,000 steps | 0.001 cells | below 1 cell | pass |
| Pushed at 2× Furmidge's force: distance moved over the last 12,000 steps | 50.7 cells | above 10 cells | pass |

**A finding for the reviewing engineer: the droplet holds somewhat harder than real drops, and
most of what step 5c found was this test's own headwind.** Furmidge's relation, F = k σ w (cos θR
− cos θA), leaves the factor k to the droplet's shape; reviewed by De Coninck et al. 2017 (arXiv
1707.06061, Eq. 2, which writes it k/2 and gives π/2 to 2), it lies between π/4 ≈ 0.79 and 1 in
this form. What it takes to move the droplet here, in multiples of that force with k = 1, depends
on what the push's buoyancy is measured from (step 5f; "Pushed" below):

- from the fluid's mean density, as step 5c pushed it: between 1.7 and 1.8 times. The vapor is pushed the other
  way and blows back past the droplet at 1.8e-2 (its mean speed half a box away, at the hardest push held);
- from Maxwell's vapor density: between 1.1 and 1.3 times, as on a vertical wall
  ([clinging-droplet report](clinging-droplet.md)), so the wall's direction makes no difference;
- from the vapor's own density in this box, which leaves the least wind (a slight tailwind): between 1.2 and 1.3 times.

At the hardest push it held against without the wind, the droplet's shape meets the floor at 113.3° in front and 69.7° behind, where the window is 110°
and 70°: the wall pass reads the front 3.5° lower than the shape is. Furmidge's force from the shape's own angles is 1.08 times the window's, which accounts for part of what is left. The wall pass takes the density's
change out from the wall half a cell further out than its gradient along it; lining the two up
changes the angle it measures by 1.4° at most over every run here, so that
offset is not the cause ("Angles at the droplet's edges" below).

The pass marks above check only that the droplet holds well below the force and slides well above
it. Without a window, at a fixed 90°, the push of 0.5× moved the droplet 40.9 cells over the last 12,000 steps: the hold is the window's,
not the lattice's.

## Held and at the window's ends

The angle is read from a sphere fitted to the droplet's upper surface, as in the
[contact-angle report](contact-angle.md).

| Floor | Settled angle | Moved | Base width (y) |
| --- | --- | --- | --- |
| held, 70°–110° | 89.83° | 0.002 cells | 47 |
| ends, 40°–80° | 81.34° | 0.003 cells | 51 |
| ends, 100°–140° | 99.13° | 0.003 cells | 43 |

![Angle against steps](hysteresis-angles.svg)

## Pushed

A sideways gravity g along x, applied as buoyancy, (ρ − ρ_ref) g. Furmidge's force with k = 1 is
σ w (cos θR − cos θA) = 0.068 × 47 × 0.6840 = 2.186, with σ = 0.068 the surface tension of a flat surface (step 3b) and w the settled
base's width across the push. The push on the droplet is g Σ(ρ − ρ_ref) over its cells, so the g
that gives Furmidge's force depends on ρ_ref, and so does what the vapor feels:

| Buoyancy measured from | ρ_ref | g for Furmidge's force | The vapor |
| --- | --- | --- | --- |
| the fluid's mean density | 0.7512 | 1.500e-5 | pushed against the droplet: a headwind |
| Maxwell's vapor density | 0.3796 | 1.403e-5 | denser than ρ_ref here, so pushed with the droplet: a slight tailwind |
| the vapor's own density, read half a box from the settled droplet | 0.4468 | 1.419e-5 | the least wind: a slight tailwind is left |

The box wraps round along x and is closed above and below by the floor, so vapor that is pushed
has nowhere to go but past the droplet. Each push runs 24,000
steps; the droplet leans in the first few thousand, so only the last 12,000 are judged.

| Floor and push | g | Moved, last stretch | Moved, all | Base width (y) at the end |
| --- | --- | --- | --- | --- |
| pushed 0.5×, 70°–110° | 7.50e-6 | 0.00 cells | 0.99 cells | 47 |
| pushed 1×, 70°–110° | 1.50e-5 | 0.00 cells | 1.98 cells | 47 |
| pushed 1.5×, 70°–110° | 2.25e-5 | 0.00 cells | 4.94 cells | 47 |
| pushed 1.7×, 70°–110° | 2.55e-5 | 0.00 cells | 8.56 cells | 47 |
| pushed 1.8×, 70°–110° | 2.70e-5 | 13.10 cells | 28.27 cells | 39 |
| pushed 2×, 70°–110° | 3.00e-5 | 50.74 cells | 91.15 cells | 37 |
| pushed 3×, 70°–110° | 4.50e-5 | 135.13 cells | 265.44 cells | 35 |
| pushed 1.1× from Maxwell's ρ_v, 70°–110° | 1.54e-5 | 0.00 cells | 4.81 cells | 47 |
| pushed 1.2× from Maxwell's ρ_v, 70°–110° | 1.68e-5 | 8.18 cells | 18.70 cells | 43 |
| pushed 1.3× from Maxwell's ρ_v, 70°–110° | 1.82e-5 | 45.89 cells | 69.89 cells | 37 |
| pushed 1× from the vapor's density, 70°–110° | 1.42e-5 | 0.00 cells | 3.25 cells | 47 |
| pushed 1.2× from the vapor's density, 70°–110° | 1.70e-5 | 0.00 cells | 5.72 cells | 47 |
| pushed 1.3× from the vapor's density, 70°–110° | 1.85e-5 | 20.22 cells | 33.97 cells | 37 |
| pushed 1.4× from the vapor's density, 70°–110° | 1.99e-5 | 50.48 cells | 78.79 cells | 37 |
| pushed 1.5× from the vapor's density, 70°–110° | 2.13e-5 | 65.90 cells | 110.02 cells | 37 |
| pushed 1.6× from the vapor's density, 70°–110° | 2.27e-5 | 78.96 cells | 137.45 cells | 35 |
| pushed 0.5×, fixed 90° | 7.50e-6 | 40.93 cells | 80.32 cells | 47 |

![Distance moved against steps](hysteresis-pushed.svg)

## Angles at the droplet's edges

At the end of each run, in the plane through the droplet's middle along the push
(`tests/validation/edge_angles.js`). **Shape:** a parabola through the edge's place in each
layer from 3 to 12 cells above the wall, followed down to the
wall; on the three droplets that are not pushed it reads 1.0° to 3.3° above the fitted sphere's angle.
**Wall:** what the wall pass measures at the contact line, −(the density's change from the first
fluid layer to the second) / (its gradient along the wall on the first). **Lined up:** the same
with the gradient taken as the mean of the two layers', so that both are centred between them.
The front is the edge the push points to. A droplet that slid is read while moving.

| Run | Front: shape | wall | lined up | Back: shape | wall | lined up |
| --- | --- | --- | --- | --- | --- | --- |
| held, 70°–110° | 91.6° | 87.4° | 87.3° | 91.6° | 87.4° | 87.3° |
| ends, 40°–80° | 84.7° | 79.1° | 79.1° | 84.7° | 79.4° | 79.4° |
| ends, 100°–140° | 100.2° | 96.7° | 96.6° | 100.2° | 96.7° | 96.6° |
| pushed 0.5×, 70°–110° | 99.6° | 95.0° | 94.9° | 84.7° | 79.2° | 79.2° |
| pushed 1×, 70°–110° | 105.8° | 102.3° | 102.1° | 77.1° | 71.9° | 71.7° |
| pushed 1.5×, 70°–110° | 108.1° | 104.7° | 104.6° | 70.9° | 66.9° | 66.4° |
| pushed 1.7×, 70°–110° | 110.9° | 107.2° | 106.6° | 69.5° | 67.5° | 66.3° |
| pushed 1.8×, 70°–110° | 113.9° | 110.1° | 110.0° | 67.9° | 65.4° | 65.2° |
| pushed 2×, 70°–110° | 114.3° | 110.1° | 109.8° | 66.6° | 64.9° | 64.6° |
| pushed 3×, 70°–110° | 114.3° | 110.3° | 109.6° | 61.7° | 63.4° | 62.8° |
| pushed 1.1× from Maxwell's ρ_v, 70°–110° | 113.1° | 109.6° | 109.6° | 69.8° | 65.6° | 65.7° |
| pushed 1.2× from Maxwell's ρ_v, 70°–110° | 113.1° | 110.0° | 109.6° | 68.7° | 67.4° | 66.2° |
| pushed 1.3× from Maxwell's ρ_v, 70°–110° | 114.5° | 110.3° | 110.3° | 66.8° | 65.3° | 64.8° |
| pushed 1× from the vapor's density, 70°–110° | 110.5° | 106.8° | 106.5° | 71.4° | 68.2° | 67.4° |
| pushed 1.2× from the vapor's density, 70°–110° | 113.3° | 109.7° | 109.8° | 69.7° | 67.7° | 66.5° |
| pushed 1.3× from the vapor's density, 70°–110° | 114.3° | 110.2° | 110.1° | 67.9° | 65.0° | 64.9° |
| pushed 1.4× from the vapor's density, 70°–110° | 114.8° | 110.4° | 110.3° | 66.9° | 64.7° | 64.5° |
| pushed 1.5× from the vapor's density, 70°–110° | 113.5° | 110.4° | 110.7° | 66.2° | 66.7° | 65.3° |
| pushed 1.6× from the vapor's density, 70°–110° | 115.4° | 110.3° | 110.0° | 65.4° | 66.3° | 65.0° |
| pushed 0.5×, fixed 90° | 93.5° | 88.2° | 88.2° | 90.6° | 87.0° | 86.9° |

Pushed, the back edge reaches the window's lower end first and gives way a few cells; the droplet
breaks free once the wall measures the front at 110°.

## The vapor's flow

At the end of each pushed run. **Wind:** the mean speed along the push over the plane half a box
from the droplet's middle, where there is only vapor; negative is against the push. **Fastest:**
the largest speed anywhere, and where: cells ahead of the droplet's middle and above the wall
(the settled droplet's radius is 23.5).

| Run | Wind | Fastest | Ahead | Above the wall |
| --- | --- | --- | --- | --- |
| pushed 0.5×, 70°–110° | -5.42e-3 | 1.46e-2 | -4 | 23.5 |
| pushed 1×, 70°–110° | -1.07e-2 | 2.86e-2 | -8 | 23.5 |
| pushed 1.5×, 70°–110° | -1.60e-2 | 4.18e-2 | -10 | 23.5 |
| pushed 1.7×, 70°–110° | -1.79e-2 | 4.68e-2 | -11 | 23.5 |
| pushed 1.8×, 70°–110° | -1.83e-2 | 4.82e-2 | -12 | 23.5 |
| pushed 2×, 70°–110° | -1.98e-2 | 5.22e-2 | -13 | 23.5 |
| pushed 3×, 70°–110° | -2.88e-2 | 7.37e-2 | -17 | 23.5 |
| pushed 1.1× from Maxwell's ρ_v, 70°–110° | 5.68e-3 | 1.38e-2 | 28 | 12.5 |
| pushed 1.2× from Maxwell's ρ_v, 70°–110° | 6.46e-3 | 1.54e-2 | 28 | 14.5 |
| pushed 1.3× from Maxwell's ρ_v, 70°–110° | 7.50e-3 | 1.75e-2 | 28 | 15.5 |
| pushed 1× from the vapor's density, 70°–110° | 2.41e-3 | 1.08e-2 | 28 | 12.5 |
| pushed 1.2× from the vapor's density, 70°–110° | 2.95e-3 | 1.31e-2 | 28 | 12.5 |
| pushed 1.3× from the vapor's density, 70°–110° | 3.71e-3 | 1.47e-2 | 28 | 14.5 |
| pushed 1.4× from the vapor's density, 70°–110° | 4.27e-3 | 1.63e-2 | 28 | 14.5 |
| pushed 1.5× from the vapor's density, 70°–110° | 4.64e-3 | 1.77e-2 | 28 | 14.5 |
| pushed 1.6× from the vapor's density, 70°–110° | 5.00e-3 | 1.90e-2 | 28 | 15.5 |
| pushed 0.5×, fixed 90° | -5.05e-3 | 1.41e-2 | -7 | 23.5 |

In the three runs that are not pushed, the fastest speed is 1.7e-3, in the first layer of fluid.

## Not covered here

- Drying: a droplet that loses liquid on a pinned base flattens until it reaches θR, and then its
  edge recedes; seen while building the step (a droplet in a 80°–100° window kept its base while
  its angle fell to 80°), not measured here.
- Walls that meet, other temperatures, and gravity downwards as well as along the floor.
- How the onset depends on the window's width and the droplet's size.
- What is left once the wind is gone: the droplet still holds harder than Furmidge's force from
  its shape's own angles. Not looked into.

## Against the last approved run

Each number with a pass mark, as how far it is from where it should be, beside the same
number from the last approved run (commit 18d8cfd, with no uncommitted changes, on NVIDIA GeForce RTX 4090).
The suite fails when one is more than 2 times as far off as approved, however much
room its pass mark leaves (`docs/features/validation-report.md`, "The guard").

| Number | Approved | This run |  |
| --- | --- | --- | --- |
| held: cells moved | 0.00158 | 0.00158 | ok |
| held: change of angle, degrees | 0.199 | 0.199 | ok |
| window 40°–80°: degrees off 80° | 1.34 | 1.34 | ok |
| window 100°–140°: degrees off 100° | 0.866 | 0.866 | ok |
| pushed, held: cells moved | 6.07e-4 | 6.07e-4 | ok |
| pushed, sliding: least distance over distance moved | 0.197 | 0.197 | ok |

---

*Produced at commit e3ce6b3, with no uncommitted changes, on NVIDIA GeForce RTX 4090.*
