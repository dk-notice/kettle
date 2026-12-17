# State

Updated: 2026-12-16 (step 1a done)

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

- Part 1 (a boiling kettle). Step 1 was split in two (recommended, owner OK'd, 2026-12-16):
  1a (page, server, commands, the two collide-and-stream kernels) is done; **1b next**: the force
  pass, temperature updates, 16-bit storage, choosing a streaming scheme, the real-speed table
  (`docs/plan.md`). Start it with `/next-step`.
- Speed so far, Chrome on the M4 Max: about 3,000 MLUPS (two-buffer) and 2,300 (Esoteric Pull) on
  128³–256³; Deno's WebGPU about half that. The budget estimate in `docs/plan.md` assumed less.
- Research done before step 0 is in `research/`; 16 of 17 papers are in `research/papers/`
  (local only). Missing: Yang et al. 2020, needed by step 5.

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
- Gravity as buoyancy, −(ρ − ρ̄)g, with lattice gravity near 2–4×10⁻⁵ so hydrostatic pressure stays
  below the vapor pressure (recommended, owner OK'd, 2026-12-16).
- Tests are the owner's check on the physics; an engineer reviews the validation reports and
  approves the pass marks (owner, 2026-12-16).
- Browsers: Chrome only, on macOS and on Windows (RTX 4090, checked by hand). Safari is not a
  target: its WebGPU has had several bugs in the owner's earlier projects (owner, 2026-12-16).
- MIT licence, public repository (owner, 2026-12-16).

### Rules a step in any area can break

- The D3Q19 direction order (opposite pairs, `src/physics/d3q19.js`) is what Esoteric Pull relies
  on: `tests/collide_stream_test.js`.
- The server serves only `web/` and `src/` on 127.0.0.1: `tests/serve_test.js`.
- Speed numbers for decisions come from the browser, not Deno (about 2× apart on the same GPU).

### Owner decided: ask before changing

- No libraries or third-party code (owner, 2026-12-16): `CLAUDE.md`, "Architecture".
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

- Real speed: the revised estimate is roughly 0.1–0.3× real speed on the M4 Max (`docs/plan.md`,
  step 1b); 1a's measured ~3,000 MLUPS suggests the upper end. Whether real speed stays the aim, and the grid, cell size and gravity, are decided with
  the owner after step 1 measures it.
- The engineer's approval of the *proposed* pass marks (`docs/plan.md`, `research/validation.md`),
  ideally before step 2.
- The column's proportions, how condensate returns to the pool, and the side pocket's shape: at
  step 8.

## Known limits

- The fluid is a model fluid: liquid about 17 times denser than vapor at 0.86 Tc, and more viscous
  than water. Bubbles are centimetres across, set by the lattice gravity the hydrostatic limit
  allows (`docs/plan.md`, step 1).

## Workflow changes to upstream

Changes to how we work that aren't specific to this project, to copy back into
`dk-notice/claude-project-template`. Delete a line once it's been copied.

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

- Deno 2.9.8 (`brew install deno`), Python 3 for the workflow scripts, `gh` for GitHub.
- The desktop app's built-in browser has WebGPU with timestamps; it opens the local page through
  `preview_start` with the URL (plain navigation to 127.0.0.1 was refused).
- macOS 26 on an Apple M4 Max (64 GB); Deno's WebGPU sees the GPU headless.
- `pdftotext` (poppler) to read the papers in `research/papers/`.
