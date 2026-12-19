# Still bubble: does a bubble last long enough to rise?

Step 6a's measurement, made before any bubble is asked to rise: a vapor bubble at rest in its
liquid, without gravity, with the simulation's own kernel, in float32 on the GPU. Written by
`tests/validation/still_bubble_test.js` (`scripts/test.sh validation`); all values in lattice
units.

Every run is at 0.86 Tc with the papers' fluid, s_b = 0.8, s_3 = s_4 = 1.2
and σ = 0.111, in a grid that wraps round, at viscosity 0.1 unless a row says otherwise. A
bubble's volume is the number of cells whose density is below the middle of Maxwell's two
densities (3.439), and its diameter that of the sphere with that volume.

## Summary

The pass mark is approved (step 6a; engineer, 2026-12-18); it is listed
in `docs/testing.md`, "Opt-in tests". It is the mark the visual engine's first experiment uses
(K1 in `docs/plan.md`), so the two engines compare.

|  | Found | Pass mark (approved) | Result |
| --- | --- | --- | --- |
| A 20-cell bubble in a 60³ box: largest change of volume over 20,000 steps | 1.4%, settled 6.5% from its starting diameter | within 5.0%, settled within 10.0% of its diameter | pass |
| A 32-cell bubble in a 96³ box: largest change of volume over 20,000 steps | 0.1%, settled 2.6% from its starting diameter | within 5.0%, settled within 10.0% of its diameter | pass |

Four findings for the reviewing engineer, each explained below:

- **A bubble lasts only where the liquid is boxed in.** Sealed in a box of liquid
  2 diameters across, the bubbles that hold their size are those started at
  12, 16, 20, 24, 32 cells; 3 diameters across, 20, 24, 32; 4 across, 32; 6 across,
  none. A bubble that does not hold was gone, or several times its
  size, by step 1,000 (a run is looked at every 1,000 steps).
- **Under a free surface no bubble lasts.** In a layer of liquid under its own vapor, as in the
  kettle's pool, every bubble from 12 to 64 cells was gone
  within 950
  steps. The estimated rise through a 60-cell pool takes 236
  times as long as a 12-cell bubble lasts, 42 times for 20 cells
  and 2 times for 64.
- **Viscosity makes no difference** to either finding, from 0.1 down to
  0.02.
- **The liquid round a bubble is stretched** far more than thermodynamics predicts, the mirror
  of the dense vapor round a droplet ([static droplet](static-droplet.md)).

The first two are not a fault in the code: a vapor bubble in a liquid at one temperature has
nothing to keep it open but the liquid's own tension. What keeps a boiling bubble open is heat,
which step 7 adds to this model.

## Sealed in a box of liquid

Each bubble starts at rest in a cube of liquid, joined to it by a tanh profile 5
cells wide. In the smallest box, 2 diameters across, the liquid starts at Maxwell's
density less 3.2 over the diameter and the vapor at 0.23: near where
bubbles settled in trial runs. In the larger boxes the bubble starts as it settled in the
smallest: at that diameter, with the liquid and the vapor at the densities found there. Started at Maxwell's own
densities (6.499 and 0.380), or at the densities
thermodynamics gives for the bubble's pressure jump, a 20-cell bubble collapsed within 2,000
steps in every box tried by hand. Each runs 10,000 steps to settle and
20,000 more, looked at every 1,000; a run stops when the bubble is
gone or has 4 times its starting volume.

"Holds" means the volume stayed within 5.0% of its value at step
10,000. The stability number is 3φ(ρ_l − ρ_v)(dp/dρ)_l R / 2γ, with φ the
bubble's share of the box, the densities and the liquid's stiffness at the start, and
γ = 0.068: above 1, thermodynamics has the liquid's stiffness hold the bubble
([liquid-vapor force](../features/liquid-vapor-force.md), "Known limits").

| Starting diameter | Box | Viscosity ν | Bubble's share of the box | Stability number | Diameter at step 10,000 (against its start) | Over the next 20,000 steps (largest change of volume) |
| --- | --- | --- | --- | --- | --- | --- |
| 12 | 24³ | 0.1 | 6.5% | 5.58 | 12.49 (+4.1%) | holds (0.0%) |
| 12 | 36³ | 0.1 | 2.2% | 1.75 | 15.65 (+25.3%) | holds (1.3%) |
| 12 | 48³ | 0.1 | 0.9% | 0.74 | — | ballooned: 20 cells at step 1,000 |
| 12 | 72³ | 0.1 | 0.3% | 0.22 | — | ballooned: 32 cells at step 1,000 |
| 16 | 32³ | 0.1 | 6.5% | 8.20 | 16.88 (+5.5%) | holds (0.0%) |
| 16 | 48³ | 0.1 | 2.3% | 2.95 | 18.78 (+11.3%) | holds (1.6%) |
| 16 | 64³ | 0.1 | 1.0% | 1.25 | 22.22 (+31.6%) | holds (1.2%) |
| 16 | 96³ | 0.1 | 0.3% | 0.37 | — | ballooned: 33 cells at step 1,000 |
| 20 | 40³ | 0.1 | 6.5% | 10.85 | 20.88 (+4.4%) | holds (0.1%) |
| 20 | 60³ | 0.1 | 2.2% | 3.82 | 22.24 (+6.5%) | holds (1.4%) |
| 20 | 80³ | 0.1 | 0.9% | 1.61 | 24.84 (+19.0%) | holds (1.3%) |
| 20 | 120³ | 0.1 | 0.3% | 0.48 | — | ballooned: 41 cells at step 1,000 |
| 24 | 48³ | 0.1 | 6.5% | 13.52 | 25.04 (+4.3%) | holds (1.0%) |
| 24 | 72³ | 0.1 | 2.2% | 4.76 | 26.24 (+4.8%) | holds (0.5%) |
| 24 | 96³ | 0.1 | 0.9% | 2.01 | 27.91 (+11.5%) | holds (1.2%) |
| 24 | 144³ | 0.1 | 0.3% | 0.60 | — | ballooned: 44 cells at step 1,000 |
| 32 | 64³ | 0.1 | 6.5% | 18.89 | 33.00 (+3.1%) | holds (0.1%) |
| 32 | 96³ | 0.1 | 2.1% | 6.35 | 33.87 (+2.6%) | holds (0.1%) |
| 32 | 128³ | 0.1 | 0.9% | 2.68 | 34.67 (+5.1%) | holds (0.2%) |
| 32 | 192³ | 0.1 | 0.3% | 0.79 | 47.49 (+43.9%) | holds (0.7%) |

A bubble that holds is not always the bubble that was started: the diameter column shows where
it settled, and how far that is from where it started. Roughly, the lower the stability number,
the further: every bubble with a number of 3.8 or more stayed within
10.0% of its diameter, and none below 1 stayed within 43.0%.

![A 20-cell bubble in four boxes](still-bubble-boxes.svg)

### At lower viscosities

The marked bubbles again, in the same boxes:

| Starting diameter | Box | Viscosity ν | Bubble's share of the box | Stability number | Diameter at step 10,000 (against its start) | Over the next 20,000 steps (largest change of volume) |
| --- | --- | --- | --- | --- | --- | --- |
| 20 | 60³ | 0.05 | 2.2% | 3.82 | 22.22 (+6.4%) | holds (1.3%) |
| 32 | 96³ | 0.05 | 2.1% | 6.35 | 33.87 (+2.6%) | holds (0.4%) |
| 20 | 60³ | 0.02 | 2.2% | 3.82 | 22.22 (+6.4%) | holds (1.1%) |
| 32 | 96³ | 0.02 | 2.1% | 6.35 | 33.87 (+2.6%) | holds (0.3%) |

### The pressure jump

The bubbles that hold in the two smallest boxes, at step 10,000. Each pressure
is the Peng-Robinson pressure at one cell's density: the bubble's centre, and the box's corner.
The last two columns are what the equation of state alone gives for a bubble with the measured
pressure jump (liquid and vapor at one chemical potential, the Kelvin effect).

| Starting diameter | Box | Radius R | ρ inside | ρ outside | p inside | p outside | Δp | ρ inside, thermodynamics | ρ outside, thermodynamics |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 12 | 24³ | 6.25 | 0.2916 | 6.1693 | 0.01509 | −0.02205 | 0.03714 | 0.3221 | 6.1818 |
| 16 | 32³ | 8.44 | 0.2298 | 6.2864 | 0.01240 | −0.00956 | 0.02196 | 0.3441 | 6.3269 |
| 20 | 40³ | 10.44 | 0.2376 | 6.3398 | 0.01275 | −0.00321 | 0.01596 | 0.3534 | 6.3776 |
| 24 | 48³ | 12.52 | 0.2542 | 6.3715 | 0.01349 | 0.00078 | 0.01271 | 0.3585 | 6.4038 |
| 32 | 64³ | 16.50 | 0.2825 | 6.4077 | 0.01471 | 0.00553 | 0.00918 | 0.3642 | 6.4314 |
| 12 | 36³ | 7.83 | 0.2338 | 6.2636 | 0.01258 | −0.01214 | 0.02472 | 0.3400 | 6.3024 |
| 16 | 48³ | 9.39 | 0.2312 | 6.3171 | 0.01246 | −0.00596 | 0.01842 | 0.3495 | 6.3572 |
| 20 | 60³ | 11.12 | 0.2434 | 6.3528 | 0.01301 | −0.00158 | 0.01459 | 0.3555 | 6.3887 |
| 24 | 72³ | 13.12 | 0.2596 | 6.3794 | 0.01373 | 0.00180 | 0.01193 | 0.3597 | 6.4100 |
| 32 | 96³ | 16.93 | 0.2851 | 6.4106 | 0.01482 | 0.00592 | 0.00890 | 0.3646 | 6.4336 |

Maxwell's densities are 0.3796 and 6.4992, and the vapor
pressure 0.01849. Where the pressure outside is negative, the liquid is under
tension.

Fitted as the static droplets' pressure jumps are, Δp = 2γ / (R + δ), these give
γ = **0.0630** (droplets: 0.068) and δ = −2.66 cells: the
surface the tension acts on lies 2.7 cells inside the radius measured, on the vapor's side of the interface, as a droplet's does (2.0 cells).

## Under a free surface

The kettle's pool is not sealed: its flat surface, under vapor, keeps the liquid at the vapor
pressure. Here a bubble starts in the middle of a layer of liquid 3 diameters thick and 3 across,
with vapor above and below, everything at Maxwell's densities. Looked at every 25
steps, for up to 4,000.

The rise it is set against is an estimate, not a measurement (step 6b measures it): the time to
rise through a 60-cell pool at lattice gravity 3e-5, at the slower of the
Hadamard-Rybczynski speed of a small round bubble and the Davies-Taylor speed of a spherical cap
(Clift, Grace & Weber 1978).

| Diameter | Gone after (steps), ν = 0.1 | Gone after (steps), ν = 0.05 | Gone after (steps), ν = 0.02 | Estimated rise (steps), ν = 0.1 | Estimated rise (steps), ν = 0.05 | Estimated rise (steps), ν = 0.02 |
| --- | --- | --- | --- | --- | --- | --- |
| 12 | 75 | 75 | 75 | 17,700 | 8,850 | 4,584 |
| 16 | 100 | — | — | 9,957 | 4,978 | 3,969 |
| 20 | 150 | 150 | 150 | 6,372 | 3,550 | 3,550 |
| 24 | 200 | — | — | 4,425 | 3,241 | 3,241 |
| 32 | 300 | 300 | 275 | 2,807 | 2,807 | 2,807 |
| 48 | 575 | — | — | 2,292 | 2,292 | 2,292 |
| 64 | 950 | — | — | 1,985 | 1,985 | 1,985 |

![Bubbles under a free surface](still-bubble-pool.svg)

![How long a bubble lasts against how long it would take to rise](still-bubble-lifetime.svg)

## What it means for the steps ahead

- **Step 6b (bubble rise)** can't use the box the plan had in mind, 6 diameters wide and 16
  tall: a bubble there has under 0.1% of the box, and the bubbles that stay near their size above have about
  2% or more (about 1% at 32 cells). A
  rise has to be measured in a small sealed box, where the bubble feels the walls and its own
  wake, or with a lower surface tension (Li & Luo 2013's tuning), or with a larger bubble.
- **Step 8 (the kettle)**: a bubble that leaves the heater enters liquid that is not being
  heated, under a free surface, and this report says it then lasts a few hundred steps. Whether
  heat changes that is step 7's to measure.

## Not covered here

- Gravity, and a bubble that moves: step 6b.
- Heat. Every run here is at 0.86 Tc throughout; with heat, condensing vapor warms the liquid
  round it, which slows a collapse (step 7).
- Walls: every grid here wraps round.
- Why the model's liquid is stretched more than thermodynamics predicts.

## Against the last approved run

Each number with a pass mark, as how far it is from where it should be, beside the same
number from the last approved run (commit 18d8cfd, with no uncommitted changes, on NVIDIA GeForce RTX 4090).
The suite fails when one is more than 2 times as far off as approved, however much
room its pass mark leaves (`docs/features/validation-report.md`, "The guard").

| Number | Approved | This run |  |
| --- | --- | --- | --- |
| 20-cell bubble: fate | holds | holds | ok |
| 20-cell bubble: change of volume | 0.0142 | 0.0142 | ok |
| 20-cell bubble: diameter from its start | 0.0649 | 0.0649 | ok |
| 32-cell bubble: fate | holds | holds | ok |
| 32-cell bubble: change of volume | 0.00128 | 0.00128 | ok |
| 32-cell bubble: diameter from its start | 0.0264 | 0.0264 | ok |

---

*Produced at commit 88eeaa9, with no uncommitted changes, on NVIDIA GeForce RTX 4090.*
