# Benchmark

## What it does

Times the collide-and-stream kernels ([collide-and-stream.md](collide-and-stream.md)) on cubes of
fluid at rest, from 16³ to 256³ cells. For each kernel and grid it reports:

- the memory used;
- the steps timed and the GPU time they took;
- steps per second;
- MLUPS (million lattice cell updates a second).

Small grids show what each dispatch costs; large ones show memory bandwidth. Step 1b adds the other
kernels and turns the numbers into the real-speed table.

## How to use it

- **In a browser:** run `deno run --allow-net=127.0.0.1 --allow-read=web,src web/serve.js [port]` (port
  8000 by default) and open <http://127.0.0.1:8000/>. Tick kernels and grid sizes (both kernels and
  32³, 64³, 128³ are ticked at first), then press Run. Stop ends the run after the current row.
- **Headless:** `deno run --allow-read web/benchmark-headless.js [size ...]` prints the same rows
  using Deno's WebGPU. With no sizes it runs every size from 16 to 256: 256³ takes 2.5 GB of GPU
  memory for the two-buffer kernel.
- A grid too big for one GPU buffer stops the run with a message saying how much it needs.

## How it works

- Each row creates the lattice, fills it with fluid at rest, runs 20 untimed warm-up steps, then
  times a number of steps chosen for about 2×10⁹ cell updates (at least 100 steps, at most 20,000).
- Steps go to the GPU in passes of at least 500 steps and at least 6×10⁷ cell updates, so each pass
  lasts well over the 100 µs Chrome rounds timestamps to. The GPU stamps the start and end of each
  pass ("timestamp query"), and the GPU time is the sum of the passes. Without timestamps the time
  comes from the clock, marked "clock" on the page and "c" by the headless runner.
- The page and the headless runner call the same commands, `openGpu` (`src/commands/gpu.js`) and
  `runBenchmarkSuite` (`src/commands/benchmark.js`).
- The server (`web/serve.js`) listens on 127.0.0.1 only and answers only requests addressed to
  `127.0.0.1` or `localhost`. That stops a web page that points its own domain at this machine
  ("DNS rebinding"). It serves files under `web/` and `src/` whose path, decoded once, holds only
  letters, digits, `-`, `_`, `.` and `/`, with no `..`. Run with `--allow-read=web,src`, Deno itself
  can read nothing else.

## Files

- `src/commands/gpu.js`, `src/commands/benchmark.js`: the commands
- `web/index.html`, `web/benchmark-page.js`: the page
- `web/benchmark-headless.js`: the headless runner
- `web/serve.js`: the local server
- Tests: `tests/benchmark_test.js`, `tests/serve_test.js`

## Known limits

- Fluid at rest does the same work per cell as moving fluid. Cache effects do show, though: grids
  up to 64³ fit in the M4 Max's on-chip cache and run faster than memory bandwidth allows.
- Chrome and Deno give different numbers on the same GPU (Chrome about twice as fast in step 1a).
  The budget should be taken from the browser, where the app runs.
- Timings were not checked on the Windows RTX 4090 machine or in Safari yet (step 1b).

## Decisions

- **GPU timestamps, summed per pass.** In Chrome, GPU time matched the wall clock to within a
  millisecond, so per-dispatch overhead is included, not hidden. (Step 1a.)
- **The server serves `web/` and `src/` only, on 127.0.0.1** (`CLAUDE.md`, "Exposure";
  recommended, owner OK'd, 2026-12-16). Paths are checked against a list of allowed characters,
  not a list of bad ones: step 1a's security review found that `%252e%252e` (`..` encoded twice)
  got past a list of bad ones and could read any file. (Step 1a.)
