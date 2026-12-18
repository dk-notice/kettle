# Contact angle: droplets on a floor

Step 5b's validation of the contact angle at a wall, set by the geometric wetting condition (Ding
& Spelt 2007; in the pseudopotential model, Li, Yu & Luo 2019 and Qin et al. 2021): droplets
resting on a flat floor, with the simulation's own kernel, in float32 on the GPU. Written by
`tests/validation/contact_angle_test.js` (`scripts/test.sh validation`); all values in lattice
units.

The box is 160 × 160 × 80 cells, wrapping round along x and y; the floor is its bottom
2 layers, and the wall lies halfway between the last solid layer and the first fluid one.
No gravity. The fluid is the papers' at 0.86 Tc, viscosity 0.1, s_b = 0.8, s_3 = s_4 =
1.2, σ = 0.111. Every droplet holds the volume of a sphere of radius 24
and starts at rest as a spherical cap at the Maxwell construction's densities (a tanh profile
5 cells wide), meeting the floor 15° from the angle asked for, towards 90°
(the 90° droplet at 75°). It runs 30,000 steps with the floor set to the angle asked for: to reach it, the droplet must spread or bead
up. Started further off, as a hemisphere, the droplet on a 135° floor beaded up so hard that it
jumped off the floor.

## Summary

The pass mark is *proposed* (step 5b) and awaits the reviewing engineer's approval; it is listed
in `docs/testing.md`, "Opt-in tests".

|  | Found | Pass mark (proposed) | Result |
| --- | --- | --- | --- |
| Settled angle against the one asked for, at 45°, 90°, 135° | 5.23° at worst | within 3° | **fail** |
| Settled: change of the angle over the last 2,000 steps | 0.000° | below 0.2° | pass |

## Angles

The angle is read from the droplet's shape, not from the wall: a sphere is fitted by least
squares to the upper surface, where the density crosses 3.4394, the mean of the two
phases' (one point a column of cells, found by interpolating between cells). Points less than
4 cells above the wall are left out: there the wall's own density shapes the interface.
H is the fitted cap's height above the wall and L its base where it meets the wall; θ = 2
atan(2H/L).

| Asked for | Settled | Difference | H | L | Sphere radius | Points fitted | Change over last look | max \|u\| | Mass change |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 30° (no mark) | 31.36° | +1.36° | 13.60 | 96.94 | 93.14 | 5353 | 0.000° | 2.7×10⁻³ | 3.8×10⁻⁶ |
| 45° | 45.80° | +0.80° | 17.32 | 81.98 | 57.17 | 4233 | 0.000° | 2.8×10⁻³ | 6.4×10⁻⁶ |
| 60° (no mark) | 59.72° | −0.28° | 20.43 | 71.17 | 41.20 | 3397 | 0.000° | 2.2×10⁻³ | 1.4×10⁻⁶ |
| 90° | 90.03° | +0.03° | 26.34 | 52.65 | 26.33 | 2129 | 0.000° | 1.5×10⁻³ | 2.0×10⁻⁵ |
| 120° (no mark) | 119.80° | −0.20° | 31.70 | 36.75 | 21.18 | 1417 | 0.001° | 1.4×10⁻³ | 4.2×10⁻⁸ |
| 135° | 140.23° | +5.23° | 35.24 | 25.49 | 19.92 | 1245 | 0.000° | 2.1×10⁻³ | 2.5×10⁻⁶ |
| 150° (no mark) | 180.00° | +30.00° | 63.74 | 0.00 | 19.53 | 1201 | 0.000° | 1.3×10⁻³ | 7.6×10⁻⁷ |

The last columns: how much the angle still moved over the last 2,000 steps, the largest speed anywhere (a still droplet should have none; the spurious currents of
the [static droplet](static-droplet.md) are the comparison), and how much the total mass changed
between the first look and the last.

![Settled angle against the angle asked for](contact-angle-angles.svg)

![Cross-sections of three droplets](contact-angle-shapes.svg)

![Angle against steps](contact-angle-settling.svg)

## Not covered here

- Contact angle hysteresis (a droplet pinned until pushed hard enough): step 5c.
- Walls that meet: the angle along an edge or in a corner is not set by this rule (the solid
  cells there take the mean of their fluid neighbours, as at 90°;
  [walls and gravity](../features/walls-and-gravity.md)).
- Gravity, other temperatures, and moving contact lines.
