// Creates and dispatches the temperature of Kettle's liquid (liquid_heat.wgsl), in degrees above
// boiling. phase_field.js makes one for a fluid that asks for it, and runs it after its own passes.

import { dispatchSize, WORKGROUP } from "./collide_stream.js";
import { fetchOwnFile } from "./own_file.js";
import { readFloats } from "./readback.js";
import { uniformBytes, uniformLayout } from "./uniform_layout.js";

/** @typedef {import("./collide_stream.js").Dims} Dims */

/**
 * `Params` of liquid_heat.wgsl, member by member in its order (tests/uniform_layout_test.js holds
 * the two together).
 * @type {import("./uniform_layout.js").Members}
 */
export const PARAMS = [
  ["nx", "u32"],
  ["ny", "u32"],
  ["nz", "u32"],
  ["cells", "u32"],
  ["diffusivity", "f32"],
  ["plate", "f32"],
  ["expansion", "f32"],
];
const PARAMS_AT = uniformLayout(PARAMS);

/** The six ways a cell's faces look, in the order of the mask's bits. */
const FACES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

/**
 * @typedef {object} LiquidHeatOptions
 * @property {number} diffusivity the liquid's thermal diffusivity, in lattice units
 * @property {number} latentHeat how far, in degrees, a cell of liquid cools to give a bubble one
 *   cell of vapor: latent heat times the vapor's density, over the liquid's density and specific
 *   heat
 * @property {number} [plate] the hot plate's temperature, in degrees above boiling; 0 unless given
 * @property {ArrayLike<number>} [plateCells] 1 in each solid cell that is the hot plate; none
 *   unless given. Every other wall lets no heat through.
 * @property {number} [expansion] how much lighter liquid is for each degree above boiling, as a
 *   share of the difference between the liquid's and the gas's densities; 0 unless given. This
 *   pass leaves it in the fluid's lift, which the flow pass applies (phase_field.wgsl).
 */

/**
 * What is round each cell, as liquid_heat.wgsl reads it (`round_it` there).
 * @param {Dims} dims @param {ArrayLike<number> | undefined} solid
 * @param {ArrayLike<number> | undefined} plate
 * @returns {Uint32Array}
 */
function heatMask({ nx, ny, nz }, solid, plate) {
  const mask = new Uint32Array(nx * ny * nz);
  if (!solid) return mask;
  for (let n = 0; n < mask.length; n++) {
    const x = n % nx, y = Math.floor(n / nx) % ny, z = Math.floor(n / (nx * ny));
    /** @param {number[]} way @param {number} far @returns {number} the cell `far` cells that way */
    const cell = ([dx, dy, dz], far) =>
      (x + far * dx + nx) % nx +
      nx * ((y + far * dy + ny) % ny + ny * ((z + far * dz + nz) % nz));
    let m = solid[n] ? 1 << 31 : 0;
    FACES.forEach((way, k) => {
      if (solid[cell(way, 1)]) m |= 1 << k;
      if (plate?.[cell(way, 1)]) m |= 1 << (6 + k);
      if (solid[cell(way, 2)]) m |= 1 << (12 + k);
    });
    mask[n] = m >>> 0;
  }
  return mask;
}

/**
 * @param {GPUDevice} device
 * @param {Dims} dims
 * @param {LiquidHeatOptions & { flow: GPUBuffer, lift: GPUBuffer, solid?: ArrayLike<number> }}
 *   options the fluid's flow field, lift (a whole number a cell) and walls
 */
export async function createLiquidHeat(device, dims, options) {
  const { flow, lift, solid, plateCells, diffusivity, plate = 0, expansion = 0 } = options;
  const cells = dims.nx * dims.ny * dims.nz;
  // Six faces take heat from a cell at once, and the plate's and the surface's twice as fast as
  // another: past this an explicit step overshoots.
  if (!(diffusivity > 0 && diffusivity < 1 / 12)) {
    throw new Error(`the liquid's diffusivity must be between 0 and 1/12; got ${diffusivity}`);
  }
  const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST;
  const storage = () => device.createBuffer({ size: cells * 4, usage });
  const states = [storage(), storage()];
  const taken = storage();
  const roundIt = storage();
  device.queue.writeBuffer(roundIt, 0, heatMask(dims, solid, plateCells));
  const params = device.createBuffer({
    size: PARAMS_AT.size,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const { nx, ny, nz } = dims;
  device.queue.writeBuffer(
    params,
    0,
    uniformBytes(PARAMS, { nx, ny, nz, cells, diffusivity, plate, expansion }),
  );
  /** @param {string} file @returns {Promise<string>} */
  const wgsl = async (file) => await (await fetchOwnFile(new URL(file, import.meta.url))).text();
  const code = [
    `const WORKGROUP: u32 = ${WORKGROUP}u;`,
    await wgsl("cell.wgsl"),
    await wgsl("liquid_heat.wgsl"),
  ].join("\n\n");
  const pipeline = await device.createComputePipelineAsync({
    layout: "auto",
    compute: { module: device.createShaderModule({ code }), entryPoint: "heat_step" },
  });
  const groups = [0, 1].map((from) =>
    device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [params, states[from], states[1 - from], flow, taken, roundIt, lift].map((
        buffer,
        binding,
      ) => ({ binding, resource: { buffer } })),
    })
  );
  const [groupsX, groupsY] = dispatchSize(cells);

  return {
    /** Bytes of GPU memory it takes. */
    bytes: 4 * cells * 4,
    /** The two temperature fields; after `steps` steps the current one is `states[steps % 2]`. */
    states,
    /** The heat bubbles have taken from each cell, for particle_bubbles.wgsl to add to. */
    taken,

    /**
     * Encode one step's pass: reads field `steps % 2`, writes the other.
     * @param {GPUComputePassEncoder} pass @param {number} steps the steps taken before this one
     */
    encode(pass, steps) {
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, groups[steps % 2]);
      pass.dispatchWorkgroups(groupsX, groupsY);
    },

    /** @param {number} value the hot plate's temperature, for the steps submitted after */
    setPlate(value) {
      device.queue.writeBuffer(params, PARAMS_AT.offsets.plate, new Float32Array([value]));
    },

    /**
     * Start again.
     * @param {number | Float32Array} temperature the liquid's, or each cell's, in degrees above
     *   boiling
     */
    start(temperature) {
      const field = typeof temperature === "number"
        ? new Float32Array(cells).fill(temperature)
        : temperature;
      device.queue.writeBuffer(states[0], 0, field);
      device.queue.writeBuffer(taken, 0, new Int32Array(cells));
    },

    /**
     * The temperature of every cell after `steps` steps. Means something only in liquid. Waits
     * for submitted work.
     * @param {number} steps @returns {Promise<Float32Array>}
     */
    async read(steps) {
      return await readFloats(device, states[steps % 2]);
    },

    destroy() {
      for (const buffer of [...states, taken, roundIt, params]) buffer.destroy();
    },
  };
}

/** @typedef {Awaited<ReturnType<typeof createLiquidHeat>>} LiquidHeat */
