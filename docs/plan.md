# Build plan

What gets built, in order. Each step ends with something the owner can see or try (or a measured
result), committed. This file holds only the work ahead: finished batches, steps and batch-end
checks are in `docs/finished.md`. How each feature works now and why it is built that way (its
"Decisions") is on its page in `docs/features/`; the detail of a step is in its merge commit
(`git log --grep "Step 7"`).

**Status:** two engines since 2026-12-18 (`CLAUDE.md`, "Two engines"). Kettle Lab: steps 0 to
5d done; step 5e is begun (`state.md`), 5f follows it. Kettle: not begun; K1 is its first
experiment (below, "Kettle").

# Part 1 — a boiling kettle

Kettle Lab's plan. One fluid boils on a heated block, its vapor condenses on a cold lid and
drips into a side pocket, as close to real speed as the hardware allows, and every physics test
passes. Tag `v1.0` when done (the "done" list is in `state.md`).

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

Split into sub-steps (recommended, owner OK'd, 2026-12-17): four features, three validation
suites and new drawing are too much for one session, and the column's drawing and its droplets
under gravity were split again at step 5d. 5a (walls and gravity), 5b (contact angle), 5c
(hysteresis) and 5d (walls drawn, the glass column) are done
([walls-and-gravity.md](features/walls-and-gravity.md), [contact-angle.md](features/contact-angle.md),
[renderer.md](features/renderer.md), [app.md](features/app.md)).

#### 5e — Droplets clinging to the glass

Split from 5f (recommended, owner OK'd, 2026-12-17): the investigation below may change the
wall pass, so it gets a session of its own.

- Gravity on in the column, set by a Gravity slider that runs past the point where droplets
  break free (recommended, owner OK'd, 2026-12-17); droplets on the vertical glass held by
  hysteresis, or sliding down when too heavy for it.
- Buoyancy measured from the vapor's density in place of the fluid's mean is built as an option
  and measured in a sealed column; which the column scene uses is the owner's call, asked and
  not yet answered (`state.md`).
- Check that the sealed column survives gravity: step 5a found the vapor condensing under a
  sealed ceiling at g = 6×10⁻⁵ over 90 cells (step 8's note below).
- From step 5d: the column's droplets (volume radius 16) ripen into one in about 16,000 steps
  without gravity, and droplets of radius 13 evaporated in 6,000; droplets that touch merge and
  take the rest ([app.md](features/app.md), "Known limits"). Watching droplets cling needs them
  to last, so their size, number and the window are chosen with that in mind. Each droplet's
  volume is tracked with its position, and the force at which a droplet breaks free is measured
  on a single droplet: one that shrinks is feeding another through the vapor, not sliding
  (ChatGPT's review, 2026-12-17).
- From the same review: a contact angle on a side wall, not only the floor (the column's glass is
  vertical); the sealed column's numbers in step 8's note below; a render test of the surface's
  direction where liquid meets a wall, while clinging droplets are on screen.
- Left to build (the option and the sealed-column suite are on the branch): the scene, with a
  hysteresis window on the glass; a suite for a contact angle on a vertical wall and a single
  droplet held and sliding under gravity; the render test; the `offset_index` rewrite
  (`bugs.md`); the docs, with the sealed column's *proposed* marks in `testing.md` (vapor under
  the ceiling within 1% of the vapor next to the liquid, liquid dp/dz within 1%, at
  g = 3×10⁻⁵ from the vapor's density). In that suite's half-full column the same g pulls the
  liquid about 1.7 times harder from the vapor's density than from the mean.
- An estimate, not measured: a radius-16 droplet on glass with a 70°–110° window weighs about
  3.1 at g = 3×10⁻⁵ against a hold of 3.3–4.0 (1.5–1.8 times Furmidge's 2.2), so it just
  clings; a narrower window (60°–80°, hold about 1.8) lets it slide.

#### 5f — Why droplets cling too hard

- **Why droplets cling too hard** (owner, 2026-12-17; moved here from `ideas.md`): step 5c's
  droplet breaks free at 1.5–1.8 times Furmidge's force, where real drops do at about 0.79–1
  ([contact-angle.md](features/contact-angle.md), "Known limits"). Two suspects from Gemini's
  review (2026-12-17), each to be measured before anything is changed: the wall pass judges the
  angle from a change out from the wall centred 1.5 cells out but a gradient along it 1 cell out
  (`outward_change` and `along_gradient` in `src/sim/wetting.wgsl`); and in the pushed suite the
  vapor carries a push equal and opposite to the droplet's, so in its closed channel it flows
  back past the droplet and may drag on it (rerun the push with ρ_v as the buoyancy reference,
  which leaves the vapor without a force). Qin et al. 2021's averaging over the contact line is
  a third thing to try. Step 5e's `buoyancyReference` option is what the rerun needs.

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
- **The smallest bubble that lasts** (from the review of 2026-12-18): bubbles 12 to 32 cells
  across at three viscosities, how long each lasts and how long it takes to cross the pool. The
  review expects none under about 40 cells to last; this measures it.
- **A bubble in a closed box is on a knife-edge** (Gemini's review and Claude's check,
  2026-12-17). In the planned box the bubble is under 0.1% of the volume, so even if all of it
  condensed the liquid would thin by only 0.006 in density, against the 0.10–0.12 the Laplace
  pressure (2γ/R = 0.0136–0.017 at radius 10–8, γ = 0.068) asks of it. Started at Maxwell's
  liquid density, the liquid stays near p_sat and squeezes the vapor past its spinodal (p 0.0305
  at 0.86 Tc): bubbles of radius 8–10 collapse, larger ones dissolve. Started at the
  Kelvin-shifted densities (liquid near p_sat − 1.06 · 2γ/R), the bubble is in balance but
  unstable: the liquid would need to be about 6–7 times stiffer, or the box about 6–7 times
  smaller, to hold it (the stability ratio 3φ(ρl − ρv)(dp/dρ)_L R / 2γ is 0.15 at radius 8, 0.29
  at 16; it needs to exceed 1). So: start the liquid at the shifted density, measure how fast
  each size shrinks or grows against how long it takes to rise, and keep surface-tension tuning
  ready.
- **How wide the kettle must be** (ChatGPT's review, 2026-12-17). A bubble leaving the heater is
  estimated at 46 cells across at g = 3×10⁻⁵ ([real-speed.md](features/real-speed.md)); step 5d's
  column is 60 cells inside, and this step's bubbles are 16–20. The estimate goes as √(γ/g):
  lowering g to 2×10⁻⁵ for the sealed column (step 8) makes it about 56 cells, tuning the surface
  tension down shrinks it. Once γ and g are settled here, rise one bubble of that size in the
  60-cell column and a wider one (speed, shape, clearance from the walls), so step 8 can choose
  the column's width, or a confined bubble on purpose, from a measurement.
- Also from that review: a drifting droplet at U ≈ 0.05 (Galilean invariance: every two-phase
  check so far is at rest); a viscosity that depends on density, ν(ρ), as an option if the vapor's
  spurious currents limit the liquid's viscosity (no extra memory read, but the CPU copy must
  match).

### 7 — Heat and phase change

- The temperature update chosen in step 1b, a single-field finite-difference update
  (`docs/features/temperature.md`), with its latent-heat term; whether explicit Euler is enough or
  it needs Runge-Kutta, as Li et al. 2015 use. If neither passes, the D3Q7 lattice with a source
  term (Li, Yu & Luo 2022) is the fallback. Conduction through a slab against the exact solution
  (*proposed:* within 1%).
- From Gemini's review (2026-12-17), for the temperature update: the conductive term in
  conservative form, ∇·(λ∇T), so heat flux stays continuous across the 17:1 interface (the
  step-1b kernel is a constant-κ timing stand-in); the advection limit of explicit Euler with
  central differences, |u|² ≤ 2κ, which bubble speeds may exceed; if Runge-Kutta is needed, compare
  finite differences with D3Q7 again by bytes a cell, since step 1b's choice was made on one Euler
  stage. The D3Q7 kernel writes T(t) where the finite-difference one writes T(t + 1): align them
  if D3Q7 is used. The full α'(T) in (∂p/∂T)_ρ, and a floor on T before sqrt(T/Tc).
- The wall's held ψ (hysteresis) is right only at one temperature: hold the wall's density
  instead and work out ψ(ρ, T) each step. Coupling the flow and temperature kernels (shared
  buffers, the temperature's own walls) is designed here, with a test that the JavaScript's
  uniform offsets match the WGSL structs as `Params` grows. Chrome on the M4 Max offers 10
  storage buffers per shader stage (measured 2026-12-17; Deno offers more), and
  `collide_stream.wgsl` already declares 10, so each entry point must stay within 10.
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
  temperatures. Found in step 5a: gravity as buoyancy, −(ρ − ρ̄)g, pushes the vapor
  up, so in a sealed column the vapor's pressure rises with height by (ρ̄ − ρ_v)g a cell; at
  g = 6×10⁻⁵ over 90 cells of vapor it condenses under the ceiling and the run fails
  ([hydrostatic report](validation/hydrostatic.md)). The column's height and g are chosen with
  that in mind; measuring buoyancy from the vapor's density (ρ_v in place of ρ̄), which leaves
  the vapor without a force, is an option to weigh then. Gemini's review (2026-12-17) adds: under
  gravity on the full density, −ρg, the vapor's compression goes, but a 64-cell pool at g = 3×10⁻⁵
  raises the pressure at its bottom enough to move the liquid's spinodal from 0.942 Tc to
  0.957 Tc, close to a 0.96 Tc heater; a pool of about 30–40 cells at g ≈ 2×10⁻⁵ keeps it near
  0.947 Tc. A fixed-temperature heater and lid let the pressure settle as a heat pipe does. Condensate must get back to the pool (an overflow from the side pocket, say), or
  the pool boils dry. The design is settled with the owner at this step.
- From step 5b: a contact angle above about 120° is resolved only on a large enough patch of
  wall (5° off at 135° on a droplet with the volume of a sphere of radius 24, under 2° at 48:
  [contact-angle report](validation/contact-angle.md)). If the heater gets a hydrophobic patch,
  as Li, Yu & Luo 2022 use (130°), check the angle at the kettle's resolution.
- Energy balance (*proposed:* heater input = lid removal + change in stored energy, within 5%).
  Stored energy includes the real-gas part of the internal energy from the Peng-Robinson equation
  (where the latent heat is), not only ρ·cv·T. Bubble departure diameter against its g^-0.5
  scaling and the Fritz correlation.
- The app: heater power, speed, steps per frame, the fraction of real speed and the model-fluid
  note on screen. The app runs in slow motion and says how slow (owner, 2026-12-17). The speed
  control does not stop at real speed: hardware years from now may run faster than real time,
  and the app lets it (owner, 2026-12-17, in place of a cap at real speed agreed earlier that
  day). The frame loop's pacing is designed here: keeping one frame in flight, instead of
  waiting for the GPU every frame, may gain speed (Gemini's review).
- The fraction of real speed is measured on the coupled kettle step (flow, temperature, walls,
  gravity), not on the benchmark's separate rows: a separate 128³ temperature row fits in the
  GPU's cache and reads fast.
- Render tests for a vapor bubble inside the liquid, once bubbles exist.
- Owner asked (2026-12-17), not yet agreed: a record mode that renders the simulation to a video
  that plays at real speed, beside the live app in slow motion (at 5% of real speed, a
  30-second clip takes about 10 minutes to make). Still to settle: whether it belongs in this
  step or the "RTX 4090 and quality" batch; how the file is written without a library (Chrome's
  built-in WebCodecs with a small file-writer of our own, or numbered images for `ffmpeg`; to
  be checked, not yet looked up). Frames would be stamped from simulated time, so the video
  plays at the same speed whatever GPU made it (ChatGPT's review, 2026-12-17).
- The owner sees: the kettle. Tag `v1.0`.

# Kettle — the visual engine

Not begun. The owner's direction for it, and the rules that differ from Kettle Lab's, are in
`CLAUDE.md` ("Two engines"). Why a second engine: Kettle Lab's model cannot hold small bubbles or
droplets (droplets of radius 13 are gone in 6,000 steps), its gravity is capped near 3×10⁻⁵,
which makes bubbles about 46 cells across, and its spurious currents reach 4×10⁻² at viscosity
0.005 ([liquid-vapor-force.md](features/liquid-vapor-force.md),
[real-speed.md](features/real-speed.md)). Reviewed by Claude and by Gemini, 2026-12-18.

**Design** (recommended, with Gemini's changes; owner OK'd, 2026-12-18). Nothing here is
measured yet: every number is an estimate until an experiment replaces it.

- **Grid fluid:** a conservative Allen-Cahn phase-field lattice Boltzmann model: two fluids
  that do not mix, with a tracked boundary 3–4 cells wide, so surface tension, viscosity,
  gravity and density ratio are set independently. Esoteric Pull, the D3Q19 tables, the wall
  mask and the temperature kernel carry over; the collision is rewritten in a pressure-based
  form (Fakhari et al. 2017 or Liang et al. 2018, to be read) and the wall pass for the new
  field.
- **Small bubbles as particles:** born at fixed sites on the heater when the wall there is hot
  enough, taking their heat from the temperature field, pushing on the liquid and pushed by it,
  until they burst at the surface. They become grid bubbles only when merged past about 12
  cells (Gemini's change: promoting each at 8 cells was Claude's first plan).
- **Condensation as a thin film:** a 2D simulation on each glass wall, finer than the 3D grid,
  in which droplets form, merge and run (Zitz et al. 2019's thin-film lattice Boltzmann method
  is one candidate).
- **Renderer:** particles and wall films drawn beside the field, and more surfaces followed a
  ray (10 today).
- **Expected ceilings:** flow stays under about 0.1 cells a step, so a bubble crosses a 60-cell
  pool in about a second or more, slower than a real kettle; the smallest grid bubble is about
  8–12 cells; mass must be held over days (Kettle Lab's drift would be about 5% a day at 1,000
  steps a second).
- **If K1 fails, or the owner finds the motion too slow:** free-surface lattice Boltzmann
  (sharper small bubbles, no simulated vapor), then a pressure-projection solver (real speed,
  shares no simulation code).

### K1 — Does the phase-field core work, and is its motion lively enough?

On a throwaway branch, without heat: density ratio 100, 96×96×192, a 60-cell pool with a free
surface, gravity 1–5×10⁻⁴, viscosity 0.01 or lower (a Smagorinsky eddy viscosity if it helps),
drawn live in the glass view. Pass marks (*proposed* by Claude and Gemini):

- at least 600 steps a second in Chrome on the M4 Max;
- the liquid's volume within 0.1% over 50,000 steps;
- single bubbles 8, 10 and 12 cells across each keep their volume within 5% over a full rise;
- the owner watches it and judges the motion.

### K2 — A plume of particle bubbles

About 100 particle bubbles rising from heater sites into K1's pool, drawn in the glass view;
promoting at 10 cells compared with promoting only on merging.

### Later (outline)

Heat and boiling at the sites; the wall film; the renderer's changes; trays; a long soak (10
million steps, mass within 1%). Settled with the owner after K1 and K2.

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

- **Second fluid** (Kettle Lab). A two-component Peng-Robinson mixture following Peng, Ayala &
  Ayala 2021, checked against a flash calculation (Rachford-Rice) on the CPU written first
  (*proposed:* compositions within 4%). No published model couples this with an energy equation: new ground.
  Alternative, which Gemini's review recommended as the first choice: composition carried as a
  field with the flow (a D3Q7 lattice) that sets the equation of state's mixture constants locally,
  with transfer driven by a conservative chemical-potential flux so the Rayleigh mass balance
  closes. Chosen at the start of that batch.
- **Trays and distillate** (Kettle Lab). Perforated trays, near-total reflux; tray
  compositions over time against McCabe-Thiele on the simulation's own x–y curve, Fenske for
  the minimum stages, the Rayleigh equation for the pot (*proposed:* stage count within ±1).
- **The RTX 4090 and quality.** Grid and speed settings for the 4090; rendering polish.
