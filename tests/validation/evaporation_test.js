// Evaporation (step 7c2) against theory: a flat layer of liquid, where the theory's assumptions
// hold and the rate carries the pass mark, and droplets, whose rates are reported without one.
// Step 7c3 added the account of why droplets are faster: where and how much latent heat the
// temperature update takes up at each surface, which carries two marks of its own.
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
// Takes about seven minutes on the M4 Max.

import { omegaFor } from "../../src/physics/cascaded.js";
import { C, Q, W } from "../../src/physics/d3q19.js";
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

/** The latent heat at the boiling temperature and a pressure: the heat a unit of liquid takes
 * up in expanding to that pressure's vapor, ∫T(∂p/∂T)_ρ d(1/ρ). @param {number} [p] */
function latentHeat(p = P_EDGE) {
  let q = 0;
  const N = 20000, v0 = 1 / MAXWELL.rhoL, dv = (1 / vaporDensity(T_BOIL, p) - v0) / N;
  for (let k = 0; k < N; k++) q += heatOfExpansion(1 / (v0 + (k + 0.5) * dv), T_BOIL, FLUID) * dv;
  return q;
}

/**
 * ∫dT/q from a surface's temperature to the vapor's, q the heat a unit of fluid has taken up
 * since it was liquid: `latent` at the surface, then what the vapor takes up on its way out.
 * @param {number} tSurface @param {number} tVapor @param {number} p @param {number} latent
 */
function conductionIntegral(tSurface, tVapor, p, latent) {
  let q = latent, before = vaporDensity(tSurface, p), integral = 0;
  const M = 2000, dT = (tVapor - tSurface) / M;
  for (let k = 0; k < M; k++) {
    const after = vaporDensity(tSurface + (k + 1) * dT, p);
    const dq = CV * dT +
      heatOfExpansion((before + after) / 2, tSurface + (k + 0.5) * dT, FLUID) *
        (1 / after - 1 / before);
    integral += dT / (q + dq / 2);
    q += dq;
    before = after;
  }
  return integral;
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
  return conductionIntegral(T_BOIL, tVapor, p, latentHeat(p));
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
 * @property {number} [nu] the viscosity, if not NU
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
/** Step 7c3's two checks, both at the higher pressure. With no superheat theory's rate is zero:
 * what is left is the heat the droplet makes for itself. At half the viscosity the spurious
 * currents are about twice as fast (docs/validation/static-droplet.md) and the droplet's size and
 * pressure the same. */
const UNHEATED = { ...PRESSED, name: "No superheat, at the higher pressure", tVapor: 0.86 };
const THIN = { ...PRESSED, name: "A higher pressure, half the viscosity", nu: NU / 2 };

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

/**
 * The heat the temperature update's latent-heat term takes from one cell in a step: T(∂p/∂T)_ρ
 * times the divergence of the velocity over the 18 neighbours, as the kernel takes it
 * (src/sim/temperature.wgsl, `divergence` in src/sim/unrolled.js). For a cell with no wall near.
 * @param {Float32Array} flow velocity and density per cell @param {Float32Array} t temperatures
 * @param {number} nx @param {number} ny the box's sides along x and y @param {number} k the cell
 */
function latentSink(flow, t, nx, ny, k) {
  let div = 0;
  for (let i = 1; i < Q; i++) {
    const [cx, cy, cz] = C[i], n = k + cx + nx * (cy + ny * cz);
    div += 3 * W[i] * (cx * flow[4 * n] + cy * flow[4 * n + 1] + cz * flow[4 * n + 2]);
  }
  return heatOfExpansion(flow[4 * k + 3], t[k], FLUID) * div;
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
        omega: omegaFor(c.nu ?? NU),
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
  const t = await fluid.heat.read();
  const flow = await readFloats(device, /** @type {GPUBuffer} */ (fluid.lattice.flow));
  fluid.destroy();
  /** What falls in a straight line with the edge at a radius (dropletRate). @param {number} D */
  const straight = (D) => D * D - D ** 3 / (3 * edge);
  const line = samples.map((
    s,
  ) => /** @type {[number, number]} */ ([s.steps, straight(s.diameter)]));
  const { slope, off } = fitLine(line);
  const first = samples[0], last = samples[samples.length - 1];
  const theory = dropletRate(tVapor, edgePressure);

  // Where the heat goes at the surface, at the end of the run (step 7c3). Shells a quarter of a
  // cell thick give the density and temperature outwards; the latent heat is summed within
  // REACH cells of the surface, which takes in all of it and a little of the vapor's warming.
  const R = last.diameter / 2, FINE = 4, REACH = 8;
  const shells = Array.from(
    { length: Math.floor((edge - 2) * FINE) },
    () => ({ n: 0, T: 0, rho: 0 }),
  );
  let sink = 0, moment = 0, inside = 0, insideCells = 0;
  for (let k = 0; k < cells; k++) {
    const d = distance[k], shell = shells[Math.floor(d * FINE)];
    if (!shell) continue;
    shell.n++;
    shell.T += t[k];
    shell.rho += flow[4 * k + 3];
    if (d < R - REACH) {
      inside += flow[4 * k + 3];
      insideCells++;
    }
    if (Math.abs(d - R) < REACH) {
      const taken = latentSink(flow, t, n, n, k);
      sink += taken;
      moment += taken * (d - R);
    }
  }
  // Near the middle some shells hold no cell (cells' centres are at half-integers): left out.
  const profile = shells.flatMap((s, b) =>
    s.n ? [{ r: (b + 0.5) / FINE, T: s.T / s.n, rho: s.rho / s.n }] : []
  );
  // The heat a unit of liquid has to take up to cross this surface, from its own densities and
  // temperatures: the sum the latent-heat term would make on a smooth flow straight outwards.
  let needed = 0;
  for (let b = 0; b + 1 < profile.length; b++) {
    const a = profile[b], next = profile[b + 1];
    if (a.r < R - REACH || next.r > R + REACH) continue;
    needed += heatOfExpansion((a.rho + next.rho) / 2, (a.T + next.T) / 2, FLUID) *
      (1 / next.rho - 1 / a.rho);
  }
  const rhoLiquid = inside / insideCells;
  // Liquid crossing the surface a step, from the fitted line at the last diameter.
  const D = last.diameter;
  const massRate = rhoLiquid * Math.PI * D * -slope / (4 * (1 - D / (2 * edge)));
  const taken = sink / massRate, offset = moment / sink;
  // The temperature where the heat is taken up: the shell nearest to it.
  const tSurface =
    profile.reduce((best, s) =>
      Math.abs(s.r - R - offset) < Math.abs(best.r - R - offset) ? s : best
    ).T;
  // Theory's mass rate (less 4πλ) from a surface at a temperature and radius, with a latent heat.
  const flowFrom = (
    /** @type {number} */ from,
    /** @type {number} */ radius,
    /** @type {number} */ latent,
  ) => conductionIntegral(from, tVapor, edgePressure, latent) / (1 / radius - 1 / edge);
  const plain = flowFrom(T_BOIL, R, latentHeat(edgePressure));
  const colder = flowFrom(tSurface, R, needed), outer = flowFrom(tSurface, R + offset, needed);
  const short = flowFrom(tSurface, R + offset, taken);
  /** Each as the factor it multiplies theory's rate by (the report says what each is). */
  const account = {
    surface: colder / plain,
    denser: MAXWELL.rhoL / rhoLiquid,
    outside: outer / colder,
    shortfall: short / outer,
    together: short / plain * MAXWELL.rhoL / rhoLiquid,
  };
  return {
    ...c,
    R,
    sink,
    taken,
    needed,
    offset,
    tSurface,
    account,
    leftOver: -slope / theory / account.together,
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
    const rate = crossing / (1 - rho(there) / rho(3));
    // The latent heat taken up for each unit evaporated, against what the layer's own densities
    // and temperatures call for, as for a droplet (evaporate). Nothing changes across the
    // layer, so the kernel's divergence is half the difference of the velocities either side.
    let sink = 0, moment = 0, needed = 0;
    // Not below z = 2: z - 1 would be the plate, whose velocity means nothing.
    for (let z = Math.max(2, Math.ceil(surface - 8)); z < surface + 8; z++) {
      const taken = heatOfExpansion(rho(z), t[at(z)], FLUID) *
        (flow[4 * at(z + 1) + 2] - flow[4 * at(z - 1) + 2]) / 2;
      sink += taken;
      moment += taken * (z - surface);
      needed += heatOfExpansion((rho(z) + rho(z + 1)) / 2, (t[at(z)] + t[at(z + 1)]) / 2, FLUID) *
        (1 / rho(z + 1) - 1 / rho(z));
    }
    return {
      // To the middle of the first held cell, where its temperature holds.
      gap: half - 2 - surface,
      rate,
      liquid: t[at(3)] / Tc,
      taken: sink / rate / needed,
      offset: moment / sink,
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
  return {
    tVapor,
    gap,
    rate,
    theory,
    ratio: rate / theory,
    liquid: mean((s) => s.liquid),
    taken: mean((s) => s.taken),
    offset: mean((s) => s.offset),
  };
}

/** Pass marks, proposed (step 7c2). The first is on the flat layer with the widest gap. */
const RATE_MARK = 0.1, BEND_MARK = 0.02;
/** Pass marks, proposed (step 7c3), both on Li, Yu & Luo's droplet: how far short of what its
 * evaporation needs the latent heat taken up falls, and how much of its rate is left once the
 * measured effects are counted. Set from the first runs (14% and 5%), with room. The first
 * guards the kernel. The second does not: it is worked out from what the run itself measured,
 * so a worse latent-heat term leaves it where it is. It guards the account, that the effects
 * named still add up to the rate. */
const SHORTFALL_MARK = 0.2, LEFT_MARK = 0.1;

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
  const unheated = await evaporate(device, UNHEATED);
  const thin = await evaporate(device, THIN);
  device.destroy();

  const layers = [narrow, middling, flat, flatMild];
  const all = [small, base, large, mild, pressed, wide];
  const ratios = all.map((r) => r.ratio);

  const pct = (/** @type {number} */ v, digits = 1) => `${(100 * v).toFixed(digits)}%`;
  const verdict = (/** @type {boolean} */ ok) => (ok ? "pass" : "**fail**");
  const above = (/** @type {number} */ ratio, digits = 1) =>
    `${pct(Math.abs(ratio - 1), digits)} ${ratio < 1 ? "slower" : "faster"}`;
  const times = (/** @type {number} */ factor) => `×${factor.toFixed(2)}`;
  /** How far short of what its evaporation needs a droplet's latent heat falls. */
  const shortfall = (/** @type {typeof base} */ r) => 1 - r.taken / r.needed;
  const shortfalls = all.map(shortfall), offsets = all.map((r) => r.offset);
  const leftOvers = all.map((r) => Math.abs(r.leftOver - 1));
  const surfaceCells = (/** @type {typeof base} */ r) => 4 * Math.PI * r.R * r.R;
  /** The heat a step a droplet's evaporation needs taken up and its latent-heat term does not. */
  const shortBy = (/** @type {typeof base} */ r) => (r.needed - r.taken) * r.sink / r.taken;

  const md = `# Evaporation

Step 7c2's check of evaporation against theory, with step 7c3's account of why droplets are
faster. Liquid in hotter vapor takes heat from it and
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
  }. Three measured effects
account for it to within ${
    pct(Math.max(...leftOvers), 0)
  } (below): at a droplet's surface the latent-heat term
takes up ${pct(Math.min(...shortfalls), 0)} to ${
    pct(Math.max(...shortfalls), 0)
  } less heat than the evaporation needs, the heat is taken up
${Math.min(...offsets).toFixed(1)} to ${
    Math.max(...offsets).toFixed(1)
  } cells outside the surface, and the surface is colder than theory takes it to
be. The droplets' rates carry no pass mark; the shortfall and what the three effects leave over
do. Only the shortfall's guards the simulation: what is left over is worked out from the run's own
measurements, so its mark says the account still adds up, not that the droplet is right. The
marks are proposed (steps 7c2 and 7c3), for the engineer reviewing the physics to approve.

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
        [
          "Li, Yu & Luo's droplet: latent heat taken up, short of what its evaporation needs",
          pct(shortfall(base)),
          `under ${pct(SHORTFALL_MARK, 0)}`,
          verdict(Math.abs(shortfall(base)) < SHORTFALL_MARK),
        ],
        [
          "Li, Yu & Luo's droplet: rate left over once the measured effects are counted",
          above(base.leftOver),
          `within ${pct(LEFT_MARK, 0)}`,
          verdict(Math.abs(base.leftOver - 1) < LEFT_MARK),
        ],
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
      [
        "Gap to the edge",
        "Vapor",
        "Rate",
        "Theory's",
        "Against theory",
        "Liquid's temperature",
        "Latent heat taken up, against needed",
        "Taken up, cells outside the surface",
      ],
      layers.map((r) => [
        r.gap.toFixed(1),
        `${r.tVapor.toFixed(2)} Tc`,
        r.rate.toExponential(2),
        r.theory.toExponential(2),
        above(r.ratio),
        `${r.liquid.toFixed(4)} Tc`,
        `${pct(Math.abs(r.taken - 1))} ${r.taken < 1 ? "less" : "more"}`,
        r.offset.toFixed(2),
      ]),
    )
  }

The liquid is colder than the 0.86 Tc it boils at, and the faster it evaporates the colder it is:
by ${(0.86 - narrow.liquid).toFixed(3)} Tc at the narrowest gap and
${(0.86 - flat.liquid).toFixed(3)} Tc at the widest. The surface is about five cells thick and
takes up heat through all of it, so the temperature still falls on the way in through it; that is
the likely reason, not a tested one. The rate is off by more the narrower the gap, as if the heat were
taken up about a cell outside the surface, and it is: the last column is where the latent heat
is taken up, on average, measured outwards from where the density crosses the mean of liquid's
and vapor's (how both columns are measured: "Why droplets evaporate faster").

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

The theory takes the surface to be thin and at the boiling temperature, and every unit of liquid
to take its whole latent heat from the heat conducted to it. On a simulated droplet none of the
three holds, and each can be measured. At the end of each run the temperature update's own
latent-heat term, T(∂p/∂T)_ρ ∇·u, is summed over the cells within 8 of the surface (where the
density crosses the mean of liquid's and vapor's). That is the heat taken up. What the evaporation
needs is the same sum on a smooth flow straight outwards, ∫T(∂p/∂T)_ρ d(1/ρ) along the
droplet's own densities and temperatures, times the liquid crossing the surface, from the fitted
line.

- **The latent-heat term takes up too little.** On a droplet it takes up
  ${pct(Math.min(...shortfalls), 0)} to ${
    pct(Math.max(...shortfalls), 0)
  } less than the evaporation needs; on a flat layer, ${
    pct(Math.min(...layers.map((r) => r.taken)) - 1, 0)
  } to ${
    pct(Math.max(...layers.map((r) => r.taken)) - 1, 0)
  } more. The liquid evaporates all the same, so less heat has to be conducted to it. This is
  the false heat of a droplet at rest ([false heat](false-heat.md)), and more of it. With no
  superheat, at the higher pressure, the term does not take heat up but makes it,
  ${(-unheated.sink).toFixed(3)} a step, and the droplet's D² still falls, at ${
    unheated.rate.toExponential(1)
  }, which needs ${
    (unheated.needed * unheated.sink / unheated.taken).toFixed(3)
  } taken up: short by ${shortBy(unheated).toFixed(3)} a step, ${
    (shortBy(unheated) / surfaceCells(unheated)).toExponential(1)
  } for each cell of surface. The same droplet in vapor at 1.00 Tc is short by ${
    shortBy(pressed).toFixed(3)
  } a step, ${(shortBy(pressed) / surfaceCells(pressed)).toExponential(1)} for each cell of
  surface.
- **Not the speed of the spurious currents.** At half the viscosity the fastest flow is ${
    thin.fastest.toExponential(1)
  } against ${pressed.fastest.toExponential(1)}, and the droplet is short by ${
    pct(shortfall(thin))
  } against ${pct(shortfall(pressed))} and ${above(thin.ratio)} than theory against ${
    above(pressed.ratio)
  }.
- **The heat is taken up outside the surface**, ${Math.min(...offsets).toFixed(1)} to ${
    Math.max(...offsets).toFixed(1)
  } cells outside on a droplet, against ${Math.min(...layers.map((r) => r.offset)).toFixed(1)} to ${
    Math.max(...layers.map((r) => r.offset)).toFixed(1)
  } on a flat layer. Round a droplet most of the temperature's fall is close to the surface: the
  heat reaching Li, Yu & Luo's droplet is that of a flat gap ${
    (base.R * (1 - base.R / base.edge)).toFixed(0)
  } cells wide, so a cell matters.
- **The surface is colder than the boiling temperature.** This model keeps denser vapor round a
  small droplet than over a flat surface ([static droplet](static-droplet.md)), so at the pressure
  of boiling a droplet has to cool before it stops evaporating, and the hot vapor is then further
  above it. With the edge held at the pressure such a droplet has at rest, ${pressed.press} times
  higher, the droplet is warmer (${pressed.last.temperature.toFixed(3)} Tc at the end, against
  ${base.last.temperature.toFixed(3)}) and ${above(pressed.ratio, 0)} than theory, against
  ${above(base.ratio, 0)}.
- **Not the edge's distance:** with the edge a third further out the droplet is
  ${above(wide.ratio, 0)} than theory.

Each effect as the factor it multiplies theory's rate by, from theory worked out again with what
was measured: the surface's temperature in place of the boiling temperature (with the latent heat
needed there), the surface moved out to where the heat is taken up, and the latent heat taken up
in place of the latent heat needed. The liquid is also denser than theory takes it to be, which
slows D² a little. What is left over is not explained; a droplet still cooling gives up heat that
the theory, which takes everything as steady, leaves out.

${
    table(
      [
        "Droplet",
        "Against theory",
        "Surface's temperature",
        "its effect",
        "Denser liquid",
        "Heat taken up outside",
        "its effect",
        "Latent heat short by",
        "its effect",
        "Together",
        "Left over",
      ],
      [...all, thin].map((r) => [
        r.name,
        times(r.ratio),
        `${(r.tSurface / Tc).toFixed(3)} Tc`,
        times(r.account.surface),
        times(r.account.denser),
        `${r.offset.toFixed(2)} cells`,
        times(r.account.outside),
        pct(shortfall(r)),
        times(r.account.shortfall),
        times(r.account.together),
        times(r.leftOver),
      ]),
    )
  }

For the kettle: expect small droplets to evaporate markedly faster than a real fluid's would. The
largest part is the latent-heat term on a curved surface; a divergence taken another way is
untried.

## Not covered here

- Other conductivities: 0.2 everywhere is Li, Yu & Luo's choice. Li et al. 2015's, 0.028 times the
  density, gives liquid about the same and vapor about a nineteenth of it.
- A droplet on a wall, or falling, or a bubble.
- Condensation.
- The theory's own error from taking everything as steady: not separated out.
- Why the latent-heat term falls short on a curved surface and not on a flat one.
- A cylinder of liquid, curved one way only: not run.
`;

  /** @type {import("./approved.js").Numbers} what the guard compares with the last approved run */
  const numbers = {
    "flat layer, rate off theory": { error: Math.abs(flat.ratio - 1), mark: RATE_MARK },
    "straightness of Li, Yu & Luo's droplet's line": { error: base.bend, mark: BEND_MARK },
    "Li, Yu & Luo's droplet, latent heat short of needed": {
      error: Math.abs(shortfall(base)),
      mark: SHORTFALL_MARK,
    },
    "Li, Yu & Luo's droplet, rate left over": {
      error: Math.abs(base.leftOver - 1),
      mark: LEFT_MARK,
    },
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

  for (const r of [...all, thin]) {
    if (!(r.last.diameter < r.first.diameter) || r.last.drift > 3) {
      throw new Error(`${r.name}: it did not shrink in place (moved ${r.last.drift} cells)`);
    }
  }
  if (!(Math.abs(flat.ratio - 1) < RATE_MARK)) {
    throw new Error(`a flat layer evaporates at ${flat.ratio} of theory's rate`);
  }
  if (!(Math.abs(shortfall(base)) < SHORTFALL_MARK)) {
    throw new Error(
      `the latent heat taken up is ${pct(shortfall(base))} short; expected under ${
        pct(SHORTFALL_MARK, 0)
      }`,
    );
  }
  if (!(Math.abs(base.leftOver - 1) < LEFT_MARK)) {
    throw new Error(
      `the measured effects leave ${base.leftOver} of the rate; expected within ${
        pct(LEFT_MARK, 0)
      } of it`,
    );
  }
  if (!(base.bend < BEND_MARK)) {
    throw new Error(`the line is ${pct(base.bend)} off straight; expected under 2%`);
  }
  failIfMoved(moved);
});
