# Particle bubbles: Kettle Fun's small bubbles

## What it does

Simulates bubbles too small for the grid. Kettle Fun's fluid ([phase-field.md](phase-field.md))
tells liquid from gas across a boundary 4 cells wide, so it cannot hold a bubble a cell or two
across. Each small bubble is instead a point with a radius, moved through the liquid's flow: the
point-bubble (Euler-Lagrange) method. A bubble is pushed up by its buoyancy and held back by the
liquid's drag, makes the liquid round it lighter, merges with a bubble it touches, and is gone
when it reaches the pool's surface, where it pushes the surface down as it goes. The renderer
draws each as the sphere of gas it is
([renderer.md](renderer.md)).

Its scene is the boiling pool: Kettle Fun's pool, 96 × 96 × 128 cells with liquid 60 deep, over a hot
plate set into the floor ([liquid-heat.md](liquid-heat.md)). A bubble forms at any of 24 sites on
the plate where the liquid is hot enough, 1 to 1.5 cells across, grows in liquid above boiling and shrinks
in colder liquid. Built as experiment K2a, with bubbles released by chance; heat came with step
K3. Bubbles that outgrow the particle picture are not yet turned into bubbles of the grid: that is
K2b (`docs/plan.md`).

Measured on the Apple M4 Max in Deno at the scene's starting settings before K5a (gravity
1×10⁻⁴, viscosity 0.005, buoyancy 3 times gravity, the plate 12 degrees above boiling, no warm
rise or burst push), over 50,000 steps from the scene's start then, 5 degrees below boiling, and
from 1 degree below, where it starts since K5a:

| What | From 5 below | From 1 below |
|---|---|---|
| The pool's mean temperature at the end, in degrees from boiling | −3.0 | 0.0 |
| Most bubbles alive | 40 | 39 |
| The largest, in cells | 13.0 | 17.1 |
| Fastest flow, in cells a step: typical, and the highest seen | 0.04; 0.10 | 0.07; 0.19 |
| Liquid volume (mark: within 0.1%) | fell by 0.014% | fell by 0.017% |

Looked at every 250 steps from the cold start and every 1,000 from the other.

How bubbles ended in step K3's pool, with viscosity 0.01, watched every 20 steps from step 3,000 to 10,000: from 5 below, 7 vanished in the
cold liquid, 31 reached the surface (typically 4.6 cells across) and 82 merged into others; from 1
below, none vanished, 25 reached the surface (typically 7, the largest 13.4) and 159 merged. One that reaches the
surface has typically lived about 3,000 steps.

Speed, the kernels alone: about 700 steps a second, against 1,050 for the five-bubble pool timed in
the same run. Most of the difference is the bubbles' own passes, not the heat's. On the app page:
[app.md](app.md), "Decisions".

## How to use it

On the app page ([app.md](app.md)), choose the scene "Boiling pool". **Heater** sets
how hot the plate is, and **Buoyancy** how many times the pool's gravity lifts the bubbles; the
pool's Gravity, Surface tension and Viscosity sliders work as in the pool. In the panel,
"Small bubbles" counts those alive.

From code: `startPool` in `src/commands/pool.js` with a `plume` (`POOL_PLUME` is the scene's),
`setPoolHeater`, `setPoolBoost`, and `measurePool`, whose `particles` lists the bubbles alive.
A fluid gets particle bubbles through the `particles` option of `createPhaseField`
(`src/sim/phase_field.js`), which needs the `heat` option too.

## How it works

- **Slots.** The bubbles live in a GPU buffer of slots, 32 bytes each: position, radius,
  velocity and a random number. A radius of zero is an empty slot; a negative one, a slot whose bubble burst last step (below). Each site owns 16 slots in a
  row, so no two sites ever want the same slot. There are two such buffers: a step reads one
  and writes the other, so every slot sees the same bubbles whatever order the GPU works in.
- **Two passes a step,** before the fluid's. The first has a thread a slot and does all but the
  lift:
  1. **Birth.** A site releases a bubble into its lowest empty slot when the liquid on it is hot
     enough (each site has its own mark, from 4 to 10 degrees above boiling) and no bubble is
     within a cell of where the new one would sit. It starts at rest on the floor, at a random
     diameter between the smallest and the largest, up to half a cell from the site's centre
     along each of x and y, and takes its latent heat from the liquid there.
  2. **Merging.** Two bubbles whose spheres overlap merge: the larger absorbs the smaller (of
     two the same size, the one in the lower slot does). The merged bubble has the volume of
     both and sits at their centre of volume. A bubble is absorbed only by one that is not
     itself being absorbed in the same step, so three in a row lose no volume: the third waits
     a step.
  3. **Growth.** A bubble's inside is at boiling. Heat flows to it from hotter liquid, or from it
     to colder, at 2π r α Nu times the difference in temperature, with Ranz and Marshall's Nu = 2 +
     0.6 Re^½ Pr^⅓ (1952) for a sphere in a stream. That heat, taken from the liquid cells within
     the bubble's radius (at least 1 cell, at most 3), becomes vapor at 5.4 degrees of one cell for
     each cell of vapor. The volume gained is worked out from the heat actually taken, in whole
     units, so the liquid loses what the bubble holds. A bubble that shrinks to a radius of 0.25
     is gone and gives back the rest.
  4. **Motion.** A bubble weighs almost nothing; what it must move is half its own volume of
     liquid (a sphere's added mass). Buoyancy pushes, and drag pulls its velocity towards the
     liquid's at that point: Stokes's drag on a rigid sphere with Schiller and Naumann's
     correction, 1 + 0.15 Re^0.687 (Clift, Grace & Weber 1978). The drag is taken implicitly,
     since a
     very small bubble, or one in thick liquid, takes up the liquid's velocity in less than a step.
  5. **Walls** stop a bubble a radius away.
  6. **Bursting.** A bubble whose centre is in a cell the phase field calls gas is gone: at the
     pool's surface, or inside a bubble the grid holds. Its slot keeps its place and size for one
     step, marked by a negative radius, for the lift's pass (below).
- **The second pass is the lift.** Each bubble leaves its volume in the cells round it, shared out
  by distance over twice its radius (at least 1 cell, at most 8), with a thread for each layer of
  cells. The fluid's flow pass reads that as liquid made lighter (the mixture model's buoyancy),
  applies it only to the liquid's share of each cell, and clears it. The shares are whole numbers
  of 1/65,536 of a cell, added atomically, so bubbles sharing a cell lose nothing.
- **A burst pushes the surface down** (K5a): in the step a bubble bursts, the lift's pass spreads
  `ripple` steps' worth of its lift at the grid's gravity over the same cells, the other way, so
  the liquid round it is made heavier for that one step. The push is not boosted, so the Buoyancy
  slider leaves it as it was tried. The boiling pool's `ripple` is 1,200, 400 steps of the lift at
  the starting boost of 3: a 2-cell bubble bursting under a flat surface dips it by about 0.6
  cells, and the fastest flow it makes is about 0.017 cells a step. What follows, the dip filling and the rings spreading, is the fluid's own
  gravity and surface tension. Without it the plume's upwelling raises a dome over the plate;
  with it the dome breaks into a dimpled ring.
- **The push on the liquid is the bubble's buoyancy, not its drag.** The two are equal once a
  bubble has
  reached its speed, which takes a few steps for a new bubble and hundreds for the largest. So the
  liquid gains exactly the momentum the bubbles' buoyancy gives, whatever the bubbles are doing,
  except at the pool's surface, where the share that falls in gas is lost. Walls take no share.
- **Buoyancy is boosted,** 3 times the pool's gravity, on the bubbles and on the liquid alike: at the
  pool's gravity the small bubbles of step K2a rose about 0.003 cells a step. Kettle Fun allows artificial forces
  (`CLAUDE.md`, "Two engines"). The Gravity slider moves the grid's fluid too; this moves only the
  small bubbles and the liquid round them.

## Files

- `src/sim/particle_bubbles.wgsl`, `src/sim/particle_bubbles.js`: the two passes and what creates
  them
- `src/sim/liquid_heat.wgsl`: the temperature they read and take heat from
- `src/sim/phase_field.wgsl`: the flow pass reads the lift
- `src/commands/pool.js`: the plume's settings, plate and sites
- `tests/particle_bubbles_test.js`; `tests/render_test.js` for how a bubble is drawn

## Known limits

- **No bubble becomes a bubble of the grid** (K2b). A merged bubble stays a sphere however
  large; the largest seen was 19.9 cells across, with the Heater at its limit. A sphere that large should
  flatten and wobble, and here cannot.
- **Bubbles leave the plate at once.** A real one clings by surface tension until it is large
  enough to break away, and takes most of its heat there from the thin hot layer under it.
- **A bubble past 4 cells in radius pushes too hard on too little liquid,** since its lift is
  spread over 8 cells at most; with buoyancy 3 times gravity any but the smallest bubble makes the cells at its middle
  lighter than nothing.
- **How hot each site must be is set by us,** spread from 4 to 10 degrees, as real pits in metal
  differ; the numbers are chosen, not measured from a surface.
- **A bubble feels its own push.** The liquid's velocity where a bubble sits includes the flow
  the bubble itself set up, so it rises faster against the box than its drag law alone would
  give. Not measured apart from the plume's own upwelling.
- **A burst is a push, not a burst.** A real one sets off the collapse of a cavity and a jet;
  here the liquid round it is pushed down at once (a cheat, listed in the app), and its gas is not
  added to the gas above. At twice the push the surface rippled more, but the flow passed
  0.1 cells a step in 20,000 steps.
- **The liquid's volume falls steadily,** by 0.014 to 0.017% in 50,000 steps and 0.39% in a million at boiling, where the pool without
  particles moved 0.008% in 50,000 ([phase-field.md](phase-field.md)). The cause is not
  established: the vapor is not taken from the liquid's volume, so boiling is not it. At that
  rate ten million steps would lose about 4% of the pool.
- **Bubbles do not push each other apart or sideways:** there is no lift force and nothing
  like turbulence between them, only merging and the liquid's flow.
- **Walls are the box's six faces.** A bubble does not know of solid cells inside the box, such
  as a heater block.
- **The flow passes 0.1 cells a step in bursts once the pool is near boiling,** which is past where the
  model is safe ([phase-field.md](phase-field.md), "Known limits"). Started at boiling and run for a million steps (about
  45 minutes on the page), it was over 0.1 at a quarter of the looks and peaked at 0.25; with the Heater at 16, in 50,000
  steps from 1 below, at two fifths, peaking at 0.29. Neither run failed, and the phase field stayed within 0 to
  1.03. At viscosity 0.01 a pool started at boiling peaked at 0.12 in 30,000 steps: raise
  Viscosity for a calmer, safer pool.
- **The limits of the sliders together** were tried for 15,000 steps from boiling (plate 16,
  buoyancy 5, the pool's other sliders at their start), looking every 1,500 steps. Before K5a the
  flow peaked at 0.13 and the run held. With K5a's warm rise and burst push it peaked at 0.20,
  against 0.104 in the same run without them; both held, each over 0.1 at one look in ten. Not
  tried for longer, with more gravity or with a thinner liquid, which can make the run fail.
- In Chrome on the RTX 4090 the scene looks as in the built-in browser (owner, 2026-12-20), where
  it ran 744 steps a second at 12 steps per frame ([app.md](app.md)).
- **Not tested:** the full-size scene other than by
  hand; how fast a bubble grows against theory; the rule that a site waits for its last bubble to
  clear.

## Decisions

- **The burst's push in the lift's pass, from the slot it leaves** (K5a): no buffer more, and the
  push lands in the same cells and the same units as the lift it reverses. It is not boosted
  (review, K5a): boosted, Buoyancy at 5 would have pushed 5/3 as hard as was tried.
- **Particles on the GPU, in a pass of their own** (K2a; recommended, owner OK'd, 2026-12-20):
  on the CPU each step would need the flow read back.
- **Birth where the liquid is hot enough** (K3; recommended, owner OK'd, 2026-12-20), in place of
  K2a's chance at a set rate, which stood in for heat.
- **K2 was split** (recommended, owner OK'd, 2026-12-20): K2a is this page; turning a particle
  into a grid bubble is K2b. Putting a 10-cell bubble into the grid removes about 0.1% of the
  pool's liquid, which must be given back at the surface.
- **Buoyancy 3 times gravity** (K3, by trial; 8 in K2a, whose bubbles stayed under 4 cells): at 8, the
  large bubbles heat makes drove the flow past 0.2 cells a step and the run failed. That was with
  a hotter plate and the lift spread over 4 cells.
- **Lift spread over twice the radius** (K3): over the radius alone, at most 4 cells, a 16-cell
  bubble made the cells at its middle many times lighter than nothing, and jets shot through the
  pool.
- **The lift in a pass of its own, a thread a layer** (K3): with one thread a bubble, the wider
  spread halved the speed, to about 205 steps a second; split, it was about 450.
- **Lift as lighter liquid, not as each bubble's drag** (K2a): it needs one number a cell
  where a force needs three, and the liquid's momentum then
  balances exactly away from the pool's surface, which two tests hold.
- **Each site owns its slots** (K2a): slots handed out from one shared list would have
  several GPU threads wanting the same one.
- **24 sites of 16 slots** (K2a, for a plume of about 100 small bubbles; kept in K3, where about 40
  are alive).
- **The sites' marks don't follow their angle** (K3): the angle steps by the golden ratio, and marks
  that did too put all the readiest sites on one side of the plate.
