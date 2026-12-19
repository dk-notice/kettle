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
heat found is 12% of their largest superheat without boiling and
9% of their smallest with.

| Test | Found | Pass mark (proposed) | Result |
| --- | --- | --- | --- |
| False heat of the base droplet: viscosity 0.1, conductivity 0.028 × density | 1.14% of Tc | under 1.25% of Tc | pass |

What it depends on, each change made alone from that droplet:

| Changed | From | To | False heat, from → to |
| --- | --- | --- | --- |
| Conductivity, one value everywhere | 0.028 | 0.2 | 2.70% → 0.84% |
| Viscosity, liquid and vapor alike | 0.050 | 0.300 | 1.40% → 1.14% |
| The vapor's viscosity alone (the liquid's stays 0.1) | 0.100 | 0.500 | 1.14% → 1.17% |
| The droplet's radius | 14.5 | 30.6 | 1.08% → 1.21% |

The smallest false heat of any run here is 0.84% of Tc, with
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
| −1.13% | 2.36 | +1.14% | 5.25 | 1.08e-3 | 22.5 | 0.002% | +0.040% | +3.5e-8 |

The coldest and hottest cells sit inside the surface (their densities lie between the vapor's,
0.38, and the liquid's, 6.50), along the box's
diagonals, where the currents are strongest. The last column is how much the false heat still
changed over the run's second 4,000 steps: it has reached its size.

The mean temperature, weighted by mass, has not come to rest: it is
+0.040% of Tc from where it started and was
still rising by 3.5e-8 of Tc a
step over the second half. The cooling and the warming do not cancel: the droplet and its vapor
gain heat from nowhere, at a rate that would move them
0.4% of Tc in 100,000 steps if it held (an extrapolation from
4,000 steps).

## Conductivity

The same droplet and flow; only how heat is conducted changes. Step 7b2 measured the false heat
with 0.028 for liquid and vapor alike, which is not the papers' conductivity: theirs is 0.028
times the density, 6.5 times more in the liquid.

![False heat against conductivity](false-heat-conductivity.svg)

| Conductivity | Coldest cell | its density | Hottest cell | its density | Fastest current | Droplet's radius | Change over the last half | Mean temperature | its change a step |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0.028 × density (Li et al. 2015) | −1.13% | 2.36 | +1.14% | 5.25 | 1.08e-3 | 22.5 | 0.002% | +0.040% | +3.5e-8 |
| 0.028 everywhere (step 7b2's) | −2.23% | 2.25 | +2.70% | 4.72 | 1.02e-3 | 22.6 | 0.144% | +0.001% | −2.9e-8 |
| 0.1 everywhere | −0.83% | 2.34 | +1.38% | 5.22 | 1.01e-3 | 22.5 | 0.037% | +0.008% | +5.7e-10 |
| 0.2 everywhere | −0.45% | 2.30 | +0.84% | 5.34 | 1.10e-3 | 22.5 | 0.020% | +0.016% | +1.6e-8 |

More conduction carries the false heat away faster, but less than in proportion:
7.1 times the conductivity leaves
1/3.2 of the false heat.

## Viscosity

One viscosity for liquid and vapor, with the papers' conductivity. The papers' liquid has 0.1.

![False heat against viscosity](false-heat-viscosity.svg)

| Viscosity | Coldest cell | its density | Hottest cell | its density | Fastest current | Droplet's radius | Change over the last half | Mean temperature | its change a step |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0.050 | −1.40% | 2.41 | +1.15% | 5.25 | 2.07e-3 | 22.5 | 0.006% | +0.030% | +2.1e-8 |
| 0.100 | −1.13% | 2.36 | +1.14% | 5.25 | 1.08e-3 | 22.5 | 0.002% | +0.040% | +3.5e-8 |
| 0.167 | −1.02% | 2.32 | +1.14% | 5.34 | 1.68e-3 | 22.5 | 0.049% | +0.043% | +3.9e-8 |
| 0.300 | −0.90% | 2.11 | +1.14% | 5.33 | 2.12e-3 | 22.5 | 0.010% | +0.045% | +4.2e-8 |

## A vapor viscosity of its own

Li et al. 2015 give their vapor a higher viscosity than their liquid, 0.5/3 against 0.1. Here
the viscosity follows the density in a straight line between the two (the simulation's
`vaporViscosity` option; the paper does not say what lies between). The liquid keeps 0.1.

| The vapor's viscosity | Coldest cell | its density | Hottest cell | its density | Fastest current | Droplet's radius | Change over the last half | Mean temperature | its change a step |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0.100 (the liquid's) | −1.13% | 2.36 | +1.14% | 5.25 | 1.08e-3 | 22.5 | 0.002% | +0.040% | +3.5e-8 |
| 0.167 | −1.06% | 2.34 | +1.15% | 5.27 | 1.50e-3 | 22.5 | 0.046% | +0.041% | +3.6e-8 |
| 0.500 | −0.83% | 2.31 | +1.17% | 5.21 | 2.12e-3 | 22.4 | 0.048% | +0.041% | +3.8e-8 |

## The droplet's size

The base droplet's fluid again, in boxes four times the droplet's starting radius across.

![False heat against the droplet's radius](false-heat-size.svg)

| Started at radius | Coldest cell | its density | Hottest cell | its density | Fastest current | Droplet's radius | Change over the last half | Mean temperature | its change a step |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 16 in 64³ | −1.07% | 2.38 | +1.08% | 5.21 | 1.01e-3 | 14.5 | 0.009% | +0.045% | +3.8e-8 |
| 24 in 96³ | −1.13% | 2.36 | +1.14% | 5.25 | 1.08e-3 | 22.5 | 0.002% | +0.040% | +3.5e-8 |
| 32 in 128³ | −1.21% | 2.51 | +1.17% | 5.26 | 1.08e-3 | 30.6 | 0.027% | +0.034% | +3.1e-8 |

## Not covered here

- Why the currents make this much heat, and what would weaken them: a force of higher isotropy,
  a wider surface, or a divergence taken another way are untried.
- A bubble, a surface on a wall, or a moving surface: every run here is one droplet at rest.
- Temperatures other than 0.86 Tc.
- What the false heat does to boiling: steps 7d and 8.

## Against the last approved run

This suite has no approved numbers on file yet, so nothing was compared
(`docs/features/validation-report.md`, "The guard").

| Number | Approved | This run |  |
| --- | --- | --- | --- |
| false heat, the base droplet | none | 0.0114 | new |
| false heat, 0.028 everywhere (step 7b2's) | none | 0.027 | new |
| false heat, 0.1 everywhere | none | 0.0138 | new |
| false heat, 0.2 everywhere | none | 0.0084 | new |
| false heat, viscosity 0.050 | none | 0.014 | new |
| false heat, viscosity 0.167 | none | 0.0114 | new |
| false heat, viscosity 0.300 | none | 0.0114 | new |
| false heat, vapor viscosity 0.167 | none | 0.0115 | new |
| false heat, vapor viscosity 0.500 | none | 0.0117 | new |
| false heat, radius 16 in 64³ | none | 0.0108 | new |
| false heat, radius 32 in 128³ | none | 0.0121 | new |

---

*Produced at commit f8cc55e, with no uncommitted changes, on NVIDIA GeForce RTX 4090.*
