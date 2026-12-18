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
  random (dithering) would turn the steady drift into a much smaller random walk. Worth a step
  only if a long kettle run shows the drift.

- **Run the wall pass over wall cells only** (from step 5a, 2026-12-17): walls and gravity cost
  10% at 256³ in Chrome, partly from a third dispatch that visits every cell to update the few
  solid ones next to fluid. A list of those cells would make it a small dispatch. Worth it only
  if speed becomes the limit at the kettle's grid.

- **A faster GPU** (asked 2026-12-17; advice, nothing decided): the kernels are limited by memory
  bandwidth, and the RTX 4090 bore that out: 1.8 times the M4 Max from 128³ up, the ratio of their
  bandwidths (`docs/features/real-speed.md`). The fastest card on sale is the RTX 5090 (1,792 GB/s,
  1.78 times the 4090); by the same scaling (an estimate) it would reach about 16% of real speed at
  128³ with 1 mm cells and 23% with 2 mm, against the 4090's measured 9.2% and 13%. Its street
  price in 2026 ran from about $2,500 to over $5,000 against a $1,999 launch price. Advice given:
  no card on sale reaches real speed, so a new one doesn't settle the real-speed open question in
  `state.md`; the slow-motion and video options do.

- **Hysteresis that holds as hard as real drops** (from step 5c, 2026-12-17): the droplet breaks
  free at 1.5–1.8 times Furmidge's force, where real drops do at about 0.79–1
  ([contact-angle.md](features/contact-angle.md), "Known limits"). Things to try: judge the angle
  further from the wall, or average it over the contact line's cells as Qin et al. 2021 do. Worth
  it if step 8's condensate clings to the glass longer than it should.

- **Hysteresis for drying droplets** (from step 5c, 2026-12-17): Qin et al. 2021 also track which
  way the contact line moves, because the simpler rule lets a drying liquid sit at θA instead of
  receding at θR. Untried with this project's hold rule; worth a look at step 7, when droplets
  evaporate on the heater.

## Not taken

Suggestions (from reviews, outside readers, earlier sessions) that were weighed and turned down,
so they aren't raised again without a new reason.

## Not wanted
