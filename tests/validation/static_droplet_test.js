// A droplet at rest in its vapor, on the GPU with the simulation's own kernel (Esoteric Pull, the
// cascaded collision, the Peng-Robinson pseudopotential force with its consistency term): the
// Laplace law and the surface tension it gives, the spurious currents, how round the droplet is,
// and how well the total mass holds (docs/plan.md, step 3b). Writes
// docs/validation/static-droplet.md for the engineer reviewing the physics.
//
// The setup is Fei et al. 2020's (Phys. Fluids 32, 103312, Sec. III A): a 160³ periodic box at
// 0.86 Tc, viscosity 0.1, s_b = 0.8, s_3 = s_4 = 1.2, starting radii up to 48, the radius read
// where the density crosses the mean of the two phases' (here: of the centre's and the far
// corner's). Droplets that start below a radius of
// about 30 evaporate in that box (the vapor round a curved surface is denser, and a small droplet
// hasn't the mass to supply it), so the smaller ones sit in a 96³ box. They publish a surface tension of 0.066
// and a largest spurious current of 1.8×10⁻³. Sigma is this project's own (SIGMA,
// src/physics/pseudopotential.js); a second, shorter series runs at Fei's 0.102.
//
// Pass marks are approved (engineer, 2026-12-18; docs/testing.md): the Laplace fit's R² above
// 0.99, with the surface the tension acts on within 3 cells of the radius measured (the plan's
// "intercept near zero"); max |u| below 2×10⁻³ at viscosity 0.1; the droplet round within one
// cell; the mass within 2×10⁻⁴ over 10⁵ steps. Lower viscosities are reported without a mark, for
// the engineer to set one.
//
// Takes about six minutes: six droplets of 20,000 steps in the 160³ box (2 ms a step on the M4
// Max), and nine in the 96³ box, one of them for 100,000 steps.

import { openGpu } from "../../src/commands/gpu.js";
import { omegaFor } from "../../src/physics/cascaded.js";
import { Q } from "../../src/physics/d3q19.js";
import { coexistence, spinodals } from "../../src/physics/maxwell.js";
import {
  chemicalPotential,
  criticalPoint,
  PAPERS_FLUID,
  pressure,
} from "../../src/physics/peng_robinson.js";
import { SIGMA } from "../../src/physics/pseudopotential.js";
import { cascadedEquilibrium } from "../../src/reference/collide_stream.js";
import { createCollideStream } from "../../src/sim/collide_stream.js";
import { readFloats } from "../../src/sim/readback.js";
import { failIfMoved, table, writeReport } from "./report.js";

/** Pass marks (docs/plan.md, step 3b; research/validation.md). */
const R2_MARK = 0.99;
/**
 * The plan's "intercept near zero", as a length: the pressure jump follows 2 gamma / (R + delta),
 * and delta, how far the surface of tension lies from the radius measured, stays inside the
 * interface (about 4 cells wide).
 */
const OFFSET_MARK = 3;
/**
 * Mass drift over DRIFT_STEPS. The plan's first mark, 1×10⁻⁶, was a guess made before any
 * measurement; float32 arithmetic in the collision can't hold it (docs/features/
 * liquid-vapor-force.md, "Known limits"). This one guards against the drift growing.
 */
const MASS_MARK = 2e-4;
const CURRENT_MARK = 2e-3;
const ROUND_MARK = 1;

/** Fei et al. 2020's published results with this collision, at their sigma of 0.102. */
const FEI_SIGMA = 0.102;
const FEI_TENSION = 0.066;
const FEI_CURRENT = 1.8e-3;
/** Li, Yu & Luo 2022 (arXiv 2201.06039), with an MRT collision, for the report to show. */
const LI_CURRENT = 7e-4;

const FLUID = PAPERS_FLUID;
const TEMPERATURE = 0.86 * criticalPoint(FLUID).Tc;
const MAXWELL = coexistence(TEMPERATURE, FLUID);
const NU = 0.1;
const RATES = { bulk: 0.8, third: 1.2, fourth: 1.2 };
/** Width of the starting tanh profile, in cells, as the flat slab's. */
const START_WIDTH = 5;

/** Fei's box, and a smaller one for droplets that would evaporate in it, the long run and the
 * viscosity sweep. */
const BOX = 160;
const SMALL_BOX = 96;
/** Settled radii from about 17 to 47: the plan's 15-40 and Fei's starting 24-48. */
const SERIES = [
  { box: SMALL_BOX, r0: 20 },
  { box: SMALL_BOX, r0: 24 },
  { box: SMALL_BOX, r0: 28 },
  { box: BOX, r0: 30 },
  { box: BOX, r0: 36 },
  { box: BOX, r0: 42 },
  { box: BOX, r0: 48 },
];
const FEI_SERIES = [SERIES[0], SERIES[3], SERIES[6]];
/**
 * Steps to a settled droplet, by box: the large box's droplets ring for longer.
 * @type {Record<number, number>}
 */
const STEPS = { [SMALL_BOX]: 16000, [BOX]: 20000 };
/** The last stretch, over which a marked droplet's pressure jump must have stopped changing. */
const SETTLE_STEPS = 2000;
const SETTLED = 1e-3;

/** The long run's and the viscosity sweep's droplet: the series' first. */
const SMALL_RADIUS = SERIES[0].r0;
const VISCOSITIES = [0.05, 0.02, 0.01, 0.005];
const DRIFT_STEPS = 100000;
const DRIFT_EVERY = 5000;

/** Every direction to a neighbouring cell: 6 along the axes, 12 face and 8 body diagonals. */
const RAYS = [-1, 0, 1].flatMap((dx) =>
  [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dz) => [dx, dy, dz]))
).filter((d) => d.some((v) => v !== 0));

/**
 * @typedef {object} Droplet what one look at a droplet measures
 * @property {number} radius mean over the 26 rays of where the density crosses the mean of the
 *   centre's and the far corner's
 * @property {number} roundness longest ray minus shortest, in cells
 * @property {number} rhoIn mean density within half the radius of the centre
 * @property {number} rhoOut mean density beyond halfway from the surface to the box's face
 * @property {number} dp Peng-Robinson pressure at rhoIn minus that at rhoOut
 * @property {number} maxSpeed largest |u| anywhere
 * @property {number} mass total mass
 */

/**
 * Measure a droplet centred on cell (L/2, L/2, L/2) from the flow field, vec4f(u, rho) a cell.
 * @param {Float32Array} flow @param {number} L box edge
 * @returns {Droplet | null} null if the run blew up or the droplet has evaporated
 */
function measure(flow, L) {
  const c = L / 2;
  const rhoAt = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z) =>
    flow[4 * (x + L * (y + L * z)) + 3];
  // The corner is the point furthest from the droplet and from its periodic copies.
  const mid = 0.5 * (rhoAt(c, c, c) + rhoAt(0, 0, 0));
  /** @type {number[]} */
  const radii = [];
  for (const [dx, dy, dz] of RAYS) {
    // Rays run through cell centres, so the crossing needs only a 1D interpolation.
    for (let k = 0; k < c - 1; k++) {
      const a = rhoAt(c + k * dx, c + k * dy, c + k * dz);
      const b = rhoAt(c + (k + 1) * dx, c + (k + 1) * dy, c + (k + 1) * dz);
      if (a >= mid && b < mid) {
        radii.push((k + (a - mid) / (a - b)) * Math.hypot(dx, dy, dz));
        break;
      }
    }
  }
  if (radii.length !== RAYS.length) return null;
  const radius = radii.reduce((s, r) => s + r, 0) / radii.length;
  const inner2 = (radius / 2) ** 2, outer2 = (radius + (c - radius) / 2) ** 2;
  let mass = 0, maxSpeed = 0, inSum = 0, inCount = 0, outSum = 0, outCount = 0;
  for (let z = 0; z < L; z++) {
    for (let y = 0; y < L; y++) {
      const yz2 = (y - c) ** 2 + (z - c) ** 2;
      for (let x = 0; x < L; x++) {
        const at = 4 * (x + L * (y + L * z));
        const rho = flow[at + 3];
        mass += rho;
        maxSpeed = Math.max(maxSpeed, Math.hypot(flow[at], flow[at + 1], flow[at + 2]));
        const r2 = (x - c) ** 2 + yz2;
        if (r2 <= inner2) inSum += rho, inCount++;
        else if (r2 >= outer2) outSum += rho, outCount++;
      }
    }
  }
  // A run that blew up: a NaN anywhere reaches the mass.
  if (!Number.isFinite(mass)) return null;
  const rhoIn = inSum / inCount, rhoOut = outSum / outCount;
  return {
    radius,
    roundness: Math.max(...radii) - Math.min(...radii),
    rhoIn,
    rhoOut,
    dp: pressure(rhoIn, TEMPERATURE, FLUID) - pressure(rhoOut, TEMPERATURE, FLUID),
    maxSpeed,
    mass,
  };
}

/**
 * @typedef {object} Run
 * @property {number} box @property {number} r0 starting radius @property {number} sigma
 * @property {number} nu
 * @property {Droplet | null} end the droplet at the end; null if the run blew up
 * @property {number} change relative change of the pressure jump over the last stretch
 * @property {Array<[number, number]>} mass [step, mass / starting mass - 1] at each look
 */

/**
 * Start a droplet at rest at the Maxwell construction's densities (Fei et al. 2020, Eq. 22) and
 * run it, looking at it at the given steps.
 * @param {GPUDevice} device
 * @param {{ box: number, r0: number, sigma: number, nu: number, looks: number[] }} setup `looks`:
 *   ascending step counts; the last is the end of the run
 * @returns {Promise<Run>}
 */
async function runDroplet(device, { box, r0, sigma, nu, looks }) {
  const dims = { nx: box, ny: box, nz: box };
  const cells = box ** 3, c = box / 2;
  const rest = cascadedEquilibrium(1, 0, 0, 0);
  const start = new Float32Array(cells * Q);
  let startMass = 0;
  for (let z = 0; z < box; z++) {
    for (let y = 0; y < box; y++) {
      for (let x = 0; x < box; x++) {
        const r = Math.hypot(x - c, y - c, z - c);
        const rho = 0.5 * (MAXWELL.rhoL + MAXWELL.rhoV) -
          0.5 * (MAXWELL.rhoL - MAXWELL.rhoV) * Math.tanh(2 * (r - r0) / START_WIDTH);
        const n = x + box * (y + box * z);
        for (let i = 0; i < Q; i++) {
          start[i * cells + n] = rest[i] * rho;
          startMass += start[i * cells + n];
        }
      }
    }
  }
  const lattice = await createCollideStream(device, dims, "esoteric-pull", {
    omega: omegaFor(nu),
    rates: RATES,
    phase: { fluid: FLUID, temperature: TEMPERATURE, sigma },
  });
  lattice.upload(start);
  if (!lattice.flow) throw new Error("no flow field with the force on");
  /** @type {Array<Droplet | null>} */
  const seen = [];
  /** @type {Array<[number, number]>} */
  const mass = [[0, 0]];
  for (const look of looks) {
    while (lattice.steps < look) {
      const encoder = device.createCommandEncoder();
      const pass = encoder.beginComputePass();
      lattice.encode(pass, Math.min(500, look - lattice.steps));
      pass.end();
      device.queue.submit([encoder.finish()]);
    }
    const droplet = measure(await readFloats(device, lattice.flow), box);
    seen.push(droplet);
    if (!droplet) break;
    mass.push([look, droplet.mass / startMass - 1]);
  }
  lattice.destroy();
  const end = seen.at(-1) ?? null, before = seen.at(-2);
  return {
    box,
    r0,
    sigma,
    nu,
    end,
    change: end && before ? Math.abs(end.dp / before.dp - 1) : NaN,
    mass,
  };
}

/**
 * Least-squares line y = slope x + intercept, with its R².
 * @param {Array<[number, number]>} points
 * @returns {{ slope: number, intercept: number, r2: number }}
 */
function fitLine(points) {
  const n = points.length;
  const mx = points.reduce((s, p) => s + p[0], 0) / n,
    my = points.reduce((s, p) => s + p[1], 0) / n;
  let sxx = 0, sxy = 0, syy = 0;
  for (const [x, y] of points) {
    sxx += (x - mx) ** 2;
    sxy += (x - mx) * (y - my);
    syy += (y - my) ** 2;
  }
  const slope = sxy / sxx;
  return { slope, intercept: my - slope * mx, r2: (sxy * sxy) / (sxx * syy) };
}

/**
 * The Laplace law over a series of settled droplets, dp = 2 gamma / R, fitted three ways.
 * @param {Droplet[]} droplets
 */
function laplace(droplets) {
  // The plain line, dp against 1/R with an intercept: its R² is the pass mark.
  const fit = fitLine(droplets.map((d) => [1 / d.radius, d.dp]));
  // A line through the origin, as a published "slope of the fitting line" is read.
  const throughOrigin = droplets.reduce((s, d) => s + d.dp / d.radius, 0) /
    droplets.reduce((s, d) => s + 1 / d.radius ** 2, 0) / 2;
  // dp = 2 gamma / (R + delta): 1/dp is a line in R, with slope 1 / (2 gamma). Delta is how far
  // the surface of tension lies outside the mid-density radius; gamma is the flat-surface limit.
  const inverse = fitLine(droplets.map((d) => [d.radius, 1 / d.dp]));
  return {
    fit,
    throughOrigin,
    tension: 1 / (2 * inverse.slope),
    offset: inverse.intercept / inverse.slope,
  };
}

/**
 * Bisection for a root of f between a and b, where f changes sign.
 * @param {(x: number) => number} f @param {number} a @param {number} b
 * @returns {number}
 */
function bisect(f, a, b) {
  const fa = f(a);
  if ((fa > 0) === (f(b) > 0)) return NaN;
  for (let k = 0; k < 60; k++) {
    const m = 0.5 * (a + b);
    if ((f(m) > 0) === (fa > 0)) a = m;
    else b = m;
  }
  return 0.5 * (a + b);
}

/**
 * The vapor density thermodynamics gives round a droplet (the Kelvin effect): vapor and liquid at
 * one chemical potential, the liquid's pressure higher by dp. From the equation of state alone.
 * @param {number} dp
 * @returns {number} NaN if no such vapor exists below the spinodal
 */
function kelvinVapor(dp) {
  const p = (/** @type {number} */ rho) => pressure(rho, TEMPERATURE, FLUID);
  const mu = (/** @type {number} */ rho) => chemicalPotential(rho, TEMPERATURE, FLUID);
  const spinodal = spinodals(TEMPERATURE, FLUID);
  /** @param {number} rhoV @returns {number} the liquid at the vapor's chemical potential */
  const liquidFor = (rhoV) => bisect((rho) => mu(rho) - mu(rhoV), spinodal.liquid, 0.999 / FLUID.b);
  return bisect(
    (rhoV) => p(liquidFor(rhoV)) - p(rhoV) - dp,
    MAXWELL.rhoV * (1 - 1e-9),
    spinodal.vapor * (1 - 1e-9),
  );
}

/** @param {number} x a fraction @returns {string} signed percent */
const percent = (x) => `${x >= 0 ? "+" : "−"}${Math.abs(100 * x).toFixed(1)}%`;
/** @param {number} x @returns {string} like 1.4×10⁻³ */
const sci = (x) => {
  if (x === 0) return "0";
  const [m, e] = x.toExponential(1).split("e");
  const superscript = [...String(Number(e))].map((ch) => "⁻⁰¹²³⁴⁵⁶⁷⁸⁹"["-0123456789".indexOf(ch)]);
  return `${m}×10${superscript.join("")}`;
};

Deno.test("static droplet: the Laplace law, the spurious currents, the droplet's roundness and its mass are within their marks at 0.86 Tc", async () => {
  // Largest buffers: the 160³ lattice is 311 MB, above WebGPU's default binding size.
  const { device } = await openGpu();

  /** @param {number} box @returns {number[]} a look before the end, to see it has settled */
  const looksFor = (box) => [STEPS[box] - SETTLE_STEPS, STEPS[box]];
  /** @type {Run[]} */
  const ours = [];
  for (const size of SERIES) {
    ours.push(
      await runDroplet(device, { ...size, sigma: SIGMA, nu: NU, looks: looksFor(size.box) }),
    );
  }
  /** @type {Run[]} */
  const feis = [];
  for (const size of FEI_SERIES) {
    feis.push(
      await runDroplet(device, { ...size, sigma: FEI_SIGMA, nu: NU, looks: looksFor(size.box) }),
    );
  }
  // The long run: its mass every DRIFT_EVERY steps.
  const driftLooks = Array.from(
    { length: DRIFT_STEPS / DRIFT_EVERY },
    (_, k) => (k + 1) * DRIFT_EVERY,
  );
  const small = { ...SERIES[0], sigma: SIGMA };
  const long = await runDroplet(device, { ...small, nu: NU, looks: driftLooks });
  /** @type {Run[]} */
  const sweep = [ours[0]];
  for (const nu of VISCOSITIES) {
    sweep.push(await runDroplet(device, { ...small, nu, looks: looksFor(small.box) }));
  }
  device.destroy();

  // A droplet lost from a fitted series leaves nothing to report: say so on the page, so it
  // doesn't keep an earlier run's numbers, and fail.
  const lost = [...ours, ...feis].filter((r) => !r.end).map((r) =>
    `the droplet started at R = ${r.r0} in the ${r.box}³ box, σ = ${r.sigma}`
  );
  if (lost.length > 0) {
    await writeReport(
      "static-droplet",
      `# Static droplet: surface tension, spurious currents, mass

**The last run of \`tests/validation/static_droplet_test.js\` failed before it had results:**
${lost.join("; ")} evaporated or blew up.
`,
      {},
    );
    throw new Error(`${lost.join("; ")} evaporated or blew up`);
  }
  const droplets = ours.map((r) => /** @type {Droplet} */ (r.end));
  const feiDroplets = feis.map((r) => /** @type {Droplet} */ (r.end));
  const law = laplace(droplets), feiLaw = laplace(feiDroplets);
  // This project's sigma on the same three droplets as Fei's, for a like-for-like comparison.
  const sameThree = laplace(FEI_SERIES.map((size) => droplets[SERIES.indexOf(size)]));
  const worstCurrent = Math.max(...droplets.map((d) => d.maxSpeed));
  const worstRound = Math.max(...droplets.map((d) => d.roundness));
  // Fei's series carries no other mark, but its numbers are reported, so it must have settled too.
  const worstChange = Math.max(...[...ours, ...feis].map((r) => r.change));
  const drift = long.end ? long.mass.at(-1)?.[1] ?? NaN : NaN;
  // The drift once the droplet has settled: a line through the second half of the run.
  const lateRate = long.end
    ? fitLine(long.mass.filter(([step]) => step >= DRIFT_STEPS / 2)).slope
    : NaN;

  const marks = [
    {
      name: "Laplace law: R² of Δp against 1/R",
      found: law.fit.r2.toFixed(5),
      mark: `above ${R2_MARK}`,
      ok: law.fit.r2 > R2_MARK,
      numbers: { "Laplace law: 1 − R²": { error: 1 - law.fit.r2, mark: 1 - R2_MARK } },
    },
    {
      name: "Laplace law: surface of tension, from the radius measured",
      found: `${law.offset.toFixed(2)} cells`,
      mark: `within ${OFFSET_MARK} cells`,
      ok: Math.abs(law.offset) < OFFSET_MARK,
      numbers: {
        "Laplace law: surface of tension, cells from the radius": {
          error: Math.abs(law.offset),
          mark: OFFSET_MARK,
        },
      },
    },
    {
      name: `Spurious currents: largest \\|u\\| at ν = ${NU}`,
      found: sci(worstCurrent),
      mark: `below ${sci(CURRENT_MARK)}`,
      ok: worstCurrent < CURRENT_MARK,
      numbers: { "largest spurious current": { error: worstCurrent, mark: CURRENT_MARK } },
    },
    {
      name: "Roundness: longest minus shortest radius",
      found: `${worstRound.toFixed(2)} cells`,
      mark: `below ${ROUND_MARK} cell`,
      ok: worstRound < ROUND_MARK,
      numbers: { "roundness, cells": { error: worstRound, mark: ROUND_MARK } },
    },
    {
      name: `Settled: change of Δp over the last ${SETTLE_STEPS.toLocaleString("en-US")} steps`,
      found: sci(worstChange),
      mark: `below ${sci(SETTLED)}`,
      ok: worstChange < SETTLED,
      numbers: {
        "settled: last change of Δp": {
          error: Math.abs(worstChange),
          mark: SETTLED,
          rounding: true,
        },
      },
    },
    {
      name: `Mass: change over ${DRIFT_STEPS.toLocaleString("en-US")} steps`,
      found: Number.isFinite(drift) ? sci(Math.abs(drift)) : "the run blew up",
      mark: `below ${sci(MASS_MARK)}`,
      ok: Math.abs(drift) < MASS_MARK,
      // What float32 rounding adds up to over the run: 2.1 times larger on the M4 Max than on
      // the RTX 4090 (5.6e-5 against 2.6e-5), so it gets the guard's allowance for rounding noise.
      numbers: {
        "mass: change over the long run": {
          error: Math.abs(drift),
          mark: MASS_MARK,
          rounding: true,
        },
      },
    },
  ];

  /** @param {Run[]} runs @returns {Array<Array<string | number>>} */
  const rows = (runs) =>
    runs.map((r) => {
      const d = /** @type {Droplet} */ (r.end);
      return [
        `${r.box}³`,
        r.r0,
        d.radius.toFixed(2),
        d.rhoIn.toFixed(4),
        d.rhoOut.toFixed(4),
        kelvinVapor(d.dp).toFixed(4),
        sci(d.dp),
        (d.dp * d.radius / 2).toFixed(4),
        sci(d.maxSpeed),
        d.roundness.toFixed(2),
      ];
    });
  const head = [
    "Box",
    "Starting R",
    "Settled R",
    "ρ inside",
    "ρ outside",
    "ρ outside, thermodynamics",
    "Δp",
    "Δp·R/2",
    "max \\|u\\|",
    "Roundness (cells)",
  ];

  const md = `# Static droplet: surface tension, spurious currents, mass

Step 3b's validation of the force that separates liquid from vapor, on a curved interface: a
droplet at rest in its vapor, with the simulation's own kernel, in float32 on the GPU. Written by
\`tests/validation/static_droplet_test.js\` (\`scripts/test.sh validation\`); all values in lattice
units.

The setup is Fei et al. 2020's (Phys. Fluids 32, 103312, Sec. III A): a periodic box of ${BOX}³
cells (${SMALL_BOX}³ for the smaller droplets, which evaporate in the large one) at 0.86 Tc, viscosity ${NU}, s_b = ${RATES.bulk}, s_3 = s_4 = ${RATES.third}, the papers'
fluid. Each droplet starts at rest at the Maxwell construction's densities with a tanh profile
${START_WIDTH} cells wide and runs ${STEPS[BOX].toLocaleString("en-US")} steps (${
    STEPS[SMALL_BOX].toLocaleString("en-US")
  } in the small box). The tuning number σ is
${SIGMA}, this project's own ([flat slab](flat-slab.md), "Choosing σ"); Fei et al. use
${FEI_SIGMA}, which is run beside it below.

## Summary

Pass marks are approved (step 3b; engineer, 2026-12-18); they are listed
in \`docs/testing.md\`, "Opt-in tests".

${
    table(
      ["", "Found", "Pass mark (approved)", "Result"],
      marks.map((m) => [m.name, m.found, m.mark, m.ok ? "pass" : "**fail**"]),
    )
  }

The surface tension is **${law.tension.toFixed(4)}** in the limit of a flat surface, and
${law.throughOrigin.toFixed(4)} read as Fei et al. 2020 read theirs (a line through the origin),
against their published ${FEI_TENSION}. The largest spurious current they report with this
collision is ${sci(FEI_CURRENT)}; Li, Yu & Luo 2022 report about ${sci(LI_CURRENT)} with an MRT
collision.

Three findings for the reviewing engineer, each explained below: the mass drifts, and the
plan's first mark for it (1×10⁻⁶) is out of reach in float32; the vapor round a droplet is
denser than thermodynamics predicts, so small droplets evaporate; and the spurious currents grow
quickly below viscosity ${NU} (reported without a mark).

## Laplace law

The pressure inside a droplet at rest is higher than outside by Δp = 2γ/R, with γ the surface
tension. Each pressure is the Peng-Robinson pressure at the mean density of its bulk: inside,
within half the radius of the centre; outside, beyond halfway from the surface to the box's
face. R is where the density crosses the mean of the centre's and the far corner's, averaged
over 26 rays from the centre (6 along the axes, 12 face diagonals, 8 body diagonals). Roundness
is the longest of those rays minus the shortest.

${table(head, rows(ours))}

A droplet settles smaller than it starts: the curved surface raises the vapor's density above
the flat-interface value (${MAXWELL.rhoV.toFixed(4)}), and that vapor comes out of the droplet.
In the ${BOX}³ box a droplet started at a radius of 26 or less evaporated completely (tried by
hand at 20, 24 and 26), though Fei et al. give 24 as their smallest.

**The vapor is denser than thermodynamics predicts.** The last density column is what the
equation of state alone gives for vapor in equilibrium with liquid at the measured pressure jump
(equal chemical potential, the Kelvin effect): a rise of a few percent over the flat value. The
simulated rise is several times that. The force's σ is tuned for a flat interface
([flat slab](flat-slab.md)); on a curved one the densities follow the method's mechanical
balance, not the chemical potential. For the kettle this means small droplets evaporate, and
small bubbles collapse, more readily than in a real fluid.

**The fit.** A straight line through Δp against 1/R has R² = ${law.fit.r2.toFixed(5)}, but
not through the origin: Δp = ${law.fit.slope.toFixed(4)} / R ${law.fit.intercept < 0 ? "−" : "+"}
${sci(Math.abs(law.fit.intercept))}, and Δp·R/2 in the table rises with R. The Laplace law holds
at the surface the tension acts on, which need not be the mid-density radius measured here. With
that surface a fixed distance δ outside it, Δp = 2γ / (R + δ), the droplets give

- γ = **${law.tension.toFixed(4)}**, the surface tension of a flat surface;
- δ = ${law.offset.toFixed(2)} cells, inside the interface (about 4 cells wide). This is the
  plan's "intercept near zero" as a length; the mark is ${OFFSET_MARK} cells.

Forced through the origin, as a published "slope of the fitting line" is most likely read, the
same droplets give γ = ${law.throughOrigin.toFixed(4)}.

![Pressure jump against 1/R](static-droplet-laplace.svg)

### With Fei et al. 2020's σ

Three of the same droplets at σ = ${FEI_SIGMA}:

${table(head, rows(feis))}

Through the origin these give γ = ${feiLaw.throughOrigin.toFixed(4)}, against their published
${FEI_TENSION}: ${percent(feiLaw.throughOrigin / FEI_TENSION - 1)}. The same three droplets at
this project's σ give ${sameThree.throughOrigin.toFixed(4)}, ${
    percent(sameThree.throughOrigin / FEI_TENSION - 1)
  }. With the offset, σ = ${FEI_SIGMA} gives γ = ${feiLaw.tension.toFixed(4)} and δ = ${
    feiLaw.offset.toFixed(2)
  } cells. They start from a profile 4 cells wide and don't give their run length or how the
bulk pressures are taken.

## Spurious currents at lower viscosities

A still droplet should have no flow; the velocities left are an artefact of the method. At
viscosity ${NU} they are in the Laplace table above. Below: one droplet (starting radius
${SMALL_RADIUS}, box ${SMALL_BOX}³) at lower viscosities, with the same viscosity in liquid and
vapor, each started from rest and run ${
    STEPS[SMALL_BOX].toLocaleString("en-US")
  } steps. No pass mark: the
viscosity the kettle runs at is measured on moving bubbles in step 6, and the engineer sets the
mark then. The last column is how much the pressure jump still changed over the final
${SETTLE_STEPS.toLocaleString("en-US")} steps: the thinner the fluid, the longer the starting
waves take to die.

${
    table(
      ["Viscosity ν", "max \\|u\\|", "Settled R", "Δp·R/2", "Δp still changing by"],
      sweep.map((r) =>
        r.end
          ? [
            r.nu,
            sci(r.end.maxSpeed),
            r.end.radius.toFixed(2),
            (r.end.dp * r.end.radius / 2).toFixed(4),
            sci(r.change),
          ]
          : [r.nu, "blew up", "", "", ""]
      ),
    )
  }

![Largest spurious current against viscosity](static-droplet-currents.svg)

## Mass

The method conserves mass exactly; in float32 it drifts. One droplet (starting radius
${SMALL_RADIUS}, box ${SMALL_BOX}³, viscosity ${NU}) run ${DRIFT_STEPS.toLocaleString("en-US")}
steps, its total mass read every ${DRIFT_EVERY.toLocaleString("en-US")}:

${
    Number.isFinite(drift)
      ? `- at the end the total mass has ${drift > 0 ? "grown" : "fallen"} by **${
        sci(Math.abs(drift))
      }** of itself;
- over the second half of the run it moves by ${sci(Math.abs(lateRate))} of the total a step.`
      : "- the run blew up."
  }

The plan's first proposed mark was 1×10⁻⁶ over 10⁵ steps, a guess made before any measurement
(\`research/validation.md\`). The simulation can't hold it; the mark applied here,
${
    sci(MASS_MARK)
  }, guards against the drift growing (approved by the engineer, 2026-12-18). Where the
drift comes from: with nothing moving, uniform liquid or vapor holds its mass exactly; the drift
appears only with an interface. The CPU copy of the kernel, which computes in float64 and stores
float32, stops drifting once a slab has settled, so the cause is rounding inside the collision's
float32 arithmetic, not the 32-bit storage
([liquid-vapor force](../features/liquid-vapor-force.md), "Known limits"). A million steps at
this rate would change the mass by about ${(100 * Math.abs(lateRate) * 1e6).toFixed(2)}%.

![Total mass against steps](static-droplet-mass.svg)

## Not covered here

- Walls and contact angles: step 5. Moving interfaces and the lowest stable viscosity: step 6.
- Other temperatures: every run here is at 0.86 Tc.
- A viscosity that differs between liquid and vapor.
`;

  const inverse = droplets.map((d) => 1 / d.radius);
  // The lines run past the last droplet, so the legend (top right) covers no point.
  const span = [
    0,
    1.4 * Math.max(...inverse, ...feiDroplets.map((d) => 1 / d.radius)),
  ];
  // What the guard compares with the last approved run (approved.js).
  const numbers = Object.assign({}, ...marks.map((m) => m.numbers));
  const moved = await writeReport("static-droplet", md, {
    "static-droplet-laplace": {
      title: "Laplace law at 0.86 Tc",
      xLabel: "1 / R",
      yLabel: "pressure jump Δp",
      series: [
        {
          name: `simulated, σ = ${SIGMA}`,
          style: "dots",
          points: droplets.map((d) => [1 / d.radius, d.dp]),
        },
        {
          name: `2γ / (R + δ), γ = ${law.tension.toFixed(4)}`,
          style: "line",
          points: Array.from({ length: 41 }, (_, k) => {
            const x = Math.max(span[1] * k / 40, 1e-6);
            return /** @type {[number, number]} */ ([x, 2 * law.tension / (1 / x + law.offset)]);
          }),
        },
        {
          name: `simulated, σ = ${FEI_SIGMA}`,
          style: "dots",
          points: feiDroplets.map((d) => [1 / d.radius, d.dp]),
        },
        {
          name: `Fei et al. 2020, γ = ${FEI_TENSION}`,
          style: "line",
          points: span.map((x) => [x, 2 * FEI_TENSION * x]),
        },
      ],
    },
    "static-droplet-currents": {
      title: "Largest spurious current around a still droplet",
      xLabel: "viscosity ν",
      yLabel: "max |u|",
      logX: true,
      logY: true,
      series: [
        {
          name: "simulated",
          style: "dots",
          points: sweep.flatMap((r) => (r.end ? [[r.nu, r.end.maxSpeed]] : [])),
        },
        {
          name: `Fei et al. 2020 at ν = ${NU}`,
          style: "dots",
          points: [[NU, FEI_CURRENT]],
        },
      ],
    },
    "static-droplet-mass": {
      title: "Change of the total mass",
      xLabel: "steps",
      yLabel: "mass / starting mass − 1",
      series: [{ name: "simulated", style: "line", points: long.mass }],
    },
  }, numbers);

  const failed = marks.filter((m) => !m.ok).map((m) => `${m.name}: ${m.found}`);
  if (failed.length > 0) throw new Error(`outside the pass marks: ${failed.join("; ")}`);
  failIfMoved(moved);
});
