# Prior art

What already exists that resembles this project, searched in December 2026. "Seen" means the page
or README was read; "snippet" means only a search result was seen.

## Bottom line

No published project combines these: a 3D pseudopotential (Shan-Chen type) multiphase lattice
Boltzmann method (LBM), in WebGPU or WebGL, with heat and phase change, running interactively.
Physics-driven distillation visualisation was not found at all. The pieces exist separately:

| Piece | Closest existing work |
|---|---|
| 3D LBM in WebGPU | single-phase wind tunnels (below) |
| Multiphase LBM in a browser | one 2D CPU (WASM) Shan-Chen demo |
| 3D pseudopotential pool boiling | Fei et al. 2020 and its GPU port (batch HPC, not interactive) |
| Fast GPU LBM memory tricks | FluidX3D (ideas only: its licence forbids reuse) |
| Rendering a simulated liquid | screen-space particle fluid renderers; no density-volume raymarcher found |

## LBM in WebGPU or WebGL

- **3d-lbm** (AndreaTorti-01), <https://github.com/AndreaTorti-01/3d-lbm>. D3Q19 in WGSL from
  TypeScript: structure-of-arrays layout, pull streaming with two buffers, collision fused with
  streaming, regularised BGK (TRT and Smagorinsky optional), raymarched volume rendering. No
  licence stated, no speed figures. Ideas: WGSL generated from constants with unrolled loops; a
  two-pass workgroup reduction for sums (WGSL has no float atomics); the author found TRT unstable
  on coarse 3D grids. Seen.
- **windsurf** (JorgeQuijano), <https://github.com/JorgeQuijano/windsurf>. Single-file D3Q19 wind
  tunnel with LES, WebGPU and WebGL2 paths. No licence, no grid size given. Seen.
- **Ventus** (Mrfaheem4), <https://github.com/Mrfaheem4/Ventus>. Pre-alpha WebGPU D3Q19 wind
  tunnel, MIT. Notes that WebGPU cannot report free GPU memory reliably. Seen.
- **Turbulence-sim** (Wartets), <https://github.com/Wartets/Turbulence-sim>. 2D D2Q9 in C++ to
  WASM on the CPU, drawn with WebGL2, with Shan-Chen phase separation. The only browser multiphase
  LBM found. Snippet only.

All WebGPU LBM projects found are single-phase.

## GPU multiphase and boiling LBM (any API)

- **FluidX3D**, <https://github.com/ProjectPhysX/FluidX3D>. OpenCL. Free-surface (volume of
  fluid), a thermal D3Q7 extension, FP16 storage of distributions. No pseudopotential multiphase
  or boiling. **Licence:** non-commercial, modified versions must publish source, and training AI
  on the code is prohibited, so this project takes ideas from its papers only, never code.
  Published D3Q19 speeds in million lattice updates per second (MLUPS), FP32 / FP16S / FP16C:
  RTX 4090 5624 / 11091 / 11496; M2 Max 2405 / 4641 / 2444. FP16C is slow on Apple GPUs. Seen.
- **Esoteric Pull**: M. Lehmann, "Esoteric Pull and Esoteric Push", Computation 10(6):92 (2022),
  <https://mdpi.com/2079-3197/10/6/92>, open access. Streaming in place in one buffer: half the
  memory of two buffers.
- **Gabbana, Fei, de Wit, Wang, Livescu, Toschi**, "Multi-GPU porting of a phase-change cascaded
  LBM for 3D pool boiling", Procedia Computer Science 267 (2025), CC BY,
  <https://sfera.unife.it/retrieve/39d248b6-b58b-4531-8e53-3ec6a2ea06b4/main.pdf>. The same
  physics as this project, as a batch OpenACC code. Code release not confirmed. Companion paper:
  arXiv 2509.14042 (transition boiling hysteresis).
- **G. Liu**, PhD thesis, University of Luxembourg (2025): MRT pseudopotential with
  Peng-Robinson, validated on boiling,
  <https://orbilu.uni.lu/bitstream/10993/66708/1/Thesis_Guanchen_LIU__20251208.pdf>.
- **Sailfish** (CUDA/OpenCL, LGPLv3, arXiv 1311.2404): Shan-Chen and free-energy models; old but
  readable.

## Physics-driven boiling or distillation in real time

- A Unity GPU SPH boiling framework (49 fps, 148k particles) with nucleation sites as input:
  bubbles partly scripted. Snippet only.
- chromaglass (jstevoh) PR #514: WebGPU boiling with latent heat on a 2D grid, bubbles as volume
  sources rather than an emergent interface. Seen.
- No real-time distillation column simulation found.

## Rendering a simulated liquid

- **WebGPU-Ocean / WaterBall** (matsuoka-601), MIT, with Codrops write-ups (2025): screen-space
  fluid rendering of particles, Beer-Lambert absorption from thickness.
- Evan Wallace's WebGL water and forks: Schlick Fresnel and Beer-Lambert tint on a heightfield.
- No WebGPU project found that raymarches a density field with refraction. The plan here: step
  along each ray to the iso-surface where density is midway between liquid and vapor, take the
  normal from the density gradient, apply Schlick Fresnel, follow the refracted ray with
  Beer-Lambert absorption, and look up the studio environment.

## WebGPU notes for speed

- LBM speed is limited by memory bandwidth. The pseudopotential force needs a second pass over
  neighbours and the temperature field adds more traffic, so expect well below FluidX3D's
  figures. To be measured (build step 0).
- FP16 storage without the optional `shader-f16` feature: WGSL's `pack2x16float` /
  `unpack2x16float` store halves while all arithmetic stays FP32. Multiphase results must be
  re-validated with it; keep an FP32 switch.
- `shader-f16` and `timestamp-query` are optional features: check `adapter.features` at run time
  in each browser and in Deno.
