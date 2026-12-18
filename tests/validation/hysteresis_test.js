// Contact-angle hysteresis on a floor, on the GPU with the simulation's own kernel (Esoteric Pull,
// the cascaded collision, the Peng-Robinson pseudopotential force with its consistency term,
// bounce-back walls with the geometric wetting condition and a hysteresis window: Zhang et al.
// 2024, Phys. Fluids 36, 012130, Sec. II C). Writes docs/validation/hysteresis.md for the engineer
// reviewing the physics (docs/plan.md, step 5c).
//
// One droplet, with the volume of a sphere of radius 20, first settles on a floor at a fixed 90°.
// From there:
// - **Held:** the floor gets a window of 70°–110°, which 90° lies inside: the droplet should keep
//   its shape and place.
// - **Ends of the window:** windows of 40°–80° and 100°–140°, which 90° lies outside: the droplet
//   should spread or bead up until it meets the floor at the nearer end, 80° or 100°.
// - **Pushed:** with the 70°–110° window, the droplet is pushed along the floor by a sideways
//   gravity, applied as buoyancy, (ρ − ρ̄) g. Furmidge's relation gives the force a droplet holds
//   against: F = k σ w (cos θR − cos θA), with w the base's width across the push and k a factor
//   of order one that depends on the droplet's shape (Furmidge 1962: k = 1). The pushes are
//   multiples of that force with k = 1, from w measured on the settled droplet and the surface
//   tension of step 3b. The same push, at the smallest multiple, without a window shows that the
//   hold is the window's and not the lattice's.
//
// Settings as the other two-phase suites: 0.86 Tc, viscosity 0.1, s_b = 0.8, s_3 = s_4 = 1.2,
// σ = SIGMA. No gravity downwards: it would flatten the cap.
//
// Pass marks are *proposed* (step 5c; listed in docs/testing.md until the engineer approves them):
// held, the droplet moves less than HELD_DRIFT cells and its angle less than HELD_ANGLE degrees;
// at the window's ends, the angle settles within END_MARK degrees of the end; pushed at
// PINNED_PUSH times Furmidge's force it moves less than HELD_DRIFT cells, and at SLIDING_PUSH
// times it moves more than SLID cells, over the last PUSH_WATCH steps.
//
// Takes about a minute: ten runs of up to 24,000 steps on a 128 × 96 × 48 grid.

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
import { table, writeReport } from "./report.js";

/** Proposed pass marks (step 5c; docs/testing.md, "Opt-in tests"). */
const HELD_DRIFT = 1;
const HELD_ANGLE = 1;
const END_MARK = 3;
const PINNED_PUSH = 0.5;
const SLIDING_PUSH = 3;
const SLID = 10;

const NU = 0.1;
const RATES = { bulk: 0.8, third: 1.2, fourth: 1.2 };
const T = 0.86 * criticalPoint(PAPERS_FLUID).Tc;
const MAXWELL = coexistence(T, PAPERS_FLUID);
const MID = 0.5 * (MAXWELL.rhoL + MAXWELL.rhoV);
/**
 * Surface tension in the limit of a flat surface, measured in step 3b at these settings
 * (docs/features/liquid-vapor-force.md; docs/validation/static-droplet.md).
 */
const SURFACE_TENSION = 0.068;
const BOX = { nx: 128, ny: 96, nz: 48 };
/** The floor is the bottom two layers, as in the contact-angle suite. */
const FLOOR = 2;
const WALL = FLOOR - 0.5;
const FIT_GAP = 4;
const VOLUME_RADIUS = 20;
const START_WIDTH = 5;
const SETTLE_STEPS = 8000;
const LOOK_EVERY = 1000;
/** Steps of a run that isn't pushed; the whole run is judged. */
const STILL_STEPS = 16000;
/** Steps of a pushed run; the last PUSH_WATCH of them are judged, after the droplet has leant. */
const PUSH_STEPS = 24000;
const PUSH_WATCH = 12000;
const PUSHES = [0.5, 1, 1.5, 1.8, 2, 3];
const HELD = { receding: 70, advancing: 110 };

/**
 * The droplet's middle along x (a circular mean, as the box wraps round), and its base's width
 * along y on the first fluid layer, from the flow field.
 * @param {Float32Array} flow
 * @returns {{ x: number, width: number }}
 */
function place(flow) {
  const { nx, ny, nz } = BOX;
  let cos = 0, sin = 0, low = ny, high = -1;
  for (let z = FLOOR; z < nz; z++) {
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        if (flow[4 * (x + nx * (y + ny * z)) + 3] <= MID) continue;
        cos += Math.cos(2 * Math.PI * x / nx);
        sin += Math.sin(2 * Math.PI * x / nx);
        if (z === FLOOR) {
          low = Math.min(low, y);
          high = Math.max(high, y);
        }
      }
    }
  }
  return {
    x: ((Math.atan2(sin, cos) / (2 * Math.PI)) * nx + nx) % nx,
    width: high >= low ? high - low + 1 : 0,
  };
}

/**
 * The sum of (ρ − ρ̄) over the cells denser than MID: the push on the droplet per unit of g.
 * @param {Float32Array} flow @param {number} rhoMean
 */
function excessMass(flow, rhoMean) {
  let sum = 0;
  for (let n = 0; n < BOX.nx * BOX.ny * BOX.nz; n++) {
    const rho = flow[4 * n + 3];
    if (rho > MID) sum += rho - rhoMean;
  }
  return sum;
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
 * @typedef {object} Run
 * @property {string} name
 * @property {import("../../src/sim/collide_stream.js").ContactAngle} angle
 * @property {number} push multiple of Furmidge's force (k = 1); 0 for none
 * @property {number} steps
 * @property {Array<[number, number]>} travel [steps, distance moved along x]
 * @property {Array<[number, number]>} angles [steps, fitted angle], for runs not pushed
 * @property {import("./cap_fit.js").Look | null} end the fitted cap at the end (not pushed)
 * @property {number} lastMove distance moved over the judged last stretch
 * @property {number} width the base's width along y, across the push, at the end
 */

/**
 * Run the settled droplet on with a floor angle and a push.
 * @param {GPUDevice} device @param {Float32Array} settled post-stream populations
 * @param {Uint8Array} solid
 * @param {{ name: string, angle: import("../../src/sim/collide_stream.js").ContactAngle,
 *   push: number, steps: number, judged: number, g: number, from: number }} spec g: the push as
 *   lattice gravity; from: where the settled droplet's middle lies along x
 * @returns {Promise<Run>}
 */
async function run(device, settled, solid, spec) {
  const lattice = await createCollideStream(device, BOX, "esoteric-pull", {
    omega: omegaFor(NU),
    rates: RATES,
    phase: { fluid: PAPERS_FLUID, temperature: T, sigma: SIGMA },
    solid,
    contactAngle: spec.angle,
    gravity: [spec.g, 0, 0],
  });
  lattice.upload(settled);
  if (!lattice.flow) throw new Error("no flow field with the force on");
  /** @type {Array<[number, number]>} */
  const travel = [[0, 0]];
  /** @type {Array<[number, number]>} */
  const angles = [];
  // The flow field holds nothing until a step has run, so the start is the settled droplet's.
  let last = spec.from, moved = 0, judgedFrom = 0;
  /** @type {Float32Array} */
  let flow = new Float32Array(0);
  while (lattice.steps < spec.steps) {
    step(device, lattice, LOOK_EVERY);
    flow = await readFloats(device, lattice.flow);
    const here = place(flow).x;
    // Steps of LOOK_EVERY move the droplet far less than half the box, so the shortest way round
    // is the way it went.
    let d = here - last;
    d -= BOX.nx * Math.round(d / BOX.nx);
    moved += d;
    last = here;
    travel.push([lattice.steps, moved]);
    if (lattice.steps === spec.steps - spec.judged) judgedFrom = moved;
    if (spec.push === 0) {
      const look = measureCap(flow, BOX, { mid: MID, floor: FLOOR, fitGap: FIT_GAP });
      if (look) angles.push([lattice.steps, look.angle]);
    }
  }
  lattice.destroy();
  return {
    name: spec.name,
    angle: spec.angle,
    push: spec.push,
    steps: spec.steps,
    travel,
    angles,
    end: spec.push === 0
      ? measureCap(flow, BOX, { mid: MID, floor: FLOOR, fitGap: FIT_GAP })
      : null,
    lastMove: Math.abs(moved - judgedFrom),
    width: place(flow).width,
  };
}

Deno.test("hysteresis: a droplet inside its window holds its shape and place, settles at the nearer end outside it, and holds against half Furmidge's force but slides at three times it", async () => {
  const { device } = await openGpu();
  const { nx, ny, nz } = BOX;
  const cells = nx * ny * nz;
  const solid = new Uint8Array(cells);
  solid.fill(1, 0, nx * ny * FLOOR);

  // A hemisphere settled on a floor at a fixed 90°: the start of every run.
  const rest = cascadedEquilibrium(1, 0, 0, 0);
  const start = new Float32Array(cells * Q);
  const cap = sphericalCap(VOLUME_RADIUS, 90);
  for (let z = FLOOR; z < nz; z++) {
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        const r = Math.hypot(x - nx / 2, y - ny / 2, z - WALL - cap.lift);
        const rho = MID -
          0.5 * (MAXWELL.rhoL - MAXWELL.rhoV) * Math.tanh(2 * (r - cap.radius) / START_WIDTH);
        const n = x + nx * (y + ny * z);
        for (let i = 0; i < Q; i++) start[i * cells + n] = rest[i] * rho;
      }
    }
  }
  const settling = await createCollideStream(device, BOX, "esoteric-pull", {
    omega: omegaFor(NU),
    rates: RATES,
    phase: { fluid: PAPERS_FLUID, temperature: T, sigma: SIGMA },
    solid,
    contactAngle: 90,
  });
  settling.upload(start);
  step(device, settling, SETTLE_STEPS);
  const settled = await settling.read();
  if (!settling.flow) throw new Error("no flow field with the force on");
  const settledFlow = await readFloats(device, settling.flow);
  const rhoMean = settling.rhoMean;
  settling.destroy();
  const settledCap = measureCap(settledFlow, BOX, { mid: MID, floor: FLOOR, fitGap: FIT_GAP });
  if (!settledCap) throw new Error("the settled droplet is gone");
  const { x: from, width } = place(settledFlow);
  const mass = excessMass(settledFlow, rhoMean);
  const cosR = Math.cos(HELD.receding * Math.PI / 180);
  const cosA = Math.cos(HELD.advancing * Math.PI / 180);
  const furmidge = SURFACE_TENSION * width * (cosR - cosA);
  /** Lattice gravity that pushes the droplet with Furmidge's force (k = 1). */
  const gFurmidge = furmidge / mass;

  /** @type {Run[]} */
  const runs = [];
  // Not pushed: judged on the whole run, so `judged` is unused.
  const still = { push: 0, steps: STILL_STEPS, judged: 0, g: 0, from };
  runs.push(await run(device, settled, solid, { ...still, name: "held, 70°–110°", angle: HELD }));
  runs.push(
    await run(device, settled, solid, {
      ...still,
      name: "ends, 40°–80°",
      angle: { receding: 40, advancing: 80 },
    }),
  );
  runs.push(
    await run(device, settled, solid, {
      ...still,
      name: "ends, 100°–140°",
      angle: { receding: 100, advancing: 140 },
    }),
  );
  for (const push of PUSHES) {
    runs.push(
      await run(device, settled, solid, {
        name: `pushed ${push}×, 70°–110°`,
        angle: HELD,
        push,
        steps: PUSH_STEPS,
        judged: PUSH_WATCH,
        g: push * gFurmidge,
        from,
      }),
    );
  }
  runs.push(
    await run(device, settled, solid, {
      name: `pushed ${PUSHES[0]}×, fixed 90°`,
      angle: 90,
      push: PUSHES[0],
      steps: PUSH_STEPS,
      judged: PUSH_WATCH,
      g: PUSHES[0] * gFurmidge,
      from,
    }),
  );
  device.destroy();

  const byName = (/** @type {string} */ name) => {
    const r = runs.find((r) => r.name === name);
    if (!r) throw new Error(`no run ${name}`);
    return r;
  };
  const held = byName("held, 70°–110°");
  const low = byName("ends, 40°–80°");
  const high = byName("ends, 100°–140°");
  const pinned = byName(`pushed ${PINNED_PUSH}×, 70°–110°`);
  const sliding = byName(`pushed ${SLIDING_PUSH}×, 70°–110°`);
  const free = byName(`pushed ${PUSHES[0]}×, fixed 90°`);
  /** @param {Run} r @returns {number} */
  const angleOf = (r) => r.end?.angle ?? NaN;
  const heldTurn = Math.abs(angleOf(held) - settledCap.angle);
  const heldMove = Math.abs(held.travel.at(-1)?.[1] ?? NaN);
  const lowMiss = Math.abs(angleOf(low) - 80), highMiss = Math.abs(angleOf(high) - 100);
  const marks = [
    {
      name: "Held (70°–110°): distance moved",
      found: `${heldMove.toFixed(3)} cells`,
      mark: `below ${HELD_DRIFT} cell`,
      ok: heldMove < HELD_DRIFT,
    },
    {
      name: "Held (70°–110°): change of angle from the settled 90° droplet",
      found: `${heldTurn.toFixed(2)}°`,
      mark: `below ${HELD_ANGLE}°`,
      ok: heldTurn < HELD_ANGLE,
    },
    {
      name: "Window 40°–80°: settled angle against 80°",
      found: `${angleOf(low).toFixed(2)}°`,
      mark: `within ${END_MARK}°`,
      ok: lowMiss <= END_MARK,
    },
    {
      name: "Window 100°–140°: settled angle against 100°",
      found: `${angleOf(high).toFixed(2)}°`,
      mark: `within ${END_MARK}°`,
      ok: highMiss <= END_MARK,
    },
    {
      name: `Pushed at ${PINNED_PUSH}× Furmidge's force: distance moved over the last ${
        PUSH_WATCH.toLocaleString("en-US")
      } steps`,
      found: `${pinned.lastMove.toFixed(3)} cells`,
      mark: `below ${HELD_DRIFT} cell`,
      ok: pinned.lastMove < HELD_DRIFT,
    },
    {
      name: `Pushed at ${SLIDING_PUSH}× Furmidge's force: distance moved over the last ${
        PUSH_WATCH.toLocaleString("en-US")
      } steps`,
      found: `${sliding.lastMove.toFixed(1)} cells`,
      mark: `above ${SLID} cells`,
      ok: sliding.lastMove > SLID,
    },
  ];
  const lastPinned = runs.filter((r) => r.push > 0 && r.angle === HELD && r.lastMove < HELD_DRIFT)
    .map((r) => r.push);
  const firstSliding = runs.filter((r) => r.push > 0 && r.angle === HELD && r.lastMove > SLID)
    .map((r) => r.push);
  const onset = lastPinned.length && firstSliding.length
    ? `between ${Math.max(...lastPinned)} and ${Math.min(...firstSliding)} times`
    : "outside the pushes tried at";

  const md = `# Contact-angle hysteresis: a droplet held and pushed on a floor

Step 5c's validation of contact-angle hysteresis: a wall with a window of angles (θR, θA), the
receding and the advancing angle, inside which a contact line stays where it is. On the GPU with
the simulation's own kernel, in float32. The wall rule: the geometric wetting condition with
characteristic lines (Li, Yu & Luo 2019, Eq. 11) at the angle measured at each wall cell, clamped
into the window, where a wall cell whose angles all lie inside the window keeps its value from
the step before (Zhang et al. 2024, Phys. Fluids 36, 012130, Sec. II C;
[contact angle](../features/contact-angle.md)). Written by
\`tests/validation/hysteresis_test.js\` (\`scripts/test.sh validation\`); all values in lattice
units.

The box is ${nx} × ${ny} × ${nz} cells and wraps round along x and y; the floor is its bottom
${FLOOR} layers. The fluid is the papers' at 0.86 Tc, viscosity ${NU}, s_b = ${RATES.bulk},
s_3 = s_4 = ${RATES.third}, σ = ${SIGMA}. One droplet, with the volume of a sphere of radius
${VOLUME_RADIUS}, first settles for ${
    SETTLE_STEPS.toLocaleString("en-US")
  } steps on the floor at a fixed 90°, where it meets the floor at ${
    settledCap.angle.toFixed(2)
  }° on a base ${width} cells wide. Every run starts from that state. Not from the starting
profile: the droplet loses about a tenth of its liquid in its first thousand steps as its
densities settle, and a pinned droplet that shrinks gets flatter (step 5c, when trying the rule).

## Summary

The pass marks are *proposed* (step 5c) and await the reviewing engineer's approval; they are
listed in \`docs/testing.md\`, "Opt-in tests".

${
    table(
      ["", "Found", "Pass mark (proposed)", "Result"],
      marks.map((m) => [m.name, m.found, m.mark, m.ok ? "pass" : "**fail**"]),
    )
  }

**A finding for the reviewing engineer: the droplet holds about twice as hard as real drops.**
It takes ${onset} Furmidge's force with k = 1 to move it. Furmidge's relation, F = k σ w (cos θR −
cos θA), leaves the factor k to the droplet's shape; reviewed by De Coninck et al. 2017 (arXiv
1707.06061, Eq. 2, which writes it k/2 and gives π/2 to 2), it lies between π/4 ≈ 0.79 and 1 in
this form. A guess at why: the wall judges the angle on the first layer of fluid, inside the
interface's width, where it differs from the droplet's shape further out. The pass marks above
check only that the droplet holds well below the force and slides well above it.
Without a window, at a fixed 90°, the push of ${PUSHES[0]}× moved the droplet ${
    free.lastMove.toFixed(1)
  } cells over the last ${PUSH_WATCH.toLocaleString("en-US")} steps: the hold is the window's,
not the lattice's.

## Held and at the window's ends

The angle is read from a sphere fitted to the droplet's upper surface, as in the
[contact-angle report](contact-angle.md).

${
    table(
      ["Floor", "Settled angle", "Moved", "Base width (y)"],
      [held, low, high].map((r) => [
        r.name,
        r.end ? `${r.end.angle.toFixed(2)}°` : "gone",
        `${Math.abs(r.travel.at(-1)?.[1] ?? NaN).toFixed(3)} cells`,
        r.width,
      ]),
    )
  }

![Angle against steps](hysteresis-angles.svg)

## Pushed

A sideways gravity g along x, applied as buoyancy, (ρ − ρ̄) g, so the droplet is pushed one way
and the vapor round it, slightly, the other. Furmidge's force with k = 1 is σ w (cos θR − cos θA)
= ${SURFACE_TENSION} × ${width} × ${(cosR - cosA).toFixed(4)} = ${
    furmidge.toFixed(3)
  }, with σ = ${SURFACE_TENSION} the surface tension of a flat surface (step 3b) and w the settled
base's width across the push; the droplet's Σ(ρ − ρ̄) is ${
    mass.toFixed(0)
  }, so that force takes g = ${gFurmidge.toExponential(3)}. Each push runs ${
    PUSH_STEPS.toLocaleString("en-US")
  } steps; the droplet leans in the first few thousand, so only the last ${
    PUSH_WATCH.toLocaleString("en-US")
  } are judged.

${
    table(
      ["Floor and push", "g", "Moved, last stretch", "Moved, all", "Base width (y) at the end"],
      runs.filter((r) => r.push > 0).map((r) => [
        r.name,
        (r.push * gFurmidge).toExponential(2),
        `${r.lastMove.toFixed(2)} cells`,
        `${Math.abs(r.travel.at(-1)?.[1] ?? NaN).toFixed(2)} cells`,
        r.width,
      ]),
    )
  }

![Distance moved against steps](hysteresis-pushed.svg)

## Not covered here

- Drying: a droplet that loses liquid on a pinned base flattens until it reaches θR, and then its
  edge recedes; seen while building the step (a droplet in a 80°–100° window kept its base while
  its angle fell to 80°), not measured here.
- Walls that meet, other temperatures, and gravity downwards as well as along the floor.
- How the onset depends on the window's width and the droplet's size.
`;

  await writeReport("hysteresis", md, {
    "hysteresis-angles": {
      title: "Angle against steps, from a droplet settled at 90°",
      xLabel: "steps",
      yLabel: "angle (degrees)",
      series: [held, low, high].map((r) => ({
        name: r.name,
        style: /** @type {"line"} */ ("line"),
        points: r.angles,
      })),
    },
    "hysteresis-pushed": {
      title: "Distance moved along the floor, pushed sideways",
      xLabel: "steps",
      yLabel: "distance moved (cells)",
      series: runs.filter((r) => r.push > 0).map((r) => ({
        name: r.name,
        style: /** @type {"line"} */ ("line"),
        points: r.travel,
      })),
    },
  });

  const failed = marks.filter((m) => !m.ok).map((m) => `${m.name}: ${m.found}`);
  if (failed.length > 0) throw new Error(`outside the proposed pass marks: ${failed.join("; ")}`);
});
