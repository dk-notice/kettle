# Liquid-vapor force

## What it does

Makes the fluid separate into liquid and vapor on its own. Every cell attracts its neighbours
with a force built from the Peng-Robinson equation of state
([equation-of-state.md](equation-of-state.md)), so the lattice fluid has that equation's
pressure: below the critical temperature a uniform fluid splits into a dense phase and a thin
one, with an interface a few cells wide and surface tension. A correction term tuned by one
number, σ, brings the two densities to the ones thermodynamics requires (the Maxwell
construction).

On a flat slab of liquid in its vapor, at 0.86 Tc with σ = 0.111:

| | Simulated | Maxwell | Difference |
|---|---|---|---|
| Liquid density | 6.4990 | 6.4992 | −0.003% |
| Vapor density | 0.37889 | 0.37960 | −0.19% |

From 0.65 to 0.95 Tc the liquid stays within 0.02% and the vapor within 2.7%
([flat-slab report page](../validation/flat-slab.md)).

Around a droplet at rest at 0.86 Tc
([static-droplet report page](../validation/static-droplet.md)):

- **Surface tension 0.068** in the limit of a flat surface. The pressure jump follows the
  Laplace law, Δp = 2γ/(R + δ), with the surface the tension acts on δ = 2.0 cells outside the
  mid-density radius. A line through the origin gives 0.063; Fei et al. 2020 publish 0.066.
- **Spurious currents** (flow round a droplet that should be still) up to 1.6×10⁻³ at viscosity
  0.1; Fei et al. 2020 report 1.8×10⁻³.
- **Round** within 0.11 cells, for settled radii from 17 to 47.

Around a bubble at rest at 0.86 Tc ([still-bubble report page](../validation/still-bubble.md)):

- **Sealed in liquid, a bubble holds only with about 2% of the box or more** (about 1% at 32
  cells). In a cube 3
  diameters across, bubbles started 20, 24 and 32 cells across stay within 10% of their size
  (their volume then moves by 1.3% or less over 20,000 steps); 6 diameters across, every bubble
  from 12 to 32 cells grows by 40% or more in diameter.
- **Under a free surface no bubble lasts:** gone in 75 steps at 12 cells across, 150 at 20, 950
  at 64, at viscosity 0.1; the same at 0.05 and 0.02 for the sizes tried there (12, 20 and 32
  cells).

## How to use it

The force is the `phase` option of the collide-and-stream kernels
([collide-and-stream.md](collide-and-stream.md)):

```js
import { criticalPoint, PAPERS_FLUID } from "../src/physics/peng_robinson.js";
import { SIGMA } from "../src/physics/pseudopotential.js";

const lattice = await createCollideStream(device, dims, "esoteric-pull", {
  omega: omegaFor(0.1),
  rates: { bulk: 0.8, third: 1.2, fourth: 1.2 }, // Fei et al. 2020's
  phase: {
    fluid: PAPERS_FLUID,
    temperature: 0.86 * criticalPoint(PAPERS_FLUID).Tc, // one value for the whole grid;
    // a temperature per cell: heated-fluid.md
    sigma: SIGMA,
  },
});
```

Leave `phase` out for a fluid with no force. Leave `sigma` out and it is 0: the fluid still
separates, but its vapor settles far from the Maxwell construction's density (9% thin already
at σ = 0.095). Start a two-phase run from densities near the
Maxwell construction's, joined by a tanh profile about 5 cells wide (as the flat-slab suite
does): a sharp step can be unstable.

## How it works

- **The force** on a cell is F = −G ψ(x) Σ wᵢ ψ(x + cᵢ) cᵢ over its 18 neighbours, with weights
  1/6 along the axes and 1/12 along the diagonals (Shan & Chen 1993). Over many cells it acts
  like a pressure (G/2)ψ² added to the lattice's own ρ/3.
- **ψ from the equation of state:** choosing ψ = √(2(p_EOS − ρ/3)/G) makes the total pressure
  p_EOS, here Peng-Robinson's (Yuan & Schaefer 2006; Fei et al. 2020, Eq. 13). G = −1; its size
  cancels out, and its sign keeps the square root real.
- **The consistency term:** with this ψ alone, the densities the interface settles at are not
  the Maxwell construction's. Li, Luo & Li 2013 add a term to the forcing that shifts them. In
  the cascaded collision it is η = 2σ|F|²/(ψ²(1/s_b − 1/2)), added to the force's three diagonal
  second moments (Fei et al. 2020, Eq. 14–15). σ is tuned until the densities match.
- **Two passes a step:** a density pass writes ψ for every cell, then the collide-and-stream pass
  reads the neighbours' ψ. With walls, a pass between them gives solid cells a ψ mirrored from
  the fluid beside them ([walls-and-gravity.md](walls-and-gravity.md)). The kernel gets the equation of state as three numbers for the grid's
  temperature (R·T, a·α(T), b), worked out once on the CPU; with a temperature field it works
  the first two out in each cell ([heated-fluid.md](heated-fluid.md)).
- **The CPU copy** computes ψ through the equation-of-state code and η from the paper's formula;
  the GPU uses the three numbers and |F|²/ψ² = G²|Σ wᵢψcᵢ|², which needs no division by ψ. The
  kernel tests compare the two.

## Files

- `src/physics/pseudopotential.js`: ψ, η, σ and the force's weights
- `src/physics/cascaded.js`: where η enters the collision
- `src/sim/collide_stream.wgsl`, `src/sim/unrolled.js`: the GPU kernel
- `src/reference/collide_stream.js`: the CPU copy
- Tests: `tests/collide_stream_test.js` (GPU against CPU, conservation);
  `tests/validation/flat_slab_test.js` (the densities against Maxwell);
  `tests/validation/static_droplet_test.js` (a droplet at rest);
  `tests/validation/still_bubble_test.js` (a bubble at rest)

## Known limits

- **σ = 0.111 is for the papers' fluid at viscosity 0.1.** Another fluid (other a, b or acentric
  factor) needs σ tuned again on the flat slab; Li, Luo & Li 2013 change it with a.
- **One temperature for the whole grid** unless the lattice follows a temperature field
  ([heated-fluid.md](heated-fluid.md)).
- **Small droplets evaporate.** The vapor round a droplet is far denser than over a flat
  surface: 0.413 at radius 47 and 0.473 at radius 17, against 0.380 flat, where thermodynamics
  (equal chemical potential, the Kelvin effect) gives 0.385 and 0.392. σ is tuned on a flat
  interface; on a curved one the densities follow the method's mechanical balance. In a 160³
  box a droplet started at radius 26 or less evaporated completely.
- **Bubbles need the liquid's tension to stay open** at one temperature (with heat:
  [heated-fluid.md](heated-fluid.md), "Known limits"). There is one temperature and no heat, so
  nothing but the liquid's stiffness holds a bubble against its surface tension: under a free surface
  (which keeps the liquid at the vapor pressure) it condenses within about a thousand steps,
  and in a large sealed box it balloons by step 1,000 (the largest, 32 cells, settles 44%
  wider). Thermodynamics puts the limit where the stability number
  3φ(ρ_l − ρ_v)(dp/dρ)_l R / 2γ falls to 1, with φ the bubble's share of the box and
  (dp/dρ)_l the liquid's stiffness; every bubble with 3.8 or more stayed within 10% of its
  size. Round a bubble that holds, the liquid is
  stretched further than thermodynamics predicts (6.340 round a 21-cell bubble, where the Kelvin
  effect gives 6.378 and Maxwell 6.499) and the vapor is thinner (0.238 against 0.353), the
  mirror of the droplet's dense vapor. A bubble started at Maxwell's densities, or at
  thermodynamics', collapses within 2,000 steps: start the liquid at Maxwell's density less
  about 3.2 over the diameter and the vapor near 0.23. The engineer reviewing the physics
  accepted both: bubbles start at the model's own densities, and the thin vapor needs no fix
  before heat is added (engineer, 2026-12-18). Whether heat keeps a bubble open is step 7's to
  measure.
- **Mass drifts in float32.** Round a droplet the total mass grew by 5.6×10⁻⁵ of itself over
  100,000 steps (a 96³ box, settled radius 17), about 6×10⁻¹⁰ a step once settled. Uniform
  fluid at rest holds its mass exactly, and so does the CPU copy on a settled slab (float64
  arithmetic, float32 storage): the cause is rounding inside the GPU collision's float32
  arithmetic where there is an interface. Two rearrangements of that arithmetic were tried in
  step 3b and neither removed it (`docs/ideas.md`).
- **Spurious currents grow fast below viscosity 0.1:** 1.9×10⁻³ at 0.05, 8×10⁻³ at 0.02,
  4×10⁻² at 0.005, round a still droplet of radius 17.
- **σ acts in the cascaded collision only.** With BGK the force runs without the consistency
  term: BGK is kept for speed comparisons, not for two-phase runs.
- **Tested at viscosity 0.1** with Fei et al. 2020's rates, and one viscosity for both phases.
  A still bubble holds as well at 0.05 and 0.02; lower viscosities with a moving interface are
  not measured (step 6b, which would have, was dropped, 2026-12-20).
- **Below about 0.75 Tc** the interface is under 3 cells wide and leftover velocities grow (10⁻³
  at 0.65 Tc, against 4×10⁻⁶ at 0.86 Tc); nothing below 0.65 Tc was tried.
- ψ is set to zero where p_EOS exceeds ρ/3 (liquid squeezed past about ρ = 9), where no real ψ
  exists, and the consistency term with it. No run so far has reached it.
- **Nothing stops a run that blows up.** A density at or above 1/b (10.5 for the papers' fluid)
  makes the pressure, and so ψ, infinite, and the grid fills with NaN without an error. Check
  the result of a run started far from equilibrium.
- With the force, the bulk rate s_b must be below 2 (the consistency term divides by
  1/s_b − 1/2); `createCollideStream` refuses otherwise.

## Decisions

- **σ = 0.111, not Fei et al. 2020's 0.102** (step 3a). Tuned on the flat slab at 0.86 Tc, where
  it puts the vapor within 0.2% of Maxwell; 0.102 leaves it 5.2% thin there and 20% thin at
  0.75 Tc. The mechanical stability condition of Li, Luo & Li 2013, which the flat-slab suite
  evaluates for this fluid, predicts the same (−4.6% at 0.102, +0.4% at 0.111), so the
  difference is not a fault in this code. The paper doesn't say how its value was tuned. On
  three droplets the surface tension read through the origin is 0.0635 at 0.102 and 0.0620 at
  0.111: 3.8% and 6.1% below Fei's 0.066 (step 3b).
- **The consistency term without a separate surface-tension knob** (recommended, owner OK'd,
  2026-12-17): this is Fei et al. 2020's scheme as published. Li & Luo 2013's surface-tension
  tuning is noted under step 6 in `docs/plan.md`.
- **Fei et al. 2020's rates for two-phase runs** (step 3a): s_b = 0.8, s_3 = s_4 = 1.2. The slab's
  densities came out the same with every rate at 1; the paper's rates are used so later
  comparisons with it are like for like.
- **The stand-in ψ of step 1b was deleted** (step 3a): the benchmark's force rows now run the real
  force (without σ's term in the BGK rows), above the critical temperature so the rest state
  stays uniform while it is timed. In
  Chrome on the M4 Max the simulation's kernel ran at 2,025 MLUPS at 128³ and 1,989 at 256³,
  the same as with the stand-in.
- **Pass marks, approved by the engineer (2026-12-18):** at 0.86 Tc, liquid within 2% and vapor
  within 5% of Maxwell (`research/validation.md`). Other temperatures carry no mark.
- **Droplet pass marks** (step 3b; approved by the engineer, 2026-12-18): Laplace R² above 0.99; spurious
  currents below 2×10⁻³ at viscosity 0.1; round within one cell; settled (the pressure jump
  changes by less than 1×10⁻³ over the last 2,000 steps).
  - **"Intercept near zero" is checked as a length** (recommended, owner OK'd, 2026-12-17): the
    surface of tension within 3 cells of the mid-density radius. A plain line through Δp against
    1/R has an intercept of 12% of the smallest pressure jump, which is what a 2-cell offset
    inside a 4-cell interface looks like on that plot. Approved by the engineer
    (2026-12-18): bubbles put it 2.65 cells the other way, on the vapor's side too.
  - **Mass within 2×10⁻⁴ over 100,000 steps** (recommended, owner OK'd, 2026-12-17), in place
    of the plan's first 1×10⁻⁶, a guess made before any measurement. The mark guards against
    the drift growing; it does not say the drift is acceptable. Approved by the engineer as
    that guard (2026-12-18). At real speed with 1 mm cells 100,000 steps are 5.5 seconds, and
    the measured rate would add about 4% in an hour (65 million steps; an extrapolation, not
    measured), so step 8 measures the drift over a long run with boiling (`docs/plan.md`).
- **Droplets in two boxes** (step 3b): Fei et al. 2020's 160³ for starting radii 30 to 48, and
  96³ for 20 to 28, which evaporate in the large box. The plan's radii 15–40 and Fei's 24–48
  are both covered by settled radii 17 to 47 (recommended, owner OK'd, 2026-12-17).
- **Bubble pass mark** (step 6a; approved by the engineer, 2026-12-18, the 10% added by Claude
  in the step's review included): bubbles started 20 and 32 cells across, in a cube 3 diameters across at
  viscosity 0.1, settle within 10% of the diameter they started at and then keep their volume
  within 5% over 20,000 steps. The 5% is the mark of the visual engine's first experiment (K1),
  so the engines compare; the 10% is there because a bubble can balloon to a new size and hold
  that (the 32-cell bubble does, in a box 6 diameters across). The box sizes, the lower
  viscosities and the free surface are reported without a mark.
- **Sealed bubbles start from the model's own balance** (step 6a): in the smallest box from a
  guess found by trial runs, in larger boxes at the diameter and densities the bubble settled
  at in the smallest. Started straight from the guess, the 12- and 16-cell bubbles collapsed in
  boxes where, started this way, they hold.
- **Lower viscosities reported as a sweep, without a mark** (recommended, owner OK'd,
  2026-12-17): the plan asked for the currents at "the operating viscosity", which step 6
  chooses.
