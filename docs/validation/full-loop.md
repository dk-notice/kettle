# Full loop: does the condensate come back?

Step 8b's measurement: the app's kettle, a pool 100 cells deep over a block 28 cells across
held 14% of the critical temperature Tc above boiling, in a glass column whose roof slopes down to
a side pocket ([kettle.md](../features/kettle.md)). The roof is held at the boiling temperature
(0.86 Tc). Nothing places a bubble or a drop. Written by `tests/validation/full_loop_test.js`
(`scripts/test.sh validation`), through the commands the app runs; values in lattice units.
Amounts of liquid are masses (the sum of the density over liquid cells; a cell of liquid is
about 6.5).

The box is 76 × 64 × 179 cells. The roof falls 0.3 cells for each cell towards the pocket,
which is 10 cells wide and 14 deep, with its lip at height 136. Liquid meets the roof and the
pocket at 40°, the pocket's wall on the pool's side too, and the rest of the column's glass at 90°.

**What is put there at the start:** the roof has a film 5 cells thick and the pocket is heaped
8 cells over its lip, so the loop need not be waited for. The marks judge the second half of the
run, steps 180,000 to 360,000.

## Summary

The pass marks are proposed (step 8b), for the engineer reviewing the physics to approve. What
runs over the lip is the flow through the layer of cells there, read every 2,000 steps and added
up, so it is an estimate.

| Test | Found | Pass mark (proposed) | Result |
| --- | --- | --- | --- |
| Liquid spills over the lip to the pool, in the run's second half | 51,015, 2.26% of the pool's liquid | more than none | pass |
| It is new condensate: what spilled, plus what the roof and pocket gained or lost | 78,739 | more than none | pass |
| Bubbles still leave the block | 5, 4 of them in the second half | at least one in the second half | pass |
| The pool's liquid, at its furthest from the first look | 1.8% | within 5% | pass |
| The kettle's mass, at its furthest from the start | 1.6e-4 | within 1e-3 | pass |
| The vapor over the pool: its densest layer against its thinnest, at worst | 4.7% | within 5% | pass |
| The run ends in numbers | yes | yes | pass |

## Where the liquid is

| Step | Pool | Pocket | Roof | Roof wet | Spilled to the pool so far | Vapor's density over the pool |
| --- | --- | --- | --- | --- | --- | --- |
| 40,000 | 2,252,701 | 83,903 | 115,197 | 85% | 1,006 | 0.406 |
| 80,000 | 2,248,716 | 87,978 | 110,391 | 47% | 13,115 | 0.442 |
| 120,000 | 2,262,208 | 88,133 | 109,456 | 46% | 23,701 | 0.444 |
| 160,000 | 2,258,671 | 88,175 | 109,297 | 47% | 33,893 | 0.454 |
| 200,000 | 2,261,030 | 88,176 | 110,869 | 47% | 44,136 | 0.460 |
| 240,000 | 2,247,281 | 88,194 | 114,403 | 47% | 54,819 | 0.475 |
| 280,000 | 2,243,361 | 88,258 | 120,384 | 47% | 66,174 | 0.478 |
| 320,000 | 2,243,202 | 88,351 | 128,274 | 50% | 78,019 | 0.479 |
| 360,000 | 2,221,534 | 88,444 | 137,335 | 54% | 89,992 | 0.493 |

![Liquid on the roof, in the pocket, and spilled to the pool](full-loop-liquid.svg)

![The kettle, through the middle of the column and the pocket](full-loop-kettle.svg)

Vapor is white, liquid coloured from blue at the boiling temperature to orange at the critical
one, the block and the roof dark, the glass grey.

Bubbles that left the block: step 114,000 (14 cells across), step 182,000 (16 cells across), step 244,000 (17 cells across), step 302,000 (18 cells across), step 354,000 (19 cells across).

## Not covered here

- Where the kettle settles, and the heat in against the heat out: the
  [heat-and-mass report](heat-and-mass.md), from a longer run.
- Other slopes, pockets and contact angles: what was tried by hand is in
  [kettle.md](../features/kettle.md), "Decisions".
- How fast condensate should form.

## Against the last approved run

Each number with a pass mark, as how far it is from where it should be, beside the same
number from the last approved run (commit b64d3f5, with no uncommitted changes, on NVIDIA GeForce RTX 4090).
The suite fails when one is more than 2 times as far off as approved, however much
room its pass mark leaves; a number that is rounding noise (a run come to rest, the mass over a
long run) may be 10 times as far off (`docs/features/validation-report.md`, "The guard").

| Number | Approved | This run |  |
| --- | --- | --- | --- |
| Liquid spills back in the second half | true | true | ok |
| It is new condensate | true | true | ok |
| Bubbles leave in the second half | true | true | ok |
| The pool's liquid off its start | 0.0224 | 0.0176 | ok |
| The kettle's mass off its start | 1.23e-4 | 1.63e-4 | ok (rounding noise) |
| The vapor's unevenness | 0.0347 | 0.0471 | ok |

---

*Produced at commit 250923f, with no uncommitted changes, on NVIDIA GeForce RTX 4090.*
