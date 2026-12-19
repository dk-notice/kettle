# Heat conduction

Step 7a's validation of the temperature update: the finite-difference kernel the simulation
uses, one explicit step in time, with the conduction as the heat crossing each of a cell's six
faces, in float32 on the GPU. The fluid is given, not simulated: its density and velocity are
written into the field the kernel reads, so nothing here boils or moves on its own. Written by
`tests/validation/conduction_test.js` (`scripts/test.sh validation`); all values in lattice
units. Temperatures are shown as a share of the way from the cold wall (0) to the hot one (1).

## Summary

The pass marks are approved (step 7a; engineer, 2026-12-19). Each
temperature error is the largest over the slab's cells, as a share of the walls' difference.

| Test | Found | Pass mark (approved) | Result |
| --- | --- | --- | --- |
| Uniform slab of vapor, Fo = 0.02 | 0.150% | within 1% | pass |
| Uniform slab of vapor, Fo = 0.1 | 0.031% | within 1% | pass |
| Uniform slab of vapor, settled | 0.007% | within 1% | pass |
| Uniform slab of liquid, settled | 0.127% | within 1% | pass |
| Liquid beside vapor, sharp step | 0.007% | within 1% | pass |
| Liquid beside vapor, interface 4 cells wide | 0.069% | within 1% | pass |
| Heat of a closed box over 100,000 steps | changed by 2.2e-8 of itself | within 10⁻⁵ | pass |

## The fluid and its heat

The papers' fluid at 0.86 Tc: liquid density 6.499, vapor 0.380, a
ratio of 17.1. The walls are held at 0.96 Tc and 0.86 Tc. A wall sits
halfway between the last fluid cell and the first solid one, where the flow's bounce-back puts
it ([Poiseuille flow](poiseuille.md)).

The kernel takes a specific heat c_v and a conductivity λ = λ₀ + λ₁ρ. Two settings are used:

- **One conductivity:** c_v = 6 and λ = 0.028 for liquid and vapor alike. The diffusivity
  χ = λ/(ρc_v) is then 0.0123 in vapor and 0.00072 in liquid. This is not
  Li et al. 2015's conductivity, as steps 7a and 7b2 took it to be: theirs is 0.028 times the
  density (their Sec. 3.1), one diffusivity of 0.0047 everywhere
  (step 7c1). The liquid here spreads heat 6.5 times more
  slowly than theirs.
- **One diffusivity:** c_v = 6 and λ = 0.6ρ, so χ = 0.1 everywhere and the liquid conducts
  17.1 times better than the vapor. This is the setting that bends the
  temperature at an interface.

## A uniform slab

32 cells of vapor between the walls, with the one conductivity. Cold
throughout until the hot wall is switched on at t = 0. The exact temperature is the series
1 − ξ/L − (2/π) Σ sin(nπξ/L) exp(−n²π²Fo)/n (Carslaw & Jaeger 1959, §3.4), with ξ the distance
from the hot wall, L the slab's width and Fo = χt/L². At Fo = 2 it has settled to a
straight line.

![Temperature across the uniform slab at three times](conduction-uniform.svg)

| Fo | Steps | Largest error |
| --- | --- | --- |
| 0.02 | 1,666 | 0.150% |
| 0.1 | 8,329 | 0.031% |
| 2 | 166,590 | 0.007% |

The same slab filled with liquid, whose diffusivity is 17.1 times lower,
takes 2,852,225 steps to settle and ends within 0.127% of the straight line.

## Why the temperature is held less a reference

The GPU holds each temperature less a reference, here 0.91 Tc, midway between the walls. A
step adds a small change to the stored number, and float32 drops a change smaller than half
the number's last digit. Where heat spreads slowly the changes are small, so a field stored as
it is stops short of settling. The settled slabs, run both ways:

| Slab | Held less the reference | Held as it is |
| --- | --- | --- |
| Vapor | 0.007% | 0.522% |
| Liquid | 0.127% | 9.102% |

Only the first column carries the pass mark: it is how the simulation runs.

## Liquid beside vapor

64 cells, the half against the hot wall liquid and the other half vapor,
with one diffusivity, run until settled (49,801 steps). The
same heat crosses every height, so the temperature falls
17.1 times more steeply in the vapor: the exact profile is the heat flux
times the resistance ∫dz/λ crossed so far. Run twice: with the density stepping from liquid to
vapor on a cell face, and with an interface 4 cells wide (a tanh profile), nearer
what the simulated fluid has.

A face between two cells conducts with the harmonic mean of their conductivities (Patankar 1980,
"Numerical Heat Transfer and Fluid Flow", §4.2-3), which is exact for the sharp step.

![Temperature across the liquid and vapor layers](conduction-layers.svg)

## A closed box

A 16³ box with insulating walls, holding a liquid blob in vapor at temperatures scattered
between the cold and hot values, with the one conductivity. Its heat, Σρc_vT, should not change:
what leaves a cell through a face enters its neighbour. Over
100,000 steps it changed by 2.2e-8 of
itself, which is float32 rounding. The spread of temperatures fell from
99.999% to 0.000% of the walls' difference.

## How fast a flow the time stepping can follow

No pass mark. A temperature wave 64 cells long is carried once round a periodic box by a
uniform flow u. Exactly, it moves with the flow and fades as exp(−χk²t). Plain explicit Euler, as
this update was until step 7c2, fades it too slowly, as if χ were χ − u²/2, and past u² = 2χ long
waves grow without bound. The update now carries heat to second order in time (Lax & Wendroff
1960), which takes that error away. The last column starts from random noise of size 10⁻³ instead
and gives how much of it is left after 20,000 steps.

| χ | u | u²/2χ | Wave's amplitude, over exact | Wave's position (cells behind) | Noise after 20,000 steps |
| --- | --- | --- | --- | --- | --- |
| 0.00467 | 0.02 | 0.04 | 1.0001 | 0.100 | × 0.228 |
| 0.00467 | 0.05 | 0.27 | 1.0000 | 0.100 | × 0.349 |
| 0.00467 | 0.1 | 1.07 | 1.0000 | 0.099 | × 0.175 |
| 0.00467 | 0.15 | 2.41 | 0.9999 | 0.098 | × 0.230 |
| 0.000718 | 0.02 | 0.28 | 1.0000 | 0.103 | × 0.377 |
| 0.000718 | 0.05 | 1.74 | 0.9999 | 0.102 | × 0.343 |
| 0.000718 | 0.1 | 6.96 | 0.9999 | 0.101 | × 0.295 |
| 0.000718 | 0.15 | 15.67 | 0.9999 | 0.100 | × 0.279 |
| 0.0123 | 0.02 | 0.02 | 1.0003 | 0.095 | × 0.0175 |
| 0.0123 | 0.05 | 0.10 | 1.0001 | 0.095 | × 0.125 |
| 0.0123 | 0.1 | 0.41 | 1.0000 | 0.094 | × 0.177 |
| 0.0123 | 0.15 | 0.92 | 0.9999 | 0.093 | × 0.295 |

The first four rows have Li et al. 2015's own conductivity (χ =
0.0047 in liquid and vapor), the next four the liquid at one
conductivity of 0.028 everywhere, the last four the vapor at it. The lattice itself is kept to
flows of about 0.1.

## Not covered here

- Latent heat: the [latent-heat page](latent-heat.md). The temperature acting on the fluid:
  [pressure and temperature](saturation.md).
- A fluid that moves on its own: here the velocity is given and uniform.
- Walls that conduct: a solid cell is held at a temperature or insulates.

## Against the last approved run

Each number with a pass mark, as how far it is from where it should be, beside the same
number from the last approved run (commit fd03e32, with no uncommitted changes, on NVIDIA GeForce RTX 4090).
The suite fails when one is more than 2 times as far off as approved, however much
room its pass mark leaves; a number that is rounding noise (a run come to rest, the mass over a
long run) may be 10 times as far off (`docs/features/validation-report.md`, "The guard").

| Number | Approved | This run |  |
| --- | --- | --- | --- |
| Uniform slab of vapor, Fo = 0.02 | 0.0015 | 0.0015 | ok |
| Uniform slab of vapor, Fo = 0.1 | 3.07e-4 | 3.07e-4 | ok |
| Uniform slab of vapor, settled | 7.34e-5 | 7.34e-5 | ok |
| Uniform slab of liquid, settled | 0.00127 | 0.00127 | ok |
| Liquid beside vapor, sharp step | 7.33e-5 | 7.33e-5 | ok |
| Liquid beside vapor, interface 4 cells wide | 6.87e-4 | 6.87e-4 | ok |
| closed box: heat's change | 2.22e-8 | 2.22e-8 | ok (rounding noise) |

---

*Produced at commit c86a175, with no uncommitted changes, on NVIDIA GeForce RTX 4090.*
