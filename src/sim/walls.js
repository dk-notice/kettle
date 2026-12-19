// Walls: which cells are solid, packed per cell into one 32-bit mask for the kernels. A cell reads
// its own mask once in each pass and knows from it which of its 18 neighbours are solid, so
// streaming and the force never read a neighbour's flag (one 4-byte read a cell and pass, against
// 76 bytes of populations).
//
// Bit i (1 to 18) is set when the neighbour in D3Q19 direction i (src/physics/d3q19.js) is solid;
// bit 31 when the cell itself is. The grid still wraps round at its edges: a wall is made by
// marking cells solid, such as a floor at z = 0.

import { C, Q } from "../physics/d3q19.js";

/** The bit of a cell's mask that says the cell itself is solid. */
export const SELF_SOLID = 1 << 31;
/** The bit that says the cell is fluid at the open edge (`openEdge` in collide_stream.js). */
export const AT_EDGE = 1 << 30;

/**
 * The wall mask of every cell.
 * @param {{ nx: number, ny: number, nz: number }} dims
 * @param {ArrayLike<number>} solid 1 where a cell is solid, 0 where it is fluid, at cell
 *   n = x + nx * (y + ny * z)
 * @returns {Uint32Array}
 */
export function wallMask({ nx, ny, nz }, solid) {
  const cells = nx * ny * nz;
  if (solid.length !== cells) throw new Error("the solid map needs one value a cell");
  const mask = new Uint32Array(cells);
  for (let z = 0; z < nz; z++) {
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        const n = x + nx * (y + ny * z);
        let m = solid[n] ? SELF_SOLID : 0;
        for (let i = 1; i < Q; i++) {
          const tx = (x + C[i][0] + nx) % nx;
          const ty = (y + C[i][1] + ny) % ny;
          const tz = (z + C[i][2] + nz) % nz;
          if (solid[tx + nx * (ty + ny * tz)]) m |= 1 << i;
        }
        mask[n] = m >>> 0;
      }
    }
  }
  return mask;
}
