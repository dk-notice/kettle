# Static droplet: surface tension, spurious currents, mass

Step 3b's validation of the force that separates liquid from vapor, on a curved interface: a
droplet at rest in its vapor, with the simulation's own kernel, in float32 on the GPU. Written by
`tests/validation/static_droplet_test.js` (`scripts/test.sh validation`); all values in lattice
units.

The setup is Fei et al. 2020's (Phys. Fluids 32, 103312, Sec. III A): a periodic box of 160³
cells (96³ for the smaller droplets, which evaporate in the large one) at 0.86 Tc, viscosity 0.1, s_b = 0.8, s_3 = s_4 = 1.2, the papers'
fluid. Each droplet starts at rest at the Maxwell construction's densities with a tanh profile
5 cells wide and runs 20,000 steps (16,000 in the small box). The tuning number σ is
0.111, this project's own ([flat slab](flat-slab.md), "Choosing σ"); Fei et al. use
0.102, which is run beside it below.

## Summary

Pass marks are approved (step 3b; engineer, 2026-12-18); they are listed
in `docs/testing.md`, "Opt-in tests".

|  | Found | Pass mark (approved) | Result |
| --- | --- | --- | --- |
| Laplace law: R² of Δp against 1/R | 0.99939 | above 0.99 | pass |
| Laplace law: surface of tension, from the radius measured | 2.00 cells | within 3 cells | pass |
| Spurious currents: largest \|u\| at ν = 0.1 | 1.6×10⁻³ | below 2.0×10⁻³ | pass |
| Roundness: longest minus shortest radius | 0.12 cells | below 1 cell | pass |
| Settled: change of Δp over the last 2,000 steps | 9.0×10⁻⁵ | below 1.0×10⁻³ | pass |
| Mass: change over 100,000 steps | 2.6×10⁻⁵ | below 2.0×10⁻⁴ | pass |

The surface tension is **0.0683** in the limit of a flat surface, and
0.0627 read as Fei et al. 2020 read theirs (a line through the origin),
against their published 0.066. The largest spurious current they report with this
collision is 1.8×10⁻³; Li, Yu & Luo 2022 report about 7.0×10⁻⁴ with an MRT
collision.

Three findings for the reviewing engineer, each explained below: the mass drifts, and the
plan's first mark for it (1×10⁻⁶) is out of reach in float32; the vapor round a droplet is
denser than thermodynamics predicts, so small droplets evaporate; and the spurious currents grow
quickly below viscosity 0.1 (reported without a mark).

## Laplace law

The pressure inside a droplet at rest is higher than outside by Δp = 2γ/R, with γ the surface
tension. Each pressure is the Peng-Robinson pressure at the mean density of its bulk: inside,
within half the radius of the centre; outside, beyond halfway from the surface to the box's
face. R is where the density crosses the mean of the centre's and the far corner's, averaged
over 26 rays from the centre (6 along the axes, 12 face diagonals, 8 body diagonals). Roundness
is the longest of those rays minus the shortest.

| Box | Starting R | Settled R | ρ inside | ρ outside | ρ outside, thermodynamics | Δp | Δp·R/2 | max \|u\| | Roundness (cells) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 96³ | 20 | 16.83 | 6.5656 | 0.4730 | 0.3924 | 7.2×10⁻³ | 0.0609 | 1.1×10⁻³ | 0.08 |
| 96³ | 24 | 22.44 | 6.5507 | 0.4498 | 0.3894 | 5.6×10⁻³ | 0.0627 | 1.4×10⁻³ | 0.09 |
| 96³ | 28 | 27.05 | 6.5428 | 0.4379 | 0.3879 | 4.7×10⁻³ | 0.0636 | 1.4×10⁻³ | 0.06 |
| 160³ | 30 | 25.79 | 6.5447 | 0.4407 | 0.3882 | 4.9×10⁻³ | 0.0634 | 1.4×10⁻³ | 0.08 |
| 160³ | 36 | 33.89 | 6.5346 | 0.4260 | 0.3863 | 3.8×10⁻³ | 0.0644 | 1.6×10⁻³ | 0.10 |
| 160³ | 42 | 40.71 | 6.5290 | 0.4182 | 0.3852 | 3.2×10⁻³ | 0.0650 | 1.6×10⁻³ | 0.12 |
| 160³ | 48 | 47.15 | 6.5251 | 0.4129 | 0.3844 | 2.8×10⁻³ | 0.0655 | 1.6×10⁻³ | 0.10 |

A droplet settles smaller than it starts: the curved surface raises the vapor's density above
the flat-interface value (0.3796), and that vapor comes out of the droplet.
In the 160³ box a droplet started at a radius of 26 or less evaporated completely (tried by
hand at 20, 24 and 26), though Fei et al. give 24 as their smallest.

**The vapor is denser than thermodynamics predicts.** The last density column is what the
equation of state alone gives for vapor in equilibrium with liquid at the measured pressure jump
(equal chemical potential, the Kelvin effect): a rise of a few percent over the flat value. The
simulated rise is several times that. The force's σ is tuned for a flat interface
([flat slab](flat-slab.md)); on a curved one the densities follow the method's mechanical
balance, not the chemical potential. For the kettle this means small droplets evaporate, and
small bubbles collapse, more readily than in a real fluid.

**The fit.** A straight line through Δp against 1/R has R² = 0.99939, but
not through the origin: Δp = 0.1170 / R +
3.4×10⁻⁴, and Δp·R/2 in the table rises with R. The Laplace law holds
at the surface the tension acts on, which need not be the mid-density radius measured here. With
that surface a fixed distance δ outside it, Δp = 2γ / (R + δ), the droplets give

- γ = **0.0683**, the surface tension of a flat surface;
- δ = 2.00 cells, inside the interface (about 4 cells wide). This is the
  plan's "intercept near zero" as a length; the mark is 3 cells.

Forced through the origin, as a published "slope of the fitting line" is most likely read, the
same droplets give γ = 0.0627.

![Pressure jump against 1/R](static-droplet-laplace.svg)

### With Fei et al. 2020's σ

Three of the same droplets at σ = 0.102:

| Box | Starting R | Settled R | ρ inside | ρ outside | ρ outside, thermodynamics | Δp | Δp·R/2 | max \|u\| | Roundness (cells) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 96³ | 20 | 17.74 | 6.5599 | 0.4497 | 0.3921 | 7.0×10⁻³ | 0.0625 | 1.2×10⁻³ | 0.08 |
| 160³ | 30 | 27.45 | 6.5387 | 0.4180 | 0.3879 | 4.7×10⁻³ | 0.0648 | 1.4×10⁻³ | 0.08 |
| 160³ | 48 | 47.55 | 6.5210 | 0.3936 | 0.3845 | 2.8×10⁻³ | 0.0666 | 1.6×10⁻³ | 0.10 |

Through the origin these give γ = 0.0635, against their published
0.066: −3.9%. The same three droplets at
this project's σ give 0.0620, −6.1%. With the offset, σ = 0.102 gives γ = 0.0693 and δ = 1.94 cells. They start from a profile 4 cells wide and don't give their run length or how the
bulk pressures are taken.

## Spurious currents at lower viscosities

A still droplet should have no flow; the velocities left are an artefact of the method. At
viscosity 0.1 they are in the Laplace table above. Below: one droplet (starting radius
20, box 96³) at lower viscosities, with the same viscosity in liquid and
vapor, each started from rest and run 16,000 steps. No pass mark: the
viscosity the kettle runs at is measured on moving bubbles in step 6, and the engineer sets the
mark then. The last column is how much the pressure jump still changed over the final
2,000 steps: the thinner the fluid, the longer the starting
waves take to die.

| Viscosity ν | max \|u\| | Settled R | Δp·R/2 | Δp still changing by |
| --- | --- | --- | --- | --- |
| 0.1 | 1.1×10⁻³ | 16.83 | 0.0609 | 9.1×10⁻⁷ |
| 0.05 | 1.9×10⁻³ | 16.86 | 0.0610 | 2.7×10⁻⁶ |
| 0.02 | 8.3×10⁻³ | 16.87 | 0.0610 | 9.0×10⁻⁶ |
| 0.01 | 1.9×10⁻² | 16.86 | 0.0608 | 1.3×10⁻⁶ |
| 0.005 | 4.1×10⁻² | 16.85 | 0.0612 | 5.3×10⁻⁶ |

![Largest spurious current against viscosity](static-droplet-currents.svg)

## Mass

The method conserves mass exactly; in float32 it drifts. One droplet (starting radius
20, box 96³, viscosity 0.1) run 100,000
steps, its total mass read every 5,000:

- at the end the total mass has grown by **2.6×10⁻⁵** of itself;
- over the second half of the run it moves by 3.0×10⁻¹⁰ of the total a step.

The plan's first proposed mark was 1×10⁻⁶ over 10⁵ steps, a guess made before any measurement
(`research/validation.md`). The simulation can't hold it; the mark applied here,
2.0×10⁻⁴, guards against the drift growing (approved by the engineer, 2026-12-18). Where the
drift comes from: with nothing moving, uniform liquid or vapor holds its mass exactly; the drift
appears only with an interface. The CPU copy of the kernel, which computes in float64 and stores
float32, stops drifting once a slab has settled, so the cause is rounding inside the collision's
float32 arithmetic, not the 32-bit storage
([liquid-vapor force](../features/liquid-vapor-force.md), "Known limits"). A million steps at
this rate would change the mass by about 0.03%.

![Total mass against steps](static-droplet-mass.svg)

## Not covered here

- Walls and contact angles: step 5. Moving interfaces and the lowest stable viscosity: step 6.
- Other temperatures: every run here is at 0.86 Tc.
- A viscosity that differs between liquid and vapor.

## Against the last approved run

Each number with a pass mark, as how far it is from where it should be, beside the same
number from the last approved run (commit 18d8cfd, with no uncommitted changes, on NVIDIA GeForce RTX 4090).
The suite fails when one is more than 2 times as far off as approved, however much
room its pass mark leaves; a number that is rounding noise (a run come to rest, the mass over a
long run) may be 10 times as far off (`docs/features/validation-report.md`, "The guard").

| Number | Approved | This run |  |
| --- | --- | --- | --- |
| Laplace law: 1 − R² | 6.10e-4 | 6.10e-4 | ok |
| Laplace law: surface of tension, cells from the radius | 2 | 2 | ok |
| largest spurious current | 0.00163 | 0.00163 | ok |
| roundness, cells | 0.117 | 0.117 | ok |
| settled: last change of Δp | 8.95e-5 | 8.95e-5 | ok (rounding noise) |
| mass: change over the long run | 2.65e-5 | 2.65e-5 | ok (rounding noise) |

---

*Produced at commit 8f45bc5, with no uncommitted changes, on NVIDIA GeForce RTX 4090.*
