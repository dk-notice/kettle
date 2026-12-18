// The droplet scene: a blob of the model fluid's liquid in its vapor, in a box whose edges wrap
// round, stepped by the simulation's own kernel, either floating, where surface tension alone
// pulls it into a sphere, or resting on a floor that meets its surface at a chosen contact angle,
// or held on a floor by contact-angle hysteresis and pushed along it; or droplets clinging to the
// glass of the sealed column (column.js) against a gravity the page sets.

import { omegaFor } from "../physics/cascaded.js";
import { Q, W } from "../physics/d3q19.js";
import { coexistence } from "../physics/maxwell.js";
import { criticalPoint, PAPERS_FLUID } from "../physics/peng_robinson.js";
import { SIGMA } from "../physics/pseudopotential.js";
import { sphericalCap } from "../physics/wetting.js";
import { MATERIAL } from "../render/surface.js";
import { readFloats } from "../sim/readback.js";
import { createCollideStream } from "../sim/collide_stream.js";
import {
  COLUMN_BOX,
  columnAngles,
  columnMaterials,
  GLASS_LAYERS,
  GLASS_WINDOW,
  outsideDroplets,
} from "./column.js";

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
 * The pushed scene's floor: a hysteresis window, as in tests/validation/hysteresis_test.js, whose
 * droplet, pushed as here by buoyancy from Maxwell's vapor density, held at 1.1 times Furmidge's
 * force and slid at 1.3 times.
 */
export const PUSH_WINDOW = { receding: 70, advancing: 110 };
/** The largest push the page offers, in multiples of Furmidge's force. */
export const MAX_PUSH = 3;
/**
 * Steps the pushed scene's droplet settles at a fixed 90° before the window is set: started
 * straight from its profile, it loses liquid while its densities settle and, held, flattens.
 */
const PUSH_SETTLE_STEPS = 8000;
/**
 * The largest gravity the page offers in the column, in multiples of Furmidge's weight for its
 * first droplet: a single droplet on a wall broke free between 1.1 and 1.3 times
 * (docs/validation/clinging-droplet.md).
 */
export const MAX_GRAVITY = 3;
/** Steps the column's droplets settle at a fixed angle, without gravity, before the glass gets
 * its window: fewer than the pushed scene's, since while they settle they also ripen. */
const COLUMN_SETTLE_STEPS = 4000;
/** Steps per GPU submission while settling. */
const SETTLE_CHUNK = 500;
/** Surface tension of a flat surface at these settings (step 3b, liquid-vapor-force.md). */
const SURFACE_TENSION = 0.068;

/**
 * @typedef {object} DropletScene
 * @property {GPUDevice} device
 * @property {import("../sim/collide_stream.js").CollideStream} lattice
 * @property {GPUBuffer} density the flow field, vec4f(u, rho) a cell, for the renderer to read
 * @property {number} surfaceDensity halfway between the vapor's and the liquid's density
 * @property {number} radius the radius of the sphere with the starting blob's volume (not used
 *   in the column, whose droplets COLUMN_DROPLETS sizes)
 * @property {number} stretch how many times longer than that sphere the blob starts along x
 *   (floating only)
 * @property {number | null} contactAngle the floor's angle in degrees, or null for no floor (and
 *   in the column, whose walls have angles of their own)
 * @property {boolean} column the glass column with its droplets (column.js)
 * @property {Uint8Array | null} materials what each cell is made of, for the renderer (MATERIAL):
 *   the floor is glass; null with no walls
 * @property {boolean} pushed held by PUSH_WINDOW and pushed along the floor (setPush)
 * @property {number} push the push along x, in multiples of Furmidge's force
 * @property {number} gravity gravity down the column, in multiples of Furmidge's weight for its
 *   first droplet (setColumnGravity)
 * @property {number} furmidgeGravity the lattice gravity at which the settled droplet (pushed: the
 *   floor's; column: the first on the glass) is pulled with Furmidge's force, σ w (cos θR −
 *   cos θA); 0 in the other scenes
 */

/**
 * Create the scene with its droplet at the start.
 * @param {import("./gpu.js").Gpu} gpu
 * @param {{ size?: number, radius?: number, stretch?: number, contactAngle?: number,
 *   pushed?: boolean, column?: boolean }} [options] floating: the box's edge in cells, the
 *   radius of the sphere with the blob's volume, and its stretch along x (1: a sphere). With `contactAngle` (degrees), the
 *   droplet rests on a floor at that angle in FLOOR_BOX instead, and the other options are
 *   ignored. With `pushed`, it rests on a floor with PUSH_WINDOW, unpushed at first (setPush).
 *   With `column`, the scene is the glass column with its droplets, and the rest are ignored.
 * @returns {Promise<DropletScene>}
 */
export async function startDroplet(gpu, options = {}) {
  const { rhoL, rhoV } = coexistence(TEMPERATURE, PAPERS_FLUID);
  const column = options.column ?? false;
  const pushed = !column && (options.pushed ?? false);
  // The pushed droplet settles at 90° (resetDroplet) before its window is set.
  const floor = column ? undefined : pushed ? 90 : options.contactAngle;
  const { size = DROPLET_BOX, stretch = DROPLET_STRETCH } = options;
  const radius = floor === undefined ? options.radius ?? DROPLET_RADIUS : FLOOR_VOLUME_RADIUS;
  const dims = column
    ? COLUMN_BOX
    : floor === undefined
    ? { nx: size, ny: size, nz: size }
    : FLOOR_BOX;
  /** @type {Uint8Array | null} */
  let materials = null;
  if (column) materials = columnMaterials();
  else if (floor !== undefined) {
    materials = new Uint8Array(dims.nx * dims.ny * dims.nz);
    materials.fill(MATERIAL.glass, 0, dims.nx * dims.ny * FLOOR_LAYERS);
  }
  const lattice = await createCollideStream(gpu.device, dims, "esoteric-pull", {
    omega: omegaFor(VISCOSITY),
    rates: RATES,
    phase: { fluid: PAPERS_FLUID, temperature: TEMPERATURE, sigma: SIGMA },
    solid: materials ? materials.map((m) => m === MATERIAL.fluid ? 0 : 1) : undefined,
    contactAngle: column && materials ? columnAngles(materials, false) : floor,
    gravity: pushed || column ? 0 : undefined,
    // In the sealed column buoyancy is measured from the vapor's density, which leaves the vapor
    // without a force: measured from the fluid's mean, the vapor is pressed against the lid
    // (docs/validation/sealed-column.md; owner, 2026-12-18). The pushed scene's too: from the
    // mean, the vapor is pushed the other way and blows back past the droplet, a headwind that
    // held it to 1.7 times Furmidge's force (docs/validation/hysteresis.md; recommended, owner
    // OK'd, 2026-12-18).
    buoyancyReference: column || pushed ? rhoV : undefined,
  });
  if (!lattice.flow) throw new Error("no flow field with the force on");
  /** @type {DropletScene} */
  const scene = {
    device: gpu.device,
    lattice,
    density: lattice.flow,
    surfaceDensity: 0.5 * (rhoL + rhoV),
    radius,
    stretch: floor === undefined && !column ? stretch : 1,
    contactAngle: floor ?? null,
    column,
    materials,
    pushed,
    push: 0,
    gravity: 0,
    furmidgeGravity: 0,
  };
  resetDroplet(scene);
  if (pushed || column) scene.furmidgeGravity = await furmidgeGravity(scene);
  return scene;
}

/**
 * The lattice gravity that pulls the settled droplet with Furmidge's force, σ w (cos θR − cos θA)
 * (Furmidge 1962, with his factor of 1): w is the base's width across the pull on the first fluid
 * layer, and the pull per unit of g is the droplet's Σ(ρ − ρ_ref), as gravity is applied as
 * buoyancy from ρ_ref. As tests/validation/hysteresis_test.js works it out for the pushed scene's
 * droplet on its floor, and clinging_droplet_test.js for the column's first droplet, the one on
 * the glass at the low end of x.
 * @param {DropletScene} scene
 * @returns {Promise<number>}
 */
async function furmidgeGravity(scene) {
  const flow = await readFloats(scene.device, scene.density);
  const { nx, ny, nz } = scene.lattice.dims;
  const { column } = scene;
  const window = column ? GLASS_WINDOW : PUSH_WINDOW;
  let low = ny, high = -1, excess = 0;
  for (let z = column ? 0 : FLOOR_LAYERS; z < nz; z++) {
    for (let y = 0; y < ny; y++) {
      // In the column, only the half next to the first droplet's wall.
      for (let x = 0; x < (column ? nx / 2 : nx); x++) {
        const rho = flow[4 * (x + nx * (y + ny * z)) + 3];
        if (rho <= scene.surfaceDensity) continue;
        excess += rho - scene.lattice.rhoMean;
        if (column ? x === GLASS_LAYERS : z === FLOOR_LAYERS) {
          low = Math.min(low, y);
          high = Math.max(high, y);
        }
      }
    }
  }
  const cos = (/** @type {number} */ deg) => Math.cos(deg * Math.PI / 180);
  const force = SURFACE_TENSION * (high - low + 1) *
    (cos(window.receding) - cos(window.advancing));
  if (!(excess > 0 && high >= low)) throw new Error("the droplet is gone");
  return force / excess;
}

/**
 * Push the pushed scene's droplet along x, in multiples of Furmidge's force: it holds below about
 * 1.1 and slides above about 1.3 (docs/validation/hysteresis.md). Kept across resets.
 * @param {DropletScene} scene @param {number} multiple
 */
export function setPush(scene, multiple) {
  if (!scene.pushed) throw new Error("only the pushed scene can be pushed");
  scene.push = multiple;
  scene.lattice.setGravity([multiple * scene.furmidgeGravity, 0, 0]);
}

/**
 * Set gravity down the column, in multiples of Furmidge's weight for its first droplet: a single
 * droplet clings at 1.1 and slides at 1.3 (docs/validation/clinging-droplet.md). Kept across resets.
 * @param {DropletScene} scene @param {number} multiple
 */
export function setColumnGravity(scene, multiple) {
  if (!scene.column) throw new Error("only the column has gravity");
  scene.gravity = multiple;
  scene.lattice.setGravity(multiple * scene.furmidgeGravity);
}

/**
 * Put the scene's droplet back to its start, at rest: floating, an ellipsoid stretched along x;
 * on a floor, a spherical cap meeting it FLOOR_START_OFFSET degrees from the floor's angle,
 * towards 90°; pushed, a hemisphere settled at a fixed 90° for PUSH_SETTLE_STEPS, unpushed, then
 * given PUSH_WINDOW and its push again; in the column, its droplets as COLUMN_DROPLETS places
 * them, settled at a fixed angle for COLUMN_SETTLE_STEPS without gravity, then the glass's window
 * and gravity again.
 * @param {DropletScene} scene
 */
export function resetDroplet(scene) {
  const { rhoL, rhoV } = coexistence(TEMPERATURE, PAPERS_FLUID);
  const { lattice, radius, stretch, contactAngle, pushed, column, materials } = scene;
  const { nx, ny, nz } = lattice.dims;
  const cells = lattice.cells;
  // An ellipsoid of the sphere's volume: `stretch` times longer along x, thinner across.
  const along = 1 / stretch, across = Math.sqrt(stretch);
  // On a floor: the sphere the cap is cut from, its centre `lift` above the wall, which lies
  // halfway between the floor's top layer and the first fluid one.
  const wall = FLOOR_LAYERS - 0.5;
  const cap = contactAngle === null ? null : sphericalCap(
    radius,
    pushed ? 90 : contactAngle + (contactAngle < 90 ? FLOOR_START_OFFSET : -FLOOR_START_OFFSET),
  );
  const rho = new Float32Array(cells);
  for (let z = 0; z < nz; z++) {
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        const n = x + nx * (y + ny * z);
        // Solid cells hold no fluid.
        if (materials && materials[n] !== MATERIAL.fluid) continue;
        // How far the point lies outside the blob, along the radius of the sphere it would lie
        // on if the blob were unstretched. The profile across the surface is Fei et al. 2020's
        // starting one (Phys. Fluids 32, 103312, Eq. 22), as in
        // tests/validation/static_droplet_test.js.
        const outside = column
          ? outsideDroplets(x, y, z)
          : cap
          ? Math.hypot(x - nx / 2, y - ny / 2, z - wall - cap.lift) - cap.radius
          : Math.hypot((x - nx / 2) * along, (y - ny / 2) * across, (z - nz / 2) * across) -
            radius;
        rho[n] = 0.5 * (rhoL + rhoV) -
          0.5 * (rhoL - rhoV) * Math.tanh(2 * outside / START_WIDTH);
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
  if (pushed) {
    lattice.setContactAngle(90);
    lattice.setGravity(0);
    // In pieces: one long submission can be cut short by a browser's GPU watchdog.
    for (let done = 0; done < PUSH_SETTLE_STEPS; done += SETTLE_CHUNK) {
      stepDroplet(scene, SETTLE_CHUNK);
    }
    // Written after the settling steps were submitted, so they take effect after them.
    lattice.setContactAngle(PUSH_WINDOW);
    if (scene.furmidgeGravity > 0) setPush(scene, scene.push);
  }
  if (column && materials) {
    lattice.setContactAngle(columnAngles(materials, false));
    lattice.setGravity(0);
    for (let done = 0; done < COLUMN_SETTLE_STEPS; done += SETTLE_CHUNK) {
      stepDroplet(scene, SETTLE_CHUNK);
    }
    lattice.setContactAngle(columnAngles(materials, true));
    if (scene.furmidgeGravity > 0) setColumnGravity(scene, scene.gravity);
  }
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
