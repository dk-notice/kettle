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
  bandwidth, so speed scales with it. The fastest card on sale is the RTX 5090 (1,792 GB/s, about
  1.8× the RTX 4090's 1,008 and 3.3× the M4 Max's 546), which by that scaling (a guess) would reach
  about 16% of real speed at 128³, against about 5% measured on the M4 Max. Its street price in
  2026 ran from about $2,500 to over $5,000 against a $1,999 launch price. Advice given: buy
  nothing yet; first measure the RTX 4090 on the benchmark page, which shows what NVIDIA gains
  on this code. Bears on the real-speed open question in `state.md`.

## Not taken

Suggestions (from reviews, outside readers, earlier sessions) that were weighed and turned down,
so they aren't raised again without a new reason.

## Not wanted
