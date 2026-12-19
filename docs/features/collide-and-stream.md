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

Either streams with one of two **collisions**:

- **cascaded:** relaxes the cell's central moments (moments taken in the frame moving with the
  fluid), each group at its own rate, with a force term written for it (Fei, Luo & Li 2018). The
  simulation uses this one: it stays stable at low viscosity, where BGK doesn't.
- **BGK:** relaxes all 19 numbers at one rate. Kept for speed comparisons.

Each can add the **pseudopotential force** (the attraction between neighbouring cells that
separates liquid from vapor: [liquid-vapor-force.md](liquid-vapor-force.md)) and an **external force field** (a force per cell, given by the
caller; the validation flows use it), **gravity** and **walls** (solid cells, with bounce-back:
[walls-and-gravity.md](walls-and-gravity.md)). With BGK it can store its numbers in **16 bits** instead
of 32, for speed measurements only (tested and benchmarked with BGK alone). Every variant matches a slow CPU copy: to 10⁻⁵ relative in 32 bits, to
3×10⁻³ in 16. The cascaded collision gives the set viscosity within 0.1% from ν = 0.1 down to
0.002 ([validation report](../validation/one-phase-flow.md)).

## How to use it

From code (the benchmark command, `src/commands/benchmark.js`, is the example):

```js
const lattice = await createCollideStream(device, { nx: 64, ny: 64, nz: 64 }, "esoteric-pull", {
  omega: omegaFor(0.01), // shear relaxation rate 1/tau, here for viscosity 0.01 (physics/cascaded.js)
  collision: "cascaded", // the default; "bgk" for comparisons
  rates: { bulk: 1, third: 1, fourth: 1 }, // the cascaded collision's other rates (these are the defaults)
  // The liquid-vapor force; leave out for none. Its imports, and the settings two-phase runs
  // are tested with, are on liquid-vapor-force.md.
  phase: { fluid: PAPERS_FLUID, temperature: T, sigma: SIGMA },
  external: forces, // optional: Float32Array, [fx, fy, fz, unused] per cell
  gravity: 3e-5, // optional: g along -z, as buoyancy (walls-and-gravity.md)
  solid, // optional: 1 per solid cell (walls-and-gravity.md)
  contactAngle: 45, // optional, with solid and phase: degrees, or one a cell (contact-angle.md)
  // optional: a viscosity for the vapor apart from the liquid's, which omega then is; in
  // between, the viscosity follows the density in a straight line
  vaporViscosity: { nu: 0.5 / 3, rhoVapor: 0.38, rhoLiquid: 6.5 },
  // optional: an open edge, fluid cells (1 a cell) held at a density, for fluid to leave or come
  // in through
  openEdge: { cells: edge, rho: 0.29 },
});
lattice.setExternalScale(0.5); // scales the external force for the steps submitted after it
lattice.fillRest(); // or lattice.upload(populations)
const encoder = device.createCommandEncoder();
const pass = encoder.beginComputePass();
lattice.encode(pass, 500); // 500 steps
pass.end();
device.queue.submit([encoder.finish()]);
const f = await lattice.read(); // post-stream populations, f[i * lattice.cells + n]
// lattice.flow: GPU buffer of vec4f(u, rho) per cell, written by each step with a force
```

## How it works

- **Layout:** populations are stored direction by direction (index `i * cells + n`, with
  `n = x + nx * (y + ny * z)`), so neighbouring GPU threads read neighbouring addresses.
- **The open edge:** a cell marked for it (bit 30 of the wall mask) has its populations scaled to
  the edge's density in the density pass and again in the collision (`edge_factor` in
  `src/sim/collide_stream.wgsl`), so the force and the collision see the same density.
- **Two-buffer pull:** each cell gathers from its neighbours what they sent it, collides, and writes
  the result to its own place in the other buffer.
- **Esoteric Pull:** the 18 moving directions come in opposite pairs (direction `i + 1` reverses odd
  direction `i`). On even steps a cell reads a pair "swapped" from its own slots and its
  neighbour's. On odd steps it reads them unswapped. It writes back to the same slots it read, so
  no two cells touch the same memory in a step. The pattern follows FluidX3D's `load_f` and
  `store_f`. Even and odd steps are separate pipelines, chosen by a WGSL `override` constant, so
  the kernel has no branch on the step's parity.
- **The cascaded collision** (Fei, Luo & Li 2018, Appendix A): the 19 central moments are
  k̃200, k̃110, k̃120, k̃220 and their like (exponents up to 2 on each axis). They relax towards
  the moments of the continuous Maxwell-Boltzmann distribution: ρc_s² on the diagonal second
  moments, ρc_s⁴ on the fourth, zero elsewhere (Eq. A5). The diagonal second moments relax as a
  trace (rate s_b, the bulk viscosity) and its differences (rate s_ν, the shear viscosity
  ν = (1/s_ν − 1/2)/3); the six third moments at s_3, the three fourth at s_4. The force enters
  as central moments of its own (Eq. A6), F on the first moments and F·c_s² on the third, with
  the factor (1 − s/2), which makes it consistent with Guo's scheme. The kernel computes raw
  moments (sums of the 19 numbers), shifts them to central moments with the velocity
  (binomial expansion, Eq. 15), collides, shifts back, and rebuilds the 19 numbers with the
  inverse moment matrix, all written out by `relaxCascaded` in `src/sim/unrolled.js`.
- **The force pass:** the force on a cell, F = −G ψ(x) Σ wᵢ ψ(x + cᵢ) cᵢ (Li et al. 2016 review,
  Eq. 75), needs the neighbours' density after streaming, which no single pass has. So a forced step
  is two dispatches (three with walls: a wall pass between them,
  [walls-and-gravity.md](walls-and-gravity.md)): a density pass gathers each cell's populations and writes ψ(ρ) (with walls, also ρ itself, for the wall pass); then the
  collide-and-stream pass reads the neighbours' ψ and adds the force to the collision (BGK: Guo's
  term, Eq. 25), with the velocity u = (j + F/2)/ρ (Eq. 26). What ψ is, and the consistency term
  the cascaded collision adds, are on [liquid-vapor-force.md](liquid-vapor-force.md). The
  external force, if any, is added to the same F. With any force on (the pseudopotential force, the external field or gravity), the pass also writes vec4f(u, ρ) per cell to the flow
  field, for the temperature update to read ([temperature.md](temperature.md)).
- **Generated per-direction code:** the gather, store, moments, relaxation and force sum are WGSL
  functions written out direction by direction from the velocity set (`src/sim/unrolled.js`).
  The kernels' entry points, in `collide_stream.wgsl`, call them; `cell.wgsl` holds the cell and
  neighbour helpers both shaders share.
- **One view for checking:** `upload` and `read` convert between each kernel's layout and plain
  post-stream populations (what a cell sees after streaming and before collision). That is the form
  the CPU copy (`src/reference/collide_stream.js`) uses, so tests can compare all three. For the
  cascaded collision the CPU copy takes another route on purpose: central moments straight from
  their definition, and the 19 numbers rebuilt by solving the 19 × 19 system. A slip in the
  GPU's shift or inverse matrix then shows as a mismatch.
- **Shared velocity set:** the 19 directions and weights are defined once, in
  `src/physics/d3q19.js`, and the generated WGSL is written from them.
- **Many steps per submission:** one dispatch per step (two with the force, three with the force and walls), all in one compute
  pass. Each step can then read what the step before it wrote, without a round trip to the CPU.

## Files

- `src/physics/d3q19.js`: the velocity set and the BGK equilibrium
- `src/physics/cascaded.js`: the cascaded collision's moments, rates, equilibria and force terms
- `src/physics/pseudopotential.js`: ψ, the consistency term and Guo's forcing term
- `src/sim/collide_stream.wgsl`, `src/sim/collide_stream.js`: the kernels and their host code
- `src/sim/unrolled.js`: the generated per-direction WGSL; `src/sim/cell.wgsl`: cell helpers
- `src/sim/walls.js`: the wall masks ([walls-and-gravity.md](walls-and-gravity.md));
  `src/sim/wetting.wgsl`: the wall pass's contact angle ([contact-angle.md](contact-angle.md))
- `src/sim/uniform_layout.js`: where each member of a kernel's `Params` sits, from one list
  of members ([heated-fluid.md](heated-fluid.md), "Decisions")
- `src/sim/readback.js`: copying GPU buffers back to the CPU; `src/sim/own_file.js`: loading the
  shaders (and the renderer's studio photograph), failing with the file's name if it is missing
- `src/reference/collide_stream.js`: the CPU copy
- Tests: `tests/collide_stream_test.js`; `tests/validation/one_phase_flow_test.js` (the physics)

## Known limits

- The cascaded collision's accuracy is checked only on smooth one-phase flows (Taylor-Green,
  Kolmogorov). How low the viscosity can go with a liquid-vapor interface moving through the
  grid is step 6's measurement.
- A vapor viscosity of its own is checked against the CPU copy and on a droplet at rest only:
  not against a flow whose answer depends on it (two layers sheared past each other, say).
- No 16-bit cascaded variant: 16-bit storage is a speed measurement, and the speed is the same.
- The force reads one temperature for the whole grid, or with `temperatureField` each cell's
  own from a temperature field ([heated-fluid.md](heated-fluid.md)).
- The grid wraps round at every edge (periodic) except where solid cells close it.
- 16-bit storage rounds every stored value to about 5×10⁻⁴: it can't hold mass to what the physics
  needs, so it is a speed measurement, not an option for the simulation.

## Decisions

- **Esoteric Pull is the scheme** (recommended, step 1b, 2026-12-16; owner OK'd). In Chrome on the M4 Max, with the force,
  it ran at 1,960–2,030 MLUPS on 128³–256³ against two-buffer's 1,790–1,910, and it uses half the
  memory. (In 1a, before the code was unrolled, it was the slower.) Two-buffer stays as the
  check on it.
- **Per-direction code is generated, not looped** (step 1b). Written out, Esoteric Pull ran at
  3,250 MLUPS on 128³ against 1,400 with loops over the velocity set in arrays (Deno, M4 Max): the
  shader compilers didn't unroll the loops themselves. A new kernel over the directions (the
  cascaded collision in step 2, say) should be generated the same way.
- **The force pass is exact, two dispatches a step** (step 1b). Using last step's ψ would save
  the density pass but changes the physics; it was not measured as an option.
- **Cascaded collision, the simplified central-moment set of Fei 2018** (step 2a; the model chosen
  before step 0, recommended, owner OK'd, 2026-12-16). Its moments are single central moments
  (k̃120, not k̃120 + k̃102), so the shift and its inverse stay short. In Chrome on the M4 Max it
  runs at BGK's speed: Esoteric Pull with the force, 2,018 against 1,976 MLUPS at 128³ and 1,963
  against 1,967 at 256³. The cost is memory traffic, not arithmetic, as step 1a assumed.
- **Rates other than the shear rate are 1** (step 2a), as in Fei 2018's tests. They are options,
  for step 5's walls (where s_3 sets the slip) and for stability tuning in step 6.
- **The external force field is for validation** (step 2a): Taylor-Green and Kolmogorov flow need
  a force that varies in space and time. Its read is compiled out when it isn't used, so the
  simulation pays nothing for it. Gravity depends on the density and is computed in the kernel
  instead (step 5a).
- **A vapor viscosity behind a switch** (step 7c1; recommended, owner OK'd, 2026-12-19). Li et
  al. 2015 give their liquid a viscosity of 0.1 and their vapor 0.5/3; they do not say what lies
  between, and a straight line in the density is used here (the usual choice, not theirs for
  certain). Each cell's shear rate then comes from its density, in either collision. It was
  built to see whether it weakens the false heat round a droplet: it does not
  ([false-heat report](../validation/false-heat.md)). It stays for comparing with the papers'
  boiling. Without the option the kernel is compiled as before.
- **Velocity set in one place.** It lives in the physics layer, which both the GPU code and the
  CPU copy may import. That way they can't disagree. (Step 1a.)
