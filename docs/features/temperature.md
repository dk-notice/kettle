# Temperature

## What it does

Carries the temperature with the flow and conducts heat through it, on the GPU, one time step at a
time. There are two kernels:

- **finite difference:** one number a cell, updated from its neighbours. The simulation uses this
  one (Decisions). It conducts differently through liquid and vapor, has walls held at a temperature
  (a heater, a cold lid) or insulating, and has the latent-heat term: fluid that expands cools and
  fluid that is squeezed warms, so evaporating takes heat and condensing gives it back.
- **D3Q7:** a second lattice, seven numbers a cell, collided and streamed like the fluid. Kept for
  comparison, as step 1b left it: one diffusivity everywhere, no walls, no latent heat.

Both read the velocity from the flow field the forced collide-and-stream kernel writes
([collide-and-stream.md](collide-and-stream.md)), the finite-difference one the density too, and
both match a slow CPU copy to 10⁻⁵.

How the fluid feels the temperature is on [heated-fluid.md](heated-fluid.md). Conduction is
validated against exact solutions ([the conduction report](../validation/conduction.md)), and the
latent heat against thermodynamics ([the latent-heat report](../validation/latent-heat.md)):

- The latent heat the term gives from liquid to vapor is Clausius-Clapeyron's to 10⁻⁷, from 0.80 to
  0.95 Tc.
- In a sound wave, squeezed liquid and vapor warm within 0.4% of what the equation of state says.
- A sealed, insulated box of liquid and vapor whose vapor is warmed or cooled by 0.05 Tc ends within
  1.7% of the temperature the energy balance gives, and its evaporated or condensed mass within 2.7%
  of the balance's. Without the term 3.3 times as much liquid evaporates.

## How to use it

```js
import { createTemperature, HELD, INSULATING, OPEN } from "../src/sim/temperature.js";

const heat = await createTemperature(device, dims, "finite-difference", {
  // Specific heat, and a conductivity lambda + lambdaPerRho * rho. Li et al. 2015's: cv 6 and
  // a conductivity of 0.028 times the density.
  conduction: { cv: 6, lambdaPerRho: 0.028 },
  flow: fluid.flow, // leave out to give it its own flow field, at rest with density 1
  solid, // per cell: 0 fluid, HELD, INSULATING or OPEN (the open edge); the same solid cells the flow was given
  reference: 0.91 * Tc, // a temperature in the middle of those expected (Decisions)
  latentHeat: PAPERS_FLUID, // the flow's fluid; leave out for no latent heat
});
heat.upload(T); // T per cell; a HELD cell's is the temperature its wall is held at
// encode fluid and heat steps into the same compute pass, then submit
const t = await heat.read(); // T per cell
// The heat the HELD cells picked give the fluid, a step (rho and t per cell, read back):
heatFromWalls(dims, conduction, solid, rho, t, (n) => isHeater(n));
```

`conduction: { cv: 6, lambda: 0.028 }` is one conductivity for liquid and vapor alike.
`kappa: 0.1` in place of `conduction` is one diffusivity everywhere, and the only form D3Q7 takes.
`heat.setHeld(first, count, T)` gives a row of a held wall's cells a new temperature while it runs
(a heater turned up or down). `heat.fillRest()` starts from temperature 1 everywhere. For a fluid whose pressure follows the
temperature, `createHeatedFluid` makes the lattice and the temperature together
([heated-fluid.md](heated-fluid.md)).

## How it works

- **Finite difference:** one explicit step with central differences, T' = T − u·∇T + ∇·(λ∇T)/(ρc_v) −
  (T/ρc_v)(∂p/∂T)_ρ ∇·u, the temperature equation of Li et al. 2015 (Eq. 16). Two temperature fields
  swap every step.
- **What the flow carries** is second order in time: −u·∇T + ½(u·∇)²T (Lax & Wendroff 1960), both
  over the 18 neighbours and weights of the flow's lattice, where together they are weighted as its
  equilibrium is (`carried` in `src/sim/unrolled.js`). A cell with a solid neighbour among the 18
  takes −u·∇T alone, over the six along the axes.
- **Latent heat** is the last term, and is there when the update is given the fluid. A unit of fluid
  takes up the heat T(∂p/∂T)_ρ for each unit its volume grows by at a fixed temperature, and ∇·u is
  how fast it grows. For Peng-Robinson T(∂p/∂T)_ρ = ρRT/(1 − bρ) + aκs√(T/Tc) ρ²/(1 + 2bρ − b²ρ²),
  with s = 1 + κ(1 − √(T/Tc)): the full derivative of α(T), and finite down to T = 0, where the
  equation of state's own floor on the temperature is. Liquid that becomes vapor expands 17-fold and
  takes up the sum of that heat on the way: the latent heat. Nothing marks a cell as evaporating.
- **∇·u** is the sum over the 18 neighbours of the flow's lattice of w·c·u, with the weights of the
  pseudopotential force (Decisions). A solid neighbour's velocity is the mirror of the cell's own,
  so nothing crosses the wall halfway between them.
- **Conduction** is the heat crossing each of a cell's six faces. A face between two fluid cells
  conducts with the harmonic mean of their conductivities (Patankar 1980, §4.2-3), so the heat
  leaving one cell is the heat entering the next, and the flux stays continuous where the
  conductivity jumps between liquid and vapor.
- **The open edge:** a cell marked `OPEN` is fluid that keeps the temperature it was uploaded with.
  Its neighbours conduct to it and difference against it as against any fluid
  ([heated-fluid.md](heated-fluid.md)).
- **Walls:** a solid cell keeps its temperature. A wall sits halfway between the last fluid cell and
  the solid one, where the flow's bounce-back puts it
  ([walls-and-gravity.md](walls-and-gravity.md)): a fluid cell next to a held wall differences
  against 2T_wall − T, next to an insulating one against its own temperature. The kernel reads a
  wall mask of its own, built from the `solid` map: which of the 18 neighbours are solid, and which
  of the six that share a face insulate.
- **The reference:** the GPU holds each temperature less `reference`; `upload` and `read` convert.
  Every term of the update but the latent heat is a difference of temperatures; the latent heat
  needs the temperature itself and adds the reference back.
- **D3Q7:** two-buffer pull streaming, relaxing towards wᵢT(1 + cᵢ·u/c_s²) with weights 1/4 at rest
  and 1/8 on each axis (c_s² = 1/4), so κ = c_s²(τ − 1/2) (Li et al. 2016 review, Eq. 66 and below).
  It also writes T per cell to a field of its own. Its per-direction code is generated like the
  fluid's (`src/sim/unrolled.js`).

## Files

- `src/sim/temperature.wgsl`, `src/sim/temperature.js`: the kernels and their host code
- `src/reference/temperature.js`: the CPU copies
- `src/physics/d3q7.js`: the D3Q7 velocity set, its equilibrium and relaxation rate
- `src/physics/peng_robinson.js`: `heatOfExpansion`, T(∂p/∂T)_ρ
- `src/sim/unrolled.js`: `divergence`, the generated ∇·u, and `carried`, what the flow carries
- Tests: `tests/temperature_test.js`, `tests/collide_stream_test.js` (a heated fluid, and liquid at
  rest), `tests/equation_of_state_test.js` (Clausius-Clapeyron),
  `tests/validation/conduction_test.js`, `tests/validation/latent_heat_test.js`,
  `tests/validation/false_heat_test.js`, `tests/validation/evaporation_test.js`

## Known limits

- **Spurious currents make false heat at a curved surface.** Round a droplet at rest the model's
  leftover currents (10⁻³ at viscosity 0.1) cross the surface, outwards in some directions and
  inwards in others, and with latent heat fluid that crosses takes heat or gives it. Round a droplet
  of radius 22.5 at 0.86 Tc, with Li et al. 2015's conductivity (0.028 times the density), cells
  inside the surface along the box's diagonals settle 1.1% of Tc too cold and too warm within
  4,000 steps and stay so ([false-heat report](../validation/false-heat.md)). That is about a
  tenth of the superheats at which Li et al. 2015's kettle starts to boil (no boiling at 9.1% of Tc
  or less, boiling at 12.5%: `research/validation.md`). It hardly changes with the droplet's size
  (radius 14 to 31), with the viscosity (0.05 to 0.3) or with a vapor viscosity of its own; more
  conduction lowers it, less than in proportion (0.2 everywhere, seven times step 7b2's 0.028
  everywhere, leaves a third). The cooling and the warming do not cancel:
  the mean temperature of the droplet and its vapor rises by 4.5×10⁻⁸ Tc a step, which would be
  0.45% of Tc in 100,000 steps if it held (measured over 4,000). Most of the extra heat does not
  show there, as it goes into evaporating the droplet: with a conductivity of 0.2 everywhere and
  c_v 5, counted by hand, 6 to 8×10⁻⁶ a step for each cell of surface, so a droplet at rest slowly
  evaporates. Evaporating in vapor at 1.00 Tc it is several times larger: the latent-heat term
  then takes up 12 to 19% less heat than the evaporation needs, the largest part of why droplets
  evaporate faster than theory ([evaporation report](../validation/evaporation.md)), and half
  the viscosity changes that by nothing measurable. On a flat surface the currents
  are hundreds of times weaker and it does not show. Not measured: a bubble, a surface at a wall,
  other temperatures.
- **Next to a wall ∇·u is approximate.** A solid neighbour's velocity is taken as the mirror of the
  cell's own. For the neighbour straight across the wall that is exact; for the diagonal neighbours
  on the wall's side it leaves out how the flow changes along the wall, so that part of ∇·u gets
  5/12 of its weight where it should get 1/2: up to 17% too little latent heat for fluid stretching
  along a wall. The wall mask does not say which way a wall faces, which an exact mirror would need.
  The CPU copy does the same, and no check so far has latent heat at a wall. Whether
  it matters at the heater is not measured: it would show in how fast vapor grows there.
- **The latent heat's fluid must be the flow's.** `createTemperature` takes the fluid apart from the
  flow field it reads and cannot check the two belong together; `createHeatedFluid` passes the
  lattice's own.
- **The energy the update keeps is not exactly the equation of state's.** The update is the entropy
  balance with one specific heat c_v for liquid and vapor, as in the papers. With Peng-Robinson's
  α(T) the true heat capacity changes with density, so no exact energy is conserved; the sealed-box
  check works from the heat along each bit of fluid and is good to the size of the temperature
  change (0.2% of Tc there).
- **A sudden large jump in a liquid's temperature is a shock.** Liquid is stiff: 0.01 Tc at a fixed
  density doubles its pressure. A trial that jumped a whole box by that much did not balance its
  heat (24% short); warming the vapor alone does.
- **Beside a wall, fast flow would still be a problem.** Cells with a solid neighbour take plain
  explicit Euler, which fades waves too slowly, as if χ were χ − u²/2, and lets long ones grow once
  u² > 2χ: past 0.097 cells a step with Li et al. 2015's conductivity (χ = 0.0047), 0.038 in liquid
  with 0.028 everywhere. The flow beside a wall is slow, so this is not expected to matter, and is
  not measured. Elsewhere the update follows uniform flows up to 0.15, the fastest tried, within
  0.03% of a wave's size ([conduction report](../validation/conduction.md)).
- **Float32 still limits the slowest conduction.** A step's change smaller than half the last digit
  of the stored number is lost. With the reference midway between walls 0.1 Tc apart, a 32-cell slab
  of liquid settles 0.13% from the exact line (9% without the reference). Wider slabs and smaller
  differences should do worse (expected from the rounding, not measured).
- Walls do not conduct: a solid cell is held at a temperature or insulates. Glass that carries heat
  would need a temperature update inside the solid.
- The update divides by the density it reads from the flow field. A fluid cell with density 0 there
  loses the temperature to a division by zero: the lattice must have run a step before the
  temperature does (it writes the field as it steps), and the `solid` map given to the flow and to
  the temperature must mark the same cells. `createHeatedFluid` sees to both; made separately,
  nothing checks either. `createTemperature` does refuse a conductivity that is not above zero.
- **Latent heat stiffens the fluid.** A sound wave too fast for heat to leave feels the equation of
  state's stiffness plus T(∂p/∂T)²/(ρ²c_v): in the liquid at 0.86 Tc with c_v = 6 that adds 0.22 to
  the speed of sound squared. Not measured: how small c_v can be before the lattice cannot carry the
  wave.
- Stability needs the six faces' conductivities over ρc_v to sum to less than 1 in every cell
  (worked out from the update, not measured): λ/(ρc_v) below 1/6 where the conductivity is even,
  less beside a held wall (the halfway wall counts twice) and in vapor beside liquid when the
  conductivity follows the density. What the flow carries adds about u² to the sum, 0.01 at 0.1
  cells a step. The kernel does not check.
- The D3Q7 kernel is step 1b's cost stand-in.

## Decisions

- **Finite difference, not D3Q7** (recommended, step 1b, 2026-12-16; owner OK'd). In Chrome on the
  M4 Max it ran at 20,000–31,000 MLUPS on 128³–256³ against D3Q7's 6,000–6,300, which made the full
  step (Esoteric Pull with the force, plus temperature) 20–25% faster. D3Q7 stays for
  comparison; step 7c2 found no need to fall back on it. Step 7a's conduction made the kernel 28% slower at
  128³ in Deno on the M4 Max (0.065 to 0.083 ms a step), which adds under 2% to a full step.
- **Conduction as heat across faces, with harmonic means** (step 7a; Gemini's review, 2026-12-17,
  asked for the conservative form). Differencing λ∇T any other way lets heat appear or vanish where
  λ jumps 17-fold; this way a closed box keeps its heat to rounding, and a sharp liquid-vapor step
  settles on the exact profile.
- **Temperatures held less a reference** (step 7a; found by the conduction suite; the owner saw the
  numbers, 2026-12-18). Held as they are, a settled slab stopped 0.5% short in vapor and 9% in
  liquid; less a reference, 0.007% and 0.13%.
- **The temperature's own wall mask, not the flow's** (step 7a). Heat needs to know whether a wall
  is held or insulating, which the flow's mask has no bits for; the kind matters for the six
  neighbours along the axes, whether there is a wall for all 18. A
  marker value in the temperature itself (a negative number) was tried first and dropped: it cannot
  coexist with temperatures held less a reference.
- **Walls halfway, like the flow's** (step 7a), so the heater's surface is in one place for the
  fluid and for the heat.
- **∇·u over the force's 18 neighbours, not the six along the axes** (step 7b2). The latent heat and
  the pressure drive each other: squeezed fluid warms, and warmer fluid pushes back. With central
  differences along the axes, ∇·u and the pseudopotential force (an 18-neighbour sum) disagree about
  the sign of ripples that are short along two axes, so each feeds the other: liquid at rest at 0.86
  Tc with 0.1% noise in its density reached temperatures past 7 Tc within 200 steps, and a droplet
  was lost within 400. A wave along one axis never showed it. With the force's own neighbours and
  weights the same liquid stays within 10⁻³ Tc (`tests/collide_stream_test.js` holds it). It is the
  first derivative Fei et al. 2020 (Eq. 18) and Gabbana et al. 2025 (Eq. 20) use for the temperature
  equation. Tried first and dropped: giving the flow a temperature carried one step ahead, which did
  not help.
- **Lax-Wendroff in place of Runge-Kutta** (step 7c2; recommended, owner OK'd, 2026-12-19). Li et
  al. and Fei et al. step the temperature with fourth-order Runge-Kutta, several passes a step.
  Explicit Euler's trouble in a flow is one missing term, ½(u·∇)²T; with it a wave carried once
  across a 32-cell box keeps its size within 0.7% at flows up to 0.15 along an axis or a diagonal,
  where plain Euler was up to 32% off. It cost no measurable speed (96³, M4 Max).
- **u·∇T over the lattice's 18 neighbours** (step 7c2), as in the papers. By itself it hardly
  matters: the false heat round a droplet at rest was 1.11 to 1.15% of Tc against 1.13 to 1.14%
  over the six. It came with the second-order term, which needs the diagonals.
- **Latent heat behind a switch** (step 7b2; recommended, owner OK'd, 2026-12-19). Without the fluid
  the update has conduction and what the flow carries, no more, which the conduction suite and the pressure-and-temperature suite run, so
  their approved numbers stand for the pressure and the conduction alone.
- **Pass marks, proposed** (step 7b2): the term's latent heat within 0.1% of Clausius-Clapeyron's; a
  sound wave's warming within 5%; the sealed box's temperature change and evaporated mass within 5%
  of the energy balance (`research/validation.md` proposes 5% for an energy balance).
- **The false heat's pass mark, proposed** (step 7c1): with Li et al. 2015's conductivity (0.028
  times the density) and a viscosity of 0.1 for liquid and vapor alike, under a tenth of the smallest superheat at which they show
  their kettle boiling (0.0137 in their units, 12.5% of Tc: so under 1.25% of Tc). A tenth, as for
  the spurious currents' own mark against a bubble's rise (step 6b's, now dropped: `docs/ideas.md`, "Not taken").
- **Li et al. 2015's conductivity is 0.028 times the density** (step 7c1; their Sec. 3.1,
  λ = ρc_vχ with c_vχ = 0.028). Steps 7a and 7b2 read it as 0.028 for liquid and vapor alike, and
  compared the false heat, a share of Tc, with their superheats, which are in their lattice units
  (their Tc is 0.1094, a = 3/49; this fluid's is 0.0729, a = 2/49). Superheats are compared as
  shares of Tc.
- **Conduction's pass marks approved** (engineer, 2026-12-19): temperatures within 1% of the walls'
  difference; a closed box's heat within 10⁻⁵ of itself.
