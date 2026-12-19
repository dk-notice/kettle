// Heat conduction on the GPU with the simulation's own temperature kernel (the finite-difference
// update of src/sim/temperature.js), against exact solutions (step 7a): a slab
// between a hot and a cold wall as it warms and once settled, a liquid layer beside a vapor
// layer, and the heat held in a closed, insulated box. Also measures, without a mark, where
// the update stops carrying a temperature wave faithfully in a fast flow. Writes
// docs/validation/conduction.md for the engineer reviewing the physics.
//
// The fluid is given, not simulated: the density and velocity are written straight into the flow
// field the kernel reads, so this tests the temperature update alone. Nothing here boils.
//
// Pass marks are approved (engineer, 2026-12-19; step 7a; docs/testing.md, "Opt-in tests"):
// temperatures within 1% of the difference between the walls; the box's heat within 10⁻⁵ of
// itself.
//
// Takes about 17 seconds on the M4 Max and 9 on the RTX 4090, most of it the two slabs of liquid
// (2.85 million steps each): the slabs are one cell long and wide, so a run is dispatch-bound.

import { coexistence } from "../../src/physics/maxwell.js";
import { criticalPoint, PAPERS_FLUID } from "../../src/physics/peng_robinson.js";
import { createTemperature, HELD, INSULATING } from "../../src/sim/temperature.js";
import { failIfMoved, table, writeReport } from "./report.js";

/** Pass mark, as a share of the walls' temperature difference (docs/testing.md). */
const PASS_MARK = 0.01;
/** Pass mark on the heat of a closed box: its change over the run, as a share of itself. */
const HEAT_MARK = 1e-5;

const { Tc } = criticalPoint(PAPERS_FLUID);
/** The fluid that will boil: the papers' at 0.86 Tc. */
const { rhoL, rhoV } = coexistence(0.86 * Tc, PAPERS_FLUID);
const T_COLD = 0.86 * Tc, T_HOT = 0.96 * Tc;
/** The Fourier number, χt/L², at which a slab counts as settled: exp(−2π²) of the start is left. */
const SETTLED = 2;
/** The GPU holds temperatures less this, midway between the walls (createTemperature). */
const REFERENCE = 0.91 * Tc;
/**
 * One conductivity for liquid and vapor, 0.028, with Li et al. 2015's cv = 6. Their own
 * conductivity is 0.028 times the density (their Sec. 3.1), not this: step 7c1.
 */
const EVEN_HEAT = { cv: 6, lambda: 0.028 };
/** One diffusivity, 0.1, so the conductivity follows the density: 17 times higher in liquid. */
const ONE_DIFFUSIVITY = { cv: 6, lambdaPerRho: 0.6 };

/**
 * Run a temperature field over a given fluid and read it back.
 * @param {GPUDevice} device
 * @param {{ nx: number, ny: number, nz: number }} dims
 * @param {object} run
 * @param {import("../../src/sim/temperature.js").Conduction} run.conduction
 * @param {(n: number) => number} run.rho density of cell n
 * @param {number} [run.ux] velocity along x, everywhere
 * @param {Float32Array} run.start temperature per cell (a solid cell's is its wall's)
 * @param {Uint8Array} [run.solid]
 * @param {number} [run.reference] what the GPU holds the temperatures less; REFERENCE unless given
 * @param {number[]} run.readAt step counts to read the field at, rising
 * @returns {Promise<Float32Array[]>} the field at each of them
 */
async function conduct(
  device,
  dims,
  { conduction, rho, ux = 0, start, solid, reference = REFERENCE, readAt },
) {
  const cells = dims.nx * dims.ny * dims.nz;
  const field = await createTemperature(device, dims, "finite-difference", {
    conduction,
    solid,
    reference,
  });
  const flow = new Float32Array(4 * cells);
  for (let n = 0; n < cells; n++) flow.set([ux, 0, 0, rho(n)], 4 * n);
  device.queue.writeBuffer(field.flow, 0, flow);
  field.upload(start);
  const out = [];
  for (const until of readAt) {
    while (field.steps < until) {
      const encoder = device.createCommandEncoder();
      const pass = encoder.beginComputePass();
      field.encode(pass, Math.min(10000, until - field.steps));
      pass.end();
      device.queue.submit([encoder.finish()]);
    }
    out.push(await field.read());
  }
  field.destroy();
  return out;
}

/**
 * A slab of H fluid cells along z between a hot wall (the solid cell z = 0) and a cold one
 * (z = H + 1), one cell long and wide. The walls sit halfway to the first fluid cells, at
 * z = 1/2 and z = H + 1/2, where the flow's bounce-back puts them.
 * @param {number} H
 * @returns {{ dims: { nx: number, ny: number, nz: number }, solid: Uint8Array, start: Float32Array }}
 */
function slab(H) {
  const solid = new Uint8Array(H + 2);
  solid[0] = solid[H + 1] = HELD;
  const start = new Float32Array(H + 2).fill(T_COLD);
  start[0] = T_HOT;
  return { dims: { nx: 1, ny: 1, nz: H + 2 }, solid, start };
}

/** @param {number} t @returns {number} a temperature as a share of the way from cold to hot */
const share = (t) => (t - T_COLD) / (T_HOT - T_COLD);

/**
 * The largest difference between a slab's fluid cells and an exact profile, as a share of the
 * walls' temperature difference.
 * @param {Float32Array} t @param {(z: number) => number} exact share of the way from cold to hot
 * @returns {{ error: number, points: Array<[number, number]>, line: Array<[number, number]> }}
 */
function against(t, exact) {
  const H = t.length - 2;
  let error = 0;
  /** @type {Array<[number, number]>} */
  const points = [];
  /** @type {Array<[number, number]>} */
  const line = [[0.5, 1]];
  for (let z = 1; z <= H; z++) {
    points.push([z, share(t[z])]);
    line.push([z, exact(z)]);
    error = Math.max(error, Math.abs(share(t[z]) - exact(z)));
  }
  line.push([H + 0.5, 0]);
  return { error, points, line };
}

/**
 * A uniform slab, cold throughout, whose one wall turns hot at t = 0: the exact temperature is
 * 1 − ξ/L − (2/π) Σ sin(nπξ/L) exp(−n²π² Fo) / n, with ξ the distance from the hot wall, L the
 * slab's width and Fo = χt/L² (Carslaw & Jaeger 1959, "Conduction of Heat in Solids", §3.4).
 * @param {GPUDevice} device
 * @param {number} rho the slab's density
 * @param {number[]} fouriers the times to compare at, as Fo, rising
 * @param {number} [reference] what the GPU holds the temperatures less; REFERENCE unless given
 */
async function uniformSlab(device, rho, fouriers, reference) {
  const H = 32;
  const { dims, solid, start } = slab(H);
  const chi = EVEN_HEAT.lambda / (rho * EVEN_HEAT.cv);
  const readAt = fouriers.map((fo) => Math.round(fo * H * H / chi));
  const fields = await conduct(device, dims, {
    conduction: EVEN_HEAT,
    rho: () => rho,
    start,
    solid,
    reference,
    readAt,
  });
  return fields.map((t, k) => {
    const fo = readAt[k] * chi / (H * H);
    /** @param {number} z */
    const exact = (z) => {
      const xi = (z - 0.5) / H;
      let sum = 0;
      for (let n = 1; n <= 400; n++) {
        sum += Math.sin(n * Math.PI * xi) * Math.exp(-n * n * Math.PI * Math.PI * fo) / n;
      }
      return 1 - xi - 2 / Math.PI * sum;
    };
    return { fo: fouriers[k], steps: readAt[k], ...against(t, exact) };
  });
}

/**
 * A liquid layer against the hot wall and a vapor layer against the cold one, settled, with the
 * conductivity following the density. The heat flux q is the same at every height, so the exact
 * temperature falls by q times the resistance ∫ dz/λ crossed so far.
 * @param {GPUDevice} device
 * @param {number} width the interface's width in cells; 0 for a sharp step on a cell face
 */
async function twoLayers(device, width) {
  const H = 64;
  const { dims, solid, start } = slab(H);
  const middle = H / 2 + 0.5;
  /** @param {number} z */
  const rho = (z) =>
    width === 0
      ? (z < middle ? rhoL : rhoV)
      : rhoV + (rhoL - rhoV) * 0.5 * (1 - Math.tanh(2 * (z - middle) / width));
  // Twelve e-folds of the slowest mode, exp(-χ (π/H)² t), leave 6e-6 of the start.
  const chi = ONE_DIFFUSIVITY.lambdaPerRho / ONE_DIFFUSIVITY.cv;
  const steps = Math.round(12 * H * H / (Math.PI * Math.PI * chi));
  const [t] = await conduct(device, dims, {
    conduction: ONE_DIFFUSIVITY,
    rho: (n) => rho(n),
    start,
    solid,
    readAt: [steps],
  });
  // The resistance from the hot wall to each cell's centre, by the midpoint rule on a grid fine
  // enough that it is exact to rounding for the step and to 10⁻⁷ for the smooth profile.
  const FINE = 1000;
  const resistance = [0];
  let r = 0, half = 0;
  for (let k = 0; k < H * FINE; k++) {
    const z = 0.5 + (k + 0.5) / FINE;
    r += 1 / (ONE_DIFFUSIVITY.lambdaPerRho * rho(z)) / FINE;
    // A cell's centre is half a cell past the face before it.
    if (k % FINE === FINE / 2 - 1) half = r;
    if (k % FINE === FINE - 1) resistance.push(half);
  }
  return { width, steps, ...against(t, (z) => 1 - resistance[z] / r) };
}

/**
 * A closed box with insulating walls holding a liquid blob in vapor at uneven temperatures: its
 * heat, Σ ρ cv T, must not change, since what leaves one cell through a face enters the next.
 * @param {GPUDevice} device
 */
async function closedBox(device) {
  const N = 16, steps = 100000;
  const dims = { nx: N, ny: N, nz: N };
  const cells = N ** 3;
  // The grid wraps round, so one solid layer on each axis closes the box.
  const solid = new Uint8Array(cells), start = new Float32Array(cells);
  const rho = new Float32Array(cells);
  for (let n = 0; n < cells; n++) {
    const x = n % N, y = Math.floor(n / N) % N, z = Math.floor(n / (N * N));
    solid[n] = x === 0 || y === 0 || z === 0 ? INSULATING : 0;
    const r = Math.hypot(x - 8, y - 8, z - 6);
    rho[n] = rhoV + (rhoL - rhoV) * 0.5 * (1 - Math.tanh(2 * (r - 4) / 4));
    start[n] = T_COLD + (T_HOT - T_COLD) * (0.5 + 0.5 * Math.sin(n));
  }
  const fields = await conduct(device, dims, {
    conduction: EVEN_HEAT,
    rho: (n) => rho[n],
    start,
    solid,
    readAt: [0, steps],
  });
  const [before, after] = fields.map((t) => {
    let heat = 0, lo = Infinity, hi = -Infinity;
    for (let n = 0; n < cells; n++) {
      if (solid[n]) continue;
      heat += rho[n] * EVEN_HEAT.cv * t[n];
      lo = Math.min(lo, t[n]);
      hi = Math.max(hi, t[n]);
    }
    return { heat, spread: share(hi) - share(lo) };
  });
  return {
    steps,
    drift: Math.abs(after.heat - before.heat) / before.heat,
    spreadBefore: before.spread,
    spreadAfter: after.spread,
  };
}

/**
 * A temperature wave carried once round a periodic box by a uniform flow, and a field of small
 * random noise in the same flow. Exactly, the wave moves with the flow and fades as
 * exp(−χk²t). Plain explicit Euler would multiply a wave of wavenumber k by
 * 1 − iu sin k − 4χ sin²(k/2) each step, which for long waves is larger than 1 in size once
 * u² > 2χ; the update's second-order term in time takes 2u² sin²(k/2) off that.
 * @param {GPUDevice} device @param {number} u @param {number} chi
 */
async function carriedWave(device, u, chi) {
  const N = 64, A = 0.1, k = 2 * Math.PI / N;
  const dims = { nx: N, ny: 1, nz: 1 };
  const conduction = { cv: 1, lambdaPerRho: chi };
  const steps = Math.round(N / u);
  const wave = new Float32Array(N), noise = new Float32Array(N);
  // A fixed pseudo-random sequence (a linear congruential generator), so runs repeat.
  let seed = 12345;
  for (let x = 0; x < N; x++) {
    wave[x] = 1 + A * Math.sin(k * x);
    seed = (seed * 1103515245 + 12345) % 2147483648;
    noise[x] = 1 + 1e-3 * (seed / 2147483648 - 0.5);
  }
  const [carried] = await conduct(device, dims, {
    conduction,
    rho: () => 1,
    ux: u,
    start: wave,
    readAt: [steps],
  });
  const NOISE_STEPS = 20000;
  const [noisy] = await conduct(device, dims, {
    conduction,
    rho: () => 1,
    ux: u,
    start: noise,
    readAt: [NOISE_STEPS],
  });
  // The wave's amplitude and position, from its sine and cosine parts.
  let s = 0, c = 0;
  for (let x = 0; x < N; x++) {
    s += (carried[x] - 1) * Math.sin(k * x);
    c += (carried[x] - 1) * Math.cos(k * x);
  }
  const amplitude = Math.hypot(s, c) * 2 / N;
  // sin(k (x − d)) has cosine part −sin(kd): d is how far the wave has moved, less whole turns.
  let lag = (u * steps - N) - Math.atan2(-c, s) / k;
  lag -= N * Math.round(lag / N);
  /** @param {Float32Array} t */
  const size = (t) => t.reduce((m, v) => Math.max(m, Math.abs(v - 1)), 0);
  return {
    u,
    chi,
    steps,
    ratio: u * u / (2 * chi),
    amplitude: amplitude / (A * Math.exp(-chi * k * k * steps)),
    lag,
    noiseGrowth: size(noisy) / size(noise),
  };
}

Deno.test("Heat conduction: temperatures between a hot and a cold wall follow the exact solutions, and a closed box keeps its heat", async () => {
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error("no WebGPU adapter");
  const device = await adapter.requestDevice();
  const uniform = await uniformSlab(device, rhoV, [0.02, 0.1, SETTLED]);
  const [liquid] = await uniformSlab(device, rhoL, [SETTLED]);
  // The same settled slabs with the temperatures held as they are, not less a reference.
  const [vaporPlain] = await uniformSlab(device, rhoV, [SETTLED], 0);
  const [liquidPlain] = await uniformSlab(device, rhoL, [SETTLED], 0);
  const sharp = await twoLayers(device, 0);
  const smooth = await twoLayers(device, 4);
  const box = await closedBox(device);
  const chiL = EVEN_HEAT.lambda / (rhoL * EVEN_HEAT.cv);
  const chiV = EVEN_HEAT.lambda / (rhoV * EVEN_HEAT.cv);
  const waves = [];
  // Li et al. 2015's own diffusivity, 0.028 / cv, then the one conductivity's in liquid and vapor.
  for (const chi of [0.028 / EVEN_HEAT.cv, chiL, chiV]) {
    for (const u of [0.02, 0.05, 0.1, 0.15]) waves.push(await carriedWave(device, u, chi));
  }
  device.destroy();

  const pct = (/** @type {number} */ v) => `${(100 * v).toFixed(3)}%`;
  const verdict = (/** @type {boolean} */ ok) => (ok ? "pass" : "**fail**");
  const slabRows = [
    ...uniform.map((r) => /** @type {[string, number]} */ ([
      r.fo === SETTLED ? "Uniform slab of vapor, settled" : `Uniform slab of vapor, Fo = ${r.fo}`,
      r.error,
    ])),
    /** @type {[string, number]} */ (["Uniform slab of liquid, settled", liquid.error]),
    /** @type {[string, number]} */ (["Liquid beside vapor, sharp step", sharp.error]),
    /** @type {[string, number]} */ ([
      `Liquid beside vapor, interface ${smooth.width} cells wide`,
      smooth.error,
    ]),
  ];

  const md = `# Heat conduction

Step 7a's validation of the temperature update: the finite-difference kernel the simulation
uses, one explicit step in time, with the conduction as the heat crossing each of a cell's six
faces, in float32 on the GPU. The fluid is given, not simulated: its density and velocity are
written into the field the kernel reads, so nothing here boils or moves on its own. Written by
\`tests/validation/conduction_test.js\` (\`scripts/test.sh validation\`); all values in lattice
units. Temperatures are shown as a share of the way from the cold wall (0) to the hot one (1).

## Summary

The pass marks are approved (step 7a; engineer, 2026-12-19). Each
temperature error is the largest over the slab's cells, as a share of the walls' difference.

${
    table(
      ["Test", "Found", "Pass mark (approved)", "Result"],
      [
        ...slabRows.map(([name, error]) => [
          name,
          pct(error),
          "within 1%",
          verdict(error < PASS_MARK),
        ]),
        [
          `Heat of a closed box over ${box.steps.toLocaleString("en-US")} steps`,
          `changed by ${box.drift.toExponential(1)} of itself`,
          "within 10⁻⁵",
          verdict(box.drift < HEAT_MARK),
        ],
      ],
    )
  }

## The fluid and its heat

The papers' fluid at 0.86 Tc: liquid density ${rhoL.toFixed(3)}, vapor ${rhoV.toFixed(3)}, a
ratio of ${(rhoL / rhoV).toFixed(1)}. The walls are held at 0.96 Tc and 0.86 Tc. A wall sits
halfway between the last fluid cell and the first solid one, where the flow's bounce-back puts
it ([Poiseuille flow](poiseuille.md)).

The kernel takes a specific heat c_v and a conductivity λ = λ₀ + λ₁ρ. Two settings are used:

- **One conductivity:** c_v = 6 and λ = 0.028 for liquid and vapor alike. The diffusivity
  χ = λ/(ρc_v) is then ${chiV.toFixed(4)} in vapor and ${chiL.toFixed(5)} in liquid. This is not
  Li et al. 2015's conductivity, as steps 7a and 7b2 took it to be: theirs is 0.028 times the
  density (their Sec. 3.1), one diffusivity of ${(0.028 / EVEN_HEAT.cv).toFixed(4)} everywhere
  (step 7c1). The liquid here spreads heat ${(0.028 / EVEN_HEAT.cv / chiL).toFixed(1)} times more
  slowly than theirs.
- **One diffusivity:** c_v = 6 and λ = 0.6ρ, so χ = 0.1 everywhere and the liquid conducts
  ${(rhoL / rhoV).toFixed(1)} times better than the vapor. This is the setting that bends the
  temperature at an interface.

## A uniform slab

${uniform[0].points.length} cells of vapor between the walls, with the one conductivity. Cold
throughout until the hot wall is switched on at t = 0. The exact temperature is the series
1 − ξ/L − (2/π) Σ sin(nπξ/L) exp(−n²π²Fo)/n (Carslaw & Jaeger 1959, §3.4), with ξ the distance
from the hot wall, L the slab's width and Fo = χt/L². At Fo = ${SETTLED} it has settled to a
straight line.

![Temperature across the uniform slab at three times](conduction-uniform.svg)

${
    table(
      ["Fo", "Steps", "Largest error"],
      uniform.map((r) => [r.fo, r.steps.toLocaleString("en-US"), pct(r.error)]),
    )
  }

The same slab filled with liquid, whose diffusivity is ${(rhoL / rhoV).toFixed(1)} times lower,
takes ${liquid.steps.toLocaleString("en-US")} steps to settle and ends within ${
    pct(liquid.error)
  } of the straight line.

## Why the temperature is held less a reference

The GPU holds each temperature less a reference, here 0.91 Tc, midway between the walls. A
step adds a small change to the stored number, and float32 drops a change smaller than half
the number's last digit. Where heat spreads slowly the changes are small, so a field stored as
it is stops short of settling. The settled slabs, run both ways:

${
    table(
      ["Slab", "Held less the reference", "Held as it is"],
      [
        ["Vapor", pct(uniform[uniform.length - 1].error), pct(vaporPlain.error)],
        ["Liquid", pct(liquid.error), pct(liquidPlain.error)],
      ],
    )
  }

Only the first column carries the pass mark: it is how the simulation runs.

## Liquid beside vapor

${sharp.points.length} cells, the half against the hot wall liquid and the other half vapor,
with one diffusivity, run until settled (${sharp.steps.toLocaleString("en-US")} steps). The
same heat crosses every height, so the temperature falls
${(rhoL / rhoV).toFixed(1)} times more steeply in the vapor: the exact profile is the heat flux
times the resistance ∫dz/λ crossed so far. Run twice: with the density stepping from liquid to
vapor on a cell face, and with an interface ${smooth.width} cells wide (a tanh profile), nearer
what the simulated fluid has.

A face between two cells conducts with the harmonic mean of their conductivities (Patankar 1980,
"Numerical Heat Transfer and Fluid Flow", §4.2-3), which is exact for the sharp step.

![Temperature across the liquid and vapor layers](conduction-layers.svg)

## A closed box

A ${16}³ box with insulating walls, holding a liquid blob in vapor at temperatures scattered
between the cold and hot values, with the one conductivity. Its heat, Σρc_vT, should not change:
what leaves a cell through a face enters its neighbour. Over
${box.steps.toLocaleString("en-US")} steps it changed by ${box.drift.toExponential(1)} of
itself, which is float32 rounding. The spread of temperatures fell from
${pct(box.spreadBefore)} to ${pct(box.spreadAfter)} of the walls' difference.

## How fast a flow the time stepping can follow

No pass mark. A temperature wave ${64} cells long is carried once round a periodic box by a
uniform flow u. Exactly, it moves with the flow and fades as exp(−χk²t). Plain explicit Euler, as
this update was until step 7c2, fades it too slowly, as if χ were χ − u²/2, and past u² = 2χ long
waves grow without bound. The update now carries heat to second order in time (Lax & Wendroff
1960), which takes that error away. The last column starts from random noise of size 10⁻³ instead
and gives how much of it is left after 20,000 steps.

${
    table(
      [
        "χ",
        "u",
        "u²/2χ",
        "Wave's amplitude, over exact",
        "Wave's position (cells behind)",
        "Noise after 20,000 steps",
      ],
      waves.map((w) => [
        w.chi.toPrecision(3),
        w.u,
        w.ratio.toFixed(2),
        w.amplitude.toFixed(4),
        w.lag.toFixed(3),
        `× ${w.noiseGrowth.toPrecision(3)}`,
      ]),
    )
  }

The first four rows have Li et al. 2015's own conductivity (χ =
${(0.028 / EVEN_HEAT.cv).toFixed(4)} in liquid and vapor), the next four the liquid at one
conductivity of 0.028 everywhere, the last four the vapor at it. The lattice itself is kept to
flows of about 0.1.

## Not covered here

- Latent heat: the [latent-heat page](latent-heat.md). The temperature acting on the fluid:
  [pressure and temperature](saturation.md).
- A fluid that moves on its own: here the velocity is given and uniform.
- Walls that conduct: a solid cell is held at a temperature or insulates.
`;

  /** @type {import("./approved.js").Numbers} what the guard compares with the last approved run */
  const numbers = {
    ...Object.fromEntries(slabRows.map(([name, error]) => [name, { error, mark: PASS_MARK }])),
    "closed box: heat's change": { error: box.drift, mark: HEAT_MARK, rounding: true },
  };
  const moved = await writeReport("conduction", md, {
    "conduction-uniform": {
      title: `Uniform slab of vapor: temperature at Fo = 0.02, 0.1 and ${SETTLED}`,
      xLabel: "z (cells; walls at 0.5 and 32.5)",
      yLabel: "temperature (0 cold wall, 1 hot wall)",
      series: uniform.flatMap((r) => [
        {
          name: `simulation, Fo = ${r.fo}`,
          style: /** @type {const} */ ("dots"),
          points: r.points,
        },
        {
          name: `exact, Fo = ${r.fo}`,
          style: /** @type {const} */ ("line"),
          points: r.line.slice(1),
        },
      ]),
    },
    "conduction-layers": {
      title: "Liquid (left) beside vapor, settled: temperature",
      xLabel: "z (cells; walls at 0.5 and 64.5)",
      yLabel: "temperature (0 cold wall, 1 hot wall)",
      series: [
        { name: "simulation, sharp step", style: "dots", points: sharp.points },
        { name: "exact, sharp step", style: "line", points: sharp.line },
        {
          name: `simulation, ${smooth.width}-cell interface`,
          style: "dots",
          points: smooth.points,
        },
        { name: `exact, ${smooth.width}-cell interface`, style: "line", points: smooth.line },
      ],
    },
  }, numbers);

  for (const [name, error] of slabRows) {
    if (!(error < PASS_MARK)) {
      throw new Error(`${name}: largest temperature error ${pct(error)}; expected within 1%`);
    }
  }
  if (!(box.drift < HEAT_MARK)) {
    throw new Error(`closed box: heat changed by ${box.drift} of itself; expected within 1e-5`);
  }
  failIfMoved(moved);
});
