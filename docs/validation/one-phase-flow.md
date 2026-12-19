# One-phase flow

Step 2a's validation of the flow solver: the D3Q19 cascaded collision with its consistent forcing
scheme (Fei, Luo & Li 2018), Esoteric Pull streaming, on a periodic grid, all in float32 on the
GPU. Written by `tests/validation/one_phase_flow_test.js` (`scripts/test.sh validation`); all
values in lattice units. The relaxation rates other than the shear rate are 1, as in Fei 2018's
tests.

## Summary

Pass marks are approved (step 2a; engineer, 2026-12-18); they are listed
in `docs/testing.md`, "Opt-in tests".

| Test | Viscosity | Measured | Pass mark (approved) | Result |
| --- | --- | --- | --- | --- |
| Taylor-Green decay: viscosity | 0.1 | 0.100006 (+0.006%) | within 1% | pass |
| Kolmogorov flow: velocity profile, relative L2 error | 0.1 | 0.106% | within 1% | pass |

## Taylor-Green vortex decay

A 64 × 64 × 1 grid, u_x = −u0 cos(kx) sin(ky), u_y = u0 sin(kx) cos(ky), u0 = 0.01, k = 2π/64,
started at the cascaded equilibrium with density 1. As in Fei 2018 (Eq. 23–24), a body force
equal to minus the exact pressure gradient, decaying as exp(−2νK²t), keeps the density uniform,
so the vortex decays only by viscosity: amplitude ∝ exp(−νK²t), K² = 2k². Each run lasts one
e-fold of the decay; the viscosity is the fitted decay rate over the last four fifths, divided by
K². The first fifth is left out because the start has no viscous stress and takes a few relaxation
times to settle.

![Amplitude against time at ν = 0.1](one-phase-taylor-green.svg)

| Set ν | Steps | Measured ν | Error | Stable |
| --- | --- | --- | --- | --- |
| 0.1 | 519 | 0.100006 | +0.006% | yes |
| 0.03 | 1729 | 0.0299955 | -0.015% | yes |
| 0.01 | 5188 | 0.00999831 | -0.017% | yes |
| 0.005 | 10375 | 0.00499994 | -0.001% | yes |
| 0.002 | 25938 | 0.00199763 | -0.119% | yes |

![Viscosity error against set viscosity](one-phase-viscosity.svg)

Below ν = 0.1 there is no pass mark: these rows show how far toward lower viscosity, nearer
water's, the solver stays accurate (how viscosity maps to real units:
`docs/features/real-speed.md`). This is a smooth,
slow flow (Reynolds number u0·64/ν up to 320), so it says little
about stability where the flow is sharp: that is measured on moving bubbles in step 6.

## Kolmogorov flow

A 1 × 64 × 1 grid (the flow varies only along y) driven by F_x = F0 sin(ky), k = 2π/64, with F0
chosen so the exact steady flow, u_x = F0 sin(ky) / (νk²), peaks at 0.01. Run for ten e-folds of
the slowest decaying mode, then compared with the exact profile by the relative L2 error
√(Σ(u − u_exact)² / Σu_exact²) (Fei 2018, Eq. 20). It checks the force and the viscosity together:
a force applied at the wrong strength, or a viscosity off by some factor, scales the profile.

![Velocity profile at ν = 0.1](one-phase-kolmogorov.svg)

| Set ν | Relative L2 error | Stable |
| --- | --- | --- |
| 0.1 | 0.106% | yes |
| 0.01 | 1.676% | yes |
| 0.002 | 1.574% | yes |

## Not covered here

- Walls: Poiseuille flow between plates, with no slip at the walls, is step 5's.
- Two phases: the pseudopotential force with the Peng-Robinson equation of state is step 3's.
- Stability where the flow is sharp, at low viscosity: step 6, on rising bubbles.

## Against the last approved run

Each number with a pass mark, as how far it is from where it should be, beside the same
number from the last approved run (commit 18d8cfd, with no uncommitted changes, on NVIDIA GeForce RTX 4090).
The suite fails when one is more than 2 times as far off as approved, however much
room its pass mark leaves (`docs/features/validation-report.md`, "The guard").

| Number | Approved | This run |  |
| --- | --- | --- | --- |
| Taylor-Green: stable | true | true | ok |
| Taylor-Green: viscosity error | 5.59e-5 | 5.59e-5 | ok |
| Kolmogorov: stable | true | true | ok |
| Kolmogorov: profile error | 0.00106 | 0.00106 | ok |

---

*Produced at commit ba92987, with no uncommitted changes, on NVIDIA GeForce RTX 4090.*
