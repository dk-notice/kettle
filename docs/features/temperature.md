# Temperature

## What it does

Carries the temperature with the flow and conducts heat through it, on the GPU, one time step at
a time. There are two kernels:

- **finite difference:** one number a cell, updated from its six neighbours. The simulation uses
  this one (Decisions). It conducts differently through liquid and vapor, and has walls: held at
  a temperature (a heater, a cold lid) or insulating.
- **D3Q7:** a second lattice, seven numbers a cell, collided and streamed like the fluid. Kept
  as the fallback, as step 1b left it: one diffusivity everywhere, no walls.

Both read the velocity from the flow field the forced collide-and-stream kernel writes
([collide-and-stream.md](collide-and-stream.md)), the finite-difference one the density too,
and both match a slow CPU copy to 10⁻⁵.

Neither has the latent-heat term that makes liquid boil and vapor condense (step 7b2). How the
fluid feels the temperature is on [heated-fluid.md](heated-fluid.md). Conduction is validated
against exact solutions: [the conduction report](../validation/conduction.md).

## How to use it

```js
import { createTemperature, HELD, INSULATING } from "../src/sim/temperature.js";

const heat = await createTemperature(device, dims, "finite-difference", {
  // Specific heat, and a conductivity lambda + lambdaPerRho * rho. Li et al. 2015's: cv 6 and
  // one conductivity, 0.028, for liquid and vapor.
  conduction: { cv: 6, lambda: 0.028 },
  flow: fluid.flow, // leave out to give it its own flow field, at rest with density 1
  solid, // per cell: 0 fluid, HELD or INSULATING; the same solid cells the flow was given
  reference: 0.91 * Tc, // a temperature in the middle of those expected (Decisions)
});
heat.upload(T); // T per cell; a HELD cell's is the temperature its wall is held at
// encode fluid and heat steps into the same compute pass, then submit
const t = await heat.read(); // T per cell
```

`kappa: 0.1` in place of `conduction` is one diffusivity everywhere, and the only form D3Q7
takes. `heat.fillRest()` starts from temperature 1 everywhere. For a fluid whose pressure
follows the temperature, `createHeatedFluid` makes the lattice and the temperature together
([heated-fluid.md](heated-fluid.md)).

## How it works

- **Finite difference:** explicit Euler with central differences,
  T' = T − u·∇T + ∇·(λ∇T)/(ρc_v), the temperature equation of Li et al. 2015 (Eq. 16) without its
  latent-heat term. Two temperature fields swap every step.
- **Conduction** is the heat crossing each of a cell's six faces. A face between two fluid cells
  conducts with the harmonic mean of their conductivities (Patankar 1980, §4.2-3), so the heat
  leaving one cell is the heat entering the next, and the flux stays continuous where the
  conductivity jumps between liquid and vapor.
- **Walls:** a solid cell keeps its temperature. A wall sits halfway between the last fluid cell
  and the solid one, where the flow's bounce-back puts it
  ([walls-and-gravity.md](walls-and-gravity.md)): a fluid cell next to a held wall differences
  against 2T_wall − T, next to an insulating one against its own temperature. The kernel reads
  a wall mask of its own, built from the `solid` map: which of the six neighbours are solid, and
  which of those insulate.
- **The reference:** the GPU holds each temperature less `reference`; `upload` and `read`
  convert. Every term of the update is a difference of temperatures, so the kernel never needs
  the reference itself.
- **D3Q7:** two-buffer pull streaming, relaxing towards wᵢT(1 + cᵢ·u/c_s²) with weights 1/4 at
  rest and 1/8 on each axis (c_s² = 1/4), so κ = c_s²(τ − 1/2) (Li et al. 2016 review, Eq. 66 and
  below). It also writes T per cell to a field of its own. Its per-direction code is generated
  like the fluid's (`src/sim/unrolled.js`).

## Files

- `src/sim/temperature.wgsl`, `src/sim/temperature.js`: the kernels and their host code
- `src/reference/temperature.js`: the CPU copies
- `src/physics/d3q7.js`: the D3Q7 velocity set, its equilibrium and relaxation rate
- Tests: `tests/temperature_test.js`, `tests/validation/conduction_test.js`

## Known limits

- No latent-heat term yet: −(T/ρc_v)(∂p/∂T)∇·u (Li et al. 2015, Eq. 16). Step 7b2 adds it;
  its kernel must add the reference back wherever it needs the temperature itself.
- **Explicit Euler cannot follow a fast flow where heat spreads slowly.** With central
  differences, long temperature waves grow instead of fading once u² > 2χ (χ = λ/ρc_v, the
  diffusivity). With the papers' heat the liquid's χ is 0.00072, so the limit is a flow of
  about 0.038 cells a step: in a uniform flow, small noise grew 27-fold in 20,000 steps at 0.05
  and without bound at 0.1, while the vapor (χ = 0.012) stayed stable at 0.1
  ([conduction report](../validation/conduction.md)). Below the limit a wave still fades too
  slowly, as if χ were χ − u²/2. Li et al. and Fei et al. use fourth-order Runge-Kutta; step 7c
  chooses.
- **Float32 still limits the slowest conduction.** A step's change smaller than half the last
  digit of the stored number is lost. With the reference midway between walls 0.1 Tc apart, a
  32-cell slab of liquid settles 0.13% from the exact line (9% without the reference). Wider
  slabs and smaller differences should do worse (expected from the rounding, not measured).
- Walls do not conduct: a solid cell is held at a temperature or insulates. Glass that carries
  heat would need a temperature update inside the solid.
- The update divides by the density it reads from the flow field. A fluid cell with density 0
  there loses the temperature to a division by zero: the lattice must have run a step before
  the temperature does (it writes the field as it steps), and the `solid` map given to the
  flow and to the temperature must mark the same cells. `createHeatedFluid` sees to both; made
  separately, nothing checks either. `createTemperature` does refuse a conductivity that is
  not above zero.
- Stability needs the six faces' conductivities over ρc_v to sum to less than 1 in every cell
  (worked out from the update, not measured): λ/(ρc_v) below 1/6 where the conductivity is
  even, less beside a held wall (the halfway wall counts twice) and in vapor beside liquid when
  the conductivity follows the density. The kernel does not check.
- The D3Q7 kernel is step 1b's cost stand-in.

## Decisions

- **Finite difference, not D3Q7** (recommended, step 1b, 2026-12-16; owner OK'd). In Chrome on the M4 Max it ran at
  20,000–31,000 MLUPS on 128³–256³ against D3Q7's 6,000–6,300, which made the full step
  (Esoteric Pull with the force, plus temperature) 20–25% faster. D3Q7 stays as the fallback until
  step 7c has settled the time stepping. Step 7a's conduction made the kernel 28% slower at 128³
  in Deno on the M4 Max (0.065 to 0.083 ms a step), which adds under 2% to a full step.
- **Conduction as heat across faces, with harmonic means** (step 7a; Gemini's review,
  2026-12-17, asked for the conservative form). Differencing λ∇T any other way lets heat appear
  or vanish where λ jumps 17-fold; this way a closed box keeps its heat to rounding, and a sharp
  liquid-vapor step settles on the exact profile.
- **Temperatures held less a reference** (step 7a; found by the conduction suite; the owner saw
  the numbers, 2026-12-18). Held as they are, a settled slab stopped 0.5% short in vapor and 9%
  in liquid; less a reference, 0.007% and 0.13%.
- **The temperature's own wall mask, not the flow's** (step 7a). Heat needs to know whether a
  wall is held or insulating, which the flow's mask has no bits for, and only for six
  neighbours. A marker value in the temperature itself (a negative number) was tried first and
  dropped: it cannot coexist with temperatures held less a reference.
- **Walls halfway, like the flow's** (step 7a), so the heater's surface is in one place for the
  fluid and for the heat.
