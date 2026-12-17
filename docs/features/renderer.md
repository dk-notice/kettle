# Renderer

## What it does

Draws the liquid's surface straight from the simulated density field. Nothing is modelled or
drawn by hand: where the picture shows a surface, the field has one.

Three views:

- **shaded:** the surface lit from one side on a plain backdrop, with the simulated box in outline.
- **normals:** each point colored by the direction the surface faces (red, green, blue for x, y,
  z).
- **depth:** each point shaded by its distance from the camera, white nearest.

The glass look (refraction, reflection, absorption) and the studio are step 4b.

## How to use it

On the app page ([app.md](app.md)): drag to turn the view, scroll to zoom, and pick the view from
the list. From code, the commands in `src/commands/view.js`: `createView`, `orbitView`,
`zoomView`, `setViewMode`, `drawView`, `endView`.

## How it works

- **Raymarching.** One triangle covers the picture. For each pixel the fragment shader casts a
  ray from the camera, finds where it crosses the grid's box, and steps along it 0.7 cells at a
  time, reading the density. When the density passes the threshold, eight bisections between the
  last two points place the surface to about 0.003 cells.
- **The threshold** is halfway between the vapor's and the liquid's density at the scene's
  temperature (the Maxwell construction's values).
- **The density between cells** is interpolated from the eight cells round the point (trilinear);
  cell n's value sits at n + 0.5. Past the box's faces the nearest cell's value is used.
- **The surface's direction** is against the density's gradient, by central differences one cell
  either way.
- **The camera** orbits the box's centre with the grid's z axis up. Its elevation stops at 85°,
  short of the poles, where "up" has no direction. It starts 1.6 box diagonals away, 20° above
  the horizontal, with a 36° field of view; zoom stops between a quarter of the diagonal and
  four times it.
- **The field is read where the simulation wrote it:** the flow field, vec4f(u, ρ) a cell, bound
  as a read-only storage buffer. The renderer copies nothing and writes nothing to it.
- **The debug views carry numbers.** Alpha is 1 on the surface and 0 off it; normals are stored
  as 0.5 + 0.5 n; depth runs linearly from white at the nearest the box can be to black at the
  farthest (`depthRange`). Drawn into a float picture, a test reads them back exactly.

## Files

- `src/render/surface.wgsl`, `src/render/surface.js`: the shader and the code that runs it
- `src/render/camera.js`: the orbit camera, and the ray through a pixel as the shader casts it
- `src/commands/view.js`: the commands
- `tests/render_test.js`

## Known limits

- Liquid touching a face of the box is drawn cut flat at the face, and the box's wrap-round is
  not shown: a droplet that drifted across a face would appear in two pieces.
- With the camera inside the liquid, the picture shows the box's face as the surface, not the
  liquid's inside.
- The shaded view's look is checked by eye only; the tests read the debug views.
- There is no CPU copy of the shader. It is checked against exact geometry (a sphere) and against
  the simulated field instead.
- Checked in Deno's WebGPU and in the desktop app's built-in Chromium on an Apple M4 Max. Not yet
  checked in Chrome on Windows.

## Decisions

- **The density is read from the simulation's buffer, not copied to a 3D texture** (step 4a). A
  texture would give hardware interpolation, but drawing 1954 × 1222 pixels of the 96³ droplet
  scene took 1.5 ms on the M4 Max (Deno, GPU work awaited), against 4.2 ms for eight simulation
  steps. Worth revisiting if a bigger grid or the glass look's extra rays make drawing the larger
  share.
- **The surface is the half-density level** (`docs/plan.md`, step 4): the same level the
  static-droplet validation measures radii at.
- **z is up**, as in the plan's hydrostatic test (dp/dz), so the camera needs no change when
  gravity arrives in step 5.
- **Step 4 was split** into 4a (the surface, the camera, the debug views, the app page) and 4b
  (glass and studio): the first is checked with numbers, the second by eye (recommended, owner
  OK'd, 2026-12-17).
