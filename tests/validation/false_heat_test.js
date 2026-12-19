// False heat round a droplet at rest (step 7c1). The model's fluid is never quite still round a
// curved surface: its spurious currents cross the surface, outwards in places and inwards in
// others. With the latent-heat term of the temperature update (Li et al. 2015, Eq. 16) fluid
// that crosses outwards expands and takes heat, and fluid that crosses inwards gives it, so a
// droplet that should stay at one temperature warms and cools itself. Nothing here has an exact
// answer but "no change": the suite measures how large the false heat is and what it depends on
// (the conductivity, the viscosity, a vapor viscosity apart from the liquid's, the droplet's
// size), for the engineer reviewing the physics to judge against the superheats that make Li et
// al. 2015's kettle boil. Writes docs/validation/false-heat.md.
//
// Reference: a droplet in its vapor at one temperature, at rest, stays at that temperature. The
// sizes to judge against are Li et al. 2015's wall superheats (their Sec. 3.2 and Fig. 7): no
// boiling at 0.01 or less, nucleate boiling at 0.0137, the critical heat flux near 0.021 to
// 0.025. Those are in their lattice units, with their a = 3/49, where Tc is 0.1094; this
// project's fluid has a = 2/49 and Tc 0.0729, and temperatures scale with a, so the superheats
// are compared as shares of Tc.
//
// Pass mark, proposed (step 7c1): the false heat of the base droplet (Li et al. 2015's
// conductivity, 0.028 times the density, and their liquid's viscosity, 0.1, for liquid and vapor
// alike) under a tenth of the smallest superheat at which Li et
// al. 2015 show their kettle boiling, 0.0137. The suite also fails if a run loses its droplet
// or its temperature, or if a number moves from its approved value.
//
// Takes about three minutes on the M4 Max: eleven droplets, most of 96³ cells for 28,000 steps.

import { omegaFor } from "../../src/physics/cascaded.js";
import { Q } from "../../src/physics/d3q19.js";
import { coexistence } from "../../src/physics/maxwell.js";
import { criticalPoint, PAPERS_FLUID } from "../../src/physics/peng_robinson.js";
import { SIGMA } from "../../src/physics/pseudopotential.js";
import { cascadedEquilibrium } from "../../src/reference/collide_stream.js";
import { createHeatedFluid } from "../../src/sim/heated_fluid.js";
import { readFloats } from "../../src/sim/readback.js";
import { failIfMoved, table, writeReport } from "./report.js";

const FLUID = PAPERS_FLUID;
const { Tc } = criticalPoint(FLUID);
/** The temperature the kettle boils at, and what the GPU holds every temperature here less. */
const T0 = 0.86 * Tc;
const MAXWELL = coexistence(T0, FLUID);
/** Li et al. 2015's specific heat (Sec. 3.1). */
const CV = 6;
/** Fei et al. 2020, Sec. III, as the flat-slab suite. */
const RATES = { bulk: 0.8, third: 1.2, fourth: 1.2 };

/** Li et al. 2015's critical temperature: their fluid is this one with a = 3/49 (Sec. 2.2). */
const TC_LI = criticalPoint({ ...FLUID, a: 3 / 49 }).Tc;
/**
 * Li et al. 2015's wall superheats (Sec. 3.2, Fig. 7), given in their lattice units, as shares
 * of their Tc: the largest with no boiling, the smallest shown boiling, and the critical heat
 * flux's.
 */
const NO_BOILING = 0.01 / TC_LI;
const BOILING = 0.0137 / TC_LI;
const CRITICAL = [0.021 / TC_LI, 0.025 / TC_LI];
/** The pass mark, proposed (step 7c1): a tenth of the smallest superheat shown boiling. */
const MARK = BOILING / 10;

/** Steps to settle the droplet without latent heat, then with it, read halfway and at the end. */
const SETTLE = 20000;
const STEPS = 8000;

/**
 * Li et al. 2015's conductivity (Sec. 3.1): proportional to the density, lambda = rho cv chi
 * with cv chi = 0.028, so one diffusivity, 0.028 / cv, for liquid and vapor.
 * @type {import("../../src/sim/temperature.js").Conduction}
 */
const PAPERS_HEAT = { cv: CV, lambdaPerRho: 0.028 };
/** @param {number} lambda @returns {import("../../src/sim/temperature.js").Conduction} */
const even = (lambda) => ({ cv: CV, lambda });

/**
 * One droplet: a box of n³ cells, a starting radius, the liquid's viscosity, the vapor's if it
 * has its own, and how heat is conducted.
 * @typedef {object} Case
 * @property {string} name
 * @property {number} n
 * @property {number} radius
 * @property {number} nu
 * @property {number} [nuVapor]
 * @property {import("../../src/sim/temperature.js").Conduction} heat
 */

/**
 * The base droplet, step 7b2's, with Li et al. 2015's conductivity and their liquid's viscosity
 * for liquid and vapor alike (their vapor's own, 0.5/3, is one of the VAPOR cases).
 * @type {Omit<Case, "name">}
 */
const BASE = { n: 96, radius: 24, nu: 0.1, heat: PAPERS_HEAT };

/** Cases that share a flow sit together, so each flow is settled once. */
const CONDUCTIVITY = [
  { ...BASE, name: "0.028 × density (Li et al. 2015)" },
  { ...BASE, name: "0.028 everywhere (step 7b2's)", heat: even(0.028) },
  { ...BASE, name: "0.1 everywhere", heat: even(0.1) },
  { ...BASE, name: "0.2 everywhere", heat: even(0.2) },
];
const VISCOSITY = [0.05, 0.5 / 3, 0.3].map((nu) => ({ ...BASE, name: `${nu.toFixed(3)}`, nu }));
const VAPOR = [0.5 / 3, 0.5].map((nuVapor) => ({
  ...BASE,
  name: `${nuVapor.toFixed(3)}`,
  nuVapor,
}));
const SIZE = [
  { ...BASE, name: "16 in 64³", n: 64, radius: 16 },
  { ...BASE, name: "32 in 128³", n: 128, radius: 32 },
];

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
 * A droplet at rest in its vapor: populations at rest, with a smooth profile between Maxwell's
 * densities at `radius` from the box's centre.
 * @param {number} n @param {number} radius
 * @returns {Float32Array}
 */
function dropletAtRest(n, radius) {
  const cells = n ** 3;
  const f = new Float32Array(cells * Q);
  for (let c = 0; c < cells; c++) {
    const x = c % n, y = Math.floor(c / n) % n, z = Math.floor(c / (n * n));
    const d = Math.hypot(x + 0.5 - n / 2, y + 0.5 - n / 2, z + 0.5 - n / 2) - radius;
    const rho = 0.5 * (MAXWELL.rhoL + MAXWELL.rhoV) -
      0.5 * (MAXWELL.rhoL - MAXWELL.rhoV) * Math.tanh(2 * d / 5);
    const eq = cascadedEquilibrium(rho, 0, 0, 0);
    for (let i = 0; i < Q; i++) f[i * cells + c] = eq[i];
  }
  return f;
}

/** The last flow settled, and what it was: cases that differ only in their heat share it. */
let settledKey = "";
/** @type {Float32Array} */
let settled = new Float32Array(0);

/**
 * Settle the case's droplet at T0 without latent heat, then run it with latent heat from T0
 * everywhere, and measure how far its temperature has moved.
 * @param {GPUDevice} device @param {Case} c
 */
async function falseHeat(device, c) {
  const { n, radius, nu, nuVapor, heat } = c;
  const cells = n ** 3;
  const dims = { nx: n, ny: n, nz: n };
  const flow = {
    omega: omegaFor(nu),
    rates: RATES,
    phase: { fluid: FLUID, temperature: T0, sigma: SIGMA },
    vaporViscosity: nuVapor === undefined
      ? undefined
      : { nu: nuVapor, rhoVapor: MAXWELL.rhoV, rhoLiquid: MAXWELL.rhoL },
  };
  /** @param {boolean} on */
  const make = (on) =>
    createHeatedFluid(device, dims, "esoteric-pull", { flow, conduction: heat, latentHeat: on });
  const atT0 = new Float32Array(cells).fill(T0);
  // Without latent heat and at one temperature the conduction does nothing, so the settled
  // droplet depends on the flow alone.
  const key = JSON.stringify([n, radius, nu, nuVapor]);
  if (key !== settledKey) {
    const settler = await make(false);
    settler.upload(dropletAtRest(n, radius), atT0);
    advance(device, settler, SETTLE);
    settled = await settler.lattice.read();
    settledKey = key;
    settler.destroy();
  }

  const fluid = await make(true);
  fluid.upload(settled, atT0);
  const halfway = { coldest: 0, hottest: 0, mean: 0 };
  const end = {
    coldest: 0,
    hottest: 0,
    mean: 0,
    coldDensity: 0,
    hotDensity: 0,
    fastest: 0,
    settled: 0,
  };
  /** @type {Float32Array} */
  let t = new Float32Array(0);
  for (const sample of [halfway, end]) {
    advance(device, fluid, STEPS / 2);
    t = await fluid.heat.read();
    const field = await readFloats(device, /** @type {GPUBuffer} */ (fluid.lattice.flow));
    let coldAt = 0, hotAt = 0, fastest = 0, liquidCells = 0, heat = 0, mass = 0;
    sample.coldest = 0;
    sample.hottest = 0;
    for (let k = 0; k < cells; k++) {
      const d = (t[k] - T0) / Tc;
      // A temperature that is not a number must fail the run, and no comparison finds one.
      if (!Number.isFinite(d)) throw new Error(`${c.name}: the temperature was lost`);
      if (d < sample.coldest) [sample.coldest, coldAt] = [d, k];
      if (d > sample.hottest) [sample.hottest, hotAt] = [d, k];
      heat += field[4 * k + 3] * d;
      mass += field[4 * k + 3];
      fastest = Math.max(fastest, Math.hypot(field[4 * k], field[4 * k + 1], field[4 * k + 2]));
      if (field[4 * k + 3] > 0.5 * (MAXWELL.rhoL + MAXWELL.rhoV)) liquidCells++;
    }
    // The mean temperature off T0, weighted by mass: what the false heat adds up to.
    sample.mean = heat / mass;
    if (sample === end) {
      end.coldDensity = field[4 * coldAt + 3];
      end.hotDensity = field[4 * hotAt + 3];
      end.fastest = fastest;
      // The droplet's radius once settled, from the volume of its liquid.
      end.settled = Math.cbrt(3 * liquidCells / (4 * Math.PI));
    }
  }
  fluid.destroy();
  // The temperature outwards from the centre, along an axis and along a body diagonal.
  /** @type {Array<[number, number]>} */
  const axis = [];
  /** @type {Array<[number, number]>} */
  const diagonal = [];
  const m = n / 2;
  for (let k = 0; k < n / 2; k++) {
    axis.push([k + 0.5, (t[m + k + n * (m + n * m)] - T0) / Tc]);
    if (k * Math.sqrt(3) < n / 2) {
      diagonal.push([(k + 0.5) * Math.sqrt(3), (t[m + k + n * (m + k + n * (m + k))] - T0) / Tc]);
    }
  }
  const worst = Math.max(-end.coldest, end.hottest);
  return {
    ...c,
    ...end,
    worst,
    // How much the false heat still changed over the second half of the run.
    settling: Math.abs(worst - Math.max(-halfway.coldest, halfway.hottest)),
    // How fast the mean temperature moved over the second half, in shares of Tc a step.
    drift: (end.mean - halfway.mean) / (STEPS / 2),
    axis,
    diagonal,
  };
}

Deno.test("False heat: a droplet at rest keeps its droplet and a finite temperature with latent heat on, and how far its temperature strays is measured against conductivity, viscosity and size", async () => {
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error("no WebGPU adapter");
  // The 128³ droplet's populations are larger than WebGPU's default for one buffer binding.
  const device = await adapter.requestDevice({
    requiredLimits: {
      maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize,
      maxBufferSize: adapter.limits.maxBufferSize,
    },
  });
  /** @param {Case[]} cases */
  const measure = async (cases) => {
    const results = [];
    for (const c of cases) results.push(await falseHeat(device, c));
    return results;
  };
  const conductivity = await measure(CONDUCTIVITY);
  const base = conductivity[0];
  const viscosity = await measure(VISCOSITY);
  const vapor = await measure(VAPOR);
  const size = await measure(SIZE);
  device.destroy();

  const pct = (/** @type {number} */ v, digits = 2) => `${(100 * v).toFixed(digits)}%`;
  const row = (/** @type {Awaited<ReturnType<typeof falseHeat>>} */ r) => [
    `−${pct(-r.coldest)}`,
    r.coldDensity.toFixed(2),
    `+${pct(r.hottest)}`,
    r.hotDensity.toFixed(2),
    r.fastest.toExponential(2),
    r.settled.toFixed(1),
    pct(r.settling, 3),
    `${r.mean < 0 ? "−" : "+"}${pct(Math.abs(r.mean), 3)}`,
    `${r.drift < 0 ? "−" : "+"}${Math.abs(r.drift).toExponential(1)}`,
  ];
  const HEAD = [
    "Coldest cell",
    "its density",
    "Hottest cell",
    "its density",
    "Fastest current",
    "Droplet's radius",
    "Change over the last half",
    "Mean temperature",
    "its change a step",
  ];
  const all = [base, ...conductivity.slice(1), ...viscosity, ...vapor, ...size];
  const smallest = all.reduce((a, b) => (b.worst < a.worst ? b : a));
  const byNu = [...viscosity, base].sort((a, b) => a.nu - b.nu);
  const bySize = [...size, base].sort((a, b) => a.radius - b.radius);
  const times = (/** @type {number} */ v) => `${v.toFixed(v < 10 ? 1 : 0)} times`;
  const steps = (/** @type {number} */ k) => k.toLocaleString("en-US");

  const md = `# False heat round a droplet at rest

Step 7c1's measurement of the heat the model's spurious currents make. Round a droplet the
model's fluid is never quite still (the spurious currents of the
[static-droplet page](static-droplet.md)): the currents cross the droplet's surface, outwards in
some directions and inwards in others. With latent heat
([latent-heat page](latent-heat.md)), fluid that crosses outwards expands and takes heat, and
fluid that crosses inwards gives it. A droplet that should stay at one temperature therefore
cools in places and warms in others, until conduction carries the difference away as fast as
the currents make it. This is false heat: it comes from the currents, not from the physics.

What to judge its size against: the superheats that make a kettle boil. Li et al. 2015's does
not boil with its heater ${pct(NO_BOILING, 1)} of Tc above the boiling temperature or less,
boils at ${pct(BOILING, 1)}, and reaches its critical heat flux near ${pct(CRITICAL[0], 0)} to
${pct(CRITICAL[1], 0)} (their superheats of 0.01, 0.0137 and 0.021 to 0.025, in their lattice
units, where their Tc is ${TC_LI.toFixed(4)}: their fluid is this one with a = 3/49 in place of
2/49, and temperatures scale with a, so shares of Tc compare). False heat near those sizes at
every curved surface would start, feed or starve bubbles on its own.

Each run: a droplet in its vapor at 0.86 Tc, settled ${steps(SETTLE)} steps without latent
heat, then run ${steps(STEPS)} steps with it, from 0.86 Tc everywhere. Nothing should change.
The false heat is how far the coldest and the hottest cell have moved, as shares of Tc. The
kernels are the simulation's own, coupled as the simulation couples them. Written by
\`tests/validation/false_heat_test.js\` (\`scripts/test.sh validation\`); values in lattice
units.

## Summary

The pass mark is proposed (step 7c1), for the engineer reviewing the physics to approve: a
tenth of the smallest superheat at which Li et al. 2015 show their kettle boiling. The false
heat found is ${pct(base.worst / NO_BOILING, 0)} of their largest superheat without boiling and
${pct(base.worst / BOILING, 0)} of their smallest with.

${
    table(
      ["Test", "Found", "Pass mark (proposed)", "Result"],
      [[
        "False heat of the base droplet: viscosity 0.1, conductivity 0.028 × density",
        `${pct(base.worst)} of Tc`,
        `under ${pct(MARK)} of Tc`,
        base.worst < MARK ? "pass" : "**fail**",
      ]],
    )
  }

What it depends on, each change made alone from that droplet:

${
    table(
      ["Changed", "From", "To", "False heat, from → to"],
      [
        [
          "Conductivity, one value everywhere",
          conductivity[1].heat.lambda ?? "",
          conductivity[3].heat.lambda ?? "",
          `${pct(conductivity[1].worst)} → ${pct(conductivity[3].worst)}`,
        ],
        [
          "Viscosity, liquid and vapor alike",
          byNu[0].nu.toFixed(3),
          byNu[byNu.length - 1].nu.toFixed(3),
          `${pct(byNu[0].worst)} → ${pct(byNu[byNu.length - 1].worst)}`,
        ],
        [
          "The vapor's viscosity alone (the liquid's stays 0.1)",
          "0.100",
          vapor[vapor.length - 1].name,
          `${pct(base.worst)} → ${pct(vapor[vapor.length - 1].worst)}`,
        ],
        [
          "The droplet's radius",
          bySize[0].settled.toFixed(1),
          bySize[bySize.length - 1].settled.toFixed(1),
          `${pct(bySize[0].worst)} → ${pct(bySize[bySize.length - 1].worst)}`,
        ],
      ],
    )
  }

The smallest false heat of any run here is ${pct(smallest.worst)} of Tc, with
${smallest === base ? "the base droplet" : `a conductivity of ${smallest.name}`}.

## The base droplet

Li et al. 2015's liquid viscosity, 0.1, for liquid and vapor alike (their vapor's own is 0.5/3:
"A vapor viscosity of its own", below), specific heat ${CV}, and their conductivity:
proportional to the density, 0.028 times it (their Sec. 3.1: λ = ρc_vχ with c_vχ = 0.028), so
${(0.028 * MAXWELL.rhoL).toFixed(3)} in the liquid and ${(0.028 * MAXWELL.rhoV).toFixed(4)} in
the vapor. A droplet started ${BASE.radius} cells in radius in a ${BASE.n}³ box.

![Temperature outwards from the droplet's centre](false-heat-profile.svg)

${table(HEAD, [row(base)])}

The coldest and hottest cells sit inside the surface (their densities lie between the vapor's,
${MAXWELL.rhoV.toFixed(2)}, and the liquid's, ${MAXWELL.rhoL.toFixed(2)}), along the box's
diagonals, where the currents are strongest. The last column is how much the false heat still
changed over the run's second ${steps(STEPS / 2)} steps: it has reached its size.

The mean temperature, weighted by mass, has not come to rest: it is
${base.mean < 0 ? "−" : "+"}${pct(Math.abs(base.mean), 3)} of Tc from where it started and was
still ${base.drift < 0 ? "falling" : "rising"} by ${Math.abs(base.drift).toExponential(1)} of Tc a
step over the second half. The cooling and the warming do not cancel: the droplet and its vapor
${base.drift < 0 ? "lose" : "gain"} heat from nowhere, at a rate that would move them
${pct(Math.abs(base.drift) * 1e5, 1)} of Tc in 100,000 steps if it held (an extrapolation from
${steps(STEPS / 2)} steps).

## Conductivity

The same droplet and flow; only how heat is conducted changes. Step 7b2 measured the false heat
with 0.028 for liquid and vapor alike, which is not the papers' conductivity: theirs is 0.028
times the density, ${MAXWELL.rhoL.toFixed(1)} times more in the liquid.

![False heat against conductivity](false-heat-conductivity.svg)

${table(["Conductivity", ...HEAD], conductivity.map((r) => [r.name, ...row(r)]))}

More conduction carries the false heat away faster, but less than in proportion:
${
    times((conductivity[3].heat.lambda ?? 0) / (conductivity[1].heat.lambda ?? 1))
  } the conductivity leaves
1/${(conductivity[1].worst / conductivity[3].worst).toFixed(1)} of the false heat.

## Viscosity

One viscosity for liquid and vapor, with the papers' conductivity. The papers' liquid has 0.1.

![False heat against viscosity](false-heat-viscosity.svg)

${table(["Viscosity", ...HEAD], byNu.map((r) => [r.nu.toFixed(3), ...row(r)]))}

## A vapor viscosity of its own

Li et al. 2015 give their vapor a higher viscosity than their liquid, 0.5/3 against 0.1. Here
the viscosity follows the density in a straight line between the two (the simulation's
\`vaporViscosity\` option; the paper does not say what lies between). The liquid keeps 0.1.

${
    table(["The vapor's viscosity", ...HEAD], [
      ["0.100 (the liquid's)", ...row(base)],
      ...vapor.map((r) => [r.name, ...row(r)]),
    ])
  }

## The droplet's size

The base droplet's fluid again, in boxes four times the droplet's starting radius across.

![False heat against the droplet's radius](false-heat-size.svg)

${
    table(
      ["Started at radius", ...HEAD],
      bySize.map((r) => [`${r.radius} in ${r.n}³`, ...row(r)]),
    )
  }

## Not covered here

- Why the currents make this much heat, and what would weaken them: a force of higher isotropy,
  a wider surface, or a divergence taken another way are untried.
- A bubble, a surface on a wall, or a moving surface: every run here is one droplet at rest.
- Temperatures other than 0.86 Tc.
- What the false heat does to boiling: steps 7d and 8.
`;

  /** @type {import("./approved.js").Numbers} what the guard compares with the last approved run */
  const numbers = Object.fromEntries([
    ["false heat, the base droplet", base],
    ...conductivity.slice(1).map((r) => /** @type {const} */ ([`false heat, ${r.name}`, r])),
    ...viscosity.map((r) => /** @type {const} */ ([`false heat, viscosity ${r.name}`, r])),
    ...vapor.map((r) => /** @type {const} */ ([`false heat, vapor viscosity ${r.name}`, r])),
    ...size.map((r) => /** @type {const} */ ([`false heat, radius ${r.name}`, r])),
  ].map(([name, r]) => [name, { error: /** @type {typeof base} */ (r).worst, mark: MARK }]));

  /** @param {Array<typeof base>} runs @param {(r: typeof base) => number} x */
  const coldAndHot = (runs, x) => [
    {
      name: "hottest cell",
      style: /** @type {const} */ ("dots"),
      points: runs.map((r) => /** @type {[number, number]} */ ([x(r), r.hottest])),
    },
    {
      name: "coldest cell",
      style: /** @type {const} */ ("dots"),
      points: runs.map((r) => /** @type {[number, number]} */ ([x(r), r.coldest])),
    },
  ];
  const moved = await writeReport("false-heat", md, {
    "false-heat-profile": {
      title: `The base droplet after ${steps(STEPS)} steps: temperature off 0.86 Tc`,
      xLabel: "distance from the droplet's centre (cells)",
      yLabel: "(T − 0.86 Tc) / Tc",
      series: [
        { name: "along an axis", style: "line", points: base.axis },
        { name: "along a diagonal", style: "dots", points: base.diagonal },
      ],
    },
    "false-heat-conductivity": {
      title: "False heat against a conductivity that is one value everywhere",
      xLabel: "conductivity",
      yLabel: "(T − 0.86 Tc) / Tc",
      logX: true,
      series: coldAndHot(conductivity.slice(1), (r) => r.heat.lambda ?? 0),
    },
    "false-heat-viscosity": {
      title: "False heat against viscosity, liquid and vapor alike",
      xLabel: "viscosity",
      yLabel: "(T − 0.86 Tc) / Tc",
      series: coldAndHot(byNu, (r) => r.nu),
    },
    "false-heat-size": {
      title: "False heat against the droplet's radius",
      xLabel: "radius (cells)",
      yLabel: "(T − 0.86 Tc) / Tc",
      series: coldAndHot(bySize, (r) => r.settled),
    },
  }, numbers);

  for (const r of all) {
    // Droplets of this share of their box keep their size (docs/features/liquid-vapor-force.md,
    // "Known limits"); they settle about 6% smaller than started, and one
    // that has lost much more is no longer the droplet measured.
    if (!(r.settled > 0.85 * r.radius)) {
      throw new Error(
        `${r.name}: the droplet's radius is ${r.settled.toFixed(1)}, started at ${r.radius}`,
      );
    }
  }
  if (!(base.worst < MARK)) {
    throw new Error(
      `false heat of the base droplet is ${pct(base.worst)} of Tc; expected under ${pct(MARK)}`,
    );
  }
  failIfMoved(moved);
});
