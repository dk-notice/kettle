// The fluid feeling its temperature, on the GPU with the simulation's own kernels as
// createHeatedFluid couples them (step 7b1): the pressure of each cell from the cell's own
// temperature. Two checks. Flat slabs of liquid in vapor at five temperatures: the pressure they
// settle at against the equation of state's saturation curve, and their densities against the
// same slabs run with one temperature for the whole grid. And a fluid at rest between a hot and a
// cold wall, as vapor and as liquid: its pressure must be the same everywhere, so its density
// follows the equation of state along the temperature. Writes docs/validation/saturation.md for
// the engineer reviewing the physics.
//
// References: the Maxwell construction on Peng-Robinson (src/physics/maxwell.js) for the
// saturation pressure; for the fluid between walls, mechanical equilibrium, grad p = 0, with
// p = p_EOS(rho, T) (Yuan & Schaefer 2006).
//
// Pass marks are approved (engineer, 2026-12-19; step 7b1; docs/testing.md, "Opt-in tests";
// research/validation.md names the saturation curve as a check and gives no mark): saturation
// pressure within 2% from 0.80 to 0.95 Tc; the two paths' densities within 10⁻⁴ of each other;
// between the walls, every cell's density within 1% of the equation of state's at that cell's
// temperature and the gap's pressure.
//
// Run with the temperature's latent-heat term switched off (step 7b2 added it; its own suite is
// latent_heat_test.js), so nothing here evaporates or condenses because of heat: with it a slab
// warms and cools itself as it settles, and would no longer be at the temperature its pressure
// is compared at. This suite checks the pressure alone.
//
// Takes about 4 seconds on the M4 Max: ten slabs of 30,000 steps and two gaps of 30,000, all
// of a few thousand cells or fewer.

import { omegaFor } from "../../src/physics/cascaded.js";
import { Q } from "../../src/physics/d3q19.js";
import { coexistence } from "../../src/physics/maxwell.js";
import { criticalPoint, PAPERS_FLUID, pressure } from "../../src/physics/peng_robinson.js";
import { SIGMA } from "../../src/physics/pseudopotential.js";
import { cascadedEquilibrium } from "../../src/reference/collide_stream.js";
import { createCollideStream } from "../../src/sim/collide_stream.js";
import { createHeatedFluid } from "../../src/sim/heated_fluid.js";
import { HELD } from "../../src/sim/temperature.js";
import { failIfMoved, table, writeReport } from "./report.js";

/** Pass marks (step 7b1; approved by the engineer, 2026-12-19). */
const SATURATION_MARK = 0.02;
const PATHS_MARK = 1e-4;
const DENSITY_MARK = 0.01;

const FLUID = PAPERS_FLUID;
const { Tc } = criticalPoint(FLUID);
/** T/Tc of the slabs: the range a heated kettle spans, either side of the 0.86 Tc it boils at. */
const T_SWEEP = [0.8, 0.86, 0.9, 0.92, 0.95];
/** What the GPU holds the slabs' temperatures less: one value for all five, so most are far from
 * it and adding it back is exercised. */
const SLAB_REFERENCE = 0.86 * Tc;
/** Fei et al. 2020, Sec. III, as the flat-slab suite. */
const NU = 0.1;
const RATES = { bulk: 0.8, third: 1.2, fourth: 1.2 };
/** One diffusivity, 0.1, so the gaps settle in thousands of steps, not millions: the conduction
 * itself is the conduction suite's to check. */
const HEAT = { cv: 6, lambdaPerRho: 0.6 };
const STEPS = 30000;
// The fields vary along z only; 4 cells across is enough for the force's neighbours to wrap.
const ACROSS = 16;

/**
 * @param {GPUDevice} device
 * @param {{ encode: (pass: GPUComputePassEncoder, count: number) => void }} run
 * @param {number} count
 */
function advance(device, run, count) {
  for (let done = 0; done < count; done += 500) {
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    run.encode(pass, Math.min(500, count - done));
    pass.end();
    device.queue.submit([encoder.finish()]);
  }
}

/**
 * Density along z, averaged across.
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
 * Populations at rest with the given density at each height; nothing where `rho` gives 0.
 * @param {number} nz @param {(z: number) => number} rho
 * @returns {Float32Array}
 */
function atRest(nz, rho) {
  const cells = ACROSS * nz;
  const f = new Float32Array(cells * Q);
  for (let z = 0; z < nz; z++) {
    const r = rho(z);
    if (r === 0) continue;
    const eq = cascadedEquilibrium(r, 0, 0, 0);
    for (let k = 0; k < ACROSS; k++) {
      for (let i = 0; i < Q; i++) f[i * cells + z * ACROSS + k] = eq[i];
    }
  }
  return f;
}

/**
 * A flat slab of liquid in its vapor at t Tc, settled: its bulk densities, with the pressure
 * following a temperature field that holds t Tc in every cell, or with one temperature for the
 * grid.
 * @param {GPUDevice} device @param {number} t @param {boolean} field
 * @returns {Promise<{ rhoL: number, rhoV: number }>}
 */
async function slab(device, t, field) {
  const nz = 200;
  const dims = { nx: 4, ny: 4, nz };
  const temperature = t * Tc;
  const maxwell = coexistence(temperature, FLUID);
  // Liquid in the middle half of the box, from Maxwell's densities joined by a 5-cell tanh.
  const start = atRest(nz, (z) => {
    const fromSurface = Math.abs(z + 0.5 - nz / 2) - nz / 4;
    return 0.5 * (maxwell.rhoL + maxwell.rhoV) -
      0.5 * (maxwell.rhoL - maxwell.rhoV) * Math.tanh(2 * fromSurface / 5);
  });
  const flow = { omega: omegaFor(NU), rates: RATES };
  /** @type {Float32Array} */
  let f;
  if (field) {
    const fluid = await createHeatedFluid(device, dims, "esoteric-pull", {
      flow: { ...flow, phase: { fluid: FLUID, temperature: SLAB_REFERENCE, sigma: SIGMA } },
      conduction: HEAT,
      latentHeat: false,
    });
    fluid.upload(start, new Float32Array(ACROSS * nz).fill(temperature));
    advance(device, fluid, STEPS);
    f = await fluid.lattice.read();
    fluid.destroy();
  } else {
    const lattice = await createCollideStream(device, dims, "esoteric-pull", {
      ...flow,
      phase: { fluid: FLUID, temperature, sigma: SIGMA },
    });
    lattice.upload(start);
    advance(device, lattice, STEPS);
    f = await lattice.read();
    lattice.destroy();
  }
  const rho = profileOf(f, nz);
  /** @param {number} from the mean over a quarter of the box from here, wrapping round */
  const mean = (from) => {
    let sum = 0;
    for (let k = 0; k < nz / 4; k++) sum += rho[(from + k + nz) % nz];
    return sum / (nz / 4);
  };
  const rhoL = mean(3 * nz / 8), rhoV = mean(-nz / 8);
  if (!(rhoL > rhoV)) throw new Error(`the slab at ${t} Tc did not stay two-phase`);
  return { rhoL, rhoV };
}

/**
 * The density at which the equation of state gives pressure p at temperature T, on the branch
 * near `guess` (pressure rises with density on both the vapor and the liquid branch).
 * @param {number} p @param {number} T @param {number} guess
 * @returns {number}
 */
function densityAt(p, T, guess) {
  let a = 0.8 * guess, b = 1.2 * guess;
  if (!(pressure(a, T, FLUID) < p && pressure(b, T, FLUID) > p)) {
    throw new Error(`no density near ${guess} gives pressure ${p} at T = ${T}`);
  }
  for (let k = 0; k < 60; k++) {
    const m = 0.5 * (a + b);
    if (pressure(m, T, FLUID) < p) a = m;
    else b = m;
  }
  return 0.5 * (a + b);
}

/**
 * One phase at rest in a gap of H cells between a hot wall (the solid layer z = 0) and a cold one
 * (z = H + 1), started at one density throughout with the temperature falling in a straight line.
 * Settled, the pressure is the same at every height, so each cell's density is the equation of
 * state's at the cell's temperature and that pressure.
 * @param {GPUDevice} device
 * @param {object} gap
 * @param {string} gap.name @param {number} gap.rho the starting density
 * @param {number} gap.hot @param {number} gap.cold the walls' temperatures, as T/Tc
 */
async function between(device, { name, rho: rho0, hot, cold }) {
  const H = 32, nz = H + 2;
  const dims = { nx: 4, ny: 4, nz };
  const cells = ACROSS * nz;
  const solid = new Uint8Array(cells), T = new Float32Array(cells);
  for (let n = 0; n < cells; n++) {
    const z = Math.floor(n / ACROSS);
    if (z === 0 || z === H + 1) solid[n] = HELD;
    // The walls sit halfway to the first fluid cells, at z = 1/2 and z = H + 1/2.
    T[n] = Tc * (z === 0 ? hot : z === H + 1 ? cold : hot + (cold - hot) * (z - 0.5) / H);
  }
  const fluid = await createHeatedFluid(device, dims, "esoteric-pull", {
    flow: {
      omega: omegaFor(NU),
      rates: RATES,
      phase: { fluid: FLUID, temperature: 0.5 * (hot + cold) * Tc, sigma: SIGMA },
    },
    conduction: HEAT,
    solid,
    latentHeat: false,
  });
  fluid.upload(atRest(nz, (z) => (z === 0 || z === H + 1 ? 0 : rho0)), T);
  advance(device, fluid, STEPS - 5000);
  const before = profileOf(await fluid.lattice.read(), nz);
  advance(device, fluid, 5000);
  const rho = profileOf(await fluid.lattice.read(), nz);
  const t = await fluid.heat.read();
  fluid.destroy();
  const heights = Array.from({ length: H }, (_, k) => k + 1);
  const p = heights.map((z) => pressure(rho[z], t[z * ACROSS], FLUID));
  // The gap's pressure: the mean over its middle half, clear of the walls.
  const middle = p.slice(H / 4, 3 * H / 4);
  const pGap = middle.reduce((s, v) => s + v, 0) / middle.length;
  const exact = heights.map((z) => densityAt(pGap, t[z * ACROSS], rho[z]));
  const errors = heights.map((z, k) => Math.abs(rho[z] / exact[k] - 1));
  return {
    name,
    hot,
    cold,
    rho0,
    pGap,
    /** Largest density error over every cell, and over the cells 10 or more from a wall. */
    error: Math.max(...errors),
    inner: Math.max(...errors.slice(9, H - 9)),
    /** Largest departure of a cell's pressure from the gap's, as a share of it. */
    pressureOff: Math.max(...p.map((v) => Math.abs(v / pGap - 1))),
    change: Math.max(...heights.map((z) => Math.abs(rho[z] / before[z] - 1))),
    mass: heights.reduce((s, z) => s + rho[z], 0) / (H * rho0) - 1,
    points: heights.map((z) => /** @type {[number, number]} */ ([z, rho[z] / rho0])),
    line: heights.map((z, k) => /** @type {[number, number]} */ ([z, exact[k] / rho0])),
  };
}

Deno.test("Pressure and temperature: slabs settle on the saturation curve with each cell at its own temperature, and a fluid between a hot and a cold wall keeps one pressure", async () => {
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error("no WebGPU adapter");
  const device = await adapter.requestDevice();
  const slabs = [];
  for (const t of T_SWEEP) {
    const maxwell = coexistence(t * Tc, FLUID);
    const withField = await slab(device, t, true);
    const oneTemperature = await slab(device, t, false);
    // The pressure the slab settled at, read in its vapor: the liquid is so stiff that its
    // density to five digits still leaves its pressure uncertain by a few percent.
    const p = pressure(withField.rhoV, t * Tc, FLUID);
    slabs.push({
      t,
      ...withField,
      maxwell,
      p,
      error: Math.abs(p / maxwell.pSat - 1),
      paths: Math.max(
        Math.abs(withField.rhoL / oneTemperature.rhoL - 1),
        Math.abs(withField.rhoV / oneTemperature.rhoV - 1),
      ),
    });
  }
  const gaps = [
    await between(device, { name: "Vapor", rho: 0.25, hot: 0.96, cold: 0.86 }),
    await between(device, { name: "Liquid", rho: 7, hot: 0.86, cold: 0.8 }),
  ];
  device.destroy();

  const pct = (/** @type {number} */ v) => `${(100 * v).toFixed(3)}%`;
  const verdict = (/** @type {boolean} */ ok) => (ok ? "pass" : "**fail**");
  const worstPaths = Math.max(...slabs.map((s) => s.paths));
  // The saturation curve, for the chart: Maxwell's pressure from below the slabs to above them.
  /** @type {Array<[number, number]>} */
  const curve = [];
  for (let t = 0.78; t < 0.9601; t += 0.01) curve.push([t, coexistence(t * Tc, FLUID).pSat]);

  const md = `# Pressure and temperature

Step 7b1's validation of the fluid feeling its temperature: the pressure of every cell is
worked out from that cell's own temperature, read from the temperature field, where before the
whole grid shared one. The kernels are the simulation's own (Esoteric Pull, the cascaded
collision, the Peng-Robinson force, the finite-difference temperature), coupled as the
simulation couples them. Written by \`tests/validation/saturation_test.js\`
(\`scripts/test.sh validation\`); all values in lattice units.

The temperature's latent-heat term is switched off here, so nothing evaporates or condenses
because of heat and each slab stays at the temperature its pressure is compared at: this page
checks the pressure alone. The term has [a page of its own](latent-heat.md).

## Summary

The pass marks are approved (step 7b1; engineer, 2026-12-19).

${
    table(
      ["Test", "Found", "Pass mark (approved)", "Result"],
      [
        ...slabs.map((s) => [
          `Saturation pressure at ${s.t} Tc`,
          `${pct(s.error)} from the equation of state's`,
          "within 2%",
          verdict(s.error < SATURATION_MARK),
        ]),
        [
          "Slab densities, a temperature per cell against one for the grid",
          `within ${worstPaths.toExponential(1)} of each other`,
          "within 10⁻⁴",
          verdict(worstPaths < PATHS_MARK),
        ],
        ...gaps.map((g) => [
          `${g.name} between a hot and a cold wall: density`,
          `${pct(g.error)} at most from the equation of state's`,
          "within 1%",
          verdict(g.error < DENSITY_MARK),
        ]),
      ],
    )
  }

## Saturation pressure against temperature

A flat slab of liquid in its vapor in a box ${200} cells long, as on the
[flat-slab page](flat-slab.md), run ${STEPS.toLocaleString("en-US")} steps at each of
${T_SWEEP.length} temperatures. The temperature field holds the slab's temperature in every
cell; the GPU keeps it less a reference of 0.86 Tc, the same for all five, and adds the
reference back to work out the pressure. The pressure a slab settles at is read from its vapor's
density through the equation of state, and compared with the saturation pressure of the Maxwell
construction.

![Saturation pressure against temperature](saturation-curve.svg)

${
    table(
      [
        "T/Tc",
        "Liquid density",
        "Vapor density",
        "Pressure",
        "Maxwell's saturation pressure",
        "Difference",
        "Against one temperature for the grid",
      ],
      slabs.map((s) => [
        s.t,
        s.rhoL.toFixed(4),
        s.rhoV.toFixed(5),
        s.p.toFixed(6),
        s.maxwell.pSat.toFixed(6),
        pct(s.error),
        s.paths.toExponential(1),
      ]),
    )
  }

The last column is the larger relative difference of the two densities from the same slab run
with one temperature for the whole grid, the path every earlier page uses: the two paths should
agree to rounding.

## A fluid between a hot and a cold wall

A gap of ${32} cells between a hot wall and a cold one, filled with one phase at one density,
the temperature falling in a straight line from wall to wall. Nothing pushes the fluid but its
own pressure, so it comes to rest where the pressure is the same at every height: thinner by
the hot wall, denser by the cold one. Each cell's density is compared with the density the
equation of state gives at that cell's temperature and the gap's pressure (the mean over the
gap's middle half). Run ${STEPS.toLocaleString("en-US")} steps, with one diffusivity of 0.1 so
the temperature settles quickly; with a conductivity that follows the density the settled
temperature is no longer a straight line, which the comparison allows for by using each cell's
own temperature.

![Density across the gap](saturation-gap.svg)

${
    table(
      [
        "Fluid",
        "Walls (T/Tc)",
        "Starting density",
        "Largest density error",
        "10 cells or more from a wall",
        "Largest pressure difference",
        "Change over the last 5,000 steps",
        "Mass's change",
      ],
      gaps.map((g) => [
        g.name,
        `${g.hot} and ${g.cold}`,
        g.rho0,
        pct(g.error),
        g.inner.toExponential(1),
        pct(g.pressureOff),
        g.change.toExponential(1),
        g.mass.toExponential(1),
      ]),
    )
  }

The error is largest in the cell next to each wall and falls away over the cells after it: ten
cells or more from a wall it is ${Math.max(...gaps.map((g) => g.inner)).toExponential(1)} at
most. A wall at 90° shows the fluid
its own neighbour mirrored: the same density at the same temperature. That is right where
nothing changes towards the wall, but here the temperature does, so the wall's side of the
balance is slightly off and the fluid next to it settles at a slightly different density. The
liquid's pressure differs far more than its density because liquid is stiff: a small change of
density is a large change of pressure.

## Not covered here

- Latent heat, and so evaporation and condensation driven by heat: the
  [latent-heat page](latent-heat.md).
- A liquid-vapor interface in a temperature gradient: the [evaporation page](evaporation.md).
- Walls at a contact angle other than 90°, and hysteresis, at uneven temperatures: the kernel
  tests compare those with the CPU copy; no physical result is checked.
`;

  /** @type {import("./approved.js").Numbers} what the guard compares with the last approved run */
  const numbers = {
    ...Object.fromEntries(
      slabs.map((s) => [
        `saturation pressure at ${s.t} Tc`,
        { error: s.error, mark: SATURATION_MARK },
      ]),
    ),
    "slab densities: per-cell against one temperature": {
      error: worstPaths,
      mark: PATHS_MARK,
      rounding: true,
    },
    ...Object.fromEntries(
      gaps.map((g) => [
        `${g.name.toLowerCase()} between walls: density`,
        { error: g.error, mark: DENSITY_MARK },
      ]),
    ),
  };
  const moved = await writeReport("saturation", md, {
    "saturation-curve": {
      title: "Saturation pressure against temperature",
      xLabel: "T / Tc",
      yLabel: "pressure",
      series: [
        { name: "simulation", style: "dots", points: slabs.map((s) => [s.t, s.p]) },
        { name: "Maxwell construction", style: "line", points: curve },
      ],
    },
    "saturation-gap": {
      title: "Between a hot wall (left) and a cold one: density over its starting value",
      xLabel: "z (cells; walls at 0.5 and 32.5)",
      yLabel: "density / starting density",
      series: gaps.flatMap((g) => [
        {
          name: `simulation, ${g.name.toLowerCase()}`,
          style: /** @type {const} */ ("dots"),
          points: g.points,
        },
        {
          name: `equation of state, ${g.name.toLowerCase()}`,
          style: /** @type {const} */ ("line"),
          points: g.line,
        },
      ]),
    },
  }, numbers);

  for (const s of slabs) {
    if (!(s.error < SATURATION_MARK)) {
      throw new Error(
        `saturation pressure at ${s.t} Tc is ${pct(s.error)} off; expected within 2%`,
      );
    }
  }
  if (!(worstPaths < PATHS_MARK)) {
    throw new Error(`the two paths' slab densities differ by ${worstPaths}; expected within 1e-4`);
  }
  for (const g of gaps) {
    if (!(g.error < DENSITY_MARK)) {
      throw new Error(`${g.name} between walls: density ${pct(g.error)} off; expected within 1%`);
    }
  }
  failIfMoved(moved);
});
