// Evaporation (step 7c2) against theory: a flat layer of liquid, where the theory's assumptions
// hold and the rate carries the pass mark, and droplets, whose rates are reported without one.
// Writes docs/validation/evaporation.md for the engineer reviewing the physics.
//
// The droplet's setup is Li, Yu & Luo 2022's (arXiv 2201.06039, Sec. IV A): 50 cells across at
// 0.86 Tc in vapor at 1.00 Tc, cv = 5, a conductivity of 0.2 everywhere, viscosity 0.1, no
// gravity. They give the line its diameter squared follows, not its slope against theory. Here
// the vapor beyond a distance is an open edge, held at its temperature and at the pressure of
// boiling at 0.86 Tc: in a closed box the vapor made would raise the pressure and slow its making.
//
// Reference: steady conduction from the open edge to a thin surface at the boiling temperature,
// with the flow of vapor outwards against it (Stefan flow), and the heat each unit of fluid
// takes up on its way out worked out from the equation of state (heatIntegral). Nothing is fitted.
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
import { INSULATING, OPEN } from "../../src/sim/temperature.js";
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
/** Steps the droplet rests at the boiling temperature, without latent heat, before the vapor is hot. */
const REST = 4000;
/** Samples of the diameter over the measured part of a run. */
const SAMPLES = 10;

/** Vapor's density at a temperature and pressure, by bisection below the density where its
 * pressure peaks. @param {number} T @param {number} [p] */
function vaporDensity(T, p = P_EDGE) {
  let lo = 1e-6, hi = 0.05;
  while (pressure(hi + 0.002, T, FLUID) > pressure(hi, T, FLUID) && hi < 2) hi += 0.002;
  for (let k = 0; k < 60; k++) {
    const mid = (lo + hi) / 2;
    if (pressure(mid, T, FLUID) > p) hi = mid;
    else lo = mid;
  }
  return (lo + hi) / 2;
}

/**
 * ∫dT/q from the boiling temperature to the vapor's, q the heat a unit of fluid has taken up
 * since it was liquid. In steady state the heat conducted inwards across any surface is what the
 * vapor crossing it outwards has taken up, λ dT/dr = j q(T), so this gives the rate for any shape.
 * Along the way out at one pressure dq = c_v dT + T(∂p/∂T)_ρ d(1/ρ), the heat the temperature
 * equation itself gives a unit of fluid (docs/features/temperature.md), from the latent heat at
 * the surface.
 * @param {number} tVapor @param {number} [p] the pressure
 */
function heatIntegral(tVapor, p = P_EDGE) {
  let q = 0, before = vaporDensity(T_BOIL, p);
  const N = 20000, v0 = 1 / MAXWELL.rhoL, dv = (1 / before - v0) / N;
  for (let k = 0; k < N; k++) q += heatOfExpansion(1 / (v0 + (k + 0.5) * dv), T_BOIL, FLUID) * dv;
  const M = 2000, dT = (tVapor - T_BOIL) / M;
  let integral = 0;
  for (let k = 0; k < M; k++) {
    const after = vaporDensity(T_BOIL + (k + 1) * dT, p);
    const dq = CV * dT +
      heatOfExpansion((before + after) / 2, T_BOIL + (k + 0.5) * dT, FLUID) *
        (1 / after - 1 / before);
    integral += dT / (q + dq / 2);
    q += dq;
    before = after;
  }
  return integral;
}

/** The rate K of D² = D0² − K t round a droplet in endless vapor: 8λ/ρ_L ∫dT/q. With the vapor's
 * temperature held at a radius Re instead, the rate is 1/(1 − D/2Re) times this, so D² − D³/3Re
 * falls in a straight line. @param {number} tVapor @param {number} p */
function dropletRate(tVapor, p) {
  return 8 * LAMBDA * heatIntegral(tVapor, p) / MAXWELL.rhoL;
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
 * @property {number} press the edge's pressure, as a share of that of boiling at 0.86 Tc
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
  press: 1,
};
/** The same shape at other sizes: the waits go roughly with the size squared. */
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
/** At the pressure of the vapor a droplet this size keeps round it at rest at 0.86 Tc, from the
 * densities in docs/validation/static-droplet.md. */
const PRESSED = { ...BASE, name: "A higher pressure", press: 1.142 };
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
  const cells = n ** 3, tVapor = c.tVapor * Tc, edgePressure = c.press * P_EDGE;
  const rhoEdge = vaporDensity(tVapor, edgePressure);
  const f = new Float32Array(cells * Q), T = new Float32Array(cells), kind = new Uint8Array(cells);
  const distance = new Float32Array(cells);
  // At rest the populations go with the density.
  const rest = cascadedEquilibrium(1, 0, 0, 0);
  for (let k = 0; k < cells; k++) {
    const x = k % n, y = Math.floor(k / n) % n, z = Math.floor(k / (n * n));
    const d = Math.hypot(x + 0.5 - n / 2, y + 0.5 - n / 2, z + 0.5 - n / 2);
    distance[k] = d;
    if (d >= edge) kind[k] = OPEN;
    const rho = MAXWELL.rhoV +
      (MAXWELL.rhoL - MAXWELL.rhoV) * (0.5 - 0.5 * Math.tanh(2 * (d - radius) / 5));
    for (let i = 0; i < Q; i++) f[i * cells + k] = rho * rest[i];
  }
  /** @param {boolean} hot with the open edge and latent heat, or a closed box without either */
  const make = (hot) =>
    createHeatedFluid(device, { nx: n, ny: n, nz: n }, "esoteric-pull", {
      flow: {
        omega: omegaFor(NU),
        rates: RATES,
        phase: { fluid: FLUID, temperature: 0.93 * Tc, sigma: SIGMA },
      },
      conduction: { cv: CV, lambda: LAMBDA },
      solid: hot ? kind : undefined,
      openEdgeDensity: hot ? rhoEdge : undefined,
      latentHeat: hot,
    });
  // The droplet takes the model's own surface and pressure first, all at boiling, in a closed
  // box: with an open edge and no latent heat to slow it, it would be gone. Started in hot vapor
  // with latent heat on, the adjustment rings so hard that the largest droplet is lost.
  T.fill(T_BOIL);
  const resting = await make(false);
  resting.upload(f, T);
  advance(device, resting, REST);
  const rested = await resting.lattice.read();
  resting.destroy();
  // Then the edge alone is made hot, at the same pressure; the vapor warms from there.
  for (let k = 0; k < cells; k++) if (kind[k] === OPEN) T[k] = tVapor;
  const fluid = await make(true);
  fluid.upload(rested, T);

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
      pressureOff: p / shell / edgePressure - 1,
    };
  };
  advance(device, fluid, c.settle);
  const samples = [await look()];
  for (let k = 0; k < SAMPLES; k++) {
    advance(device, fluid, c.measure / SAMPLES);
    samples.push(await look());
  }
  fluid.destroy();
  /** What falls in a straight line with the edge at a radius (dropletRate). @param {number} D */
  const straight = (D) => D * D - D ** 3 / (3 * edge);
  const line = samples.map((
    s,
  ) => /** @type {[number, number]} */ ([s.steps, straight(s.diameter)]));
  const { slope, off } = fitLine(line);
  const first = samples[0], last = samples[samples.length - 1];
  const theory = dropletRate(tVapor, edgePressure);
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

/** Cells from the flat layer's middle to its surface at the start: thin, so it settles soon
 * (heat takes about 13,000 steps to cross it; a layer still cooling evaporates too fast). */
const LAYER = 14;

/**
 * A flat layer of liquid, vapor on both sides and an open edge beyond it, the same on both sides.
 * An insulating plate one cell thick in its middle holds it in place: free, it drifts. The rate
 * is the vapor's flow outwards, as the surface moves too little to time.
 * @param {GPUDevice} device
 * @param {{ half: number, tVapor: number, settle: number }} c half the box's length; the vapor's
 *   temperature as a share of Tc; steps before the rate is measured
 */
async function flatLayer(device, { half, tVapor, settle }) {
  const side = 4, nz = 2 * half, layer = side * side, cells = layer * nz, hot = tVapor * Tc;
  const f = new Float32Array(cells * Q), T = new Float32Array(cells), kind = new Uint8Array(cells);
  const rest = cascadedEquilibrium(1, 0, 0, 0);
  for (let k = 0; k < cells; k++) {
    const z = Math.floor(k / layer), out = Math.abs(z - half);
    // The plate fills the cell at `half`, so the box repeats evenly about its middle.
    if (out === 0) kind[k] = INSULATING;
    else if (out >= half - 2) kind[k] = OPEN;
    T[k] = kind[k] === OPEN ? hot : T_BOIL;
    if (out === 0) continue;
    const rho = MAXWELL.rhoV +
      (MAXWELL.rhoL - MAXWELL.rhoV) * (0.5 - 0.5 * Math.tanh(2 * (out - LAYER) / 5));
    for (let i = 0; i < Q; i++) f[i * cells + k] = rho * rest[i];
  }
  const fluid = await createHeatedFluid(device, { nx: side, ny: side, nz }, "esoteric-pull", {
    flow: {
      omega: omegaFor(NU),
      rates: RATES,
      phase: { fluid: FLUID, temperature: 0.93 * Tc, sigma: SIGMA },
    },
    conduction: { cv: CV, lambda: LAMBDA },
    solid: kind,
    openEdgeDensity: vaporDensity(hot),
  });
  fluid.upload(f, T);
  const middle = (MAXWELL.rhoL + MAXWELL.rhoV) / 2;
  const look = async () => {
    const t = await fluid.heat.read();
    const flow = await readFloats(device, /** @type {GPUBuffer} */ (fluid.lattice.flow));
    const at = (/** @type {number} */ out) => (half + out) * layer;
    const rho = (/** @type {number} */ out) => flow[4 * at(out) + 3];
    let surface = NaN;
    for (let z = 1; z < half - 2; z++) {
      if (rho(z) > middle && rho(z + 1) <= middle) {
        surface = z + (rho(z) - middle) / (rho(z) - rho(z + 1));
      }
    }
    // Well clear of the surface. The vapor left behind where liquid was does not flow out, so
    // what crosses here is 1 − ρ/ρ_L of what evaporates.
    const there = Math.round(surface) + 9;
    const crossing = rho(there) * flow[4 * at(there) + 2];
    return {
      // To the middle of the first held cell, where its temperature holds.
      gap: half - 2 - surface,
      rate: crossing / (1 - rho(there) / rho(3)),
      liquid: t[at(3)] / Tc,
    };
  };
  advance(device, fluid, settle);
  const samples = [await look()];
  for (let k = 0; k < 4; k++) {
    advance(device, fluid, 2500);
    samples.push(await look());
  }
  fluid.destroy();
  const mean = (/** @type {(s: typeof samples[0]) => number} */ of) =>
    samples.reduce((sum, s) => sum + of(s), 0) / samples.length;
  const gap = mean((s) => s.gap), rate = mean((s) => s.rate);
  const theory = LAMBDA * heatIntegral(hot) / gap;
  if (!Number.isFinite(rate)) throw new Error(`flat layer, gap ${gap}: lost`);
  return { tVapor, gap, rate, theory, ratio: rate / theory, liquid: mean((s) => s.liquid) };
}

/** Pass marks, proposed (step 7c2). The first is on the flat layer with the widest gap. */
const RATE_MARK = 0.1, BEND_MARK = 0.02;

Deno.test("Evaporation: a flat layer of liquid in hotter vapor evaporates at theory's rate, and a droplet's diameter squared falls in a straight line", async () => {
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error("no WebGPU adapter");
  // The larger boxes' populations are over WebGPU's default for one buffer binding.
  const device = await adapter.requestDevice({
    requiredLimits: {
      maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize,
      maxBufferSize: adapter.limits.maxBufferSize,
    },
  });
  const narrow = await flatLayer(device, { half: 25, tVapor: 1, settle: 45000 });
  const middling = await flatLayer(device, { half: 51, tVapor: 1, settle: 60000 });
  const flat = await flatLayer(device, { half: 80, tVapor: 1, settle: 70000 });
  const flatMild = await flatLayer(device, { half: 51, tVapor: 0.93, settle: 60000 });
  const small = await evaporate(device, SMALL);
  const base = await evaporate(device, BASE);
  const large = await evaporate(device, LARGE);
  const mild = await evaporate(device, MILD);
  const pressed = await evaporate(device, PRESSED);
  const wide = await evaporate(device, WIDE);
  device.destroy();

  const layers = [narrow, middling, flat, flatMild];
  const all = [small, base, large, mild, pressed, wide];
  const ratios = all.map((r) => r.ratio);

  const pct = (/** @type {number} */ v, digits = 1) => `${(100 * v).toFixed(digits)}%`;
  const verdict = (/** @type {boolean} */ ok) => (ok ? "pass" : "**fail**");
  const above = (/** @type {number} */ ratio, digits = 1) =>
    `${pct(Math.abs(ratio - 1), digits)} ${ratio < 1 ? "slower" : "faster"}`;

  const md = `# Evaporation

Step 7c2's check of evaporation against theory. Liquid in hotter vapor takes heat from it and
turns to vapor, at a rate that can be worked out from the heat conducted to its surface. Two
shapes: a flat layer, where the theory's assumptions hold, and a droplet, whose diameter squared
should fall in a straight line (the D² law). The droplet's setup is Li, Yu & Luo 2022's
(arXiv 2201.06039, Sec. IV A): ${2 * BASE.radius} cells across at the start, in vapor at 1.00 Tc
with boiling at 0.86 Tc, c_v = ${CV}, a conductivity of ${LAMBDA} everywhere, viscosity ${NU}.
They hold the faces of a box 100 cells across at 1.00 Tc and start in hot vapor; here an open
edge surrounds the droplet, which rests before the vapor is hot, and the equation of state's a is
2/49, not their 1/49. They show the straight line and compare their model with two others; they do
not compare its slope with theory's. Written by \`tests/validation/evaporation_test.js\`
(\`scripts/test.sh validation\`); values in lattice units.

## Summary

**A flat layer evaporates at theory's rate; droplets evaporate
${pct(Math.min(...ratios) - 1, 0)} to ${
    pct(Math.max(...ratios) - 1, 0)
  } faster than it.** Li, Yu & Luo's
droplet is ${above(base.ratio, 0)}, one half as large again ${
    above(large.ratio, 0)
  }. Part of that is
the denser vapor this model keeps round a droplet; the larger part is not explained (below). The
droplets' rates therefore carry no pass mark. The marks are proposed (step 7c2), for the engineer
reviewing the physics to approve.

${
    table(
      ["Test", "Found", "Pass mark (proposed)", "Result"],
      [
        [
          `Flat layer, ${flat.gap.toFixed(0)} cells from the open edge: rate against theory`,
          above(flat.ratio),
          `within ${pct(RATE_MARK, 0)}`,
          verdict(Math.abs(flat.ratio - 1) < RATE_MARK),
        ],
        [
          "Straightness of Li, Yu & Luo's droplet's line: furthest point off it, as a share of its fall",
          pct(base.bend, 2),
          `within ${pct(BEND_MARK, 0)}`,
          verdict(base.bend < BEND_MARK),
        ],
        ["Li, Yu & Luo's droplet: rate against theory", above(base.ratio), "none", "reported"],
      ],
    )
  }

## The theory

Heat is conducted inwards from the hot vapor to the surface, and the vapor made there flows
outwards against it. In steady state the heat crossing any surface is what the vapor crossing it
has taken up since it was liquid, q. So a flat layer loses λ/gap ∫dT/q of mass a step for each
cell of surface, and a droplet's D² falls at K = 8λ/ρ_L ∫dT/q, both from the boiling temperature
to the vapor's. Here q is worked out from the equation of state along the way out at one
pressure: the latent heat at the surface, then c_v dT + T(∂p/∂T)_ρ d(1/ρ), the heat the
simulation's own temperature equation gives. Nothing is fitted. The theory takes the surface to
be infinitely thin and at the boiling temperature, the conductivity constant, and everything
steady.

The vapor is held at its temperature and at the pressure of boiling at 0.86 Tc beyond some
distance, the open edge (\`docs/features/heated-fluid.md\`). An edge that near a droplet speeds
evaporation up by 1/(1 − D/2R), R its radius, so what falls in a straight line is D² − D³/3R,
and that is what is fitted. In a closed box the vapor made would raise the pressure and slow its
own making.

## A flat layer

A layer of liquid that starts ${2 * LAYER} cells thick, held in place by a thin insulating plate
in its middle, with vapor and an open edge on each side. The rate is read from the vapor flowing
out.

${
    table(
      ["Gap to the edge", "Vapor", "Rate", "Theory's", "Against theory", "Liquid's temperature"],
      layers.map((r) => [
        r.gap.toFixed(1),
        `${r.tVapor.toFixed(2)} Tc`,
        r.rate.toExponential(2),
        r.theory.toExponential(2),
        above(r.ratio),
        `${r.liquid.toFixed(4)} Tc`,
      ]),
    )
  }

The liquid is colder than the 0.86 Tc it boils at, and the faster it evaporates the colder it is:
by ${(0.86 - narrow.liquid).toFixed(3)} Tc at the narrowest gap and
${(0.86 - flat.liquid).toFixed(3)} Tc at the widest. The surface is about five cells thick and
takes up heat through all of it, so the temperature still falls on the way in through it; that is
the likely reason, not a tested one. The rate is off by more the narrower the gap, as if the heat were
taken up about a cell outside the surface.

## Droplets

![The diameter squared, corrected for the edge, over time](evaporation-line.svg)

${
    table(
      [
        "Droplet",
        "Diameter while measured",
        "Edge's radius",
        "Vapor",
        "Pressure",
        "Rate K",
        "Theory's K",
        "Against theory",
        "Furthest off its line",
        "Droplet's temperature",
      ],
      all.map((r) => [
        r.name,
        `${r.first.diameter.toFixed(1)} to ${r.last.diameter.toFixed(1)}`,
        r.edge,
        `${r.tVapor.toFixed(2)} Tc`,
        r.press.toFixed(2),
        r.rate.toExponential(2),
        r.theory.toExponential(2),
        above(r.ratio),
        pct(r.bend, 2),
        `${r.first.temperature.toFixed(3)} to ${r.last.temperature.toFixed(3)} Tc`,
      ]),
    )
  }

The pressure is a share of that of boiling at 0.86 Tc. Each droplet rests ${
    REST.toLocaleString("en-US")
  } steps in a closed box first, then settles in the hot vapor
(${BASE.settle.toLocaleString("en-US")} steps for Li, Yu & Luo's), then is measured
(${BASE.measure.toLocaleString("en-US")} steps); other sizes' waits go roughly with their size
squared, and the largest is measured over ${
    LARGE.measure.toLocaleString("en-US")
  } steps. The pressure by the edge stayed within
${pct(Math.max(...all.map((r) => r.pressureOff)), 2)} of what it is held at, the fastest flow was
${Math.max(...all.map((r) => r.fastest)).toExponential(1)} cells a step, and no droplet moved
more than ${Math.max(...all.map((r) => r.last.drift)).toFixed(1)} cells from the middle.

## Why droplets evaporate faster

- **Denser vapor round a droplet: part of it.** This model keeps denser vapor round a small droplet
  than over a flat surface ([static droplet](static-droplet.md)), so at the pressure of boiling a
  droplet has to cool before it stops evaporating, and the hot vapor is then further above it.
  With the edge held at the pressure such a droplet has at rest, ${pressed.press} times higher,
  the droplet is warmer (${pressed.last.temperature.toFixed(3)} Tc at the end, against
  ${base.last.temperature.toFixed(3)}) and ${above(pressed.ratio, 0)} than theory, against
  ${above(base.ratio, 0)}.
- **The false heat: a few percent, by estimate.** A droplet at rest makes a little heat of its own
  ([false heat](false-heat.md)). Measured by hand with this page's conductivity and c_v, not by
  this suite, it comes to 6 to 8×10⁻⁶ a step for each cell of surface, 2 to 6% of the heat these
  droplets take up.
- **Not the edge's distance:** with the edge a third further out the droplet is
  ${above(wide.ratio, 0)} than theory.
- **The rest is not explained.** It is the larger part, and it does not show on a flat layer, so
  it has to do with the surface being curved.

For the kettle: expect small droplets to evaporate markedly faster than a real fluid's would.

## Not covered here

- Other conductivities: 0.2 everywhere is Li, Yu & Luo's choice. Li et al. 2015's, 0.028 times the
  density, gives liquid about the same and vapor about a nineteenth of it.
- A droplet on a wall, or falling, or a bubble.
- Condensation.
- The theory's own error from taking everything as steady: not separated out.
`;

  /** @type {import("./approved.js").Numbers} what the guard compares with the last approved run */
  const numbers = {
    "flat layer, rate off theory": { error: Math.abs(flat.ratio - 1), mark: RATE_MARK },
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
  }, numbers);

  for (const r of all) {
    if (!(r.last.diameter < r.first.diameter) || r.last.drift > 3) {
      throw new Error(`${r.name}: it did not shrink in place (moved ${r.last.drift} cells)`);
    }
  }
  if (!(Math.abs(flat.ratio - 1) < RATE_MARK)) {
    throw new Error(`a flat layer evaporates at ${flat.ratio} of theory's rate`);
  }
  if (!(base.bend < BEND_MARK)) {
    throw new Error(`the line is ${pct(base.bend)} off straight; expected under 2%`);
  }
  failIfMoved(moved);
});
