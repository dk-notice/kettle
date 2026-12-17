// The benchmark without a browser, on Deno's WebGPU: the same commands the page calls.
//   deno run --allow-read web/benchmark-headless.js [size ...]
// Prints one row per kernel and grid size, as the page does.

import { openGpu } from "../src/commands/gpu.js";
import { runBenchmarkSuite, SIZES } from "../src/commands/benchmark.js";

const sizes = Deno.args.length ? Deno.args.map(Number) : SIZES;
const gpu = await openGpu();
console.log(`GPU: ${gpu.adapterName}. Timestamps: ${gpu.timestamps ? "yes" : "no (clock)"}.`);
console.log(
  "kernel                           grid   memory MB   steps    seconds     steps/s     MLUPS",
);
await runBenchmarkSuite(gpu, {
  sizes,
  onRow: (r) =>
    console.log(
      [
        r.kernel.padEnd(30),
        `${r.size}³`.padStart(5),
        r.megabytes.toFixed(0).padStart(11),
        String(r.steps).padStart(7),
        ((r.gpuSeconds ?? r.wallSeconds).toFixed(3) + (r.gpuSeconds === null ? "c" : " "))
          .padStart(10),
        r.stepsPerSecond.toFixed(0).padStart(11),
        r.mlups.toFixed(0).padStart(9),
      ].join(" "),
    ),
});
gpu.device.destroy();
