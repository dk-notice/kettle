// A droplet on a vertical wall, on the GPU with the simulation's own kernel (Esoteric Pull, the
// cascaded collision, the Peng-Robinson pseudopotential force, bounce-back walls with the
// geometric wetting condition and a hysteresis window). Writes docs/validation/clinging-droplet.md
// for the engineer reviewing the physics (docs/plan.md, step 5e).
//
// Two things the floor suites (contact_angle_test.js, hysteresis_test.js) leave open:
// - **The contact angle on a side wall.** The wall pass picks the wall's two axes from the face's
//   direction, so a wall across x runs code a floor never does. Droplets on a wall across x, with
//   no gravity, should settle at the angle asked for as they do on a floor.
// - **Clinging under gravity.** A droplet settled at 90° on the wall gets a 70°–110° window and
//   gravity down the wall, as buoyancy measured from the vapor's density, −(ρ − ρ_v) g, which
//   leaves the vapor without a force (docs/validation/sealed-column.md). Furmidge's relation
//   gives the weight a droplet holds against: F = k σ w (cos θR − cos θA), with w the base's width
//   across the pull and k of order one (Furmidge 1962: k = 1). The gravities are multiples of the
//   one whose weight is that force with k = 1. The droplet's liquid, Σ(ρ − ρ_v) over its cells, is
//   followed with its place: a droplet that shrinks is evaporating, not sliding.
//
// Settings as the other two-phase suites: 0.86 Tc, viscosity 0.1, s_b = 0.8, s_3 = s_4 = 1.2,
// σ = SIGMA. The box is the hysteresis suite's turned on its side, so the two compare directly.
//
// Pass marks are approved (engineer, 2026-12-18; step 5e; docs/testing.md): on the wall the
// settled angle lies within ANGLE_MARK degrees of the one asked for; at PINNED_PULL times
// Furmidge's weight the droplet moves less than HELD_DRIFT cells, and at SLIDING_PULL times more
// than SLID cells, over the last PULL_WATCH steps; held, it keeps its liquid within KEPT of what
// it had when the pull began.
//
// Takes about three minutes: three runs of 20,000 steps and nine of 24,000 on a 48 × 96 × 128 grid.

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
import { measureCap } from "./cap_fit.js";
import { shortfall } from "./approved.js";
import { failIfMoved, table, writeReport } from "./report.js";

/** Pass marks (step 5e; docs/testing.md, "Opt-in tests"). */
const ANGLE_MARK = 3;
const HELD_DRIFT = 1;
const PINNED_PULL = 0.5;
const SLIDING_PULL = 2;
const SLID = 10;
const KEPT = 0.02;

const NU = 0.1;
const RATES = { bulk: 0.8, third: 1.2, fourth: 1.2 };
const T = 0.86 * criticalPoint(PAPERS_FLUID).Tc;
const MAXWELL = coexistence(T, PAPERS_FLUID);
const MID = 0.5 * (MAXWELL.rhoL + MAXWELL.rhoV);
/** Surface tension of a flat surface at these settings (step 3b, liquid-vapor-force.md). */
const SURFACE_TENSION = 0.068;
/** The wall is the two layers at the low end of x; gravity pulls along −z, down the wall. */
const BOX = { nx: 48, ny: 96, nz: 128 };
const WALL_LAYERS = 2;
const WALL = WALL_LAYERS - 0.5;
const FIT_GAP = 4;
const VOLUME_RADIUS = 20;
const START_WIDTH = 5;
const LOOK_EVERY = 1000;
/** The angles checked on the wall, and how each run is long, as on the floor. */
const WALL_ANGLES = [60, 90, 120];
const START_OFFSET = 15;
const ANGLE_STEPS = 20000;
const SETTLE_STEPS = 8000;
const PULL_STEPS = 24000;
const PULL_WATCH = 12000;
const PULLS = [0, 0.5, 1, 1.1, 1.2, 1.3, 1.5, 2, 3];
const HELD = { receding: 70, advancing: 110 };

const PHASE = { fluid: PAPERS_FLUID, temperature: T, sigma: SIGMA };

/** @returns {Uint8Array} 1 in the wall's cells */
function wallCells() {
  const { nx, ny, nz } = BOX;
  const solid = new Uint8Array(nx * ny * nz);
  for (let n = 0; n < solid.length; n++) if (n % nx < WALL_LAYERS) solid[n] = 1;
  return solid;
}

/**
 * Populations at rest for a spherical cap on the wall, in the middle of it, with the volume of a
 * sphere of radius VOLUME_RADIUS and meeting the wall at `angle`.
 * @param {number} angle degrees
 * @returns {Float32Array}
 */
function capOnWall(angle) {
  const { nx, ny, nz } = BOX;
  const cells = nx * ny * nz;
  const rest = cascadedEquilibrium(1, 0, 0, 0);
  const start = new Float32Array(cells * Q);
  const cap = sphericalCap(VOLUME_RADIUS, angle);
  for (let z = 0; z < nz; z++) {
    for (let y = 0; y < ny; y++) {
      for (let x = WALL_LAYERS; x < nx; x++) {
        const r = Math.hypot(x - WALL - cap.lift, y - ny / 2, z - nz / 2);
        const rho = MID -
          0.5 * (MAXWELL.rhoL - MAXWELL.rhoV) * Math.tanh(2 * (r - cap.radius) / START_WIDTH);
        const n = x + nx * (y + ny * z);
        for (let i = 0; i < Q; i++) start[i * cells + n] = rest[i] * rho;
      }
    }
  }
  return start;
}

/**
 * The flow field with x and z exchanged, so the wall across x lies as a floor across z and the
 * floor suites' cap fit reads it.
 * @param {Float32Array} flow
 * @returns {{ flow: Float32Array, box: { nx: number, ny: number, nz: number } }}
 */
function asFloor(flow) {
  const { nx, ny, nz } = BOX;
  const turned = new Float32Array(flow.length);
  for (let z = 0; z < nz; z++) {
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        const from = 4 * (x + nx * (y + ny * z)), to = 4 * (z + nz * (y + ny * x));
        for (let k = 0; k < 4; k++) turned[to + k] = flow[from + k];
      }
    }
  }
  return { flow: turned, box: { nx: nz, ny, nz: nx } };
}

/** @param {Float32Array} flow @returns {import("./cap_fit.js").Look | null} */
function capOf(flow) {
  const turned = asFloor(flow);
  return measureCap(turned.flow, turned.box, { mid: MID, floor: WALL_LAYERS, fitGap: FIT_GAP });
}

/**
 * The droplet from the flow field: its middle along z (a circular mean, as the box wraps round),
 * its base's width along y on the first fluid layer, and its liquid, Σ(ρ − ρ_v) over the cells
 * denser than MID, which is its weight per unit of g.
 * @param {Float32Array} flow
 * @returns {{ z: number, width: number, liquid: number }}
 */
function place(flow) {
  const { nx, ny, nz } = BOX;
  let cos = 0, sin = 0, low = ny, high = -1, liquid = 0;
  for (let z = 0; z < nz; z++) {
    for (let y = 0; y < ny; y++) {
      for (let x = WALL_LAYERS; x < nx; x++) {
        const rho = flow[4 * (x + nx * (y + ny * z)) + 3];
        if (!(rho > MID)) continue;
        liquid += rho - MAXWELL.rhoV;
        cos += Math.cos(2 * Math.PI * z / nz);
        sin += Math.sin(2 * Math.PI * z / nz);
        if (x === WALL_LAYERS) {
          low = Math.min(low, y);
          high = Math.max(high, y);
        }
      }
    }
  }
  return {
    z: ((Math.atan2(sin, cos) / (2 * Math.PI)) * nz + nz) % nz,
    width: high >= low ? high - low + 1 : 0,
    liquid,
  };
}

/** @param {GPUDevice} device @param {import("../../src/sim/collide_stream.js").CollideStream} lattice @param {number} count */
function step(device, lattice, count) {
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginComputePass();
  lattice.encode(pass, count);
  pass.end();
  device.queue.submit([encoder.finish()]);
}

/**
 * A droplet on the wall at a fixed angle, without gravity, from a cap START_OFFSET degrees from
 * it towards 90°.
 * @param {GPUDevice} device @param {Uint8Array} solid @param {number} angle
 * @returns {Promise<{ angle: number, end: import("./cap_fit.js").Look | null,
 *   angles: Array<[number, number]> }>}
 */
async function settleAt(device, solid, angle) {
  const lattice = await createCollideStream(device, BOX, "esoteric-pull", {
    omega: omegaFor(NU),
    rates: RATES,
    phase: PHASE,
    solid,
    contactAngle: angle,
  });
  lattice.upload(capOnWall(angle + (angle < 90 ? START_OFFSET : -START_OFFSET)));
  if (!lattice.flow) throw new Error("no flow field with the force on");
  /** @type {Array<[number, number]>} */
  const angles = [];
  /** @type {import("./cap_fit.js").Look | null} */
  let end = null;
  while (lattice.steps < ANGLE_STEPS) {
    step(device, lattice, LOOK_EVERY);
    end = capOf(await readFloats(device, lattice.flow));
    if (end) angles.push([lattice.steps, end.angle]);
  }
  lattice.destroy();
  return { angle, end, angles };
}

/**
 * @typedef {object} Pull
 * @property {number} pull multiple of Furmidge's weight (k = 1)
 * @property {number} g lattice gravity
 * @property {Array<[number, number]>} fall [steps, distance moved down the wall]
 * @property {Array<[number, number]>} liquid [steps, liquid as a fraction of the start's]
 * @property {number} lastMove distance moved over the judged last stretch
 * @property {number} kept the liquid at the end as a fraction of the start's
 * @property {number} width the base's width along y at the end
 */

/**
 * Run the settled droplet on with the window and gravity down the wall.
 * @param {GPUDevice} device @param {Float32Array} settled post-stream populations
 * @param {Uint8Array} solid
 * @param {{ pull: number, g: number, from: { z: number, liquid: number } }} spec
 * @returns {Promise<Pull>}
 */
async function pullDown(device, settled, solid, spec) {
  const lattice = await createCollideStream(device, BOX, "esoteric-pull", {
    omega: omegaFor(NU),
    rates: RATES,
    phase: PHASE,
    solid,
    contactAngle: HELD,
    gravity: spec.g,
    buoyancyReference: MAXWELL.rhoV,
  });
  lattice.upload(settled);
  if (!lattice.flow) throw new Error("no flow field with the force on");
  /** @type {Array<[number, number]>} */
  const fall = [[0, 0]];
  /** @type {Array<[number, number]>} */
  const liquid = [[0, 1]];
  let last = spec.from.z, moved = 0, judgedFrom = 0, here = { z: last, width: 0, liquid: 0 };
  while (lattice.steps < PULL_STEPS) {
    step(device, lattice, LOOK_EVERY);
    here = place(await readFloats(device, lattice.flow));
    // LOOK_EVERY steps move the droplet far less than half the box, so the shortest way round is
    // the way it went. Down the wall is towards smaller z.
    let d = last - here.z;
    d -= BOX.nz * Math.round(d / BOX.nz);
    moved += d;
    last = here.z;
    fall.push([lattice.steps, moved]);
    liquid.push([lattice.steps, here.liquid / spec.from.liquid]);
    if (lattice.steps === PULL_STEPS - PULL_WATCH) judgedFrom = moved;
  }
  lattice.destroy();
  return {
    pull: spec.pull,
    g: spec.g,
    fall,
    liquid,
    lastMove: Math.abs(moved - judgedFrom),
    kept: here.liquid / spec.from.liquid,
    width: here.width,
  };
}

Deno.test("clinging droplet: on a vertical wall a droplet settles at the wall's angle, clings against half Furmidge's weight keeping its liquid, and slides down at twice it", async () => {
  const { device } = await openGpu();
  const solid = wallCells();

  const onWall = [];
  for (const angle of WALL_ANGLES) onWall.push(await settleAt(device, solid, angle));

  // A hemisphere settled on the wall at a fixed 90°: the start of every pull.
  const settling = await createCollideStream(device, BOX, "esoteric-pull", {
    omega: omegaFor(NU),
    rates: RATES,
    phase: PHASE,
    solid,
    contactAngle: 90,
  });
  settling.upload(capOnWall(90));
  step(device, settling, SETTLE_STEPS);
  const settled = await settling.read();
  if (!settling.flow) throw new Error("no flow field with the force on");
  const settledFlow = await readFloats(device, settling.flow);
  settling.destroy();
  const from = place(settledFlow);
  if (from.width === 0) throw new Error("the settled droplet is gone");
  const cosR = Math.cos(HELD.receding * Math.PI / 180);
  const cosA = Math.cos(HELD.advancing * Math.PI / 180);
  const furmidge = SURFACE_TENSION * from.width * (cosR - cosA);
  /** Lattice gravity at which the droplet weighs Furmidge's force (k = 1). */
  const gFurmidge = furmidge / from.liquid;

  /** @type {Pull[]} */
  const pulls = [];
  for (const pull of PULLS) {
    pulls.push(await pullDown(device, settled, solid, { pull, g: pull * gFurmidge, from }));
  }
  device.destroy();

  const at = (/** @type {number} */ pull) => {
    const p = pulls.find((p) => p.pull === pull);
    if (!p) throw new Error(`no pull of ${pull}`);
    return p;
  };
  const pinned = at(PINNED_PULL), sliding = at(SLIDING_PULL);
  const watch = PULL_WATCH.toLocaleString("en-US");
  const marks = [
    ...onWall.map((r) => ({
      name: `Wall at ${r.angle}°, no gravity: settled angle`,
      found: r.end ? `${r.end.angle.toFixed(2)}°` : "gone",
      mark: `within ${ANGLE_MARK}°`,
      ok: r.end !== null && Math.abs(r.end.angle - r.angle) <= ANGLE_MARK,
      numbers: {
        [`wall at ${r.angle}°: settled angle, degrees off`]: {
          error: r.end ? Math.abs(r.end.angle - r.angle) : NaN,
          mark: ANGLE_MARK,
        },
      },
    })),
    {
      name:
        `Pulled at ${PINNED_PULL}× Furmidge's weight: distance moved over the last ${watch} steps`,
      found: `${pinned.lastMove.toFixed(3)} cells`,
      mark: `below ${HELD_DRIFT} cell`,
      ok: pinned.lastMove < HELD_DRIFT,
      numbers: {
        "held: cells moved": { error: Math.abs(pinned.lastMove), mark: HELD_DRIFT },
      },
    },
    {
      name: `Pulled at ${PINNED_PULL}× Furmidge's weight: liquid kept over the run`,
      found: `${(100 * pinned.kept).toFixed(2)}%`,
      mark: `within ${100 * KEPT}% of the start`,
      ok: Math.abs(pinned.kept - 1) <= KEPT,
      numbers: { "held: liquid lost or gained": { error: Math.abs(pinned.kept - 1), mark: KEPT } },
    },
    {
      name:
        `Pulled at ${SLIDING_PULL}× Furmidge's weight: distance moved over the last ${watch} steps`,
      found: `${sliding.lastMove.toFixed(1)} cells`,
      mark: `above ${SLID} cells`,
      ok: sliding.lastMove > SLID,
      numbers: { "sliding: least distance over distance moved": shortfall(sliding.lastMove, SLID) },
    },
  ];
  const held = pulls.filter((p) => p.pull > 0 && p.lastMove < HELD_DRIFT).map((p) => p.pull);
  const slid = pulls.filter((p) => p.lastMove > SLID).map((p) => p.pull);
  const onset = held.length && slid.length
    ? `between ${Math.max(...held)} and ${Math.min(...slid)} times`
    : "outside the pulls tried at";
  const { nx, ny, nz } = BOX;

  const md = `# Clinging droplet: a droplet on a vertical wall, held and sliding under gravity

Step 5e's validation of droplets on the column's glass: the contact angle on a side wall, and a
droplet held on it by contact-angle hysteresis against gravity
([contact angle](../features/contact-angle.md)). On the GPU with the simulation's own kernel, in
float32. Written by \`tests/validation/clinging_droplet_test.js\` (\`scripts/test.sh validation\`);
all values in lattice units.

The box is ${nx} × ${ny} × ${nz} cells and wraps round along y and z; the wall is its ${WALL_LAYERS}
layers at the low end of x, and gravity pulls along −z, down the wall. It is the
[hysteresis suite](hysteresis.md)'s box turned on its side. The fluid is the papers' at 0.86 Tc,
viscosity ${NU}, s_b = ${RATES.bulk}, s_3 = s_4 = ${RATES.third}, σ = ${SIGMA}. Every droplet has
the volume of a sphere of radius ${VOLUME_RADIUS}.

## Summary

The pass marks are approved (step 5e; engineer, 2026-12-18); they are
listed in \`docs/testing.md\`, "Opt-in tests".

${
    table(
      ["", "Found", "Pass mark (approved)", "Result"],
      marks.map((m) => [m.name, m.found, m.mark, m.ok ? "pass" : "**fail**"]),
    )
  }

Under gravity the droplet breaks free ${onset} Furmidge's weight with k = 1, as it does pushed
along a floor by the same buoyancy; pushed from the fluid's mean density it holds harder, against
a headwind of vapor ([hysteresis report](hysteresis.md), step 5f).

## The contact angle on a wall across x

No gravity. Each droplet starts as a cap ${START_OFFSET}° from its angle, towards 90°, and runs
${ANGLE_STEPS.toLocaleString("en-US")} steps; the angle is read from a sphere fitted to its
surface, as in the [contact-angle report](contact-angle.md).

${
    table(
      ["Wall", "Settled angle", "Difference", "Base width", "Fit residual (cells)"],
      onWall.map((r) => [
        `${r.angle}°`,
        r.end ? `${r.end.angle.toFixed(2)}°` : "gone",
        r.end ? `${(r.end.angle - r.angle).toFixed(2)}°` : "",
        r.end ? r.end.base.toFixed(1) : "",
        r.end ? r.end.residual.toFixed(3) : "",
      ]),
    )
  }

![Angle against steps](clinging-droplet-angles.svg)

## Pulled down the wall

A hemisphere settles for ${SETTLE_STEPS.toLocaleString("en-US")} steps on the wall at a fixed
90°; every pull starts from that state, with a ${HELD.receding}°–${HELD.advancing}° window on the
wall. Gravity is applied as buoyancy measured from the vapor's density, −(ρ − ρ_v) g with
ρ_v = ${MAXWELL.rhoV.toFixed(4)}, so the vapor feels no force
([sealed column](sealed-column.md)). Furmidge's force with k = 1 is σ w (cos θR − cos θA) =
${SURFACE_TENSION} × ${from.width} × ${(cosR - cosA).toFixed(4)} = ${furmidge.toFixed(3)}, with w
the settled base's width across the pull; the droplet's Σ(ρ − ρ_v) is ${
    from.liquid.toFixed(0)
  }, so it weighs that much at g = ${gFurmidge.toExponential(3)}. Each pull runs ${
    PULL_STEPS.toLocaleString("en-US")
  } steps; the droplet sags in the first few thousand, so only the last ${watch} are judged for
movement. The liquid is Σ(ρ − ρ_v) over the cells denser than the mid density, against its value
when the pull began: a droplet losing liquid is evaporating, not sliding.

${
    table(
      [
        "Pull",
        "g",
        "Moved, last stretch",
        "Moved, all",
        "Liquid kept",
        "Base width (y) at the end",
      ],
      pulls.map((p) => [
        `${p.pull}×`,
        p.g.toExponential(2),
        `${p.lastMove.toFixed(2)} cells`,
        `${Math.abs(p.fall.at(-1)?.[1] ?? NaN).toFixed(2)} cells`,
        `${(100 * p.kept).toFixed(2)}%`,
        p.width,
      ]),
    )
  }

![Distance moved down the wall against steps](clinging-droplet-fall.svg)

![Liquid kept against steps](clinging-droplet-liquid.svg)

## Not covered here

- Several droplets in one box, which feed one another through the vapor (the app's Glass column
  scene: [app.md](../features/app.md), "Known limits").
- Buoyancy measured from the fluid's mean density under gravity; other windows and droplet sizes;
  the angles at a sliding droplet's front and back.
- Walls that meet, and other temperatures.
`;

  // What the guard compares with the last approved run (approved.js).
  const numbers = Object.assign({}, ...marks.map((m) => m.numbers));
  const moved = await writeReport("clinging-droplet", md, {
    "clinging-droplet-angles": {
      title: "Angle against steps on a wall across x, no gravity",
      xLabel: "steps",
      yLabel: "angle (degrees)",
      series: onWall.map((r) => ({
        name: `${r.angle}°`,
        style: /** @type {"line"} */ ("line"),
        points: r.angles,
      })),
    },
    "clinging-droplet-fall": {
      title: "Distance moved down the wall, by pull in multiples of Furmidge's weight",
      xLabel: "steps",
      yLabel: "distance moved (cells)",
      series: pulls.map((p) => ({
        name: `${p.pull}×`,
        style: /** @type {"line"} */ ("line"),
        points: p.fall,
      })),
    },
    "clinging-droplet-liquid": {
      title: "The droplet's liquid against its value when the pull began",
      xLabel: "steps",
      yLabel: "liquid kept (fraction)",
      series: pulls.map((p) => ({
        name: `${p.pull}×`,
        style: /** @type {"line"} */ ("line"),
        points: p.liquid,
      })),
    },
  }, numbers);

  const failed = marks.filter((m) => !m.ok).map((m) => `${m.name}: ${m.found}`);
  if (failed.length > 0) throw new Error(`outside the pass marks: ${failed.join("; ")}`);
  failIfMoved(moved);
});
