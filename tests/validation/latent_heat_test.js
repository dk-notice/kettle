// The latent-heat term of the temperature update, -(T / rho cv)(dp/dT) div u (Li et al. 2015,
// Eq. 16; step 7b2): fluid that expands cools and fluid that is squeezed warms, which is what
// makes evaporating cost heat and condensing give it back. Four checks. On the CPU, the latent
// heat the term gives from liquid to vapor against Clausius-Clapeyron. On the GPU, with the
// simulation's own kernels as createHeatedFluid couples them: a sound wave in liquid and in
// vapor, whose squeezed parts must warm by the thermodynamic amount; a sealed, insulated box of
// liquid and vapor whose vapor is given a known heat, where energy says how much must evaporate
// (or condense) and where the temperature must end; and a droplet at rest, where the heat the
// model's spurious currents make is measured. Writes docs/validation/latent-heat.md for the
// engineer reviewing the physics.
//
// References: Clausius-Clapeyron, dp_sat/dT = L / (T (v_v - v_l)), with the saturation curve of
// the Maxwell construction (src/physics/maxwell.js); the entropy balance of a fluid with a
// constant cv, cv dT = -T (dp/dT) dv along a parcel when no heat is conducted to it.
//
// Pass marks are proposed (docs/testing.md, "Opt-in tests"): the term's latent heat within 0.1%
// of Clausius-Clapeyron's from 0.80 to 0.95 Tc; the warming of a sound wave within 5% of
// thermodynamics' in liquid and in vapor; in the sealed box, the temperature's change and the
// vapor's gain of mass within 5% of the energy balance's (research/validation.md proposes 5%
// for an energy balance). The droplet's false heat is reported without a mark: step 7c proposes
// one.
//
// Takes about 30 seconds on the M4 Max, nearly all of it the droplet's 40,000 steps at 96³.

import { omegaFor } from "../../src/physics/cascaded.js";
import { Q } from "../../src/physics/d3q19.js";
import { coexistence } from "../../src/physics/maxwell.js";
import { criticalPoint, heatOfExpansion, PAPERS_FLUID } from "../../src/physics/peng_robinson.js";
import { SIGMA } from "../../src/physics/pseudopotential.js";
import { cascadedEquilibrium } from "../../src/reference/collide_stream.js";
import { createHeatedFluid } from "../../src/sim/heated_fluid.js";
import { readFloats } from "../../src/sim/readback.js";
import { failIfMoved, table, writeReport } from "./report.js";

/** Pass marks, proposed (step 7b2). */
const CLAUSIUS_MARK = 1e-3;
const WAVE_MARK = 0.05;
const BOX_MARK = 0.05;

const FLUID = PAPERS_FLUID;
const { Tc } = criticalPoint(FLUID);
/** The temperature the kettle boils at, and what the GPU holds every temperature here less. */
const T0 = 0.86 * Tc;
/** T/Tc of the Clausius-Clapeyron check, as the pressure-and-temperature suite's slabs. */
const T_SWEEP = [0.8, 0.86, 0.9, 0.92, 0.95];
/** Li et al. 2015's specific heat. */
const CV = 6;
/** Fei et al. 2020, Sec. III, as the flat-slab suite. */
const NU = 0.1;
const RATES = { bulk: 0.8, third: 1.2, fourth: 1.2 };
const FLOW = {
  omega: omegaFor(NU),
  rates: RATES,
  phase: { fluid: FLUID, temperature: T0, sigma: SIGMA },
};
// The wave and the box vary along z only: a column 4 cells by 4 across, 16 cells a layer, is
// enough for the force's neighbours.
const ACROSS = 16;

/**
 * @param {GPUDevice} device
 * @param {{ encode: (pass: GPUComputePassEncoder, count: number) => void }} run
 * @param {number} count
 */
function advance(device, run, count) {
  for (let done = 0; done < count; done += 250) {
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    run.encode(pass, Math.min(250, count - done));
    pass.end();
    device.queue.submit([encoder.finish()]);
  }
}

/**
 * Populations at rest with the given density in each cell.
 * @param {number} cells @param {(n: number) => number} rho
 * @returns {Float32Array}
 */
function atRest(cells, rho) {
  const f = new Float32Array(cells * Q);
  for (let n = 0; n < cells; n++) {
    const eq = cascadedEquilibrium(rho(n), 0, 0, 0);
    for (let i = 0; i < Q; i++) f[i * cells + n] = eq[i];
  }
  return f;
}

/**
 * Density along z of a column 4 cells by 4 across, averaged across.
 * @param {Float32Array} f post-stream populations @param {number} nz
 * @returns {number[]}
 */
function profileOf(f, nz) {
  const cells = ACROSS * nz;
  const rho = new Array(nz).fill(0);
  for (let i = 0; i < Q; i++) {
    for (let n = 0; n < cells; n++) rho[Math.floor(n / ACROSS)] += f[i * cells + n] / ACROSS;
  }
  return rho;
}

/**
 * The latent heat at T by Clausius-Clapeyron, T (v_v - v_l) dp_sat/dT, the slope from the
 * Maxwell construction either side of T.
 * @param {number} T @returns {number}
 */
function clausiusClapeyron(T) {
  const h = 1e-4 * Tc, { rhoL, rhoV } = coexistence(T, FLUID);
  const slope = (coexistence(T + h, FLUID).pSat - coexistence(T - h, FLUID).pSat) / (2 * h);
  return T * (1 / rhoV - 1 / rhoL) * slope;
}

/**
 * The latent heat at T as the temperature update's term gives it: the integral of T dp/dT over
 * the volume from saturated liquid to saturated vapor, by Simpson's rule in ln v.
 * @param {number} T @returns {number}
 */
function termLatentHeat(T) {
  const { rhoL, rhoV } = coexistence(T, FLUID);
  const from = Math.log(1 / rhoL), to = Math.log(1 / rhoV);
  const steps = 2000, h = (to - from) / steps;
  let sum = 0;
  for (let k = 0; k <= steps; k++) {
    const v = Math.exp(from + k * h);
    sum += (k === 0 || k === steps ? 1 : k % 2 ? 4 : 2) * heatOfExpansion(1 / v, T, FLUID) * v;
  }
  return sum * h / 3;
}

/**
 * A sound wave in one phase: fluid at rest at T0 with a ripple in its density along z, left to
 * slosh. Nearly no heat is conducted, so each part's temperature follows its density:
 * dT = T (dp/dT) / (cv rho²) drho. The slope of temperature against density, fitted over every
 * cell at 58 moments, against that.
 * @param {GPUDevice} device
 * @param {{ name: string, rho: number, ripple: number }} phase
 */
async function soundWave(device, { name, rho: rho0, ripple }) {
  const nz = 64, cells = ACROSS * nz;
  const start = (/** @type {number} */ z) =>
    rho0 * (1 + ripple * Math.cos(2 * Math.PI * (z + 0.5) / nz));
  const fluid = await createHeatedFluid(device, { nx: 4, ny: 4, nz }, "esoteric-pull", {
    flow: FLOW,
    // Next to no conduction: over the run the papers' 0.028 would carry off 5% of the vapor's
    // warming.
    conduction: { cv: CV, lambda: 1e-6 },
  });
  fluid.upload(
    atRest(cells, (n) => start(Math.floor(n / ACROSS))),
    new Float32Array(cells).fill(T0),
  );
  const expected = heatOfExpansion(rho0, T0, FLUID) / (CV * rho0 * rho0);
  let sxy = 0, sxx = 0, largest = 0;
  /** @type {Array<[number, number]>} */
  let points = [];
  // Every 7 steps, so the moments fall all round the wave's swing.
  advance(device, fluid, 14);
  for (let k = 0; k < 58; k++) {
    advance(device, fluid, 7);
    const rho = profileOf(await fluid.lattice.read(), nz);
    const t = await fluid.heat.read();
    /** @type {Array<[number, number]>} */
    const now = [];
    let swing = 0;
    for (let z = 0; z < nz; z++) {
      const dRho = rho[z] - start(z), dT = t[z * ACROSS] - T0;
      sxy += dRho * dT;
      sxx += dRho * dRho;
      swing = Math.max(swing, Math.abs(dRho));
      now.push([dRho / rho0, dT / Tc]);
    }
    // For the chart: the moment the density had moved furthest.
    if (swing > largest) [largest, points] = [swing, now];
  }
  fluid.destroy();
  const slope = sxy / sxx;
  const reach = Math.max(...points.map(([x]) => Math.abs(x)));
  return {
    name,
    rho0,
    ripple,
    slope,
    expected,
    error: Math.abs(slope / expected - 1),
    points,
    line: /** @type {Array<[number, number]>} */ ([-reach, reach].map((x) => [
      x,
      expected * x * rho0 / Tc,
    ])),
  };
}

/** The sealed box: its length, its liquid's thickness, and the steps it settles and runs. */
const BOX = { nz: 64, liquid: 16, settle: 20000, steps: 20000, every: 1000 };
/** One diffusivity, 0.15, in liquid and vapor, so the box comes to one temperature in thousands
 * of steps: the float32 mass drift at an interface (docs/features/liquid-vapor-force.md, "Known
 * limits") grows with the steps, and the conduction itself is the conduction suite's to check. */
const BOX_HEAT = { cv: CV, lambdaPerRho: 0.9 };

/**
 * A slab of liquid in its vapor in a box with no walls, so no heat or mass leaves, settled at T0;
 * then the vapor's temperature is changed by `dT` Tc (a known heat, added or taken) and the box
 * left to come to one temperature. With latent heat, liquid evaporates into warmed vapor, or
 * vapor condenses when it was cooled, and the temperature ends far nearer T0 than the heat alone
 * would leave it.
 * @param {GPUDevice} device
 * @param {{ name: string, dT: number, latentHeat: boolean }} run
 */
async function sealedBox(device, { name, dT, latentHeat }) {
  const { nz, liquid } = BOX, cells = ACROSS * nz;
  const dims = { nx: 4, ny: 4, nz };
  const maxwell = coexistence(T0, FLUID);
  /** How far a height is outside the liquid's surface (negative inside). @param {number} z */
  const outside = (z) => Math.abs(z + 0.5 - nz / 2) - liquid / 2;
  /** @param {boolean} on */
  const make = (on) =>
    createHeatedFluid(device, dims, "esoteric-pull", {
      flow: FLOW,
      conduction: BOX_HEAT,
      latentHeat: on,
    });
  // Settled without latent heat, so the box starts at T0 exactly and at rest.
  const settler = await make(false);
  settler.upload(
    atRest(cells, (n) =>
      0.5 * (maxwell.rhoL + maxwell.rhoV) -
      0.5 * (maxwell.rhoL - maxwell.rhoV) * Math.tanh(2 * outside(Math.floor(n / ACROSS)) / 5)),
    new Float32Array(cells).fill(T0),
  );
  advance(device, settler, BOX.settle);
  const settled = await settler.lattice.read();
  settler.destroy();

  const fluid = await make(latentHeat);
  // The vapor's temperature changed, from 8 cells outside the liquid's surface on, so the liquid
  // and the interface start as they settled.
  const startT = new Float32Array(cells);
  for (let n = 0; n < cells; n++) {
    startT[n] = T0 + dT * Tc * 0.5 * (1 + Math.tanh((outside(Math.floor(n / ACROSS)) - 8) / 2));
  }
  fluid.upload(settled, startT);
  const state = async () => {
    const rho = profileOf(await fluid.lattice.read(), nz);
    const t = await fluid.heat.read();
    const T = rho.map((_, z) => t[z * ACROSS]);
    const mass = rho.reduce((s, r) => s + r, 0);
    // Bulk densities: the 4 cells in the liquid's middle, and the 4 furthest from it.
    const rhoL = (rho[nz / 2 - 2] + rho[nz / 2 - 1] + rho[nz / 2] + rho[nz / 2 + 1]) / 4;
    const rhoV = (rho[0] + rho[1] + rho[nz - 2] + rho[nz - 1]) / 4;
    // The vapor's mass: its density over the volume the liquid leaves it, the two volumes
    // found from the total mass (Gibbs' dividing surface).
    const vaporMass = rhoV * (rhoL * nz - mass) / (rhoL - rhoV);
    const heat = rho.reduce((s, r, z) => s + r * CV * T[z], 0);
    return {
      mass,
      rhoL,
      rhoV,
      vaporMass,
      heat,
      /** The temperature the fluid's heat would give it if shared out evenly. */
      mean: heat / (CV * mass),
      spread: Math.max(...T) - Math.min(...T),
    };
  };
  const start = await state();
  /** @type {Array<[number, number]>} */
  const history = [[0, (start.mean - T0) / Tc]];
  let end = start;
  for (let done = BOX.every; done <= BOX.steps; done += BOX.every) {
    advance(device, fluid, BOX.every);
    end = await state();
    history.push([done, (end.mean - T0) / Tc]);
  }
  fluid.destroy();

  // What energy says, from the starting state alone. The box ends at one temperature T_f, its
  // liquid and vapor at the densities they started at moved by as much as Maxwell's move from
  // T0 to T_f, with its mass and volume kept. Along every parcel cv dT = -T (dp/dT) dv + the
  // heat conducted to it, and none leaves the box, so the heat the fluid gives up in cooling to
  // T_f is the heat its changes of volume take: the latent heat of what evaporates, and the
  // liquid's and the vapor's own swelling or squeezing. T dp/dT is taken midway between T0 and
  // T_f: the two differ by 0.2% Tc.
  const at0 = coexistence(T0, FLUID);
  /** @param {number} Tf */
  const balance = (Tf) => {
    const atF = coexistence(Tf, FLUID);
    const rhoL = start.rhoL + atF.rhoL - at0.rhoL, rhoV = start.rhoV + atF.rhoV - at0.rhoV;
    const vaporMass = rhoV * (rhoL * nz - start.mass) / (rhoL - rhoV);
    const evaporated = vaporMass - start.vaporMass, Tm = 0.5 * (T0 + Tf);
    const taken = clausiusClapeyron(Tm) * evaporated +
      (start.mass - start.vaporMass) * heatOfExpansion(0.5 * (start.rhoL + rhoL), Tm, FLUID) *
        (1 / rhoL - 1 / start.rhoL) +
      start.vaporMass * heatOfExpansion(0.5 * (start.rhoV + rhoV), Tm, FLUID) *
        (1 / rhoV - 1 / start.rhoV);
    return { evaporated, short: start.heat - CV * start.mass * Tf - taken };
  };
  // Hotter ends leave less heat over: bisect for the temperature that leaves none.
  let lo = T0 - 0.05 * Tc, hi = T0 + 0.05 * Tc;
  for (let k = 0; k < 60; k++) {
    const mid = 0.5 * (lo + hi);
    if (balance(mid).short > 0) lo = mid;
    else hi = mid;
  }
  const predicted = { rise: (lo - T0) / Tc, evaporated: balance(lo).evaporated };
  const rise = (end.mean - T0) / Tc, evaporated = end.vaporMass - start.vaporMass;
  return {
    name,
    dT,
    latentHeat,
    start,
    end,
    history,
    predicted,
    rise,
    evaporated,
    /** Where the heat alone would leave the temperature, with nothing evaporating. */
    riseOfHeatAlone: (start.mean - T0) / Tc,
    riseError: Math.abs(rise / predicted.rise - 1),
    evaporatedError: Math.abs(evaporated / predicted.evaporated - 1),
    massChange: end.mass / start.mass - 1,
    spread: end.spread / Tc,
  };
}

/** The droplet: its box, starting radius, and the steps it settles and then runs. */
const DROPLET = { n: 96, radius: 24, settle: 20000, steps: 20000, every: 4000 };
/** Li et al. 2015's conductivity, one value for liquid and vapor, with their specific heat. */
const PAPERS_HEAT = { cv: CV, lambda: 0.028 };

/**
 * A droplet at rest in its vapor, settled at T0 without latent heat, then run with it from T0
 * everywhere. Nothing should change. But the model's spurious currents carry fluid through the
 * droplet's surface, out in some directions and in in others, and with latent heat fluid that
 * crosses takes heat or gives it: false heat, which conduction must carry away.
 * @param {GPUDevice} device
 */
async function stillDroplet(device) {
  const { n: N, radius } = DROPLET, cells = N ** 3;
  const dims = { nx: N, ny: N, nz: N };
  const maxwell = coexistence(T0, FLUID);
  /** @param {boolean} on */
  const make = (on) =>
    createHeatedFluid(device, dims, "esoteric-pull", {
      flow: FLOW,
      conduction: PAPERS_HEAT,
      latentHeat: on,
    });
  const settler = await make(false);
  settler.upload(
    atRest(cells, (n) => {
      const x = n % N, y = Math.floor(n / N) % N, z = Math.floor(n / (N * N));
      const d = Math.hypot(x + 0.5 - N / 2, y + 0.5 - N / 2, z + 0.5 - N / 2) - radius;
      return 0.5 * (maxwell.rhoL + maxwell.rhoV) -
        0.5 * (maxwell.rhoL - maxwell.rhoV) * Math.tanh(2 * d / 5);
    }),
    new Float32Array(cells).fill(T0),
  );
  advance(device, settler, DROPLET.settle);
  const settled = await settler.lattice.read();
  settler.destroy();

  const fluid = await make(true);
  fluid.upload(settled, new Float32Array(cells).fill(T0));
  const samples = [];
  /** @type {Float32Array} */
  let t = new Float32Array(0);
  /** @type {Float32Array} */
  let flow = new Float32Array(0);
  for (let done = DROPLET.every; done <= DROPLET.steps; done += DROPLET.every) {
    advance(device, fluid, DROPLET.every);
    t = await fluid.heat.read();
    flow = await readFloats(device, /** @type {GPUBuffer} */ (fluid.lattice.flow));
    let coldest = 0, hottest = 0, coldAt = 0, hotAt = 0, heat = 0, mass = 0, fastest = 0;
    let liquidCells = 0;
    for (let n = 0; n < cells; n++) {
      const rho = flow[4 * n + 3], d = (t[n] - T0) / Tc;
      if (d < coldest) [coldest, coldAt] = [d, n];
      if (d > hottest) [hottest, hotAt] = [d, n];
      heat += rho * d;
      mass += rho;
      fastest = Math.max(fastest, Math.hypot(flow[4 * n], flow[4 * n + 1], flow[4 * n + 2]));
      if (rho > 0.5 * (maxwell.rhoL + maxwell.rhoV)) liquidCells++;
    }
    samples.push({
      step: done,
      coldest,
      hottest,
      coldDensity: flow[4 * coldAt + 3],
      hotDensity: flow[4 * hotAt + 3],
      mean: heat / mass,
      fastest,
      radius: Math.cbrt(3 * liquidCells / (4 * Math.PI)),
    });
  }
  fluid.destroy();
  // The temperature outwards from the centre at the end, along an axis and along a body
  // diagonal, for the chart.
  /** @type {Array<[number, number]>} */
  const axis = [];
  /** @type {Array<[number, number]>} */
  const diagonal = [];
  const c = N / 2;
  for (let k = 0; k < N / 2; k++) {
    axis.push([k + 0.5, (t[c + k + N * (c + N * c)] - T0) / Tc]);
    if (k * Math.sqrt(3) < N / 2) {
      diagonal.push([(k + 0.5) * Math.sqrt(3), (t[c + k + N * (c + k + N * (c + k))] - T0) / Tc]);
    }
  }
  return { samples, axis, diagonal, last: samples[samples.length - 1] };
}

Deno.test("Latent heat: the term's latent heat is Clausius-Clapeyron's, a sound wave warms where it is squeezed, and a sealed box evaporates and condenses what its energy allows", async () => {
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error("no WebGPU adapter");
  const device = await adapter.requestDevice();

  const clausius = T_SWEEP.map((t) => {
    const term = termLatentHeat(t * Tc), exact = clausiusClapeyron(t * Tc);
    return { t, term, exact, error: Math.abs(term / exact - 1) };
  });
  const waves = [
    await soundWave(device, { name: "Liquid", rho: 6.5, ripple: 1e-3 }),
    await soundWave(device, { name: "Vapor", rho: 0.38, ripple: 1e-3 }),
  ];
  const boxes = [
    await sealedBox(device, { name: "Vapor warmed", dT: 0.05, latentHeat: true }),
    await sealedBox(device, { name: "Vapor cooled", dT: -0.05, latentHeat: true }),
  ];
  const without = await sealedBox(device, { name: "Vapor warmed", dT: 0.05, latentHeat: false });
  const droplet = await stillDroplet(device);
  device.destroy();

  const pct = (/** @type {number} */ v, digits = 2) => `${(100 * v).toFixed(digits)}%`;
  const verdict = (/** @type {boolean} */ ok) => (ok ? "pass" : "**fail**");
  const signed = (/** @type {number} */ v, digits = 5) =>
    `${v < 0 ? "−" : "+"}${Math.abs(v).toFixed(digits)}`;
  /** @type {Array<[number, number]>} */
  const curve = [];
  for (let t = 0.78; t < 0.9601; t += 0.01) curve.push([t, clausiusClapeyron(t * Tc)]);
  const steps = (/** @type {number} */ n) => n.toLocaleString("en-US");

  const md = `# Latent heat

Step 7b2's validation of the latent-heat term of the temperature update,
−(T/ρc_v)(∂p/∂T)_ρ ∇·u (Li et al. 2015, Eq. 16): fluid that expands cools and fluid that is
squeezed warms, by what the equation of state says. Liquid turning to vapor expands
${(coexistence(T0, FLUID).rhoL / coexistence(T0, FLUID).rhoV).toFixed(0)}-fold at 0.86 Tc, so
evaporating takes heat and condensing gives it back: the latent heat. The kernels are the
simulation's own (Esoteric Pull, the cascaded collision, the Peng-Robinson force, the
finite-difference temperature), coupled as the simulation couples them. Written by
\`tests/validation/latent_heat_test.js\` (\`scripts/test.sh validation\`); all values in lattice
units, temperatures as shares of the critical temperature Tc.

## Summary

The pass marks are proposed (step 7b2), for the engineer reviewing the physics to approve.

${
    table(
      ["Test", "Found", "Pass mark (proposed)", "Result"],
      [
        ...clausius.map((c) => [
          `Latent heat at ${c.t} Tc, the term against Clausius-Clapeyron`,
          `${c.error.toExponential(1)} apart`,
          "within 0.1%",
          verdict(c.error < CLAUSIUS_MARK),
        ]),
        ...waves.map((w) => [
          `Sound wave in ${w.name.toLowerCase()}: warming where squeezed`,
          `${pct(w.error)} from thermodynamics'`,
          "within 5%",
          verdict(w.error < WAVE_MARK),
        ]),
        ...boxes.flatMap((b) => [
          [
            `Sealed box, ${b.name.toLowerCase()}: the temperature's change`,
            `${pct(b.riseError)} from the energy balance's`,
            "within 5%",
            verdict(b.riseError < BOX_MARK),
          ],
          [
            `Sealed box, ${b.name.toLowerCase()}: mass ${b.dT > 0 ? "evaporated" : "condensed"}`,
            `${pct(b.evaporatedError)} from the energy balance's`,
            "within 5%",
            verdict(b.evaporatedError < BOX_MARK),
          ],
        ]),
        [
          "Droplet at rest: false heat from spurious currents",
          `temperature up to ${
            pct(Math.max(-droplet.last.coldest, droplet.last.hottest), 1)
          } of Tc off at its surface`,
          "none (step 7c proposes one)",
          "reported",
        ],
      ],
    )
  }

## The term's latent heat against Clausius-Clapeyron

No simulation: the equation of state alone, on the CPU. A unit of fluid that expands at a fixed
temperature takes up the heat T(∂p/∂T)_ρ for each unit its volume grows by; that is the factor
of the term. Added up over the volume from saturated liquid to saturated vapor it is the latent
heat the term gives. Clausius-Clapeyron gives the latent heat another way, from the slope of
the saturation pressure: L = T (v_v − v_l) dp_sat/dT, the slope taken from the Maxwell
construction. The two share only the pressure itself; a slip in the term's temperature
derivative, its sign or its factor of T would part them.

![Latent heat against temperature](latent-heat-clausius.svg)

${
    table(
      ["T/Tc", "From the term", "Clausius-Clapeyron", "Difference"],
      clausius.map((c) => [c.t, c.term.toFixed(6), c.exact.toFixed(6), c.error.toExponential(1)]),
    )
  }

## A sound wave: squeezed fluid warms

One phase at rest at 0.86 Tc in a box ${64} cells long, with a ripple of 0.1% in its density
along the box, left to slosh as a sound wave. Almost no heat is conducted (conductivity
10⁻⁶), so each part's temperature must follow its own density: dT = T(∂p/∂T)_ρ/(c_v ρ²) dρ.
The temperature's change is fitted against the density's over every cell at ${58} moments
through the first ${14 + 58 * 7} steps, and the slope compared. This is the term in fluid of
one phase, with no interface.

![Temperature against density in a sound wave](latent-heat-wave.svg)

${
    table(
      ["Fluid", "Density", "Slope dT/dρ", "Thermodynamics'", "Difference"],
      waves.map((w) => [
        w.name,
        w.rho0,
        w.slope.toExponential(4),
        w.expected.toExponential(4),
        pct(w.error),
      ]),
    )
  }

The chart shows each wave at the moment its density had moved furthest.

## A sealed box: how much evaporates

A slab of liquid ${BOX.liquid} cells thick in its vapor, in a box ${BOX.nz} cells long with no
walls (it wraps round), so no heat and no mass leave. It is settled at 0.86 Tc for
${
    steps(BOX.settle)
  } steps with latent heat off, so it starts at that temperature exactly. Then the vapor's temperature is changed by 0.05 Tc, from 8 cells
outside the liquid's surface on: a known heat, added or taken away. The box is run
${steps(BOX.steps)} steps, with one diffusivity of ${BOX_HEAT.lambdaPerRho / CV} so it comes to
one temperature in that time.

Warmed vapor heats the liquid's surface, liquid evaporates, and that takes heat: the box ends
much nearer 0.86 Tc than the added heat alone would leave it. Cooled vapor does the reverse.
Where it must end follows from energy, worked out from the starting state alone: along every
bit of fluid c_v dT = −T(∂p/∂T)_ρ dv plus the heat conducted to it, and no heat leaves the box,
so the heat the fluid gives up in coming to its end temperature is the heat its changes of
volume take: the latent heat (Clausius-Clapeyron's) of what evaporates, and the liquid's and
the vapor's own swelling or squeezing as their saturation densities move (Maxwell's). The mass
evaporated is the gain of the vapor's mass, its density times the volume the liquid leaves it.

![Temperature of the sealed box](latent-heat-box.svg)

${
    table(
      [
        "Run",
        "Heat alone would move the temperature by",
        "It moved by",
        "Energy balance",
        "Difference",
        "Vapor's mass changed by",
        "Energy balance",
        "Difference",
      ],
      boxes.map((b) => [
        b.name,
        `${signed(b.riseOfHeatAlone)} Tc`,
        `${signed(b.rise)} Tc`,
        `${signed(b.predicted.rise)} Tc`,
        pct(b.riseError),
        signed(b.evaporated, 4),
        signed(b.predicted.evaporated, 4),
        pct(b.evaporatedError),
      ]),
    )
  }

The vapor's mass is ${boxes[0].start.vaporMass.toFixed(2)} at the start, of
${boxes[0].start.mass.toFixed(2)} in the box (per unit of the box's cross-section).

${
    table(
      [
        "Run",
        "Temperature's spread at the end",
        "Total mass's change",
        "Liquid density, start to end",
        "Vapor density, start to end",
      ],
      [...boxes, without].map((b) => [
        b.latentHeat ? b.name : `${b.name}, latent heat off`,
        `${b.spread.toExponential(1)} Tc`,
        b.massChange.toExponential(1),
        `${b.start.rhoL.toFixed(4)} to ${b.end.rhoL.toFixed(4)}`,
        `${b.start.rhoV.toFixed(5)} to ${b.end.rhoV.toFixed(5)}`,
      ]),
    )
  }

With the term switched off the same warmed box ends ${signed(without.rise)} Tc from where it
started, the whole of the added heat, and its vapor gains ${without.evaporated.toFixed(4)}:
${(without.evaporated / boxes[0].evaporated).toFixed(1)} times as much liquid evaporates, for
free.

The total mass changes a little: the float32 drift at an interface, on the
[static-droplet page](static-droplet.md). It is why the box is small and the run short, and it
is a part of the differences above: mass that goes missing takes its heat with it.

## A droplet at rest: false heat

A droplet in its vapor in a ${DROPLET.n}³ box at 0.86 Tc, started ${DROPLET.radius} cells in
radius and settled ${steps(DROPLET.settle)} steps without latent heat. Then latent heat is
switched on, from 0.86 Tc everywhere, with the papers' conductivity (${PAPERS_HEAT.lambda}, one
value for liquid and vapor) for ${steps(DROPLET.steps)} steps. Nothing should change.

But round a droplet the model's fluid is never quite still: the spurious currents of the
[static-droplet page](static-droplet.md). They cross the droplet's surface, outwards in some
directions and inwards in others. With latent heat, fluid that crosses outwards expands and
takes heat, and fluid that crosses inwards gives it, so the surface is cooled in places and
warmed in others until conduction carries the difference away. This is false heat: it comes
from the currents, not from the physics. On a flat surface, as in the sealed box, the currents
are hundreds of times weaker and it does not show.

![Temperature outwards from the droplet's centre](latent-heat-droplet.svg)

${
    table(
      [
        "Step",
        "Coldest cell",
        "its density",
        "Hottest cell",
        "its density",
        "Mean temperature",
        "Fastest current",
        "Droplet's radius",
      ],
      droplet.samples.map((s) => [
        steps(s.step),
        `${signed(s.coldest, 4)} Tc`,
        s.coldDensity.toFixed(2),
        `${signed(s.hottest, 4)} Tc`,
        s.hotDensity.toFixed(2),
        `${signed(s.mean, 6)} Tc`,
        s.fastest.toExponential(2),
        s.radius.toFixed(2),
      ]),
    )
  }

The coldest and hottest cells sit inside the surface (their densities lie between the vapor's
and the liquid's), along the box's diagonals, where the currents are strongest. The false
temperatures reach their size within the first ${steps(DROPLET.every)} steps and then hold. The
mean temperature (weighted by mass) drifts slowly. No pass mark is set here: the plan leaves a
mark for the heat spurious currents carry to step 7c, which this measurement is for.

## Not covered here

- A liquid-vapor interface that moves through a temperature gradient at a rate theory gives
  (an evaporating droplet's D² law): step 7c.
- Whether explicit Euler stepping is enough once the flow is fast: step 7c.
- Latent heat at a heated wall, and bubbles that heat keeps open: steps 7d and 8.
`;

  /** @type {import("./approved.js").Numbers} what the guard compares with the last approved run */
  const numbers = {
    ...Object.fromEntries(
      clausius.map((c) => [
        `latent heat at ${c.t} Tc: the term against Clausius-Clapeyron`,
        { error: c.error, mark: CLAUSIUS_MARK, rounding: true },
      ]),
    ),
    ...Object.fromEntries(
      waves.map((w) => [
        `sound wave in ${w.name.toLowerCase()}: warming`,
        { error: w.error, mark: WAVE_MARK },
      ]),
    ),
    ...Object.fromEntries(
      boxes.flatMap((b) => [
        [`sealed box, ${b.name.toLowerCase()}: temperature`, {
          error: b.riseError,
          mark: BOX_MARK,
        }],
        [`sealed box, ${b.name.toLowerCase()}: mass`, {
          error: b.evaporatedError,
          mark: BOX_MARK,
        }],
      ]),
    ),
  };
  const moved = await writeReport("latent-heat", md, {
    "latent-heat-clausius": {
      title: "Latent heat against temperature",
      xLabel: "T / Tc",
      yLabel: "latent heat",
      series: [
        {
          name: "from the term",
          style: "dots",
          points: clausius.map((c) => [c.t, c.term]),
        },
        { name: "Clausius-Clapeyron", style: "line", points: curve },
      ],
    },
    "latent-heat-wave": {
      title: "A sound wave: temperature against density, each as its change",
      xLabel: "change of density / density",
      yLabel: "change of temperature / Tc",
      series: waves.flatMap((w) => [
        {
          name: `simulation, ${w.name.toLowerCase()}`,
          style: /** @type {const} */ ("dots"),
          points: w.points,
        },
        {
          name: `thermodynamics, ${w.name.toLowerCase()}`,
          style: /** @type {const} */ ("line"),
          points: w.line,
        },
      ]),
    },
    "latent-heat-box": {
      title: "Sealed box, vapor warmed: mean temperature above 0.86 Tc",
      xLabel: "step",
      yLabel: "(T − 0.86 Tc) / Tc",
      series: [
        { name: "with latent heat", style: "dots", points: boxes[0].history },
        { name: "latent heat off", style: "dots", points: without.history },
        {
          name: "energy balance",
          style: "line",
          points: [[0, boxes[0].predicted.rise], [BOX.steps, boxes[0].predicted.rise]],
        },
      ],
    },
    "latent-heat-droplet": {
      title: `Droplet at rest after ${steps(DROPLET.steps)} steps: temperature off 0.86 Tc`,
      xLabel: "distance from the droplet's centre (cells)",
      yLabel: "(T − 0.86 Tc) / Tc",
      series: [
        { name: "along an axis", style: "line", points: droplet.axis },
        { name: "along a diagonal", style: "dots", points: droplet.diagonal },
      ],
    },
  }, numbers);

  for (const c of clausius) {
    if (!(c.error < CLAUSIUS_MARK)) {
      throw new Error(
        `latent heat at ${c.t} Tc: the term's is ${c.error} from Clausius-Clapeyron's; ` +
          "expected within 1e-3",
      );
    }
  }
  for (const w of waves) {
    if (!(w.error < WAVE_MARK)) {
      throw new Error(
        `sound wave in ${w.name.toLowerCase()}: warming ${pct(w.error)} off; expected within 5%`,
      );
    }
  }
  for (const b of boxes) {
    if (!(b.riseError < BOX_MARK && b.evaporatedError < BOX_MARK)) {
      throw new Error(
        `sealed box, ${b.name.toLowerCase()}: temperature ${pct(b.riseError)} and mass ` +
          `${pct(b.evaporatedError)} from the energy balance; expected within 5%`,
      );
    }
  }
  const worst = Math.max(-droplet.last.coldest, droplet.last.hottest);
  if (!(worst < 1)) throw new Error("the droplet's temperature was lost");
  failIfMoved(moved);
});
