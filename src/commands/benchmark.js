// Measuring how fast the simulation's kernels run: the benchmark page and the headless benchmark
// both call these.

import { Q } from "../physics/d3q19.js";
import { Q7 } from "../physics/d3q7.js";
import { criticalPoint, PAPERS_FLUID } from "../physics/peng_robinson.js";
import { SIGMA } from "../physics/pseudopotential.js";
import { createCollideStream } from "../sim/collide_stream.js";
import { readBytes } from "../sim/readback.js";
import { createTemperature } from "../sim/temperature.js";

/**
 * Something the benchmark can step: a collide-and-stream lattice or a temperature field.
 * @typedef {object} Steppable
 * @property {number} cells
 * @property {number} bytes GPU memory it takes
 * @property {() => void} fillRest
 * @property {(pass: GPUComputePassEncoder, count: number) => void} encode
 * @property {() => void} destroy
 */

/**
 * A kernel the benchmark times.
 * @typedef {object} Kernel
 * @property {string} name what the page and the table call it
 * @property {"flow" | "temperature"} part which half of a full step it is
 * @property {number} largestBufferPerCell bytes per cell of its largest buffer, to check the
 *   GPU's buffer limit before creating it
 * @property {boolean} [f16] needs 16-bit storage ("shader-f16")
 * @property {(device: GPUDevice, dims: { nx: number, ny: number, nz: number }) =>
 *   Promise<Steppable>} create
 */

/** Any stable relaxation rate will do: speed doesn't depend on it. */
const OMEGA = 1.0;
/**
 * The fluid for the force rows. Fluid at rest feels no force, but pays for it. Above the critical
 * temperature, so the rest state at density 1 is stable: below it, density 1 lies between vapor
 * and liquid, and rounding noise would grow into phase separation during the timing.
 */
const PHASE = {
  fluid: PAPERS_FLUID,
  temperature: 1.1 * criticalPoint(PAPERS_FLUID).Tc,
  sigma: SIGMA,
};
/** Thermal diffusivity for the temperature rows; speed doesn't depend on it. */
const KAPPA = 0.1;

/**
 * The collide-and-stream rows of one streaming scheme: BGK as in step 1 (plain, with the
 * pseudopotential force pass, and with the force in 16-bit storage), then the cascaded collision
 * with the force, the simulation's own kernel.
 * @param {import("../sim/collide_stream.js").Scheme} scheme
 * @returns {Kernel[]}
 */
function flowKernels(scheme) {
  return [
    {
      name: `${scheme}, BGK`,
      part: "flow",
      largestBufferPerCell: Q * 4,
      create: (device, dims) =>
        createCollideStream(device, dims, scheme, { omega: OMEGA, collision: "bgk" }),
    },
    {
      name: `${scheme} + force, BGK`,
      part: "flow",
      largestBufferPerCell: Q * 4,
      create: (device, dims) =>
        createCollideStream(device, dims, scheme, { omega: OMEGA, phase: PHASE, collision: "bgk" }),
    },
    {
      name: `${scheme} + force, BGK, 16-bit`,
      part: "flow",
      largestBufferPerCell: Q * 2,
      f16: true,
      create: (device, dims) =>
        createCollideStream(device, dims, scheme, {
          omega: OMEGA,
          phase: PHASE,
          collision: "bgk",
          precision: "f16",
        }),
    },
    {
      name: `${scheme} + force, cascaded`,
      part: "flow",
      largestBufferPerCell: Q * 4,
      create: (device, dims) =>
        createCollideStream(device, dims, scheme, {
          omega: OMEGA,
          phase: PHASE,
          collision: "cascaded",
        }),
    },
    {
      // The kernel as a closed column will run it: what reading the wall masks, the wall pass
      // and gravity cost. Fluid at rest at density 1 feels no gravity, but pays for it.
      name: `${scheme} + force, cascaded, walls and gravity`,
      part: "flow",
      largestBufferPerCell: Q * 4,
      create: (device, dims) =>
        createCollideStream(device, dims, scheme, {
          omega: OMEGA,
          phase: PHASE,
          collision: "cascaded",
          gravity: GRAVITY,
          solid: closedBox(dims),
        }),
    },
  ];
}

/** Gravity for the walls rows, in the range the kettle will use (state.md). */
const GRAVITY = 3e-5;

/**
 * A closed box: every cell on the grid's faces solid.
 * @param {{ nx: number, ny: number, nz: number }} dims @returns {Uint8Array}
 */
function closedBox({ nx, ny, nz }) {
  const solid = new Uint8Array(nx * ny * nz);
  for (let z = 0; z < nz; z++) {
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        const face = x === 0 || y === 0 || z === 0 || x === nx - 1 || y === ny - 1 ||
          z === nz - 1;
        if (face) solid[x + nx * (y + ny * z)] = 1;
      }
    }
  }
  return solid;
}

/** Every kernel the benchmark offers, in the page's order. @type {ReadonlyArray<Kernel>} */
export const KERNELS = [
  ...flowKernels("two-buffer"),
  ...flowKernels("esoteric-pull"),
  {
    name: "temperature, D3Q7",
    part: "temperature",
    largestBufferPerCell: Q7 * 4,
    create: (device, dims) => createTemperature(device, dims, "d3q7", { kappa: KAPPA }),
  },
  {
    name: "temperature, finite difference",
    part: "temperature",
    // Its own flow field at rest, vec4f per cell.
    largestBufferPerCell: 16,
    create: (device, dims) =>
      createTemperature(device, dims, "finite-difference", { kappa: KAPPA }),
  },
];

/**
 * The kernel of that name.
 * @param {string} name
 * @returns {Kernel}
 */
export function kernelNamed(name) {
  const kernel = KERNELS.find((k) => k.name === name);
  if (!kernel) throw new Error(`no kernel named "${name}"`);
  return kernel;
}

/** Cube edge lengths the benchmark offers: small grids show the cost of each dispatch, large ones
 * the memory bandwidth. */
export const SIZES = [16, 32, 64, 128, 192, 256];

/** Fewest steps per compute pass and submission. Each pass is timed on its own, so the GPU's
 * work is measured without the gaps between submissions. */
const CHUNK = 500;
/** Cell updates per pass at least, so a pass lasts well over Chrome's 100 µs timestamp rounding
 * (about 20 ms at 3,000 MLUPS). On small grids this makes passes longer than CHUNK steps. */
const PASS_UPDATES = 6e7;
/** Steps before timing starts, so pipeline creation and first-touch costs aren't counted. */
const WARMUP = 20;
/** Aim for about this many cell updates per run: around a second on the M4 Max. */
const TARGET_UPDATES = 2e9;
const MIN_STEPS = 100;
const MAX_STEPS = 20000;
/**
 * How many steps to time on a grid: enough for about a second of work, within limits.
 * @param {number} cells
 * @returns {number}
 */
export function stepsFor(cells) {
  const steps = Math.round(TARGET_UPDATES / cells / CHUNK) * CHUNK;
  return Math.min(MAX_STEPS, Math.max(MIN_STEPS, steps));
}

/**
 * @typedef {object} BenchmarkRow
 * @property {string} kernel the kernel's name
 * @property {number} size cube edge, in cells
 * @property {number} cells
 * @property {number} megabytes GPU memory the kernel's fields take
 * @property {number} steps steps timed
 * @property {number | null} gpuSeconds time the GPU spent, from its timestamps; null without them
 * @property {number} wallSeconds time from the first submission to the GPU finishing
 * @property {number} stepsPerSecond from GPU time when there is one, else from wall time
 * @property {number} mlups million cell updates a second, on the same time
 */

/**
 * Time one kernel on one cube of fluid at rest.
 * @param {import("./gpu.js").Gpu} gpu from openGpu()
 * @param {{ kernel: string, size: number, steps?: number }} options
 * @returns {Promise<BenchmarkRow>}
 */
export async function runBenchmark({ device, timestamps, f16 }, { kernel, size, steps }) {
  const k = kernelNamed(kernel);
  if (k.f16 && !f16) throw new Error(`${kernel}: this GPU can't store 16-bit floats.`);
  const cells = size ** 3;
  // WebGPU reports an oversized buffer as a validation error, not an exception: the run would go
  // on and time nothing. Check the limits first, and catch anything else in error scopes.
  const perBuffer = cells * k.largestBufferPerCell;
  const limit = Math.min(device.limits.maxBufferSize, device.limits.maxStorageBufferBindingSize);
  if (perBuffer > limit) {
    throw new Error(
      `${size}³ needs ${(perBuffer / 1e6).toFixed(0)} MB in one buffer; this GPU allows ` +
        `${(limit / 1e6).toFixed(0)} MB.`,
    );
  }
  device.pushErrorScope("validation");
  device.pushErrorScope("out-of-memory");
  /** @type {BenchmarkRow | undefined} */
  let row;
  /** @type {unknown} */
  let thrown;
  try {
    row = await timeRun(device, timestamps, k, size, steps);
  } catch (e) {
    thrown = e;
  }
  // Always close both scopes, so a failed row leaves none open for the next.
  const outOfMemory = await device.popErrorScope();
  const invalid = await device.popErrorScope();
  const refused = outOfMemory ?? invalid;
  if (refused) throw new Error(`${kernel} ${size}³: the GPU refused the run: ${refused.message}`);
  if (thrown !== undefined || !row) throw thrown;
  return row;
}

/**
 * The timed part of runBenchmark, inside its error scopes.
 * @param {GPUDevice} device
 * @param {boolean} timestamps
 * @param {Kernel} kernel
 * @param {number} size
 * @param {number | undefined} steps
 * @returns {Promise<BenchmarkRow>}
 */
async function timeRun(device, timestamps, kernel, size, steps) {
  // Created now, before the lattice, so a failure here leaves nothing to clean up.
  const querySet = timestamps ? timestampQueries(device) : null;
  const dims = { nx: size, ny: size, nz: size };
  const lattice = await kernel.create(device, dims);
  const cells = lattice.cells;
  const total = Math.min(steps ?? stepsFor(cells), MAX_STEPS);
  try {
    lattice.fillRest();
    submitSteps(device, lattice, WARMUP, null, 0);
    await device.queue.onSubmittedWorkDone();
    const perPass = Math.max(CHUNK, Math.ceil(PASS_UPDATES / cells));
    const passes = Math.ceil(total / perPass);
    const started = performance.now();
    for (let p = 0; p < passes; p++) {
      submitSteps(device, lattice, Math.min(perPass, total - p * perPass), querySet, 2 * p);
    }
    await device.queue.onSubmittedWorkDone();
    const wallSeconds = (performance.now() - started) / 1000;
    const gpuSeconds = querySet ? await passSeconds(device, querySet, passes) : null;
    const seconds = gpuSeconds ?? wallSeconds;
    return {
      kernel: kernel.name,
      size,
      cells,
      megabytes: lattice.bytes / 1e6,
      steps: total,
      gpuSeconds,
      wallSeconds,
      stepsPerSecond: total / seconds,
      mlups: cells * total / seconds / 1e6,
    };
  } finally {
    lattice.destroy();
  }
}

/** Timed passes in a row at most: every pass holds at least CHUNK steps. */
const MAX_PASSES = Math.ceil(MAX_STEPS / CHUNK);
/** One timestamp query set per device, shared by every row. */
const querySets = new WeakMap();

/**
 * The device's timestamp query set, big enough for any row. Shared rather than made per row: on
 * macOS each query set takes one of Metal's counter sample buffers, of which a process gets about
 * 32, and Deno's WebGPU did not hand them back when a query set was destroyed (seen in step 5a: a
 * full test run's 32nd row failed with "Cannot allocate sample buffer").
 * @param {GPUDevice} device @returns {GPUQuerySet}
 */
function timestampQueries(device) {
  let set = querySets.get(device);
  if (!set) {
    set = device.createQuerySet({ type: "timestamp", count: 2 * MAX_PASSES });
    querySets.set(device, set);
  }
  return set;
}

/**
 * The kernels this GPU can run.
 * @param {import("./gpu.js").Gpu} gpu
 * @returns {Kernel[]}
 */
export function kernelsFor(gpu) {
  return KERNELS.filter((k) => !k.f16 || gpu.f16);
}

/**
 * Time every kernel on every size, smallest first, reporting each row as it finishes.
 * @param {import("./gpu.js").Gpu} gpu
 * @param {{ kernels?: ReadonlyArray<string>,
 *   sizes?: ReadonlyArray<number>, onRow?: (row: BenchmarkRow) => void,
 *   steps?: number, signal?: AbortSignal }} [options] kernels by name, every one this GPU can
 *   run unless given; `steps` overrides stepsFor(); `signal` stops the suite between rows
 * @returns {Promise<BenchmarkRow[]>}
 */
export async function runBenchmarkSuite(gpu, options = {}) {
  const { sizes = SIZES, steps, onRow, signal } = options;
  const kernels = options.kernels ?? kernelsFor(gpu).map((k) => k.name);
  /** @type {BenchmarkRow[]} */
  const rows = [];
  for (const size of sizes) {
    for (const kernel of kernels) {
      if (signal?.aborted) return rows;
      const row = await runBenchmark(gpu, { kernel, size, steps });
      rows.push(row);
      onRow?.(row);
    }
  }
  return rows;
}

/**
 * Encode and submit `count` steps in one compute pass, timed into querySet[first, first + 1].
 * @param {GPUDevice} device
 * @param {Steppable} lattice
 * @param {number} count
 * @param {GPUQuerySet | null} querySet
 * @param {number} first
 */
function submitSteps(device, lattice, count, querySet, first) {
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginComputePass(
    querySet
      ? {
        timestampWrites: {
          querySet,
          beginningOfPassWriteIndex: first,
          endOfPassWriteIndex: first + 1,
        },
      }
      : {},
  );
  lattice.encode(pass, count);
  pass.end();
  device.queue.submit([encoder.finish()]);
}

/**
 * The summed duration of `passes` timed passes, in seconds.
 * @param {GPUDevice} device @param {GPUQuerySet} querySet @param {number} passes
 * @returns {Promise<number>}
 */
async function passSeconds(device, querySet, passes) {
  const resolved = device.createBuffer({
    size: 16 * passes,
    usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
  });
  const encoder = device.createCommandEncoder();
  encoder.resolveQuerySet(querySet, 0, 2 * passes, resolved, 0);
  device.queue.submit([encoder.finish()]);
  const ticks = new BigUint64Array(await readBytes(device, resolved));
  resolved.destroy();
  let nanoseconds = 0n;
  for (let p = 0; p < passes; p++) nanoseconds += ticks[2 * p + 1] - ticks[2 * p];
  return Number(nanoseconds) / 1e9;
}
