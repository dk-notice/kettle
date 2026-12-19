# Equation of state

Step 2b's validation of the Peng-Robinson equation of state and its Maxwell construction, on the
CPU (`src/physics/peng_robinson.js`, `src/physics/maxwell.js`). These are the densities the
simulated liquid and vapor should settle at once step 3 adds the two-phase force. Written by
`tests/validation/equation_of_state_test.js` (`scripts/test.sh validation`); all values in
lattice units.

The fluid is the boiling papers' model fluid: a = 2/49, b = 2/21, R = 1, acentric factor
ω = 0.344, so Tc = 0.072919, pc = 0.059565, ρc = 2.6573.
The papers quote pc = 0.05957, from Peng-Robinson's constant rounded to 0.0778; the exact
constant gives the value here. With b fixed, a only scales Tc and pc, so the densities at a given
T/Tc are the same for the other values of a the papers use (1/49, 3/49).

## Summary

Pass marks are approved (step 2b; engineer, 2026-12-18); they are listed
in `docs/testing.md`, "Opt-in tests".

| Test | Computed | Published or theory | Pass mark (approved) | Result |
| --- | --- | --- | --- | --- |
| Liquid density at 0.86 Tc | 6.49921 | 6.5 | ± 0.05 (to the digits published) | pass |
| Vapor density at 0.86 Tc | 0.379599 | 0.38 | ± 0.005 | pass |
| Saturation pressure at 0.86 Tc | 0.0184874 | 0.0185 | ± 0.00005 | pass |
| Exponent β of ρl − ρv ∝ (1 − T/Tc)^β, 0.990–0.999 Tc | 0.4969 | 0.5 | ± 0.02 | pass |

Published values: Li, Yu & Luo 2022 (arXiv 2201.06039) and Li et al. 2015 (arXiv 1501.03857),
quoted in `research/validation.md`. β = 1/2 is the critical exponent of every cubic equation of
state (mean-field theory); a real fluid's is about 0.33, which a cubic equation cannot give.

## The coexistence curve

Liquid and vapor densities where the two phases have equal pressure and equal chemical potential
(the equal-area rule), from 0.5 Tc to 0.999 Tc; both lines end at the critical point.

![Coexistence curve](equation-of-state-coexistence.svg)

| T/Tc | ρl | ρv | ρl / ρv | p_sat | p_sat / pc |
| --- | --- | --- | --- | --- | --- |
| 0.5 | 9.2193 | 0.0008325 | 1.107e+4 | 0.00003031 | 0.0005089 |
| 0.6 | 8.7249 | 0.01023 | 853.1 | 0.0004418 | 0.007417 |
| 0.7 | 8.0805 | 0.05562 | 145.3 | 0.002691 | 0.04518 |
| 0.75 | 7.6789 | 0.1086 | 70.69 | 0.005414 | 0.09089 |
| 0.8 | 7.2040 | 0.1971 | 36.55 | 0.009893 | 0.1661 |
| 0.86 | 6.4992 | 0.3796 | 17.12 | 0.01849 | 0.3104 |
| 0.9 | 5.9082 | 0.5800 | 10.19 | 0.02675 | 0.4492 |
| 0.95 | 4.9287 | 1.013 | 4.866 | 0.04070 | 0.6832 |
| 0.98 | 4.0564 | 1.520 | 2.669 | 0.05136 | 0.8622 |
| 0.99 | 3.6278 | 1.820 | 1.994 | 0.05534 | 0.9292 |

The density ratio is what the simulation must hold across an interface: about 17 at 0.86 Tc, the
papers' boiling temperature, about 850 at 0.6 Tc and 11,000 at 0.5 Tc, where pseudopotential
models struggle.

![Saturation pressure](equation-of-state-saturation.svg)

## Not covered here

- Whether the simulated liquid and vapor reach these densities: the flat-slab coexistence test
  in step 3, against this curve.
- Latent heat against Clausius-Clapeyron: the [latent-heat page](latent-heat.md). The
  simulated saturation pressure: [pressure and temperature](saturation.md).

## Against the last approved run

Each number with a pass mark, as how far it is from where it should be, beside the same
number from the last approved run (commit 18d8cfd, with no uncommitted changes, on NVIDIA GeForce RTX 4090).
The suite fails when one is more than 2 times as far off as approved, however much
room its pass mark leaves (`docs/features/validation-report.md`, "The guard").

| Number | Approved | This run |  |
| --- | --- | --- | --- |
| liquid density at 0.86 Tc from published | 7.89e-4 | 7.89e-4 | ok |
| vapor density at 0.86 Tc from published | 4.01e-4 | 4.01e-4 | ok |
| saturation pressure at 0.86 Tc from published | 1.26e-5 | 1.26e-5 | ok |
| critical exponent from 0.5 | 0.00309 | 0.00309 | ok |

---

*Produced at commit ba92987, with no uncommitted changes, on NVIDIA GeForce RTX 4090.*
