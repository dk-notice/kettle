// Measuring how fast the collide-and-stream kernels run: the benchmark page and the headless
// benchmark both call these.

import { createCollideStream, SCHEMES } from "../sim/collide_stream.js";
import { readBytes } from "../sim/readback.js";

export { SCHEMES };

/** A streaming scheme, re-exported so the page needn't reach into src/sim/.
 * @typedef {import("../sim/collide_stream.js").Scheme} Scheme */

/** Cube edge lengths the benchmark offers: small grids show the cost of each dispatch, large ones
 * the memory bandwidth. */
export const SIZES = [16, 32, 64, 128, 192, 256];

/** Steps per compute pass and submission. Each pass is timed on its own, so the GPU's work is
 * measured without the gaps between submissions. */
const CHUNK = 500;
/** Steps before timing starts, so pipeline creation and first-touch costs aren't counted. */
const WARMUP = 20;
/** Aim for about this many cell updates per run: around a second on the M4 Max. */
const TARGET_UPDATES = 2e9;
const MIN_STEPS = 100;
const MAX_STEPS = 20000;
/** Any stable relaxation rate will do: speed doesn't depend on it. */
const OMEGA = 1.0;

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
 * @property {import("../sim/collide_stream.js").Scheme} scheme
 * @property {number} size cube edge, in cells
 * @property {number} cells
 * @property {number} megabytes GPU memory the populations take
 * @property {number} steps steps timed
 * @property {number | null} gpuSeconds time the GPU spent, from its timestamps; null without them
 * @property {number} wallSeconds time from the first submission to the GPU finishing
 * @property {number} stepsPerSecond from GPU time when there is one, else from wall time
 * @property {number} mlups million cell updates a second, on the same time
 */

/**
 * Time one scheme on one cube of fluid at rest.
 * @param {import("./gpu.js").Gpu} gpu from openGpu()
 * @param {{ scheme: import("../sim/collide_stream.js").Scheme, size: number, steps?: number }} options
 * @returns {Promise<BenchmarkRow>}
 */
export async function runBenchmark({ device, timestamps }, { scheme, size, steps }) {
  const dims = { nx: size, ny: size, nz: size };
  const lattice = await createCollideStream(device, dims, scheme, OMEGA);
  const total = steps ?? stepsFor(lattice.cells);
  try {
    lattice.fillRest();
    submitSteps(device, lattice, WARMUP, null, 0);
    await device.queue.onSubmittedWorkDone();
    const passes = Math.ceil(total / CHUNK);
    const querySet = timestamps
      ? device.createQuerySet({ type: "timestamp", count: 2 * passes })
      : null;
    const started = performance.now();
    for (let p = 0; p < passes; p++) {
      const count = Math.min(CHUNK, total - p * CHUNK);
      submitSteps(device, lattice, count, querySet, 2 * p);
    }
    await device.queue.onSubmittedWorkDone();
    const wallSeconds = (performance.now() - started) / 1000;
    const gpuSeconds = querySet ? await passSeconds(device, querySet, passes) : null;
    querySet?.destroy();
    const seconds = gpuSeconds ?? wallSeconds;
    return {
      scheme,
      size,
      cells: lattice.cells,
      megabytes: lattice.bytes / 1e6,
      steps: total,
      gpuSeconds,
      wallSeconds,
      stepsPerSecond: total / seconds,
      mlups: lattice.cells * total / seconds / 1e6,
    };
  } finally {
    lattice.destroy();
  }
}

/**
 * Time every scheme on every size, smallest first, reporting each row as it finishes.
 * @param {import("./gpu.js").Gpu} gpu
 * @param {{ schemes?: ReadonlyArray<import("../sim/collide_stream.js").Scheme>,
 *   sizes?: ReadonlyArray<number>, onRow?: (row: BenchmarkRow) => void,
 *   steps?: number, signal?: AbortSignal }} [options] `steps` overrides stepsFor(); `signal`
 *   stops the suite between rows
 * @returns {Promise<BenchmarkRow[]>}
 */
export async function runBenchmarkSuite(gpu, options = {}) {
  const { schemes = SCHEMES, sizes = SIZES, steps, onRow, signal } = options;
  /** @type {BenchmarkRow[]} */
  const rows = [];
  for (const size of sizes) {
    for (const scheme of schemes) {
      if (signal?.aborted) return rows;
      const row = await runBenchmark(gpu, { scheme, size, steps });
      rows.push(row);
      onRow?.(row);
    }
  }
  return rows;
}

/**
 * Encode and submit `count` steps in one compute pass, timed into querySet[first, first + 1].
 * @param {GPUDevice} device
 * @param {import("../sim/collide_stream.js").CollideStream} lattice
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
