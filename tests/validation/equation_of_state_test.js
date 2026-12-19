// The Peng-Robinson coexistence curve from the Maxwell construction (step 2b,
// docs/features/equation-of-state.md), on the CPU: the densities step 3's simulated liquid and
// vapor must reach. Writes docs/validation/equation-of-state.md for the engineer reviewing the
// physics.
//
// - At 0.86 Tc, against the values the boiling papers publish for their model fluid (Li, Yu & Luo
//   2022, arXiv 2201.06039; research/validation.md): rhoL ≈ 6.5, rhoV ≈ 0.38, p_sat ≈ 0.0185.
// - Near Tc, the gap rhoL - rhoV must close as (1 - T/Tc)^(1/2), the exponent every cubic
//   (mean-field) equation of state has. It checks the construction where it is hardest: the two
//   phases nearly alike and the loop shallow.
//
// Pass marks are approved (engineer, 2026-12-18; step 2b; docs/testing.md).

import { coexistence } from "../../src/physics/maxwell.js";
import { criticalPoint, PAPERS_FLUID } from "../../src/physics/peng_robinson.js";
import { failIfMoved, table, writeReport } from "./report.js";

/** Published at 0.86 Tc, and the tolerance "to the digits given" (half the last digit). */
const PUBLISHED = { rhoL: 6.5, rhoV: 0.38, pSat: 0.0185 };
const TOLERANCE = { rhoL: 0.05, rhoV: 0.005, pSat: 0.00005 };
/** Mean-field critical exponent beta, and the tolerance on the fitted one. */
const BETA = 0.5;
const BETA_TOLERANCE = 0.02;

/** T/Tc in the table; the chart uses a finer sweep. */
const TABLE_T = [0.5, 0.6, 0.7, 0.75, 0.8, 0.86, 0.9, 0.95, 0.98, 0.99];

Deno.test("equation of state: the Maxwell construction gives the published densities and closes as mean-field theory says", async () => {
  const fluid = PAPERS_FLUID;
  const { Tc, pc, rhoC } = criticalPoint(fluid);
  const at = (/** @type {number} */ t) => ({ t, ...coexistence(t * Tc, fluid) });

  const ref = at(0.86);
  const refPass = {
    rhoL: Math.abs(ref.rhoL - PUBLISHED.rhoL) <= TOLERANCE.rhoL,
    rhoV: Math.abs(ref.rhoV - PUBLISHED.rhoV) <= TOLERANCE.rhoV,
    pSat: Math.abs(ref.pSat - PUBLISHED.pSat) <= TOLERANCE.pSat,
  };

  // Fit log(rhoL - rhoV) against log(1 - T/Tc) over 0.990 to 0.999 Tc, where the leading term of
  // the expansion about the critical point dominates.
  const near = [0.99, 0.992, 0.994, 0.996, 0.998, 0.999].map(at);
  const xs = near.map((r) => Math.log(1 - r.t));
  const ys = near.map((r) => Math.log(r.rhoL - r.rhoV));
  const mx = xs.reduce((s, x) => s + x, 0) / xs.length;
  const my = ys.reduce((s, y) => s + y, 0) / ys.length;
  const beta = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) /
    xs.reduce((s, x) => s + (x - mx) ** 2, 0);
  const betaPass = Math.abs(beta - BETA) <= BETA_TOLERANCE;

  // 0.500 to 0.995 in steps of 0.005, then 0.999.
  const sweep = [...Array.from({ length: 100 }, (_, i) => at(0.5 + 0.005 * i)), at(0.999)];

  /**
   * One side of the coexistence dome as (density, T/Tc), closed at the critical point.
   * @param {"rhoL" | "rhoV"} side @returns {Array<[number, number]>}
   */
  const dome = (
    side,
  ) => [...sweep.map((r) => /** @type {[number, number]} */ ([r[side], r.t])), [rhoC, 1]];
  const verdict = (/** @type {boolean} */ ok) => (ok ? "pass" : "**fail**");
  const md = `# Equation of state

Step 2b's validation of the Peng-Robinson equation of state and its Maxwell construction, on the
CPU (\`src/physics/peng_robinson.js\`, \`src/physics/maxwell.js\`). These are the densities the
simulated liquid and vapor should settle at once step 3 adds the two-phase force. Written by
\`tests/validation/equation_of_state_test.js\` (\`scripts/test.sh validation\`); all values in
lattice units.

The fluid is the boiling papers' model fluid: a = 2/49, b = 2/21, R = 1, acentric factor
ω = 0.344, so Tc = ${Tc.toPrecision(5)}, pc = ${pc.toPrecision(5)}, ρc = ${rhoC.toPrecision(5)}.
The papers quote pc = 0.05957, from Peng-Robinson's constant rounded to 0.0778; the exact
constant gives the value here. With b fixed, a only scales Tc and pc, so the densities at a given
T/Tc are the same for the other values of a the papers use (1/49, 3/49).

## Summary

Pass marks are approved (step 2b; engineer, 2026-12-18); they are listed
in \`docs/testing.md\`, "Opt-in tests".

${
    table(["Test", "Computed", "Published or theory", "Pass mark (approved)", "Result"], [
      [
        "Liquid density at 0.86 Tc",
        ref.rhoL.toPrecision(6),
        PUBLISHED.rhoL,
        `± ${TOLERANCE.rhoL} (to the digits published)`,
        verdict(refPass.rhoL),
      ],
      [
        "Vapor density at 0.86 Tc",
        ref.rhoV.toPrecision(6),
        PUBLISHED.rhoV,
        `± ${TOLERANCE.rhoV}`,
        verdict(refPass.rhoV),
      ],
      [
        "Saturation pressure at 0.86 Tc",
        ref.pSat.toPrecision(6),
        PUBLISHED.pSat,
        `± ${TOLERANCE.pSat}`,
        verdict(refPass.pSat),
      ],
      [
        "Exponent β of ρl − ρv ∝ (1 − T/Tc)^β, 0.990–0.999 Tc",
        beta.toFixed(4),
        BETA,
        `± ${BETA_TOLERANCE}`,
        verdict(betaPass),
      ],
    ])
  }

Published values: Li, Yu & Luo 2022 (arXiv 2201.06039) and Li et al. 2015 (arXiv 1501.03857),
quoted in \`research/validation.md\`. β = 1/2 is the critical exponent of every cubic equation of
state (mean-field theory); a real fluid's is about 0.33, which a cubic equation cannot give.

## The coexistence curve

Liquid and vapor densities where the two phases have equal pressure and equal chemical potential
(the equal-area rule), from 0.5 Tc to 0.999 Tc; both lines end at the critical point.

![Coexistence curve](equation-of-state-coexistence.svg)

${
    table(
      ["T/Tc", "ρl", "ρv", "ρl / ρv", "p_sat", "p_sat / pc"],
      TABLE_T.map(at).map((r) => [
        r.t,
        r.rhoL.toPrecision(5),
        r.rhoV.toPrecision(4),
        (r.rhoL / r.rhoV).toPrecision(4),
        r.pSat.toPrecision(4),
        (r.pSat / pc).toPrecision(4),
      ]),
    )
  }

The density ratio is what the simulation must hold across an interface: about 17 at 0.86 Tc, the
papers' boiling temperature, about 850 at 0.6 Tc and 11,000 at 0.5 Tc, where pseudopotential
models struggle.

![Saturation pressure](equation-of-state-saturation.svg)

## Not covered here

- Whether the simulated liquid and vapor reach these densities: the flat-slab coexistence test
  in step 3, against this curve.
- Latent heat against Clausius-Clapeyron: the [latent-heat page](latent-heat.md). The
  simulated saturation pressure: [pressure and temperature](saturation.md).
`;

  /** @type {import("./approved.js").Numbers} what the guard compares with the last approved run */
  const numbers = {
    "liquid density at 0.86 Tc from published": {
      error: Math.abs(ref.rhoL - PUBLISHED.rhoL),
      mark: TOLERANCE.rhoL,
    },
    "vapor density at 0.86 Tc from published": {
      error: Math.abs(ref.rhoV - PUBLISHED.rhoV),
      mark: TOLERANCE.rhoV,
    },
    "saturation pressure at 0.86 Tc from published": {
      error: Math.abs(ref.pSat - PUBLISHED.pSat),
      mark: TOLERANCE.pSat,
    },
    "critical exponent from 0.5": { error: Math.abs(beta - BETA), mark: BETA_TOLERANCE },
  };
  const moved = await writeReport("equation-of-state", md, {
    "equation-of-state-coexistence": {
      title: "Peng-Robinson coexistence curve (a = 2/49, b = 2/21, ω = 0.344)",
      xLabel: "density ρ (lattice units)",
      yLabel: "T / Tc",
      series: [
        {
          name: "liquid, Maxwell construction",
          style: "line",
          points: dome("rhoL"),
        },
        {
          name: "vapor, Maxwell construction",
          style: "line",
          points: dome("rhoV"),
        },
        {
          name: "published at 0.86 Tc",
          style: "dots",
          points: [[PUBLISHED.rhoL, 0.86], [PUBLISHED.rhoV, 0.86]],
        },
      ],
    },
    "equation-of-state-saturation": {
      title: "Saturation pressure against temperature",
      xLabel: "T / Tc",
      yLabel: "p_sat / pc",
      logY: true,
      series: [
        {
          name: "Maxwell construction",
          style: "line",
          points: sweep.map((r) => [r.t, r.pSat / pc]),
        },
        { name: "published at 0.86 Tc", style: "dots", points: [[0.86, PUBLISHED.pSat / pc]] },
      ],
    },
  }, numbers);

  const failed = [
    ...Object.entries(refPass).filter(([, ok]) => !ok).map(([k]) => `${k} at 0.86 Tc`),
    ...(betaPass ? [] : [`critical exponent ${beta}`]),
  ];
  if (failed.length > 0) throw new Error(`outside the pass marks: ${failed.join(", ")}`);
  failIfMoved(moved);
});
