# Tweaks

<!-- template:start intro -->
Tiny changes noticed while using or reading the project: a default, a label, a range, a stale
comment. They are done together in a `/light-step` session. An entry says what was seen, where and when, and what to do. A finished tweak is deleted from here in the
commit that makes it. Bugs are in [bugs.md](bugs.md); bigger ideas in [ideas.md](ideas.md).
<!-- template:end intro -->

- **Chart legends can cover data** (seen 2026-12-17, step 3a): on the flat-slab density profile
  (`docs/validation/flat-slab-profile.svg`) the legend sits on the top right of the plot, over
  the liquid plateau's dots. Put the legend outside the plot area in
  `tests/validation/report.js`.

- **Pinch to zoom on the app page** (2026-12-17, from the owner's try on an iPhone): dragging
  turns the view on a touch screen, but zoom is on the scroll wheel only. Only worth doing if
  phones become a target.

- **`/web` without its slash** (seen 2026-12-17, Gemini's review): the local server could redirect
  `/web` to `/web/` (`web/serve.js`), so a typed address without the slash finds the app.
