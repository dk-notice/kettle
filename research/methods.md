# Methods and parameters from the literature

How published work builds each part of the physics, and the numbers it uses. Sources marked
"read" were read in full; others from abstracts only. To be checked against the papers in
`papers/` before each step is built.

## Open-source codes to cross-check against (ideas and numbers, not code)

No public code does everything this project needs (Li forcing, Peng-Robinson, phase change,
contact angle, 3D, GPU). Fei's own 3D boiling code (OpenACC, multi-GPU) is not public
(Gabbana et al. 2025, read).

| Code | Language, licence | Has | Lacks |
|---|---|---|---|
| [JAX-LaB](https://github.com/piyush-ppradhan/JAX-LaB) | Python/JAX, Apache-2.0, GPU, D3Q19/D3Q27 | CS, PR and other EOS; Li & Luo surface-tension tuning; BGK, MRT, cascaded; virtual-density contact angle; multicomponent (paper arXiv 2506.17713) | heat, phase change, hysteresis |
| [ThermalMultiphaseOpenLB](https://github.com/JuliusWeinmiller/ThermalMultiphaseOpenLB) | C++ on OpenLB 1.3, no licence stated | pseudopotential, PR, explicit thermal solver, pool boiling and evaporating droplet examples | (README only) |
| OpenLB | C++, GPL | Shan-Chen potentials, phase separation examples | Li forcing not confirmed |
| [waLBerla](https://walberla.net) | C++ with lbmpy, GPLv3, GPU | a general framework; of interest for the visual engine more than Kettle Lab | (site only) |
| [CooLBM](https://gitlab.coria-cfd.fr/lbm/coolbm) | multi-CPU/GPU, a licence of its own (not read) | multi-component and multi-phase flow, heat shared between fluid and solid | (project description only) |
| lbmpy, TCLB | Python / C++ | 2D Shan-Chen tutorials | 3D, real-gas EOS |

## Flow: lattice, collision, forcing

- **Lattice:** D3Q19 in every 3D paper found (Li, Yu & Luo 2022; Fei 2020 and its GPU port).
- **Collision:** MRT (Li, Yu & Luo) or cascaded with non-orthogonal central moments (Fei, Luo & Li,
  PRE 97, 053309, 2018, arXiv 1801.04586). JAX-LaB implements both.
- **Thermodynamic consistency:** Li's forcing modification, controlled by ε (or written as
  η = 2σ|F|²/(ψ²(1/s_e − 0.5)) in the cascaded form), tuned so coexistence densities match the
  Maxwell construction. Fei et al. 2020 give σ = 0.102 at 0.86 Tc, with s_b = 0.8, s_3 = s_4 = 1.2,
  and measure surface tension 0.066, interface width 3.96 and spurious currents 1.8×10⁻³; this
  project's flat slab needs σ = 0.111 (`docs/features/liquid-vapor-force.md`).
- **Surface tension:** tuned independently with κ (Li & Luo, PRE 88, 053307, 2013, arXiv
  1306.6445).
- **Lowest stable viscosity:** Li, Luo & Li 2013 (read) reach νL ≈ 0.0039 with νv/νl = 50 at
  T/Tc = 0.5 (Carnahan-Starling EOS, 2D). Lower liquid viscosity means livelier bubbles; this is
  the number to beat in 3D.

## Equation of state parameters

Peng-Robinson with b = 2/21, ω = 0.344, R = 1 in every paper found. **a is chosen per paper** to
set the interface thickness (Li 2015 cites the link between a and thickness): 3/49 in Li et al.
2015 (with ε = 1.2), 2/49 in Li, Yu & Luo 2022's boiling runs and Fei/Gabbana (Tc = 0.07292,
pc = 0.05957), 1/49 in one test of Li, Yu & Luo 2022 (all checked in the PDFs). Since a scales Tc,
the densities at a given T/Tc are the same for each: ρl ≈ 6.5, ρv ≈ 0.38 at 0.86 Tc (ratio ≈ 17).
JAX-LaB reports density ratios up to ~5×10⁵ for PR in isothermal tests, so higher ratios are possible at lower T/Tc, at a cost in stability.

## Published run settings

| Paper | Dim | Settings |
|---|---|---|
| Li et al. 2015 IJHMT (read) | 2D, MRT | 0.86 Tc; νL = 0.1, νV = 0.5/3; cv = 6; λ = 0.028ρ (c_vχ = 0.028); a = 3/49; g = 3×10⁻⁵; grid 600×150; ε = 1.2; contact angles 50° and 55.5° |
| Li, Yu & Luo 2022, arXiv 2201.06039 (read) | 3D, MRT + D3Q7 thermal | 0.86 Tc; ν = 0.1 (τ = 0.8); cv = 5; χ = 0.08; 200×200×280; wall 0.96 Tc; g ≈ 1–2.4×10⁻⁵ |
| Li, Yu & Wen 2020, arXiv 2005.07326 | 2D | superheat 0.04–0.135 Tc; g = 4×10⁻⁵ |
| Fei 2020 via Gabbana 2025 (read) | 3D, cascaded | PR as above; buoyancy −(ρ − ρ̄)g; bottom wall fixed T; top constant pressure; periodic sides; starts half liquid; up to 1024³ |

These grids (200×200×280 and larger) are far beyond real time; this project must work at a
smaller scale (see `docs/features/real-speed.md`).

## Temperature and phase change

Two ways, both validated:

1. **Hybrid finite-difference energy equation** (Li et al. 2015, Eq. 16):
   ∂T/∂t = −u·∇T + (1/ρcv)·∇·(λ∇T) − (T/ρcv)·(∂p/∂T)ρ·∇·u. The last term is where latent heat
   comes from. Fei/Gabbana use isotropic stencils and fourth-order Runge-Kutta in time.
2. **Thermal lattice Boltzmann on D3Q7 with a source term** (Li, Yu & Luo 2022): shown to match
   the finite-difference result on the D² law and cheaper than the finite-difference form with
   fourth-order Runge-Kutta. A single-field finite-difference update with a simple explicit time
   step may be cheaper still (one value a cell instead of seven); step 1b benchmarked both and
   chose it (`docs/features/temperature.md`).

Boiling starts on its own when the wall superheat is high enough; no nucleation is scripted (Li,
Yu & Wen 2020 explain why).

## Contact angle and hysteresis

- **Setting the angle:** a wall interaction strength G_w (Li 2015), a "virtual density" assigned
  to wall cells (JAX-LaB, improved form), or a geometric condition that sets the wall density
  so the interface meets it at the chosen angle (Ding & Spelt, PRE 75, 046708, 2007).
- **Hysteresis:** the geometric approach extends naturally: measure the local angle at each
  contact-line cell each step; if it lies between the receding angle θR and the advancing angle
  θA, keep it (the line is pinned), otherwise clamp it (Ding & Spelt 2008; Wang, Huang & Lu, PRE
  87, 013301, 2013). Wang, Huang & Lu (read) build it on the He-Chen-Zhang and Lee-Lin index-function
  models, not the pseudopotential model, in 2D and in 3D on D3Q15; the geometric rule carries over
  but how the wall density is set must be redone for the pseudopotential model, which is what Yang
  et al. 2020 and Qin et al. 2021 do. In 3D pseudopotential MRT: Yang et al., J. Colloid Interface Sci. 566, 327
  (2020), abstract only. Qin et al., Transp. Porous Media 140, 395 (2021, open access, method
  read) give a 2D pseudopotential version that measures the angle automatically along lines at
  π/2 − θ from the wall normal.
- **What this project uses (step 5c):** measuring and setting back the angle each step held a
  shrinking droplet's base but not a pushed droplet, which slid at any push. Zhang et al., Phys.
  Fluids 36, 012130 (2024, Sec. II C), only rewrite the wall's value where the measured angle
  leaves the window and keep it elsewhere; that holds a pushed droplet until about 1.2–1.3 times
  Furmidge's force (1.7–1.8 against the headwind of a push measured from the mean density) ([contact-angle.md](../docs/features/contact-angle.md)).
- **Known problem:** droplets can slide spuriously on stair-stepped walls (arXiv 2009.12584).
  Walls in this project are axis-aligned, which avoids it except at the trays' holes.

## Two condensable components

- **Thermodynamically consistent mixture model:** Peng, Ayala & Ayala, J. Comput. Phys. 429,
  110018 (2021), arXiv 1909.12390 (read): Peng-Robinson with mixing rules; the force split between
  components by factors set so fugacities match. Flat-interface VLE for propane/n-pentane within
  4% of a flash calculation in composition, 2.1% in density. 2D, single relaxation time,
  **isothermal**. Follow-up: Soomro et al., PRE 107, 015304 (2023).
- **Nobody found** has run a pseudopotential binary mixture with an energy equation (boiling or
  distillation of a mixture). Step 5 is new work; see the fallback in `docs/plan.md`.

## Broad review

Hosseini & Karlin, "Lattice Boltzmann for non-ideal fluids: fundamentals and
practice", Physics Reports (2023), arXiv 2301.02011.
