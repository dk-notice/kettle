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

- **The benchmark page calls the force a stand-in** (seen 2026-12-17): its intro in
  `web/benchmark.html` says the force and temperature kernels are cost stand-ins. Since step 3a
  the force is the real Peng-Robinson one; only the temperature kernel is still a stand-in
  (`docs/features/temperature.md`). Reword the intro.
