# Research

Background for the simulation: what exists, how the literature does each part, and how it is
tested.

| File | What it holds |
|---|---|
| [prior-art.md](prior-art.md) | Similar projects and code, and what can be borrowed |
| [methods.md](methods.md) | How published work builds each part of the physics, with its parameters |
| [validation.md](validation.md) | Published benchmarks and proposed pass marks for each step |
| [build-order.md](build-order.md) | The proposed order of work, each step with its tests |
| `papers/` | PDFs of the papers below, kept locally: git ignores the folder, since most papers may not be redistributed |

## Papers

Free versions exist for most. The ones marked **paywalled** need a copy from a library or the
publisher; the ones marked **manual** are free but behind a browser check, so they are fetched by
hand in a browser. Suggested file name in `papers/` in brackets.

### Core

1. Li, Luo, Kang, He, Chen, Liu, "Lattice Boltzmann methods for multiphase flow and phase-change
   heat transfer", Prog. Energy Combust. Sci. 52, 62 (2016). arXiv 1508.00940. [`li2016-review.pdf`]
2. Fei, Yang, Chen, Mo, Luo, "Mesoscopic simulation of three-dimensional pool boiling based on a
   phase-change cascaded lattice Boltzmann method", Phys. Fluids 32, 103312 (2020).
   doi 10.1063/5.0023639. **Paywalled.** [`fei2020-pool-boiling.pdf`]
3. Li, Luo, Li, "Lattice Boltzmann modeling of multiphase flows at large density ratio with an
   improved pseudopotential model", Phys. Rev. E 87, 053301 (2013). arXiv 1211.6932. [`li2013-forcing.pdf`]
4. Li, Luo, "Achieving tunable surface tension in the pseudopotential lattice Boltzmann modeling
   of multiphase flows", Phys. Rev. E 88, 053307 (2013). arXiv 1306.6445. [`li2013-surface-tension.pdf`]
5. Li, Yu, Luo, "Improved three-dimensional thermal multiphase lattice Boltzmann model for
   liquid-vapor phase change", Phys. Rev. E (2022). arXiv 2201.06039. [`li2022-3d-thermal.pdf`]
6. Li, Kang, Francois, He, Luo, "Lattice Boltzmann modeling of boiling heat transfer: the boiling
   curve and the effects of wettability", Int. J. Heat Mass Transfer 85, 787 (2015).
   arXiv 1501.03857. [`li2015-boiling-curve.pdf`]
7. Fei, Luo, Li, "Three-dimensional cascaded lattice Boltzmann method: improved implementation
   and consistent forcing scheme", Phys. Rev. E 97, 053309 (2018). arXiv 1801.04586. [`fei2018-cascaded-3d.pdf`]

### Per step

8. Li, Yu, Wen, "How does boiling occur in lattice Boltzmann simulations?", Phys. Fluids 32,
   093306 (2020). arXiv 2005.07326. (step 3) [`li2020-boiling-onset.pdf`]
9. Yang et al., "Effects of hysteresis window on contact angle hysteresis behaviour at large Bond
   number", J. Colloid Interface Sci. 566, 327 (2020). doi 10.1016/j.jcis.2020.01.042. Accepted
   manuscript on UCL Discovery. **Manual.** (step 2) [`yang2020-hysteresis.pdf`]
10. Wang, Huang, Lu, "Scheme for contact angle and its hysteresis in a multiphase lattice
    Boltzmann method", Phys. Rev. E 87, 013301 (2013). doi 10.1103/PhysRevE.87.013301. **Paywalled.** (step 2) [`wang2013-hysteresis.pdf`]
11. Qin, Zhao, Kang, Derome, Carmeliet, "Lattice Boltzmann modeling of drying of porous media
    considering contact angle hysteresis", Transp. Porous Media 140, 395 (2021). Open access. **Manual.**
    (step 2) [`qin2021-hysteresis.pdf`]
12. Peng, Ayala, Ayala, "A thermodynamically consistent pseudo-potential lattice Boltzmann model
    for multi-component, multiphase, partially miscible mixtures", J. Comput. Phys. 429, 110018
    (2021). arXiv 1909.12390. (step 5) [`peng2021-mixtures.pdf`]
13. Soomro, Ayala, "A fugacity-based lattice Boltzmann method for multicomponent multiphase
    systems", Phys. Rev. E 107, 015304 (2023). arXiv 2212.10680. (step 5) [`soomro2023-fugacity.pdf`]
14. Bhaga, Weber, "Bubbles in viscous liquids: shapes, wakes and velocities", J. Fluid Mech.
    105, 61 (1981). **Paywalled.** (step 4) [`bhaga1981-bubbles.pdf`]

### Engineering and performance

15. Lehmann, "Esoteric Pull and Esoteric Push: two simple in-place streaming schemes for the
    lattice Boltzmann method on GPUs", Computation 10(6), 92 (2022). Open access. (step 0) [`lehmann2022-esoteric-pull.pdf`]
16. Gabbana et al., "Multi-GPU porting of a phase-change cascaded LBM for 3D pool boiling",
    Procedia Comput. Sci. (2025). doi 10.1016/j.procs.2025.08.232. Open access. **Manual.** [`gabbana2025-gpu-boiling.pdf`]
17. Hosseini, Karlin, "Lattice Boltzmann for non-ideal fluids: fundamentals and
    practice", Physics Reports (2023). arXiv 2301.02011. Broad review. [`hosseini2023-review.pdf`]

Book for the bubble regimes: Clift, Grace & Weber, *Bubbles, Drops, and Particles* (1978;
Dover reprint 2005).
