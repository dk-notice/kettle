# The app page and the droplet scene

## What it does

The page a visitor opens first. It runs the simulation live and shows it: for now one scene, a
blob of liquid in its own vapor with no gravity, walls or heat. The blob starts stretched, and
surface tension pulls it into a sphere.

## How to use it

Online: <https://dk-notice.github.io/kettle/> in Chrome. Locally: start the server
(`deno run --allow-net=127.0.0.1 --allow-read=web,src web/serve.js`) and open
<http://127.0.0.1:8000/>.

- **Drag** turns the view; **scroll** zooms.
- **Reset** puts the blob back to its stretched start; the step count starts again.
- **Pause / Run** stops and restarts the simulation; the view still turns while paused.
- **Steps per frame** (1 to 40, 3 at first) sets how many simulation steps run between two
  pictures.
- **View** switches between the glass look and the debug views ([renderer.md](renderer.md)).
- The line beside the controls shows the step count and the steps run each second.

The benchmark is linked at the bottom of the page ([benchmark.md](benchmark.md)).

## How it works

- **The scene** (`src/commands/droplet.js`) runs the simulation's own kernel (Esoteric Pull, the
  cascaded collision, the Peng-Robinson force) at the settings of the
  [static-droplet validation](../validation/static-droplet.md): 0.86 Tc, viscosity 0.1, a 96³
  box whose edges wrap round.
- **The start** is an ellipsoid at rest with the volume of a sphere of radius 24, 1.5 times
  longer than that sphere along x and thinner across, with the liquid's and vapor's densities
  from the Maxwell construction and a tanh profile 5 cells wide between them.
- **Each frame** the page runs the chosen number of steps, draws, and waits for the GPU to
  finish and then for the display's next refresh. Work can't pile up, and the rate shown is what
  the GPU managed, at most the steps per frame times the display's refresh rate.
- **The picture** is drawn at the screen's own pixels, up to two per CSS pixel.
- **One step runs before the first picture:** the renderer reads the density from the flow
  field, which the simulation fills as it steps.

## Files

- `web/index.html`, `web/app-page.js`: the page and its controls
- `src/commands/droplet.js`: starting, stepping and resetting the scene
- `src/commands/view.js`: the camera and view commands
- `tests/render_test.js` (the scene through its commands), `tests/serve_test.js`

## Known limits

- The page's own code (buttons, dragging, the frame loop) has no automated test. It was checked
  by hand in the desktop app's built-in Chromium on an Apple M4 Max: each view, reset, pause,
  dragging and zooming.
- The page also ran in Safari on an iPhone 18 Pro (owner, by hand, 2026-12-17): 446 steps a
  second at 40 steps per frame, about 11 pictures a second. Safari is not a target and nothing
  there is tested; on a touch screen there is no way to zoom.
- Speed was measured on one machine only: in the built-in Chromium on the M4 Max, at eight
  steps per frame, the page ran about 960 steps a second, which is every frame of its 120 Hz
  display. At 40 steps per frame, where the GPU is the limit, it ran 1,615 steps a second
  (about 40 pictures a second; owner, by hand, 2026-12-17). Headless, a frame of eight steps
  and one picture took 5.3 ms.
- Reset rebuilds the starting state on the page's main thread: about 85 ms on the M4 Max, during
  which the view doesn't turn.
- The published site is the whole repository at its latest `main`, docs included, and changes
  with every merge.
- Opening the page downloads the studio photograph, 4.2 MB, before the first picture.
- With no gravity there is no real-time scale, so the page shows steps a second, not a fraction
  of real speed.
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
- **The page waits for the GPU every frame** (step 4a): without it a slow GPU would queue steps
  faster than it runs them, and the steps-a-second figure would count work not yet done.
