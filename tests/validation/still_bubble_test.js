// A vapor bubble at rest in its liquid, without gravity, on the GPU with the simulation's own
// kernel (Esoteric Pull, the cascaded collision, the Peng-Robinson pseudopotential force with its
// consistency term): does it last long enough to rise (step 6a)? Writes
// docs/validation/still-bubble.md for the engineer reviewing the physics.
//
// Two settings. Sealed in a periodic box of liquid, a bubble is held only by the liquid's
// stiffness: if it shrinks, the liquid must stretch, its pressure falls and the bubble is let
// grow again. The larger the box, the less the liquid's pressure moves, and past some size
// nothing holds the bubble: thermodynamics puts the limit where
// 3 phi (rho_l - rho_v) (dp/drho)_l R / (2 gamma) falls to 1, phi the bubble's share of the box
// (docs/features/liquid-vapor-force.md, "Known limits"). Under a free surface, as in the kettle's pool, the flat surface keeps
// the liquid at the vapor pressure, and the bubble's vapor, squeezed by its surface tension to a
// higher pressure, condenses.
//
// Pass marks are approved (engineer, 2026-12-18; step 6a; docs/testing.md): bubbles started 20 and
// 32 cells across, in a box 3 diameters across at viscosity 0.1, settle within 10% of the diameter
// they started at and then keep their volume within 5% over HOLD_STEPS steps, longer than either
// would take to rise through the kettle's pool. Everything else is reported without a mark.
//
// Takes about four minutes: 24 sealed bubbles of up to 30,000 steps (the largest box is 192³,
// but a bubble that balloons or collapses stops its run), and 13 short runs under a free
// surface.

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

/** Pass mark (step 6a; docs/testing.md): the same as the visual engine's K1. */
const VOLUME_MARK = 0.05;
const MARKED_SIZES = [20, 32];
const MARKED_EDGE = 3;

const FLUID = PAPERS_FLUID;
const TEMPERATURE = 0.86 * criticalPoint(FLUID).Tc;
const MAXWELL = coexistence(TEMPERATURE, FLUID);
/** A cell is counted as the bubble's where its density is below this. */
const MID = 0.5 * (MAXWELL.rhoL + MAXWELL.rhoV);
const NU = 0.1;
const LOWER_VISCOSITIES = [0.05, 0.02];
const RATES = { bulk: 0.8, third: 1.2, fourth: 1.2 };
/** Width of the starting tanh profile, in cells, as the static droplet's. */
const START_WIDTH = 5;
/** The surface tension of a flat surface, from the static droplets (step 3b). */
const GAMMA = 0.068;

/** Starting diameters, in cells (step 6a: 12 to 32). */
const SIZES = [12, 16, 20, 24, 32];
/** The sealed boxes: cubes this many starting diameters across. */
const EDGES = [2, 3, 4, 6];
/**
 * Where a sealed bubble starts. Round a bubble this model's liquid is stretched far below
 * Maxwell's density and its vapor thinner than Maxwell's (the mirror of the dense vapor round a
 * droplet, docs/validation/static-droplet.md); started at Maxwell's densities, or at the
 * densities thermodynamics gives for the bubble's pressure jump, every bubble tried collapsed
 * within 2,000 steps. These are near where bubbles of 12 to 32 cells settled in trial runs.
 */
const START_STRETCH = 3.2; // the liquid starts at Maxwell's density less this over the diameter
const START_VAPOR = 0.23;
const SETTLE_STEPS = 10000;
const HOLD_STEPS = 20000;
const LOOK_EVERY = 1000;
/** A sealed run stops once the bubble has this many times its starting volume. */
const BALLOONED = 4;

/** Under a free surface: diameters, and how often and how long each is looked at. */
const POOL_SIZES = [12, 16, 20, 24, 32, 48, 64];
const POOL_LOWER_SIZES = [12, 20, 32];
const POOL_EVERY = 25;
const POOL_STEPS = 4000;
/** The rise the lifetimes are set against: a pool this deep, at this lattice gravity. */
const POOL_DEPTH = 60;
const GRAVITY = 3e-5;

/**
 * @typedef {object} Look what one look at the grid measures
 * @property {number} step
 * @property {number} volume cells below the mid density, in the part of the grid looked at
 * @property {number} diameter of the sphere with that volume
 * @property {number} centre density at the bubble's centre
 * @property {number} far density at the box's corner, the point furthest from the bubble
 * @property {number} maxSpeed largest |u| anywhere
 */

/**
 * Measure a bubble centred in the grid from the flow field, vec4f(u, rho) a cell.
 * @param {Float32Array} flow @param {{ nx: number, ny: number, nz: number }} dims
 * @param {number} step
 * @param {[number, number]} [zRange] count the bubble's cells between these z only
 * @returns {Look | null} null if the run blew up
 */
function measure(flow, dims, step, zRange = [0, dims.nz]) {
  const { nx, ny, nz } = dims;
  let volume = 0, maxSpeed2 = 0, sum = 0;
  for (let z = 0; z < nz; z++) {
    const counted = z >= zRange[0] && z < zRange[1];
    for (let n = nx * ny * z; n < nx * ny * (z + 1); n++) {
      const rho = flow[4 * n + 3];
      sum += rho;
      if (counted && rho < MID) volume++;
      const speed2 = flow[4 * n] ** 2 + flow[4 * n + 1] ** 2 + flow[4 * n + 2] ** 2;
      if (speed2 > maxSpeed2) maxSpeed2 = speed2;
    }
  }
  // A run that blew up: a NaN anywhere reaches the sum.
  if (!Number.isFinite(sum)) return null;
  return {
    step,
    volume,
    diameter: 2 * Math.cbrt(3 * volume / (4 * Math.PI)),
    centre: flow[4 * (nx / 2 + nx * (ny / 2 + ny * (nz / 2))) + 3],
    far: flow[3],
    maxSpeed: Math.sqrt(maxSpeed2),
  };
}

/**
 * A lattice at rest with the given density in each cell.
 * @param {GPUDevice} device @param {{ nx: number, ny: number, nz: number }} dims
 * @param {number} nu @param {(x: number, y: number, z: number) => number} rhoAt
 */
async function latticeAtRest(device, dims, nu, rhoAt) {
  const { nx, ny, nz } = dims, cells = nx * ny * nz;
  const rest = cascadedEquilibrium(1, 0, 0, 0);
  const start = new Float32Array(cells * Q);
  for (let z = 0; z < nz; z++) {
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        const n = x + nx * (y + ny * z), rho = rhoAt(x, y, z);
        for (let i = 0; i < Q; i++) start[i * cells + n] = rest[i] * rho;
      }
    }
  }
  const lattice = await createCollideStream(device, dims, "esoteric-pull", {
    omega: omegaFor(nu),
    rates: RATES,
    phase: { fluid: FLUID, temperature: TEMPERATURE, sigma: SIGMA },
  });
  lattice.upload(start);
  return lattice;
}

/**
 * Run the lattice on to the given step and read its flow field.
 * @param {GPUDevice} device
 * @param {Awaited<ReturnType<typeof createCollideStream>>} lattice @param {number} step
 * @returns {Promise<Float32Array>}
 */
async function flowAt(device, lattice, step) {
  while (lattice.steps < step) {
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    lattice.encode(pass, Math.min(500, step - lattice.steps));
    pass.end();
    device.queue.submit([encoder.finish()]);
  }
  if (!lattice.flow) throw new Error("no flow field with the force on");
  return await readFloats(device, lattice.flow);
}

/**
 * @typedef {object} Start how a sealed bubble starts
 * @property {number} diameter @property {number} rhoL the liquid's density
 * @property {number} rhoV the vapor's
 */

/** @param {number} d0 @returns {Start} the start in the smallest box: a guess (START_STRETCH) */
const guessedStart = (d0) => ({
  diameter: d0,
  rhoL: MAXWELL.rhoL - START_STRETCH / d0,
  rhoV: START_VAPOR,
});

/**
 * @typedef {"holds" | "drifts" | "ballooned" | "collapsed" | "blew up"} Fate
 * @typedef {object} Sealed a bubble sealed in a periodic cube of liquid
 * @property {number} d0 starting diameter @property {number} edge the cube's, in cells
 * @property {number} nu @property {Start} start
 * @property {Look[]} looks every LOOK_EVERY steps, until the end or the bubble's
 * @property {Look | null} settled the look at SETTLE_STEPS, if the bubble was still there
 * @property {number} drift largest change of volume after SETTLE_STEPS, as a fraction of the
 *   settled volume; NaN if the bubble never settled
 * @property {Fate} fate
 */

/**
 * Start a bubble at rest in a cube of liquid and watch it.
 * @param {GPUDevice} device
 * @param {{ d0: number, edge: number, nu: number, start: Start }} setup
 * @returns {Promise<Sealed>}
 */
async function runSealed(device, { d0, edge, nu, start }) {
  const dims = { nx: edge, ny: edge, nz: edge }, c = edge / 2;
  const { rhoL, rhoV, diameter } = start;
  const lattice = await latticeAtRest(device, dims, nu, (x, y, z) =>
    0.5 * (rhoL + rhoV) +
    0.5 * (rhoL - rhoV) *
      Math.tanh(2 * (Math.hypot(x - c, y - c, z - c) - diameter / 2) / START_WIDTH));
  const startVolume = Math.PI * diameter ** 3 / 6;
  /** @type {Look[]} */
  const looks = [];
  /** @type {Fate | null} */
  let ended = null;
  for (let step = LOOK_EVERY; step <= SETTLE_STEPS + HOLD_STEPS; step += LOOK_EVERY) {
    const look = measure(await flowAt(device, lattice, step), dims, step);
    if (!look) {
      ended = "blew up";
      break;
    }
    looks.push(look);
    if (look.volume === 0) ended = "collapsed";
    else if (look.volume > BALLOONED * startVolume) ended = "ballooned";
    if (ended) break;
  }
  lattice.destroy();
  const settled = looks.find((l) => l.step === SETTLE_STEPS && l.volume > 0) ?? null;
  const drift = settled
    ? Math.max(
      ...looks.filter((l) => l.step > SETTLE_STEPS).map((l) =>
        Math.abs(l.volume / settled.volume - 1)
      ),
    )
    : NaN;
  return {
    d0,
    edge,
    nu,
    start,
    looks,
    settled,
    drift,
    // No look after the settling step (drift is then -Infinity) is not a bubble that held.
    fate: ended ?? (drift >= 0 && drift <= VOLUME_MARK ? "holds" : "drifts"),
  };
}

/**
 * @typedef {object} Pool a bubble in a layer of liquid under a flat free surface
 * @property {number} d0 @property {number} nu
 * @property {Array<[number, number]>} series [step, diameter] at each look
 * @property {number | null} gone the first look at which no cell of the bubble was left; null if
 *   it outlasted POOL_STEPS
 */

/**
 * A bubble in the middle of a layer of liquid 3 diameters thick, with vapor above and below it
 * (the grid wraps round, so the layer has two flat surfaces), all at Maxwell's densities.
 * @param {GPUDevice} device @param {{ d0: number, nu: number }} setup
 * @returns {Promise<Pool>}
 */
async function runPool(device, { d0, nu }) {
  const across = 3 * d0, half = 1.5 * d0;
  const dims = { nx: across, ny: across, nz: across + Math.max(d0, 16) };
  const c = across / 2, cz = dims.nz / 2;
  const lattice = await latticeAtRest(device, dims, nu, (x, y, z) => {
    // Each tanh is +1 in the liquid: inside the layer, and outside the bubble.
    const layer = Math.tanh(2 * (half - Math.abs(z - cz)) / START_WIDTH);
    const bubble = Math.tanh(2 * (Math.hypot(x - c, y - c, z - cz) - d0 / 2) / START_WIDTH);
    return MAXWELL.rhoV + 0.5 * (MAXWELL.rhoL - MAXWELL.rhoV) * (Math.min(layer, bubble) + 1);
  });
  /** @type {Array<[number, number]>} */
  const series = [[0, d0]];
  let gone = null;
  for (let step = POOL_EVERY; step <= POOL_STEPS && gone === null; step += POOL_EVERY) {
    // Only the layer's middle is counted: the vapor above and below it is not the bubble.
    const look = measure(await flowAt(device, lattice, step), dims, step, [cz - d0, cz + d0]);
    if (!look) throw new Error(`the pool with a ${d0}-cell bubble at viscosity ${nu} blew up`);
    series.push([step, look.diameter]);
    if (look.volume === 0) gone = step;
  }
  lattice.destroy();
  return { d0, nu, series, gone };
}

/**
 * An estimate of the speed a bubble would rise at, in cells a step: the slower of the
 * Hadamard-Rybczynski speed of a small, round, clean bubble, g d² Δρ / (12 μ_l), and the
 * Davies-Taylor speed of a large spherical cap, 0.711 √(g d Δρ/ρ_l) (Clift, Grace & Weber 1978,
 * Eq. 3-15 and 8-9). Step 6b measures it.
 * @param {number} d @param {number} nu
 * @returns {number}
 */
function riseSpeed(d, nu) {
  const lighter = (MAXWELL.rhoL - MAXWELL.rhoV) / MAXWELL.rhoL;
  return Math.min(GRAVITY * d ** 2 * lighter / (12 * nu), 0.711 * Math.sqrt(GRAVITY * d * lighter));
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
 * The densities thermodynamics gives a bubble (the Kelvin effect): liquid and vapor at one
 * chemical potential, the vapor's pressure higher by dp. From the equation of state alone.
 * @param {number} dp
 * @returns {{ rhoL: number, rhoV: number }} NaN if there is no such pair
 */
function kelvinBubble(dp) {
  const p = (/** @type {number} */ rho) => pressure(rho, TEMPERATURE, FLUID);
  const mu = (/** @type {number} */ rho) => chemicalPotential(rho, TEMPERATURE, FLUID);
  const spinodal = spinodals(TEMPERATURE, FLUID);
  /** @param {number} rhoL @returns {number} the vapor at the liquid's chemical potential */
  const vaporFor = (rhoL) => bisect((rho) => mu(rho) - mu(rhoL), 1e-9, spinodal.vapor);
  const rhoL = bisect(
    (rho) => p(vaporFor(rho)) - p(rho) - dp,
    spinodal.liquid * (1 + 1e-6),
    MAXWELL.rhoL,
  );
  return { rhoL, rhoV: vaporFor(rhoL) };
}

/**
 * Least-squares line y = slope x + intercept.
 * @param {Array<[number, number]>} points
 * @returns {{ slope: number, intercept: number }}
 */
function fitLine(points) {
  const n = points.length;
  const mx = points.reduce((s, p) => s + p[0], 0) / n,
    my = points.reduce((s, p) => s + p[1], 0) / n;
  let sxx = 0, sxy = 0;
  for (const [x, y] of points) {
    sxx += (x - mx) ** 2;
    sxy += (x - mx) * (y - my);
  }
  return { slope: sxy / sxx, intercept: my - sxy / sxx * mx };
}

/** @param {number} x a fraction @returns {string} percent, unsigned */
const percent = (x) => `${(100 * x).toFixed(1)}%`;
/** @param {number} n @returns {string} with thousands separators */
const count = (n) => Math.round(n).toLocaleString("en-US");

Deno.test("still bubble: bubbles of 20 and 32 cells sealed in a box three diameters across keep their volume within the mark at 0.86 Tc", async () => {
  // The largest lattice, 192³, is 538 MB, above WebGPU's default binding size.
  const { device } = await openGpu();

  /** @type {Sealed[]} */
  const sealed = [];
  /** Where a bubble starts in the larger boxes: as it settled in the smallest. @type {Map<number, Start>} */
  const settledStart = new Map();
  for (const d0 of SIZES) {
    for (const k of EDGES) {
      const start = settledStart.get(d0) ?? guessedStart(d0);
      const run = await runSealed(device, { d0, edge: k * d0, nu: NU, start });
      sealed.push(run);
      if (k === EDGES[0] && run.fate === "holds" && run.settled) {
        const { diameter, far, centre } = run.settled;
        settledStart.set(d0, { diameter, rhoL: far, rhoV: centre });
      }
    }
  }
  /** @type {Sealed[]} */
  const thinner = [];
  for (const nu of LOWER_VISCOSITIES) {
    for (const d0 of MARKED_SIZES) {
      const start = settledStart.get(d0) ?? guessedStart(d0);
      thinner.push(await runSealed(device, { d0, edge: MARKED_EDGE * d0, nu, start }));
    }
  }
  /** @type {Pool[]} */
  const pools = [];
  for (const d0 of POOL_SIZES) pools.push(await runPool(device, { d0, nu: NU }));
  for (const nu of LOWER_VISCOSITIES) {
    for (const d0 of POOL_LOWER_SIZES) pools.push(await runPool(device, { d0, nu }));
  }
  device.destroy();

  const p = (/** @type {number} */ rho) => pressure(rho, TEMPERATURE, FLUID);
  /** @param {number} d0 @param {number} k @returns {Sealed} */
  const sealedAt = (
    d0,
    k,
  ) => /** @type {Sealed} */ (sealed.find((r) => r.d0 === d0 && r.edge === k * d0));
  /** @param {number} d0 @param {number} nu @returns {Pool | undefined} */
  const poolAt = (d0, nu) => pools.find((r) => r.d0 === d0 && r.nu === nu);

  /** @param {Sealed} r @returns {number} the bubble's share of its box at the start */
  const share = (r) => Math.PI * r.start.diameter ** 3 / 6 / r.edge ** 3;

  /**
   * The plan's stability number for a bubble at its start: above 1, thermodynamics has the
   * liquid's stiffness hold it.
   * @param {Sealed} r @returns {number}
   */
  const stability = (r) => {
    const { rhoL, rhoV, diameter } = r.start, h = 1e-4;
    const stiffness = (p(rhoL + h) - p(rhoL - h)) / (2 * h);
    return 3 * share(r) * (rhoL - rhoV) * stiffness * (diameter / 2) / (2 * GAMMA);
  };
  /**
   * How far a bubble ended from the diameter it started at, as a fraction: at step SETTLE_STEPS,
   * or at its last look if it didn't get there.
   * @param {Sealed} r @returns {number}
   */
  const moved = (r) =>
    Math.abs((r.settled ?? /** @type {Look} */ (r.looks.at(-1))).diameter / r.start.diameter - 1);
  const NEAR = 0.1;
  const marks = MARKED_SIZES.map((d0) => {
    const run = sealedAt(d0, MARKED_EDGE);
    return {
      name: `A ${d0}-cell bubble in a ${run.edge}³ box: largest change of volume over ${
        count(HOLD_STEPS)
      } steps`,
      // A run that ended early, or a bubble that settled far from the size it started at, is
      // not the bubble the mark is about, however little it moved afterwards.
      found: run.fate !== "holds"
        ? run.fate
        : `${percent(run.drift)}, settled ${percent(moved(run))} from its starting diameter`,
      mark: `within ${percent(VOLUME_MARK)}, settled within ${percent(NEAR)} of its diameter`,
      ok: run.fate === "holds" && run.drift <= VOLUME_MARK && moved(run) < NEAR,
      numbers: {
        [`${d0}-cell bubble: fate`]: { exact: run.fate },
        // A bubble that did not hold has no change of volume to compare (its fate trips instead).
        ...(run.fate === "holds"
          ? { [`${d0}-cell bubble: change of volume`]: { error: run.drift, mark: VOLUME_MARK } }
          : {}),
        [`${d0}-cell bubble: diameter from its start`]: { error: moved(run), mark: NEAR },
      },
    };
  });

  // The lowest stability number at and above which every bubble stayed near its size, and the
  // least any bubble below 1 moved.
  const byStability = [...sealed].sort((a, b) => stability(b) - stability(a));
  const firstFar = byStability.findIndex((r) => moved(r) >= NEAR);
  const nearDownTo = firstFar > 0 ? stability(byStability[firstFar - 1]) : NaN;
  const leastBelowOne = Math.min(...sealed.filter((r) => stability(r) < 1).map(moved));
  /** @param {Sealed} r @returns {string} what became of the bubble, in words */
  const outcome = (r) => {
    const last = /** @type {Look} */ (r.looks.at(-1));
    if (r.fate === "holds") return `holds (${percent(r.drift)})`;
    if (r.fate === "drifts") return `drifts (${percent(r.drift)})`;
    if (r.fate === "ballooned") {
      return `ballooned: ${last.diameter.toFixed(0)} cells at step ${count(last.step)}`;
    }
    return r.fate === "collapsed" ? `collapsed by step ${count(last.step)}` : "blew up";
  };
  /** @param {Sealed[]} runs @returns {Array<Array<string | number>>} */
  const sealedRows = (runs) =>
    runs.map((r) => [
      r.d0,
      `${r.edge}³`,
      r.nu,
      percent(share(r)),
      stability(r).toFixed(2),
      r.settled
        ? `${r.settled.diameter.toFixed(2)} (${r.settled.diameter >= r.start.diameter ? "+" : "−"}${
          percent(moved(r))
        })`
        : "—",
      outcome(r),
    ]);
  const sealedHead = [
    "Starting diameter",
    "Box",
    "Viscosity ν",
    "Bubble's share of the box",
    "Stability number",
    `Diameter at step ${count(SETTLE_STEPS)} (against its start)`,
    `Over the next ${count(HOLD_STEPS)} steps (largest change of volume)`,
  ];

  // The Laplace law on the bubbles that hold in the smallest boxes: p inside minus p outside,
  // each the Peng-Robinson pressure at one cell's density (the centre's, the corner's).
  const held = EDGES.slice(0, 2).flatMap((k) => SIZES.map((d0) => sealedAt(d0, k)))
    .filter((r) => r.fate === "holds");
  const laplaceRows = held.map((r) => {
    const s = /** @type {Look} */ (r.settled);
    const dp = p(s.centre) - p(s.far), kelvin = kelvinBubble(dp);
    return { r, s, dp, kelvin, radius: s.diameter / 2 };
  });
  // dp = 2 gamma / (R + delta): 1/dp is a line in R (as the static droplet's).
  const inverse = laplaceRows.length >= 2
    ? fitLine(laplaceRows.map((b) => [b.radius, 1 / b.dp]))
    : { slope: NaN, intercept: NaN };
  const tension = 1 / (2 * inverse.slope), offset = inverse.intercept / inverse.slope;

  /** @param {number} d0 @param {number} nu @returns {number} steps to rise through the pool */
  const riseSteps = (d0, nu) => POOL_DEPTH / riseSpeed(d0, nu);
  /** @param {number} k @returns {number[]} the sizes that hold, near their size, k diameters in */
  const holdingAt = (k) =>
    SIZES.filter((d0) => {
      const r = sealedAt(d0, k);
      return r.fate === "holds" && moved(r) < NEAR;
    });
  /** @param {number[]} sizes @returns {string} */
  const listed = (sizes) => sizes.length > 0 ? sizes.join(", ") : "none";
  const lostBy = Math.max(
    ...sealed.filter((r) => r.fate === "collapsed" || r.fate === "ballooned").map((r) =>
      r.looks.at(-1)?.step ?? 0
    ),
  );
  const longestPool = pools.filter((r) => r.nu === NU).reduce(
    (worst, r) => Math.max(worst, r.gone ?? Infinity),
    0,
  );
  /** @param {number} d0 @returns {string} how many times longer the rise is than the bubble lasts */
  const timesSooner = (d0) => {
    const gone = poolAt(d0, NU)?.gone;
    return gone ? (riseSteps(d0, NU) / gone).toFixed(0) : "—";
  };
  /** @param {number} d0 @param {number} nu @returns {string} */
  const goneAfter = (d0, nu) => {
    const run = poolAt(d0, nu);
    return run ? (run.gone === null ? `over ${count(POOL_STEPS)}` : count(run.gone)) : "—";
  };

  const md = `# Still bubble: does a bubble last long enough to rise?

Step 6a's measurement, made before any bubble is asked to rise: a vapor bubble at rest in its
liquid, without gravity, with the simulation's own kernel, in float32 on the GPU. Written by
\`tests/validation/still_bubble_test.js\` (\`scripts/test.sh validation\`); all values in lattice
units.

Every run is at 0.86 Tc with the papers' fluid, s_b = ${RATES.bulk}, s_3 = s_4 = ${RATES.third}
and σ = ${SIGMA}, in a grid that wraps round, at viscosity ${NU} unless a row says otherwise. A
bubble's volume is the number of cells whose density is below the middle of Maxwell's two
densities (${MID.toFixed(3)}), and its diameter that of the sphere with that volume.

## Summary

The pass mark is approved (step 6a; engineer, 2026-12-18); it is listed
in \`docs/testing.md\`, "Opt-in tests". It is the mark the visual engine's first experiment uses
(K1 in \`docs/plan.md\`), so the two engines compare.

${
    table(
      ["", "Found", "Pass mark (approved)", "Result"],
      marks.map((m) => [m.name, m.found, m.mark, m.ok ? "pass" : "**fail**"]),
    )
  }

Four findings for the reviewing engineer, each explained below:

- **A bubble lasts only where the liquid is boxed in.** Sealed in a box of liquid
  ${EDGES[0]} diameters across, the bubbles that hold their size are those started at
  ${listed(holdingAt(EDGES[0]))} cells; ${MARKED_EDGE} diameters across, ${
    listed(holdingAt(MARKED_EDGE))
  }; ${EDGES[2]} across, ${listed(holdingAt(EDGES[2]))}; ${EDGES[3]} across,
  ${listed(holdingAt(EDGES[3]))}. A bubble that does not hold was gone, or several times its
  size, by step ${count(lostBy)} (a run is looked at every ${count(LOOK_EVERY)} steps).
- **Under a free surface no bubble lasts.** In a layer of liquid under its own vapor, as in the
  kettle's pool, every bubble from ${POOL_SIZES[0]} to ${POOL_SIZES.at(-1)} cells was gone
  within ${Number.isFinite(longestPool) ? count(longestPool) : `more than ${count(POOL_STEPS)}`}
  steps. The estimated rise through a ${POOL_DEPTH}-cell pool takes ${timesSooner(POOL_SIZES[0])}
  times as long as a ${POOL_SIZES[0]}-cell bubble lasts, ${timesSooner(20)} times for 20 cells
  and ${timesSooner(/** @type {number} */ (POOL_SIZES.at(-1)))} times for ${POOL_SIZES.at(-1)}.
- **Viscosity makes no difference** to either finding, from ${NU} down to
  ${LOWER_VISCOSITIES.at(-1)}.
- **The liquid round a bubble is stretched** far more than thermodynamics predicts, the mirror
  of the dense vapor round a droplet ([static droplet](static-droplet.md)).

The first two are not a fault in the code: a vapor bubble in a liquid at one temperature has
nothing to keep it open but the liquid's own tension. What keeps a boiling bubble open is heat,
which step 7 adds to this model.

## Sealed in a box of liquid

Each bubble starts at rest in a cube of liquid, joined to it by a tanh profile ${START_WIDTH}
cells wide. In the smallest box, ${EDGES[0]} diameters across, the liquid starts at Maxwell's
density less ${START_STRETCH} over the diameter and the vapor at ${START_VAPOR}: near where
bubbles settled in trial runs. In the larger boxes the bubble starts as it settled in the
smallest: at that diameter, with the liquid and the vapor at the densities found there. Started at Maxwell's own
densities (${MAXWELL.rhoL.toFixed(3)} and ${MAXWELL.rhoV.toFixed(3)}), or at the densities
thermodynamics gives for the bubble's pressure jump, a 20-cell bubble collapsed within 2,000
steps in every box tried by hand. Each runs ${count(SETTLE_STEPS)} steps to settle and
${count(HOLD_STEPS)} more, looked at every ${count(LOOK_EVERY)}; a run stops when the bubble is
gone or has ${BALLOONED} times its starting volume.

"Holds" means the volume stayed within ${percent(VOLUME_MARK)} of its value at step
${count(SETTLE_STEPS)}. The stability number is 3φ(ρ_l − ρ_v)(dp/dρ)_l R / 2γ, with φ the
bubble's share of the box, the densities and the liquid's stiffness at the start, and
γ = ${GAMMA}: above 1, thermodynamics has the liquid's stiffness hold the bubble
([liquid-vapor force](../features/liquid-vapor-force.md), "Known limits").

${table(sealedHead, sealedRows(sealed))}

A bubble that holds is not always the bubble that was started: the diameter column shows where
it settled, and how far that is from where it started. Roughly, the lower the stability number,
the further: every bubble with a number of ${nearDownTo.toFixed(1)} or more stayed within
${percent(NEAR)} of its diameter, and none below 1 stayed within ${
    percent(Math.floor(100 * leastBelowOne) / 100)
  }.

![A 20-cell bubble in four boxes](still-bubble-boxes.svg)

### At lower viscosities

The marked bubbles again, in the same boxes:

${table(sealedHead, sealedRows(thinner))}

### The pressure jump

The bubbles that hold in the two smallest boxes, at step ${count(SETTLE_STEPS)}. Each pressure
is the Peng-Robinson pressure at one cell's density: the bubble's centre, and the box's corner.
The last two columns are what the equation of state alone gives for a bubble with the measured
pressure jump (liquid and vapor at one chemical potential, the Kelvin effect).

${
    table(
      [
        "Starting diameter",
        "Box",
        "Radius R",
        "ρ inside",
        "ρ outside",
        "p inside",
        "p outside",
        "Δp",
        "ρ inside, thermodynamics",
        "ρ outside, thermodynamics",
      ],
      laplaceRows.map(({ r, s, dp, kelvin, radius }) => [
        r.d0,
        `${r.edge}³`,
        radius.toFixed(2),
        s.centre.toFixed(4),
        s.far.toFixed(4),
        p(s.centre).toFixed(5),
        p(s.far).toFixed(5).replace("-", "−"),
        dp.toFixed(5),
        kelvin.rhoV.toFixed(4),
        kelvin.rhoL.toFixed(4),
      ]),
    )
  }

Maxwell's densities are ${MAXWELL.rhoV.toFixed(4)} and ${MAXWELL.rhoL.toFixed(4)}, and the vapor
pressure ${MAXWELL.pSat.toFixed(5)}. Where the pressure outside is negative, the liquid is under
tension.

Fitted as the static droplets' pressure jumps are, Δp = 2γ / (R + δ), these give
γ = **${tension.toFixed(4)}** (droplets: ${GAMMA}) and δ = ${
    offset.toFixed(2).replace("-", "−")
  } cells: the
surface the tension acts on lies ${Math.abs(offset).toFixed(1)} cells ${
    offset < 0 ? "inside" : "outside"
  } the radius measured${
    offset < 0 ? ", on the vapor's side of the interface, as a droplet's does (2.0 cells)" : ""
  }.

## Under a free surface

The kettle's pool is not sealed: its flat surface, under vapor, keeps the liquid at the vapor
pressure. Here a bubble starts in the middle of a layer of liquid 3 diameters thick and 3 across,
with vapor above and below, everything at Maxwell's densities. Looked at every ${POOL_EVERY}
steps, for up to ${count(POOL_STEPS)}.

The rise it is set against is an estimate, not a measurement (step 6b measures it): the time to
rise through a ${POOL_DEPTH}-cell pool at lattice gravity ${
    GRAVITY.toExponential(0)
  }, at the slower of the
Hadamard-Rybczynski speed of a small round bubble and the Davies-Taylor speed of a spherical cap
(Clift, Grace & Weber 1978).

${
    table(
      [
        "Diameter",
        ...[NU, ...LOWER_VISCOSITIES].map((nu) => `Gone after (steps), ν = ${nu}`),
        ...[NU, ...LOWER_VISCOSITIES].map((nu) => `Estimated rise (steps), ν = ${nu}`),
      ],
      POOL_SIZES.map((d0) => [
        d0,
        ...[NU, ...LOWER_VISCOSITIES].map((nu) => goneAfter(d0, nu)),
        ...[NU, ...LOWER_VISCOSITIES].map((nu) => count(riseSteps(d0, nu))),
      ]),
    )
  }

![Bubbles under a free surface](still-bubble-pool.svg)

![How long a bubble lasts against how long it would take to rise](still-bubble-lifetime.svg)

## What it means for the steps ahead

- **Step 6b (bubble rise)** can't use the box the plan had in mind, 6 diameters wide and 16
  tall: a bubble there has under 0.1% of the box, and the bubbles that stay near their size above have about
  2% or more (about 1% at 32 cells). A
  rise has to be measured in a small sealed box, where the bubble feels the walls and its own
  wake, or with a lower surface tension (Li & Luo 2013's tuning), or with a larger bubble.
- **Step 8 (the kettle)**: a bubble that leaves the heater enters liquid that is not being
  heated, under a free surface, and this report says it then lasts a few hundred steps. Whether
  heat changes that is step 7's to measure.

## Not covered here

- Gravity, and a bubble that moves: step 6b.
- Heat. Every run here is at 0.86 Tc throughout; with heat, condensing vapor warms the liquid
  round it, which slows a collapse (step 7).
- Walls: every grid here wraps round.
- Why the model's liquid is stretched more than thermodynamics predicts.
`;

  const boxes = EDGES.map((k) => sealedAt(20, k));
  const poolChart = [16, 32, 48, 64].map((d0) => /** @type {Pool} */ (poolAt(d0, NU)));
  // What the guard compares with the last approved run (approved.js).
  const numbers = Object.assign({}, ...marks.map((m) => m.numbers));
  const drifted = await writeReport("still-bubble", md, {
    "still-bubble-boxes": {
      title: "A 20-cell bubble sealed in boxes of four sizes",
      xLabel: "steps",
      yLabel: "diameter (cells)",
      series: boxes.map((r) => ({
        name: `${r.edge}³ box`,
        style: /** @type {"line"} */ ("line"),
        points: r.looks.map((l) => /** @type {[number, number]} */ ([l.step, l.diameter])),
      })),
    },
    "still-bubble-pool": {
      title: `Bubbles under a free surface, viscosity ${NU}`,
      xLabel: "steps",
      yLabel: "diameter (cells)",
      series: poolChart.map((r) => ({
        name: `started at ${r.d0} cells`,
        style: /** @type {"line"} */ ("line"),
        points: r.series,
      })),
    },
    "still-bubble-lifetime": {
      title: `Lifetime under a free surface against the rise through ${POOL_DEPTH} cells`,
      xLabel: "starting diameter (cells)",
      yLabel: "steps",
      logY: true,
      series: [
        {
          name: `gone after, ν = ${NU}`,
          style: "dots",
          points: pools.filter((r) => r.nu === NU && r.gone !== null).map((
            r,
          ) => [r.d0, /** @type {number} */ (r.gone)]),
        },
        {
          name: `estimated rise, ν = ${NU}`,
          style: "line",
          points: POOL_SIZES.map((d0) => [d0, riseSteps(d0, NU)]),
        },
        {
          name: `estimated rise, ν = ${LOWER_VISCOSITIES.at(-1)}`,
          style: "line",
          points: POOL_SIZES.map((d0) => [d0, riseSteps(d0, LOWER_VISCOSITIES.at(-1) ?? NU)]),
        },
      ],
    },
  }, numbers);

  const failed = marks.filter((m) => !m.ok).map((m) => `${m.name}: ${m.found}`);
  if (failed.length > 0) throw new Error(`outside the pass marks: ${failed.join("; ")}`);
  failIfMoved(drifted);
});
