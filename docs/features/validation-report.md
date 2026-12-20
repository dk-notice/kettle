# Validation report

## What it does

Checks the simulation's physics against problems with exact answers and published results, and
writes what it found as a report an engineer can read on GitHub without running anything:
Markdown pages with charts in [docs/validation/](../validation/README.md). Each page gives the
settings, the measured numbers against theory, the pass marks and whether each passed, and ends
with its marked numbers beside those of the last approved run ("The guard", below).

The pages so far are listed in the report's own [README](../validation/README.md): one-phase
flow, the equation of state, the flat slab, the static droplet, Poiseuille flow, the hydrostatic
pool, the contact angle, hysteresis, the sealed column, the clinging droplet, the still
bubble, heat conduction, pressure and temperature, latent heat, false heat, evaporation,
the heated bubble, first boil, boiling onset, the full loop, and heat and mass.

## How to use it

- `scripts/test.sh validation` runs the suites whose files changed since they last passed on
  this machine, says which it skipped, and rewrites the pages of those it ran ("Skipping",
  below). `scripts/test.sh validation --all` runs every suite; `scripts/test.sh
  validation/one_phase_flow` runs one, changed or not. How long they take: `docs/testing.md`,
  "Opt-in tests".
- `scripts/validate-remote.sh` does the same on another machine over SSH and brings the pages
  and numbers back ("On another machine", below).
- A suite fails when a result misses its pass mark, or when the guard finds a number that
  moved (below), after writing the report, so the page shows what failed.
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
  a legend, or the same scale on both axes for a shape), `table` makes a Markdown table, and
  `writePicture` saves a picture a suite drew itself (the first-boil suite's cross-sections). No charting library: the project has no
  dependencies.
- **Writing is fenced:** `scripts/test.sh` gives Deno permission to write to `docs/validation/`
  and `build/validation/` (each run's numbers, for the guard) only, and only when it runs the
  validation suites. The fast suite can read but not write.
  `scripts/test.sh` passes the commit and its state in `KETTLE_RUN`, the one environment
  variable the suites may read.
- **Pass marks** come from `docs/plan.md`, the step's section; once the step is built they are
  listed in `docs/testing.md`, "Opt-in tests". Each page says its marks are approved, by whom and when; a later step's marks are *proposed* on its page until approved.

## Skipping

A full run takes many minutes, most of it in suites a change cannot have affected.

- **A fingerprint a suite:** when a suite passes whole, `scripts/test.sh` keeps a fingerprint
  (SHA-256) of every file it loads: the suite itself, each module it imports, followed through,
  the shaders those modules name, its approved numbers, and Deno's version. The next run skips
  a suite whose fingerprint is unchanged and prints the names of those it skipped.
- **What that saves:** ten of the eleven suites load the collide-and-stream kernel, so a change
  to the physics still runs them all. A change to one suite, to Kettle Fun's phase-field kernel,
  to the temperature kernel or to the renderer runs only the suites that load the changed file,
  often none.
- **By file, not by folder:** Kettle Fun's kernel sits beside Kettle Lab's in `src/sim/`.
- **Shaders** are fetched at run time, not imported, so they are found as `"name.wgsl"` text in
  the module that loads them. `tests/fingerprint_test.js` fails if a shader exists that no
  module beside it names in full.
- **Per machine, not committed:** the fingerprints are in `build/validation/passed/`. A suite
  that fails, a run narrowed to some tests by name, or a run that stops before Deno writes its
  report keeps none. The fingerprint is taken before the suite runs, so a file edited during a
  run does not count as tested; two runs at once keep their notes apart.
- **A skipped suite's page is left as it is:** it still ends with the commit and GPU that
  produced it.
- **Skipping looks only at what a suite reads, not at its page.** If a page a run wrote is
  discarded instead of committed (`git checkout docs/validation`, or pages brought back from
  the other machine and never committed), the next run will not write it again: name the suite
  or use `--all`.
- **Side by side:** three suites run at a time (Deno's `--parallel`); `VALIDATION_JOBS=1
  scripts/test.sh validation` sets another number. No suite measures speed, so sharing the GPU
  cannot change a result. Measured on full runs (2026-12-18), every suite passing each time:

  | Suites at a time | RTX 4090 | M4 Max |
  |---|---|---|
  | 1 | 11 min 48 s | about 23 min (an earlier run) |
  | 2 | 12 min 11 s | 21 min 44 s |
  | 3 | 10 min 29 s | 21 min 31 s |

  The large suites fill the GPU on their own, so the gain is small, and no larger than the
  spread between runs: two more runs at three at a time on the RTX 4090 took 10 min 3 s and
  11 min 34 s. Three is kept because it was never slower than one.

## On another machine

`scripts/validate-remote.sh` runs the suites on a second machine with its own checkout of the
repository, reached over SSH: those whose files changed, every one with `--all`, or only those
named (`scripts/validate-remote.sh conduction false_heat`), one after another.

- The other machine fetches the commit this checkout is on from GitHub, so the commit must be
  pushed first; the script refuses when it is not, or when anything but report pages is
  uncommitted here.
- It runs `scripts/test.sh validation` there, copies the report pages and numbers that
  run wrote back (not a skipped suite's), and puts that checkout back as it was. No approved numbers are stored there, and
  nothing is committed or pushed; only its own pass fingerprints stay, in `build/`.
- If the connection drops during a run, or the copy back fails twice, that checkout is left
  as the run ended and the script says so; the next run tidies it up before it starts, which
  discards what was not copied.
- The pages arrive as uncommitted changes, to look at and commit; the numbers are what
  `scripts/approve-validation.py` shows and stores.
- Which machine is in `validation-remote.local` (two lines, `host=` and `dir=`), which is not
  committed. The connection never asks for a password: if the machine is asleep or the key is
  not loaded, the script says so and stops.

## The guard

Most pass marks are 10 to 100 times looser than what is measured: the flat slab's vapor density
is 0.19% from Maxwell's against a mark of 5%. A change could make that result twenty times worse
and still pass. So each suite also compares its numbers with those of its last approved run.

- **What is compared:** every number that carries a pass mark, as how far it is from where it
  should be (an error, never negative), with its mark. A count or a yes/no result (a bubble's
  fate, "the run broke down") is kept as it is.
- **The rule** (`compare` in `tests/validation/approved.js`): the suite fails when an error is
  more than twice its approved size. An approved error under 5% of its pass mark counts as 5% of
  the mark, so a number measured at 0.000 trips only once it has used more than a tenth of its
  mark. A count or yes/no result must not change. A changed pass mark trips, and so does an
  approved number the run no longer measures. A better number never trips.
- **Rounding-noise numbers get ten times, not twice:** the last change of a settled value, the
  largest speed in a still pool, and the static droplet's change of total mass over its long
  run (flagged `rounding` in their suites and marked "rounding noise" on the page). What they
  measure is what float32 rounding leaves, which differs between graphics cards.
- **"At least" marks** (a droplet must slide more than 10 cells) are compared as the least
  allowed over what was found: it doubles when the droplet slides half as far.
- **Where the numbers are:** approved, `tests/validation/approved/<page>.json`, committed, with
  the commit and GPU that produced them; a run's own, `build/validation/<page>.json`, not
  committed. A run never writes the approved files.
- **On the page:** each page ends with "Against the last approved run", a table of every marked
  number beside its approved value, marked ok, new or **moved**.
- **When it trips:** it means "look at it", not "it's broken". Find what changed the number. If
  the new number is right (the physics changed on purpose, a suite measures differently),
  `scripts/approve-validation.py` prints old against new for the owner to see, and with
  `--store` keeps the run's numbers as approved. It stores only what the current commit
  produced with nothing uncommitted, and refuses a number that is not a number (a run that
  blew up). The approved files change only with the owner's OK, as a pass mark does.
- **A new number or suite** is listed as "new" and does not fail; its numbers are stored, with
  the owner's OK, in the step that adds it. `tests/approved_numbers_test.js` (fast) fails if a
  suite has no approved file, and checks the rule itself.

## Files

- `tests/validation/report.js`: pages, charts and tables
- `tests/validation/approved.js`: the guard's rule; `tests/validation/approved/`: the approved
  numbers; `scripts/approve-validation.py`: shows and stores them;
  `tests/approved_numbers_test.js`: the rule's own test
- `tests/validation/fingerprint.js`: which suites a run may skip; `tests/fingerprint_test.js`:
  its test; `scripts/validate-remote.sh`: the run on another machine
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
- `tests/validation/first_boil_test.js`, `boiling_onset_test.js`, `full_loop_test.js` and
  `heat_and_mass_test.js`: the kettle; `tests/validation/kettle_run.js`: a run of it, looked at as it
  goes
- `tests/validation/cap_fit.js`: the spherical-cap fit both floor suites read angles with;
  `tests/cap_fit_test.js` checks it on droplets drawn exactly
- `docs/validation/`: the report (written by the suites)

## Known limits

- Charts are simple: lines and dots, no error bars, one panel per file.
- The committed pages are the RTX 4090's (below, "Decisions"). A run on another GPU rewrites
  the pages of the suites it runs with its own numbers, which differ in the last digits: look
  before committing them.
- The guard covers only the numbers with a pass mark: a number reported without one (a sweep
  over viscosity, a profile) can move unseen.
- The approved numbers are the RTX 4090's. The M4 Max's are within the guard of them, but two
  only through the allowance for rounding noise ("Decisions"): another graphics card may
  differ by more.
- The guard cannot tell a number that got worse from one measured differently: both trip.

## Decisions

- **A guard at twice the approved error** (recommended, owner OK'd, 2026-12-18): the pass marks come from the physics and are not tightened; the guard catches a
  result drifting inside them. Twice, because the suites run on two machines and float32
  results differ a little between graphics cards.
- **The RTX 4090 is the reference machine** (owner, 2026-12-18): the approved numbers and the
  committed report pages come from it, through `scripts/validate-remote.sh`. It runs the
  suites in half the M4 Max's time. The M4 Max remains a check: its numbers are within the
  guard of the 4090's.
- **Ten times for rounding-noise numbers** (recommended, owner OK'd, 2026-12-18): on the RTX 4090
  the hydrostatic pool's largest speed at rest was 1.44×10⁻⁵ against 4.27×10⁻⁶ on the M4 Max,
  3.4 times larger and seven times inside its pass mark, while the same suite's pressure
  gradients agreed within 5%. The static droplet's change of total mass over 100,000 steps
  joined them when the 4090 became the reference: 5.59×10⁻⁵ on the M4 Max against 2.65×10⁻⁵,
  2.1 times, a quarter of its pass mark. An instability grows by hundreds of times, so ten
  still catches it. Everything that measures physics keeps twice.
- **Skipping follows files, not folders** (recommended, owner OK'd, 2026-12-18): Kettle Fun's
  kernel is in `src/sim/` beside Kettle Lab's, so by folder a change to Kettle Fun would rerun
  every suite.
- **A skipped suite's page is left untouched** (recommended, owner OK'd, 2026-12-18): it still
  says truthfully which commit and GPU produced it; the run's own output names what it skipped.
- **The other machine's name is not committed** (recommended, owner OK'd, 2026-12-18): the
  repository is public, so it is read from `validation-remote.local`.
- **A floor of 5% of the pass mark, and exact counts** (recommended, owner OK'd, 2026-12-18):
  twice an error of zero is zero, which any rounding would trip.
- **A run never stores its own numbers** (recommended, owner OK'd, 2026-12-18): the approved
  files are under `tests/`, not `docs/`, because a change under `docs/` may reach `main`
  without a test run (`docs/howto.md`, "Guards"); they change only through
  `scripts/approve-validation.py --store`, after the owner has seen old against new.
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
