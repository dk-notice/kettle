// Creates and dispatches the temperature update (temperature.wgsl), as a D3Q7 lattice or as a
// finite-difference field, and converts between the GPU's memory and the plain form
// src/reference/temperature.js uses, so tests can compare the two.

import { C, W } from "../physics/d3q19.js";
import { C7, CS2_7, omegaForDiffusivity, OPPOSITE7, Q7, W7 } from "../physics/d3q7.js";
import { fluidConstants } from "../physics/pseudopotential.js";
import { fetchOwnFile } from "./own_file.js";
import { readFloats } from "./readback.js";
import { dispatchSize, WORKGROUP } from "./collide_stream.js";
import { uniformBytes } from "./uniform_layout.js";
import {
  carried,
  divergence,
  gatherTwoBuffer,
  moments,
  relaxTemperature,
  storeTwoBuffer,
} from "./unrolled.js";

/** The two ways to update the temperature. @typedef {"d3q7" | "finite-difference"} Method */

/** @type {ReadonlyArray<Method>} */
export const METHODS = ["d3q7", "finite-difference"];

/** @typedef {{ nx: number, ny: number, nz: number }} Dims */

/**
 * How the finite-difference update conducts heat: the specific heat cv, and a conductivity
 * lambda + lambdaPerRho * rho. `lambda` alone is one conductivity for liquid and vapor;
 * `lambdaPerRho` alone is one diffusivity, lambdaPerRho / cv (Li et al. 2015, Sec. 3.1, use
 * lambdaPerRho = 0.028 with cv = 6).
 * @typedef {{ cv: number, lambda?: number, lambdaPerRho?: number }} Conduction
 */

/**
 * `Params` of temperature.wgsl, member by member in its order (tests/uniform_layout_test.js holds
 * the two together).
 * @type {import("./uniform_layout.js").Members}
 */
export const PARAMS = [
  ["nx", "u32"],
  ["ny", "u32"],
  ["nz", "u32"],
  ["cells", "u32"],
  ["omega", "f32"],
  ["cv", "f32"],
  ["lambda", "f32"],
  ["lambda_per_rho", "f32"],
  ["r", "f32"],
  ["a", "f32"],
  ["b", "f32"],
  ["kappa", "f32"],
  ["tc", "f32"],
  ["t_reference", "f32"],
];

/** In a `solid` map: a wall held at the temperature its cell was uploaded with. */
export const HELD = 1;
/** In a `solid` map: a wall no heat crosses. */
export const INSULATING = 2;
/**
 * Not a wall: a cell of fluid at the open edge, kept at the temperature it was uploaded with, for
 * fluid to leave through or come in at (createHeatedFluid's `openEdgeDensity`).
 */
export const OPEN = 3;

/**
 * The temperature's wall mask of every cell, as temperature.wgsl reads it: bit i - 1 (i from 1 to
 * 18, the directions of D3Q19, the six along the axes first), the neighbour that way is solid;
 * bit 20 + k (k from 0 to 5: +x, -x, +y, -y, +z, -z), it is insulating; bit 31, the cell itself
 * keeps its temperature (solid, or at the open edge, which is no wall to its neighbours). Its
 * own, not the flow's (walls.js): heat needs to know which kind of wall. Heat
 * crosses the six faces only; the diagonal neighbours are for the latent heat's div u.
 * @param {Dims} dims @param {ArrayLike<number>} solid 0, HELD, INSULATING or OPEN a cell
 * @returns {Uint32Array}
 */
function heatWalls({ nx, ny, nz }, solid) {
  const cells = nx * ny * nz;
  if (solid.length !== cells) throw new Error("the solid map needs one value a cell");
  const mask = new Uint32Array(cells);
  for (let n = 0; n < cells; n++) {
    const x = n % nx, y = Math.floor(n / nx) % ny, z = Math.floor(n / (nx * ny));
    let m = solid[n] ? 1 << 31 : 0;
    C.slice(1).forEach(([dx, dy, dz], k) => {
      const there =
        solid[(x + dx + nx) % nx + nx * ((y + dy + ny) % ny + ny * ((z + dz + nz) % nz))];
      if (there && there !== OPEN) m |= 1 << k;
      // The first six directions are the ones along the axes.
      if (there === INSULATING && k < 6) m |= 1 << (20 + k);
    });
    mask[n] = m >>> 0;
  }
  return mask;
}

/**
 * The heat a step of the finite-difference update carries out of held walls into the fluid, from
 * the state the step starts from: over each face between a fluid cell and a counted wall cell,
 * the conductivity of the fluid there times twice the difference in temperature, as the wall
 * stands halfway between the cells (`neighbour` in temperature.wgsl). Negative: the walls take
 * heat.
 * @param {Dims} dims
 * @param {Conduction} conduction
 * @param {ArrayLike<number>} solid the map the temperature was made with
 * @param {ArrayLike<number>} rho density per cell
 * @param {ArrayLike<number>} T temperature per cell
 * @param {(n: number) => boolean} counted which of the HELD cells to count, by cell
 * @returns {number} heat a step, summed over the faces
 */
export function heatFromWalls(dims, conduction, solid, rho, T, counted) {
  const { lambda = 0, lambdaPerRho = 0 } = conduction;
  let heat = 0;
  for (let n = 0; n < solid.length; n++) {
    if (solid[n] !== HELD || !counted(n)) continue;
    for (let i = 1; i < Q7; i++) {
      const fluid = neighbour(dims, n, i);
      if (solid[fluid] === 0) {
        heat += (lambda + lambdaPerRho * rho[fluid]) * 2 * (T[n] - T[fluid]);
      }
    }
  }
  return heat;
}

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
    divergence(C, W),
    carried(C, W),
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
 * A temperature field on the GPU, carried by a flow field and conducted through it.
 * @param {GPUDevice} device
 * @param {Dims} dims grid size; edges wrap round (periodic)
 * @param {Method} method
 * @param {object} options
 * @param {number} [options.kappa] one thermal diffusivity everywhere (lattice units): D3Q7's only
 *   way, and for the finite-difference update short for `conduction: { cv: 1, lambdaPerRho: kappa }`
 * @param {Conduction} [options.conduction] finite difference only, in place of `kappa`
 * @param {GPUBuffer} [options.flow] the flow field to read, vec4f(u, rho) per cell, from a forced
 *   collide-and-stream lattice; without one, the temperature gets its own, at rest with density 1.
 *   The finite-difference update divides by the density, so every cell that is fluid here must
 *   hold one: the lattice must have run a step first (it writes the field as it steps, and
 *   never in its solid cells), or the temperature is lost to a division by zero.
 * @param {ArrayLike<number>} [options.solid] finite difference only: 0 where a cell is fluid,
 *   and where it is solid (the same cells the flow is given) HELD, a wall held at the
 *   temperature the cell was uploaded with, or INSULATING; or OPEN, fluid held at the
 *   temperature it was uploaded with
 * @param {number} [options.reference] finite difference only: a temperature in the middle of
 *   those expected; 0 unless given. The GPU holds each temperature less this, which keeps
 *   float32 rounding from stalling slow conduction: a step adds a change to the stored number,
 *   and a change under half its last digit is lost.
 * @param {import("../physics/peng_robinson.js").Fluid} [options.latentHeat] finite difference
 *   only: the fluid whose equation of state gives the update its latent-heat term, so fluid that
 *   expands cools and fluid that is squeezed warms; the fluid of the lattice whose flow field
 *   is read. Without one, no latent heat.
 */
export async function createTemperature(
  device,
  dims,
  method,
  { kappa, conduction, flow, solid, reference = 0, latentHeat },
) {
  const cells = dims.nx * dims.ny * dims.nz;
  const lattice = method === "d3q7";
  if (lattice && (conduction || solid || reference !== 0 || latentHeat)) {
    throw new Error(
      "the D3Q7 temperature takes only kappa, and has no walls, reference or latent heat",
    );
  }
  if ((kappa === undefined) === (conduction === undefined)) {
    throw new Error("the temperature needs kappa or conduction, one of them");
  }
  const { cv, lambda = 0, lambdaPerRho = 0 } = conduction ??
    { cv: 1, lambdaPerRho: /** @type {number} */ (kappa) };
  // A face conducts with the harmonic mean of two cells' conductivities, which is 0/0 if both
  // are zero.
  if (!lattice && !(cv > 0 && lambda >= 0 && lambdaPerRho >= 0 && lambda + lambdaPerRho > 0)) {
    throw new Error(
      "the finite-difference temperature needs cv and a conductivity above zero; got " +
        `cv ${cv}, lambda ${lambda}, lambdaPerRho ${lambdaPerRho}`,
    );
  }
  if (flow && flow.size < cells * 16) {
    throw new Error(`the flow field holds ${flow.size} bytes; ${cells} cells need ${cells * 16}`);
  }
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
  if (ownFlow) {
    // At rest with density 1: the conduction divides by the density.
    const rest = new Float32Array(cells * 4);
    for (let n = 0; n < cells; n++) rest[4 * n + 3] = 1;
    device.queue.writeBuffer(ownFlow, 0, rest);
  }
  // Always bound for the finite-difference update, which reads it only with walls.
  const mask = lattice ? null : storage(solid ? cells * 4 : 4);
  if (mask && solid) device.queue.writeBuffer(mask, 0, heatWalls(dims, solid));

  const bytes = uniformBytes(PARAMS, {
    nx: dims.nx,
    ny: dims.ny,
    nz: dims.nz,
    cells,
    omega: lattice ? omegaForDiffusivity(/** @type {number} */ (kappa)) : 0,
    cv,
    lambda,
    lambda_per_rho: lambdaPerRho,
    ...(latentHeat
      ? { ...fluidConstants(latentHeat), b: latentHeat.b, t_reference: reference }
      : {}),
  });
  const params = device.createBuffer({
    size: bytes.byteLength,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(params, 0, bytes);

  const module = device.createShaderModule({ code: await shaderSource() });
  const pipeline = await device.createComputePipelineAsync({
    layout: "auto",
    compute: lattice ? { module, entryPoint: "d3q7" } : {
      module,
      entryPoint: "finite_difference",
      constants: { WALLS: solid ? 1 : 0, LATENT: latentHeat ? 1 : 0 },
    },
  });
  const bindGroups = [0, 1].map((p) =>
    device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        [0, params],
        [3, flowBuffer],
        ...(lattice
          ? [[1, states[p]], [2, states[1 - p]], [5, temperatureOut]]
          : [[4, states[p]], [5, states[1 - p]], [6, mask]]),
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
      (ownFlow?.size ?? 0) + (mask?.size ?? 0),
    /** The flow field read, for tests to fill when the temperature has its own. */
    flow: flowBuffer,
    /** What the GPU holds each temperature less (finite difference; 0 for D3Q7). */
    reference,
    /**
     * Finite difference only: the two fields the update swaps between, each temperature less
     * `reference`; step s reads states[s % 2] and writes the other. For a lattice whose pressure
     * follows the temperature (followTemperature in collide_stream.js).
     */
    states: lattice ? null : states,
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
     * temperature T[n] for the finite-difference update, a held wall's cell being the wall's.
     * @param {Float32Array} state
     */
    upload(state) {
      steps = 0;
      if (!lattice) {
        device.queue.writeBuffer(current(), 0, state.map((t) => t - reference));
        return;
      }
      const memory = new Float32Array(cells * Q7);
      for (let i = 0; i < Q7; i++) {
        for (let n = 0; n < cells; n++) memory[memoryIndex(dims, n, i)] = state[i * cells + n];
      }
      device.queue.writeBuffer(current(), 0, memory);
    },

    /**
     * Finite difference only: set the temperature of `count` cells in a row along x, starting at
     * cell `first`, for the steps submitted after this call. For a held wall's cells, which keep
     * what they are given (a heater turned up or down); a fluid cell would only be nudged.
     * @param {number} first @param {number} count @param {number} T
     */
    setHeld(first, count, T) {
      if (lattice) throw new Error("only the finite-difference temperature has held walls");
      const row = new Float32Array(count).fill(T - reference);
      // Both fields: a solid cell copies its own from the one read to the one written, but the
      // fluid next to it reads whichever is current.
      for (const state of states) device.queue.writeBuffer(state, first * 4, row);
    },

    /** Start again from temperature 1 everywhere, walls held at 1 too. */
    fillRest() {
      steps = 0;
      const row = new Float32Array(cells);
      for (let i = 0; i < valuesPerCell; i++) {
        row.fill(lattice ? W7[i] : 1 - reference);
        device.queue.writeBuffer(current(), i * cells * 4, row);
      }
    },

    /**
     * The current state, in the form upload takes. Waits for submitted work. With a reference,
     * adding it back rounds each temperature to float32 again.
     * @returns {Promise<Float32Array>}
     */
    async read() {
      const memory = await readFloats(device, current());
      if (!lattice) return memory.map((t) => t + reference);
      const g = new Float32Array(cells * Q7);
      for (let i = 0; i < Q7; i++) {
        for (let n = 0; n < cells; n++) g[i * cells + n] = memory[memoryIndex(dims, n, i)];
      }
      return g;
    },

    destroy() {
      for (const b of [...states, temperatureOut, ownFlow, mask, params]) b?.destroy();
    },
  };
}

/** @typedef {Awaited<ReturnType<typeof createTemperature>>} Temperature */
