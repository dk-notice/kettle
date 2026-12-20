// The kettle's first boil (step 8a): the sealed column with a pool over a block held hotter than
// boiling and a lid held at the boiling temperature, under gravity, run through the scene's own
// commands (src/commands/kettle.js). Nothing places a bubble. The questions: does vapor form on
// the block by itself, and at what superheat; does a bubble leave the block; does the vapor over
// the pool stay even, with buoyancy measured from one fixed density; and what do the pool's
// depth, the column's width, the block's contact angle, a dry lid and stronger gravity change?
// The column is step 8a's, straight, with a level lid: the kettle's sloped roof and side pocket are
// tests/validation/full_loop_test.js's.
// Writes docs/validation/first-boil.md for the engineer reviewing the physics.
//
// Reference for the onset: Li et al. 2015 (Int. J. Heat Mass Transfer 85, 787; their Fig. 9),
// in 2D: no boiling at a wall 9.1% of Tc above boiling, boiling at 12.5%
// (research/validation.md). Nothing is fitted; the comparison is reported, not marked. Why this
// kettle boils later is tests/validation/boiling_onset_test.js's.
//
// Reference for a bubble's size as it leaves (step 8c2): Fritz's correlation, D = 0.0208 θ
// √(γ/(g Δρ)), θ in degrees (research/validation.md), meant for a wall little hotter than boiling.
// Reported, not marked. Its surface tension γ is measured here on a droplet at rest, as
// static_droplet_test.js does, at temperatures up to those round a bubble.
//
// Takes about four and a half minutes on the RTX 4090: the wide box is 2.6 million cells.

import { GLASS_LAYERS } from "../../src/commands/column.js";
import { openGpu } from "../../src/commands/gpu.js";
import {
  HEATER,
  HEATER_ANGLE,
  KETTLE_BOX,
  KETTLE_GRAVITY,
  LID_FILM,
  POOL_DEPTH,
  START_SUPERHEAT,
} from "../../src/commands/kettle.js";
import { omegaFor } from "../../src/physics/cascaded.js";
import { Q, W } from "../../src/physics/d3q19.js";
import { coexistence } from "../../src/physics/maxwell.js";
import { criticalPoint, PAPERS_FLUID, pressure } from "../../src/physics/peng_robinson.js";
import { SIGMA } from "../../src/physics/pseudopotential.js";
import { createCollideStream } from "../../src/sim/collide_stream.js";
import { readFloats } from "../../src/sim/readback.js";
import { BUBBLE_CELLS, bubblesOf, count, crossSections, follow, LOOK } from "./kettle_run.js";
import { failIfMoved, table, writePicture, writeReport } from "./report.js";

/** Superheats tried for the onset, as shares of Tc, and how long each is given. */
const ONSET_SUPERHEATS = [0.08, 0.10, 0.12, 0.14];
const ONSET_STEPS = 80000;
/** The kettle's own run. */
const KETTLE_STEPS = 240000;
/** The column the app's droplets cling in: the shallow pool's box. */
const SHALLOW = { loop: null, box: { nx: 64, ny: 64, nz: 112 }, poolDepth: 48 };
const WIDE_BOX = { nx: 128, ny: 128, nz: KETTLE_BOX.nz };

/** Pass marks, proposed (step 8a). */
const MASS_MARK = 1e-3;
const EVEN_MARK = 0.05;

/** @typedef {import("./kettle_run.js").Run} Run */

/** The first look with vapor on the block, or null. @param {Run} run */
const firstVapor = (run) => run.looks.find((l) => l.m.dry > 0)?.step ?? null;
/** @param {Run} run */
const last = (run) => run.looks[run.looks.length - 1];
/** @param {number} x @param {number} [digits] @returns {string} */
const percent = (x, digits = 1) => `${(100 * x).toFixed(digits)}%`;

/** Temperatures the surface tension is measured at, as shares of Tc. */
const TENSION_AT = [0.86, 0.90, 0.93];
/** How far outside the mid-density radius the tension acts, in cells: static_droplet_test.js's. */
const TENSION_OFFSET = 2;
const DROPLET = { box: 96, radius: 28, steps: 16000, width: 5 };

/**
 * The surface tension at a temperature, from the pressure jump into one droplet at rest:
 * γ = Δp (R + 2) / 2.
 * @param {GPUDevice} device @param {number} t T/Tc @returns {Promise<number>}
 */
async function surfaceTension(device, t) {
  const { box, radius, steps, width } = DROPLET;
  const temperature = t * criticalPoint(PAPERS_FLUID).Tc, c = box / 2, cells = box ** 3;
  const { rhoL, rhoV } = coexistence(temperature, PAPERS_FLUID);
  const f = new Float32Array(cells * Q);
  for (let n = 0; n < cells; n++) {
    const x = n % box, y = Math.floor(n / box) % box, z = Math.floor(n / box ** 2);
    const outside = Math.hypot(x - c, y - c, z - c) - radius;
    const rho = 0.5 * (rhoL + rhoV) - 0.5 * (rhoL - rhoV) * Math.tanh(2 * outside / width);
    for (let i = 0; i < Q; i++) f[i * cells + n] = W[i] * rho;
  }
  const dims = { nx: box, ny: box, nz: box };
  const lattice = await createCollideStream(device, dims, "esoteric-pull", {
    omega: omegaFor(0.1),
    rates: { bulk: 0.8, third: 1.2, fourth: 1.2 },
    phase: { fluid: PAPERS_FLUID, temperature, sigma: SIGMA },
  });
  lattice.upload(f);
  for (let done = 0; done < steps; done += 500) {
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    lattice.encode(pass, 500);
    pass.end();
    device.queue.submit([encoder.finish()]);
  }
  const flow = await readFloats(device, /** @type {GPUBuffer} */ (lattice.flow));
  lattice.destroy();
  // The density from the centre out along x; the box's corner is the vapor furthest from it.
  const along = (/** @type {number} */ k) => flow[4 * (c + k + box * (c + box * c)) + 3];
  const inside = along(0), outside = flow[3], mid = 0.5 * (inside + outside);
  let k = 1;
  while (k < c - 1 && along(k) >= mid) k++;
  const settled = k - 1 + (along(k - 1) - mid) / (along(k - 1) - along(k));
  const jump = pressure(inside, temperature, PAPERS_FLUID) -
    pressure(outside, temperature, PAPERS_FLUID);
  return jump * (settled + TENSION_OFFSET) / 2;
}

/**
 * The liquid's temperature beside a bubble at the look that first saw it clear of the block, as a
 * share of Tc: the mean, in the slice through the column's middle, of the liquid 4 to 8 cells
 * outside the vapor on either side. NaN if the slice misses it.
 * @param {Run} run @param {import("./kettle_run.js").Bubble} bubble
 */
function besideBubble(run, bubble) {
  const look = /** @type {import("./kettle_run.js").Look} */ (
    run.looks.find((l) => l.step === bubble.step)
  );
  const { nx } = run.box;
  const from = GLASS_LAYERS + HEATER.height + look.m.risenHeight;
  const to = GLASS_LAYERS + run.poolDepth - 6;
  let sum = 0, cells = 0;
  for (let z = from; z < to; z++) {
    const row = look.rho.subarray(nx * z, nx * (z + 1));
    const vapor = (/** @type {number} */ x) => row[x] > 0 && row[x] < run.surfaceDensity;
    let left = 0;
    while (left < nx && !vapor(left)) left++;
    if (left === nx) continue;
    let right = nx - 1;
    while (!vapor(right)) right--;
    for (let k = 4; k <= 8; k++) {
      for (const x of [left - k, right + k]) {
        if (x < GLASS_LAYERS || x >= nx - GLASS_LAYERS || row[x] < run.surfaceDensity) continue;
        sum += look.T[x + nx * z];
        cells++;
      }
    }
  }
  return sum / cells;
}

/** Fritz's correlation, in cells. @param {number} angle degrees @param {number} t T/Tc
 * @param {number} tension */
function fritz(angle, t, tension) {
  const { rhoL, rhoV } = coexistence(t * criticalPoint(PAPERS_FLUID).Tc, PAPERS_FLUID);
  return 0.0208 * angle * Math.sqrt(tension / (KETTLE_GRAVITY * (rhoL - rhoV)));
}

Deno.test("First boil: vapor forms on the kettle's block by itself and bubbles leave it, in a sealed column whose vapor stays even and whose mass holds", async () => {
  const gpu = await openGpu();
  // All side by side, so that the GPU works while the CPU sorts one kettle's vapor; none touches
  // another's fields.
  const [onset, kettle, others] = await Promise.all([
    Promise.all(
      ONSET_SUPERHEATS.filter((s) => s !== START_SUPERHEAT).map((superheat) =>
        follow(gpu, percent(superheat, 0), { loop: null, superheat }, ONSET_STEPS)
      ),
    ),
    follow(gpu, "The kettle", { loop: null }, KETTLE_STEPS),
    Promise.all([
      follow(gpu, "Block at 110°, as the column's", { loop: null, heaterAngle: 110 }, 160000),
      follow(gpu, "Pool 48 cells deep, in the app's column", SHALLOW, 120000),
      follow(gpu, "Pool 48 cells deep, with a dry lid", { ...SHALLOW, lidFilm: 0 }, 120000),
      follow(gpu, "Pool 48 cells deep, at gravity 1×10⁻⁴", { ...SHALLOW, gravity: 1e-4 }, 60000),
      follow(
        gpu,
        "Column twice as wide (124 cells inside)",
        { loop: null, box: WIDE_BOX },
        160000,
      ),
    ]),
  ]);
  onset.push(kettle);
  onset.sort((a, b) =>
    (a.options.superheat ?? START_SUPERHEAT) - (b.options.superheat ?? START_SUPERHEAT)
  );
  /** @type {Array<[number, number]>} T/Tc and the surface tension there */
  const tensions = [];
  for (const t of TENSION_AT) tensions.push([t, await surfaceTension(gpu.device, t)]);
  gpu.device.destroy();

  /** The surface tension between those measured: a power of (1 − T/Tc) through the two nearest, as
   * surface tension falls towards the critical point. @param {number} t */
  const tensionAt = (t) => {
    const k = t < tensions[1][0] ? 0 : 1;
    const [t0, g0] = tensions[k], [t1, g1] = tensions[k + 1];
    return g0 * (g1 / g0) ** (Math.log((1 - t) / (1 - t0)) / Math.log((1 - t1) / (1 - t0)));
  };
  /** A run's bubbles against Fritz's. @param {Run} r @param {number} angle */
  const againstFritz = (r, angle) =>
    bubblesOf(r).map((b) => {
      const t = besideBubble(r, b);
      const cool = fritz(angle, TENSION_AT[0], tensions[0][1]);
      const seen = !Number.isNaN(t);
      const warm = seen ? fritz(angle, t, tensionAt(t)) : NaN;
      return [
        `${angle}°`,
        count(b.step),
        b.diameter.toFixed(1),
        seen ? `${t.toFixed(3)} Tc` : "not in the slice",
        `${cool.toFixed(1)} (${(b.diameter / cool).toFixed(2)} ×)`,
        seen ? `${warm.toFixed(1)} (${(b.diameter / warm).toFixed(2)} ×)` : "",
      ];
    });

  const bubbles = bubblesOf(kettle);
  const first = bubbles[0];
  const blockTop = GLASS_LAYERS + HEATER.height;
  /** The pool over the block, as measureKettle counts it. @param {Run} r */
  const poolOver = (r) => GLASS_LAYERS + r.poolDepth - 6 - blockTop;
  const massOff = Math.max(...kettle.looks.map((l) => Math.abs(l.m.mass - 1)));
  /** How uneven a run's vapor was at worst: the densest layer of vapor over the thinnest, less
   * one. NaN, which fails its mark, if no look had vapor clear of liquid and walls to measure. */
  const uneven = (/** @type {Run} */ r) => {
    const measured = r.looks.filter((l) => l.m.vaporLow > 0);
    return measured.length === 0
      ? NaN
      : Math.max(...measured.map((l) => l.m.vaporHigh / l.m.vaporLow - 1));
  };
  const unevenKettle = uneven(kettle);
  const failedRuns = [...onset, ...others].filter((r) => last(r).m.failed).map((r) => r.name);

  const marks = [
    {
      name: `Vapor forms on the block by itself at ${
        percent(START_SUPERHEAT, 0)
      } of Tc above boiling`,
      found: firstVapor(kettle) === null
        ? "none"
        : `by step ${count(/** @type {number} */ (firstVapor(kettle)))}`,
      mark: "it does",
      ok: firstVapor(kettle) !== null,
    },
    {
      name: "A bubble leaves the block",
      found: first
        ? `${bubbles.length} in ${count(KETTLE_STEPS)} steps, the first at step ${
          count(first.step)
        }, ${first.diameter.toFixed(0)} cells across`
        : "none",
      mark: "at least one",
      ok: bubbles.length > 0,
    },
    {
      name: "The kettle's mass, at its furthest from the start",
      found: massOff.toExponential(1),
      mark: `within ${MASS_MARK.toExponential(0)}`,
      ok: massOff <= MASS_MARK,
    },
    {
      name: "The vapor over the pool: its densest layer against its thinnest, at worst",
      found: Number.isNaN(unevenKettle) ? "not measured" : percent(unevenKettle),
      mark: `within ${percent(EVEN_MARK, 0)}`,
      ok: unevenKettle <= EVEN_MARK,
    },
    {
      name: "Runs that ended in numbers that are not numbers",
      found: failedRuns.length === 0 ? "none" : failedRuns.join(", "),
      mark: "none",
      ok: failedRuns.length === 0,
    },
  ];
  /** @type {import("./approved.js").Numbers} */
  const numbers = {
    "Vapor forms on the block": { exact: firstVapor(kettle) !== null },
    "A bubble leaves the block": { exact: bubbles.length > 0 },
    "The kettle's mass off its start": { error: massOff, mark: MASS_MARK, rounding: true },
    "The vapor's unevenness": { error: unevenKettle, mark: EVEN_MARK },
  };

  /** What a run did, in a table's row. @param {Run} r */
  const row = (r) => {
    const b = bubblesOf(r);
    const v = firstVapor(r);
    const end = last(r);
    return [
      r.name,
      count(end.step),
      v === null ? "none" : count(v),
      String(Math.max(...r.looks.map((l) => l.m.dry))),
      b.length === 0
        ? "none"
        : `${b.length}: ${
          b.map((x) => `step ${count(x.step)} (${x.diameter.toFixed(0)} cells)`).join(", ")
        }`,
      Math.max(...r.looks.map((l) => l.m.fastest)).toFixed(3),
      `${r.looks[0].m.vaporHigh.toFixed(3)} → ${end.m.vaporHigh.toFixed(3)}`,
      end.m.failed ? "failed" : "",
    ];
  };
  const head = [
    "Run",
    "Steps",
    "Vapor first on the block (step)",
    "Most of the block's top dry (of 784 cells)",
    "Bubbles that left the block",
    "Fastest flow (cells a step)",
    "Vapor's density over the pool, first look → last",
    "",
  ];

  const md = `# First boil: does the kettle boil by itself?

Step 8a's measurement: a sealed glass column with a pool of liquid over a metal block held hotter
than boiling, a lid held at the boiling temperature (0.86 Tc) and glass that insulates, under
gravity. The fluid feels its temperature ([heated fluid](../features/heated-fluid.md)) and
nothing places a bubble. The column is straight, with a level lid; the app's kettle, with a sloped
roof and a side pocket, is in the [full-loop report](full-loop.md). Written by \`tests/validation/first_boil_test.js\`
(\`scripts/test.sh validation\`), through the commands of the app's Kettle scene
(\`src/commands/kettle.js\`); values in lattice units, temperatures as shares of the critical
temperature Tc.

The kettle is ${KETTLE_BOX.nx - 2 * GLASS_LAYERS} cells across inside and ${
    KETTLE_BOX.nz - 2 * GLASS_LAYERS
  } tall, with a pool ${POOL_DEPTH} cells deep over a block ${HEATER.width} cells across and ${HEATER.height} tall
that liquid meets at ${HEATER_ANGLE}°. The lid starts wet, with ${LID_FILM} cells of liquid. Gravity is
${
    KETTLE_GRAVITY.toExponential(0)
  }, as buoyancy measured from the density of vapor at the lid's temperature
([walls and gravity](../features/walls-and-gravity.md)). Viscosity 0.1; conduction is Li et al.
2015's (c_v = 6, a conductivity of 0.028 times the density). A run is looked at every ${
    count(LOOK)
  } steps, so "first" below means the first look that saw it. Vapor in the pool counts as a
bubble that has left the block when ${BUBBLE_CELLS} cells or more of it touch neither the block nor vapor
that does.

## Summary

The pass marks are proposed (step 8a), for the engineer reviewing the physics to approve.

${
    table(
      ["Test", "Found", "Pass mark (proposed)", "Result"],
      marks.map((m) => [m.name, m.found, m.mark, m.ok ? "pass" : "**fail**"]),
    )
  }

## How hot the block must be

Each run starts with the pool at the boiling temperature and the block at its superheat, and is
given ${count(ONSET_STEPS)} steps (the kettle's own, at ${percent(START_SUPERHEAT, 0)}, ${
    count(KETTLE_STEPS)
  }).

${
    table(
      [
        "Block above boiling",
        "Vapor first on the block (step)",
        "Hottest fluid by then or at the end",
      ],
      onset.map((r) => {
        const v = firstVapor(r);
        const at = r.looks.find((l) => l.step === (v ?? last(r).step)) ?? last(r);
        return [
          percent(r.options.superheat ?? START_SUPERHEAT, 0) + " of Tc",
          v === null ? `none in ${count(last(r).step)} steps` : count(v),
          `${at.m.hottest.toFixed(3)} Tc`,
        ];
      }),
    )
  }

Li et al. 2015's kettle, in 2D, shows no boiling at a wall 9.1% of Tc above
boiling and boiling at 12.5% (\`research/validation.md\`).

## The kettle's run

${
    bubbles.length === 0 ? "No bubble left the block." : table(
      [
        "Bubble",
        "First seen clear of the block (step)",
        "Across then (cells)",
        "Followed for (steps)",
        "Its underside last seen over the block's top (cells)",
      ],
      bubbles.map((
        b,
        k,
      ) => [k + 1, count(b.step), b.diameter.toFixed(0), count(b.lasted), b.height]),
    )
  }

Bubbles are counted in the ${
    poolOver(kettle)
  } cells over the block's top, up to 6 cells under the pool's surface. A bubble no longer
seen has condensed in the pool or reached its surface; which is not told apart here.

![Vapor on the block and clear of it](first-boil-vapor.svg)

![The kettle's first bubble, through the middle of the column](first-boil-kettle.svg)

Vapor is white, liquid coloured from blue at the boiling temperature to orange at the critical
one, the block and the lid dark, the glass grey.

## A bubble's size against Fritz's correlation

D = 0.0208 θ √(γ/(g Δρ)): the size at which buoyancy pulls a bubble off a wall that liquid meets at θ
degrees. It is meant for a wall little hotter than boiling, which this block is not, so it is a
comparison, not a pass mark.

${
    table(
      ["Temperature", "Surface tension γ"],
      tensions.map(([t, g]) => [`${t.toFixed(2)} Tc`, g.toFixed(4)]),
    )
  }

Each γ is from the pressure jump into one droplet at rest, as in the
[static droplet report](static-droplet.md), which has 0.0683 at 0.86 Tc.

${
    table(
      [
        "Block's angle",
        "Bubble first seen clear (step)",
        "Across (cells)",
        "Liquid beside it",
        "Fritz at 0.86 Tc (found over it)",
        "Fritz at the liquid's temperature (found over it)",
      ],
      [...againstFritz(kettle, HEATER_ANGLE), ...againstFritz(others[0], 110)],
    )
  }

Looks are ${
    count(LOOK)
  } steps apart, so a bubble has been clear for up to that long, and has begun to
shrink, when it is first measured. At 110° the correlation's bubble would be wider than the block's
${HEATER.width} cells: a guess at why those found are smaller is that the block's edge sets their size.

## What the settings change

Each run is the kettle with the settings its name gives changed, at ${
    percent(START_SUPERHEAT, 0)
  } of Tc above boiling.

${table(head, [row(kettle), ...others.map(row)])}

![The block at 110°](first-boil-110.svg)

![The pool 48 cells deep](first-boil-shallow.svg)

![The column twice as wide](first-boil-wide.svg)

## Not covered here

- Condensate running off the roof and its way back to the pool: the
  [full-loop report](full-loop.md). Here the film on the lid only thickens.
- The heat the block gives against the heat the roof takes: the
  [heat-and-mass report](heat-and-mass.md), on the app's kettle.
- Why boiling starts later than in Li et al. 2015's kettle: the
  [boiling-onset report](boiling-onset.md).
- Whether a bubble's size goes as 1/√g, as Fritz's does: at gravity 1×10⁻⁴ none left the block.
- A block held at a power, not a temperature; glass that conducts heat.
- Superheats between those tried, and above ${
    percent(START_SUPERHEAT, 0)
  }, where the block would be hotter than
  the critical temperature.
- Runs long enough for the pool to warm through: a bubble here rises into liquid still near the
  temperature it started at.
- Whether a bubble no longer seen condensed or reached the surface.
`;

  /** The looks round a step, every `every` steps. @param {number} step @param {number} every */
  const round = (step, every, n = 6) => Array.from({ length: n }, (_, k) => step + (k - 2) * every);
  const firstOf = (/** @type {Run} */ r, /** @type {number} */ fallback) =>
    bubblesOf(r)[0]?.step ?? fallback;
  await writePicture(
    "first-boil-kettle",
    crossSections(kettle, round(firstOf(kettle, 100000), 4000), 2),
  );
  await writePicture("first-boil-110", crossSections(others[0], [40000, 80000, 120000, 160000], 2));
  await writePicture(
    "first-boil-shallow",
    crossSections(others[1], round(firstOf(others[1], 56000), 2000), 2),
  );
  await writePicture(
    "first-boil-wide",
    crossSections(others[4], [40000, 80000, 120000, 160000], 1.5),
  );
  const moved = await writeReport("first-boil", md, {
    "first-boil-vapor": {
      title: "The kettle: vapor in the pool",
      xLabel: "steps",
      yLabel: "cells of vapor",
      series: [
        {
          name: "touching the block",
          style: "line",
          points: kettle.looks.map((l) => [l.step, l.m.attached]),
        },
        {
          name: "clear of the block",
          style: "line",
          points: kettle.looks.map((l) => [l.step, l.m.risen]),
        },
      ],
    },
  }, numbers);

  const failed = marks.filter((m) => !m.ok).map((m) => `${m.name}: ${m.found}`);
  if (failed.length > 0) throw new Error(`outside the pass marks: ${failed.join("; ")}`);
  failIfMoved(moved);
});
