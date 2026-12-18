# Contact angle

## What it does

Sets the angle at which a liquid-vapor surface meets a wall, measured through the liquid. Below
90° the liquid wets the wall and spreads, like water on clean glass; above 90° it shuns it and
beads up, like water on wax. Each solid cell has its own angle, so one part of a wall can wet and
another shun.

Checked on droplets resting on a floor, without gravity
([contact-angle report](../validation/contact-angle.md)): a droplet with the volume of a sphere
of radius 24 settles within 1.4° of the angle asked for from 30° to 120°. At 135° it comes out
about 5° too steep; one of radius 48 settles at 136.7° (see "Known limits").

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

Without `contactAngle`, walls are at 90°, as in step 5a. An array needs one value a cell; only
solid cells' values are read, and each must lie strictly between 0° and 180°. A contact angle
without `solid` and `phase` is refused. In the app, the scenes "On a floor at
45°", "90°" and "135°" show it ([app.md](app.md)).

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
  direction by direction like the collision: it does work only in solid cells. The cot θ of every
  cell is kept in one buffer (`wall_cot`); with walls and the force, it and the density buffer
  (`wall_rho`) take 4 bytes a cell each. At 90° it skips the lines and takes the neighbour's ψ
  straight away, as step 5a did.
- **The CPU copy** (`src/reference/collide_stream.js`) works the same rule out separately, from
  the solid map rather than the GPU's wall masks.

## Files

- `src/physics/wetting.js`: cot θ from an angle, and the spherical cap of a given volume and angle
- `src/sim/wetting.wgsl`: the wall's ψ on the GPU; `src/sim/collide_stream.wgsl`,
  `src/sim/collide_stream.js`: the passes and buffers
- `src/reference/collide_stream.js`: the CPU copy
- `src/commands/droplet.js`: the floor scenes
- Tests: `tests/collide_stream_test.js` (GPU against CPU with walls at 30°, 60° and 135°),
  `tests/render_test.js` (the floor scenes spread or bead by angle),
  `tests/validation/contact_angle_test.js`

## Known limits

- **Steep angles need large droplets.** At 135°, a droplet with the volume of a sphere of
  radius 24 touches the floor on a patch about 25 cells across and settles about 5° too steep;
  at radius 48 it settles at 136.7°. At 150° the small droplet beads up so hard it leaves the
  floor, and the large one stays on but settles 5.5° too steep
  ([contact-angle report](../validation/contact-angle.md)). From 30° to 120° the small droplet is
  within 1.4°.
- **Edges and corners** where two walls meet don't follow the angle: the solid cells there take
  the mean of what each fluid face gives, or 90° in an inside corner. Only flat floors are
  checked.
- **Thin walls:** a solid cell with fluid on both sides takes the mean of both. Walls in the
  checks are two cells thick.
- **Static angles only:** a moving contact line, and hysteresis (a droplet pinned until pushed
  hard enough), are step 5c's.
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
- **The angle is per cell** (recommended, owner OK'd, 2026-12-17): hysteresis (step 5c) changes
  it cell by cell, and step 8 may want different angles on the heater and the glass.
- **135° is marked on a droplet twice the size** (recommended, owner OK'd, 2026-12-17): the
  small droplet's 5° error at 135° shrank to under 2° at twice the size, so it is resolution,
  not the method. Large droplets can't run at small angles (200 cells wide at 30°).
