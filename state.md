# State

Updated: 2026-12-18 (Kettle's K1a built on a branch, waiting for the owner's judgment)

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
- **Kettle's experiment K1a is built on the branch `k1-phase-field`, not merged** (the main
  checkout is on it): a phase-field fluid and a pool with rising bubbles, the app's last scene
  (`docs/features/phase-field.md`). Two of its three number marks are met, speed is not
  settled, and the owner has yet to watch it and say whether it is kept. If kept, it still
  needs its review and fact-check before merging; if dropped, the branch is tagged and the
  findings in `docs/plan.md` and `research/phase-field.md` go to `main` on their own.
- Part 1 (a boiling kettle). Steps 1a to 6a are done; **step 6b is next** (bubble rise:
  `docs/plan.md`), or step 7 ("Open questions").
- Step 6 is split into 6a, 6b and 6c (recommended, owner OK'd, 2026-12-18). Step 6a: does a
  bubble last? Only sealed in liquid, with about 2% of the box or more (1% at 32 cells); under a free surface,
  as in the kettle's pool, every bubble from 12 to 64 cells is gone in 75 to 950 steps
  (`docs/features/liquid-vapor-force.md`). The box planned for 6b cannot hold a bubble
  (`docs/plan.md`, 6b).
- Step 5f: why droplets cling too hard (`docs/features/contact-angle.md`; what is left,
  `docs/ideas.md`).
- Step 5e: the glass column's droplets cling and run down under a Gravity slider
  (`docs/features/app.md`); its findings are carried to step 8 in `docs/plan.md`. Not yet
  checked by the owner in Chrome on the RTX 4090, nor step 5d's walls.
- The column is square in cross-section (owner, 2026-12-17): flat, axis-aligned walls.
- Steps 4a and 4b: the live app page and the glass look (`docs/features/renderer.md`,
  `app.md`); ran without errors in Chrome on the RTX 4090 under Linux (owner, 2026-12-17).
- The studio photograph is "Monochrome Studio 02" (owner, 2026-12-17; `ASSETS.md`). Whether
  boiling liquid needs a lighter backdrop than the flat dark gray is judged at step 8.
- Claude may read and use the code of the owner's Foldscape, Lepine and Antikythera projects
  (owner, 2026-12-17); what is taken is credited in `ASSETS.md`.
- Step 8 has an "Owner asked, not yet agreed" line: a record mode that renders a real-speed
  video (`docs/plan.md`).
- A one-slide status deck exists as a private artifact of the owner's (made 2026-12-17). Its
  droplet is a diagram: swap in a real screenshot when the owner next wants slides.
- Real speed at 128³: about 5% on the M4 Max, 9% on the RTX 4090
  (`docs/features/real-speed.md`).
- The app is online at <https://dk-notice.github.io/kettle/> (GitHub Pages from `main`), for
  trying on other hardware.
  Every push to `main` republishes it within minutes, so `main` is what visitors see.
- Research done before step 0 is in `research/`; the papers are in `research/papers/` (local
  only; the list is `research/README.md`). The folder also holds two identical copies of Peng,
  Zhang & Wu 2025 (`Study_on_Spontaneous_Capillary*.pdf`), downloaded by mistake: the owner
  may delete them.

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
  in the report until the engineer approves them (recommended, owner OK'd, 2026-12-16).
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
- With a hysteresis window, a solid cell keeps its ψ between steps in its own entry of the ψ
  buffer: the density pass must never write solid cells' ψ, and `upload()`/`fillRest()` reset it
  to −1 (`src/sim/wetting.wgsl`; `tests/collide_stream_test.js` catches a lost hold).
- A droplet that hysteresis holds must be settled first: from its starting profile it loses
  liquid and flattens to θR (`docs/features/contact-angle.md`, "Known limits").
- `scripts/test.sh validation` now takes about twenty-four minutes (the static droplet's 160³
  boxes, the contact angle's droplets, the still bubbles and the clinging droplet's); run it in
  the background,
  and don't edit `src/` while it runs: each suite reads the shader files as it starts.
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

- K1a: kept or dropped, and whether its motion calls for K1b (`docs/plan.md`, K1).
- Kettle will draw particles and wall films, simulated but not grid fields: does "everything
  on screen comes from the simulation's fields" become "the simulation's state" for Kettle?
- Which comes next, step 6b or step 7 (Claude's suggestion, 2026-12-18, not yet agreed: step
  7). Step 6a found that a bubble under a free surface lasts only if heat keeps it open, so a
  rise measured without heat, in a small sealed box, says little about the kettle's bubbles.
  And what box 6b uses, if it is built (`docs/plan.md`, 6b).
- The grid, cell size and gravity: picked at step 8 once the column's shape is settled, from
  `docs/features/real-speed.md`'s table.
- The engineer's approval of the *proposed* pass marks (`docs/plan.md`, `research/validation.md`;
  steps 2a to 5c's in `docs/testing.md`) and a read of the report, `docs/validation/`. Step
  3b's page has three findings for them, and two marks set there with the owner's OK
  (2026-12-17): mass within 2×10⁻⁴ over 100,000 steps, in place of a guessed 1×10⁻⁶, and the
  Laplace fit's surface of tension within 3 cells of the measured radius.
  The hysteresis report has one (steps 5c and 5f): without a wind in the vapor the droplet
  breaks free at 1.2–1.3 times Furmidge's force, somewhat harder than real drops, though it
  meets the marks agreed for the step (held at half Furmidge's force, sliding at twice it).
  Step 5e adds the sealed column's and the clinging droplet's marks, proposed by Claude
  (`docs/testing.md`). Step 6a adds the still bubble's mark and three findings: bubbles need a
  sealed box, none lasts under a free surface, and the liquid round a bubble is stretched more
  than thermodynamics predicts (`docs/validation/still-bubble.md`).
  Also to ask them (recommended, owner OK'd, 2026-12-17): the report shows the measured value
  beside each proposed mark; do they want tighter regression guards beside the marks too, as
  Gemini's review suggested?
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
