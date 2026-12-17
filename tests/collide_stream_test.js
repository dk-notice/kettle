// The D3Q19 collide-and-stream kernels (src/sim/collide_stream.js) against their CPU copy
// (src/reference/collide_stream.js), and the conservation laws a streaming mistake would break.

import { C, equilibrium, Q } from "../src/physics/d3q19.js";
import { criticalPoint, PAPERS_FLUID } from "../src/physics/peng_robinson.js";
import { SIGMA } from "../src/physics/pseudopotential.js";
import { collideAndStream, flowOf } from "../src/reference/collide_stream.js";
import { createCollideStream, SCHEMES } from "../src/sim/collide_stream.js";
import { readFloats } from "../src/sim/readback.js";

/** @returns {Promise<GPUDevice>} with 16-bit storage when the GPU has it */
async function openDevice() {
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error("no WebGPU adapter");
  const f16 = adapter.features.has("shader-f16");
  return await adapter.requestDevice({ requiredFeatures: f16 ? ["shader-f16"] : [] });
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
// The papers' fluid at the temperature the kettle boils at, with a sigma that makes the
// consistency term matter. Near density 1 the fluid is between its vapor and liquid densities, so
// the force is strong on the lumpy start.
const PHASE = {
  fluid: PAPERS_FLUID,
  temperature: 0.86 * criticalPoint(PAPERS_FLUID).Tc,
  sigma: SIGMA,
};
// docs/plan.md, Part 1: the GPU may fuse operations and its maths differs from the CPU's, so the
// match is to about 1e-5 relative per step. After ten steps the differences are still near 1e-7.
const TOLERANCE = 1e-5;
// 16-bit storage rounds every stored value to 11 significant bits (about 5e-4 relative); after
// ten steps it stays well under 3e-3, while a population sent the wrong way is off by about 1e-2.
const TOLERANCE_F16 = 3e-3;

// Rates other than 1 for the cascaded collision's bulk, third and fourth moments, so a rate read
// from the wrong place or applied to the wrong moment shows.
const RATES = { bulk: 1.2, third: 1.1, fourth: 0.9 };

/**
 * An external force that differs in every cell and component, [fx, fy, fz, unused] per cell.
 * @param {number} cells @returns {Float32Array}
 */
function externalForce(cells) {
  const e = new Float32Array(4 * cells);
  for (let n = 0; n < cells; n++) {
    for (let k = 0; k < 3; k++) e[4 * n + k] = 1e-3 * Math.sin(0.7 * n + 2.1 * k);
  }
  return e;
}

/**
 * @type {Array<{ collision: "bgk" | "cascaded", forced?: boolean, external?: boolean,
 *   precision?: "f32" | "f16", name: string }>}
 */
const VARIANTS = [
  { collision: "bgk", name: ", BGK," },
  { collision: "bgk", forced: true, name: ", BGK, with the force" },
  {
    collision: "bgk",
    forced: true,
    precision: "f16",
    name: ", BGK, with the force in 16-bit storage",
  },
  { collision: "cascaded", name: ", cascaded," },
  { collision: "cascaded", forced: true, external: true, name: ", cascaded, with both forces" },
];

for (const scheme of SCHEMES) {
  for (const { collision, forced, external, precision, name } of VARIANTS) {
    Deno.test(`the ${scheme} kernel${name} matches the CPU copy after an odd and an even number of steps`, async () => {
      const device = await openDevice();
      if (precision === "f16" && !device.features.has("shader-f16")) {
        device.destroy();
        throw new Error("this GPU has no shader-f16, which the 16-bit benchmark rows need");
      }
      const tolerance = precision === "f16" ? TOLERANCE_F16 : TOLERANCE;
      const start = lumpyStart(DIMS);
      // The external force at half strength, so the scale is checked too.
      const field = external ? externalForce(DIMS.nx * DIMS.ny * DIMS.nz) : undefined;
      const options = {
        omega: OMEGA,
        collision,
        rates: RATES,
        phase: forced ? PHASE : undefined,
        external: field?.map((v) => v / 2),
      };
      const lattice = await createCollideStream(device, DIMS, scheme, {
        ...options,
        external: field,
        precision,
      });
      lattice.upload(start); // sets the scale back to 1
      if (field) lattice.setExternalScale(0.5);
      let cpu = start;
      for (let k = 0; k < 9; k++) cpu = collideAndStream(cpu, DIMS, options);
      expectClose(await run(device, lattice, 9), cpu, tolerance, `${scheme}${name} 9 steps`);
      // The flow field holds the velocity and density of the last step's collision.
      const lastFlow = flowOf(cpu, DIMS, options);
      cpu = collideAndStream(cpu, DIMS, options);
      expectClose(await run(device, lattice, 1), cpu, tolerance, `${scheme}${name} 10 steps`);
      if (forced || external) {
        if (!lattice.flow) throw new Error(`${scheme}${name}: no flow field with the force on`);
        const flow = await readFloats(device, lattice.flow);
        expectClose(flow, lastFlow, tolerance, `${scheme}${name}, flow field`);
      }
      lattice.destroy();
      device.destroy();
    });
  }
}

Deno.test("both kernels conserve mass and momentum over many steps on a larger grid, with either collision, with and without the force", async () => {
  // Both collisions conserve both exactly on a periodic grid, and the pseudopotential force sums
  // to zero over it; float32 rounding drifts them only slightly. A population lost, doubled or
  // overwritten by a race in the in-place scheme changes them far more.
  const dims = { nx: 24, ny: 20, nz: 16 };
  const cells = dims.nx * dims.ny * dims.nz;
  const device = await openDevice();
  const start = lumpyStart(dims);
  const before = totals(start, cells);
  for (const scheme of SCHEMES) {
    for (const collision of /** @type {const} */ (["bgk", "cascaded"])) {
      for (const phase of [undefined, PHASE]) {
        const options = { omega: OMEGA, collision, rates: RATES, phase };
        const lattice = await createCollideStream(device, dims, scheme, options);
        lattice.upload(start);
        const after = totals(await run(device, lattice, 501), cells);
        // Relative to the total mass: the momentum totals are small, a ratio of them is noise.
        const drift = Math.max(...after.map((v, k) => Math.abs(v - before[k]))) / before[0];
        if (!(drift < 1e-5)) {
          throw new Error(
            `${scheme}, ${collision}, force ${
              phase ? "on" : "off"
            }: mass or momentum drifted by ${drift} of the mass ` +
              "in 501 steps",
          );
        }
        lattice.destroy();
      }
    }
  }
  device.destroy();
});
