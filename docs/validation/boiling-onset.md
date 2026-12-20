# When boiling starts, and why later than in the papers

Step 8c2's measurement. Step 8a's kettle boils with its block 14% of the critical temperature Tc
above boiling and not at 12% ([first-boil report](first-boil.md)); Li et al. 2015's, in 2D, boils at
12.5% and not at 9.1%. This report changes the kettle's settings towards the paper's, one at a
time, then all together. Written by `tests/validation/boiling_onset_test.js`
(`scripts/test.sh validation`), through the commands of the app's Kettle scene
(`src/commands/kettle.js`); values in lattice units, temperatures as shares of Tc.

Every run is step 8a's straight column: 60 cells across inside, a pool 100
cells deep over a block 28 cells across and 12 tall, gravity
3e-5, the pool starting at the boiling temperature (0.86 Tc). A run is looked at every 2,000 steps and ends
when vapor (fluid under half way between the vapor's and the liquid's density at 0.86 Tc) is
first seen on the block, or after 80,000 steps.

## Summary

The pass marks are proposed (step 8c2), for the engineer reviewing the physics to approve.

| Test | Found | Pass mark (proposed) | Result |
| --- | --- | --- | --- |
| Near the paper's setup, 9.1% of Tc above boiling: vapor on the block | none in 80,000 steps | none | pass |
| The same at 12.5% | by step 20,000 | some | pass |
| Runs that ended in numbers that are not numbers | none | none | pass |

## What moves the onset

| Setup | Boiling starts between (of Tc above boiling) |
| --- | --- |
| The kettle | 12.0% to 13.0% |
| Small disturbances at the start | 12.0% to 13.0% |
| Large disturbances | 12.0% to 13.0% |
| The block at 55.5° | 12.0% to 13.0% |
| The whole floor heated | 12.0% to 13.0% |
| Buoyancy from the mean density | 10.0% to 11.0% |
| Near the paper's: small disturbances, whole floor, mean density, its vapor viscosity | 10.0% to 11.0% |

- **Small disturbances:** the density off by up to 1% at random at the
  start, as Zhang & Chen 2003, whom the paper follows, and each of the block's cells off by up to
  10% of its superheat for the whole run. Neither paper gives a size for its own at the wall.
- **Large disturbances:** up to 50% of the superheat at the block. Fei et al. 2020 disturb the first layer of
  fluid by 7% of the boiling temperature (a standard deviation), at the start only.
- **The block at 55.5°**, in place of 40°: Li et al. 2015 see boiling at 9.1% of Tc at this angle,
  and none at about 44.5°.
- **The whole floor heated:** the block as wide as the column.
- **Buoyancy from the mean density:** (ρ − ρ̄)g with ρ̄ the mean over all the fluid, as in the paper,
  in place of the density of vapor at the lid. The liquid then weighs less, so less pressure
  rests on the block.
- **The paper's vapor viscosity:** 0.5/3, with 0.1 in the liquid.

## Why: the pressure on the block

Liquid under pressure boils hotter. A boiling temperature of 0.86 Tc is the lid's; on the block the
pool's weight is added. From the pressure on the block (the vapor's over the pool, and the weight of the
fluid between, down the middle of the column) as each setup first boiled (or at its
last look), the equation of state gives the temperature the fluid boils at there, and the one past
which it has no liquid at all:

| Setup | Pressure on the block, over the lid's boiling pressure | Boils there at | No liquid past | Hottest fluid at first vapor | Over the limit by |
| --- | --- | --- | --- | --- | --- |
| The kettle | 1.89 × | 0.931 Tc | 0.962 Tc | 0.985 Tc | 2.4% of Tc |
| Small disturbances at the start | 1.89 × | 0.931 Tc | 0.962 Tc | 0.990 Tc | 2.8% of Tc |
| Large disturbances | 1.89 × | 0.931 Tc | 0.962 Tc | 1.016 Tc | 5.5% of Tc |
| The block at 55.5° | 1.89 × | 0.931 Tc | 0.962 Tc | 0.985 Tc | 2.3% of Tc |
| The whole floor heated | 1.92 × | 0.933 Tc | 0.962 Tc | 0.984 Tc | 2.2% of Tc |
| Buoyancy from the mean density | 1.10 × | 0.870 Tc | 0.944 Tc | 0.966 Tc | 2.2% of Tc |
| Near the paper's: small disturbances, whole floor, mean density, its vapor viscosity | 1.15 × | 0.874 Tc | 0.945 Tc | 0.971 Tc | 2.6% of Tc |

Li et al. 2015's kettle, worked out the same way at its start (not simulated; its fluid has a = 3/49):
1.24 × the boiling pressure on the floor, boiling there at 0.883 Tc, no liquid past 0.947 Tc.

Past that limit liquid can only turn to vapor, but a thin layer against a wall that liquid wets holds on
a little longer: compare the last column from setup to setup. Where it barely moves while the onset does,
the pressure is what moved the onset.

## Every run

| Setup | Block above boiling | Vapor first on the block | Thinnest fluid on the block at the end | Hottest fluid |
| --- | --- | --- | --- | --- |
| The kettle | 12.0% | none in 80,000 steps | 3.58 | 0.978 Tc |
| The kettle | 13.0% | by step 30,000 | 3.43 | 0.985 Tc |
| The kettle | 14.0% | by step 16,000 | 3.43 | 0.992 Tc |
| Small disturbances at the start | 12.0% | none in 80,000 steps | 3.61 | 0.981 Tc |
| Small disturbances at the start | 13.0% | by step 32,000 | 3.40 | 0.990 Tc |
| Large disturbances | 12.0% | none in 80,000 steps | 3.69 | 1.006 Tc |
| Large disturbances | 13.0% | by step 36,000 | 3.40 | 1.016 Tc |
| The block at 55.5° | 12.0% | none in 80,000 steps | 3.45 | 0.978 Tc |
| The block at 55.5° | 13.0% | by step 28,000 | 3.41 | 0.985 Tc |
| The whole floor heated | 12.0% | none in 80,000 steps | 3.78 | 0.976 Tc |
| The whole floor heated | 13.0% | by step 48,000 | 3.43 | 0.984 Tc |
| The whole floor heated | 14.0% | by step 26,000 | 3.37 | 0.992 Tc |
| Buoyancy from the mean density | 10.0% | none in 80,000 steps | 3.74 | 0.958 Tc |
| Buoyancy from the mean density | 11.0% | by step 36,000 | 3.37 | 0.966 Tc |
| Buoyancy from the mean density | 12.0% | by step 18,000 | 3.39 | 0.973 Tc |
| Near the paper's: small disturbances, whole floor, mean density, its vapor viscosity | 9.1% | none in 80,000 steps | 4.49 | 0.953 Tc |
| Near the paper's: small disturbances, whole floor, mean density, its vapor viscosity | 10.0% | none in 80,000 steps | 3.99 | 0.962 Tc |
| Near the paper's: small disturbances, whole floor, mean density, its vapor viscosity | 11.0% | by step 52,000 | 3.38 | 0.971 Tc |
| Near the paper's: small disturbances, whole floor, mean density, its vapor viscosity | 12.5% | by step 20,000 | 3.36 | 0.983 Tc |

## Not covered here

- A run that stays quiet for 80,000 steps might boil later: near the onset the fluid on the block
  goes on thinning slowly.
- The paper's 2D box, 600 cells wide with sides that wrap round, and its fluid (a = 3/49).
- What happens after the first vapor: the [first-boil report](first-boil.md), which also has a
  bubble's size as it leaves the block.
- Other contact angles: the block is at 40° but for one setup, the paper's floor at about 44.5°.

## Against the last approved run

This suite has no approved numbers on file yet, so nothing was compared
(`docs/features/validation-report.md`, "The guard").

| Number | Approved | This run |  |
| --- | --- | --- | --- |
| Quiet at 9.1% near the paper's setup | none | true | new |
| Boils at 12.5% near the paper's setup | none | true | new |

---

*Produced at commit b1d3689, with no uncommitted changes, on NVIDIA GeForce RTX 4090.*
