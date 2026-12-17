// The two temperature updates (src/sim/temperature.js) against their CPU copies
// (src/reference/temperature.js), carried by a moving flow field.

import { Q7, temperatureEquilibrium } from "../src/physics/d3q7.js";
import { d3q7Step, finiteDifferenceStep } from "../src/reference/temperature.js";
import { readFloats } from "../src/sim/readback.js";
import { createTemperature, METHODS } from "../src/sim/temperature.js";

// An uneven grid, so a mix-up between x, y and z shows; small enough for the CPU copy.
const DIMS = { nx: 7, ny: 5, nz: 4 };
const CELLS = DIMS.nx * DIMS.ny * DIMS.nz;
const KAPPA = 0.1;
// docs/plan.md, Part 1: float32 on the GPU against float64 rounded on the CPU.
const TOLERANCE = 1e-5;

/**
 * A smooth velocity field in every direction, and a lumpy temperature.
 * @returns {{ flow: Float32Array, t: Float32Array }}
 */
function start() {
  const flow = new Float32Array(4 * CELLS);
  const t = new Float32Array(CELLS);
  for (let n = 0; n < CELLS; n++) {
    const x = n % DIMS.nx, y = Math.floor(n / DIMS.nx) % DIMS.ny;
    const z = Math.floor(n / (DIMS.nx * DIMS.ny));
    flow.set([0.05 * Math.sin(y), -0.04 * Math.cos(z + x), 0.03 * Math.sin(x - y), 1], 4 * n);
    t[n] = 1 + 0.2 * Math.sin(1.3 * x + 0.7 * y) * Math.cos(0.9 * z) + 0.01 * Math.sin(5.1 * n);
  }
  return { flow, t };
}

for (const method of METHODS) {
  Deno.test(`the ${method} temperature update matches the CPU copy, carried by a moving flow`, async () => {
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) throw new Error("no WebGPU adapter");
    const device = await adapter.requestDevice();
    const { flow, t } = start();
    const field = await createTemperature(device, DIMS, method, { kappa: KAPPA });
    device.queue.writeBuffer(field.flow, 0, flow);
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
    const step = method === "d3q7" ? d3q7Step : finiteDifferenceStep;
    /** The temperature D3Q7 writes during the tenth step: the sum of its populations before it. */
    const lastT = new Float32Array(CELLS);
    for (let k = 0; k < 10; k++) {
      if (k === 9 && method === "d3q7") {
        for (let i = 0; i < Q7; i++) {
          for (let n = 0; n < CELLS; n++) lastT[n] += cpu[i * CELLS + n];
        }
      }
      cpu = step(cpu, flow, DIMS, KAPPA);
    }
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    field.encode(pass, 10);
    pass.end();
    device.queue.submit([encoder.finish()]);
    const gpu = await field.read();
    let worst = 0;
    for (let k = 0; k < cpu.length; k++) worst = Math.max(worst, Math.abs(gpu[k] - cpu[k]));
    // Relative to the temperature, about 1 (D3Q7 populations are a fraction of it).
    if (!(worst <= TOLERANCE)) {
      throw new Error(`${method}: worst difference ${worst} after 10 steps; expected ${TOLERANCE}`);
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
