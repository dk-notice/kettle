# Physics validation report

Results of the physics validation suites (`tests/validation/`), rewritten by
`scripts/test.sh validation` at the end of every step that changes the physics. All values are in
lattice units unless stated. Pass marks marked *proposed* await the reviewing engineer's approval:
a step's marks are in its section of `docs/plan.md` while it is ahead, and in `docs/testing.md`,
"Opt-in tests", once it is built (sources in `research/validation.md`).

| Page | Step | What it checks |
|---|---|---|
| [One-phase flow](one-phase-flow.md) | 2a | Viscosity (Taylor-Green decay) and forced velocity profile (Kolmogorov flow) with the cascaded collision |
| [Equation of state](equation-of-state.md) | 2b | Peng-Robinson coexistence curve from the Maxwell construction, against the papers' values at 0.86 Tc and the mean-field critical exponent |
| [Flat slab](flat-slab.md) | 3a | Liquid and vapor densities either side of a flat interface against the Maxwell construction, 0.65 to 0.95 Tc, and the choice of σ |
| [Static droplet](static-droplet.md) | 3b | The Laplace law and the surface tension, spurious currents, roundness and mass drift of a droplet at rest, against Fei et al. 2020 |

How the report is made: [docs/features/validation-report.md](../features/validation-report.md).
