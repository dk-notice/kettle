# Build plan

What gets built, in the order it is expected to be built, not by step number. Each step ends
with something the owner can see or try (or a measured result), committed. This file holds only
the work ahead: finished batches, steps and batch-end checks are in `docs/finished.md`. How each
feature works now and why it is built that way (its "Decisions") is on its page in
`docs/features/`; the detail of a step is in its merge commit (`git log --grep "Step 7"`).

**Status:** two engines since 2026-12-18 (`CLAUDE.md`, "Two engines"), and the owner picks one
at the start of each session.

- **Kettle Lab:** steps 0 to 6a and 7a to 7d are done. Step 8, the boiling kettle, is what is
  left of Part 1. Steps 6b, 6c and 7d2 were put off and are built only if step 8 calls for
  them; 7c4 is optional.
- **Kettle:** experiment K1a is done; K1b or K2 is next, the owner's choice (below, "Kettle").

Step numbers are kept as they were (`docs/finished.md` and the commits use them), so they no
longer run in order here (reordered 2026-12-19, owner's request).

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

**Where steps 6 and 7 stand.** Step 6 (bubble rise) was split in three (recommended, owner
OK'd, 2026-12-18). 6a, whether a bubble lasts at all, is done
([still-bubble report](validation/still-bubble.md)); 6b and 6c are below. Step 7 (heat and
phase change) was split in four (recommended, owner OK'd, 2026-12-18): conduction first and on
its own, so a wrong number later points at one cause. Done: 7a, conduction and the
temperature's walls ([conduction report](validation/conduction.md),
[temperature.md](features/temperature.md)); 7b1, the fluid feeling its temperature
([pressure and temperature report](validation/saturation.md),
[heated-fluid.md](features/heated-fluid.md)); 7b2, latent heat
([latent-heat report](validation/latent-heat.md)); 7c1, the false heat round a droplet at
rest ([false-heat report](validation/false-heat.md)); 7c2, evaporation against theory; and
7c3, why droplets evaporate faster than it (both in the
[evaporation report](validation/evaporation.md)); and 7d, bubbles with heat
([heated-bubble report](validation/heated-bubble.md)). 7b was split in two (recommended, owner
OK'd, 2026-12-18), and 7c in four (recommended, owner OK'd, 2026-12-19). 7c4 and 7d2 are
below. What these steps found is under the step it bears on.

## Next: step 8

### 8 — The boiling kettle

Heated block, cold lid, side pocket; boiling starts without scripting once the superheat is
high enough (Li, Yu & Wen 2020). The owner sees: the kettle. Tag `v1.0`.

**Sub-steps 8a to 8d are proposed, not yet agreed** (Claude, 2026-12-19): the owner confirms
or changes them when step 8 starts. What earlier steps found is sorted under the sub-step it
bears on.

#### 8a — Does it boil

A heated block and a cold lid in the sealed column, and a first look at whether boiling starts.

- **A sealed column** differs from the papers, which hold the top at constant pressure: here the
  cold lid sets the pressure, as in a heat pipe, and the pressure moves with the heater and lid
  temperatures. Found in step 5a: gravity as buoyancy, −(ρ − ρ̄)g, pushes the vapor
  up, so in a sealed column the vapor's pressure rises with height by (ρ̄ − ρ_v)g a cell; at
  g = 6×10⁻⁵ over 90 cells of vapor it condenses under the ceiling and the run fails
  ([hydrostatic report](validation/hydrostatic.md)). Measured from the vapor's density (ρ_v in
  place of ρ̄), the vapor feels no force: in step 5e's
  sealed column it stayed even within 0.2% up to g = 6×10⁻⁵
  ([sealed-column report](validation/sealed-column.md)), and the app's glass column uses it
  (recommended, owner OK'd, 2026-12-18). The kettle's vapor density follows the lid's
  temperature, so a fixed ρ_v won't do there: what the reference is in a column with heat is
  settled here. The same g pulls the liquid harder from ρ_v than from the mean (1.7 times in a
  half-full column), so the gravity numbers in this plan, worked out for the mean, are redone.
  Gemini's review (2026-12-17) adds: under
  gravity on the full density, −ρg, the vapor's compression goes, but a 64-cell pool at g = 3×10⁻⁵
  raises the pressure at its bottom enough to move the liquid's spinodal from 0.942 Tc to
  0.957 Tc, close to a 0.96 Tc heater; a pool of about 30–40 cells at g ≈ 2×10⁻⁵ keeps it near
  0.947 Tc. A fixed-temperature heater and lid let the pressure settle as a heat pipe does. The
  design is settled with the owner at this step.
- From step 5f ([hysteresis report](validation/hysteresis.md)): the vapor round a droplet is
  denser than Maxwell's ρ_v (0.447 against 0.380 in the suite's box), so buoyancy from Maxwell's
  ρ_v still pushes it a little, and buoyancy from the mean, in a closed box, drives a wind that
  held a droplet to 1.7 times Furmidge's force where it lets go at 1.2–1.3 without. Whatever the
  kettle's reference is, check what it does to the vapor.
- From steps 6a and 7d ([heated-bubble report](validation/heated-bubble.md)): a bubble that
  leaves the heater enters liquid under a free surface. In liquid at boiling it shrinks, but
  slowly once heat is followed: a 32-cell bubble lasts about nine times its
  estimated rise and a 48-cell one over seventeen, a 20-cell one barely its rise. In liquid
  hotter than boiling it holds at the superheat Laplace's law gives (3% of Tc at 48 cells, 4%
  at 32, 6% at 20), and no liquid exists past 8.2%. So the kettle's bubbles must be large,
  about 32 cells or more, or its pool well above boiling; the heater-sized bubble is estimated
  at 46. Not measured: with gravity, moving, or at a wall.
- **How wide the kettle must be** (ChatGPT's review, 2026-12-17; moved here from 6c). A bubble
  leaving the heater is estimated at 46 cells across at g = 3×10⁻⁵
  ([real-speed.md](features/real-speed.md)); step 5d's column is 60 cells inside, and 6b's
  bubbles are 16–20. The estimate goes as √(γ/g): lowering g to 2×10⁻⁵ for the sealed column
  makes it about 56 cells, tuning the surface tension down (6c) shrinks it. Once γ and g are
  settled, rise one bubble of that size in the 60-cell column and a wider one (speed, shape,
  clearance from the walls), with heat, so the column's width, or a confined bubble on purpose,
  is chosen from a measurement.
- From step 5b: a contact angle above about 120° is resolved only on a large enough patch of
  wall (5° off at 135° on a droplet with the volume of a sphere of radius 24, under 2° at 48:
  [contact-angle report](validation/contact-angle.md)). If the heater gets a hydrophobic patch,
  as Li, Yu & Luo 2022 use (130°), check the angle at the kettle's resolution.
- From step 7a: the temperature's walls are held at a temperature or insulate; glass that
  conducts heat is not built. Whether the kettle's glass needs it is settled here.
- From step 7b1: next to a wall the temperature changes towards, the fluid's density is up to
  0.58% off ([heated-fluid.md](features/heated-fluid.md), "Known limits"). If that disturbs
  boiling at the heater, the wall's ψ needs the temperature's gradient into the wall.

#### 8b — The full loop

Vapor condenses on the lid, drips into the side pocket and gets back to the pool.

- Condensate must get back to the pool (an overflow from the side pocket, say), or the pool
  boils dry.
- From step 5e, not looked into: under gravity the higher of the column's droplets feeds the
  lower through the vapor ([app.md](features/app.md), "Known limits"), which the kettle's
  condensate will do too. The speeds near 1.1×10⁻² seen there at Furmidge's weight match what
  step 5f found on a floor: the fastest flow is at the pushed droplet's own leading surface and
  grows with the push (not checked in the column itself).

#### 8c — The measurements

The kettle against the papers and against its own books.

- Boiling's onset compared with Li et al. 2015.
- From step 7c1 ([false-heat report](validation/false-heat.md)): a droplet at rest warms and
  cools itself by about 1.1% of Tc, a tenth of the superheats at which Li et al. 2015's kettle
  starts to boil, whatever its size or viscosity; a vapor viscosity of its own (0.5/3, built
  as the `vaporViscosity` option) does not lower it. Not measured on a bubble or at a wall,
  where boiling starts: measure it on a bubble at the heater before reading the boiling
  curve's onset, and use the papers' vapor viscosity when comparing with their curve. The
  droplet and its vapor also gain heat from nowhere, 4.5×10⁻⁸ Tc a step in their mean
  temperature (0.45% of Tc in 100,000 steps if it holds): count it in the energy balance
  below. Step 7c2 found that most of that heat goes into evaporating the droplet instead, so the
  mean temperature understates it ([temperature.md](features/temperature.md), "Known limits").
- From step 7b2: next to a wall the latent heat's ∇·u gives the part along the wall 5/12 of
  its weight in place of 1/2 ([temperature.md](features/temperature.md), "Known limits").
  Check latent heat at the heater against a known heat before trusting the boiling curve; an
  exact mirror needs to know which way each wall faces.
- From step 7b2: with one c_v for liquid and vapor the temperature equation keeps no exact
  energy ([temperature.md](features/temperature.md), "Known limits"), so the energy balance
  below closes only as far as that allows: measure it against the heat along the fluid's
  path, as the latent-heat suite's sealed box does, before blaming the kettle.
- Energy balance (*proposed:* heater input = lid removal + change in stored energy, within 5%).
  Stored energy includes the real-gas part of the internal energy from the Peng-Robinson equation
  (where the latent heat is), not only ρ·cv·T. Bubble departure diameter against its g^-0.5
  scaling and the Fritz correlation.
- **Mass over a long run** (recommended, owner OK'd, 2026-12-18): measure the total mass
  through a long boiling run. Round a still droplet it grows by 5.8×10⁻¹⁰ of itself a step in
  float32 ([static droplet report](validation/static-droplet.md)), which would be about 4% in an
  hour at real speed with 1 mm cells if it holds (an extrapolation). Whether it needs a remedy
  is settled here from the measurement; storing each population as its difference from its
  resting value is the usual one (not checked against the code).

#### 8d — The app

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
- Owner asked (2026-12-19), not yet agreed: the picture's size and shape on the page. It is a
  16:10 picture in a column at most 62 rem wide, a default from step 4a that was never
  decided; a tall scene (the glass column) then sits small in a wide picture on a wide
  screen. Recommended: the picture fills the browser window, with the controls over it or
  folded away and a full-screen button. Still to settle: whether the picture's shape follows
  the scene's box (tall for the column) or the window; where the controls and the model-fluid
  note go; the cost, since drawing time grows with the pixels (2.5 ms a frame at 1,954 ×
  1,222 on the M4 Max, step 5d).

## Only if step 8 calls for them

Steps put off because the kettle may not need them. Each says what in step 8 would call for it;
where that line is marked as Claude's suggestion (2026-12-19), the owner has not agreed it.

### 7d2 — The latent heat at a bubble's surface

- **Worth doing** before step 8 only if the kettle's bubbles grow or shrink at rates that look
  wrong: step 7d's results do not depend on it.
- Step 7d measured how long bubbles last and what superheat holds them
  ([heated-bubble report](validation/heated-bubble.md)). Its first try at the droplet's
  account on a bubble did not add up and was taken out: the latent heat taken up for each unit
  of vapor gained came to 0.41 on a growing 32-cell bubble and 0.62 on a condensing one,
  against 0.31 to 0.34 needed. A guess at why, not checked: the sum over the surface takes in
  the liquid's own expansion as it cools or warms, which weighs far more than the vapor's does
  round a droplet. The code is in commit 7bf93a8 (`account`, `divergences`).
- What it was for (from steps 7c2 and 7c3): on a droplet the latent-heat term takes up 12 to
  19% less heat than the evaporation needs, the heat is taken up about a cell and a half
  outside the surface, and the surface runs cold. A bubble is curved the other way: whether the
  term falls short or overshoots there is not known.
- With it, the same sum with the divergence taken from the density's own change, which no
  kernel uses and no paper read so far has tried (`research/phase-change-papers.md`, "Leads").
  In that first try the two differed by 2 to 13%. A kernel that takes it that way is the first
  fix to try if a bubble's term is far off, with the owner's OK: it would move approved numbers.

### 6b — Bubble rise

Step 6 was planned before heat, because it tests a moving interface at low viscosity and the
chosen gravity without the thermal coupling.

- **Worth doing** (Claude's suggestion) if the kettle's bubbles rise at speeds or in shapes that
  look wrong, or if step 8 needs a lower viscosity than has been shown stable on a moving
  bubble.
- **Step 7 was built before this one** (recommended, owner OK'd, 2026-12-18). In the kettle a bubble
  rises under a free surface, where step 6a found it gone in a few hundred steps unless heat
  keeps it open, so a rise in a sealed box says little about the kettle's bubbles.
- Single bubbles of several sizes in a still liquid column, at the fluid's own 0.86 Tc (the fluid
  that will boil), with Δρ in Eo and Mo. Shapes against the spherical, ellipsoidal and
  spherical-cap regimes of Clift, Grace & Weber (skirted and wobbling left out); terminal speed
  against correlations (about ±10%), with Clift's wall correction. The Grace diagram assumes a
  density ratio near 1000 and this fluid's is about 17: how well the regimes hold is part of what
  the report shows, for the engineer to judge.
- **How it is judged** (recommended, owner OK'd, 2026-12-18): terminal speed is a pass mark,
  within ±10% of the correlations with the wall correction; shape is the owner's judgment of
  the report, each bubble shown beside its predicted regime, with no number. The temperature is
  not lowered to raise the density ratio: that would test a different fluid from the one that
  boils. The ratio is expected to cost a few percent (Claude's estimate, not measured: Δρ is
  94% of the liquid's density, and Hadamard–Rybczynski gives a rise about 3% slower if the
  vapor's viscosity is 1/17 of the liquid's). Open again when this step's box and gravity are
  chosen.
- Box sized to fit: bubbles 16–20 cells across in a box 6 diameters wide and 16 tall (the
  published 32-cell bubble in an 8 × 8 × 32-diameter box would be 67 million cells).
- **From step 6a: that box cannot hold a bubble**, and the choice of another is open, to settle
  with the owner in this step's proposal. A bubble at one temperature lasts only sealed in
  liquid, and only with about 2% of the box or more (about 1% at 32 cells): in a cube 3 diameters across, bubbles
  started 20, 24 and 32 cells across stay within 10% of their size; 6 diameters across, none
  does. The planned box gives a bubble under 0.1%. The ways on: a small sealed box, where the
  bubble feels its neighbours across the wrap-round and its own wake; a lower surface tension
  (Li & Luo 2013's tuning, listed under 6c), which loosens the limit; or larger bubbles, which
  tolerate a smaller share. A bubble must start near the model's own balance (liquid at
  Maxwell's density less about 3.2 over the diameter, vapor near 0.23), not at Maxwell's
  densities, or it collapses within 2,000 steps.
- **The lowest stable liquid viscosity is measured here,** on moving bubbles: a static droplet
  can be stable where a moving interface isn't.
- From step 3b ([static droplet report](validation/static-droplet.md)): spurious currents round
  a still droplet grow fast below viscosity 0.1, so the viscosity chosen here needs a
  spurious-current mark from the reviewing engineer.
- **That mark** (recommended, owner OK'd, 2026-12-18): the largest spurious current round a
  still bubble stays under 10% of that bubble's measured rise speed, at the same size and
  viscosity. No published pass mark was found (searched 2026-12-18): Li et al.'s review (arXiv
  1508.00940) says only that spurious currents as large as the flow's own velocities cannot be
  told from it. On step 3b's droplet and an estimated rise of 0.026 for a 46-cell bubble, it
  allows viscosity 0.05 (7%) and not 0.02 (32%). A mark for the heat spurious currents carry
  across an interface is step 7's to propose.
- Claude's estimate (2026-12-18, not measured): at g = 3×10⁻⁵ a 20-cell bubble has Eo ≈ 1, the
  spherical regime only; Eo = 40 at 20 cells needs g ≈ 1×10⁻³ and a rise near 0.1 cells a step.
  Which regimes are in reach is settled in this step's proposal, with the gravity it chooses.

### 6c — The kettle's bubble

- **Worth doing** (Claude's suggestion) if the kettle's bubbles are the wrong size for its
  column, or the vapor's spurious currents limit the liquid's viscosity.
- Surface-tension tuning (Li & Luo 2013), if the bubble sizes call for a surface tension other
  than the one step 3b measures. Moved here from step 3 (recommended, owner OK'd, 2026-12-17):
  Fei et al. 2020 don't use it, so step 3 can reproduce their published numbers as they are.
- The rise of a heater-sized bubble in the column, which was this step's, is now under 8a
  ("How wide the kettle must be").
- Also from ChatGPT's review (2026-12-17): a drifting droplet at U ≈ 0.05 (Galilean
  invariance: every two-phase check so far is at rest); a viscosity that depends on density,
  ν(ρ), as an option if the vapor's spurious currents limit the liquid's viscosity (no extra
  memory read, but the CPU copy must match).

## Optional, any time

### 7c4 — The evaporating droplet on screen

- Step 7c2 built and measured the evaporation without the app (recommended, owner OK'd,
  2026-12-19). Here the app shows it: a droplet shrinking in hot vapor, with the open edge of
  step 7c2 ([heated-fluid.md](features/heated-fluid.md)) or a closed box, to be proposed.
- Droplets evaporate 25 to 65% faster than theory ([evaporation
  report](validation/evaporation.md), which has why): the app's text should not give the rate as
  a real fluid's.
- The owner sees: a droplet evaporating in hot vapor.

# Kettle — the visual engine

Its first experiment, K1a, is done and kept (owner, 2026-12-18). The owner's direction for it, and the rules that differ from Kettle Lab's, are in
`CLAUDE.md` ("Two engines"). Why a second engine: Kettle Lab's model cannot hold small bubbles or
droplets (droplets of radius 13 are gone in 6,000 steps), its gravity is capped near 3×10⁻⁵,
which makes bubbles about 46 cells across, and its spurious currents reach 4×10⁻² at viscosity
0.005 ([liquid-vapor-force.md](features/liquid-vapor-force.md),
[real-speed.md](features/real-speed.md)). Reviewed by Claude and by Gemini, 2026-12-18.

**Design** (recommended, with Gemini's changes; owner OK'd, 2026-12-18). Its numbers
are estimates, except where an experiment below has replaced them.

- **Grid fluid:** a conservative Allen-Cahn phase-field lattice Boltzmann model: two fluids
  that do not mix, with a tracked boundary 3–4 cells wide, so surface tension, viscosity,
  gravity and density ratio are set independently. Esoteric Pull, the D3Q19 tables, the wall
  mask and the temperature kernel carry over; the collision and the wall rule are the model's own (Fakhari et al.
  2017, built in K1a: [phase-field.md](features/phase-field.md)).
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

### K1b — Livelier motion, if wanted

K1 was split in two (recommended, owner OK'd, 2026-12-18). K1a, the phase-field core and the
pool, is done and kept (owner, 2026-12-18): [phase-field.md](features/phase-field.md) has what
was built and measured, [research/phase-field.md](../research/phase-field.md) what the
literature says. Of its pass marks (*proposed* by Claude and Gemini), the liquid's volume and
the small bubbles' volume were met; **speed is not settled** (at least 600 steps a second in
Chrome on the M4 Max: 460 to 640 measured), and the owner's judgment of the motion is open.

K1b, only if the owner finds K1a's motion too slow or dull: a D3Q7 phase lattice for speed,
compared bubble for bubble with D3Q19; lower viscosity, with an eddy viscosity if it helps; a
deeper pool or a stream of bubbles, so wakes can set bubbles wobbling.

From K1a, for the rest of Kettle's design:

- The gas compresses, far more than a real gas at these pressures: gravity can only be applied
  as buoyancy from a reference that leaves a resting pool without pressure, and bubbles swell
  and shrink with each other. The design's "gravity is set independently" holds only within
  that.
- Flow near 0.1 cells a step is the limit: in a pool 48 cells wide, 20-cell bubbles failed at
  viscosity 0.003 and gravity 3×10⁻⁴.
- One bubble released in a 60-cell pool surfaces before it could wobble (Tripathi et al. 2015).
- Kettle Lab's cascaded collision is not used: Mitchell et al. 2021 found it unstable for this
  model.

### K2 — A plume of particle bubbles

About 100 particle bubbles rising from heater sites into K1's pool, drawn in the glass view;
promoting at 10 cells compared with promoting only on merging.

### Later (outline)

Heat and boiling at the sites; the wall film; the renderer's changes; trays; a long soak (10
million steps, mass within 1%). Settled with the owner after K1 and K2.

# Part 2 — improving a working version

## Later batches (outline)

The batches after the current one are outlines: before starting each, re-read it with the
owner after they've used the result, and adjust.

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

## How batches work

Keep this; adjust with the owner.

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
details, and leaves that file).
