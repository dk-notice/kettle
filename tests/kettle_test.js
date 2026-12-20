// The kettle scene (step 8a), through its commands, in a box small enough for the fast suite.

import { GLASS_LAYERS } from "../src/commands/column.js";
import { openGpu } from "../src/commands/gpu.js";
import {
  endKettle,
  HEATER,
  LOOP,
  measureKettle,
  resetKettle,
  setHeater,
  startKettle,
  stepKettle,
} from "../src/commands/kettle.js";

/** A small straight kettle: the block with 8 cells of pool round it and 26 over it. */
const SMALL = { loop: null, box: { nx: 48, ny: 48, nz: 64 }, poolDepth: 38 };
/** @param {number} x @param {number} y @param {number} z @returns {number} */
const at = (x, y, z) => x + SMALL.box.nx * (y + SMALL.box.ny * z);
const BLOCK_CELL = at(24, 24, GLASS_LAYERS + 2);
const LID_CELL = at(24, 24, SMALL.box.nz - 1);
/** Fluid in the layer on the block's top, and in a corner of the pool far from it. */
const ON_BLOCK = at(24, 24, GLASS_LAYERS + HEATER.height);
const FAR = at(3, 3, GLASS_LAYERS + 30);

/** @param {import("../src/commands/kettle.js").KettleScene} scene @param {number} steps */
function run(scene, steps) {
  for (let done = 0; done < steps; done += 500) stepKettle(scene, Math.min(500, steps - done));
}

Deno.test("the kettle's block heats the liquid on it and follows the heater, its lid stays at boiling, and its mass holds", async () => {
  const gpu = await openGpu();
  const scene = await startKettle(gpu, { ...SMALL, superheat: 0.06 });
  run(scene, 400);
  const m = await measureKettle(scene);
  const share = (/** @type {number} */ n) => m.T[n] / scene.Tc;
  if (Math.abs(share(BLOCK_CELL) - 0.92) > 1e-5 || Math.abs(share(LID_CELL) - 0.86) > 1e-5) {
    throw new Error(
      `expected the block at 0.92 Tc and the lid at 0.86, found ${share(BLOCK_CELL)} and ${
        share(LID_CELL)
      }`,
    );
  }
  if (!(share(ON_BLOCK) > 0.87 && share(ON_BLOCK) < 0.92)) {
    throw new Error(
      `expected liquid on the block between 0.87 and 0.92 Tc, found ${share(ON_BLOCK)}`,
    );
  }
  if (Math.abs(share(FAR) - 0.86) > 2e-3) {
    throw new Error(`expected the pool far from the block still near 0.86 Tc, found ${share(FAR)}`);
  }
  if (!(m.heatIn > 0 && Math.abs(m.heatOut) < m.heatIn)) {
    throw new Error(`the block gives ${m.heatIn} of heat a step, the lid takes ${m.heatOut}`);
  }
  if (Math.abs(m.mass - 1) > 1e-5) throw new Error(`the mass moved by ${m.mass - 1}`);

  // The heater turned down: the block's own cells follow at once, the liquid on it in time.
  setHeater(scene, 0.01);
  run(scene, 400);
  const cooler = await measureKettle(scene);
  if (Math.abs(cooler.T[BLOCK_CELL] / scene.Tc - 0.87) > 1e-5) {
    throw new Error(`expected the block at 0.87 Tc, found ${cooler.T[BLOCK_CELL] / scene.Tc}`);
  }
  if (!(cooler.T[ON_BLOCK] < m.T[ON_BLOCK])) {
    throw new Error("the liquid on the block did not cool when the heater was turned down");
  }
  if (!(cooler.heatIn < 0)) {
    throw new Error(`expected hotter liquid to heat the block, found ${cooler.heatIn}`);
  }
  endKettle(scene);
  gpu.device.destroy();
});

Deno.test("a kettle set up as the papers' heats its whole floor, weighs its liquid from the mean density and starts the same each time", async () => {
  const gpu = await openGpu();
  const scene = await startKettle(gpu, {
    ...SMALL,
    superheat: 0.06,
    heaterWidth: 44,
    buoyancyFromMean: true,
    fluctuation: { density: 0.01, wall: 0.1 },
  });
  const first = await measureKettle(scene);
  resetKettle(scene);
  const again = await measureKettle(scene);
  if (first.rho.some((r, n) => r !== again.rho[n]) || first.T.some((t, n) => t !== again.T[n])) {
    throw new Error("the disturbances at the start changed on a reset");
  }
  const floor = Array.from(first.T.subarray(at(0, 24, GLASS_LAYERS), at(48, 24, GLASS_LAYERS)))
    .slice(GLASS_LAYERS, -GLASS_LAYERS).map((t) => t / scene.Tc);
  if (!(Math.min(...floor) > 0.913 && Math.max(...floor) < 0.927 && new Set(floor).size > 20)) {
    throw new Error(`expected a floor unevenly near 0.92 Tc from wall to wall, found ${floor}`);
  }
  const fluidCells = scene.kinds.filter((k) => k === 0).length;
  if (Math.abs(scene.lattice.rhoMean / (scene.startMass / fluidCells) - 1) > 1e-4) {
    throw new Error(`buoyancy is measured from ${scene.lattice.rhoMean}, not the mean density`);
  }
  // The heater reaches the whole floor too, and evens it out.
  setHeater(scene, 0.02);
  const { T } = await measureKettle(scene);
  for (const x of [GLASS_LAYERS, 24, SMALL.box.nx - GLASS_LAYERS - 1]) {
    const found = T[at(x, GLASS_LAYERS, GLASS_LAYERS)] / scene.Tc;
    if (Math.abs(found - 0.88) > 1e-5) {
      throw new Error(`expected 0.88 Tc at x ${x}, found ${found}`);
    }
  }
  endKettle(scene);
  gpu.device.destroy();
});

Deno.test("liquid on the kettle's block turns to vapor by itself at 14% of Tc above boiling, and not at 4%", async () => {
  // Takes a few seconds: vapor needs some 15,000 steps to appear, and nothing may place it.
  const gpu = await openGpu();
  for (
    const [superheat, expected]
      of /** @type {Array<[number, boolean]>} */ ([[0.14, true], [0.04, false]])
  ) {
    const scene = await startKettle(gpu, { ...SMALL, superheat });
    run(scene, 30000);
    const m = await measureKettle(scene);
    endKettle(scene);
    if ((m.dry > 0) !== expected || m.failed) {
      throw new Error(
        `at ${superheat} of Tc above boiling: ${m.dry} cells of vapor on the block, ` +
          `expected ${expected ? "some" : "none"}${m.failed ? "; the run failed" : ""}`,
      );
    }
  }
  gpu.device.destroy();
});

Deno.test("liquid on the kettle's sloped roof runs into the side pocket, which spills over its lip into the pool", async () => {
  // Some seconds: the film needs thousands of steps to run down. Without heat, so that nothing
  // boils or condenses and what moves is what the roof and the pocket started with. Lower and
  // steeper than the app's, for a smaller box and a quicker run.
  const gpu = await openGpu();
  const loop = { ...LOOP, lip: 56, slope: 0.6 };
  const scene = await startKettle(gpu, { loop, poolDepth: 40, superheat: 0 });
  run(scene, 500);
  const start = await measureKettle(scene);
  for (let k = 0; k < 8; k++) {
    run(scene, 2000);
    await measureKettle(scene);
  }
  const m = await measureKettle(scene);
  // A reset while a look is being read back, as the page's button can do: the count of what has
  // spilled starts again all the same.
  const interrupted = measureKettle(scene);
  resetKettle(scene);
  await interrupted;
  const afterReset = await measureKettle(scene);
  endKettle(scene);
  gpu.device.destroy();
  if (m.failed) throw new Error("the run failed");
  if (!(Math.abs(afterReset.returned) < 0.1 * m.returned)) {
    throw new Error(`expected the spill counted afresh, found ${afterReset.returned}`);
  }
  if (!(m.roofLiquid < 0.97 * start.roofLiquid)) {
    throw new Error(`expected the roof to drain, found ${start.roofLiquid} → ${m.roofLiquid}`);
  }
  if (!(m.pocketLiquid > start.pocketLiquid)) {
    throw new Error(
      `expected the pocket to fill, found ${start.pocketLiquid} → ${m.pocketLiquid}`,
    );
  }
  if (!(m.returned > 100)) {
    throw new Error(`expected liquid to spill over the lip to the pool, found ${m.returned}`);
  }
});
