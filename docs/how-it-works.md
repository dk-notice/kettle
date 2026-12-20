# How it works

For a reader who knows programming but not this project. Kept true by every step that changes
what it describes.

## Terms

- **Lattice units:** the simulation's own units: one cell is 1 long, one time step lasts 1. A
  physical size comes from choosing what one cell and one step stand for ([real-speed.md](features/real-speed.md)).
- **D3Q19, D3Q7:** 3D lattices with 19 and 7 directions. D3Q19 carries the fluid; D3Q7 is one of
  the two ways benchmarked for the temperature (the other, chosen, is a finite-difference field).
- **Distribution functions:** the 19 (or 7) numbers each cell holds, one per direction.
- **Collision, streaming:** the two halves of a time step: relax a cell's numbers towards
  equilibrium, then move each to the neighbour in its direction.
- **BGK, MRT, cascaded:** collision models. BGK relaxes all 19 numbers at one rate; MRT and
  cascaded relax different moments of them at different rates, which is more stable at low
  viscosity. The simulation uses cascaded; BGK stays for speed comparisons.
- **Moments, central moments:** sums over a cell's 19 numbers weighted by powers of the lattice
  velocities (density, momentum, stress and higher). Central moments use the velocities relative
  to the fluid's own velocity; the cascaded collision relaxes these.
- **Validation report:** the pages the physics validation suites write to `docs/validation/`, for
  an engineer to check the physics ([validation-report.md](features/validation-report.md)).
- **Pseudopotential:** the force between neighbouring cells that makes the fluid separate into
  liquid and vapor, built from the equation of state
  ([liquid-vapor-force.md](features/liquid-vapor-force.md)). It needs every cell's density first, so a step with it is two passes: a
  density pass, then collide-and-stream. With walls there is a third between them, the wall pass
  (`src/sim/wetting.wgsl`), which gives each solid cell next to fluid the ψ its contact angle asks
  for.
- **Particle bubble:** in Kettle Fun, a bubble too small for the grid, simulated as a point with
  a radius that the liquid's flow carries ([particle-bubbles.md](features/particle-bubbles.md)).
- **Guo forcing:** the standard way to add a force to the collision (Guo, Zheng & Shi 2002).
- **Flow field:** velocity and density per cell, vec4f(u, ρ), written by the collide-and-stream
  pass for the temperature update and the renderer to read.
- **Heated fluid:** the flow's lattice and the temperature made together and stepped in turn,
  the pressure of each cell following its own temperature
  ([heated-fluid.md](features/heated-fluid.md)).
- **Latent heat:** the heat liquid takes up to become vapor, and gives back on condensing.
  Here it comes from one term of the temperature update: fluid that expands cools
  ([temperature.md](features/temperature.md)). In Kettle Fun it is a set number: the degrees a cell of
  liquid cools to make a cell of vapor ([liquid-heat.md](features/liquid-heat.md)).
- **Finite difference:** updating a field from its neighbours' values by difference formulas (here
  the temperature), rather than as a lattice.
- **Equation of state (EOS):** pressure as a function of density and temperature; here
  Peng-Robinson ([equation-of-state.md](features/equation-of-state.md)).
- **Maxwell construction:** the liquid and vapor densities the equation of state predicts at a
  given temperature; the reference for the coexistence test.
- **T/Tc:** temperature as a fraction of the critical temperature.
- **Post-stream populations:** the 19 numbers a cell holds after streaming, before collision. The
  CPU copy keeps the lattice in this form, and both GPU kernels read back to it.
- **Esoteric Pull:** streaming in place in one copy of the lattice (Lehmann 2022), against two
  copies swapped every step ("two-buffer").
- **Bounce-back:** the wall rule: a population that streams into a solid cell comes back to the
  cell it left, reversed, so the fluid has no velocity at the wall ("halfway": the wall sits
  halfway between the two cells).
- **Wall mask:** one 32-bit number per cell saying which of its neighbours are solid, and whether it is itself
  (`src/sim/walls.js`).
- **Contact angle:** the angle at which a liquid-vapor surface meets a wall, measured through the
  liquid: below 90° the liquid wets the wall, above it shuns it
  ([contact-angle.md](features/contact-angle.md)).
- **Hysteresis window:** a range of contact angles, from the receding angle θR to the advancing
  angle θA, inside which a contact line stays put; it moves forward only past θA and back only
  past θR ([contact-angle.md](features/contact-angle.md)).
- **Buoyancy (gravity):** gravity applied as −(ρ − ρ̄)g, relative to the mean density ρ̄, as the
  boiling papers do; in the sealed glass column, relative to the vapor's density
  ([walls-and-gravity.md](features/walls-and-gravity.md)).
- **Phase field:** Kettle Fun's way of telling a liquid from a gas that does not mix with it: a
  number per cell, 1 in the liquid and 0 in the gas, carried by a lattice of its own, with a
  boundary a few cells wide ([phase-field.md](features/phase-field.md)). Kettle Lab has one
  fluid whose density says which it is.
- **MLUPS:** million lattice cell updates a second, the usual speed measure for lattice Boltzmann.
- **Real speed:** one second on screen for one second of physics ([real-speed.md](features/real-speed.md)).
- **Unrolled code:** WGSL written out direction by direction by `src/sim/unrolled.js` instead of a
  loop over the directions; about twice as fast.
- **Raymarching:** drawing by stepping along each pixel's line of sight through the density field
  and the walls until it crosses a surface ([renderer.md](features/renderer.md)).
- **Debug view:** a picture of one of the renderer's own quantities (the surface's direction, its
  distance, the light's path inside the liquid, where the light came from) in place of the glass
  look.
- **Studio:** the light arriving at the scene from every direction, taken from a photograph of
  a real sky at dusk ([renderer.md](features/renderer.md)).
- **Material map:** what each cell is made of, for the renderer: fluid, glass or metal. The
  simulation sees glass and metal alike, as solid cells.
- **Scene:** a simulation set up to be looked at: its lattice, its starting state, its material
  map and the density the renderer reads ([app.md](features/app.md)).
- **Command:** a function in `src/commands/` for one thing a user can do. The page and the tests
  both call it.

## Folders

| Folder | Holds |
|---|---|
| `src/physics/` | The D3Q19 and D3Q7 velocity sets, the cascaded collision's moments and terms, the pseudopotential and forcing term, lattice-unit conversion, the Peng-Robinson equation of state and the Maxwell construction |
| `src/reference/` | Slow CPU versions of the GPU kernels, for tests |
| `src/sim/` | WGSL kernels (Kettle Lab's flow and temperature, Kettle Fun's phase field, its liquid's heat and particle bubbles), the code that runs them, and buffer read-back |
| `src/render/` | The renderer (the field it samples, the raymarch, the glass look), the studio's light and photograph, and the orbit camera |
| `src/commands/` | The actions a user can take (open the GPU, start and step the droplet scene, the kettle and the pool, turn and draw the view, run the benchmark, build the real-speed table), called by the page and the tests |
| `web/` | The app page, the benchmark page, their local server (`serve.js`) and the headless benchmark runner; the pages and the runner call commands only |
| `tests/` | Fast tests; `tests/validation/` holds the slow physics suites, which write `docs/validation/` |
| `research/` | Notes on prior work, methods and benchmarks; the papers themselves stay local |
| `scripts/` | The test wrapper and the workflow's guards and checks |

## Layers

The page calls commands; commands drive the simulation and the renderer; the simulation and the
renderer share GPU buffers, which only the simulation writes. Physics math sits underneath all of
them. The rules, and the test that enforces them, are in `CLAUDE.md`, "Architecture (fixed)".
