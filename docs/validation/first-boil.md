# First boil: does the kettle boil by itself?

Step 8a's measurement: a sealed glass column with a pool of liquid over a metal block held hotter
than boiling, a lid held at the boiling temperature (0.86 Tc) and glass that insulates, under
gravity. The fluid feels its temperature ([heated fluid](../features/heated-fluid.md)) and
nothing places a bubble. The column is straight, with a level lid; the app's kettle, with a sloped
roof and a side pocket, is in the [full-loop report](full-loop.md). Written by `tests/validation/first_boil_test.js`
(`scripts/test.sh validation`), through the commands of the app's Kettle scene
(`src/commands/kettle.js`); values in lattice units, temperatures as shares of the critical
temperature Tc.

The kettle is 60 cells across inside and 156 tall, with a pool 100 cells deep over a block 28 cells across and 12 tall
that liquid meets at 40°. The lid starts wet, with 5 cells of liquid. Gravity is
3e-5, as buoyancy measured from the density of vapor at the lid's temperature
([walls and gravity](../features/walls-and-gravity.md)). Viscosity 0.1; conduction is Li et al.
2015's (c_v = 6, a conductivity of 0.028 times the density). A run is looked at every 2,000 steps, so "first" below means the first look that saw it. Vapor in the pool counts as a
bubble that has left the block when 100 cells or more of it touch neither the block nor vapor
that does.

## Summary

The pass marks are proposed (step 8a), for the engineer reviewing the physics to approve.

| Test | Found | Pass mark (proposed) | Result |
| --- | --- | --- | --- |
| Vapor forms on the block by itself at 14% of Tc above boiling | by step 16,000 | it does | pass |
| A bubble leaves the block | 3 in 240,000 steps, the first at step 102,000, 17 cells across | at least one | pass |
| The kettle's mass, at its furthest from the start | 3.0e-5 | within 1e-3 | pass |
| The vapor over the pool: its densest layer against its thinnest, at worst | 5.0% | within 5% | pass |
| Runs that ended in numbers that are not numbers | none | none | pass |

## How hot the block must be

Each run starts with the pool at the boiling temperature and the block at its superheat, and is
given 80,000 steps (the kettle's own, at 14%, 240,000).

| Block above boiling | Vapor first on the block (step) | Hottest fluid by then or at the end |
| --- | --- | --- |
| 8% of Tc | none in 80,000 steps | 0.938 Tc |
| 10% of Tc | none in 80,000 steps | 0.958 Tc |
| 12% of Tc | none in 80,000 steps | 0.978 Tc |
| 14% of Tc | 16,000 | 0.992 Tc |

Li et al. 2015's kettle, in 2D, shows no boiling at a wall 9.1% of Tc above
boiling and boiling at 12.5% (`research/validation.md`).

## The kettle's run

| Bubble | First seen clear of the block (step) | Across then (cells) | Followed for (steps) | Its underside last seen over the block's top (cells) |
| --- | --- | --- | --- | --- |
| 1 | 102,000 | 17 | 12,000 | 57 |
| 2 | 162,000 | 19 | 16,000 | 70 |
| 3 | 218,000 | 19 | 16,000 | 70 |

Bubbles are counted in the 82 cells over the block's top, up to 6 cells under the pool's surface. A bubble no longer
seen has condensed in the pool or reached its surface; which is not told apart here.

![Vapor on the block and clear of it](first-boil-vapor.svg)

![The kettle's first bubble, through the middle of the column](first-boil-kettle.svg)

Vapor is white, liquid coloured from blue at the boiling temperature to orange at the critical
one, the block and the lid dark, the glass grey.

## A bubble's size against Fritz's correlation

D = 0.0208 θ √(γ/(g Δρ)): the size at which buoyancy pulls a bubble off a wall that liquid meets at θ
degrees. It is meant for a wall little hotter than boiling, which this block is not, so it is a
comparison, not a pass mark.

| Temperature | Surface tension γ |
| --- | --- |
| 0.86 Tc | 0.0683 |
| 0.90 Tc | 0.0427 |
| 0.93 Tc | 0.0257 |

Each γ is from the pressure jump into one droplet at rest, as in the
[static droplet report](static-droplet.md), which has 0.0683 at 0.86 Tc.

| Block's angle | Bubble first seen clear (step) | Across (cells) | Liquid beside it | Fritz at 0.86 Tc (found over it) | Fritz at the liquid's temperature (found over it) |
| --- | --- | --- | --- | --- | --- |
| 40° | 102,000 | 17.3 | 0.924 Tc | 16.1 (1.08 ×) | 11.9 (1.46 ×) |
| 40° | 162,000 | 19.0 | 0.924 Tc | 16.1 (1.18 ×) | 11.8 (1.60 ×) |
| 40° | 218,000 | 18.8 | 0.927 Tc | 16.1 (1.17 ×) | 11.6 (1.62 ×) |
| 110° | 92,000 | 25.1 | 0.907 Tc | 44.1 (0.57 ×) | 36.0 (0.70 ×) |
| 110° | 142,000 | 25.8 | 0.917 Tc | 44.1 (0.58 ×) | 34.1 (0.76 ×) |

Looks are 2,000 steps apart, so a bubble has been clear for up to that long, and has begun to
shrink, when it is first measured. At 110° the correlation's bubble would be wider than the block's
28 cells: a guess at why those found are smaller is that the block's edge sets their size.

## What the settings change

Each run is the kettle with the settings its name gives changed, at 14% of Tc above boiling.

| Run | Steps | Vapor first on the block (step) | Most of the block's top dry (of 784 cells) | Bubbles that left the block | Fastest flow (cells a step) | Vapor's density over the pool, first look → last |  |
| --- | --- | --- | --- | --- | --- | --- | --- |
| The kettle | 240,000 | 16,000 | 332 | 3: step 102,000 (17 cells), step 162,000 (19 cells), step 218,000 (19 cells) | 0.007 | 0.406 → 0.447 |  |
| Block at 110°, as the column's | 160,000 | 16,000 | 712 | 2: step 92,000 (25 cells), step 142,000 (26 cells) | 0.017 | 0.406 → 0.457 |  |
| Pool 48 cells deep, in the app's column | 120,000 | 10,000 | 456 | 1: step 108,000 (6 cells) | 0.070 | 0.409 → 0.554 |  |
| Pool 48 cells deep, with a dry lid | 120,000 | 10,000 | 440 | none | 0.086 | 0.405 → 0.609 |  |
| Pool 48 cells deep, at gravity 1×10⁻⁴ | 60,000 | 18,000 | 32 | none | 0.006 | 0.406 → 0.468 |  |
| Column twice as wide (124 cells inside) | 160,000 | 16,000 | 224 | none | 0.003 | 0.406 → 0.415 |  |

![The block at 110°](first-boil-110.svg)

![The pool 48 cells deep](first-boil-shallow.svg)

![The column twice as wide](first-boil-wide.svg)

## Not covered here

- Condensate running off the roof and its way back to the pool: the
  [full-loop report](full-loop.md). Here the film on the lid only thickens.
- The heat the block gives against the heat the roof takes: the
  [heat-and-mass report](heat-and-mass.md), on the app's kettle.
- Why boiling starts later than in Li et al. 2015's kettle: the
  [boiling-onset report](boiling-onset.md).
- Whether a bubble's size goes as 1/√g, as Fritz's does: at gravity 1×10⁻⁴ none left the block.
- A block held at a power, not a temperature; glass that conducts heat.
- Superheats between those tried, and above 14%, where the block would be hotter than
  the critical temperature.
- Runs long enough for the pool to warm through: a bubble here rises into liquid still near the
  temperature it started at.
- Whether a bubble no longer seen condensed or reached the surface.

## Against the last approved run

Each number with a pass mark, as how far it is from where it should be, beside the same
number from the last approved run (commit 72af49f, with no uncommitted changes, on NVIDIA GeForce RTX 4090).
The suite fails when one is more than 2 times as far off as approved, however much
room its pass mark leaves; a number that is rounding noise (a run come to rest, the mass over a
long run) may be 10 times as far off (`docs/features/validation-report.md`, "The guard").

| Number | Approved | This run |  |
| --- | --- | --- | --- |
| Vapor forms on the block | true | true | ok |
| A bubble leaves the block | true | true | ok |
| The kettle's mass off its start | 3.04e-5 | 3.04e-5 | ok (rounding noise) |
| The vapor's unevenness | 0.0498 | 0.0498 | ok |

---

*Produced at commit b1d3689, with no uncommitted changes, on NVIDIA GeForce RTX 4090.*
