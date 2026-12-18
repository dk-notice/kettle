// The droplet scene: a blob of the model fluid's liquid in its vapor, in a box whose edges wrap
// round, stepped by the simulation's own kernel, either floating, where surface tension alone
// pulls it into a sphere, or resting on a floor that meets its surface at a chosen contact angle.
// No gravity yet.

import { omegaFor } from "../physics/cascaded.js";
import { Q, W } from "../physics/d3q19.js";
import { coexistence } from "../physics/maxwell.js";
import { criticalPoint, PAPERS_FLUID } from "../physics/peng_robinson.js";
import { SIGMA } from "../physics/pseudopotential.js";
import { sphericalCap } from "../physics/wetting.js";
import { createCollideStream } from "../sim/collide_stream.js";

/**
 * The settings the static-droplet validation ran at (docs/validation/static-droplet.md): 0.86 Tc,
 * viscosity 0.1, Fei et al. 2020's rates, a 96³ box. A droplet of radius 24 holds there; much
 * smaller ones evaporate.
 */
const TEMPERATURE = 0.86 * criticalPoint(PAPERS_FLUID).Tc;
const VISCOSITY = 0.1;
const RATES = { bulk: 0.8, third: 1.2, fourth: 1.2 };
export const DROPLET_BOX = 96;
export const DROPLET_RADIUS = 24;
/** The blob starts this many times longer along x than a sphere of the same volume. */
export const DROPLET_STRETCH = 1.5;
/** Width of the starting tanh profile, in cells, as the validation suites'. */
const START_WIDTH = 5;

/** The contact angles the app offers, in degrees: the ones the contact-angle suite marks. */
export const FLOOR_ANGLES = [45, 90, 135];
/**
 * The floor scene's box: wide enough that the flattest droplet's base (about 73 cells across at
 * 45°) stays clear of its copies across the wrapped edges, tall enough for the tallest (about 35
 * cells at 135°). The floor is the bottom two layers, as in tests/validation/contact_angle_test.js.
 */
export const FLOOR_BOX = { nx: 96, ny: 96, nz: 48 };
const FLOOR_LAYERS = 2;
/** The floor droplet holds the volume of a sphere of this radius. */
export const FLOOR_VOLUME_RADIUS = 20;
/** It starts as a cap this many degrees from its angle, towards 90°, as the suite's droplets do:
 * so it visibly spreads or beads up, but not so hard that it jumps off the floor. */
const FLOOR_START_OFFSET = 15;

/**
 * @typedef {object} DropletScene
 * @property {GPUDevice} device
 * @property {import("../sim/collide_stream.js").CollideStream} lattice
 * @property {GPUBuffer} density the flow field, vec4f(u, rho) a cell, for the renderer to read
 * @property {number} surfaceDensity halfway between the vapor's and the liquid's density
 * @property {number} radius the radius of the sphere with the starting blob's volume
 * @property {number} stretch how many times longer than that sphere the blob starts along x
 *   (floating only)
 * @property {number | null} contactAngle the floor's angle in degrees, or null for no floor
 */

/**
 * Create the scene with its droplet at the start.
 * @param {import("./gpu.js").Gpu} gpu
 * @param {{ size?: number, radius?: number, stretch?: number, contactAngle?: number }} [options]
 *   floating: the box's edge in cells, the radius of the sphere with the blob's volume, and its
 *   stretch along x (1: a sphere). With `contactAngle` (degrees), the droplet rests on a floor
 *   at that angle in FLOOR_BOX instead, and the other options are ignored.
 * @returns {Promise<DropletScene>}
 */
export async function startDroplet(gpu, options = {}) {
  const { rhoL, rhoV } = coexistence(TEMPERATURE, PAPERS_FLUID);
  const floor = options.contactAngle;
  const { size = DROPLET_BOX, stretch = DROPLET_STRETCH } = options;
  const radius = floor === undefined ? options.radius ?? DROPLET_RADIUS : FLOOR_VOLUME_RADIUS;
  const dims = floor === undefined ? { nx: size, ny: size, nz: size } : FLOOR_BOX;
  /** @type {Uint8Array | undefined} */
  let solid;
  if (floor !== undefined) {
    solid = new Uint8Array(dims.nx * dims.ny * dims.nz);
    solid.fill(1, 0, dims.nx * dims.ny * FLOOR_LAYERS);
  }
  const lattice = await createCollideStream(gpu.device, dims, "esoteric-pull", {
    omega: omegaFor(VISCOSITY),
    rates: RATES,
    phase: { fluid: PAPERS_FLUID, temperature: TEMPERATURE, sigma: SIGMA },
    solid,
    contactAngle: floor,
  });
  if (!lattice.flow) throw new Error("no flow field with the force on");
  /** @type {DropletScene} */
  const scene = {
    device: gpu.device,
    lattice,
    density: lattice.flow,
    surfaceDensity: 0.5 * (rhoL + rhoV),
    radius,
    stretch: floor === undefined ? stretch : 1,
    contactAngle: floor ?? null,
  };
  resetDroplet(scene);
  return scene;
}

/**
 * Put the scene's droplet back to its start, at rest: floating, an ellipsoid stretched along x;
 * on a floor, a spherical cap meeting it FLOOR_START_OFFSET degrees from the floor's angle,
 * towards 90°.
 * @param {DropletScene} scene
 */
export function resetDroplet(scene) {
  const { rhoL, rhoV } = coexistence(TEMPERATURE, PAPERS_FLUID);
  const { lattice, radius, stretch, contactAngle } = scene;
  const { nx, ny, nz } = lattice.dims;
  const cells = lattice.cells;
  // An ellipsoid of the sphere's volume: `stretch` times longer along x, thinner across.
  const along = 1 / stretch, across = Math.sqrt(stretch);
  // On a floor: the sphere the cap is cut from, its centre `lift` above the wall, which lies
  // halfway between the floor's top layer and the first fluid one.
  const wall = FLOOR_LAYERS - 0.5;
  const cap = contactAngle === null ? null : sphericalCap(
    radius,
    contactAngle + (contactAngle < 90 ? FLOOR_START_OFFSET : -FLOOR_START_OFFSET),
  );
  const rho = new Float32Array(cells);
  for (let z = cap ? FLOOR_LAYERS : 0; z < nz; z++) {
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        // The radius of the sphere this point would lie on if the blob were unstretched. The
        // profile across the surface is Fei et al. 2020's starting one (Phys. Fluids 32, 103312,
        // Eq. 22), as in tests/validation/static_droplet_test.js.
        const r = cap
          ? Math.hypot(x - nx / 2, y - ny / 2, z - wall - cap.lift) - cap.radius + radius
          : Math.hypot((x - nx / 2) * along, (y - ny / 2) * across, (z - nz / 2) * across);
        rho[x + nx * (y + ny * z)] = 0.5 * (rhoL + rhoV) -
          0.5 * (rhoL - rhoV) * Math.tanh(2 * (r - radius) / START_WIDTH);
      }
    }
  }
  // At rest each population is its weight times the density (as fillRest in collide_stream.js).
  const start = new Float32Array(cells * Q);
  for (let i = 0; i < Q; i++) {
    const row = start.subarray(i * cells, (i + 1) * cells);
    for (let n = 0; n < cells; n++) row[n] = W[i] * rho[n];
  }
  lattice.upload(start);
  // The flow field holds the density only once a step has run, and the renderer reads it there.
  stepDroplet(scene, 1);
}

/**
 * Run the simulation `count` steps on.
 * @param {DropletScene} scene @param {number} count
 */
export function stepDroplet(scene, count) {
  const encoder = scene.device.createCommandEncoder();
  const pass = encoder.beginComputePass();
  scene.lattice.encode(pass, count);
  pass.end();
  scene.device.queue.submit([encoder.finish()]);
}

/** @param {DropletScene} scene */
export function endDroplet(scene) {
  scene.lattice.destroy();
}
