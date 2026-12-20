# Outside material

Where everything not written for this project comes from, and whether it is in the repository.

| Material | Source | Licence | In the repository? |
|---|---|---|---|
| Research papers (PDFs) | Publishers and arXiv; list in `research/README.md` | Varies; most may not be redistributed | No: kept locally in `research/papers/`, which git ignores |
| ["Qwantani Dusk 2 (Pure Sky)"](https://polyhaven.com/a/qwantani_dusk_2_puresky), photographed by Greg Zaal and processed by Jarod Guest, Poly Haven: a 360° HDR photograph of a sky at dusk with nothing on the ground, which lights the scene and is drawn behind it (chosen by the owner, 2026-12-19) | The 4096 × 2048 OpenEXR `.exr` from Poly Haven | CC0 (public domain) | Yes, converted: `src/render/qwantani_dusk_2_puresky.rgba16f` (2048 × 1024, 16-bit floats, 16.8 MB), written by `scripts/convert-studio.swift` |
| ["Boiler Room"](https://polyhaven.com/a/boiler_room) by Oliksiy Yakovlyev, Poly Haven: a 360° HDR photograph of a boiler room, which lit the scene for part of 2026-12-19 | The 4096 × 2048 OpenEXR `.exr` from Poly Haven | CC0 (public domain) | Yes, converted, no longer loaded: `src/render/boiler_room.rgba16f` (2048 × 1024, 16-bit floats, 16.8 MB) |
| ["Monochrome Studio 02"](https://polyhaven.com/a/monochrome_studio_02) by Grzegorz Wronkowski, Poly Haven: a 360° HDR photograph of a photo studio with tall strip lights, which lit the scene from step 5d until 2026-12-19 | The 2048 × 1024 Radiance `.hdr` from Poly Haven | CC0 (public domain) | Yes, converted, no longer loaded: `src/render/monochrome_studio_02.rgba16f` (1024 × 512, 16-bit floats, 4.2 MB) |
| ["Studio Small 09"](https://polyhaven.com/a/studio_small_09) by Sergej Majboroda, Poly Haven: a 360° HDR photograph of a small photo studio, which lit the liquid until step 5d | The 2048 × 1024 Radiance `.hdr` from Poly Haven | CC0 (public domain) | No longer: its converted file was deleted after step 5d (still in git history) |
| The studio's direction-to-image mapping and the choice of the PBR Neutral tone mapper | Lepine and Antikythera, dk-notice (the same owner) | MIT | Yes: rewritten in `src/render/studio.wgsl`, credited in its comments |
| The [Khronos PBR Neutral](https://github.com/KhronosGroup/ToneMapping/tree/main/PBR_Neutral) tone mapper | Khronos Group's reference code, © 2024 The Khronos Group, Inc. | [Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0) | Yes: the function, ported to WGSL in `src/render/studio.wgsl`, with Khronos's copyright and licence notice there |
| Ideas from FluidX3D (Esoteric Pull, 16-bit storage) | M. Lehmann's papers, e.g. Computation 10(6), 92 (2022) | Papers read; FluidX3D's code licence forbids reuse, so none of its code is used | No |

No libraries or fonts are used. The studio photograph is the only outside file, and the tone mapper's formula the only code written out from someone else's.
