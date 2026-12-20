# The kettle

## What it does

A sealed glass column with a pool of the model fluid over a steel block. The block is held hotter
than boiling; a sloped glass roof is held at the boiling temperature; the rest of the glass
insulates, and gravity pulls down. Nothing places a bubble or a drop: the fluid feels its
temperature ([heated-fluid.md](heated-fluid.md)), so the liquid on the block turns to vapor by
itself, and vapor condenses on the roof.

The condensate comes back to the pool:

- Vapor condenses on the roof's film, which runs down the slope into a side pocket.
- The pocket spills over its lip and down into the pool.
- The roof starts with a film and the pocket starts heaped full, so that this need not be waited
  for. From step 180,000 to 360,000, long after that had settled, liquid worth about 2%
  of the pool's ran back over the lip while the roof went on gaining it: new condensate
  ([full-loop report](../validation/full-loop.md)).

Boiling, measured in the straight column with a level lid that step 8a built
([first-boil report](../validation/first-boil.md)), with the block 14% of the critical temperature
Tc above boiling:

- Vapor first appears on the block by step 16,000.
- It grows as one dome on the block until about step 100,000, then pinches off as one bubble and
  rises into the pool, where it shrinks: the pool is still near the temperature it started at, and
  the vapor condenses again.
- The next bubble follows some 60,000 steps later: three left the block in 240,000 steps, each 17 to
  19 cells across when first seen clear of it.
- The fluid's mass stayed within 3×10⁻⁵ of its start.

Over a long run ([heat-and-mass report](../validation/heat-and-mass.md)): the pool warms for about a
million steps, swelling as it does, until the roof takes out as much heat as the block gives. The
heat does not balance exactly ("Known limits").

It is the app's "Boiling kettle" scene, built in step 8 of the plan. It is not yet a kettle to compare with
a real one or with the papers': "Known limits" says what is missing.

## How to use it

The app ([app.md](app.md)) opens on it, running as fast as the GPU allows: a bubble takes tens
of thousands of steps to grow. **Speed** holds it to a share of real speed. **Heater** sets the block's temperature, from 0 to 14% of
Tc above boiling; turned down to 2%, the vapor on the block condensed away within 40,000 steps (seen
once, by hand). **Reset** starts the pool again and keeps the heater. The numbers in the panel
show the share of real speed and the simulated time, with a cell taken as 1 mm
([real-speed.md](real-speed.md)), then the vapor touching the block, the vapor that has left it, the liquid on the roof and in the
pocket and an estimate of what has run back over the lip (each as a share of all the fluid), the
heat the block gives and the roof takes a step, the fluid's mass against its start, and the fastest
flow.

From code, the scene's commands:

```js
import { measureKettle, setHeater, startKettle, stepKettle } from "../src/commands/kettle.js";

const scene = await startKettle(gpu); // or { loop, poolDepth, gravity, superheat, ... }
// startKettle(gpu, { loop: null }) is step 8a's straight column, which also takes a box.
// heaterWidth, buoyancyFromMean, vaporViscosity and fluctuation bring it near the papers' kettles
stepKettle(scene, 500);
setHeater(scene, 0.1); // the block at 10% of Tc above boiling
const m = await measureKettle(scene); // m.attached, m.risen, m.roofLiquid, m.heatIn, ...
```

## How it works

- **The box** is 76 × 64 × 179 cells, walls included: a column 60 × 60 cells inside, with a block
  28 × 28 × 12 cells in the middle of the floor and a pool 100 cells deep, and beside it the pocket.
  Step 8a's straight column, which the first-boil suite still runs, is 64 × 64 × 160.
- **The roof** falls 0.3 cells for each cell towards the pocket. On the grid it is a staircase of
  solid cells, and the glass above it is solid.
- **The pocket** is 10 cells wide and 14 deep, beyond a wall two cells thick whose top is the lip, 34
  cells over the pool's surface at the start. The roof's low end is 20 cells over the lip.
- **What liquid wets** steers it: it meets the roof and the pocket at 40°, the pocket's wall on the
  pool's side too, and the rest of the column's glass at 90° ([contact-angle.md](contact-angle.md)).
- **Heat** enters and leaves through held walls ([temperature.md](temperature.md)): the block's
  cells are held at the heater's temperature and the roof's at 0.86 Tc, the temperature at which the
  fluid boils at the pressure the column starts at. The rest of the glass insulates. Conduction is
  Li et al. 2015's (c_v = 6, a conductivity of 0.028 times the density); viscosity is 0.1.
- **Gravity** is 3×10⁻⁵, as buoyancy measured from one fixed density: that of vapor at the roof's
  temperature ([walls-and-gravity.md](walls-and-gravity.md)).
- **The roof starts wet**, with a film of liquid 5 cells thick, and the pocket heaped 8 cells over its
  lip.
- **Liquid meets the block at 40°** ([contact-angle.md](contact-angle.md)).
- **The start** is the pool at rest at 0.86 Tc under its vapor, with the block already hot.
- **Heat in and out** is what conducts across the faces between the fluid and the block, and the
  fluid and the roof, as the temperature update moves it (`heatFromWalls`,
  [temperature.md](temperature.md)).
- **Measuring** reads the density and the temperature back and sorts the vapor in the pool into what
  touches the block, directly or through other vapor, and what does not. "The pool" is the fluid
  under its surface as it lies at that moment, less the surface's own 6 cells. Liquid is sorted into
  the pool's, the pocket's and the roof's; what runs over the lip is the flow of liquid through the
  layer of cells there, added up from look to look. Round the loop's column the vapor is measured in
  the middle, clear of liquid on the walls.

## Files

- `src/commands/kettle.js`: the scene, its heater and its measurements
- `src/sim/temperature.js` (`setHeld`): a held wall's temperature changed while it runs
- `web/app-page.js`, `web/index.html`: the scene on the page, with its Heater slider
- Tests: `tests/kettle_test.js`; `tests/validation/first_boil_test.js`, which writes the
  [first-boil report](../validation/first-boil.md), and `tests/validation/full_loop_test.js`, which
  writes the [full-loop report](../validation/full-loop.md);
  `tests/validation/heat_and_mass_test.js`, the [heat-and-mass report](../validation/heat-and-mass.md);
  `tests/validation/boiling_onset_test.js`, the [boiling-onset report](../validation/boiling-onset.md)

## Known limits

- **One large bubble at a time, slowly.** A bubble leaves the block about every 60,000 steps: 3.3
  seconds of the kettle's own time with 1 mm cells, and about 40 seconds on screen at the 1,460
  steps a second it ran at in the desktop app's built-in Chromium on the M4 Max, with a picture of
  2,786 × 1,440 pixels (step 8d1; 8% of real speed).
- **The bubble does not reach the surface as a bubble should.** It rises into liquid near 0.86 Tc
  and shrinks on the way. Whether one reaches the surface is not measured.
- **Only a very hot block boils, and the pool's weight is why.** In 80,000 steps vapor forms with the
  block 13% of Tc above boiling and not at 12%; at 14% the block is at the critical temperature, where
  the fluid's liquid and vapor are no longer distinct. Li et al. 2015's kettle boils at 12.5% and
  not at 9.1%; with its settings this one boils at 11% and not at 10%. Of the settings tried, only the one
  that changes the pressure on the block moves it: 1.9 times the
  boiling pressure at the lid here against 1.1 to 1.2 with buoyancy measured from the mean density,
  as the papers do. Disturbances, a wider block and a block at 55.5° don't help
  ([boiling-onset report](../validation/boiling-onset.md)).
- **The kettle makes heat.** From step 1,000,000 on the roof took out, and the fluid stored,
  about 12% more heat than the block gave; the goal was 5%. So the kettle's heat is known
  only to about that ([heat-and-mass report](../validation/heat-and-mass.md), which has where the
  surplus appears and how much of it is explained).
- **It takes about a million steps to warm through**, some eleven minutes on the M4 Max at that
  speed. Until then the vapor over the pool goes on getting denser.
- **A puddle hangs in the roof's high corner**, against the neutral glass, and the middle of the roof
  is dry. It grows until it comes down into the pool: in a trial of 1.5 million steps over half of
  it did within 50,000 steps, from step 1,300,000. How it came down (a drop, or along the glass) was
  not seen.
- **The condensate runs, it doesn't drip.** By estimate a drop would have to grow about 30 cells
  across, half the column's width, to fall off the glass.
- **What spills is an estimate:** the flow over the lip at each look, taken to change evenly between
  looks, and only up to 8 cells over the lip. On the page the looks are about a second apart, some
  two thousand steps at most.
- **The slope is a staircase.** The contact angle is checked only on flat walls
  ([contact-angle.md](contact-angle.md), "Known limits"); here it is only seen to drain.
- **The glass over the roof and under the pocket is solid**, so it is drawn as thick green glass.
- **The column's pressure climbs** until the pool has warmed through: the roof takes heat out more
  slowly than the block puts it in. Under step 8a's level lid the vapor over the pool went from a
  density of 0.406 to 0.447 in 240,000 steps, and faster where vapor bursts through the surface
  (to 0.554 in 120,000 steps over a pool 48 cells deep).
- **A dry lid is worse.** Vapor next to a dry wall at the lid's temperature stays vapor, well above
  its saturation density (0.609 against 0.554 with a wet lid, over the same pool and steps). The
  wetting condition acts only where liquid already meets a wall, so a contact angle on a dry lid
  starts nothing.
- **The vapor is even only just within its mark:** its densest layer was 5.0% denser than its
  thinnest at worst, against a proposed mark of 5%.
- **The column's width and the pool's depth decide whether a bubble leaves.** In a pool 48 cells
  deep the vapor reaches the surface while still on the block and bursts through it; a fragment 6
  cells across is all that comes clear of the block. In a column twice as wide, with the same block,
  a small cap of vapor sits on the block and nothing leaves it. In the 48-cell pool, stronger
  gravity (1×10⁻⁴) left only a small patch of vapor on the block; a guess at why, not measured: the
  pool's weight raises the pressure there. All in the report.
- **The heater is a temperature, not a power**, and the glass does not conduct heat.
- **A bubble leaves larger than Fritz's correlation gives** at 40°: 17 to 19 cells across against 16 at
  the boiling temperature, and against about 12 with the surface tension and densities at the
  temperature of the liquid beside it, some 0.92 Tc. At 110° it is smaller, 25 to 26 against 34 to 44,
  wider than the block ([first-boil report](../validation/first-boil.md)).
- **The page's numbers count any vapor in the pool that does not touch the block** as having left
  it, wherever it formed.
- The page's controls for this scene were checked by hand in the desktop app's built-in Chromium on
  the M4 Max, not by a test: the Heater slider in step 8a; the scene, its readout and Reset in 8b; the heat in and out in 8c1.

## Decisions

- **The app keeps its weight and its onset** (step 8c2). Buoyancy from the mean density would let the
  block boil from 11%, but it makes the vapor in a sealed column denser under the lid than over the
  pool ([walls-and-gravity.md](walls-and-gravity.md)). Measured from the vapor, the liquid weighs what
  it does in a real kettle. Kept (recommended, owner OK'd, 2026-12-20), though the
  trade would give the Heater slider a wider useful range: it would also mean tuning the loop again and
  running the full-loop and heat-and-mass suites on the RTX 4090.
- **Fritz's correlation is reported, not marked** (step 8c2): it is meant for a wall little hotter than
  boiling.
- **The lip stands 34 cells over the pool's start** (step 8c1; recommended, owner OK'd, 2026-12-19).
  Step 8b's stood 14 over it. On a longer run the pool, warming and full of vapor, had risen to
  that lip by step 400,000 and joined the pocket and the roof in one body of liquid. With 34, its
  surface, averaged over the column, stayed 5 cells or more under the lip through 1.5 million steps.
  Condensate running from the lip down to the pool still joins the two. A shallower pool was the
  other way: at 48 cells vapor bursts through the surface.
- **The heat's pass mark is 15%, not the 5% first proposed** (step 8c1; recommended, owner OK'd,
  2026-12-19): the kettle misses 5%, and a fix would change the temperature kernel and the
  approved numbers. What might close it: the energy trial after `v1.0` ([plan.md](../plan.md)).
- **No glass that conducts heat, and no remedy for the mass** (step 8c1): the kettle settles with
  glass that insulates, and its mass moved by 2.6×10⁻⁴ at most in 1.5 million steps.
- **A sloped roof, not a level lid to drip from** (step 8b; recommended, owner OK'd, 2026-12-19). A
  film 16 cells thick under a level lid stayed flat for 60,000 steps in this column and only rippled
  in one twice as wide.
- **The glass: 40° on the roof and the pocket, 90° in the column** (step 8b). With the roof at 90°
  its film stayed where it was. With the column's walls at 40° too, the film crept down them past
  the pocket and the pocket did not spill in 400,000 steps.
- **The slope is 0.3** (step 8b): 0.3, 0.5 and 1 all drained, and the gentlest needs the smallest
  box.
- **A pocket 10 cells wide that starts heaped** (step 8b). The lip's sharp edge holds liquid back by
  surface tension until it stands well over the lip. In 20,000 steps a 10-cell pocket spilled about
  three times as much as a 16-cell one; 20° in place of 40° helped less.
- **One large bubble at a time is accepted** for this engine (recommended, owner OK'd, 2026-12-19):
  small bubbles don't last in this model, and lively boiling is the other engine's.
- **Buoyancy from one fixed density, that of vapor at the lid's temperature** (step 8a; recommended,
  owner OK'd the try, 2026-12-19). The plan expected a fixed density not to do in a column with
  heat. Measured, the vapor over the pool stays even within 5.0% while the column's pressure climbs
  by a tenth, so nothing new was built.
- **A pool 100 cells deep in a column 160 tall** (step 8a). In the glass column's box, with a pool
  48 cells deep, the vapor reached the surface before it left the block.
- **The lid starts wet** (step 8a). Vapor condenses on liquid, not on a dry wall: with a dry lid the
  pressure climbs faster.
- **The block at 40°, not the glass column's 110°** (step 8a). At 110° bubbles also leave, but
  nearly all of the block's top dries under the vapor first; at 40° under half does.
- **The column stays 60 cells wide inside** (step 8a): the "how wide must the kettle be" question
  from ChatGPT's review. Twice as wide, nothing left the block.
- **The heater is set by temperature** (step 8a; recommended, owner OK'd, 2026-12-19): walls can be
  held at a temperature today, and a wall given a power would be new physics code. Kept again at
  step 8d2 (recommended, owner OK'd, 2026-12-20).
- **A cell is taken as 1 mm** for the page's real size and real speed (step 8d1; recommended, and
  built with the owner's OK of the step, 2026-12-19; the owner did not pick between 1 and 2 mm, so it is open again if they ask):
  a column 6 cm wide inside and 18 cm tall, with bubbles of 1.8 cm, and a liquid of 1,800 mm²/s.
  With 2 mm the share of real speed would read 1.4 times higher and the liquid be 2.8 times
  thicker. The simulation never uses the number (`KETTLE_CELL_METRES`).
- **Pass marks, proposed** (step 8a): vapor forms on the block at 14% of Tc above boiling; at least
  one bubble leaves it; the fluid's mass stays within 10⁻³ of its start; the vapor over the pool is
  even within 5%; no run ends in numbers that are not numbers.
