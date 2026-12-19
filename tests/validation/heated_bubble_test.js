// Bubbles with heat (step 7d): step 6a's bubbles under a free surface again, with the
// temperature followed and its latent heat on. At one temperature every one was gone within 950
// steps (docs/validation/still-bubble.md). Two questions: how much longer does a bubble last
// when the heat its condensing vapor gives up has to be conducted away, and how much hotter than
// boiling must the pool be for a bubble to stay open? Writes docs/validation/heated-bubble.md
// for the engineer reviewing the physics.
//
// The pool is a layer of liquid 3 bubble diameters thick and 3 across, with vapor above and
// below it and an open edge beyond the vapor, held at 0.86 Tc and at the pressure of boiling
// there (docs/features/heated-fluid.md), so the pool's pressure stays put whatever the liquid's
// temperature. No gravity; conduction is Li et al. 2015's (c_v 6, a conductivity of 0.028 times
// the density), the paper step 8's kettle is compared with.
//
// Reference for the superheat a bubble needs: Laplace's law with the flat surface's tension
// (step 3b), 2γ/R, and the equation of state's saturation curve: the temperature at which the
// vapor pressure is the pool's plus 2γ/R. Nothing is fitted. The latent heat at the surface is
// compared as the evaporation suite compares a droplet's (evaporation_test.js, `evaporate`).
//
// Takes about twelve minutes on the M4 Max.

import { openGpu } from "../../src/commands/gpu.js";
import { omegaFor } from "../../src/physics/cascaded.js";
import { C, Q, W } from "../../src/physics/d3q19.js";
import { coexistence, spinodals } from "../../src/physics/maxwell.js";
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
const Tc = criticalPoint(FLUID).Tc;
const T_BOIL = 0.86 * Tc;
const MAXWELL = coexistence(T_BOIL, FLUID);
/** The pool's pressure: that of boiling at 0.86 Tc, held by the open edge. */
const P_POOL = MAXWELL.pSat;
/** A cell is counted as vapor where its density is below this. */
const MID = 0.5 * (MAXWELL.rhoL + MAXWELL.rhoV);
const NU = 0.1;
const RATES = { bulk: 0.8, third: 1.2, fourth: 1.2 };
/** Li et al. 2015's conduction (docs/features/temperature.md, "Decisions"). */
const LI_2015 = { cv: 6, lambdaPerRho: 0.028 };
/** Li, Yu & Luo 2022's, which the evaporation suite's droplets have. */
const LI_2022 = { cv: 5, lambda: 0.2 };
/** Width of the starting tanh profiles, in cells, as step 6a's. */
const START_WIDTH = 5;
/** The surface tension of a flat surface, from the static droplets (step 3b). */
const GAMMA = 0.068;

/** Starting diameters, in cells: step 6a's pool sizes, without 16 and 24. */
const SIZES = [12, 20, 32, 48];
/** One more at boiling only: its box is 9.4 million cells. */
const LARGEST = 64;
/** Superheats tried, as shares of Tc above boiling. Past about 9% no liquid exists at the
 * pool's pressure (spinodalSuperheat). */
const SUPERHEATS = [0.01, 0.02, 0.03, 0.04, 0.05, 0.06, 0.07, 0.08];
/** A bubble at boiling is followed until it is gone, or this long. */
const LIFE_STEPS = 40000;
/** A bubble in a superheated pool is judged by its volume at this step against SETTLED. */
const JUDGE_STEPS = 10000;
/** By this step the start's ringing is over (the fastest flow is under a tenth of its peak). */
const SETTLED = 2000;
/** A bubble whose volume changed by less than this between SETTLED and JUDGE_STEPS holds. */
const HOLDS_WITHIN = 0.05;
/** A run stops once the vapor has this many times the bubble's starting volume. */
const GREW = 3;
/** The rise the lifetimes are set against, as step 6a's: a pool this deep, at this gravity. */
const POOL_DEPTH = 60;
const GRAVITY = 3e-5;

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
 * The density of liquid at a temperature and the pool's pressure: above boiling it is liquid
 * that has not boiled yet (metastable). NaN past the temperature where no liquid exists.
 * @param {number} T @returns {number}
 */
function liquidDensity(T) {
  const floor = spinodals(T, FLUID).liquid;
  return bisect((rho) => pressure(rho, T, FLUID) - P_POOL, floor, 1 / FLUID.b - 1e-6);
}

/** The temperature at which the vapor pressure is p. @param {number} p @returns {number} */
function boilingTemperature(p) {
  return bisect((T) => coexistence(T, FLUID).pSat - p, 0.7 * Tc, 0.999 * Tc);
}

/** The superheat, as a share of Tc, past which no liquid exists at the pool's pressure: where
 * the liquid's spinodal reaches it. */
const spinodalSuperheat = (bisect(
  (T) => pressure(spinodals(T, FLUID).liquid, T, FLUID) - P_POOL,
  T_BOIL,
  0.999 * Tc,
) - T_BOIL) / Tc;

/**
 * The superheat, as a share of Tc, at which a bubble of a radius neither grows nor shrinks by
 * Laplace's law: its vapor, at the liquid's temperature, has the pool's pressure plus 2γ/R.
 * @param {number} radius @returns {number}
 */
const laplaceSuperheat = (radius) =>
  (boilingTemperature(P_POOL + 2 * GAMMA / radius) - T_BOIL) / Tc;

/**
 * An estimate of the speed a bubble would rise at, in cells a step, as in
 * still_bubble_test.js: the slower of Hadamard-Rybczynski's and Davies-Taylor's (Clift, Grace &
 * Weber 1978, Eq. 3-15 and 8-9). Step 6b measures it.
 * @param {number} d @returns {number}
 */
function riseSpeed(d) {
  const lighter = (MAXWELL.rhoL - MAXWELL.rhoV) / MAXWELL.rhoL;
  return Math.min(GRAVITY * d ** 2 * lighter / (12 * NU), 0.711 * Math.sqrt(GRAVITY * d * lighter));
}
/** @param {number} d @returns {number} steps to rise through the pool */
const riseSteps = (d) => POOL_DEPTH / riseSpeed(d);

/**
 * @typedef {object} Case one bubble in one pool
 * @property {number} d0 the bubble's starting diameter, in cells
 * @property {number} superheat the pool's temperature above boiling, as a share of Tc
 * @property {boolean} [cold] without latent heat: step 6a's bubble, in this suite's box
 * @property {{ cv: number, lambda?: number, lambdaPerRho?: number }} [conduction] if not LI_2015
 */

/**
 * @typedef {object} Pool a bubble in its pool, ready to step
 * @property {import("../../src/sim/heated_fluid.js").HeatedFluid} fluid
 * @property {number} across the box's side along x and y @property {number} nz
 * @property {number} half half the pool's thickness
 */

/**
 * A bubble in the middle of a layer of liquid 3 diameters thick, vapor above and below it, and
 * beyond the vapor an open edge at boiling. The liquid and the bubble's vapor start at the
 * pool's temperature: the liquid at the density it has there at the pool's pressure, the vapor
 * at the density of vapor boiling at that temperature. With no superheat that is step 6a's
 * start, everything at Maxwell's densities.
 * @param {GPUDevice} device @param {Case} c
 * @returns {Promise<Pool>}
 */
async function makePool(device, c) {
  const { d0 } = c, tPool = T_BOIL + c.superheat * Tc;
  const rhoLiquid = liquidDensity(tPool), rhoBubble = coexistence(tPool, FLUID).rhoV;
  if (!Number.isFinite(rhoLiquid)) throw new Error(`no liquid at a superheat of ${c.superheat}`);
  const across = 3 * d0, half = 1.5 * d0;
  // Room for the pool's own vapor, and two cells of open edge at each end.
  const nz = 2 * Math.ceil(half + Math.max(d0 / 2, 12) + 2);
  const cells = across * across * nz, mid = across / 2, cz = nz / 2;
  const f = new Float32Array(cells * Q), T = new Float32Array(cells), kind = new Uint8Array(cells);
  const rest = cascadedEquilibrium(1, 0, 0, 0);
  for (let k = 0; k < cells; k++) {
    const x = k % across, y = Math.floor(k / across) % across, z = Math.floor(k / across ** 2);
    if (z < 2 || z >= nz - 2) kind[k] = OPEN;
    // Each is 1 in the liquid: inside the layer, and outside the bubble.
    const inLayer = 0.5 + 0.5 * Math.tanh(2 * (half - Math.abs(z + 0.5 - cz)) / START_WIDTH);
    const r = Math.hypot(x + 0.5 - mid, y + 0.5 - mid, z + 0.5 - cz);
    const outside = 0.5 + 0.5 * Math.tanh(2 * (r - d0 / 2) / START_WIDTH);
    const inPool = rhoBubble + (rhoLiquid - rhoBubble) * outside;
    const rho = MAXWELL.rhoV + (inPool - MAXWELL.rhoV) * inLayer;
    T[k] = kind[k] === OPEN ? T_BOIL : T_BOIL + (tPool - T_BOIL) * inLayer;
    for (let i = 0; i < Q; i++) f[i * cells + k] = rho * rest[i];
  }
  const fluid = await createHeatedFluid(device, { nx: across, ny: across, nz }, "esoteric-pull", {
    flow: {
      omega: omegaFor(NU),
      rates: RATES,
      phase: { fluid: FLUID, temperature: 0.5 * (T_BOIL + tPool), sigma: SIGMA },
    },
    conduction: c.conduction ?? LI_2015,
    solid: kind,
    openEdgeDensity: MAXWELL.rhoV,
    latentHeat: !c.cold,
  });
  fluid.upload(f, T);
  return { fluid, across, nz, half };
}

/**
 * @param {GPUDevice} device @param {Pool} pool @param {number} step run on to this step
 */
function advanceTo(device, pool, step) {
  while (pool.fluid.steps < step) {
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pool.fluid.encode(pass, Math.min(250, step - pool.fluid.steps));
    pass.end();
    device.queue.submit([encoder.finish()]);
  }
}

/**
 * @typedef {object} Look what one look at a pool measures
 * @property {number} step
 * @property {number} volume vapor cells in the pool's middle
 * @property {number} diameter of the sphere with that volume
 * @property {number} elsewhere vapor cells further than a starting diameter from the centre:
 *   the pool boiling of itself, not the bubble
 * @property {number} inside mean temperature of the vapor cells, as a share of Tc
 * @property {number} fastest largest |u| in the pool's middle
 */

/**
 * @param {GPUDevice} device @param {Pool} pool @param {number} d0
 * @returns {Promise<{ look: Look, flow: Float32Array, t: Float32Array }>}
 */
async function lookAt(device, pool, d0) {
  const { fluid, across, nz, half } = pool, layer = across * across;
  const t = await fluid.heat.read();
  const flow = await readFloats(device, /** @type {GPUBuffer} */ (fluid.lattice.flow));
  const mid = across / 2, cz = nz / 2;
  let volume = 0, elsewhere = 0, warmth = 0, fastest2 = 0;
  // Only the layer's middle is counted: the vapor above and below it is not the bubble.
  for (let k = layer * Math.ceil(cz - half + 4); k < layer * Math.floor(cz + half - 4); k++) {
    const rho = flow[4 * k + 3];
    if (!Number.isFinite(rho) || !Number.isFinite(t[k])) {
      throw new Error(`a ${d0}-cell bubble's pool was lost by step ${fluid.steps}`);
    }
    fastest2 = Math.max(fastest2, flow[4 * k] ** 2 + flow[4 * k + 1] ** 2 + flow[4 * k + 2] ** 2);
    if (rho >= MID) continue;
    volume++;
    warmth += t[k];
    const x = k % across, y = Math.floor(k / across) % across, z = Math.floor(k / layer);
    if (Math.hypot(x + 0.5 - mid, y + 0.5 - mid, z + 0.5 - cz) > d0) elsewhere++;
  }
  return {
    look: {
      step: fluid.steps,
      volume,
      diameter: 2 * Math.cbrt(3 * volume / (4 * Math.PI)),
      elsewhere,
      inside: volume ? warmth / volume / Tc : NaN,
      fastest: Math.sqrt(fastest2),
    },
    flow,
    t,
  };
}

/** How often a run is looked at: often while step 6a's bubbles were dying, then less.
 * @param {number} step @returns {number} */
const lookEvery = (step) => (step < 400 ? 25 : step < 2000 ? 100 : 500);

/**
 * @typedef {"gone" | "shrinks" | "holds" | "grows" | "boils"} Fate
 * @typedef {object} Run
 * @property {Case} c @property {Look[]} looks
 * @property {number | null} gone the first look at which no vapor cell was left
 * @property {Fate} fate "boils": vapor opened in the pool away from the bubble
 * @property {number} change the volume at the last look over that at SETTLED, less 1; NaN if
 *   the run ended before SETTLED
 */

/**
 * Follow a bubble until it is gone, has grown GREW-fold, the pool boils of itself, or `steps`.
 * @param {GPUDevice} device @param {Case} c @param {number} steps
 * @returns {Promise<Run>}
 */
async function follow(device, c, steps) {
  const pool = await makePool(device, c), startVolume = Math.PI * c.d0 ** 3 / 6;
  /** @type {Look[]} */
  const looks = [];
  /** @type {Fate | null} */
  let ended = null;
  for (let step = lookEvery(0); step <= steps && !ended; step += lookEvery(step)) {
    advanceTo(device, pool, step);
    const { look } = await lookAt(device, pool, c.d0);
    looks.push(look);
    if (look.elsewhere > 0) ended = "boils";
    else if (look.volume === 0) ended = "gone";
    else if (look.volume > GREW * startVolume) ended = "grows";
  }
  pool.fluid.destroy();
  const last = looks[looks.length - 1], settled = looks.find((l) => l.step === SETTLED);
  const change = settled && last.step > SETTLED ? last.volume / settled.volume - 1 : NaN;
  return {
    c,
    looks,
    gone: ended === "gone" ? last.step : null,
    change,
    fate: ended ??
      (change > HOLDS_WITHIN ? "grows" : change < -HOLDS_WITHIN ? "shrinks" : "holds"),
  };
}

/**
 * The divergence of the velocity at a cell over the 18 neighbours, as the temperature update
 * takes it (`divergence` in src/sim/unrolled.js), and the same from the density's own change:
 * −(∂ρ/∂t + u·∇ρ)/ρ, the time difference over the steps either side and ∇ρ over the same 18
 * neighbours. In the continuum the two are equal. For a cell with no wall near.
 * @param {Float32Array} before flow a step earlier @param {Float32Array} flow
 * @param {Float32Array} after flow a step later
 * @param {number} nx @param {number} ny @param {number} k the cell
 * @returns {{ velocity: number, density: number }}
 */
function divergences(before, flow, after, nx, ny, k) {
  let velocity = 0, gx = 0, gy = 0, gz = 0;
  for (let i = 1; i < Q; i++) {
    const [cx, cy, cz] = C[i], n = k + cx + nx * (cy + ny * cz), w = 3 * W[i];
    velocity += w * (cx * flow[4 * n] + cy * flow[4 * n + 1] + cz * flow[4 * n + 2]);
    gx += w * cx * flow[4 * n + 3];
    gy += w * cy * flow[4 * n + 3];
    gz += w * cz * flow[4 * n + 3];
  }
  const carried = flow[4 * k] * gx + flow[4 * k + 1] * gy + flow[4 * k + 2] * gz;
  const density = -((after[4 * k + 3] - before[4 * k + 3]) / 2 + carried) / flow[4 * k + 3];
  return { velocity, density };
}

/** Steps between the two looks an account takes its rate of evaporation from. */
const ACCOUNT_SPAN = 2000;
/** The latent heat is summed within this many cells of the surface. */
const REACH = 6;

/**
 * Where the heat goes at a bubble's surface, as `evaporate` in evaporation_test.js has it for a
 * droplet: the temperature update's latent-heat term summed over the surface, against what the
 * vapor made (or lost) needs. The vapor made a step is the change of the bubble's own mass, its
 * volume times the density inside it, over ACCOUNT_SPAN steps ending at `at`.
 * @param {GPUDevice} device @param {Case} c @param {number} at
 */
async function account(device, c, at) {
  const pool = await makePool(device, c), { across, nz } = pool, cells = across * across * nz;
  /** The bubble's centre, radius and mass, and the mean density well inside it.
   * @param {Float32Array} flow @param {number} volume */
  const bubble = (flow, volume) => {
    const R = Math.cbrt(3 * volume / (4 * Math.PI)), centre = [0, 0, 0];
    let found = 0;
    for (let k = 0; k < cells; k++) {
      const z = Math.floor(k / across ** 2);
      if (flow[4 * k + 3] >= MID || Math.abs(z + 0.5 - nz / 2) > pool.half - 4) continue;
      centre[0] += k % across + 0.5;
      centre[1] += Math.floor(k / across) % across + 0.5;
      centre[2] += z + 0.5;
      found++;
    }
    const mean = centre.map((v) => v / found);
    /** @param {number} k @returns {number} the cell's distance from the bubble's centre */
    const distance = (k) =>
      Math.hypot(
        k % across + 0.5 - mean[0],
        Math.floor(k / across) % across + 0.5 - mean[1],
        Math.floor(k / across ** 2) + 0.5 - mean[2],
      );
    let inner = 0, innerCells = 0;
    for (let k = 0; k < cells; k++) {
      if (distance(k) < R - REACH) {
        inner += flow[4 * k + 3];
        innerCells++;
      }
    }
    const rhoInside = inner / innerCells;
    return { R, distance, rhoInside, mass: rhoInside * volume };
  };
  advanceTo(device, pool, at - ACCOUNT_SPAN);
  const first = await lookAt(device, pool, c.d0);
  const earlier = bubble(first.flow, first.look.volume);
  advanceTo(device, pool, at - 1);
  const before = (await lookAt(device, pool, c.d0)).flow;
  advanceTo(device, pool, at);
  const { look, flow, t } = await lookAt(device, pool, c.d0);
  advanceTo(device, pool, at + 1);
  const after = (await lookAt(device, pool, c.d0)).flow;
  pool.fluid.destroy();

  const now = bubble(flow, look.volume), { R, distance } = now;
  const FINE = 4;
  const shells = Array.from({ length: Math.ceil((R + REACH + 1) * FINE) }, () => ({
    n: 0,
    T: 0,
    rho: 0,
  }));
  let byVelocity = 0, byDensity = 0, moment = 0;
  for (let k = 0; k < cells; k++) {
    const d = distance(k), shell = shells[Math.floor(d * FINE)];
    if (!shell) continue;
    shell.n++;
    shell.T += t[k];
    shell.rho += flow[4 * k + 3];
    if (Math.abs(d - R) >= REACH) continue;
    const div = divergences(before, flow, after, across, across, k);
    const heat = heatOfExpansion(flow[4 * k + 3], t[k], FLUID);
    byVelocity += heat * div.velocity;
    byDensity += heat * div.density;
    moment += heat * div.velocity * (d - R);
  }
  const profile = shells.flatMap((s, b) =>
    s.n ? [{ r: (b + 0.5) / FINE, T: s.T / s.n, rho: s.rho / s.n }] : []
  );
  // The heat a unit of liquid has to take up to become the bubble's vapor, from the surface's
  // own densities and temperatures: the sum the term would make on a smooth flow straight
  // through the surface. Summed outwards, from vapor to liquid, so the sign is turned.
  let needed = 0;
  for (let b = 0; b + 1 < profile.length; b++) {
    const a = profile[b], next = profile[b + 1];
    if (a.r < R - REACH || next.r > R + REACH) continue;
    needed -= heatOfExpansion((a.rho + next.rho) / 2, (a.T + next.T) / 2, FLUID) *
      (1 / next.rho - 1 / a.rho);
  }
  /** Vapor made a step: negative for a bubble that is condensing. */
  const made = (now.mass - earlier.mass) / ACCOUNT_SPAN;
  /** @param {number} r @returns {number} the temperature of the shell nearest a radius */
  const temperatureAt = (r) =>
    profile.reduce((best, s) => (Math.abs(s.r - r) < Math.abs(best.r - r) ? s : best)).T;
  const tInside = temperatureAt(Math.max(R - REACH, 0.5));
  return {
    c,
    at,
    R,
    made,
    needed,
    byVelocity: byVelocity / made,
    byDensity: byDensity / made,
    offset: moment / byVelocity,
    surfaceCells: 4 * Math.PI * R * R,
    heatShort: needed * made - byVelocity,
    rhoInside: now.rhoInside,
    tInside: tInside / Tc,
    tLiquid: temperatureAt(R + REACH) / Tc,
    // The boiling temperature at the pressure inside the bubble.
    tBoilInside: boilingTemperature(pressure(now.rhoInside, tInside, FLUID)) / Tc,
    fastest: look.fastest,
  };
}

/** Pass marks, proposed (step 7d). */
/** A 20-cell bubble at boiling lasts at least this many times as long with heat as without. */
const LONGER_MARK = 10;
/** The lowest superheat at which the 32-cell bubble does not shrink, against Laplace's. */
const SUPERHEAT_MARK = 0.015;
/** The growing bubble's latent heat taken up, short of what its evaporation needs. */
const SHORTFALL_MARK = 0.2;

/** @param {number} x a fraction @param {number} [digits] @returns {string} */
const percent = (x, digits = 1) => `${(100 * x).toFixed(digits)}%`;
/** @param {number} n @returns {string} with thousands separators */
const count = (n) => Math.round(n).toLocaleString("en-US");
const verdict = (/** @type {boolean} */ ok) => (ok ? "pass" : "**fail**");

Deno.test("Heated bubble: under a free surface a bubble lasts many times longer with heat than without, and holds in a pool superheated by what Laplace's law gives", async () => {
  // The largest lattice is over WebGPU's default for one buffer binding.
  const { device } = await openGpu();
  /** @type {Run[]} */
  const cold = [];
  /** @type {Run[]} */
  const boiling = [];
  /** @type {Run[]} */
  const hot = [];
  for (const d0 of SIZES) cold.push(await follow(device, { d0, superheat: 0, cold: true }, 4000));
  for (const d0 of [...SIZES, LARGEST]) {
    boiling.push(await follow(device, { d0, superheat: 0 }, LIFE_STEPS));
  }
  for (const d0 of SIZES) {
    for (const superheat of SUPERHEATS) {
      hot.push(await follow(device, { d0, superheat }, JUDGE_STEPS));
    }
  }
  const other = await follow(device, { d0: 20, superheat: 0, conduction: LI_2022 }, LIFE_STEPS);
  // The lowest superheat at which each size does not shrink, and the bubble there.
  /** @param {number} d0 @returns {Run | undefined} */
  const firstKept = (d0) =>
    hot.find((r) => r.c.d0 === d0 && (r.fate === "holds" || r.fate === "grows"));
  const growing = hot.find((r) => r.c.d0 === 32 && r.fate === "grows");
  const condensing = await account(device, { d0: 32, superheat: 0 }, 6000);
  const held = firstKept(32);
  const resting = held ? await account(device, held.c, JUDGE_STEPS) : null;
  const evaporating = growing ? await account(device, growing.c, JUDGE_STEPS) : null;
  device.destroy();

  /** @param {Run[]} runs @param {number} d0 @returns {Run} */
  const of = (runs, d0) => /** @type {Run} */ (runs.find((r) => r.c.d0 === d0));
  /** @param {Run} r @returns {Look} */
  const lastLook = (r) => r.looks[r.looks.length - 1];
  /** @param {Run} r @param {number} step @returns {Look | undefined} */
  const lookAtStep = (r, step) => r.looks.find((l) => l.step === step);
  /** How long a bubble lasted, in words. @param {Run} r */
  const life = (r) =>
    r.gone !== null
      ? count(r.gone)
      : `over ${count(lastLook(r).step)} (${lastLook(r).diameter.toFixed(1)} cells left)`;
  /** A lifetime as a number: where a bubble outlasted its run, the run. @param {Run} r */
  const lifeSteps = (r) => r.gone ?? lastLook(r).step;

  const longer = lifeSteps(of(boiling, 20)) / lifeSteps(of(cold, 20));
  const kept32 = firstKept(32);
  const laplace32 = kept32
    ? laplaceSuperheat((lookAtStep(kept32, SETTLED) ?? lastLook(kept32)).diameter / 2)
    : NaN;
  const superheatOff = kept32 ? Math.abs(kept32.c.superheat - laplace32) : NaN;
  const shortfall = evaporating ? 1 - evaporating.byVelocity / evaporating.needed : NaN;

  const marks = [
    {
      name: "A 20-cell bubble at boiling: how many times longer it lasts with heat",
      found: `${longer.toFixed(0)} times (${life(of(boiling, 20))} steps against ${
        life(of(cold, 20))
      })`,
      mark: `at least ${LONGER_MARK} times`,
      ok: longer >= LONGER_MARK,
    },
    {
      name: "A 32-cell bubble: the lowest superheat at which it does not shrink, against Laplace's",
      found: kept32
        ? `${percent(kept32.c.superheat, 0)} of Tc against ${percent(laplace32)}`
        : "shrinks at every superheat tried",
      mark: `within ${percent(SUPERHEAT_MARK)} of Tc`,
      ok: superheatOff <= SUPERHEAT_MARK,
    },
    {
      name: "A growing 32-cell bubble: latent heat taken up, short of what its evaporation needs",
      found: evaporating ? percent(shortfall) : "no bubble grew",
      mark: `under ${percent(SHORTFALL_MARK, 0)}`,
      ok: Math.abs(shortfall) < SHORTFALL_MARK,
    },
  ];
  /** @type {import("./approved.js").Numbers} */
  const numbers = {
    // Where the mark is a floor, how far the number is from it counts: the reciprocal's.
    "20-cell bubble: times longer with heat, inverted": {
      error: 1 / longer,
      mark: 1 / LONGER_MARK,
    },
    ...(kept32
      ? { "32-cell bubble: superheat off Laplace's": { error: superheatOff, mark: SUPERHEAT_MARK } }
      : {}),
    ...(evaporating
      ? {
        "growing 32-cell bubble: latent heat short of needed": {
          error: Math.abs(shortfall),
          mark: SHORTFALL_MARK,
        },
      }
      : {}),
  };

  const fateWord = (/** @type {Run} */ r) =>
    r.fate === "gone"
      ? `gone by ${count(/** @type {number} */ (r.gone))}`
      : r.fate === "boils"
      ? `the pool boils (step ${count(lastLook(r).step)})`
      : r.fate === "grows" && Number.isNaN(r.change)
      ? `grows ${GREW}-fold by ${count(lastLook(r).step)}`
      : `${r.fate} (${r.change > 0 ? "+" : "−"}${percent(Math.abs(r.change), 0)})`;
  /** @param {NonNullable<typeof resting>} a @returns {Array<string | number>} */
  const accountRow = (a) => [
    `${a.c.d0} cells, ${
      a.c.superheat ? `${percent(a.c.superheat, 0)} superheat` : "at boiling"
    }, step ${count(a.at)}`,
    (2 * a.R).toFixed(1),
    a.made.toExponential(2),
    a.needed.toFixed(3),
    a.byVelocity.toFixed(3),
    a.byDensity.toFixed(3),
    `${a.offset.toFixed(2)} cells`,
    (a.heatShort / a.surfaceCells).toExponential(1),
    `${a.tInside.toFixed(3)} Tc`,
    `${a.tBoilInside.toFixed(3)} Tc`,
    `${a.tLiquid.toFixed(3)} Tc`,
  ];
  const accounts = [condensing, resting, evaporating].filter((a) => a !== null);

  const md = `# Heated bubble: does heat keep a bubble open?

Step 7d's measurement: step 6a's bubbles under a free surface
([still bubble](still-bubble.md)) again, with the temperature followed and its latent heat on.
At one temperature every one was gone within 950 steps, sooner than it could rise. Written by
\`tests/validation/heated_bubble_test.js\` (\`scripts/test.sh validation\`); values in lattice
units, temperatures as shares of the critical temperature Tc.

Each bubble starts in the middle of a layer of liquid 3 diameters thick and 3 across, with vapor
above and below. Beyond the vapor is an open edge, held at 0.86 Tc and at the pressure of
boiling there ([heated fluid](../features/heated-fluid.md)), so the pool's pressure does not
move. The fluid is the papers', at viscosity ${NU}, with Li et al. 2015's conduction
(c_v = ${LI_2015.cv}, a conductivity of ${LI_2015.lambdaPerRho} times the density). No gravity:
nothing rises. A bubble's volume is the number of cells in the layer's middle whose density is
below the middle of Maxwell's two densities (${MID.toFixed(3)}), and its diameter that of the
sphere with that volume.

## Summary

The pass marks are proposed (step 7d), for the engineer reviewing the physics to approve.

${
    table(
      ["Test", "Found", "Pass mark (proposed)", "Result"],
      marks.map((m) => [m.name, m.found, m.mark, verdict(m.ok)]),
    )
  }

- **Heat slows the collapse ${
    Math.min(...SIZES.map((d0) => lifeSteps(of(boiling, d0)) / lifeSteps(of(cold, d0)))).toFixed(0)
  } to ${
    Math.max(...SIZES.map((d0) => lifeSteps(of(boiling, d0)) / lifeSteps(of(cold, d0)))).toFixed(0)
  }-fold.** In a pool at boiling a bubble still shrinks until it is gone, as a real one would:
  its surface tension squeezes its vapor above the pool's pressure. But the vapor can only
  condense as fast as the heat it gives up is conducted away.
- **A pool hot enough holds a bubble open.** The superheat each size needs is close to what
  Laplace's law gives, and large: this model's surface tension is large against its vapor
  pressure (2γ/R is ${percent(2 * GAMMA / 10 / P_POOL, 0)} of the vapor pressure for a 20-cell
  bubble; for a millimetre bubble in boiling water it is about 0.1%).
- **The pool cannot be hotter than ${percent(spinodalSuperheat)} of Tc above boiling**: past
  that no liquid exists at its pressure, and it boils everywhere at once. So no bubble much
  under ${
    (2 * bisect((R) => laplaceSuperheat(R) - spinodalSuperheat, 4, 40)).toFixed(0)
  } cells across can be held open at all (Laplace's law; the smallest held here is in the table
  below).

## At boiling: how long a bubble lasts

The pool and the bubble start at 0.86 Tc, at Maxwell's densities, as in step 6a. "Without heat"
is the same box with the latent heat switched off, which is step 6a's run but for the open
edge. The rise is step 6a's estimate, not a measurement: the time to rise through a
${POOL_DEPTH}-cell pool at lattice gravity ${GRAVITY}.

${
    table(
      [
        "Starting diameter",
        "Gone after (steps), without heat",
        "Gone after (steps), with heat",
        "Times longer",
        "Diameter at step " + count(SETTLED),
        "Estimated rise (steps)",
        "Lasts, against its rise",
      ],
      boiling.map((r) => {
        const c = cold.find((x) => x.c.d0 === r.c.d0);
        return [
          r.c.d0,
          c ? life(c) : "not run",
          life(r),
          c ? (lifeSteps(r) / lifeSteps(c)).toFixed(0) : "—",
          lookAtStep(r, SETTLED)?.diameter.toFixed(1) ?? "gone",
          count(riseSteps(r.c.d0)),
          `${r.gone === null ? "over " : ""}${(lifeSteps(r) / riseSteps(r.c.d0)).toFixed(1)} times`,
        ];
      }),
    )
  }

A bubble does not shrink evenly. In its first few hundred steps it is squeezed to a smaller
size, as fast as without heat, and its vapor warms as it is squeezed; the column "Diameter at
step ${count(SETTLED)}" is where that leaves it. From there it shrinks slowly, its vapor at the
boiling temperature of its own pressure, well above the pool's.

With Li, Yu & Luo 2022's conduction instead (c_v = ${LI_2022.cv}, a conductivity of
${LI_2022.lambda} everywhere, the evaporation suite's), the 20-cell bubble is gone after
${life(other)} steps, against ${life(of(boiling, 20))}.

![How long a bubble lasts](heated-bubble-lifetime.svg)

![A 32-cell bubble at boiling and above](heated-bubble-pool.svg)

## In a superheated pool

The liquid and the bubble's vapor start hotter than boiling by the superheat; the open edge
stays at boiling, so the pool's pressure is unchanged and its liquid is hotter than liquid at
that pressure should be. Each bubble runs ${count(JUDGE_STEPS)} steps and is judged by its
volume then against its volume at step ${count(SETTLED)}: within ${percent(HOLDS_WITHIN, 0)},
it holds. A run stops when the bubble is gone or has ${GREW} times its starting volume.

${
    table(
      ["Starting diameter", ...SUPERHEATS.map((s) => `${percent(s, 0)} of Tc`)],
      SIZES.map((d0) => [
        d0,
        ...SUPERHEATS.map((s) => {
          const r = hot.find((x) => x.c.d0 === d0 && x.c.superheat === s);
          return r ? fateWord(r) : "not run";
        }),
      ]),
    )
  }

The lowest superheat at which each bubble does not shrink, beside Laplace's law: the superheat
at which the vapor pressure is the pool's plus 2γ/R, with γ = ${GAMMA} from the static droplets
and R the bubble's radius at step ${count(SETTLED)}.

${
    table(
      [
        "Starting diameter",
        "Lowest superheat kept",
        "Diameter at step " + count(SETTLED),
        "Laplace's law",
        "Off by",
      ],
      SIZES.map((d0) => {
        const r = firstKept(d0);
        if (!r) return [d0, "none: shrinks or the pool boils at each", "—", "—", "—"];
        const d = (lookAtStep(r, SETTLED) ?? lastLook(r)).diameter, law = laplaceSuperheat(d / 2);
        return [
          d0,
          `${percent(r.c.superheat, 0)} of Tc`,
          d.toFixed(1),
          `${percent(law)} of Tc`,
          `${percent(Math.abs(r.c.superheat - law))} of Tc`,
        ];
      }),
    )
  }

![The superheat that keeps a bubble open](heated-bubble-superheat.svg)

For the kettle: Li et al. 2015 show no boiling at a wall 9.1% of Tc above boiling and boiling at
12.5% (\`research/validation.md\`); the false heat round a droplet at rest is 1.1% of Tc
([false heat](false-heat.md)).

## The latent heat at a bubble's surface

As for a droplet ([evaporation](evaporation.md)): the temperature update's latent-heat term,
T(∂p/∂T)_ρ ∇·u, summed over the cells within ${REACH} of the surface, for each unit of vapor
the bubble gains, beside what the surface's own densities and temperatures say a unit needs.
The vapor gained is the change of the bubble's mass over the ${count(ACCOUNT_SPAN)} steps
before. "From the density's change" is the same sum with ∇·u taken as −(∂ρ/∂t + u·∇ρ)/ρ, which
no kernel uses: in the continuum the two are equal.

${
    table(
      [
        "Bubble",
        "Diameter",
        "Vapor gained a step",
        "Heat needed a unit",
        "Taken up, from the velocity (the kernel's)",
        "Taken up, from the density's change",
        "Taken up outside the surface by",
        "Heat short a step, a cell of surface",
        "Vapor inside",
        "Boiling temperature at its pressure",
        "Liquid outside",
      ],
      accounts.map(accountRow),
    )
  }

${
    evaporating
      ? `On the growing bubble the kernel's term takes up ${percent(Math.abs(shortfall))} ${
        shortfall > 0 ? "less" : "more"
      } than the evaporation needs; a droplet's takes up 12% to
19% less.`
      : "No bubble grew, so there is no evaporating surface to compare with a droplet's."
  } A bubble that holds gains almost no vapor, so its "taken up" columns divide by almost
nothing: read its "heat short" column, which is the false heat of a surface at rest (a
droplet's is 1.0e-5 a step for each cell of surface).

## Not covered here

- Gravity, and a bubble that moves: step 6b. The rise times here are estimates.
- A bubble at a wall, which is where the kettle's are born: step 8.
- Bubbles of 16 and 24 cells, and the ${LARGEST}-cell bubble above boiling.
- How fast a bubble grows, against theory.
- Superheats between the whole percents tried.
- A pool whose temperature varies: here it is one temperature at the start, and cools from its
  own surface as it evaporates (about ${
    Math.sqrt(LI_2015.lambdaPerRho / LI_2015.cv * JUDGE_STEPS).toFixed(0)
  } cells deep by step ${count(JUDGE_STEPS)}).
`;

  /** @param {Run} r @returns {Array<[number, number]>} */
  const diameters = (r) => r.looks.map((l) => [l.step, l.diameter]);
  const kept = SIZES.flatMap((d0) => {
    const r = firstKept(d0);
    return r ? [{ d: (lookAtStep(r, SETTLED) ?? lastLook(r)).diameter, s: r.c.superheat }] : [];
  });
  const moved = await writeReport("heated-bubble", md, {
    "heated-bubble-lifetime": {
      title: "Lifetime under a free surface at boiling, with and without heat",
      xLabel: "starting diameter (cells)",
      yLabel: "steps",
      logY: true,
      series: [
        {
          name: "gone after, with heat",
          style: "dots",
          points: boiling.filter((r) => r.gone !== null).map((r) => [r.c.d0, lifeSteps(r)]),
        },
        {
          name: "gone after, without heat",
          style: "dots",
          points: cold.filter((r) => r.gone !== null).map((r) => [r.c.d0, lifeSteps(r)]),
        },
        {
          name: "estimated rise",
          style: "line",
          points: [...SIZES, LARGEST].map((d0) => [d0, riseSteps(d0)]),
        },
      ],
    },
    "heated-bubble-pool": {
      title: "A 32-cell bubble in pools at four superheats",
      xLabel: "steps",
      yLabel: "diameter (cells)",
      series: [
        {
          name: "at boiling",
          style: /** @type {"line"} */ ("line"),
          points: diameters(of(boiling, 32)),
        },
        ...[0.02, 0.04, 0.06].map((s) => ({
          name: `${percent(s, 0)} of Tc above`,
          style: /** @type {"line"} */ ("line"),
          points: diameters(
            /** @type {Run} */ (hot.find((r) => r.c.d0 === 32 && r.c.superheat === s)),
          ),
        })),
      ],
    },
    "heated-bubble-superheat": {
      title: "The lowest superheat at which a bubble does not shrink",
      xLabel: `diameter at step ${count(SETTLED)} (cells)`,
      yLabel: "superheat (share of Tc)",
      series: [
        {
          name: "found (whole percents tried)",
          style: "dots",
          points: kept.map((k) => [k.d, k.s]),
        },
        {
          name: "Laplace's law, 2γ/R",
          style: "line",
          points: Array.from({ length: 40 }, (_, i) => [14 + i, laplaceSuperheat((14 + i) / 2)]),
        },
        {
          name: "no liquid above this",
          style: "line",
          points: [[14, spinodalSuperheat], [53, spinodalSuperheat]],
        },
      ],
    },
  }, numbers);

  const failed = marks.filter((m) => !m.ok).map((m) => `${m.name}: ${m.found}`);
  if (failed.length > 0) throw new Error(`outside the pass marks: ${failed.join("; ")}`);
  failIfMoved(moved);
});
