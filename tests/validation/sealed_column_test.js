// A sealed column under gravity, on the GPU with the simulation's own kernel (Esoteric Pull, the
// cascaded collision, the Peng-Robinson pseudopotential force with its consistency term,
// bounce-back walls): a still liquid pool under its vapor between a floor and a ceiling, with
// buoyancy measured from two densities (docs/plan.md, step 5e). Writes
// docs/validation/sealed-column.md for the engineer reviewing the physics.
//
// Gravity is applied as buoyancy, F = −(ρ − ρ_ref)g along −z. The boiling papers take ρ_ref as
// the fluid's mean density ρ̄ (Li et al. 2015, Fei et al. 2020); their columns are open at the
// top. Vapor is lighter than the mean, so that force pushes it up, and in a sealed column it is
// pressed against the ceiling: its pressure rises with height by (ρ̄ − ρ_v)g a cell (step 5a,
// docs/validation/hydrostatic.md). With ρ_ref the vapor's own density, ρ_v from the Maxwell
// construction, the vapor feels no force and the liquid its weight less the vapor's it displaces,
// (ρ_l − ρ_v)g: buoyancy as Archimedes has it.
//
// The column is the hydrostatic suite's, so the two reports compare: the same grid, fill,
// settings (0.86 Tc, viscosity 0.1, s_b = 0.8, s_3 = s_4 = 1.2, σ = SIGMA) and gravities.
//
// Pass marks are approved (engineer, 2026-12-18; step 5e; docs/testing.md), on the run with the
// vapor's density as reference at g = 3×10⁻⁵: the vapor under the ceiling is within VAPOR_MARK of
// the vapor next to the liquid, and the liquid's fitted dp/dz is within GRADIENT_MARK of −(ρ −
// ρ_v)g.
//
// Takes a few seconds: six runs of 100,000 steps on a 4 × 4 × 160 grid.

import { omegaFor } from "../../src/physics/cascaded.js";
import { Q } from "../../src/physics/d3q19.js";
import { coexistence } from "../../src/physics/maxwell.js";
import { criticalPoint, PAPERS_FLUID, pressure } from "../../src/physics/peng_robinson.js";
import { SIGMA } from "../../src/physics/pseudopotential.js";
import { cascadedEquilibrium } from "../../src/reference/collide_stream.js";
import { createCollideStream } from "../../src/sim/collide_stream.js";
import { readFloats } from "../../src/sim/readback.js";
import { failIfMoved, table, writeReport } from "./report.js";

/** Pass marks (docs/plan.md, step 5e). */
const VAPOR_MARK = 0.01;
const GRADIENT_MARK = 0.01;
const G_MARKED = 3e-5;
const G_SWEEP = [1e-5, G_MARKED, 6e-5];

const NU = 0.1;
const RATES = { bulk: 0.8, third: 1.2, fourth: 1.2 };
const T = 0.86 * criticalPoint(PAPERS_FLUID).Tc;
const MAXWELL = coexistence(T, PAPERS_FLUID);
/** A thin column: the pool is flat, so nothing varies across it. */
const NX = 4, NY = 4, NZ = 160;
const ACROSS = NX * NY;
/** The liquid fills the column up to this z at the start. */
const FILL = 64;
const START_WIDTH = 5;
const STEPS = 100000;
/** Cells left out of a bulk reading next to a wall and next to the interface. */
const WALL_GAP = 6, INTERFACE_GAP = 12;

/**
 * @typedef {object} Run
 * @property {string} rule which density buoyancy is measured from, in words
 * @property {number} g @property {number} reference ρ_ref
 * @property {string | null} broke what went wrong, if the fluid broke down
 * @property {number} surface z of the interface (mid-density)
 * @property {number} vaporLow the vapor's density INTERFACE_GAP cells above the interface
 * @property {number} vaporHigh the vapor's density WALL_GAP cells under the ceiling
 * @property {number} liquidGradient fitted dp/dz in the liquid's bulk
 * @property {number} liquidExpected −(mean ρ over the fit − ρ_ref) g
 * @property {number} maxSpeed largest |u| at the end
 * @property {number[]} rho density against z, at the end (solid cells 0)
 */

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
 * Run one column and measure it.
 * @param {GPUDevice} device @param {number} g
 * @param {number | undefined} buoyancyReference undefined: the fluid's mean density
 * @returns {Promise<Run>}
 */
async function column(device, g, buoyancyReference) {
  const cells = ACROSS * NZ;
  const solid = new Uint8Array(cells);
  const start = new Float32Array(cells * Q);
  for (let z = 0; z < NZ; z++) {
    for (let k = 0; k < ACROSS; k++) solid[z * ACROSS + k] = z === 0 || z === NZ - 1 ? 1 : 0;
    if (z === 0 || z === NZ - 1) continue;
    // Liquid below FILL + 0.5, vapor above, at Maxwell's densities, joined by a tanh profile.
    const rho = 0.5 * (MAXWELL.rhoL + MAXWELL.rhoV) -
      0.5 * (MAXWELL.rhoL - MAXWELL.rhoV) * Math.tanh(2 * (z - FILL - 0.5) / START_WIDTH);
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
    buoyancyReference,
    solid,
  });
  lattice.upload(start);
  const reference = lattice.rhoMean;
  for (let done = 0; done < STEPS; done += 1000) {
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    lattice.encode(pass, 1000);
    pass.end();
    device.queue.submit([encoder.finish()]);
  }
  const f = await lattice.read();
  if (!lattice.flow) throw new Error("no flow field with gravity on");
  const flow = await readFloats(device, lattice.flow);
  lattice.destroy();

  const rho = new Array(NZ).fill(0);
  for (let i = 0; i < Q; i++) {
    for (let n = 0; n < cells; n++) rho[Math.floor(n / ACROSS)] += f[i * cells + n] / ACROSS;
  }
  let maxSpeed = 0;
  for (let n = 0; n < cells; n++) {
    maxSpeed = Math.max(maxSpeed, Math.hypot(flow[4 * n], flow[4 * n + 1], flow[4 * n + 2]));
  }
  /** @type {Run} */
  const run = {
    rule: buoyancyReference === undefined ? "the mean, ρ̄" : "the vapor, ρ_v",
    g,
    reference,
    broke: null,
    surface: NaN,
    vaporLow: NaN,
    vaporHigh: NaN,
    liquidGradient: NaN,
    liquidExpected: NaN,
    maxSpeed,
    rho,
  };
  // A breakdown is physics, and reported; the marked run must not have one.
  if (!rho.every(Number.isFinite)) return { ...run, broke: "the density stopped being finite" };
  const mid = 0.5 * (MAXWELL.rhoL + MAXWELL.rhoV);
  let surface = -1, crossings = 0;
  for (let z = 1; z < NZ - 2; z++) {
    if ((rho[z] - mid) * (rho[z + 1] - mid) < 0) {
      crossings++;
      if (surface < 0) surface = z + (rho[z] - mid) / (rho[z] - rho[z + 1]);
    }
  }
  if (crossings !== 1 || rho[1] < mid) {
    return {
      ...run,
      broke: crossings === 0
        ? "no interface left"
        : `${crossings} interfaces: liquid formed away from the pool`,
    };
  }
  const from = 1 + WALL_GAP, to = Math.floor(surface) - INTERFACE_GAP;
  const zs = Array.from({ length: to - from + 1 }, (_, k) => from + k);
  const meanRho = zs.reduce((s, z) => s + rho[z], 0) / zs.length;
  return {
    ...run,
    surface,
    vaporLow: rho[Math.ceil(surface) + INTERFACE_GAP],
    vaporHigh: rho[NZ - 2 - WALL_GAP],
    liquidGradient: slope(zs, zs.map((z) => pressure(rho[z], T, PAPERS_FLUID))),
    liquidExpected: -(meanRho - reference) * g,
  };
}

Deno.test("sealed column: with buoyancy measured from the vapor's density, the vapor is as dense under the ceiling as next to the liquid, and the liquid's pressure gradient is its buoyant weight", async () => {
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error("no WebGPU adapter");
  const device = await adapter.requestDevice();
  /** @type {Run[]} */
  const runs = [];
  for (const reference of [undefined, MAXWELL.rhoV]) {
    for (const g of G_SWEEP) runs.push(await column(device, g, reference));
  }
  device.destroy();

  const marked = runs.find((r) => r.g === G_MARKED && r.rule.includes("vapor"));
  if (!marked) throw new Error("the marked run is missing");
  const excess = (/** @type {Run} */ r) => r.vaporHigh / r.vaporLow - 1;
  const gradientError = (/** @type {Run} */ r) => r.liquidGradient / r.liquidExpected - 1;
  const pct = (/** @type {number} */ v) => `${v >= 0 ? "+" : ""}${(100 * v).toFixed(2)}%`;
  const gLabel = (/** @type {number} */ g) => g.toExponential(0);
  const vaporPass = !marked.broke && Math.abs(excess(marked)) < VAPOR_MARK;
  const gradientPass = !marked.broke && Math.abs(gradientError(marked)) < GRADIENT_MARK;
  const verdict = (/** @type {boolean} */ ok) => (ok ? "pass" : "**fail**");

  const md = `# Sealed column

Step 5e's check that a sealed column survives gravity: a still liquid pool under its own vapor,
between a solid floor and ceiling, with gravity as buoyancy, F = −(ρ − ρ_ref)g along −z, and two
choices of ρ_ref. The boiling papers (Li et al. 2015, Fei et al. 2020) take the fluid's mean
density ρ̄; their columns are open at the top. Vapor is lighter than the mean, so in a sealed
column that force presses it against the ceiling ([hydrostatic pool](hydrostatic.md)). With
ρ_ref the vapor's density from the Maxwell construction, ρ_v = ${MAXWELL.rhoV.toFixed(4)}, the
vapor feels no force and the liquid its weight less the vapor's it displaces. Written by
\`tests/validation/sealed_column_test.js\` (\`scripts/test.sh validation\`); all values in lattice
units.

## Summary

The pass marks are approved (step 5e; engineer, 2026-12-18); they are
listed in \`docs/testing.md\`, "Opt-in tests". Both are on the run with ρ_ref = ρ_v at
g = ${gLabel(G_MARKED)}.

${
    table(
      ["Test", "Measured", "Expected", "Difference", "Pass mark (approved)", "Result"],
      [
        [
          "Vapor under the ceiling against vapor next to the liquid",
          marked.vaporHigh.toFixed(4),
          marked.vaporLow.toFixed(4),
          pct(excess(marked)),
          `within ${100 * VAPOR_MARK}%`,
          verdict(vaporPass),
        ],
        [
          "Liquid dp/dz against −(ρ − ρ_v)g",
          marked.liquidGradient.toExponential(4),
          marked.liquidExpected.toExponential(4),
          pct(gradientError(marked)),
          `within ${100 * GRADIENT_MARK}%`,
          verdict(gradientPass),
        ],
      ],
    )
  }

## Both rules at three gravities

${
    table(
      [
        "Buoyancy from",
        "g",
        "ρ_ref",
        "Vapor next to the liquid",
        "Vapor under the ceiling",
        "Denser by",
        "Liquid dp/dz against −(ρ − ρ_ref)g",
        "Surface z",
        "Largest |u|",
      ],
      runs.map((r) =>
        r.broke
          ? [
            r.rule,
            gLabel(r.g),
            r.reference.toFixed(4),
            `broke down: ${r.broke}`,
            "",
            "",
            "",
            "",
            "",
          ]
          : [
            r.rule,
            gLabel(r.g),
            r.reference.toFixed(4),
            r.vaporLow.toFixed(4),
            r.vaporHigh.toFixed(4),
            pct(excess(r)),
            pct(gradientError(r)),
            r.surface.toFixed(2),
            r.maxSpeed.toExponential(1),
          ]
      ),
    )
  }

The vapor is read ${INTERFACE_GAP} cells above the interface and ${WALL_GAP} cells under the
ceiling; the liquid's gradient is fitted to p_EOS(ρ) from ${WALL_GAP} cells above the floor to
${INTERFACE_GAP} below the interface, as in the hydrostatic suite.

The same g pulls the liquid harder with ρ_ref = ρ_v: the force on it is (ρ_l − ρ_v)g, where the
mean gives (ρ_l − ρ̄)g, and ρ̄ depends on how full the column is (here ${
    runs[0].reference.toFixed(2)
  }, with the pool filling ${FILL} of ${NZ - 2} cells).

![Density against height](sealed-column-density.svg)

## The column

A ${NX} × ${NY} × ${NZ} grid, wrapping round along x and y, with solid cells at z = 0 and
z = ${NZ - 1} (halfway bounce-back; at a two-phase wall they act at 90°). The papers' fluid at
0.86 Tc, viscosity ${NU}, s_b = 0.8, s_3 = s_4 = 1.2, σ = ${SIGMA}. Started at rest with liquid up
to z = ${FILL + 0.5} at the Maxwell construction's densities, joined to the vapor by a tanh
profile ${START_WIDTH} cells wide, and run ${STEPS.toLocaleString("en-US")} steps.

## Not covered here

- A column with heat: the vapor's density then follows the lid's temperature (step 8).
- Droplets on the column's glass under gravity: the [clinging-droplet report](clinging-droplet.md).
`;

  /** @type {import("./approved.js").Numbers} what the guard compares with the last approved run */
  const numbers = {
    "run broke down": { exact: Boolean(marked.broke) },
    "vapor under the ceiling against next to the liquid": {
      error: Math.abs(excess(marked)),
      mark: VAPOR_MARK,
    },
    "liquid: dp/dz from expected": { error: Math.abs(gradientError(marked)), mark: GRADIENT_MARK },
  };
  const moved = await writeReport("sealed-column", md, {
    "sealed-column-density": {
      title: "Sealed column: density against height",
      xLabel: `z (cells; floor at 0, ceiling at ${NZ - 1})`,
      yLabel: "ρ (log scale)",
      logY: true,
      series: runs.filter((r) => !r.broke && r.g !== 1e-5).map((r) => ({
        name: `from ${r.rule}, g = ${gLabel(r.g)}`,
        style: "line",
        points: r.rho.slice(1, NZ - 1).map((v, k) => /** @type {[number, number]} */ ([k + 1, v])),
      })),
    },
  }, numbers);

  if (marked.broke) throw new Error(`sealed column at g = ${G_MARKED}: ${marked.broke}`);
  if (!vaporPass) {
    throw new Error(
      `sealed column: vapor ${marked.vaporHigh} under the ceiling, ${marked.vaporLow} next to ` +
        `the liquid (${pct(excess(marked))}); expected within ${100 * VAPOR_MARK}%`,
    );
  }
  if (!gradientPass) {
    throw new Error(
      `sealed column: liquid dp/dz ${marked.liquidGradient}, expected ${marked.liquidExpected} ` +
        `(${pct(gradientError(marked))}); expected within ${100 * GRADIENT_MARK}%`,
    );
  }
  failIfMoved(moved);
});
