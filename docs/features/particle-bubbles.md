# Particle bubbles: Kettle's small bubbles

## What it does

Simulates bubbles too small for the grid. Kettle's fluid ([phase-field.md](phase-field.md))
tells liquid from gas across a boundary 4 cells wide, so it cannot hold a bubble a cell or two
across. Each small bubble is instead a point with a radius, moved through the liquid's flow: the
point-bubble (Euler-Lagrange) method. A bubble is pushed up by its buoyancy and held back by the
liquid's drag, makes the liquid round it lighter, merges with a bubble it touches, and is gone
when it reaches the pool's surface. The renderer draws each as the sphere of gas it is
([renderer.md](renderer.md)).

Its scene is the plume: Kettle's pool, 96 × 96 × 192 cells with liquid 60 deep, with 24 sites on
the floor that release bubbles 1 to 3 cells across. Built as experiment K2a. Bubbles that
outgrow the particle picture are not yet turned into bubbles of the grid: that is K2b
(`docs/plan.md`).

Measured on the Apple M4 Max at the scene's starting settings (gravity 1×10⁻⁴, viscosity 0.01,
buoyancy 8 times gravity, a chance of 0.006 a step that a site with room releases a bubble),
over 50,000 steps in Deno:

| What | Measured |
|---|---|
| Bubbles alive, after the first 10,000 steps | 100 to 133, typically 115 |
| A bubble's life, from birth to the surface | typically 1,750 steps, about 3 seconds at the scene's speed; the longest 19,000 |
| Diameters | 1.0 to 3.9 cells, typically 1.6: merging makes the largest |
| Liquid volume (mark: within 0.1%) | fell by 0.012%, steadily |
| Fastest flow | 0.045 cells a step |
| Speed, the kernels alone | 610 to 628 steps a second, against 650 to 689 for the pool without particles, timed in turn with nothing else running: about 7% slower. ([phase-field.md](phase-field.md) has lower figures for the pool, from a machine doing other work.) |
| Speed in the desktop app's built-in browser, picture 2,466 × 1,440 | about 520 steps a second, against 588 for the pool with its five bubbles |
| One glass-view picture, 1,920 × 1,200, headless | 10.5 to 11.2 ms, against 3.7 for the pool: three times as long ([renderer.md](renderer.md), "Known limits") |

## How to use it

On the app page ([app.md](app.md)), choose the scene "Plume of small bubbles (experiment)".
**Bubbling** sets how readily the sites release bubbles, and **Buoyancy** how many times the
pool's gravity lifts them; the pool's Gravity, Surface tension and Viscosity sliders work as in
the pool. Under the controls, "Small bubbles" counts those alive.

From code: `startPool` in `src/commands/pool.js` with a `plume` (`POOL_PLUME` is the scene's),
`setPoolBubbling`, `setPoolBoost`, and `measurePool`, whose `particles` lists the bubbles alive.
A fluid gets particle bubbles through the `particles` option of `createPhaseField`
(`src/sim/phase_field.js`).

## How it works

- **Slots.** The bubbles live in a GPU buffer of slots, 32 bytes each: position, radius,
  velocity and a random number. A radius of zero is an empty slot. Each site owns 16 slots in a
  row, so no two sites ever want the same slot. There are two such buffers: a step reads one
  and writes the other, so every slot sees the same bubbles whatever order the GPU works in.
- **One pass a step,** before the fluid's three, a thread a slot:
  1. **Birth.** A site releases a bubble into its lowest empty slot when chance has it (the
     slot's random number against the rate) and no bubble is within a cell of where the new one
     would sit. It starts at rest on the floor, at a random diameter between the smallest and
     the largest, up to half a cell from the site's centre along each of x and y.
  2. **Merging.** Two bubbles whose spheres overlap merge: the larger absorbs the smaller (of
     two the same size, the one in the lower slot does). The merged bubble has the volume of
     both and sits at their centre of volume. A bubble is absorbed only by one that is not
     itself being absorbed in the same step, so three in a row lose no volume: the third waits
     a step.
  3. **Motion.** A bubble weighs almost nothing; what it must move is half its own volume of
     liquid (a sphere's added mass). Buoyancy pushes, and drag pulls its velocity towards the
     liquid's at that point: Stokes's drag on a rigid sphere with Schiller and Naumann's
     correction, 1 + 0.15 Re^0.687 (Clift, Grace & Weber 1978). The drag is taken implicitly,
     since a small bubble takes up the liquid's velocity in less than a step.
  4. **Walls** stop a bubble a radius away.
  5. **Bursting.** A bubble whose centre is in a cell the phase field calls gas is gone: at the
     pool's surface, or inside a bubble the grid holds.
  6. **Lift.** The bubble leaves its volume in the cells round it, shared out by distance over
     a width of its own radius (at least 1 cell, at most 4). The fluid's flow pass reads that
     as liquid made lighter (the mixture model's buoyancy), applies it only to the liquid's
     share of each cell, and clears it. The shares are whole numbers of 1/65,536 of a cell,
     added atomically, so bubbles sharing a cell lose nothing.
- **The push on the liquid is the bubble's buoyancy, not its drag.** The two are equal once a
  bubble has reached its speed, which takes a few steps. So the liquid gains exactly the
  momentum the bubbles' buoyancy gives, whatever the bubbles are doing.
- **Buoyancy is boosted.** At the pool's gravity the plume's bubbles rise about 0.003 cells a
  step on average, and the first of them took about 8,000 steps to reach the surface. The
  scene multiplies the bubbles' buoyancy by 8, on the bubbles and on the liquid alike, which
  gives about 0.02 cells a step. Kettle allows
  artificial forces (`CLAUDE.md`, "Two engines"); the grid's own gravity cannot be raised as
  far without the larger, grid-held bubbles failing ([phase-field.md](phase-field.md), "Known
  limits").

## Files

- `src/sim/particle_bubbles.wgsl`, `src/sim/particle_bubbles.js`: the pass and what creates it
- `src/sim/phase_field.wgsl`: the flow pass reads the lift
- `src/commands/pool.js`: the plume's settings and sites
- `tests/particle_bubbles_test.js`; `tests/render_test.js` for how a bubble is drawn

## Known limits

- **Birth is by chance, not by heat.** Kettle has no temperature yet, so nothing can say when a
  site should fire. The rate is a stand-in until a later step gives the sites heat.
- **No bubble becomes a bubble of the grid** (K2b). A merged bubble stays a sphere however
  large; the largest seen was 3.9 cells across. A sphere that large should flatten and wobble,
  and here cannot.
- **A bubble feels its own push.** The liquid's velocity where a bubble sits includes the flow
  the bubble itself set up, so it rises faster against the box than its drag law alone would
  give. Not measured apart from the plume's own upwelling.
- **A bubble vanishes at the surface without a ripple,** and its gas is not added to the gas
  above.
- **The liquid's volume falls steadily,** by 0.012% in 50,000 steps, where the pool without
  particles moved 0.007% and levelled off ([phase-field.md](phase-field.md)). The cause is not
  established. A run of millions of steps has not been made.
- **Bubbles do not push each other apart or sideways:** there is no lift force and nothing
  like turbulence between them, only merging and the liquid's flow.
- **Walls are the box's six faces.** A bubble does not know of solid cells inside the box, such
  as a heater block.
- **Not tested:** the scene in Chrome itself or on the RTX 4090; the sliders (tried by hand in
  the desktop app's built-in browser); the full-size scene at settings other than those it
  starts at; the rule that a site waits for its last bubble to clear, and the rate.

## Decisions

- **Particles on the GPU, in a pass of their own** (K2a; recommended, owner OK'd, 2026-12-20):
  on the CPU each step would need the flow read back.
- **Birth by chance at a set rate, until there is heat** (K2a; recommended, owner OK'd,
  2026-12-20). The page says it is a stand-in.
- **K2 was split** (recommended, owner OK'd, 2026-12-20): K2a is this page; turning a particle
  into a grid bubble is K2b. Putting a 10-cell bubble into the grid removes about 0.1% of the
  pool's liquid, which must be given back at the surface.
- **Buoyancy 8 times gravity** (K2a, by measurement): the plume's bubbles rise about 0.02
  cells a step and typically live 1,750 steps, with the flow under 0.05 cells a step. At 16
  they rise about 0.04 with the flow at 0.06; at 1, about 0.003.
- **Lift as lighter liquid, not as each bubble's drag** (K2a): it needs one number a cell
  where a force needs three, and the liquid's momentum then balances exactly, which a test
  holds.
- **Each site owns its slots** (K2a): slots handed out from one shared list would have
  several GPU threads wanting the same one.
- **24 sites of 16 slots** (K2a): with 16 sites the plume levelled off near 85 bubbles however
  high the rate, short of the plan's "about 100".
