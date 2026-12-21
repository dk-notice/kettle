# The app page and its scenes

## What it does

The page a visitor opens first. It runs the simulation live and shows it in
one of nine scenes, listed in the Scene menu under the engine each runs on: seven of **Kettle Lab**,
the scientific engine, then two of **Kettle Fun**, the visual one:

- **Boiling kettle:** a sealed column with a pool over a hot steel block, where vapor forms by itself,
  leaves the block as a bubble, condenses on a sloped roof and runs back to the pool through a side
  pocket. The page opens on it, running as fast as the GPU allows. It has a page of its own:
  [kettle.md](kettle.md).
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
- **Pool with bubbles** (Kettle Fun): a different model ([phase-field.md](phase-field.md)):
  a sealed glass box with a pool of liquid under a gas it does not mix with, and five bubbles, 8
  to 20 cells across, that rise from near the floor and burst at the surface. **Gravity**,
  **Surface tension** and **Viscosity** sliders change the simulation as it runs, in its own
  units. The numbers in the panel add three checks: the liquid's volume since the start, the
  range of the field that tells liquid from gas, and the fastest flow. Settings too fast for the
  method make the run fail; the page says so, and Reset starts it again.
- **Boiling pool** (Kettle Fun): the same pool with, in place of the five bubbles, a hot metal
  plate set into the floor ([liquid-heat.md](liquid-heat.md)). Bubbles form on it where the
  liquid is hot enough, and grow and shrink by the heat round them, simulated as particles
  ([particle-bubbles.md](particle-bubbles.md)). Two more sliders: **Heater**, how many degrees
  above boiling the plate is, and **Buoyancy**, how many times the pool's gravity lifts the
  bubbles. The checks add how many small bubbles are alive and the liquid's mean temperature.

## How to use it

Online: <https://dk-notice.github.io/kettle/> in Chrome, or in Safari on an iPhone. Locally: start the server
(`deno run --allow-net=127.0.0.1 --allow-read=web,src web/serve.js`) and open
<http://127.0.0.1:8000/>.

- **Drag** turns the view; **scroll** zooms. **Right-drag**, or **Shift-drag** (or
  Ctrl-drag, a Mac's right-click), slides the scene
  with the cursor; turning and zooming then center on the new spot. The slide stops when the
  middle of the picture (of the part the panel leaves clear) reaches the edge of the box's outline, so the scene can't be lost.
  **Double-click** goes back to the starting view.
- **On a touch screen:** one finger turns the view; two fingers **pinch** to zoom and slide the
  scene as they move the same way; a **double tap** goes back to the starting view. Buttons, menus and
  sliders are at least 44 points tall there, Apple's size for a touch target.
- **Scene** chooses the kettle, the floating droplet, a floor at one of three angles, the pushed
  droplet, the glass column, the pool or the boiling pool; the new scene starts from the beginning, and the
  texts change to the ones about it.
- **The address names the scene:** `?scene=` with `kettle`, `floating`, `floor-45`, `floor-90`,
  `floor-135`, `pushed`, `column`, `pool` or `boiling` opens that scene, e.g.
  <https://dk-notice.github.io/kettle/?scene=boiling>. No name, or one not in that list, opens the
  kettle. Choosing a scene in the menu puts its name in the address, without reloading, so a
  reload or a copied link opens the same scene. The page reads only its own address.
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
- **Heater** sets the block's temperature in the kettle ([kettle.md](kettle.md)) and the
  plate's in the boiling pool ([liquid-heat.md](liquid-heat.md)).
- **Reset** puts the droplet back to its start (in both pools the sliders keep
  their settings; the pool gets its five bubbles back, and the boiling pool starts without
  bubbles, a degree below boiling); the step count starts again (in the pushed
  scene, from 8,001, and in the column from 4,001: the settling steps count). It is greyed out
  until a reset's steps are done, and while a scene is changing; dragging, double-click, zoom and Push do nothing until the new scene is in
  place, and a View chosen meanwhile is applied to it.
- If the GPU is lost or reports an error, the simulation stops and the page says so in red.
- **Pause / Run** stops and restarts the simulation; the view still turns while paused.
- **Speed** (the kettle only) holds the simulation to a share of real speed, from 0.5% to 5 times
  real speed, or **Full**, where each scene starts: all the GPU manages. It does not stop at real
  speed; a share the GPU can't reach runs as Full does.
- **Steps per frame** (1 to 40) sets the most simulation steps run between two pictures. The
  kettle starts at 40, Kettle Fun's two pools at 12, the other scenes at 3.
- **View** switches between the glass look and the debug views ([renderer.md](renderer.md)).
- **Sharpness:** how many of the screen's pixels are drawn: Full, Medium (half of them) or Low (a
  quarter), stretched over the window. Lower is less work for a slow GPU. Every scene starts at Full; a choice made stays when the scene changes, but not when the page
  is reloaded.
- **The window:** the picture fills it, and the controls, numbers and notes are in a panel at its
  right. **Hide controls**, or the H key, folds the panel away; **Full screen**, or F, gives the
  page the whole screen (not offered on an iPhone, whose Safari has no full screen for a page).
  The scene is centered in what the panel leaves clear. In a window under 960 CSS pixels wide and
  taller than wide, or under 640 wide, the panel lies over the bottom half instead, starts folded,
  and the scene moves up into the top half while it is open; a phone held sideways keeps it at the
  side. The engine's name, what it is for and that the fluid is a model fluid are always shown, at
  the top left, and under them, once the simulation runs, the steps a second ("Paused" while
  paused); on a phone the box takes the width the buttons leave. The panel's text can't be
  selected, so a drag on it scrolls it, with a finger too. Nothing is put under a
  phone's notch, rounded corners or home bar.
- The numbers in the panel show the step count, the steps the GPU finished each second and
  the box's size in cells; in the kettle also the share of real speed and the simulated time
  ([real-speed.md](real-speed.md)), and the scene's own measurements.
- Under the Scene menu, always shown: the scene in a sentence or two of plain words.
- Under the numbers, five notes that open when clicked, one at a time: **How this scene works**;
  **Where this falls short** (Kettle Lab: measured errors and limits) or **Where this cheats**
  (Kettle Fun: the shortcuts chosen for looks); **About** the engine, for someone who has never met
  a fluid simulation; **What the numbers mean**; and **Using the view**.

The benchmark and the source are linked at the foot of the panel ([benchmark.md](benchmark.md)).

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
- **Each frame**, at the display's refresh, the page hands the GPU the frame's steps and its
  picture, unless two frames it handed over earlier are still unfinished: then it leaves that
  refresh out. So the GPU always has one frame waiting while it works on another, and work can't
  pile up. Steps are counted when the GPU has finished them, so the rate shown is what it managed:
  at most the steps per frame times the display's refresh rate.
- **How many steps a frame runs** is the Speed control's (`src/commands/pace.js`): the steps a
  second asked for, times the time since the frame before, with parts of a step carried over and
  never more than Steps per frame. Steps a slow GPU could not run are dropped, not saved up.
- **The picture** is drawn at the screen's own pixels, up to two per CSS pixel along each side,
  times the Sharpness. Each frame the page tells the renderer what share of the width (a panel at
  the side) or of the height (a panel over the foot) the panel hides; the camera centers the scene
  in the rest and, where that is narrow, sees a wider field so that the scene's sides aren't cut
  off ([renderer.md](renderer.md)).
- **Touch** is read from pointer events: the page keeps each finger on the picture, turns the view
  with one, and with two zooms by the change in their distance and slides by their middle's
  move. A touch screen sends no double-click to a picture that takes its own gestures, so the page
  counts a double tap itself: two taps within 350 ms and 30 CSS pixels.
- **One step runs before a droplet scene's first picture:** the renderer reads the density from
  the flow field, which the simulation fills as it steps. The pool writes its field at the start.
- **The pool** is a scene of its own (`src/commands/pool.js`), on Kettle Fun's kernel
  ([phase-field.md](phase-field.md)); the page draws it as it draws the others. The boiling
  pool is that scene started with a plume (a hot plate and its sites) in place of its five bubbles.

- **The texts** are all in `web/index.html`. Each names the scene kinds or the engine it is for
  (`data-scene`), and the page hides the rest.

## Files

- `web/index.html`, `web/app-page.js`: the page and its controls
- `src/commands/droplet.js`: starting, stepping and resetting the scenes
- `src/commands/column.js`: the column's walls, block and starting droplets
- `src/commands/kettle.js`: the kettle ([kettle.md](kettle.md))
- `src/commands/pool.js`: the pool and the boiling pool, their settings and checks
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
  right-drag and Shift-drag, these two with events sent by a script, not a mouse, and (step 8d1)
  the new layout at 445 and 1,440 pixels wide, the page opening on the kettle, the Speed control
  at 0.5%, 5%, 100% and Full, Pause, Reset, and each kind of scene with its own controls, numbers
  and note; the sliders were set by a script, and (step 8d2) the panel's fold, the scene beside it at
  1,728 and 980 pixels wide and without it at 390, Sharpness, Reset and Pause, and every scene
  but the 135° floor; sliding, zooming and double-click with events sent by a script, and
  (2026-12-20) the two-engine menu, every scene with its own texts, set by a script, and the notes opening one at
  a time, at 1,440 and 390 pixels wide.
- **Full screen** works in Chrome on the RTX 4090, from the button and from F (owner, by hand,
  2026-12-20). The desktop app's built-in browser never answers either, on the M4 Max or the 4090.
- **On the RTX 4090** (2026-12-20, the desktop app's built-in Chromium 156 under CachyOS, not
  Chrome itself; Claude, with scripts and screenshots): every scene ran without an error, and all
  but the floating droplet were looked at; the column in each view, its Gravity slider (droplets running down at
  3, back on Reset with gravity kept), the floors at 45°, 90° and 135°, and the pushed droplet
  sliding at 3. In the column at gravity 1, about 40,000 steps after Reset, the upper droplet had
  fed the lower one through the vapor and the grown droplet had run down to the floor; not
  compared with the M4 Max at that step. In Chrome itself on the 4090 the pool scenes look the
  same as in the built-in browser (owner, by hand, 2026-12-20).
- With the panel open over a phone's foot the scene is drawn in the top half, smaller; the title
  box may cover the top of a tall scene.
- The page ran in Safari on an iPhone 18 Pro (owner, by hand, 2026-12-17, before Kettle Fun and
  the touch gestures): 446 steps a second at 40 steps per frame, about 11 pictures a second.
  The boiling pool, timed there through macOS's iPhone Mirroring (2026-12-20, after K4, the
  online page, 12 steps per frame): 142 to 145 steps a second at Full sharpness, 154 to 159 at
  Medium and 159 at Low, about 13 pictures a second. The phone is held back by the simulation,
  not by drawing. After K5a (the same way, Full sharpness, its default 12 steps per frame): 158 to
  161 steps a second, so the warm rise and the burst push cost it nothing measurable.
- **Touch is checked only with pointer events sent by a script** (2026-12-20), in the built-in
  Chromium at 375 × 812 and 812 × 375: pinch, a two-finger slide, a one-finger turn, a double tap,
  and a drag then a tap not counted as one. On a real iPhone it is the owner's to try. The iOS
  Simulator's Safari showed the layout (the title clear of the Dynamic Island, the panel above
  Safari's toolbar, no full-screen button) but has no GPU adapter, so no scene ran there.
- Speed was first measured with a picture of at most 992 × 620: in the built-in Chromium on the M4 Max, at eight
  steps per frame, the page ran about 960 steps a second, which is every frame of its 120 Hz
  display. At 40 steps per frame, where the GPU is the limit, it ran 1,615 steps a second
  (about 40 pictures a second; owner, by hand, 2026-12-17). Headless, a frame of eight steps
  and one picture took 5.3 ms.
- A larger picture costs GPU time the simulation would otherwise have. Headless on the M4 Max
  (2026-12-19, 40 pictures queued at a time), one glass-view picture at 1920 × 1200 and at
  3840 × 2160 pixels took 1.5 and 2.9 ms for the floating droplet, 2.1 and 4.4 ms for the column,
  2.7 and 5.2 ms for step 8a's straight kettle (not timed again with its roof and pocket), and 3.6 and 7.3 ms for the pool (its box then 192 cells tall; the shorter one fills more of the picture, and is not timed). Not timed headless on the RTX 4090 (the page's speeds there are below).
- A 1,728 × 1,000 window on a screen of two pixels per CSS pixel draws 3,456 × 2,000. Headless on the
  M4 Max the same way (step 8d2), at Full, Medium and Low: the kettle 6.3, 4.0 and 2.9 ms a picture,
  and in the box of 128 cells (K4, the best of three runs of 30 queued) the pool 7.6, 4.8 and 3.5, the boiling pool
  13.4, 10.3 and 6.4 (33.2, 20.4 and 13.8 before K4). In the built-in Chromium the
  kettle ran about 1,350 steps a second in that window at Full, 7.5% of real speed, against 1,460 with
  step 8d1's picture of 2,786 × 1,440; the boiling pool, at Full in a 1,528 × 2,142 picture, about
  450 steps a second at 12 steps per frame (K4).
- On the RTX 4090 in the built-in Chromium (2026-12-20), steps a second at Full sharpness, read
  from the page after about ten seconds, in a 1,280 × 960 picture and a full-screen 3,838 × 1,910 one:

  | Scene | Steps per frame | 1,280 × 960 | 3,838 × 1,910 |
  |---|---|---|---|
  | Boiling kettle | 12 | 2,106 (12% of real speed) | 2,017 (11%) |
  | Boiling kettle | 40 | 3,228 (18%) | 3,156 (17%) |
  | Glass column | 12 | 2,832 | not timed |
  | Pool with bubbles | 12 | 1,460 | 1,335 |
  | Pool with bubbles | 40 | 1,783 | not timed |
  | Boiling pool | 12 | 744 | 698 |
  | Boiling pool | 40 | 887 | not timed |

  The boiling pool at Medium and Low: 802 and 846 at 1,280 × 960, 765 and 801 at full screen. So
  on the 4090 the picture costs little even full screen; the simulation is the limit.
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
- Only the kettle shows a share of real speed: the droplet scenes have no gravity to set a
  step's length in seconds by, the column's is a slider, and the pool is another model.
- Before the page measures a scene (once a second, in the kettle and the pool) it waits for the
  frames in flight to finish, so that their time stays on the clock: only the read-back's time
  is left out of the steps a second.
- With one frame waiting, a drag or a slider shows on screen up to one frame later than before.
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
  (the test allows it 4,000). That is why the droplet scenes start at three steps per frame: at
  eight, on a 120 Hz display, it was over in a second.

## Decisions

- **The app is published with GitHub Pages from `main`'s top folder** (recommended, owner OK'd,
  2026-12-17): there is nothing to build, so no workflow is needed. `.nojekyll` makes GitHub
  serve the files as they are, and the top-level `index.html` forwards to `web/`. A workflow
  publishing only `web/` and `src/` was the alternative; it adds a moving part for no gain here.

- **The app is the front page; the benchmark has its own** (`web/benchmark.html`) (recommended,
  owner OK'd, 2026-12-17).
- **The picture fills the window, with the controls in a panel over it** (step 8d2; asked for by the
  owner, 2026-12-19; this layout recommended, owner OK'd, 2026-12-20). Before, it took up to 80% of
  the window's height, with the controls and notes below. The panel is at the side because the tall
  scenes leave sky there. A picture in the shape of the scene's box was not taken: the window's shape
  wastes none of it.
- **Sharpness in place of the Picture size menu** (step 8d2; recommended, owner OK'd, 2026-12-20).
  The size menu (owner, 2026-12-19) was there so people with slower machines could choose; a picture
  that always fills the window needs another way to do less work.
- **The boiling pool starts at Full, as every scene does** (K4): step 8d2 started it at Medium,
  when its picture took about four times the kettle's. With the live bubbles gathered, its
  picture at Full takes less than one at Medium did ([renderer.md](renderer.md), "Known limits").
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
- **The page keeps one frame waiting for the GPU, and no more** (step 8d1; step 4a's page waited
  for each frame to finish before starting the next). Waiting left the GPU idle until the
  display's next refresh: in the built-in Chromium on the M4 Max, with the kettle at 40 steps per
  frame and a picture of 2,786 × 1,440 pixels, it ran about 1,255 steps a second, against 1,460
  with one frame waiting, 16% more, and 1,460 with two. Two waiting gains nothing and puts the
  picture a frame further behind the mouse. Without any limit a slow GPU would be handed steps faster than it
  runs them.
- **The page opens on the kettle, at Full speed and 40 steps per frame** (step 8d1; recommended,
  owner OK'd, 2026-12-19): at the droplets' 3 steps per frame its first vapor would take 45
  seconds on a 120 Hz display and its first bubble over four minutes.
- **Kettle Fun's pools start at 12 steps per frame** (step K1b; recommended, owner OK'd, 2026-12-20). At
  the droplets' 3, where they started before, the boiling pool ran 146 steps a second in the built-in
  Chromium on the M4 Max, with a picture of 1,080 × 1,515, and the owner found it too slow. At 12, in the shorter box and with a picture of
  2,444 × 1,414 pixels, it ran 367, about 31 pictures a second. More steps per frame run faster but
  less smoothly: with a picture of 1,528 × 2,142, 12 gave 376 at 31 pictures a second and 16 gave 426 at 27.
- **The Speed control is a share of real speed, in fixed stops past real speed** (step 8d1; no
  stop at real speed: owner, 2026-12-17). It is shown only where a step has a length in seconds.
- **The scenes are split by engine, and each engine says where it cheats or falls short** (owner,
  2026-12-20; the layout and the wording recommended, owner OK'd, the same day). One menu with two headings, not a
  switch beside it: a switch would add a click and say nothing the headings don't. The engine's
  name stays on screen with the panel folded, so what kind of simulation it is never hides.
- **The look: quiet controls, the numbers as labelled figures, one scene's notes at a time**
  (step 8d1; the owner asked for an elegant page, not a fancy one, 2026-12-19). Before, the
  numbers were one long line of text and all four notes showed at once.
