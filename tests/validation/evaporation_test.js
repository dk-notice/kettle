// An evaporating droplet (step 7c2): a droplet in hotter vapor at a fixed pressure, and how fast
// its diameter squared falls, against the rate theory gives, not only whether the line is
// straight. Writes docs/validation/evaporation.md for the engineer reviewing the physics.
//
// The setup is Li, Yu & Luo 2022's (arXiv 2201.06039, Sec. IV A): a droplet 50 cells across at
// 0.86 Tc in vapor at 1.00 Tc, cv = 5, a conductivity of 0.2 everywhere, viscosity 0.1, no
// gravity. They give the line, not its slope against theory. Here the vapor beyond a sphere round
// the droplet is an open edge, held at its temperature and at the pressure of boiling at 0.86 Tc:
// in a closed box the vapor made would raise the pressure and slow its own making.
//
// Reference: steady conduction from the open edge to a thin surface at the boiling temperature,
// with the flow of vapor outwards against it (Stefan flow), and the heat each unit of fluid
// takes up on its way out worked out from the equation of state (theoryRate). Nothing is fitted.
//
// Takes about six minutes on the M4 Max.

import { omegaFor } from "../../src/physics/cascaded.js";
import { Q } from "../../src/physics/d3q19.js";
import { coexistence } from "../../src/physics/maxwell.js";
import {
  criticalPoint,
  heatOfExpansion,
  PAPERS_FLUID,
  pressure,
} from "../../src/physics/peng_robinson.js";
import { SIGMA } from "../../src/physics/pseudopotential.js";
import { cascadedEquilibrium } from "../../src/reference/collide_stream.js";
import { createHeatedFluid } from "../../src/sim/heated_fluid.js";
import { readFloats } from "../../src/sim/readback.js";
import { OPEN } from "../../src/sim/temperature.js";
import { failIfMoved, table, writeReport } from "./report.js";

const FLUID = PAPERS_FLUID;
const { Tc } = criticalPoint(FLUID);
/** The boiling temperature at the open edge's pressure. */
const T_BOIL = 0.86 * Tc;
const MAXWELL = coexistence(T_BOIL, FLUID);
const P_EDGE = MAXWELL.pSat;
/** Li, Yu & Luo 2022, Sec. IV A. */
const CV = 5, LAMBDA = 0.2, NU = 0.1;
/** Fei et al. 2020, Sec. III, as the flat-slab suite. */
const RATES = { bulk: 0.8, third: 1.2, fourth: 1.2 };
/** Where the droplet starts, a little under boiling, where it settles: less waiting. */
const T_START = 0.845 * Tc;
/** Samples of the diameter over the measured part of a run. */
const SAMPLES = 10;

/** Vapor's density at a temperature and the edge's pressure, by bisection. @param {number} T */
function vaporDensity(T) {
  let lo = 1e-6, hi = MAXWELL.rhoV;
  for (let k = 0; k < 60; k++) {
    const mid = (lo + hi) / 2;
    if (pressure(mid, T, FLUID) > P_EDGE) hi = mid;
    else lo = mid;
  }
  return (lo + hi) / 2;
}

/**
 * The rate K of D² = D0² − K t round a droplet in endless vapor. In steady state the heat
 * conducted inwards across each sphere is what the vapor crossing it outwards has taken up since
 * it was liquid, q: 4πr²λ dT/dr = ṁ q(T), so ṁ = 4πRλ ∫dT/q from the boiling temperature to the
 * vapor's, and K = 8λ/ρ_L ∫dT/q. Along the way out at one pressure
 * dq = c_v dT + T(∂p/∂T)_ρ d(1/ρ), the heat the temperature equation itself gives a unit of fluid
 * (docs/features/temperature.md), from the latent heat at the surface.
 * With the vapor's temperature held at a radius Re instead, the rate is 1/(1 − D/2Re) times this,
 * so D² − D³/3Re falls in a straight line.
 * @param {number} tVapor
 */
function theoryRate(tVapor) {
  let q = 0;
  const N = 20000, v0 = 1 / MAXWELL.rhoL, dv = (1 / MAXWELL.rhoV - v0) / N;
  for (let k = 0; k < N; k++) q += heatOfExpansion(1 / (v0 + (k + 0.5) * dv), T_BOIL, FLUID) * dv;
  const M = 2000, dT = (tVapor - T_BOIL) / M;
  let integral = 0, before = MAXWELL.rhoV;
  for (let k = 0; k < M; k++) {
    const after = vaporDensity(T_BOIL + (k + 1) * dT);
    const dq = CV * dT +
      heatOfExpansion((before + after) / 2, T_BOIL + (k + 0.5) * dT, FLUID) *
        (1 / after - 1 / before);
    integral += dT / (q + dq / 2);
    q += dq;
    before = after;
  }
  return 8 * LAMBDA * integral / MAXWELL.rhoL;
}

/**
 * @typedef {object} Case
 * @property {string} name
 * @property {number} n the box's side
 * @property {number} radius the droplet's at the start
 * @property {number} edge the open edge's radius
 * @property {number} tVapor the vapor's temperature, as a share of Tc
 * @property {number} settle steps before the rate is measured
 * @property {number} measure steps it is measured over
 */

/** @type {Case} */
const BASE = {
  name: "Li, Yu & Luo's droplet",
  n: 96,
  radius: 25,
  edge: 46,
  tVapor: 1,
  settle: 30000,
  measure: 20000,
};
/** The same shape at other sizes: waits and measuring times go with the size squared. */
const SMALL = {
  ...BASE,
  name: "Two thirds the size",
  n: 64,
  radius: 16.7,
  edge: 30.7,
  settle: 13000,
  measure: 9000,
};
const LARGE = {
  ...BASE,
  name: "Half as large again",
  n: 144,
  radius: 37.5,
  edge: 69,
  settle: 60000,
  measure: 30000,
};
const MILD = { ...BASE, name: "Half the superheat", tVapor: 0.93 };
const WIDE = { ...BASE, name: "A wider open edge", n: 128, edge: 62 };

/**
 * @param {GPUDevice} device
 * @param {import("../../src/sim/heated_fluid.js").HeatedFluid} fluid @param {number} count
 */
function advance(device, fluid, count) {
  for (let done = 0; done < count; done += 250) {
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    fluid.encode(pass, Math.min(250, count - done));
    pass.end();
    device.queue.submit([encoder.finish()]);
  }
}

/** Slope and the largest distance from the line of a straight-line fit.
 * @param {Array<[number, number]>} points */
function fitLine(points) {
  const m = points.length;
  const x = points.reduce((s, p) => s + p[0], 0) / m, y = points.reduce((s, p) => s + p[1], 0) / m;
  let xy = 0, xx = 0;
  for (const [a, b] of points) {
    xy += (a - x) * (b - y);
    xx += (a - x) ** 2;
  }
  const slope = xy / xx;
  const off = Math.max(...points.map(([a, b]) => Math.abs(b - y - slope * (a - x))));
  return { slope, off };
}

/** @param {GPUDevice} device @param {Case} c */
async function evaporate(device, c) {
  const { n, radius, edge } = c;
  const cells = n ** 3, tVapor = c.tVapor * Tc, rhoEdge = vaporDensity(tVapor);
  const f = new Float32Array(cells * Q), T = new Float32Array(cells), kind = new Uint8Array(cells);
  const distance = new Float32Array(cells);
  // At rest the populations go with the density.
  const rest = cascadedEquilibrium(1, 0, 0, 0);
  for (let k = 0; k < cells; k++) {
    const x = k % n, y = Math.floor(k / n) % n, z = Math.floor(k / (n * n));
    const d = Math.hypot(x + 0.5 - n / 2, y + 0.5 - n / 2, z + 0.5 - n / 2);
    distance[k] = d;
    // The temperature of steady conduction between the droplet and the edge.
    const out = (1 / radius - 1 / Math.min(edge, Math.max(d, radius))) / (1 / radius - 1 / edge);
    T[k] = T_START + (tVapor - T_START) * out;
    if (d >= edge) kind[k] = OPEN;
    const vapor = vaporDensity(Math.max(T[k], T_BOIL));
    const rho = vapor + (MAXWELL.rhoL - vapor) * (0.5 - 0.5 * Math.tanh(2 * (d - radius) / 5));
    for (let i = 0; i < Q; i++) f[i * cells + k] = rho * rest[i];
  }
  const fluid = await createHeatedFluid(device, { nx: n, ny: n, nz: n }, "esoteric-pull", {
    flow: {
      omega: omegaFor(NU),
      rates: RATES,
      phase: { fluid: FLUID, temperature: 0.93 * Tc, sigma: SIGMA },
    },
    conduction: { cv: CV, lambda: LAMBDA },
    solid: kind,
    openEdgeDensity: rhoEdge,
  });
  fluid.upload(f, T);

  const middle = (MAXWELL.rhoL + MAXWELL.rhoV) / 2;
  const look = async () => {
    const t = await fluid.heat.read();
    const flow = await readFloats(device, /** @type {GPUBuffer} */ (fluid.lattice.flow));
    let liquid = 0, warmth = 0, inner = 0, fastest = 0, p = 0, shell = 0;
    const at = [0, 0, 0];
    for (let k = 0; k < cells; k++) {
      const rho = flow[4 * k + 3];
      if (!Number.isFinite(t[k]) || !Number.isFinite(rho)) throw new Error(`${c.name}: lost`);
      if (rho > middle) {
        liquid++;
        at[0] += k % n;
        at[1] += Math.floor(k / n) % n;
        at[2] += Math.floor(k / (n * n));
      }
      if (rho > 0.95 * MAXWELL.rhoL) {
        warmth += t[k] / Tc;
        inner++;
      }
      if (distance[k] > edge - 6 && distance[k] < edge - 2) {
        p += pressure(rho, t[k], FLUID);
        shell++;
      }
      fastest = Math.max(fastest, Math.hypot(flow[4 * k], flow[4 * k + 1], flow[4 * k + 2]));
    }
    return {
      steps: fluid.steps,
      diameter: Math.cbrt(6 * liquid / Math.PI),
      temperature: warmth / inner,
      drift: Math.hypot(...at.map((v) => v / liquid + 0.5 - n / 2)),
      fastest,
      pressureOff: p / shell / P_EDGE - 1,
    };
  };
  advance(device, fluid, c.settle);
  const samples = [await look()];
  for (let k = 0; k < SAMPLES; k++) {
    advance(device, fluid, c.measure / SAMPLES);
    samples.push(await look());
  }
  fluid.destroy();
  /** What falls in a straight line with the edge at a radius (theoryRate). @param {number} D */
  const straight = (D) => D * D - D ** 3 / (3 * edge);
  const line = samples.map((
    s,
  ) => /** @type {[number, number]} */ ([s.steps, straight(s.diameter)]));
  const { slope, off } = fitLine(line);
  const first = samples[0], last = samples[samples.length - 1];
  const theory = theoryRate(tVapor);
  return {
    ...c,
    samples,
    line,
    rate: -slope,
    theory,
    ratio: -slope / theory,
    bend: off / (line[0][1] - line[line.length - 1][1]),
    meanDiameter: (first.diameter + last.diameter) / 2,
    last,
    first,
    fastest: Math.max(...samples.map((s) => s.fastest)),
    pressureOff: Math.max(...samples.map((s) => Math.abs(s.pressureOff))),
  };
}

/** Pass marks, proposed (step 7c2). */
const RATE_MARK = 0.1, BEND_MARK = 0.02;

Deno.test("Evaporation: a droplet's diameter squared falls in a straight line in hotter vapor, at a rate that nears theory's as the droplet is made larger", async () => {
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error("no WebGPU adapter");
  // The larger boxes' populations are over WebGPU's default for one buffer binding.
  const device = await adapter.requestDevice({
    requiredLimits: {
      maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize,
      maxBufferSize: adapter.limits.maxBufferSize,
    },
  });
  const small = await evaporate(device, SMALL);
  const base = await evaporate(device, BASE);
  const large = await evaporate(device, LARGE);
  const mild = await evaporate(device, MILD);
  const wide = await evaporate(device, WIDE);
  device.destroy();

  const sizes = [small, base, large], all = [...sizes, mild, wide];
  // The surface is a few cells thick whatever the droplet's size, so its share goes as 1/D. The
  // ratio to theory against 1/D, carried on in a straight line to 1/D = 0.
  /** @type {Array<[number, number]>} */
  const bySize = sizes.map((r) => [1 / r.meanDiameter, r.ratio]);
  const { slope } = fitLine(bySize);
  const mean = (/** @type {0 | 1} */ k) => bySize.reduce((s, p) => s + p[k], 0) / bySize.length;
  const endless = mean(1) - slope * mean(0);

  const pct = (/** @type {number} */ v, digits = 1) => `${(100 * v).toFixed(digits)}%`;
  const verdict = (/** @type {boolean} */ ok) => (ok ? "pass" : "**fail**");
  const above = (/** @type {number} */ ratio) =>
    `${pct(Math.abs(ratio - 1))} ${ratio < 1 ? "slower" : "faster"}`;
  const row = (/** @type {typeof base} */ r) => [
    r.name,
    `${r.first.diameter.toFixed(1)} to ${r.last.diameter.toFixed(1)}`,
    r.edge,
    `${r.tVapor.toFixed(2)} Tc`,
    r.rate.toExponential(2),
    r.theory.toExponential(2),
    above(r.ratio),
    pct(r.bend, 2),
    `${r.first.temperature.toFixed(3)} to ${r.last.temperature.toFixed(3)} Tc`,
  ];

  const md = `# An evaporating droplet

Step 7c2's check of evaporation against theory. A droplet in hotter vapor takes heat from it and
shrinks. Theory (the D² law) says its diameter squared falls in a straight line, and how fast.
The setup is Li, Yu & Luo 2022's (arXiv 2201.06039, Sec. IV A): a droplet that starts
${2 * BASE.radius} cells across, in vapor at 1.00 Tc with boiling at 0.86 Tc, c_v = ${CV}, a
conductivity of ${LAMBDA} everywhere, viscosity ${NU}. They show the straight line and compare
two codes with each other; they do not compare its slope with theory's. Written by
\`tests/validation/evaporation_test.js\` (\`scripts/test.sh validation\`); values in lattice
units.

## Summary

**At the sizes run here the droplets shrink faster than theory**: Li, Yu & Luo's by
${pct(base.ratio - 1, 0)}, one half as large again by ${pct(large.ratio - 1, 0)}. The gap closes
as droplets grow, and carried on to a droplet so large that the thickness of its surface does not
matter, the rate is ${above(endless)} than theory's. The pass marks are proposed (step 7c2), for the
engineer reviewing the physics to approve; the first is on the carried-on rate, not on any one
droplet's.

${
    table(
      ["Test", "Found", "Pass mark (proposed)", "Result"],
      [
        [
          "Rate carried on to a very large droplet, against theory",
          above(endless),
          `within ${pct(RATE_MARK, 0)}`,
          verdict(Math.abs(endless - 1) < RATE_MARK),
        ],
        [
          "Straightness of Li, Yu & Luo's droplet's line: furthest point off it, as a share of its fall",
          pct(base.bend, 2),
          `within ${pct(BEND_MARK, 0)}`,
          verdict(base.bend < BEND_MARK),
        ],
      ],
    )
  }

## The theory

Heat is conducted inwards from the hot vapor to the surface, and the vapor made there flows
outwards against it. In steady state the heat crossing each sphere is what the vapor crossing it
has taken up since it was liquid, q, so D² falls at K = 8λ/ρ_L ∫dT/q, from the boiling
temperature to the vapor's. Here q is worked out from the equation of state along the way out at
one pressure: the latent heat at the surface, then c_v dT + T(∂p/∂T)_ρ d(1/ρ), the heat the
simulation's own temperature equation gives. Nothing is fitted. The theory takes the surface to
be infinitely thin and at the boiling temperature, the conductivity constant, and everything
steady.

The vapor is held at its temperature and at the pressure of boiling at 0.86 Tc beyond a sphere
round the droplet, the open edge (\`docs/features/heated-fluid.md\`). An edge that near speeds
evaporation up by 1/(1 − D/2R), R its radius, so what falls in a straight line is D² − D³/3R,
and that is what is fitted. In a closed box the vapor made would raise the pressure and slow its
own making.

## Against theory

![The diameter squared, corrected for the edge, over time](evaporation-line.svg)

${
    table([
      "Droplet",
      "Diameter while measured",
      "Edge's radius",
      "Vapor",
      "Rate K",
      "Theory's K",
      "Against theory",
      "Furthest off its line",
      "Droplet's temperature",
    ], all.map(row))
  }

Each run settles first (${BASE.settle.toLocaleString("en-US")} steps for Li, Yu & Luo's droplet),
then is measured (${BASE.measure.toLocaleString("en-US")} steps); other sizes' times go roughly
with their size squared. The pressure by the edge stayed within
${pct(Math.max(...all.map((r) => r.pressureOff)), 2)} of what it is held at, the fastest flow was
${Math.max(...all.map((r) => r.fastest)).toExponential(1)} cells a step, and no droplet moved
more than ${Math.max(...all.map((r) => r.last.drift)).toFixed(1)} cells from the middle.

## Why faster, and why less so for larger droplets

![Rate over theory's, against one over the diameter](evaporation-size.svg)

- **The droplet is colder than boiling.** Theory has it at 0.86 Tc; Li, Yu & Luo's settles near
  ${base.last.temperature.toFixed(3)} Tc, the small one near
  ${small.last.temperature.toFixed(3)} and the large one near
  ${large.last.temperature.toFixed(3)}. The vapor round a small droplet of this model is denser
  than over a flat surface (\`docs/features/liquid-vapor-force.md\`, "Known limits"), so at a given
  pressure a droplet has to be colder to stop evaporating. The hot vapor is then further above it,
  which counts for more when the vapor is only a little above boiling: with half the superheat the
  droplet is ${above(mild.ratio)} than theory, against ${above(base.ratio)}.
- **The surface has a thickness,** about five cells. The heat is taken up towards its outer side,
  a little outside the radius measured here (where the density is midway), so it has less far to
  come.

Both fade as the droplet grows, the surface staying as thick as it was. The straight line through
the three sizes is an assumption: the two effects go as one over the diameter only while they
are small.

## What the false heat could explain

A droplet at rest warms and cools itself in places by about 1.1% of Tc
([false heat](false-heat.md), with another conductivity). That is
${pct(0.011 / (BASE.tVapor - 0.86), 0)} of the ${(BASE.tVapor - 0.86).toFixed(2)} Tc the vapor
here is above boiling, and ${pct(0.011 / (MILD.tVapor - 0.86), 0)} of the milder case's: the most
it could change a rate by if it all pushed one way. It does not, as it warms some places and cools
others. So it cannot explain the gap at any size here, but could be a good part of what is left
once carried on to a large droplet.

## Not covered here

- Other conductivities: 0.2 everywhere is Li, Yu & Luo's choice, seven times or more what the
  kettle's vapor would have with Li et al. 2015's.
- A droplet on a wall, or falling, or a bubble.
- The theory's own error from taking everything as steady: not separated out.
`;

  /** @type {import("./approved.js").Numbers} what the guard compares with the last approved run */
  const numbers = {
    "rate carried on to a very large droplet, off theory": {
      error: Math.abs(endless - 1),
      mark: RATE_MARK,
    },
    "straightness of Li, Yu & Luo's droplet's line": { error: base.bend, mark: BEND_MARK },
  };
  const moved = await writeReport("evaporation", md, {
    "evaporation-line": {
      title: "Li, Yu & Luo's droplet: D² − D³/3R over time, and theory's slope",
      xLabel: "steps",
      yLabel: "D² − D³/3R (cells²)",
      series: [
        { name: "simulation", style: "dots", points: base.line },
        {
          name: "theory's slope, from the first point",
          style: "line",
          points: base.line.map(([s]) => [
            s,
            base.line[0][1] - base.theory * (s - base.line[0][0]),
          ]),
        },
      ],
    },
    "evaporation-size": {
      title: "Rate over theory's against 1/D, carried on to 1/D = 0",
      xLabel: "1 / diameter (1/cells)",
      yLabel: "rate / theory's",
      series: [
        { name: "simulation", style: "dots", points: bySize },
        {
          name: "straight line through them",
          style: "line",
          points: [[0, endless], [bySize[0][0], endless + slope * bySize[0][0]]],
        },
        { name: "theory", style: "line", points: [[0, 1], [bySize[0][0], 1]] },
      ],
    },
  }, numbers);

  for (const r of all) {
    if (!(r.last.diameter < r.first.diameter) || r.last.drift > 3) {
      throw new Error(`${r.name}: it did not shrink in place (moved ${r.last.drift} cells)`);
    }
  }
  if (!(Math.abs(endless - 1) < RATE_MARK)) {
    throw new Error(`carried on to a large droplet the rate is ${endless} of theory's`);
  }
  if (!(base.bend < BEND_MARK)) {
    throw new Error(`the line is ${pct(base.bend)} off straight; expected under 2%`);
  }
  failIfMoved(moved);
});
