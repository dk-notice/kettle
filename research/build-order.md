# Build order (draft)

The proposed order of work, each step gated by tests that run headless from the command line
(Deno's built-in WebGPU and test runner, no other libraries). Pass marks marked *proposed* are
for review by an engineer before the step is built; sources are in `validation.md` and
`methods.md`. This draft becomes the project plan (`docs/plan.md`) once agreed.

## Throughout

- **One set of shaders.** The WGSL shaders that run in the browser are the ones the tests run.
- **A CPU reference.** A slow, plain JavaScript version of each kernel, run on tiny grids (16³),
  that the GPU result must match to float32 rounding. It catches shader bugs before they look
  like physics errors.
- **A report per step.** The tests write their numbers and plots (SVG, drawn by our own code) to
  a report page an engineer can read without running anything.
- **Model fluid, stated.** The app and docs say the fluid is a model fluid in lattice units, with
  its density ratio, and what each number would correspond to.

## Step 0: harness and speed

- Deno test runner with GPU buffer read-back helpers; a static file server (a few lines of Deno)
  for the browser page.
- Benchmark kernels: D3Q19 collide-and-stream with two buffers, the same with Esoteric Pull (one
  buffer), each in FP32 and FP16 storage (`pack2x16float`); plus the pseudopotential force pass.
- **Output:** cells updated per second on the M4 Max, headless and in the browser; a browser
  benchmark page to run on the RTX 4090 machine. FluidX3D's figures (M2 Max ~2400 MLUPS FP32,
  RTX 4090 ~5600) are the ceiling; with the extra multiphase and thermal passes, roughly a third
  of that is a guess to replace with a measurement.

### Grid size: how big a column fits in real time

Two things set it: speed (step 0) and the bubble size, which the physics sets. Li, Yu & Luo's
fit for departure diameter, D ≈ 0.253·g^-0.5 lattice units, gives about 46 cells at
g = 3×10⁻⁵, 25 at g = 1×10⁻⁴ and 13 at g = 4×10⁻⁴. A bubble needs roughly 10 cells across to be
resolved, so a column around 128 cells wide with g near 1–4×10⁻⁴ holds several bubbles side by
side. At a guessed 1000 MLUPS, 128 × 128 × 320 (5.2 M cells) runs about 190 steps a second. The
app will show the steps per second and let the speed be traded against the picture.

## Step 1: a static droplet stays a sphere

1. **Equation of state on its own (CPU only):** Peng-Robinson pressure, the Maxwell
   construction for coexistence densities over a range of T/Tc, checked against published values
   (ρl ≈ 6.5, ρv ≈ 0.38 at 0.86 Tc).
2. **Single-phase flow first:** MRT collision checked on problems with exact answers: decay of a
   Taylor-Green vortex (gives the viscosity) and Poiseuille flow between plates (checks forcing).
   *Proposed:* viscosity within 1%, velocity profile within 1%.
3. **Pseudopotential multiphase with Li's forcing and surface-tension tuning:**
   flat slab coexistence vs Maxwell (*proposed:* liquid within 2%, vapor within 5%); Laplace law
   over R = 15–40 (*proposed:* R² > 0.99, intercept near zero; gives σ); spurious currents
   (*proposed:* max |u| < 1×10⁻³ at 0.86 Tc); mass drift (*proposed:* < 1×10⁻⁶ relative over 10⁵
   steps); droplet radius the same in all directions within one cell.
4. **Lowest viscosity:** how low the liquid viscosity can go and stay stable at 0.86 Tc and at
   lower T/Tc (higher density ratio). This decides how lively the bubbles can be, and whether to
   switch to the cascaded collision model.
5. **Rendering v1** (starts as soon as 3 gives a droplet): raymarched density iso-surface,
   Fresnel, refraction, absorption, a studio environment drawn in code. Orbit camera.

## Step 2: walls, gravity, contact angle, hysteresis

- Bounce-back walls; gravity as buoyancy; hydrostatic pressure (*proposed:* dp/dz within 1% of
  ρg).
- Contact angle by the geometric method, checked at 3 angles (e.g. 45°, 90°, 135°) with the
  spherical-cap fit, no gravity (*proposed:* within 3°).
- Hysteresis window (θR, θA): a droplet under a tangential force stays pinned below the force
  predicted by Furmidge's relation and slides above it; an evaporating pinned droplet keeps its
  contact radius (step 3).
- Rendering: the glass column walls and a metal block.

## Step 3: heat and phase change

1. **Thermal lattice (D3Q7) on its own:** conduction through a slab against the exact solution
   (*proposed:* within 1%).
2. **Coupled phase change:** saturation pressure vs T against the equation of state, and latent
   heat against Clausius-Clapeyron; D² law for an evaporating droplet, comparing the fitted
   slope with theory, not only the straight line.
3. **Pool boiling in the column:** heated block, cold lid. Boiling starts without scripting
   once the superheat is high enough; onset and the shape of the boiling curve compared with Li
   et al. 2015 (no boiling below a superheat near 0.01 Tc in their settings). Energy balance
   (*proposed:* heater input = lid removal + change in stored energy, within 5%). Bubble
   departure diameter against its g^-0.5 scaling and Fritz.
4. **The app becomes a kettle:** heater power and speed controls, statistics, the model-fluid
   note. Condensate dripping from the lid into a side pocket.

## Step 4: bubble rise in the right regime

Single bubbles released in a tall liquid column at several sizes. Measure Eo, Mo, Re and the
shape; compare with the Clift-Grace-Weber regimes and terminal-velocity correlations
(about ±10%). Correct for walls (Clift's factor). The Grace diagram assumes a density ratio near
1000; this fluid's is about 17 at 0.86 Tc, so either run at a lower T/Tc or report regime only.

## Step 5: a second, more volatile fluid

- Two-component Peng-Robinson mixture, following Peng, Ayala & Ayala 2021 (thermodynamically
  consistent force split). The flash calculation (Rachford-Rice) for the same mixture is written
  first, on the CPU, as the test's reference.
- Tests: flat interface at fixed T, compositions against the flash (*proposed:* within 4%, the
  published figure); relative volatility; x–y diagram.
- **New ground:** no published model couples this with an energy equation. **Fallback** if it
  cannot be made stable: composition as a field carried with the flow, with transfer between
  phases at the interface driven by the mixture's own equilibrium (K-values from the same
  equation of state). Less rigorous, but still physics, not script. Decision at this step.

## Step 6: trays and distillate

- Perforated trays (solid cells with holes), the side pocket under the lid's drip line.
- The column runs at near-total reflux. Measure composition on each tray and in the pocket over
  time; step stages on the simulation's own x–y curve (McCabe-Thiele with y = x operating line,
  and Fenske for the minimum stages); Rayleigh equation for the pot as it depletes.
- *Proposed* pass mark: stage count within ±1 of McCabe-Thiele; Murphree tray efficiencies
  reported, expected well below 1.

## Rendering track

Alongside the steps: v1 at step 1; the glass column, metal block and trays as solid objects in
the same raymarch at steps 2 and 6; then quality (soft studio lighting, caustics only if cheap,
optional temperature or composition tint as a view mode). Every visible liquid surface comes from
the density field.
