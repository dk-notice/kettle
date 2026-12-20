// The kettle's heat and mass over a long run (step 8c1): the scene the app runs
// (src/commands/kettle.js), followed far longer than the full-loop suite does. How much heat the
// block gives, how much the roof takes, how much the fluid stores, whether the three agree,
// whether the kettle settles, whether its pool stays under the pocket's lip, and whether its mass
// holds. Writes docs/validation/heat-and-mass.md.

import { openGpu } from "../../src/commands/gpu.js";
import { CONDUCTION, LOOP } from "../../src/commands/kettle.js";
import { criticalPoint, internalEnergy, PAPERS_FLUID } from "../../src/physics/peng_robinson.js";
import { bubblesOf, count, crossSections, follow } from "./kettle_run.js";
import { failIfMoved, table, writePicture, writeReport } from "./report.js";

const STEPS = 1500000;
/** Steps between looks: heat and mass move slowly, and a look costs more than 2,000 steps. */
const EVERY = 5000;
/** The kettle has settled by here (the tables show it): the heat's account is judged on the rest. */
const SETTLED = 1000000;
/** Pass marks, proposed. The heat's goal was 5% (research/validation.md); the kettle misses it,
 * and 15% was taken in its place (recommended, owner OK'd, 2026-12-19). */
const HEAT_GOAL = 0.05;
const HEAT_MARK = 0.15;
const MASS_MARK = 1e-3;

const { Tc } = criticalPoint(PAPERS_FLUID);
const BOILING = 0.86 * Tc;

/**
 * The energy stored in the fluid, above a thin gas at the boiling temperature. The
 * temperature update has one specific heat, cv, at every density (docs/features/temperature.md,
 * "Known limits"), so the part held by the molecules' attraction, where the latent heat is, is
 * taken at one temperature: that is the energy of a fluid whose cv is the same everywhere.
 * @param {Float32Array} rho @param {Float32Array} T @returns {number}
 */
function storedHeat(rho, T) {
  const { cv } = CONDUCTION;
  let sum = 0;
  for (let n = 0; n < rho.length; n++) {
    if (!(rho[n] > 0)) continue;
    const attraction = internalEnergy(rho[n], BOILING, PAPERS_FLUID, cv) - cv * BOILING;
    sum += rho[n] * (cv * (T[n] - BOILING) + attraction);
  }
  return sum;
}

/** @param {number} x @param {number} [digits] */
const percent = (x, digits = 1) => `${(100 * x).toFixed(digits)}%`;

/** @typedef {import("./kettle_run.js").Look} Look */

/**
 * The heat's account between two looks: what came in and went out, added up from the looks
 * between (the flow of heat taken to change evenly from one to the next), and what was stored.
 * @param {Look[]} looks @param {number} from @param {number} to positions in `looks`
 */
function account(looks, from, to) {
  let heatIn = 0, heatOut = 0;
  for (let k = from; k < to; k++) {
    const steps = looks[k + 1].step - looks[k].step;
    heatIn += 0.5 * steps * (looks[k].m.heatIn + looks[k + 1].m.heatIn);
    heatOut += 0.5 * steps * (looks[k].m.heatOut + looks[k + 1].m.heatOut);
  }
  const stored = looks[to].measured - looks[from].measured;
  // Above zero: more heat is stored or left than was given.
  return { heatIn, heatOut, stored, gap: (stored + heatOut - heatIn) / heatIn };
}

Deno.test("Heat and mass: what the kettle's block gives is what its roof takes and its fluid stores, and the fluid's mass holds over a long run", async () => {
  const gpu = await openGpu();
  const run = await follow(gpu, "The kettle", {}, STEPS, EVERY, storedHeat);
  gpu.device.destroy();
  const { looks } = run;
  const last = looks.length - 1, end = looks[last];
  // From the first look if the run broke before then.
  const from = Math.max(0, looks.findIndex((l) => l.step >= SETTLED));
  const late = account(looks, from, last);
  const settled = late.heatOut >= 0.9 * late.heatIn;
  const highest = Math.max(...looks.map((l) => l.m.poolLevel));
  const massOff = Math.max(...looks.map((l) => Math.abs(l.m.mass - 1)));
  const bubbles = bubblesOf(run);

  const marks = [
    {
      name: `Heat out and stored against heat in, from step ${count(looks[from].step)}`,
      found: `${percent(Math.abs(late.gap))} ${late.gap > 0 ? "more" : "less"} than the heat in`,
      mark: `within ${percent(HEAT_MARK, 0)}`,
      ok: Math.abs(late.gap) <= HEAT_MARK,
    },
    {
      name: "The pool's surface (the column's mean), at its highest, under the pocket's lip",
      found: `${LOOP.lip - highest} cells`,
      mark: "under it",
      ok: highest < LOOP.lip,
    },
    {
      name: "The kettle's mass, at its furthest from the start",
      found: massOff.toExponential(1),
      mark: `within ${MASS_MARK.toExponential(0)}`,
      ok: massOff <= MASS_MARK,
    },
    {
      name: "The run ends in numbers",
      found: end.m.failed ? "no" : "yes",
      mark: "yes",
      ok: !end.m.failed,
    },
  ];
  /** @type {import("./approved.js").Numbers} */
  const numbers = {
    "The heat's account once settled": { error: Math.abs(late.gap), mark: HEAT_MARK },
    "The pool stays under the lip": { exact: highest < LOOP.lip },
    "The kettle's mass off its start": { error: massOff, mark: MASS_MARK, rounding: true },
  };

  const TENTHS = 10;
  const spans = Array.from({ length: TENTHS }, (_, k) => {
    const from = Math.round(k * last / TENTHS), to = Math.round((k + 1) * last / TENTHS);
    return { from: looks[from], to: looks[to], ...account(looks, from, to) };
  });
  const md = `# Heat and mass: where the kettle's heat goes, and whether it settles

Step 8c1's measurement: the app's kettle ([kettle.md](../features/kettle.md)), its block held 14%
of the critical temperature Tc above boiling and its roof at the boiling temperature (0.86 Tc),
followed for ${count(STEPS)} steps. Written by \`tests/validation/heat_and_mass_test.js\`
(\`scripts/test.sh validation\`), through the commands the app runs; values in lattice units.

- **Heat in and out** is what conducts between the fluid and the block, and the fluid and the roof,
  worked out from the densities and temperatures at each look, every ${
    count(EVERY)
  } steps, and taken
  to change evenly between looks. The rest of the glass insulates.
- **Heat stored** is the fluid's internal energy from the Peng-Robinson equation of state, the part
  that holds the latent heat included. The temperature update has one specific heat for liquid and
  vapor, where the equation of state's differs (about 8 in the liquid against 6), so the part held
  by the molecules' attraction is taken at the boiling temperature: with the full energy a warming
  pool would seem to store more than the update ever puts in. The choice matters less the longer the kettle has run: from step
  ${count(looks[from].step)} on, ${percent(late.stored / late.heatIn)} of the heat in was stored.

## Summary

The pass marks are proposed (step 8c1), for the engineer reviewing the physics to approve. **The
heat's goal was ${percent(HEAT_GOAL, 0)}, which the kettle ${
    Math.abs(late.gap) > HEAT_GOAL ? "misses" : "meets"
  }**: ${percent(HEAT_MARK, 0)} was taken as the mark in its place, so that
the kettle's heat is known only to about that.

${
    table(
      ["Test", "Found", "Pass mark (proposed)", "Result"],
      marks.map((m) => [m.name, m.found, m.mark, m.ok ? "pass" : "**fail**"]),
    )
  }

## The heat, a tenth of the run at a time

${
    table(
      ["Steps", "Heat in", "Heat out", "Stored", "Unaccounted, of the heat in"],
      spans.map((s) => [
        `${count(s.from.step)} to ${count(s.to.step)}`,
        count(Math.round(s.heatIn)),
        count(Math.round(s.heatOut)),
        count(Math.round(s.stored)),
        percent(s.gap),
      ]),
    )
  }

![Heat in from the block and out through the roof](heat-and-mass-heat.svg)

**Where the surplus comes from.** Two spot measurements by hand, on step 8b's lower kettle, not part
of this suite, compared the heat the latent-heat term moves with what the density's own change
calls for. Once settled, at step 1,000,000, the largest surplus was at the liquid's surface in the
top of the column: vapor condensing there gave off about 40% more heat than it should, part of
which the liquid beside it took back. That is the term's known fault at a curved, moving surface
([evaporation report](evaporation.md)). The spot measurements came to about half the surplus; the
rest is not traced.

## Does it settle?

${
    settled
      ? "In outline, yes: the heat out has caught up with the heat in"
      : "**No**: the heat out has not caught up with the heat in"
  } (${percent(late.heatOut / late.heatIn, 0)} of it from step ${count(looks[from].step)}).
The liquid on the roof need not stand still: a puddle grows in its high corner and may come down into the pool, a slow cycle of its own.

${
    table(
      [
        "Step",
        "Pool's surface under the lip (cells)",
        "Liquid on the roof",
        "Vapor on the block (cells)",
        "Mass, off its start",
      ],
      spans.map(({ to: { step, m } }) => [
        count(step),
        LOOP.lip - m.poolLevel,
        count(Math.round(m.roofLiquid)),
        count(m.attached),
        (m.mass - 1).toExponential(1),
      ]),
    )
  }

![How high the pool stands](heat-and-mass-level.svg)

![The kettle, through the middle of the column and the pocket](heat-and-mass-kettle.svg)

Vapor is white, liquid coloured from blue at the boiling temperature to orange at the critical
one, the block and the roof dark, the glass grey.

Stretches of looks with vapor in the pool clear of the block: ${bubbles.length}, the last at step ${
    bubbles.length > 0 ? count(bubbles[bubbles.length - 1].step) : "none"
  }.

## Not covered here

- A block held at a power, not a temperature; glass that conducts heat.
- Other heater settings, and a longer run than this.
- Where the rest of the surplus comes from.
`;
  await writePicture(
    "heat-and-mass-kettle",
    crossSections(run, [20000, 500000, SETTLED, STEPS], 2),
  );
  /** @param {(m: typeof end.m) => number} of @returns {Array<[number, number]>} */
  const line = (of) => looks.map((l) => [l.step, of(l.m)]);
  const moved = await writeReport("heat-and-mass", md, {
    "heat-and-mass-heat": {
      title: "The kettle: heat in and out",
      xLabel: "steps",
      yLabel: "heat a step",
      series: [
        { name: "from the block", style: "line", points: line((m) => m.heatIn) },
        { name: "through the roof", style: "line", points: line((m) => m.heatOut) },
      ],
    },
    "heat-and-mass-level": {
      title: "The kettle: how high the pool stands",
      xLabel: "steps",
      yLabel: "cells over the box's bottom",
      series: [
        { name: "the pool's surface", style: "line", points: line((m) => m.poolLevel) },
        {
          name: "the pocket's lip",
          style: "line",
          points: [[0, LOOP.lip], [end.step, LOOP.lip]],
        },
      ],
    },
  }, numbers);

  const failed = marks.filter((m) => !m.ok).map((m) => `${m.name}: ${m.found}`);
  if (failed.length > 0) throw new Error(`outside the pass marks: ${failed.join("; ")}`);
  failIfMoved(moved);
});
