// The kettle, a first try (step 8a): a sealed glass column with a pool of liquid over a metal
// block held hotter than boiling, and a lid held at the boiling temperature, under gravity. The
// fluid feels its temperature (sim/heated_fluid.js), so liquid next to the block turns to vapor
// by itself: nothing here places a bubble. The glass insulates; only the block and the lid pass
// heat. What each setting below was chosen from is in docs/validation/first-boil.md.

import { omegaFor } from "../physics/cascaded.js";
import { Q, W } from "../physics/d3q19.js";
import { coexistence } from "../physics/maxwell.js";
import { criticalPoint, PAPERS_FLUID } from "../physics/peng_robinson.js";
import { SIGMA } from "../physics/pseudopotential.js";
import { MATERIAL } from "../render/surface.js";
import { createHeatedFluid } from "../sim/heated_fluid.js";
import { readFloats } from "../sim/readback.js";
import { HELD, INSULATING } from "../sim/temperature.js";
import { GLASS_LAYERS } from "./column.js";

const Tc = criticalPoint(PAPERS_FLUID).Tc;
/** The lid's temperature, and the pool's at the start: the fluid boils here at the pressure the
 * lid sets. 0.86 Tc as in every two-phase check so far, and in Li et al. 2015's kettle. */
const BOILING = 0.86 * Tc;
const VISCOSITY = 0.1;
const RATES = { bulk: 0.8, third: 1.2, fourth: 1.2 };
/** Li et al. 2015's conduction (docs/features/temperature.md, "Decisions"). */
const CONDUCTION = { cv: 6, lambdaPerRho: 0.028 };
/** Width of the starting tanh profile at the pool's surface, in cells, as the suites'. */
const START_WIDTH = 5;

/** The kettle's box, walls included: as wide as the app's glass column (60 cells of fluid) and
 * taller, for a pool deep enough that a bubble has left the block before it reaches the
 * surface. */
export const KETTLE_BOX = { nx: 64, ny: 64, nz: 160 };
/** The block: its width and height in cells, standing in the middle of the floor. */
export const HEATER = { width: 28, height: 12 };
/** The pool's depth over the floor, in cells, at the start. */
export const POOL_DEPTH = 100;
/** The angle liquid meets the block at, in degrees: it wets the metal, so less of the block's
 * top dries under the growing vapor than at the column's 110°, where nearly all of it did. */
export const HEATER_ANGLE = 40;
/** The lid starts wet, with a film of liquid this many cells thick: vapor condenses on liquid
 * but not on a dry wall, where nothing starts a droplet, and the column's pressure climbs faster. */
export const LID_FILM = 5;
/** Gravity, as buoyancy from the vapor's density at the lid (below). Li et al. 2015's value. */
export const KETTLE_GRAVITY = 3e-5;
/** The block's superheat at the start, and the most the page offers, as shares of Tc: at 14%
 * the block is at the critical temperature. */
export const START_SUPERHEAT = 0.14;
export const MAX_SUPERHEAT = 0.14;

/**
 * @typedef {object} KettleScene
 * @property {GPUDevice} device
 * @property {import("../sim/heated_fluid.js").HeatedFluid} fluid
 * @property {import("../sim/collide_stream.js").CollideStream} lattice the fluid's flow lattice:
 *   its box and step count, as the other scenes have them
 * @property {GPUBuffer} density the flow field, vec4f(u, rho) a cell, for the renderer to read
 * @property {number} surfaceDensity halfway between the vapor's and the liquid's density
 * @property {Uint8Array} materials what each cell is made of, for the renderer (MATERIAL)
 * @property {Uint8Array} kinds what each cell is to the heat: 0 fluid, HELD or INSULATING
 * @property {number} poolDepth the pool's depth over the floor at the start, in cells
 * @property {number} gravity lattice gravity
 * @property {number} superheat the block's temperature above boiling, as a share of Tc
 * @property {number} lidFilm the thickness of the film of liquid the lid starts with, in cells
 * @property {number} Tc the fluid's critical temperature, for reading temperatures as shares
 * @property {number} startMass the fluid's mass at the start (Σρ over fluid cells)
 */

/**
 * What each cell of a kettle is made of: glass on all six sides, the block in the middle of the
 * floor, fluid elsewhere.
 * @param {import("../sim/collide_stream.js").Dims} dims
 * @returns {Uint8Array} cell (x, y, z) at x + nx (y + ny z)
 */
export function kettleMaterials(dims) {
  const { nx, ny, nz } = dims;
  const g = GLASS_LAYERS;
  const x0 = Math.floor((nx - HEATER.width) / 2), y0 = Math.floor((ny - HEATER.width) / 2);
  const materials = new Uint8Array(nx * ny * nz);
  for (let z = 0; z < nz; z++) {
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        const n = x + nx * (y + ny * z);
        if (x < g || y < g || z < g || x >= nx - g || y >= ny - g || z >= nz - g) {
          materials[n] = MATERIAL.glass;
        } else if (
          x >= x0 && x < x0 + HEATER.width && y >= y0 && y < y0 + HEATER.width &&
          z < g + HEATER.height
        ) {
          materials[n] = MATERIAL.metal;
        }
      }
    }
  }
  return materials;
}

/** Is cell n of the box part of the lid, the glass above the fluid?
 * @param {import("../sim/collide_stream.js").Dims} dims @param {number} n */
const inLid = (dims, n) => Math.floor(n / (dims.nx * dims.ny)) >= dims.nz - GLASS_LAYERS;

/**
 * Create the kettle with its pool at rest at the boiling temperature and its block hot.
 * @param {import("./gpu.js").Gpu} gpu
 * @param {{ box?: import("../sim/collide_stream.js").Dims, poolDepth?: number, gravity?: number,
 *   superheat?: number, heaterAngle?: number, lidFilm?: number }} [options] the box, walls
 *   included; the pool's depth over the floor; lattice gravity; the block's temperature above
 *   boiling, as a share of Tc; the angle liquid meets the block at, in degrees; the thickness of
 *   the film of liquid the lid starts with, in cells (0: dry)
 * @returns {Promise<KettleScene>}
 */
export async function startKettle(gpu, options = {}) {
  const {
    box = KETTLE_BOX,
    poolDepth = POOL_DEPTH,
    gravity = KETTLE_GRAVITY,
    superheat = START_SUPERHEAT,
    heaterAngle = HEATER_ANGLE,
    lidFilm = LID_FILM,
  } = options;
  const { rhoL, rhoV } = coexistence(BOILING, PAPERS_FLUID);
  const materials = kettleMaterials(box);
  // The block and the lid are held at a temperature; the rest of the glass insulates.
  const kinds = materials.map((m, n) =>
    m === MATERIAL.fluid ? 0 : m === MATERIAL.metal || inLid(box, n) ? HELD : INSULATING
  );
  const fluid = await createHeatedFluid(gpu.device, box, "esoteric-pull", {
    flow: {
      omega: omegaFor(VISCOSITY),
      rates: RATES,
      // The reference the GPU holds temperatures less: midway up the range the page offers.
      phase: {
        fluid: PAPERS_FLUID,
        temperature: BOILING + 0.5 * MAX_SUPERHEAT * Tc,
        sigma: SIGMA,
      },
      // Liquid wets the metal; the glass is neutral.
      contactAngle: Float32Array.from(materials, (m) => m === MATERIAL.metal ? heaterAngle : 90),
      gravity,
      // Buoyancy from the density of vapor at the lid's temperature: the lid, held there, keeps
      // the vapor next to it at that density, so it feels no force, and hotter, lighter vapor
      // rises (step 8a; docs/features/walls-and-gravity.md has what the fluid's mean does).
      buoyancyReference: rhoV,
    },
    conduction: CONDUCTION,
    solid: kinds,
  });
  /** @type {KettleScene} */
  const scene = {
    device: gpu.device,
    fluid,
    lattice: fluid.lattice,
    density: /** @type {GPUBuffer} */ (fluid.lattice.flow),
    surfaceDensity: 0.5 * (rhoL + rhoV),
    materials,
    kinds,
    poolDepth,
    gravity,
    superheat,
    lidFilm,
    Tc,
    startMass: 0,
  };
  resetKettle(scene);
  return scene;
}

/**
 * Put the kettle back to its start: the pool at rest at the boiling temperature under its
 * vapor, the block at its superheat. One step runs, so the flow field holds the density.
 * @param {KettleScene} scene
 */
export function resetKettle(scene) {
  const { rhoL, rhoV } = coexistence(BOILING, PAPERS_FLUID);
  const { fluid, materials, kinds, poolDepth } = scene;
  const { nx, ny, nz } = fluid.dims;
  const cells = nx * ny * nz;
  // The surface lies halfway between two layers of cells.
  const surface = GLASS_LAYERS + poolDepth - 0.5;
  const film = nz - GLASS_LAYERS - scene.lidFilm - 0.5;
  const f = new Float32Array(cells * Q);
  const T = new Float32Array(cells).fill(BOILING);
  let mass = 0;
  for (let n = 0; n < cells; n++) {
    if (materials[n] === MATERIAL.metal) T[n] = BOILING + scene.superheat * Tc;
    if (kinds[n]) continue;
    const z = Math.floor(n / (nx * ny));
    // Liquid below the pool's surface and, if the lid starts wet, above the film's.
    const outside = Math.min(z - surface, scene.lidFilm > 0 ? film - z : Infinity);
    const rho = 0.5 * (rhoL + rhoV) - 0.5 * (rhoL - rhoV) * Math.tanh(2 * outside / START_WIDTH);
    mass += rho;
    // At rest each population is its weight times the density.
    for (let i = 0; i < Q; i++) f[i * cells + n] = W[i] * rho;
  }
  scene.startMass = mass;
  fluid.upload(f, T);
  stepKettle(scene, 1);
}

/**
 * Set the block's temperature, for the steps submitted after this call. Kept across resets.
 * @param {KettleScene} scene @param {number} superheat above boiling, as a share of Tc
 */
export function setHeater(scene, superheat) {
  scene.superheat = superheat;
  const { nx, ny } = scene.fluid.dims;
  const x0 = Math.floor((nx - HEATER.width) / 2), y0 = Math.floor((ny - HEATER.width) / 2);
  for (let z = GLASS_LAYERS; z < GLASS_LAYERS + HEATER.height; z++) {
    for (let y = y0; y < y0 + HEATER.width; y++) {
      scene.fluid.heat.setHeld(x0 + nx * (y + ny * z), HEATER.width, BOILING + superheat * Tc);
    }
  }
}

/**
 * Run the simulation `count` steps on.
 * @param {KettleScene} scene @param {number} count
 */
export function stepKettle(scene, count) {
  const encoder = scene.device.createCommandEncoder();
  const pass = encoder.beginComputePass();
  scene.fluid.encode(pass, count);
  pass.end();
  scene.device.queue.submit([encoder.finish()]);
}

/** Layers of vapor are measured this many cells or more from the nearest layer with liquid or
 * wall in it. */
const SURFACE_CLEAR = 8;

/**
 * @typedef {object} KettleMeasure what the kettle is doing now
 * @property {number} mass the fluid's mass over its mass at the start
 * @property {number} attached cells of vapor in the pool that touch the block, directly or
 *   through other vapor: what is growing on it
 * @property {number} risen cells of vapor in the pool that do not: bubbles that have left it
 * @property {number} risenHeight how far the lowest of those is over the block's top, in cells
 *   (0 with none)
 * @property {number} dry cells of vapor in the layer on the block's top, of its 784
 * @property {number} fastest the fastest flow, in cells a step
 * @property {number} vaporLow the lowest and
 * @property {number} vaporHigh the highest mean density among the layers of cells that hold
 *   vapor alone, well clear of liquid and walls: how even the vapor over the pool is, and how
 *   its pressure moves (0 with no such layer)
 * @property {number} hottest the hottest and
 * @property {number} coldest the coldest fluid, as shares of Tc
 * @property {boolean} failed a density or temperature is no longer a number
 * @property {Float32Array} rho density per cell (0 in solid cells)
 * @property {Float32Array} T temperature per cell
 */

/**
 * Read the kettle back and measure it. Waits for submitted work. "The pool" is the fluid under
 * its surface as it now lies, less the surface's own 6 cells.
 * @param {KettleScene} scene
 * @returns {Promise<KettleMeasure>}
 */
export async function measureKettle(scene) {
  const { fluid, kinds, materials, surfaceDensity } = scene;
  const { nx, ny, nz } = fluid.dims;
  const layer = nx * ny, cells = layer * nz;
  const flow = await readFloats(scene.device, scene.density);
  const T = await fluid.heat.read();
  const rho = new Float32Array(cells);
  const blockTop = GLASS_LAYERS + HEATER.height;
  let mass = 0, fastest = 0, hottest = -Infinity, coldest = Infinity, failed = false;
  // Each layer's mean density, and whether it holds vapor alone.
  const layerMean = new Float32Array(nz), vaporAlone = new Uint8Array(nz);
  for (let z = 0; z < nz; z++) {
    let sum = 0, count = 0, allVapor = true;
    for (let n = z * layer; n < (z + 1) * layer; n++) {
      if (kinds[n]) continue;
      const r = flow[4 * n + 3];
      rho[n] = r;
      if (!Number.isFinite(r) || !Number.isFinite(T[n])) failed = true;
      mass += r;
      sum += r;
      count++;
      fastest = Math.max(fastest, Math.hypot(flow[4 * n], flow[4 * n + 1], flow[4 * n + 2]));
      hottest = Math.max(hottest, T[n]);
      coldest = Math.min(coldest, T[n]);
      if (r >= surfaceDensity) allVapor = false;
    }
    if (count > 0) {
      layerMean[z] = sum / count;
      vaporAlone[z] = allVapor ? 1 : 0;
    }
  }
  // A layer counts as vapor over the pool only well clear of liquid and walls: the surface
  // between liquid and vapor is several cells thick, and its outer layers are below the
  // surface's density too.
  let vaporLow = Infinity, vaporHigh = 0;
  for (let z = SURFACE_CLEAR; z < nz - SURFACE_CLEAR; z++) {
    if (vaporAlone.subarray(z - SURFACE_CLEAR, z + SURFACE_CLEAR + 1).includes(0)) continue;
    vaporLow = Math.min(vaporLow, layerMean[z]);
    vaporHigh = Math.max(vaporHigh, layerMean[z]);
  }
  // The pool's surface now, not where it started: liquid leaves the pool for the lid. It is the
  // first layer over the block that is mostly vapor; the pool ends 6 cells under it.
  let surfaceNow = blockTop + 1;
  while (surfaceNow < nz - GLASS_LAYERS && layerMean[surfaceNow] >= surfaceDensity) surfaceNow++;
  const poolTop = surfaceNow - 6;
  // 1: vapor in the pool, not yet known to touch the block; 2: known to.
  const vapor = new Uint8Array(cells);
  let poolVapor = 0;
  for (let n = 0; n < poolTop * layer; n++) {
    if (kinds[n] || rho[n] >= surfaceDensity) continue;
    vapor[n] = 1;
    poolVapor++;
  }
  // Spread from the vapor next to the block through vapor that shares a face.
  const steps = [1, -1, nx, -nx, layer, -layer];
  /** @type {number[]} */
  const front = [];
  let attached = 0, dry = 0;
  for (let n = 0; n < cells; n++) {
    if (vapor[n] !== 1 || !steps.some((d) => materials[n + d] === MATERIAL.metal)) continue;
    vapor[n] = 2;
    front.push(n);
    if (Math.floor(n / layer) === blockTop) dry++;
  }
  while (front.length > 0) {
    const n = /** @type {number} */ (front.pop());
    attached++;
    for (const d of steps) {
      if (vapor[n + d] === 1) {
        vapor[n + d] = 2;
        front.push(n + d);
      }
    }
  }
  const lowest = vapor.indexOf(1);
  return {
    mass: mass / scene.startMass,
    attached,
    risen: poolVapor - attached,
    risenHeight: lowest < 0 ? 0 : Math.floor(lowest / layer) - blockTop,
    dry,
    fastest,
    vaporLow: vaporHigh > 0 ? vaporLow : 0,
    vaporHigh,
    hottest: hottest / Tc,
    coldest: coldest / Tc,
    failed,
    rho,
    T,
  };
}

/** @param {KettleScene} scene */
export function endKettle(scene) {
  scene.fluid.destroy();
}
