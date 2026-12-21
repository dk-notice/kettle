// Creates and dispatches Kettle's phase-field kernels (phase_field.wgsl): two fluids that do not
// mix, on two D3Q19 lattices streamed in place, in a box that wraps round unless walls close it.

import { C, Q, W } from "../physics/d3q19.js";
import { dispatchSize, gravityVector, memoryIndex, WORKGROUP } from "./collide_stream.js";
import { fetchOwnFile } from "./own_file.js";
import { createLiquidHeat } from "./liquid_heat.js";
import { createParticleBubbles } from "./particle_bubbles.js";
import { readFloats } from "./readback.js";
import {
  esotericPull,
  moments,
  phiStencil,
  relaxPhaseField,
  relaxPhaseFieldFlow,
  secondMoments,
} from "./unrolled.js";
import { SELF_SOLID, wallMask } from "./walls.js";

/** @typedef {import("./collide_stream.js").Dims} Dims */

/**
 * @typedef {object} PhaseFieldOptions
 * @property {number} viscosity the liquid's kinematic viscosity
 * @property {number} [gasViscosity] the gas's; the liquid's unless given
 * @property {number} surfaceTension
 * @property {number} [width] the boundary's width in cells, 4 unless given
 * @property {number} [mobility] how fast the boundary is pulled back to its width, 0.03 unless
 *   given
 * @property {number} [rhoLiquid] 1 unless given
 * @property {number} [rhoGas] 0.01 unless given
 * @property {import("./collide_stream.js").Gravity} [gravity] none unless given
 * @property {number} [surfaceZ] the height in cells of the pool's surface at rest: gravity is
 *   applied as buoyancy from the liquid's density below it and from the gas's above
 *   (phase_field.wgsl); 0, the gas's everywhere, unless given
 * @property {ArrayLike<number>} [solid] 1 where a cell is solid; no walls unless given
 * @property {import("./particle_bubbles.js").ParticleBubbleOptions} [particles] bubbles too small
 *   for the grid, as points that rise through the liquid and push it; none unless given. They
 *   need `heat`, which they form from, grow by and shrink by.
 * @property {import("./liquid_heat.js").LiquidHeatOptions} [heat] the liquid's temperature; none
 *   unless given
 */

/** Byte offsets in the kernels' Params of the values that can change while it runs. */
const TAU_OFFSET = 16;
const SIGMA_OFFSET = 24;
const GRAVITY_OFFSET = 48;
const EXPANSION_OFFSET = 60;

/**
 * Two immiscible fluids on the GPU.
 * @param {GPUDevice} device
 * @param {Dims} dims
 * @param {PhaseFieldOptions} options
 */
export async function createPhaseField(device, dims, options) {
  const {
    viscosity,
    gasViscosity = viscosity,
    surfaceTension,
    width = 4,
    mobility = 0.03,
    rhoLiquid = 1,
    rhoGas = 0.01,
    gravity = 0,
    surfaceZ = 0,
    solid,
    particles: particleOptions,
    heat: heatOptions,
  } = options;
  const cells = dims.nx * dims.ny * dims.nz;
  const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST;
  /** @param {number} size */
  const storage = (size) => device.createBuffer({ size, usage });
  const flowLattice = storage(cells * Q * 4);
  const phaseLattice = storage(cells * Q * 4);
  const phi = storage(cells * 4);
  const flow = storage(cells * 16);
  const mask = solid ? wallMask(dims, solid) : null;
  const walls = storage(mask ? cells * 4 : 4);
  if (mask) device.queue.writeBuffer(walls, 0, mask);
  const lift = storage(particleOptions ? cells * 4 : 4);
  // Bound in place of the temperature in a fluid without one: the flow pass never reads it.
  const noTemperature = storage(4);
  const heat = heatOptions
    ? await createLiquidHeat(device, dims, { ...heatOptions, flow, solid })
    : null;
  if (particleOptions && !(heat && heatOptions)) {
    throw new Error("particle bubbles need the liquid's heat");
  }
  const particles = particleOptions && heat && heatOptions
    ? await createParticleBubbles(device, dims, {
      ...particleOptions,
      flow,
      lift,
      heat,
      diffusivity: heatOptions.diffusivity,
      latentHeat: heatOptions.latentHeat,
      viscosity,
      densityShare: 1 - rhoGas / rhoLiquid,
      gravity,
    })
    : null;
  /** @param {number} n @returns {boolean} */
  const isSolid = (n) => mask !== null && (mask[n] & SELF_SOLID) !== 0;

  const params = device.createBuffer({
    size: 64,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const data = new ArrayBuffer(64);
  new Uint32Array(data, 0, 4).set([dims.nx, dims.ny, dims.nz, cells]);
  new Float32Array(data, 16, 8).set([
    3 * viscosity,
    3 * gasViscosity,
    surfaceTension,
    width,
    1 / (3 * mobility + 0.5),
    rhoLiquid,
    rhoGas,
    surfaceZ,
  ]);
  new Float32Array(data, GRAVITY_OFFSET, 3).set(gravityVector(gravity));
  new Float32Array(data, EXPANSION_OFFSET, 1).set([heatOptions?.expansion ?? 0]);
  device.queue.writeBuffer(params, 0, data);

  /** @param {string} file @returns {Promise<string>} */
  const wgsl = async (file) => await (await fetchOwnFile(new URL(file, import.meta.url))).text();
  const code = [
    "alias Pop = f32;",
    `const WORKGROUP: u32 = ${WORKGROUP}u;`,
    await wgsl("cell.wgsl"),
    esotericPull(C, "flow_lattice", "_flow"),
    esotericPull(C, "phase_lattice", "_phase"),
    moments(C),
    secondMoments(C),
    phiStencil(C, W),
    relaxPhaseFieldFlow(C, W),
    relaxPhaseField(C, W),
    await wgsl("phase_field.wgsl"),
  ].join("\n\n");
  const module = device.createShaderModule({ code });
  /** @param {string} entryPoint @param {number} parity */
  const pipeline = (entryPoint, parity) =>
    device.createComputePipelineAsync({
      layout: "auto",
      compute: {
        module,
        entryPoint,
        constants: {
          WALLS: mask ? 1 : 0,
          EVEN: 1 - parity,
          ...(entryPoint === "flow_step"
            ? { PARTICLES: particles ? 1 : 0, HEAT: heat ? 1 : 0 }
            : {}),
        },
      },
    });
  /** @param {GPUComputePipeline} pipe @param {Array<[number, GPUBuffer]>} entries */
  const bindGroup = (pipe, entries) =>
    device.createBindGroup({
      layout: pipe.getBindGroupLayout(0),
      entries: [[0, params], ...entries].map(([binding, buffer]) => ({
        binding: /** @type {number} */ (binding),
        resource: { buffer: /** @type {GPUBuffer} */ (buffer) },
      })),
    });
  /** Per step parity: the three passes of a step, in dispatch order. */
  const stepPasses = await Promise.all([0, 1].map(async (parity) => {
    const [phiPipe, flowPipe, phasePipe] = await Promise.all(
      ["phi_pass", "flow_step", "phase_step"].map((entry) => pipeline(entry, parity)),
    );
    /** @type {Array<[GPUComputePipeline, GPUBindGroup]>} */
    const passes = [
      [phiPipe, bindGroup(phiPipe, [[2, phaseLattice], [4, phi], [6, walls]])],
      [
        flowPipe,
        bindGroup(flowPipe, [
          [1, flowLattice],
          [3, phi],
          [5, flow],
          [6, walls],
          [7, lift],
          // The temperature the heat pass of this parity's step reads.
          [8, heat ? heat.states[parity] : noTemperature],
        ]),
      ],
      [phasePipe, bindGroup(phasePipe, [[2, phaseLattice], [3, phi], [5, flow], [6, walls]])],
    ];
    return passes;
  }));
  const [groupsX, groupsY] = dispatchSize(cells);
  let steps = 0;

  return {
    dims,
    cells,
    /** Bytes of GPU memory the two lattices and their fields take. */
    bytes: flowLattice.size + phaseLattice.size + phi.size + flow.size + (mask ? walls.size : 0) +
      (particles ? lift.size + 2 * particles.buffers[0].size : 0) + (heat?.bytes ?? 0),
    /** Velocity and phase field, vec4f(u, phi) a cell, for the renderer to read. Solid cells
     * hold zeros. */
    flow,
    /** The particle bubbles, if the fluid has them: read with `readParticles`. */
    particles,
    /** The liquid's temperature, if the fluid has one: read with `readTemperature`. */
    heat,
    /** The buffer holding the particle bubbles as of the last step; null without them. */
    get particleBuffer() {
      return particles ? particles.buffers[steps % 2] : null;
    },
    /** The buffer holding the liquid's temperature as of the last step; null without one. */
    get temperatureBuffer() {
      return heat ? heat.states[steps % 2] : null;
    },
    /** Steps encoded so far. */
    get steps() {
      return steps;
    },

    /**
     * Encode `count` steps into a compute pass. The step count advances now, so the pass must be
     * submitted.
     * @param {GPUComputePassEncoder} pass @param {number} count
     */
    encode(pass, count) {
      for (let k = 0; k < count; k++) {
        // The bubbles move in last step's flow and leave their lift for this step's.
        particles?.encode(pass, steps);
        for (const [pipe, group] of stepPasses[steps % 2]) {
          pass.setPipeline(pipe);
          pass.setBindGroup(0, group);
          pass.dispatchWorkgroups(groupsX, groupsY);
        }
        // The heat is carried by this step's flow, less what the bubbles took.
        heat?.encode(pass, steps);
        steps++;
      }
    },

    /** @param {import("./collide_stream.js").Gravity} value for the steps submitted after */
    setGravity(value) {
      device.queue.writeBuffer(params, GRAVITY_OFFSET, new Float32Array(gravityVector(value)));
      particles?.setGravity(value);
    },

    /**
     * How much lighter warm liquid is, for the steps submitted after.
     * @param {number} value a share of the two fluids' difference in density, a degree
     */
    setExpansion(value) {
      device.queue.writeBuffer(params, EXPANSION_OFFSET, new Float32Array([value]));
    },

    /** @param {number} value for the steps submitted after */
    setSurfaceTension(value) {
      device.queue.writeBuffer(params, SIGMA_OFFSET, new Float32Array([value]));
    },

    /**
     * Change the viscosities, for the steps submitted after.
     * @param {number} liquid @param {number} [gas] the liquid's unless given
     */
    setViscosity(liquid, gas = liquid) {
      device.queue.writeBuffer(params, TAU_OFFSET, new Float32Array([3 * liquid, 3 * gas]));
      particles?.setViscosity(liquid);
    },

    /**
     * Start again, at rest, from a phase field and a normalized pressure p / (rho cs²) per cell.
     * Solid cells' values are ignored. No particle bubbles unless given; liquid with a
     * temperature starts at `temperature`, boiling unless given.
     * @param {Float32Array} phiStart @param {Float32Array} [pressure] zero unless given
     * @param {Parameters<import("./particle_bubbles.js").ParticleBubbles["place"]>[0]} [bubbles]
     * @param {number | Float32Array} [temperature] in degrees above boiling, everywhere or a cell
     */
    upload(phiStart, pressure, bubbles = [], temperature = 0) {
      steps = 0;
      heat?.start(temperature);
      if (particles) {
        particles.place(bubbles);
        device.queue.writeBuffer(lift, 0, new Int32Array(cells));
      }
      const flowMemory = new Float32Array(cells * Q);
      const phaseMemory = new Float32Array(cells * Q);
      const flowStart = new Float32Array(cells * 4);
      for (let n = 0; n < cells; n++) {
        if (isSolid(n)) continue;
        flowStart[4 * n + 3] = phiStart[n];
        // At rest the flow's populations are their weights times p*, and the phase field's,
        // stored less their weights, their weights times phi - 1.
        for (let i = 0; i < Q; i++) {
          const at = memoryIndex("esoteric-pull", dims, 0, n, i, mask);
          if (pressure) flowMemory[at] = W[i] * pressure[n];
          phaseMemory[at] = W[i] * (phiStart[n] - 1);
        }
      }
      device.queue.writeBuffer(flowLattice, 0, flowMemory);
      device.queue.writeBuffer(phaseLattice, 0, phaseMemory);
      // So the renderer has the phase field before the first step.
      device.queue.writeBuffer(flow, 0, flowStart);
    },

    /**
     * Velocity and phase field of every cell, [ux, uy, uz, phi] at 4n, as of the last step's
     * start; zeros in solid cells. Waits for submitted work.
     * @returns {Promise<Float32Array>}
     */
    async readFlow() {
      return await readFloats(device, flow);
    },

    /**
     * The normalized pressure p / (rho cs²) of every cell, after the last step; zero in solid
     * cells. Waits for submitted work.
     * @returns {Promise<Float32Array>}
     */
    async readPressure() {
      const memory = await readFloats(device, flowLattice);
      const pressure = new Float32Array(cells);
      for (let n = 0; n < cells; n++) {
        if (isSolid(n)) continue;
        for (let i = 0; i < Q; i++) {
          pressure[n] += memory[memoryIndex("esoteric-pull", dims, steps, n, i, mask)];
        }
      }
      return pressure;
    },

    /**
     * The particle bubbles alive after the last step; none if the fluid has none. Waits for
     * submitted work.
     * @returns {Promise<import("./particle_bubbles.js").ParticleBubble[]>}
     */
    async readParticles() {
      return particles ? await particles.read(steps) : [];
    },

    /**
     * The liquid's temperature in every cell after the last step, in degrees above boiling; it
     * means something only in liquid. Null if the fluid has none. Waits for submitted work.
     * @returns {Promise<Float32Array | null>}
     */
    async readTemperature() {
      return heat ? await heat.read(steps) : null;
    },

    destroy() {
      particles?.destroy();
      heat?.destroy();
      for (
        const buffer of [
          flowLattice,
          phaseLattice,
          phi,
          flow,
          walls,
          lift,
          noTemperature,
          params,
        ]
      ) {
        buffer.destroy();
      }
    },
  };
}

/** @typedef {Awaited<ReturnType<typeof createPhaseField>>} PhaseField */
