# Phase field: Kettle Fun's fluid

## What it does

Simulates a liquid and a gas that do not mix, the liquid 100 times denser, with a boundary about
4 cells wide between them. A bubble of gas cannot evaporate away, as small bubbles do in Kettle
Lab's model, and surface tension, viscosity and gravity are set independently. It is the core of
Kettle Fun, the visual engine, built as experiment K1a to find out whether the model holds small
bubbles and runs fast enough, and kept (owner, 2026-12-18).

Its first scene is a sealed glass box, 96 × 96 × 128 cells, holding a pool 60 cells deep with five
bubbles, 8 to 20 cells across, started near the floor. They rise and burst at the surface. This
scene has no heat: nothing makes new bubbles. A second scene, the boiling pool, has the same pool
over a hot plate ([liquid-heat.md](liquid-heat.md)), with bubbles too small for this model,
simulated as particles ([particle-bubbles.md](particle-bubbles.md)).

Measured on the Apple M4 Max in Deno, at the scene's starting settings (gravity 1×10⁻⁴,
surface tension 5×10⁻³, viscosity 0.005), against K1's pass marks:

| Mark | Measured |
|---|---|
| Liquid volume within 0.1% over 50,000 steps | within 0.008% |
| Bubbles of 8, 10 and 12 cells each keep their volume within 5% over a full rise | within 0.8%, 0.3% and 0.9% when the three rise without the larger two; within 4.5%, 2.7% and 1.6% with all five in the pool |
| At least 600 steps a second in Chrome | about 690 with drawing, at 12 steps per frame, in the desktop app's built-in browser; 1,050 for the kernel alone in Deno. On the RTX 4090, in the same browser, 1,460 at 12 steps per frame and 1,783 at 40 ([app.md](app.md)). Not measured in Chrome itself |

At gravity 3×10⁻⁴ and viscosity 0.01 the three small bubbles keep their volume within 2% on their own, and within
9.1%, 5.7% and 4.9% with all five.

## How to use it

On the app page ([app.md](app.md)), choose the scene "Pool with bubbles". Gravity,
Surface tension and Viscosity change the simulation while it runs; Reset starts the bubbles
again. In the panel are three checks: the liquid's volume since the start, how far the
phase field strays outside 0 to 1, and the fastest flow.

From code: `startPool`, `stepPool`, `resetPool`, `measurePool` and the three setters in
`src/commands/pool.js`; the kernel itself is `createPhaseField` in `src/sim/phase_field.js`.

## How it works

A conservative Allen-Cahn phase-field lattice Boltzmann model: Fakhari, Mitchell, Leonardi &
Bolster 2017, in three dimensions as Mitchell, Leonardi & Fakhari 2018. The equations and what
the literature says of their limits are in [research/phase-field.md](../../research/phase-field.md).

- **Two lattices**, both D3Q19 and both streamed in place by Esoteric Pull. The phase field's
  populations sum to φ, 1 in the liquid and 0 in the gas; a source term pulls the boundary back
  to a tanh profile of the set width. The flow's populations carry the velocity and the
  pressure divided by the density. Density and viscosity follow φ.
- **A step is three passes:** sum the phase populations to φ; collide and stream the flow, with
  surface tension, gravity and the model's pressure and viscous terms worked out from the
  neighbours' φ; collide and stream the phase field with the new velocity. In the boiling pool the
  small bubbles' two passes run before these and the heat's one after.
- **The collision** keeps only the shear part of the flow's departure from equilibrium, relaxed
  at the viscosity's rate, and sets every other moment to equilibrium: the weighted
  multiple-relaxation-time collision of Mitchell et al. 2018, written as a projection, which
  needs no matrix. The phase field keeps only its first moments, at the mobility's rate.
- **The phase populations are stored less their weights**, so pure liquid is stored as zeros
  and single precision loses no liquid to round-off there.
- **Gravity is applied as buoyancy from two references:** the liquid's density below the pool's
  resting surface and the gas's above it. A pool at rest then has no pressure anywhere. The
  model's gas is compressible, far more than a real gas under these pressures: with gravity
  on the full density, a bubble at the bottom of the pool is squeezed to 42% of its volume.
- **Bubbles start with their pressure:** Laplace's, and the gradient that carries their
  buoyancy, so they start without a jolt.
- **Walls** are bounce-back on both lattices and meet the boundary at 90°: a solid neighbour
  counts as the cell's own φ.

## Files

- `src/sim/phase_field.wgsl`, `src/sim/phase_field.js`: the kernels and what creates them. The
  per-direction code is generated in `src/sim/unrolled.js`.
- `src/commands/pool.js`: the pool scene and its measurements.
- `tests/phase_field_test.js`: a still bubble's volume and pressure; a pool at rest; a bubble
  rising and bursting.

## Known limits

- **It fails at high speed.** About 0.1 cells a step is the guideline: a lattice Boltzmann flow should be
  slow against the lattice's speed of sound, 0.58. Some runs pass it and survive. A sweep of bubble size against gravity in a 48-cell-wide pool:
  at viscosity 0.01 every bubble from 8 to 20 cells ran at gravity up to 5×10⁻⁴ (flow up to
  0.13 cells a step). At viscosity 0.003, 20-cell bubbles failed at gravity 3×10⁻⁴ and above;
  at 0.002, also at 2×10⁻⁴, and 16-cell bubbles at 5×10⁻⁴. In the full pool,
  96 cells wide, the five bubbles ran at viscosity 0.003 and gravity 3×10⁻⁴, and at 0.002 and
  2×10⁻⁴. A failed run fills with invalid numbers; the page says so. The sliders reach
  settings beyond those tried.
- **Bubbles change volume with pressure.** The gas compresses by a volume fraction of about the
  pressure over ρ_gas c_s², so a bubble grows as it rises (0 to 10% over 40 cells, more with
  size and gravity) and bubbles in one pool swell and shrink with each other.
- **The pressure inside a small bubble is too high at density ratio 100:** about 1.6 times
  Laplace's 2σ/R at 16 to 32 cells across (1.04 times at ratio 10, 0.94 at ratio 1). The cause
  is not established; a guess is the product of two fields that each change a hundredfold
  across the boundary. What it does to moving bubbles is not measured.
- **A single bubble should not wobble here.** Tripathi et al. 2015 find the zigzag begins after
  about 25 radii of rise; the pool is 6 to 15 radii deep.
- **The liquid's volume drifts** by 0.008% in 50,000 steps. A
  run of millions of steps has not been made.
- **Not tested:** a contact angle other than 90°, a box without walls under gravity, and the
  scene in Chrome itself (on the RTX 4090 it ran in the desktop app's built-in Chromium, 2026-12-20:
  [app.md](app.md), "Known limits").
- A pool at rest shows stray flow of about 10⁻³ cells a step at its surface.

## Decisions

- **Kept as Kettle Fun's first piece** (K1a; owner, 2026-12-18).
- **Weighted collision, not the cascaded one Kettle Lab uses** (K1a; recommended, owner OK'd,
  2026-12-18): Mitchell et al. 2021 found a cascaded collision unstable on both lattices and
  inaccurate on the phase lattice alone, and the weighted one stable.
- **D3Q19 for the phase field** (K1a; recommended, owner OK'd, 2026-12-18): published with a
  D3Q19 flow lattice (Holzer et al. 2021). A D3Q7 phase lattice would move about a third less
  memory, but has only been tested carrying a large sphere through a prescribed flow; it is the
  first thing to try if speed is short again (K1b left it out).
- **Buoyancy from the liquid below the surface and the gas above** (K1a): see "How it works".
  It ties gravity to the pool's resting level; a pool whose level moves far needs another
  answer.
- **Viscosity blended linearly in the relaxation time** (K1a): the stable choice in Fakhari et
  al. 2017, with stray currents a hundredth of the more accurate blend's (Gruszczyński et al.
  2020). The gas's kinematic viscosity is fixed at 0.05 whatever the liquid's: with a gas as
  thin as the liquid (0.01), a 20-cell bubble at gravity 5×10⁻⁴ failed within 200 steps; at
  0.05 it runs, and so does a sudden change of gravity from 0 or 1×10⁻⁴ to 5×10⁻⁴.
- **A box 128 cells tall, not 192** (K1b; recommended, owner OK'd, 2026-12-20): two thirds of the taller
  box was gas doing nothing, and every cell costs the same. The kernel alone went from 690 steps a
  second to 1,050, and the boiling pool's from 510 to 700. Condensation or trays over the pool may want
  the height back.
- **The liquid's viscosity starts at 0.005** (K1b; recommended, owner OK'd, 2026-12-20), half what it was,
  for a livelier surface: over steps 6,000 to 20,000 of the boiling pool, from 1 degree below boiling, its ripples were 1.05 cells (root mean
  square) against 0.82. At 0.003 they were 1.56, and the flow's peak over 50,000 steps 0.24 against 0.19
  ([particle-bubbles.md](particle-bubbles.md), "Known limits").
- **Boundary width 4, mobility 0.03** (K1a): Begmohammadi et al. 2020's range for density ratios
  of 10 to 100.
