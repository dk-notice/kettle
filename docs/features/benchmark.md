# Benchmark

## What it does

Times the simulation's kernels on cubes of fluid at rest, from 16³ to 256³ cells:

- collide-and-stream, two-buffer and Esoteric Pull, each with BGK plain, with the pseudopotential
  force, and with the force in 16-bit storage, and with the cascaded collision and the force (the
  simulation's own kernel), and that kernel again in a closed box with walls and gravity
  ([collide-and-stream.md](collide-and-stream.md), [walls-and-gravity.md](walls-and-gravity.md));
- the temperature update as a D3Q7 lattice and as a finite-difference field
  ([temperature.md](temperature.md)).

Rows needing 16-bit storage appear only on a GPU that offers it ("shader-f16"). For each kernel and
grid it reports:

- the memory used;
- the steps timed and the GPU time they took;
- steps per second;
- MLUPS (million lattice cell updates a second).

Small grids show what each dispatch costs; large ones show memory bandwidth. Below the results, the
page turns them into the real-speed table ([real-speed.md](real-speed.md)).

## How to use it

- **In a browser:** run `deno run --allow-net=127.0.0.1 --allow-read=web,src web/serve.js [port]` (port
  8000 by default) and open <http://127.0.0.1:8000/web/benchmark.html> (or follow the link on the app page). Tick kernels and grid sizes (every kernel and
  32³, 64³, 128³ are ticked at first), then press Run. Stop ends the run after the current row.
- **Headless:** `deno run --allow-read web/benchmark-headless.js [size ...]` prints the same rows
  using Deno's WebGPU, for every kernel the GPU can run. With no sizes it runs every size from 16 to 256: 256³
  takes 2.9 GB of GPU memory for the two-buffer kernel with the force.
- A grid too big for one GPU buffer stops the run with a message saying how much it needs.

## How it works

- Each row creates the lattice, fills it with fluid at rest, runs 20 untimed warm-up steps, then
  times a number of steps chosen for about 2×10⁹ cell updates (at least 100 steps, at most 20,000).
- Steps go to the GPU in passes of at least 500 steps and at least 6×10⁷ cell updates, so each pass
  lasts well over the 100 µs Chrome rounds timestamps to. The GPU stamps the start and end of each
  pass ("timestamp query"), and the GPU time is the sum of the passes. Without timestamps the time
  comes from the clock, marked "clock" on the page and "c" by the headless runner.
- If the GPU is lost or reports an error mid-run, the page stops and says so (`watchGpu`).
- The page and the headless runner call the same commands, `openGpu` (`src/commands/gpu.js`),
  `runBenchmarkSuite` (`src/commands/benchmark.js`) and, on the page, `realSpeedTable`
  (`src/commands/real_speed.js`). `KERNELS` in `benchmark.js` lists the kernels and how to create
  each.
- The server (`web/serve.js`) listens on 127.0.0.1 only and answers only requests addressed to
  `127.0.0.1` or `localhost`. That stops a web page that points its own domain at this machine
  ("DNS rebinding"). It serves files under `web/` and `src/` whose path, decoded once, holds only
  letters, digits, `-`, `_`, `.` and `/`, with no `..`. Run with `--allow-read=web,src`, Deno itself
  can read nothing else.

## Files

- `src/commands/gpu.js`, `src/commands/benchmark.js`, `src/commands/real_speed.js`: the commands
- `web/benchmark.html`, `web/benchmark-page.js`: the page
- `web/benchmark-headless.js`: the headless runner
- `web/serve.js`: the local server
- Tests: `tests/benchmark_test.js`, `tests/real_speed_test.js`, `tests/serve_test.js`

## Known limits

- Fluid at rest does the same work per cell as moving fluid. Cache effects do show, though: grids
  up to 64³ fit in the M4 Max's on-chip cache and run faster than memory bandwidth allows.
- Fluid at rest feels no force, but the force rows still do all the force pass's reads and writes.
- On the RTX 4090 under Linux (2026-12-17), Chrome and Deno agreed within a few percent from
  64³ up. Grids that fit in its 72 MB on-chip cache run far faster than memory bandwidth allows:
  the finite-difference temperature update at 128³ (50 MB) shows over 100,000 MLUPS.

## Decisions

- **GPU timestamps, summed per pass.** In Chrome, GPU time matched the wall clock to within a
  millisecond, so per-dispatch overhead is included, not hidden. (Step 1a.)
- **The server serves `web/` and `src/` only, on 127.0.0.1** (`CLAUDE.md`, "Exposure";
  recommended, owner OK'd, 2026-12-16). Paths are checked against a list of allowed characters,
  not a list of bad ones: step 1a's security review found that `%252e%252e` (`..` encoded twice)
  got past a list of bad ones and could read any file. (Step 1a.)
- **One timestamp query set per GPU, shared by every row** (step 5a). On macOS each query set
  takes one of Metal's counter sample buffers, about 32 to a process, and Deno's WebGPU didn't
  give them back when a query set was destroyed: with the walls rows added, the benchmark test
  failed at its 32nd row ("Cannot allocate sample buffer").
