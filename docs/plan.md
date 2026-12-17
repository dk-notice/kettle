# Build plan

What gets built, in order. Each step ends with something the owner can see or try (or a measured
result), committed. This file holds only the work ahead: finished batches, steps and batch-end
checks are in `docs/finished.md`. How each feature works now and why it is built that way (its
"Decisions") is on its page in `docs/features/`; the detail of a step is in its merge commit
(`git log --grep "Step 7"`).

**Status:** step 0 (project set up) done; step 1 is next.

# Part 1 — a boiling kettle

One fluid boils on a heated block, its vapor condenses on a cold lid and drips into a side pocket,
at real speed as far as the hardware allows, and every physics test passes. Tag `v1.0` when done
(the "done" list is in `state.md`).

Throughout, each step:
- runs the same WGSL in the browser and in the tests;
- checks each GPU kernel against a slow CPU copy (`src/reference/`) on a tiny grid, to float32
  rounding, so a shader bug is caught before it looks like a physics error;
- writes its validation numbers and plots (SVG drawn by our own code) to a report page an engineer
  can read without running anything.

Pass marks marked *proposed* come from `research/validation.md` and are for the engineer
reviewing the physics to approve before the step is built. Sources are in `research/`.

### 1 — Skeleton and benchmark

- The page served locally (`Deno.serve` on 127.0.0.1), the first commands, buffer read-back
  helpers for tests.
- Benchmark kernels: D3Q19 collide-and-stream with two buffers and with Esoteric Pull (one buffer,
  Lehmann 2022), each with float32 and 16-bit storage (`pack2x16float`); the pseudopotential force
  pass; a D3Q7 thermal pass. Measured headless and in the browser.
- **The real-speed budget:** real speed means one second on screen is one second of physics. A
  step covers dt = √(g_lattice·dx / 9.81 m/s²), so it needs 1/dt steps per real second. Rough
  numbers before measuring, for a 64 × 64 × 160 grid with lattice gravity 4×10⁻⁴: cells of
  0.5 mm need about 7,000 steps a second (4.6 billion cell updates a second), 1 mm about 5,000
  (3.2 billion), 2 mm about 3,500 (2.3 billion). The step produces the measured table: grid size
  and cell size against the fraction of real speed, and what each implies for bubble size and
  liquid viscosity (at real speed the liquid behaves roughly like a light oil, 20–50 times water's
  viscosity: to be confirmed).
- The owner sees: a benchmark page (also run by hand on the RTX 4090 machine) and the budget table.
- Not decided yet: the grid and cell size (from the measurements, with the owner).

### 2 — Equation of state and one-phase flow

- Peng-Robinson equation of state and the Maxwell construction on the CPU, over a range of T/Tc,
  checked against published values (ρl ≈ 6.5, ρv ≈ 0.38 at 0.86 Tc with b = 2/21, ω = 0.344).
- MRT collision on D3Q19, checked on problems with exact answers: Taylor-Green vortex decay (the
  viscosity) and force-driven Poiseuille flow between plates (the forcing). *Proposed:* viscosity
  and velocity profile within 1%.
- The owner sees: the first report page.

### 3 — A static droplet

- Pseudopotential force with Li's thermodynamic-consistency forcing and surface-tension tuning
  (Li, Luo & Li 2013; Li & Luo 2013).
- Tests: flat-slab coexistence densities against Maxwell (*proposed:* liquid within 2%, vapor
  within 5%); Laplace law over R = 15–40 (*proposed:* R² > 0.99, intercept near zero; gives the
  surface tension); spurious currents (*proposed:* max |u| < 1×10⁻³ at 0.86 Tc); mass drift
  (*proposed:* < 1×10⁻⁶ relative over 10⁵ steps); the droplet round within one cell.
- How low the liquid viscosity can go and stay stable, at 0.86 Tc and lower: decides how lively
  bubbles can be, and whether to move to the cascaded collision (Fei, Luo & Li 2018).
- 16-bit storage switched on and the same tests run: kept only if they pass.
- The owner sees: the validation report.

### 4 — Renderer v1

- Raymarch to the density surface halfway between liquid and vapor, normal from the density
  gradient, Schlick Fresnel, refraction, Beer-Lambert absorption, a studio environment drawn in
  code; an orbit camera.
- The owner sees: a glass-like droplet in the studio, in the browser.

### 5 — Walls, gravity, contact angle, hysteresis

- Bounce-back walls; gravity as buoyancy, −(ρ − ρ̄)g; hydrostatic pressure (*proposed:* dp/dz
  within 1% of ρg).
- Contact angle by the geometric method, at three angles (e.g. 45°, 90°, 135°), measured with the
  spherical-cap fit without gravity (*proposed:* within 3°).
- Hysteresis window (θR, θA) (Ding & Spelt; Wang, Huang & Lu 2013; adapted to pseudopotential as
  in Yang et al. 2020): a droplet under a sideways force stays pinned below the force Furmidge's
  relation gives and slides above it.
- The glass column and metal block drawn; droplets clinging to the glass.

### 6 — Heat and phase change

- Thermal lattice (D3Q7 with a source term, Li, Yu & Luo 2022): conduction through a slab against
  the exact solution (*proposed:* within 1%).
- Saturation pressure against temperature, against the equation of state; latent heat against
  Clausius-Clapeyron.
- D² law: an evaporating droplet, the fitted slope compared with theory, not only the straight
  line.
- The owner sees: a droplet evaporating in hot vapor.

### 7 — The boiling kettle

- Heated block, cold lid, side pocket; boiling starts without scripting once the superheat is
  high enough (Li, Yu & Wen 2020); onset compared with Li et al. 2015.
- Energy balance (*proposed:* heater input = lid removal + change in stored energy, within 5%).
  Bubble departure diameter against its g^-0.5 scaling and the Fritz correlation.
- The app: heater power, speed, steps per frame, the fraction of real speed and the model-fluid
  note on screen.
- The owner sees: the kettle.

### 8 — Bubble rise

- Single bubbles of several sizes in a still liquid column; Eo, Mo, Re and the shape against the
  Clift-Grace-Weber regimes, terminal speed against correlations (about ±10%), with Clift's wall
  correction. The Grace diagram assumes a density ratio near 1000; this fluid's is about 17 at
  0.86 Tc, so the test runs at lower T/Tc or reports the regime only (decided at the step).
- Tag `v1.0`.

# Part 2 — improving a working version

How it works (keep this; adjust with the owner):
- **Batches:** work in themed batches of 3–5 steps, chosen with the owner from `docs/ideas.md`
  and written here before they're built. Finish a batch, the owner uses the result for a while,
  then re-read the next batch's outline with them and adjust it. Step numbers carry on from
  Part 1.
- **Kinds of session:** feature steps, bugs and a cleanup every few steps run through
  `/next-step` ("Kind of session"); tweaks and small bugs run through `/light-step`.
- **Versions:** tag `main` at the end of each batch (`v1.1`, `v1.2`, …).
- **End of a batch:** before tagging, the batch-end checks in `docs/howto.md`. What each found is
  noted under "Batch-end checks" in `docs/finished.md`, and the batch gets a row in its
  "Finished batches".
- Start a step's session with `/next-step`.

Batches are chosen from the owner's wishes and `docs/ideas.md` (a chosen idea moves here with its
details, and leaves that file). The batches after the current one are outlines: before starting
each, re-read it with the owner after they've used the result, and adjust.

## Later batches (outline)

- **Second fluid.** A two-component Peng-Robinson mixture following Peng, Ayala & Ayala 2021,
  checked against a flash calculation (Rachford-Rice) on the CPU written first (*proposed:*
  compositions within 4%). No published model couples this with an energy equation: new ground.
  Fallback if it can't be made stable: composition carried as a field with the flow, exchanged
  between phases at the interface by the mixture's own equilibrium (K-values from the same
  equation of state).
- **Trays and distillate.** Perforated trays, near-total reflux; tray compositions over time
  against McCabe-Thiele on the simulation's own x–y curve, Fenske for the minimum stages, the
  Rayleigh equation for the pot (*proposed:* stage count within ±1).
- **The RTX 4090 and quality.** Grid and speed settings for the 4090; rendering polish.
