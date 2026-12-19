// Kettle's phase-field kernels (src/sim/phase_field.js) and the pool scene's commands
// (src/commands/pool.js), on small boxes. Kettle has no CPU copy to compare with (CLAUDE.md, "Two
// engines"): these check what a mistake in a force, a stencil or the streaming would break.

import { openGpu } from "../src/commands/gpu.js";
import { endPool, measurePool, startPool, stepPool } from "../src/commands/pool.js";
import { createPhaseField } from "../src/sim/phase_field.js";

/**
 * @param {GPUDevice} device @param {import("../src/sim/phase_field.js").PhaseField} lattice
 * @param {number} count
 */
function run(device, lattice, count) {
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginComputePass();
  lattice.encode(pass, count);
  pass.end();
  device.queue.submit([encoder.finish()]);
}

Deno.test("a still bubble keeps its volume and holds the pressure surface tension gives it", async () => {
  const gpu = await openGpu();
  // Equal densities: at a ratio of 100 the kernel's pressure inside a small bubble is about 1.6
  // times Laplace's (docs/features/phase-field.md, "Known limits"), which would hide a wrong
  // force behind a wide tolerance.
  const N = 40, RADIUS = 10, SIGMA = 0.005, WIDTH = 4;
  const lattice = await createPhaseField(gpu.device, { nx: N, ny: N, nz: N }, {
    viscosity: 0.05,
    surfaceTension: SIGMA,
    width: WIDTH,
    rhoGas: 1,
  });
  const phi = new Float32Array(N ** 3);
  let gasAtStart = 0;
  for (let z = 0; z < N; z++) {
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const r = Math.hypot(x - N / 2 + 0.5, y - N / 2 + 0.5, z - N / 2 + 0.5);
        const value = 0.5 + 0.5 * Math.tanh(2 * (r - RADIUS) / WIDTH);
        phi[x + N * (y + N * z)] = value;
        gasAtStart += 1 - value;
      }
    }
  }
  // No pressure to start with: the bubble has to build its own.
  lattice.upload(phi);
  run(gpu.device, lattice, 3000);
  const flow = await lattice.readFlow();
  const pressure = await lattice.readPressure();
  let gas = 0, lowest = Infinity, highest = -Infinity;
  for (let n = 0; n < N ** 3; n++) {
    const value = flow[4 * n + 3];
    gas += 1 - value;
    lowest = Math.min(lowest, value);
    highest = Math.max(highest, value);
  }
  lattice.destroy();
  gpu.device.destroy();
  // The model conserves the phase field's sum: only round-off moves it.
  if (Math.abs(gas / gasAtStart - 1) > 1e-4) {
    throw new Error(`the bubble's volume went from ${gasAtStart} to ${gas} cells`);
  }
  // A boundary 4 cells wide leaves the bubble's middle short of pure gas by a few thousandths.
  if (lowest < -0.01 || highest > 1.01) {
    throw new Error(`the phase field left 0 to 1: ${lowest} to ${highest}`);
  }
  // Laplace's law, 2 sigma / R, with pressure = p* rho cs² and rho = 1. Measured 6% under at
  // radius 12 in a 64-cell box; a stencil or a constant of the surface-tension force wrong by a factor shows.
  const centre = N / 2 + N * (N / 2 + N * N / 2);
  const jump = (pressure[centre] - pressure[0]) / 3;
  const laplace = 2 * SIGMA / RADIUS;
  if (Math.abs(jump / laplace - 1) > 0.15) {
    throw new Error(`the pressure jump is ${jump}, not within 15% of Laplace's ${laplace}`);
  }
});

Deno.test("a pool at rest stays at rest under gravity, and a bubble rises through it and bursts", async () => {
  const gpu = await openGpu();
  const BOX = { nx: 36, ny: 36, nz: 64 };
  const settings = { box: BOX, depth: 36, gravity: 3e-4 };

  // Nothing holds the pool up but its floor: a wrong reference for buoyancy, or a wall that
  // leaks, sets it moving. Measured 1.3e-3 cells a step of stray flow at the surface.
  const still = await startPool(gpu, { ...settings, bubbles: [] });
  const stillStart = await measurePool(still);
  stepPool(still, 1000);
  const stillEnd = await measurePool(still);
  endPool(still);
  if (stillEnd.speed > 5e-3) {
    throw new Error(`the pool at rest flows at ${stillEnd.speed} cells a step`);
  }
  if (Math.abs(stillEnd.liquid / stillStart.liquid - 1) > 1e-5) {
    throw new Error(`the pool at rest went from ${stillStart.liquid} to ${stillEnd.liquid} cells`);
  }

  const pool = await startPool(gpu, { ...settings, bubbles: [{ diameter: 10, x: 0.5, y: 0.5 }] });
  const start = await measurePool(pool);
  stepPool(pool, 600);
  const rising = await measurePool(pool);
  stepPool(pool, 2400);
  const after = await measurePool(pool);
  endPool(pool);
  gpu.device.destroy();
  if (!(rising.heights[0] > start.heights[0] + 8)) {
    throw new Error(`the bubble went from ${start.heights[0]} to ${rising.heights[0]} cells up`);
  }
  // Measured 1 to 2% of growth on the way up; a bubble that dissolves or is squeezed shows.
  if (Math.abs(rising.bubbles[0] / start.bubbles[0] - 1) > 0.05) {
    throw new Error(`the rising bubble holds ${rising.bubbles[0]} cells, not ${start.bubbles[0]}`);
  }
  if (!(after.bubbles[0] < 0.5 * start.bubbles[0])) {
    throw new Error(`${after.bubbles[0]} cells of gas are still under the surface`);
  }
  if (Math.abs(after.liquid / start.liquid - 1) > 1e-4) {
    throw new Error(`the liquid went from ${start.liquid} to ${after.liquid} cells`);
  }
  for (const m of [rising, after]) {
    if (m.lowest < -0.01 || m.highest > 1.01) {
      throw new Error(`the phase field left 0 to 1: ${m.lowest} to ${m.highest}`);
    }
  }
});
