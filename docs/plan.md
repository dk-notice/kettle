# Build plan

What gets built, in order. Each step ends with something the owner can see or try (or a measured
result), committed. This file holds only the work ahead: finished batches, steps and batch-end
checks are in `docs/finished.md`. How each feature works now and why it is built that way (its
"Decisions") is on its page in `docs/features/`; the detail of a step is in its merge commit
(`git log --grep "Step 7"`).

**Status:** step 0 (project set up) done; step 1a in progress.

# Part 1 — a boiling kettle

One fluid boils on a heated block, its vapor condenses on a cold lid and drips into a side pocket,
as close to real speed as the hardware allows, and every physics test passes. Tag `v1.0` when
done (the "done" list is in `state.md`).

Throughout, each step:
- runs the same WGSL in the browser and in the tests;
- checks each GPU kernel against a slow CPU copy (`src/reference/`) on a tiny grid. The CPU copy
  rounds to float32 (`Math.fround`), but the GPU may fuse operations and its maths functions
  differ, so the match is to a relative tolerance of about 10⁻⁵ per step, not bit for bit;
- writes its validation numbers and plots (SVG drawn by our own code) to a report page an engineer
  can read without running anything.

Pass marks marked *proposed* come from `research/validation.md` and are for the engineer
reviewing the physics to approve before the step is built. Sources are in `research/`. The plan
was reviewed by Gemini on 2026-12-16; the changes it led to are in this version.

### 1 — Skeleton and benchmark

Split in two (recommended, owner OK'd, 2026-12-16): **1a** the page served locally
(`Deno.serve` on 127.0.0.1), the first commands, buffer read-back helpers for tests, and the two
D3Q19 collide-and-stream kernels, each checked against a CPU copy and timed headless and in the
browser; **1b** the rest below (force pass, temperature updates, 16-bit storage, the RTX 4090 run,
the budget table). The benchmark kernels use BGK collision: at these sizes the cost is memory
traffic, not arithmetic, so step 2 re-times the cascaded kernel to confirm the numbers carry over.
Many steps go into one GPU submission, timed with GPU timestamps where the browser has them.

- Benchmark kernels: D3Q19 collide-and-stream with two buffers and with Esoteric Pull (one buffer,
  Lehmann 2022); the pseudopotential force pass; the temperature update both as a D3Q7 lattice and
  as a single-field finite-difference update (one value a cell instead of seven), to choose
  between them for step 7. Measured headless and in the browser, on large grids (bandwidth) and on
  small ones, where the cost of each dispatch may dominate at the thousands of steps a second real
  speed needs. 16-bit storage (`pack2x16float`) is measured for speed only: it cannot meet the
  mass-conservation mark, so it isn't a candidate for the physics.
- **The real-speed budget.** Real speed means one second on screen is one second of physics. A
  step covers dt = √(g_lattice·dx / 9.81 m/s²), so it needs 1/dt steps per real second. Two limits
  set lattice gravity:
  - **Hydrostatic pressure:** the weight of the fluid raises the pressure with depth. It must stay
    well below the vapor pressure (0.0185 in lattice units at 0.86 Tc), or vapor is squeezed back
    to liquid at depth. In an 80-cell column of liquid, lattice gravity 4×10⁻⁴ gives about 11 times
    the vapor pressure (unusable); 3×10⁻⁵, the value the papers use, gives about 0.8 times. So
    lattice gravity stays near 2–4×10⁻⁵.
  - **Bubble size:** departure diameter ≈ 0.253·g^-0.5 cells (Li, Yu & Luo 2022), about 46 cells
    at 3×10⁻⁵.
  At 3×10⁻⁵, real speed needs about 18,000 steps a second with 1 mm cells (bubbles about 4.6 cm)
  and 12,800 with 2 mm cells (about 9 cm): some 8–12 billion cell updates a second on a small grid,
  roughly ten times what the M4 Max is expected to manage. **Expect roughly 0.1–0.3× real speed on
  this hardware** (an estimate, to be measured). Lowering the surface tension (Li & Luo 2013)
  shrinks bubbles but doesn't ease the pressure limit. The step produces the measured table: grid
  and cell size against the fraction of real speed, bubble size and liquid viscosity.
- The owner sees: a benchmark page (also run by hand on the RTX 4090 machine) and the budget table.
- Not decided yet: the grid, cell size and gravity (from the measurements, with the owner), and
  whether real speed stays the aim (`state.md`, open questions).

### 2 — Equation of state and one-phase flow

- Peng-Robinson equation of state and the Maxwell construction on the CPU, over a range of T/Tc,
  checked against published values (ρl ≈ 6.5, ρv ≈ 0.38, p_sat ≈ 0.0185 at 0.86 Tc with a = 2/49,
  b = 2/21, ω = 0.344).
- **Cascaded collision** on D3Q19 with non-orthogonal central moments and its consistent forcing
  (Fei, Luo & Li 2018), the model of Fei's 3D pool boiling and its GPU port. Chosen over MRT
  because real speed needs a liquid viscosity 10–50 times lower than the published runs use
  (ν ≈ 0.002–0.008 against 0.1), where central-moment models are more stable; JAX-LaB implements
  the same model, for cross-checking numbers.
- Checked on problems with exact answers: Taylor-Green vortex decay (the viscosity) and
  force-driven Poiseuille flow between plates (the forcing). *Proposed:* viscosity and velocity
  profile within 1%.
- The owner sees: the first report page.

### 3 — A static droplet

- Pseudopotential force with thermodynamic-consistency forcing and surface-tension tuning (Li,
  Luo & Li 2013; Li & Luo 2013; in the cascaded form of Fei 2018 and Gabbana et al. 2025).
- Tests: flat-slab coexistence densities against Maxwell (*proposed:* liquid within 2%, vapor
  within 5%); Laplace law over R = 15–40 (*proposed:* R² > 0.99, intercept near zero; gives the
  surface tension); mass drift (*proposed:* < 1×10⁻⁶ relative over 10⁵ steps); the droplet round
  within one cell.
- Spurious currents in two tiers: at the published settings (ν = 0.1), *proposed* max |u| <
  1×10⁻³ at 0.86 Tc, reproducing the papers; at the operating viscosity, a mark the reviewing
  engineer sets once the first numbers are in (Gemini suggested 3–5×10⁻³).
- The owner sees: the validation report.

### 4 — Renderer v1

- Raymarch to the density surface halfway between liquid and vapor, normal from the density
  gradient, Schlick Fresnel, refraction, Beer-Lambert absorption, a studio environment drawn in
  code; an orbit camera.
- The owner sees: a glass-like droplet in the studio, in the browser.

### 5 — Walls, gravity, contact angle, hysteresis

- Bounce-back walls; gravity as buoyancy, −(ρ − ρ̄)g, as the boiling papers apply it. The
  hydrostatic test checks what that force gives: dp/dz = −(ρ − ρ̄)g in a still column
  (*proposed:* within 1%).
- Contact angle by the geometric method, at three angles (e.g. 45°, 90°, 135°), measured with the
  spherical-cap fit without gravity (*proposed:* within 3°).
- Hysteresis window (θR, θA) (Ding & Spelt; Wang, Huang & Lu 2013; adapted to pseudopotential as
  in Yang et al. 2020): a droplet under a sideways force stays pinned below the force Furmidge's
  relation gives and slides above it.
- The glass column and metal block drawn; droplets clinging to the glass.

### 6 — Bubble rise

Before heat, because it tests a moving interface at low viscosity and the chosen gravity without
the thermal coupling.

- Single bubbles of several sizes in a still liquid column, at the fluid's own 0.86 Tc (the fluid
  that will boil), with Δρ in Eo and Mo. Shapes against the spherical, ellipsoidal and
  spherical-cap regimes of Clift, Grace & Weber (skirted and wobbling left out); terminal speed
  against correlations (about ±10%), with Clift's wall correction. The Grace diagram assumes a
  density ratio near 1000 and this fluid's is about 17: how well the regimes hold is part of what
  the report shows, for the engineer to judge.
- Box sized to fit: bubbles 16–20 cells across in a box 6 diameters wide and 16 tall (the
  published 32-cell bubble in an 8 × 8 × 32-diameter box would be 67 million cells).
- **The lowest stable liquid viscosity is measured here,** on moving bubbles: a static droplet
  can be stable where a moving interface isn't.

### 7 — Heat and phase change

- The temperature update chosen in step 1 (D3Q7 lattice with a source term, Li, Yu & Luo 2022, or
  a single-field finite-difference update): conduction through a slab against the exact solution
  (*proposed:* within 1%).
- Saturation pressure against temperature, against the equation of state; latent heat against
  Clausius-Clapeyron.
- D² law: an evaporating droplet, the fitted slope compared with theory, not only the straight
  line.
- The owner sees: a droplet evaporating in hot vapor.

### 8 — The boiling kettle

- Heated block, cold lid, side pocket; boiling starts without scripting once the superheat is
  high enough (Li, Yu & Wen 2020); onset compared with Li et al. 2015.
- **A sealed column** differs from the papers, which hold the top at constant pressure: here the
  cold lid sets the pressure, as in a heat pipe, and the pressure moves with the heater and lid
  temperatures. Condensate must get back to the pool (an overflow from the side pocket, say), or
  the pool boils dry. The design is settled with the owner at this step.
- Energy balance (*proposed:* heater input = lid removal + change in stored energy, within 5%).
  Stored energy includes the real-gas part of the internal energy from the Peng-Robinson equation
  (where the latent heat is), not only ρ·cv·T. Bubble departure diameter against its g^-0.5
  scaling and the Fritz correlation.
- The app: heater power, speed, steps per frame, the fraction of real speed and the model-fluid
  note on screen.
- The owner sees: the kettle. Tag `v1.0`.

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
  Alternative, which Gemini's review recommended as the first choice: composition carried as a
  field with the flow (a D3Q7 lattice) that sets the equation of state's mixture constants locally,
  with transfer driven by a conservative chemical-potential flux so the Rayleigh mass balance
  closes. Chosen at the start of that batch.
- **Trays and distillate.** Perforated trays, near-total reflux; tray compositions over time
  against McCabe-Thiele on the simulation's own x–y curve, Fenske for the minimum stages, the
  Rayleigh equation for the pot (*proposed:* stage count within ±1).
- **The RTX 4090 and quality.** Grid and speed settings for the 4090; rendering polish.
