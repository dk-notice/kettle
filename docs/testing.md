# Testing

## Running them

`scripts/test.sh` (all), with a group or a single test as arguments; its header gives the forms.
The full log is `build/test.log` (`build/validation.log` for the validation suites).

## Kinds of test

- **Static checks:** `deno fmt --check`, `deno lint`, `deno check` (strict JSDoc types), before
  every full run.
- **Fast tests** (`tests/*_test.js`): run on every change; the whole set stays under two minutes.
- **GPU against CPU:** each GPU kernel compared with its CPU copy (`src/reference/`) on a tiny grid.
- **Physics validation** (`tests/validation/`): slow suites that compare the simulation with
  theory and published results, run at the end of a physics step (those its change could affect) and of a batch (all); they write the report for
  the engineer reviewing the physics, in `docs/validation/`.

## What each area's tests cover

- **Architecture** (`tests/architecture_test.js`): every import in `src/` and `web/` follows the
  layer table in `CLAUDE.md`, and nothing is imported from outside the repository. Doesn't check
  what a layer does with what it imports (that the renderer never writes simulation buffers, say).
- **GPU** (`tests/gpu_test.js`): a WebGPU device is available headless with a large enough storage
  buffer (checks the machine, not the code); `openGpu` asks for more storage buffers per
  shader than WebGPU's default 8; a project file the server answers 404 for fails with an error naming
  it. Not tested: the pages' message when the GPU is lost (`watchGpu`), which needs a real
  driver reset.
- **Collide and stream** (`tests/collide_stream_test.js`): each scheme matches the CPU copy on an
  uneven 7×5×4 grid after an odd and an even number of steps (both halves of Esoteric Pull's
  pattern): BGK plain, with the force and with the force in 16-bit storage; cascaded plain and
  with both forces (the pseudopotential, with its consistency term, and an external field at half
  scale), with its bulk, third and fourth rates set apart from 1; BGK with walls, and cascaded
  with the force, gravity and walls (a floor, a side wall and a post, so outside and inside
  corners) at a different contact angle on each (30°, 135°, 60° and 90° on the post's top cell,
  which takes the wall pass's 90° shortcut); and cascaded with the force,
  gravity tilted sideways (set after creation) and the same walls with hysteresis windows 28°
  either side of those angles, whose solid cells keep their density between steps (the CPU copy
  keeps them in `held`). These two also fail if the CPU copy measures any face's angle within 0.1%
  of its window's end (`windowEdge`): there, rounding decides whether the face holds, and the GPU
  can rightly part from the CPU copy. At 25° one face came within 0.006% at step 10, and the RTX
  4090 judged it the other way from the M4 Max (2026-12-20); and each collision with a vapor viscosity of its own, the densities it
  runs between set inside the start's range. With a force, the flow field matches too. A heated fluid
  (`createHeatedFluid`) matches the CPU copies of the flow and the temperature run in turn, on
  both schemes after 5 and 6 steps: a different temperature in every cell, changing each step,
  with gravity, held and insulating walls, hysteresis windows, an open edge (with walls and
  without) and the latent heat of the lattice's fluid. Liquid at rest at 0.86 Tc with 0.1% noise in its density, on a 24³ grid
  with latent heat, keeps its temperature within 0.001 Tc over 400 steps (with ∇·u taken over
  six neighbours it was lost within 200). The
  cascaded CPU copy takes a different route from the GPU (central moments from their definition,
  a linear solve back), so it checks the GPU's shift and inverse matrix rather than repeating
  them. Both schemes, with either collision, conserve mass and momentum over 501 steps, with and
  without the force, and both keep mass in a closed box with walls, gravity and the force. Runs
  only in Deno's WebGPU: Chrome's shader compiler was checked by hand, once each in steps 1a, 1b,
  2a, 3a, 5a, 5b and 5c. Not checked: speed, or grids larger than 24×20×16. That
  the force separates phases at the right densities is the flat-slab validation suite's.
- **Temperature** (`tests/temperature_test.js`): both updates match their CPU copies over ten steps
  carried by a moving flow field (filled by the test); the finite-difference one with a density
  that varies, both parts of the conductivity, held and insulating walls on each of a cell's six
  sides, and a reference; and it refuses a conductivity of zero. The finite-difference update
  is run a second time with its latent-heat term, for a fluid whose critical temperature is in
  the middle of the test's temperatures, with walls on diagonal neighbours too. Its accuracy
  is the conduction and latent-heat validation suites'. The
  heat counted out of held walls is exact for a straight line of temperature between two walls,
  and matches what one step of the CPU copy leaves in the fluid. The
  update reading the flow field a kernel wrote is the heated fluid's test, under "Collide and
  stream".
- **Uniform layout** (`tests/uniform_layout_test.js`): the member lists the JavaScript fills
  the flow's, the temperature's and the particle bubbles' `Params` from match the structs their `.wgsl` files declare,
  name for name and in order; and members sit where WGSL's alignment rules put them. Not
  checked: the phase field's `Params`, and that each value written is the right one (the
  kernel tests against the CPU copies catch that).
- **Benchmark** (`tests/benchmark_test.js`): a run through the command gives a speed for every kernel
  and grid, uses GPU time when the GPU has timestamps, and stops when asked. Not checked: that the
  numbers are right (compared once with the wall clock, step 1a).
- **Real speed** (`tests/real_speed_test.js`): the table gives the budget worked out before step 1b
  (about 18,000 and 12,800 steps a second for real speed with 1 and 2 mm cells, 46-cell bubbles at
  lattice gravity 3×10⁻⁵) and adds flow and temperature times per step, and the steps a running
  scene needs for real speed are the table's. Not checked: the page's drawing of either (checked
  by hand in steps 1b and 8d1).
- **Speed control** (`tests/pace_test.js`): a speed limit runs the steps a second asked for on a
  60 Hz and a 120 Hz display, a rate below the frame rate still runs, a rate out of reach runs
  the most a frame may and is not made up for afterwards, and the speeds offered go past real
  speed. Not tested: the page's frame loop that uses it, and how many frames it keeps waiting
  (measured by hand, [features/app.md](features/app.md), "Decisions").
- **Equation of state** (`tests/equation_of_state_test.js`): Peng-Robinson's critical point is
  where the pressure curve turns flat, at the published Tc and pc. The Maxwell construction gives
  the papers' liquid and vapor densities and saturation pressure at 0.86 Tc, with equal pressure
  and chemical potential, for each a the papers use (a only scales Tc). It still finds true
  coexistence down to 0.15 Tc, where the vapor density is 10⁻²³. The latent heat of the
  temperature update's term (T ∂p/∂T added up from liquid to vapor) is Clausius-Clapeyron's
  within 10⁻⁵ from 0.65 to 0.95 Tc, and so is the one from the internal energy. That the simulation reaches
  these densities is the flat-slab validation suite's.
- **Cap fit** (`tests/cap_fit_test.js`): the contact-angle measurement on droplets drawn exactly
  (a spherical cap with the starting profile, volume radius 24, in the contact-angle suite's
  small box) gives back 45°, 90°, 120°, 135° and 150° within 0.1°, with a fit residual under
  0.05 cells. Measured: 0.002°–0.04°, the largest at 150°. So fitting only the upper surface
  costs nothing above 90°; the validation report's errors are the simulation's.
- **Renderer and droplet scene** (`tests/render_test.js`): pictures are drawn off-screen into a
  float texture and read back. A sphere of density is drawn where exact geometry puts it: the
  outline within a cell, the depth within 0.1 cells, the surface direction within 2.6° of the
  radius. Light bends into the sphere as Snell's law says: the thickness view's path through
  it is within 0.2 cells of the exact one, and the glass view draws colors, with the studio
  photograph behind the sphere, within 0.01 of the file's own values. A vapor bubble inside liquid that fills the box (step 8d1) is drawn where geometry
  puts it: light bent at the liquid's flat face reaches the bubble, or passes it to the far
  face, within 0.2 cells of the exact path; the same for a particle bubble of that size in a box of plain liquid (K2a), and a particle bubble cut by the liquid's top face is gas from the face on: rays entering inside the cut run through no liquid. Three particle bubbles in the first, a middle and the last of 64 slots, the rest empty, are each drawn where geometry puts them (K4: the renderer gathers the live ones into a list). The droplet scene, through its commands, is drawn stretched at the start and round
  after 4,000 steps, with its surface where the simulated field has it (within 0.05 cells). On a
  floor at the app's three angles, the droplet covers more floor and stands lower the smaller
  the angle, after 3,000 steps. The pushed scene's droplet holds still unpushed and slides when
  pushed at 1.5 and at 3 times Furmidge's force (at 1.5 it would hold against the headwind of a
  push measured from the mean density). The orbit camera keeps its distance and aim and stops at its limits; panning follows the cursor, stops at the grid's outline without changing the scene's distance, and leaves the depth view's scale right, and recentering undoes it.
  Every scene's whole box fits in wide, square and tall pictures, with part hidden by a panel or not,
  and the sphere is drawn in place in one such picture (step 8d2).
  Walls (step 5d): a steel wall is drawn where the simulation's bounce-back puts it, within
  0.05 cells, facing straight out; in the rays view, light through a flat glass slab and off a
  steel mirror leaves within 1.8° of the mirror image of its start. The glass column (step 5e)
  starts with liquid on each droplet's wall; at Furmidge's weight its upper droplet sags less
  than 5 cells in 3,000 steps, and the normals view, through the glass, draws its surface next
  to the wall at an angle inside the glass's window (within 5°); at the page's largest gravity it
  falls more than 20 cells in 4,000 steps. The temperature view, of a small boiling pool from the
  side, shows the liquid warmer than boiling over the plate, no warmer than boiling by the walls,
  and no liquid above the pool. Light through liquid hot on one side and at boiling on the
  other, with an even fall between (K5b), leaves the floor bent towards the cool side as the ray equation's invariants say
  (within a tenth of the turn), and a steel floor glows red by the plate's temperature, more and
  more orange as it rises, and not at all when off. Not checked: the glass and
  shaded views' looks (the mirrored share, the tint, the glass and steel, the studio's light and
  the tone mapping are judged by eye), the glass's refractive index (a flat slab passes light
  parallel at any index), the page's controls and frame loop (both by hand in the browser, step
  4a), or Chrome's shader compiler beyond that hand check.
- **Phase field and pool** (`tests/phase_field_test.js`): Kettle Fun's kernels have no CPU copy
  (`CLAUDE.md`, "Two engines"). At equal densities a still bubble keeps its volume, stays
  within −0.01 to 1.01 and builds a pressure within 15% of Laplace's; a pool at rest under
  gravity flows at under 5×10⁻³ cells a step; a 10-cell bubble rises, keeps its volume within 5% on the way, and bursts,
  with the liquid's volume kept. Not tested: K1's pass marks on the full-size pool and the
  speed (measured by hand, on [phase-field.md](features/phase-field.md)), the sliders, a
  failed run's message, and how the pool is drawn.
- **Particle bubbles and plume** (`tests/particle_bubbles_test.js`): on the GPU, in small
  boxes. A bubble rises against the liquid round it within 10% of the speed its drag law gives,
  and is gone at the surface; three touching bubbles in a row become one holding the volume of
  all (within 10⁻⁵) at their centre of volume; a box of liquid without walls gains the momentum
  the bubbles' buoyancy gives it within 1%, and so does liquid over a bubble resting on the
  floor; a small plume's bubbles are born on the floor at
  the set sizes (every site's first bubble, in liquid hotter than any site needs), stay inside the walls and under the surface, and lift the liquid over them,
  with the liquid's volume kept within 10⁻⁴ over 3,000 steps. No bubble forms on a plate
  cooler than its readiest site needs, and some do once it is turned up; a bubble grows in
  liquid above boiling and vanishes in liquid below it, the liquid losing or gaining the latent
  heat within 0.1%. A bubble bursting at a flat surface pushes the liquid down by between 30%
  and all of the push it was given (the share that falls in the gas is lost), and the surface
  over it dips by more than a quarter of a cell. Not tested: the full-size scene's numbers (measured by hand, on
  [particle-bubbles.md](features/particle-bubbles.md)), how fast a bubble grows, the rule that a
  site waits for its last bubble to clear, the page's sliders, and how the scene looks.
- **The liquid's heat** (`tests/liquid_heat_test.js`): without bubbles. Heat from the plate
  spreads into still liquid as conduction's formula has it and settles to a straight line down
  to boiling at the surface, both within 2% of the plate's temperature; a patch of hot liquid is
  carried along and across the grid's axes to the right place within 0.3 cells, its heat kept
  within 0.1%, nothing hotter or colder than it started. Liquid over a hot plate, in a box with a floor and a
  lid that wraps round sideways, rises over the plate (faster than 5×10⁻⁵ cells a step after
  4,000 steps) and sinks farthest from it once warm liquid is lighter; with no expansion it moves
  less than 10⁻⁶.
  Not tested: the warm rise's speed against a formula, and the heat's account in a
  moving pool with a surface, which is not exact ([liquid-heat.md](features/liquid-heat.md),
  "Known limits").
- **Kettle** (`tests/kettle_test.js`): the kettle scene through its commands, in a small box. The
  block and the lid hold their temperatures, the block gives heat and takes it back once turned
  down, the liquid on the block warms, the pool far from
  it does not, the mass holds, and turning the heater down cools the block at once and the
  liquid on it after. Liquid on the block turns to vapor by itself within 30,000 steps at 14%
  of Tc above boiling and not at 4% (a few seconds: nothing may place the vapor). Not tested
  here: a bubble leaving the block (the first-boil suite), Reset keeping the heater's setting, the page's Heater slider and readout (all three by hand
  in the browser, steps 8a and 8b), and how the kettle is drawn. With the loop, in a
  lower box without heat: the film on the sloped roof drains, the pocket fills and liquid spills
  over its lip to the pool; a reset during a measurement starts the count of it again. Set up as the
  papers' kettles: the heater reaches the whole floor, buoyancy is measured from the mean density, and the
  disturbances at the start are the same after a reset. Not tested here: that fresh condensate keeps it going (the full-loop
  suite).
- **Approved numbers** (`tests/approved_numbers_test.js`): the validation guard's rule, on
  numbers made up for the test: an error trips past twice its approved size and not before (a
  rounding-noise number past ten times), a
  zero error past a tenth of its pass mark, and a changed count, yes/no result or pass mark, or
  a number no longer measured, trips; a new number does not. Every validation suite has
  approved numbers on file. Not checked: that each suite hands the guard the right numbers
  (read on its page, "Against the last approved run").
- **Skipping validation suites** (`tests/fingerprint_test.js`): a suite's fingerprint covers
  its imports followed through, the shaders they name and its approved numbers, and none of
  Kettle Fun's files; it changes when one of those files changes and only then; every shader in
  `src/sim/` and `src/render/` is named in full by a module beside it, which is how the
  fingerprint finds it; only a suite that ran and passed whole counts as passed. Not checked:
  `scripts/test.sh`'s own use of it (tried by hand), a file a suite would read some other way
  (none does), and `scripts/validate-remote.sh`, which needs the second machine.
- **Server** (`tests/serve_test.js`): sends the page, scripts, shaders and the studio photograph with their content types,
  redirects `/` and `/web` to the page (`/web` keeping `?scene=`),
  and refuses files outside `web/` and `src/`, including `..` encoded once or twice, and requests
  addressed to another host name. Calls the handler
  directly; doesn't open a socket.

## Opt-in tests

- **Every pass mark of the suites below is approved** by the engineer reviewing the physics
  (2026-12-18; the conduction suite's and the pressure-and-temperature suite's on 2026-12-19),
  except the latent-heat, false-heat, evaporation, heated-bubble, first-boil, boiling-onset,
  full-loop and heat-and-mass suites',
  which are *proposed*.
- **Every suite is also guarded:** each number with a pass mark is compared with the last
  approved run's (`tests/validation/approved/`), and the suite fails when one is more than
  twice as far off, however much room its mark leaves
  ([validation-report.md](features/validation-report.md), "The guard").
- **Physics validation:** `scripts/test.sh validation` runs the suites whose files changed
  since they last passed on that machine, three at a time; `--all` runs every one, in ten to
  twelve minutes on the RTX 4090 and about twenty-one and a half on the M4 Max before the
  heat-and-mass suite was added (not timed whole since)
  ([validation-report.md](features/validation-report.md), "Skipping"). One at a time on the
  M4 Max, the static droplet takes about six and a half minutes, the contact angle about
  seven, evaporation about seven, the heated bubble about thirteen, the still bubble about four, the clinging droplet and the false
  heat about three, hysteresis about two and a half; the others a few seconds each.
  - **One-phase flow** (`tests/validation/one_phase_flow_test.js`): with Esoteric Pull and the
    cascaded collision, the viscosity from Taylor-Green vortex decay and the Kolmogorov flow
    profile each within 1% (approved) at ν = 0.1; lower viscosities down to 0.002 reported,
    without a pass mark. Not checked: walls, two phases, or stability in sharp flows (steps 5, 3
    and 6).
  - **Equation of state** (`tests/validation/equation_of_state_test.js`): on the CPU, the
    Peng-Robinson coexistence curve from 0.5 to 0.999 Tc. At 0.86 Tc, ρl, ρv and p_sat match the
    published 6.5, 0.38 and 0.0185 to the digits given (approved). Near Tc, the fitted exponent
    of ρl − ρv against 1 − T/Tc is within 0.02 of the mean-field 0.5 (approved).
  - **Flat slab** (`tests/validation/flat_slab_test.js`): with the simulation's kernel and the
    Peng-Robinson force, a slab of liquid in its vapor settles at the Maxwell construction's
    densities at 0.86 Tc: liquid within 2%, vapor within 5% (approved), and no longer changing.
    Reported without a mark: 0.65 to 0.95 Tc, the interface width, the leftover velocity, and the
    densities at other σ, Fei et al. 2020's among them, beside what the mechanical stability
    condition of Li, Luo & Li 2013 predicts for each. Not checked: curved interfaces (the
    static droplet's), lower viscosities (step 6), a temperature that varies (the pressure-and-temperature suite).
  - **Static droplet** (`tests/validation/static_droplet_test.js`): droplets at rest at 0.86 Tc,
    settled radii 17 to 47, in Fei et al. 2020's setup. All approved: the Laplace fit of the
    pressure jump against 1/R has R² above 0.99, and the surface the tension acts on lies within
    3 cells of the mid-density radius (the plan's "intercept near zero"; approved by
    the engineer, 2026-12-18); the largest spurious current at viscosity 0.1 is below 2×10⁻³; the droplet is
    round within one cell; the total mass moves by less than 2×10⁻⁴ over 100,000 steps (in place
    of a first 1×10⁻⁶, which float32 can't hold; approved by the engineer, 2026-12-18); and every fitted
    droplet has settled (its pressure jump changes by less than 1×10⁻³ over the last 2,000
    steps). Reported without a
    mark: the surface tension beside Fei's, at their σ too; the vapor density round each droplet
    beside the thermodynamic (Kelvin) value; spurious currents at viscosities down to 0.005.
    Not checked: other temperatures, walls (step 5), moving interfaces (step 6), a viscosity
    that differs between the phases.
  - **Poiseuille flow** (`tests/validation/poiseuille_test.js`): flow driven by a uniform force
    between two bounce-back walls, 32 cells apart; the profile within 1% (relative L2,
    approved) of the exact parabola at ν = 0.1, with the rates all 1 and with Fei et al.
    2020's. Reported without a mark: ν from 1/6 to 0.01, and where the wall lands. Not checked:
    walls next to two phases (the contact angle's), walls off the grid's axes (none planned).
  - **Hydrostatic pool** (`tests/validation/hydrostatic_test.js`): a liquid pool under its vapor
    between a floor and a ceiling at 0.86 Tc, with gravity as buoyancy; the fitted dp/dz of
    p_EOS(ρ) within 1% (approved) of −(ρ − ρ̄)g in the liquid and in the vapor, at
    g = 3×10⁻⁵, with the column at rest (gradients changing by less than 10⁻³ over the last
    20,000 steps, no speed above 10⁻⁴). Reported without a mark: g = 1×10⁻⁵, and 6×10⁻⁵, where the vapor under the
    ceiling condenses and the run fails. Not checked: a column as tall as the kettle's (step 8).
  - **Contact angle** (`tests/validation/contact_angle_test.js`): droplets on a floor at 0.86 Tc,
    no gravity, each started 15° from its angle towards 90°; the angle read from a sphere fitted
    to the upper surface. The settled angle within 3° (approved) of the one asked for at 45°
    and 90° on a droplet with the volume of a sphere of radius 24, and at 135° on one of radius
    48 (owner OK'd, 2026-12-17), each no longer changing (by less than 0.2° over the last 2,000
    steps). Reported without a mark: 30°, 60°, 120°, 135° and 150° on the small droplet, 150° on
    the large one. Not checked: edges and corners where walls meet, gravity, moving contact lines,
    other temperatures.
  - **Hysteresis** (`tests/validation/hysteresis_test.js`): a droplet with the volume of a
    sphere of radius 20, settled on a floor at a fixed 90°, then given a window. All
    approved by the engineer (2026-12-18): in 70°–110° it moves less than a cell and its angle less than 1°; in 40°–80°
    and 100°–140° it settles within 3° of 80° and 100°; pushed sideways by gravity along the
    floor, with the 70°–110° window, it moves less than a cell over the last 12,000 of 24,000
    steps at 0.5 times Furmidge's force (with his factor of 1), and more than 10 cells at 2
    times (the marks agreed for the step). Reported without a mark (step 5f): where it breaks
    free, pushed by buoyancy from the mean density (between 1.7 and 1.8 times, against a
    headwind of vapor), from Maxwell's vapor density (1.1 to 1.3) and from the vapor's own
    density in the box (1.2 to 1.3); the angles at each droplet's front and back, from its shape
    and as the wall pass measures them; the vapor's wind; and the 0.5 push on a floor without a
    window, which slides. Not checked: other windows and droplet sizes, drying, walls that meet.
  - **Sealed column** (`tests/validation/sealed_column_test.js`): a still pool under its vapor
    between a floor and a ceiling, 158 cells of fluid, with buoyancy measured from the fluid's
    mean density and from the vapor's, at g = 1, 3 and 6×10⁻⁵. Both approved, on the run from
    the vapor's density at g = 3×10⁻⁵: the vapor under the ceiling within 1% of the vapor next
    to the liquid, and the liquid's dp/dz within 1% of −(ρ − ρ_v)g. Reported without a mark: the
    other five runs (from the mean the vapor is 14% and 47% denser under the ceiling, and the run
    at 6×10⁻⁵ breaks down). Not checked: a column with heat, where the vapor's density follows
    the lid (step 8).
  - **Clinging droplet** (`tests/validation/clinging_droplet_test.js`): a droplet with the
    volume of a sphere of radius 20 on a vertical wall, in the hysteresis suite's box turned on
    its side. All approved: without gravity, at 60°, 90° and 120°, the settled angle within 3°
    of the one asked for; settled at 90°, then given a 70°–110° window and gravity down the wall
    as buoyancy from the vapor's density, it moves less than a cell over the last 12,000 of
    24,000 steps at 0.5 times Furmidge's weight and keeps its liquid within 2%, and moves more
    than 10 cells at 2 times. Reported without a mark: pulls from 0 to 3 times,
    where it breaks free (between 1.1 and 1.3) and the liquid each keeps. Not checked: several
    droplets in one box, buoyancy from the mean under gravity, other windows and sizes, walls
    that meet.
  - **Still bubble** (`tests/validation/still_bubble_test.js`): a vapor bubble at rest at
    0.86 Tc, without gravity or walls. Approved: bubbles started 20 and 32 cells across, in a
    cube of liquid 3 diameters across at viscosity 0.1, settle within 10% of the diameter they
    started at and then keep their volume within 5% over 20,000 steps (the mark of the visual
    engine's K1). Reported without a mark: bubbles
    of 12 to 32 cells in cubes 2, 3, 4 and 6 diameters across, with the stability number
    thermodynamics gives each; the marked bubbles at viscosities 0.05 and 0.02; the pressure
    jump and the densities either side beside thermodynamics'; and how long bubbles of 12 to 64
    cells last in a layer of liquid under a free surface, beside an estimate of the time to
    rise through a 60-cell pool. Not checked: gravity and a moving bubble (step 6b, dropped),
    heat (step 7), walls.
  - **Conduction** (`tests/validation/conduction_test.js`): the temperature update alone, over
    a fluid that is given, not simulated. Approved: temperatures within 1% of the walls'
    difference in a slab of vapor between a hot and a cold wall as it warms and once settled,
    a settled slab of liquid, and a liquid layer beside a vapor layer with a sharp step and
    with an interface 4 cells wide; the heat of a closed, insulated box within 10⁻⁵ of itself
    over 100,000 steps. Reported without a mark: the settled slabs with temperatures held as
    they are, not less a reference; a temperature wave and random noise carried by uniform
    flows of 0.02 to 0.15 at three diffusivities. Not
    checked: a fluid that moves on its own, walls that conduct, the D3Q7 kernel.
  - **Pressure and temperature** (`tests/validation/saturation_test.js`): a heated fluid, its
    pressure following each cell's temperature, with the latent-heat term switched off.
    Approved: flat slabs at 0.80, 0.86, 0.90,
    0.92 and 0.95 Tc settle within 2% of the Maxwell construction's saturation pressure, and
    within 10⁻⁴ of the densities of the same slabs run with one temperature for the grid;
    vapor and liquid at rest between a hot and a cold wall have every cell's density within 1%
    of the equation of state's at that cell's temperature and the gap's pressure. Reported
    without a mark: the density error away from the walls, and the pressure's. Not checked:
    an interface in a temperature gradient, contact angles other than 90° at uneven
    temperatures.
  - **Latent heat** (`tests/validation/latent_heat_test.js`): the temperature update's
    latent-heat term. *Proposed:* the latent heat the term gives from liquid to vapor within
    0.1% of Clausius-Clapeyron's at 0.80 to 0.95 Tc (on the CPU); in a sound wave in liquid and
    in vapor, the temperature's change against the density's within 5% of the equation of
    state's; in a sealed, insulated box of liquid and vapor whose vapor is warmed or cooled by
    0.05 Tc, the temperature's change and the vapor's gain or loss of mass within 5% of what
    the energy balance gives. Reported without a mark: the same box with the term off. Not
    checked: an interface moving through a temperature gradient (the evaporation suite), latent heat at a
    wall (∇·u is approximate there: [temperature.md](features/temperature.md), "Known
    limits"), other temperatures than 0.86 Tc in the box.
  - **False heat** (`tests/validation/false_heat_test.js`): how far a droplet at rest at one
    temperature warms and cools itself once latent heat is on, from the model's spurious
    currents. *Proposed:* with Li et al. 2015's conductivity (0.028 times the density) and
    a viscosity of 0.1 for liquid and vapor alike, under a tenth of the smallest superheat at which their kettle boils (under
    1.25% of Tc). Reported without a mark: the same droplet at three conductivities that are
    one value everywhere, at three other viscosities, with a vapor viscosity of its own, and
    at two other sizes; each run's mean temperature and how fast it is moving. Fails too if a droplet or its temperature is lost. Not checked: a
    bubble, a surface at a wall, a moving surface, other temperatures.
  - **Evaporation** (`tests/validation/evaporation_test.js`): liquid in hotter vapor held at a
    fixed pressure, against steady conduction with the equation of state's own heat. *Proposed:* a
    flat layer 65 cells from the open edge evaporates within 10% of theory's rate; the diameter
    squared of Li, Yu & Luo 2022's droplet, corrected for the edge's distance, falls in a line
    straight to 2% of its fall; at that droplet's surface the latent-heat term takes up no more
    than 20% less heat than the evaporation needs, and the droplet's rate is within 10% of
    theory's once that shortfall, where the heat is taken up and the surface's temperature are
    counted. Reported
    without a mark: droplets' own rates, which are well above theory's, at three sizes, a lower
    vapor temperature, a higher pressure, a wider edge and half the viscosity, each with the same
    account; a droplet with no superheat, with the heat its latent-heat term makes; flat layers
    nearer the edge or in cooler vapor. Fails too if a droplet is lost, or one in hotter vapor
    does not shrink or moves over 3 cells. The second new mark is worked out from the run's own
    measurements, so it guards the account and not the droplet: a droplet's rate is guarded only
    through the shortfall's mark. Not checked: a bubble, condensation, a surface at a wall.
  - **Heated bubble** (`tests/validation/heated_bubble_test.js`): step 6a's bubbles under a
    free surface with the temperature followed and latent heat on, without gravity, the pool's
    pressure held by an open edge. *Proposed:* a 20-cell bubble in a pool at boiling lasts at
    least 10 times as long with latent heat as without; the lowest superheat at which a 32-cell
    bubble does not shrink is within 1.5% of Tc of what Laplace's law gives. Reported without a
    mark: how long bubbles of 12 to 64 cells last at boiling, beside the estimated rise; what
    becomes of bubbles of 12 to 48 cells in pools superheated by 1 to 8% of Tc; the 20-cell
    bubble with Li, Yu & Luo 2022's conduction. Fails too if a pool is lost. Not checked:
    gravity and a moving bubble (step 6b, dropped), a bubble at a wall, how fast a bubble grows,
    the latent heat taken up at a bubble's surface (the energy trial, `docs/plan.md`).
    - **First boil** (`tests/validation/first_boil_test.js`; about four and a half minutes on the
    RTX 4090): the kettle scene through its
    commands, with nothing placing a bubble. *Proposed:* with the block 14% of Tc above
    boiling, vapor forms on it; at least one bubble leaves it in 240,000 steps; the fluid's
    mass stays within 10⁻³ of its start; the vapor over the pool is even within 5% (its densest
    layer against its thinnest); no run ends in numbers that are not numbers. Reported without
    a mark: when vapor first forms with the block 8 to 14% of Tc above boiling; each bubble
    that left the block, with its size against Fritz's correlation, and the surface tension at 0.86,
    0.90 and 0.93 Tc; and the same kettle with the block at 110°, a pool 48 cells deep, that
    pool under a dry lid and at gravity 10⁻⁴, and a column twice as wide. The column is straight, with a level
    lid. Not checked: liquid coming back from the roof (the full-loop suite); whether a bubble reaches the surface.
  - **Boiling onset** (`tests/validation/boiling_onset_test.js`; about two minutes on the RTX 4090): the superheat at which vapor first forms on the block within 80,000 steps, for the kettle and
    with its settings moved towards the papers' one at a time (small and large disturbances, the block at
    55.5°, the whole floor heated, buoyancy from the mean density), then together with their vapor viscosity. *Proposed:*
    together, no vapor at 9.1% of Tc above boiling and vapor at 12.5%, as theirs; no run ends in numbers that
    are not numbers. Reported without a mark: the pressure on the block, and the temperatures it makes the
    fluid boil at and lose its liquid at. Not checked: their 2D box and fluid, a longer wait, other
    contact angles.
  - **Full loop** (`tests/validation/full_loop_test.js`): the app's kettle, with its sloped roof and
    side pocket, followed for 360,000 steps and judged on the second half. *Proposed:* liquid
    spills over the pocket's lip to the pool; it is new condensate (what spilled, plus what the
    roof and the pocket gained or lost, is more than none); a bubble leaves the block in that half; the
    run ends in numbers; and over the whole run the pool's liquid stays within 5%, the mass within 10⁻³ and the vapor over the pool
    even within 5%. What spilled is added up from a look every 2,000 steps, an estimate. Not
    checked: how fast condensate should form, other shapes.
  - **Heat and mass** (`tests/validation/heat_and_mass_test.js`): the same kettle followed for
    1,500,000 steps, looked at every 5,000 (about eight minutes on the RTX 4090). *Proposed:* from step 1,000,000, the heat out
    through the roof and the heat stored are within 15% of the heat in (the goal was 5%, and it is
    missed); the pool's surface, averaged over the column, stays
    under the pocket's lip; the mass within 10⁻³ of its start;
    the run ends in numbers. Not checked: why the heat is off, other heater settings.


## Removed with the owner's OK

Tests removed, and files given a new skip or expected-failure marker, with the owner's agreement.
`scripts/check-tests.py` lets exactly these through. One line each, e.g.
"- `oldExportTest`: replaced by `exportRoundTrip` (owner, 2026-12-10)".

## Renamed

Tests renamed, so `scripts/check-tests.py` doesn't count the old name as removed. No OK needed.
One line each, e.g. "- `exportTest` -> `exportRoundTrip`: says what it checks (2026-12-10)".

- `every scene's whole box shows in a wide, a square and a tall picture, beside a panel or without one, and panning keeps up with the cursor there` -> `every scene's whole box shows in a wide, a square and a tall picture, beside a panel, under one or without one, and panning keeps up with the cursor there`: the panel can lie over the picture's foot too (2026-12-20)
- `light bends into a sphere of liquid as Snell's law says, and the glass view draws it on the flat backdrop` -> `light bends into a sphere of liquid as Snell's law says, and the glass view draws the studio photograph behind it`: the backdrop is the photograph now, and the test compares it with the file (owner's OK, 2026-12-19)
- `both kernels conserve mass and momentum over many steps on a larger grid` -> `both kernels conserve mass and momentum over many steps on a larger grid, with and without the force`: now covers the force too (2026-12-16)
- `the ${scheme} kernel matches the CPU copy after an odd and an even number of steps` -> `the ${scheme} kernel${name} matches the CPU copy after an odd and an even number of steps`: one test per variant: plain, with the force, and with the force in 16-bit storage (2026-12-16)
- `the ${scheme} kernel, cascaded, with the force, gravity and walls matches the CPU copy after an odd and an even number of steps` -> `the ${scheme} kernel, cascaded, with the force, gravity and walls at three contact angles matches the CPU copy after an odd and an even number of steps`: the walls now carry contact angles (2026-12-17)
- `both kernels conserve mass and momentum over many steps on a larger grid, with and without the force` -> `both kernels conserve mass and momentum over many steps on a larger grid, with either collision, with and without the force`: now covers the cascaded collision too (2026-12-17)
- `the ${scheme} kernel, cascaded, with the force, gravity and walls at three contact angles matches the CPU copy after an odd and an even number of steps` -> `the ${scheme} kernel, cascaded, with the force, gravity and walls at four contact angles, 90° among them matches the CPU copy after an odd and an even number of steps`: a 90° cell now takes the wall pass's shortcut, which no test reached before (2026-12-17)
- `the server sends the page, its scripts and the shaders` -> `the server sends the page, its scripts, the shaders and the studio photograph`: now covers the photograph too (2026-12-17)
- `the glass column starts with a droplet on each of its walls and on the block, and the debug views look through the glass` -> `the droplets in the glass column cling to the glass under gravity, are drawn meeting it inside its window, and slide down at the largest gravity`: the block has no droplet now, and the column has gravity (2026-12-18)
- `the ${method} temperature update matches the CPU copy, carried by a moving flow` -> `the ${named} matches the CPU copy, carried by a moving flow`: the same two tests under the same names, and a third for the finite-difference update with latent heat (2026-12-19)
