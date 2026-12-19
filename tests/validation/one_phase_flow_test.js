// One-phase flow with the cascaded collision against problems with exact answers, on the
// periodic grid (docs/plan.md, step 2a), on the GPU with the simulation's own kernel: Esoteric
// Pull streaming and the cascaded collision (Fei, Luo & Li 2018). Writes
// docs/validation/one-phase-flow.md for the engineer reviewing the physics.
//
// - Taylor-Green vortex decay, driven as Fei 2018 (Sec. III D, Eq. 23-24) drives it: a body force
//   equal to minus the exact pressure gradient, so the density stays uniform and the vortex only
//   decays by viscosity. The decay rate gives the viscosity the model really has.
// - Kolmogorov flow: a steady flow driven by a sine-wave force, F_x = F0 sin(ky), whose exact
//   answer u_x = F0 sin(ky) / (ν k²) needs both the force and the viscosity right.
//
// Pass marks are approved (engineer, 2026-12-18; step 2a; docs/testing.md): within 1% at the
// published viscosity 0.1. The lower viscosities, down to 0.002, are reported without a pass mark:
// how far down the solver stays accurate bears on step 6, which picks the operating viscosity.

import { omegaFor } from "../../src/physics/cascaded.js";
import { Q } from "../../src/physics/d3q19.js";
import { cascadedEquilibrium, flowOf } from "../../src/reference/collide_stream.js";
import { createCollideStream } from "../../src/sim/collide_stream.js";
import { failIfMoved, table, writeReport } from "./report.js";

/** Pass mark for the viscosity and the velocity profile (step 2a, docs/testing.md). */
const PASS_MARK = 0.01;
/** The published viscosity, where the pass marks apply. */
const NU_PUBLISHED = 0.1;
/** Viscosities reported: the published one down to 0.002 (lower viscosity is nearer water's). */
const NU_SWEEP = [0.1, 0.03, 0.01, 0.005, 0.002];

/** @typedef {{ nx: number, ny: number, nz: number }} Dims */

/**
 * Populations at the cascaded equilibrium for a velocity field and uniform density 1.
 * @param {Dims} dims @param {(x: number, y: number) => [number, number]} velocity
 * @returns {Float32Array}
 */
function start(dims, velocity) {
  const cells = dims.nx * dims.ny * dims.nz;
  const f = new Float32Array(cells * Q);
  for (let n = 0; n < cells; n++) {
    const x = n % dims.nx, y = Math.floor(n / dims.nx) % dims.ny;
    const [ux, uy] = velocity(x, y);
    const eq = cascadedEquilibrium(1, ux, uy, 0);
    for (let i = 0; i < Q; i++) f[i * cells + n] = eq[i];
  }
  return f;
}

/**
 * A force field, [fx, fy, fz, unused] per cell.
 * @param {Dims} dims @param {(x: number, y: number) => [number, number]} force
 * @returns {Float32Array}
 */
function forceField(dims, force) {
  const cells = dims.nx * dims.ny * dims.nz;
  const e = new Float32Array(4 * cells);
  for (let n = 0; n < cells; n++) {
    const [fx, fy] = force(n % dims.nx, Math.floor(n / dims.nx) % dims.ny);
    e[4 * n] = fx;
    e[4 * n + 1] = fy;
  }
  return e;
}

/**
 * Submit `count` steps.
 * @param {GPUDevice} device @param {import("../../src/sim/collide_stream.js").CollideStream} lattice
 * @param {number} count
 */
function step(device, lattice, count) {
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginComputePass();
  lattice.encode(pass, count);
  pass.end();
  device.queue.submit([encoder.finish()]);
}

/**
 * Least-squares slope of y against x.
 * @param {number[]} x @param {number[]} y @returns {number}
 */
function slope(x, y) {
  const n = x.length;
  const mx = x.reduce((a, b) => a + b) / n, my = y.reduce((a, b) => a + b) / n;
  let sxy = 0, sxx = 0;
  for (let i = 0; i < n; i++) {
    sxy += (x[i] - mx) * (y[i] - my);
    sxx += (x[i] - mx) ** 2;
  }
  return sxy / sxx;
}

/**
 * Taylor-Green vortex decay at viscosity nu (Fei 2018, Eq. 23-24, with k1 = k2 = k): run for one
 * e-fold of the decay, sample the amplitude, and fit the decay rate after the start-up transient.
 * @param {GPUDevice} device @param {number} nu
 * @returns {Promise<{ nu: number, measured: number, error: number, stable: boolean,
 *   samples: Array<[number, number]>, steps: number }>}
 */
async function taylorGreen(device, nu) {
  const L = 64, u0 = 0.01;
  const dims = { nx: L, ny: L, nz: 1 };
  const cells = L * L;
  const k = 2 * Math.PI / L, K2 = 2 * k * k; // k1² + k2²
  /** @type {(x: number, y: number) => [number, number]} */
  const velocity = (x, y) => [
    -u0 * Math.cos(k * x) * Math.sin(k * y),
    u0 * Math.sin(k * x) * Math.cos(k * y),
  ];
  // Minus the exact pressure gradient, p = -(u0²/4)(cos 2kx + cos 2ky), at t = 0; it decays as
  // exp(-2 ν K² t) (Fei 2018, Eq. 24).
  /** @type {(x: number, y: number) => [number, number]} */
  const pressureForce = (x, y) => [
    -(k * u0 * u0 / 2) * Math.sin(2 * k * x),
    -(k * u0 * u0 / 2) * Math.sin(2 * k * y),
  ];
  const field = forceField(dims, pressureForce);
  const lattice = await createCollideStream(device, dims, "esoteric-pull", {
    omega: omegaFor(nu),
    external: field,
  });
  lattice.upload(start(dims, velocity));

  const total = Math.round(1 / (nu * K2)); // one e-fold of the velocity
  const sampleEvery = Math.max(1, Math.round(total / 40));
  /** @type {Array<[number, number]>} */
  const samples = [];
  let stable = true;
  for (let t = 0; t <= total; t++) {
    const scale = Math.exp(-2 * nu * K2 * t);
    if (t % sampleEvery === 0) {
      // The velocity at time t: u = (j + F/2) / rho with the force at time t (Fei 2018, Eq. 9).
      const f = await lattice.read();
      const flow = flowOf(f, dims, { external: field.map((v) => v * scale) });
      let num = 0, den = 0;
      for (let n = 0; n < cells; n++) {
        const [ex, ey] = velocity(n % L, Math.floor(n / L));
        num += flow[4 * n] * ex + flow[4 * n + 1] * ey;
        den += ex * ex + ey * ey;
      }
      // Projection on the starting field, so 1 at the start: the amplitude relative to u0.
      const amplitude = num / den;
      if (!Number.isFinite(amplitude)) {
        stable = false;
        break;
      }
      samples.push([t, amplitude]);
    }
    if (t === total) break;
    lattice.setExternalScale(scale);
    step(device, lattice, 1);
  }
  lattice.destroy();
  // Fit after the first fifth: the start is at equilibrium, without the viscous stress the flow
  // carries, and takes a few relaxation times to settle.
  const fit = samples.filter(([t]) => t >= total / 5);
  const rate = -slope(fit.map((s) => s[0]), fit.map((s) => Math.log(s[1])));
  const measured = rate / K2;
  return { nu, measured, error: (measured - nu) / nu, stable, samples, steps: total };
}

/**
 * Kolmogorov flow at viscosity nu: F_x = F0 sin(ky), run to steady state, and the velocity
 * profile compared with u_x = F0 sin(ky) / (ν k²).
 * @param {GPUDevice} device @param {number} nu
 * @returns {Promise<{ nu: number, error: number, stable: boolean,
 *   profile: Array<[number, number]>, exact: Array<[number, number]>, uMax: number }>}
 */
async function kolmogorov(device, nu) {
  const L = 64, uMax = 0.01;
  const dims = { nx: 1, ny: L, nz: 1 };
  const k = 2 * Math.PI / L;
  const f0 = uMax * nu * k * k;
  const field = forceField(dims, (_, y) => [f0 * Math.sin(k * y), 0]);
  const lattice = await createCollideStream(device, dims, "esoteric-pull", {
    omega: omegaFor(nu),
    external: field,
  });
  lattice.upload(start(dims, () => [0, 0]));
  // The slowest mode decays as exp(-ν k² t): ten e-folds leave 5e-5 of the start-up transient.
  const steps = Math.round(10 / (nu * k * k));
  for (let done = 0; done < steps; done += 10000) {
    step(device, lattice, Math.min(10000, steps - done));
  }
  const flow = flowOf(await lattice.read(), dims, { external: field });
  lattice.destroy();
  /** @type {Array<[number, number]>} */
  const profile = [];
  /** @type {Array<[number, number]>} */
  const exact = [];
  let num = 0, den = 0;
  for (let y = 0; y < L; y++) {
    const ue = uMax * Math.sin(k * y);
    profile.push([y, flow[4 * y]]);
    exact.push([y, ue]);
    num += (flow[4 * y] - ue) ** 2;
    den += ue * ue;
  }
  const error = Math.sqrt(num / den);
  return { nu, error, stable: Number.isFinite(error), profile, exact, uMax };
}

/** @param {number} v @returns {string} a signed percentage */
const percent = (v) => `${v >= 0 ? "+" : ""}${(100 * v).toFixed(3)}%`;

Deno.test("one-phase flow: the cascaded collision gives the set viscosity and the exact forced profile", async () => {
  // About 6 s on the M4 Max: Taylor-Green submits each step on its own (the force changes every
  // step), up to 26,000 of them, and Kolmogorov flow at ν = 0.002 needs about 415,000 steps.
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error("no WebGPU adapter");
  const device = await adapter.requestDevice();

  const tg = [];
  for (const nu of NU_SWEEP) tg.push(await taylorGreen(device, nu));
  const kf = [];
  for (const nu of [0.1, 0.01, 0.002]) kf.push(await kolmogorov(device, nu));
  device.destroy();

  const tgPublished = tg.find((r) => r.nu === NU_PUBLISHED);
  const kfPublished = kf.find((r) => r.nu === NU_PUBLISHED);
  if (!tgPublished || !kfPublished) throw new Error("the published viscosity was not run");
  const verdict = (/** @type {boolean} */ ok) => (ok ? "pass" : "**fail**");
  const tgPass = tgPublished.stable && Math.abs(tgPublished.error) < PASS_MARK;
  const kfPass = kfPublished.stable && kfPublished.error < PASS_MARK;

  const md = `# One-phase flow

Step 2a's validation of the flow solver: the D3Q19 cascaded collision with its consistent forcing
scheme (Fei, Luo & Li 2018), Esoteric Pull streaming, on a periodic grid, all in float32 on the
GPU. Written by \`tests/validation/one_phase_flow_test.js\` (\`scripts/test.sh validation\`); all
values in lattice units. The relaxation rates other than the shear rate are 1, as in Fei 2018's
tests.

## Summary

Pass marks are approved (step 2a; engineer, 2026-12-18); they are listed
in \`docs/testing.md\`, "Opt-in tests".

${
    table(["Test", "Viscosity", "Measured", "Pass mark (approved)", "Result"], [
      [
        "Taylor-Green decay: viscosity",
        NU_PUBLISHED,
        `${tgPublished.measured.toPrecision(6)} (${percent(tgPublished.error)})`,
        "within 1%",
        verdict(tgPass),
      ],
      [
        "Kolmogorov flow: velocity profile, relative L2 error",
        NU_PUBLISHED,
        percent(kfPublished.error).slice(1),
        "within 1%",
        verdict(kfPass),
      ],
    ])
  }

## Taylor-Green vortex decay

A 64 × 64 × 1 grid, u_x = −u0 cos(kx) sin(ky), u_y = u0 sin(kx) cos(ky), u0 = 0.01, k = 2π/64,
started at the cascaded equilibrium with density 1. As in Fei 2018 (Eq. 23–24), a body force
equal to minus the exact pressure gradient, decaying as exp(−2νK²t), keeps the density uniform,
so the vortex decays only by viscosity: amplitude ∝ exp(−νK²t), K² = 2k². Each run lasts one
e-fold of the decay; the viscosity is the fitted decay rate over the last four fifths, divided by
K². The first fifth is left out because the start has no viscous stress and takes a few relaxation
times to settle.

![Amplitude against time at ν = 0.1](one-phase-taylor-green.svg)

${
    table(
      ["Set ν", "Steps", "Measured ν", "Error", "Stable"],
      tg.map((r) => [
        r.nu,
        r.steps,
        r.stable ? r.measured.toPrecision(6) : "—",
        r.stable ? percent(r.error) : "—",
        r.stable ? "yes" : "**no**",
      ]),
    )
  }

![Viscosity error against set viscosity](one-phase-viscosity.svg)

Below ν = 0.1 there is no pass mark: these rows show how far toward lower viscosity, nearer
water's, the solver stays accurate (how viscosity maps to real units:
\`docs/features/real-speed.md\`). This is a smooth,
slow flow (Reynolds number u0·64/ν up to ${(0.01 * 64 / 0.002).toFixed(0)}), so it says little
about stability where the flow is sharp: that is measured on moving bubbles in step 6.

## Kolmogorov flow

A 1 × 64 × 1 grid (the flow varies only along y) driven by F_x = F0 sin(ky), k = 2π/64, with F0
chosen so the exact steady flow, u_x = F0 sin(ky) / (νk²), peaks at 0.01. Run for ten e-folds of
the slowest decaying mode, then compared with the exact profile by the relative L2 error
√(Σ(u − u_exact)² / Σu_exact²) (Fei 2018, Eq. 20). It checks the force and the viscosity together:
a force applied at the wrong strength, or a viscosity off by some factor, scales the profile.

![Velocity profile at ν = 0.1](one-phase-kolmogorov.svg)

${
    table(
      ["Set ν", "Relative L2 error", "Stable"],
      kf.map((r) => [
        r.nu,
        r.stable ? percent(r.error).slice(1) : "—",
        r.stable ? "yes" : "**no**",
      ]),
    )
  }

## Not covered here

- Walls: Poiseuille flow between plates, with no slip at the walls, is step 5's.
- Two phases: the pseudopotential force with the Peng-Robinson equation of state is step 3's.
- Stability where the flow is sharp, at low viscosity: step 6, on rising bubbles.
`;

  const tgCurve = tgPublished.samples;
  /** @type {import("./approved.js").Numbers} what the guard compares with the last approved run */
  const numbers = {
    "Taylor-Green: stable": { exact: tgPublished.stable },
    "Taylor-Green: viscosity error": { error: Math.abs(tgPublished.error), mark: PASS_MARK },
    "Kolmogorov: stable": { exact: kfPublished.stable },
    "Kolmogorov: profile error": { error: kfPublished.error, mark: PASS_MARK },
  };
  const moved = await writeReport("one-phase-flow", md, {
    "one-phase-taylor-green": {
      title: "Taylor-Green vortex at ν = 0.1: amplitude against time",
      xLabel: "time step",
      yLabel: "amplitude / u0",
      series: [
        {
          name: "simulation",
          style: "dots",
          points: tgCurve,
        },
        {
          name: "exact, exp(−νK²t)",
          style: "line",
          points: tgCurve.map(([t]) => [t, Math.exp(-0.1 * 2 * (2 * Math.PI / 64) ** 2 * t)]),
        },
      ],
    },
    "one-phase-viscosity": {
      title: "Taylor-Green: |measured ν − set ν| / set ν",
      xLabel: "set viscosity ν (lattice units)",
      yLabel: "relative error",
      logX: true,
      logY: true,
      series: [
        {
          name: "simulation",
          style: "dots",
          points: tg.filter((r) => r.stable).map((r) => [r.nu, Math.max(Math.abs(r.error), 1e-6)]),
        },
        {
          name: "1%: pass mark, ν = 0.1 only",
          style: "line",
          points: [[0.002, PASS_MARK], [0.1, PASS_MARK]],
        },
      ],
    },
    "one-phase-kolmogorov": {
      title: "Kolmogorov flow at ν = 0.1: velocity profile",
      xLabel: "y (cells)",
      yLabel: "u_x",
      series: [
        { name: "simulation", style: "dots", points: kfPublished.profile },
        { name: "exact", style: "line", points: kfPublished.exact },
      ],
    },
  }, numbers);

  if (!tgPass) {
    throw new Error(
      `Taylor-Green at ν = ${NU_PUBLISHED}: measured ${tgPublished.measured}, ` +
        `error ${percent(tgPublished.error)}; expected within 1%`,
    );
  }
  if (!kfPass) {
    throw new Error(
      `Kolmogorov flow at ν = ${NU_PUBLISHED}: profile error ${percent(kfPublished.error)}; ` +
        "expected within 1%",
    );
  }
  failIfMoved(moved);
});
