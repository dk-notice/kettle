// The temperature of Kettle's liquid (src/sim/liquid_heat.js), without bubbles: what the plate's
// heat and the flow do to it. The bubbles' share is in tests/particle_bubbles_test.js.

import { openGpu } from "../src/commands/gpu.js";
import { createPhaseField } from "../src/sim/phase_field.js";

/** @param {GPUDevice} device @param {import("../src/sim/phase_field.js").PhaseField} lattice @param {number} steps */
function run(device, lattice, steps) {
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginComputePass();
  lattice.encode(pass, steps);
  pass.end();
  device.queue.submit([encoder.finish()]);
}

Deno.test("heat from the plate spreads into still liquid as conduction does, and liquid above boiling is held at boiling where it meets gas", async () => {
  const gpu = await openGpu();
  // Two solid layers on z (the box wraps round, so they are floor and lid), the upper the plate.
  const dims = { nx: 4, ny: 4, nz: 44 }, cells = 4 * 4 * 44, PLATE = 10, ALPHA = 0.02;
  const layer = (/** @type {number} */ n) => Math.floor(n / 16);
  const solid = Uint8Array.from({ length: cells }, (_, n) => layer(n) < 2 ? 1 : 0);
  const lattice = await createPhaseField(gpu.device, dims, {
    viscosity: 0.05,
    surfaceTension: 0.005,
    surfaceZ: 31.5,
    solid,
    heat: { diffusivity: ALPHA, latentHeat: 5, plate: PLATE, plateCells: solid },
  });
  const phi = Float32Array.from(
    { length: cells },
    (_, n) => 0.5 - 0.5 * Math.tanh((layer(n) - 31.5) / 2),
  );
  lattice.upload(phi);
  run(gpu.device, lattice, 1000);
  const early = /** @type {Float32Array} */ (await lattice.readTemperature());
  run(gpu.device, lattice, 59000);
  const late = /** @type {Float32Array} */ (await lattice.readTemperature());
  lattice.destroy();
  gpu.device.destroy();

  // A deep liquid over a surface suddenly held hot: T = plate erfc(y / 2 sqrt(alpha t)) (Carslaw &
  // Jaeger 1959, Sec. 2.4), y from the plate's surface at 1.5. erfc at 0.25, 0.5 and 1 from tables.
  const reach = 2 * Math.sqrt(ALPHA * 1000);
  for (const [eta, erfc] of [[0.25, 0.7237], [0.5, 0.4795], [1, 0.1573]]) {
    const z = 1.5 + eta * reach;
    const below = Math.floor(z), f = z - below;
    const t = (1 - f) * early[16 * below] + f * early[16 * (below + 1)];
    if (Math.abs(t - PLATE * erfc) > 0.02 * PLATE) {
      throw new Error(`${eta * reach} cells above the plate: ${t}, not ${PLATE * erfc}`);
    }
  }
  // Left long enough, a straight line from the plate to boiling at the liquid's surface, 30 cells up.
  for (const z of [5, 16, 28]) {
    const line = PLATE * (1 - (z - 1.5) / 30);
    if (Math.abs(late[16 * z] - line) > 0.02 * PLATE) {
      throw new Error(`at height ${z} the liquid settled at ${late[16 * z]}, not ${line}`);
    }
  }
});

Deno.test("flow carries a patch of hot liquid along whole, without making any of it hotter or any round it colder", async () => {
  const gpu = await openGpu();
  // Liquid in a box that wraps round, pushed along x and y at once: gravity is measured from the
  // gas's density, so all of it speeds up alike and stays uniform.
  const dims = { nx: 48, ny: 48, nz: 4 }, cells = 48 * 48 * 4, PUSH = 5e-5, STEPS = 900;
  const lattice = await createPhaseField(gpu.device, dims, {
    viscosity: 0.05,
    surfaceTension: 0.005,
    gravity: [PUSH, 0.5 * PUSH, 0],
    // So low that conduction spreads the patch by a cell or two only.
    heat: { diffusivity: 1e-4, latentHeat: 5 },
  });
  const hot = (/** @type {number} */ x, /** @type {number} */ y) =>
    Math.abs(x - 12) <= 5 && Math.abs(y - 14) <= 5 ? 1 : 0;
  const start = Float32Array.from(
    { length: cells },
    (_, n) => hot(n % 48, Math.floor(n / 48) % 48),
  );
  lattice.upload(new Float32Array(cells).fill(1), undefined, [], start);
  run(gpu.device, lattice, STEPS);
  const field = /** @type {Float32Array} */ (await lattice.readTemperature());
  lattice.destroy();
  gpu.device.destroy();
  let sum = 0, atX = 0, atY = 0, low = Infinity, high = -Infinity;
  field.forEach((t, n) => {
    sum += t;
    atX += t * (n % 48);
    atY += t * (Math.floor(n / 48) % 48);
    low = Math.min(low, t);
    high = Math.max(high, t);
  });
  const whole = start.reduce((a, b) => a + b, 0);
  if (Math.abs(sum / whole - 1) > 1e-3) throw new Error(`the heat went from ${whole} to ${sum}`);
  if (low < -1e-4 || high > 1 + 1e-4) throw new Error(`temperatures from ${low} to ${high}`);
  // Half its sharpness at least is left in the middle: an update that smears would lose it.
  if (high < 0.9) throw new Error(`the patch's middle fell to ${high}`);
  const moved = 0.5 * 0.99 * PUSH * STEPS ** 2;
  if (Math.abs(atX / sum - 12 - moved) > 0.3 || Math.abs(atY / sum - 14 - moved / 2) > 0.3) {
    throw new Error(
      `the patch is at ${atX / sum}, ${atY / sum}, not ${12 + moved}, ${14 + moved / 2}`,
    );
  }
});

Deno.test("liquid warmed by the plate rises over it and sinks round it, and stays still when warm liquid is no lighter", async () => {
  const gpu = await openGpu();
  // A box full of liquid, its floor and lid two solid layers each, wrapping round sideways, with
  // a square hot plate in the middle of the floor. Gravity is measured from the liquid's density
  // everywhere, so only warmth can move it.
  const N = 24, NZ = 32, cells = N * N * NZ, STEPS = 4000;
  /** @param {number} n @returns {number[]} */
  const at = (n) => [n % N, Math.floor(n / N) % N, Math.floor(n / (N * N))];
  const solid = Uint8Array.from({ length: cells }, (_, n) => {
    const z = at(n)[2];
    return z < 2 || z >= NZ - 2 ? 1 : 0;
  });
  const plateCells = Uint8Array.from({ length: cells }, (_, n) => {
    const [x, y, z] = at(n);
    return z < 2 && Math.abs(x - 11.5) < 4 && Math.abs(y - 11.5) < 4 ? 1 : 0;
  });
  /** @param {number} expansion @returns {Promise<{ over: number, round: number }>} */
  const rise = async (expansion) => {
    const lattice = await createPhaseField(gpu.device, { nx: N, ny: N, nz: NZ }, {
      viscosity: 0.01,
      surfaceTension: 0.005,
      gravity: 1e-4,
      surfaceZ: 1e9,
      solid,
      heat: { diffusivity: 0.01 / 7, latentHeat: 5, plate: 10, plateCells, expansion },
    });
    lattice.upload(new Float32Array(cells).fill(1));
    run(gpu.device, lattice, STEPS);
    const flow = await lattice.readFlow();
    lattice.destroy();
    // The mean upward speed a third of the way up, over the plate's middle and along the box's
    // edges, farthest from it.
    let over = 0, round = 0, overCells = 0, roundCells = 0;
    for (let n = 0; n < cells; n++) {
      const [x, y, z] = at(n);
      if (z !== 10) continue;
      if (Math.abs(x - 11.5) < 2 && Math.abs(y - 11.5) < 2) {
        over += flow[4 * n + 2];
        overCells++;
      } else if (x < 2 || y < 2) {
        round += flow[4 * n + 2];
        roundCells++;
      }
    }
    return { over: over / overCells, round: round / roundCells };
  };
  const warm = await rise(0.01);
  const still = await rise(0);
  gpu.device.destroy();
  if (!(warm.over > 5e-5 && warm.round < 0)) {
    throw new Error(`warm liquid rises at ${warm.over} over the plate and ${warm.round} round it`);
  }
  if (Math.abs(still.over) > 1e-6 || Math.abs(still.round) > 1e-6) {
    throw new Error(`liquid no lighter when warm moves at ${still.over} and ${still.round}`);
  }
});
