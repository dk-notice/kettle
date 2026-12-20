// A kettle run and looked at every so many steps, for the suites that follow one
// (first_boil_test.js, full_loop_test.js, heat_and_mass_test.js): the looks, the bubbles that left the block, and
// pictures of the middle of the box.

import { endKettle, measureKettle, startKettle, stepKettle } from "../../src/commands/kettle.js";

/** Steps between two looks at a run, unless a suite asks for others, and per GPU submission. */
export const LOOK = 2000;
const CHUNK = 500;
/** Vapor in the pool that does not touch the block counts as a bubble from this many cells. */
export const BUBBLE_CELLS = 100;

/**
 * @typedef {object} Look one look at a run
 * @property {number} step
 * @property {Omit<import("../../src/commands/kettle.js").KettleMeasure, "rho" | "T">} m
 * @property {number} measured what `measure` found at this look (0 without one)
 * @property {Float32Array} rho the density across the box's middle, x + nx z
 * @property {Float32Array} T the temperature there, as a share of Tc
 */

/**
 * @typedef {object} Run
 * @property {string} name
 * @property {Parameters<typeof startKettle>[1] & {}} options
 * @property {import("../../src/sim/collide_stream.js").Dims} box
 * @property {number} poolDepth
 * @property {Look[]} looks
 * @property {Uint8Array} solid the slice's cells that are block or lid, 1 (HELD), or glass, 2
 * @property {number} surfaceDensity below this a cell is vapor
 */

/**
 * Run a kettle and look at it every `every` steps.
 * @param {import("../../src/commands/gpu.js").Gpu} gpu @param {string} name
 * @param {Parameters<typeof startKettle>[1] & {}} options @param {number} steps
 * @param {number} [every] steps between looks, a multiple of CHUNK
 * @param {(rho: Float32Array, T: Float32Array) => number} [measure] a number of the suite's own to
 *   work out at each look, from the whole fields (0 in the density's solid cells)
 * @returns {Promise<Run>}
 */
export async function follow(gpu, name, options, steps, every = LOOK, measure = () => 0) {
  const scene = await startKettle(gpu, options);
  const box = scene.fluid.dims;
  const { nx, ny, nz } = box;
  const y = ny / 2;
  const solid = new Uint8Array(nx * nz);
  for (let z = 0; z < nz; z++) {
    for (let x = 0; x < nx; x++) solid[x + nx * z] = scene.kinds[x + nx * (y + ny * z)];
  }
  /** @type {Look[]} */
  const looks = [];
  for (let step = every; step <= steps; step += every) {
    for (let done = 0; done < every; done += CHUNK) stepKettle(scene, CHUNK);
    const { rho, T, ...m } = await measureKettle(scene);
    const slice = new Float32Array(nx * nz), warm = new Float32Array(nx * nz);
    for (let z = 0; z < nz; z++) {
      for (let x = 0; x < nx; x++) {
        slice[x + nx * z] = rho[x + nx * (y + ny * z)];
        warm[x + nx * z] = T[x + nx * (y + ny * z)] / scene.Tc;
      }
    }
    looks.push({ step, m, measured: measure(rho, T), rho: slice, T: warm });
    if (m.failed) break;
  }
  const run = {
    name,
    options,
    box,
    poolDepth: scene.poolDepth,
    looks,
    solid,
    surfaceDensity: scene.surfaceDensity,
  };
  endKettle(scene);
  return run;
}

/**
 * @typedef {object} Bubble vapor that left the block
 * @property {number} step the first look that saw it
 * @property {number} diameter of the sphere with its volume then, in cells
 * @property {number} height how far over the block's top its underside was seen last, in cells
 * @property {number} lasted steps from the first look that saw it to the last
 */

/**
 * The bubbles that left the block in a run: each stretch of looks with vapor in the pool that
 * does not touch the block.
 * @param {Run} run @returns {Bubble[]}
 */
export function bubblesOf(run) {
  /** @type {Bubble[]} */
  const out = [];
  /** @type {Bubble | null} */
  let now = null;
  for (const { step, m } of run.looks) {
    if (m.risen >= BUBBLE_CELLS) {
      if (!now) {
        now = { step, diameter: Math.cbrt(6 * m.risen / Math.PI), height: 0, lasted: 0 };
        out.push(now);
      }
      now.height = m.risenHeight;
      now.lasted = step - now.step;
    } else now = null;
  }
  return out;
}

/** @param {number} n @returns {string} */
export const count = (n) => n.toLocaleString("en-US");

/** Liquid's colours from the boiling temperature (0.86 Tc) to the critical one. */
const WARMTH = ["#2b6cb0", "#4f8fc4", "#86b3d1", "#e8c88a", "#e59a4a", "#d1661f"];

/**
 * Cross-sections through the middle of the box, side by side, as an SVG: vapor white, liquid
 * coloured by its temperature, the glass grey, the block and the lid dark.
 * @param {Run} run @param {number[]} steps the looks to draw @param {number} scale pixels a cell
 * @returns {string}
 */
export function crossSections(run, steps, scale) {
  const { nx, nz } = run.box;
  const gap = 12, top = 20;
  const width = steps.length * (nx * scale + gap) - gap, height = nz * scale + top;
  /** @type {string[]} */
  const out = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" ` +
    `viewBox="0 0 ${width} ${height}" font-family="sans-serif" font-size="11">`,
    `<rect width="${width}" height="${height}" fill="#ffffff"/>`,
  ];
  steps.forEach((step, k) => {
    const look = run.looks.find((l) => l.step === step);
    if (!look) return;
    const x0 = k * (nx * scale + gap);
    out.push(`<text x="${x0}" y="13">step ${count(step)}</text>`);
    for (let z = 0; z < nz; z++) {
      // Runs of cells of one colour along x become one rectangle.
      let from = 0, colour = "";
      for (let x = 0; x <= nx; x++) {
        let c = "";
        if (x < nx) {
          const n = x + nx * z;
          const mid = run.surfaceDensity;
          c = run.solid[n] === 1
            ? "#3a3a3a"
            : run.solid[n]
            ? "#b9c0c4"
            : look.rho[n] < mid
            ? "#ffffff"
            : WARMTH[Math.max(0, Math.min(5, Math.floor((look.T[n] - 0.86) / 0.14 * 6)))];
        }
        if (c !== colour) {
          if (colour && colour !== "#ffffff") {
            out.push(
              `<rect x="${x0 + from * scale}" y="${top + (nz - 1 - z) * scale}" ` +
                `width="${(x - from) * scale}" height="${scale}" fill="${colour}"/>`,
            );
          }
          from = x;
          colour = c;
        }
      }
    }
  });
  out.push("</svg>");
  return out.join("\n");
}
