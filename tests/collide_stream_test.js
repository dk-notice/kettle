// The D3Q19 collide-and-stream kernels (src/sim/collide_stream.js) against their CPU copy
// (src/reference/collide_stream.js), and the conservation laws a streaming mistake would break.

import { C, equilibrium, Q } from "../src/physics/d3q19.js";
import { collideAndStream } from "../src/reference/collide_stream.js";
import { createCollideStream, SCHEMES } from "../src/sim/collide_stream.js";

/** @returns {Promise<GPUDevice>} */
async function openDevice() {
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error("no WebGPU adapter");
  return await adapter.requestDevice();
}

/**
 * A lumpy, moving, off-equilibrium start: equilibrium for a smooth density and velocity field,
 * plus a deterministic ripple on every population so the collision has work to do. Every
 * direction differs from its neighbours, so a population sent the wrong way shows.
 * @param {{ nx: number, ny: number, nz: number }} dims
 * @returns {Float32Array}
 */
function lumpyStart({ nx, ny, nz }) {
  const cells = nx * ny * nz;
  const f = new Float32Array(cells * Q);
  for (let z = 0; z < nz; z++) {
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        const n = x + nx * (y + ny * z);
        const rho = 1 + 0.1 * Math.sin(2 * Math.PI * x / nx) * Math.cos(2 * Math.PI * z / nz);
        const ux = 0.05 * Math.sin(2 * Math.PI * y / ny);
        const uy = 0.03 * Math.cos(2 * Math.PI * x / nx);
        const uz = -0.04 * Math.sin(2 * Math.PI * (x + y) / nx);
        for (let i = 0; i < Q; i++) {
          const ripple = 1 + 0.02 * Math.sin(1.7 * i + 0.9 * n);
          f[i * cells + n] = equilibrium(i, rho, ux, uy, uz) * ripple;
        }
      }
    }
  }
  return f;
}

/**
 * Throw if any population differs by more than `tolerance` relative to the largest population.
 * @param {Float32Array} gpu @param {Float32Array} cpu @param {number} tolerance @param {string} what
 */
function expectClose(gpu, cpu, tolerance, what) {
  let scale = 0;
  for (const v of cpu) scale = Math.max(scale, Math.abs(v));
  let worst = 0, at = -1;
  for (let k = 0; k < cpu.length; k++) {
    const d = Math.abs(gpu[k] - cpu[k]) / scale;
    if (d > worst) [worst, at] = [d, k];
  }
  if (!(worst <= tolerance)) {
    throw new Error(
      `${what}: worst relative difference ${worst.toExponential(2)} at value ${at} ` +
        `(GPU ${gpu[at]}, CPU ${cpu[at]}); expected at most ${tolerance}`,
    );
  }
}

/** @param {Float32Array} f @param {number} cells @returns {number[]} mass and momentum, in float64 */
function totals(f, cells) {
  const t = [0, 0, 0, 0];
  for (let i = 0; i < Q; i++) {
    for (let n = 0; n < cells; n++) {
      const v = f[i * cells + n];
      t[0] += v;
      t[1] += v * C[i][0];
      t[2] += v * C[i][1];
      t[3] += v * C[i][2];
    }
  }
  return t;
}

/** @param {GPUDevice} device @param {import("../src/sim/collide_stream.js").CollideStream} lattice @param {number} count */
async function run(device, lattice, count) {
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginComputePass();
  lattice.encode(pass, count);
  pass.end();
  device.queue.submit([encoder.finish()]);
  return await lattice.read();
}

// An uneven grid, so a mix-up between x, y and z shows; small enough for the CPU copy.
const DIMS = { nx: 7, ny: 5, nz: 4 };
const OMEGA = 1.3;
// docs/plan.md, Part 1: the GPU may fuse operations and its maths differs from the CPU's, so the
// match is to about 1e-5 relative per step. After ten steps the differences are still near 1e-7.
const TOLERANCE = 1e-5;

for (const scheme of SCHEMES) {
  Deno.test(`the ${scheme} kernel matches the CPU copy after an odd and an even number of steps`, async () => {
    const device = await openDevice();
    const start = lumpyStart(DIMS);
    const lattice = await createCollideStream(device, DIMS, scheme, OMEGA);
    lattice.upload(start);
    let cpu = start;
    for (let k = 0; k < 9; k++) cpu = collideAndStream(cpu, DIMS, OMEGA);
    expectClose(await run(device, lattice, 9), cpu, TOLERANCE, `${scheme}, 9 steps`);
    cpu = collideAndStream(cpu, DIMS, OMEGA);
    expectClose(await run(device, lattice, 1), cpu, TOLERANCE, `${scheme}, 10 steps`);
    lattice.destroy();
    device.destroy();
  });
}

Deno.test("both kernels conserve mass and momentum over many steps on a larger grid", async () => {
  // Periodic BGK conserves both exactly; float32 rounding drifts them only slightly. A population
  // lost, doubled or overwritten by a race in the in-place scheme changes them far more.
  const dims = { nx: 24, ny: 20, nz: 16 };
  const cells = dims.nx * dims.ny * dims.nz;
  const device = await openDevice();
  const start = lumpyStart(dims);
  const before = totals(start, cells);
  for (const scheme of SCHEMES) {
    const lattice = await createCollideStream(device, dims, scheme, OMEGA);
    lattice.upload(start);
    const after = totals(await run(device, lattice, 501), cells);
    // Relative to the total mass: the momentum totals are small and would make a ratio of noise.
    const drift = Math.max(...after.map((v, k) => Math.abs(v - before[k]))) / before[0];
    if (!(drift < 1e-5)) {
      throw new Error(`${scheme}: mass or momentum drifted by ${drift} of the mass in 501 steps`);
    }
    lattice.destroy();
  }
  device.destroy();
});
