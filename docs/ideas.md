# Parked ideas

<!-- template:start intro -->
One line each, with what it relates to. Not part of the plan until promoted into `plan.md`
(`CLAUDE.md`, "How we work"). Bugs are in [bugs.md](bugs.md) and tiny changes in [tweaks.md](tweaks.md), not here.
An idea promoted into the plan moves there: its details (measurements, sources, the owner's
words) go into the step's section of `plan.md`, and its line here is deleted. "Not taken" and
"Not wanted" hold one line each: what, a few words why, and the decision's tag. Longer reasoning
worth keeping goes in the feature page's "Decisions".
<!-- template:end intro -->

## Working on the project

- **Hold mass better in float32** (from step 3b, 2026-12-17): the total mass drifts by about
  6×10⁻⁵ in 100,000 steps round a droplet, from rounding in the collision's float32 arithmetic
  (`docs/features/liquid-vapor-force.md`, "Known limits"). Adding the collision's change to the
  populations instead of rebuilding them cut a slab's drift 3 to 9 times in a trial; rounding at
  random (dithering) would turn the steady drift into a much smaller random walk. A third, from
  Gemini's review (2026-12-17), untried: rebuild the rest population from its old value minus
  the others' changes, f0 = f0_old − Σ(fi − fi_old), so mass closes exactly in each cell, and sum
  the moments smallest first. Worth a step only if a long kettle run shows the drift.

- **Run the wall pass over wall cells only** (from step 5a, 2026-12-17): walls and gravity cost
  10% at 256³ in Chrome, partly from a third dispatch that visits every cell to update the few
  solid ones next to fluid. A list of those cells would make it a small dispatch. In a box walled
  on x, every 64-cell workgroup holds a wall cell, so every workgroup waits on one busy thread
  (Gemini's review, 2026-12-17). Worth it only if speed becomes the limit at the kettle's grid.

- **A faster GPU** (asked 2026-12-17; advice, nothing decided): the kernels are limited by memory
  bandwidth, and the RTX 4090 bore that out: 1.8 times the M4 Max from 128³ up, the ratio of their
  bandwidths (`docs/features/real-speed.md`). The fastest card on sale is the RTX 5090 (1,792 GB/s,
  1.78 times the 4090); by the same scaling (an estimate) it would reach about 16% of real speed at
  128³ with 1 mm cells and 23% with 2 mm, against the 4090's measured 9.2% and 13%. Its street
  price in 2026 ran from about $2,500 to over $5,000 against a $1,999 launch price. Advice given:
  no card on sale reaches real speed, so a new one doesn't settle the real-speed open question in
  `state.md`; slow motion settles it (owner, 2026-12-17), and the video idea would show real
  speed.

- **The last of the over-clinging** (from step 5f, 2026-12-18): without a wind the pushed
  droplet still breaks free at 1.2–1.3 times Furmidge's force, where its shape's own angles
  account for 1.08 and real drops let go at 0.79–1. Untried: Qin et al. 2021's averaging over
  the contact line; other windows and droplet sizes. Recommended against as a step of its own
  (owner OK'd leaving the wall rule alone, 2026-12-18).
- **Hysteresis for drying droplets** (from step 5c, 2026-12-17): Qin et al. 2021 also track which
  way the contact line moves, because the simpler rule lets a drying liquid sit at θA instead of
  receding at θR. Untried with this project's hold rule; worth a look at step 7, when droplets
  evaporate on the heater.

- **Smaller speed-ups for the "RTX 4090 and quality" batch** (Gemini's review, 2026-12-17; all
  untried, gains are Gemini's estimates): skip writing the wall density except next to a wall,
  with a spare bit of the wall mask (+1.5–2%); 3D workgroups, which drop four divisions a thread,
  and branch-free loads in Esoteric Pull. Together with the wall-cell list above, about 15–25%:
  worth it once the kettle's grid is fixed, though no speed-up reaches real speed.

- **Renderer polish for the same batch** (Gemini's review, 2026-12-17): a blurred (mipmapped)
  studio for the rough steel block, panning up and down the tall column, zoom that stops at the
  box from inside, reading the scroll wheel's units, the liquid's absorption from a real
  liquid's, and loading the studio photograph once rather than for each scene.

- **More checks the engineer may ask for** (Gemini's review, 2026-12-17): Poiseuille flow along
  each axis, a droplet pushed at 45° to the grid, convergence as the grid is refined, the
  Maxwell construction checked by an independent equal-area integral, and whether pressure is
  continuous across a flat interface under gravity (needs the pseudopotential's full pressure,
  not the equation of state's, which the reports use in the bulk only). Hysteresis on outer
  corner cells (where a cell meets fluid on two faces) is untested.
- **Liquid climbing the glass in Kettle Fun's pool** (owner asked, 2026-12-18): the pool's liquid
  meets the glass at 90°, so its surface is flat to the wall; real water on glass curves up
  (a meniscus). The phase-field papers give a wall rule for any angle (Fakhari, Geier & Bolster
  2019, Eq. 24). At a wetting angle near 30° the liquid would climb about the capillary
  length, √(σ/ρg): about 7 cells at the pool's starting settings (Claude's estimate, not
  measured), less under stronger gravity. Known cost: walls at another angle than 90° make the
  liquid's volume drift slowly (`research/phase-field.md`). Kettle Fun's condensing droplets and
  the bubbles on its heater will need the same rule. Fits K2b, or a step of its own.

- **Kettle Lab's standard** (advice, 2026-12-19, after step 7c3; the owner asked whether the
  project is hitting a wall, nothing decided): stop measuring errors more finely, try no fix
  for the latent-heat shortfall unless bubbles are off by enough to matter, and take the
  standard as "boils believably, with its errors measured and stated". Step 7d has since found
  that bubbles of about 32 cells or more can last (`docs/validation/heated-bubble.md`).
- **Leads from the phase-change papers** (2026-12-19; the six papers are read, none closes the
  latent-heat shortfall: `research/phase-change-papers.md`, "Leads"): sum a droplet's latent
  heat three ways and evaporate a flat layer turned 45° to the lattice, both test code only;
  try the equation of state's `a` at 1/49 and 3/49 on a resting droplet (a change of fluid);
  fetch the papers that page lists, first Zhang et al. 2021 on how T∇·u enters. None is
  planned. The first fits 7d2 (`docs/plan.md`), which makes the same sums on a bubble.
- **Is step 7c3's measurement new?** (the owner asked, 2026-12-19, whether a researcher could
  push the frontier here; advice, nothing decided): four searches of titles and abstracts found
  no paper that compares the latent heat taken up with what the evaporating mass needs, flat
  against curved; weak evidence, not proof. A proper search (papers citing Li, Yu & Luo 2022 and
  Li et al. 2015) would settle it, then one experiment others would care about: whether another
  latent-heat term closes the shortfall. Since then: none of the seven phase-change papers read
  in full compares a droplet's slope with theory (`research/phase-change-papers.md`).
- **Conserve energy in place of the temperature equation** (owner asked to note it, 2026-12-19;
  advice from a side session and Google's AI, nothing decided, nothing run): a small trial step
  of its own. Carry the fluid's internal energy ρe(ρ, T) from cell to cell, so that what leaves
  one enters the next, and work T back out of it each step. e is `internalEnergy` in
  `src/physics/peng_robinson.js`; at a fixed density it rises with T, so T has one answer and a
  few Newton steps should find it. It might close the kettle's heat account: in trials of 1.5 million
  steps the heat leaving through the roof and the heat stored came to 10 to 12% more than the
  block gave from step 1,000,000, the largest surplus where vapor condenses near the roof (step 8c1).
  - Not cured by it, probably: the false heat of a droplet at rest (spurious currents still carry
    heat through its surface), nor, perhaps, the droplets' fast evaporation.
  - To settle: the work done by pressure (inside a surface the pseudopotential's forces are not the
    equation of state's pressure, and gravity does work too); stability. Liquid's true specific heat
    near 0.86 Tc is about 8.2 against the 6 used now (worked out by hand), so the pool would warm
    more slowly and many approved numbers would move.
  - The trial: one droplet and one closed box, comparing today's update, ∇·u taken from the
    density's own change (`docs/plan.md`, 7d2) and this. Read first Zhang et al. 2021, then Márkus &
    Házi 2011 (`research/phase-change-papers.md`, papers to fetch). Not He et al. 2026's scheme,
    whose latent heat is typed in.

## Not taken

Suggestions (from reviews, outside readers, earlier sessions) that were weighed and turned down,
so they aren't raised again without a new reason.

- **The flow field in 16-bit floats** (Gemini's review; Claude and Gemini agreed, 2026-12-17):
  the suites read densities from it, and 16-bit rounds 6.5 to 0.06%, coarser than results shown.
- **16-bit populations, and fusing passes over slabs of the grid** (same review, same agreement):
  16-bit rounding is ten times coarser than the hydrostatic pressure step a cell, and fusion
  risks spilling registers for a few percent of real speed.
- **Smaller boxes to halve the contact-angle suite's time** (same): the boxes are set by two
  measured limits (small droplets evaporate in big boxes; steep angles need big droplets), and a
  7-minute suite run once a physics step isn't a bottleneck.
- **Hardening the local server's headers** (same): it listens on 127.0.0.1 and serves only the
  repository's own files (`tests/serve_test.js`); the headers suggested guard against nothing
  there.
- **Designing the flow-temperature coupling before step 7** (same): it would be an abstraction
  with one case (`CLAUDE.md`, "Code style"); step 7 designs it.

## Not wanted
