# Build plan

What gets built, in order. Each step ends with something the owner can see or try (or a measured
result), committed. This file holds only the work ahead: finished batches, steps and batch-end
checks are in `docs/finished.md`. How each feature works now and why it is built that way (its
"Decisions") is on its page in `docs/features/`; the detail of a step is in its merge commit
(`git log --grep "Step 7"`).

**Status:** steps 0 to 4b done; step 5a is next.

# Part 1 — a boiling kettle

One fluid boils on a heated block, its vapor condenses on a cold lid and drips into a side pocket,
as close to real speed as the hardware allows, and every physics test passes. Tag `v1.0` when
done (the "done" list is in `state.md`).

Throughout, each step:
- runs the same WGSL in the browser and in the tests;
- checks each GPU kernel against a slow CPU copy (`src/reference/`) on a tiny grid. The CPU copy
  rounds to float32 (`Math.fround`), but the GPU may fuse operations and its maths functions
  differ, so the match is to a relative tolerance of about 10⁻⁵ per step, not bit for bit;
- writes its validation numbers and plots (SVG drawn by our own code) to a report page an engineer
  can read without running anything.

Pass marks marked *proposed* come from `research/validation.md` and are for the engineer
reviewing the physics to approve. Until then, steps are built and tested with the proposed marks,
and the report labels them proposed (recommended, owner OK'd, 2026-12-16). Sources are in `research/`. The plan
was reviewed by Gemini on 2026-12-16; the changes it led to are in this version.

### 5 — Walls, gravity, contact angle, hysteresis

Split into four sub-steps (recommended, owner OK'd, 2026-12-17): four features, three
validation suites and new drawing are too much for one session.

#### 5a — Walls and gravity

- Bounce-back walls: a solid/fluid marker per cell. Next to two-phase fluid a wall acts as a
  neutral (about 90°) surface until 5b. The benchmark measures what reading the marker costs.
- Gravity as buoyancy, −(ρ − ρ̄)g, as the boiling papers apply it. The hydrostatic test checks
  what that force gives: dp/dz = −(ρ − ρ̄)g in a still liquid pool under its vapor, between a
  floor and a ceiling (*proposed:* within 1%).
- Force-driven Poiseuille flow between two walls: the velocity profile against the exact
  parabola, with no slip at the walls (*proposed:* within 1%). Moved here from step 2, which has
  no walls (recommended, owner OK'd, 2026-12-16). Fei et al. 2020's third-moment rate (1.2)
  puts a bounce-back wall slightly off halfway; the report shows by how much.
- The owner sees: two new report pages, and benchmark rows with walls.

#### 5b — Contact angle

- Contact angle by the geometric method, at three angles (e.g. 45°, 90°, 135°), measured with the
  spherical-cap fit without gravity (*proposed:* within 3°).
- Open question for the owner: the column's cross-section, square (flat walls, exact angles) or
  round (a staircase of cells, where droplets slide spuriously and the angle needs a curved-wall
  method). Recommended: square. Settle before 5b is built.
- The owner sees: droplets sitting on a floor at the three angles.

#### 5c — Hysteresis

- Hysteresis window (θR, θA) (Ding & Spelt; Wang, Huang & Lu 2013; adapted to pseudopotential as
  in Yang et al. 2020 and Qin et al. 2021): a droplet under a sideways force stays pinned below
  the force Furmidge's relation gives and slides above it. Yang et al. 2020 is still missing;
  Qin et al. 2021 and Wang, Huang & Lu 2013 are enough to build from.

#### 5d — The column drawn

- The glass column and metal block drawn; droplets clinging to the glass.
- With the column on screen, compare studio photographs by eye with the owner: the one in use
  against "Monochrome Studio 02" (Poly Haven, CC0), whose tall strip lights may suit a tall
  cylinder ([renderer.md](features/renderer.md), "Decisions").

### 6 — Bubble rise

Before heat, because it tests a moving interface at low viscosity and the chosen gravity without
the thermal coupling.

- Single bubbles of several sizes in a still liquid column, at the fluid's own 0.86 Tc (the fluid
  that will boil), with Δρ in Eo and Mo. Shapes against the spherical, ellipsoidal and
  spherical-cap regimes of Clift, Grace & Weber (skirted and wobbling left out); terminal speed
  against correlations (about ±10%), with Clift's wall correction. The Grace diagram assumes a
  density ratio near 1000 and this fluid's is about 17: how well the regimes hold is part of what
  the report shows, for the engineer to judge.
- Box sized to fit: bubbles 16–20 cells across in a box 6 diameters wide and 16 tall (the
  published 32-cell bubble in an 8 × 8 × 32-diameter box would be 67 million cells).
- Surface-tension tuning (Li & Luo 2013), if the bubble sizes call for a surface tension other
  than the one step 3b measures. Moved here from step 3 (recommended, owner OK'd, 2026-12-17):
  Fei et al. 2020 don't use it, so step 3 can reproduce their published numbers as they are.
- **The lowest stable liquid viscosity is measured here,** on moving bubbles: a static droplet
  can be stable where a moving interface isn't.
- From step 3b ([static droplet report](validation/static-droplet.md)): spurious currents round
  a still droplet grow fast below viscosity 0.1, so the viscosity chosen here needs a
  spurious-current mark from the reviewing engineer; and the vapor round a small droplet is far
  denser than thermodynamics predicts, so check that the bubbles used here (16–20 cells across)
  hold their size.

### 7 — Heat and phase change

- The temperature update chosen in step 1b, a single-field finite-difference update
  (`docs/features/temperature.md`), with its latent-heat term; whether explicit Euler is enough or
  it needs Runge-Kutta, as Li et al. 2015 use. If neither passes, the D3Q7 lattice with a source
  term (Li, Yu & Luo 2022) is the fallback. Conduction through a slab against the exact solution
  (*proposed:* within 1%).
- Saturation pressure against temperature, against the equation of state; latent heat against
  Clausius-Clapeyron.
- D² law: an evaporating droplet, the fitted slope compared with theory, not only the straight
  line.
- The owner sees: a droplet evaporating in hot vapor.

### 8 — The boiling kettle

- Heated block, cold lid, side pocket; boiling starts without scripting once the superheat is
  high enough (Li, Yu & Wen 2020); onset compared with Li et al. 2015.
- **A sealed column** differs from the papers, which hold the top at constant pressure: here the
  cold lid sets the pressure, as in a heat pipe, and the pressure moves with the heater and lid
  temperatures. Condensate must get back to the pool (an overflow from the side pocket, say), or
  the pool boils dry. The design is settled with the owner at this step.
- Energy balance (*proposed:* heater input = lid removal + change in stored energy, within 5%).
  Stored energy includes the real-gas part of the internal energy from the Peng-Robinson equation
  (where the latent heat is), not only ρ·cv·T. Bubble departure diameter against its g^-0.5
  scaling and the Fritz correlation.
- The app: heater power, speed, steps per frame, the fraction of real speed and the model-fluid
  note on screen. The speed control stops at real speed: on hardware fast enough to go past it,
  the app holds one second on screen to one second of physics and doesn't fast-forward
  (recommended, owner OK'd, 2026-12-17).
- Owner asked (2026-12-17), not yet agreed: a record mode that renders the simulation to a video
  that plays at real speed, beside the live app in slow motion (at 5% of real speed, a
  30-second clip takes about 10 minutes to make). Still to settle: whether it belongs in this
  step or the "RTX 4090 and quality" batch; how the file is written without a library (Chrome's
  built-in WebCodecs with a small file-writer of our own, or numbered images for `ffmpeg`; to
  be checked, not yet looked up); and whether it settles the open real-speed question in
  `state.md`.
- The owner sees: the kettle. Tag `v1.0`.

# Part 2 — improving a working version

How it works (keep this; adjust with the owner):
- **Batches:** work in themed batches of 3–5 steps, chosen with the owner from `docs/ideas.md`
  and written here before they're built. Finish a batch, the owner uses the result for a while,
  then re-read the next batch's outline with them and adjust it. Step numbers carry on from
  Part 1.
- **Kinds of session:** feature steps, bugs and a cleanup every few steps run through
  `/next-step` ("Kind of session"); tweaks and small bugs run through `/light-step`.
- **Versions:** tag `main` at the end of each batch (`v1.1`, `v1.2`, …).
- **End of a batch:** before tagging, the batch-end checks in `docs/howto.md`. What each found is
  noted under "Batch-end checks" in `docs/finished.md`, and the batch gets a row in its
  "Finished batches".
- Start a step's session with `/next-step`.

Batches are chosen from the owner's wishes and `docs/ideas.md` (a chosen idea moves here with its
details, and leaves that file). The batches after the current one are outlines: before starting
each, re-read it with the owner after they've used the result, and adjust.

## Later batches (outline)

- **Second fluid.** A two-component Peng-Robinson mixture following Peng, Ayala & Ayala 2021,
  checked against a flash calculation (Rachford-Rice) on the CPU written first (*proposed:*
  compositions within 4%). No published model couples this with an energy equation: new ground.
  Alternative, which Gemini's review recommended as the first choice: composition carried as a
  field with the flow (a D3Q7 lattice) that sets the equation of state's mixture constants locally,
  with transfer driven by a conservative chemical-potential flux so the Rayleigh mass balance
  closes. Chosen at the start of that batch.
- **Trays and distillate.** Perforated trays, near-total reflux; tray compositions over time
  against McCabe-Thiele on the simulation's own x–y curve, Fenske for the minimum stages, the
  Rayleigh equation for the pot (*proposed:* stage count within ±1).
- **The RTX 4090 and quality.** Grid and speed settings for the 4090; rendering polish.
