// Converting between lattice units and the real world, for the real-speed budget (docs/plan.md,
// step 1b; docs/features/real-speed.md).
//
// Lattice gravity is fixed by the physics (the hydrostatic limit, near 2-4e-5), so choosing the
// cell size dx in metres fixes the time step: g_lattice = g dt² / dx, so dt = sqrt(g_lattice dx / g).

/** Standard gravity, m/s². */
export const GRAVITY = 9.81;

/** Kinematic viscosity of water at 100 °C, m²/s: about 0.29 mm²/s (Engineering ToolBox, "Water -
 * Dynamic and Kinematic Viscosity"). What a boiling kettle's water would have. */
export const BOILING_WATER_VISCOSITY = 0.29e-6;

/**
 * Seconds of physics one lattice step covers.
 * @param {number} gLattice gravity in lattice units
 * @param {number} dxMetres cell size
 * @returns {number}
 */
export function timeStepSeconds(gLattice, dxMetres) {
  return Math.sqrt(gLattice * dxMetres / GRAVITY);
}

/**
 * Bubble departure diameter in cells: D = 0.253 g^-0.5 (Li, Yu & Luo 2022, Fig. 7, fitted to
 * their pool-boiling runs at 0.86 Tc).
 * @param {number} gLattice
 * @returns {number}
 */
export function departureDiameterCells(gLattice) {
  return 0.253 / Math.sqrt(gLattice);
}

/**
 * Kinematic viscosity in m²/s of a lattice viscosity nu (lattice units, (tau - 1/2) / 3).
 * @param {number} nuLattice
 * @param {number} dxMetres
 * @param {number} dtSeconds
 * @returns {number}
 */
export function viscosityMetres2PerSecond(nuLattice, dxMetres, dtSeconds) {
  return nuLattice * dxMetres * dxMetres / dtSeconds;
}
