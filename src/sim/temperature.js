// Creates and dispatches the temperature update (temperature.wgsl), as a D3Q7 lattice or as a
// finite-difference field, and converts between the GPU's memory and the plain form
// src/reference/temperature.js uses, so tests can compare the two.

import { C7, CS2_7, omegaForDiffusivity, OPPOSITE7, Q7, W7 } from "../physics/d3q7.js";
import { fetchOwnFile } from "./own_file.js";
import { readFloats } from "./readback.js";
import { dispatchSize, WORKGROUP } from "./collide_stream.js";
import { gatherTwoBuffer, moments, relaxTemperature, storeTwoBuffer } from "./unrolled.js";

/** The two ways to update the temperature. @typedef {"d3q7" | "finite-difference"} Method */

/** @type {ReadonlyArray<Method>} */
export const METHODS = ["d3q7", "finite-difference"];

/** @typedef {{ nx: number, ny: number, nz: number }} Dims */

/** @param {string} file a WGSL file next to this one @returns {Promise<string>} */
async function wgsl(file) {
  return await (await fetchOwnFile(new URL(file, import.meta.url))).text();
}

/** @returns {Promise<string>} */
async function shaderSource() {
  return [
    "alias Pop = f32;",
    `const WORKGROUP: u32 = ${WORKGROUP}u;`,
    await wgsl("cell.wgsl"),
    gatherTwoBuffer(C7, "src"),
    storeTwoBuffer(C7, "dst"),
    moments(C7),
    relaxTemperature(C7, W7, CS2_7),
    await wgsl("temperature.wgsl"),
  ].join("\n\n");
}

/**
 * The cell one step from cell n along direction i of D3Q7, on a periodic grid.
 * @param {Dims} dims @param {number} n @param {number} i @returns {number}
 */
function neighbour({ nx, ny, nz }, n, i) {
  const x = n % nx, y = Math.floor(n / nx) % ny, z = Math.floor(n / (nx * ny));
  const [cx, cy, cz] = C7[i];
  return (x + cx + nx) % nx + nx * ((y + cy + ny) % ny + ny * ((z + cz + nz) % nz));
}

/**
 * Two buffers, pull: where post-stream population i of cell n is kept, in the sender's slot i.
 * @param {Dims} dims @param {number} n @param {number} i @returns {number}
 */
function memoryIndex(dims, n, i) {
  return i * dims.nx * dims.ny * dims.nz + neighbour(dims, n, OPPOSITE7[i]);
}

/**
 * A temperature field on the GPU, carried by a flow field and diffused.
 * @param {GPUDevice} device
 * @param {Dims} dims grid size; edges wrap round (periodic)
 * @param {Method} method
 * @param {{ kappa: number, flow?: GPUBuffer }} options thermal diffusivity (lattice units), and
 *   the flow field to read, vec4f(u, rho) per cell, from a forced collide-and-stream lattice;
 *   without one, the temperature gets its own flow field at rest
 */
export async function createTemperature(device, dims, method, { kappa, flow }) {
  const cells = dims.nx * dims.ny * dims.nz;
  if (flow && flow.size < cells * 16) {
    throw new Error(`the flow field holds ${flow.size} bytes; ${cells} cells need ${cells * 16}`);
  }
  const lattice = method === "d3q7";
  const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST;
  /** @param {number} size */
  const storage = (size) => device.createBuffer({ size, usage });
  // D3Q7 swaps two lattices and writes the temperature alongside; the finite-difference update
  // swaps two temperature fields.
  const states = lattice
    ? [storage(cells * Q7 * 4), storage(cells * Q7 * 4)]
    : [storage(cells * 4), storage(cells * 4)];
  const temperatureOut = lattice ? storage(cells * 4) : null;
  const ownFlow = flow ? null : storage(cells * 16);
  const flowBuffer = flow ?? /** @type {GPUBuffer} */ (ownFlow);

  const params = device.createBuffer({
    size: 32,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const data = new ArrayBuffer(32);
  new Uint32Array(data, 0, 4).set([dims.nx, dims.ny, dims.nz, cells]);
  new Float32Array(data, 16, 2).set([omegaForDiffusivity(kappa), kappa]);
  device.queue.writeBuffer(params, 0, data);

  const module = device.createShaderModule({ code: await shaderSource() });
  const pipeline = await device.createComputePipelineAsync({
    layout: "auto",
    compute: { module, entryPoint: lattice ? "d3q7" : "finite_difference" },
  });
  const bindGroups = [0, 1].map((p) =>
    device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        [0, params],
        [3, flowBuffer],
        ...(lattice
          ? [[1, states[p]], [2, states[1 - p]], [5, temperatureOut]]
          : [[4, states[p]], [5, states[1 - p]]]),
      ].map(([binding, buffer]) => ({
        binding: /** @type {number} */ (binding),
        resource: { buffer: /** @type {GPUBuffer} */ (buffer) },
      })),
    })
  );
  const [groupsX, groupsY] = dispatchSize(cells);
  let steps = 0;
  const current = () => states[steps % 2];
  const valuesPerCell = lattice ? Q7 : 1;

  return {
    dims,
    method,
    cells,
    /** Bytes of GPU memory the temperature takes (not counting a flow field it was given). */
    bytes: states.reduce((sum, b) => sum + b.size, 0) + (temperatureOut?.size ?? 0) +
      (ownFlow?.size ?? 0),
    /** The flow field read, for tests to fill when the temperature has its own. */
    flow: flowBuffer,
    /** D3Q7 only: the temperature of each cell before the last step, written by each step. */
    temperature: temperatureOut,
    get steps() {
      return steps;
    },

    /**
     * Encode `count` steps into a compute pass; they take effect when it is submitted.
     * @param {GPUComputePassEncoder} pass @param {number} count
     */
    encode(pass, count) {
      pass.setPipeline(pipeline);
      for (let k = 0; k < count; k++) {
        pass.setBindGroup(0, bindGroups[steps % 2]);
        pass.dispatchWorkgroups(groupsX, groupsY);
        steps++;
      }
    },

    /**
     * Start again from the given state: post-stream populations g[i * cells + n] for D3Q7, the
     * temperature T[n] for the finite-difference update.
     * @param {Float32Array} state
     */
    upload(state) {
      steps = 0;
      if (!lattice) {
        device.queue.writeBuffer(current(), 0, state);
        return;
      }
      const memory = new Float32Array(cells * Q7);
      for (let i = 0; i < Q7; i++) {
        for (let n = 0; n < cells; n++) memory[memoryIndex(dims, n, i)] = state[i * cells + n];
      }
      device.queue.writeBuffer(current(), 0, memory);
    },

    /** Start again from temperature 1 everywhere, at rest. */
    fillRest() {
      steps = 0;
      const row = new Float32Array(cells);
      for (let i = 0; i < valuesPerCell; i++) {
        row.fill(lattice ? W7[i] : 1);
        device.queue.writeBuffer(current(), i * cells * 4, row);
      }
    },

    /**
     * The current state, in the form upload takes. Waits for submitted work.
     * @returns {Promise<Float32Array>}
     */
    async read() {
      const memory = await readFloats(device, current());
      if (!lattice) return memory;
      const g = new Float32Array(cells * Q7);
      for (let i = 0; i < Q7; i++) {
        for (let n = 0; n < cells; n++) g[i * cells + n] = memory[memoryIndex(dims, n, i)];
      }
      return g;
    },

    destroy() {
      for (const b of [...states, temperatureOut, ownFlow, params]) b?.destroy();
    },
  };
}

/** @typedef {Awaited<ReturnType<typeof createTemperature>>} Temperature */
