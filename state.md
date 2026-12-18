# State

Updated: 2026-12-17 (step 5c done)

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

- Part 1 (a boiling kettle). Steps 1a to 5c are done; **step 5d next**: the glass column and
  block drawn (`docs/plan.md`; step 5 is split into 5a–5d). Start it with `/next-step`.
- Step 5c: contact-angle hysteresis by Zhang et al. 2024's rule (a wall cell keeps its ψ while
  the interface meets it inside the window), after two rules that let a pushed droplet slide at
  any push (`docs/features/contact-angle.md`, "Decisions"). A droplet holds still in its window,
  settles at the window's ends within 1.4°, and breaks free between 1.5 and 1.8 times
  Furmidge's force: about twice as hard as real drops (0.79–1), a finding for the engineer and
  an idea in `docs/ideas.md`. Gravity now takes a vector. The app has a "Pushed along a floor"
  scene with a push slider (owner chose the slider, 2026-12-17).
- Step 5b: a contact angle per solid cell; 135° is marked on a droplet twice the size (owner
  OK'd, 2026-12-17; `docs/features/contact-angle.md`).
- Step 5a: bounce-back walls and gravity as buoyancy; Poiseuille within 0.06% and a hydrostatic pool within 0.02%
  (`docs/features/walls-and-gravity.md`). Finding for step 8, noted there in `docs/plan.md`:
  buoyancy pushes the vapor up and compresses it under a sealed column's ceiling (at
  g = 6×10⁻⁵ over 90 cells of vapor it condenses and the run fails).
- The column is square in cross-section (owner, 2026-12-17): flat, axis-aligned walls.
- Steps 4a and 4b: the app page shows the simulated droplet live as clear glass lit by a studio
  photograph, with an orbit camera and shaded, normals, depth and thickness debug views; the
  benchmark has its own page (`docs/features/renderer.md`, `app.md`). Runs without errors in
  Chrome on the RTX 4090 under Linux (owner, 2026-12-17).
- The studio photograph is "Studio Small 09", as in the owner's Lepine and Antikythera (owner,
  2026-12-17). Step 5d compares it by eye with "Monochrome Studio 02" on the glass column
  (`docs/plan.md`). Whether a column of clear boiling liquid needs a lighter backdrop than the
  flat dark gray is to be judged at step 8, with bubbles on screen.
- Claude may read and use the code of the owner's Foldscape, Lepine and Antikythera projects
  (owner, 2026-12-17); what is taken is credited in `ASSETS.md`.
- Step 2a: the cascaded collision is the simulation's collision, at BGK's speed in Chrome.
- Step 2b: Peng-Robinson and the Maxwell construction on the CPU match the papers at 0.86 Tc
  (ρl 6.499, ρv 0.3796, p_sat 0.01849); the coexistence curve is in the validation report
  (`docs/features/equation-of-state.md`).
- Step 3a: the liquid-vapor force is the real one (Peng-Robinson ψ with the consistency term),
  and a flat slab settles at Maxwell's densities at 0.86 Tc (liquid −0.002%, vapor −0.19%) with
  σ = 0.111, not Fei et al. 2020's 0.102 (`docs/features/liquid-vapor-force.md`).
- Step 3b: surface tension 0.068; three findings for later steps under "Known limits" in
  `docs/features/liquid-vapor-force.md` (mass drift, small droplets evaporate, spurious currents
  grow below viscosity 0.1; step 6 picks the viscosity).
- Step 8 has an "Owner asked, not yet agreed" line: a record mode that renders a real-speed
  video (`docs/plan.md`). Agreed for step 8 on 2026-12-17: the speed control stops at real speed.
- A one-slide status deck exists as a private artifact of the owner's (made 2026-12-17). Its
  droplet is a diagram: swap in a real screenshot when the owner next wants slides.
- Real speed at 128³: about 5% on the M4 Max, 9% on the RTX 4090 under Linux (about 1.8 times,
  measured 2026-12-17; `docs/features/real-speed.md`); what to aim for is an open question below.
- The app is online at <https://dk-notice.github.io/kettle/> (GitHub Pages from `main`), for
  trying on other hardware.
  Every push to `main` republishes it within minutes, so `main` is what visitors see. Tried by
  the owner on an iPhone 18 Pro (Safari, not a target): the app runs; the benchmark page stalls
  (`docs/bugs.md`).
- Research done before step 0 is in `research/`; the papers are in `research/papers/` (local
  only). Yang et al. 2020 is still missing and no longer needed; Zhang et al. 2024, the rule
  step 5c uses, was added. The folder also holds two identical copies of Peng, Zhang & Wu 2025
  (`Study_on_Spontaneous_Capillary*.pdf`), downloaded by mistake: the owner may delete them.

**Part 1 is done when** (recommended, owner OK'd, 2026-12-16):
- in Chrome on the M4 Max, the kettle boils on the heated block, vapor condenses on
  the cold lid and drips into the side pocket, all from the simulated fields;
- the app shows how its speed compares with real speed;
- every physics validation suite through step 8 passes with pass marks the engineer reviewing the
  physics has approved.

## Decisions that steer future work

Only what a step in any area must respect, one line each, with who decided and when.

### Project

- Physics at real speed is the aim; if the M4 Max and RTX 4090 can't reach it, a hosted GPU may be
  considered (owner, 2026-12-16). Note: WebGPU runs on the viewer's GPU, so a hosted GPU means a
  different app (headless simulation, streamed picture).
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
- A droplet or bubble needs enough mass for its box: in a 160³ box, droplets started at radius
  26 or less evaporated completely (`docs/features/liquid-vapor-force.md`, "Known limits").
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
- `scripts/test.sh validation` now takes about fourteen minutes (the static droplet's 160³
  boxes and the contact angle's droplets); run it in the background, and don't edit `src/` while
  it runs: each suite reads the shader files as it starts.
- Speed numbers for decisions come from Chrome, where the app runs (Deno now agrees within a few
  percent on the M4 Max, but was 2× slower before the code was unrolled).
- The studio photograph is loaded as plain floats the project converted itself
  (`scripts/convert-studio.swift`); the page decodes no image format (`CLAUDE.md`, "Exposure").
  Another photograph is converted the same way and listed in `ASSETS.md`.
- The renderer reads the simulation's flow field and never writes it; its debug views carry
  numbers the tests read back (`tests/render_test.js`), so a change to their encoding changes
  the tests too.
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

## Open questions

- Real speed: measured at a few percent of real speed on the M4 Max for a grid big enough to boil
  in (`docs/features/real-speed.md`). Whether real speed stays the aim (or the app runs in slow
  motion and says how slow), and the grid, cell size and gravity: the owner decides from the table.
  Recommended (2026-12-16): slow motion with the fraction of real speed on screen (about 5% at
  128³), grid and cell size picked at step 8 once the column's shape is settled; a hosted GPU
  would gain a few times, not the ~20 needed. The owner's video idea (step 8 in `docs/plan.md`)
  bears on this.
- The engineer's approval of the *proposed* pass marks (`docs/plan.md`, `research/validation.md`;
  steps 2a to 5c's in `docs/testing.md`) and a read of the report, `docs/validation/`. Step
  3b's page has three findings for them, and two marks set there with the owner's OK
  (2026-12-17): mass within 2×10⁻⁴ over 100,000 steps, in place of a guessed 1×10⁻⁶, and the
  Laplace fit's surface of tension within 3 cells of the measured radius.
  Step 5c's report has one: the droplet holds about twice as hard as real drops. Its sliding
  mark is 3 times Furmidge's force, not the 2 times proposed when the step was agreed, since it
  breaks free between 1.5 and 1.8 (owner's call, asked at the end of step 5c).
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
