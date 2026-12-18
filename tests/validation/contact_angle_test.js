// Droplets resting on a flat floor at set contact angles, on the GPU with the simulation's own
// kernel (Esoteric Pull, the cascaded collision, the Peng-Robinson pseudopotential force with its
// consistency term, bounce-back walls with the geometric wetting condition): the angle each
// droplet settles at against the angle asked for (docs/plan.md, step 5b). Writes
// docs/validation/contact-angle.md for the engineer reviewing the physics.
//
// Every droplet starts as a spherical cap at an angle 15° from the one asked for, towards 90° (the
// 90° droplet at 75°), so it must spread or bead up to reach it. Not further: a droplet started
// as a hemisphere on a 135° floor beaded up so hard that it jumped off (tried, step 5b). No
// gravity, which would flatten the cap and hold a jumping droplet down. The angle is read from a
// sphere fitted to the droplet's upper surface, where the density crosses the mean of the two
// phases', leaving out the cells nearest the wall, where the wall's own density shapes the
// interface: the spherical-cap fit of research/validation.md, θ = 2 atan(2H/L) with H the cap's
// height and L its base, both from the fitted sphere where it meets the wall.
//
// Settings as the other two-phase suites: 0.86 Tc, viscosity 0.1, s_b = 0.8, s_3 = s_4 = 1.2,
// σ = SIGMA (Fei et al. 2020's, with this project's σ).
//
// Two droplet sizes. The small one, with the volume of a sphere of radius 24, runs at seven angles
// from 30° to 150°. Its footprint shrinks as the angle grows, to about 25 cells across at 135°,
// where the angle comes out about 5° too steep; at twice the size the error is under 2° (step 5b),
// so the large one, of radius 48, runs at 135° and 150°. It can't run at small angles: at 30° it
// would spread about 200 cells wide.
//
// Pass mark is *proposed* (step 5b; listed in docs/testing.md until the engineer approves it): the
// settled angle within 3° of the one asked for, at 45° and 90° on the small droplet and 135° on
// the large one (recommended, owner OK'd, 2026-12-17). The other runs are reported without a mark.
//
// Takes about seven minutes: seven small droplets of 30,000 steps on a 160 × 160 × 80 grid, and two
// large ones of 60,000 steps on 128 × 128 × 144.

import { omegaFor } from "../../src/physics/cascaded.js";
import { Q } from "../../src/physics/d3q19.js";
import { coexistence } from "../../src/physics/maxwell.js";
import { criticalPoint, PAPERS_FLUID } from "../../src/physics/peng_robinson.js";
import { SIGMA } from "../../src/physics/pseudopotential.js";
import { sphericalCap } from "../../src/physics/wetting.js";
import { cascadedEquilibrium } from "../../src/reference/collide_stream.js";
import { createCollideStream } from "../../src/sim/collide_stream.js";
import { readFloats } from "../../src/sim/readback.js";
import { openGpu } from "../../src/commands/gpu.js";
import { table, writeReport } from "./report.js";

/** Proposed pass mark (step 5b; docs/testing.md, "Opt-in tests"), in degrees, at the marked runs. */
const PASS_MARK = 3;

const NU = 0.1;
const RATES = { bulk: 0.8, third: 1.2, fourth: 1.2 };
const T = 0.86 * criticalPoint(PAPERS_FLUID).Tc;
const MAXWELL = coexistence(T, PAPERS_FLUID);
const MID = 0.5 * (MAXWELL.rhoL + MAXWELL.rhoV);
/** The floor is the bottom two layers of the grid. Two, so the floor's underside, which the grid
 * wraps round to the top of the box, is a different solid cell from the one under the droplet. */
const FLOOR = 2;
/** The wall lies halfway between the last solid layer and the first fluid one. */
const WALL = FLOOR - 0.5;
/**
 * A droplet size and its box, which wraps round along x and y. The droplet has the volume of a
 * sphere of radius `volumeRadius`; the small one holds its mass in its box (a sphere of 20 does
 * in 96³: docs/validation/static-droplet.md). The large one is about twice as wide and tall at
 * 135° and 150°, and takes about twice as long to settle.
 * @typedef {{ name: string, nx: number, ny: number, nz: number, volumeRadius: number,
 *   steps: number }} Size
 */
/** @type {Size} */
const SMALL = { name: "small", nx: 160, ny: 160, nz: 80, volumeRadius: 24, steps: 30000 };
/** @type {Size} */
const LARGE = { name: "large", nx: 128, ny: 128, nz: 144, volumeRadius: 48, steps: 60000 };
/** Every run: the angle asked for, the size, and whether the pass mark applies. */
const RUNS = [
  ...[30, 45, 60, 90, 120, 135, 150].map((target) => ({
    target,
    size: SMALL,
    marked: target === 45 || target === 90,
  })),
  { target: 135, size: LARGE, marked: true },
  { target: 150, size: LARGE, marked: false },
];
/** How far from the angle asked for each droplet starts, towards 90°, in degrees. */
const START_OFFSET = 15;
const START_WIDTH = 5;
const LOOK_EVERY = 2000;
/** Settled: the angle changes by less than this over the last LOOK_EVERY steps. */
const SETTLED = 0.2;
/** Surface points this close to the wall are left out of the sphere fit. */
const FIT_GAP = 4;

/**
 * Solve a small linear system by Gaussian elimination with partial pivoting.
 * @param {number[][]} a square, overwritten @param {number[]} b overwritten
 * @returns {number[]}
 */
function solve(a, b) {
  const n = b.length;
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(a[r][col]) > Math.abs(a[pivot][col])) pivot = r;
    [a[col], a[pivot]] = [a[pivot], a[col]];
    [b[col], b[pivot]] = [b[pivot], b[col]];
    for (let r = col + 1; r < n; r++) {
      const k = a[r][col] / a[col][col];
      for (let c = col; c < n; c++) a[r][c] -= k * a[col][c];
      b[r] -= k * b[col];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r];
    for (let c = r + 1; c < n; c++) s -= a[r][c] * x[c];
    x[r] = s / a[r][r];
  }
  return x;
}

/**
 * The sphere through points by least squares, in the algebraic form x² + y² + z² + a x + b y +
 * c z + d = 0, which is linear in a, b, c, d.
 * @param {Array<[number, number, number]>} points
 * @returns {{ centre: [number, number, number], radius: number }}
 */
function fitSphere(points) {
  const m = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], v = [0, 0, 0, 0];
  for (const [x, y, z] of points) {
    const row = [x, y, z, 1], rhs = -(x * x + y * y + z * z);
    for (let i = 0; i < 4; i++) {
      v[i] += row[i] * rhs;
      for (let j = 0; j < 4; j++) m[i][j] += row[i] * row[j];
    }
  }
  const [a, b, c, d] = solve(m, v);
  const centre = /** @type {[number, number, number]} */ ([-a / 2, -b / 2, -c / 2]);
  return { centre, radius: Math.sqrt(centre[0] ** 2 + centre[1] ** 2 + centre[2] ** 2 - d) };
}

/**
 * @typedef {object} Look what one look at a droplet measures
 * @property {number} angle the contact angle of the fitted cap, degrees
 * @property {number} height H, the cap's height above the wall
 * @property {number} base L, the cap's base width on the wall
 * @property {number} radius the fitted sphere's radius
 * @property {number} points surface points in the fit
 * @property {number} maxSpeed largest |u| anywhere
 * @property {number} mass total mass of the fluid
 */

/**
 * Measure the droplet from the flow field, vec4f(u, rho) a cell.
 * @param {Float32Array} flow @param {Size} box
 * @returns {Look | null} null if the run blew up or the droplet is gone
 */
function measure(flow, box) {
  const { nx: NX, ny: NY, nz: NZ } = box;
  const rhoAt = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z) =>
    flow[4 * (x + NX * (y + NY * z)) + 3];
  let mass = 0, maxSpeed = 0;
  for (let n = 0; n < NX * NY * NZ; n++) {
    mass += flow[4 * n + 3];
    maxSpeed = Math.max(maxSpeed, Math.hypot(flow[4 * n], flow[4 * n + 1], flow[4 * n + 2]));
  }
  if (!Number.isFinite(mass)) return null;
  // The upper surface: in each column, the highest crossing of MID, coming down from the vapor.
  /** @type {Array<[number, number, number]>} */
  const points = [];
  for (let y = 0; y < NY; y++) {
    for (let x = 0; x < NX; x++) {
      for (let z = NZ - 2; z >= FLOOR; z--) {
        const below = rhoAt(x, y, z), above = rhoAt(x, y, z + 1);
        if (below >= MID && above < MID) {
          const surface = z + (below - MID) / (below - above);
          if (surface >= WALL + FIT_GAP) points.push([x, y, surface]);
          break;
        }
      }
    }
  }
  if (points.length < 10) return null;
  const { centre, radius } = fitSphere(points);
  // The centre's height above the wall: below it for a flat cap, above it for a tall one.
  const lift = centre[2] - WALL;
  const height = radius + lift, base = 2 * Math.sqrt(Math.max(0, radius ** 2 - lift ** 2));
  return {
    angle: 2 * Math.atan(2 * height / base) * 180 / Math.PI,
    height,
    base,
    radius,
    points: points.length,
    maxSpeed,
    mass,
  };
}

/**
 * The droplet's outline in the slice through its middle (y = NY / 2): where the density crosses
 * MID along each row out from the middle, and down each column from the top.
 * @param {Float32Array} flow @param {Size} box
 * @returns {Array<[number, number]>} [x, z], with x measured from the middle
 */
function outline(flow, box) {
  const { nx: NX, ny: NY, nz: NZ } = box;
  const y = NY / 2, cx = NX / 2;
  const rhoAt = (/** @type {number} */ x, /** @type {number} */ z) =>
    flow[4 * (x + NX * (y + NY * z)) + 3];
  /** @type {Array<[number, number]>} */
  const out = [];
  for (let z = FLOOR; z < NZ; z++) {
    if (rhoAt(cx, z) < MID) break;
    for (const dir of [1, -1]) {
      for (let x = cx; x + dir >= 0 && x + dir < NX; x += dir) {
        const a = rhoAt(x, z), b = rhoAt(x + dir, z);
        if (a >= MID && b < MID) {
          out.push([x + dir * (a - MID) / (a - b) - cx, z - WALL]);
          break;
        }
      }
    }
  }
  for (let x = 0; x < NX; x++) {
    for (let z = NZ - 2; z >= FLOOR; z--) {
      const below = rhoAt(x, z), above = rhoAt(x, z + 1);
      if (below >= MID && above < MID) {
        out.push([x - cx, z + (below - MID) / (below - above) - WALL]);
        break;
      }
    }
  }
  return out;
}

/**
 * @typedef {object} Run
 * @property {number} target the angle asked for, degrees
 * @property {Size} size
 * @property {boolean} marked whether the pass mark applies
 * @property {Look | null} end the droplet at the end; null if the run blew up
 * @property {number} change how much the angle moved over the last LOOK_EVERY steps, degrees
 * @property {Array<[number, number]>} history [step, angle] at each look
 * @property {Array<[number, number]>} shape the outline at the end ([x, z] from the middle)
 * @property {number} massChange relative change of the mass from the first look to the last
 */

/**
 * The angle a droplet asked for `target` starts at.
 * @param {number} target degrees @returns {number}
 */
const startAngle = (target) => target + (target < 90 ? START_OFFSET : -START_OFFSET);

/**
 * Start a cap on the floor and run it with walls at the given angle.
 * @param {GPUDevice} device
 * @param {{ target: number, size: Size, marked: boolean }} run target in degrees
 * @returns {Promise<Run>}
 */
async function runDroplet(device, { target, size, marked }) {
  const { nx: NX, ny: NY, nz: NZ } = size;
  const dims = { nx: NX, ny: NY, nz: NZ };
  const cells = NX * NY * NZ;
  const solid = new Uint8Array(cells);
  solid.fill(1, 0, NX * NY * FLOOR);
  const rest = cascadedEquilibrium(1, 0, 0, 0);
  const start = new Float32Array(cells * Q);
  const cap = sphericalCap(size.volumeRadius, startAngle(target));
  for (let z = FLOOR; z < NZ; z++) {
    for (let y = 0; y < NY; y++) {
      for (let x = 0; x < NX; x++) {
        const r = Math.hypot(x - NX / 2, y - NY / 2, z - WALL - cap.lift);
        const rho = MID -
          0.5 * (MAXWELL.rhoL - MAXWELL.rhoV) * Math.tanh(2 * (r - cap.radius) / START_WIDTH);
        const n = x + NX * (y + NY * z);
        for (let i = 0; i < Q; i++) start[i * cells + n] = rest[i] * rho;
      }
    }
  }
  const lattice = await createCollideStream(device, dims, "esoteric-pull", {
    omega: omegaFor(NU),
    rates: RATES,
    phase: { fluid: PAPERS_FLUID, temperature: T, sigma: SIGMA },
    solid,
    contactAngle: target,
  });
  lattice.upload(start);
  if (!lattice.flow) throw new Error("no flow field with the force on");
  /** @type {Array<Look | null>} */
  const seen = [];
  /** @type {Array<[number, number]>} */
  const history = [];
  /** @type {Float32Array} */
  let flow = new Float32Array(0);
  while (lattice.steps < size.steps) {
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    lattice.encode(pass, LOOK_EVERY);
    pass.end();
    device.queue.submit([encoder.finish()]);
    flow = await readFloats(device, lattice.flow);
    const look = measure(flow, size);
    seen.push(look);
    if (!look) break;
    history.push([lattice.steps, look.angle]);
  }
  lattice.destroy();
  const end = seen.at(-1) ?? null, before = seen.at(-2), first = seen[0];
  return {
    target,
    size,
    marked,
    end,
    change: end && before ? Math.abs(end.angle - before.angle) : NaN,
    history,
    shape: end ? outline(flow, size) : [],
    massChange: end && first ? end.mass / first.mass - 1 : NaN,
  };
}

/** @param {number} x @returns {string} like 1.4×10⁻³ */
const sci = (x) => {
  if (x === 0) return "0";
  const [m, e] = x.toExponential(1).split("e");
  const superscript = [...String(Number(e))].map((ch) => "⁻⁰¹²³⁴⁵⁶⁷⁸⁹"["-0123456789".indexOf(ch)]);
  return `${m}×10${superscript.join("")}`;
};

/** @param {Run} r @returns {string} */
const label = (r) => `${r.target}°, ${r.size.name}`;

Deno.test("contact angle: droplets on a floor settle within the mark of the angle asked for at 45° and 90°, and 135° on a larger droplet", async () => {
  const { device } = await openGpu();
  /** @type {Run[]} */
  const runs = [];
  for (const run of RUNS) runs.push(await runDroplet(device, run));
  device.destroy();

  // A marked droplet lost leaves nothing to judge: say so on the page, so it doesn't keep an
  // earlier run's numbers, and fail.
  const lost = runs.filter((r) => r.marked && !r.end).map(label);
  if (lost.length > 0) {
    await writeReport(
      "contact-angle",
      `# Contact angle

**The last run of \`tests/validation/contact_angle_test.js\` failed before it had results:** the
droplet at ${lost.join("; ")} evaporated or blew up.
`,
      {},
    );
    throw new Error(`the droplet at ${lost.join("; ")} evaporated or blew up`);
  }
  const marked = runs.filter((r) => r.marked);
  /** @param {Run} r */
  const miss = (r) => Math.abs(/** @type {Look} */ (r.end).angle - r.target);
  const worst = Math.max(...marked.map(miss));
  const worstChange = Math.max(...marked.map((r) => r.change));
  const marks = [
    {
      name: `Settled angle against the one asked for (${marked.map(label).join("; ")})`,
      found: `${worst.toFixed(2)}° at worst`,
      mark: `within ${PASS_MARK}°`,
      ok: worst <= PASS_MARK,
    },
    {
      name: `Settled: change of the angle over the last ${
        LOOK_EVERY.toLocaleString("en-US")
      } steps`,
      found: `${worstChange.toFixed(3)}°`,
      mark: `below ${SETTLED}°`,
      ok: worstChange < SETTLED,
    },
  ];

  /** @param {Size} size */
  const rows = (size) =>
    runs.filter((r) => r.size === size).map((r) => {
      const d = r.end;
      const asked = `${r.target}°${r.marked ? "" : " (no mark)"}`;
      if (!d) return [asked, "evaporated or blew up", "", "", "", "", "", "", "", ""];
      if (d.base === 0) {
        return [asked, "left the floor", "", "", "", d.radius.toFixed(2), d.points, "", "", ""];
      }
      return [
        asked,
        `${d.angle.toFixed(2)}°`,
        `${d.angle - r.target >= 0 ? "+" : "−"}${Math.abs(d.angle - r.target).toFixed(2)}°`,
        d.height.toFixed(2),
        d.base.toFixed(2),
        d.radius.toFixed(2),
        d.points,
        `${r.change.toFixed(3)}°`,
        sci(d.maxSpeed),
        sci(Math.abs(r.massChange)),
      ];
    });
  const head = [
    "Asked for",
    "Settled",
    "Difference",
    "H",
    "L",
    "Sphere radius",
    "Points fitted",
    "Change over last look",
    "max \\|u\\|",
    "Mass change",
  ];
  /** @param {Size} size */
  const boxText = (size) =>
    `${size.nx} × ${size.ny} × ${size.nz} cells, a droplet of the volume of a sphere of radius ${size.volumeRadius}, ${
      size.steps.toLocaleString("en-US")
    } steps`;
  const small135 = runs.find((r) => r.size === SMALL && r.target === 135)?.end;
  const large135 = runs.find((r) => r.size === LARGE && r.target === 135)?.end;

  const md = `# Contact angle: droplets on a floor

Step 5b's validation of the contact angle at a wall, set by the geometric wetting condition with
characteristic lines (Ding & Spelt 2007; Liu & Ding 2015; in the pseudopotential model, Li, Yu &
Luo 2019, Eq. 11): droplets resting on a flat floor, with the simulation's own kernel, in float32
on the GPU. Written by \`tests/validation/contact_angle_test.js\` (\`scripts/test.sh
validation\`); all values in lattice units.

The box wraps round along x and y; the floor is its bottom ${FLOOR} layers, and the wall lies
halfway between the last solid layer and the first fluid one. No gravity. The fluid is the
papers' at 0.86 Tc, viscosity ${NU}, s_b = ${RATES.bulk}, s_3 = s_4 = ${RATES.third}, σ =
${SIGMA}. Every droplet starts at rest as a spherical cap at the Maxwell construction's
densities (a tanh profile ${START_WIDTH} cells wide), meeting the floor ${START_OFFSET}° from the
angle asked for, towards 90° (the 90° droplet at ${90 - START_OFFSET}°), and runs with the floor
set to the angle asked for: to reach it, the droplet must spread or bead up. Started further off,
as a hemisphere, the small droplet on a 135° floor beaded up so hard that it jumped off the floor.

Two sizes:

- **Small:** ${boxText(SMALL)}.
- **Large:** ${boxText(LARGE)}. Only at large angles: at 30° it would spread about 200 cells
  wide.

## Summary

The pass mark is *proposed* (step 5b) and awaits the reviewing engineer's approval; it is listed
in \`docs/testing.md\`, "Opt-in tests". It applies at 45° and 90° on the small droplet and at 135°
on the large one.

${
    table(
      ["", "Found", "Pass mark (proposed)", "Result"],
      marks.map((m) => [m.name, m.found, m.mark, m.ok ? "pass" : "**fail**"]),
    )
  }

**A finding for the reviewing engineer: steep angles need large droplets.** On the small droplet
the angle comes out ${
    small135 && small135.base > 0
      ? `${small135.angle.toFixed(1)}°`
      : "unmeasured (it left the floor)"
  } at 135°; on the large one ${
    large135 && large135.base > 0
      ? `${large135.angle.toFixed(1)}°`
      : "unmeasured (it left the floor)"
  }. A droplet at a steep angle touches the floor on a small patch (L below), only a few interface
widths (about 4 cells each) across on the small droplet, and the angle there is poorly resolved.
In the kettle this matters for droplets and bubbles on a surface that shuns the liquid.

## Angles

The angle is read from the droplet's shape, not from the wall: a sphere is fitted by least
squares to the upper surface, where the density crosses ${MID.toFixed(4)}, the mean of the two
phases' (one point a column of cells, found by interpolating between cells). Points less than
${FIT_GAP} cells above the wall are left out: there the wall's own density shapes the interface.
H is the fitted cap's height above the wall and L its base where it meets the wall; θ = 2
atan(2H/L). A droplet that "left the floor" beaded up into a ball that lifted off it.

### Small droplet

${table(head, rows(SMALL))}

### Large droplet

${table(head, rows(LARGE))}

The last columns: how much the angle still moved over the last ${
    LOOK_EVERY.toLocaleString("en-US")
  } steps, the largest speed anywhere (a still droplet should have none; the spurious currents of
the [static droplet](static-droplet.md) are the comparison), and how much the total mass changed
between the first look and the last.

![Settled angle against the angle asked for](contact-angle-angles.svg)

![Cross-sections of three droplets](contact-angle-shapes.svg)

![Angle against steps](contact-angle-settling.svg)

## Not covered here

- Contact angle hysteresis (a droplet pinned until pushed hard enough): step 5c.
- Walls that meet: the angle along an edge or in a corner is not set by this rule (the solid
  cells there take the mean of their fluid neighbours, as at 90°;
  [contact angle](../features/contact-angle.md)).
- Gravity, other temperatures, and moving contact lines.
`;

  /** @param {Run[]} list @returns {Array<[number, number]>} */
  const settled = (list) =>
    list.flatMap((r) => (r.end && r.end.base > 0 ? [[r.target, r.end.angle]] : []));
  const shown = marked;
  await writeReport("contact-angle", md, {
    "contact-angle-angles": {
      title: "Contact angle on a floor at 0.86 Tc",
      xLabel: "angle asked for (degrees)",
      yLabel: "settled angle (degrees)",
      series: [
        {
          name: "small droplet",
          style: "dots",
          points: settled(runs.filter((r) => r.size === SMALL)),
        },
        {
          name: "large droplet",
          style: "dots",
          points: settled(runs.filter((r) => r.size === LARGE)),
        },
        { name: "asked for", style: "line", points: [[20, 20], [160, 160]] },
      ],
    },
    "contact-angle-shapes": {
      title: "Droplets in the slice through their middle",
      xLabel: "x from the middle (cells)",
      yLabel: "height above the wall (cells)",
      sameScale: true,
      series: [
        ...shown.map((r) => ({
          name: label(r),
          style: /** @type {"dots"} */ ("dots"),
          points: r.shape,
        })),
        { name: "wall", style: "line", points: [[-SMALL.nx / 2, 0], [SMALL.nx / 2, 0]] },
      ],
    },
    "contact-angle-settling": {
      title: `Angle against steps, each started ${START_OFFSET}° off towards 90°`,
      xLabel: "steps",
      yLabel: "angle (degrees)",
      series: shown.map((r) => ({
        name: label(r),
        style: /** @type {"line"} */ ("line"),
        points: r.history,
      })),
    },
  });

  const failed = marks.filter((m) => !m.ok).map((m) => `${m.name}: ${m.found}`);
  if (failed.length > 0) throw new Error(`outside the proposed pass marks: ${failed.join("; ")}`);
});
