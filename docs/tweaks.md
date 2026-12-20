# Tweaks

<!-- template:start intro -->
Tiny changes noticed while using or reading the project: a default, a label, a range, a stale
comment. They are done together in a `/light-step` session. An entry says what was seen, where and when, and what to do. A finished tweak is deleted from here in the
commit that makes it. Bugs are in [bugs.md](bugs.md); bigger ideas in [ideas.md](ideas.md).
<!-- template:end intro -->

- **The studio photograph may shimmer on moving curved surfaces** (review, 2026-12-19, with the
  change to a photograph of 2048 × 1024): the texture has one level and `src/render/studio.wgsl`
  samples only it, so a bubble's rim, which squeezes a wide sweep of the photograph into a few pixels,
  can flicker as it moves. Less likely under the dusk sky, which has no lamps, than under the
  rooms before it. Not seen on a still picture; not checked on a boiling scene. If it shows, build smaller levels for the photograph and pick
  the level from the ray's spread.
- **Chart legends can cover data** (seen 2026-12-17, step 3a): on the flat-slab density profile
  (`docs/validation/flat-slab-profile.svg`) the legend sits on the top right of the plot, over
  the liquid plateau's dots. Put the legend outside the plot area in
  `tests/validation/report.js`.

- **Pinch to zoom on the app page** (2026-12-17, from the owner's try on an iPhone): dragging
  turns the view on a touch screen, but zoom is on the scroll wheel only. Only worth doing if
  phones become a target.

- **`/web` without its slash** (seen 2026-12-17, Gemini's review): the local server could redirect
  `/web` to `/web/` (`web/serve.js`), so a typed address without the slash finds the app.

- **The tests check reads a test's name only up to its first apostrophe** (seen 2026-12-18, step
  5e): `TEST_PATTERN` in `scripts/check-tests.py` stops a name at any quote mark, so "the pushed
  scene's droplet holds…" is read as "the pushed scene", and a rename to a name with an
  apostrophe isn't found under "Renamed". Two tests whose names share their words before an
  apostrophe would also count as one. Match the name up to the quote mark that opened it.
- **Two duplicate papers to delete** (moved here from `state.md`, 2026-12-18): `research/papers/` (local only) holds two identical copies of Peng, Zhang & Wu
  2025 (`Study_on_Spontaneous_Capillary*.pdf`), downloaded by mistake. The owner may delete
  them.
- **A comment line in `src/sim/collide_stream.wgsl` runs past 100 columns** (seen 2026-12-19,
  step 7c1): the one above `override FORCED`. Rewrap it with the next change to that file: a
  change to a shader makes every validation suite run again, which a comment alone is not worth.
- **Step counts on a report's charts repeat** (seen 2026-12-19, step 7c2): `tickLabel` in
  `tests/validation/report.js` rounds to one digit, so an axis reads 3e+4, 4e+4, 4e+4, 5e+4. One
  more digit fixes it, with the next change that runs every suite anyway: all of them load the file.

- **Four lines the papers don't bear out** (seen 2026-12-19, reading the papers again;
  `research/phase-change-papers.md`, "Where the project's docs and the papers differ"):
  `docs/features/walls-and-gravity.md`, `docs/plan.md` (step 8) and `research/methods.md` say
  the papers' columns are open at the top, where Fei et al. 2020 and Li et al. 2015 have a top
  wall; `research/methods.md` gives Fei et al. one viscosity, where the vapor's is 0.5/3;
  `docs/features/real-speed.md` says a lower surface tension doesn't ease the hydrostatic
  limit, which holds only for a pool of a fixed depth in cells. Check each against its paper
  and correct it.
- **The box's outline is faint against the sky** (review, 2026-12-19): its gray and its mix (0.35
  far edges, 0.5 near, `src/render/surface.wgsl`) were chosen against the flat dark gray the
  glass view drew before the photograph became its backdrop. Where the sky is about as bright
  as the outline's gray it nearly disappears. Choose it again by eye, with the owner.
- **Two old studio photographs are unused** (2026-12-19): `src/render/monochrome_studio_02.rgba16f`
  (4.2 MB) and `src/render/boiler_room.rgba16f` (16.8 MB), since the dusk sky took their place.
  Delete them if the owner agrees, and reword their rows in `ASSETS.md`.
