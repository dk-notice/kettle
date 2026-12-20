// The two temperature updates (src/sim/temperature.js) against their CPU copies
// (src/reference/temperature.js), carried by a moving flow field. The finite-difference update,
// the one the simulation uses, also gets a density that varies and walls of each kind, and is run
// with and without its latent-heat term.

import { Q7, temperatureEquilibrium } from "../src/physics/d3q7.js";
import { d3q7Step, finiteDifferenceStep } from "../src/reference/temperature.js";
import { readFloats } from "../src/sim/readback.js";
import {
  createTemperature,
  heatFromWalls,
  HELD,
  INSULATING,
  METHODS,
} from "../src/sim/temperature.js";

// An uneven grid, so a mix-up between x, y and z shows; small enough for the CPU copy.
const DIMS = { nx: 7, ny: 5, nz: 4 };
const CELLS = DIMS.nx * DIMS.ny * DIMS.nz;
const KAPPA = 0.1;
// Both parts of the conductivity, so a slip in either shows.
const CONDUCTION = { cv: 3, lambda: 0.05, lambdaPerRho: 0.04 };
// The GPU holds the finite-difference temperatures less this; the CPU copy is run the same way.
const REFERENCE = 0.9;
// docs/plan.md, Part 1: float32 on the GPU against float64 rounded on the CPU.
const TOLERANCE = 1e-5;
// For the latent heat: Peng-Robinson with the papers' b and acentric factor, and a chosen so its
// critical temperature is 1.002, in the middle of the test's temperatures (0.8 to 1.2).
const FLUID = { a: 0.56, b: 2 / 21, R: 1, omega: 0.344 };

/** @type {ReadonlyArray<{ method: import("../src/sim/temperature.js").Method, latent: boolean }>} */
const CASES = [
  ...METHODS.map((method) => ({ method, latent: false })),
  // What a fault here would look like: div u from the wrong neighbours or with a wall's velocity
  // not mirrored, the reference not added back, or a slip in T dp/dT.
  { method: "finite-difference", latent: true },
];

/**
 * A smooth velocity field in every direction, and a lumpy temperature. With walls: a density
 * that varies fourfold, and solid cells scattered over one layer so that fluid cells meet walls
 * on every side, some held at a temperature and some insulating, while the cells of another layer
 * meet none: what the flow carries is worked out differently beside a wall.
 * @param {boolean} walls
 * @returns {{ flow: Float32Array, t: Float32Array, solid: Uint8Array }}
 */
function start(walls) {
  const flow = new Float32Array(4 * CELLS);
  const t = new Float32Array(CELLS);
  const solid = new Uint8Array(CELLS);
  for (let n = 0; n < CELLS; n++) {
    const x = n % DIMS.nx, y = Math.floor(n / DIMS.nx) % DIMS.ny;
    const z = Math.floor(n / (DIMS.nx * DIMS.ny));
    const rho = walls ? 2.5 + 1.5 * Math.sin(0.8 * x + 1.9 * y + 2.7 * z) : 1;
    flow.set([0.05 * Math.sin(y), -0.04 * Math.cos(z + x), 0.03 * Math.sin(x - y), rho], 4 * n);
    t[n] = 1 + 0.2 * Math.sin(1.3 * x + 0.7 * y) * Math.cos(0.9 * z) + 0.01 * Math.sin(5.1 * n);
    // A neighbour along x or y changes the sum by 1 or 2, never by a multiple of 5, so solid
    // cells have fluid on all six sides; and their kind alternates along both axes.
    if (walls && z === 0 && (x + 2 * y) % 5 === 0) solid[n] = (x + y) % 2 ? HELD : INSULATING;
  }
  return { flow, t, solid };
}

for (const { method, latent } of CASES) {
  const named = latent
    ? `${method} temperature update with latent heat`
    : `${method} temperature update`;
  Deno.test(`the ${named} matches the CPU copy, carried by a moving flow`, async () => {
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) throw new Error("no WebGPU adapter");
    const device = await adapter.requestDevice();
    const lattice = method === "d3q7";
    const { flow, t, solid } = start(!lattice);
    const field = await createTemperature(
      device,
      DIMS,
      method,
      lattice ? { kappa: KAPPA } : {
        conduction: CONDUCTION,
        solid,
        reference: REFERENCE,
        latentHeat: latent ? FLUID : undefined,
      },
    );
    device.queue.writeBuffer(field.flow, 0, flow);
    if (!lattice) {
      // No conductivity at all would make every face's harmonic mean 0/0.
      let refused = false;
      await createTemperature(device, DIMS, method, { kappa: 0 }).catch(() => {
        refused = true;
      });
      if (!refused) throw new Error("a finite-difference temperature with no conductivity ran");
    }
    // D3Q7 starts at equilibrium with a ripple per direction, so a population sent the wrong way
    // shows.
    /** @type {Float32Array} */
    let cpu = t;
    if (method === "d3q7") {
      cpu = new Float32Array(Q7 * CELLS);
      for (let i = 0; i < Q7; i++) {
        for (let n = 0; n < CELLS; n++) {
          const [ux, uy, uz] = flow.subarray(4 * n, 4 * n + 3);
          cpu[i * CELLS + n] = temperatureEquilibrium(i, t[n], ux, uy, uz) *
            (1 + 0.02 * Math.sin(1.7 * i + 0.9 * n));
        }
      }
    }
    field.upload(cpu);
    if (!lattice) cpu = t.map((v) => v - REFERENCE);
    /** @param {Float32Array} state */
    const step = (state) =>
      lattice ? d3q7Step(state, flow, DIMS, KAPPA) : finiteDifferenceStep(
        state,
        flow,
        DIMS,
        CONDUCTION,
        solid,
        latent ? { fluid: FLUID, reference: REFERENCE } : undefined,
      );
    /** The temperature D3Q7 writes during the tenth step: the sum of its populations before it. */
    const lastT = new Float32Array(CELLS);
    for (let k = 0; k < 10; k++) {
      if (k === 9 && method === "d3q7") {
        for (let i = 0; i < Q7; i++) {
          for (let n = 0; n < CELLS; n++) lastT[n] += cpu[i * CELLS + n];
        }
      }
      cpu = step(cpu);
    }
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    field.encode(pass, 10);
    pass.end();
    device.queue.submit([encoder.finish()]);
    const gpu = await field.read();
    if (!lattice) cpu = cpu.map((v) => v + REFERENCE);
    let worst = 0;
    for (let k = 0; k < cpu.length; k++) worst = Math.max(worst, Math.abs(gpu[k] - cpu[k]));
    // Relative to the temperature, about 1 (D3Q7 populations are a fraction of it).
    if (!(worst <= TOLERANCE)) {
      throw new Error(`${named}: worst difference ${worst} after 10 steps; expected ${TOLERANCE}`);
    }
    if (field.temperature) {
      const t10 = await readFloats(device, field.temperature);
      let off = 0;
      for (let n = 0; n < CELLS; n++) off = Math.max(off, Math.abs(t10[n] - lastT[n]));
      if (!(off <= TOLERANCE)) {
        throw new Error(`d3q7: written temperature off by ${off}; expected ${TOLERANCE}`);
      }
    }
    field.destroy();
    device.destroy();
  });
}

Deno.test("the heat counted out of held walls is what conduction carries between two walls, and what one step leaves in the fluid", () => {
  // Between two held walls 8 cells of fluid apart, a straight line of temperature carries
  // lambda (T_hot - T_cold) / 8 through each cell of wall.
  const slab = { nx: 10, ny: 3, nz: 2 };
  const size = slab.nx * slab.ny * slab.nz, rho = new Float64Array(size).fill(2);
  const walls = new Uint8Array(size), line = new Float64Array(size);
  for (let n = 0; n < size; n++) {
    const x = n % slab.nx;
    if (x === 0 || x === 9) walls[n] = HELD;
    line[n] = x === 0 ? 1.2 : x === 9 ? 0.8 : 1.2 - 0.4 * (x - 0.5) / 8;
  }
  const exact = (CONDUCTION.lambda + 2 * CONDUCTION.lambdaPerRho) * 0.4 / 8 * slab.ny * slab.nz;
  const hot = heatFromWalls(slab, CONDUCTION, walls, rho, line, (n) => n % slab.nx === 0);
  const cold = heatFromWalls(slab, CONDUCTION, walls, rho, line, (n) => n % slab.nx === 9);
  if (Math.abs(hot / exact - 1) > 1e-9 || Math.abs(cold / exact + 1) > 1e-9) {
    throw new Error(`expected ${exact} from the hot wall and into the cold, found ${hot}, ${cold}`);
  }
  // Lumpy fluid at rest among scattered walls of both kinds: one step of the update changes the
  // heat in the fluid by what the held walls gave.
  const { flow, t, solid } = start(true);
  for (let n = 0; n < CELLS; n++) flow.fill(0, 4 * n, 4 * n + 3);
  const density = Float32Array.from(t, (_, n) => flow[4 * n + 3]);
  const after = finiteDifferenceStep(t, flow, DIMS, CONDUCTION, solid);
  let gained = 0;
  for (let n = 0; n < CELLS; n++) {
    if (!solid[n]) gained += density[n] * CONDUCTION.cv * (after[n] - t[n]);
  }
  const given = heatFromWalls(DIMS, CONDUCTION, solid, density, t, () => true);
  if (!(Math.abs(given) > 1e-2 && Math.abs(gained - given) < 1e-3 * Math.abs(given))) {
    throw new Error(`the walls gave ${given}, the fluid gained ${gained}`);
  }
});
