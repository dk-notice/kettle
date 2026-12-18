# Renderer

## What it does

Draws the liquid's surface straight from the simulated density field. Nothing is modelled or
drawn by hand: where the picture shows a surface, the field has one.

Five views:

- **glass:** the liquid as a clear, faintly tinted glass in a photo studio. Its surface mirrors
  the studio's lights, and the room shows through it, bent and upside down as through a lens. The
  backdrop is a flat dark gray, with the simulated box in outline.
- **shaded:** the surface lit from one side on a plain light backdrop.
- **normals:** each point colored by the direction the surface faces (red, green, blue for x, y,
  z).
- **depth:** each point shaded by its distance from the camera, white nearest.
- **thickness:** each point shaded by how far its ray runs inside the liquid, white being the
  box's diagonal.

The last four are debug views. The liquid's glass look is a look only: the model fluid has no
refractive index or color of its own, so the page borrows water's index and a faint tint.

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
  farthest (`depthRange`); thickness is the path's length over the box's diagonal. Drawn into a
  float picture, a test reads them back exactly.

### The glass view

- **At the surface the light splits.** A share is mirrored, by Schlick's approximation to
  Fresnel's equations: 2% head on for an index of 1.33, rising to all of it at a grazing angle.
  The rest bends into the liquid by Snell's law.
- **Inside, the ray is marched again** until the density falls back below the threshold, and the
  light is tinted by the distance travelled (Beer-Lambert: what is left after L cells is
  exp(−a L), with a = 0.011, 0.003 and 0.0018 a cell for red, green and blue).
- **At the far surface it splits again:** part bends out into the studio, part is mirrored back
  in. Past 49° to the surface's direction all of it is mirrored (total internal reflection).
  Three stretches inside the liquid are followed; what is still inside after the third is taken
  from the direction it is heading.
- **The studio is a photograph** of a real photo studio in every direction at once: "Studio Small
  09" by Sergej Majboroda (Poly Haven, CC0; [ASSETS.md](../../ASSETS.md)). A ray that leaves the
  liquid, or is mirrored off it, takes the photograph's light in its direction. The studio lights
  the liquid but is not drawn behind it.
- **The photograph is stored as plain numbers:** 1024 × 512 pixels of 16-bit floats (4.2 MB),
  written once by `scripts/convert-studio.swift`, which reads the original Radiance `.hdr` with
  macOS's own image reader and averages each four pixels into one. Its brightest value is 524,
  against a white backdrop near 1 and walls well under it.
- **From light to picture:** the light is multiplied by an exposure of 1.15, passed through the
  Khronos PBR Neutral tone mapper (colors below about 0.76 nearly unchanged, brighter ones rolled off
  towards white) and encoded as sRGB.

## Files

- `src/render/surface.wgsl`, `src/render/surface.js`: the shader and the code that runs it
- `src/render/studio.wgsl`: the studio's light and the tone mapping
- `src/render/studio_small_09.rgba16f`, `scripts/convert-studio.swift`: the photograph and the
  script that converted it
- `src/render/camera.js`: the orbit camera, and the ray through a pixel as the shader casts it
- `src/commands/view.js`: the commands
- `tests/render_test.js`

## Known limits

- Liquid touching a face of the box is drawn cut flat at the face, and the box's wrap-round is
  not shown: a droplet that drifted across a face would appear in two pieces.
- With the camera inside the liquid, the picture shows the box's face as the surface, not the
  liquid's inside.
- The glass and shaded views' looks are checked by eye only; the tests read the debug views,
  and of the glass view only that it draws colors on one flat backdrop.
- In the glass view a ray that has left the liquid is not followed further: it takes the
  studio's light even if more liquid lies in its way, so a second droplet behind the first would
  not show through it, and the box's outline is not seen through the liquid.
- Every view needs the studio photograph: if it fails to load, the page shows the error and no
  picture, the debug views included.
- The tint is set per cell, not per millimetre: a bigger grid gives a deeper color.
- The softboxes in the photograph have honeycomb diffusers, a grid of fine cells. Refraction
  magnifies them, most near the droplet's rim, so they show as patches of stripes and
  cross-hatching even at the default view (owner, 2026-12-17, in Chrome on the RTX 4090). They
  are in the photograph, not a fault of the shader. With the photograph at half its size and no
  antialiasing, they also shimmer as the view moves.
- There is no CPU copy of the shader. It is checked against exact geometry (a sphere) and against
  the simulated field instead.
- Checked in Deno's WebGPU and in the desktop app's built-in Chromium on an Apple M4 Max, and by
  the owner in Chrome on the RTX 4090 under Linux (2026-12-17: no errors). Not yet checked in
  Chrome on Windows.

## Decisions

- **The studio is the photograph the owner's Lepine and Antikythera projects use** (owner,
  2026-12-17, step 4b), with their flat dark gray backdrop (sRGB 30, 30, 32), exposure (1.15)
  and tone mapper. A studio drawn in code was built first and looked clean but computer-made:
  five tidy shapes where the photograph has a room. Other Poly Haven studios were looked at;
  "Monochrome Studio 02", with tall strip lights, is the one to try on the glass column.
- **The photograph is stored converted and at half size** (step 4b): the page reads plain floats
  and decodes no image format, and 4.2 MB is a quarter of the full size's 16.8 MB. The surfaces
  are curved and shrink the room, so the loss shows only very close up.
- **The studio is turned 0.59 radians** (by eye, step 4b), so the opening view shows the room's
  bright and dark halves through the droplet. Turned to face the white backdrop squarely, the
  droplet looked like porcelain.
- **Water's refractive index, 1.33, and a faint blue-green tint** (recommended, owner OK'd,
  2026-12-17, step 4b): looks, since the model fluid has neither.
- **Drawing the glass view takes 1.8 ms** for 1954 × 1222 pixels of the 96³ droplet scene on the
  M4 Max, against 1.2 ms for the shaded view in the same run (Deno, GPU work awaited, step 4b;
  step 4a's run, below, measured the shaded view at 1.5 ms).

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
