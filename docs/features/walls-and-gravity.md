# Walls and gravity

## What it does

- **Walls:** any cell can be marked solid. Fluid doesn't pass through a solid cell, and it doesn't
  slip along one: what flows into a wall comes straight back (halfway bounce-back), so the wall
  sits halfway between the last fluid cell and the first solid one. Next to two-phase fluid a
  wall meets the liquid-vapor interface at 90° unless given another contact angle
  ([contact-angle.md](contact-angle.md)).
- **Gravity:** a force along −z, applied as buoyancy, F = −(ρ − ρ̄)g, with ρ̄ the mean density of
  the fluid: denser-than-average fluid sinks, lighter rises. This is how the boiling papers apply
  it (Li et al. 2015, Fei et al. 2020). It can point any way, which the hysteresis suite and the
  app's pushed scene use to push a droplet along a floor ([contact-angle.md](contact-angle.md)).
  Buoyancy can be measured from another density instead: from the vapor's, ρ_v, the vapor feels
  no force and the liquid its weight less the vapor's it displaces, which is what a sealed
  column needs ("Known limits").

Checked against exact answers ([Poiseuille report](../validation/poiseuille.md),
[hydrostatic report](../validation/hydrostatic.md)):

| | Measured | Exact | Difference |
|---|---|---|---|
| Flow between two walls at ν = 0.1, Fei et al. 2020's rates: profile | — | parabola | 0.06% (L2) |
| Wall position the flow sees, same run | 0.496 cells out | 0.5 | 0.004 cells |
| Still pool at g = 3×10⁻⁵: dp/dz in the liquid | −1.0995×10⁻⁴ | −1.0991×10⁻⁴ | +0.043% |
| Same pool: dp/dz in the vapor | 7.1149×10⁻⁵ | 7.1165×10⁻⁵ | −0.022% |

## How to use it

Two options of the collide-and-stream kernels ([collide-and-stream.md](collide-and-stream.md)):

```js
const solid = new Uint8Array(nx * ny * nz); // 1 where a cell is solid
for (let n = 0; n < nx * ny; n++) solid[n] = 1; // a floor at z = 0
const lattice = await createCollideStream(device, { nx, ny, nz }, "esoteric-pull", {
  omega: omegaFor(0.1),
  phase, // as on liquid-vapor-force.md
  gravity: 3e-5, // g along -z, in lattice units; or a vector, [gx, gy, gz]
  solid,
});
lattice.upload(start); // also sets rho_mean, the fluid cells' mean density: lattice.rhoMean
lattice.setGravity([1e-5, 0, 0]); // a new gravity for the steps submitted after this
```

`setGravity` needs a lattice created with gravity: `gravity: 0` is enough. With
`buoyancyReference: rhoV` among the options, buoyancy is measured from that density and not the
mean; `lattice.rhoMean` then gives it back.

The grid still wraps round wherever there is no solid cell, so a closed box needs solid cells on
all six faces. `read()` gives zeros in solid cells.

## How it works

- **The wall mask:** `src/sim/walls.js` packs, for every cell, which of its 18 neighbours are solid
  into one 32-bit number (bit i for direction i, bit 31 for the cell itself; bit 30 marks the
  [open edge](collide-and-stream.md), which is no wall). A cell reads its own
  mask once in each pass and never a neighbour's: 4 bytes a cell, against 76 bytes of populations.
- **Bounce-back:** a population whose sender is solid is the cell's own, sent the opposite way
  last step. Two buffers: read it from the cell's own slot for the opposite direction. Esoteric
  Pull: last step's store put it in the other slot of the same pair, so the load reads the slot
  of the other parity. Solid cells skip the step, and only the fluid cell next to a solid one
  touches the slots it reads, so cells still never race.
- **Walls and the liquid-vapor force:** the force sums ψ over a cell's neighbours, so a solid
  neighbour needs a ψ too. A third pass between the density pass and the collision gives each
  solid cell one, from the fluid next to it and the cell's contact angle
  ([contact-angle.md](contact-angle.md)). At 90°, the default, that is the mean ψ of its fluid
  face neighbours (or, at the edge of an inside corner, of its fluid edge neighbours): on a flat
  wall, the fluid mirrored across it, so the density has no gradient through it.
- **Gravity** is added to the force in the collision, F += (ρ − ρ̄)g with g the acceleration as a
  vector ((0, 0, −g) for a number g), like the other forces
  (Guo-consistent in either collision). ρ̄ is computed once, by `upload()` (`fillRest()` sets it to 1):
  the mass of a closed box doesn't change. With `buoyancyReference`, that density takes ρ̄'s
  place and neither call changes it.
- **Compiled out when unused:** walls and gravity are pipeline constants (`WALLS`, `GRAVITY`), so
  a run without them pays nothing.
- **The CPU copy** applies bounce-back straight from the solid map while streaming, and works out
  the wall ψ cell by cell, not from the packed masks, so a mistake in the masks shows.

## Files

- `src/sim/walls.js`: the wall masks
- `src/sim/unrolled.js` (`gatherTwoBuffer`, `esotericPull`, `wallDirections`), `src/sim/wetting.wgsl`
  (the wall pass's ψ, [contact-angle.md](contact-angle.md)), `src/sim/collide_stream.wgsl`,
  `src/sim/collide_stream.js`: the kernels
- `src/reference/collide_stream.js`: the CPU copy
- Tests: `tests/collide_stream_test.js` (GPU against CPU with walls and gravity, mass in a closed
  box, buoyancy from a given density); `tests/validation/poiseuille_test.js`,
  `tests/validation/hydrostatic_test.js`, `tests/validation/sealed_column_test.js`

## Known limits

- **The still pool's last digits follow the compiler.** Rewriting gravity as a vector (step 5c),
  the same sum done another way, moved the liquid's dp/dz from −0.002% to +0.043% of exact and
  how much it still changes over the last 20,000 steps from 1.4×10⁻⁴ to 6.4×10⁻⁴ (mark: below
  10⁻³). Writing only z the old way restored step 5a's digits; adding the x and y lines beside
  it did not, so the shader compiler's arrangement of the arithmetic, not the formula, sets
  them. The pool settles slowly enough for rounding to show.
- **Gravity as buoyancy compresses the vapor in a sealed column.** The vapor is lighter than the
  mean, so it is pushed up, and its pressure rises with height by (ρ̄ − ρ_v)g a cell. At
  g = 3×10⁻⁵ over 90 cells of vapor the pressure under the ceiling is about a third above the
  vapor pressure, and the vapor there about 50% denser than next to the liquid (0.60 against
  0.40); at 6×10⁻⁵ the vapor under the ceiling condenses
  and the run breaks down ([hydrostatic report](../validation/hydrostatic.md)). The papers'
  columns are open at the top, at constant pressure, and don't meet this. Measured from the
  vapor's density instead, in a sealed column 158 cells tall with a 64-cell pool, the vapor under
  the ceiling stays within 0.2% of the vapor next to the liquid at g = 1, 3 and 6×10⁻⁵, where
  from the mean it is 14% and 47% denser and then breaks down
  ([sealed-column report](../validation/sealed-column.md)). The app's glass column uses it.
- **The same g means a different pull with each reference.** From the vapor's density the liquid
  is pulled by (ρ_l − ρ_v)g; from the mean by (ρ_l − ρ̄)g, which depends on how full the box is:
  about 1.7 times less in the sealed-column suite's half-full column.
- **Walls conduct no heat** and don't move: heat through the floor is step 7's and 8's.
- **The wall's position depends on the rates**, slightly: 0.493 to 0.503 cells out across
  ν = 1/6 to 0.01 and both rate sets tried, following Ginzburg's Λ (Poiseuille report).
- **Speed:** walls and gravity cost 4.5% at 128³ and 10% at 256³ (Chrome, M4 Max: 2,023 → 1,931
  and 1,966 → 1,762 MLUPS), from the mask reads and the wall pass over every cell. Step 5b's
  contact angle adds a little at 90° and about 8% at other angles
  ([contact-angle.md](contact-angle.md), "Known limits").
- The flow field holds nothing in solid cells; the renderer gives them their fluid neighbours'
  density, so the liquid meets a wall without a gap ([renderer.md](renderer.md)).

## Decisions

- **A per-cell mask of solid neighbours** (step 5a), not a solid flag read from each neighbour:
  one read a cell, where flags would be 18.
- **Bounce-back done explicitly, by the slot a load reads** (step 5a). Leaving solid cells out of
  Esoteric Pull is not enough by itself: worked through by hand, a population would come back
  one step late. The CPU copy, with plain bounce-back, agrees with the kernels to 6×10⁻⁷ in
  Chrome.
- **Neutral walls by mirroring ψ** (step 5a): the 90° case of the geometric method; step 5b's
  contact angle changes what the wall pass computes, not where.
- **Gravity as buoyancy with ρ̄ the fluid's mean density** (recommended, owner OK'd, 2026-12-16),
  as the papers do; its effect on a sealed column is under "Known limits".
- **In the sealed column, buoyancy from the vapor's density** (recommended, owner OK'd,
  2026-12-18, after both were measured in step 5e): an option, `buoyancyReference`, so the
  suites that follow the papers keep the mean. Step 8's kettle is sealed too; the vapor's density
  there follows the lid's temperature, which this option, a fixed number, does not yet.
- **The column is square in cross-section** (owner, 2026-12-17): every wall flat and along the
  grid's axes, so bounce-back and the contact angle need no curved-wall method.
- **Poiseuille is checked at both rate sets** (step 5a): Fei et al. 2020's third-moment rate (1.2)
  moves the wall slightly off halfway; 0.06% at ν = 0.1 was small enough to keep it.
