# Full loop: does the condensate come back?

Step 8b's measurement: the app's kettle, a pool 100 cells deep over a block 28 cells across
held 14% of the critical temperature Tc above boiling, in a glass column whose roof slopes down to
a side pocket ([kettle.md](../features/kettle.md)). The roof is held at the boiling temperature
(0.86 Tc). Nothing places a bubble or a drop. Written by `tests/validation/full_loop_test.js`
(`scripts/test.sh validation`), through the commands the app runs; values in lattice units.
Amounts of liquid are masses (the sum of the density over liquid cells; a cell of liquid is
about 6.5).

The box is 76 × 64 × 159 cells. The roof falls 0.3 cells for each cell towards the pocket,
which is 10 cells wide and 14 deep, with its lip at height 116. Liquid meets the roof and the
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
| Liquid spills over the lip to the pool, in the run's second half | 96,868, 4.28% of the pool's liquid | more than none | pass |
| It is new condensate: what spilled, plus what the roof and pocket gained or lost | 138,701 | more than none | pass |
| Bubbles still leave the block | 5, 3 of them in the second half | at least one in the second half | pass |
| The pool's liquid, at its furthest from the first look | 2.2% | within 5% | pass |
| The kettle's mass, at its furthest from the start | 1.2e-4 | within 1e-3 | pass |
| The vapor over the pool: its densest layer against its thinnest, at worst | 3.5% | within 5% | pass |
| The run ends in numbers | yes | yes | pass |

## Where the liquid is

| Step | Pool | Pocket | Roof | Roof wet | Spilled to the pool so far | Vapor's density over the pool |
| --- | --- | --- | --- | --- | --- | --- |
| 40,000 | 2,272,815 | 87,148 | 97,473 | 53% | 8,092 | 0.432 |
| 80,000 | 2,273,009 | 87,631 | 98,247 | 41% | 11,820 | 0.431 |
| 120,000 | 2,275,731 | 88,432 | 101,896 | 41% | 10,927 | 0.419 |
| 160,000 | 2,256,817 | 89,344 | 114,353 | 45% | 5,018 | 0.429 |
| 200,000 | 2,248,448 | 89,413 | 122,474 | 46% | 15,076 | 0.440 |
| 240,000 | 2,247,667 | 89,265 | 127,412 | 49% | 34,984 | 0.453 |
| 280,000 | 2,238,862 | 89,065 | 135,326 | 50% | 57,709 | 0.465 |
| 320,000 | 2,219,897 | 88,913 | 149,717 | 54% | 80,260 | 0.472 |
| 360,000 | 2,210,376 | 88,840 | 160,678 | 57% | 105,922 | 0.479 |

![Liquid on the roof, in the pocket, and spilled to the pool](full-loop-liquid.svg)

![The kettle, through the middle of the column and the pocket](full-loop-kettle.svg)

Vapor is white, liquid coloured from blue at the boiling temperature to orange at the critical
one, the block and the roof dark, the glass grey.

Bubbles that left the block: step 106,000 (17 cells across), step 164,000 (19 cells across), step 218,000 (20 cells across), step 272,000 (19 cells across), step 324,000 (19 cells across).

## Not covered here

- Where the kettle settles, if it does: the pool, the roof's liquid and the vapor's density may
  still be moving when the run ends (the table).
- Other slopes, pockets and contact angles: what was tried by hand is in
  [kettle.md](../features/kettle.md), "Decisions".
- How fast condensate should form, and the heat in against the heat out: step 8c.

## Against the last approved run

This suite has no approved numbers on file yet, so nothing was compared
(`docs/features/validation-report.md`, "The guard").

| Number | Approved | This run |  |
| --- | --- | --- | --- |
| Liquid spills back in the second half | none | true | new |
| It is new condensate | none | true | new |
| Bubbles leave in the second half | none | true | new |
| The pool's liquid off its start | none | 0.0224 | new |
| The kettle's mass off its start | none | 1.23e-4 | new (rounding noise) |
| The vapor's unevenness | none | 0.0347 | new |

---

*Produced at commit b64d3f5, with no uncommitted changes, on NVIDIA GeForce RTX 4090.*
