// The contact-angle measurement (tests/validation/cap_fit.js) on droplets drawn exactly: a
// spherical cap with the simulation's starting profile across its surface. It fits the upper
// surface only, so above 90° the overhang below the droplet's widest point is left out; this
// checks that what is left still gives the angle, so an error in the validation report is the
// simulation's, not the measurement's.

import { sphericalCap } from "../src/physics/wetting.js";
import { measureCap } from "./validation/cap_fit.js";

/** Maxwell's densities at 0.86 Tc (docs/features/equation-of-state.md), rounded. */
const RHO_L = 6.4992, RHO_V = 0.3796;
const MID = 0.5 * (RHO_L + RHO_V);
/** As in tests/validation/contact_angle_test.js: two floor layers, the wall half a cell above. */
const FLOOR = 2, WALL = FLOOR - 0.5, FIT_GAP = 4;
/** The contact-angle suite's small droplet and its box. */
const BOX = { nx: 160, ny: 160, nz: 80 }, VOLUME_RADIUS = 24;
/** The width of the starting profile (src/commands/droplet.js). */
const WIDTH = 5;
/** Measured 0.002°–0.04° from 45° to 150° (2026-12-17); the suite's pass mark is 3°. */
const TOLERANCE = 0.1;

/** @param {number} degrees @returns {Float32Array} the flow field, vec4f(u, rho) a cell */
function drawnCap(degrees) {
  const { nx, ny, nz } = BOX;
  const cap = sphericalCap(VOLUME_RADIUS, degrees);
  const flow = new Float32Array(4 * nx * ny * nz);
  for (let z = FLOOR; z < nz; z++) {
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        const outside = Math.hypot(x - nx / 2, y - ny / 2, z - WALL - cap.lift) - cap.radius;
        flow[4 * (x + nx * (y + ny * z)) + 3] = MID -
          0.5 * (RHO_L - RHO_V) * Math.tanh(2 * outside / WIDTH);
      }
    }
  }
  return flow;
}

Deno.test("the cap fit reads back the angle of a drawn droplet within 0.1°, from 45° to 150°", () => {
  for (const degrees of [45, 90, 120, 135, 150]) {
    const look = measureCap(drawnCap(degrees), BOX, { mid: MID, floor: FLOOR, fitGap: FIT_GAP });
    if (!look) throw new Error(`no droplet found at ${degrees}°`);
    if (Math.abs(look.angle - degrees) > TOLERANCE) {
      throw new Error(`drawn at ${degrees}°, measured ${look.angle.toFixed(3)}°`);
    }
    if (look.residual > 0.05) {
      throw new Error(`a drawn cap at ${degrees}° fits with residual ${look.residual} cells`);
    }
  }
});
