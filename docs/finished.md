# Finished work

What has been built, batch by batch and step by step. The docs and code comments say "step N";
this is where N is looked up. The detail of a step is in its merge commit
(`git log --grep "Step 7"`) and on its feature page in `docs/features/`. The work still ahead is
in `docs/plan.md`.

## Finished batches

| Batch | Version | Steps | What it gave the owner |
|---|---|---|---|

## Finished steps

| Step | What it built |
|---|---|
| 1a | Local server and benchmark page; D3Q19 collide-and-stream kernels (two-buffer, Esoteric Pull) checked against a CPU copy, timed headless and in Chrome |
| 1b | Unrolled kernels; pseudopotential force pass, 16-bit storage, temperature as D3Q7 and as finite difference, each checked against a CPU copy; the real-speed table. Chose Esoteric Pull and the finite-difference temperature |
| 2a | Cascaded collision (Fei 2018) with its consistent forcing and an external force field, checked against a CPU copy and timed at BGK's speed; the first validation suite (Taylor-Green, Kolmogorov flow) and the validation report |
| 2b | Peng-Robinson equation of state and Maxwell construction on the CPU, checked against the papers' values at 0.86 Tc; the coexistence curve in the validation report |
| 3a | The liquid-vapor force: the pseudopotential built from Peng-Robinson with the consistency term of Fei et al. 2020, on the GPU and in the CPU copy, in place of step 1b's stand-in; a flat slab settles at the Maxwell construction's densities (σ tuned to 0.111) |
| 3b | The static-droplet validation suite on step 3a's force: the Laplace law and the surface tension, spurious currents down to viscosity 0.005, roundness and mass drift; no change to the simulation |
| 4a | The surface renderer (raymarching the simulated density, with normals and depth debug views) and an orbit camera; the app page with a live droplet scene that starts stretched and pulls itself round; the benchmark moved to its own page |
| 4b | The glass look: light mirrored off the liquid's surface, bent through it and tinted inside, lit by a photograph of a studio (the one Lepine and Antikythera use) on their dark backdrop; a thickness debug view checked against Snell's law |
| 5a | Walls (halfway bounce-back, neutral to a liquid-vapor interface) and gravity as buoyancy, in both kernels and the CPU copy; Poiseuille and hydrostatic validation suites (0.06% and 0.02%); walls cost 4.5–10% in speed. Step 5 split into 5a–5d; the column is square |
| 5b | Contact angle at walls, per solid cell, by the geometric wetting condition with characteristic lines (Li, Yu & Luo 2019, Eq. 11); contact-angle validation suite (30°–120° within 1.4°; 135° within 2° only on a droplet twice the size); the app's droplet on a floor at 45°, 90° or 135° |
| 5c | Contact-angle hysteresis: a window (θR, θA) per solid cell, whose cells keep their ψ while the interface meets them inside it (Zhang et al. 2024); gravity in any direction; hysteresis validation suite (holds still in its window, settles at its ends within 1.4°, breaks free between 1.5 and 1.8 times Furmidge's force, about twice real drops); the app's droplet pushed along a floor with a slider |
| 5d | Walls drawn from the simulation's solid cells as glass or steel: light followed through vapor, liquid, glass and steel, from a 3D texture a compute pass fills each picture; a rays debug view; the floor scenes' glass floor; the glass column scene with a steel block and three droplets (no gravity yet). Studio photograph now "Monochrome Studio 02", chosen by the owner on the column. Step 5d split, the droplets clinging under gravity moved to 5e |
| 5e | Buoyancy measured from a chosen density (the vapor's, for a sealed column) and the sealed-column suite (vapor even within 0.2% up to g = 6×10⁻⁵, against 47% denser under the ceiling from the mean); the clinging-droplet suite (the contact angle on a vertical wall within 0.3°; a droplet clings at Furmidge's weight and slides at 1.5 times it); the glass column's two droplets held on the glass by hysteresis, with a Gravity slider; the wall pass's wrapped offsets rewritten for a software GPU. The break-free investigation moved to 5f |
| 5f | Why droplets cling too hard, measured: most of step 5c's excess was a headwind of vapor from pushing by buoyancy from the mean density in a closed box (breaks free at 1.7–1.8 times Furmidge's force; 1.2–1.3 from the vapor's own density; 1.1–1.3 from Maxwell's, on a floor and a wall alike); the wall pass's half-cell offset cleared (1.4° at most); the hysteresis report gains the angles at a pushed droplet's front and back and the vapor's wind; the app's pushed scene pushes from the vapor's density. The wall rule unchanged |
| 6a | Does a bubble last, measured: the still-bubble validation suite. Sealed in liquid a bubble holds only with about 2% of the box or more, 1% at 32 cells (3 diameters across: 20 to 32 cells hold; 6 across: none); under a free surface every bubble from 12 to 64 cells is gone in 75 to 950 steps at viscosity 0.1, and 12 to 32 cells as fast at 0.05 and 0.02; no change to the simulation |
| 7a | Heat conduction: the finite-difference temperature update conducts heat across each cell's faces, differently through liquid and vapor, with walls held at a temperature or insulating, and holds temperatures less a reference so float32 does not stall slow conduction (a settled slab of liquid 9% off without it, 0.13% with). The conduction validation suite: slabs and liquid-vapor layers within 0.2% of exact solutions, a closed box's heat kept to 2×10⁻⁸. Found: explicit Euler cannot follow flow faster than about 0.038 cells a step in the papers' liquid. The fluid does not yet feel the temperature. Step 7 split into 7a–7d |
| Guard | Before step 7: a guard on the validation numbers. Each suite keeps the marked numbers of its last approved run (`tests/validation/approved/`) and fails when an error is more than twice as large; the report pages show old against new and say the pass marks are approved. No change to the simulation |
| K1a | Kettle's fluid: a conservative Allen-Cahn phase-field model of a liquid and a gas that do not mix (density ratio 100) on two D3Q19 lattices, with a weighted collision, and the app's pool scene, five bubbles rising and bursting under gravity, surface tension and viscosity sliders. Liquid volume within 0.007% over 50,000 steps; bubbles of 8 to 12 cells keep their volume within 1% alone, 5% together; speed 460 to 640 steps a second, not settled. Kept (owner, 2026-12-18) |
| Faster run | Before step 7: a faster validation run. A run skips each suite whose files (imports followed through, shaders, approved numbers) are unchanged since it last passed on that machine; suites can run side by side; `scripts/validate-remote.sh` runs them on the RTX 4090 from the Mac and brings back pages and numbers. The RTX 4090 is the reference machine for the approved numbers and the report (owner, 2026-12-18). No change to the simulation |

## Batch-end checks

One line per check: when, what it covered, how many points came back and where each went.
| 7b1 | The fluid feels its temperature: the pressure of each cell from its own temperature (the full Peng-Robinson α(T) on the GPU, with the reference added back), the flow and the temperature made together and stepped in turn from one solid map (`createHeatedFluid`), hysteresis walls holding a density in place of ψ, and the kernels' `Params` filled by member name against a test; the pressure-and-temperature validation suite (saturation pressure within 0.91% from 0.80 to 0.95 Tc; density between a hot and a cold wall within 0.58%). Step 7b split into 7b1 and 7b2 |
