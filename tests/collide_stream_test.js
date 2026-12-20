// The D3Q19 collide-and-stream kernels (src/sim/collide_stream.js) against their CPU copy
// (src/reference/collide_stream.js), and the conservation laws a streaming mistake would break.

import { omegaFor } from "../src/physics/cascaded.js";
import { C, equilibrium, Q } from "../src/physics/d3q19.js";
import { criticalPoint, PAPERS_FLUID } from "../src/physics/peng_robinson.js";
import { SIGMA } from "../src/physics/pseudopotential.js";
import { collideAndStream, flowOf } from "../src/reference/collide_stream.js";
import { finiteDifferenceStep } from "../src/reference/temperature.js";
import { createCollideStream, SCHEMES } from "../src/sim/collide_stream.js";
import { createHeatedFluid } from "../src/sim/heated_fluid.js";
import { readFloats } from "../src/sim/readback.js";
import { HELD, INSULATING, OPEN } from "../src/sim/temperature.js";

/** @returns {Promise<GPUDevice>} with 16-bit storage when the GPU has it */
async function openDevice() {
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error("no WebGPU adapter");
  const f16 = adapter.features.has("shader-f16");
  return await adapter.requestDevice({ requiredFeatures: f16 ? ["shader-f16"] : [] });
}

/**
 * A lumpy, moving, off-equilibrium start: equilibrium for a smooth density and velocity field,
 * plus a deterministic ripple on every population so the collision has work to do. Every
 * direction differs from its neighbours, so a population sent the wrong way shows.
 * @param {{ nx: number, ny: number, nz: number }} dims
 * @returns {Float32Array}
 */
function lumpyStart({ nx, ny, nz }) {
  const cells = nx * ny * nz;
  const f = new Float32Array(cells * Q);
  for (let z = 0; z < nz; z++) {
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        const n = x + nx * (y + ny * z);
        const rho = 1 + 0.1 * Math.sin(2 * Math.PI * x / nx) * Math.cos(2 * Math.PI * z / nz);
        const ux = 0.05 * Math.sin(2 * Math.PI * y / ny);
        const uy = 0.03 * Math.cos(2 * Math.PI * x / nx);
        const uz = -0.04 * Math.sin(2 * Math.PI * (x + y) / nx);
        for (let i = 0; i < Q; i++) {
          const ripple = 1 + 0.02 * Math.sin(1.7 * i + 0.9 * n);
          f[i * cells + n] = equilibrium(i, rho, ux, uy, uz) * ripple;
        }
      }
    }
  }
  return f;
}

/**
 * Throw if any population differs by more than `tolerance` relative to the largest population.
 * @param {Float32Array} gpu @param {Float32Array} cpu @param {number} tolerance @param {string} what
 */
function expectClose(gpu, cpu, tolerance, what) {
  let scale = 0;
  for (const v of cpu) scale = Math.max(scale, Math.abs(v));
  let worst = 0, at = -1;
  for (let k = 0; k < cpu.length; k++) {
    const d = Math.abs(gpu[k] - cpu[k]) / scale;
    if (d > worst) [worst, at] = [d, k];
  }
  if (!(worst <= tolerance)) {
    throw new Error(
      `${what}: worst relative difference ${worst.toExponential(2)} at value ${at} ` +
        `(GPU ${gpu[at]}, CPU ${cpu[at]}); expected at most ${tolerance}`,
    );
  }
}

/** @param {Float32Array} f @param {number} cells @returns {number[]} mass and momentum, in float64 */
function totals(f, cells) {
  const t = [0, 0, 0, 0];
  for (let i = 0; i < Q; i++) {
    for (let n = 0; n < cells; n++) {
      const v = f[i * cells + n];
      t[0] += v;
      t[1] += v * C[i][0];
      t[2] += v * C[i][1];
      t[3] += v * C[i][2];
    }
  }
  return t;
}

/** @param {GPUDevice} device @param {import("../src/sim/collide_stream.js").CollideStream} lattice @param {number} count */
async function run(device, lattice, count) {
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginComputePass();
  lattice.encode(pass, count);
  pass.end();
  device.queue.submit([encoder.finish()]);
  return await lattice.read();
}

// An uneven grid, so a mix-up between x, y and z shows; small enough for the CPU copy.
const DIMS = { nx: 7, ny: 5, nz: 4 };
const OMEGA = 1.3;
// The papers' fluid at the temperature the kettle boils at, with a sigma that makes the
// consistency term matter. Near density 1 the fluid is between its vapor and liquid densities, so
// the force is strong on the lumpy start.
const PHASE = {
  fluid: PAPERS_FLUID,
  temperature: 0.86 * criticalPoint(PAPERS_FLUID).Tc,
  sigma: SIGMA,
};
// docs/plan.md, Part 1: the GPU may fuse operations and its maths differs from the CPU's, so the
// match is to about 1e-5 relative per step. After ten steps the differences are still near 1e-7.
const TOLERANCE = 1e-5;
// 16-bit storage rounds every stored value to 11 significant bits (about 5e-4 relative); after
// ten steps it stays well under 3e-3, while a population sent the wrong way is off by about 1e-2.
const TOLERANCE_F16 = 3e-3;

/**
 * How near a face's measured angle may come to an end of its hysteresis window, as a share of its
 * cot θ, before the test's setup is to blame. The GPU's float32 densities drift from the CPU
 * copy's by about 10⁻⁶ over ten steps; a measured angle, a ratio of small differences, moves by up
 * to about 10⁻⁴ of itself, enough to judge a face the other way and part the two runs rightly.
 */
const WINDOW_EDGE_MARGIN = 1e-3;

// Rates other than 1 for the cascaded collision's bulk, third and fourth moments, so a rate read
// from the wrong place or applied to the wrong moment shows.
const RATES = { bulk: 1.2, third: 1.1, fourth: 0.9 };

/**
 * An external force that differs in every cell and component, [fx, fy, fz, unused] per cell.
 * @param {number} cells @returns {Float32Array}
 */
function externalForce(cells) {
  const e = new Float32Array(4 * cells);
  for (let n = 0; n < cells; n++) {
    for (let k = 0; k < 3; k++) e[4 * n + k] = 1e-3 * Math.sin(0.7 * n + 2.1 * k);
  }
  return e;
}

/**
 * Walls with every kind of edge on the small grid: a floor (z = 0), a side wall (x = 0), and a
 * post two cells tall standing on the floor, which makes outside and inside corners. The grid
 * still wraps round at the other faces.
 * @param {{ nx: number, ny: number, nz: number }} dims @returns {Uint8Array}
 */
function wallsWithCorners({ nx, ny, nz }) {
  const solid = new Uint8Array(nx * ny * nz);
  for (let z = 0; z < nz; z++) {
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        const post = x === 4 && y === 2 && z <= 2;
        if (z === 0 || x === 0 || post) solid[x + nx * (y + ny * z)] = 1;
      }
    }
  }
  return solid;
}

/**
 * A contact angle a cell for wallsWithCorners: 30° on the floor, 135° on the side wall, 60° on
 * the post's lower cell and 90° on its top, so a wall that reads another cell's angle, or a sign
 * slip in cot θ, shows; at 30° the lines reach more than a cell along the wall. The 90° cell
 * takes the wall pass's shortcut (it copies its neighbour's psi), checked against the CPU copy's
 * full calculation.
 * @param {{ nx: number, ny: number, nz: number }} dims @returns {Float32Array}
 */
function wallAngles({ nx, ny, nz }) {
  const angle = new Float32Array(nx * ny * nz).fill(90);
  for (let z = 0; z < nz; z++) {
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        const n = x + nx * (y + ny * z);
        if (x === 4 && y === 2 && z === 2) angle[n] = 90;
        else if (x === 4 && y === 2 && z === 1) angle[n] = 60;
        else if (x === 0) angle[n] = 135;
        else if (z === 0) angle[n] = 30;
      }
    }
  }
  return angle;
}

// Strong enough that a sign or a missing rho_mean shows after ten steps.
const GRAVITY = 1e-3;
/** Gravity tilted, as a vector: pushes along x and y as well as down. */
const TILTED = [4e-4, -3e-4, -1e-3];
/**
 * A vapor nearly three times as viscous as OMEGA's liquid, between two densities inside the
 * lumpy start's range (0.9 to 1.1), so cells fall on the line between them and beyond either end.
 */
const VAPOR_VISCOSITY = { nu: 0.25, rhoVapor: 0.95, rhoLiquid: 1.05 };
/** A density for buoyancy to be measured from, away from the test fluid's mean. */
const BUOYANCY_REFERENCE = 0.5;

/**
 * Hysteresis windows round wallAngles' angles, 28° either way (at most 170° at the top end): the
 * lumpy start meets the walls at many angles, so some faces fall inside a window and some outside
 * either end (11 to 14 cells hold at once). At 25° one face measured 0.006% inside an end at step
 * 10, and the RTX 4090 judged it outside (docs/testing.md): 28° keeps every face at least 0.1%
 * from an end, which WINDOW_EDGE_MARGIN checks.
 * @param {{ nx: number, ny: number, nz: number }} dims
 */
function wallWindows(dims) {
  const angle = wallAngles(dims);
  return {
    receding: angle.map((a) => a - 28),
    advancing: angle.map((a) => Math.min(a + 28, 170)),
  };
}

/**
 * @param {Float32Array} f @param {Uint8Array} solid @param {number} cells
 * @returns {number} the mean density of the fluid cells
 */
function fluidMeanDensity(f, solid, cells) {
  let mass = 0, count = 0;
  for (let n = 0; n < cells; n++) {
    if (solid[n]) continue;
    count++;
    for (let i = 0; i < Q; i++) mass += f[i * cells + n];
  }
  return mass / count;
}

/**
 * @type {Array<{ collision: "bgk" | "cascaded", forced?: boolean, external?: boolean,
 *   precision?: "f32" | "f16", walls?: boolean, angles?: boolean, windows?: boolean,
 *   gravity?: boolean, tilted?: boolean, vapor?: boolean, name: string }>}
 */
const VARIANTS = [
  { collision: "bgk", name: ", BGK," },
  { collision: "bgk", forced: true, name: ", BGK, with the force" },
  {
    collision: "bgk",
    forced: true,
    precision: "f16",
    name: ", BGK, with the force in 16-bit storage",
  },
  { collision: "cascaded", name: ", cascaded," },
  { collision: "cascaded", forced: true, external: true, name: ", cascaded, with both forces" },
  { collision: "bgk", walls: true, name: ", BGK, with walls" },
  {
    collision: "cascaded",
    forced: true,
    gravity: true,
    walls: true,
    angles: true,
    name: ", cascaded, with the force, gravity and walls at four contact angles, 90° among them",
  },
  {
    collision: "cascaded",
    forced: true,
    tilted: true,
    walls: true,
    windows: true,
    name: ", cascaded, with the force, tilted gravity and walls with hysteresis windows",
  },
  // A fault here: the viscosity read at the wrong end, not held beyond the two densities, or
  // left at the liquid's. One variant for each collision, since each asks for the rate itself.
  { collision: "bgk", vapor: true, name: ", BGK, with a vapor viscosity of its own" },
  {
    collision: "cascaded",
    forced: true,
    vapor: true,
    name: ", cascaded, with the force and a vapor viscosity of its own",
  },
];

for (const scheme of SCHEMES) {
  for (
    const {
      collision,
      forced,
      external,
      precision,
      walls,
      angles,
      windows,
      gravity,
      tilted,
      vapor,
      name,
    } of VARIANTS
  ) {
    Deno.test(`the ${scheme} kernel${name} matches the CPU copy after an odd and an even number of steps`, async () => {
      const device = await openDevice();
      if (precision === "f16" && !device.features.has("shader-f16")) {
        device.destroy();
        throw new Error("this GPU has no shader-f16, which the 16-bit benchmark rows need");
      }
      const tolerance = precision === "f16" ? TOLERANCE_F16 : TOLERANCE;
      const cells = DIMS.nx * DIMS.ny * DIMS.nz;
      const start = lumpyStart(DIMS);
      const solid = walls ? wallsWithCorners(DIMS) : undefined;
      // Solid cells hold nothing: the GPU reads them back as zeros.
      if (solid) {
        for (let i = 0; i < Q; i++) {
          for (let n = 0; n < cells; n++) {
            if (solid[n]) start[i * cells + n] = 0;
          }
        }
      }
      // The external force at half strength, so the scale is checked too.
      const field = external ? externalForce(cells) : undefined;
      const options = {
        omega: OMEGA,
        collision,
        rates: RATES,
        phase: forced ? PHASE : undefined,
        external: field?.map((v) => v / 2),
        gravity: gravity ? GRAVITY : tilted ? TILTED : undefined,
        // The tilted case measures buoyancy from a density of its own, not the fluid's mean, so
        // the option is checked too (and that upload() doesn't put the mean back).
        rhoMean: tilted
          ? BUOYANCY_REFERENCE
          : fluidMeanDensity(start, solid ?? new Uint8Array(cells), cells),
        solid,
        contactAngle: angles ? wallAngles(DIMS) : windows ? wallWindows(DIMS) : undefined,
        // The solid cells' psi, kept from step to step inside a window, as the GPU keeps it.
        held: windows ? new Float64Array(cells).fill(-1) : undefined,
        windowEdge: windows ? { closest: Infinity } : undefined,
        vaporViscosity: vapor ? VAPOR_VISCOSITY : undefined,
      };
      // Tilted gravity is set after creation, so setGravity is checked too.
      const lattice = await createCollideStream(device, DIMS, scheme, {
        ...options,
        gravity: tilted ? 0 : options.gravity,
        buoyancyReference: tilted ? BUOYANCY_REFERENCE : undefined,
        external: field,
        precision,
      });
      lattice.upload(start); // sets the scale back to 1
      if (field) lattice.setExternalScale(0.5);
      if (tilted) lattice.setGravity(TILTED);
      if (Math.abs(lattice.rhoMean - options.rhoMean) > 1e-6) {
        throw new Error(`buoyancy from ${lattice.rhoMean}, expected ${options.rhoMean}`);
      }
      // A fault of the setup, not the kernel, so it is checked before the runs are compared.
      const clearOfEdges = () => {
        const closest = options.windowEdge?.closest ?? Infinity;
        if (!(closest >= WINDOW_EDGE_MARGIN)) {
          throw new Error(
            `${scheme}${name}: a face's angle came within ${closest.toExponential(2)} of its ` +
              `window's end, where rounding decides it: choose other windows (wallWindows)`,
          );
        }
      };
      let cpu = start;
      for (let k = 0; k < 9; k++) cpu = collideAndStream(cpu, DIMS, options);
      clearOfEdges();
      expectClose(await run(device, lattice, 9), cpu, tolerance, `${scheme}${name} 9 steps`);
      // The flow field holds the velocity and density of the last step's collision.
      const lastFlow = flowOf(cpu, DIMS, options);
      cpu = collideAndStream(cpu, DIMS, options);
      clearOfEdges();
      expectClose(await run(device, lattice, 1), cpu, tolerance, `${scheme}${name} 10 steps`);
      if (forced || external || gravity || tilted) {
        if (!lattice.flow) throw new Error(`${scheme}${name}: no flow field with the force on`);
        const flow = await readFloats(device, lattice.flow);
        expectClose(flow, lastFlow, tolerance, `${scheme}${name}, flow field`);
      }
      lattice.destroy();
      device.destroy();
    });
  }
}

for (const scheme of SCHEMES) {
  // What a fault here would look like: the density pass reading the temperature of the wrong
  // step or cell, the reference not added back, a wall's psi taken at the grid's temperature, or
  // a held wall density lost. Every cell's temperature differs and changes each step, by
  // conduction, by the flow and by the latent heat of the lattice's own fluid, and the walls
  // have hysteresis windows. Some fluid cells are an open edge, beside walls and, in a second run,
  // without any: a fault there is the edge taken for a wall by its neighbours, its density missed
  // by the force, or its temperature not kept.
  Deno.test(`a heated fluid on the ${scheme} kernel, its pressure following each cell's temperature, matches the CPU copies of the flow and the temperature`, async () => {
    const device = await openDevice();
    for (const walls of [true, false]) await compareHeated(device, scheme, walls);
    device.destroy();
  });
}

/**
 * Step a heated fluid with an open edge, and walls if asked, beside its CPU copies.
 * @param {GPUDevice} device @param {import("../src/sim/collide_stream.js").Scheme} scheme
 * @param {boolean} walls
 */
async function compareHeated(device, scheme, walls) {
  const cells = DIMS.nx * DIMS.ny * DIMS.nz;
  const start = lumpyStart(DIMS);
  // One map for the flow and the heat: held and insulating walls alternate.
  const solid = wallsWithCorners(DIMS).map((s, n) => {
    if (s && walls) return n % 2 ? HELD : INSULATING;
    return n % 11 === 3 ? OPEN : 0;
  });
  const isWall = solid.map((kind) => (kind === HELD || kind === INSULATING ? 1 : 0));
  const openEdge = { cells: solid.map((kind) => (kind === OPEN ? 1 : 0)), rho: 0.9 };
  for (let i = 0; i < Q; i++) {
    for (let n = 0; n < cells; n++) if (isWall[n]) start[i * cells + n] = 0;
  }
  const conduction = { cv: 3, lambda: 0.05, lambdaPerRho: 0.04 };
  // Temperatures 7% either side of the reference: the vapor pressure changes by half over it.
  const reference = PHASE.temperature;
  const startT = new Float32Array(cells).map((_, n) =>
    reference * (1 + 0.07 * Math.sin(1.3 * n) * Math.cos(0.4 * n))
  );
  const flowOptions = {
    omega: OMEGA,
    rates: RATES,
    phase: PHASE,
    gravity: GRAVITY,
    contactAngle: walls ? wallWindows(DIMS) : undefined,
  };
  const options = {
    ...flowOptions,
    rhoMean: fluidMeanDensity(start, isWall, cells),
    solid: walls ? isWall : undefined,
    openEdge,
    held: new Float64Array(cells).fill(-1),
  };
  const fluid = await createHeatedFluid(device, DIMS, scheme, {
    flow: flowOptions,
    conduction,
    solid,
    openEdgeDensity: openEdge.rho,
  });
  fluid.upload(start, startT);
  // The CPU copies in the same turn: the flow's step with the temperature as it stands, then
  // the temperature's with the flow field that step wrote. The temperature is held less the
  // reference, as the GPU holds it.
  let f = start;
  /** @type {Float32Array} */
  let stored = startT.map((t) => t - reference);
  for (const count of [5, 1]) {
    for (let k = 0; k < count; k++) {
      const thermal = { ...options, temperature: Array.from(stored, (t) => t + reference) };
      const flow = flowOf(f, DIMS, thermal);
      f = collideAndStream(f, DIMS, thermal);
      stored = finiteDifferenceStep(stored, flow, DIMS, conduction, solid, {
        fluid: PHASE.fluid,
        reference,
      });
    }
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    fluid.encode(pass, count);
    pass.end();
    device.queue.submit([encoder.finish()]);
    const what = `${scheme}, heated, ${walls ? "walls" : "no walls"}, ${fluid.steps} steps`;
    expectClose(await fluid.lattice.read(), f, TOLERANCE, `${what}, populations`);
    expectClose(
      await fluid.heat.read(),
      stored.map((t) => t + reference),
      TOLERANCE,
      `${what}, temperature`,
    );
  }
  // The lattice reads whichever buffer its own step count says the temperature is in: a
  // temperature started again on its own would have it read the step before, so that is refused.
  fluid.heat.upload(startT);
  let refused = false;
  try {
    fluid.encode(device.createCommandEncoder().beginComputePass(), 1);
  } catch {
    refused = true;
  }
  if (!refused) throw new Error(`${scheme}: stepped with the temperature started again alone`);
  fluid.destroy();
}

Deno.test("liquid at rest with small noise in its density stays at rest with latent heat on", async () => {
  // The latent heat and the pressure drive each other: squeezed fluid warms, and warmer fluid
  // pushes back harder. With div u taken over the six neighbours along the axes, where the
  // force uses eighteen, the two disagreed about the sign of short diagonal ripples and this
  // liquid was lost within 200 steps (temperatures past 7 Tc); a wave along one axis never
  // showed it. Liquid is where the temperature's share of the stiffness is largest.
  const device = await openDevice();
  const dims = { nx: 24, ny: 24, nz: 24 }, cells = 24 ** 3;
  const { Tc } = criticalPoint(PAPERS_FLUID);
  const f = new Float32Array(cells * Q);
  for (let n = 0; n < cells; n++) {
    // Noise of 0.1%, different in every cell and the same in every run.
    const rho = 6.5 * (1 + 1e-3 * Math.sin(12.9898 * n) * Math.cos(78.233 * n));
    for (let i = 0; i < Q; i++) f[i * cells + n] = equilibrium(i, rho, 0, 0, 0);
  }
  const fluid = await createHeatedFluid(device, dims, "esoteric-pull", {
    // The papers' settings, as the validation suites run them.
    flow: {
      omega: omegaFor(0.1),
      rates: { bulk: 0.8, third: 1.2, fourth: 1.2 },
      phase: { fluid: PAPERS_FLUID, temperature: 0.86 * Tc, sigma: SIGMA },
    },
    conduction: { cv: 6, lambda: 0.028 },
  });
  fluid.upload(f, new Float32Array(cells).fill(0.86 * Tc));
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginComputePass();
  fluid.encode(pass, 400);
  pass.end();
  device.queue.submit([encoder.finish()]);
  const t = await fluid.heat.read();
  let worst = 0;
  for (const v of t) worst = Math.max(worst, Math.abs(v / Tc - 0.86));
  // Squeezing by 0.1% warms this liquid by about 2e-4 Tc; lost, it is NaN or several Tc.
  if (!(worst < 1e-3)) {
    throw new Error(`the liquid's temperature moved by ${worst} Tc in 400 steps; expected < 0.001`);
  }
  fluid.destroy();
  device.destroy();
});

Deno.test("both kernels conserve mass and momentum over many steps on a larger grid, with either collision, with and without the force", async () => {
  // Both collisions conserve both exactly on a periodic grid, and the pseudopotential force sums
  // to zero over it; float32 rounding drifts them only slightly. A population lost, doubled or
  // overwritten by a race in the in-place scheme changes them far more.
  const dims = { nx: 24, ny: 20, nz: 16 };
  const cells = dims.nx * dims.ny * dims.nz;
  const device = await openDevice();
  const start = lumpyStart(dims);
  const before = totals(start, cells);
  for (const scheme of SCHEMES) {
    for (const collision of /** @type {const} */ (["bgk", "cascaded"])) {
      for (const phase of [undefined, PHASE]) {
        const options = { omega: OMEGA, collision, rates: RATES, phase };
        const lattice = await createCollideStream(device, dims, scheme, options);
        lattice.upload(start);
        const after = totals(await run(device, lattice, 501), cells);
        // Relative to the total mass: the momentum totals are small, a ratio of them is noise.
        const drift = Math.max(...after.map((v, k) => Math.abs(v - before[k]))) / before[0];
        if (!(drift < 1e-5)) {
          throw new Error(
            `${scheme}, ${collision}, force ${
              phase ? "on" : "off"
            }: mass or momentum drifted by ${drift} of the mass ` +
              "in 501 steps",
          );
        }
        lattice.destroy();
      }
    }
  }
  device.destroy();
});

Deno.test("both kernels conserve mass in a closed box with walls, gravity and the force", async () => {
  // Bounce-back hands every population that meets a wall back to the fluid, so mass in a closed
  // box is kept exactly but for float32 rounding; momentum isn't, as the walls push back. A
  // population lost at a wall, or doubled where two walls meet, changes the mass far more.
  const dims = { nx: 18, ny: 14, nz: 16 };
  const cells = dims.nx * dims.ny * dims.nz;
  const solid = new Uint8Array(cells);
  for (let z = 0; z < dims.nz; z++) {
    for (let y = 0; y < dims.ny; y++) {
      for (let x = 0; x < dims.nx; x++) {
        const edge = x === 0 || y === 0 || z === 0 || x === dims.nx - 1 || y === dims.ny - 1 ||
          z === dims.nz - 1;
        if (edge) solid[x + dims.nx * (y + dims.ny * z)] = 1;
      }
    }
  }
  const start = lumpyStart(dims);
  for (let i = 0; i < Q; i++) {
    for (let n = 0; n < cells; n++) if (solid[n]) start[i * cells + n] = 0;
  }
  const before = totals(start, cells)[0];
  const device = await openDevice();
  for (const scheme of SCHEMES) {
    const options = { omega: OMEGA, rates: RATES, phase: PHASE, gravity: GRAVITY, solid };
    const lattice = await createCollideStream(device, dims, scheme, options);
    lattice.upload(start);
    const after = totals(await run(device, lattice, 501), cells)[0];
    const drift = Math.abs(after - before) / before;
    if (!(drift < 1e-5)) {
      throw new Error(`${scheme}: mass drifted by ${drift} of itself in 501 steps in a closed box`);
    }
    lattice.destroy();
  }
  device.destroy();
});
