# Phase-field lattice Boltzmann: what the literature says

Background for Kettle, the visual engine (`docs/plan.md`, "Kettle"): a conservative Allen-Cahn
phase-field model of two fluids that do not mix. Gathered 2026-12-18, before any of it was built.

How each source was read is marked: **read** (the paper's own text), **summary** (the full text
through a fetch tool's summarizer: check a number against the paper before relying on it),
**abstract** (abstract or search result only). Three papers the design names could not be
opened and are marked "not read" in the list in [README.md](README.md): Fakhari et al. 2017,
Mitchell et al. 2018 and Gruszczyński et al. 2020. The formulation below comes from open papers
by the same groups, which restate it with equation numbers.

Short names: Holzer21 = Holzer et al. 2021; Holzer24 = Holzer et al. 2024; AFMC18 = Mitchell et
al.'s 2018 conference paper; Begm20 = Begmohammadi et al. 2020; Schw23 = Schwarzmeier et al.
2023; Haj21 = Hajabdollahi et al. 2021; Li25 = arXiv 2511.11360.

## The model

φ is 1 in the liquid, 0 in the gas, with a boundary W cells wide; M is the mobility, which sets
how fast the boundary is pulled back to its profile.

- **Phase field** (Holzer21 Eq. 1, read): ∂φ/∂t + ∇·(φu) = ∇·M[∇φ − n(1 − 4(φ − ½)²)/W], with
  n = ∇φ/|∇φ|. At rest the profile is a tanh of width W (Eq. 3).
- **Its lattice** (AFMC18 Eqs. 6–8, read): h_i relaxes at 1/(τ_φ + ½), τ_φ = M/c_s², towards
  φ w_i [1 + c_i·u/c_s² + …] − ½F_i, with the sharpening source F_i = w_i c_i·n (1 − 4(φ − ½)²)/W;
  φ = Σ h_i after streaming. Liang et al. 2018 add a ∂(φu)/∂t term to the source; Begm20
  (read) found results "virtually identical" without it.
- **Density and viscosity** (Holzer21 Eqs. 8, 19–21, read): ρ linear in φ; the relaxation time
  τ linear in φ, reported as the most stable choice.
- **Flow lattice, velocity-based** (Holzer21 Eqs. 12, 15, 22; Holzer24 Eq. 18; read): g_i carries
  the normalized pressure p* = p/(ρ c_s²) and the velocity, with equilibrium
  w_i [p* + c_i·u/c_s² + (c_i·u)²/2c_s⁴ − u·u/2c_s²]; p* = Σ g_i, u = Σ g_i c_i + F/(2ρ).
- **Forces** (Holzer21 Eqs. 13, 16–18; Holzer24 Eqs. 7, 20, 21; read): surface tension μ_φ∇φ
  with μ_φ = 4β φ(φ − 1)(φ − ½) − κ∇²φ, β = 12σ/W, κ = 3σW/2; a pressure term
  −p* c_s² (ρ_H − ρ_L)∇φ; a viscous term ν(ρ_H − ρ_L)[∇u + (∇u)ᵀ]·∇φ; gravity ρg.
- **What is not local:** only φ. ∇φ and ∇²φ are isotropic differences over the lattice's own
  neighbours and weights (Holzer21 Eqs. 23–24). The viscous term's velocity gradients come from
  the cell's own non-equilibrium second moments (AFMC18 Eq. 13): the "improved locality" of
  Fakhari et al. 2017. Getting ∇φ from the phase lattice's moments instead loses accuracy
  (Holzer21, Sec. 2).
- **Walls:** bounce-back on both lattices; at 90° φ is mirrored into the wall. A prescribed
  angle sets φ's normal derivative (arXiv 2607.25444, summary). Walls with an angle other than
  90° give a "small but systematic" drift of total φ (same paper).
- **Pitfalls:** φ in [−½, ½] is unstable at high density ratio, use [0, 1] (Begm20, read).
  Relaxing the phase lattice's second moments straight to equilibrium gave unphysical results
  (Schw23, summary).

## Published settings

- **Lattices:** D3Q27 flow with D3Q15 phase (Holzer21's benchmarks, AFMC18); D3Q19 with D3Q19
  (Holzer21's rising bubble, Sec. 6.1, read); D3Q27 with D3Q7 (Li25, summary). No paper found
  uses D3Q19 with D3Q7. Fakhari, Geier & Bolster 2019 compare D3Q7 with D3Q15 for the phase
  lattice and find D3Q15 more accurate (abstract; not read).
- **W and M** by density ratio (Begm20 Table II, read): ratio 10–100, W = 4, M = 0.02–0.03;
  100–1000, W = 5, M = 0.03–0.05. Schw23 (read): M below 0.02 was unstable, M of 0.05–0.15
  broke bubbles up unphysically.
- **Collision:** a weighted MRT in most; ρ ratio 1000, viscosity ratio 100, τ = 0.53 (Holzer21).
  A cascaded version in 2D reached a viscosity over 55 times lower than single-relaxation-time
  at ρ ratio 900, for about 20% more work (Haj21, Fig. 13, read); only the second-order rates
  carry the viscosity. Gruszczyński et al. 2020 is the cascaded version of this very model
  (abstract).

## Small bubbles and volume

- **This model keeps small bubbles where Cahn-Hilliard loses them.** Cahn-Hilliard shrinks every
  drop and dissolves those under a critical radius that grows with the box (Yue, Zhou & Feng
  2007, Eqs. 12–18, read). In a 2D test, conservative Allen-Cahn kept a radius-10 bubble that
  Cahn-Hilliard and a nonlocal Allen-Cahn lost (Li25, Sec. III.5, summary).
- **But the published floor is about 10 cells.** Schw23 (Sec. 2.4.4, read): "the minimum droplet
  diameter is increased to at least 10 cells", against 3 for free-surface lattice Boltzmann.
  Their 3D rising bubble (ρ ratio 1000, W = 5, Bo = 115, a skirted bubble with a thin gas film)
  gave no results below 32 cells across (Fig. 8, read). Kettle's 8–12-cell bubbles at ρ ratio
  100 are below every published working case.
- **Under strong breakup volume is lost:** fragments near the boundary's width dissolve (about
  60% of a drop's volume left at We = 600; Li25, Sec. IV.2, summary). A thinner boundary
  (W = 3, not 6) kept volume better.
- **Boundedness** (Mirjalili, Ivey & Mani 2020, Eq. 17, read; a finite-difference result, in
  this document's symbols by our conversion): φ stays in [0, 1] if M ≥ u_max at W = 4, or
  M ≥ 1.5 u_max at W = 3. With M held to 0.02–0.05 for stability, that asks for flow under about
  0.03–0.05 cells a step.
- **Fixes on offer, none needed until measured:** a curvature-dependent counter-diffusion term
  kept mean volume within 1% over 10⁶ steps (arXiv 2602.03065, summary); global corrections move
  volume from small bubbles to large ones (same paper).
- **Single precision:** storing f_i − w_i, computed in Lehmann's order, cuts round-off at no cost
  (Lehmann et al. 2022, Sec. 2.2, read). No published measurement of long-run drift in single
  precision was found: the 10-million-step mark needs our own run.
- **Measure volume as Σφ**, not as a count of cells over ½ (arXiv 2602.03065).

## Speed

- Holzer21 (read): the plain algorithm is six kernels; fused into two (a phase kernel that also
  writes φ, a flow kernel that also writes u) it went from 211 to 550 MLUPS on a P100, double
  precision, D3Q27 + D3Q15. Both kernels are bound by memory traffic (82–92% of the limit). Two
  copies of each lattice; they call in-place streaming "complicated" for this model, since the
  step reads the neighbours' φ.
- **A finite-difference phase field in place of the second lattice** is published and stable at
  ρ ratio 1000 (arXiv 2501.00846, summary); codes of this kind run about 1.45 times slower with
  two fluids than with one (arXiv 2609.09160, 2505.01126, summary).
- **Our estimate, not published**, from bytes moved a cell a step in single precision, against
  the 1,900 MLUPS measured for Kettle Lab's kernel on the M4 Max: D3Q19 + D3Q19 about 950 MLUPS;
  D3Q19 + D3Q7 about 1,300; D3Q19 + a finite-difference φ 1,300–1,600. K1's mark, 600 steps a
  second on 96 × 96 × 192, is 1,060.

## What makes a bubble lively

- Regimes (Sharaf et al. 2017, read, restating Tripathi et al. 2015; radius-based
  Ga = √(gR³)/ν, Eo = ρgR²/σ): straight rise at low Ga; zigzag or spiral above Ga of roughly
  17–40 with Eo under about 15–20 (read off their Fig. 4 by eye); breakup beyond.
- **Worked for K1** (ours): a 10-cell bubble at g = 3×10⁻⁴ has Ga = 19 at viscosity 0.01, on the
  edge of straight rise: it should not wobble at any surface tension. Wobbling needs viscosity
  0.005 or less at 10 cells, or a 20-cell bubble at 0.01 (Ga = 55). At viscosity 0.003, σ of
  1–4×10⁻³ puts it in the wobbling region, rising at about 0.03–0.04 cells a step.
- **Low viscosity:** published two-phase runs reach ν = 10⁻³ and below with regularized,
  cumulant or filtered collisions (arXiv 2603.17481, summary; Hosseini et al. 2021, read). A
  Smagorinsky eddy viscosity from the non-equilibrium stress (Hou et al. 1994, summary) has been
  used with this model at ρ ratio 1000 (PRE 104, 045305, abstract).
- **Merging and bursting:** bubbles merge as soon as their boundaries overlap, a named defect
  (arXiv 2603.17481, summary); thin films rupture numerically (Schw23, Fig. 9, read). No
  phase-field lattice Boltzmann run of a bubble bursting at a free surface was found.
- **Pressure:** no paper read gives a limit on ρgH. K1's is 0.018–0.03 against c_s² = 1/3; the
  published runs found are at 10⁻⁴ to 0.043.
