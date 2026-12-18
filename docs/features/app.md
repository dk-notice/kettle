# The app page and its scenes

## What it does

The page a visitor opens first. It runs the simulation live and shows it, with no gravity
downwards or heat yet, in one of six scenes:

- **Floating droplet:** a blob of liquid in its own vapor. It starts stretched, and surface
  tension pulls it into a sphere.
- **On a floor at 45°, 90° or 135°:** a droplet resting on a floor whose
  [contact angle](contact-angle.md) is set to that angle. It starts 15° from it, towards 90°, and
  spreads or beads up until its surface meets the floor at the angle chosen. The floor is drawn
  as a plate of glass.
- **Pushed along a floor, 70°–110°:** a droplet on a floor with contact-angle hysteresis
  ([contact-angle.md](contact-angle.md)), which accepts any angle from 70° to 110°. A **Push**
  slider pulls it sideways: it leans but holds, as a raindrop clings to a window, until the push
  is strong enough, then slides along the floor and round the box.
- **Glass column:** a sealed glass column, square in cross-section, with a steel block on its
  floor and three droplets: one high on one glass wall, one lower on the opposite wall, one on
  the block. The glass meets the liquid at 70°, the steel at 110°. Over the first few thousand
  steps the droplets ripen: the block's droplet, the most curved, evaporates first, then the
  lower wall droplet, and their liquid condenses on the one that is left (about 16,000 steps in
  all).

## How to use it

Online: <https://dk-notice.github.io/kettle/> in Chrome. Locally: start the server
(`deno run --allow-net=127.0.0.1 --allow-read=web,src web/serve.js`) and open
<http://127.0.0.1:8000/>.

- **Drag** turns the view; **scroll** zooms.
- **Scene** chooses the floating droplet, a floor at one of three angles, the pushed droplet or
  the glass column; the new scene starts from the beginning.
- **Push** (the pushed scene only) sets the sideways pull from 0 to 3 times Furmidge's force, the
  textbook estimate of what a droplet holds against (with his factor of 1). A droplet of the same
  size in the suite's wider box held at 1.5 and slid at 1.8
  ([hysteresis report](../validation/hysteresis.md)). A new scene starts
  unpushed; Reset keeps the push.
- **Reset** puts the droplet back to its start; the step count starts again (in the pushed
  scene, from 8,001: the settling steps count). It is greyed out until a reset's steps are done,
  and while a scene is changing; dragging, zoom and Push do nothing until the new scene is in
  place, and a View chosen meanwhile is applied to it.
- If the GPU is lost or reports an error, the simulation stops and the page says so in red.
- **Pause / Run** stops and restarts the simulation; the view still turns while paused.
- **Steps per frame** (1 to 40, 3 at first) sets how many simulation steps run between two
  pictures.
- **View** switches between the glass look and the debug views ([renderer.md](renderer.md)).
- The line beside the controls shows the step count and the steps run each second.

The benchmark is linked at the bottom of the page ([benchmark.md](benchmark.md)).

## How it works

- **The scene** (`src/commands/droplet.js`) runs the simulation's own kernel (Esoteric Pull, the
  cascaded collision, the Peng-Robinson force) at the settings of the
  [static-droplet validation](../validation/static-droplet.md): 0.86 Tc, viscosity 0.1. The
  floating droplet's box is 96³ and wraps round on every side. The floor scenes' box is
  96 × 96 × 48, with the floor as its bottom two layers of solid cells, as in the
  [contact-angle validation](../validation/contact-angle.md). The column's box is 64 × 64 × 112:
  glass two cells thick on all six sides round 60 × 60 × 108 cells of fluid, and a steel block
  28 × 28 × 12 cells in the middle of the floor (`src/commands/column.js`).
- **The start** is at rest, with the liquid's and vapor's densities from the Maxwell
  construction and a tanh profile 5 cells wide between them. Floating: an ellipsoid with the
  volume of a sphere of radius 24, 1.5 times longer than that sphere along x and thinner across.
  On a floor: a spherical cap with the volume of a sphere of radius 20, meeting the floor 15°
  from the chosen angle, towards 90° (the 90° floor's droplet starts at 75°). Pushed: a
  hemisphere of the same volume settles for 8,000 steps on a floor at a fixed 90°, sent to the
  GPU 500 steps at a time, and only then gets its window and its push; started from its profile
  it would lose liquid and flatten ([contact-angle.md](contact-angle.md), "Known limits"). The
  push is gravity along x; Furmidge's force for the slider is worked out from the settled
  droplet's base width and mass when the scene starts. Column: each droplet a spherical cap with
  the volume of a sphere of radius 16, meeting its wall at the wall's angle.
- **What each cell is made of** (fluid, glass or steel) is the scene's material map, which the
  renderer draws ([renderer.md](renderer.md)); the simulation is given the same cells as solid.
- **Changing scene** ends the old scene and its view and starts the new one between two frames;
  the view's mode is kept, and the camera starts again from its default for the new box.
- **Each frame** the page runs the chosen number of steps, draws, and waits for the GPU to
  finish and then for the display's next refresh. Work can't pile up, and the rate shown is what
  the GPU managed, at most the steps per frame times the display's refresh rate.
- **The picture** is drawn at the screen's own pixels, up to two per CSS pixel.
- **One step runs before the first picture:** the renderer reads the density from the flow
  field, which the simulation fills as it steps.

## Files

- `web/index.html`, `web/app-page.js`: the page and its controls
- `src/commands/droplet.js`: starting, stepping and resetting the scenes
- `src/commands/column.js`: the column's walls, block and starting droplets
- `src/commands/view.js`: the camera and view commands
- `tests/render_test.js` (the scene through its commands), `tests/serve_test.js`

## Known limits

- The page's own code (buttons, dragging, the frame loop, changing scene) has no automated test.
  It was checked by hand in the desktop app's built-in Chromium on an Apple M4 Max: each view,
  reset, pause, dragging and zooming, (step 5b) the floor scenes at 45° and 135°, (step 5c)
  the pushed scene: the slider shown only there, the droplet leaning and sliding at 3 times,
  and Reset settling it again with the push kept, and (step 5d) the column in the glass, shaded,
  normals and rays views, the droplets ripening at 10 steps per frame, and the floor drawn.
- The page also ran in Safari on an iPhone 18 Pro (owner, by hand, 2026-12-17): 446 steps a
  second at 40 steps per frame, about 11 pictures a second. Safari is not a target and nothing
  there is tested; on a touch screen there is no way to zoom.
- Speed was measured on one machine only: in the built-in Chromium on the M4 Max, at eight
  steps per frame, the page ran about 960 steps a second, which is every frame of its 120 Hz
  display. At 40 steps per frame, where the GPU is the limit, it ran 1,615 steps a second
  (about 40 pictures a second; owner, by hand, 2026-12-17). Headless, a frame of eight steps
  and one picture took 5.3 ms.
- **The 135° floor is steeper than 135°:** the app's droplet holds the volume of a sphere of
  radius 20, smaller than the validation's small droplet (24), which settled at 140° on a 135°
  floor ([contact-angle report](../validation/contact-angle.md)); the app's settles about that
  steep or steeper (not measured). 45° and 90° are within a degree at radius 24.
- Reset rebuilds the starting state on the page's main thread: about 85 ms on the M4 Max, during
  which the view doesn't turn. In the pushed scene the droplet then settles for 8,000 steps
  first, a few seconds of GPU work during which the picture stands still (not timed).
- The published site is the whole repository at its latest `main`, docs included, and changes
  with every merge.
- Opening the page downloads the studio photograph, 4.2 MB, before the first picture.
- With no gravity there is no real-time scale, so the page shows steps a second, not a fraction
  of real speed.
- **The column's droplets don't last.** This model fluid's small droplets evaporate fast
  ([liquid-vapor-force.md](liquid-vapor-force.md), "Known limits"), so of three droplets one is
  left after about 16,000 steps, some 13 seconds at 1,200 steps a second. Smaller droplets
  (volume radius 13) were gone in 6,000 steps; two droplets that touched merged into one blob,
  which then took the rest. In the column the droplets don't slide: there is no gravity yet
  (step 5e).
- The wobble is short: at viscosity 0.1 the blob looked round by eye after about 1,000 steps
  (the test allows it 4,000). That is why the page starts at three steps per frame: at eight,
  on a 120 Hz display, it was over in a second.

## Decisions

- **The app is published with GitHub Pages from `main`'s top folder** (recommended, owner OK'd,
  2026-12-17): there is nothing to build, so no workflow is needed. `.nojekyll` makes GitHub
  serve the files as they are, and the top-level `index.html` forwards to `web/`. A workflow
  publishing only `web/` and `src/` was the alternative; it adds a moving part for no gain here.

- **The app is the front page; the benchmark has its own** (`web/benchmark.html`) (recommended,
  owner OK'd, 2026-12-17).
- **The simulation runs live and the blob starts stretched**, so the picture shows the physics
  moving, not a still sphere (recommended, owner OK'd, 2026-12-17). A stretch of 1.5 stayed
  stable; larger ones were not tried.
- **The column's droplets are as large as fit apart** (step 5d): three of volume radius 16, on
  opposite walls at different heights and on the block, so none touches another as they settle.
  Glass at 70° and steel at 110° show both kinds of wetting.
- **The floor scenes offer the three angles the contact-angle suite was built to mark** (step
  5b): 45°, 90° and 135°, chosen from a list rather than a free slider.
- **Hysteresis is shown with a push slider, not fixed scenes** (owner, 2026-12-17): the
  interesting thing is the threshold, which a slider lets a visitor find.
- **The page waits for the GPU every frame** (step 4a): without it a slow GPU would queue steps
  faster than it runs them, and the steps-a-second figure would count work not yet done.
