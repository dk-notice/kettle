// The pool: Kettle's first scene, an experiment (docs/plan.md, K1). A sealed glass box holding a
// pool of liquid under gas, two fluids that do not mix (src/sim/phase_field.js), with bubbles of
// gas started near its floor. Gravity lifts them through the pool and they burst at its surface.
// There is no heat: no bubble forms on its own, and a reset starts them again.
//
// The plume is the same pool with, in place of those bubbles, a hot metal plate set into its
// floor. The plate warms the liquid (src/sim/liquid_heat.js), and bubbles too small for the grid
// form on it where the liquid is hot enough, as particles (src/sim/particle_bubbles.js).

import { MATERIAL } from "../render/surface.js";
import { createPhaseField } from "../sim/phase_field.js";

/**
 * The pool's box, walls included, and the pool's depth in cells. About as much gas stands over the
 * pool as the pool is deep: more only slows the simulation (docs/features/phase-field.md).
 */
export const POOL_BOX = { nx: 96, ny: 96, nz: 128 };
export const POOL_DEPTH = 60;
/** The glass's thickness, in cells, on every side, floor and lid included. */
const GLASS_LAYERS = 2;
/** The boundary's width between liquid and gas, in cells, and the liquid's density over the gas's. */
const WIDTH = 4;
const DENSITY_RATIO = 100;
/** How far above the floor a bubble's lowest point starts, in cells. */
const BUBBLE_CLEARANCE = 4;

/**
 * The bubbles the pool starts with: diameter in cells, and where the centre lies across the box,
 * as fractions of its inside width. K1's marks are on the three smallest.
 * @type {ReadonlyArray<{ diameter: number, x: number, y: number }>}
 */
export const POOL_BUBBLES = [
  { diameter: 8, x: 0.2, y: 0.25 },
  { diameter: 10, x: 0.5, y: 0.2 },
  { diameter: 12, x: 0.8, y: 0.25 },
  { diameter: 16, x: 0.3, y: 0.72 },
  { diameter: 20, x: 0.7, y: 0.72 },
];

/** What the page's sliders start at and may reach, in lattice units. */
export const POOL_GRAVITY = { start: 1e-4, max: 5e-4 };
export const POOL_SURFACE_TENSION = { start: 5e-3, min: 5e-4, max: 2e-2 };
export const POOL_VISCOSITY = { start: 0.005, min: 0.002, max: 0.05 };
/**
 * The gas's kinematic viscosity, whatever the liquid's (air's is about 15 times water's). With a
 * gas as thin as a liquid of 0.01, a 20-cell bubble under gravity 5e-4 failed within 200 steps.
 */
const GAS_VISCOSITY = 0.05;

/**
 * The liquid's thermal diffusivity: a viscosity of 0.01 over 7, water's Prandtl number near room
 * temperature. It sets how much steam the plate makes, so it stayed when the pool's starting
 * viscosity was halved. At 0.01 over 1.75, water's at boiling, the bubbles merged into slugs 15 to
 * 25 cells across and the run failed.
 */
const DIFFUSIVITY = 0.01 / 7;
/**
 * How far a cell of liquid cools, in degrees, to give one cell of vapor, with water's latent heat
 * (2,257 kJ/kg) and specific heat (4.2 kJ/kg K) and this gas's density, a hundredth of the
 * liquid's. (Real steam at 1 bar is 1,600 times lighter than water: 0.34 degrees.)
 */
const LATENT_HEAT = 2257 / 4.2 / DENSITY_RATIO;

/**
 * How much lighter water is for each degree it warms, near boiling: its volume's expansion
 * coefficient at 100 °C, 7.5e-4 per kelvin (Kell, J. Chem. Eng. Data 20, 97 (1975)).
 */
const WATER_EXPANSION = 7.5e-4;

/**
 * The plume: its hot plate, its sites and its bubbles. Temperatures are in degrees above boiling.
 * @typedef {object} Plume
 * @property {number} sites how many, spread over a round patch in the middle of the plate
 * @property {number} patch the patch's diameter, as a fraction of the box's inside width; the
 *   plate is the square round it
 * @property {number} plate how hot the plate is
 * @property {number} start how hot the liquid starts
 * @property {number} readiest @property {number} slowest how hot the liquid on a site must be for
 *   a bubble to form there: the sites are spread between the two
 * @property {number} slotsPerSite the most bubbles of one site's making alive at once
 * @property {number} smallest @property {number} largest the diameters bubbles are born with,
 *   in cells
 * @property {number} boost how many times the grid's gravity the bubbles' buoyancy is
 * @property {number} expansion how much lighter the liquid is for each degree above boiling, as
 *   a share of the difference between the liquid's and the gas's densities
 * @property {number} ripple how many steps of its lift at the grid's gravity (not boosted) a bubble
 *   bursting at the surface gives the liquid round it, downward, at once
 */

/** The plume scene's settings, and what the page's Heater slider may reach. */
/** @type {Plume} */
export const POOL_PLUME = {
  sites: 24,
  patch: 0.5,
  slotsPerSite: 16,
  plate: 12,
  start: -1,
  readiest: 4,
  slowest: 10,
  smallest: 1,
  largest: 1.5,
  boost: 3,
  expansion: 67 * WATER_EXPANSION,
  // 400 steps of its lift at the starting boost of 3, which it was tried at.
  ripple: 1200,
};
export const POOL_HEATER = { start: POOL_PLUME.plate, min: 0, max: 16 };
export const POOL_BOOST = { start: POOL_PLUME.boost, min: 1, max: 5 };

/**
 * @typedef {object} PoolScene
 * @property {GPUDevice} device
 * @property {import("../sim/phase_field.js").PhaseField} lattice
 * @property {GPUBuffer} density the flow field, vec4f(u, phi) a cell, for the renderer to read
 * @property {number} surfaceDensity the phase field's value drawn as the surface
 * @property {Uint8Array} materials what each cell is made of, for the renderer (MATERIAL)
 * @property {number} depth the pool's depth in cells
 * @property {ReadonlyArray<{ diameter: number, x: number, y: number }>} bubbles
 * @property {number} gravity @property {number} surfaceTension @property {number} viscosity
 *   as last set
 * @property {number} gasViscosity
 * @property {(() => GPUBuffer | null) | undefined} bubbleBuffer the buffer holding the particle
 *   bubbles now, for the renderer to read; undefined in a pool without a plume
 * @property {(() => number) | undefined} plateTemperature the hot plate's temperature now, in
 *   degrees above boiling, for the renderer's glow; undefined in a pool without a plume
 * @property {(() => GPUBuffer | null) | undefined} temperatureBuffer the buffer holding the
 *   liquid's temperature now, for the renderer to read; undefined in a pool without a plume
 * @property {Plume | null} plume the plume's settings as last set; null in a pool without one
 * @property {ReadonlyArray<{ slot: number, x: number, y: number, z: number, radius: number }>} particles
 *   particle bubbles a reset starts with
 */

/**
 * Create the pool with its bubbles at the start.
 * @param {import("./gpu.js").Gpu} gpu
 * @param {{ box?: import("../sim/collide_stream.js").Dims, depth?: number,
 *   bubbles?: ReadonlyArray<{ diameter: number, x: number, y: number }>, gravity?: number,
 *   surfaceTension?: number, viscosity?: number, gasViscosity?: number, plume?: Plume,
 *   particles?: PoolScene["particles"] }} [options] K1's box, pool and bubbles and the
 *   sliders' starting values unless given; no plume unless given, and no particle bubbles at
 *   the start
 * @returns {Promise<PoolScene>}
 */
export async function startPool(gpu, options = {}) {
  const {
    box = POOL_BOX,
    depth = POOL_DEPTH,
    bubbles = POOL_BUBBLES,
    gravity = POOL_GRAVITY.start,
    surfaceTension = POOL_SURFACE_TENSION.start,
    viscosity = POOL_VISCOSITY.start,
    gasViscosity = GAS_VISCOSITY,
    plume = null,
    particles = [],
  } = options;
  const { nx, ny, nz } = box;
  const materials = new Uint8Array(nx * ny * nz);
  const g = GLASS_LAYERS;
  for (let z = 0; z < nz; z++) {
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        if (x < g || y < g || z < g || x >= nx - g || y >= ny - g || z >= nz - g) {
          const hot = plume && z < g && onPlate(box, plume, x, nx) && onPlate(box, plume, y, ny);
          materials[x + nx * (y + ny * z)] = hot ? MATERIAL.metal : MATERIAL.glass;
        }
      }
    }
  }
  const lattice = await createPhaseField(gpu.device, box, {
    viscosity,
    gasViscosity,
    surfaceTension,
    width: WIDTH,
    rhoGas: 1 / DENSITY_RATIO,
    gravity,
    surfaceZ: surfaceHeight(depth),
    solid: materials.map((m) => m === MATERIAL.fluid ? 0 : 1),
    particles: plume
      ? {
        sites: plumeSites(box, plume),
        slotsPerSite: plume.slotsPerSite,
        low: [g - 0.5, g - 0.5, g - 0.5],
        high: [nx - g - 0.5, ny - g - 0.5, nz - g - 0.5],
        smallest: plume.smallest,
        largest: plume.largest,
        boost: plume.boost,
        ripple: plume.ripple,
      }
      : undefined,
    heat: plume
      ? {
        diffusivity: DIFFUSIVITY,
        latentHeat: LATENT_HEAT,
        plate: plume.plate,
        expansion: plume.expansion,
        plateCells: materials.map((m) => m === MATERIAL.metal ? 1 : 0),
      }
      : undefined,
  });
  /** @type {PoolScene} */
  const scene = {
    device: gpu.device,
    lattice,
    density: lattice.flow,
    surfaceDensity: 0.5,
    materials,
    depth,
    bubbles,
    gravity,
    surfaceTension,
    viscosity,
    gasViscosity,
    bubbleBuffer: plume ? () => lattice.particleBuffer : undefined,
    temperatureBuffer: plume ? () => lattice.temperatureBuffer : undefined,
    plateTemperature: plume ? () => scene.plume?.plate ?? 0 : undefined,
    plume: plume && { ...plume },
    particles,
  };
  resetPool(scene);
  return scene;
}

/**
 * Whether a cell of the floor is in the plume's plate, along one axis: the plate is the square
 * round the sites' patch, a cell wider on each side.
 * @param {import("../sim/collide_stream.js").Dims} box @param {Plume} plume
 * @param {number} at the cell's place along the axis @param {number} length the box's, along it
 * @returns {boolean}
 */
function onPlate({ nx, ny }, plume, at, length) {
  const reach = 0.5 * plume.patch * (Math.min(nx, ny) - 2 * GLASS_LAYERS);
  return Math.abs(at - (length - 1) / 2) <= reach + 1;
}

/**
 * Where a plume's sites are, on the floor's surface: spread evenly over a round patch in the
 * middle, as a sunflower's seeds are (each a golden angle round from the last, Vogel 1979); and
 * how hot the liquid on each must be. The steps of that go round the sites in an order that
 * leaves no ring or side of the patch readier than another.
 * @param {import("../sim/collide_stream.js").Dims} box @param {Plume} plume
 * @returns {number[][]} [x, y, z, temperature], in cells and degrees above boiling
 */
function plumeSites({ nx, ny }, plume) {
  const reach = 0.5 * plume.patch * (Math.min(nx, ny) - 2 * GLASS_LAYERS);
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  return Array.from({ length: plume.sites }, (_, k) => {
    const r = reach * Math.sqrt((k + 0.5) / plume.sites);
    return [
      (nx - 1) / 2 + r * Math.cos(k * goldenAngle),
      (ny - 1) / 2 + r * Math.sin(k * goldenAngle),
      GLASS_LAYERS - 0.5,
      // Multiples of an irrational number, less their whole part, fill 0 to 1 evenly. Not of the
      // golden ratio, which sets the angle: all the readiest sites would be on one side.
      plume.readiest + (plume.slowest - plume.readiest) * ((Math.SQRT2 * k) % 1),
    ];
  });
}

/**
 * The height of the pool's surface at rest, in cell coordinates: halfway between the top layer of
 * liquid and the first of gas.
 * @param {number} depth @returns {number}
 */
function surfaceHeight(depth) {
  return GLASS_LAYERS + depth - 0.5;
}

/**
 * Where a bubble of the scene starts: its centre in cell coordinates and its radius.
 * @param {PoolScene} scene @param {{ diameter: number, x: number, y: number }} bubble
 * @returns {{ x: number, y: number, z: number, radius: number }}
 */
export function bubbleStart(scene, bubble) {
  const { nx, ny } = scene.lattice.dims;
  const radius = bubble.diameter / 2;
  return {
    x: GLASS_LAYERS - 0.5 + bubble.x * (nx - 2 * GLASS_LAYERS),
    y: GLASS_LAYERS - 0.5 + bubble.y * (ny - 2 * GLASS_LAYERS),
    z: GLASS_LAYERS - 0.5 + BUBBLE_CLEARANCE + radius,
    radius,
  };
}

/**
 * Put the pool back to its start, at rest: a flat surface, and each bubble a sphere near the
 * floor, holding the pressure surface tension gives it.
 * @param {PoolScene} scene
 */
export function resetPool(scene) {
  const { lattice, materials, depth, surfaceTension } = scene;
  const { nx, ny, nz } = lattice.dims;
  const surface = surfaceHeight(depth);
  const starts = scene.bubbles.map((b) => bubbleStart(scene, b));
  const phi = new Float32Array(lattice.cells);
  const pressure = new Float32Array(lattice.cells);
  /** @param {number} outside cells outside a boundary @returns {number} the profile at rest */
  const profile = (outside) => 0.5 + 0.5 * Math.tanh(2 * outside / WIDTH);
  for (let z = 0; z < nz; z++) {
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        const n = x + nx * (y + ny * z);
        if (materials[n] !== MATERIAL.fluid) continue;
        let value = profile(surface - z);
        for (const b of starts) {
          const inBubble = 1 - profile(Math.hypot(x - b.x, y - b.y, z - b.z) - b.radius);
          value = Math.min(value, 1 - inBubble);
          // Laplace's pressure, 2 sigma / R, and the pressure that carries the gas's buoyancy,
          // rising with height: without it the gas starts with nothing to hold it, at 99 times
          // gravity. As the kernel carries pressure: over rho cs².
          const rho = (1 + (DENSITY_RATIO - 1) * value) / DENSITY_RATIO;
          const buoyancy = (1 - 1 / DENSITY_RATIO) * scene.gravity * (z - b.z);
          pressure[n] += inBubble * (2 * surfaceTension / b.radius + buoyancy) / (rho / 3);
        }
        phi[n] = value;
      }
    }
  }
  lattice.upload(phi, pressure, scene.particles, scene.plume?.start);
}

/**
 * Run the simulation `count` steps on.
 * @param {PoolScene} scene @param {number} count
 */
export function stepPool(scene, count) {
  const encoder = scene.device.createCommandEncoder();
  const pass = encoder.beginComputePass();
  scene.lattice.encode(pass, count);
  pass.end();
  scene.device.queue.submit([encoder.finish()]);
}

/** @param {PoolScene} scene @param {number} gravity downwards, in lattice units */
export function setPoolGravity(scene, gravity) {
  scene.gravity = gravity;
  scene.lattice.setGravity(gravity);
}

/** @param {PoolScene} scene @param {number} surfaceTension in lattice units */
export function setPoolSurfaceTension(scene, surfaceTension) {
  scene.surfaceTension = surfaceTension;
  scene.lattice.setSurfaceTension(surfaceTension);
}

/** @param {PoolScene} scene @param {number} viscosity of the liquid, in lattice units */
export function setPoolViscosity(scene, viscosity) {
  scene.viscosity = viscosity;
  scene.lattice.setViscosity(viscosity, scene.gasViscosity);
}

/**
 * Turn the plume's hot plate up or down.
 * @param {PoolScene} scene @param {number} plate in degrees above boiling
 */
export function setPoolHeater(scene, plate) {
  if (!scene.plume || !scene.lattice.heat) throw new Error("this pool has no hot plate");
  scene.plume.plate = plate;
  scene.lattice.heat.setPlate(plate);
}

/**
 * How strong the plume's bubbles' buoyancy is.
 * @param {PoolScene} scene @param {number} boost times the grid's gravity
 */
export function setPoolBoost(scene, boost) {
  if (!scene.plume || !scene.lattice.particles) throw new Error("this pool has no plume");
  scene.plume.boost = boost;
  scene.lattice.particles.setBoost(boost);
}

/**
 * @typedef {object} PoolMeasurement
 * @property {number} liquid the liquid's volume in cells, the sum of the phase field
 * @property {number} lowest @property {number} highest the phase field's extremes: outside 0 to
 *   1 it has overshot, the first sign of an unstable run
 * @property {number} speed the fastest flow, in cells a step
 * @property {number[]} bubbles the gas, in cells, under the pool's surface in each bubble's
 *   column: a square about its starting place, twice its diameter wide
 * @property {number[]} heights the height of that gas's centre above the floor, in cells; NaN
 *   with no gas there
 * @property {import("../sim/particle_bubbles.js").ParticleBubble[]} particles the particle
 *   bubbles alive; none in a pool without a plume
 * @property {number} temperature the liquid's mean, in degrees above boiling; NaN without a plume
 */

/**
 * Measure the pool as of its last step.
 * @param {PoolScene} scene
 * @returns {Promise<PoolMeasurement>}
 */
export async function measurePool(scene) {
  const flow = await scene.lattice.readFlow();
  const particles = await scene.lattice.readParticles();
  const temperature = await scene.lattice.readTemperature();
  const { nx, ny, nz } = scene.lattice.dims;
  // Below the surface by more than its own width, so the surface's gas side isn't counted.
  const top = Math.floor(surfaceHeight(scene.depth) - WIDTH);
  const starts = scene.bubbles.map((b) => bubbleStart(scene, b));
  const bubbles = starts.map(() => 0);
  const moments = starts.map(() => 0);
  let warmth = 0, wet = 0;
  let liquid = 0, lowest = Infinity, highest = -Infinity, speed = 0;
  for (let z = GLASS_LAYERS; z < nz - GLASS_LAYERS; z++) {
    for (let y = GLASS_LAYERS; y < ny - GLASS_LAYERS; y++) {
      for (let x = GLASS_LAYERS; x < nx - GLASS_LAYERS; x++) {
        const at = 4 * (x + nx * (y + ny * z));
        const phi = flow[at + 3];
        liquid += phi;
        lowest = Math.min(lowest, phi);
        highest = Math.max(highest, phi);
        speed = Math.max(speed, Math.hypot(flow[at], flow[at + 1], flow[at + 2]));
        // The cells that have a temperature (liquid_heat.wgsl).
        if (temperature && phi >= 0.5) {
          warmth += temperature[at / 4];
          wet++;
        }
        if (z > top) continue;
        starts.forEach((b, k) => {
          if (Math.abs(x - b.x) <= 2 * b.radius && Math.abs(y - b.y) <= 2 * b.radius) {
            bubbles[k] += 1 - phi;
            moments[k] += (1 - phi) * (z - GLASS_LAYERS + 0.5);
          }
        });
      }
    }
  }
  return {
    liquid,
    lowest,
    highest,
    speed,
    bubbles,
    heights: moments.map((m, k) => bubbles[k] > 1e-6 ? m / bubbles[k] : NaN),
    particles,
    temperature: temperature ? warmth / wet : NaN,
  };
}

/** @param {PoolScene} scene */
export function endPool(scene) {
  scene.lattice.destroy();
}
