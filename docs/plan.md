# Build plan

What gets built, in the order it is expected to be built, not by step number. Each step ends
with something the owner can see or try (or a measured result), committed. This file holds only
the work ahead: finished batches, steps and batch-end checks are in `docs/finished.md`. How each
feature works now and why it is built that way (its "Decisions") is on its page in
`docs/features/`; the detail of a step is in its merge commit (`git log --grep "Step 7"`).

**Status:** two engines since 2026-12-18 (`CLAUDE.md`, "Two engines"), and the owner picks one
at the start of each session. The order below was agreed on 2026-12-20 (recommended, after a
second opinion from Gemini and ChatGPT Astra; owner OK'd), with steps 6b and 6c dropped and 7d2
folded into the energy trial.

- **On the iPhone:** the app was made usable on an iPhone in a light session (2026-12-20). Each
  step is also tried on the owner's iPhone 18 Pro, in Safari.
- **Kettle Lab:** steps 0 to 6a, 7a to 7d and 8 are done. Next: the end of Part 1 and `v1.0`;
  then one small energy trial; then Lab rests. Lab's end needs the RTX 4090 and the owner's review
  of the reports, Fun's steps don't: the two engines can take turns.
- **Kettle Fun:** K1, K1b, K2a, K3 and K4 are done, and the aids for checking on the phone (2026-12-20).
  Next, in order: K5, a livelier boil (K5a, then K5b); K6, touching the liquid; K7, a lava lamp; K8, bubble sounds. K2b waits under
  "Later".

Step numbers are kept as they were (`docs/finished.md` and the commits use them), so they no
longer run in order here (reordered 2026-12-19, owner's request).

# Part 1 — a boiling kettle

Kettle Lab's plan. One fluid boils on a heated block, its vapor condenses on a cold roof and
runs into a side pocket, as close to real speed as the hardware allows, and every physics test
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
([still-bubble report](validation/still-bubble.md)); 6b and 6c were dropped (2026-12-20). Step 7 (heat and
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
OK'd, 2026-12-18), and 7c in four (recommended, owner OK'd, 2026-12-19). 7c4 is below, and 7d2 is folded
into the energy trial. What these steps found is under the step it bears on.

## Next: the end of Part 1 and `v1.0`

In a session of its own: the batch-end checks (`docs/howto.md`), every validation suite on the RTX
4090, the owner's review of the pass marks still *proposed* (`state.md`, "Open questions"), and
the `v1.0` tag.

- Steps 6b and 6c are dropped (recommended, owner OK'd, 2026-12-20): step 8 was finished without
  them (`docs/ideas.md`, "Not taken", says where their findings are). Step 7d2 is folded into the
  energy trial below.
- The heat's goal was 5% and the kettle misses it: 15% was taken as the mark after the result was
  seen ([heat-and-mass report](validation/heat-and-mass.md)). `v1.0` keeps 15% as the check
  against getting worse, and says plainly that 5% is a goal not met (Astra's review, 2026-12-20).
- The still-bubble and heated-bubble reports name step 6b as what measures a moving bubble
  (their text is written by `tests/validation/still_bubble_test.js` and `heated_bubble_test.js`):
  reword it there before this step's suite run, so the reports it writes are current.

### What step 8 left for later

Step 8 is done ([kettle.md](features/kettle.md), [app.md](features/app.md); its sub-steps are in
[finished.md](finished.md)).

From step 8a, for any later change to the kettle ([kettle.md](features/kettle.md), "Known limits"):

- The kettle makes one large bubble about every 60,000 steps, and only with the block at the
  critical temperature (14% of Tc above boiling; at 13% vapor forms, and whether it leaves is not measured). Accepted for this engine (recommended, owner
  OK'd, 2026-12-19).
- The column is 60 cells wide inside and its pool 100 deep: twice as wide, no
  bubble leaves the block; half as deep, the vapor bursts through the surface while still on it. A change to either is checked against the first-boil suite.
- Not measured in 8a: the rise of a bubble of the size estimated for the heater, about 46 cells
  at this gravity ([real-speed.md](features/real-speed.md)), in this column and a wider one.
  8a's bubbles were 17 to 19 cells when first seen clear of the block, and shrank. A pool at
  boiling shrinks a bubble; one 32 cells across holds only in liquid 4% of Tc hotter than
  boiling, one of 20 cells at 6% ([heated-bubble report](validation/heated-bubble.md)).
- A deep pool's weight works against a hot block (Gemini's review, 2026-12-17, worked out for
  gravity on the full density, not measured): 64 cells at g = 3×10⁻⁵ move the temperature past
  which no liquid exists, at the pool's bottom, from 0.942 Tc to 0.957 Tc. 8a's pool is 100
  deep. To weigh when the pool's depth or the gravity changes.
- The column's pressure climbs as it runs (the vapor's density by a tenth in 240,000 steps):
  the lid takes heat out more slowly than the block puts it in. In the app's kettle it climbs until
  the pool has warmed through ([heat-and-mass report](validation/heat-and-mass.md)).
- Gravity is buoyancy from the density of vapor at the lid's temperature, which keeps the
  vapor even while the lid is held at one temperature. A lid whose temperature changes needs
  the question asked again.

## After `v1.0`: the energy trial

One small trial step, after the tag: whether another way of carrying heat closes the kettle's heat
surplus. If none of the three below does, Kettle Lab keeps its errors stated and rests; the second
fluid and the trays (Part 2) wait until the surplus is understood.

- **What it compares,** on one droplet and one closed box, before another full kettle run:
  1. today's temperature update;
  2. the same with ∇·u taken from the density's own change, which no kernel uses and no paper
     read so far has tried (`research/phase-change-papers.md`, "Leads");
  3. the fluid's internal energy carried from cell to cell (below).
- **First,** whether sampling the walls' heat more finely changes the measured surplus (Astra's
  review, 2026-12-20): the roof alone takes out 107% of the heat in, before what is stored.
- **Conserve energy in place of the temperature equation** (owner asked to note it, 2026-12-19;
  advice from a side session and Google's AI). Carry the fluid's internal energy ρe(ρ, T) from
  cell to cell, so that what leaves one enters the next, and work T back out of it each step. e
  is `internalEnergy` in `src/physics/peng_robinson.js`; at a fixed density it rises with T, so T
  has one answer and a few Newton steps should find it. It might close the kettle's heat account:
  in trials of 1.5 million steps the heat leaving through the roof and the heat stored came to 10
  to 12% more than the block gave from step 1,000,000, the largest surplus where vapor condenses
  near the roof (step 8c1).
  - Not cured by it, probably: the false heat of a droplet at rest (spurious currents still carry
    heat through its surface), nor, perhaps, the droplets' fast evaporation.
  - To settle: the work done by pressure. Inside a surface the pseudopotential's forces are not
    the equation of state's pressure, which goes negative there (Gemini's review, 2026-12-20: with
    the bulk pressure the surface's error stays; with the full stress it becomes research).
    Gravity does work too; and stability. Liquid's true specific heat near 0.86 Tc is about 8.2
    against the 6 used now (worked out by hand), so the pool would warm more slowly and many
    approved numbers would move.
  - Read first Zhang et al. 2021, then Márkus & Házi 2011 (`research/phase-change-papers.md`,
    papers to fetch). Not He et al. 2026's scheme, whose latent heat is typed in.
- **From step 7d2, folded in here:**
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
  - With it, the same sum with the divergence taken from the density's own change (the trial's
    second way, above). In that first try the two differed by 2 to 13%. A kernel that takes it that way is the first
    fix to try if a bubble's term is far off, with the owner's OK: it would move approved numbers.

## Optional, any time

### 7c4 — The evaporating droplet on screen

- Step 7c2 built and measured the evaporation without the app (recommended, owner OK'd,
  2026-12-19). Here the app shows it: a droplet shrinking in hot vapor, with the open edge of
  step 7c2 ([heated-fluid.md](features/heated-fluid.md)) or a closed box, to be proposed.
- Droplets evaporate 25 to 65% faster than theory ([evaporation
  report](validation/evaporation.md), which has why): the app's text should not give the rate as
  a real fluid's.
- The owner sees: a droplet evaporating in hot vapor.

# Kettle Fun — the visual engine

K1, K2a, K3 and K4 are done; K1a was kept (owner, 2026-12-18). The owner's direction for it, and the rules that differ from Kettle Lab's, are in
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
  ray (10 today; 16 in a scene with particle bubbles, since K2a).
- Since K4 a picture of the boiling pool takes 1.8 times as long as one of the pool, where it took
  4.4: the live bubbles are gathered into a list with a box round them, once a picture
  ([renderer.md](features/renderer.md)). If far more bubbles are alive later, a coarse grid of
  bubbles is the next thing to try.
- **Expected ceilings:** flow stays under about 0.1 cells a step (the boiling pool passes it in
  bursts since K1b), so a bubble crosses a 60-cell
  pool in about a second or more, slower than a real kettle; the smallest grid bubble is about
  8–12 cells; mass must be held over days (Kettle Lab's drift would be about 5% a day at 1,000
  steps a second).
- **If K1 fails, or the owner finds the motion too slow:** free-surface lattice Boltzmann
  (sharper small bubbles, no simulated vapor), then a pressure-projection solver (real speed,
  shares no simulation code).

### What K1 left for later

K1, the phase-field core, was split in two (recommended, owner OK'd, 2026-12-18), and both are done:
[phase-field.md](features/phase-field.md) has what was built and measured,
[research/phase-field.md](../research/phase-field.md) what the literature says.

Left out of K1b (recommended, owner OK'd, 2026-12-20), to take up if speed is short again (it is
short on the iPhone: K5 says when):

- A D3Q7 lattice for the phase field, compared bubble for bubble with D3Q19. It would move about a
  third less memory, but has not been tried on small bubbles. With the shorter box the five-bubble
  pool passes 600 steps a second on the page without it; the boiling pool, at about 370, does not.
- A deeper pool: at 90 cells, the flow and the surface's ripples grew by about a seventh and a
  third, at viscosity 0.01, for more box to simulate.

From K1a, for the rest of Kettle Fun's design:

- The gas compresses, far more than a real gas at these pressures: gravity can only be applied
  as buoyancy from a reference that leaves a resting pool without pressure, and bubbles swell
  and shrink with each other. The design's "gravity is set independently" holds only within
  that.
- Flow near 0.1 cells a step is the limit (the boiling pool passes it in bursts since K1b: [particle-bubbles.md](features/particle-bubbles.md)): in a pool 48 cells wide, 20-cell bubbles failed at
  viscosity 0.003 and gravity 3×10⁻⁴.
- One bubble released in a 60-cell pool surfaces before it could wobble (Tripathi et al. 2015).
- Kettle Lab's cascaded collision is not used: Mitchell et al. 2021 found it unstable for this
  model.

### K5 — A livelier boil

Split in two (recommended, owner OK'd, 2026-12-20): K5a, the simulation; K5b, the picture. Each is
timed on the iPhone on its own. Bubbles that cling to the plate until their lift beats a sticking
force (Astra's review) are left out: `docs/ideas.md`.

#### K5a — Warm rise and ripples

- **Warm liquid rises by itself:** a buoyancy from the liquid's temperature, added to the
  phase field's force (`src/sim/phase_field.wgsl`), so the hot plate drives a circulation of its
  own and not only the bubbles do (`docs/features/liquid-heat.md`, "Known limits"). Water's
  expansion first; boosted if the plumes can't be seen beside the bubbles, and then listed in the
  app as a cheat.
- **Ripples when a bubble bursts:** a push on the surface where a particle bubble leaves, in
  place of vanishing without a ripple. Listed in the app as a cheat.
- **A warm start,** a degree below boiling in place of five (Astra's review).
- **A Temperature debug view:** the field's spare channel (`src/render/field.wgsl` writes 0 there)
  carries the temperature to the renderer, which colors the liquid by it, so the plumes can be
  seen and checked.
- **On the iPhone the boiling pool is held back by the simulation:** after K4 it ran 145 steps a
  second at Full sharpness and only 159 at Low, about 13 pictures a second
  ([app.md](features/app.md), "Known limits"). K5a adds work to every step, so it is timed on the
  phone after its merge; if it got slower there, K1b's D3Q7 phase field (under "What K1 left for
  later") is the first thing to try, with the owner's OK.
- The owner sees: the pool stirring by itself, plumes of warm liquid in the Temperature view,
  rings at the surface where bubbles burst.

#### K5b — The heat made visible

- **A shimmer:** the renderer bends light in warm liquid, from the temperature K5a carries to it.
  Water's change of refractive index with temperature is far too small to see at this scale, so
  it is boosted: a cheat, listed in the app.
- **The plate glowing:** a plate 16 degrees above boiling would not glow in life; a glow is a
  cheat, to be agreed in the proposal.
- Timed on the iPhone too, though the phone is held back by the simulation, not the picture.
- The owner sees: warm liquid shimmering over the plate, and the plate glowing.

### K6 — Touching the liquid

- Drag to stir the liquid, tap to release a bubble, on a touch screen and with a mouse. The
  page's turning and sliding of the view must stay usable alongside: how is settled in the
  proposal.
- The owner sees: the pool answering a finger.

### K7 — A lava lamp

- A new scene: two liquids of nearly the same density, the lower warmed at the base, blobs that
  rise, cool and sink. Its rising force is K5's, from temperature. It also needs heat in both
  liquids and a cooled top (today only the liquid carries heat and the gas is held at boiling:
  `src/sim/liquid_heat.wgsl`), and a colored second liquid in the renderer, which draws the
  phase field's second fluid as air.
- A density ratio near 1 suits the model: the Laplace pressure's error falls from about 60% at
  ratio 100 to 6% at ratio 1 ([phase-field.md](features/phase-field.md)). The risk is the
  motion: blobs may merge into one, stick to the top, or settle into a steady loop. Judged after
  ten minutes left alone; a tall narrow vessel and heat at the base's middle are first things to
  try (Astra's review).
- The owner sees: a lava lamp, on the Mac and the phone.

### K8 — Bubble sounds

- Each bubble's burst makes a sound pitched by its size (Minnaert's frequency), made by the
  browser's own Web Audio, no recordings; off until the visitor turns it on.
- The owner sees (hears): the boiling pool's bubbles.

## Later

Not ordered; settled with the owner when the steps above are done.

- Large particle bubbles drawn flattened and wobbling, from their size and speed, in place of
  perfect spheres (Gemini's review, 2026-12-20).
- A lamp drawn into the studio for crisp highlights: the dusk sky has none (Gemini's review).
- Tilting the phone moves gravity. Not before the gravity is reworked: buoyancy is measured from
  the liquid's density below a level surface (`surface_z` in `src/sim/phase_field.wgsl`), and a
  tilted gravity would stir false swirls at that height (both reviews). Reading the motion
  sensor also needs the owner's OK (`CLAUDE.md`, "Exposure").
- A raised heater block in place of K3's flush plate; the wall film; trays; a long soak (10
  million steps, mass within 1%).
- K2b, below.

### K2b — Particle bubbles become grid bubbles

K2 was split in two (recommended, owner OK'd, 2026-12-20). K2a, the plume of particle bubbles,
is done: [particle-bubbles.md](features/particle-bubbles.md). K3, heat, was built before K2b (recommended, owner OK'd, 2026-12-20), since
bubbles without heat never grew large enough to put into the grid:
[liquid-heat.md](features/liquid-heat.md).

K2b: a particle bubble that has grown large is taken out and put into the grid as a bubble of
the phase field ("promoting"); promoting at 10 cells compared with promoting only on merging.

From K2a:

- Putting a bubble into the grid removes the liquid that was there, about 0.1% of the pool for
  a 10-cell bubble: it must be given back, at the pool's surface, or the pool drains.
- With the plume running the liquid's volume fell 0.012% in 50,000 steps, steadily (0.014 to 0.017%
  with heat, and 0.39% in a million at boiling); the cause is not known. The long soak below asks for 1%
  in ten million, which this rate misses four times over.
- A bubble does not know of solid cells inside the box: a raised heater block needs that.

From K3:

- Bubbles reach about 10 cells by themselves, mostly by merging: up to 13 in the cold pool, 15 to 18
  near boiling.
  Promoting at 10 cells has bubbles to work on.
- Buoyancy is 3 times the grid's gravity for particles (8 before heat). A promoted bubble feels the
  grid's gravity alone and would slow down: to settle in K2b's proposal.
- A grid bubble neither grows nor shrinks by heat, so a promoted one would stop growing.
- The boiling pool runs at about 700 steps a second against the pool's 1,050 (headless, M4 Max, in K1b's
  shorter box). Most of the difference is the bubbles' first pass, not the heat's.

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
  - A record mode (owner asked, 2026-12-17; moved here from step 8d2: recommended, owner OK'd,
    2026-12-20): renders the simulation to a video that plays at real speed, beside the live app in
    slow motion (at 5% of real speed, a 30-second clip takes about 10 minutes to make). To settle:
    how the file is written without a library (Chrome's built-in WebCodecs with a small file-writer of
    our own, or numbered images for `ffmpeg`; not yet looked up). Frames would be stamped from
    simulated time, so the video plays at the same speed whatever GPU made it (ChatGPT's review,
    2026-12-17).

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
