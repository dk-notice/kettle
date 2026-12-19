# Contact angle: droplets on a floor

Step 5b's validation of the contact angle at a wall, set by the geometric wetting condition with
characteristic lines (Ding & Spelt 2007; Liu & Ding 2015; in the pseudopotential model, Li, Yu &
Luo 2019, Eq. 11): droplets resting on a flat floor, with the simulation's own kernel, in float32
on the GPU. Written by `tests/validation/contact_angle_test.js` (`scripts/test.sh
validation`); all values in lattice units.

The box wraps round along x and y; the floor is its bottom 2 layers, and the wall lies
halfway between the last solid layer and the first fluid one. No gravity. The fluid is the
papers' at 0.86 Tc, viscosity 0.1, s_b = 0.8, s_3 = s_4 = 1.2, σ =
0.111. Every droplet starts at rest as a spherical cap at the Maxwell construction's
densities (a tanh profile 5 cells wide), meeting the floor 15° from the
angle asked for, towards 90° (the 90° droplet at 75°), and runs with the floor
set to the angle asked for: to reach it, the droplet must spread or bead up. Started further off,
as a hemisphere, the small droplet on a 135° floor beaded up so hard that it jumped off the floor.

Two sizes:

- **Small:** 160 × 160 × 80 cells, a droplet of the volume of a sphere of radius 24, 30,000 steps.
- **Large:** 128 × 128 × 144 cells, a droplet of the volume of a sphere of radius 48, 60,000 steps. Only at large angles: at 30° it would spread about 200 cells
  wide.

## Summary

The pass mark is approved (step 5b; engineer, 2026-12-18); it is listed
in `docs/testing.md`, "Opt-in tests". It applies at 45° and 90° on the small droplet and at 135°
on the large one.

|  | Found | Pass mark (approved) | Result |
| --- | --- | --- | --- |
| Settled angle against the one asked for (45°, small; 90°, small; 135°, large) | 1.71° at worst | within 3° | pass |
| Settled: change of the angle over the last 2,000 steps | 0.009° | below 0.2° | pass |

**A finding for the reviewing engineer: steep angles need large droplets.** On the small droplet
the angle comes out 140.2° at 135°; on the large one 136.7°. A droplet at a steep angle touches the floor on a small patch (L below), only a few interface
widths (about 4 cells each) across on the small droplet, and the angle there is poorly resolved.
In the kettle this matters for droplets and bubbles on a surface that shuns the liquid.

## Angles

The angle is read from the droplet's shape, not from the wall: a sphere is fitted by least
squares to the upper surface, where the density crosses 3.4394, the mean of the two
phases' (one point a column of cells, found by interpolating between cells). Points less than
4 cells above the wall are left out: there the wall's own density shapes the interface.
H is the fitted cap's height above the wall and L its base where it meets the wall; θ = 2
atan(2H/L). A droplet that "left the floor" beaded up into a ball that lifted off it. The fit
residual is the points' root-mean-square distance from the fitted sphere, in cells: a measure of
how spherical the droplet is. Above 90° only the part above the droplet's widest point is
fitted; on droplets drawn exactly, the fit gives the angle back within 0.05° from 45° to 150°
(`tests/cap_fit_test.js`), so a difference below is the simulation's, not the measurement's.

### Small droplet

| Asked for | Settled | Difference | H | L | Sphere radius | Points fitted | Fit residual | Change over last look | max \|u\| | Mass change |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 30° (no mark) | 31.36° | +1.36° | 13.60 | 96.94 | 93.14 | 5353 | 0.02 | 0.000° | 2.7×10⁻³ | 6.8×10⁻⁷ |
| 45° | 45.80° | +0.80° | 17.32 | 81.98 | 57.17 | 4233 | 0.02 | 0.000° | 2.8×10⁻³ | 4.3×10⁻⁶ |
| 60° (no mark) | 59.72° | −0.28° | 20.43 | 71.17 | 41.20 | 3397 | 0.02 | 0.000° | 2.2×10⁻³ | 3.5×10⁻⁷ |
| 90° | 90.03° | +0.03° | 26.34 | 52.65 | 26.32 | 2129 | 0.01 | 0.000° | 1.5×10⁻³ | 4.9×10⁻⁶ |
| 120° (no mark) | 119.80° | −0.20° | 31.70 | 36.75 | 21.18 | 1415 | 0.01 | 0.001° | 1.4×10⁻³ | 3.1×10⁻⁶ |
| 135° (no mark) | 140.23° | +5.23° | 35.24 | 25.49 | 19.92 | 1245 | 0.01 | 0.000° | 2.1×10⁻³ | 8.3×10⁻⁶ |
| 150° (no mark) | left the floor |  |  |  | 19.53 | 1201 | 0.01 |  |  |  |

### Large droplet

| Asked for | Settled | Difference | H | L | Sphere radius | Points fitted | Fit residual | Change over last look | max \|u\| | Mass change |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 135° | 136.71° | +1.71° | 83.43 | 66.22 | 48.28 | 7336 | 0.02 | 0.009° | 2.1×10⁻³ | 4.5×10⁻⁷ |
| 150° (no mark) | 155.50° | +5.50° | 90.78 | 39.42 | 47.53 | 7107 | 0.02 | 0.054° | 2.4×10⁻³ | 2.7×10⁻⁷ |

The last columns: how much the angle still moved over the last 2,000 steps, the largest speed anywhere (a still droplet should have none; the spurious currents of
the [static droplet](static-droplet.md) are the comparison), and how much the total mass changed
from the start (the mass uploaded) to the last look.

![Settled angle against the angle asked for](contact-angle-angles.svg)

![Cross-sections of three droplets](contact-angle-shapes.svg)

![Angle against steps](contact-angle-settling.svg)

## Not covered here

- Contact angle hysteresis (a droplet pinned until pushed hard enough): step 5c.
- Walls that meet: the angle along an edge or in a corner is not set by this rule (the solid
  cells there take the mean of their fluid neighbours, as at 90°;
  [contact angle](../features/contact-angle.md)).
- Gravity, other temperatures, and moving contact lines.

## Against the last approved run

Each number with a pass mark, as how far it is from where it should be, beside the same
number from the last approved run (commit 18d8cfd, with no uncommitted changes, on NVIDIA GeForce RTX 4090).
The suite fails when one is more than 2 times as far off as approved, however much
room its pass mark leaves; a number that is rounding noise (a run come to rest, the mass over a
long run) may be 10 times as far off (`docs/features/validation-report.md`, "The guard").

| Number | Approved | This run |  |
| --- | --- | --- | --- |
| settled angle, degrees off at worst | 1.71 | 1.71 | ok |
| settled: last change of the angle, degrees | 0.00877 | 0.00877 | ok (rounding noise) |

---

*Produced at commit 3232a3e, with no uncommitted changes, on NVIDIA GeForce RTX 4090.*
