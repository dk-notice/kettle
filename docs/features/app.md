# The app page and its scenes

## What it does

The page a visitor opens first. It runs the simulation live and shows it in
one of eight scenes:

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
  floor and two droplets clinging to the glass: one high on one wall, one lower on the opposite
  wall. The glass has contact-angle hysteresis ([contact-angle.md](contact-angle.md)): it accepts
  any angle from 70° to 110°. A **Gravity** slider pulls the droplets down: they sag but cling,
  as raindrops do on a window, until gravity is strong enough, then run down the glass and pool
  on the floor. Left alone, one droplet slowly evaporates and its liquid condenses on the other.
- **Kettle:** a sealed column with a pool over a hot steel block, where vapor forms by itself,
  leaves the block as a bubble, condenses on a sloped roof and runs back to the pool through a side
  pocket. It has a page of its own: [kettle.md](kettle.md).
- **Pool with bubbles (experiment):** a different model, Kettle's ([phase-field.md](phase-field.md)):
  a sealed glass box with a pool of liquid under a gas it does not mix with, and five bubbles, 8
  to 20 cells across, that rise from near the floor and burst at the surface. **Gravity**,
  **Surface tension** and **Viscosity** sliders change the simulation as it runs, in its own
  units. The readout adds three checks: the liquid's volume since the start, the range of the
  field that tells liquid from gas, and the fastest flow. Settings too fast for the method make
  the run fail; the readout says so, and Reset starts it again.

## How to use it

Online: <https://dk-notice.github.io/kettle/> in Chrome. Locally: start the server
(`deno run --allow-net=127.0.0.1 --allow-read=web,src web/serve.js`) and open
<http://127.0.0.1:8000/>.

- **Drag** turns the view; **scroll** zooms. **Right-drag**, or **Shift-drag** (or
  Ctrl-drag, a Mac's right-click), slides the scene
  with the cursor; turning and zooming then center on the new spot. The slide stops when the
  middle of the picture reaches the edge of the box's outline, so the scene can't be lost.
  **Double-click** goes back to the starting view.
- **Scene** chooses the floating droplet, a floor at one of three angles, the pushed droplet,
  the glass column, the kettle or the pool; the new scene starts from the beginning.
- **Push** (the pushed scene only) sets the sideways pull from 0 to 3 times Furmidge's force, the
  textbook estimate of what a droplet holds against (with his factor of 1). A droplet of the same
  size in the suite's wider box, pushed the same way, held at 1.1 and slid at 1.3
  ([hysteresis report](../validation/hysteresis.md)); here it slides at 1.5. A new scene starts
  unpushed; Reset keeps the push.
- **Gravity** (the glass column only) sets gravity from 0 to 3 times the weight the upper
  droplet is estimated to hold: Furmidge's force, with his factor of 1, on its settled base. At 1
  both droplets cling; at 1.5 the lower one runs down and the upper sags and stays; from 2 both
  run. A single droplet on a wall held at 1.1 and slid at 1.3
  ([clinging-droplet report](../validation/clinging-droplet.md)). A new scene starts without
  gravity; Reset keeps it.
- **Heater** (the kettle only) sets the block's temperature: [kettle.md](kettle.md).
- **Reset** puts the droplet back to its start (in the pool, the bubbles, keeping the three
  sliders' settings); the step count starts again (in the pushed
  scene, from 8,001, and in the column from 4,001: the settling steps count). It is greyed out
  until a reset's steps are done, and while a scene is changing; dragging, double-click, zoom and Push do nothing until the new scene is in
  place, and a View chosen meanwhile is applied to it.
- If the GPU is lost or reports an error, the simulation stops and the page says so in red.
- **Pause / Run** stops and restarts the simulation; the view still turns while paused.
- **Steps per frame** (1 to 40, 3 at first) sets how many simulation steps run between two
  pictures.
- **View** switches between the glass look and the debug views ([renderer.md](renderer.md)).
- **Picture size:** Large (at first) fills the window's width and up to 80% of its height; Small
  is 992 × 620 CSS pixels at most; Medium is halfway between the two each way. In a 1728 × 1000
  window: 1681 × 800, 1337 × 710 and 992 × 620. A smaller picture is less work for a slow GPU.
  The choice is not kept when the page is reloaded.
- The line beside the controls shows the step count and the steps run each second.

The benchmark is linked at the end of the first note under the controls ([benchmark.md](benchmark.md)).

## How it works

- **The scene** (`src/commands/droplet.js`) runs the simulation's own kernel (Esoteric Pull, the
  cascaded collision, the Peng-Robinson force) at the settings of the
  [static-droplet validation](../validation/static-droplet.md): 0.86 Tc, viscosity 0.1. The
  floating droplet's box is 96³ and wraps round on every side. The floor scenes' box is
  96 × 96 × 48, with the floor as its bottom two layers of solid cells, as in the
  [contact-angle validation](../validation/contact-angle.md). The column's box is 64 × 64 × 112:
  glass two cells thick on all six sides round 60 × 60 × 108 cells of fluid, and a steel block
  28 × 28 × 12 cells in the middle of the floor (`src/commands/column.js`). The steel meets the
  liquid at 110°.
- **The start** is at rest, with the liquid's and vapor's densities from the Maxwell
  construction and a tanh profile 5 cells wide between them. Floating: an ellipsoid with the
  volume of a sphere of radius 24, 1.5 times longer than that sphere along x and thinner across.
  On a floor: a spherical cap with the volume of a sphere of radius 20, meeting the floor 15°
  from the chosen angle, towards 90° (the 90° floor's droplet starts at 75°). Pushed: a
  hemisphere of the same volume settles for 8,000 steps on a floor at a fixed 90°, sent to the
  GPU 500 steps at a time, and only then gets its window and its push; started from its profile
  it would lose liquid and flatten ([contact-angle.md](contact-angle.md), "Known limits"). The
  push is gravity along x, as buoyancy from Maxwell's vapor density
  ([contact-angle.md](contact-angle.md), "Decisions"); Furmidge's force for the slider is worked out from the settled
  droplet's base width and mass when the scene starts. Column: each droplet a hemisphere with
  the volume of a sphere of radius 16, which settles for 4,000 steps on glass at a fixed 90°, without gravity, before the glass gets its
  window and the slider's gravity.
- **Gravity in the column** is buoyancy measured from the vapor's density, −(ρ − ρ_v)g, which
  leaves the vapor without a force ([walls-and-gravity.md](walls-and-gravity.md)). The slider's
  unit is worked out when the scene starts, from the settled upper droplet's base width and
  liquid: about g = 2.1×10⁻⁵, so the slider reaches 6.4×10⁻⁵.
- **What each cell is made of** (fluid, glass or steel) is the scene's material map, which the
  renderer draws ([renderer.md](renderer.md)); the simulation is given the same cells as solid.
- **Changing scene** ends the old scene and its view and starts the new one between two frames;
  the view's mode is kept, and the camera starts again from its default for the new box.
- **Each frame** the page runs the chosen number of steps, draws, and waits for the GPU to
  finish and then for the display's next refresh. Work can't pile up, and the rate shown is what
  the GPU managed, at most the steps per frame times the display's refresh rate.
- **The picture** is drawn at the screen's own pixels, up to two per CSS pixel. Its
  size on the page is the style sheet's (`web/index.html`): about 16:10 at the tallest, so a narrow
  window doesn't cut off the scene's sides.
- **One step runs before a droplet scene's first picture:** the renderer reads the density from
  the flow field, which the simulation fills as it steps. The pool writes its field at the start.
- **The pool** is a scene of its own (`src/commands/pool.js`), on Kettle's kernel
  ([phase-field.md](phase-field.md)); the page draws it as it draws the others.

## Files

- `web/index.html`, `web/app-page.js`: the page and its controls
- `src/commands/droplet.js`: starting, stepping and resetting the scenes
- `src/commands/column.js`: the column's walls, block and starting droplets
- `src/commands/kettle.js`: the kettle ([kettle.md](kettle.md))
- `src/commands/pool.js`: the pool, its settings and its checks
- `src/commands/view.js`: the camera and view commands
- `tests/render_test.js` (the scene through its commands), `tests/serve_test.js`

## Known limits

- The page's own code (buttons, dragging, the frame loop, changing scene) has no automated test.
  It was checked by hand in the desktop app's built-in Chromium on an Apple M4 Max: each view,
  reset, pause, dragging and zooming, (step 5b) the floor scenes at 45° and 135°, (step 5c)
  the pushed scene: the slider shown only there, the droplet leaning and sliding at 3 times,
  and Reset settling it again with the push kept, (step 5d) the column in the glass, shaded,
  normals and rays views, and the floor drawn, and (step 5e) the Gravity slider shown only in the
  column, the droplets clinging at 1, running down to the floor at 3, and Reset putting them
  back with gravity kept, and (step 8a) the kettle: vapor growing on the block, a bubble leaving
  it, the Heater slider and Reset, (step 8b) its roof and pocket, the new readout and Reset, (step 8c1) its heat in and out, the taller
  kettle and both pages in black, and
  (2026-12-19) the three picture sizes, double-click, and
  right-drag and Shift-drag, these two with events sent by a script, not a mouse.
- The page also ran in Safari on an iPhone 18 Pro (owner, by hand, 2026-12-17): 446 steps a
  second at 40 steps per frame, about 11 pictures a second. Safari is not a target and nothing
  there is tested; on a touch screen there is no way to zoom or slide.
- Speed was measured on one machine only, with a picture of at most 992 × 620, now the Small size: in the built-in Chromium on the M4 Max, at eight
  steps per frame, the page ran about 960 steps a second, which is every frame of its 120 Hz
  display. At 40 steps per frame, where the GPU is the limit, it ran 1,615 steps a second
  (about 40 pictures a second; owner, by hand, 2026-12-17). Headless, a frame of eight steps
  and one picture took 5.3 ms.
- A larger picture costs GPU time the simulation would otherwise have. Headless on the M4 Max
  (2026-12-19, 40 pictures queued at a time), one glass-view picture at 1920 × 1200 and at
  3840 × 2160 pixels took 1.5 and 2.9 ms for the floating droplet, 2.1 and 4.4 ms for the column,
  2.7 and 5.2 ms for step 8a's straight kettle (not timed again with its roof and pocket), and 3.6 and 7.3 ms for the pool. Not timed on the RTX 4090.
- **The 135° floor is steeper than 135°:** the app's droplet holds the volume of a sphere of
  radius 20, smaller than the validation's small droplet (24), which settled at 140° on a 135°
  floor ([contact-angle report](../validation/contact-angle.md)); the app's settles about that
  steep or steeper (not measured). 45° and 90° are within a degree at radius 24.
- Reset rebuilds the starting state on the page's main thread: about 85 ms on the M4 Max, during
  which the view doesn't turn. In the pushed scene the droplet then settles for 8,000 steps
  first, a few seconds of GPU work during which the picture stands still (not timed).
- The published site is the whole repository at its latest `main`, docs included, and changes
  with every merge.
- Opening the page downloads the studio photograph, 16.8 MB, before the first picture.
- The page shows steps a second, not a fraction of real speed: the real-time scale is chosen
  with the finished kettle's (step 8d).
- **The column's droplets don't last.** This model fluid's small droplets feed larger ones
  through the vapor far faster than water's do ([liquid-vapor-force.md](liquid-vapor-force.md),
  "Known limits"). Without gravity the lower droplet lost a quarter of its liquid to the upper
  one in 24,000 steps (some 20 seconds at 1,200 steps a second). Gravity turns it round and
  speeds it up: the higher droplet feeds the lower. At 1 the upper droplet clings but has lost
  half its liquid by step 28,000; at 1.5 it sags 7 cells, stays, and is gone by step 18,000; at
  2 it runs half way down and is gone by step 14,000; at 3 both reach the floor within 6,000
  steps. Seen headless, through the scene's commands, when the scene was built. Step 5d's three
  droplets (one on the block) ripened into one in about 16,000 steps; droplets of volume radius
  13 were gone in 6,000.
- **The slider's unit is an estimate, and is the upper droplet's.** The lower droplet is the
  same size, so its unit is about the same; a droplet that has grown or shrunk holds a different
  gravity.
- In the column's reset the droplets settle for 4,000 steps first, during which the picture
  stands still (not timed).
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
- **The picture starts Large, with a menu for smaller ones**, so people with slower or faster
  machines can choose (the menu: owner, 2026-12-19; its three sizes and the start at Large:
  recommended, owner OK'd, 2026-12-19). The explanations moved below the picture to make room.
- **The simulation runs live and the blob starts stretched**, so the picture shows the physics
  moving, not a still sphere (recommended, owner OK'd, 2026-12-17). A stretch of 1.5 stayed
  stable; larger ones were not tried.
- **Two droplets on the glass, none on the block** (recommended, owner OK'd, 2026-12-18): of
  step 5d's three, the block's evaporated first and fed the others, and held droplets must settle
  before they are held, which uses up ripening time. Two of volume radius 16, on opposite walls
  at different heights, last several times longer.
- **The column's gravity is buoyancy from the vapor's density** (recommended, owner OK'd,
  2026-12-18): from the fluid's mean, a sealed column's vapor is pressed against the lid, 47%
  denser there at g = 3×10⁻⁵, and the run breaks down at 6×10⁻⁵
  ([sealed-column report](../validation/sealed-column.md)).
- **Gravity is a slider that runs past where droplets break free** (recommended, owner OK'd,
  2026-12-17), in multiples of the estimated hold, as the Push slider is: a lattice gravity
  would mean nothing to a visitor.
- **The floor scenes offer the three angles the contact-angle suite was built to mark** (step
  5b): 45°, 90° and 135°, chosen from a list rather than a free slider.
- **Hysteresis is shown with a push slider, not fixed scenes** (owner, 2026-12-17): the
  interesting thing is the threshold, which a slider lets a visitor find.
- **The page waits for the GPU every frame** (step 4a): without it a slow GPU would queue steps
  faster than it runs them, and the steps-a-second figure would count work not yet done.
