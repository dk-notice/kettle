// The kettle (steps 8a and 8b): a sealed glass column with a pool of liquid over a metal block held
// hotter than boiling, under gravity, and a sloped roof held at the boiling temperature that leads
// what condenses on it to a side pocket, which spills back into the pool (LOOP). Without the loop
// it is step 8a's straight column with a level lid. The fluid feels its temperature
// (sim/heated_fluid.js), so liquid next to the block turns to vapor by itself: nothing here places
// a bubble or a drop. The glass insulates; only the block and the roof pass heat. What each setting
// was chosen from is in docs/features/kettle.md, docs/validation/first-boil.md and full-loop.md.

import { omegaFor } from "../physics/cascaded.js";
import { Q, W } from "../physics/d3q19.js";
import { coexistence } from "../physics/maxwell.js";
import { criticalPoint, PAPERS_FLUID } from "../physics/peng_robinson.js";
import { SIGMA } from "../physics/pseudopotential.js";
import { MATERIAL } from "../render/surface.js";
import { createHeatedFluid } from "../sim/heated_fluid.js";
import { readFloats } from "../sim/readback.js";
import { heatFromWalls, HELD, INSULATING } from "../sim/temperature.js";
import { GLASS_LAYERS } from "./column.js";

const Tc = criticalPoint(PAPERS_FLUID).Tc;
/** The lid's temperature, and the pool's at the start: the fluid boils here at the pressure the
 * lid sets. 0.86 Tc as in every two-phase check so far, and in Li et al. 2015's kettle. */
const BOILING = 0.86 * Tc;
const VISCOSITY = 0.1;
const RATES = { bulk: 0.8, third: 1.2, fourth: 1.2 };
/** Li et al. 2015's conduction (docs/features/temperature.md, "Decisions"). */
export const CONDUCTION = { cv: 6, lambdaPerRho: 0.028 };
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
/** The cell size the app states the kettle's real size and real speed with, in metres: a column
 * 6 cm wide inside (docs/features/kettle.md, "Decisions"). The simulation never uses it. */
export const KETTLE_CELL_METRES = 0.001;
/** The block's superheat at the start, and the most the page offers, as shares of Tc: at 14%
 * the block is at the critical temperature. */
export const START_SUPERHEAT = 0.14;
export const MAX_SUPERHEAT = 0.14;

/** The straight column's width, walls included: a loop's column is the same, its pocket beside it. */
const COLUMN_WIDTH = KETTLE_BOX.nx;

/**
 * @typedef {object} Loop the condensate's way back (step 8b): a roof that slopes down to a side
 *   pocket, whose lip stands over the pool. Lengths in cells; heights from the box's bottom.
 * @property {number} slope the roof's fall for each cell towards the pocket
 * @property {number} pocketWidth the pocket's width inside
 * @property {number} pocketDepth from the pocket's floor to its lip
 * @property {number} lip the height of the lip, the top of the wall between pocket and column
 * @property {number} opening from the lip up to the roof's lowest end
 * @property {number} glassAngle the angle liquid meets the roof and the pocket at, in degrees
 * @property {number} fill how far under the lip the pocket's liquid starts (negative: heaped over it)
 */

/**
 * The kettle's loop (step 8b): the shape that kept draining in trials. A film hanging under a level
 * lid doesn't drip in a column this narrow; on a slope it runs down, if liquid wets the glass
 * (at 90° it stays). The lip stands well over the pool's start, because the pool swells as it
 * warms and fills with vapor (step 8c1). docs/features/kettle.md, "Decisions", has what was tried.
 * @type {Loop}
 */
export const LOOP = {
  slope: 0.3,
  pocketWidth: 10,
  pocketDepth: 14,
  lip: 136,
  opening: 20,
  glassAngle: 40,
  fill: -8,
};

/** Where the roof starts over a column of cells: the lowest solid cell there.
 * @param {Loop} loop @param {number} nx @param {number} x @returns {number} */
const roofAt = (loop, nx, x) =>
  loop.lip + loop.opening + Math.floor(loop.slope * Math.max(0, nx - GLASS_LAYERS - 1 - x));

/** The box a loop needs, walls included. @param {Loop} loop
 * @returns {import("../sim/collide_stream.js").Dims} */
export function loopBox(loop) {
  const nx = COLUMN_WIDTH + loop.pocketWidth + GLASS_LAYERS;
  return { nx, ny: KETTLE_BOX.ny, nz: roofAt(loop, nx, GLASS_LAYERS) + GLASS_LAYERS };
}

/**
 * @typedef {object} KettleScene
 * @property {Loop | null} loop the condensate's way back, or null for a straight column
 * @property {number} columnWidth the column's width, walls included, at the box's low-x side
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
 * @property {number} heaterWidth the block's width, in cells
 * @property {Fluctuation} [fluctuation] disturbances at the start
 * @property {number} Tc the fluid's critical temperature, for reading temperatures as shares
 * @property {number} startMass the fluid's mass at the start (Σρ over fluid cells)
 * @property {{ step: number, rate: number, total: number }} spill what has run over the lip to
 *   the pool since the start, added up from look to look by measureKettle: the last look's step
 *   and rate, and the total
 */

/**
 * What each cell of a kettle is made of: glass on all six sides, the block in the middle of the
 * floor, fluid elsewhere. With a loop, the roof over the fluid and the pocket's walls are glass too.
 * @param {import("../sim/collide_stream.js").Dims} dims @param {Loop | null} [loop]
 * @param {number} [heaterWidth] the block's width, in cells
 * @returns {Uint8Array} cell (x, y, z) at x + nx (y + ny z)
 */
export function kettleMaterials(dims, loop = null, heaterWidth = HEATER.width) {
  const { nx, ny, nz } = dims;
  const g = GLASS_LAYERS;
  const { x0, y0 } = blockCorner(loop ? COLUMN_WIDTH : nx, ny, heaterWidth);
  const materials = new Uint8Array(nx * ny * nz);
  for (let z = 0; z < nz; z++) {
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        const n = x + nx * (y + ny * z);
        if (
          x < g || y < g || z < g || x >= nx - g || y >= ny - g || z >= nz - g ||
          (loop && inLoopGlass(loop, nx, x, z))
        ) {
          materials[n] = MATERIAL.glass;
        } else if (
          x >= x0 && x < x0 + heaterWidth && y >= y0 && y < y0 + heaterWidth &&
          z < g + HEATER.height
        ) {
          materials[n] = MATERIAL.metal;
        }
      }
    }
  }
  return materials;
}

/** The block's corner nearest the origin. @param {number} columnWidth @param {number} ny
 * @param {number} width the block's */
const blockCorner = (columnWidth, ny, width) => ({
  x0: Math.floor((columnWidth - width) / 2),
  y0: Math.floor((ny - width) / 2),
});

/** Is a cell part of the loop's glass: the wall between column and pocket, the glass under the
 * pocket, or the roof? @param {Loop} loop @param {number} nx @param {number} x @param {number} z */
const inLoopGlass = (loop, nx, x, z) =>
  (x >= COLUMN_WIDTH - GLASS_LAYERS && x < COLUMN_WIDTH && z < loop.lip) ||
  (x >= COLUMN_WIDTH && z < loop.lip - loop.pocketDepth) || z >= roofAt(loop, nx, x);

/**
 * Is cell n glass that liquid wets: the roof, and the pocket with its wall to the column? The
 * column's own glass is neutral, so the roof's film can't creep down it past the pocket.
 * @param {Loop} loop @param {import("../sim/collide_stream.js").Dims} dims @param {number} n
 */
function wetted(loop, { nx, ny, nz }, n) {
  const x = n % nx, y = Math.floor(n / nx) % ny, z = Math.floor(n / (nx * ny));
  const side = x < GLASS_LAYERS || y < GLASS_LAYERS || y >= ny - GLASS_LAYERS;
  if (z >= roofAt(loop, nx, x)) return !side || z >= nz - GLASS_LAYERS;
  return x >= COLUMN_WIDTH - GLASS_LAYERS && z >= loop.lip - loop.pocketDepth - GLASS_LAYERS;
}

/** Is cell n of the box part of the lid or the roof, the glass above the fluid?
 * @param {import("../sim/collide_stream.js").Dims} dims @param {Loop | null} loop
 * @param {number} n */
const inLid = ({ nx, ny, nz }, loop, n) =>
  Math.floor(n / (nx * ny)) >= (loop ? roofAt(loop, nx, n % nx) : nz - GLASS_LAYERS);

/**
 * @typedef {object} Fluctuation small disturbances at the start, the same ones every time, as
 *   Zhang & Chen 2003 add to help bubbles form
 * @property {number} density each fluid cell's density is off by up to this share of itself
 * @property {number} wall each of the block's cells is off by up to this share of its superheat,
 *   until setHeater gives them all one temperature again
 */

/**
 * Create the kettle with its pool at rest at the boiling temperature and its block hot.
 * @param {import("./gpu.js").Gpu} gpu
 * @param {{ box?: import("../sim/collide_stream.js").Dims, poolDepth?: number, gravity?: number,
 *   superheat?: number, heaterAngle?: number, lidFilm?: number, loop?: Loop | null,
 *   heaterWidth?: number, buoyancyFromMean?: boolean, vaporViscosity?: number,
 *   fluctuation?: Fluctuation }} [options] the box, walls
 *   included; the pool's depth over the floor; lattice gravity; the block's temperature above
 *   boiling, as a share of Tc; the angle liquid meets the block at, in degrees; the thickness of
 *   the film of liquid the lid starts with, in cells (0: dry). The last four are for comparing
 *   with the papers' kettles (tests/validation/boiling_onset_test.js): the block's width, up to
 *   the column's 60 cells; buoyancy measured from the fluid's mean density, as the papers do;
 *   the vapor's own viscosity; small disturbances at the start
 * @returns {Promise<KettleScene>}
 */
export async function startKettle(gpu, options = {}) {
  const {
    loop = LOOP,
    box = loop ? loopBox(loop) : KETTLE_BOX,
    poolDepth = POOL_DEPTH,
    gravity = KETTLE_GRAVITY,
    superheat = START_SUPERHEAT,
    heaterAngle = HEATER_ANGLE,
    lidFilm = LID_FILM,
    heaterWidth = HEATER.width,
    buoyancyFromMean = false,
    vaporViscosity,
    fluctuation,
  } = options;
  if (loop && options.box) throw new Error("a loop sets its own box: give loop: null with a box");
  const { rhoL, rhoV } = coexistence(BOILING, PAPERS_FLUID);
  const materials = kettleMaterials(box, loop, heaterWidth);
  // The block and the lid are held at a temperature; the rest of the glass insulates.
  const kinds = materials.map((m, n) =>
    m === MATERIAL.fluid ? 0 : m === MATERIAL.metal || inLid(box, loop, n) ? HELD : INSULATING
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
      contactAngle: Float32Array.from(
        materials,
        (m, n) =>
          m === MATERIAL.metal ? heaterAngle : loop && wetted(loop, box, n) ? loop.glassAngle : 90,
      ),
      gravity,
      // Buoyancy from the density of vapor at the lid's temperature: the lid, held there, keeps
      // the vapor next to it at that density, so it feels no force, and hotter, lighter vapor
      // rises (step 8a; docs/features/walls-and-gravity.md has what the fluid's mean does).
      buoyancyReference: buoyancyFromMean ? undefined : rhoV,
      vaporViscosity: vaporViscosity
        ? { nu: vaporViscosity, rhoVapor: rhoV, rhoLiquid: rhoL }
        : undefined,
    },
    conduction: CONDUCTION,
    solid: kinds,
  });
  /** @type {KettleScene} */
  const scene = {
    loop,
    columnWidth: loop ? COLUMN_WIDTH : box.nx,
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
    heaterWidth,
    fluctuation,
    Tc,
    startMass: 0,
    spill: { step: 0, rate: 0, total: 0 },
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
  const { fluid, materials, kinds, poolDepth, loop } = scene;
  const { nx, ny, nz } = fluid.dims;
  const cells = nx * ny * nz;
  // The surface lies halfway between two layers of cells.
  const surface = GLASS_LAYERS + poolDepth - 0.5;
  // A sloped film's thickness is measured across it, not straight down.
  const across = loop ? 1 / Math.hypot(1, loop.slope) : 1;
  const f = new Float32Array(cells * Q);
  const T = new Float32Array(cells).fill(BOILING);
  // Numbers between 0 and 1 in a fixed order (a linear congruential generator, Numerical Recipes'
  // constants), so a run can be repeated.
  let seed = 1;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  let mass = 0;
  for (let n = 0; n < cells; n++) {
    if (materials[n] === MATERIAL.metal) {
      const wobble = scene.fluctuation ? scene.fluctuation.wall * (2 * random() - 1) : 0;
      T[n] = BOILING + scene.superheat * (1 + wobble) * Tc;
    }
    if (kinds[n]) continue;
    const z = Math.floor(n / (nx * ny));
    // Liquid below the pool's surface and, if the lid starts wet, above the film's.
    const x = n % nx;
    const level = loop && x >= COLUMN_WIDTH ? loop.lip - loop.fill - 0.5 : surface;
    const roof = loop
      ? loop.lip + loop.opening + loop.slope * (nx - GLASS_LAYERS - 1 - x)
      : nz - GLASS_LAYERS;
    const film = across * (roof - 0.5 - z) - scene.lidFilm;
    const outside = Math.min(z - level, scene.lidFilm > 0 ? film : Infinity);
    let rho = 0.5 * (rhoL + rhoV) - 0.5 * (rhoL - rhoV) * Math.tanh(2 * outside / START_WIDTH);
    if (scene.fluctuation) rho *= 1 + scene.fluctuation.density * (2 * random() - 1);
    mass += rho;
    // At rest each population is its weight times the density.
    for (let i = 0; i < Q; i++) f[i * cells + n] = W[i] * rho;
  }
  scene.startMass = mass;
  fluid.upload(f, T);
  scene.spill = { step: 0, rate: 0, total: 0 };
  stepKettle(scene, 1);
}

/**
 * Set the block's temperature, for the steps submitted after this call. Kept across resets.
 * @param {KettleScene} scene @param {number} superheat above boiling, as a share of Tc
 */
export function setHeater(scene, superheat) {
  scene.superheat = superheat;
  const { nx, ny } = scene.fluid.dims;
  const { x0, y0 } = blockCorner(scene.columnWidth, ny, scene.heaterWidth);
  for (let z = GLASS_LAYERS; z < GLASS_LAYERS + HEATER.height; z++) {
    for (let y = y0; y < y0 + scene.heaterWidth; y++) {
      scene.fluid.heat.setHeld(x0 + nx * (y + ny * z), scene.heaterWidth, BOILING + superheat * Tc);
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

/** The core of a loop's column starts this many cells in from its box's sides. */
const CORE = 18;
/** Liquid up to this many cells over the lip counts as the pocket's, not the roof's. */
const SPILL = 8;

/**
 * @typedef {object} KettleMeasure what the kettle is doing now
 * @property {number} mass the fluid's mass over its mass at the start
 * @property {number} attached cells of vapor in the pool that touch the block, directly or
 *   through other vapor: what is growing on it
 * @property {number} risen cells of vapor in the pool that do not: bubbles that have left it
 * @property {number} risenHeight how far the lowest of those is over the block's top, in cells
 *   (0 with none)
 * @property {number} dry cells of vapor in the layer on the block's top, of its 784
 * @property {number} poolLiquid the liquid's mass (Σρ over liquid cells) in the column under the
 *   level that parts pocket from roof, which takes in what runs down the wall to the pool,
 * @property {number} pocketLiquid over the pocket and on its lip, and
 * @property {number} roofLiquid above that: on the roof and the glass near it (all three count
 *   the whole box as the pool in a straight column)
 * @property {number} poolLevel the height of the pool's surface over the box's bottom, in cells:
 *   the lowest layer over the block that is mostly vapor
 * @property {number} overLip liquid's mass flowing over the lip to the pool, a step (negative:
 *   to the pocket; 0 in a straight column)
 * @property {number} returned liquid's mass that has run over the lip to the pool since the
 *   start, less what ran the other way: the flow at each look times the steps between looks,
 *   so it is as good as the looks are close together; what crosses more than SPILL cells over
 *   the lip is not counted
 * @property {number} wetRoof the share of the roof with liquid on it (of the lid, in a straight
 *   column)
 * @property {number} heatIn heat the block gives the fluid, a step, and
 * @property {number} heatOut heat the roof or lid takes from it, a step, both in lattice units as
 *   the fluid lies now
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
  const { fluid, kinds, materials, surfaceDensity, loop, columnWidth } = scene;
  const { nx, ny, nz } = fluid.dims;
  const layer = nx * ny, cells = layer * nz;
  const measuredAt = fluid.steps, before = scene.spill;
  const flow = await readFloats(scene.device, scene.density);
  const T = await fluid.heat.read();
  const rho = new Float32Array(cells);
  const blockTop = GLASS_LAYERS + HEATER.height;
  // Where the liquid is. The pocket is told from the roof by height, a little over the lip, where
  // the liquid spilling over it still counts as the pocket's.
  const parting = loop ? loop.lip + SPILL : nz, wall = columnWidth - GLASS_LAYERS;
  let poolLiquid = 0, pocketLiquid = 0, roofLiquid = 0, overLip = 0, roofCells = 0, wetCells = 0;
  let mass = 0, fastest = 0, hottest = -Infinity, coldest = Infinity, failed = false;
  // Each layer's mean density, and whether it holds vapor alone.
  const layerMean = new Float32Array(nz),
    coreMean = new Float32Array(nz),
    vaporAlone = new Uint8Array(nz);
  for (let z = 0; z < nz; z++) {
    let sum = 0, count = 0, coreSum = 0, coreCount = 0, allVapor = true;
    for (let n = z * layer; n < (z + 1) * layer; n++) {
      if (kinds[n]) continue;
      const r = flow[4 * n + 3];
      rho[n] = r;
      if (!Number.isFinite(r) || !Number.isFinite(T[n])) failed = true;
      mass += r;
      const x = n % nx;
      if (r >= surfaceDensity) {
        if (z >= parting) roofLiquid += r;
        else if (x >= wall) pocketLiquid += r;
        else poolLiquid += r;
        // Over the lip's first layer of cells, next to the column.
        if (loop && x === wall && z < parting) overLip -= r * flow[4 * n];
      }
      if (inLid(fluid.dims, loop, n + layer)) {
        roofCells++;
        if (r >= surfaceDensity) wetCells++;
      }
      fastest = Math.max(fastest, Math.hypot(flow[4 * n], flow[4 * n + 1], flow[4 * n + 2]));
      hottest = Math.max(hottest, T[n]);
      coldest = Math.min(coldest, T[n]);
      // The pool and the vapor over it are the column's: the pocket beside it doesn't count.
      if (x >= wall) continue;
      sum += r;
      count++;
      // Round a loop's column liquid creeps along the wetted walls: only its core is looked at.
      const y = Math.floor(n / nx) % ny;
      if (loop && (x < CORE || x >= columnWidth - CORE || y < CORE || y >= ny - CORE)) continue;
      coreSum += r;
      coreCount++;
      if (r >= surfaceDensity) allVapor = false;
    }
    if (count > 0) {
      layerMean[z] = sum / count;
    }
    if (coreCount > 0) {
      coreMean[z] = coreSum / coreCount;
      vaporAlone[z] = allVapor ? 1 : 0;
    }
  }
  // A layer counts as vapor over the pool only well clear of liquid and walls: the surface
  // between liquid and vapor is several cells thick, and its outer layers are below the
  // surface's density too.
  let vaporLow = Infinity, vaporHigh = 0;
  for (let z = SURFACE_CLEAR; z < nz - SURFACE_CLEAR; z++) {
    if (vaporAlone.subarray(z - SURFACE_CLEAR, z + SURFACE_CLEAR + 1).includes(0)) continue;
    vaporLow = Math.min(vaporLow, coreMean[z]);
    vaporHigh = Math.max(vaporHigh, coreMean[z]);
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
    if (kinds[n] || rho[n] >= surfaceDensity || n % nx >= wall) continue;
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
  const isBlock = (/** @type {number} */ n) => materials[n] === MATERIAL.metal;
  const heatIn = heatFromWalls(fluid.dims, CONDUCTION, kinds, rho, T, isBlock);
  const heatOut = -heatFromWalls(fluid.dims, CONDUCTION, kinds, rho, T, (n) => !isBlock(n));
  const spill = {
    step: measuredAt,
    rate: overLip,
    total: before.total + 0.5 * (before.rate + overLip) * (measuredAt - before.step),
  };
  // Not if the kettle was reset while this look was being read back: the count starts again.
  if (scene.spill === before) scene.spill = spill;
  return {
    mass: mass / scene.startMass,
    attached,
    risen: poolVapor - attached,
    risenHeight: lowest < 0 ? 0 : Math.floor(lowest / layer) - blockTop,
    dry,
    poolLiquid,
    poolLevel: surfaceNow,
    pocketLiquid,
    roofLiquid,
    overLip,
    returned: spill.total,
    wetRoof: wetCells / roofCells,
    heatIn,
    heatOut,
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
