# Testing

## Running them

`scripts/test.sh` (all), with a group or a single test as arguments; its header gives the forms.
The full log is `build/test.log`.

## Kinds of test

- **Static checks:** `deno fmt --check`, `deno lint`, `deno check` (strict JSDoc types), before
  every full run.
- **Fast tests** (`tests/*_test.js`): run on every change; the whole set stays under two minutes.
- **GPU against CPU:** each GPU kernel compared with its CPU copy (`src/reference/`) on a tiny grid
  (from step 1).
- **Physics validation** (`tests/validation/`): slow suites that compare the simulation with
  theory and published results, run at the end of each physics step; they write the report for
  the engineer reviewing the physics (from step 2).

## What each area's tests cover

- **Architecture** (`tests/architecture_test.js`): every import in `src/` and `web/` follows the
  layer table in `CLAUDE.md`, and nothing is imported from outside the repository. Doesn't check
  what a layer does with what it imports (that the renderer never writes simulation buffers, say).
- **GPU** (`tests/gpu_test.js`): a WebGPU device is available headless with a large enough storage
  buffer. Checks the machine, not the code.

## Opt-in tests

- **Physics validation:** `scripts/test.sh validation`. None yet (from step 2).


## Removed with the owner's OK

Tests removed, and files given a new skip or expected-failure marker, with the owner's agreement.
`scripts/check-tests.py` lets exactly these through. One line each, e.g.
"- `oldExportTest`: replaced by `exportRoundTrip` (owner, 2026-12-10)".

## Renamed

Tests renamed, so `scripts/check-tests.py` doesn't count the old name as removed. No OK needed.
One line each, e.g. "- `exportTest` -> `exportRoundTrip`: says what it checks (2026-12-10)".
