# State

Updated: 2026-12-18 (step 7b1, the fluid feels its temperature, done; the owner picks what is next)

<!-- template:start state-rules -->
A current snapshot, rewritten at the end of every step, never appended to. How a feature behaves
belongs on its page in `docs/features/`; working rules are in `CLAUDE.md` and `docs/plan.md`.
Don't repeat those here: point to them.

Keeping it short without losing anything:
- **"Now" covers the current batch only**, and says where it stands and what's next: a finished
  step gets one line at most (its number, its name, anything still open). Its detail (sizes,
  sources, what was tried) is on its feature page and in its merge commit, not here. Finished
  batches and steps are in `docs/finished.md`.
- **Nothing here repeats another doc.** A line that would is a pointer instead.
- **Rules are never cut to save space.** A rule leaves this file only to a place every session
  reads, or when a test enforces it (then name the test).
- **Before deleting a line, give it a home** if it holds anything not written elsewhere (a feature
  page, `docs/plan.md`, `docs/finished.md`, `docs/ideas.md`, `docs/tweaks.md`).
- At each batch end, a fresh agent lists stale or repeated lines (`docs/howto.md`, "Batch-end
  checks").
- **"Workflow changes to upstream" holds only what the owner changed or agreed**, tagged as
  decisions are: never a session's own lessons (those are for `/workflow-retro`).
<!-- template:end state-rules -->

## Now

- **Two engines** (owner, 2026-12-18): Kettle Lab, the scientific engine built so far (Part 1
  is its plan), and Kettle, a visual engine. Rules: `CLAUDE.md`, "Two engines"; Kettle's
  design: `docs/plan.md`, "Kettle".
- **Kettle's K1a is done and kept** (owner, 2026-12-18): a phase-field fluid and the app's
  pool of rising bubbles (`docs/features/phase-field.md`). Its speed mark is not settled and
  the owner has not yet said what they make of the motion: K1b, K2 or a Kettle Lab step is
  next, the owner's choice (`docs/plan.md`, "Kettle").
- Part 1 (a boiling kettle). Steps 1a to 6a, 7a and 7b1 are done. Step 7 (heat) is built ahead
  of 6b and split into 7a to 7d, and 7b into 7b1 and 7b2 (all recommended, owner OK'd,
  2026-12-18; why: `docs/plan.md`). 7a is heat conduction (`docs/features/temperature.md`);
  7b1 makes the pressure follow each cell's temperature (`docs/features/heated-fluid.md`).
  Nothing boils yet: the temperature has no latent heat. **Next for Kettle Lab: step 7b2**,
  latent heat.
- **The RTX 4090 is the reference machine for validation** (owner, 2026-12-18): the approved
  numbers and the committed report pages are its, brought to the Mac by
  `scripts/validate-remote.sh`; the M4 Max's numbers are within the guard of them. A run skips
  suites whose files are unchanged; all of them take ten to twelve minutes on the 4090, about
  twenty-one and a half on the M4 Max (`docs/features/validation-report.md`).
- Step 6 is split into 6a (done), 6b and 6c (recommended, owner OK'd, 2026-12-18); the box
  planned for 6b cannot hold a bubble, and which to use is open (`docs/plan.md`, 6b).
- Step 5f's open points: `docs/ideas.md`.
- Step 5e's glass column (`docs/features/app.md`) and step 5d's walls are not yet checked by
  the owner in Chrome on the RTX 4090; 5e's findings are carried to step 8 in `docs/plan.md`.
- The column is square in cross-section (owner, 2026-12-17): flat, axis-aligned walls.
- The studio photograph is "Monochrome Studio 02" (owner, 2026-12-17; `ASSETS.md`). Whether
  boiling liquid needs a lighter backdrop than the flat dark gray is judged at step 8.
- Claude may read and use the code of the owner's Foldscape, Lepine and Antikythera projects
  (owner, 2026-12-17); what is taken is credited in `ASSETS.md`.
- Step 8 has an "Owner asked, not yet agreed" line: a record mode that renders a real-speed
  video (`docs/plan.md`).
- A one-slide status deck exists as a private artifact of the owner's (made 2026-12-17). Its
  droplet is a diagram: swap in a real screenshot when the owner next wants slides.
- The app is online at <https://dk-notice.github.io/kettle/> (GitHub Pages from `main`), for
  trying on other hardware.
  Every push to `main` republishes it within minutes, so `main` is what visitors see.
- Research done before step 0 is in `research/`; the papers are in `research/papers/` (local
  only; the list is `research/README.md`).

**Kettle Lab's Part 1 is done when** (recommended, owner OK'd, 2026-12-16):
- in Chrome on the M4 Max, the kettle boils on the heated block, vapor condenses on
  the cold lid and drips into the side pocket, all from the simulated fields;
- the app shows how its speed compares with real speed;
- every physics validation suite through step 8 passes with pass marks the engineer reviewing the
  physics has approved.

## Decisions that steer future work

Only what a step in any area must respect, one line each, with who decided and when.

### Project

- Real speed: the app runs in slow motion and shows the fraction of real speed; the speed
  control has no cap at real speed, so faster hardware years from now can show it at full speed
  (owner, 2026-12-17; closes the open question, and replaces the cap agreed earlier that day).
- Part 1 ends at the one-fluid boiling kettle; the second fluid and trays are later batches
  (recommended, owner OK'd, 2026-12-16).
- Method: D3Q19 cascaded lattice Boltzmann (Fei, Luo & Li 2018), pseudopotential with
  Peng-Robinson and consistent forcing, geometric contact angle with a hysteresis window; the
  temperature as a D3Q7 lattice or a finite-difference field, chosen by step 1's benchmark
  (recommended, owner OK'd, 2026-12-16; cascaded in place of MRT after Gemini's review).
- From step 1b's measurements: Esoteric Pull streaming and the finite-difference temperature
  (recommended, owner OK'd, 2026-12-16; reasons on `docs/features/collide-and-stream.md` and
  `temperature.md`).
- Validation pass marks: steps are built and tested with the *proposed* marks, labelled proposed
  in the report until the engineer approves them (recommended, owner OK'd, 2026-12-16). The owner
  is that engineer (owner, 2026-12-18).
- Gravity as buoyancy, −(ρ − ρ̄)g, with lattice gravity near 2–4×10⁻⁵ so hydrostatic pressure stays
  below the vapor pressure (recommended, owner OK'd, 2026-12-16).
- In a sealed column, and for the app's push along a floor, buoyancy is measured from the
  vapor's density, not the mean (recommended, owner OK'd, 2026-12-18): the
  `buoyancyReference` option. From the mean, in a closed box, the vapor is pushed the other way
  and blows past whatever is being pushed. The same g then pulls the liquid
  harder, so gravities worked out for the mean don't carry over
  (`docs/features/walls-and-gravity.md`).
- Tests are the owner's check on the physics; an engineer reviews the validation reports and
  approves the pass marks (owner, 2026-12-16).
- Browsers: Chrome only, on macOS and on Linux (RTX 4090). Safari is not a target: its WebGPU
  has had several bugs in the owner's earlier projects (owner, 2026-12-16). Linux replaces
  Windows as the 4090's platform (owner, 2026-12-17).
- MIT licence, public repository (owner, 2026-12-16).

### Rules a step in any area can break

- The D3Q19 direction order (opposite pairs, `src/physics/d3q19.js`) is what Esoteric Pull relies
  on: `tests/collide_stream_test.js`.
- The server serves only `web/` and `src/` on 127.0.0.1: `tests/serve_test.js`.
- A validation suite fails when a marked number is more than twice as far off (ten times for
  a rounding-noise number) as in its last approved run (`tests/validation/approved/`). That means "look at it": the approved numbers
  change only through `scripts/approve-validation.py --store`, after the owner has seen old
  against new, and a new suite's numbers are stored the same way in its step
  (`docs/features/validation-report.md`, "The guard"; `tests/approved_numbers_test.js`).
- Two-phase runs use σ = 0.111 (`SIGMA`) and Fei et al. 2020's rates (s_b 0.8, s_3 = s_4 = 1.2),
  and start from a smooth profile near Maxwell's densities; a change to the force or the fluid
  means tuning σ again on the flat slab (`tests/validation/flat_slab_test.js`).
- A droplet needs enough mass for its box: in a 160³ box, droplets started at radius 26 or
  less evaporated completely. A bubble needs about 2% of a sealed box of liquid (1% at 32
  cells) and a start near the model's own balance, not Maxwell's densities; under a free
  surface it does not last without heat (`docs/features/liquid-vapor-force.md`, "Known limits").
- The wall pass (`src/sim/wetting.wgsl`) loops over the face and edge directions from tables
  `wallDirections` in `src/sim/unrolled.js` writes from the velocity set; at 90° it takes the
  neighbour's ψ straight away (without that shortcut, walls cost 14% at 128³).
- Walls are a per-cell mask of solid neighbours (`src/sim/walls.js`); Esoteric Pull's
  bounce-back depends on which slot a load reads, which `memoryIndex` in
  `src/sim/collide_stream.js` mirrors: `tests/collide_stream_test.js`.
- With a hysteresis window, a solid cell keeps its density between steps in its own entry of
  the `wall_rho` buffer (a density, not ψ, which is right at one temperature only): the density
  pass must never write solid cells' entries, and `upload()`/`fillRest()` reset them to −1
  (`src/sim/wetting.wgsl`; `tests/collide_stream_test.js` catches a lost hold).
- A droplet that hysteresis holds must be settled first: from its starting profile it loses
  liquid and flattens to θR (`docs/features/contact-angle.md`, "Known limits").
- The GPU holds each temperature less a reference: code that needs the temperature itself
  adds it back. Its update divides by the flow field's density, so the flow runs a step
  first (`docs/features/temperature.md`). A fluid that feels its temperature is made, stepped
  and uploaded through `createHeatedFluid`, which keeps that order and gives the flow and the
  heat one solid map; its `phase.temperature` is the reference
  (`docs/features/heated-fluid.md`).
- A kernel's `Params` is filled by member name from a list in its JavaScript: a member added
  to the shader's struct is added to that list in the same place
  (`tests/uniform_layout_test.js`).
- Runs without a temperature field take the one-temperature path, kept so that earlier
  steps' approved numbers hold: a change to the equation of state in the shader is made on
  both paths (`docs/features/heated-fluid.md`, "Decisions").
- A physics step's validation runs on the RTX 4090: push the branch, then
  `scripts/validate-remote.sh` (`docs/howto.md`, "Project-specific checks"); a run on the Mac
  is a check whose pages are discarded. Run either in the background, and meanwhile don't edit
  `src/`, `tests/` or the script itself (a shell script edited while it runs breaks).
- A suite is skipped by what it reads, not its page: after discarding a page, use `--all`.
- The 4090's address is in `validation-remote.local`, not committed: a new checkout needs it
  again (`scripts/validate-remote.sh`'s header).
- Speed numbers for decisions come from Chrome, where the app runs (Deno now agrees within a few
  percent on the M4 Max, but was 2× slower before the code was unrolled).
- The studio photograph is loaded as plain floats the project converted itself
  (`scripts/convert-studio.swift`); the page decodes no image format (`CLAUDE.md`, "Exposure").
  Another photograph is converted the same way and listed in `ASSETS.md`.
- The renderer reads the simulation's flow field and never writes it; its debug views carry
  numbers the tests read back (`tests/render_test.js`), so a change to their encoding changes
  the tests too.
- A scene's material map (fluid, glass, metal a cell) is what the renderer draws; the solid cells
  given to the simulation must be the same cells (`src/commands/droplet.js` derives one from the
  other). The renderer samples a 3D texture it fills each picture (`src/render/field.wgsl`),
  clamped at the box's faces: a surface's direction on a face comes from the face, not the
  field.
- The flow field holds the density only after a step has run: a scene runs one step before its
  first picture (`src/commands/droplet.js`).
- Code over the lattice directions is generated, written out direction by direction
  (`src/sim/unrolled.js`): loops ran at half the speed. The cascaded collision (step 2a) is
  written the same way.

### Owner decided: ask before changing

- No libraries (owner, 2026-12-16): `CLAUDE.md`, "Architecture". Other outside material, such
  as an image, is allowed with the owner's OK (owner, 2026-12-17).
- Everything on screen comes from the simulation's fields; the app says the fluid is a model fluid
  (owner, 2026-12-16).

## Owner's direction

A real-time 3D boiling and distillation simulation in the browser: one sealed glass column with
a heated block, boiling pool, rising bubbles, perforated trays, a cold condensing plate and a side
pocket for the condensate. The liquid-vapor interface emerges from the physics. A second, more
volatile fluid and the trays are compared against McCabe-Thiele. The rendering is a physical
object in a studio, with refraction, Fresnel and absorption, in the style of the owner's earlier
projects (Lepine, Foldscape). Physics at real speed.

Since 2026-12-18 that is Kettle Lab's direction; Kettle's, with its priorities, is in
`CLAUDE.md`, "Two engines".

## Open questions

- Kettle will draw particles and wall films, simulated but not grid fields: does "everything
  on screen comes from the simulation's fields" become "the simulation's state" for Kettle?
- What box step 6b uses, if it is built (`docs/plan.md`, 6b).
- The grid, cell size and gravity: picked at step 8 once the column's shape is settled, from
  `docs/features/real-speed.md`'s table.
- Every pass mark through step 6a is approved, and the reports' findings accepted (engineer,
  2026-12-18; listed in `docs/testing.md`, reasons on the feature pages). Step 7a's conduction
  marks and step 7b1's pressure-and-temperature marks are still *proposed*; their numbers are
  the guard's baseline (owner, 2026-12-18).
  Later steps' marks stay *proposed* until measured.
- The column's proportions, how condensate returns to the pool, and the side pocket's shape: at
  step 8.

## Known limits

- The fluid is a model fluid: liquid about 17 times denser than vapor at 0.86 Tc, and thousands of
  times more viscous than boiling water at the papers' lattice viscosity (about 1,800 mm²/s with
  1 mm cells, like glycerine). Bubbles are 4.6–9.2 cm across (1–2 mm cells), set by the lattice gravity the
  hydrostatic limit allows (`docs/features/real-speed.md`).

## Workflow changes to upstream

Changes to how we work that aren't specific to this project, to copy back into
`dk-notice/claude-project-template`. Delete a line once it's been copied.

- At setup, the exposure checklist's "all no" answer was written as a ban ("no files or data
  from other people") and tagged "owner", and "no libraries" grew into "no third-party code".
  The owner meant neither (owner, 2026-12-17). The template's setup step should record the
  exposure answer as a description of the project ("nothing so far; adding any is the owner's
  call"), tag it "recommended, owner OK'd" unless the owner chose it, and keep the owner's own
  words for a dependency rule.

## Where things are

| Doc | Holds |
|---|---|
| `docs/plan.md` | The work ahead: the current batch, later batches |
| `docs/finished.md` | Finished batches, finished steps (the key to "step N"), batch-end checks |
| `docs/features/` | One page per feature, with its Decisions |
| `docs/how-it-works.md` | Terms, folders, layers |
| `docs/howto.md` | Testing, checking it works, docs for a step, undoing a step, batch-end checks |
| `docs/testing.md` | What's tested and what isn't |
| `docs/ideas.md`, `docs/bugs.md`, `docs/tweaks.md` | Parked ideas, known bugs, tiny changes |
| `research/` | Prior art, methods, validation benchmarks, the paper list |
| `ASSETS.md` | Outside material and its licences |

## Machine setup

- Deno 2.9 (`brew install deno` on the Mac, `sudo pacman -S deno` on the 4090's CachyOS), Python
  3 for the workflow scripts, `gh` for GitHub.
- The desktop app's built-in browser has WebGPU with timestamps; `preview_start` with the name
  `kettle-page` (`.claude/launch.json`) starts the local server and opens the app page. While
  the pane is hidden its frames are throttled: speeds read there mean nothing.
- macOS 26 on an Apple M4 Max (64 GB); Deno's WebGPU sees the GPU headless.
- CachyOS Linux on an RTX 4090 (24 GB), NVIDIA driver 620, Chrome 159; Deno's WebGPU sees the
  GPU headless there too, and `scripts/test.sh` passes. `gh` is signed in as dk-notice.
- `pdftotext` (poppler) to read the papers in `research/papers/`.
