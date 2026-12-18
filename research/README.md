# Research

Background for the simulation: what exists, how the literature does each part, and how it is
tested.

| File | What it holds |
|---|---|
| [prior-art.md](prior-art.md) | Similar projects and code, and what can be borrowed |
| [methods.md](methods.md) | How published work builds each part of the physics, with its parameters |
| [validation.md](validation.md) | Published benchmarks and proposed pass marks for each step |
| [../docs/plan.md](../docs/plan.md) | The build plan that this research led to |
| `papers/` | PDFs of the papers below, kept locally: git ignores the folder, since most papers may not be redistributed |

## Papers

The file name in `papers/` is in brackets.

Full citations checked against Crossref (December 2026). "Have" means the PDF is in `papers/`.

### Core

1. Q. Li, K. H. Luo, Q. J. Kang, Y. L. He, Q. Chen, Q. Liu, "Lattice Boltzmann methods for
   multiphase flow and phase-change heat transfer", Prog. Energy Combust. Sci. 52, 62–105 (2016).
   doi 10.1016/j.pecs.2015.10.001; arXiv 1508.00940. Have. [`li2016-review.pdf`]
2. L. Fei, J. Yang, Y. Chen, H. Mo, K. H. Luo, "Mesoscopic simulation of three-dimensional pool
   boiling based on a phase-change cascaded lattice Boltzmann method", Phys. Fluids 32, 103312
   (2020). doi 10.1063/5.0023639. Paywalled. Have. [`fei2020-pool-boiling.pdf`]
3. Q. Li, K. H. Luo, X. J. Li, "Lattice Boltzmann modeling of multiphase flows at large density
   ratio with an improved pseudopotential model", Phys. Rev. E 87, 053301 (2013).
   doi 10.1103/PhysRevE.87.053301; arXiv 1211.6932. Have. [`li2013-forcing.pdf`]
4. Q. Li, K. H. Luo, "Achieving tunable surface tension in the pseudopotential lattice Boltzmann
   modeling of multiphase flows", Phys. Rev. E 88, 053307 (2013). doi 10.1103/PhysRevE.88.053307;
   arXiv 1306.6445. Have. [`li2013-surface-tension.pdf`]
5. Q. Li, Y. Yu, K. H. Luo, "Improved three-dimensional thermal multiphase lattice Boltzmann
   model for liquid-vapor phase change", Phys. Rev. E 105, 025308 (2022).
   doi 10.1103/PhysRevE.105.025308; arXiv 2201.06039. Have. [`li2022-3d-thermal.pdf`]
6. Q. Li, Q. J. Kang, M. M. Francois, Y. L. He, K. H. Luo, "Lattice Boltzmann modeling of boiling
   heat transfer: The boiling curve and the effects of wettability", Int. J. Heat Mass Transfer
   85, 787–796 (2015). doi 10.1016/j.ijheatmasstransfer.2015.01.136; arXiv 1501.03857. Have.
   [`li2015-boiling-curve.pdf`]
7. L. Fei, K. H. Luo, Q. Li, "Three-dimensional cascaded lattice Boltzmann method: Improved
   implementation and consistent forcing scheme", Phys. Rev. E 97, 053309 (2018).
   doi 10.1103/PhysRevE.97.053309; arXiv 1801.04586. Have. [`fei2018-cascaded-3d.pdf`]

### Per step

8. Q. Li, Y. Yu, Z. X. Wen, "How does boiling occur in lattice Boltzmann simulations?", Phys.
   Fluids 32, 093306 (2020). doi 10.1063/5.0015491; arXiv 2005.07326. (step 3) Have.
   [`li2020-boiling-onset.pdf`]
9. Yang et al., "Effects of hysteresis window on contact angle hysteresis behaviour at large Bond
   number", J. Colloid Interface Sci. 566, 327–337 (2020). doi 10.1016/j.jcis.2020.01.042.
   Accepted manuscript on UCL Discovery, behind a browser check. (step 2) **Missing.**
   [`yang2020-hysteresis.pdf`]
10. L. Wang, H.-B. Huang, X.-Y. Lu, "Scheme for contact angle and its hysteresis in a multiphase
    lattice Boltzmann method", Phys. Rev. E 87, 013301 (2013). doi 10.1103/PhysRevE.87.013301.
    Paywalled. (step 2) Have. [`wang2013-hysteresis.pdf`]
11. Qin, Zhao, Kang, Derome, Carmeliet, "Lattice Boltzmann modeling of drying of porous
    media considering contact angle hysteresis", Transp. Porous Media 140, 395–420 (2021).
    doi 10.1007/s11242-021-01644-9. Open access. (step 2) Have. [`qin2021-hysteresis.pdf`]
12. C. Peng, L. F. Ayala, O. M. Ayala, "A thermodynamically consistent pseudo-potential lattice
    Boltzmann model for multi-component, multiphase, partially miscible mixtures", J. Comput.
    Phys. 429, 110018 (2021). doi 10.1016/j.jcp.2020.110018; arXiv 1909.12390. (step 5) Have.
    [`peng2021-mixtures.pdf`]
13. M. Soomro, L. F. Ayala, C. Peng, O. M. Ayala, "Fugacity-based lattice Boltzmann method for
    multicomponent multiphase systems", Phys. Rev. E 107, 015304 (2023).
    doi 10.1103/PhysRevE.107.015304; arXiv 2212.10680 (the preprint lists Soomro and Ayala only).
    (step 5) Have, preprint. [`soomro2023-fugacity.pdf`]
14. D. Bhaga, M. E. Weber, "Bubbles in viscous liquids: shapes, wakes and velocities", J. Fluid
    Mech. 105, 61–85 (1981). doi 10.1017/S002211208100311X. Paywalled. (step 4) Have.
    [`bhaga1981-bubbles.pdf`]

### Engineering and performance

15. M. Lehmann, "Esoteric Pull and Esoteric Push: Two simple in-place streaming schemes for the
    lattice Boltzmann method on GPUs", Computation 10(6), 92 (2022).
    doi 10.3390/computation10060092. Open access. (step 0) Have. [`lehmann2022-esoteric-pull.pdf`]
16. Gabbana, Fei, de Wit, Wang, Livescu, Toschi, "Multi-GPU porting of a phase-change
    cascaded lattice Boltzmann method for three-dimensional pool boiling simulations", Procedia
    Comput. Sci. 267, 52–61 (2025). doi 10.1016/j.procs.2025.08.232. Open access. Have.
    [`gabbana2025-gpu-boiling.pdf`]
17. S. A. Hosseini, I. V. Karlin, "Lattice Boltzmann for non-ideal fluids: Fundamentals and
    practice", Physics Reports 1030, 1–137 (2023). doi 10.1016/j.physrep.2023.07.003;
    arXiv 2301.02011. Have, preprint. [`hosseini2023-review.pdf`]
18. S. Zhang, J. Li, Q. Zhu, K. Wu, Z. Chen, Z. Wang, "Simulation of droplet dynamics in an
    inclined channel considering contact angle hysteresis using the cascade lattice Boltzmann
    method", Phys. Fluids 36, 012130 (2024). doi 10.1063/5.0185681. Paywalled. (step 5c: the
    hold rule, Sec. II C) Have. [`zhang2024-hysteresis.pdf`]

Book for the bubble regimes: Clift, Grace & Weber, *Bubbles, Drops, and Particles* (1978;
Dover reprint 2005).
