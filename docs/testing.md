# Testing

## Running them

`scripts/test.sh` (all), with a group or a single test as arguments; its header gives the forms.
The full log is `build/test.log`.

## Kinds of test

- **Static checks:** `deno fmt --check`, `deno lint`, `deno check` (strict JSDoc types), before
  every full run.
- **Fast tests** (`tests/*_test.js`): run on every change; the whole set stays under two minutes.
- **GPU against CPU:** each GPU kernel compared with its CPU copy (`src/reference/`) on a tiny grid.
- **Physics validation** (`tests/validation/`): slow suites that compare the simulation with
  theory and published results, run at the end of each physics step; they write the report for
  the engineer reviewing the physics (from step 2).

## What each area's tests cover

- **Architecture** (`tests/architecture_test.js`): every import in `src/` and `web/` follows the
  layer table in `CLAUDE.md`, and nothing is imported from outside the repository. Doesn't check
  what a layer does with what it imports (that the renderer never writes simulation buffers, say).
- **GPU** (`tests/gpu_test.js`): a WebGPU device is available headless with a large enough storage
  buffer. Checks the machine, not the code.
- **Collide and stream** (`tests/collide_stream_test.js`): each kernel matches the CPU copy on an
  uneven 7×5×4 grid after an odd and an even number of steps (both halves of Esoteric Pull's
  pattern). Both conserve mass and momentum over 501 steps. Runs only in Deno's WebGPU: Chrome's
  shader compiler was checked once, by hand (step 1a). Not checked: speed, or grids larger than
  24×20×16.
- **Benchmark** (`tests/benchmark_test.js`): a run through the command gives a speed for every kernel
  and grid, uses GPU time when the GPU has timestamps, and stops when asked. Not checked: that the
  numbers are right (compared once with the wall clock, step 1a).
- **Server** (`tests/serve_test.js`): sends the page, scripts and shaders with their content types,
  and refuses files outside `web/` and `src/`, including `..` encoded once or twice, and requests
  addressed to another host name. Calls the handler
  directly; doesn't open a socket.

## Opt-in tests

- **Physics validation:** `scripts/test.sh validation`. None yet (from step 2).


## Removed with the owner's OK

Tests removed, and files given a new skip or expected-failure marker, with the owner's agreement.
`scripts/check-tests.py` lets exactly these through. One line each, e.g.
"- `oldExportTest`: replaced by `exportRoundTrip` (owner, 2026-12-10)".

## Renamed

Tests renamed, so `scripts/check-tests.py` doesn't count the old name as removed. No OK needed.
One line each, e.g. "- `exportTest` -> `exportRoundTrip`: says what it checks (2026-12-10)".
