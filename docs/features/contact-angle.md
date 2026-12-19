# Contact angle

## What it does

Sets the angle at which a liquid-vapor surface meets a wall, measured through the liquid. Below
90° the liquid wets the wall and spreads, like water on clean glass; above 90° it shuns it and
beads up, like water on wax. Each solid cell has its own angle, so one part of a wall can wet and
another shun.

A wall can also have **hysteresis**: a window of angles, from the receding angle θR to the
advancing angle θA, inside which a contact line stays where it is. A droplet on such a wall
keeps its place and shape until a push tilts its front edge past θA or its back edge past θR,
as raindrops cling to a window until they grow heavy enough to run.

Checked on droplets resting on a floor, without gravity
([contact-angle report](../validation/contact-angle.md)): a droplet with the volume of a sphere
of radius 24 settles within 1.4° of the angle asked for from 30° to 120°. At 135° it comes out
about 5° too steep; one of radius 48 settles at 136.7° (see "Known limits").

Hysteresis is checked on a droplet with the volume of a sphere of radius 20, settled at 90°
([hysteresis report](../validation/hysteresis.md)): in a 70°–110° window it holds still (it moved
0.000 cells and its angle 0.20° in 16,000 steps); in 40°–80° it spreads to 81.35°, and in
100°–140° beads up to 99.13°. Pushed sideways without a wind in the vapor, it holds at 1.2 times Furmidge's
force (with his factor of 1) and slides at 1.3 times; without a window the push of 0.5 times
moves it 41 cells. The report also gives the angles at the pushed droplet's front and back.

On a vertical wall ([clinging-droplet report](../validation/clinging-droplet.md)) droplets settle
at 59.73°, 90.03° and 120.02° for 60°, 90° and 120°. Under gravity down the wall, as buoyancy
from the vapor's density, a droplet of the same size in a 70°–110° window clings at 1.1 times
Furmidge's weight (g = 1.54×10⁻⁵), sagging 4.8 cells, and slides at 1.3 times it, keeping 98% of
its liquid or more.

## How to use it

An option of the collide-and-stream kernels, with walls and the liquid-vapor force on
([walls-and-gravity.md](walls-and-gravity.md)):

```js
const lattice = await createCollideStream(device, dims, "esoteric-pull", {
  omega: omegaFor(0.1),
  phase, // as on liquid-vapor-force.md
  solid, // 1 where a cell is solid
  contactAngle: 45, // degrees: one for every wall, or an array with one a cell
});
```

A hysteresis window instead of an angle, again one for every wall or an array for each end:

```js
contactAngle: { receding: 70, advancing: 110 },
```

`lattice.setContactAngle(angle)` changes either on a running lattice, for the steps submitted
after it. Without `contactAngle`, walls are at 90°, as in step 5a. An array needs one value a cell; only
solid cells' values are read, and each must lie strictly between 0° and 180°. A contact angle
without `solid` and `phase` is refused, and so is a window whose receding angle exceeds its
advancing one. In the app, the scenes "On a floor at
45°", "90°" and "135°" show it, "Pushed along a floor" shows hysteresis, and "Glass column"
shows droplets clinging to vertical glass under gravity ([app.md](app.md)).

## How it works

- **The idea** (Ding & Spelt 2007, the geometric wetting condition): the surface meets the wall
  at θ when the density's gradient makes the angle θ with the wall's normal. A solid cell is
  given a made-up density that makes this so, and the liquid-vapor force on the fluid next to
  the wall, which sums ψ over the cell's neighbours, takes ψ of that density.
- **Characteristic lines** (Liu & Ding 2015; in the pseudopotential model, Li, Yu & Luo 2019,
  Eq. 11): from the solid cell, two lines leave at π/2 − θ either side of the wall's normal, in
  the plane of the normal and the density's gradient along the wall. They cross the first fluid
  layer |cot θ| cells either side of the fluid cell next to the wall. The density there,
  interpolated between that layer's cells, is read on both lines; the larger is the wall's
  density below 90°, the smaller above. The wall's density is always one the fluid has.
- **Per face:** a solid cell next to fluid on more than one face (a thin wall, an outside edge)
  works this out for each fluid face and takes the mean of the ψ. A solid cell with no fluid
  face neighbour (the edge of an inside corner) takes the mean ψ of its fluid edge neighbours,
  which is 90°.
- **At 90°** cot θ is 0, and the wall's density is the neighbour's own: the fluid mirrored across
  the wall, exactly step 5a's neutral wall.
- **On the GPU** (`src/sim/wetting.wgsl`): with walls, the density pass also writes every fluid
  cell's density (`wall_rho`), and the wall pass, between the density pass and the collision,
  works out each solid cell's ψ from it. The pass runs as plain loops, not code written out
  direction by direction like the collision: it does work only in solid cells. Each cell's
  window, as cot θ at both ends, is kept in one buffer (`wall_cot`, 8 bytes a cell), and the
  density in another (`wall_rho`, 4 bytes a cell). At 90° it skips the lines and takes the neighbour's ψ
  straight away, as step 5a did.
- **Hysteresis** (the hysteresis window of Ding & Spelt 2008 and Wang, Huang & Lu 2013, held as
  in Zhang et al. 2024, Phys. Fluids 36, 012130, Sec. II C): each solid cell holds a window,
  `wall_cot` = (cot θR, cot θA); a fixed angle is a window with both ends at it, which takes the
  path above. With a window, each fluid face measures the angle the interface meets
  the wall at now, cot θ' = −(density one cell further out − the face neighbour's) / (its
  gradient along the wall). If at least one face measures inside the window, none outside it
  (faces whose gradient along the wall is too small to judge don't count), and the cell has a ψ
  from the step before, it keeps the density it showed then: the wall's pattern stays where it
  is, and a contact line can't move across it. Otherwise the density is worked out again by
  characteristic lines at the measured angle clamped into the window, and the line moves. What
  is kept is the wall's density, not its ψ: ψ depends on the temperature too, so a held ψ would
  be right at one temperature only ([heated-fluid.md](heated-fluid.md)). A cell with a window
  shows ψ of the mean density of its faces. Every solid cell records the density it shows in
  its own entry of the `wall_rho` buffer, which the density pass never writes, so a window set
  later starts from what the wall showed; `upload()` and `fillRest()` set it to −1, "none
  yet".
- **The CPU copy** (`src/reference/collide_stream.js`) works the same rule out separately, from
  the solid map rather than the GPU's wall masks. It keeps the solid cells' densities between
  steps in an array the caller passes (`held`).

## Files

- `src/physics/wetting.js`: cot θ from an angle, and the spherical cap of a given volume and angle
- `src/sim/wetting.wgsl`: the wall's ψ on the GPU; `src/sim/collide_stream.wgsl`,
  `src/sim/collide_stream.js`: the passes and buffers
- `src/reference/collide_stream.js`: the CPU copy
- `src/commands/droplet.js`: the floor scenes, the pushed scene (`setPush`) and the column's
  gravity (`setColumnGravity`); `src/commands/column.js`: the column's glass window
- Tests: `tests/collide_stream_test.js` (GPU against CPU with walls at 30°, 60° and 135°, and
  with hysteresis windows), `tests/render_test.js` (the floor scenes spread or bead by angle; the
  pushed scene holds and slides; the column's droplets cling and slide),
  `tests/validation/contact_angle_test.js`, `tests/validation/hysteresis_test.js`,
  `tests/validation/clinging_droplet_test.js`; `tests/validation/edge_angles.js` reads the
  angles at a pushed droplet's front and back

## Known limits

- **Steep angles need large droplets.** At 135°, a droplet with the volume of a sphere of
  radius 24 touches the floor on a patch about 25 cells across and settles about 5° too steep;
  at radius 48 it settles at 136.7°. At 150° the small droplet beads up so hard it leaves the
  floor, and the large one stays on but settles 5.5° too steep
  ([contact-angle report](../validation/contact-angle.md)). From 30° to 120° the small droplet is
  within 1.4°.
- **Edges and corners** where two walls meet don't follow the angle: the solid cells there take
  the mean of what each fluid face gives, or 90° in an inside corner. Only flat floors and one
  flat side wall are checked.
- **Thin walls:** a solid cell with fluid on both sides takes the mean of both. Walls in the
  checks are two cells thick.
- **Hysteresis holds somewhat harder than real drops.** Pushed along a floor by buoyancy from
  the vapor's own density in the box, which leaves the least wind in the vapor, the droplet
  breaks free between 1.2 and 1.3 times Furmidge's force σ w (cos θR − cos θA). For real drops
  the factor lies between about 0.79 and 1 (De Coninck et al. 2017, arXiv 1707.06061, Eq. 2,
  written there as k/2 with k from π/2 to 2). At the hardest push it holds, the droplet's shape
  meets the floor at 113° in front and 70° behind, which is worth 1.08 times the force of a
  70°–110° window; the rest is not explained
  ([hysteresis report](../validation/hysteresis.md)). Checked on one window and one droplet
  size only.
- **How a droplet is pushed changes where it breaks free.** In a box closed above and below,
  buoyancy from the fluid's mean density pushes the vapor the other way, and it blows back past
  the droplet at about 0.018: the droplet then holds to 1.7 times Furmidge's force. From
  Maxwell's vapor density the vapor, which is denser than that round a droplet (0.447 against
  0.380), gets a slight tailwind, and the droplet holds to 1.1 times, on a floor and on a
  vertical wall alike.
- **Start from a settled droplet.** A droplet started from its starting profile loses about a
  tenth of its liquid in its first thousand steps while its densities settle; held, it flattens
  as it shrinks, to θR (a 90° droplet in an 80°–100° window kept its base and fell to 80°). The
  suite and the app's pushed scene settle it at a fixed 90° first.
- **Moving contact lines** are not checked: the report gives how far a pushed droplet slides
  and the angles at its front and back as it does, without a mark.
- **Speed:** in a closed 128³ box with the force and gravity (Deno on the M4 Max, a script of
  its own), walls at 45° ran at about 1,650 MLUPS against 1,800 at 90°: the wall pass reads up to about 30 cells for
  each solid cell next to fluid, and nearly every group of 64 threads holds one. At 90° the
  benchmark's walls rows run within 3% of step 5a's (1,834 against 1,884 MLUPS at 128³, 1,685
  against 1,708 at 256³, Esoteric Pull).

## Decisions

- **Characteristic lines, not extrapolation** (step 5b). Extending the density from the wall's
  fluid neighbour by cot θ times its gradient overshot on the hydrophobic side: on the small
  droplet, 124° for 120° worked on ψ, 127° for 120° and 152° for 135° worked on the density.
  Reading the fluid's own densities along the lines gave 120° and 140°.
- **The geometric method, not a wall interaction force or a virtual density** (recommended,
  owner OK'd, 2026-12-16; kept at step 5b): Qin et al. 2021 point out that the improved
  virtual-density scheme Li, Yu & Luo 2022 use sets no direct relation between its parameter
  and the angle, so it can't carry the hysteresis of step 5c.
- **A shortcut at 90°** (step 5b): without it, walls at 90° cost 14% at 128³ (1,624 against
  1,884 MLUPS) for work that gives the neighbour's own ψ anyway.
- **Hysteresis keeps the wall's ψ inside the window** (step 5c; Zhang et al. 2024). Measuring
  the angle each step and setting it back (Ding & Spelt's rule as Wang, Huang & Lu and Qin et
  al. 2021 apply it) did not hold a pushed droplet: it slid at any push, keeping its shape,
  since a droplet that slides unchanged never changes its angles; and the measurement, about
  88.5° at a 90° wall, crept the edge towards θR. Giving solid cells θR under liquid and θA
  under vapor didn't hold either: the step between them moved with the droplet.
- **A window holds the wall's density, not its ψ** (step 7b1; `docs/plan.md`, 7b). On a flat
  wall the two are the same at one temperature, and the hysteresis suite's numbers did not
  move. They differ where a solid cell faces fluid on more than one side: with a window it
  shows ψ of its faces' mean density, with a fixed angle the mean of their ψ, as before.
- **A fixed angle is a window with both ends at it** (step 5c): one wall pass and one buffer
  (`wall_cot`, 8 bytes a cell), and step 5b's walls compute what they did before.
- **The push is gravity turned sideways** (step 5c): gravity takes a vector and is applied as
  buoyancy. The external force field would push the vapor as hard per unit of mass and drive it
  round the box.
- **The app's push is measured from Maxwell's vapor density, not the mean** (recommended, owner
  OK'd, 2026-12-18; step 5f): from the mean the vapor is pushed the other way, hard enough in
  the closed box to hold the droplet to 1.7 times Furmidge's force. The glass column's gravity
  already used it.
- **The wall pass's two differences are left half a cell apart** (step 5f): it takes the
  density's change out from the wall between the first and second fluid layers, and its
  gradient along the wall on the first. Lining them up (the gradient as the mean of both
  layers') changed the angle the wall measures by 1.4° at most over every run of the hysteresis suite,
  worked out from the fields; the shader was not changed. Qin et al. 2021's averaging over the
  contact line was not tried: what is left to explain is 0.1 to 0.2 of Furmidge's force.
  The engineer accepted that as it stands (2026-12-18), with the hysteresis suite's six pass
  marks: a drop slides when its weight (its size cubed) beats its grip (its width), so a grip
  a quarter stronger means drops about 12% wider, less than real glass varies. A guess, not
  checked: Furmidge's width is taken at the mid-density surface, 47 cells, and the surface of
  tension lies 2 cells further out ([liquid-vapor force](liquid-vapor-force.md)), which would
  be 8% more.
- **The angle is per cell** (recommended, owner OK'd, 2026-12-17): step 8 may want different
  angles or windows on the heater and the glass, and a hysteresis window is kept per cell too.
- **135° is marked on a droplet twice the size** (recommended, owner OK'd, 2026-12-17): the
  small droplet's 5° error at 135° shrank to under 2° at twice the size, so it is resolution,
  not the method. Large droplets can't run at small angles (200 cells wide at 30°).
- **Wrapped offsets take the remainder of the offset's size, then its sign** (step 5e):
  `offset_index` in `src/sim/wetting.wgsl` writes `sign(d) * (abs(d) % size)` where it had
  `d % size`. The two mean the same in WGSL, but on Mesa's llvmpipe (a software GPU; ChatGPT's
  review, 2026-12-17, not reproduced here) the kernels with contact angles differed from the CPU
  copy by up to 12.7% with the short form and matched with the long one. No cost measured: 1,400
  against 1,400–1,435 MLUPS at 45° in a closed 128³ box, within the runs' scatter.
