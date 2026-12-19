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
//   Buoyancy from the mean pushes the vapor the other way, and in this box, closed above and below
//   by the floor, it blows back past the droplet: a headwind. So the pushes are repeated with
//   buoyancy measured from Maxwell's vapor density, as the clinging-droplet suite's is (a slight
//   tailwind: the vapor here is denser than Maxwell's), and from the vapor's own density in this
//   box, which leaves the least wind (step 5f).
// - **Angles at the edges:** every run ends with the angles at the droplet's front and back, read
//   from its shape and as the wall pass measures them (edge_angles.js).
//
// Settings as the other two-phase suites: 0.86 Tc, viscosity 0.1, s_b = 0.8, s_3 = s_4 = 1.2,
// σ = SIGMA. No gravity downwards: it would flatten the cap.
//
// Pass marks are approved (engineer, 2026-12-18; step 5c; docs/testing.md): held, the droplet
// moves less than HELD_DRIFT cells and its angle less than HELD_ANGLE degrees; at the window's
// ends, the angle settles within END_MARK degrees of the end; pushed at PINNED_PUSH times
// Furmidge's force it moves less than HELD_DRIFT cells, and at SLIDING_PUSH times it moves more
// than SLID cells, over the last PUSH_WATCH steps.
//
// Takes about two and a half minutes: runs of up to 24,000 steps on a 128 × 96 × 48 grid, most of
// them pushes.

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
import { edgeAngles } from "./edge_angles.js";
import { shortfall } from "./approved.js";
import { failIfMoved, table, writeReport } from "./report.js";

/** Pass marks (step 5c; docs/testing.md, "Opt-in tests"). */
const HELD_DRIFT = 1;
const HELD_ANGLE = 1;
const END_MARK = 3;
const PINNED_PUSH = 0.5;
const SLIDING_PUSH = 2;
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
const PUSHES = [0.5, 1, 1.5, 1.7, 1.8, 2, 3];
/**
 * Pushes with buoyancy measured from Maxwell's vapor density, as the clinging-droplet suite pulls
 * (step 5f): only round where the droplet breaks free, to compare the floor with that suite's
 * wall. The vapor in this box is denser than Maxwell's, so it gets a slight tailwind.
 */
const MAXWELL_PUSHES = [1.1, 1.2, 1.3];
/**
 * Pushes with buoyancy measured from the density the vapor has in this box, far from the droplet:
 * the least wind (step 5f).
 */
const VAPOR_PUSHES = [1, 1.2, 1.3, 1.4, 1.5, 1.6];
/** Heights above the wall, in cells, between which a droplet's edge is fitted (edge_angles.js). */
const EDGE_FIT = { fitFrom: 3, fitTo: 12 };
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
 * The flow away from the droplet: the mean speed along x over the fluid cells of the plane across
 * x half a box from the droplet's middle, where there is only vapor; and the largest speed
 * anywhere, with where it is. A push applied as buoyancy from the mean density pushes the vapor
 * the other way, and in this box, closed above and below by the floor, it blows back past the
 * droplet (step 5f).
 * @param {Float32Array} flow @param {number} centre the droplet's middle along x
 * @returns {{ wind: number, fastest: number, fastestAt: { ahead: number, height: number } }}
 *   fastestAt: cells ahead of the droplet's middle along x, and above the wall
 */
function flowRound(flow, centre) {
  const { nx, ny, nz } = BOX;
  const far = (Math.round(centre) + nx / 2) % nx;
  let sum = 0, count = 0, fastest = 0, at = 0;
  for (let z = FLOOR; z < nz; z++) {
    for (let y = 0; y < ny; y++) {
      sum += flow[4 * (far + nx * (y + ny * z))];
      count++;
      for (let x = 0; x < nx; x++) {
        const n = x + nx * (y + ny * z);
        const speed = Math.hypot(flow[4 * n], flow[4 * n + 1], flow[4 * n + 2]);
        if (speed > fastest) fastest = speed, at = n;
      }
    }
  }
  let ahead = at % nx - centre;
  ahead -= nx * Math.round(ahead / nx);
  return {
    wind: sum / count,
    fastest,
    fastestAt: { ahead, height: Math.floor(at / (nx * ny)) - WALL },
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
 * @property {ReturnType<typeof flowRound>} round the vapor's flow far from the droplet, and the
 *   largest speed, at the end
 * @property {"mean" | "maxwell" | "vapor"} buoyancy the density buoyancy is measured from: the
 *   fluid's mean, Maxwell's vapor density, or the vapor's own in this box
 * @property {number} g the push as lattice gravity
 * @property {ReturnType<typeof edgeAngles>} edges the angles at the droplet's front (+x) and back
 */

/**
 * Run the settled droplet on with a floor angle and a push.
 * @param {GPUDevice} device @param {Float32Array} settled post-stream populations
 * @param {Uint8Array} solid
 * @param {{ name: string, angle: import("../../src/sim/collide_stream.js").ContactAngle,
 *   push: number, steps: number, judged: number, g: number, from: number,
 *   buoyancy?: "maxwell" | "vapor", reference?: number }} spec g: the push as lattice gravity;
 *   from: where the settled droplet's middle lies along x; buoyancy and reference: the density
 *   buoyancy is measured from, in place of the mean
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
    buoyancyReference: spec.reference,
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
    round: flowRound(flow, place(flow).x),
    buoyancy: spec.buoyancy ?? "mean",
    g: spec.g,
    edges: edgeAngles(flow, BOX, {
      mid: MID,
      floor: FLOOR,
      ...EDGE_FIT,
      centre: place(flow).x,
      y: BOX.ny / 2,
    }),
  };
}

Deno.test("hysteresis: a droplet inside its window holds its shape and place, settles at the nearer end outside it, and holds against half Furmidge's force but slides at twice it", async () => {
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
  // The vapor's own density in this box, far from the droplet: above Maxwell's, as the vapor round
  // a curved surface is.
  const far = (Math.round(from) + nx / 2) % nx;
  let vaporSum = 0;
  for (let z = FLOOR; z < nz; z++) {
    for (let y = 0; y < ny; y++) vaporSum += settledFlow[4 * (far + nx * (y + ny * z)) + 3];
  }
  const rhoVapor = vaporSum / (ny * (nz - FLOOR));
  /** The densities buoyancy is measured from, and the gravity that gives Furmidge's force. */
  const references = {
    maxwell: MAXWELL.rhoV,
    vapor: rhoVapor,
  };
  const gFurmidgeFrom = {
    maxwell: furmidge / excessMass(settledFlow, references.maxwell),
    vapor: furmidge / excessMass(settledFlow, references.vapor),
  };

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
  for (
    const [buoyancy, pushes] of /** @type {Array<["maxwell" | "vapor", number[]]>} */ ([
      ["maxwell", MAXWELL_PUSHES],
      ["vapor", VAPOR_PUSHES],
    ])
  ) {
    for (const push of pushes) {
      runs.push(
        await run(device, settled, solid, {
          name: `pushed ${push}× from ${
            buoyancy === "maxwell" ? "Maxwell's ρ_v" : "the vapor's density"
          }, 70°–110°`,
          angle: HELD,
          push,
          steps: PUSH_STEPS,
          judged: PUSH_WATCH,
          g: push * gFurmidgeFrom[buoyancy],
          from,
          buoyancy,
          reference: references[buoyancy],
        }),
      );
    }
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
      numbers: { "held: cells moved": { error: heldMove, mark: HELD_DRIFT } },
    },
    {
      name: "Held (70°–110°): change of angle from the settled 90° droplet",
      found: `${heldTurn.toFixed(2)}°`,
      mark: `below ${HELD_ANGLE}°`,
      ok: heldTurn < HELD_ANGLE,
      numbers: { "held: change of angle, degrees": { error: heldTurn, mark: HELD_ANGLE } },
    },
    {
      name: "Window 40°–80°: settled angle against 80°",
      found: `${angleOf(low).toFixed(2)}°`,
      mark: `within ${END_MARK}°`,
      ok: lowMiss <= END_MARK,
      numbers: { "window 40°–80°: degrees off 80°": { error: lowMiss, mark: END_MARK } },
    },
    {
      name: "Window 100°–140°: settled angle against 100°",
      found: `${angleOf(high).toFixed(2)}°`,
      mark: `within ${END_MARK}°`,
      ok: highMiss <= END_MARK,
      numbers: { "window 100°–140°: degrees off 100°": { error: highMiss, mark: END_MARK } },
    },
    {
      name: `Pushed at ${PINNED_PUSH}× Furmidge's force: distance moved over the last ${
        PUSH_WATCH.toLocaleString("en-US")
      } steps`,
      found: `${pinned.lastMove.toFixed(3)} cells`,
      mark: `below ${HELD_DRIFT} cell`,
      ok: pinned.lastMove < HELD_DRIFT,
      numbers: {
        "pushed, held: cells moved": { error: Math.abs(pinned.lastMove), mark: HELD_DRIFT },
      },
    },
    {
      name: `Pushed at ${SLIDING_PUSH}× Furmidge's force: distance moved over the last ${
        PUSH_WATCH.toLocaleString("en-US")
      } steps`,
      found: `${sliding.lastMove.toFixed(1)} cells`,
      mark: `above ${SLID} cells`,
      ok: sliding.lastMove > SLID,
      numbers: {
        "pushed, sliding: least distance over distance moved": shortfall(sliding.lastMove, SLID),
      },
    },
  ];
  /**
   * Between which pushes the droplet breaks free, as multiples of Furmidge's force.
   * @param {Run["buoyancy"]} buoyancy @returns {string}
   */
  const onsetOf = (buoyancy) => {
    const pushed = runs.filter((r) => r.push > 0 && r.angle === HELD && r.buoyancy === buoyancy);
    const pinnedAt = pushed.filter((r) => r.lastMove < HELD_DRIFT).map((r) => r.push);
    const slidingAt = pushed.filter((r) => r.lastMove > SLID).map((r) => r.push);
    return pinnedAt.length && slidingAt.length
      ? `between ${Math.max(...pinnedAt)} and ${Math.min(...slidingAt)} times`
      : "outside the pushes tried at";
  };
  const onset = onsetOf("mean");
  /** The hardest push the droplet held against, by what buoyancy is measured from. */
  const lastHeld = (/** @type {Run["buoyancy"]} */ buoyancy) =>
    runs.filter((r) =>
      r.push > 0 && r.angle === HELD && r.buoyancy === buoyancy && r.lastMove < HELD_DRIFT
    ).at(-1);
  const windFree = lastHeld("vapor"), headwind = lastHeld("mean");
  const cosOf = (/** @type {number | undefined} */ degrees) =>
    Math.cos((degrees ?? NaN) * Math.PI / 180);
  /** Furmidge's force from the shape's own angles at the hardest push held, over the window's. */
  const shapeRatio = (cosOf(windFree?.edges?.minus.shape) - cosOf(windFree?.edges?.plus.shape)) /
    (cosR - cosA);
  /** The most the wall's measured angle changes when its two differences are lined up. */
  const offsetCost = Math.max(
    ...runs.flatMap((r) =>
      r.edges ? [r.edges.plus, r.edges.minus].map((e) => Math.abs(e.wall - e.linedUp)) : []
    ),
  );
  /** How far the edge fit reads above the fitted sphere's angle on the droplets not pushed. */
  const fitGaps = [held, low, high].map((r) => (r.edges?.plus.shape ?? NaN) - angleOf(r));
  /** @param {number | undefined} degrees @returns {string} */
  const deg = (degrees) => degrees === undefined ? "–" : `${degrees.toFixed(1)}°`;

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

The pass marks are approved (step 5c; engineer, 2026-12-18); they are
listed in \`docs/testing.md\`, "Opt-in tests".

${
    table(
      ["", "Found", "Pass mark (approved)", "Result"],
      marks.map((m) => [m.name, m.found, m.mark, m.ok ? "pass" : "**fail**"]),
    )
  }

**A finding for the reviewing engineer: the droplet holds somewhat harder than real drops, and
most of what step 5c found was this test's own headwind.** Furmidge's relation, F = k σ w (cos θR
− cos θA), leaves the factor k to the droplet's shape; reviewed by De Coninck et al. 2017 (arXiv
1707.06061, Eq. 2, which writes it k/2 and gives π/2 to 2), it lies between π/4 ≈ 0.79 and 1 in
this form. What it takes to move the droplet here, in multiples of that force with k = 1, depends
on what the push's buoyancy is measured from (step 5f; "Pushed" below):

- from the fluid's mean density, as step 5c pushed it: ${onset}. The vapor is pushed the other
  way and blows back past the droplet at ${
    Math.abs(headwind?.round.wind ?? NaN).toExponential(1)
  } (its mean speed half a box away, at the hardest push held);
- from Maxwell's vapor density: ${onsetOf("maxwell")}, as on a vertical wall
  ([clinging-droplet report](clinging-droplet.md)), so the wall's direction makes no difference;
- from the vapor's own density in this box, which leaves the least wind (a slight tailwind): ${
    onsetOf("vapor")
  }.

At the hardest push it held against without the wind, the droplet's shape meets the floor at ${
    deg(windFree?.edges?.plus.shape)
  } in front and ${deg(windFree?.edges?.minus.shape)} behind, where the window is ${HELD.advancing}°
and ${HELD.receding}°: the wall pass reads the front ${
    ((windFree?.edges?.plus.shape ?? NaN) - (windFree?.edges?.plus.wall ?? NaN)).toFixed(1)
  }° lower than the shape is. Furmidge's force from the shape's own angles is ${
    shapeRatio.toFixed(2)
  } times the window's, which accounts for part of what is left. The wall pass takes the density's
change out from the wall half a cell further out than its gradient along it; lining the two up
changes the angle it measures by ${offsetCost.toFixed(1)}° at most over every run here, so that
offset is not the cause ("Angles at the droplet's edges" below).

The pass marks above check only that the droplet holds well below the force and slides well above
it. Without a window, at a fixed 90°, the push of ${PUSHES[0]}× moved the droplet ${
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

A sideways gravity g along x, applied as buoyancy, (ρ − ρ_ref) g. Furmidge's force with k = 1 is
σ w (cos θR − cos θA) = ${SURFACE_TENSION} × ${width} × ${(cosR - cosA).toFixed(4)} = ${
    furmidge.toFixed(3)
  }, with σ = ${SURFACE_TENSION} the surface tension of a flat surface (step 3b) and w the settled
base's width across the push. The push on the droplet is g Σ(ρ − ρ_ref) over its cells, so the g
that gives Furmidge's force depends on ρ_ref, and so does what the vapor feels:

${
    table(
      ["Buoyancy measured from", "ρ_ref", "g for Furmidge's force", "The vapor"],
      [
        [
          "the fluid's mean density",
          rhoMean.toFixed(4),
          gFurmidge.toExponential(3),
          "pushed against the droplet: a headwind",
        ],
        [
          "Maxwell's vapor density",
          references.maxwell.toFixed(4),
          gFurmidgeFrom.maxwell.toExponential(3),
          "denser than ρ_ref here, so pushed with the droplet: a slight tailwind",
        ],
        [
          "the vapor's own density, read half a box from the settled droplet",
          references.vapor.toFixed(4),
          gFurmidgeFrom.vapor.toExponential(3),
          "the least wind: a slight tailwind is left",
        ],
      ],
    )
  }

The box wraps round along x and is closed above and below by the floor, so vapor that is pushed
has nowhere to go but past the droplet. Each push runs ${PUSH_STEPS.toLocaleString("en-US")}
steps; the droplet leans in the first few thousand, so only the last ${
    PUSH_WATCH.toLocaleString("en-US")
  } are judged.

${
    table(
      ["Floor and push", "g", "Moved, last stretch", "Moved, all", "Base width (y) at the end"],
      runs.filter((r) => r.push > 0).map((r) => [
        r.name,
        r.g.toExponential(2),
        `${r.lastMove.toFixed(2)} cells`,
        `${Math.abs(r.travel.at(-1)?.[1] ?? NaN).toFixed(2)} cells`,
        r.width,
      ]),
    )
  }

![Distance moved against steps](hysteresis-pushed.svg)

## Angles at the droplet's edges

At the end of each run, in the plane through the droplet's middle along the push
(\`tests/validation/edge_angles.js\`). **Shape:** a parabola through the edge's place in each
layer from ${EDGE_FIT.fitFrom} to ${EDGE_FIT.fitTo} cells above the wall, followed down to the
wall; on the three droplets that are not pushed it reads ${Math.min(...fitGaps).toFixed(1)}° to ${
    Math.max(...fitGaps).toFixed(1)
  }° above the fitted sphere's angle.
**Wall:** what the wall pass measures at the contact line, −(the density's change from the first
fluid layer to the second) / (its gradient along the wall on the first). **Lined up:** the same
with the gradient taken as the mean of the two layers', so that both are centred between them.
The front is the edge the push points to. A droplet that slid is read while moving.

${
    table(
      ["Run", "Front: shape", "wall", "lined up", "Back: shape", "wall", "lined up"],
      runs.map((r) => [
        r.name,
        deg(r.edges?.plus.shape),
        deg(r.edges?.plus.wall),
        deg(r.edges?.plus.linedUp),
        deg(r.edges?.minus.shape),
        deg(r.edges?.minus.wall),
        deg(r.edges?.minus.linedUp),
      ]),
    )
  }

Pushed, the back edge reaches the window's lower end first and gives way a few cells; the droplet
breaks free once the wall measures the front at ${HELD.advancing}°.

## The vapor's flow

At the end of each pushed run. **Wind:** the mean speed along the push over the plane half a box
from the droplet's middle, where there is only vapor; negative is against the push. **Fastest:**
the largest speed anywhere, and where: cells ahead of the droplet's middle and above the wall
(the settled droplet's radius is ${(width / 2).toFixed(1)}).

${
    table(
      ["Run", "Wind", "Fastest", "Ahead", "Above the wall"],
      runs.filter((r) => r.push > 0).map((r) => [
        r.name,
        r.round.wind.toExponential(2),
        r.round.fastest.toExponential(2),
        r.round.fastestAt.ahead.toFixed(0),
        r.round.fastestAt.height.toFixed(1),
      ]),
    )
  }

In the three runs that are not pushed, the fastest speed is ${
    Math.max(...runs.filter((r) => r.push === 0).map((r) => r.round.fastest)).toExponential(1)
  }, in the first layer of fluid.

## Not covered here

- Drying: a droplet that loses liquid on a pinned base flattens until it reaches θR, and then its
  edge recedes; seen while building the step (a droplet in a 80°–100° window kept its base while
  its angle fell to 80°), not measured here.
- Walls that meet, other temperatures, and gravity downwards as well as along the floor.
- How the onset depends on the window's width and the droplet's size.
- What is left once the wind is gone: the droplet still holds harder than Furmidge's force from
  its shape's own angles. Not looked into.
`;

  // What the guard compares with the last approved run (approved.js).
  const numbers = Object.assign({}, ...marks.map((m) => m.numbers));
  const moved = await writeReport("hysteresis", md, {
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
  }, numbers);

  const failed = marks.filter((m) => !m.ok).map((m) => `${m.name}: ${m.found}`);
  if (failed.length > 0) throw new Error(`outside the pass marks: ${failed.join("; ")}`);
  failIfMoved(moved);
});
