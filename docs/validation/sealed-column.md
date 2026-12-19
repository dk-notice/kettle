# Sealed column

Step 5e's check that a sealed column survives gravity: a still liquid pool under its own vapor,
between a solid floor and ceiling, with gravity as buoyancy, F = −(ρ − ρ_ref)g along −z, and two
choices of ρ_ref. The boiling papers (Li et al. 2015, Fei et al. 2020) take the fluid's mean
density ρ̄; their columns are open at the top. Vapor is lighter than the mean, so in a sealed
column that force presses it against the ceiling ([hydrostatic pool](hydrostatic.md)). With
ρ_ref the vapor's density from the Maxwell construction, ρ_v = 0.3796, the
vapor feels no force and the liquid its weight less the vapor's it displaces. Written by
`tests/validation/sealed_column_test.js` (`scripts/test.sh validation`); all values in lattice
units.

## Summary

The pass marks are approved (step 5e; engineer, 2026-12-18); they are
listed in `docs/testing.md`, "Opt-in tests". Both are on the run with ρ_ref = ρ_v at
g = 3e-5.

| Test | Measured | Expected | Difference | Pass mark (approved) | Result |
| --- | --- | --- | --- | --- | --- |
| Vapor under the ceiling against vapor next to the liquid | 0.3780 | 0.3786 | -0.16% | within 1% | pass |
| Liquid dp/dz against −(ρ − ρ_v)g | -1.8480e-4 | -1.8484e-4 | -0.02% | within 1% | pass |

## Both rules at three gravities

| Buoyancy from | g | ρ_ref | Vapor next to the liquid | Vapor under the ceiling | Denser by | Liquid dp/dz against −(ρ − ρ_ref)g | Surface z | Largest |u| |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| the mean, ρ̄ | 1e-5 | 2.8584 | 0.3854 | 0.4397 | +14.08% | -0.02% | 63.79 | 1.6e-5 |
| the mean, ρ̄ | 3e-5 | 2.8584 | 0.3977 | 0.5843 | +46.93% | +0.04% | 62.56 | 1.4e-5 |
| the mean, ρ̄ | 6e-5 | 2.8584 | broke down: the density stopped being finite |  |  |  |  |  |
| the vapor, ρ_v | 1e-5 | 0.3796 | 0.3790 | 0.3786 | -0.11% | +0.04% | 64.23 | 1.3e-5 |
| the vapor, ρ_v | 3e-5 | 0.3796 | 0.3786 | 0.3780 | -0.16% | -0.02% | 63.97 | 1.3e-5 |
| the vapor, ρ_v | 6e-5 | 0.3796 | 0.3774 | 0.3772 | -0.06% | +0.01% | 63.62 | 1.4e-5 |

The vapor is read 12 cells above the interface and 6 cells under the
ceiling; the liquid's gradient is fitted to p_EOS(ρ) from 6 cells above the floor to
12 below the interface, as in the hydrostatic suite.

The same g pulls the liquid harder with ρ_ref = ρ_v: the force on it is (ρ_l − ρ_v)g, where the
mean gives (ρ_l − ρ̄)g, and ρ̄ depends on how full the column is (here 2.86, with the pool filling 64 of 158 cells).

![Density against height](sealed-column-density.svg)

## The column

A 4 × 4 × 160 grid, wrapping round along x and y, with solid cells at z = 0 and
z = 159 (halfway bounce-back; at a two-phase wall they act at 90°). The papers' fluid at
0.86 Tc, viscosity 0.1, s_b = 0.8, s_3 = s_4 = 1.2, σ = 0.111. Started at rest with liquid up
to z = 64.5 at the Maxwell construction's densities, joined to the vapor by a tanh
profile 5 cells wide, and run 100,000 steps.

## Not covered here

- A column with heat: the vapor's density then follows the lid's temperature (step 8).
- Droplets on the column's glass under gravity: the [clinging-droplet report](clinging-droplet.md).

## Against the last approved run

Each number with a pass mark, as how far it is from where it should be, beside the same
number from the last approved run (commit 18d8cfd, with no uncommitted changes, on NVIDIA GeForce RTX 4090).
The suite fails when one is more than 2 times as far off as approved, however much
room its pass mark leaves (`docs/features/validation-report.md`, "The guard").

| Number | Approved | This run |  |
| --- | --- | --- | --- |
| run broke down | false | false | ok |
| vapor under the ceiling against next to the liquid | 0.00163 | 0.00163 | ok |
| liquid: dp/dz from expected | 1.80e-4 | 1.80e-4 | ok |

---

*Produced at commit c27c315, with no uncommitted changes, on NVIDIA GeForce RTX 4090.*
