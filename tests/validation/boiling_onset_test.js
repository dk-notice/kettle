// How hot the kettle's block must be before liquid on it boils, and why that differs from Li et al.
// 2015's kettle (step 8c2). Each setup is step 8a's straight column (src/commands/kettle.js) with
// settings changed one at a time, then all together to come near the paper's. Nothing places a
// bubble. Writes docs/validation/boiling-onset.md for the engineer reviewing the physics.
//
// References: Li et al. 2015 (Int. J. Heat Mass Transfer 85, 787), Sec. 3.1-3.2 and Fig. 7, in 2D:
// no boiling at a wall 9.1% of Tc above boiling, boiling at 12.5% (research/validation.md). Their
// buoyancy is (rho - rho_mean) g (Eq. 9), and their starting disturbances are Zhang & Chen 2003's
// (Phys. Rev. E 67, 066711): the density off by 1% at random, and small temperature disturbances
// at the hot wall, whose size neither paper gives. Fei et al. 2020 (Phys. Fluids 32, 103312) do: at
// the start, the first layer of fluid is off by 0.07 of the boiling temperature (a standard
// deviation).
//
// The pass marks are theirs: the setup near the paper's stays quiet at 9.1% and boils at 12.5%.
//
// Each run ends at its first vapor; one that stays quiet runs the whole 80,000 steps.

import { GLASS_LAYERS } from "../../src/commands/column.js";
import { openGpu } from "../../src/commands/gpu.js";
import {
  endKettle,
  HEATER,
  HEATER_ANGLE,
  KETTLE_BOX,
  KETTLE_GRAVITY,
  measureKettle,
  POOL_DEPTH,
  startKettle,
  stepKettle,
} from "../../src/commands/kettle.js";
import { coexistence, spinodals } from "../../src/physics/maxwell.js";
import { criticalPoint, PAPERS_FLUID, pressure } from "../../src/physics/peng_robinson.js";
import { count, LOOK } from "./kettle_run.js";
import { failIfMoved, table, writeReport } from "./report.js";

const Tc = criticalPoint(PAPERS_FLUID).Tc;
const BOILING = 0.86;
const STEPS = 80000;
const CHUNK = 500;
const COLUMN_INSIDE = KETTLE_BOX.nx - 2 * GLASS_LAYERS;
const BLOCK_TOP = GLASS_LAYERS + HEATER.height;
/** Li et al. 2015's superheats, as shares of Tc: no boiling, and nucleate boiling. */
const PAPER_QUIET = 0.091, PAPER_BOILS = 0.125;

/** 1% is Zhang & Chen 2003's; a tenth of the superheat at the block is this suite's choice. */
const FLUCTUATION = { density: 0.01, wall: 0.1 };
/** Five times as much at the block: a standard deviation of about 3.5% of Tc at 12%. Fei et al.
 * 2020's is 6%, but only at the start, where these last. */
const LARGE_FLUCTUATION = { density: 0.01, wall: 0.5 };
/** The contact angle at which Li et al. 2015 already see boiling at 9.1% of Tc (their Sec. 3.3). */
const LESS_WETTED = 55.5;

/** @typedef {Parameters<typeof startKettle>[1] & {}} Options */
/** @type {Array<{ name: string, options: Options, superheats: number[] }>} */
const SETUPS = [
  { name: "The kettle", options: {}, superheats: [0.12, 0.13, 0.14] },
  {
    name: "Small disturbances at the start",
    options: { fluctuation: FLUCTUATION },
    superheats: [0.12, 0.13],
  },
  {
    name: "Large disturbances",
    options: { fluctuation: LARGE_FLUCTUATION },
    superheats: [0.12, 0.13],
  },
  {
    name: `The block at ${LESS_WETTED}°`,
    options: { heaterAngle: LESS_WETTED },
    superheats: [0.12, 0.13],
  },
  {
    name: "The whole floor heated",
    options: { heaterWidth: COLUMN_INSIDE },
    superheats: [0.12, 0.13, 0.14],
  },
  {
    name: "Buoyancy from the mean density",
    options: { buoyancyFromMean: true },
    superheats: [0.10, 0.11, 0.12],
  },
  {
    name: "Near the paper's: small disturbances, whole floor, mean density, its vapor viscosity",
    options: {
      fluctuation: FLUCTUATION,
      heaterWidth: COLUMN_INSIDE,
      buoyancyFromMean: true,
      vaporViscosity: 0.5 / 3,
    },
    superheats: [PAPER_QUIET, 0.10, 0.11, PAPER_BOILS],
  },
];

/**
 * @typedef {object} Run
 * @property {number} superheat
 * @property {number | null} first the first look with vapor on the block
 * @property {number} steps how long it ran
 * @property {number} hottest the hottest fluid at the last look, as a share of Tc
 * @property {number} thinnest the lowest density in the layer on the block at the last look
 * @property {number} pressure the pressure on the block at the last look, over the boiling pressure
 * @property {boolean} failed
 */

/** The pressure the fluid boils at at 0.86 Tc, which the column starts at. */
const P_BOILING = coexistence(BOILING * Tc, PAPERS_FLUID).pSat;

/**
 * The pressure on the block: the vapor's over the pool, and the weight of the column of fluid
 * between, which buoyancy makes (rho - reference) g a cell.
 * @param {import("../../src/commands/kettle.js").KettleScene} scene
 * @param {Float32Array} rho @param {Float32Array} T
 */
function pressureOnBlock(scene, rho, T) {
  const { nx, ny } = scene.fluid.dims;
  const at = (/** @type {number} */ z) => nx / 2 + nx * (ny / 2 + ny * z);
  // Vapor some 18 cells over the pool's surface at the start.
  const top = GLASS_LAYERS + POOL_DEPTH + 18;
  let p = pressure(rho[at(top)], T[at(top)], PAPERS_FLUID);
  for (let z = BLOCK_TOP; z < top; z++) p += scene.gravity * (rho[at(z)] - scene.lattice.rhoMean);
  return p;
}

/**
 * @param {import("../../src/commands/gpu.js").Gpu} gpu @param {Options} options
 * @param {number} superheat @returns {Promise<Run>}
 */
async function untilVapor(gpu, options, superheat) {
  const scene = await startKettle(gpu, { loop: null, ...options, superheat });
  const layer = scene.fluid.dims.nx * scene.fluid.dims.ny;
  /** @type {Run} */
  let run = {
    superheat,
    first: null,
    steps: 0,
    hottest: 0,
    thinnest: 0,
    pressure: 0,
    failed: false,
  };
  for (let step = LOOK; step <= STEPS; step += LOOK) {
    for (let done = 0; done < LOOK; done += CHUNK) stepKettle(scene, CHUNK);
    const m = await measureKettle(scene);
    let thinnest = Infinity;
    for (let n = BLOCK_TOP * layer; n < (BLOCK_TOP + 1) * layer; n++) {
      // Over the block only: its cells are the fluid's neighbours below.
      if (scene.kinds[n - layer] && !scene.kinds[n]) thinnest = Math.min(thinnest, m.rho[n]);
    }
    run = {
      superheat,
      first: m.dry > 0 ? step : null,
      steps: step,
      hottest: m.hottest,
      thinnest,
      pressure: pressureOnBlock(scene, m.rho, m.T) / P_BOILING,
      failed: m.failed,
    };
    if (run.first !== null || m.failed) break;
  }
  endKettle(scene);
  return run;
}

/**
 * The temperatures, as shares of Tc, at which a fluid boils under a pressure, and past which the
 * equation of state has no liquid at that pressure (where its spinodal pressure reaches it).
 * @param {number} p @param {import("../../src/physics/peng_robinson.js").Fluid} fluid
 */
function boilingAndLimit(p, fluid) {
  const critical = criticalPoint(fluid).Tc;
  /** Bisect for where a pressure that rises with temperature reaches p.
   * @param {(T: number) => number} rising */
  const reaches = (rising) => {
    let low = 0.8, high = 0.9995;
    for (let k = 0; k < 40; k++) {
      const mid = 0.5 * (low + high);
      if (rising(mid * critical) < p) low = mid;
      else high = mid;
    }
    return 0.5 * (low + high);
  };
  return {
    boils: reaches((T) => coexistence(T, fluid).pSat),
    limit: reaches((T) => pressure(spinodals(T, fluid).liquid, T, fluid)),
  };
}

/** Li et al. 2015's kettle at its start: 90 cells of liquid in a box 150 tall, a = 3/49. */
function paperAtStart() {
  const fluid = { ...PAPERS_FLUID, a: 3 / 49 };
  const { rhoL, rhoV, pSat } = coexistence(BOILING * criticalPoint(fluid).Tc, fluid);
  const mean = (90 * rhoL + 60 * rhoV) / 150;
  const p = pSat + 3e-5 * 90 * (rhoL - mean);
  return { over: p / pSat, ...boilingAndLimit(p, fluid) };
}

/** @param {number} x @param {number} [digits] @returns {string} */
const percent = (x, digits = 1) => `${(100 * x).toFixed(digits)}%`;

Deno.test("Boiling's onset: set up near Li et al. 2015's, the kettle stays quiet at 9.1% of Tc above boiling and boils at 12.5%", async () => {
  const gpu = await openGpu();
  // The setups side by side, so that the GPU works while the CPU sorts one's vapor; a setup's own
  // superheats one after another. No run touches another's fields.
  const found = await Promise.all(SETUPS.map(async ({ name, options, superheats }) => {
    /** @type {Run[]} */
    const runs = [];
    for (const superheat of superheats) runs.push(await untilVapor(gpu, options, superheat));
    return { name, runs };
  }));
  gpu.device.destroy();

  const near = found[found.length - 1].runs;
  const quiet = /** @type {Run} */ (near.find((r) => r.superheat === PAPER_QUIET));
  const boils = /** @type {Run} */ (near.find((r) => r.superheat === PAPER_BOILS));
  const failedRuns = found.flatMap(({ name, runs }) =>
    runs.filter((r) => r.failed).map((r) => `${name}, ${percent(r.superheat)}`)
  );
  const when = (/** @type {Run} */ r) =>
    r.first === null ? `none in ${count(r.steps)} steps` : `by step ${count(r.first)}`;
  const marks = [
    {
      name: "Near the paper's setup, 9.1% of Tc above boiling: vapor on the block",
      found: when(quiet),
      mark: "none",
      ok: quiet.first === null && !quiet.failed,
    },
    {
      name: "The same at 12.5%",
      found: when(boils),
      mark: "some",
      ok: boils.first !== null && !boils.failed,
    },
    {
      name: "Runs that ended in numbers that are not numbers",
      found: failedRuns.length === 0 ? "none" : failedRuns.join("; "),
      mark: "none",
      ok: failedRuns.length === 0,
    },
  ];
  /** @type {import("./approved.js").Numbers} */
  const numbers = {
    "Quiet at 9.1% near the paper's setup": { exact: marks[0].ok },
    "Boils at 12.5% near the paper's setup": { exact: marks[1].ok },
  };

  /** The superheats a setup's onset lies between. @param {Run[]} runs */
  const between = (runs) => {
    const lowest = runs.find((r) => r.first !== null);
    const highest = runs.filter((r) => r.first === null).at(-1);
    if (!lowest) return `above ${percent(runs[runs.length - 1].superheat)}`;
    if (!highest) return `below ${percent(lowest.superheat)}`;
    return `${percent(highest.superheat)} to ${percent(lowest.superheat)}`;
  };
  // The pressure at which each setup first boiled, and what the equation of state says there.
  const theory = found.map(({ name, runs }) => {
    const r = runs.find((x) => x.first !== null) ?? runs[runs.length - 1];
    const { boils: boilsAt, limit } = boilingAndLimit(r.pressure * P_BOILING, PAPERS_FLUID);
    return { name, r, boilsAt, limit };
  });
  const paper = paperAtStart();

  const md = `# When boiling starts, and why later than in the papers

Step 8c2's measurement. Step 8a's kettle boils with its block 14% of the critical temperature Tc
above boiling and not at 12% ([first-boil report](first-boil.md)); Li et al. 2015's, in 2D, boils at
12.5% and not at 9.1%. This report changes the kettle's settings towards the paper's, one at a
time, then all together. Written by \`tests/validation/boiling_onset_test.js\`
(\`scripts/test.sh validation\`), through the commands of the app's Kettle scene
(\`src/commands/kettle.js\`); values in lattice units, temperatures as shares of Tc.

Every run is step 8a's straight column: ${COLUMN_INSIDE} cells across inside, a pool ${POOL_DEPTH}
cells deep over a block ${HEATER.width} cells across and ${HEATER.height} tall, gravity
${
    KETTLE_GRAVITY.toExponential(0)
  }, the pool starting at the boiling temperature (${BOILING} Tc). A run is looked at every ${
    count(LOOK)
  } steps and ends
when vapor (fluid under half way between the vapor's and the liquid's density at ${BOILING} Tc) is
first seen on the block, or after ${count(STEPS)} steps.

## Summary

The pass marks are proposed (step 8c2), for the engineer reviewing the physics to approve.

${
    table(
      ["Test", "Found", "Pass mark (proposed)", "Result"],
      marks.map((m) => [m.name, m.found, m.mark, m.ok ? "pass" : "**fail**"]),
    )
  }

## What moves the onset

${
    table(
      ["Setup", "Boiling starts between (of Tc above boiling)"],
      found.map(({ name, runs }) => [name, between(runs)]),
    )
  }

- **Small disturbances:** the density off by up to ${
    percent(FLUCTUATION.density, 0)
  } at random at the
  start, as Zhang & Chen 2003, whom the paper follows, and each of the block's cells off by up to
  ${
    percent(FLUCTUATION.wall, 0)
  } of its superheat for the whole run. Neither paper gives a size for its own at the wall.
- **Large disturbances:** up to ${
    percent(LARGE_FLUCTUATION.wall, 0)
  } of the superheat at the block. Fei et al. 2020 disturb the first layer of
  fluid by 7% of the boiling temperature (a standard deviation), at the start only.
- **The block at ${LESS_WETTED}°**, in place of ${HEATER_ANGLE}°: Li et al. 2015 see boiling at 9.1% of Tc at this angle,
  and none at about 44.5°.
- **The whole floor heated:** the block as wide as the column.
- **Buoyancy from the mean density:** (ρ − ρ̄)g with ρ̄ the mean over all the fluid, as in the paper,
  in place of the density of vapor at the lid. The liquid then weighs less, so less pressure
  rests on the block.
- **The paper's vapor viscosity:** 0.5/3, with 0.1 in the liquid.

## Why: the pressure on the block

Liquid under pressure boils hotter. A boiling temperature of ${BOILING} Tc is the lid's; on the block the
pool's weight is added. From the pressure on the block (the vapor's over the pool, and the weight of the
fluid between, down the middle of the column) as each setup first boiled (or at its
last look), the equation of state gives the temperature the fluid boils at there, and the one past
which it has no liquid at all:

${
    table(
      [
        "Setup",
        "Pressure on the block, over the lid's boiling pressure",
        "Boils there at",
        "No liquid past",
        "Hottest fluid at first vapor",
        "Over the limit by",
      ],
      theory.map(({ name, r, boilsAt, limit }) => [
        name,
        `${r.pressure.toFixed(2)} ×`,
        `${boilsAt.toFixed(3)} Tc`,
        `${limit.toFixed(3)} Tc`,
        r.first === null ? "no vapor" : `${r.hottest.toFixed(3)} Tc`,
        r.first === null ? "" : percent(r.hottest - limit) + " of Tc",
      ]),
    )
  }

Li et al. 2015's kettle, worked out the same way at its start (not simulated; its fluid has a = 3/49):
${paper.over.toFixed(2)} × the boiling pressure on the floor, boiling there at ${
    paper.boils.toFixed(3)
  } Tc, no liquid past ${paper.limit.toFixed(3)} Tc.

Past that limit liquid can only turn to vapor, but a thin layer against a wall that liquid wets holds on
a little longer: compare the last column from setup to setup. Where it barely moves while the onset does,
the pressure is what moved the onset.

## Every run

${
    table(
      [
        "Setup",
        "Block above boiling",
        "Vapor first on the block",
        "Thinnest fluid on the block at the end",
        "Hottest fluid",
      ],
      found.flatMap(({ name, runs }) =>
        runs.map((r) => [
          name,
          percent(r.superheat),
          when(r),
          r.thinnest.toFixed(2),
          `${r.hottest.toFixed(3)} Tc`,
        ])
      ),
    )
  }

## Not covered here

- A run that stays quiet for ${
    count(STEPS)
  } steps might boil later: near the onset the fluid on the block
  goes on thinning slowly.
- The paper's 2D box, 600 cells wide with sides that wrap round, and its fluid (a = 3/49).
- What happens after the first vapor: the [first-boil report](first-boil.md), which also has a
  bubble's size as it leaves the block.
- Other contact angles: the block is at 40° but for one setup, the paper's floor at about 44.5°.
`;

  const moved = await writeReport("boiling-onset", md, {}, numbers);
  const failed = marks.filter((m) => !m.ok).map((m) => `${m.name}: ${m.found}`);
  if (failed.length > 0) throw new Error(`outside the pass marks: ${failed.join("; ")}`);
  failIfMoved(moved);
});
