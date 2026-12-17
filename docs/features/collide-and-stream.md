# Collide and stream

## What it does

Advances the fluid one time step on the GPU. Each cell of a D3Q19 lattice holds 19 numbers, one per
lattice direction. A step relaxes each cell's numbers towards equilibrium (collision), then moves each
number to the neighbouring cell in its direction (streaming). There are two kernels that do the same
step with different memory layouts:

- **two-buffer:** reads one copy of the lattice and writes a second, then the two swap. Uses twice
  the memory.
- **esoteric-pull:** streams in place in a single copy (Lehmann 2022), so it uses half the memory.
  The simulation uses this one (Decisions).

Each can add the **pseudopotential force** (the attraction between neighbouring cells that will
separate liquid from vapor) and can store its numbers in **16 bits** instead of 32, for speed
measurements only. Every variant matches a slow CPU copy: to 10⁻⁵ relative in 32 bits, to 3×10⁻³
in 16.

## How to use it

From code (the benchmark command, `src/commands/benchmark.js`, is the example):

```js
const lattice = await createCollideStream(device, { nx: 64, ny: 64, nz: 64 }, "esoteric-pull", {
  omega: 1.0, // BGK relaxation rate, 1/tau
  g: -1.0, // interaction strength G; leave out for no force
});
lattice.fillRest(); // or lattice.upload(populations)
const encoder = device.createCommandEncoder();
const pass = encoder.beginComputePass();
lattice.encode(pass, 500); // 500 steps
pass.end();
device.queue.submit([encoder.finish()]);
const f = await lattice.read(); // post-stream populations, f[i * lattice.cells + n]
// lattice.flow: GPU buffer of vec4f(u, rho) per cell, written by each forced step
```

## How it works

- **Layout:** populations are stored direction by direction (index `i * cells + n`, with
  `n = x + nx * (y + ny * z)`), so neighbouring GPU threads read neighbouring addresses.
- **Two-buffer pull:** each cell gathers from its neighbours what they sent it, collides, and writes
  the result to its own place in the other buffer.
- **Esoteric Pull:** the 18 moving directions come in opposite pairs (direction `i + 1` reverses odd
  direction `i`). On even steps a cell reads a pair "swapped" from its own slots and its
  neighbour's. On odd steps it reads them unswapped. It writes back to the same slots it read, so
  no two cells touch the same memory in a step. The pattern follows FluidX3D's `load_f` and
  `store_f`. Even and odd steps are separate pipelines, chosen by a WGSL `override` constant, so
  the kernel has no branch on the step's parity.
- **The force pass:** the force on a cell, F = −G ψ(x) Σ wᵢ ψ(x + cᵢ) cᵢ (Li et al. 2016 review,
  Eq. 75), needs the neighbours' density after streaming, which no single pass has. So a forced step
  is two dispatches: a density pass gathers each cell's populations and writes ψ(ρ); then the
  collide-and-stream pass reads the neighbours' ψ and adds Guo's forcing term to the collision
  (Eq. 25), with the velocity u = (j + F/2)/ρ (Eq. 26). It also writes vec4f(u, ρ) per cell to the
  flow field, for the temperature update to read ([temperature.md](temperature.md)).
- **Generated per-direction code:** the gather, store, moments, relaxation and force sum are WGSL
  functions written out direction by direction from the velocity set (`src/sim/unrolled.js`).
  The kernels' entry points, in `collide_stream.wgsl`, call them; `cell.wgsl` holds the cell and
  neighbour helpers both shaders share.
- **One view for checking:** `upload` and `read` convert between each kernel's layout and plain
  post-stream populations (what a cell sees after streaming and before collision). That is the form
  the CPU copy (`src/reference/collide_stream.js`) uses, so tests can compare all three.
- **Shared velocity set:** the 19 directions and weights are defined once, in
  `src/physics/d3q19.js`, and the generated WGSL is written from them.
- **Many steps per submission:** one dispatch per step (two with the force), all in one compute
  pass. Each step can then read what the step before it wrote, without a round trip to the CPU.

## Files

- `src/physics/d3q19.js`: the velocity set and the BGK equilibrium
- `src/physics/pseudopotential.js`: the stand-in ψ and Guo's forcing term
- `src/sim/collide_stream.wgsl`, `src/sim/collide_stream.js`: the kernels and their host code
- `src/sim/unrolled.js`: the generated per-direction WGSL; `src/sim/cell.wgsl`: cell helpers
- `src/sim/readback.js`: copying GPU buffers back to the CPU
- `src/reference/collide_stream.js`: the CPU copy
- Tests: `tests/collide_stream_test.js`

## Known limits

- The collision is BGK, which is unstable at the low viscosities real speed needs. Step 2
  replaces it with the cascaded collision.
- **ψ is a cost stand-in:** the original Shan-Chen form, 1 − exp(−ρ). Step 3 brings the one that
  gives the Peng-Robinson equation of state, which also reads the temperature (one more value per
  cell in the density pass).
- The grid wraps round at every edge (periodic). There are no walls yet (step 5).
- 16-bit storage rounds every stored value to about 5×10⁻⁴: it can't hold mass to what the physics
  needs, so it is a speed measurement, not an option for the simulation.

## Decisions

- **Esoteric Pull is the scheme** (recommended, step 1b, 2026-12-16; not yet confirmed by the owner). In Chrome on the M4 Max, with the force,
  it ran at 1,960–2,030 MLUPS on 128³–256³ against two-buffer's 1,790–1,910, and it uses half the
  memory. (In 1a, before the code was unrolled, it was the slower.) Two-buffer stays as the
  check on it.
- **Per-direction code is generated, not looped** (step 1b). Written out, Esoteric Pull ran at
  3,250 MLUPS on 128³ against 1,400 with loops over the velocity set in arrays (Deno, M4 Max): the
  shader compilers didn't unroll the loops themselves. A new kernel over the directions (the
  cascaded collision in step 2, say) should be generated the same way.
- **The force pass is exact, two dispatches a step** (step 1b). Using last step's ψ would save
  the density pass but changes the physics; it was not measured as an option.
- **BGK for the benchmark.** At these grid sizes the cost is memory traffic, not arithmetic, so
  BGK's speed should carry over. Step 2 re-times the cascaded kernel to confirm.
  (Step 1a, recommended, owner OK'd, 2026-12-16.)
- **Velocity set in one place.** It lives in the physics layer, which both the GPU code and the
  CPU copy may import. That way they can't disagree. (Step 1a.)
