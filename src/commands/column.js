// The column: a sealed glass column, square in cross-section, with a metal block standing on its
// floor and droplets of liquid resting on the glass and on the block. Its walls are solid cells,
// as the simulation sees them; which are glass and which metal is for the renderer. No gravity
// yet: the droplets rest where they start (step 5e adds gravity).

import { MATERIAL } from "../render/surface.js";
import { sphericalCap } from "../physics/wetting.js";

/** The column's box, walls included: 60 × 60 × 108 cells of fluid inside walls 2 cells thick. */
export const COLUMN_BOX = { nx: 64, ny: 64, nz: 112 };
/** The glass's thickness, in cells, on every side, floor and lid included. */
const GLASS_LAYERS = 2;
/** The metal block on the floor: its corner nearest the origin and its size, in cells. */
const BLOCK = { x: 18, y: 18, width: 28, height: 12 };

/** The contact angles, in degrees: liquid spreads a little on the glass and beads on the metal. */
export const GLASS_ANGLE = 70;
export const METAL_ANGLE = 110;

/**
 * The droplets the column starts with, each a spherical cap on a flat wall: where its base's
 * middle lies on the wall (cell coordinates, the wall halfway between its last fluid cell and
 * first solid one), the wall's direction into the fluid, the radius of the sphere with its
 * volume, and the wall's angle.
 * @type {ReadonlyArray<{ at: number[], normal: number[], radius: number, angle: number }>}
 */
export const COLUMN_DROPLETS = [
  // On the glass: on opposite sides at different heights, each base about 48 cells across. Much
  // smaller droplets evaporate in this model fluid (liquid-vapor-force.md, "Known limits").
  { at: [GLASS_LAYERS - 0.5, 32, 82], normal: [1, 0, 0], radius: 16, angle: GLASS_ANGLE },
  {
    at: [COLUMN_BOX.nx - GLASS_LAYERS - 0.5, 32, 60],
    normal: [-1, 0, 0],
    radius: 16,
    angle: GLASS_ANGLE,
  },
  // On the block's top: its base, about 33 cells across, overhangs the block's 28 a little.
  {
    at: [32, 32, GLASS_LAYERS + BLOCK.height - 0.5],
    normal: [0, 0, 1],
    radius: 16,
    angle: METAL_ANGLE,
  },
];

/**
 * What each cell of the column is made of (MATERIAL): glass walls on all six sides, the metal
 * block, fluid elsewhere.
 * @returns {Uint8Array} cell (x, y, z) at x + nx (y + ny z)
 */
export function columnMaterials() {
  const { nx, ny, nz } = COLUMN_BOX;
  const materials = new Uint8Array(nx * ny * nz);
  const g = GLASS_LAYERS;
  for (let z = 0; z < nz; z++) {
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        const n = x + nx * (y + ny * z);
        if (x < g || y < g || z < g || x >= nx - g || y >= ny - g || z >= nz - g) {
          materials[n] = MATERIAL.glass;
        } else if (
          x >= BLOCK.x && x < BLOCK.x + BLOCK.width && y >= BLOCK.y &&
          y < BLOCK.y + BLOCK.width && z < g + BLOCK.height
        ) {
          materials[n] = MATERIAL.metal;
        }
      }
    }
  }
  return materials;
}

/**
 * The contact angle of every cell: the glass's or the metal's (fluid cells' are never read).
 * @param {Uint8Array} materials
 * @returns {Float32Array}
 */
export function columnAngles(materials) {
  return Float32Array.from(
    materials,
    (m) => m === MATERIAL.metal ? METAL_ANGLE : m === MATERIAL.glass ? GLASS_ANGLE : 90,
  );
}

/**
 * How far a point lies outside the nearest starting droplet, in cells, along the radius of the
 * sphere the droplet's cap is cut from (negative inside), as the starting profile needs it.
 * @param {number} x @param {number} y @param {number} z cell coordinates
 * @returns {number}
 */
export function outsideDroplets(x, y, z) {
  let nearest = Infinity;
  for (const { at, normal, radius, angle } of COLUMN_DROPLETS) {
    const cap = sphericalCap(radius, angle);
    const r = Math.hypot(
      x - at[0] - cap.lift * normal[0],
      y - at[1] - cap.lift * normal[1],
      z - at[2] - cap.lift * normal[2],
    );
    nearest = Math.min(nearest, r - cap.radius);
  }
  return nearest;
}
