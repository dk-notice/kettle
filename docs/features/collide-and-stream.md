# Collide and stream

## What it does

Advances the fluid one time step on the GPU. Each cell of a D3Q19 lattice holds 19 numbers, one per
lattice direction. A step relaxes each cell's numbers towards equilibrium (collision), then moves each
number to the neighbouring cell in its direction (streaming). There are two kernels that do the same
step with different memory layouts:

- **two-buffer:** reads one copy of the lattice and writes a second, then the two swap. Uses twice
  the memory.
- **esoteric-pull:** streams in place in a single copy (Lehmann 2022), so it uses half the memory.

Both give the same numbers as each other and as a slow CPU copy, to within float32 rounding.

## How to use it

From code (the benchmark command, `src/commands/benchmark.js`, is the example):

```js
const lattice = await createCollideStream(device, { nx: 64, ny: 64, nz: 64 }, "esoteric-pull", 1.0);
lattice.fillRest(); // or lattice.upload(populations)
const encoder = device.createCommandEncoder();
const pass = encoder.beginComputePass();
lattice.encode(pass, 500); // 500 steps, one dispatch each
pass.end();
device.queue.submit([encoder.finish()]);
const f = await lattice.read(); // post-stream populations, f[i * cells + n]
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
  `store_f`.
- **One view for checking:** `upload` and `read` convert between each kernel's layout and plain
  post-stream populations (what a cell sees after streaming and before collision). That is the form
  the CPU copy (`src/reference/collide_stream.js`) uses, so tests can compare all three.
- **Shared velocity set:** the 19 directions and weights are defined once, in
  `src/physics/d3q19.js`. `collide_stream.js` writes them into the front of the WGSL source.
- **Many steps per submission:** one dispatch per step, all in one compute pass. Each step can then
  read what the step before it wrote, without a round trip to the CPU.

## Files

- `src/physics/d3q19.js`: the velocity set and the BGK equilibrium
- `src/sim/collide_stream.wgsl`, `src/sim/collide_stream.js`: the kernels and their host code
- `src/sim/readback.js`: copying GPU buffers back to the CPU
- `src/reference/collide_stream.js`: the CPU copy
- Tests: `tests/collide_stream_test.js`

## Known limits

- The collision is BGK, which is unstable at the low viscosities real speed needs. Step 2
  replaces it with the cascaded collision.
- The grid wraps round at every edge (periodic). There are no walls yet (step 5).
- The kernels use loops over the 19 directions and leave unrolling to the shader compiler. Chrome
  runs them about twice as fast as Deno's WebGPU (benchmark page).

## Decisions

- **Both schemes are kept until step 1b's table picks one.** Esoteric Pull halves the memory but in
  step 1a's measurements it was the slower of the two in Chrome on the M4 Max (about 2,300 against
  2,900–3,000 MLUPS on 128³–256³). (Step 1a, recommended, owner OK'd, 2026-12-16.)
- **BGK for the benchmark.** At these grid sizes the cost is memory traffic, not arithmetic, so
  BGK's speed should carry over. Step 2 re-times the cascaded kernel to confirm.
  (Step 1a, recommended, owner OK'd, 2026-12-16.)
- **Velocity set in one place.** It lives in the physics layer, which both the GPU code and the
  CPU copy may import. That way they can't disagree. (Step 1a.)
