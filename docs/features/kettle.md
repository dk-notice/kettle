# The kettle (a first try)

## What it does

A sealed glass column with a pool of the model fluid over a steel block. The block is held hotter
than boiling, the lid is held at the boiling temperature, the glass insulates, and gravity pulls
down. Nothing places a bubble: the fluid feels its temperature ([heated-fluid.md](heated-fluid.md)),
so the liquid on the block turns to vapor by itself.

What happens, measured on the RTX 4090 ([first-boil report](../validation/first-boil.md)), with the
block 14% of the critical temperature Tc above boiling:

- Vapor first appears on the block by step 16,000.
- It grows as one dome on the block until about step 100,000, then pinches off as one bubble and
  rises into the pool, where it shrinks: the pool is still near the temperature it started at, and
  the vapor condenses again.
- The next bubble follows some 60,000 steps later: three left the block in 240,000 steps, each 17 to
  19 cells across when first seen clear of it.
- The fluid's mass stayed within 3×10⁻⁵ of its start.

It is the app's "Kettle (first try)" scene, and step 8a of the plan. It is not yet a kettle to
compare with a real one or with the papers': "Known limits" says what is missing.

## How to use it

In the app ([app.md](app.md)), choose **Kettle (first try)**. Raise **Steps per frame**: a bubble
takes tens of thousands of steps to grow. **Heater** sets the block's temperature, from 0 to 14% of
Tc above boiling; turned down to 2%, the vapor on the block condensed away within 40,000 steps (seen
once, by hand). **Reset** starts the pool again and keeps the heater. The line under the picture
shows the vapor touching the block, the vapor that has left it, the fluid's mass against its start,
and the fastest flow.

From code, the scene's commands:

```js
import { measureKettle, setHeater, startKettle, stepKettle } from "../src/commands/kettle.js";

const scene = await startKettle(gpu); // or { box, poolDepth, gravity, superheat, heaterAngle, lidFilm }
stepKettle(scene, 500);
setHeater(scene, 0.1); // the block at 10% of Tc above boiling
const m = await measureKettle(scene); // m.attached, m.risen, m.mass, m.fastest, ...
```

## How it works

- **The box** is 64 × 64 × 160 cells: glass two cells thick round 60 × 60 × 156 cells of fluid, with
  a block 28 × 28 × 12 cells in the middle of the floor and a pool 100 cells deep.
- **Heat** enters and leaves through held walls ([temperature.md](temperature.md)): the block's
  cells are held at the heater's temperature and the lid's at 0.86 Tc, the temperature at which the
  fluid boils at the pressure the column starts at. The rest of the glass insulates. Conduction is
  Li et al. 2015's (c_v = 6, a conductivity of 0.028 times the density); viscosity is 0.1.
- **Gravity** is 3×10⁻⁵, as buoyancy measured from one fixed density: that of vapor at the lid's
  temperature ([walls-and-gravity.md](walls-and-gravity.md)).
- **The lid starts wet**, with a film of liquid 5 cells thick, and vapor condenses on the film.
- **Liquid meets the block at 40°** and the glass at 90° ([contact-angle.md](contact-angle.md)).
- **The start** is the pool at rest at 0.86 Tc under its vapor, with the block already hot.
- **Measuring** reads the density and the temperature back and sorts the vapor in the pool into what
  touches the block, directly or through other vapor, and what does not. "The pool" is the fluid
  under its surface as it lies at that moment, less the surface's own 6 cells.

## Files

- `src/commands/kettle.js`: the scene, its heater and its measurements
- `src/sim/temperature.js` (`setHeld`): a held wall's temperature changed while it runs
- `web/app-page.js`, `web/index.html`: the scene on the page, with its Heater slider
- Tests: `tests/kettle_test.js`; `tests/validation/first_boil_test.js`, which writes the
  [first-boil report](../validation/first-boil.md)

## Known limits

- **One large bubble at a time, slowly.** A bubble leaves the block about every 60,000 steps: at the
  1,700 steps a second seen by hand in the desktop app's built-in Chromium on the M4 Max (step 8a),
  one every 35 seconds.
- **The bubble does not reach the surface as a bubble should.** It rises into liquid near 0.86 Tc
  and shrinks on the way. Whether one reaches the surface is not measured.
- **Only the hottest heater boils here.** With the block 8, 10 or 12% of Tc above boiling no vapor
  formed in 80,000 steps ([first-boil report](../validation/first-boil.md)); at 14% the block is at
  the critical temperature, where the fluid's liquid and vapor are no longer distinct. Li et al.
  2015's kettle boils at 12.5%. The surface tension is tuned at 0.86 Tc
  ([heated-fluid.md](heated-fluid.md), "Known limits"), far from the block's temperature.
- **Nothing comes back from the lid.** Vapor that reaches the lid condenses on its film, which
  thickens and, in a column this narrow, does not drip. Left running long enough the pool would
  empty into it (not run that long). The side pocket and the way back are step 8b's.
- **The column's pressure climbs.** The lid takes heat out more slowly than the block puts it in:
  the vapor over the pool went from a density of 0.406 to 0.447 in the kettle's 240,000 steps, and
  faster where vapor bursts through the surface (to 0.554 in 120,000 steps over a pool 48 cells
  deep). Where it settles, if it does, is not measured.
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
- **Not compared with anything yet:** the boiling curve, the heat in against the heat out and the
  size of a bubble as it leaves are step 8c's.
- **The page's readout counts any vapor in the pool that does not touch the block** as having left
  it, wherever it formed.
- The page's controls for this scene were checked by hand in the desktop app's built-in Chromium on
  the M4 Max (step 8a), not by a test.

## Decisions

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
  held at a temperature today, and a wall given a power would be new physics code. Open again at
  step 8d.
- **Pass marks, proposed** (step 8a): vapor forms on the block at 14% of Tc above boiling; at least
  one bubble leaves it; the fluid's mass stays within 10⁻³ of its start; the vapor over the pool is
  even within 5%; no run ends in numbers that are not numbers.
