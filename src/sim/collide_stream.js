// Creates and dispatches the D3Q19 collide-and-stream kernels (collide_stream.wgsl) in either
// streaming scheme, and converts between their memory layouts and plain post-stream populations
// (the form src/reference/collide_stream.js uses), so tests can compare the two.

import { C, OPPOSITE, Q, W } from "../physics/d3q19.js";
import { readFloats } from "./readback.js";

/** The two streaming schemes. @typedef {"two-buffer" | "esoteric-pull"} Scheme */

/** @type {ReadonlyArray<Scheme>} */
export const SCHEMES = ["two-buffer", "esoteric-pull"];

const WORKGROUP = 64;
/** WebGPU's limit on workgroups along one dispatch dimension. */
const MAX_GROUPS_PER_DIMENSION = 65535;

/** @typedef {{ nx: number, ny: number, nz: number }} Dims */

/**
 * The WGSL source with the velocity set from src/physics/d3q19.js written in front of it, so the
 * GPU and the CPU reference share one definition.
 * @returns {Promise<string>}
 */
async function shaderSource() {
  const body = await (await fetch(new URL("./collide_stream.wgsl", import.meta.url))).text();
  /** @param {string} name @param {string} type @param {ReadonlyArray<number | string>} values */
  const table = (name, type, values) =>
    `var<private> ${name}: array<${type}, ${Q}> = array<${type}, ${Q}>(${values.join(", ")});`;
  const floats = W.map((w) => w.toPrecision(9));
  const prelude = [
    `const Q: u32 = ${Q}u;`,
    `const WORKGROUP: u32 = ${WORKGROUP}u;`,
    table("CX", "i32", C.map((c) => c[0])),
    table("CY", "i32", C.map((c) => c[1])),
    table("CZ", "i32", C.map((c) => c[2])),
    table("W", "f32", floats),
    table("OPP", "u32", OPPOSITE.map((o) => `${o}u`)),
  ].join("\n");
  return prelude + "\n\n" + body;
}

/**
 * The cell one step from cell n in direction i on a periodic grid.
 * @param {Dims} dims @param {number} n @param {number} i @returns {number}
 */
function neighbour({ nx, ny, nz }, n, i) {
  const x = n % nx, y = Math.floor(n / nx) % ny, z = Math.floor(n / (nx * ny));
  const tx = (x + C[i][0] + nx) % nx;
  const ty = (y + C[i][1] + ny) % ny;
  const tz = (z + C[i][2] + nz) % nz;
  return tx + nx * (ty + ny * tz);
}

/**
 * Where, in the scheme's current buffer, the post-stream population i of cell n is kept after
 * `steps` steps. This mirrors the reads at the top of each kernel.
 * @param {Scheme} scheme @param {Dims} dims @param {number} steps
 * @param {number} n @param {number} i
 * @returns {number} index into the buffer's float32 values
 */
function memoryIndex(scheme, dims, steps, n, i) {
  const cells = dims.nx * dims.ny * dims.nz;
  // Two buffers: the population arriving from direction i sits in the sender's own slot i.
  if (scheme === "two-buffer") return i * cells + neighbour(dims, n, OPPOSITE[i]);
  // Esoteric Pull: see the kernel. Odd directions start a pair; even ones (but 0) end it.
  if (i === 0) return n;
  const even = steps % 2 === 0;
  if (i % 2 === 1) return (even ? i + 1 : i) * cells + n;
  const first = i - 1;
  return (even ? first : i) * cells + neighbour(dims, n, first);
}

/**
 * A D3Q19 lattice on the GPU, stepped by one of the two collide-and-stream kernels.
 * @param {GPUDevice} device
 * @param {Dims} dims grid size; edges wrap round (periodic)
 * @param {Scheme} scheme
 * @param {number} omega BGK relaxation rate, 1/tau
 */
export async function createCollideStream(device, dims, scheme, omega) {
  const cells = dims.nx * dims.ny * dims.nz;
  const bytes = cells * Q * 4;
  const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST;
  const lattices = scheme === "two-buffer"
    ? [device.createBuffer({ size: bytes, usage }), device.createBuffer({ size: bytes, usage })]
    : [device.createBuffer({ size: bytes, usage })];

  // One uniform buffer per step parity, so a long run is encoded without rewriting uniforms.
  const params = [0, 1].map((parity) => {
    const buffer = device.createBuffer({
      size: 32,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const data = new ArrayBuffer(32);
    new Uint32Array(data, 0, 4).set([dims.nx, dims.ny, dims.nz, parity]);
    new Float32Array(data, 16, 1)[0] = omega;
    device.queue.writeBuffer(buffer, 0, data);
    return buffer;
  });

  const module = device.createShaderModule({ code: await shaderSource() });
  const pipeline = await device.createComputePipelineAsync({
    layout: "auto",
    compute: { module, entryPoint: scheme === "two-buffer" ? "two_buffer" : "esoteric_pull" },
  });
  const layout = pipeline.getBindGroupLayout(0);
  /** @param {number} parity @param {GPUBindGroupEntry[]} entries */
  const bindGroup = (parity, entries) =>
    device.createBindGroup({
      layout,
      entries: [{ binding: 0, resource: { buffer: params[parity] } }, ...entries],
    });
  const bindGroups = scheme === "two-buffer"
    ? [0, 1].map((p) =>
      bindGroup(p, [
        { binding: 1, resource: { buffer: lattices[p] } },
        { binding: 2, resource: { buffer: lattices[1 - p] } },
      ])
    )
    : [0, 1].map((p) => bindGroup(p, [{ binding: 3, resource: { buffer: lattices[0] } }]));

  const groups = Math.ceil(cells / WORKGROUP);
  const groupsX = Math.min(groups, MAX_GROUPS_PER_DIMENSION);
  const groupsY = Math.ceil(groups / groupsX);

  let steps = 0;
  /** The buffer that holds the current state. */
  const current = () => lattices[scheme === "two-buffer" ? steps % 2 : 0];

  return {
    dims,
    scheme,
    cells,
    /** Bytes of GPU memory the populations take. */
    bytes: bytes * lattices.length,
    /** Steps encoded so far. */
    get steps() {
      return steps;
    },

    /**
     * Encode `count` steps into a compute pass. They take effect when the pass is submitted.
     * The step count advances now, so the pass must be submitted: read() and the next encode use
     * the count to find Esoteric Pull's layout.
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
     * Start again from the given post-stream populations, f[i * cells + n].
     * @param {Float32Array} f
     */
    upload(f) {
      steps = 0;
      const memory = new Float32Array(cells * Q);
      for (let i = 0; i < Q; i++) {
        for (let n = 0; n < cells; n++) {
          memory[memoryIndex(scheme, dims, 0, n, i)] = f[i * cells + n];
        }
      }
      device.queue.writeBuffer(current(), 0, memory);
    },

    /** Start again from fluid at rest with density 1 everywhere; quick on any grid size. */
    fillRest() {
      steps = 0;
      // At rest each population equals its weight, and a direction and its reverse share a
      // weight, so every layout is the same: slot i holds W[i] in every cell.
      const row = new Float32Array(cells);
      for (let i = 0; i < Q; i++) {
        row.fill(W[i]);
        device.queue.writeBuffer(current(), i * cells * 4, row);
      }
    },

    /**
     * The current post-stream populations, f[i * cells + n], whatever the scheme's layout.
     * Waits for submitted work.
     * @returns {Promise<Float32Array>}
     */
    async read() {
      const memory = await readFloats(device, current());
      const f = new Float32Array(cells * Q);
      for (let i = 0; i < Q; i++) {
        for (let n = 0; n < cells; n++) {
          f[i * cells + n] = memory[memoryIndex(scheme, dims, steps, n, i)];
        }
      }
      return f;
    },

    destroy() {
      for (const buffer of [...lattices, ...params]) buffer.destroy();
    },
  };
}

/** @typedef {Awaited<ReturnType<typeof createCollideStream>>} CollideStream */
