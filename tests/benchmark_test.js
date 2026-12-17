// The benchmark command (src/commands/benchmark.js), run as the page runs it.

import { openGpu } from "../src/commands/gpu.js";
import { kernelsFor, runBenchmarkSuite } from "../src/commands/benchmark.js";

Deno.test("a benchmark run reports a speed for every kernel and grid, stops when asked, and refuses a grid too big for the GPU", async () => {
  const gpu = await openGpu();
  const kernels = kernelsFor(gpu).length;
  const sizes = [8, 12];
  const steps = 600; // more than one timed pass, so the per-pass times are summed
  const rows = await runBenchmarkSuite(gpu, { sizes, steps });
  if (rows.length !== kernels * sizes.length) {
    throw new Error(`expected ${kernels * sizes.length} rows, got ${rows.length}`);
  }
  for (const r of rows) {
    const time = r.gpuSeconds ?? r.wallSeconds;
    if (!(time > 0 && r.mlups > 0 && Number.isFinite(r.mlups))) {
      throw new Error(`${r.kernel} ${r.size}³: time ${time}, MLUPS ${r.mlups}`);
    }
    if (gpu.timestamps && r.gpuSeconds === null) {
      throw new Error("the GPU has timestamps but the row has no GPU time");
    }
  }
  const controller = new AbortController();
  const stopped = await runBenchmarkSuite(gpu, {
    sizes,
    steps,
    signal: controller.signal,
    onRow: () => controller.abort(),
  });
  if (stopped.length !== 1) throw new Error(`stop after the first row left ${stopped.length} rows`);

  // A grid bigger than one GPU buffer may hold must fail with a message, not time nothing: WebGPU
  // would only log the failed allocation. Edge 2048 needs 637 GB, beyond any GPU's limit.
  const refused = await runBenchmarkSuite(gpu, { sizes: [2048], steps }).then(
    () => null,
    (e) => String(e),
  );
  if (!refused?.includes("2048³")) throw new Error(`an impossible grid ran: ${refused}`);
  // The suite must still run afterwards: a failed row leaves no GPU error scope open.
  if ((await runBenchmarkSuite(gpu, { sizes: [8], steps })).length !== kernels) {
    throw new Error("the suite failed after a refused grid");
  }
  gpu.device.destroy();
});
