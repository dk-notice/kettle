// A fluid that feels its temperature: a D3Q19 lattice (collide_stream.js) whose pressure follows
// a temperature field, each cell its own, and the finite-difference temperature (temperature.js)
// that the lattice's flow carries, made together and stepped in turn.
//
// One step is the lattice's, then the temperature's. The lattice's density and wall passes read
// the temperature as it stands, T(t), into the equation of state; its collision writes the
// velocity and density to the flow field; the temperature update then reads that field and T(t),
// and writes T(t + 1). So the temperature never divides by a density the lattice has not written
// (docs/features/temperature.md, "Known limits").
//
// Both are given the same solid map, so a cell is a wall for the flow exactly where it is one for
// the heat.
//
// The temperature has its latent-heat term, from the lattice's own fluid: liquid that evaporates
// takes heat with it, and vapor that condenses gives it back.

import { createCollideStream } from "./collide_stream.js";
import { createTemperature, OPEN } from "./temperature.js";

/**
 * @typedef {object} HeatedFluidOptions
 * @property {Omit<import("./collide_stream.js").CollideStreamOptions,
 *   "solid" | "openEdge" | "temperatureField" | "phase"> & { phase: import("../physics/pseudopotential.js").Phase }} flow
 *   the lattice's options. `phase.temperature` is the reference: a temperature in the middle of
 *   those expected, which the GPU holds each cell's temperature less
 *   (docs/features/temperature.md, "Decisions").
 * @property {import("./temperature.js").Conduction} conduction the specific heat and conductivity
 * @property {ArrayLike<number>} [solid] 0 where a cell is fluid; where it is solid, HELD (a wall
 *   at the temperature its cell was uploaded with) or INSULATING, from temperature.js; or OPEN, fluid
 *   at the open edge, kept at the temperature its cell was uploaded with. One map for the flow
 *   and the heat. Leave out for no walls and no open edge.
 * @property {number} [openEdgeDensity] the density OPEN cells are held at, so with their
 *   temperature their pressure is: fluid leaves or comes in there. Needed with OPEN cells.
 * @property {boolean} [latentHeat] false leaves the latent-heat term out of the temperature
 *   update, so the fluid feels its temperature but evaporating and condensing move no heat: for
 *   checks of the pressure alone. True unless given.
 */

/**
 * @param {GPUDevice} device
 * @param {import("./collide_stream.js").Dims} dims
 * @param {import("./collide_stream.js").Scheme} scheme
 * @param {HeatedFluidOptions} options
 */
export async function createHeatedFluid(
  device,
  dims,
  scheme,
  { flow, conduction, solid, openEdgeDensity, latentHeat = true },
) {
  const kinds = solid ? Array.from(solid) : [];
  const open = kinds.some((kind) => kind === OPEN);
  if (open !== (openEdgeDensity !== undefined)) {
    throw new Error("an open edge needs OPEN cells and openEdgeDensity, both");
  }
  // To the flow the open edge is fluid, so without other walls it has none.
  const walls = kinds.some((kind) => kind && kind !== OPEN)
    ? kinds.map((kind) => (kind && kind !== OPEN ? 1 : 0))
    : undefined;
  const lattice = await createCollideStream(device, dims, scheme, {
    ...flow,
    solid: walls,
    openEdge: openEdgeDensity === undefined
      ? undefined
      : { cells: kinds.map((kind) => (kind === OPEN ? 1 : 0)), rho: openEdgeDensity },
    temperatureField: true,
  });
  const heat = await createTemperature(device, dims, "finite-difference", {
    conduction,
    flow: /** @type {GPUBuffer} */ (lattice.flow),
    solid,
    reference: flow.phase.temperature,
    latentHeat: latentHeat ? flow.phase.fluid : undefined,
  });
  lattice.followTemperature(/** @type {GPUBuffer[]} */ (heat.states));

  return {
    dims,
    /** The flow's lattice: read its populations and change its forces here, but step and upload
     * through the heated fluid, which keeps the two in turn (encode refuses otherwise). */
    lattice,
    /** The temperature: read it here; upload through the heated fluid. */
    heat,
    /** Bytes of GPU memory both take. */
    bytes: lattice.bytes + heat.bytes,
    /** Steps encoded so far. */
    get steps() {
      return lattice.steps;
    },

    /**
     * Encode `count` steps into a compute pass; they take effect when it is submitted.
     * @param {GPUComputePassEncoder} pass @param {number} count
     */
    encode(pass, count) {
      // The lattice finds the temperature's current buffer by its own step count: one of the two
      // started again without the other would have it read the buffer of the step before.
      if (lattice.steps !== heat.steps) {
        throw new Error(
          `the lattice is at step ${lattice.steps} and the temperature at ${heat.steps}: ` +
            "upload both through the heated fluid",
        );
      }
      for (let k = 0; k < count; k++) {
        lattice.encode(pass, 1);
        heat.encode(pass, 1);
      }
    },

    /**
     * Start again from the given state.
     * @param {Float32Array} f post-stream populations, f[i * cells + n]
     * @param {Float32Array} T temperature per cell; a held wall's cell holds the wall's
     */
    upload(f, T) {
      lattice.upload(f);
      heat.upload(T);
    },

    destroy() {
      lattice.destroy();
      heat.destroy();
    },
  };
}

/** @typedef {Awaited<ReturnType<typeof createHeatedFluid>>} HeatedFluid */
