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

The pass marks are *proposed* (step 5c) and await the reviewing engineer's approval; they are
listed in `docs/testing.md`, "Opt-in tests".

|  | Found | Pass mark (proposed) | Result |
| --- | --- | --- | --- |
| Held (70°–110°): distance moved | 0.000 cells | below 1 cell | pass |
| Held (70°–110°): change of angle from the settled 90° droplet | 0.20° | below 1° | pass |
| Window 40°–80°: settled angle against 80° | 81.35° | within 3° | pass |
| Window 100°–140°: settled angle against 100° | 99.13° | within 3° | pass |
| Pushed at 0.5× Furmidge's force: distance moved over the last 12,000 steps | 0.001 cells | below 1 cell | pass |
| Pushed at 2× Furmidge's force: distance moved over the last 12,000 steps | 50.7 cells | above 10 cells | pass |

**A finding for the reviewing engineer: the droplet holds about twice as hard as real drops.**
It takes between 1.5 and 1.8 times Furmidge's force with k = 1 to move it. Furmidge's relation, F = k σ w (cos θR −
cos θA), leaves the factor k to the droplet's shape; reviewed by De Coninck et al. 2017 (arXiv
1707.06061, Eq. 2, which writes it k/2 and gives π/2 to 2), it lies between π/4 ≈ 0.79 and 1 in
this form. A guess at why: the wall judges the angle on the first layer of fluid, inside the
interface's width, where it differs from the droplet's shape further out. The pass marks above
check only that the droplet holds well below the force and slides well above it.
Without a window, at a fixed 90°, the push of 0.5× moved the droplet 40.9 cells over the last 12,000 steps: the hold is the window's,
not the lattice's.

## Held and at the window's ends

The angle is read from a sphere fitted to the droplet's upper surface, as in the
[contact-angle report](contact-angle.md).

| Floor | Settled angle | Moved | Base width (y) |
| --- | --- | --- | --- |
| held, 70°–110° | 89.83° | 0.000 cells | 47 |
| ends, 40°–80° | 81.35° | 0.003 cells | 51 |
| ends, 100°–140° | 99.13° | 0.003 cells | 43 |

![Angle against steps](hysteresis-angles.svg)

## Pushed

A sideways gravity g along x, applied as buoyancy, (ρ − ρ̄) g, so the droplet is pushed one way
and the vapor round it, slightly, the other. Furmidge's force with k = 1 is σ w (cos θR − cos θA)
= 0.068 × 47 × 0.6840 = 2.186, with σ = 0.068 the surface tension of a flat surface (step 3b) and w the settled
base's width across the push; the droplet's Σ(ρ − ρ̄) is 145749, so that force takes g = 1.500e-5. Each push runs 24,000 steps; the droplet leans in the first few thousand, so only the last 12,000 are judged.

| Floor and push | g | Moved, last stretch | Moved, all | Base width (y) at the end |
| --- | --- | --- | --- | --- |
| pushed 0.5×, 70°–110° | 7.50e-6 | 0.00 cells | 0.99 cells | 47 |
| pushed 1×, 70°–110° | 1.50e-5 | 0.00 cells | 1.98 cells | 47 |
| pushed 1.5×, 70°–110° | 2.25e-5 | 0.00 cells | 4.94 cells | 47 |
| pushed 1.8×, 70°–110° | 2.70e-5 | 13.10 cells | 28.27 cells | 39 |
| pushed 2×, 70°–110° | 3.00e-5 | 50.75 cells | 91.18 cells | 37 |
| pushed 3×, 70°–110° | 4.50e-5 | 135.13 cells | 265.44 cells | 35 |
| pushed 0.5×, fixed 90° | 7.50e-6 | 40.93 cells | 80.32 cells | 47 |

![Distance moved against steps](hysteresis-pushed.svg)

## Not covered here

- Drying: a droplet that loses liquid on a pinned base flattens until it reaches θR, and then its
  edge recedes; seen while building the step (a droplet in a 80°–100° window kept its base while
  its angle fell to 80°), not measured here.
- Walls that meet, other temperatures, and gravity downwards as well as along the floor.
- How the onset depends on the window's width and the droplet's size.

---

*Produced at commit 0467e39, with no uncommitted changes, on Apple M4 Max.*
