# Physics validation report

Results of the physics validation suites (`tests/validation/`). Each page is rewritten when
its suite runs; the committed pages come from the RTX 4090, the reference machine, through
`scripts/validate-remote.sh` at the end of a step, for the suites its change could affect, and for all of them at a batch end. All values are in
lattice units unless stated. The engineer reviewing the physics approved every pass mark on these
pages on 2026-12-18 (the conduction page's and the pressure-and-temperature page's on
2026-12-19), except the latent-heat, false-heat, evaporation, heated-bubble, first-boil, boiling-onset, full-loop and heat-and-mass pages', which are *proposed*. Each page ends with its marked numbers beside those of the last approved
run: a suite fails when one is more than twice as far off
([the guard](../features/validation-report.md#the-guard)). Later steps' marks are *proposed*
until approved:
a step's marks are in its section of `docs/plan.md` while it is ahead, and in `docs/testing.md`,
"Opt-in tests", once it is built (sources in `research/validation.md`).

| Page | Step | What it checks |
|---|---|---|
| [One-phase flow](one-phase-flow.md) | 2a | Viscosity (Taylor-Green decay) and forced velocity profile (Kolmogorov flow) with the cascaded collision |
| [Equation of state](equation-of-state.md) | 2b | Peng-Robinson coexistence curve from the Maxwell construction, against the papers' values at 0.86 Tc and the mean-field critical exponent |
| [Flat slab](flat-slab.md) | 3a | Liquid and vapor densities either side of a flat interface against the Maxwell construction, 0.65 to 0.95 Tc, and the choice of σ |
| [Static droplet](static-droplet.md) | 3b | The Laplace law and the surface tension, spurious currents, roundness and mass drift of a droplet at rest, against Fei et al. 2020 |
| [Poiseuille flow](poiseuille.md) | 5a | Bounce-back walls: the velocity profile between two plates against the exact parabola, and where the wall lands |
| [Hydrostatic pool](hydrostatic.md) | 5a | Gravity as buoyancy: the pressure gradient in a still liquid pool and its vapor, between a floor and a ceiling |
| [Contact angle](contact-angle.md) | 5b | Droplets on a floor at angles from 30° to 150°: the angle each settles at against the angle asked for, at two droplet sizes |
| [Hysteresis](hysteresis.md) | 5c, 5f | A droplet on a floor with a hysteresis window: held, settled at the window's ends, and pushed sideways against Furmidge's force three ways, with the angles at its front and back and the vapor's wind |
| [Sealed column](sealed-column.md) | 5e | A still pool under its vapor between a floor and a ceiling, with buoyancy measured from the fluid's mean density and from the vapor's: how much denser the vapor is under the ceiling |
| [Clinging droplet](clinging-droplet.md) | 5e | A droplet on a vertical wall: the angle it settles at, and with a hysteresis window under gravity, where it clings, where it slides and how much liquid it keeps |
| [Still bubble](still-bubble.md) | 6a | A vapor bubble at rest, 12 to 64 cells across: which sizes hold sealed in boxes of liquid of four sizes, how long each lasts under a free surface, and its pressure jump, at three viscosities |
| [Heat conduction](conduction.md) | 7a | The temperature update over a given fluid: a slab between a hot and a cold wall as it warms and once settled, a liquid layer beside a vapor layer, the heat of a closed box, and how fast a flow explicit Euler can follow |
| [Pressure and temperature](saturation.md) | 7b1 | The fluid feeling its temperature, each cell its own: the saturation pressure of flat slabs from 0.80 to 0.95 Tc against the equation of state, and vapor and liquid at rest between a hot and a cold wall, whose density must follow the temperature at one pressure |
| [Latent heat](latent-heat.md) | 7b2 | The latent-heat term of the temperature update: its latent heat against Clausius-Clapeyron, the warming of a sound wave in liquid and in vapor, how much evaporates or condenses in a sealed box given a known heat against the energy balance |
| [False heat](false-heat.md) | 7c1 | How far a droplet at rest warms and cools itself through the model's spurious currents once latent heat is on, against Li et al. 2015's boiling superheats: the base droplet, and other conductivities, viscosities and sizes |
| [Evaporation](evaporation.md) | 7c2 | Liquid in hotter vapor: how fast a flat layer and droplets evaporate against theory, and whether a droplet's diameter squared falls in a straight line |
| [Heated bubble](heated-bubble.md) | 7d | Bubbles under a free surface with heat: how long bubbles of 12 to 64 cells last in a pool at boiling (those up to 48 also without latent heat), and which hold, shrink or grow in pools superheated by 1 to 8% of Tc, against Laplace's law |
| [First boil](first-boil.md) | 8a | The kettle, with nothing placing a bubble: whether vapor forms on a block held hotter than boiling and at what superheat, whether a bubble leaves it, whether the sealed column's vapor stays even and its mass holds, and what the pool's depth, the column's width, the block's contact angle, a dry lid and stronger gravity change; and a bubble's size as it leaves the block, against Fritz's correlation |
| [Boiling onset](boiling-onset.md) | 8c2 | How hot the block must be before vapor forms on it, against Li et al. 2015's kettle: which of the differences in setup moves it, and the pressure on the block that explains it |
| [Full loop](full-loop.md) | 8b | The app's kettle: whether vapor condenses on its sloped roof, runs into the side pocket and keeps spilling back to the pool, while bubbles leave the block and the mass holds |
| [Heat and mass](heat-and-mass.md) | 8c1 | The app's kettle over 1.5 million steps: the heat its block gives against what its roof takes and its fluid stores, whether it settles, whether the pool stays under the pocket's lip, and its mass |

How the report is made: [docs/features/validation-report.md](../features/validation-report.md).
