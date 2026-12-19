# Heated bubble: does heat keep a bubble open?

Step 7d's measurement: step 6a's bubbles under a free surface
([still bubble](still-bubble.md)) again, with the temperature followed and its latent heat on.
At one temperature every one was gone within 950 steps, sooner than it could rise. Written by
`tests/validation/heated_bubble_test.js` (`scripts/test.sh validation`); values in lattice
units, temperatures as shares of the critical temperature Tc.

Each bubble starts in the middle of a layer of liquid 3 diameters thick and 3 across, with vapor
above and below. Beyond the vapor is an open edge, held at 0.86 Tc and at the pressure of
boiling there ([heated fluid](../features/heated-fluid.md)), so the pool's pressure does not
move. The fluid is the papers', at viscosity 0.1, with Li et al. 2015's conduction
(c_v = 6, a conductivity of 0.028 times the density). No gravity:
nothing rises. A bubble's volume is the number of cells in the layer's middle whose density is
below the middle of Maxwell's two densities (3.439), and its diameter that of the
sphere with that volume.

## Summary

The pass marks are proposed (step 7d), for the engineer reviewing the physics to approve.

| Test | Found | Pass mark (proposed) | Result |
| --- | --- | --- | --- |
| A 20-cell bubble at boiling: how many times longer it lasts with heat | 53 times (8,000 steps against 150) | at least 10 times | pass |
| A 32-cell bubble: the lowest superheat at which it does not shrink, against Laplace's | 4% of Tc against 4.0% | within 1.5% of Tc | pass |

- **Heat slows the collapse 24 to 85-fold** for the bubbles that were gone before their runs ended (12, 20, 32 cells; those of 48 and 64 were still shrinking at step 40,000). In a pool at boiling a bubble still shrinks, as a real one would: its surface tension
  squeezes its vapor above the pool's pressure. But the vapor can only condense as fast as the
  heat it gives up is conducted away.
- **A pool hot enough holds a bubble open.** The superheat each size needs is close to what
  Laplace's law gives, and large: this model's surface tension is large against its vapor
  pressure (2γ/R is 74% of the vapor pressure for a 20-cell
  bubble; for a bubble a millimetre across in boiling water it is about 0.2%).
- **The pool cannot be hotter than 8.2% of Tc above boiling**: past
  that no liquid exists at its pressure, and it boils everywhere at once. So no bubble much
  under 14 cells across can be held open at all (Laplace's law).

## At boiling: how long a bubble lasts

The pool and the bubble start at 0.86 Tc, at Maxwell's densities, as in step 6a. "Without heat"
is the same box with the latent heat switched off, which is step 6a's run but for the open
edge. The rise is step 6a's estimate, not a measurement: the time to rise through a
60-cell pool at lattice gravity 0.00003.

| Starting diameter | Gone after (steps), without heat | Gone after (steps), with heat | Times longer | Diameter at step 2,000 | Vapor inside at step 2,000 | Estimated rise (steps) | Lasts, against its rise |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 12 | 75 | 1,800 | 24 | gone | gone | 17,700 | 0.1 times |
| 20 | 150 | 8,000 | 53 | 13.8 | 0.968 Tc | 6,372 | 1.3 times |
| 32 | 300 | 25,500 | 85 | 27.3 | 0.918 Tc | 2,807 | 9.1 times |
| 48 | 600 | over 40,000 (26.3 cells left) | over 67 | 44.1 | 0.896 Tc | 2,292 | over 17.5 times |
| 64 | not run | over 40,000 (47.8 cells left) | — | 60.4 | 0.887 Tc | 1,985 | over 20.2 times |

A bubble does not shrink evenly. In its first few hundred steps it is squeezed to a smaller
size, and its vapor warms as it is squeezed; the column "Diameter at
step 2,000" is where that leaves it, and the next column how warm its vapor then
is. From there it shrinks slowly.

With Li, Yu & Luo 2022's conduction instead (c_v = 5, a conductivity of
0.2 everywhere, the evaporation suite's), the 20-cell bubble lasts 5,500 steps, against
8,000.

![How long a bubble lasts](heated-bubble-lifetime.svg)

![A 32-cell bubble at boiling and above](heated-bubble-pool.svg)

## In a superheated pool

The liquid and the bubble's vapor start hotter than boiling by the superheat; the open edge
stays at boiling, so the pool's pressure is unchanged and its liquid is hotter than liquid at
that pressure should be. Each bubble runs 10,000 steps and is judged by its
volume then against its volume at step 2,000: within 5%,
it holds. A run stops when the bubble is gone or has 3 times its starting volume, or
vapor opens elsewhere in the pool.

| Starting diameter | 1% of Tc | 2% of Tc | 3% of Tc | 4% of Tc | 5% of Tc | 6% of Tc | 7% of Tc | 8% of Tc |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 12 | gone by 2,500 | gone by 2,500 | gone by 3,000 | gone by 4,000 | gone by 5,000 | gone by 7,000 | shrinks (−87%) | grows 3-fold by 175 |
| 20 | gone by 9,000 | shrinks (−97%) | shrinks (−83%) | shrinks (−61%) | shrinks (−35%) | holds (+3%) | grows (+53%) | grows (+22%) |
| 32 | shrinks (−44%) | shrinks (−33%) | shrinks (−21%) | holds (−4%) | grows (+14%) | grows (+32%) | grows (+70%) | grows (+37%) |
| 48 | shrinks (−22%) | shrinks (−11%) | holds (+1%) | grows (+8%) | grows (+12%) | grows (+22%) | grows (+47%) | grows (+29%) |

The lowest superheat at which each bubble does not shrink, beside Laplace's law: the superheat
at which the vapor pressure is the pool's plus 2γ/R, with γ = 0.068 from the static droplets
and R the bubble's radius at step 2,000.

| Starting diameter | Lowest superheat kept | Diameter at step 2,000 | Laplace's law | Off by |
| --- | --- | --- | --- | --- |
| 12 | none: it shrinks, or bursts before step 2,000 | — | — | — |
| 20 | 6% of Tc | 21.1 | 5.8% of Tc | 0.2% of Tc |
| 32 | 4% of Tc | 32.5 | 4.0% of Tc | 0.0% of Tc |
| 48 | 3% of Tc | 48.7 | 2.8% of Tc | 0.2% of Tc |

![The superheat that keeps a bubble open](heated-bubble-superheat.svg)

For the kettle: Li et al. 2015 show no boiling at a wall 9.1% of Tc above boiling and boiling at
12.5% (`research/validation.md`); the false heat round a droplet at rest is 1.1% of Tc
([false heat](false-heat.md)).

## Not covered here

- Gravity, and a bubble that moves: step 6b. The rise times here are estimates.
- A bubble at a wall, which is where the kettle's are born: step 8.
- Bubbles of 16 and 24 cells, and the 64-cell bubble above boiling.
- How fast a bubble grows, against theory.
- The latent heat taken up at a bubble's surface against what its vapor needs, as the
  [evaporation](evaporation.md) page has for a droplet: a first try did not add up, and is
  step 7d2's.
- Superheats between the whole percents tried.
- A pool whose temperature varies: here it is one temperature at the start, and cools from its
  own surface as it evaporates (about 7 cells deep by step 10,000).

## Against the last approved run

This suite has no approved numbers on file yet, so nothing was compared
(`docs/features/validation-report.md`, "The guard").

| Number | Approved | This run |  |
| --- | --- | --- | --- |
| 20-cell bubble: times longer with heat, inverted | none | 0.0187 | new |
| 32-cell bubble: superheat off Laplace's | none | 4.23e-4 | new |

---

*Produced at commit e0bbfe3, with no uncommitted changes, on NVIDIA GeForce RTX 4090.*
