// The kettle's first boil (step 8a): the sealed column with a pool over a block held hotter than
// boiling and a lid held at the boiling temperature, under gravity, run through the scene's own
// commands (src/commands/kettle.js). Nothing places a bubble. The questions: does vapor form on
// the block by itself, and at what superheat; does a bubble leave the block; does the vapor over
// the pool stay even, with buoyancy measured from one fixed density; and what do the pool's
// depth, the column's width, the block's contact angle, a dry lid and stronger gravity change?
// Writes docs/validation/first-boil.md for the engineer reviewing the physics.
//
// Reference for the onset: Li et al. 2015 (Int. J. Heat Mass Transfer 85, 787; their Fig. 9),
// in 2D: no boiling at a wall 9.1% of Tc above boiling, boiling at 12.5%
// (research/validation.md). Nothing is fitted; the comparison is reported, not marked.
//
// Takes about four and a half minutes on the RTX 4090: the wide box is 2.6 million cells.

import { GLASS_LAYERS } from "../../src/commands/column.js";
import { openGpu } from "../../src/commands/gpu.js";
import {
  endKettle,
  HEATER,
  HEATER_ANGLE,
  KETTLE_BOX,
  KETTLE_GRAVITY,
  LID_FILM,
  measureKettle,
  POOL_DEPTH,
  START_SUPERHEAT,
  startKettle,
  stepKettle,
} from "../../src/commands/kettle.js";
import { failIfMoved, table, writePicture, writeReport } from "./report.js";

/** Steps between two looks at a run, and per GPU submission. */
const LOOK = 2000;
const CHUNK = 500;
/** Superheats tried for the onset, as shares of Tc, and how long each is given. */
const ONSET_SUPERHEATS = [0.08, 0.10, 0.12, 0.14];
const ONSET_STEPS = 80000;
/** The kettle's own run. */
const KETTLE_STEPS = 240000;
/** Vapor in the pool that does not touch the block counts as a bubble from this many cells. */
const BUBBLE_CELLS = 100;
/** The column the app's droplets cling in: the shallow pool's box. */
const SHALLOW = { box: { nx: 64, ny: 64, nz: 112 }, poolDepth: 48 };
const WIDE_BOX = { nx: 128, ny: 128, nz: KETTLE_BOX.nz };

/** Pass marks, proposed (step 8a). */
const MASS_MARK = 1e-3;
const EVEN_MARK = 0.05;

/**
 * @typedef {object} Look one look at a run
 * @property {number} step
 * @property {Omit<import("../../src/commands/kettle.js").KettleMeasure, "rho" | "T">} m
 * @property {Float32Array} rho the density across the box's middle, x + nx z
 * @property {Float32Array} T the temperature there, as a share of Tc
 */

/**
 * @typedef {object} Run
 * @property {string} name
 * @property {Parameters<typeof startKettle>[1] & {}} options
 * @property {import("../../src/sim/collide_stream.js").Dims} box
 * @property {number} poolDepth
 * @property {Look[]} looks
 * @property {Uint8Array} solid the slice's cells that are block or lid, 1 (HELD), or glass, 2
 * @property {number} surfaceDensity below this a cell is vapor
 */

/**
 * Run a kettle and look at it every LOOK steps.
 * @param {import("../../src/commands/gpu.js").Gpu} gpu @param {string} name
 * @param {Parameters<typeof startKettle>[1] & {}} options @param {number} steps
 * @returns {Promise<Run>}
 */
async function follow(gpu, name, options, steps) {
  const scene = await startKettle(gpu, options);
  const box = scene.fluid.dims;
  const { nx, ny, nz } = box;
  const y = ny / 2;
  const solid = new Uint8Array(nx * nz);
  for (let z = 0; z < nz; z++) {
    for (let x = 0; x < nx; x++) solid[x + nx * z] = scene.kinds[x + nx * (y + ny * z)];
  }
  /** @type {Look[]} */
  const looks = [];
  for (let step = LOOK; step <= steps; step += LOOK) {
    for (let done = 0; done < LOOK; done += CHUNK) stepKettle(scene, CHUNK);
    const { rho, T, ...m } = await measureKettle(scene);
    const slice = new Float32Array(nx * nz), warm = new Float32Array(nx * nz);
    for (let z = 0; z < nz; z++) {
      for (let x = 0; x < nx; x++) {
        slice[x + nx * z] = rho[x + nx * (y + ny * z)];
        warm[x + nx * z] = T[x + nx * (y + ny * z)] / scene.Tc;
      }
    }
    looks.push({ step, m, rho: slice, T: warm });
    if (m.failed) break;
  }
  const run = {
    name,
    options,
    box,
    poolDepth: scene.poolDepth,
    looks,
    solid,
    surfaceDensity: scene.surfaceDensity,
  };
  endKettle(scene);
  return run;
}

/**
 * @typedef {object} Bubble vapor that left the block
 * @property {number} step the first look that saw it
 * @property {number} diameter of the sphere with its volume then, in cells
 * @property {number} height how far over the block's top its underside was seen last, in cells
 * @property {number} lasted steps from the first look that saw it to the last
 */

/**
 * The bubbles that left the block in a run: each stretch of looks with vapor in the pool that
 * does not touch the block.
 * @param {Run} run @returns {Bubble[]}
 */
function bubblesOf(run) {
  /** @type {Bubble[]} */
  const out = [];
  /** @type {Bubble | null} */
  let now = null;
  for (const { step, m } of run.looks) {
    if (m.risen >= BUBBLE_CELLS) {
      if (!now) {
        now = { step, diameter: Math.cbrt(6 * m.risen / Math.PI), height: 0, lasted: 0 };
        out.push(now);
      }
      now.height = m.risenHeight;
      now.lasted = step - now.step;
    } else now = null;
  }
  return out;
}

/** The first look with vapor on the block, or null. @param {Run} run */
const firstVapor = (run) => run.looks.find((l) => l.m.dry > 0)?.step ?? null;
/** @param {Run} run */
const last = (run) => run.looks[run.looks.length - 1];
/** @param {number} n @returns {string} */
const count = (n) => n.toLocaleString("en-US");
/** @param {number} x @param {number} [digits] @returns {string} */
const percent = (x, digits = 1) => `${(100 * x).toFixed(digits)}%`;

/** Liquid's colours from the boiling temperature (0.86 Tc) to the critical one. */
const WARMTH = ["#2b6cb0", "#4f8fc4", "#86b3d1", "#e8c88a", "#e59a4a", "#d1661f"];

/**
 * Cross-sections through the middle of the box, side by side, as an SVG: vapor white, liquid
 * coloured by its temperature, the glass grey, the block and the lid dark.
 * @param {Run} run @param {number[]} steps the looks to draw @param {number} scale pixels a cell
 * @returns {string}
 */
function crossSections(run, steps, scale) {
  const { nx, nz } = run.box;
  const gap = 12, top = 20;
  const width = steps.length * (nx * scale + gap) - gap, height = nz * scale + top;
  /** @type {string[]} */
  const out = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" ` +
    `viewBox="0 0 ${width} ${height}" font-family="sans-serif" font-size="11">`,
    `<rect width="${width}" height="${height}" fill="#ffffff"/>`,
  ];
  steps.forEach((step, k) => {
    const look = run.looks.find((l) => l.step === step);
    if (!look) return;
    const x0 = k * (nx * scale + gap);
    out.push(`<text x="${x0}" y="13">step ${count(step)}</text>`);
    for (let z = 0; z < nz; z++) {
      // Runs of cells of one colour along x become one rectangle.
      let from = 0, colour = "";
      for (let x = 0; x <= nx; x++) {
        let c = "";
        if (x < nx) {
          const n = x + nx * z;
          const mid = run.surfaceDensity;
          c = run.solid[n] === 1
            ? "#3a3a3a"
            : run.solid[n]
            ? "#b9c0c4"
            : look.rho[n] < mid
            ? "#ffffff"
            : WARMTH[Math.max(0, Math.min(5, Math.floor((look.T[n] - 0.86) / 0.14 * 6)))];
        }
        if (c !== colour) {
          if (colour && colour !== "#ffffff") {
            out.push(
              `<rect x="${x0 + from * scale}" y="${top + (nz - 1 - z) * scale}" ` +
                `width="${(x - from) * scale}" height="${scale}" fill="${colour}"/>`,
            );
          }
          from = x;
          colour = c;
        }
      }
    }
  });
  out.push("</svg>");
  return out.join("\n");
}

Deno.test("First boil: vapor forms on the kettle's block by itself and bubbles leave it, in a sealed column whose vapor stays even and whose mass holds", async () => {
  const gpu = await openGpu();
  /** @type {Run[]} */
  const onset = [];
  for (const superheat of ONSET_SUPERHEATS.filter((s) => s !== START_SUPERHEAT)) {
    onset.push(await follow(gpu, percent(superheat, 0), { superheat }, ONSET_STEPS));
  }
  const kettle = await follow(gpu, "The kettle", {}, KETTLE_STEPS);
  onset.push(kettle);
  onset.sort((a, b) =>
    (a.options.superheat ?? START_SUPERHEAT) - (b.options.superheat ?? START_SUPERHEAT)
  );
  const others = [
    await follow(gpu, "Block at 110°, as the column's", { heaterAngle: 110 }, 160000),
    await follow(gpu, "Pool 48 cells deep, in the app's column", SHALLOW, 120000),
    await follow(
      gpu,
      "Pool 48 cells deep, with a dry lid",
      { ...SHALLOW, lidFilm: 0 },
      120000,
    ),
    await follow(
      gpu,
      "Pool 48 cells deep, at gravity 1×10⁻⁴",
      { ...SHALLOW, gravity: 1e-4 },
      60000,
    ),
    await follow(gpu, "Column twice as wide (124 cells inside)", { box: WIDE_BOX }, 160000),
  ];
  gpu.device.destroy();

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
nothing places a bubble. Written by \`tests/validation/first_boil_test.js\`
(\`scripts/test.sh validation\`), through the commands the app's Kettle scene runs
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

## What the settings change

Each run is the kettle with the settings its name gives changed, at ${
    percent(START_SUPERHEAT, 0)
  } of Tc above boiling.

${table(head, [row(kettle), ...others.map(row)])}

![The block at 110°](first-boil-110.svg)

![The pool 48 cells deep](first-boil-shallow.svg)

![The column twice as wide](first-boil-wide.svg)

## Not covered here

- Condensate dripping from the lid, the side pocket and the liquid's way back to the pool: step
  8b. Here the film on the lid only thickens.
- The boiling curve, the heat the block gives against the heat the lid takes, and the size of a
  bubble as it leaves against Fritz's: step 8c.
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
