# False heat round a droplet at rest

Step 7c1's measurement of the heat the model's spurious currents make. Round a droplet the
model's fluid is never quite still (the spurious currents of the
[static-droplet page](static-droplet.md)): the currents cross the droplet's surface, outwards in
some directions and inwards in others. With latent heat
([latent-heat page](latent-heat.md)), fluid that crosses outwards expands and takes heat, and
fluid that crosses inwards gives it. A droplet that should stay at one temperature therefore
cools in places and warms in others, until conduction carries the difference away as fast as
the currents make it. This is false heat: it comes from the currents, not from the physics.

What to judge its size against: the superheats that make a kettle boil. Li et al. 2015's does
not boil with its heater 9.1% of Tc above the boiling temperature or less,
boils at 12.5%, and reaches its critical heat flux near 19% to
23% (their superheats of 0.01, 0.0137 and 0.021 to 0.025, in their lattice
units, where their Tc is 0.1094: their fluid is this one with a = 3/49 in place of
2/49, and temperatures scale with a, so shares of Tc compare). False heat near those sizes at
every curved surface would start, feed or starve bubbles on its own.

Each run: a droplet in its vapor at 0.86 Tc, settled 20,000 steps without latent
heat, then run 8,000 steps with it, from 0.86 Tc everywhere. Nothing should change.
The false heat is how far the coldest and the hottest cell have moved, as shares of Tc. The
kernels are the simulation's own, coupled as the simulation couples them. Written by
`tests/validation/false_heat_test.js` (`scripts/test.sh validation`); values in lattice
units.

## Summary

The pass mark is proposed (step 7c1), for the engineer reviewing the physics to approve: a
tenth of the smallest superheat at which Li et al. 2015 show their kettle boiling. The false
heat found is 13% of their largest superheat without boiling and
9% of their smallest with.

| Test | Found | Pass mark (proposed) | Result |
| --- | --- | --- | --- |
| False heat of the base droplet: viscosity 0.1, conductivity 0.028 × density | 1.15% of Tc | under 1.25% of Tc | pass |

What it depends on, each change made alone from that droplet:

| Changed | From | To | False heat, from → to |
| --- | --- | --- | --- |
| Conductivity, one value everywhere | 0.028 | 0.2 | 2.69% → 0.85% |
| Viscosity, liquid and vapor alike | 0.050 | 0.300 | 1.38% → 1.14% |
| The vapor's viscosity alone (the liquid's stays 0.1) | 0.100 | 0.500 | 1.15% → 1.18% |
| The droplet's radius | 14.5 | 30.5 | 1.09% → 1.19% |

The smallest false heat of any run here is 0.85% of Tc, with
a conductivity of 0.2 everywhere.

## The base droplet

Li et al. 2015's liquid viscosity, 0.1, for liquid and vapor alike (their vapor's own is 0.5/3:
"A vapor viscosity of its own", below), specific heat 6, and their conductivity:
proportional to the density, 0.028 times it (their Sec. 3.1: λ = ρc_vχ with c_vχ = 0.028), so
0.182 in the liquid and 0.0106 in
the vapor. A droplet started 24 cells in radius in a 96³ box.

![Temperature outwards from the droplet's centre](false-heat-profile.svg)

| Coldest cell | its density | Hottest cell | its density | Fastest current | Droplet's radius | Change over the last half | Mean temperature | its change a step |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| −1.11% | 2.35 | +1.15% | 5.25 | 1.08e-3 | 22.5 | 0.021% | +0.048% | +4.5e-8 |

The coldest and hottest cells sit inside the surface (their densities lie between the vapor's,
0.38, and the liquid's, 6.50), along the box's
diagonals, where the currents are strongest. The last column is how much the false heat still
changed over the run's second 4,000 steps: it has reached its size.

The mean temperature, weighted by mass, has not come to rest: it is
+0.048% of Tc from where it started and was
still rising by 4.5e-8 of Tc a
step over the second half. The cooling and the warming do not cancel: the droplet and its vapor
gain heat from nowhere, at a rate that would move them
0.5% of Tc in 100,000 steps if it held (an extrapolation from
4,000 steps).

## Conductivity

The same droplet and flow; only how heat is conducted changes. Step 7b2 measured the false heat
with 0.028 for liquid and vapor alike, which is not the papers' conductivity: theirs is 0.028
times the density, 6.5 times more in the liquid.

![False heat against conductivity](false-heat-conductivity.svg)

| Conductivity | Coldest cell | its density | Hottest cell | its density | Fastest current | Droplet's radius | Change over the last half | Mean temperature | its change a step |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0.028 × density (Li et al. 2015) | −1.11% | 2.35 | +1.15% | 5.25 | 1.08e-3 | 22.5 | 0.021% | +0.048% | +4.5e-8 |
| 0.028 everywhere (step 7b2's) | −2.19% | 2.25 | +2.69% | 4.70 | 1.01e-3 | 22.5 | 0.145% | +0.010% | −1.7e-8 |
| 0.1 everywhere | −0.82% | 2.33 | +1.38% | 5.21 | 1.01e-3 | 22.5 | 0.040% | +0.014% | +8.2e-9 |
| 0.2 everywhere | −0.44% | 2.29 | +0.85% | 5.33 | 1.10e-3 | 22.5 | 0.022% | +0.021% | +2.2e-8 |

More conduction carries the false heat away faster, but less than in proportion:
7.1 times the conductivity leaves
1/3.2 of the false heat.

## Viscosity

One viscosity for liquid and vapor, with the papers' conductivity. The papers' liquid has 0.1.

![False heat against viscosity](false-heat-viscosity.svg)

| Viscosity | Coldest cell | its density | Hottest cell | its density | Fastest current | Droplet's radius | Change over the last half | Mean temperature | its change a step |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0.050 | −1.38% | 2.40 | +1.16% | 5.24 | 2.06e-3 | 22.5 | 0.013% | +0.037% | +2.9e-8 |
| 0.100 | −1.11% | 2.35 | +1.15% | 5.25 | 1.08e-3 | 22.5 | 0.021% | +0.048% | +4.5e-8 |
| 0.167 | −1.00% | 2.31 | +1.14% | 5.34 | 1.67e-3 | 22.5 | 0.052% | +0.051% | +4.9e-8 |
| 0.300 | −0.88% | 2.10 | +1.14% | 5.34 | 2.11e-3 | 22.4 | 0.027% | +0.052% | +5.1e-8 |

## A vapor viscosity of its own

Li et al. 2015 give their vapor a higher viscosity than their liquid, 0.5/3 against 0.1. Here
the viscosity follows the density in a straight line between the two (the simulation's
`vaporViscosity` option; the paper does not say what lies between). The liquid keeps 0.1.

| The vapor's viscosity | Coldest cell | its density | Hottest cell | its density | Fastest current | Droplet's radius | Change over the last half | Mean temperature | its change a step |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0.100 (the liquid's) | −1.11% | 2.35 | +1.15% | 5.25 | 1.08e-3 | 22.5 | 0.021% | +0.048% | +4.5e-8 |
| 0.167 | −1.04% | 2.33 | +1.16% | 5.26 | 1.49e-3 | 22.5 | 0.049% | +0.048% | +4.6e-8 |
| 0.500 | −0.82% | 2.30 | +1.18% | 5.20 | 2.11e-3 | 22.4 | 0.032% | +0.048% | +4.7e-8 |

## The droplet's size

The base droplet's fluid again, in boxes four times the droplet's starting radius across.

![False heat against the droplet's radius](false-heat-size.svg)

| Started at radius | Coldest cell | its density | Hottest cell | its density | Fastest current | Droplet's radius | Change over the last half | Mean temperature | its change a step |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 16 in 64³ | −1.05% | 2.37 | +1.09% | 5.20 | 1.00e-3 | 14.5 | 0.014% | +0.055% | +5.0e-8 |
| 24 in 96³ | −1.11% | 2.35 | +1.15% | 5.25 | 1.08e-3 | 22.5 | 0.021% | +0.048% | +4.5e-8 |
| 32 in 128³ | −1.19% | 2.50 | +1.18% | 5.26 | 1.07e-3 | 30.5 | 0.032% | +0.040% | +3.8e-8 |

## Not covered here

- Why the currents make this much heat, and what would weaken them: a force of higher isotropy,
  a wider surface, or a divergence taken another way are untried.
- A bubble, a surface on a wall, or a moving surface: every run here is one droplet at rest.
- Temperatures other than 0.86 Tc.
- What the false heat does to boiling: steps 7d and 8.

## Against the last approved run

Each number with a pass mark, as how far it is from where it should be, beside the same
number from the last approved run (commit e3ce6b3, with no uncommitted changes, on NVIDIA GeForce RTX 4090).
The suite fails when one is more than 2 times as far off as approved, however much
room its pass mark leaves (`docs/features/validation-report.md`, "The guard").

| Number | Approved | This run |  |
| --- | --- | --- | --- |
| false heat, the base droplet | 0.0114 | 0.0115 | ok |
| false heat, 0.028 everywhere (step 7b2's) | 0.027 | 0.0269 | ok |
| false heat, 0.1 everywhere | 0.0138 | 0.0138 | ok |
| false heat, 0.2 everywhere | 0.0084 | 0.00845 | ok |
| false heat, viscosity 0.050 | 0.014 | 0.0138 | ok |
| false heat, viscosity 0.167 | 0.0114 | 0.0114 | ok |
| false heat, viscosity 0.300 | 0.0114 | 0.0114 | ok |
| false heat, vapor viscosity 0.167 | 0.0115 | 0.0116 | ok |
| false heat, vapor viscosity 0.500 | 0.0117 | 0.0118 | ok |
| false heat, radius 16 in 64³ | 0.0108 | 0.0109 | ok |
| false heat, radius 32 in 128³ | 0.0121 | 0.0119 | ok |

---

*Produced at commit c86a175, with uncommitted changes, on NVIDIA GeForce RTX 4090.*
