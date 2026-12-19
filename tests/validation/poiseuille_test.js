// Force-driven Poiseuille flow between two flat walls, on the GPU with the simulation's own kernel
// (Esoteric Pull, the cascaded collision, halfway bounce-back walls): the steady velocity profile
// against the exact parabola (docs/plan.md, step 5a). Writes docs/validation/poiseuille.md for
// the engineer reviewing the physics.
//
// Halfway bounce-back puts the wall halfway between the last fluid cell and the first solid one.
// How exactly it lands there depends on the relaxation rates: with a single rate (BGK) the wall
// moves with the viscosity, and with several rates the third-moment rate sets it (Ginzburg &
// d'Humières 2003, "Multireflection boundary conditions for lattice Boltzmann models", the
// "magic" combination Λ = (1/s_ν − 1/2)(1/s_3 − 1/2) = 3/16 puts it exactly halfway for this
// flow). So the suite runs both rate sets the project uses: all 1, and Fei et al. 2020's
// (s_b = 0.8, s_3 = s_4 = 1.2), which the two-phase runs use. It reports the apparent wall
// position from a parabola fitted to the profile.
//
// Pass mark is approved (engineer, 2026-12-18; step 5a; docs/testing.md): the profile within 1%
// (relative L2 error) at viscosity 0.1, with either rate set. Other viscosities are reported
// without a mark.
//
// Takes a few seconds: the grid is one cell long and wide, so a run is dispatch-bound.

import { omegaFor } from "../../src/physics/cascaded.js";
import { Q } from "../../src/physics/d3q19.js";
import { cascadedEquilibrium, flowOf } from "../../src/reference/collide_stream.js";
import { createCollideStream } from "../../src/sim/collide_stream.js";
import { failIfMoved, table, writeReport } from "./report.js";

/** Pass mark (docs/plan.md, step 5a). */
const PASS_MARK = 0.01;
/** The viscosity the mark applies at: the papers' (Fei et al. 2020). */
const NU_MARKED = 0.1;
const NU_SWEEP = [1 / 6, 0.1, 0.03, 0.01];
/** Fluid cells between the walls. */
const H = 32;
/** The peak of the exact profile. */
const U_MAX = 0.01;
const RATE_SETS = [
  { name: "all 1", rates: { bulk: 1, third: 1, fourth: 1 } },
  { name: "Fei et al. 2020", rates: { bulk: 0.8, third: 1.2, fourth: 1.2 } },
];

/**
 * @typedef {object} Channel
 * @property {number} nu @property {string} rateName @property {number} third s_3
 * @property {number} error relative L2 error of the profile
 * @property {number} wall apparent wall position, cells outside the last fluid cell's centre
 * @property {number} lambda Ginzburg's Λ = (1/s_ν − 1/2)(1/s_3 − 1/2)
 * @property {Array<[number, number]>} profile @property {Array<[number, number]>} exact
 */

/**
 * Least-squares fit of y = a + b x + c x².
 * @param {number[]} x @param {number[]} y @returns {[number, number, number]}
 */
function parabolaFit(x, y) {
  // Normal equations, solved by Cramer's rule: three unknowns.
  const s = (/** @type {number} */ p, /** @type {number} */ q) =>
    x.reduce((acc, xi, i) => acc + xi ** p * (q ? y[i] : 1), 0);
  const m = [[s(0, 0), s(1, 0), s(2, 0)], [s(1, 0), s(2, 0), s(3, 0)], [
    s(2, 0),
    s(3, 0),
    s(4, 0),
  ]];
  const r = [s(0, 1), s(1, 1), s(2, 1)];
  /** @param {number[][]} a */
  const det = (a) =>
    a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1]) -
    a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0]) +
    a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0]);
  const d = det(m);
  return /** @type {[number, number, number]} */ ([0, 1, 2].map((k) =>
    det(m.map((row, i) => row.map((v, j) => (j === k ? r[i] : v)))) / d
  ));
}

/**
 * Run one channel to steady state and compare its profile with the exact one.
 * @param {GPUDevice} device @param {number} nu
 * @param {{ name: string, rates: { bulk: number, third: number, fourth: number } }} rateSet
 * @returns {Promise<Channel>}
 */
async function channel(device, nu, rateSet) {
  // Walls at y = 0 and y = H + 1; fluid in between. Periodic along x and z, one cell each.
  const dims = { nx: 1, ny: H + 2, nz: 1 };
  const cells = dims.ny;
  const solid = new Uint8Array(cells);
  solid[0] = solid[H + 1] = 1;
  // The walls sit at y = 0.5 and y = H + 0.5, so the exact profile is
  // u = F / (2 rho nu) (y - 0.5)(H + 0.5 - y), peaking at F H² / (8 rho nu).
  const force = 8 * nu * U_MAX / (H * H);
  const field = new Float32Array(4 * cells);
  for (let y = 1; y <= H; y++) field[4 * y] = force;
  const start = new Float32Array(cells * Q);
  const eq = cascadedEquilibrium(1, 0, 0, 0);
  for (let y = 1; y <= H; y++) for (let i = 0; i < Q; i++) start[i * cells + y] = eq[i];

  const lattice = await createCollideStream(device, dims, "esoteric-pull", {
    omega: omegaFor(nu),
    rates: rateSet.rates,
    external: field,
    solid,
  });
  lattice.upload(start);
  // The slowest mode decays as exp(-ν (π/H)² t): twelve e-folds leave 6e-6 of the start.
  const steps = Math.round(12 / (nu * (Math.PI / H) ** 2));
  for (let done = 0; done < steps; done += 10000) {
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    lattice.encode(pass, Math.min(10000, steps - done));
    pass.end();
    device.queue.submit([encoder.finish()]);
  }
  const flow = flowOf(await lattice.read(), dims, { external: field, solid });
  lattice.destroy();

  /** @type {Array<[number, number]>} */
  const profile = [];
  /** @type {Array<[number, number]>} */
  const exact = [];
  let num = 0, den = 0;
  for (let y = 1; y <= H; y++) {
    const ue = force / (2 * nu) * (y - 0.5) * (H + 0.5 - y);
    profile.push([y, flow[4 * y]]);
    exact.push([y, ue]);
    num += (flow[4 * y] - ue) ** 2;
    den += ue * ue;
  }
  // Where the fitted parabola is zero: the wall the flow sees. Halfway is 0.5 cells out.
  const [a, b, c] = parabolaFit(profile.map((p) => p[0]), profile.map((p) => p[1]));
  const root = (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * c); // the lower wall, near y = 0.5
  const s3 = rateSet.rates.third;
  return {
    nu,
    rateName: rateSet.name,
    third: s3,
    error: Math.sqrt(num / den),
    wall: 1 - root,
    lambda: (1 / omegaFor(nu) - 0.5) * (1 / s3 - 0.5),
    profile,
    exact,
  };
}

Deno.test("Poiseuille flow: the velocity between two walls follows the exact parabola, with no slip at the walls", async () => {
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error("no WebGPU adapter");
  const device = await adapter.requestDevice();
  /** @type {Channel[]} */
  const runs = [];
  for (const rateSet of RATE_SETS) {
    for (const nu of NU_SWEEP) runs.push(await channel(device, nu, rateSet));
  }
  device.destroy();

  const marked = runs.filter((r) => r.nu === NU_MARKED);
  const verdict = (/** @type {Channel} */ r) => (r.error < PASS_MARK ? "pass" : "**fail**");
  const pct = (/** @type {number} */ v) => `${(100 * v).toFixed(3)}%`;
  const nuLabel = (/** @type {number} */ nu) => (nu === 1 / 6 ? "1/6" : String(nu));

  const md = `# Poiseuille flow

Step 5a's validation of the walls: flow driven by a uniform force between two flat walls, with
halfway bounce-back, the D3Q19 cascaded collision (Fei, Luo & Li 2018) and Esoteric Pull, in
float32 on the GPU. Written by \`tests/validation/poiseuille_test.js\` (\`scripts/test.sh
validation\`); all values in lattice units.

## Summary

The pass mark is approved (step 5a; engineer, 2026-12-18); it is listed
in \`docs/testing.md\`, "Opt-in tests".

${
    table(
      ["Test", "Viscosity", "Rates", "Relative L2 error", "Pass mark (approved)", "Result"],
      marked.map((r) => [
        "Poiseuille profile",
        nuLabel(r.nu),
        r.rateName,
        pct(r.error),
        "within 1%",
        verdict(r),
      ]),
    )
  }

## The flow

${H} fluid cells between solid cells at y = 0 and y = ${H + 1}; one cell along x and z, which
wrap round. A uniform force F along x, chosen so the exact steady profile
u(y) = F (y − ½)(${H} + ½ − y) / (2ρν) peaks at ${U_MAX}: the walls are taken to sit halfway
between the last fluid cell and the first solid one, at y = ½ and y = ${H} + ½. Started at rest,
run for twelve e-folds of the slowest decaying mode (ν(π/${H})²), then compared with the exact
profile by the relative L2 error √(Σ(u − u_exact)² / Σu_exact²), the measure the Kolmogorov flow
uses ([one-phase flow](one-phase-flow.md)). The velocity is (j + F/2)/ρ, as the collision uses it.

![Velocity profile at ν = 0.1](poiseuille-profile.svg)

## Where the wall lands

A parabola fitted to the simulated profile crosses zero where the flow "sees" the wall. Halfway
bounce-back aims for 0.5 cells outside the last fluid cell's centre. How close it lands depends on
Ginzburg's Λ = (1/s_ν − ½)(1/s_3 − ½): at Λ = 3/16 = 0.1875 it is exactly halfway for this flow
(Ginzburg & d'Humières 2003, for the two-relaxation-time model, where the odd rate stands in
s_3's place). The table shows the cascaded collision following it: past halfway where Λ is above
3/16, short of it below.

${
    table(
      ["ν", "Rates", "s_3", "Λ", "Wall (cells out)", "Relative L2 error"],
      runs.map((r) => [
        nuLabel(r.nu),
        r.rateName,
        r.third,
        r.lambda.toFixed(4),
        r.wall.toFixed(4),
        pct(r.error),
      ]),
    )
  }

Only ν = ${NU_MARKED} carries the mark: it is the viscosity the two-phase runs use. Lower viscosities
show the trend toward lower viscosity, nearer water's (how viscosity maps to real units:
\`docs/features/real-speed.md\`); step 6 picks the operating viscosity.

## Not covered here

- Walls next to two phases: the [contact angle](contact-angle.md) page.
- Walls that aren't flat or aren't along the grid's axes: the column is square
  ([walls and gravity](../features/walls-and-gravity.md), "Decisions"), so every wall is flat
  and axis-aligned.
`;

  const shown = runs.find((r) => r.nu === NU_MARKED && r.third === 1.2) ?? marked[0];
  /** @type {import("./approved.js").Numbers} what the guard compares with the last approved run */
  const numbers = Object.fromEntries(
    marked.map((r) => [`profile error, rates ${r.rateName}`, { error: r.error, mark: PASS_MARK }]),
  );
  const moved = await writeReport("poiseuille", md, {
    "poiseuille-profile": {
      title: `Poiseuille flow at ν = 0.1, rates of ${shown.rateName}: velocity profile`,
      xLabel: "y (cells; walls at 0.5 and 32.5)",
      yLabel: "u_x",
      series: [
        { name: "simulation", style: "dots", points: shown.profile },
        {
          name: "exact",
          style: "line",
          // Drawn out to the walls, so the no-slip points show.
          points: [[0.5, 0], ...shown.exact, [H + 0.5, 0]],
        },
      ],
    },
  }, numbers);

  for (const r of marked) {
    if (!(r.error < PASS_MARK)) {
      throw new Error(
        `Poiseuille at ν = ${r.nu}, rates ${r.rateName}: profile error ${pct(r.error)}; ` +
          "expected within 1%",
      );
    }
  }
  failIfMoved(moved);
});
