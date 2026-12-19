# Validation report

## What it does

Checks the simulation's physics against problems with exact answers and published results, and
writes what it found as a report an engineer can read on GitHub without running anything:
Markdown pages with charts in [docs/validation/](../validation/README.md). Each page gives the
settings, the measured numbers against theory, the pass marks and whether each passed.

The pages so far are listed in the report's own [README](../validation/README.md): one-phase
flow, the equation of state, the flat slab, the static droplet, Poiseuille flow, the hydrostatic
pool, the contact angle, hysteresis, the sealed column, the clinging droplet and the still
bubble.

## How to use it

- `scripts/test.sh validation` runs every suite and rewrites the report; `scripts/test.sh
  validation/one_phase_flow` runs one. All of them take about fourteen minutes on the M4 Max
  (13 min 54 s, 2026-12-17), nearly all of it the contact angle's (6 min 42 s) and the static
  droplet's (5 min 55 s: its 160³ boxes run at 2 ms a step); hysteresis takes about a minute,
  the others seconds each.
- A suite fails when a result misses its pass mark, after writing the report, so the page shows
  what failed.
- Each page ends with what produced it: the commit, whether the checkout had uncommitted changes,
  and the GPU (for example "commit 58cb0d8, with no uncommitted changes, on Apple M4 Max").
- The run keeps its own log, `build/validation.log` (and `build/validation-junit.xml`), so a
  fast run started while it works in the background doesn't overwrite it. If `src/` or `tests/`
  change while it runs, it ends with a warning: each suite reads the shaders as it starts, so
  its pages could then mix two versions.
- The report is committed with the step that changed the physics; its numbers also go in that
  step's merge commit message.

## How it works

- **Suites** are Deno tests in `tests/validation/<area>_test.js`. They run the simulation's own
  GPU kernels through the same functions the app uses, then measure: a decay rate fitted to
  sampled amplitudes, a profile compared point by point.
- **Pages and charts** come from `tests/validation/report.js`: `writeReport` writes a page and its
  charts to `docs/validation/`, `svgChart` draws a line or dot chart as SVG (linear or log axes,
  a legend, or the same scale on both axes for a shape), and `table` makes a Markdown table. No charting library: the project has no
  dependencies.
- **Writing is fenced:** `scripts/test.sh` gives Deno permission to write to `docs/validation/`
  only, and only when it runs the validation suites. The fast suite can read but not write.
  `scripts/test.sh` passes the commit and its state in `KETTLE_RUN`, the one environment
  variable the suites may read.
- **Pass marks** come from `docs/plan.md`, the step's section; once the step is built they are
  listed in `docs/testing.md`, "Opt-in tests". While they are *proposed*, the report says so; approved marks are dated where they are listed.

## Files

- `tests/validation/report.js`: pages, charts and tables
- `tests/validation/one_phase_flow_test.js`: Taylor-Green and Kolmogorov flow
- `tests/validation/equation_of_state_test.js`: the coexistence curve
- `tests/validation/flat_slab_test.js`: a slab of liquid in its vapor against that curve
- `tests/validation/static_droplet_test.js`: a droplet at rest in its vapor
- `tests/validation/poiseuille_test.js`: flow between two walls
- `tests/validation/hydrostatic_test.js`: a still pool under gravity
- `tests/validation/contact_angle_test.js`: droplets on a floor at set contact angles
- `tests/validation/hysteresis_test.js`: a droplet held and pushed on a floor with a hysteresis
  window
- `tests/validation/sealed_column_test.js`: a still pool in a sealed column, with buoyancy from
  two densities
- `tests/validation/clinging_droplet_test.js`: a droplet on a vertical wall under gravity
- `tests/validation/still_bubble_test.js`: a bubble at rest, sealed in liquid and under a free
  surface
- `tests/validation/cap_fit.js`: the spherical-cap fit both floor suites read angles with;
  `tests/cap_fit_test.js` checks it on droplets drawn exactly
- `docs/validation/`: the report (written by the suites)

## Known limits

- Charts are simple: lines and dots, no error bars, one panel per file.
- The report shows the numbers of the last run on the machine that ran it (the M4 Max so far).
  Rerunning on another GPU may change the last digits.

## Decisions

- **Markdown with SVG charts, in the repository** (recommended, owner OK'd, 2026-12-16): GitHub
  shows both in the browser, so the reviewing engineer needs nothing installed. An HTML page
  would not render there.
- **Kolmogorov flow in place of Poiseuille in step 2a** (recommended, owner OK'd, 2026-12-16):
  Poiseuille needs walls, which arrive in step 5; Kolmogorov flow, driven by a sine-wave force on
  the periodic grid, checks the force and the viscosity just as well. Poiseuille moves to step 5,
  where it also checks no slip at the walls.
- **Taylor-Green driven by the pressure-gradient force** (step 2a), as Fei 2018 does (Eq. 23–24):
  the density stays uniform, so the decay measures the viscosity alone, and the force path is
  exercised on a flow that varies in space and time.
