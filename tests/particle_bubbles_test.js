// Kettle's particle bubbles (src/sim/particle_bubbles.js) and the plume scene
// (src/commands/pool.js), on small boxes. Kettle has no CPU copy to compare with (CLAUDE.md, "Two
// engines"): these check the rules a mistake in the motion, the merging or the push on the liquid
// would break.

import { openGpu } from "../src/commands/gpu.js";
import {
  endPool,
  measurePool,
  POOL_PLUME,
  resetPool,
  setPoolHeater,
  startPool,
  stepPool,
} from "../src/commands/pool.js";
import { createPhaseField } from "../src/sim/phase_field.js";

/** A small pool: its box, and settings that go with it. */
const BOX = { nx: 36, ny: 36, nz: 64 };
const DEPTH = 36;
/** The glass is two cells thick, so the floor's surface is at 1.5 and the pool's at 37.5. */
const SURFACE = 1.5 + DEPTH;
/** Particle bubbles in a box without walls, with a site too cold to make any. */
const NO_WALLS = {
  sites: [[0, 0, 0, 1e9]],
  slotsPerSite: 4,
  low: [-1e9, -1e9, -1e9],
  high: [1e9, 1e9, 1e9],
  smallest: 1,
  largest: 1,
};
/**
 * Encode and submit `steps` steps.
 * @param {GPUDevice} device @param {import("../src/sim/phase_field.js").PhaseField} lattice
 * @param {number} steps
 */
function run(device, lattice, steps) {
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginComputePass();
  lattice.encode(pass, steps);
  pass.end();
  device.queue.submit([encoder.finish()]);
}

/** A plume at boiling, plate and liquid: no bubble forms, grows or shrinks. */
const QUIET = { ...POOL_PLUME, sites: 2, slotsPerSite: 4, plate: 0, start: 0 };

Deno.test("a particle bubble rises against the liquid round it at the speed its drag law gives, and is gone at the surface", async () => {
  const gpu = await openGpu();
  const GRAVITY = 1e-4, VISCOSITY = 0.01, RADIUS = 1, BOOST = 4;
  const pool = await startPool(gpu, {
    box: BOX,
    depth: DEPTH,
    bubbles: [],
    gravity: GRAVITY,
    viscosity: VISCOSITY,
    plume: { ...QUIET, boost: BOOST },
    particles: [{ slot: 0, x: 17.5, y: 17.5, z: 4, radius: RADIUS }],
  });
  stepPool(pool, 600);
  const rising = await measurePool(pool);
  const flow = await pool.lattice.readFlow();
  stepPool(pool, 4000);
  const after = await measurePool(pool);
  endPool(pool);
  gpu.device.destroy();

  if (rising.particles.length !== 1) {
    throw new Error(`${rising.particles.length} bubbles after 600 steps, not the one placed`);
  }
  const b = rising.particles[0];
  if (!(b.z > 6 && b.z < SURFACE)) throw new Error(`the bubble is at height ${b.z}`);
  // The balance of buoyancy on the bubble's added mass with Stokes's drag times Schiller &
  // Naumann's correction (particle_bubbles.wgsl): slip = 2 g' r² / (9 nu (1 + 0.15 Re^0.687)),
  // solved by repeating. The bubble pushes the liquid too, so its speed is measured against the
  // liquid's in the cell it is in, which changes by a few percent across the cell.
  const push = BOOST * GRAVITY * 0.99;
  let slip = 0;
  for (let k = 0; k < 50; k++) {
    const reynolds = 2 * RADIUS * slip / VISCOSITY;
    slip = 2 * push * RADIUS ** 2 / (9 * VISCOSITY * (1 + 0.15 * reynolds ** 0.687));
  }
  const cell = Math.round(b.x) + BOX.nx * (Math.round(b.y) + BOX.ny * Math.round(b.z));
  const measured = b.vz - flow[4 * cell + 2];
  if (Math.abs(measured / slip - 1) > 0.1) {
    throw new Error(
      `the bubble rises at ${measured} against the liquid; its drag law gives ${slip}`,
    );
  }
  if (after.particles.length !== 0) {
    const [left] = after.particles;
    throw new Error(`a bubble is still there after 4,600 steps, at height ${left.z}`);
  }
});

Deno.test("bubbles that touch merge into one holding the volume of all, three in a row included", async () => {
  const gpu = await openGpu();
  // No gravity: nothing moves them but the merging. The third touches the second and not the
  // first: it must wait for the second to be absorbed, not vanish into it.
  const radii = [1, 0.8, 0.6];
  const pool = await startPool(gpu, {
    box: BOX,
    depth: DEPTH,
    bubbles: [],
    gravity: 0,
    plume: QUIET,
    particles: [
      { slot: 5, x: 14, y: 17, z: 12, radius: radii[0] },
      { slot: 2, x: 15.7, y: 17, z: 12, radius: radii[1] },
      { slot: 7, x: 15.3, y: 18.3, z: 12, radius: radii[2] },
    ],
  });
  stepPool(pool, 1);
  const first = (await measurePool(pool)).particles;
  stepPool(pool, 5);
  const last = (await measurePool(pool)).particles;
  endPool(pool);
  gpu.device.destroy();
  /** @param {{ radius: number }[]} bubbles @returns {number} their volume over 4 pi / 3 */
  const volume = (bubbles) => bubbles.reduce((sum, b) => sum + b.radius ** 3, 0);
  const whole = volume(radii.map((radius) => ({ radius })));
  if (first.length !== 2 || Math.abs(volume(first) / whole - 1) > 1e-5) {
    throw new Error(
      `after one step: ${first.length} bubbles holding ${volume(first)}, not 2 holding ${whole}`,
    );
  }
  if (last.length !== 1 || Math.abs(volume(last) / whole - 1) > 1e-5 || last[0].slot !== 5) {
    throw new Error(
      `after six steps: ${last.length} bubbles holding ${volume(last)}, not 1 holding ${whole}`,
    );
  }
  // The merged bubble sits at the three's centre of volume.
  const centre = (14 * 1 + 15.7 * 0.8 ** 3 + 15.3 * 0.6 ** 3) / whole;
  if (Math.abs(last[0].x - centre) > 1e-3) {
    throw new Error(`the merged bubble is at x = ${last[0].x}, not ${centre}`);
  }
});

Deno.test("the liquid gains exactly the momentum the bubbles' buoyancy gives it", async () => {
  const gpu = await openGpu();
  // A box of liquid with no walls and no weight of its own (gravity is measured from the
  // liquid's density everywhere), so the only force on it is the bubbles'. Its momentum after N
  // steps is then N times the bubbles' volume times boost times (rho_liquid - rho_gas) g,
  // whatever the bubbles' own motion.
  const N = 24, STEPS = 200, GRAVITY = 1e-4, BOOST = 3;
  const lattice = await createPhaseField(gpu.device, { nx: N, ny: N, nz: N }, {
    viscosity: 0.05,
    surfaceTension: 0.005,
    gravity: GRAVITY,
    surfaceZ: 1e9,
    particles: {
      ...NO_WALLS,
      boost: BOOST,
    },
    heat: { diffusivity: 0.01, latentHeat: 5 },
  });
  // One bubble between cells, one wider than a cell's reach: the shares must add up either way.
  const bubbles = [
    { slot: 0, x: 8.3, y: 9.6, z: 6.2, radius: 0.5 },
    { slot: 1, x: 16, y: 15.4, z: 7.7, radius: 1.7 },
  ];
  lattice.upload(new Float32Array(N ** 3).fill(1), undefined, bubbles);
  const encoder = gpu.device.createCommandEncoder();
  const pass = encoder.beginComputePass();
  lattice.encode(pass, STEPS);
  pass.end();
  gpu.device.queue.submit([encoder.finish()]);
  const flow = await lattice.readFlow();
  const alive = await lattice.readParticles();
  lattice.destroy();
  gpu.device.destroy();
  if (alive.length !== 2) throw new Error(`${alive.length} bubbles left of 2`);
  let momentum = 0;
  for (let n = 0; n < N ** 3; n++) momentum += flow[4 * n + 2];
  const volume = bubbles.reduce((sum, b) => sum + 4 / 3 * Math.PI * b.radius ** 3, 0);
  // The velocity read is the last step's, with half of that step's force: 199.5 steps' worth.
  const expected = (STEPS - 0.5) * volume * BOOST * 0.99 * GRAVITY;
  if (Math.abs(momentum / expected - 1) > 0.01) {
    throw new Error(
      `the liquid's momentum is ${momentum}; the bubbles' buoyancy gives ${expected}`,
    );
  }
});

Deno.test("a bubble resting on the floor lifts the liquid with all of its buoyancy", async () => {
  const gpu = await openGpu();
  // Two layers of solid for a floor. Its lift is shared over cells twice its radius away, so
  // some of it would fall in the floor. After one step no wall has pushed back yet, and the
  // velocity read holds half of that step's force.
  const N = 16, RADIUS = 2, GRAVITY = 1e-4;
  const lattice = await createPhaseField(gpu.device, { nx: N, ny: N, nz: N }, {
    viscosity: 0.05,
    surfaceTension: 0.005,
    gravity: GRAVITY,
    surfaceZ: 1e9,
    solid: Uint8Array.from({ length: N ** 3 }, (_, n) => n < 2 * N * N ? 1 : 0),
    particles: { ...NO_WALLS, low: [-1e9, -1e9, 1.5] },
    heat: { diffusivity: 0.01, latentHeat: 5 },
  });
  const resting = [{ slot: 0, x: 8.2, y: 7.9, z: 1.5 + RADIUS, radius: RADIUS }];
  lattice.upload(new Float32Array(N ** 3).fill(1), undefined, resting);
  const encoder = gpu.device.createCommandEncoder();
  const pass = encoder.beginComputePass();
  lattice.encode(pass, 1);
  pass.end();
  gpu.device.queue.submit([encoder.finish()]);
  const flow = await lattice.readFlow();
  lattice.destroy();
  gpu.device.destroy();
  let momentum = 0;
  for (let n = 0; n < N ** 3; n++) momentum += flow[4 * n + 2];
  const expected = 0.5 * 4 / 3 * Math.PI * RADIUS ** 3 * 0.99 * GRAVITY;
  if (Math.abs(momentum / expected - 1) > 0.01) {
    throw new Error(
      `the liquid's momentum is ${momentum}; the bubble's buoyancy gives ${expected}`,
    );
  }
});

Deno.test("a plume's bubbles are born on the floor, lift the liquid over them and stay under the surface, and the liquid keeps its volume", async () => {
  const gpu = await openGpu();
  // In liquid hotter than any site needs, every site releases a bubble in the first step.
  const plume = { ...POOL_PLUME, sites: 8, patch: 0.6, slotsPerSite: 4, start: 11 };
  const pool = await startPool(gpu, { box: BOX, depth: DEPTH, bubbles: [], plume });
  const start = await measurePool(pool);
  stepPool(pool, 1);
  const born = (await measurePool(pool)).particles;
  // Then a pool near boiling, as the plate keeps it.
  pool.plume = { ...plume, start: 0 };
  resetPool(pool);
  stepPool(pool, 3000);
  const end = await measurePool(pool);
  const flow = await pool.lattice.readFlow();
  endPool(pool);
  gpu.device.destroy();

  if (start.particles.length !== 0) throw new Error("the plume starts with bubbles");
  if (born.length !== plume.sites) {
    throw new Error(`${born.length} bubbles after one step in hot liquid, not one a site`);
  }
  // Born at rest, sitting on the floor, at a diameter between the smallest and the largest.
  for (const b of born) {
    const resting = b.vz === 0 && Math.abs(b.z - 1.5 - b.radius) < 1e-4;
    if (!resting || b.radius < 0.5 * plume.smallest || b.radius > 0.5 * plume.largest) {
      throw new Error(`a bubble was born at height ${b.z}, radius ${b.radius}, speed ${b.vz}`);
    }
  }
  if (!(end.particles.length >= 4 && end.particles.length <= 32)) {
    throw new Error(`${end.particles.length} bubbles alive after 3,000 steps`);
  }
  for (const b of end.particles) {
    const inside = b.x - b.radius > 1.49 && b.x + b.radius < BOX.nx - 2.49 &&
      b.y - b.radius > 1.49 && b.y + b.radius < BOX.ny - 2.49 && b.z - b.radius > 1.49;
    if (!inside || !(b.z < SURFACE + 1)) {
      throw new Error(`a bubble of radius ${b.radius} is at ${b.x}, ${b.y}, ${b.z}`);
    }
  }
  // The liquid rises in the middle, where the bubbles are, halfway up the pool.
  const z = 20;
  let rise = 0;
  for (let y = 15; y <= 20; y++) {
    for (let x = 15; x <= 20; x++) rise += flow[4 * (x + BOX.nx * (y + BOX.ny * z)) + 2] / 36;
  }
  if (!(rise > 1e-3)) throw new Error(`the liquid under the plume rises at ${rise} cells a step`);
  if (Math.abs(end.liquid / start.liquid - 1) > 1e-4) {
    throw new Error(`the liquid went from ${start.liquid} to ${end.liquid} cells`);
  }
  if (end.lowest < -0.01 || end.highest > 1.01) {
    throw new Error(`the phase field left 0 to 1: ${end.lowest} to ${end.highest}`);
  }
});

Deno.test("no bubble forms on a plate cooler than its readiest site needs, and one does once it is turned up", async () => {
  const gpu = await openGpu();
  const plume = { ...POOL_PLUME, sites: 4, patch: 0.3, slotsPerSite: 8, start: 0 };
  const pool = await startPool(gpu, {
    box: BOX,
    depth: DEPTH,
    bubbles: [],
    plume: { ...plume, plate: plume.readiest - 1 },
  });
  stepPool(pool, 3000);
  const cool = await measurePool(pool);
  setPoolHeater(pool, plume.plate);
  stepPool(pool, 3000);
  const hot = await measurePool(pool);
  endPool(pool);
  gpu.device.destroy();
  if (cool.particles.length !== 0) {
    throw new Error(`${cool.particles.length} bubbles on a plate too cool for any`);
  }
  if (hot.particles.length === 0) throw new Error("no bubbles on the hot plate");
});

Deno.test("a bubble grows in liquid above boiling and vanishes in liquid below it, by exactly the heat the liquid loses or gains", async () => {
  const gpu = await openGpu();
  const N = 20, LATENT = 5, RADIUS = 1.2;
  const lattice = await createPhaseField(gpu.device, { nx: N, ny: N, nz: N }, {
    viscosity: 0.05,
    surfaceTension: 0.005,
    surfaceZ: 1e9,
    particles: NO_WALLS,
    heat: { diffusivity: 0.01, latentHeat: LATENT },
  });
  /** @param {number} radius @returns {number} */
  const volume = (radius) => 4 / 3 * Math.PI * radius ** 3;
  /** @param {number} temperature the liquid's at the start */
  const grown = async (temperature) => {
    const start = [{ slot: 1, x: 9.7, y: 10.2, z: 9.9, radius: RADIUS }];
    lattice.upload(new Float32Array(N ** 3).fill(1), undefined, start, temperature);
    const encoder = gpu.device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    lattice.encode(pass, 400);
    pass.end();
    gpu.device.queue.submit([encoder.finish()]);
    const bubbles = await lattice.readParticles();
    const field = /** @type {Float32Array} */ (await lattice.readTemperature());
    return { bubbles, lost: field.reduce((sum, t) => sum + (temperature - t), 0) };
  };
  const hot = await grown(3);
  const cold = await grown(-3);
  lattice.destroy();
  gpu.device.destroy();

  if (hot.bubbles.length !== 1 || !(hot.bubbles[0].radius > 1.1 * RADIUS)) {
    throw new Error(`in hot liquid: ${JSON.stringify(hot.bubbles)}, from a radius of ${RADIUS}`);
  }
  // Every cell's temperature is rounded to float32 each step, hence the 0.1%.
  const gained = LATENT * (volume(hot.bubbles[0].radius) - volume(RADIUS));
  if (Math.abs(hot.lost / gained - 1) > 1e-3) {
    throw new Error(`the liquid lost ${hot.lost}; the bubble's growth took ${gained}`);
  }
  if (cold.bubbles.length !== 0) {
    throw new Error(`a bubble of radius ${cold.bubbles[0].radius} is left in cold liquid`);
  }
  const given = LATENT * volume(RADIUS);
  if (Math.abs(-cold.lost / given - 1) > 1e-3) {
    throw new Error(`the liquid gained ${-cold.lost}; the bubble held ${given}`);
  }
});

Deno.test("a bubble that bursts at the surface pushes the liquid under it down, and the surface dips there", async () => {
  const gpu = await openGpu();
  // Liquid 19 cells deep between a floor and a lid, wrapping round sideways, at boiling. A bubble
  // whose centre is already above the surface bursts in the first step.
  const N = 24, NZ = 40, cells = N * N * NZ, SURFACE_Z = 20.5, RADIUS = 2, BOOST = 3;
  const GRAVITY = 1e-4, RIPPLE = 400;
  /** @param {number} n @returns {number} */
  const zOf = (n) => Math.floor(n / (N * N));
  const solid = Uint8Array.from(
    { length: cells },
    (_, n) => zOf(n) < 2 || zOf(n) >= NZ - 2 ? 1 : 0,
  );
  const phi = Float32Array.from(
    { length: cells },
    (_, n) => 0.5 - 0.5 * Math.tanh((zOf(n) - SURFACE_Z) / 2),
  );
  /** @param {number} ripple @returns {Promise<{ momentum: number, depth: number }>} */
  const burst = async (ripple) => {
    const lattice = await createPhaseField(gpu.device, { nx: N, ny: N, nz: NZ }, {
      viscosity: 0.01,
      gasViscosity: 0.05,
      surfaceTension: 0.005,
      gravity: GRAVITY,
      surfaceZ: SURFACE_Z,
      solid,
      particles: { ...NO_WALLS, low: [-1e9, -1e9, 1.5], boost: BOOST, ripple },
      heat: { diffusivity: 0.01, latentHeat: 5 },
    });
    const bubble = { slot: 0, x: 12, y: 12, z: SURFACE_Z + 0.3, radius: RADIUS };
    lattice.upload(phi, undefined, [bubble]);
    // The push is given in the first step; the velocity read after the second holds all of it.
    run(gpu.device, lattice, 2);
    const early = await lattice.readFlow();
    const left = await lattice.readParticles();
    run(gpu.device, lattice, 58);
    const late = await lattice.readFlow();
    lattice.destroy();
    if (left.length !== 0) throw new Error("the bubble did not burst");
    let momentum = 0;
    for (let n = 0; n < cells; n++) {
      momentum += (0.01 + 0.99 * early[4 * n + 3]) * early[4 * n + 2];
    }
    // How deep the liquid is over the burst: the phase field added up the column.
    let depth = 0;
    for (let z = 2; z < NZ - 2; z++) depth += late[4 * (12 + N * (12 + N * z)) + 3];
    return { momentum, depth };
  };
  const pushed = await burst(RIPPLE);
  const quiet = await burst(0);
  gpu.device.destroy();
  // All of the push, had it all fallen in liquid; the share that falls in the gas above is lost.
  const whole = RIPPLE * 4 / 3 * Math.PI * RADIUS ** 3 * BOOST * 0.99 * GRAVITY;
  const given = quiet.momentum - pushed.momentum;
  if (!(given > 0.3 * whole && given < whole)) {
    throw new Error(`the burst pushed the liquid down by ${given}; all of the push is ${whole}`);
  }
  // 60 steps on, the surface has dipped over the burst by more than a quarter of a cell.
  if (!(quiet.depth - pushed.depth > 0.25)) {
    throw new Error(`the surface over the burst dipped by ${quiet.depth - pushed.depth} cells`);
  }
});
