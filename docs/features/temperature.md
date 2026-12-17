# Temperature

## What it does

Carries the temperature with the flow and lets it spread (diffuse), on the GPU, one time step at a
time. There are two kernels for the same job:

- **finite difference:** one number a cell, updated from its six neighbours. The simulation uses
  this one (Decisions).
- **D3Q7:** a second lattice, seven numbers a cell, collided and streamed like the fluid.

Both read the velocity from the flow field the forced collide-and-stream kernel writes
([collide-and-stream.md](collide-and-stream.md)), and both match a slow CPU copy to 10⁻⁵.

So far both are **cost stand-ins**: they leave out the latent-heat term that makes liquid boil and
vapor condense (step 7).

## How to use it

```js
const fluid = await createCollideStream(device, dims, "esoteric-pull", {
  omega: 1.0,
  phase: { fluid: PAPERS_FLUID, temperature: T, sigma: SIGMA }, // liquid-vapor-force.md
});
const heat = await createTemperature(device, dims, "finite-difference", {
  kappa: 0.1, // thermal diffusivity, lattice units
  flow: fluid.flow, // leave out to give it its own flow field, at rest
});
heat.fillRest(); // temperature 1 everywhere; or heat.upload(state)
// encode fluid and heat steps into the same compute pass, then submit
const t = await heat.read(); // finite difference: T per cell; D3Q7: post-stream populations
```

## How it works

- **Finite difference:** explicit Euler with central differences,
  T' = T − u·∇T + κ∇²T, the temperature equation of Li et al. 2015 (Eq. 16) without its latent-heat
  term. Two temperature fields swap every step.
- **D3Q7:** two-buffer pull streaming, relaxing towards wᵢT(1 + cᵢ·u/c_s²) with weights 1/4 at
  rest and 1/8 on each axis (c_s² = 1/4), so κ = c_s²(τ − 1/2) (Li et al. 2016 review, Eq. 66 and
  below). It also writes T per cell to a field of its own, which the equation of state will read.
- Its per-direction code is generated like the fluid's (`src/sim/unrolled.js`).

## Files

- `src/physics/d3q7.js`: the D3Q7 velocity set, its equilibrium and relaxation rate
- `src/sim/temperature.wgsl`, `src/sim/temperature.js`: the kernels and their host code
- `src/reference/temperature.js`: the CPU copies
- Tests: `tests/temperature_test.js`

## Known limits

- No latent-heat term yet: −(T/ρc_v)(∂p/∂T)∇·u (Li et al. 2015, Eq. 16). It needs the neighbours'
  velocities, the same extra memory traffic whichever way the temperature is updated, so the
  comparison between them holds. Step 7 adds it.
- Constant diffusivity: the real equation's (1/ρc_v)∇·(λ∇T) differs between liquid and vapor.
- Explicit Euler with central differences for the advection is the simplest scheme; Li et al. and
  Fei et al. use fourth-order Runge-Kutta. Whether Euler is stable and accurate enough is for
  step 7's tests; Runge-Kutta, four passes a step, would cost about as much as D3Q7.
- Periodic edges only, no walls or heated surfaces yet.

## Decisions

- **Finite difference, not D3Q7** (recommended, step 1b, 2026-12-16; owner OK'd). In Chrome on the M4 Max it ran at
  20,000–31,000 MLUPS on 128³–256³ against D3Q7's 6,000–6,300, which made the full step
  (Esoteric Pull with the force, plus temperature) 20–25% faster. D3Q7 stays as the fallback until
  step 7 has validated the finite-difference update.
