// The column: a sealed glass column, square in cross-section, with a metal block standing on its
// floor and droplets of liquid clinging to the glass. Its walls are solid cells, as the simulation
// sees them; which are glass and which metal is for the renderer. The glass has a contact-angle
// hysteresis window, so a droplet clings to it against gravity until it is too heavy
// (docs/validation/clinging-droplet.md).

import { MATERIAL } from "../render/surface.js";
import { sphericalCap } from "../physics/wetting.js";

/** The column's box, walls included: 60 × 60 × 108 cells of fluid inside walls 2 cells thick. */
export const COLUMN_BOX = { nx: 64, ny: 64, nz: 112 };
/** The glass's thickness, in cells, on every side, floor and lid included. */
export const GLASS_LAYERS = 2;
/** The metal block on the floor: its corner nearest the origin and its size, in cells. */
const BLOCK = { x: 18, y: 18, width: 28, height: 12 };

/**
 * The contact angles, in degrees. The glass accepts any angle in its window, the one the
 * clinging-droplet suite measured: a contact line on it stays put until gravity tilts the
 * droplet's lower edge past the advancing angle or its upper edge past the receding one. Liquid
 * beads on the metal.
 */
export const GLASS_WINDOW = { receding: 70, advancing: 110 };
export const METAL_ANGLE = 110;
/** The glass's fixed angle while the droplets settle, before the window is set: inside it. */
export const SETTLE_ANGLE = 90;

/**
 * The droplets the column starts with, each a spherical cap on a flat wall: where its base's
 * middle lies on the wall (cell coordinates, the wall halfway between its last fluid cell and
 * first solid one), the wall's direction into the fluid, the radius of the sphere with its
 * volume, and the angle its cap starts at.
 * @type {ReadonlyArray<{ at: number[], normal: number[], radius: number, angle: number }>}
 */
export const COLUMN_DROPLETS = [
  // On the glass, on opposite sides at different heights, high enough to have somewhere to slide
  // to. Much smaller droplets evaporate in this model fluid (liquid-vapor-force.md, "Known
  // limits"). The first is the one gravity's slider is scaled by (droplet.js).
  { at: [GLASS_LAYERS - 0.5, 32, 84], normal: [1, 0, 0], radius: 16, angle: SETTLE_ANGLE },
  {
    at: [COLUMN_BOX.nx - GLASS_LAYERS - 0.5, 32, 62],
    normal: [-1, 0, 0],
    radius: 16,
    angle: SETTLE_ANGLE,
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
 * The contact angle of every cell (fluid cells' are never read): the metal's, and the glass's
 * fixed settling angle or, once `held`, its window.
 * @param {Uint8Array} materials @param {boolean} held
 * @returns {import("../sim/collide_stream.js").ContactAngle}
 */
export function columnAngles(materials, held) {
  /** @param {number} glass @returns {Float32Array} */
  const angles = (glass) =>
    Float32Array.from(
      materials,
      (m) => m === MATERIAL.metal ? METAL_ANGLE : m === MATERIAL.glass ? glass : 90,
    );
  return held
    ? { receding: angles(GLASS_WINDOW.receding), advancing: angles(GLASS_WINDOW.advancing) }
    : angles(SETTLE_ANGLE);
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
