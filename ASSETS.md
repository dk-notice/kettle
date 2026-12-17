# Outside material

Where everything not written for this project comes from, and whether it is in the repository.

| Material | Source | Licence | In the repository? |
|---|---|---|---|
| Research papers (PDFs) | Publishers and arXiv; list in `research/README.md` | Varies; most may not be redistributed | No: kept locally in `research/papers/`, which git ignores |
| ["Studio Small 09"](https://polyhaven.com/a/studio_small_09) by Sergej Majboroda, Poly Haven: a 360° HDR photograph of a small photo studio, which lights the liquid | The 2048 × 1024 Radiance `.hdr` from Poly Haven | CC0 (public domain) | Yes, converted: `src/render/studio_small_09.rgba16f` (1024 × 512, 16-bit floats, 4.2 MB), written by `scripts/convert-studio.swift` |
| The studio's direction-to-image mapping, exposure (1.15), flat dark backdrop and the choice of the PBR Neutral tone mapper | Lepine and Antikythera, dk-notice (the same owner) | MIT | Yes: rewritten in `src/render/studio.wgsl`, credited in its comments |
| The [Khronos PBR Neutral](https://github.com/KhronosGroup/ToneMapping/tree/main/PBR_Neutral) tone mapper | Khronos Group's reference code | Apache 2.0 | Yes: the formula, ported to WGSL in `src/render/studio.wgsl`, credited there |
| Ideas from FluidX3D (Esoteric Pull, 16-bit storage) | M. Lehmann's papers, e.g. Computation 10(6), 92 (2022) | Papers read; FluidX3D's code licence forbids reuse, so none of its code is used | No |

No libraries or fonts are used. The studio photograph is the only outside file, and the tone mapper's formula the only code written out from someone else's.
