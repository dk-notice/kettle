# Real speed

## What it does

Says how close the simulation comes to real speed, where one second on screen is one second of
physics. From the benchmark's measured kernels it builds a table: for each grid and cell size, the
full steps a second the GPU manages, the steps a second real speed needs, the fraction of real
speed, the bubble size and the liquid's viscosity.

Some of the rows measured in Chrome on the Apple M4 Max (step 1b, with that step's stand-in
force; the Peng-Robinson force of step 3a ran at the same speed, and the table was not measured
again), Esoteric Pull with the force plus the finite-difference temperature update, lattice
gravity 3×10⁻⁵:

| Grid | Cell | Cube edge | Full steps / s | Needed / s | Real speed | Bubbles across |
|---|---|---|---|---|---|---|
| 64³ | 1 mm | 6.4 cm | 12,540 | 18,083 | 69% | 1.4 |
| 64³ | 2 mm | 12.8 cm | 12,540 | 12,787 | 98% | 1.4 |
| 128³ | 1 mm | 12.8 cm | 907 | 18,083 | 5.0% | 2.8 |
| 128³ | 2 mm | 25.6 cm | 907 | 12,787 | 7.1% | 2.8 |
| 192³ | 1 mm | 19.2 cm | 258 | 18,083 | 1.4% | 4.2 |
| 256³ | 2 mm | 51.2 cm | 106 | 12,787 | 0.8% | 5.5 |

Bubbles depart at about 46 cells (4.6 cm with 1 mm cells, 9.2 cm with 2 mm). At lattice viscosity
0.1 the liquid's kinematic viscosity is 1,800 mm²/s with 1 mm cells and 5,100 mm²/s with 2 mm,
thousands of times boiling water's 0.29 mm²/s, closer to glycerine.

The same table measured in Chrome 159 on the RTX 4090 under Linux (CachyOS, NVIDIA driver 620,
2026-12-17), with the simulation's own kernels (Esoteric Pull with the Peng-Robinson force and
the cascaded collision, plus the finite-difference temperature update), lattice gravity 3×10⁻⁵:

| Grid | Cell | Cube edge | Full steps / s | Needed / s | Real speed | Bubbles across |
|---|---|---|---|---|---|---|
| 64³ | 1 mm | 6.4 cm | 43,169 | 18,083 | 239% | 1.4 |
| 128³ | 1 mm | 12.8 cm | 1,657 | 18,083 | 9.2% | 2.8 |
| 128³ | 2 mm | 25.6 cm | 1,657 | 12,787 | 13% | 2.8 |
| 192³ | 1 mm | 19.2 cm | 448 | 18,083 | 2.5% | 4.2 |
| 256³ | 2 mm | 51.2 cm | 192 | 12,787 | 1.5% | 5.5 |

From 128³ up the 4090 is about 1.8 times the M4 Max, close to the ratio of their memory
bandwidths (about 1 TB/s against 546 GB/s). At 64³ it is 3.4 times: the whole grid fits in the
4090's 72 MB on-chip cache. Step 5a's walls and gravity cost about 3% more at 128³ (Deno).
Either way, a grid big enough to boil in (several bubbles across) runs at about a tenth of real
speed or less.

In the app, the kettle shows its own share of real speed as it runs
([kettle.md](kettle.md)): the steps a second the page really ran, flow, temperature, walls,
gravity and picture together, over the 18,083 that real speed needs at its gravity with 1 mm
cells. In the desktop app's built-in Chromium on the M4 Max it read 8% with a picture of 2,786 ×
1,440 pixels (about 1,460 steps a second) and 8.7% with a picture of 542 × 398 pixels (about
1,565), in a box of 76 × 64 × 179 cells (step 8d1). On the RTX 4090, in the same browser
(2026-12-20), it read 12% at 12 steps per frame and 18% at 40 in a 1,280 × 960 picture, 11% and
17% full screen at 3,838 × 1,910 ([app.md](app.md)).

## How to use it

On the benchmark page ([benchmark.md](benchmark.md)), run the benchmark with a flow kernel and a
temperature kernel ticked; the "Real speed" table fills in as rows arrive. The two selectors choose
which kernels make a full step, and the lattice gravity box recomputes the table.

From code: `realSpeedTable(rows, { flow, temperature, gravity })` in `src/commands/real_speed.js`,
and `stepsPerRealSecond(gravity, cellMetres)` for a running scene.

## How it works

- **A full step** is one flow step and one temperature step, so their times per step add:
  1 / (1/flow steps a second + 1/temperature steps a second).
- **The time step:** lattice gravity is fixed by the physics (below), so choosing the cell size dx
  in metres fixes the time a step covers: g_lattice = 9.81 m/s² · dt² / dx, so
  dt = √(g_lattice · dx / 9.81). Real speed needs 1/dt steps a second.
- **Bubble size:** departure diameter ≈ 0.253 · g_lattice^−0.5 cells (Li, Yu & Luo 2022, Fig. 7).
- **Viscosity:** ν = ν_lattice · dx² / dt, against water at 100 °C, about 0.29 mm²/s.
- **Why lattice gravity stays near 2–4×10⁻⁵:** the weight of the liquid raises the pressure with
  depth, and it must stay well below the vapor pressure (0.0185 in lattice units at 0.86 Tc), or
  vapor is squeezed back to liquid at depth. In an 80-cell column of liquid, lattice gravity
  4×10⁻⁴ gives about 11 times the vapor pressure (unusable); 3×10⁻⁵, the value the papers use,
  about 0.8 times. Lowering the surface tension (Li & Luo 2013) shrinks bubbles but doesn't ease
  this limit.

The conversions are in `src/physics/lattice_units.js`.

## Files

- `src/physics/lattice_units.js`: lattice units to metres and seconds
- `src/commands/real_speed.js`: the table
- `web/benchmark-page.js`, `web/benchmark.html`: the table on the page
- Tests: `tests/real_speed_test.js`

## Known limits

- The table assumes cubes; the kettle's column is taller than it is wide, and its speed is
  measured on the page, not in the table.
- The tables were measured with step 1b's temperature kernel. Step 7a's conduction made it
  28% slower at 128³ (Deno, M4 Max), which adds under 2% to a full step, and step 7b2's latent
  heat, which reads 18 neighbours' velocities, costs a full step 2% more
  ([heated-fluid.md](heated-fluid.md), "Known limits"). The flow kernel is the real one; the cascaded collision (step 2a)
  and the Peng-Robinson force (step 3a) each ran at the speed of what they replaced.
- Lattice viscosity 0.1 is the papers' value; the lowest stable value is measured in step 6, and
  lowering it brings the viscosity down in proportion.

## Decisions

- **Speed numbers come from Chrome.** In step 1a Chrome ran the kernels about twice as fast as
  Deno's WebGPU; since step 1b's unrolled code, the two agree within a few percent on the M4 Max.
  Chrome is still where the app runs. (Step 1b.)
