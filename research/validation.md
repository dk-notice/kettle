# Validation benchmarks

The published tests each build step's test suite can follow, with the numbers papers report and
a proposed pass mark. All values are in lattice units unless stated. "Read" means the full text
was read; "abstract" means only the abstract. A pass mark marked *proposed* is this project's
choice where papers give none, for review by an engineer before the step is built.

## Reference model fluid

Li, Yu and Luo use Peng-Robinson with a = 2/49, b = 2/21, R = 1, acentric factor ω = 0.344. At
T = 0.86 Tc the Maxwell construction gives ρl ≈ 6.5, ρv ≈ 0.38 (ratio ≈ 17). Sources: arXiv
2201.06039 (read); Li et al. 2015 IJHMT, arXiv 1501.03857 (read). Starting from these numbers
lets results be compared with theirs directly.

## Step 1: static droplet

| Quantity | How measured | Published | Pass mark |
|---|---|---|---|
| Coexistence densities | bulk averages either side of a flat interface (a slab, not a droplet: Laplace pressure shifts droplet densities), swept over T/Tc | graphs only (Li, Luo & Li, PRE 2013, arXiv 1211.6932, read) | *proposed:* liquid within 2%, vapor within 5% of Maxwell |
| Laplace law | Δp = p_in − p_out for R ≈ 15–40; fit Δp against 1/R; slope = surface tension σ | used by every boiling paper to get σ | *proposed:* R² > 0.99; the surface of tension within 3 cells of the mid-density radius (the intercept as a length; set in step 3b, 2026-12-17) |
| Spurious currents | max \|u\| around a still droplet | 3D, 0.86 Tc: ≈ 7×10⁻⁴ (arXiv 2201.06039); 2D table in Li 2013 rises with density ratio and falls 15–20× with a wider interface | *proposed:* max \|u\| < 2×10⁻³ at 0.86 Tc, against the 1.8×10⁻³ Fei et al. 2020 report with the cascaded collision (was 1×10⁻³; changed 2026-12-17, `docs/plan.md`) |
| Mass | total mass over time | exact in theory | *proposed:* drift < 2×10⁻⁴ relative over 10⁵ steps (was 1×10⁻⁶, a guess; step 3b measured 5.6×10⁻⁵, from float32 rounding in the collision; changed 2026-12-17) |

## Step 2: walls, gravity, contact angle, hysteresis

- **Contact angle:** spherical-cap fit θ = 2·atan(2H/L) from droplet height H and base width L,
  at the iso-surface ρ = (ρl+ρv)/2; without gravity, since gravity flattens the cap. Wen et al.
  give a local method (arXiv 1702.04483, read). *Proposed:* within 3° of the target at three
  angles.
- **Hysteresis:** the geometric "hysteresis window" of Wang, Huang & Lu, PRE 87, 013301 (2013).
  Li, Yu & Luo pin an evaporating 3D droplet with a [0°, 180°] window and see a constant contact
  radius. Sliding test: a droplet under a tangential body force stays put below a critical force
  and slides above it. Furmidge's relation gives that force: ρVg·sin α = σ·w·(cos θR − cos θA).
- **Hydrostatic pressure:** dp/dz = ρg in a still column. Many boiling papers apply only buoyancy,
  (ρ − ρ_mean)·g; the docs must say which this project uses.

## Step 3: heat and phase change

- **D² law:** a droplet in hotter vapor shrinks with (D/D0)² falling linearly in time. Li, Yu &
  Luo 3D setup: 100³ box, D0 = 50, droplet at 0.86 Tc, vapor at 1.00 Tc, cv = 5, λ = 0.2,
  ν = 0.1, no gravity. A UCL 2021 paper (abstract) warns that most papers check only the
  straight line, not its slope against the theoretical evaporation constant, and that small boxes
  with fixed-temperature walls bias it. Compare the slope.
- **Saturation curve:** measured (T, p_sat) against the Peng-Robinson Maxwell curve, and the
  latent heat against Clausius-Clapeyron, dp/dT = L/(T·Δv). No paper found that publishes this
  as a test; it is cheap and catches errors in the coupling.
- **Energy balance:** heater input = lid removal + rate of change of stored energy. No published
  benchmark found. *Proposed:* closes within 5% over a steady period.
- **Boiling curve** (Li et al. 2015, read): D2Q9, 0.86 Tc, νL = 0.1, νV = 0.5/3, cv = 6, a
  conductivity proportional to the density, λ = 0.028ρ (their c_vχ = 0.028: one diffusivity,
  0.0047, for liquid and vapor), g = 3×10⁻⁵. No boiling at superheat ≤ 0.01; nucleate boiling
  at 0.0137; critical heat flux at superheat ≈ 0.021–0.025. These are in their lattice units
  with a = 3/49, where Tc is 0.1094: 9.1%, 12.5% and 19–23% of Tc. This project's fluid has
  a = 2/49 (Tc 0.0729), so compare superheats as shares of Tc, not as lattice numbers. Fei 2020 (abstract): the 3D critical heat flux matches Zuber/Kandlikar-type
  correlations better than 2D.
- **Bubble departure diameter:** Li, Yu & Luo find D ∝ g^-0.5 (fit D = 0.253·g^-0.5). Fritz:
  D = 0.0208·θ[deg]·√(σ/(g·Δρ)), valid at low superheat only.
- **Domain size:** the Taylor wavelength λ_T = 2π√3·√(σ/(gΔρ)) sets bubble spacing; papers use
  about 2 λ_T across. This ties the grid size to gravity and surface tension.

## Step 4: bubble rise

- **Regimes** (Clift, Grace & Weber 1978): spherical for Eo ≲ 1; spherical cap for Eo ≳ 40 and
  Re ≳ 1.2; skirted or dimpled at high Eo and Mo. Eo = gΔρd²/σ, Mo = gμl⁴Δρ/(ρl²σ³),
  Re = ρl·U·d/μl.
- **An LBM validation to model on** (arXiv 2012.06144, phase-field, read): cases (Eo, Re) =
  (1,40), (5,40), (30,10), (30,30), (30,120), (100,40); bubble 32 cells across in a box 8
  diameters wide, 32 tall; shapes judged against Bhaga & Weber (1981).
- **Speed:** terminal-velocity correlations good to about ±10% (arXiv 1712.07028); spherical cap
  U = 0.711·√(gd). Wall effect negligible for d/D < 0.125, else U/U∞ = 1.13·exp(−d/D).
- **Caveat:** the Grace diagram is for density ratios near 1000; this fluid's is about 17 at
  0.86 Tc. Either run this test at a lower T/Tc or treat the comparison as qualitative.

## Steps 5–6: second fluid, trays, McCabe-Thiele

- **VLE check:** a flat interface in the mixture; bulk compositions after convergence compared
  with a flash calculation using the same equation of state (Peng-Robinson, van der Waals mixing
  rules), solved with Rachford-Rice. Soomro et al., PRE 2023 (arXiv 2212.10680, read): errors
  below 0.01% for propane/n-pentane, about 1% near the edges of the phase envelope. They warn
  that the usual multicomponent pseudopotential models are not thermodynamically consistent
  (phases end up with unequal fugacity): the test must catch this. Report relative volatility
  α = (y1/x1)/(y2/x2) and an x–y diagram.
- **The column runs at near-total reflux** (sealed, distillate returns or accumulates), so
  the operating line is y = x and the Fenske equation gives the minimum stages:
  N_min = ln[(xD/(1−xD))·((1−xB)/xB)] / ln α. Measure composition on each tray, step stages on
  the simulation's own x–y curve, and compare with the number of trays to get Murphree
  efficiencies. Use the Rayleigh equation for the depleting pot.
- **McCabe-Thiele** assumes constant molar overflow (similar latent heats). The two model fluids
  should be chosen to meet that, or the comparison corrected.
- *Proposed* pass mark: stage count within ±1 of McCabe-Thiele on the simulation's own
  equilibrium curve.
- No LBM simulation of sieve trays was found; continuum CFD papers on sieve trays (Gesit 2013,
  Najafi 2019, Silva 2017; abstracts) check hydraulics and tray efficiency against correlations.
