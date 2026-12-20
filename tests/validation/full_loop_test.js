// The kettle's full loop (step 8b): the scene the app runs (src/commands/kettle.js), with a roof
// that slopes to a side pocket. Does vapor condense on the roof, run down into the pocket and
// spill over its lip back to the pool, and does it keep doing so once the liquid the roof and the
// pocket started with has had time to settle? Writes docs/validation/full-loop.md.
//
// There is no outside reference for this shape: the marks say that the loop runs, not how fast a
// real one would. The second half of the run is what is judged, because the roof starts with a
// film and the pocket starts heaped: in the first half some of what spills was put there.

import { openGpu } from "../../src/commands/gpu.js";
import { HEATER, LID_FILM, LOOP, loopBox, POOL_DEPTH } from "../../src/commands/kettle.js";
import { bubblesOf, count, crossSections, follow, LOOK } from "./kettle_run.js";
import { failIfMoved, table, writePicture, writeReport } from "./report.js";

const STEPS = 360000;
/** Pass marks, proposed (step 8b). */
const MASS_MARK = 1e-3;
const EVEN_MARK = 0.05;
const POOL_MARK = 0.05;

/** @param {number} x @param {number} [digits] */
const percent = (x, digits = 1) => `${(100 * x).toFixed(digits)}%`;

Deno.test("Full loop: vapor condenses on the kettle's roof, runs into the side pocket and keeps spilling back to the pool", async () => {
  const gpu = await openGpu();
  const run = await follow(gpu, "The kettle", {}, STEPS);
  gpu.device.destroy();
  const { looks } = run;
  const end = looks[looks.length - 1];
  // The look halfway through (or the last, if the run failed before it).
  const half = looks.find((l) => l.step === STEPS / 2) ?? end;

  const returned = end.m.returned - half.m.returned;
  const kept = end.m.roofLiquid + end.m.pocketLiquid - half.m.roofLiquid - half.m.pocketLiquid;
  // What left the roof and the pocket over the lip, plus what they gained, can only have
  // condensed: nothing else feeds them.
  const condensed = returned + kept;
  const bubbles = bubblesOf(run);
  const late = bubbles.filter((b) => b.step > half.step).length;
  const massOff = Math.max(...looks.map((l) => Math.abs(l.m.mass - 1)));
  const measured = looks.filter((l) => l.m.vaporLow > 0);
  const uneven = measured.length === 0
    ? NaN
    : Math.max(...measured.map((l) => l.m.vaporHigh / l.m.vaporLow - 1));
  const start = looks[0].m.poolLiquid;
  const poolOff = Math.max(...looks.map((l) => Math.abs(l.m.poolLiquid / start - 1)));

  const marks = [
    {
      name: "Liquid spills over the lip to the pool, in the run's second half",
      found: `${count(Math.round(returned))}, ${percent(returned / start, 2)} of the pool's liquid`,
      mark: "more than none",
      ok: returned > 0,
    },
    {
      name: "It is new condensate: what spilled, plus what the roof and pocket gained or lost",
      found: count(Math.round(condensed)),
      mark: "more than none",
      ok: condensed > 0,
    },
    {
      name: "Bubbles still leave the block",
      found: `${bubbles.length}, ${late} of them in the second half`,
      mark: "at least one in the second half",
      ok: late > 0,
    },
    {
      name: "The pool's liquid, at its furthest from the first look",
      found: percent(poolOff),
      mark: `within ${percent(POOL_MARK, 0)}`,
      ok: poolOff <= POOL_MARK,
    },
    {
      name: "The kettle's mass, at its furthest from the start",
      found: massOff.toExponential(1),
      mark: `within ${MASS_MARK.toExponential(0)}`,
      ok: massOff <= MASS_MARK,
    },
    {
      name: "The vapor over the pool: its densest layer against its thinnest, at worst",
      found: Number.isNaN(uneven) ? "not measured" : percent(uneven),
      mark: `within ${percent(EVEN_MARK, 0)}`,
      ok: uneven <= EVEN_MARK,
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
    "Liquid spills back in the second half": { exact: returned > 0 },
    "It is new condensate": { exact: condensed > 0 },
    "Bubbles leave in the second half": { exact: late > 0 },
    "The pool's liquid off its start": { error: poolOff, mark: POOL_MARK },
    "The kettle's mass off its start": { error: massOff, mark: MASS_MARK, rounding: true },
    "The vapor's unevenness": { error: uneven, mark: EVEN_MARK },
  };

  const box = loopBox(LOOP);
  const md = `# Full loop: does the condensate come back?

Step 8b's measurement: the app's kettle, a pool ${POOL_DEPTH} cells deep over a block ${HEATER.width} cells across
held 14% of the critical temperature Tc above boiling, in a glass column whose roof slopes down to
a side pocket ([kettle.md](../features/kettle.md)). The roof is held at the boiling temperature
(0.86 Tc). Nothing places a bubble or a drop. Written by \`tests/validation/full_loop_test.js\`
(\`scripts/test.sh validation\`), through the commands the app runs; values in lattice units.
Amounts of liquid are masses (the sum of the density over liquid cells; a cell of liquid is
about 6.5).

The box is ${box.nx} × ${box.ny} × ${box.nz} cells. The roof falls ${LOOP.slope} cells for each cell towards the pocket,
which is ${LOOP.pocketWidth} cells wide and ${LOOP.pocketDepth} deep, with its lip at height ${LOOP.lip}. Liquid meets the roof and the
pocket at ${LOOP.glassAngle}°, the pocket's wall on the pool's side too, and the rest of the column's glass at 90°.

**What is put there at the start:** the roof has a film ${LID_FILM} cells thick and the pocket is heaped
${-LOOP
    .fill} cells over its lip, so the loop need not be waited for. The marks judge the second half of the
run, steps ${count(half.step)} to ${count(end.step)}.

## Summary

The pass marks are proposed (step 8b), for the engineer reviewing the physics to approve. What
runs over the lip is the flow through the layer of cells there, read every ${
    count(LOOK)
  } steps and added
up, so it is an estimate.

${
    table(
      ["Test", "Found", "Pass mark (proposed)", "Result"],
      marks.map((m) => [m.name, m.found, m.mark, m.ok ? "pass" : "**fail**"]),
    )
  }

## Where the liquid is

${
    table(
      [
        "Step",
        "Pool",
        "Pocket",
        "Roof",
        "Roof wet",
        "Spilled to the pool so far",
        "Vapor's density over the pool",
      ],
      looks.filter((l) => l.step % 40000 === 0).map(({ step, m }) => [
        count(step),
        count(Math.round(m.poolLiquid)),
        count(Math.round(m.pocketLiquid)),
        count(Math.round(m.roofLiquid)),
        percent(m.wetRoof, 0),
        count(Math.round(m.returned)),
        m.vaporHigh.toFixed(3),
      ]),
    )
  }

![Liquid on the roof, in the pocket, and spilled to the pool](full-loop-liquid.svg)

![The kettle, through the middle of the column and the pocket](full-loop-kettle.svg)

Vapor is white, liquid coloured from blue at the boiling temperature to orange at the critical
one, the block and the roof dark, the glass grey.

Bubbles that left the block: ${
    bubbles.length === 0
      ? "none"
      : bubbles.map((b) => `step ${count(b.step)} (${b.diameter.toFixed(0)} cells across)`).join(
        ", ",
      )
  }.

## Not covered here

- Where the kettle settles, if it does: the pool, the roof's liquid and the vapor's density may
  still be moving when the run ends (the table).
- Other slopes, pockets and contact angles: what was tried by hand is in
  [kettle.md](../features/kettle.md), "Decisions".
- How fast condensate should form, and the heat in against the heat out: step 8c.
`;
  await writePicture("full-loop-kettle", crossSections(run, [2000, 40000, 180000, STEPS], 2));
  /** @param {(m: typeof end.m) => number} of @returns {Array<[number, number]>} */
  const line = (of) => looks.map((l) => [l.step, of(l.m)]);
  const moved = await writeReport("full-loop", md, {
    "full-loop-liquid": {
      title: "The kettle: liquid away from the pool",
      xLabel: "steps",
      yLabel: "mass of liquid",
      series: [
        { name: "on the roof", style: "line", points: line((m) => m.roofLiquid) },
        { name: "in the pocket", style: "line", points: line((m) => m.pocketLiquid) },
        { name: "spilled to the pool", style: "line", points: line((m) => m.returned) },
      ],
    },
  }, numbers);

  const failed = marks.filter((m) => !m.ok).map((m) => `${m.name}: ${m.found}`);
  if (failed.length > 0) throw new Error(`outside the pass marks: ${failed.join("; ")}`);
  failIfMoved(moved);
});
