# Phase-field lattice Boltzmann: what the literature says

Background for Kettle Fun, the visual engine (`docs/plan.md`, "Kettle Fun"): a conservative Allen-Cahn
phase-field model of two fluids that do not mix. Gathered 2026-12-18, before any of it was built.

How each source was read is marked: **read** (the paper's own text), **summary** (the full text
from a machine summary of the full text: check a number against the paper before relying on it),
**abstract** (abstract or search result only). The six papers the model rests on are in
`papers/` and were read in full: Fakhari et al. 2017, Mitchell et al. 2018, Fakhari et al. 2019,
Gruszczyński et al. 2020, Mitchell et al. 2021 and Tripathi et al. 2015. Full citations are in
[README.md](README.md).

Short names: Fak17, Mit18, Fak19, Grus20, Mit21, Trip15 for those six; Holzer21 = Holzer et al.
2021; Begm20 = Begmohammadi et al. 2020; Schw23 = Schwarzmeier et al. 2023; Haj21 =
Hajabdollahi et al. 2021; Li25 = arXiv 2511.11360.

## The model

φ is 1 in the liquid, 0 in the gas, with a boundary W cells wide (ξ or γ in the papers); M is
the mobility, which sets how fast the boundary is pulled back to its profile. Fak17 is 2D
(D2Q9); Mit18 is the same scheme in 3D.

- **Phase field** (Fak17 Eq. 3): ∂φ/∂t + ∇·(φu) = ∇·M[∇φ − n(1 − 4(φ − ½)²)/W], with
  n = ∇φ/|∇φ|. At rest the profile is a tanh of width W.
- **Its lattice** (Fak17 Eqs. 6–12): h_i(x + c_i, t + 1) = h_i − (h_i − h̄eq_i)/(τ_φ + ½) + F_i,
  with F_i = w_i c_i·n (1 − 4(φ − ½)²)/W, h̄eq_i = φΓ_i − ½F_i,
  Γ_i = w_i[1 + c_i·u/c_s² + (c_i·u)²/2c_s⁴ − u·u/2c_s²] (second order in u), M = τ_φ c_s²,
  φ = Σ h_i. Fak19 writes the same thing with the source inside the equilibrium (Eq. 5).
- **Density** linear in φ (Fak17 Eq. 13).
- **Viscosity:** interpolating the dynamic viscosity, then τ = μ/(ρc_s²), is the most accurate
  but went unstable at low viscosity; τ linear in φ is the stable choice (Fak17 Eqs. 23–25),
  and gave spurious currents two orders of magnitude smaller (Grus20, Sec. 3.2).
- **Flow lattice, velocity-based** (Fak17 Eqs. 14–17, 32): g_i carries the normalized pressure
  p* = p/(ρc_s²) and the velocity: geq_i = p* w_i + (Γ_i − w_i); the collision relaxes towards
  geq_i − ½F_i and adds F_i = w_i c_i·F/(ρc_s²) (first order, with the 1/ρ); p* = Σ g_i, then
  u = Σ g_i c_i + F/(2ρ).
- **Forces** (Fak17 Eqs. 4, 5, 18–20, 33): surface tension μ_φ∇φ with
  μ_φ = 4β φ(φ − 1)(φ − ½) − κ∇²φ, β = 12σ/W, κ = 3σW/2; a pressure term −p* c_s² ∇ρ; a viscous
  term ν[∇u + (∇u)ᵀ]·∇ρ; a body force, ρg in their tests; ∇ρ = (ρ_H − ρ_L)∇φ.
- **The viscous term is local** (Fak17 Eqs. 30–31; Mit18 Eqs. 23–24): the stress comes from the
  second moment of the cell's own non-equilibrium, Σ c_a c_b (g − geq), times
  −ν/((τ + ½)c_s²) for a single relaxation time, or through M⁻¹SM for several. It uses the plain
  geq. It depends on u, which depends on the force: no iteration was found necessary
  (Grus20, Sec. 2.4).
- **What is not local:** only φ. ∇φ and ∇²φ are isotropic differences over the lattice's own
  neighbours and weights (Fak17 Eqs. 34–35). Getting the normal from the phase lattice's
  moments instead is up to ten times less accurate and gives grid-scale wiggles (Fak19,
  Table 1).
- **Walls:** bounce-back on both lattices. A contact angle θ sets φ in a ghost layer inside the
  wall from the tangential gradient: φ_ghost = φ_fluid + ½·|∇_t φ|·tan(π/2 − θ) (Fak19 Eq. 24,
  whose printed index has a typo); at 90° φ is mirrored. Walls with another angle give a "small
  but systematic" drift of total φ (arXiv 2607.25444, summary).
- **Pitfalls:** φ in [−½, ½] can go unstable at high density ratio, use [0, 1] (Fak17). Clipping
  φ breaks mass conservation and gained nothing (Mit21). A checkerboard appeared in the
  velocity of a perfectly symmetric test at ρ ratio 100 after about 10⁵ steps, blamed on the
  central differences (Grus20, Fig. 7).

## Collision operators

- **Weighted MRT is the one that holds** (Mit18 Eq. 17; Mit21, Sec. IV): the flow's shear
  moments relax at 1/(τ + ½), the phase lattice's first moments at 1/(τ_φ + ½), every other
  moment at 1, in a basis orthogonal under the lattice weights. In Mit21's Rayleigh-Taylor
  tests (ρ ratio 1000, Re 3,000 and up) raw and plainly orthogonal moments were unstable, and
  single-relaxation-style rates were worse in most cases. Our reading, not from a paper:
  with every other rate at 1 this is the projection of the non-equilibrium onto the traceless
  second-order Hermite polynomials, a regularized collision, and needs no matrix.
- **Cascaded:** Grus20 give the central-moment equilibria and forcing of this very model in 2D
  (Eqs. 21–24: the flow's are those of a unit Maxwellian at u plus (p* − 1) times a rest
  Maxwellian's; only the phase lattice's first moments relax at the mobility's rate). It costs
  2% more than a single relaxation time on a GPU, and keeps Galilean invariance at u = 0.1
  where MRT drifts. But in Mit21's tests cascaded on both lattices was unstable and on the
  phase lattice alone inaccurate (Sec. IV), "an unresolved question"; theirs was generated by
  lbmpy, not Grus20's derivation. In 2D at ρ ratio 900 a cascaded pressure-based model reached
  a viscosity over 55 times lower than a single relaxation time (Haj21, Fig. 13).

## Published settings

- **Lattices:** D3Q27 flow with D3Q15 phase (Mit18); D3Q19 with D3Q19 (Holzer21's rising bubble,
  Sec. 6.1). Mit21 (Tables II–III): with periodic sides at Re 3,000 a D3Q19 flow lattice was
  unstable; in a walled tube the same lattice for both steps was stable to Re 10,000 with
  D3Q19 and to 3,000 with D3Q15; nothing was stable at 30,000 in the tube. They recommend
  D3Q27 for both. A D3Q15 phase lattice undershoots φ about ten times more than D3Q27.
- **A D3Q7 phase lattice** (Fak19, Sec. 3.5, Table 1) has its own constants: weights 2/8 and
  1/8, c_s² = 1/4, τ_φ = 4M, an equilibrium linear in u. Advecting a sphere 76–102 cells across
  at u = 0.01, W = 3, it was 2–3% less accurate than D3Q15 in three tests and 25% in shear,
  and twice as fast. Its diffusion depends on velocity. It was not tested coupled to a flow,
  above u = 0.01, or on small spheres. No paper found pairs it with a D3Q19 flow lattice;
  Li25 pairs it with D3Q27 (summary).
- **W and M:** by density ratio (Begm20 Table II, read): ratio 10–100, W = 4, M = 0.02–0.03;
  100–1000, W = 5, M = 0.03–0.05. Schw23 (read): M below 0.02 unstable, 0.05–0.15 broke a
  32-cell bubble up unphysically. Mit21 (Figs. 10–11): with W of 5–11, M from 0.02 to 0.10
  changed a Taylor bubble's speed by under 1%; M below 0.05 was unstable at some resolutions,
  without a pattern.
- **Gravity and speed:** the published runs are at g of 7×10⁻⁸ to 1×10⁻⁵ and √(gL) up to 0.051
  (derived from Mit18's and Mit21's dimensionless groups). K1's 1–5×10⁻⁴ is outside them.
- **Lowest viscosity:** 5.7×10⁻⁵ in the liquid with D3Q27 (Mit21's Taylor bubble, derived),
  7×10⁻⁴ with D3Q19 in a walled tube.
- **What instability looks like** (Mit21, Sec. IV): φ overshoots 1 and undershoots 0, the two
  lattices feed it back to each other, and it spreads. It grows with Reynolds number and
  density ratio. Smagorinsky made no difference there. Watching max(φ) − 1 and min(φ) is the
  early warning.

## Small bubbles and volume

None of the six core papers measures mass loss or a small bubble: the smallest object in them
is a drop 20 cells across at W = 3, judged marginal at high shear (Mit18, Sec. 4.1), and a
19-cell liquid bridge at W = 7.5 collapsed (Mit21, Sec. V C).

- **This model keeps small bubbles where Cahn-Hilliard loses them.** Cahn-Hilliard shrinks every
  drop and dissolves those under a critical radius that grows with the box (Yue, Zhou & Feng
  2007, Eqs. 12–18, read). In a 2D test, conservative Allen-Cahn kept a radius-10 bubble that
  Cahn-Hilliard and a nonlocal Allen-Cahn lost (Li25, Sec. III.5, summary).
- **But the published floor is about 10 cells.** Schw23 (Sec. 2.4.4, read): "the minimum droplet
  diameter is increased to at least 10 cells", against 3 for free-surface lattice Boltzmann.
  Their 3D rising bubble (ρ ratio 1000, W = 5, Bo = 115, a skirted bubble with a thin gas film)
  gave no results below 32 cells across (Fig. 8, read). Kettle Fun's 8–12-cell bubbles at ρ ratio
  100 are below every published working case.
- **Under strong breakup volume is lost:** fragments near the boundary's width dissolve (about
  60% of a drop's volume left at We = 600; Li25, Sec. IV.2, summary). A thinner boundary
  (W = 3, not 6) kept volume better.
- **Boundedness** (Mirjalili, Ivey & Mani 2020, Eq. 17, read; a finite-difference result, in
  this document's symbols by our conversion): φ stays in [0, 1] if M ≥ u_max at W = 4, or
  M ≥ 1.5 u_max at W = 3.
- **Fixes on offer, none needed until measured:** a curvature-dependent counter-diffusion term
  kept mean volume within 1% over 10⁶ steps (arXiv 2602.03065, summary); global corrections move
  volume from small bubbles to large ones (same paper).
- **Single precision:** storing f_i − w_i, computed in Lehmann's order, cuts round-off at no cost
  (Lehmann et al. 2022, Sec. 2.2, read). No published measurement of long-run drift in single
  precision was found: the long soak planned for Kettle Fun (10 million steps) needs our own run.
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

Trip15 (read, figures included): volume-of-fluid runs of one bubble released at rest in still
liquid, ρ ratio 1000, about 34 cells a radius. Radius-based Ga = √(gR)·R/ν, Eo = ρgR²/σ,
Mo = Eo³/Ga⁴; times in √(R/g). In its Fig. 1 the numerals II and III printed on the map are
swapped against the caption and text, which are followed here.

- **Regimes** (boundaries read off Fig. 1 by eye, ±10% in Ga): I, a steady ellipsoid on a
  straight path, below Ga of 37 (Eo 0.1) to 26 (Eo 9); II, a skirted cap on a straight path,
  at higher Eo and Mo above 10⁻³; III, zigzag or spiral, changing shape, in one piece: Ga
  above that line, Mo below 10⁻³ and Eo under about 13 (under about 1 beyond Ga 180); IV,
  satellites pinched from the rim; V, a toroid that breaks up.
- **The wobble starts late:** zigzag after t = 14, vortex shedding after 20 (Ga 100, Eo 0.5):
  about 25 radii of rise at the regime's 1.8–2 √(gR). Breakup (IV, V) comes by t ≈ 5.
- **Worked for K1** (ours), at g = 3×10⁻⁴: bubbles of 8, 10 and 12 cells at viscosity 0.01 have
  Ga of 14, 19 and 26, all in regime I: no wobble at any surface tension. At 0.005, 10 to 20
  cells are in III for σ above 6×10⁻⁴ (2×10⁻³ at 16–20 cells); at 0.003, 8 to 16 cells are.
  They would rise at 0.06–0.10 cells a step, and in a 60-cell pool (6 to 15 radii) surface
  before the zigzag begins: what can show is flattening, a first speed ripple, and breakup.
  The paper's bubble is alone in still liquid in an unbounded domain; a pool stirred by earlier
  bubbles is not covered.
- **Low viscosity:** published two-phase runs reach ν = 10⁻³ and below with regularized,
  cumulant or filtered collisions (arXiv 2603.17481, summary; Hosseini et al. 2021, read).
- **Merging and bursting:** bubbles merge as soon as their boundaries overlap, a named defect
  (arXiv 2603.17481, summary); thin films rupture numerically (Schw23, Fig. 9, read); satellite
  bubbles shed into a Taylor bubble's wake in every case (Mit21). No phase-field lattice
  Boltzmann run of a bubble bursting at a free surface was found.
- **Pressure:** no paper read gives a limit on ρgH. K1's is 0.006–0.03 against c_s² = 1/3; the
  published runs found are at 10⁻⁴ to 0.043.
