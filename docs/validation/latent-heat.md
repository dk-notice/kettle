# Latent heat

Step 7b2's validation of the latent-heat term of the temperature update,
−(T/ρc_v)(∂p/∂T)_ρ ∇·u (Li et al. 2015, Eq. 16): fluid that expands cools and fluid that is
squeezed warms, by what the equation of state says. Liquid turning to vapor expands
17-fold at 0.86 Tc, so
evaporating takes heat and condensing gives it back: the latent heat. The kernels are the
simulation's own (Esoteric Pull, the cascaded collision, the Peng-Robinson force, the
finite-difference temperature), coupled as the simulation couples them. Written by
`tests/validation/latent_heat_test.js` (`scripts/test.sh validation`); all values in lattice
units, temperatures as shares of the critical temperature Tc.

## Summary

The pass marks are proposed (step 7b2), for the engineer reviewing the physics to approve.

| Test | Found | Pass mark (proposed) | Result |
| --- | --- | --- | --- |
| Latent heat at 0.8 Tc, the term against Clausius-Clapeyron | 8.1e-8 apart | within 0.1% | pass |
| Latent heat at 0.86 Tc, the term against Clausius-Clapeyron | 5.9e-8 apart | within 0.1% | pass |
| Latent heat at 0.9 Tc, the term against Clausius-Clapeyron | 5.0e-8 apart | within 0.1% | pass |
| Latent heat at 0.92 Tc, the term against Clausius-Clapeyron | 4.7e-8 apart | within 0.1% | pass |
| Latent heat at 0.95 Tc, the term against Clausius-Clapeyron | 4.3e-8 apart | within 0.1% | pass |
| Sound wave in liquid: warming where squeezed | 0.32% from thermodynamics' | within 5% | pass |
| Sound wave in vapor: warming where squeezed | 0.39% from thermodynamics' | within 5% | pass |
| Sealed box, vapor warmed: the temperature's change | 1.69% from the energy balance's | within 5% | pass |
| Sealed box, vapor warmed: mass evaporated | 2.63% from the energy balance's | within 5% | pass |
| Sealed box, vapor cooled: the temperature's change | 1.40% from the energy balance's | within 5% | pass |
| Sealed box, vapor cooled: mass condensed | 2.37% from the energy balance's | within 5% | pass |
| Droplet at rest: false heat from spurious currents | temperature up to 2.8% of Tc off at its surface | none (step 7c proposes one) | reported |

## The term's latent heat against Clausius-Clapeyron

No simulation: the equation of state alone, on the CPU. A unit of fluid that expands at a fixed
temperature takes up the heat T(∂p/∂T)_ρ for each unit its volume grows by; that is the factor
of the term. Added up over the volume from saturated liquid to saturated vapor it is the latent
heat the term gives. Clausius-Clapeyron gives the latent heat another way, from the slope of
the saturation pressure: L = T (v_v − v_l) dp_sat/dT, the slope taken from the Maxwell
construction. The two share only the pressure itself; a slip in the term's temperature
derivative, its sign or its factor of T would part them.

![Latent heat against temperature](latent-heat-clausius.svg)

| T/Tc | From the term | Clausius-Clapeyron | Difference |
| --- | --- | --- | --- |
| 0.8 | 0.439182 | 0.439182 | 8.1e-8 |
| 0.86 | 0.381352 | 0.381352 | 5.9e-8 |
| 0.9 | 0.330758 | 0.330758 | 5.0e-8 |
| 0.92 | 0.299794 | 0.299794 | 4.7e-8 |
| 0.95 | 0.241876 | 0.241876 | 4.3e-8 |

## A sound wave: squeezed fluid warms

One phase at rest at 0.86 Tc in a box 64 cells long, with a ripple of 0.1% in its density
along the box, left to slosh as a sound wave. Almost no heat is conducted (conductivity
10⁻⁶), so each part's temperature must follow its own density: dT = T(∂p/∂T)_ρ/(c_v ρ²) dρ.
The temperature's change is fitted against the density's over every cell at 58 moments
through the first 420 steps, and the slope compared. This is the term in fluid of
one phase, with no interface.

![Temperature against density in a sound wave](latent-heat-wave.svg)

| Fluid | Density | Slope dT/dρ | Thermodynamics' | Difference |
| --- | --- | --- | --- | --- |
| Liquid | 6.5 | 7.3557e-3 | 7.3792e-3 | 0.32% |
| Vapor | 0.38 | 3.3875e-2 | 3.4007e-2 | 0.39% |

The chart shows each wave at the moment its density had moved furthest.

## A sealed box: how much evaporates

A slab of liquid 16 cells thick in its vapor, in a box 64 cells long with no
walls (it wraps round), so no heat and no mass leave. It is settled at 0.86 Tc for
20,000 steps with latent heat off, so it starts at that temperature exactly. Then the vapor's temperature is changed by 0.05 Tc, from 8 cells
outside the liquid's surface on: a known heat, added or taken away. The box is run
20,000 steps, with one diffusivity of 0.15 so it comes to
one temperature in that time.

Warmed vapor heats the liquid's surface, liquid evaporates, and that takes heat: the box ends
much nearer 0.86 Tc than the added heat alone would leave it. Cooled vapor does the reverse.
Where it must end follows from energy, worked out from the starting state alone: along every
bit of fluid c_v dT = −T(∂p/∂T)_ρ dv plus the heat conducted to it, and no heat leaves the box,
so the heat the fluid gives up in coming to its end temperature is the heat its changes of
volume take: the latent heat (Clausius-Clapeyron's) of what evaporates, and the liquid's and
the vapor's own swelling or squeezing as their saturation densities move (Maxwell's). The mass
evaporated is the gain of the vapor's mass, its density times the volume the liquid leaves it.

![Temperature of the sealed box](latent-heat-box.svg)

| Run | Heat alone would move the temperature by | It moved by | Energy balance | Difference | Vapor's mass changed by | Energy balance | Difference |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Vapor warmed | +0.00499 Tc | +0.00156 Tc | +0.00153 Tc | 1.69% | +0.3053 | +0.2975 | 2.63% |
| Vapor cooled | −0.00499 Tc | −0.00157 Tc | −0.00155 Tc | 1.40% | −0.3019 | −0.2949 | 2.37% |

The vapor's mass is 18.18 at the start, of
122.23 in the box (per unit of the box's cross-section).

| Run | Temperature's spread at the end | Total mass's change | Liquid density, start to end | Vapor density, start to end |
| --- | --- | --- | --- | --- |
| Vapor warmed | 1.9e-6 Tc | -6.2e-5 | 6.4986 to 6.4777 | 0.37889 to 0.38528 |
| Vapor cooled | 1.4e-6 Tc | 5.8e-5 | 6.4986 to 6.5195 | 0.37889 to 0.37257 |
| Vapor warmed, latent heat off | 3.1e-7 Tc | 4.8e-6 | 6.4986 to 6.4311 | 0.37889 to 0.39969 |

With the term switched off the same warmed box ends +0.00499 Tc from where it
started, the whole of the added heat, and its vapor gains 0.9925:
3.3 times as much liquid evaporates, for
free.

The total mass changes a little: the float32 drift at an interface, on the
[static-droplet page](static-droplet.md). It is why the box is small and the run short, and it
is a part of the differences above: mass that goes missing takes its heat with it.

## A droplet at rest: false heat

A droplet in its vapor in a 96³ box at 0.86 Tc, started 24 cells in
radius and settled 20,000 steps without latent heat. Then latent heat is
switched on, from 0.86 Tc everywhere, with the papers' conductivity (0.028, one
value for liquid and vapor) for 20,000 steps. Nothing should change.

But round a droplet the model's fluid is never quite still: the spurious currents of the
[static-droplet page](static-droplet.md). They cross the droplet's surface, outwards in some
directions and inwards in others. With latent heat, fluid that crosses outwards expands and
takes heat, and fluid that crosses inwards gives it, so the surface is cooled in places and
warmed in others until conduction carries the difference away. This is false heat: it comes
from the currents, not from the physics. On a flat surface, as in the sealed box, the currents
are hundreds of times weaker and it does not show.

![Temperature outwards from the droplet's centre](latent-heat-droplet.svg)

| Step | Coldest cell | its density | Hottest cell | its density | Mean temperature | Fastest current | Droplet's radius |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 4,000 | −0.0229 Tc | 2.33 | +0.0256 Tc | 4.70 | +0.000127 Tc | 1.05e-3 | 22.54 |
| 8,000 | −0.0223 Tc | 2.25 | +0.0270 Tc | 4.72 | +0.000013 Tc | 1.02e-3 | 22.56 |
| 12,000 | −0.0222 Tc | 2.22 | +0.0276 Tc | 4.74 | −0.000100 Tc | 1.00e-3 | 22.57 |
| 16,000 | −0.0222 Tc | 2.23 | +0.0280 Tc | 4.76 | −0.000206 Tc | 9.96e-4 | 22.59 |
| 20,000 | −0.0223 Tc | 2.20 | +0.0282 Tc | 4.79 | −0.000308 Tc | 9.91e-4 | 22.60 |

The coldest and hottest cells sit inside the surface (their densities lie between the vapor's
and the liquid's), along the box's diagonals, where the currents are strongest. The false
temperatures reach their size within the first 4,000 steps and then hold. The
mean temperature (weighted by mass) drifts slowly. No pass mark is set here: the plan leaves a
mark for the heat spurious currents carry to step 7c, which this measurement is for.

## Not covered here

- A liquid-vapor interface that moves through a temperature gradient at a rate theory gives
  (an evaporating droplet's D² law): step 7c.
- Whether explicit Euler stepping is enough once the flow is fast: step 7c.
- Latent heat at a heated wall, and bubbles that heat keeps open: steps 7d and 8.

## Against the last approved run

This suite has no approved numbers on file yet, so nothing was compared
(`docs/features/validation-report.md`, "The guard").

| Number | Approved | This run |  |
| --- | --- | --- | --- |
| latent heat at 0.8 Tc: the term against Clausius-Clapeyron | none | 8.14e-8 | new (rounding noise) |
| latent heat at 0.86 Tc: the term against Clausius-Clapeyron | none | 5.95e-8 | new (rounding noise) |
| latent heat at 0.9 Tc: the term against Clausius-Clapeyron | none | 5.04e-8 | new (rounding noise) |
| latent heat at 0.92 Tc: the term against Clausius-Clapeyron | none | 4.70e-8 | new (rounding noise) |
| latent heat at 0.95 Tc: the term against Clausius-Clapeyron | none | 4.31e-8 | new (rounding noise) |
| sound wave in liquid: warming | none | 0.00319 | new |
| sound wave in vapor: warming | none | 0.00388 | new |
| sealed box, vapor warmed: temperature | none | 0.0169 | new |
| sealed box, vapor warmed: mass | none | 0.0263 | new |
| sealed box, vapor cooled: temperature | none | 0.014 | new |
| sealed box, vapor cooled: mass | none | 0.0237 | new |

---

*Produced at commit ba92987, with no uncommitted changes, on NVIDIA GeForce RTX 4090.*
