# What the phase-change papers say about Kettle Lab's open limits

A reading of papers 37 to 42 of [the paper list](README.md) (2026-12-19), and a second reading
of the older papers, each against the limits Kettle Lab has measured. The limits and their
numbers are on the feature pages: [heated-fluid.md](../docs/features/heated-fluid.md),
[temperature.md](../docs/features/temperature.md) and
[liquid-vapor-force.md](../docs/features/liquid-vapor-force.md), "Known limits".

"Checked" means the claim was read in the paper itself after the first reading. "Worked out
here" means arithmetic or reasoning done in this review and not found in any paper; none of it
has been run.

## In short

- **No paper fixes the droplet that evaporates too fast, and none would have noticed it.** Every
  paper judges its droplet by whether D² falls in a straight line and by whether two solvers of
  the same equation agree. None compares the slope with theory. Kettle Lab's lines are straight
  too (0.5 to 1.9% off) and 25 to 65% steep.
- **Five of the six solve the equation Kettle Lab already solves**, with the same latent-heat
  term, −T(∂p/∂T)_ρ ∇·u. What they improve is the temperature *lattice*; each uses a
  finite-difference solver like Kettle Lab's as its reference.
- **The sixth (Gong et al. 2018) changes the term and is wrong**, as Li, Huang & Kang's note
  shows: its fluid evaporates with about an eighth of the latent heat (worked out here).
- **The second reading found more than the first**: the vapor round a droplet is 5 to 7 times
  further from the flat value than the Kelvin effect gives, the papers' formula does not explain
  it, and it is the likely root of three older limits. One setting, the equation of state's `a`,
  trades it against the spurious currents.

## Paper by paper

| Paper | What it changes | For Kettle Lab |
|---|---|---|
| He et al. 2026 (37) | A second lattice carries enthalpy; no ∇·u source is written out | Not a fix. Latent heat is a typed-in constant, densities are fixed at one temperature, and the pressure term is dropped: further from the equation of state than now |
| Wang, Huang & He 2022 (38) | A temperature lattice with ρc_v in front of the time derivative (2D) | Nothing to take: its gain is avoiding a finite-difference term that conduction across faces never has |
| Huang et al. 2024 (39) | The same in 3D, on D3Q7 | Nothing to take. Its conduction check is 2.46% off; Kettle Lab's is within 1% |
| Li, Huang & Kang 2018 (40) | A note: the entropy form needs no ideal gas, so the usual term is right | Confirms the equation in use |
| Gong et al. 2018 (41) | p in place of T(∂p/∂T)_ρ in the latent-heat term (its Eq. 8; checked) | Wrong for a non-ideal fluid. It does *not* take ∇·u from the density's change, as its abstract suggested |
| Li, Zhou & Yan 2017 (42) | Removes error terms of a temperature lattice | Lattice-only. Its target equation and its ∇·u stencil are Kettle Lab's |
| Li, Yu & Luo 2022 (5), read again | Its D3Q7 form, and ∇·u at a wall cell from the flow lattice's own moments (Eq. 48) | Eq. 48 is the one idea that carries over: see "Leads" |

Details worth keeping:

- **He et al. 2026.** Enthalpy H = (ρc_p)(T − T_ref) + f_v ρ_v L, with the vapor's share f_v read
  from the density between two fixed values (Eqs. 19, 45). Worked out here: since f_v ρ_v is
  linear in the density, the latent part is the usual ∇·u source with a constant coefficient.
  It conserves H exactly, which Kettle Lab's update does not. Tests: droplets against other
  models by eye, and boiling by Fritz's g^−0.5. A preprint with slips (Eq. 41's matrix has two
  equal rows).
- **Wang 2022 and Huang 2024.** Three discretizations of the same equation (two lattices and a
  fifth-order finite-difference solver) give one droplet curve. So the droplets' excess is
  unlikely to be in how conduction or the carried term is differenced (worked out here).
- **Li, Yu & Luo 2022 takes (∂p/∂T)_ρ as ρR/(1 − bρ)** (p. 17; checked), leaving out the part
  from α(T) that Kettle Lab keeps. Worked out here, not checked: that is about 38% less latent
  heat at 0.86 Tc. Their droplet also has a = 1/49 where Kettle Lab's has 2/49, walls one
  diameter from its centre, and hot vapor from the first step. The evaporation suite's "Li, Yu &
  Luo's droplet" shares their size, superheat, conductivity and viscosity, not their fluid.

## The droplet's missing latent heat

Nothing in the papers explains why the term takes up 12 to 19% too little on a droplet. What the
reading adds (all worked out here):

- **For a steady outflow the term is exact at any curvature**: ρur² is constant and the integral
  of T(∂p/∂T)∇·u across the surface is the latent heat. A flat layer with the same thin surface
  is within 2%, so the thin surface alone is not the cause.
- **More than half of the shortfall is there with no superheat**: 0.072 a step short at rest
  against 0.123 in vapor at 1.00 Tc ([evaporation report](../docs/validation/evaporation.md)).
  So most of it is the [false heat](../docs/validation/false-heat.md) of a droplet at rest, seen
  from the other side, and not the evaporation's own outflow.
- **What is left to tell apart**: the 18-neighbour ∇·u where a surface lies at an angle to the
  lattice; the stored velocity not matching the density's change at a curved, moving surface;
  and the resting currents.
- **∇·u from the density's change**, −(1/ρ)(∂ρ/∂t + u·∇ρ), is the same in the continuum and no
  paper here has tried it. It would not remove the false heat: the spurious currents do carry
  fluid through the surface, out in some directions and in at others, so the density's change
  sees them too. It might remove the instability that forced ∇·u onto the force's neighbours,
  and it needs no mirrored velocity at a wall. It needs one earlier density a cell.

- **Weinmiller 2021** (paper 51, a master's thesis) describes the
  false heat of [step 7c1](../docs/validation/false-heat.md) independently: spurious currents give
  ∇·u at the surface, so "spurious condensation and evaporation", with cold spots on the
  droplet's diagonals just inside it (Sec. 6.1.2; checked). It explains the pattern and gives
  neither its size nor a fix.
  - Its D² law is judged by straightness and by rates that rise with conductivity (Sec. 5.2), and a
    run with a wrong latent heat also gave a straight line (Sec. 5.2.1): straightness does not
    check the latent heat.
  - At a = 3/49 its droplets ran away ("numerical explosive boiling"), and did not at 0.5/49
    (Sec. 6.1.3; checked; another collision than Kettle Lab's). It supports lead 2 below.
  - It starts boiling with random wall temperatures (Sec. 6.2): "How boiling starts", below.

## How boiling starts

Read for step 8c2 (2026-12-19); what Kettle Lab measured is in the
[boiling-onset report](../docs/validation/boiling-onset.md).

- **Where it starts.** Li et al. 2015 show no boiling at 9.1% of Tc above boiling and boiling at 12.5%
  with the floor at about 44.5°, and boiling at 9.1% at about 55.5° (checked). Li, Yu & Wen 2020
  (paper 8) show none at 4% and boiling at 9.5%, with g = 4×10⁻⁵ (checked), and give the reason: the
  density next to the hot wall falls until the liquid is no longer metastable, faster where liquid
  wets the wall less and in concave corners. Weinmiller 2021 sees none on an even wall 10% of Tc above
  his fluid's start, in gravity of 10⁻⁹ to 10⁻¹⁰ (2D, a = 0.5/49, from about 0.75 Tc; Sec. 6.2.3); his reason is
  that the liquid stays metastable and expands gently where the surface is wide, gravity weak and
  heating slow.
- **Nobody discusses the liquid's weight raising the boiling temperature at the heater.** Li et al.
  2015 (Eq. 9; checked), Fei et al. 2020, Gabbana et al. 2025 and W. Gong et al. 2018 (checked)
  measure buoyancy from the mean density, Zhao et al. 2020 from the vapor's. Measured from the mean in
  a box part full of vapor, the liquid weighs much less.
- **What sets boiling off.** Zhang & Chen 2003 start with the density off by 1% at random, and add
  "small temperature fluctuations" to the equation of state in the layer next to the hot wall, with
  no size or timing given (checked). Li et al. 2015 follow them (checked); Gabbana et al. 2025 make a
  small disturbance at the start (checked); Fei et al. 2020 put the first layer of fluid off by 0.07 of
  the boiling temperature, a standard deviation, at the start (checked); Li, Zhou & Yan 2017 set three cells to 1.25 Tc;
  Weinmiller fixes a random temperature on each wall cell, with spots to 1.2 Tc (Sec. 6.2.6), and
  vapor then forms at fixed sites. Li, Yu & Wen 2020 also boil on a floor with
  a square cavity in it, where vapor forms in the corners.
- **A bubble's size as it leaves:** Li, Yu & Luo 2022 fit 0.253 g^−0.5 (checked). The others give at
  most the proportionality to √(σ/(gΔρ)).
- **Nobody checks the heat in against the heat out.**

## Other papers, in a line each

Read 2026-12-19.

- **Zhao et al. 2020** (46) runs the same fluid with a = 3/49 (from its Tc; worked out here). Its
  second-order Runge-Kutta gave lopsided condensation; fourth-order cured it.
- **Wang & Lin 2023** (45): with wall-force schemes the contact angle changes with the density ratio,
  so with temperature; the geometric scheme, Kettle Lab's, holds it.
- **Li, Yu & Luo 2019** (44): spurious currents of about 0.1 with a wall-force scheme against under
  0.006; its Eq. 13 gives a smooth wall direction on a stepped wall, a lead for the sloped roof.
- **Li et al. 2014** (43): a vapor 5 to 10 times more viscous than the liquid weakens the currents at
  a wall (Fig. 10, 2D).
- **Geier et al. 2015** (47): the cascaded collision's viscosity error grows as the viscosity falls; the
  cumulant collision's does not, but it needs 27 directions.
- **Weinmiller 2021** (51), on the latent heat: its size is T∫(1/ρ²)(∂p/∂T)dρ between the phases
  (Eq. 5.6). Worked out here: the denser vapor round Kettle Lab's droplets accounts for 1.7 to 4.5%
  of it, not the 12 to 19% missing.

## The older limits, read again

- **The vapor round a droplet is far denser than the Kelvin effect gives.** Li et al.'s review
  (Sec. 3.3, Eqs. 104–105) puts the shift at the Laplace pressure over the vapor's (∂p/∂ρ), and
  says a small `a` makes it strong (checked). For this fluid that formula gives 0.393 at radius
  17 and 0.385 at 47: the feature page's "thermodynamics" numbers. Measured: 0.473 and 0.413,
  an excess that goes as about 1.55/R for droplets and bubbles alike (worked out here from
  [the static droplet report](../docs/validation/static-droplet.md)). No paper in the folder
  explains the excess. Hosseini & Karlin 2023 (Eqs. 627–628) say only that the model obeys a
  modified thermodynamics.
- **Small droplets vanishing and the bubble that needs 2% of its box** follow from it (worked
  out here): filling a 160³ box with vapor at 0.38 + 1.55/R takes about half of a droplet of
  radius 26. So does part of the droplet's cold surface.
- **A bubble under a free surface at one temperature** is tested by no paper. Published bubbles
  live on heat: walls at 0.96 to 1.05 Tc, bubbles 50 to 90 cells across (Li, Yu & Luo 2022,
  Fig. 7), and Li et al. 2015 (Sec. 3.2) report rising bubbles shrinking as a sealed box's
  pressure climbs.
- **Gravity.** No paper names the hydrostatic limit; none runs above 4×10⁻⁵, and all use
  −(ρ − ρ̄)g in a box mostly full of liquid.
- **Viscosity.** No boiling paper goes below 0.1 for the liquid. Fei et al. 2020 and Li et al.
  2015 run the vapor at 0.5/3 (checked for Fei). Li, Luo & Li 2013 reach 0.0039 with the vapor
  50 times more viscous (2D, Carnahan-Starling, 0.5 Tc; checked): a stability limit, not a
  measure of the currents.
- **Spurious currents fall with `a`**, as a^1.3 for Peng-Robinson (Hosseini & Karlin 2023,
  Sec. 5.6.5; checked). The published runs agree: 7.0×10⁻⁴ at a = 1/49 (Li, Yu & Luo 2022, p.
  17; checked) and 1.8×10⁻³ at 2/49 (Fei et al. 2020).

## Leads

In the order they look worth a trial. None is planned: each is a line for
[the plan](../docs/plan.md)'s owner to take or leave.

1. **Measure before changing a kernel.** On a droplet's saved fields from two steps in a row,
   sum the latent heat three ways: the present ∇·u, the density's change, and what the
   evaporation needs. And evaporate a flat layer turned 45° to the lattice, which separates the
   lattice's direction from curvature. Both are test code only.
2. **Try `a` at 1/49 and 3/49** on the resting droplet: the vapor's shift, the spurious current
   and the false heat. A smaller `a` should lower the currents and widen the surface, and raise
   the curvature shift; a larger one the reverse, with 1.5 times the vapor pressure and so room
   for more gravity. A change of fluid: σ is tuned again and every two-phase number moves.
3. **∇·u at wall cells from the flow lattice's moments** (Li, Yu & Luo 2022, Eq. 48), if step 8
   finds the 17% shortfall along a wall matters. It must be derived again for the cascaded
   collision and needs one more number a cell from it.
4. **A piecewise-linear equation of state** (Colosqui et al. 2012; Li & Luo 2013, Table 3) holds
   a droplet's vapor within 0.5 to 2% by setting each phase's sound speed. It has no
   temperature in it, so it cannot boil as published. Noted, not a lead yet.

## Papers to fetch

Cited by the papers above; not read, and the citations are as those papers give them.

- C. Zhang, H. Liang, X. Yuan, G. Liu, Z. Guo, L. Wang, "Lattice-Boltzmann model for van der Waals
  fluids with liquid-vapor phase transition", Int. J. Heat Mass Transfer 179, 121741 (2021): errors
  from how T∇·u enters the temperature equation (unconfirmed: the title doesn't suggest it).
- E. S. Kikkinides et al., Phys. Rev. E 78, 036702 (2008): with paper 54, now in the folder, the
  review's source for densities that depend on the radius.
- W. Gong, Y. Y. Yan, S. Chen, Int. J. Heat Mass Transfer 123, 815 (2018): unphysical mass
  transfer between droplets and bubbles.
- A. Márkus, G. Házi, Phys. Rev. E 83, 046705 (2011): evaporation measured against theory.
- Qiao et al., J. Fluid Mech. 1029, A30 (2026), doi 10.1017/jfm.2026.11152: an energy equation
  with no ∇·u source, tested on the D² law. (Paper 53, of the same kind, is now in the folder.)
- S. Zhang, J. Tang, H. Wu, R. Huang, "Improved thermal multiple-relaxation-time lattice Boltzmann
  model for liquid-vapor phase change", Phys. Rev. E 103, 043308 (2021): a latent heat set apart
  from the equation of state (unconfirmed, as above).
- On boiling: G. Házi, A. Márkus, Int. J. Heat Mass Transfer 52, 1472 (2009), a bubble's size and
  timing as it leaves; S. Gong, P. Cheng, Int. J. Heat Mass Transfer 64, 122 (2013), and Int. Commun.
  Heat Mass Transfer 87, 61 (2017), on the heater's own response.
- Latent heat put in by hand: Kamali et al., Phys. Rev. E 88, 033302 (2013); Zarghami & Van den
  Akker, Phys. Rev. E 95, 043310 (2017).

## Where the project's docs and the papers differ

Flagged for a check, not yet corrected ([tweaks](../docs/tweaks.md)):

- The papers' columns are said to be open at the top. Fei et al. 2020 and Li et al. 2015 describe
  a top wall (checked); Gabbana et al. 2025's is open.
- [methods.md](methods.md) lists Fei et al. 2020 with one viscosity; they run the vapor at 0.5/3.
- [real-speed.md](../docs/features/real-speed.md) says a lower surface tension doesn't ease the
  hydrostatic limit. That holds for a pool of a fixed depth in cells; at a fixed depth in bubble
  diameters, gravity can rise as the surface tension falls (worked out here).
- The 46-cell bubble estimate uses Li, Yu & Luo 2022's fit, which is for their 55-cell patch at
  a 130° contact angle.
- Fei et al. 2020 keep a droplet of radius 24 in a 160³ box; Kettle Lab's of radius 26 or less
  evaporate there. Their σ is 0.102 and their start differs; not looked into.
