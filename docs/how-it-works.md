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

## Folders

| Folder | Holds |
|---|---|
| `src/physics/` | Equation of state and other plain math (from step 2) |
| `src/reference/` | Slow CPU versions of the GPU kernels, for tests (from step 1) |
| `src/sim/` | WGSL kernels and the code that runs them (from step 1) |
| `src/render/` | The raymarching renderer (from step 4) |
| `src/commands/` | The actions a user can take, called by the page and the tests (from step 1) |
| `web/` | The page (from step 1) |
| `tests/` | Fast tests; `tests/validation/` holds the slow physics suites |
| `research/` | Notes on prior work, methods and benchmarks; the papers themselves stay local |
| `scripts/` | The test wrapper and the workflow's guards and checks |

## Layers

The page calls commands; commands drive the simulation and the renderer; the simulation and the
renderer share GPU buffers, which only the simulation writes. Physics math sits underneath all of
them. The rules, and the test that enforces them, are in `CLAUDE.md`, "Architecture (fixed)".
