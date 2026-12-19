# Poiseuille flow

Step 5a's validation of the walls: flow driven by a uniform force between two flat walls, with
halfway bounce-back, the D3Q19 cascaded collision (Fei, Luo & Li 2018) and Esoteric Pull, in
float32 on the GPU. Written by `tests/validation/poiseuille_test.js` (`scripts/test.sh
validation`); all values in lattice units.

## Summary

The pass mark is approved (step 5a; engineer, 2026-12-18); it is listed
in `docs/testing.md`, "Opt-in tests".

| Test | Viscosity | Rates | Relative L2 error | Pass mark (approved) | Result |
| --- | --- | --- | --- | --- | --- |
| Poiseuille profile | 0.1 | all 1 | 0.029% | within 1% | pass |
| Poiseuille profile | 0.1 | Fei et al. 2020 | 0.035% | within 1% | pass |

## The flow

32 fluid cells between solid cells at y = 0 and y = 33; one cell along x and z, which
wrap round. A uniform force F along x, chosen so the exact steady profile
u(y) = F (y − ½)(32 + ½ − y) / (2ρν) peaks at 0.01: the walls are taken to sit halfway
between the last fluid cell and the first solid one, at y = ½ and y = 32 + ½. Started at rest,
run for twelve e-folds of the slowest decaying mode (ν(π/32)²), then compared with the exact
profile by the relative L2 error √(Σ(u − u_exact)² / Σu_exact²), the measure the Kolmogorov flow
uses ([one-phase flow](one-phase-flow.md)). The velocity is (j + F/2)/ρ, as the collision uses it.

![Velocity profile at ν = 0.1](poiseuille-profile.svg)

## Where the wall lands

A parabola fitted to the simulated profile crosses zero where the flow "sees" the wall. Halfway
bounce-back aims for 0.5 cells outside the last fluid cell's centre. How close it lands depends on
Ginzburg's Λ = (1/s_ν − ½)(1/s_3 − ½): at Λ = 3/16 = 0.1875 it is exactly halfway for this flow
(Ginzburg & d'Humières 2003, for the two-relaxation-time model, where the odd rate stands in
s_3's place). The table shows the cascaded collision following it: past halfway where Λ is above
3/16, short of it below.

| ν | Rates | s_3 | Λ | Wall (cells out) | Relative L2 error |
| --- | --- | --- | --- | --- | --- |
| 1/6 | all 1 | 1 | 0.2500 | 0.5026 | 0.019% |
| 0.1 | all 1 | 1 | 0.1500 | 0.4986 | 0.029% |
| 0.03 | all 1 | 1 | 0.0450 | 0.4942 | 0.091% |
| 0.01 | all 1 | 1 | 0.0150 | 0.4934 | 0.369% |
| 1/6 | Fei et al. 2020 | 1.2 | 0.1667 | 0.4991 | 0.049% |
| 0.1 | Fei et al. 2020 | 1.2 | 0.1000 | 0.4964 | 0.035% |
| 0.03 | Fei et al. 2020 | 1.2 | 0.0300 | 0.4936 | 0.047% |
| 0.01 | Fei et al. 2020 | 1.2 | 0.0100 | 0.4928 | 0.082% |

Only ν = 0.1 carries the mark: it is the viscosity the two-phase runs use. Lower viscosities
show the trend toward lower viscosity, nearer water's (how viscosity maps to real units:
`docs/features/real-speed.md`); step 6 picks the operating viscosity.

## Not covered here

- Walls next to two phases: the [contact angle](contact-angle.md) page.
- Walls that aren't flat or aren't along the grid's axes: the column is square
  ([walls and gravity](../features/walls-and-gravity.md), "Decisions"), so every wall is flat
  and axis-aligned.

## Against the last approved run

Each number with a pass mark, as how far it is from where it should be, beside the same
number from the last approved run (commit 18d8cfd, with no uncommitted changes, on NVIDIA GeForce RTX 4090).
The suite fails when one is more than 2 times as far off as approved, however much
room its pass mark leaves (`docs/features/validation-report.md`, "The guard").

| Number | Approved | This run |  |
| --- | --- | --- | --- |
| profile error, rates all 1 | 2.91e-4 | 2.91e-4 | ok |
| profile error, rates Fei et al. 2020 | 3.51e-4 | 3.51e-4 | ok |

---

*Produced at commit e3ce6b3, with no uncommitted changes, on NVIDIA GeForce RTX 4090.*
