# Heated fluid

## What it does

Makes the fluid feel its temperature. The pressure of every cell is worked out from that cell's
own temperature, read from the temperature field ([temperature.md](temperature.md)), where
without it the whole grid shares one temperature. A hot region of vapor then pushes harder than
a cold one, liquid expands as it warms, and the densities liquid and vapor settle at follow the
temperature where they meet.

It is the flow's lattice ([collide-and-stream.md](collide-and-stream.md)) and the
finite-difference temperature made together, given the same walls, and stepped in turn.

Checked ([pressure and temperature report](../validation/saturation.md)):

- Flat slabs of liquid in vapor from 0.80 to 0.95 Tc settle within 0.91% of the equation of
  state's saturation pressure (0.14% at 0.86 Tc), and at the same densities, to 3×10⁻⁶, as
  the same slabs run with one temperature for the grid.
- Vapor at rest between a wall at 0.96 Tc and one at 0.86 Tc keeps one pressure: each cell's
  density is within 0.58% of the equation of state's at that cell's temperature, and within
  3×10⁻⁶ ten cells or more from a wall. Liquid between 0.86 and 0.80 Tc: 0.15% and 3×10⁻⁶.

The temperature update has its latent-heat term, from the lattice's own fluid
([temperature.md](temperature.md)): liquid that evaporates takes heat with it, and vapor that
condenses gives it back ([latent-heat report](../validation/latent-heat.md)). The checks above
run with the term switched off, so they are of the pressure alone.

## How to use it

```js
import { createHeatedFluid } from "../src/sim/heated_fluid.js";
import { HELD, INSULATING, OPEN } from "../src/sim/temperature.js";

const fluid = await createHeatedFluid(device, dims, "esoteric-pull", {
  // The lattice's options, as on collide-and-stream.md. Here phase.temperature is the
  // reference: a temperature in the middle of those expected.
  flow: { omega, rates, phase: { fluid: PAPERS_FLUID, temperature: 0.91 * Tc, sigma: SIGMA } },
  conduction: { cv: 6, lambdaPerRho: 0.028 }, // as on temperature.md
  solid, // per cell: 0 fluid, HELD, INSULATING or OPEN; one map for the flow and the heat
  // openEdgeDensity: the density cells marked OPEN in `solid` are held at (below)
  // latentHeat: false leaves the latent-heat term out, for checks of the pressure alone
});
fluid.upload(f, T); // populations, and a temperature per cell (a HELD cell's is its wall's)
fluid.encode(pass, steps);
const populations = await fluid.lattice.read();
const temperature = await fluid.heat.read();
```

Step and upload through the heated fluid, which keeps the two in turn: `encode` refuses to run
if one was started again without the other. Read, and change gravity or the contact angle, on
`fluid.lattice` and `fluid.heat`.

## How it works

- **The pressure at a cell's temperature.** The lattice gets its pressure from ψ
  ([liquid-vapor-force.md](liquid-vapor-force.md)). With one temperature the kernel is given
  the equation of state as three numbers worked out on the CPU. With a temperature field it is
  given the fluid itself (R, a, b, κ, Tc) and works R·T and a·α(T) out in each cell, in the
  density pass, which already visits every cell. A pipeline constant (`THERMAL`) picks the path.
- **The reference.** The temperature field holds each temperature less a reference
  ([temperature.md](temperature.md), "Decisions"). The lattice's `phase.temperature` is that
  reference, and the kernel adds it back before it takes α(T).
- **One step** is the lattice's, then the temperature's. The lattice reads the temperature as
  it stands and writes its velocity and density to the flow field; the temperature update reads
  that field. So the temperature never divides by a density the lattice has not yet written.
  The temperature swaps two buffers every step; the lattice binds each in turn.
- **Walls.** A solid cell's ψ is worked out at the temperature of the fluid cell it faces, so a
  wall at 90° is still its neighbour mirrored. A wall with a hysteresis window holds a density,
  not a ψ ([contact-angle.md](contact-angle.md)), and takes ψ of it at its faces' mean
  temperature each step.
- **The open edge.** Cells marked `OPEN` are fluid held at the temperature they were uploaded with
  and at `openEdgeDensity`, so at a pressure: vapor made inside leaves there. Each step the
  cell's 19 numbers are scaled to the density, which leaves its velocity its own
  ([collide-and-stream.md](collide-and-stream.md), `openEdge`).
- **The CPU copy** (`src/reference/collide_stream.js`) takes a temperature per cell as an
  option and works ψ out through the equation-of-state code, in float64.

## Files

- `src/sim/heated_fluid.js`: makes the lattice and the temperature and steps them in turn
- `src/sim/collide_stream.wgsl`, `src/sim/wetting.wgsl`: the pressure at a cell's temperature
- `src/sim/uniform_layout.js`: where each member of a kernel's `Params` sits
- `src/physics/pseudopotential.js` (`fluidConstants`), `src/physics/peng_robinson.js` (`kappa`)
- Tests: `tests/collide_stream_test.js` (a heated fluid against the CPU copies),
  `tests/uniform_layout_test.js`, `tests/validation/saturation_test.js`,
  `tests/validation/evaporation_test.js`, `tests/validation/heated_bubble_test.js`

## Known limits

- **Droplets evaporate faster than theory.** A flat layer of liquid evaporates at theory's rate;
  droplets 23 to 65 cells across evaporate markedly faster ([evaporation
  report](../validation/evaporation.md), which has the numbers). Three measured effects, with
  the liquid's higher density counted, account for it to within 8%: at a droplet's surface the latent-heat term takes up 12 to 19% less heat
  than the evaporation needs, the heat is taken up 1.3 to 1.6 cells outside the surface (0.7 to
  0.8 on a flat layer), and the surface is colder than the boiling temperature, partly from the
  denser vapor this model keeps round a droplet. Why the term falls short on a curved surface
  is not known; the speed of the spurious currents is not it. On a bubble the same sums did not
  add up at a first try (step 7d; `docs/plan.md`, the energy trial, which took in step 7d2).
  The latent heat's own checks and limits are on [temperature.md](temperature.md).
- **A bubble needs a hot pool, and a small one cannot be held at all.** Under a free surface
  at boiling a bubble still shrinks, but far more slowly than without latent heat: those of 12
  to 32 cells were gone 24 to 85 times later, and those of 48 and 64 were still shrinking
  after 40,000 steps. One of 32 cells lasts about nine times its estimated rise, one of 20
  cells barely its rise, one of 12 a tenth of it. A pool hotter than boiling holds a bubble open at
  the superheat Laplace's law gives, which is large here: 3% of Tc for 48 cells, 4% for 32, 6%
  for 20. Past 8.2% of Tc no liquid exists at the pool's pressure, so a bubble much under 14
  cells cannot be held ([heated-bubble report](../validation/heated-bubble.md)). Measured
  without gravity and away from walls.
- **An open edge needs fluid between it and a wall.** Right beside a wall it runs away: in a trial
  the flow inside it reached 0.07 cells a step and the pressure fell 21%. Nothing stops a caller
  from doing it. Mass is not conserved in a box with an open edge, which is its purpose.
- **Next to a wall the density is slightly off where the temperature changes towards the
  wall.** A wall shows the fluid its neighbour's ψ, which is right where nothing changes
  towards the wall. With a temperature gradient into the wall, the three or four cells next to
  it settle up to 0.58% off in density (vapor, walls 0.1 Tc apart over 32 cells); the liquid's
  density is off by 0.15% and its pressure, liquid being stiff, by 4%. If it ever disturbs boiling at
  the heater, the wall's ψ would need the temperature's gradient into the wall.
- **Contact angles and hysteresis at uneven temperatures** are compared with the CPU copy
  only: no physical result is checked.
- **A temperature below zero counts as zero** in the equation of state, so the square root in
  α(T) stays real. Nothing else stops a temperature field that has gone wrong
  ([temperature.md](temperature.md), "Known limits").
- **σ is tuned at 0.86 Tc** ([liquid-vapor-force.md](liquid-vapor-force.md)): the vapor's
  density is 0.2% from Maxwell's there and up to 2.7% off between 0.65 and 0.95 Tc, and a
  heated fluid spans a range of temperatures.
- **Speed:** at 128³ in a closed box (Deno on the M4 Max, a script of its own) a heated fluid
  ran at 1,575 MLUPS against 1,590 for the same lattice and temperature with one temperature
  for the grid. The latent heat, which reads 18 neighbours' velocities, costs 2% more: 1,761
  MLUPS against 1,793 with it off (128³ of liquid with no walls, measured the same way).
- Only the finite-difference temperature can be followed, not the D3Q7 lattice.

## Decisions

- **The one-temperature path stays** (step 7b1; recommended, owner OK'd, 2026-12-18). Runs
  without a temperature field compute what they did before, so the approved validation numbers
  of earlier steps hold; 128³ ran at 1,767 MLUPS against 1,782 before the step.
- **The lattice is given the field after it is made** (`followTemperature`; step 7b1). The
  temperature needs the lattice's flow field and the lattice the temperature's buffers, so
  neither can be made first with everything it needs. `createHeatedFluid` hides the order.
- **A wall's ψ at its neighbour's temperature, not its own** (step 7b1). A solid cell's entry
  in the temperature field is the wall's temperature for a held wall and has no meaning for an
  insulating one; the neighbour's keeps a 90° wall an exact mirror at any temperature.
- **`Params` filled by member name** (step 7b1; the plan for 7b asked for a test of the
  offsets). The JavaScript lists each struct's members once and the offsets follow by WGSL's
  rules; a test compares the lists with the structs in the `.wgsl` files. Written by hand, an
  offset would have shifted silently when the struct grew by five members.
- **Each entry point within 10 storage buffers** (step 7b1): Chrome on the M4 Max offers 10 a
  shader stage. The temperature is one more for the density pass (5) and the wall pass (5);
  the collision, the largest, stays at 6. The tests' devices ask for no more than WebGPU's
  default of 8, so a pass that outgrew it would fail to build there.
- **Latent heat on unless switched off** (step 7b2; recommended, owner OK'd, 2026-12-19). A
  heated fluid gives the temperature update the lattice's own fluid, so the two cannot use
  different equations of state. `latentHeat: false` is for the pressure-and-temperature suite:
  with the term a slab warms and cools itself as it settles and is no longer at the
  temperature its pressure is compared at.
- **Pass marks, approved by the engineer (2026-12-19)** (step 7b1): saturation pressure within 2% from 0.80 to 0.95 Tc; the
  two paths' slab densities within 10⁻⁴ of each other; between a hot and a cold wall, density
  within 1% of the equation of state's. `research/validation.md` names the saturation curve as
  a check and gives no mark; these were set from the first run, with room to spare.
- **The evaporation suite's rate mark is on a flat layer, not a droplet** (step 7c2; recommended
  after two reviews by Gemini, owner OK'd, 2026-12-19). The step set out to hold a droplet to 10%
  of theory; none came near. Two other marks for droplets were dropped: theory started from the
  temperature measured just outside the surface passes whatever the surface does, and theory
  started 2.6 cells outside the surface rested on an offset that settled flat layers put at half a
  cell to a cell, with which it misses by 10 to 27%. The droplets' rates are reported in full.
- **Why droplets are faster is measured from the temperature update's own terms** (step 7c3;
  order recommended after second opinions from Gemini and ChatGPT, owner OK'd, 2026-12-19). The
  suite sums the latent-heat term over each surface and compares it with what the evaporating
  liquid needs, in place of the cylinder of liquid first planned: a rate between the flat layer's
  and the droplet's would have named no cause. Droplets with no superheat and at half the
  viscosity are the two checks kept. No kernel was changed. The two marks (proposed): Li, Yu &
  Luo's droplet's latent heat under 20% short, and its rate within 10% of what the three
  effects give. Only the first guards the kernel: the second is worked out from the run's own
  measurements, like the two marks step 7c2 dropped (above), and says only that the account
  still adds up. A droplet's rate against plain theory still carries none.
- **The heated-bubble suite's pool** (step 7d; recommended, owner OK'd, 2026-12-19). Pools
  hotter than boiling were added to the plan's bubbles at boiling: the kettle's bubbles are
  born in superheated liquid, so how hot the pool must be is what decides whether they last.
  An open edge above and below the pool holds its pressure at that of boiling at 0.86 Tc, so
  the liquid can be hotter than boiling at that pressure. Conduction is Li et al. 2015's, the
  paper step 8's kettle is compared with. At boiling a bubble starts as step 6a's did, at
  Maxwell's densities, and is squeezed smaller in its first few hundred steps; in a hotter
  pool the liquid starts at the density it has there at the pool's pressure and the bubble's
  vapor at that of vapor boiling at the pool's temperature. Sizes are read at step 2,000.
- **The heated-bubble suite's marks, proposed** (step 7d): a 20-cell bubble at boiling lasts
  at least 10 times as long with latent heat as without, and the lowest superheat that holds a
  32-cell bubble is within 1.5% of Tc of Laplace's.
- **Droplets rest before the vapor is hot** (step 7c2): started in hot vapor with latent heat on,
  a droplet 75 cells across rang so hard it was lost. A layer or droplet still settling in
  temperature evaporates at the wrong rate too: heat needs about 13,000 steps to cross 14 cells of
  liquid at a conductivity of 0.2.
