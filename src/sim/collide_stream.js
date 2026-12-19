// Creates and dispatches the D3Q19 collide-and-stream kernels (collide_stream.wgsl) in either
// streaming scheme, with the BGK or the cascaded collision, with or without the pseudopotential
// force, gravity, an external force field and walls, stored in 32 or 16 bits. Converts
// between their memory layouts and plain post-stream populations (the form
// src/reference/collide_stream.js uses), so tests can compare the two.

import { ratesFor, viscosityOf } from "../physics/cascaded.js";
import { C, OPPOSITE, Q, W } from "../physics/d3q19.js";
import { fluidConstants, G, pressureConstants } from "../physics/pseudopotential.js";
import { wettingSlope } from "../physics/wetting.js";
import { fetchOwnFile } from "./own_file.js";
import { readBytes } from "./readback.js";
import {
  esotericPull,
  gatherTwoBuffer,
  interaction,
  moments,
  relaxCascaded,
  relaxFlow,
  storeTwoBuffer,
  wallDirections,
} from "./unrolled.js";
import { uniformBytes, uniformLayout } from "./uniform_layout.js";
import { AT_EDGE, SELF_SOLID, wallMask } from "./walls.js";

/** The two streaming schemes. @typedef {"two-buffer" | "esoteric-pull"} Scheme */

/** @type {ReadonlyArray<Scheme>} */
export const SCHEMES = ["two-buffer", "esoteric-pull"];

/**
 * How populations are stored. 16-bit storage (WebGPU's optional "shader-f16") halves the memory
 * traffic, but can't hold mass to the precision the physics needs: it is measured for speed only.
 * @typedef {"f32" | "f16"} Precision
 */

export const WORKGROUP = 64;
/** WebGPU's limit on workgroups along one dispatch dimension. */
const MAX_GROUPS_PER_DIMENSION = 65535;

/**
 * The two collisions: BGK, a stand-in kept for speed comparisons, and the cascaded collision
 * (Fei, Luo & Li 2018) the simulation uses.
 * @typedef {"bgk" | "cascaded"} Collision
 */

/** @typedef {{ nx: number, ny: number, nz: number }} Dims */

/**
 * A contact angle in degrees, one for every wall or one a cell (only solid cells' are read): a
 * fixed angle, or a hysteresis window, `receding` ≤ `advancing`, inside which the wall keeps
 * whatever angle the interface meets it at (docs/features/contact-angle.md).
 * @typedef {number | ArrayLike<number> | { receding: number | ArrayLike<number>,
 *   advancing: number | ArrayLike<number> }} ContactAngle
 */

/**
 * Gravity, in lattice units: a number g pulls along -z; [gx, gy, gz] is the acceleration in any
 * direction (sideways pushes a droplet along a floor).
 * @typedef {number | ReadonlyArray<number>} Gravity
 */

/**
 * Gravity as its acceleration vector.
 * @param {Gravity} gravity @returns {[number, number, number]}
 */
export function gravityVector(gravity) {
  if (typeof gravity === "number") return [0, 0, -gravity];
  if (gravity.length !== 3) throw new Error("gravity as a vector needs three components");
  return [gravity[0], gravity[1], gravity[2]];
}

/**
 * @typedef {object} CollideStreamOptions
 * @property {number} omega shear relaxation rate, 1/tau: viscosity (1/omega - 1/2) / 3
 * @property {Collision} [collision] "cascaded" unless given
 * @property {Partial<Omit<import("../physics/cascaded.js").Rates, "shear">>} [rates] the cascaded
 *   collision's bulk, third- and fourth-moment rates, 1 unless given
 * @property {import("../physics/pseudopotential.js").Phase} [phase] the fluid, temperature and
 *   sigma of the pseudopotential force; leave out for no force (and no density pass). Sigma
 *   acts in the cascaded collision only.
 * @property {Float32Array} [external] an external force per cell, [fx, fy, fz, unused] at cell n
 *   from 4n, times a scale (setExternalScale, 1 at first); leave out for none
 * @property {Gravity} [gravity] applied as buoyancy, (rho - rho_mean) g, with rho_mean the mean
 *   density of the fluid cells when the state was uploaded; can be changed later (setGravity);
 *   leave out for none
 * @property {number} [buoyancyReference] the density buoyancy is measured from, in place of the
 *   fluid's mean: with the vapor's density, the vapor feels no gravity and a sealed column's
 *   vapor is not pressed against its ceiling (docs/features/walls-and-gravity.md)
 * @property {ArrayLike<number>} [solid] 1 where a cell is solid, 0 where it is fluid; leave out
 *   for no walls. Walls are halfway bounce-back.
 * @property {ContactAngle} [contactAngle] the angle, in degrees, at which a liquid-vapor
 *   interface meets the walls; 90 unless given. Needs `solid` and `phase`.
 * @property {boolean} [temperatureField] the pressure follows a temperature field, each cell its
 *   own, in place of one temperature for the grid: `phase.temperature` is then the reference the
 *   field's values are held less (src/sim/temperature.js), and the lattice steps only once
 *   followTemperature() has given it the field. Use createHeatedFluid (src/sim/heated_fluid.js),
 *   which makes both and steps them together. Needs `phase`.
 * @property {import("../physics/cascaded.js").VaporViscosity} [vaporViscosity] a viscosity for
 *   the vapor apart from the liquid's, which `omega` then is; the viscosity follows the density
 *   between the two. Leave out for one viscosity everywhere.
 * @property {{ cells: ArrayLike<number>, rho: number }} [openEdge] fluid cells (1 a cell there, 0
 *   elsewhere) held at the density `rho` while their velocity stays their own, so fluid leaves
 *   the grid or comes in there: an edge at constant pressure. Mass is then not conserved.
 * @property {Precision} [precision] "f32" unless given; "f16" needs the device's "shader-f16"
 */

/**
 * `Params` of collide_stream.wgsl, member by member in its order
 * (tests/uniform_layout_test.js holds the two together).
 * @type {import("./uniform_layout.js").Members}
 */
export const PARAMS = [
  ["nx", "u32"],
  ["ny", "u32"],
  ["nz", "u32"],
  ["cells", "u32"],
  ["omega", "f32"],
  ["g", "f32"],
  ["omega_bulk", "f32"],
  ["omega_third", "f32"],
  ["omega_fourth", "f32"],
  ["external_scale", "f32"],
  ["rt", "f32"],
  ["a_alpha", "f32"],
  ["b", "f32"],
  ["sigma", "f32"],
  ["rho_mean", "f32"],
  ["r", "f32"],
  ["a", "f32"],
  ["kappa", "f32"],
  ["tc", "f32"],
  ["t_reference", "f32"],
  ["nu_vapor", "f32"],
  ["nu_per_rho", "f32"],
  ["rho_vapor", "f32"],
  ["rho_liquid", "f32"],
  ["rho_edge", "f32"],
  ["gravity", "vec3f"],
];
const PARAMS_AT = uniformLayout(PARAMS);

/**
 * The WGSL source: the stored type and the per-direction functions written in front of the
 * kernels, generated from the velocity set in src/physics/d3q19.js so the GPU and the CPU
 * reference share one definition.
 * @param {Precision} precision @param {Collision} collision
 * @returns {Promise<string>}
 */
async function shaderSource(precision, collision) {
  const prelude = [
    precision === "f16" ? "enable f16;\nalias Pop = f16;" : "alias Pop = f32;",
    `const WORKGROUP: u32 = ${WORKGROUP}u;`,
    await wgsl("cell.wgsl"),
    gatherTwoBuffer(C, "src", true),
    storeTwoBuffer(C, "dst"),
    esotericPull(C, "lattice"),
    moments(C),
    collision === "cascaded" ? relaxCascaded(C) : relaxFlow(C, W),
    interaction(C, W),
    wallDirections(C),
  ].join("\n\n");
  return [prelude, await wgsl("collide_stream.wgsl"), await wgsl("wetting.wgsl")].join("\n\n");
}

/** @param {string} file a WGSL file next to this one @returns {Promise<string>} */
async function wgsl(file) {
  return await (await fetchOwnFile(new URL(file, import.meta.url))).text();
}

/**
 * Workgroups to dispatch for every cell, in two dimensions.
 * @param {number} cells
 * @returns {[number, number]}
 */
export function dispatchSize(cells) {
  const groups = Math.ceil(cells / WORKGROUP);
  const x = Math.min(groups, MAX_GROUPS_PER_DIMENSION);
  return [x, Math.ceil(groups / x)];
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
 * Where, in the scheme's current buffer, the post-stream population i of fluid cell n is kept
 * after `steps` steps. This mirrors the loads at the top of each kernel, bounce-back included.
 * @param {Scheme} scheme @param {Dims} dims @param {number} steps
 * @param {number} n @param {number} i
 * @param {Uint32Array | null} mask wall masks (walls.js), or null without walls
 * @returns {number} index into the buffer's values
 */
export function memoryIndex(scheme, dims, steps, n, i, mask) {
  const cells = dims.nx * dims.ny * dims.nz;
  // Is the cell that sends population i (the neighbour opposite direction i) solid?
  const bounced = i !== 0 && mask !== null && (mask[n] & (1 << OPPOSITE[i])) !== 0;
  // Two buffers: the population arriving from direction i sits in the sender's own slot i; from a
  // wall, it is the cell's own population opposite, in its own slot.
  if (scheme === "two-buffer") {
    return bounced ? OPPOSITE[i] * cells + n : i * cells + neighbour(dims, n, OPPOSITE[i]);
  }
  // Esoteric Pull: see unrolled.js. Odd directions start a pair; even ones (but 0) end it. From a
  // wall, the slot of the other parity.
  if (i === 0) return n;
  const even = (steps % 2 === 0) !== bounced;
  if (i % 2 === 1) return (even ? i + 1 : i) * cells + n;
  const first = i - 1;
  return (even ? first : i) * cells + neighbour(dims, n, first);
}

/**
 * cot θ of each end of every cell's hysteresis window, [cot θR, cot θA] at 2n (wetting.js): a
 * fixed angle is a window with both ends at it. Read in solid cells only, so fluid cells' entries
 * are left 0 and their angles unchecked.
 * @param {ArrayLike<number>} solid @param {ContactAngle} angle
 * @returns {Float32Array<ArrayBuffer>}
 */
function wallSlopes(solid, angle) {
  const { receding, advancing } = typeof angle === "object" && "receding" in angle
    ? angle
    : { receding: angle, advancing: angle };
  /** @param {number | ArrayLike<number>} a @param {number} n */
  const at = (a, n) => {
    if (typeof a === "number") return a;
    if (a.length !== solid.length) throw new Error("the contact angle needs one value a cell");
    return a[n];
  };
  const slopes = new Float32Array(2 * solid.length);
  for (let n = 0; n < solid.length; n++) {
    if (!solid[n]) continue;
    const r = at(receding, n), a = at(advancing, n);
    if (!(r <= a)) throw new Error("the receding angle must not exceed the advancing angle");
    slopes[2 * n] = wettingSlope(r);
    slopes[2 * n + 1] = wettingSlope(a);
  }
  return slopes;
}

/** @param {number} bytes @returns {number} rounded up to WebGPU's 4-byte copy alignment */
const aligned = (bytes) => Math.ceil(bytes / 4) * 4;

/**
 * A D3Q19 lattice on the GPU, stepped by one of the collide-and-stream kernels.
 * @param {GPUDevice} device
 * @param {Dims} dims grid size; edges wrap round (periodic) unless walls close them
 * @param {Scheme} scheme
 * @param {CollideStreamOptions} options
 */
export async function createCollideStream(device, dims, scheme, options) {
  const {
    omega,
    phase,
    external,
    gravity,
    buoyancyReference,
    solid,
    contactAngle = 90,
    temperatureField = false,
    vaporViscosity,
    openEdge,
    precision = "f32",
    collision = "cascaded",
  } = options;
  const rates = ratesFor(omega, options.rates);
  const forced = phase !== undefined;
  // The force's consistency term divides by 1/s_b - 1/2 (consistencyEta, pseudopotential.js).
  if (forced && !(rates.bulk < 2)) throw new Error("with the force, the bulk rate must be below 2");
  if (vaporViscosity && !(vaporViscosity.rhoLiquid > vaporViscosity.rhoVapor)) {
    throw new Error("a vapor viscosity needs the liquid's density above the vapor's");
  }
  if (temperatureField && !phase) {
    throw new Error("a temperature field acts through the pseudopotential force: it needs `phase`");
  }
  const cells = dims.nx * dims.ny * dims.nz;
  const popBytes = precision === "f16" ? 2 : 4;
  const latticeBytes = aligned(cells * Q * popBytes);
  const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST;
  /** @param {number} size */
  const storage = (size) => device.createBuffer({ size, usage });
  const lattices = scheme === "two-buffer"
    ? [storage(latticeBytes), storage(latticeBytes)]
    : [storage(latticeBytes)];
  // Without the force the kernels still declare psi and flow, so they get a token buffer each.
  const psi = storage(forced ? cells * 4 : 4);
  const anyForce = forced || external !== undefined || gravity !== undefined;
  const flow = storage(anyForce ? cells * 16 : 16);
  const externalField = storage(external ? cells * 16 : 16);
  const mask = solid ? wallMask(dims, solid) : null;
  // The mask the kernels read has the open edge's cells marked too.
  const marks = mask?.slice() ?? (openEdge ? new Uint32Array(cells) : null);
  if (openEdge && marks) {
    if (openEdge.cells.length !== cells) throw new Error("the open edge needs one value a cell");
    if (!(openEdge.rho > 0)) throw new Error("the open edge needs a density above zero");
    for (let n = 0; n < cells; n++) if (openEdge.cells[n]) marks[n] = (marks[n] | AT_EDGE) >>> 0;
  }
  const walls = storage(marks ? cells * 4 : 4);
  if (marks) device.queue.writeBuffer(walls, 0, marks);
  // cot θ of the window's two ends a cell for the wall pass; only solid cells' entries are read.
  const wallCot = storage(mask && forced ? cells * 8 : 8);
  // The density of the fluid cells, from the density pass to the wall pass; in solid cells, the
  // density the wall pass last showed, which a hysteresis window holds.
  const wallRho = storage(mask && forced ? cells * 4 : 4);
  // Without a temperature field the density and wall passes still declare one.
  const noTemperature = storage(4);
  if (solid && forced) device.queue.writeBuffer(wallCot, 0, wallSlopes(solid, contactAngle));
  else if (options.contactAngle !== undefined) {
    throw new Error("a contact angle needs walls and the pseudopotential force");
  }
  /** @param {number} n @returns {boolean} */
  const isSolid = (n) => mask !== null && (mask[n] & SELF_SOLID) !== 0;
  if (external) {
    if (external.length !== 4 * cells) throw new Error("the external force needs 4 values a cell");
    device.queue.writeBuffer(externalField, 0, /** @type {Float32Array<ArrayBuffer>} */ (external));
  }

  const params = device.createBuffer({
    size: PARAMS_AT.size,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const eos = phase ? pressureConstants(phase) : { rt: 0, aAlpha: 0, b: 0 };
  device.queue.writeBuffer(
    params,
    0,
    uniformBytes(PARAMS, {
      nx: dims.nx,
      ny: dims.ny,
      nz: dims.nz,
      cells,
      omega,
      g: G,
      omega_bulk: rates.bulk,
      omega_third: rates.third,
      omega_fourth: rates.fourth,
      external_scale: 1,
      rt: eos.rt,
      a_alpha: eos.aAlpha,
      b: eos.b,
      sigma: phase?.sigma ?? 0,
      rho_mean: 1,
      ...(phase && temperatureField
        ? { ...fluidConstants(phase.fluid), t_reference: phase.temperature }
        : {}),
      ...(vaporViscosity
        ? {
          nu_vapor: vaporViscosity.nu,
          nu_per_rho: (viscosityOf(omega) - vaporViscosity.nu) /
            (vaporViscosity.rhoLiquid - vaporViscosity.rhoVapor),
          rho_vapor: vaporViscosity.rhoVapor,
          rho_liquid: vaporViscosity.rhoLiquid,
        }
        : {}),
      rho_edge: openEdge?.rho ?? 0,
      gravity: gravityVector(gravity ?? 0),
    }),
  );
  let rhoMean = 1;
  /** @param {number} value */
  const setRhoMean = (value) => {
    rhoMean = value;
    device.queue.writeBuffer(params, PARAMS_AT.offsets.rho_mean, new Float32Array([value]));
  };

  const module = device.createShaderModule({ code: await shaderSource(precision, collision) });
  const esoteric = scheme === "esoteric-pull";
  const entry = esoteric ? "esoteric_pull" : "two_buffer";
  // Esoteric Pull has a pipeline per step parity; two buffers differ only in their bind groups.
  const parities = esoteric ? [0, 1] : [0];
  /** @param {string} entryPoint @param {number} parity */
  const pipeline = (entryPoint, parity) =>
    device.createComputePipelineAsync({
      layout: "auto",
      compute: {
        module,
        entryPoint,
        constants: {
          FORCED: forced ? 1 : 0,
          EXTERNAL: external ? 1 : 0,
          GRAVITY: gravity !== undefined ? 1 : 0,
          WALLS: mask ? 1 : 0,
          THERMAL: temperatureField ? 1 : 0,
          VAPOR_VISCOSITY: vaporViscosity ? 1 : 0,
          OPEN_EDGE: openEdge ? 1 : 0,
          EVEN: 1 - parity,
        },
      },
    });
  const collidePipelines = await Promise.all(parities.map((p) => pipeline(entry, p)));
  const densityPipelines = forced
    ? await Promise.all(parities.map((p) => pipeline(`${entry}_density`, p)))
    : [];
  // With the force and walls, solid cells next to fluid need a psi of their own.
  const wallPipeline = forced && mask ? await pipeline("wall_psi_pass", 0) : null;

  /** @param {GPUComputePipeline} pipe @param {Array<[number, GPUBuffer]>} entries */
  const bindGroup = (pipe, entries) =>
    device.createBindGroup({
      layout: pipe.getBindGroupLayout(0),
      entries: [[0, params], ...entries].map(([binding, buffer]) => ({
        binding: /** @type {number} */ (binding),
        resource: { buffer: /** @type {GPUBuffer} */ (buffer) },
      })),
    });
  /**
   * Per step parity: the pipelines and bind groups of one step, in dispatch order.
   * @param {ReadonlyArray<GPUBuffer>} temperatures the temperature field read on even and on odd
   *   steps
   */
  const passesFor = (temperatures) =>
    [0, 1].map((parity) => {
      // The density and wall passes name wall_rho and the temperature whether or not they use them
      // (WALLS, THERMAL), so both are always bound.
      /** @type {Array<[number, GPUBuffer]>} */
      const shared = [[5, psi], [8, walls], [10, wallRho], [11, temperatures[parity]]];
      const pick = (/** @type {GPUComputePipeline[]} */ pipes) => pipes[esoteric ? parity : 0];
      /** @type {Array<[GPUComputePipeline, GPUBindGroup]>} */
      const passes = [];
      if (forced) {
        const pipe = pick(densityPipelines);
        passes.push([
          pipe,
          bindGroup(
            pipe,
            esoteric ? [[3, lattices[0]], ...shared] : [[1, lattices[parity]], ...shared],
          ),
        ]);
        if (wallPipeline) {
          passes.push([
            wallPipeline,
            bindGroup(wallPipeline, [[9, wallCot], ...shared]),
          ]);
        }
      }
      const pipe = pick(collidePipelines);
      passes.push([
        pipe,
        bindGroup(
          pipe,
          esoteric ? [[3, lattices[0]], [4, psi], [6, flow], [7, externalField], [8, walls]] : [
            [1, lattices[parity]],
            [2, lattices[1 - parity]],
            [4, psi],
            [6, flow],
            [7, externalField],
            [8, walls],
          ],
        ),
      ]);
      return passes;
    });
  /** With a temperature field, null until followTemperature() has given it. */
  let stepPasses = temperatureField ? null : passesFor([noTemperature, noTemperature]);

  const [groupsX, groupsY] = dispatchSize(cells);

  // A solid cell keeps its density from step to step inside a hysteresis window, in its own
  // entry of wallRho; negative means it has none yet. Fluid cells' entries are rewritten every
  // step, so the whole buffer can be reset.
  const forgetHeld = () => {
    if (forced && mask) device.queue.writeBuffer(wallRho, 0, new Float32Array(cells).fill(-1));
  };

  let steps = 0;
  /** The buffer that holds the current state. */
  const current = () => lattices[esoteric ? 0 : steps % 2];

  /** @param {Float32Array} values @returns {ArrayBuffer} in the stored precision, padded */
  const encodeValues = (values) => {
    const out = new ArrayBuffer(aligned(values.length * popBytes));
    (precision === "f16" ? new Float16Array(out) : new Float32Array(out)).set(values);
    return out;
  };

  return {
    dims,
    scheme,
    collision,
    precision,
    forced,
    cells,
    /** Bytes of GPU memory the lattice takes, with the force pass's psi and flow fields. */
    bytes: latticeBytes * lattices.length + (forced ? psi.size : 0) + (anyForce ? flow.size : 0) +
      (external ? externalField.size : 0) + (marks ? walls.size : 0) +
      (mask && forced ? wallCot.size + wallRho.size : 0),
    /** The flow field, vec4f(u, rho) per cell, written by each step with a force, for the
     * temperature update and the renderer to read; null without a force, which writes none. */
    flow: anyForce ? flow : null,
    /** The density gravity's buoyancy is measured from: the mean density of the fluid cells, set
     * by upload() and fillRest(), or the `buoyancyReference` option. */
    get rhoMean() {
      return rhoMean;
    },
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
      if (!stepPasses) throw new Error("this lattice follows a temperature field it wasn't given");
      for (let k = 0; k < count; k++) {
        for (const [pipe, group] of stepPasses[steps % 2]) {
          pass.setPipeline(pipe);
          pass.setBindGroup(0, group);
          pass.dispatchWorkgroups(groupsX, groupsY);
        }
        steps++;
      }
    },

    /**
     * Give a lattice created with `temperatureField` the field its pressure follows: the two
     * buffers a finite-difference temperature swaps between (its `states`), holding each
     * temperature less `phase.temperature`. Step s reads the one the temperature holds before
     * its own step s, so the two must be stepped in turn, the lattice first (createHeatedFluid).
     * @param {ReadonlyArray<GPUBuffer>} states
     */
    followTemperature(states) {
      if (!temperatureField) {
        throw new Error("this lattice was created without a temperature field");
      }
      if (states.length !== 2 || states.some((b) => b.size < cells * 4)) {
        throw new Error("a temperature field is two buffers of one value a cell");
      }
      stepPasses = passesFor(states);
    },

    /**
     * Set the factor on the external force field, for the steps submitted after this call.
     * upload() and fillRest() set it back to 1.
     * @param {number} scale
     */
    setExternalScale(scale) {
      device.queue.writeBuffer(
        params,
        PARAMS_AT.offsets.external_scale,
        new Float32Array([scale]),
      );
    },

    /**
     * Change the walls' contact angle or window, for the steps submitted after this call. A
     * wall cell keeps the density it shows until its interface leaves the new window.
     * @param {ContactAngle} angle
     */
    setContactAngle(angle) {
      if (!solid || !forced) throw new Error("a contact angle needs walls and the force");
      device.queue.writeBuffer(wallCot, 0, wallSlopes(solid, angle));
    },

    /**
     * Change gravity, for the steps submitted after this call. Only on a lattice created with
     * gravity (0 is enough): without, the kernels leave it out.
     * @param {Gravity} value
     */
    setGravity(value) {
      if (gravity === undefined) throw new Error("this lattice was created without gravity");
      device.queue.writeBuffer(
        params,
        PARAMS_AT.offsets.gravity,
        new Float32Array(gravityVector(value)),
      );
    },

    /**
     * Start again from the given post-stream populations, f[i * cells + n]. Solid cells' values
     * are ignored.
     * @param {Float32Array} f
     */
    upload(f) {
      steps = 0;
      this.setExternalScale(1);
      forgetHeld();
      const memory = new Float32Array(cells * Q);
      let mass = 0, fluidCells = 0;
      for (let n = 0; n < cells; n++) {
        if (isSolid(n)) continue;
        fluidCells++;
        for (let i = 0; i < Q; i++) {
          memory[memoryIndex(scheme, dims, 0, n, i, mask)] = f[i * cells + n];
          mass += f[i * cells + n];
        }
      }
      setRhoMean(buoyancyReference ?? (fluidCells ? mass / fluidCells : 1));
      device.queue.writeBuffer(current(), 0, encodeValues(memory));
    },

    /** Start again from fluid at rest with density 1 everywhere; quick on any grid size. */
    fillRest() {
      steps = 0;
      this.setExternalScale(1);
      forgetHeld();
      setRhoMean(buoyancyReference ?? 1);
      // At rest each population equals its weight, and a direction and its reverse share a
      // weight, so every layout is the same: slot i holds W[i] in every cell. Written a direction
      // at a time where the 4-byte copy alignment allows, so a big grid needs no big CPU array.
      const row = new Float32Array(cells);
      if ((cells * popBytes) % 4 === 0) {
        for (let i = 0; i < Q; i++) {
          row.fill(W[i]);
          device.queue.writeBuffer(current(), i * cells * popBytes, encodeValues(row));
        }
      } else {
        const all = new Float32Array(cells * Q);
        for (let i = 0; i < Q; i++) all.fill(W[i], i * cells, (i + 1) * cells);
        device.queue.writeBuffer(current(), 0, encodeValues(all));
      }
    },

    /**
     * The current post-stream populations, f[i * cells + n], whatever the scheme's layout; zero
     * in solid cells. Waits for submitted work.
     * @returns {Promise<Float32Array>}
     */
    async read() {
      const bytes = await readBytes(device, current());
      const memory = precision === "f16" ? new Float16Array(bytes) : new Float32Array(bytes);
      const f = new Float32Array(cells * Q);
      for (let n = 0; n < cells; n++) {
        if (isSolid(n)) continue;
        for (let i = 0; i < Q; i++) {
          f[i * cells + n] = memory[memoryIndex(scheme, dims, steps, n, i, mask)];
        }
      }
      return f;
    },

    destroy() {
      for (
        const buffer of [
          ...lattices,
          psi,
          flow,
          externalField,
          walls,
          wallCot,
          wallRho,
          noTemperature,
          params,
        ]
      ) {
        buffer.destroy();
      }
    },
  };
}

/** @typedef {Awaited<ReturnType<typeof createCollideStream>>} CollideStream */
