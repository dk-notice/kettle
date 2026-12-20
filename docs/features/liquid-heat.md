# The liquid's heat: Kettle's temperature

## What it does

Gives Kettle's liquid a temperature, in degrees above boiling. A hot metal plate set into the
pool's floor warms the liquid, the flow carries the heat, it spreads from cell to cell, and the
small bubbles take it up as they form and grow ([particle-bubbles.md](particle-bubbles.md)).
Liquid hotter than boiling gives its heat up at the pool's surface.

It is what decides, in the boiling pool, where and when bubbles form. Built as step K3.

## How to use it

On the app page ([app.md](app.md)), choose "Boiling pool (experiment)". **Heater** sets the plate
from 0 to 16 degrees above boiling; below 4, what the readiest site
needs, no new bubble forms. "Liquid, on average" in the panel is
the pool's mean temperature.

From code: the `heat` option of `createPhaseField` (`src/sim/phase_field.js`), and
`readTemperature`. For the scene, `startPool` with a `plume`, `setPoolHeater` and
`measurePool`'s `temperature` (`src/commands/pool.js`).

## How it works

- **One number a cell,** updated once a step after the fluid's passes, from two buffers that swap.
  Only liquid (phase field 0.5 or more) has a temperature. The gas is steam, at boiling.
- **Carried by the flow** through each face of a cell: the temperature that crosses is the
  upstream cell's, moved towards the downstream one's by van Leer's limited slope (van Leer
  1974). It makes no cell hotter than the hottest round it or colder than the coldest. Kettle
  Lab's update ([temperature.md](temperature.md)) can overshoot, and here an overshoot would
  set off bubbles.
- **Conducted** with one diffusivity, 0.01 / 7.
- **The plate** is solid metal cells, its surface halfway to the liquid's first cell, as bounce-back
  places walls. Every other wall lets no heat through.
- **The pool's surface:** liquid above boiling is held at boiling there, as by evaporation.
  Liquid below boiling loses nothing, as if under air.
- **Bubbles** add what they take from each cell to a buffer of whole numbers (1/16,777,216 of a
  degree), which the update subtracts and clears.
- A cell the surface moves into starts at the temperature of the liquid beside it.

**The numbers in degrees** are water's where they can be: making one cell of vapor cools one cell of
liquid by 5.4 degrees, from water's latent heat and specific heat and this gas's density, a hundredth
of the liquid's. Real steam is 1,600 times lighter than water, which makes it 0.34 degrees.

## Files

- `src/sim/liquid_heat.wgsl`, `src/sim/liquid_heat.js`: the update and what creates it
- `src/sim/particle_bubbles.wgsl`: how bubbles take the heat
- `src/commands/pool.js`: the plate and the scene's settings
- `tests/liquid_heat_test.js`; `tests/particle_bubbles_test.js` for the bubbles' share

## Known limits

- **Warm liquid does not rise by itself.** Its density does not depend on its temperature, so
  only bubbles stir the pool.
- **The heat's account is not exact in a moving pool.** The model's flow squeezes a little, and
  the update keeps an even temperature even rather than the total exact; cells the surface
  crosses gain or lose their heat. How large the error is has not been measured.
- **The pool loses no heat to the room,** so one that has stopped boiling stays warm.
- **The steam's latent heat leaves with it:** nothing condenses in the gas above the pool.
- **Surface tension and viscosity do not change with temperature.**
- A bubble the grid holds (the five-bubble pool's kind) would neither grow nor shrink by heat. The
  boiling pool has none.

## Decisions

- **Heat before grid bubbles** (K3; recommended, owner OK'd, 2026-12-20): step K2b turns a
  particle bubble into a grid bubble at about 10 cells, and without heat none grew past 3.9.
- **An update of Kettle's own, not Kettle Lab's** (K3): only the liquid has a temperature here, and
  it must not overshoot. Neither engine is changed to suit the other (`CLAUDE.md`).
- **A flush plate, not a block** (K3; owner, 2026-12-20): particle bubbles know only the box's six
  faces, and would pass through a block standing in the pool. It is square, since a round one would
  show stairs at this grid.
- **Diffusivity 0.01 / 7, water's ratio near room temperature at viscosity 0.01** (K3, by trial; kept when K1b
  halved the starting viscosity, since it sets how much steam the plate makes, so at the start the
  ratio is now 3.5; the Viscosity slider does not change it): with 1.75,
  water's at boiling, the plate made so much steam that bubbles merged into slugs 15 to 25 cells
  across, the flow passed 0.2 cells a step and runs failed.
- **The Heater stops at 16 degrees** (K3, by trial): at 20 the flow passed 0.1 in K3's trials. Longer runs
  pass it in bursts at 12 too ([particle-bubbles.md](particle-bubbles.md), "Known limits").
