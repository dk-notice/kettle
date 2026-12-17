// The benchmark command (src/commands/benchmark.js), run as the page runs it.

import { openGpu } from "../src/commands/gpu.js";
import { runBenchmarkSuite, SCHEMES } from "../src/commands/benchmark.js";

Deno.test("a benchmark run reports a speed for every kernel and grid, and stops when asked", async () => {
  const gpu = await openGpu();
  const sizes = [8, 12];
  const steps = 600; // more than one timed pass, so the per-pass times are summed
  const rows = await runBenchmarkSuite(gpu, { sizes, steps });
  if (rows.length !== SCHEMES.length * sizes.length) {
    throw new Error(`expected ${SCHEMES.length * sizes.length} rows, got ${rows.length}`);
  }
  for (const r of rows) {
    const time = r.gpuSeconds ?? r.wallSeconds;
    if (!(time > 0 && r.mlups > 0 && Number.isFinite(r.mlups))) {
      throw new Error(`${r.scheme} ${r.size}³: time ${time}, MLUPS ${r.mlups}`);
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
  gpu.device.destroy();
});
