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
| Liquid density | 6.4991 | 6.4992 | −0.002% |
| Vapor density | 0.37889 | 0.37960 | −0.19% |

From 0.65 to 0.95 Tc the liquid stays within 0.02% and the vapor within 2.7%
([flat-slab report page](../validation/flat-slab.md)).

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
    temperature: 0.86 * criticalPoint(PAPERS_FLUID).Tc, // one value for the whole grid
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
  reads the neighbours' ψ. The kernel gets the equation of state as three numbers for the grid's
  temperature (R·T, a·α(T), b), worked out once on the CPU.
- **The CPU copy** computes ψ through the equation-of-state code and η from the paper's formula;
  the GPU uses the three numbers and |F|²/ψ² = G²|Σ wᵢψcᵢ|², which needs no division by ψ. The
  kernel tests compare the two.

## Files

- `src/physics/pseudopotential.js`: ψ, η, σ and the force's weights
- `src/physics/cascaded.js`: where η enters the collision
- `src/sim/collide_stream.wgsl`, `src/sim/unrolled.js`: the GPU kernel
- `src/reference/collide_stream.js`: the CPU copy
- Tests: `tests/collide_stream_test.js` (GPU against CPU, conservation);
  `tests/validation/flat_slab_test.js` (the densities against Maxwell)

## Known limits

- **σ = 0.111 is for the papers' fluid at viscosity 0.1.** Another fluid (other a, b or acentric
  factor) needs σ tuned again on the flat slab; Li, Luo & Li 2013 change it with a.
- **One temperature for the whole grid.** A temperature per cell comes with heat, in step 7.
- **Flat interfaces only so far.** Surface tension, the Laplace law, spurious currents around a
  droplet and long-run mass drift are step 3b. In one trial run during step 3a a slab's total
  mass moved by 3×10⁻⁵ of itself over 40,000 steps; step 3b measures this properly.
- **σ acts in the cascaded collision only.** With BGK the force runs without the consistency
  term: BGK is kept for speed comparisons, not for two-phase runs.
- **Tested at viscosity 0.1** with Fei et al. 2020's rates. Lower viscosities with an interface
  are step 6's measurement.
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
  difference is not a fault in this code. The paper doesn't say how its value was tuned. Step 3b's surface tension
  may differ a little from Fei's 0.066 because of it.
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
- **Pass marks, proposed for the engineer to approve:** at 0.86 Tc, liquid within 2% and vapor
  within 5% of Maxwell (`research/validation.md`). Other temperatures carry no mark.
