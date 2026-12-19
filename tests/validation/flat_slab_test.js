// A flat slab of liquid in its vapor, on the GPU with the simulation's own kernel (Esoteric Pull,
// the cascaded collision, the Peng-Robinson pseudopotential force with its consistency term):
// the densities the two phases settle at, against the Maxwell construction (docs/plan.md, step
// 3a). Writes docs/validation/flat-slab.md for the engineer reviewing the physics.
//
// A slab, not a droplet: a curved interface shifts both densities by its Laplace pressure, a flat
// one has none, so the Maxwell construction is the exact answer (research/validation.md).
//
// Settings are Fei et al. 2020's (Phys. Fluids 32, 103312, Sec. III): viscosity 0.1, s_b = 0.8,
// s_3 = s_4 = 1.2, the papers' fluid. Sigma is this project's own (SIGMA,
// src/physics/pseudopotential.js); the report shows Fei's 0.102 beside it.
//
// Pass marks are approved (engineer, 2026-12-18; step 3a; docs/testing.md): at 0.86 Tc, liquid
// within 2% and vapor within 5% of Maxwell. Other temperatures are reported without a mark: sigma
// is tuned at 0.86 Tc.
//
// The report also shows what the mechanical stability condition of Li, Luo & Li 2013 predicts
// for each sigma, worked out here on the CPU: a check on the force that is independent of the
// simulation.
//
// Takes a few seconds: eighteen runs of 30,000 steps, each to a settled interface.

import { omegaFor } from "../../src/physics/cascaded.js";
import { Q } from "../../src/physics/d3q19.js";
import { coexistence, spinodals } from "../../src/physics/maxwell.js";
import { criticalPoint, PAPERS_FLUID, pressure } from "../../src/physics/peng_robinson.js";
import { G, psi, SIGMA } from "../../src/physics/pseudopotential.js";
import { cascadedEquilibrium } from "../../src/reference/collide_stream.js";
import { createCollideStream } from "../../src/sim/collide_stream.js";
import { readFloats } from "../../src/sim/readback.js";
import { failIfMoved, table, writeReport } from "./report.js";

/** Pass marks at 0.86 Tc (docs/plan.md, step 3a; research/validation.md). */
const LIQUID_MARK = 0.02;
const VAPOR_MARK = 0.05;
/** The temperature the kettle boils at, where the marks apply and sigma is tuned. */
const T_REF = 0.86;
/** T/Tc reported. Below 0.65 the density ratio passes 300; left for a later step to explore. */
const T_SWEEP = [0.65, 0.7, 0.75, 0.8, 0.86, 0.9, 0.95];
/** Sigmas compared at 0.86 Tc: Fei et al. 2020's 0.102, and values either side of ours. */
const FEI_SIGMA = 0.102;
const SIGMA_SWEEP = [0.095, FEI_SIGMA, 0.108, SIGMA, 0.114, 0.12];

/** Fei et al. 2020, Sec. III: viscosity and the cascaded collision's other rates. */
const NU = 0.1;
const RATES = { bulk: 0.8, third: 1.2, fourth: 1.2 };
// The slab varies along z only; 4 cells across is enough for the force's neighbours to wrap.
const DIMS = { nx: 4, ny: 4, nz: 200 };
const ACROSS = DIMS.nx * DIMS.ny;
/** Width of the starting tanh profile, in cells (Fei et al. 2020 start from 4). */
const START_WIDTH = 5;
const STEPS = 30000;
/** The last stretch, over which the marked run's densities must have stopped changing. */
const SETTLE_STEPS = 5000;
const SETTLED = 1e-4;

/**
 * @typedef {object} Slab
 * @property {number} t T/Tc
 * @property {number} sigma
 * @property {number} rhoL simulated liquid density @property {number} rhoV vapor
 * @property {number} maxwellL Maxwell's liquid density @property {number} maxwellV vapor
 * @property {number} width interface width W of a tanh(2z/W) profile with the same 10-90% rise
 * @property {number} maxSpeed largest |u| anywhere, at the end
 * @property {number} change largest relative change of either density over the last stretch
 * @property {number[]} profile density against z, at the end
 */

/**
 * Density along z, averaged across the slab.
 * @param {Float32Array} f post-stream populations
 * @returns {number[]}
 */
function profileOf(f) {
  const cells = ACROSS * DIMS.nz;
  const rho = new Array(DIMS.nz).fill(0);
  for (let i = 0; i < Q; i++) {
    for (let n = 0; n < cells; n++) rho[Math.floor(n / ACROSS)] += f[i * cells + n] / ACROSS;
  }
  return rho;
}

/**
 * Bulk densities of a profile: the mean over the middle half of the liquid (the slab fills the
 * middle half of the box) and of the vapor (which wraps round the box's ends).
 * @param {number[]} rho
 * @returns {{ rhoL: number, rhoV: number }}
 */
function bulkDensities(rho) {
  const nz = rho.length;
  const mean = (/** @type {number[]} */ zs) => zs.reduce((s, z) => s + rho[z], 0) / zs.length;
  const eighth = Math.floor(nz / 8);
  const liquid = Array.from({ length: 2 * eighth }, (_, k) => nz / 2 - eighth + k);
  const vapor = Array.from({ length: 2 * eighth }, (_, k) => (nz - eighth + k) % nz);
  return { rhoL: mean(liquid), rhoV: mean(vapor) };
}

/**
 * Interface width: the distance over which the density rises from 10% to 90% of the way from
 * vapor to liquid, as the W of a tanh(2z/W) profile with the same rise (W = distance / atanh 0.8).
 * @param {number[]} rho @param {number} rhoL @param {number} rhoV
 * @returns {number}
 */
function interfaceWidth(rho, rhoL, rhoV) {
  /** @param {number} level @returns {number} z where the lower interface crosses it */
  const crossing = (level) => {
    for (let z = 0; z < rho.length / 2; z++) {
      if (rho[z] <= level && rho[z + 1] > level) {
        return z + (level - rho[z]) / (rho[z + 1] - rho[z]);
      }
    }
    throw new Error("no interface found in the lower half of the box");
  };
  const lo = rhoV + 0.1 * (rhoL - rhoV), hi = rhoV + 0.9 * (rhoL - rhoV);
  return (crossing(hi) - crossing(lo)) / Math.atanh(0.8);
}

/**
 * Run one slab to a settled interface and measure it.
 * @param {GPUDevice} device @param {number} t T/Tc @param {number} sigma
 * @returns {Promise<Slab>}
 */
async function runSlab(device, t, sigma) {
  const fluid = PAPERS_FLUID;
  const temperature = t * criticalPoint(fluid).Tc;
  const maxwell = coexistence(temperature, fluid);
  const cells = ACROSS * DIMS.nz;
  // Liquid in the middle half of the box, at Maxwell's densities, at rest.
  const start = new Float32Array(cells * Q);
  for (let z = 0; z < DIMS.nz; z++) {
    const fromSurface = Math.abs(z + 0.5 - DIMS.nz / 2) - DIMS.nz / 4;
    const rho = 0.5 * (maxwell.rhoL + maxwell.rhoV) -
      0.5 * (maxwell.rhoL - maxwell.rhoV) * Math.tanh(2 * fromSurface / START_WIDTH);
    const eq = cascadedEquilibrium(rho, 0, 0, 0);
    for (let k = 0; k < ACROSS; k++) {
      for (let i = 0; i < Q; i++) start[i * cells + z * ACROSS + k] = eq[i];
    }
  }
  const lattice = await createCollideStream(device, DIMS, "esoteric-pull", {
    omega: omegaFor(NU),
    rates: RATES,
    phase: { fluid, temperature, sigma },
  });
  lattice.upload(start);
  /** @param {number} count */
  const advance = (count) => {
    for (let done = 0; done < count; done += 500) {
      const encoder = device.createCommandEncoder();
      const pass = encoder.beginComputePass();
      lattice.encode(pass, Math.min(500, count - done));
      pass.end();
      device.queue.submit([encoder.finish()]);
    }
  };
  advance(STEPS - SETTLE_STEPS);
  const before = bulkDensities(profileOf(await lattice.read()));
  advance(SETTLE_STEPS);
  const profile = profileOf(await lattice.read());
  const { rhoL, rhoV } = bulkDensities(profile);
  if (!lattice.flow) throw new Error("no flow field with the force on");
  const flow = await readFloats(device, lattice.flow);
  let maxSpeed = 0;
  for (let n = 0; n < cells; n++) {
    maxSpeed = Math.max(maxSpeed, Math.hypot(flow[4 * n], flow[4 * n + 1], flow[4 * n + 2]));
  }
  lattice.destroy();
  if (!(rhoL > rhoV)) throw new Error(`the slab at ${t} Tc, sigma ${sigma} did not stay two-phase`);
  return {
    t,
    sigma,
    rhoL,
    rhoV,
    maxwellL: maxwell.rhoL,
    maxwellV: maxwell.rhoV,
    width: interfaceWidth(profile, rhoL, rhoV),
    maxSpeed,
    change: Math.max(Math.abs(rhoL / before.rhoL - 1), Math.abs(rhoV / before.rhoV - 1)),
    profile,
  };
}

/**
 * Bisection for a root of f between a and b, where f changes sign.
 * @param {(x: number) => number} f @param {number} a @param {number} b
 * @returns {number}
 */
function bisect(f, a, b) {
  const fa = f(a);
  if ((fa > 0) === (f(b) > 0)) throw new Error("bisect: the ends don't bracket a root");
  for (let k = 0; k < 60; k++) {
    const m = 0.5 * (a + b);
    if ((f(m) > 0) === (fa > 0)) a = m;
    else b = m;
  }
  return 0.5 * (a + b);
}

/**
 * The densities a flat interface settles at for a given sigma, by the mechanical stability
 * condition (Li, Luo & Li 2013): both phases at one pressure p0, and
 * ∫ (p0 - p_EOS) psi' / psi^(1 + eps) drho = 0 from vapor to liquid, with
 * eps = -2 (alpha + 24 G sigma) / beta = -16 G sigma for nearest-neighbour interactions
 * (alpha = 0, beta = 3; the paper's example: sigma = 0.125, G = -1 gives eps = 2). The integral
 * is taken as ∫ (p0 - p_EOS) d(psi^-eps), up to a constant factor, so it needs no derivative of
 * psi. The Maxwell construction is the same integral with drho / rho² in place of d(psi^-eps).
 * @param {number} t T/Tc @param {number} sigma
 * @returns {{ rhoL: number, rhoV: number }}
 */
function mechanicalStability(t, sigma) {
  const fluid = PAPERS_FLUID;
  const temperature = t * criticalPoint(fluid).Tc;
  const phase = { fluid, temperature };
  const eps = -16 * G * sigma;
  const p = (/** @type {number} */ rho) => pressure(rho, temperature, fluid);
  const spinodal = spinodals(temperature, fluid);
  /** @param {number} p0 @returns {{ rhoL: number, rhoV: number }} the two densities at p0 */
  const densitiesAt = (p0) => ({
    rhoV: bisect((rho) => p(rho) - p0, 1e-9, spinodal.vapor),
    rhoL: bisect((rho) => p(rho) - p0, spinodal.liquid, 0.999 / fluid.b),
  });
  /** @param {number} p0 @returns {number} the integral, by the midpoint rule */
  const integral = (p0) => {
    const { rhoL, rhoV } = densitiesAt(p0);
    const n = 4000, h = (rhoL - rhoV) / n;
    let sum = 0, before = psi(rhoV, phase) ** -eps;
    for (let k = 0; k < n; k++) {
      const after = psi(rhoV + (k + 1) * h, phase) ** -eps;
      sum += (p0 - p(rhoV + (k + 0.5) * h)) * (after - before);
      before = after;
    }
    return sum;
  };
  // p0 lies between the pressures at the two spinodals (or zero, if the liquid one is negative).
  const lowest = Math.max(p(spinodal.liquid), 0) + 1e-9;
  return densitiesAt(bisect(integral, lowest, p(spinodal.vapor) * (1 - 1e-9)));
}

/** @param {number} x a fraction @returns {string} signed percent; a third decimal below 0.1% */
const percent = (x) =>
  `${x >= 0 ? "+" : "−"}${Math.abs(100 * x).toFixed(Math.abs(x) < 1e-3 ? 3 : 2)}%`;

Deno.test("flat slab: the liquid and vapor densities settle at the Maxwell construction's at 0.86 Tc", async () => {
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error("no WebGPU adapter");
  const device = await adapter.requestDevice();

  /** @type {Slab[]} */
  const byTemperature = [];
  for (const t of T_SWEEP) byTemperature.push(await runSlab(device, t, SIGMA));
  /** @type {Slab[]} */
  const feiByTemperature = [];
  for (const t of T_SWEEP) feiByTemperature.push(await runSlab(device, t, FEI_SIGMA));
  /** @type {Slab[]} */
  const bySigma = [];
  for (const sigma of SIGMA_SWEEP) {
    bySigma.push(
      sigma === SIGMA
        ? /** @type {Slab} */ (byTemperature.find((r) => r.t === T_REF))
        : sigma === FEI_SIGMA
        ? /** @type {Slab} */ (feiByTemperature.find((r) => r.t === T_REF))
        : await runSlab(device, T_REF, sigma),
    );
  }
  device.destroy();

  const ref = /** @type {Slab} */ (byTemperature.find((r) => r.t === T_REF));
  const errL = ref.rhoL / ref.maxwellL - 1, errV = ref.rhoV / ref.maxwellV - 1;
  const passL = Math.abs(errL) <= LIQUID_MARK, passV = Math.abs(errV) <= VAPOR_MARK;
  // Only the run the marks apply to must have settled; the others show how far they still move.
  const settled = ref.change <= SETTLED;
  const verdict = (/** @type {boolean} */ ok) => (ok ? "pass" : "**fail**");

  // What theory predicts for each sigma, and how fast the simulated vapor density moves with it.
  const predicted = SIGMA_SWEEP.map((sigma) => {
    const { rhoL, rhoV } = mechanicalStability(T_REF, sigma);
    return { sigma, errL: rhoL / ref.maxwellL - 1, errV: rhoV / ref.maxwellV - 1 };
  });
  const first = bySigma[0], last = /** @type {Slab} */ (bySigma.at(-1));
  const perThousandth = (last.rhoV - first.rhoV) / ref.maxwellV / (last.sigma - first.sigma) / 1000;

  const md = `# Flat slab: coexistence densities

Step 3a's validation of the force that separates liquid from vapor: the pseudopotential
interaction with ψ from the Peng-Robinson equation of state and the thermodynamic-consistency
term (Li, Luo & Li 2013, in the cascaded form of Fei et al. 2020), with the simulation's own
kernel, in float32 on the GPU. Written by \`tests/validation/flat_slab_test.js\`
(\`scripts/test.sh validation\`); all values in lattice units.

A slab of liquid ${DIMS.nz / 2} cells thick sits in its vapor in a periodic box ${DIMS.nx} ×
${DIMS.ny} × ${DIMS.nz}, started at rest at the Maxwell construction's densities with a
tanh profile ${START_WIDTH} cells wide, and run ${STEPS.toLocaleString("en-US")} steps. A flat
interface has no Laplace pressure, so the two bulk densities should be exactly the
[Maxwell construction](equation-of-state.md)'s. Each bulk density is the mean over the middle
half of its phase. Settings are Fei et al. 2020's: viscosity ${NU}, s_b = ${RATES.bulk}, s_3 =
s_4 = ${RATES.third}, fluid a = 2/49, b = 2/21, acentric factor 0.344. The tuning number σ is ${SIGMA},
this project's own (see "Choosing σ").

## Summary

Pass marks are approved (step 3a; engineer, 2026-12-18); they are listed
in \`docs/testing.md\`, "Opt-in tests".

${
    table([
      `At ${T_REF} Tc`,
      "Simulated",
      "Maxwell",
      "Difference",
      "Pass mark (approved)",
      "Result",
    ], [
      [
        "Liquid density ρl",
        ref.rhoL.toFixed(4),
        ref.maxwellL.toFixed(4),
        percent(errL),
        `within ${100 * LIQUID_MARK}%`,
        verdict(passL),
      ],
      [
        "Vapor density ρv",
        ref.rhoV.toFixed(5),
        ref.maxwellV.toFixed(5),
        percent(errV),
        `within ${100 * VAPOR_MARK}%`,
        verdict(passV),
      ],
    ])
  }

The interface at ${T_REF} Tc is ${ref.width.toFixed(2)} cells wide (the W of a tanh(2z/W) profile
with the same 10–90% rise; Fei et al. 2020 measure 3.96 on a droplet), and the largest velocity
left anywhere is ${ref.maxSpeed.toExponential(1)}.

![Density across the slab at ${T_REF} Tc](flat-slab-profile.svg)

## Other temperatures

The same σ at every temperature; no pass mark, since σ is tuned at ${T_REF} Tc. The last column
is the largest change of either density over the final ${SETTLE_STEPS.toLocaleString("en-US")}
steps: the run at ${T_REF} Tc must be under ${SETTLED}; some of the colder runs, with thinner
interfaces and larger leftover velocities, are still moving a little more than that.

${
    table(
      [
        "T/Tc",
        "ρl",
        "against Maxwell",
        "ρv",
        "against Maxwell",
        "ρl / ρv",
        "W",
        "max speed",
        "Still changing by",
      ],
      byTemperature.map((r) => [
        r.t,
        r.rhoL.toFixed(4),
        percent(r.rhoL / r.maxwellL - 1),
        r.rhoV.toPrecision(4),
        percent(r.rhoV / r.maxwellV - 1),
        (r.rhoL / r.rhoV).toPrecision(3),
        r.width.toFixed(2),
        r.maxSpeed.toExponential(1),
        r.change.toExponential(1),
      ]),
    )
  }

![Simulated densities on the coexistence curve](flat-slab-coexistence.svg)

## Choosing σ

σ scales the consistency term; the method tunes it until the simulated densities match Maxwell's.
At ${T_REF} Tc the vapor density moves by about ${(100 * perThousandth).toFixed(2)}% for each
0.001 of σ, the liquid's hardly at all. The last column is what the mechanical stability
condition of Li, Luo & Li 2013 predicts for the vapor: the integral that fixes a flat
interface's densities for a given σ (here ε = 16σ), evaluated numerically for this fluid. It
is worked out from the equation of state alone, so it checks the simulated force independently.

${
    table(
      ["σ", "ρl against Maxwell", "ρv against Maxwell", "ρv predicted by theory"],
      bySigma.map((r, k) => [
        r.sigma === SIGMA
          ? `**${r.sigma}** (used)`
          : r.sigma === FEI_SIGMA
          ? `${r.sigma} (Fei et al. 2020)`
          : r.sigma,
        percent(r.rhoL / r.maxwellL - 1),
        percent(r.rhoV / r.maxwellV - 1),
        percent(predicted[k].errV),
      ]),
    )
  }

![Vapor density error against σ](flat-slab-sigma.svg)

Fei et al. 2020 give σ = ${FEI_SIGMA} for this fluid at ${T_REF} Tc. On this flat slab that
leaves the vapor ${percent(feiAt(T_REF))} from Maxwell, and further off at lower temperatures:

${
    table(
      ["T/Tc", `ρv against Maxwell, σ = ${FEI_SIGMA}`, `σ = ${SIGMA}`],
      T_SWEEP.map((t, k) => [
        t,
        percent(feiByTemperature[k].rhoV / feiByTemperature[k].maxwellV - 1),
        percent(byTemperature[k].rhoV / byTemperature[k].maxwellV - 1),
      ]),
    )
  }

The paper does not say how its value was tuned. Theory and simulation agree that ${FEI_SIGMA}
is too low for a flat interface (the table above); Li, Luo & Li 2013 themselves use σ = 0.11
and 0.114 in their own tests, with another equation of state.

## Not covered here

- Curved interfaces (the Laplace law, surface tension, spurious currents) and mass drift: the
  [static droplet](static-droplet.md) page.
- A temperature that varies across the grid: [pressure and temperature](saturation.md). Here it
  is one value for the whole box.
- Lower viscosities, and below ${T_SWEEP[0]} Tc.
`;

  /** @param {number} t @returns {number} vapor error at Fei's sigma */
  function feiAt(t) {
    const r = /** @type {Slab} */ (feiByTemperature.find((s) => s.t === t));
    return r.rhoV / r.maxwellV - 1;
  }

  const { Tc } = criticalPoint(PAPERS_FLUID);
  const dome = Array.from({ length: 71 }, (_, k) => 0.63 + 0.005 * k).map((t) => ({
    t,
    ...coexistence(t * Tc, PAPERS_FLUID),
  }));
  /** @type {import("./approved.js").Numbers} what the guard compares with the last approved run */
  const numbers = {
    "liquid density from Maxwell": { error: Math.abs(errL), mark: LIQUID_MARK },
    "vapor density from Maxwell": { error: Math.abs(errV), mark: VAPOR_MARK },
    "settled: last change": { error: Math.abs(ref.change), mark: SETTLED, rounding: true },
  };
  const moved = await writeReport("flat-slab", md, {
    "flat-slab-profile": {
      title: `Density across the slab at ${T_REF} Tc`,
      xLabel: "z (cells)",
      yLabel: "density ρ",
      series: [
        { name: "simulated", style: "dots", points: ref.profile.map((r, z) => [z, r]) },
        {
          name: "Maxwell liquid",
          style: "line",
          points: [[0, ref.maxwellL], [DIMS.nz, ref.maxwellL]],
        },
        {
          name: "Maxwell vapor",
          style: "line",
          points: [[0, ref.maxwellV], [DIMS.nz, ref.maxwellV]],
        },
      ],
    },
    "flat-slab-coexistence": {
      title: `Coexistence densities, simulated (σ = ${SIGMA}) and Maxwell`,
      xLabel: "density ρ",
      yLabel: "T / Tc",
      logX: true,
      series: [
        { name: "Maxwell liquid", style: "line", points: dome.map((r) => [r.rhoL, r.t]) },
        { name: "Maxwell vapor", style: "line", points: dome.map((r) => [r.rhoV, r.t]) },
        {
          name: "simulated",
          style: "dots",
          points: byTemperature.flatMap((r) => [[r.rhoL, r.t], [r.rhoV, r.t]]),
        },
      ],
    },
    "flat-slab-sigma": {
      title: `Vapor density against Maxwell at ${T_REF} Tc`,
      xLabel: "σ",
      yLabel: "ρv error (%)",
      series: [
        {
          name: "simulated",
          style: "dots",
          points: bySigma.map((r) => [r.sigma, 100 * (r.rhoV / r.maxwellV - 1)]),
        },
        {
          name: "mechanical stability (theory)",
          style: "line",
          points: predicted.map((r) => [r.sigma, 100 * r.errV]),
        },
        { name: "Maxwell", style: "line", points: [[first.sigma, 0], [last.sigma, 0]] },
      ],
    },
  }, numbers);

  const failed = [
    ...(passL ? [] : [`liquid density ${percent(errL)} from Maxwell`]),
    ...(passV ? [] : [`vapor density ${percent(errV)} from Maxwell`]),
    ...(settled ? [] : [`the slab was still changing by ${ref.change.toExponential(1)}`]),
  ];
  if (failed.length > 0) throw new Error(`outside the pass marks: ${failed.join(", ")}`);
  failIfMoved(moved);
});
