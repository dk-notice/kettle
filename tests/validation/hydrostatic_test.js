// A still liquid pool under its vapor, between a floor and a ceiling, with gravity, on the GPU
// with the simulation's own kernel (Esoteric Pull, the cascaded collision, the Peng-Robinson
// pseudopotential force with its consistency term, bounce-back walls): the pressure gradient in
// each phase against what the gravity force asks for (docs/plan.md, step 5a). Writes
// docs/validation/hydrostatic.md for the engineer reviewing the physics.
//
// Gravity is buoyancy, F = −(ρ − ρ̄)g along −z, with ρ̄ the mean density of the fluid (the form
// the boiling papers use: Li et al. 2015, Fei et al. 2020). In a still fluid the pressure then
// obeys dp/dz = −(ρ − ρ̄)g: it falls with height in the liquid, which is denser than the mean, and
// rises in the vapor, which is lighter. Away from the interface the fluid's pressure is the
// equation of state's, p_EOS(ρ), so the density profile gives the pressure.
//
// Settings are Fei et al. 2020's, as the other two-phase suites use them: 0.86 Tc, viscosity 0.1,
// s_b = 0.8, s_3 = s_4 = 1.2, σ = SIGMA. Gravity 3×10⁻⁵ is in the range the plan chose
// (2–4×10⁻⁵, state.md); 1×10⁻⁵ and 6×10⁻⁵ are reported beside it. At 6×10⁻⁵ the run is
// expected to fail, and the report says how: the vapor, lighter than the mean, is pushed up and
// compressed against the ceiling until it condenses there.
//
// Pass mark is approved (engineer, 2026-12-18; step 5a; docs/testing.md): the fitted dp/dz within
// 1% of −(ρ − ρ̄)g in both phases, at g = 3×10⁻⁵.
//
// Takes a few seconds: three runs of 100,000 steps on a 4 × 4 × 160 grid.

import { omegaFor } from "../../src/physics/cascaded.js";
import { Q } from "../../src/physics/d3q19.js";
import { coexistence } from "../../src/physics/maxwell.js";
import { criticalPoint, PAPERS_FLUID, pressure } from "../../src/physics/peng_robinson.js";
import { SIGMA } from "../../src/physics/pseudopotential.js";
import { cascadedEquilibrium } from "../../src/reference/collide_stream.js";
import { createCollideStream } from "../../src/sim/collide_stream.js";
import { readFloats } from "../../src/sim/readback.js";
import { failIfMoved, table, writeReport } from "./report.js";

/** Pass mark (docs/plan.md, step 5a). */
const PASS_MARK = 0.01;
const G_MARKED = 3e-5;
const G_SWEEP = [1e-5, G_MARKED, 6e-5];

const NU = 0.1;
const RATES = { bulk: 0.8, third: 1.2, fourth: 1.2 };
const T = 0.86 * criticalPoint(PAPERS_FLUID).Tc;
// The column varies along z only; 4 cells across is enough for the force's neighbours to wrap.
// Floor at z = 0 and ceiling at z = NZ - 1 are solid.
const NX = 4, NY = 4, NZ = 160;
const ACROSS = NX * NY;
/** The liquid fills the bottom of the column up to this height at the start. */
const FILL = 64;
const START_WIDTH = 5;
const STEPS = 100000;
/** The last stretch, over which the fitted gradients must have stopped changing. */
const SETTLE_STEPS = 20000;
/** At rest: the fitted gradients change by less than this over the last stretch, and no speed
 * is above SETTLED_SPEED. */
const SETTLED = 1e-3;
const SETTLED_SPEED = 1e-4;
/** Cells left out of each fit next to a wall and next to the interface. */
const WALL_GAP = 6, INTERFACE_GAP = 12;

/**
 * @typedef {object} Phase
 * @property {number} measured fitted dp/dz
 * @property {number} expected −(mean ρ over the fit − ρ̄) g
 * @property {number} error measured / expected − 1
 * @property {number} meanRho @property {[number, number]} range z of the fit, first and last
 */

/**
 * @typedef {object} Column
 * @property {number} g @property {number} rhoMean
 * @property {Phase} liquid @property {Phase} vapor
 * @property {number} surface z of the interface (mid-density)
 * @property {number} change largest relative change of either fitted gradient over the last
 *   stretch
 * @property {number} maxSpeed largest |u| at the end
 * @property {number[]} rho density against z, at the end (solid cells 0)
 */

/** A run whose fluid broke down (no interface left, or values no longer finite): physics, reported,
 * as against an error in the code or the GPU, which fails the suite. */
class Breakdown extends Error {}

/**
 * Density along z, averaged across the column.
 * @param {Float32Array} f post-stream populations
 * @returns {number[]}
 */
function profileOf(f) {
  const cells = ACROSS * NZ;
  const rho = new Array(NZ).fill(0);
  for (let i = 0; i < Q; i++) {
    for (let n = 0; n < cells; n++) rho[Math.floor(n / ACROSS)] += f[i * cells + n] / ACROSS;
  }
  return rho;
}

/**
 * Least-squares slope of y against x.
 * @param {number[]} x @param {number[]} y @returns {number}
 */
function slope(x, y) {
  const n = x.length;
  const mx = x.reduce((a, b) => a + b) / n, my = y.reduce((a, b) => a + b) / n;
  let sxy = 0, sxx = 0;
  for (let i = 0; i < n; i++) {
    sxy += (x[i] - mx) * (y[i] - my);
    sxx += (x[i] - mx) ** 2;
  }
  return sxy / sxx;
}

/**
 * The fitted pressure gradient in each phase, and what gravity asks for.
 * @param {number[]} rho @param {number} g @param {number} rhoMean
 * @returns {{ liquid: Phase, vapor: Phase, surface: number }}
 */
function gradients(rho, g, rhoMean) {
  if (!rho.every(Number.isFinite)) throw new Breakdown("the density stopped being finite");
  const mid = 0.5 * (rho[1] + rho[NZ - 2]);
  let surface = -1;
  for (let z = 1; z < NZ - 2; z++) {
    if (rho[z] >= mid && rho[z + 1] < mid) surface = z + (rho[z] - mid) / (rho[z] - rho[z + 1]);
  }
  if (surface < 0) throw new Breakdown("no interface left: the pool did not stay two-phase");
  /** @param {number} from @param {number} to @returns {Phase} */
  const fit = (from, to) => {
    const zs = Array.from({ length: to - from + 1 }, (_, k) => from + k);
    const measured = slope(zs, zs.map((z) => pressure(rho[z], T, PAPERS_FLUID)));
    const meanRho = zs.reduce((s, z) => s + rho[z], 0) / zs.length;
    const expected = -(meanRho - rhoMean) * g;
    return { measured, expected, error: measured / expected - 1, meanRho, range: [from, to] };
  };
  return {
    liquid: fit(1 + WALL_GAP, Math.floor(surface) - INTERFACE_GAP),
    vapor: fit(Math.ceil(surface) + INTERFACE_GAP, NZ - 2 - WALL_GAP),
    surface,
  };
}

/**
 * Run one column to rest and measure it.
 * @param {GPUDevice} device @param {number} g
 * @returns {Promise<Column>}
 */
async function column(device, g) {
  const maxwell = coexistence(T, PAPERS_FLUID);
  const cells = ACROSS * NZ;
  const solid = new Uint8Array(cells);
  const start = new Float32Array(cells * Q);
  for (let z = 0; z < NZ; z++) {
    for (let k = 0; k < ACROSS; k++) solid[z * ACROSS + k] = z === 0 || z === NZ - 1 ? 1 : 0;
    if (z === 0 || z === NZ - 1) continue;
    // Liquid below FILL + 0.5, vapor above, at Maxwell's densities, joined by a tanh profile.
    const rho = 0.5 * (maxwell.rhoL + maxwell.rhoV) -
      0.5 * (maxwell.rhoL - maxwell.rhoV) * Math.tanh(2 * (z - FILL - 0.5) / START_WIDTH);
    const eq = cascadedEquilibrium(rho, 0, 0, 0);
    for (let k = 0; k < ACROSS; k++) {
      for (let i = 0; i < Q; i++) start[i * cells + z * ACROSS + k] = eq[i];
    }
  }
  const lattice = await createCollideStream(device, { nx: NX, ny: NY, nz: NZ }, "esoteric-pull", {
    omega: omegaFor(NU),
    rates: RATES,
    phase: { fluid: PAPERS_FLUID, temperature: T, sigma: SIGMA },
    gravity: g,
    solid,
  });
  lattice.upload(start);
  try {
    return await settle(device, lattice, g);
  } finally {
    lattice.destroy();
  }
}

/**
 * Run an uploaded column to rest and measure it.
 * @param {GPUDevice} device
 * @param {import("../../src/sim/collide_stream.js").CollideStream} lattice
 * @param {number} g
 * @returns {Promise<Column>}
 */
async function settle(device, lattice, g) {
  const cells = lattice.cells;
  const rhoMean = lattice.rhoMean;
  /** @param {number} count */
  const advance = (count) => {
    for (let done = 0; done < count; done += 1000) {
      const encoder = device.createCommandEncoder();
      const pass = encoder.beginComputePass();
      lattice.encode(pass, Math.min(1000, count - done));
      pass.end();
      device.queue.submit([encoder.finish()]);
    }
  };
  advance(STEPS - SETTLE_STEPS);
  const before = gradients(profileOf(await lattice.read()), g, rhoMean);
  advance(SETTLE_STEPS);
  const rho = profileOf(await lattice.read());
  const after = gradients(rho, g, rhoMean);
  if (!lattice.flow) throw new Error("no flow field with gravity on");
  const flow = await readFloats(device, lattice.flow);
  let maxSpeed = 0;
  for (let n = 0; n < cells; n++) {
    maxSpeed = Math.max(maxSpeed, Math.hypot(flow[4 * n], flow[4 * n + 1], flow[4 * n + 2]));
  }
  const change = Math.max(
    Math.abs(after.liquid.measured / before.liquid.measured - 1),
    Math.abs(after.vapor.measured / before.vapor.measured - 1),
  );
  return { g, rhoMean, ...after, change, maxSpeed, rho };
}

Deno.test("hydrostatic pool: the pressure gradient in the liquid and in the vapor is what buoyancy asks for", async () => {
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error("no WebGPU adapter");
  const device = await adapter.requestDevice();
  /** @type {Column[]} */
  const runs = [];
  /** Gravities whose runs didn't come to rest, with what went wrong. */
  const failed = [];
  for (const g of G_SWEEP) {
    try {
      runs.push(await column(device, g));
    } catch (e) {
      // Only the marked gravity must hold; a breakdown at the others is reported. Anything else
      // is a fault, not physics, and fails the suite.
      if (g === G_MARKED || !(e instanceof Breakdown)) throw e;
      failed.push({ g, reason: e.message });
    }
  }
  device.destroy();

  const marked = runs.find((r) => r.g === G_MARKED);
  if (!marked) throw new Error("the marked gravity was not run");
  const pass = (/** @type {Phase} */ p) => Math.abs(p.error) < PASS_MARK;
  const atRest = marked.change < SETTLED && marked.maxSpeed < SETTLED_SPEED;
  const verdict = (/** @type {Phase} */ p) => (pass(p) ? "pass" : "**fail**");
  const pct = (/** @type {number} */ v) => `${v >= 0 ? "+" : ""}${(100 * v).toFixed(3)}%`;
  const sci = (/** @type {number} */ v) => v.toExponential(4);
  const gLabel = (/** @type {number} */ g) => g.toExponential(0);

  const md = `# Hydrostatic pool

Step 5a's validation of gravity: a still liquid pool under its own vapor, between a solid floor
and ceiling, with gravity as buoyancy, F = −(ρ − ρ̄)g along −z (ρ̄ the mean density of the
fluid, as in Li et al. 2015 and Fei et al. 2020). In a fluid at rest the pressure must then
obey dp/dz = −(ρ − ρ̄)g: falling with height in the liquid, rising in the vapor. Written by
\`tests/validation/hydrostatic_test.js\` (\`scripts/test.sh validation\`); all values in lattice
units.

## Summary

The pass mark is approved (step 5a; engineer, 2026-12-18); it is listed
in \`docs/testing.md\`, "Opt-in tests".

${
    table(
      ["Test", "g", "Measured dp/dz", "Expected", "Difference", "Pass mark (approved)", "Result"],
      [
        [
          "Liquid",
          gLabel(G_MARKED),
          sci(marked.liquid.measured),
          sci(marked.liquid.expected),
          pct(marked.liquid.error),
          "within 1%",
          verdict(marked.liquid),
        ],
        [
          "Vapor",
          gLabel(G_MARKED),
          sci(marked.vapor.measured),
          sci(marked.vapor.expected),
          pct(marked.vapor.error),
          "within 1%",
          verdict(marked.vapor),
        ],
      ],
    )
  }

## The column

A ${NX} × ${NY} × ${NZ} grid, wrapping round along x and y, with solid cells at z = 0 and
z = ${NZ - 1} (halfway bounce-back; at a two-phase wall they act at 90°). The papers' fluid at
0.86 Tc, viscosity ${NU}, s_b = 0.8, s_3 = s_4 = 1.2, σ = ${SIGMA}. Started at rest with liquid up
to z = ${FILL + 0.5} at the Maxwell construction's densities, joined to the vapor by a tanh
profile ${START_WIDTH} cells wide, and run ${STEPS.toLocaleString("en-US")} steps.

The pressure is the equation of state's, p_EOS(ρ), from the density averaged across the column.
That is the fluid's pressure where the density is uniform, so it is read only in the bulk of each
phase: ${WALL_GAP} cells are left out next to each wall and ${INTERFACE_GAP} next to the
interface. A straight line fitted to p against z gives dp/dz; the expected value uses the mean
density over the same cells.

![Pressure against height at g = 3×10⁻⁵](hydrostatic-pressure.svg)

## Three gravities

${
    table(
      [
        "g",
        "ρ̄",
        "Liquid dp/dz",
        "Difference",
        "Vapor dp/dz",
        "Difference",
        "Surface z",
        "Gradient change, last ${SETTLE_STEPS}",
        "Largest |u|",
      ].map((h) => h.replace("${SETTLE_STEPS}", SETTLE_STEPS.toLocaleString("en-US"))),
      runs.map((r) => [
        gLabel(r.g),
        r.rhoMean.toFixed(4),
        sci(r.liquid.measured),
        pct(r.liquid.error),
        sci(r.vapor.measured),
        pct(r.vapor.error),
        r.surface.toFixed(2),
        r.change.toExponential(1),
        r.maxSpeed.toExponential(1),
      ]),
    )
  }

"Gradient change" is the largest relative change of either fitted gradient over the run's last
${SETTLE_STEPS.toLocaleString("en-US")} steps: a check that the column had come to rest. The
marked run must be at rest for its result to count: gradient change below ${SETTLED} and no speed
above ${SETTLED_SPEED} (${atRest ? "it was" : "**it was not**"}).

${
    failed.map((f) =>
      `At g = ${
        gLabel(f.g)
      } the run failed (${f.reason}). The vapor is lighter than the mean density, so
buoyancy pushes it up, and its pressure rises with height, by (ρ̄ − ρ_v)g per cell. Over a tall
vapor column that compresses the vapor under the ceiling past the density where it must condense,
and the run breaks down. The papers' columns are open at the top (constant pressure there), so
they don't meet this; a sealed column does.\n\n`
    ).join("")
  }![Density against height](hydrostatic-density.svg)

The density chart shows the same effect, milder, at the gravities that hold: the vapor is denser
under the ceiling than next to the liquid.

## Not covered here

- The size of gravity the kettle will use, and whether the hydrostatic pressure at the bottom of
  a deep pool stays below the vapor pressure (the reason for g near 2–4×10⁻⁵): step 8, with the
  column's height.
- Walls at angles other than 90°: the [contact angle](contact-angle.md) page.
`;

  // Dots in the bulk of each phase; the expected gradient as a line through each fit's mean.
  /** @param {Phase} p @returns {Array<[number, number]>} */
  const bulk = (p) => {
    /** @type {Array<[number, number]>} */
    const pts = [];
    for (let z = p.range[0]; z <= p.range[1]; z++) {
      pts.push([z, pressure(marked.rho[z], T, PAPERS_FLUID)]);
    }
    return pts;
  };
  /** @param {Phase} p @param {Array<[number, number]>} pts @returns {Array<[number, number]>} */
  const expectedLine = (p, pts) => {
    const zMean = pts.reduce((s, q) => s + q[0], 0) / pts.length;
    const pMean = pts.reduce((s, q) => s + q[1], 0) / pts.length;
    return [p.range[0], p.range[1]].map((z) => [z, pMean + p.expected * (z - zMean)]);
  };
  const liquidPts = bulk(marked.liquid), vaporPts = bulk(marked.vapor);
  /** @type {import("./approved.js").Numbers} what the guard compares with the last approved run */
  const numbers = {
    "liquid: dp/dz from expected": { error: Math.abs(marked.liquid.error), mark: PASS_MARK },
    "vapor: dp/dz from expected": { error: Math.abs(marked.vapor.error), mark: PASS_MARK },
    "at rest: last change of the gradient": {
      error: Math.abs(marked.change),
      mark: SETTLED,
      settling: true,
    },
    "at rest: largest speed": { error: marked.maxSpeed, mark: SETTLED_SPEED, settling: true },
  };
  const moved = await writeReport("hydrostatic", md, {
    "hydrostatic-density": {
      title: "Hydrostatic pool: density against height",
      xLabel: "z (cells; floor at 0, ceiling at 159)",
      yLabel: "ρ (log scale)",
      logY: true,
      series: runs.map((r) => ({
        name: `g = ${gLabel(r.g)}`,
        style: "line",
        points: r.rho.slice(1, NZ - 1).map((v, k) => /** @type {[number, number]} */ ([k + 1, v])),
      })),
    },
    "hydrostatic-pressure": {
      title: "Hydrostatic pool at g = 3×10⁻⁵: pressure against height",
      xLabel: "z (cells; floor at 0, ceiling at 159)",
      yLabel: "p_EOS(ρ)",
      series: [
        { name: "simulation, liquid bulk", style: "dots", points: liquidPts },
        { name: "simulation, vapor bulk", style: "dots", points: vaporPts },
        {
          name: "dp/dz = −(ρ − ρ̄)g",
          style: "line",
          points: expectedLine(marked.liquid, liquidPts),
        },
        {
          name: "dp/dz = −(ρ − ρ̄)g, vapor",
          style: "line",
          points: expectedLine(marked.vapor, vaporPts),
        },
      ],
    },
  }, numbers);

  for (
    const [name, p] of /** @type {const} */ ([["liquid", marked.liquid], [
      "vapor",
      marked.vapor,
    ]])
  ) {
    if (!pass(p)) {
      throw new Error(
        `hydrostatic ${name} at g = ${G_MARKED}: dp/dz ${p.measured}, expected ${p.expected} ` +
          `(${pct(p.error)}); expected within 1%`,
      );
    }
  }
  if (!atRest) {
    throw new Error(
      `hydrostatic at g = ${G_MARKED}: not at rest (gradient change ${marked.change}, ` +
        `largest speed ${marked.maxSpeed}); expected below ${SETTLED} and ${SETTLED_SPEED}`,
    );
  }
  failIfMoved(moved);
});
