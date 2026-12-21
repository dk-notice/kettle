// Creates and dispatches Kettle's particle bubbles (particle_bubbles.wgsl): bubbles too small for
// the grid, each a point with a radius, in slots of a buffer the GPU updates once a step.
// phase_field.js makes one for a fluid that asks for it and runs it before its own passes.

import { gravityVector } from "./collide_stream.js";
import { fetchOwnFile } from "./own_file.js";
import { readBytes } from "./readback.js";
import { uniformBytes, uniformLayout } from "./uniform_layout.js";

/**
 * `Params` of particle_bubbles.wgsl, member by member in its order
 * (tests/uniform_layout_test.js holds the two together).
 * @type {import("./uniform_layout.js").Members}
 */
export const PARAMS = [
  ["nx", "u32"],
  ["ny", "u32"],
  ["nz", "u32"],
  ["slots", "u32"],
  ["slots_per_site", "u32"],
  ["diffusivity", "f32"],
  ["smallest", "f32"],
  ["largest", "f32"],
  ["low", "vec3f"],
  ["viscosity", "f32"],
  ["high", "vec3f"],
  ["density_share", "f32"],
  ["gravity", "vec3f"],
  ["boost", "f32"],
  ["latent_heat", "f32"],
  ["ripple", "f32"],
];
const PARAMS_AT = uniformLayout(PARAMS);

/** Bytes a bubble takes in its buffer: position, radius, velocity, seed (`Bubble` in the shader). */
const BUBBLE_BYTES = 32;
/** The shader's workgroup size. */
const WORKGROUP = 64;
/** The threads the lift's pass gives a bubble (LIFT_LAYERS in the shader). */
const LIFT_LAYERS = 17;
/** The lift buffer's unit: 1 / LIFT_SCALE of a cell (LIFT_SCALE in both shaders). */
export const LIFT_SCALE = 65536;

/**
 * @typedef {object} ParticleBubbleOptions
 * @property {ReadonlyArray<ReadonlyArray<number>>} sites where bubbles are born, [x, y, z, T]:
 *   in cells (a cell's centre at whole numbers), z on the floor's surface; and how hot the
 *   liquid there must be for one to form, in degrees above boiling
 * @property {number} slotsPerSite the most bubbles of one site's making alive at once
 * @property {ReadonlyArray<number>} low @property {ReadonlyArray<number>} high the walls'
 *   surfaces, [x, y, z]
 * @property {number} smallest @property {number} largest the diameters bubbles are born with
 * @property {number} [boost] how many times the grid's gravity the bubbles' buoyancy is; 1
 *   unless given
 * @property {number} [ripple] how many steps of its lift at the grid's gravity (not boosted) a
 *   bubble that bursts gives the liquid round it, downward, at once; 0, no push, unless given
 */

/**
 * A bubble as read back.
 * @typedef {{ slot: number, x: number, y: number, z: number, radius: number, vx: number,
 *   vy: number, vz: number }} ParticleBubble
 */

/**
 * @param {GPUDevice} device
 * @param {import("./collide_stream.js").Dims} dims
 * @param {ParticleBubbleOptions & { flow: GPUBuffer, lift: GPUBuffer,
 *   heat: import("./liquid_heat.js").LiquidHeat, viscosity: number, diffusivity: number,
 *   latentHeat: number, densityShare: number,
 *   gravity: import("./collide_stream.js").Gravity }} options the fluid's flow field, lift
 *   buffer and heat, and what the bubbles share with the fluid
 */
export async function createParticleBubbles(device, dims, options) {
  const { sites, slotsPerSite, flow, lift, heat } = options;
  const slots = sites.length * slotsPerSite;
  const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST;
  // Two buffers: a step reads one and writes the other, so every slot sees the same bubbles.
  const buffers = [0, 1].map(() => device.createBuffer({ size: slots * BUBBLE_BYTES, usage }));
  const siteBuffer = device.createBuffer({ size: sites.length * 16, usage });
  device.queue.writeBuffer(siteBuffer, 0, new Float32Array(sites.flat()));
  const params = device.createBuffer({
    size: PARAMS_AT.size,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(
    params,
    0,
    uniformBytes(PARAMS, {
      nx: dims.nx,
      ny: dims.ny,
      nz: dims.nz,
      slots,
      slots_per_site: slotsPerSite,
      diffusivity: options.diffusivity,
      smallest: options.smallest,
      largest: options.largest,
      low: options.low,
      viscosity: options.viscosity,
      high: options.high,
      density_share: options.densityShare,
      gravity: gravityVector(options.gravity),
      boost: options.boost ?? 1,
      latent_heat: options.latentHeat,
      ripple: options.ripple ?? 0,
    }),
  );
  /** @param {string} name @param {ReadonlyArray<number>} values */
  const set = (name, values) =>
    device.queue.writeBuffer(params, PARAMS_AT.offsets[name], new Float32Array(values));

  const code = await (await fetchOwnFile(new URL("particle_bubbles.wgsl", import.meta.url))).text();
  const module = device.createShaderModule({ code });
  const [moving, lifting] = await Promise.all(
    ["move_bubbles", "lift_liquid"].map((entryPoint) =>
      device.createComputePipelineAsync({ layout: "auto", compute: { module, entryPoint } })
    ),
  );
  /**
   * @param {GPUComputePipeline} pipeline
   * @param {Array<[number, GPUBuffer]>} entries by binding
   */
  const bindGroup = (pipeline, entries) =>
    device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: entries.map(([binding, buffer]) => ({ binding, resource: { buffer } })),
    });
  /** A step's bind groups, by which buffer it reads. */
  const groups = [0, 1].map((from) => ({
    moving: bindGroup(moving, [
      [0, params],
      [1, buffers[from]],
      [2, buffers[1 - from]],
      [3, flow],
      [5, siteBuffer],
      // The temperature swaps its two fields in step with the bubbles.
      [6, heat.states[from]],
      [7, heat.taken],
    ]),
    lifting: bindGroup(lifting, [[0, params], [2, buffers[1 - from]], [4, lift]]),
  }));

  /**
   * Fill buffer 0, which the first step reads, with these bubbles, the other slots empty.
   * @param {ReadonlyArray<{ slot: number, x: number, y: number, z: number, radius: number }>} bubbles
   */
  const place = (bubbles) => {
    const data = new ArrayBuffer(slots * BUBBLE_BYTES);
    const floats = new Float32Array(data), seeds = new Uint32Array(data);
    // Each slot draws its own random numbers, from a start of its own.
    for (let i = 0; i < slots; i++) seeds[8 * i + 7] = Math.imul(i + 1, 2654435761) >>> 0;
    for (const b of bubbles) {
      if (!(b.slot >= 0 && b.slot < slots)) throw new Error(`there is no slot ${b.slot}`);
      floats.set([b.x, b.y, b.z, b.radius], 8 * b.slot);
    }
    device.queue.writeBuffer(buffers[0], 0, data);
  };
  place([]);

  return {
    slots,
    /** The two bubble buffers; after `steps` steps the current one is `buffers[steps % 2]`. */
    buffers,

    /**
     * Encode one step's two passes: reads buffer `steps % 2`, writes the other.
     * @param {GPUComputePassEncoder} pass @param {number} steps the steps taken before this one
     */
    encode(pass, steps) {
      const group = groups[steps % 2];
      pass.setPipeline(moving);
      pass.setBindGroup(0, group.moving);
      pass.dispatchWorkgroups(Math.ceil(slots / WORKGROUP));
      pass.setPipeline(lifting);
      pass.setBindGroup(0, group.lifting);
      pass.dispatchWorkgroups(Math.ceil(slots * LIFT_LAYERS / WORKGROUP));
    },

    place,

    /**
     * The bubbles alive after `steps` steps. Waits for submitted work.
     * @param {number} steps
     * @returns {Promise<ParticleBubble[]>}
     */
    async read(steps) {
      const f = new Float32Array(await readBytes(device, buffers[steps % 2]));
      /** @type {ParticleBubble[]} */
      const alive = [];
      for (let i = 0; i < slots; i++) {
        const [x, y, z, radius, vx, vy, vz] = f.subarray(8 * i, 8 * i + 7);
        if (radius > 0) alive.push({ slot: i, x, y, z, radius, vx, vy, vz });
      }
      return alive;
    },

    /** @param {number} value times the grid's gravity */
    setBoost(value) {
      set("boost", [value]);
    },

    /** @param {import("./collide_stream.js").Gravity} value the grid's gravity */
    setGravity(value) {
      set("gravity", gravityVector(value));
    },

    /** @param {number} value the liquid's kinematic viscosity */
    setViscosity(value) {
      set("viscosity", [value]);
    },

    destroy() {
      for (const buffer of [...buffers, siteBuffer, params]) buffer.destroy();
    },
  };
}

/** @typedef {Awaited<ReturnType<typeof createParticleBubbles>>} ParticleBubbles */
