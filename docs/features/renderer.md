# Renderer

## What it does

Draws the simulation straight from its own fields: the liquid's surface from the simulated
density, and the walls from the simulation's solid cells, each drawn as glass or as steel.
Kettle Fun's particle bubbles, too small for the fields, are drawn as the spheres the simulation
holds them as. Nothing is modelled or drawn by hand: where the picture shows a surface, the
simulation has one.

Seven views:

- **glass:** the scene as a physical object under a real sky. The liquid is a clear, faintly
  tinted glass; the walls are clear, green-edged window glass or polished steel. Surfaces mirror
  the studio's light, and the sky shows through the liquid and the glass, bent as a lens bends
  it. Around the object is the same sky, with the simulated box in outline. In the boiling pool,
  warm liquid bends light more weakly than cool, so the view through the plume shimmers, and the
  hot plate glows by its Heater setting (both K5b, both boosted cheats).
- **shaded:** the liquid and the steel lit from one side on a plain light backdrop.
- **normals:** each point colored by the direction the surface faces (red, green, blue for x, y,
  z).
- **depth:** each point shaded by its distance from the camera, white nearest.
- **thickness:** each point of liquid shaded by how far its ray runs inside the liquid, white
  being the box's diagonal.
- **rays:** each pixel colored by the direction the glass view's light finally came from (red,
  green, blue for x, y, z): where the ray headed when it left the box (after its
  last surface, or its last bend in warm liquid).
- **temperature:** each pixel colored by the hottest liquid along its line of sight, looking
  through glass, steel and gas alike: blue 5 degrees below boiling, white at boiling, yellow at
  8 above and red at 16 (`TEMPERATURE_SCALE` in `src/render/surface.js`). In a scene without a
  temperature the liquid shows white. Built in K5a, to see the boiling pool's warm plumes
  ([liquid-heat.md](liquid-heat.md)).

The last six are debug views. Shaded, normals, depth and thickness look through glass: they show
the liquid and the steel, so a droplet behind a glass wall is seen. Glass and rays follow the
light through everything. The looks are looks only: the model fluid has no refractive index or
color of its own, so the page borrows water's index and a faint tint, and the walls are glass or
steel only in the picture (the simulation knows only solid or not).

## How to use it

On the app page ([app.md](app.md)): drag to turn the view, right-drag or Shift-drag to slide it,
scroll to zoom, double-click to go back to the start, and pick the view from the list. From code, the commands in `src/commands/view.js`: `createView`, `orbitView`,
`panView`, `recenterView`, `zoomView`, `setViewMode`, `drawView`, `endView`. A scene says what its cells are made of with a
material map, one byte a cell (`MATERIAL` in `src/render/surface.js`: fluid, glass, metal); the
solid cells in it should be the simulation's.

## How it works

- **The field the renderer samples.** Once a picture, a compute pass (`src/render/field.wgsl`)
  writes a 3D texture with a texel a cell: the density, 1 where a cell is solid, 1 where it
  is metal, and the liquid's temperature in a scene that has one, as half floats. A solid cell
  takes its fluid neighbours' temperature as it takes their density (below), so the temperature
  runs on into a wall with no step that the shimmer would read as a cold layer. The raymarch then reads all four at a point with one hardware trilinear sample. The
  temperature, like the particle bubbles, is in one of two buffers the simulation swaps between,
  so the scene says which holds it now at each picture. Cell n's value sits at n + 0.5; past the box's faces the nearest cell's value
  is used.
- **Solid cells hold no density** (the simulation skips them), so the pass gives each the mean
  density of its fluid face neighbours (with none, of its fluid edge neighbours, as at the edge
  of an inside corner), as the simulation gives a 90° wall its ψ. Without it the liquid would
  show a thin gap of vapor along every wall. Views that look through glass treat it as empty,
  not as that density.
- **Raymarching.** One triangle covers the picture. For each pixel the fragment shader casts a
  ray from the camera and steps along it 0.7 cells at a time, from two cells before the box to
  two cells past it, asking what each point lies in: steel where the metal value is 0.5 or more,
  glass where the solid value is (glass and rays views only), liquid where the density passes the
  threshold, vapor otherwise. Outside the box is vapor. When the answer changes, eight bisections
  place the surface to about 0.003 cells.
- **The surfaces.** The liquid's is at the density threshold, halfway between the vapor's and the
  liquid's density at the scene's temperature (the Maxwell construction's values); in the pool,
  where the phase field is 0.5. A wall's is at
  the solid value's half level: on a flat wall exactly halfway between the last fluid cell and
  the first solid one, where the simulation's bounce-back puts it. Liquid reaching a face of the
  box is cut flat there.
- **A surface's direction** is against the gradient of the density, or of the solid or metal
  value at a wall, by central differences one cell either way. On the box's faces it is the
  face's own direction: the texture is clamped there, so the gradient says nothing across it.
- **The camera** orbits the box's centre with the grid's z axis up. Its elevation stops at 85°,
  short of the poles, where "up" has no direction. It starts 1.6 box diagonals away, 20° above
  the horizontal, with a 36° field of view; zoom stops between a quarter of the diagonal and
  four times it. In a picture too narrow for the box's sides the field of view widens until they fit
  (with 8% to spare, enough for turning; tilted steeply, the kettle's corners can pass the sides by up
  to 13%), and where the page's panel hides part of the width (step 8d2) or of the
  height (a panel over a narrow window's foot, 2026-12-20), the scene is centered and fitted in the rest
  by shifting the rays, not by turning the camera. Panning moves the point it orbits, across the picture's plane, as far as the
  edge of the box's outline in the picture. The depth view's scale is measured from the box's center, so it still spans the box then.
- **The simulation's buffer is only read.** The renderer copies the density into its own texture
  and writes nothing back.
- **The debug views carry numbers.** Alpha is 1 on a surface and 0 off it; normals and rays are
  stored as 0.5 + 0.5 n; depth runs linearly from white at the nearest the box can be to black at
  the farthest (`depthRange`); thickness is the path's length over the box's diagonal. Drawn
  into a float picture, a test reads them back. The temperature view's alpha is 1 where the
  line of sight met liquid; its colors are a scale to read by eye, not numbers.

- **Particle bubbles** ([particle-bubbles.md](particle-bubbles.md)) are spheres of gas, read
  from the simulation's own buffer at each picture. A compute pass (`src/render/bubble_list.wgsl`)
  first gathers the live ones, skipping the empty slots, into a short list with a box round them
  all; a ray that does not cross the box tests no bubble, and one that does tests only the list.
  A ray running through liquid is tested against those bubbles for where it first enters one, and that is taken if it comes before the
  field's next surface; inside a bubble the ray runs to the sphere's far side, where the field
  says what lies beyond. Where the field says liquid but the point lies inside a bubble (the
  pool's surface over a bubble that has reached it, or a bubble overlapping another), the ray
  is in that bubble with no surface between. A bubble's surface faces along its radius.
  Bubbles lie inside the liquid, so with the camera outside it the views that show the first
  surface (shaded, normals, depth) do not show them; glass, rays and thickness do.

### The glass view

- **At each surface the light splits.** A clear surface (liquid or glass) mirrors a share by
  Schlick's approximation to Fresnel's equations: 2% head on between vapor and liquid (index
  1.33), 4% between vapor and glass (1.5), rising to all of it at a grazing angle. The rest bends
  through by Snell's law. Past the critical angle (49° from liquid into vapor, 42° from glass)
  everything is mirrored.
- **The larger share is followed,** the smaller takes the studio's light in its direction
  (Whitted-style ray tracing, one branch deep). Up to ten surfaces are followed, 16 in a scene with particle bubbles (each on the way takes two); what is still
  carried after the last takes the studio's light where it heads.
- **Steel mirrors,** tinted by Schlick's approximation with stainless steel's reflectance
  head on (0.56, 0.57, 0.58), the value real-time rendering's tables of F0 give.
- **Inside the liquid and the glass the light is tinted** by the distance travelled
  (Beer-Lambert: what is left after L cells is exp(−a L)). The liquid's a is 0.011, 0.003 and
  0.0018 a cell for red, green and blue; the glass's 0.03, 0.008 and 0.02, green as window glass
  is, which shows most along the walls' edges.
- **The studio is a photograph** of a real sky at dusk in every direction at once: "Qwantani
  Dusk 2 (Pure Sky)" by Greg Zaal and Jarod Guest (Poly Haven, CC0;
  [ASSETS.md](../../ASSETS.md)). A ray that
  leaves the box, or a share split off it, takes the photograph's light in its direction. A
  ray that meets nothing shows the photograph in its own direction, so the sky seen through
  the glass is the sky drawn round the object.
- **The photograph is stored as plain numbers:** 2048 × 1024 pixels of 16-bit floats (16.8 MB),
  written once by `scripts/convert-studio.swift`, which reads the original OpenEXR `.exr` with
  macOS's own image reader and averages each four pixels into one. Its brightest value is 10:
  the sun has set, and there is no lamp in it.
- **Warm liquid shimmers** (K5b). In a scene with a temperature, the liquid's refractive index
  is 1.33 plus `INDEX_PER_DEGREE` times its temperature above boiling (`src/render/surface.js`):
  water's change near boiling, −2.7×10⁻⁴ a degree at 589 nm, worked out from the IAPWS 1997
  formulation (Harvey et al. 1998) between 99 and 101 °C, times `SHIMMER_BOOST`, 25. Inside the
  liquid the ray runs in straight legs 5 cells long and turns at the end of each by the ray
  equation of geometrical optics, d(n d)/ds = ∇n (Born & Wolf, section 3.2), one leg at a time
  as in Ihrke et al. 2007's rendering of gradient-index media: towards the cooler liquid, by the
  temperature's gradient across its path (central differences one cell either way). Its
  surfaces use the same index where they are. So the view through a moving plume wavers: the
  plate, the bubbles over it and the pool's walls ripple. The legs don't count among the
  surfaces a ray is followed through; past 64 legs it runs straight.
- **The hot plate glows** (K5b). Steel gives off `plateGlow` of the plate's temperature
  (`src/render/surface.js`) on top of what it mirrors: a black body's color (Planck's law at
  610, 550 and 465 nm), taken from 750 K at a plate at boiling to 1,250 K at 16 degrees above,
  so dull red near 8 and orange at 16, with its brightness rising as the square of the setting.
  The scene's metal is only its plate, and only the pool with a plume gives the renderer a
  plate (`plateTemperature` in `src/commands/pool.js`); the kettle's and the glass column's steel
  blocks do not glow.
- **From light to picture:** the light is multiplied by an exposure of 0.5, passed through the
  Khronos PBR Neutral tone mapper (colors below about 0.76 nearly unchanged, brighter ones rolled
  off towards white) and encoded as sRGB.

## Files

- `src/render/surface.wgsl`, `src/render/surface.js`: the raymarch and the code that runs it
- `src/render/field.wgsl`: the pass that writes the sampled field
- `src/render/bubble_list.wgsl`: the pass that gathers the live particle bubbles
- `src/render/studio.wgsl`: the studio's light and the tone mapping
- `src/render/qwantani_dusk_2_puresky.rgba16f`, `scripts/convert-studio.swift`: the photograph and
  the script that converted it
- `src/render/camera.js`: the orbit camera, and the ray through a pixel as the shader casts it
- `src/commands/view.js`: the commands
- `tests/render_test.js`

## Known limits

- The box's wrap-round is not shown: liquid touching a face is drawn cut flat there, and a
  droplet that drifted across a face would appear in two pieces.
- With the camera inside the liquid, the debug views show where its line of sight leaves the
  liquid, as if it were the surface in front.
- **The shimmer costs drawing time** in liquid with a temperature: headless on the M4 Max, the
  boiling pool's glass view at 1,920 × 1,200 after 8,000 steps took 9.1 to 11.4 ms with it,
  against 7.2 to 8.7 without (K5b, four runs). It is followed only in the glass and rays views.
  The legs follow the bend only to first order, and the temperature is read from half floats.
- **The glow lights nothing round it:** the liquid, the bubbles and the glass show it only where a
  ray meets the plate, or its mirror image, not as light cast on them.
- **The temperature view shows faint stripes** where a line of sight grazes the box's far faces:
  it samples every 0.7 cells along the line, at the same distances for neighbouring pixels.
- The glass and shaded views' looks are checked by eye only; the tests read the debug views, and
  of the glass view only that it draws colors, and the photograph behind the object.
- Each surface splits the light, but only the larger share is followed: a faint second image (the
  far wall of the column mirrored in the near one, say) is the studio's light instead. Steel is
  polished, not brushed: a rough finish needs many rays a pixel.
- **Particle bubbles still cost drawing time.** A ray crossing the live bubbles' box tests every
  live bubble each time it runs through liquid, and again where it enters liquid; in the boiling
  pool the box spans most of the liquid. Headless on the M4 Max (K4; the box 128 cells tall, 30
  pictures queued at a time, the best of three), one glass-view picture at 3,456 × 2,000 took
  13.4 ms for the boiling pool with 33 bubbles alive, against 33.2 ms before the live bubbles
  were gathered and 7.6 ms for the pool. A ray through more than six bubbles runs out of
  surfaces.
- Glass only bends light and tints it; nothing scatters in it, so its edges show no frosting.
- The tints are set per cell, not per millimetre: a bigger grid gives a deeper color.
- The field is stored in half floats: about 0.004 of density near the liquid's 6.5, a few
  thousandths of a cell where the surface lies. A ray through a flat glass slab and off a steel
  mirror leaves within 1.8° of its exact direction (the test's mark, not a measurement): the
  interpolation and the bisection place each wall only so finely.
- Where glass and steel touch, the steel's half level parts them; a ray between the two is not
  followed through a glass-to-steel surface.
- Every view needs the studio photograph: if it fails to load, the page shows the error and no
  picture, the debug views included.
- There is no CPU copy of the shader. It is checked against exact geometry (a sphere, a flat
  wall, a glass slab over a mirror) and against the simulated field instead.
- Checked in Deno's WebGPU and in the desktop app's built-in Chromium on an Apple M4 Max, and in
  that browser on the RTX 4090 (2026-12-20: every view of the column, the floors; [app.md](app.md)).
  The walls and the column are not yet checked in Chrome itself on the 4090 (step 4b's droplet
  was, by the owner, 2026-12-17).

## Decisions

- **The studio is "Qwantani Dusk 2 (Pure Sky)"** (owner, 2026-12-19, after seeing it beside
  "Boiler Room"): a sky at dusk with nothing on the ground, not a room. The glass shows smooth
  color, peach towards the horizon's glow and blue-gray away from it, where a room gave it
  things to reflect. Before it: "Boiler Room" (owner, earlier on 2026-12-19), "Monochrome
  Studio 02" (owner, 2026-12-17, step 5d) and "Studio Small 09", the photograph of the owner's
  Lepine and Antikythera projects. The tone mapper is Lepine's and Antikythera's.
- **The photograph is the backdrop** (owner, 2026-12-19): with the sky inside the glass and a
  flat dark gray (sRGB 30, 30, 32, as Lepine and Antikythera have it) round it, the owner found
  the picture awkward. The gray suited the rooms, which would have been a blur behind the
  object.
- **The exposure is 0.5** (by eye, 2026-12-19, for the dusk sky; the owner chose the sky from pictures drawn at it): at 1.15, Lepine's value and
  the rooms', the glass washed out to pale pastel, since the sky is bright in every direction
  where a room is mostly dark walls.
- **The studio is turned 0.59 radians** (by eye, step 4b, for "Studio Small 09"): turned to face
  its white backdrop squarely, the droplet looked like porcelain. Kept for "Monochrome Studio 02"
  (step 5d) and "Boiler Room" without retuning, and for the dusk sky after comparing: half a
  turn on (3.73), a droplet lost the horizon's peach glow and was plain blue-gray.
- **The photograph is 2048 × 1024** (owner, 2026-12-19): at 1024 × 512 the reflections in flat
  glass were visibly soft once the picture on the page grew. It is stored converted, at half
  the size of the 4096 × 2048 file it came from: the page reads plain floats and decodes no
  image format. The file is 16.8 MB, where the smaller one was 4.2 MB.
- **Water's refractive index, 1.33, and a faint blue-green tint for the liquid** (recommended,
  owner OK'd, 2026-12-17, step 4b); **window glass's 1.5 and a green tint for the walls, steel
  for the block** (recommended, owner OK'd, 2026-12-17, step 5d). Looks: the simulation has
  neither.
- **The fields are copied into a 3D texture once a picture** (step 5d; step 4a read the density
  from the simulation's buffer). Reading walls from buffers took 8 to 24 reads a march step:
  the floor scene's glass view went from 4.9 ms to 40 ms and the column's took 82 ms. With the
  texture the column's glass view takes 3.2–3.8 ms and the floating droplet's 2.0–2.4 ms, against
  2.5–2.7 ms before (1954 × 1222 pixels, M4 Max, Deno, GPU work awaited).
- **The live bubbles are gathered into a list with a box, once a picture** (K4): every ray tested
  all 384 of the boiling pool's slots, typically about 40 of them alive, and its picture took 4.4 times the
  pool's; now 1.8 times. Sorting the bubbles into a coarse grid, so a ray tests only those near
  it, was not built: worth it only if far more bubbles are alive at once. The list's order
  follows the GPU's threads, so where two bubbles overlap, which one a point counts as inside can
  change from picture to picture (both are gas; they merge at the next step).
- **The shimmer at 25 times water's** (K5b, by eye; owner to judge): at 50 the bubbles over the
  plate smeared into blobs; at water's own strength the plume would bend light by about a
  fraction of a degree, too little to see (an estimate, not measured).
- **Legs of 5 cells** (K5b): with 3 the boiling pool's picture took about half as long again as
  without the shimmer, with 5 about a quarter longer, and the two looked the same.
- **The liquid's surfaces take the warm index too** (K5b): with the plain 1.33 there, light would
  bend at every surface of warm liquid by the difference between the two, which no real surface
  does.
- **The glow: a black body's color, brightness 3 at full, in the studio's units** (K5b; the stove
  ring the owner chose, 2026-12-20; the brightness by eye): a black body's own brightness would
  leave the plate dark below about 12 degrees; at brightness 1.2 the glow at 8 was hard to see
  over the steel's mirror. Brighter, the tone mapper turns it from orange to peach.
- **Ten surfaces, 16 only with particle bubbles** (K2a): following 16 everywhere made a
  picture of the kettle take 4.4 ms in place of 3.4 (1,920 × 1,200, headless, M4 Max), and
  the pool 4.6 in place of 3.7.
- **The larger share of light is followed at each surface** (step 5d). Step 4b followed the ray
  into the liquid and then its mirror images inside; with glass round the liquid, a ray must get
  out of the liquid and through the glass, so it follows what carries the most light.
- **The debug views look through glass** (step 5d): inside the column they would otherwise show
  only the glass.
- **The surface is the half-density level** (`docs/plan.md`, step 4): the same level the
  static-droplet validation measures radii at.
- **z is up**, as in the plan's hydrostatic test (dp/dz).
- **Step 4 was split** into 4a (the surface, the camera, the debug views, the app page) and 4b
  (glass and studio): the first is checked with numbers, the second by eye (recommended, owner
  OK'd, 2026-12-17).
