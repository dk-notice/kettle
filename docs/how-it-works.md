# How it works

For a reader who knows programming but not this project. Kept true by every step that changes
what it describes.

## Terms

- **Lattice units:** the simulation's own units: one cell is 1 long, one time step lasts 1. A
  physical size comes from choosing what one cell and one step stand for (`docs/plan.md`, step 1).
- **D3Q19, D3Q7:** 3D lattices with 19 and 7 directions. D3Q19 carries the fluid, D3Q7 the
  temperature.
- **Distribution functions:** the 19 (or 7) numbers each cell holds, one per direction.
- **Collision, streaming:** the two halves of a time step: relax a cell's numbers towards
  equilibrium, then move each to the neighbour in its direction.
- **MRT, cascaded:** collision models that relax different moments of the distribution at
  different rates; more stable than the simplest (BGK) at low viscosity.
- **Pseudopotential:** the force between neighbouring cells that makes the fluid separate into
  liquid and vapor.
- **Equation of state (EOS):** pressure as a function of density and temperature; here
  Peng-Robinson.
- **Maxwell construction:** the liquid and vapor densities the equation of state predicts at a
  given temperature; the reference for the coexistence test.
- **T/Tc:** temperature as a fraction of the critical temperature.
- **Post-stream populations:** the 19 numbers a cell holds after streaming, before collision. The
  CPU copy keeps the lattice in this form, and both GPU kernels read back to it.
- **Esoteric Pull:** streaming in place in one copy of the lattice (Lehmann 2022), against two
  copies swapped every step ("two-buffer").
- **MLUPS:** million lattice cell updates a second, the usual speed measure for lattice Boltzmann.
- **Command:** a function in `src/commands/` for one thing a user can do. The page and the tests
  both call it.

## Folders

| Folder | Holds |
|---|---|
| `src/physics/` | The D3Q19 velocity set; the equation of state and other plain math from step 2 |
| `src/reference/` | Slow CPU versions of the GPU kernels, for tests |
| `src/sim/` | WGSL kernels, the code that runs them, and buffer read-back |
| `src/render/` | The raymarching renderer (from step 4) |
| `src/commands/` | The actions a user can take (open the GPU, run the benchmark), called by the page and the tests |
| `web/` | The page, its local server (`serve.js`) and the headless benchmark runner; the page and the runner call commands only |
| `tests/` | Fast tests; `tests/validation/` holds the slow physics suites |
| `research/` | Notes on prior work, methods and benchmarks; the papers themselves stay local |
| `scripts/` | The test wrapper and the workflow's guards and checks |

## Layers

The page calls commands; commands drive the simulation and the renderer; the simulation and the
renderer share GPU buffers, which only the simulation writes. Physics math sits underneath all of
them. The rules, and the test that enforces them, are in `CLAUDE.md`, "Architecture (fixed)".
