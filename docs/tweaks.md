# Tweaks

<!-- template:start intro -->
Tiny changes noticed while using or reading the project: a default, a label, a range, a stale
comment. They are done together in a `/light-step` session. An entry says what was seen, where and when, and what to do. A finished tweak is deleted from here in the
commit that makes it. Bugs are in [bugs.md](bugs.md); bigger ideas in [ideas.md](ideas.md).
<!-- template:end intro -->

- **Report pages still say "proposed"** (2026-12-18): the engineer approved every pass mark
  through step 6a, but each page under `docs/validation/` heads its table "Pass mark (proposed)"
  and says the marks await approval. The wording is written by the suites in
  `tests/validation/`: change it there and run `scripts/test.sh validation` to rewrite the pages.
  Planned with the guard on the validation numbers (`docs/plan.md`, "Before step 7").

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

- **The validation report's page gives an old run time** (seen 2026-12-18, step 6a):
  `docs/features/validation-report.md`, "How to use it", says all suites take about fourteen
  minutes (measured 2026-12-17); `docs/testing.md` says about twenty-four. Keep the time in one
  of them and point to it from the other.
