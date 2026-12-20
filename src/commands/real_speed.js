// The real-speed table: how close a measured full step comes to real speed (one second on screen
// for one second of physics), for each grid and cell size. The benchmark page and tests call it.

import {
  BOILING_WATER_VISCOSITY,
  departureDiameterCells,
  timeStepSeconds,
  viscosityMetres2PerSecond,
} from "../physics/lattice_units.js";

/** Cell sizes the table shows, in metres. */
export const CELL_SIZES = [0.001, 0.002];
/** The lattice gravity the papers use, inside the hydrostatic limit
 * (docs/features/real-speed.md). */
export const DEFAULT_GRAVITY = 3e-5;
/** Liquid viscosity in lattice units that Li, Yu & Luo 2022 ran at (tau = 0.8). The lowest stable
 * value is measured in step 6. */
export const DEFAULT_VISCOSITY = 0.1;

/**
 * What a running scene shows: the steps a second real speed needs at its gravity and cell size.
 * The fraction of real speed is the steps a second the scene really ran, flow, temperature, walls
 * and gravity together, over this; the simulated time is its step count over this.
 * @param {number} gravity lattice gravity
 * @param {number} cellMetres cell size
 * @returns {number}
 */
export function stepsPerRealSecond(gravity, cellMetres) {
  return 1 / timeStepSeconds(gravity, cellMetres);
}

/**
 * @typedef {object} RealSpeedRow
 * @property {number} size cube edge, in cells
 * @property {number} cellMetres
 * @property {number} edgeMetres the cube's edge
 * @property {number} stepsPerSecond measured, flow and temperature together
 * @property {number} stepsNeeded steps a second for real speed
 * @property {number} fraction of real speed, stepsPerSecond / stepsNeeded
 * @property {number} bubbleCells departure diameter, cells
 * @property {number} bubbleMetres departure diameter
 * @property {number} bubblesAcross how many departing bubbles fit along the cube's edge
 * @property {number} viscosity liquid kinematic viscosity, m²/s
 * @property {number} viscosityVsWater that viscosity over boiling water's
 */

/**
 * One row per measured grid size and cell size. A full step is one flow step and one temperature
 * step, so their times per step add.
 * @param {ReadonlyArray<import("./benchmark.js").BenchmarkRow>} rows benchmark results
 * @param {{ flow: string, temperature: string, gravity?: number, viscosity?: number,
 *   cellSizes?: ReadonlyArray<number> }} options kernel names, lattice gravity and viscosity
 * @returns {RealSpeedRow[]} smallest grid first; sizes missing either kernel are left out
 */
export function realSpeedTable(rows, options) {
  const {
    flow,
    temperature,
    gravity = DEFAULT_GRAVITY,
    viscosity = DEFAULT_VISCOSITY,
    cellSizes = CELL_SIZES,
  } = options;
  const sizes = [...new Set(rows.map((r) => r.size))].sort((a, b) => a - b);
  /** @type {RealSpeedRow[]} */
  const table = [];
  for (const size of sizes) {
    const f = rows.find((r) => r.size === size && r.kernel === flow);
    const t = rows.find((r) => r.size === size && r.kernel === temperature);
    if (!f || !t) continue;
    const stepsPerSecond = 1 / (1 / f.stepsPerSecond + 1 / t.stepsPerSecond);
    for (const cellMetres of cellSizes) {
      const dt = timeStepSeconds(gravity, cellMetres);
      const bubbleCells = departureDiameterCells(gravity);
      const nu = viscosityMetres2PerSecond(viscosity, cellMetres, dt);
      table.push({
        size,
        cellMetres,
        edgeMetres: size * cellMetres,
        stepsPerSecond,
        stepsNeeded: 1 / dt,
        fraction: stepsPerSecond * dt,
        bubbleCells,
        bubbleMetres: bubbleCells * cellMetres,
        bubblesAcross: size / bubbleCells,
        viscosity: nu,
        viscosityVsWater: nu / BOILING_WATER_VISCOSITY,
      });
    }
  }
  return table;
}
