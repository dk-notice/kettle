# Research

Background for the simulation: what exists, how the literature does each part, and how it is
tested.

| File | What it holds |
|---|---|
| [prior-art.md](prior-art.md) | Similar projects and code, and what can be borrowed |
| [methods.md](methods.md) | How published work builds each part of the physics, with its parameters |
| [phase-field.md](phase-field.md) | The phase-field model for Kettle Fun, the visual engine: equations, published settings, limits |
| [validation.md](validation.md) | Published benchmarks and proposed pass marks for each step |
| [phase-change-papers.md](phase-change-papers.md) | What papers 37 to 42, and the older ones read again, say about Kettle Lab's measured limits |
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

### Kettle Fun (phase field)

Gathered 2026-12-18 for [phase-field.md](phase-field.md). "Open" was read online and is not
in `papers/`.

19. M. Holzer, M. Bauer, H. Köstler, U. Rüde, "Highly efficient lattice Boltzmann multiphase
    simulations of immiscible fluids at high-density ratios on CPUs and GPUs through code
    generation", Int. J. High Perform. Comput. Appl. 35 (2021). doi 10.1177/10943420211016525;
    arXiv 2012.06144. Open.
20. M. Holzer, T. Mitchell, C. R. Leonardi, U. Rüde, J. Comput. Phys. (2024); arXiv 2401.03041.
    Open.
21. T. Mitchell, C. Leonardi, M. Firouzi, B. Towler, 21st Australasian Fluid Mechanics
    Conference (2018), contribution 591. Open.
22. Begmohammadi, Haghani-Hassan-Abadi, Fakhari, Bolster, Phys. Rev. E 102, 023305 (2020).
    doi 10.1103/PhysRevE.102.023305. Open (par.nsf.gov).
23. Hajabdollahi, Premnath, Welch, J. Comput. Phys. 425, 109893 (2021).
    doi 10.1016/j.jcp.2020.109893; arXiv 1909.04166. Open.
24. Schwarzmeier, Holzer, Mitchell, Lehmann, Häusl, Rüde, "Comparison of free-surface and
    conservative Allen-Cahn phase-field lattice Boltzmann method", J. Comput. Phys. 473, 111753
    (2023). doi 10.1016/j.jcp.2022.111753; arXiv 2206.11637. Open.
25. Liang, Xu, Chen, Wang, Chai, Shi, Phys. Rev. E 97, 033309 (2018).
    doi 10.1103/PhysRevE.97.033309; arXiv 1710.09541. Open.
26. P. Yue, C. Zhou, J. J. Feng, "Spontaneous shrinkage of drops and mass conservation in
    phase-field simulations", J. Comput. Phys. 223, 1–9 (2007). doi 10.1016/j.jcp.2006.11.020.
    Open (author's page).
27. Mirjalili, Ivey, Mani, J. Comput. Phys. (2020). doi 10.1016/j.jcp.2019.109006;
    arXiv 1803.01262. Open.
28. Lehmann, Krause, Amati, Sega, Harting, Gekle, "Accuracy and performance of the lattice
    Boltzmann method with 64-bit, 32-bit, and customized 16-bit number formats", Phys. Rev. E
    106, 015308 (2022). arXiv 2112.08926. Have, preprint.
    [`lehmann2022-number-formats.pdf`]
29. Sharaf, Premlata, Tripathi, Karri, Sahu, Phys. Fluids 29 (2017). doi 10.1063/1.5006726;
    arXiv 1810.08757. Open.
30. Preprints, open: arXiv 2511.11360 (a comparison of phase-field lattice Boltzmann models),
    2602.03065 (a volume correction), 2607.25444 (wetting), 2501.00846, 2505.01126 and
    2609.09160 (finite-difference phase field on GPUs), 2603.17481 (bubble swarms),
    2101.06769 (Hosseini et al., cumulant), comp-gas/9401004 (Hou et al., Smagorinsky).
31. A. Fakhari, T. Mitchell, C. Leonardi, D. Bolster, "Improved locality of the phase-field
    lattice-Boltzmann model for immiscible fluids at high density ratios", Phys. Rev. E 96,
    053301 (2017). doi 10.1103/PhysRevE.96.053301. Have, accepted manuscript.
    [`fakhari2017-improved-locality.pdf`]
32. T. Mitchell, C. Leonardi, A. Fakhari, "Development of a three-dimensional phase-field
    lattice Boltzmann method for the study of immiscible fluids at high density ratios", Int. J.
    Multiphase Flow 107, 1–15 (2018). doi 10.1016/j.ijmultiphaseflow.2018.05.004. Have,
    accepted manuscript. [`mitchell2018-3d-phase-field.pdf`]
33. G. Gruszczyński, T. Mitchell, C. Leonardi, Ł. Łaniewski-Wołłk, T. Barber, "A cascaded
    phase-field lattice Boltzmann model for the simulation of incompressible, immiscible fluids
    with high density contrast", Comput. Math. Appl. 79(4), 1049–1071 (2020).
    doi 10.1016/j.camwa.2019.08.018. Paywalled. Have.
    [`gruszczynski2020-cascaded-phase-field.pdf`]
34. A. Fakhari, M. Geier, D. Bolster, "A simple phase-field model for interface tracking in
    three dimensions", Comput. Math. Appl. 78, 1154–1165 (2019).
    doi 10.1016/j.camwa.2016.08.021. Have. [`fakhari2019-3d-interface-tracking.pdf`]
35. T. Mitchell, M. Holzer, C. Schwarzmeier, M. Bauer, U. Rüde, C. Leonardi, "Stability
    assessment of the phase-field lattice Boltzmann model and its application to Taylor bubbles
    in annular piping geometries", Phys. Fluids 33, 083325 (2021). doi 10.1063/5.0061694. Have.
    [`mitchell2021-stability.pdf`]
36. M. K. Tripathi, K. C. Sahu, R. Govindarajan, "Dynamics of an initially spherical bubble
    rising in quiescent liquid", Nat. Commun. 6, 6268 (2015). doi 10.1038/ncomms7268. Open
    access. Have, without its supplementary information. [`tripathi2015-bubble-regimes.pdf`]

Book for the bubble regimes: Clift, Grace & Weber, *Bubbles, Drops, and Particles* (1978;
Dover reprint 2005).

### The latent heat at a curved surface

Gathered 2026-12-19, after step 7c3 found that on a droplet the latent-heat term takes up less
heat than the evaporation needs ([evaporation report](../docs/validation/evaporation.md)). Found
by a search of titles and abstracts. All six are read: none closes the shortfall
([phase-change-papers.md](phase-change-papers.md), which also lists the papers to fetch next).

37. H. He, L. Wang, X. Yang, Y. Zhao, "Multiple-relaxation-time total enthalpy lattice Boltzmann
    model for liquid-vapor phase change", arXiv 2610.36575 (27 October 2026). Preprint, not in
    Crossref. Its energy equation has no source term in the velocity's divergence. Have. [`he2026-total-enthalpy.pdf`]
38. L. Wang, J. Huang, K. He, "Thermal lattice Boltzmann model for liquid-vapor phase change",
    Phys. Rev. E 106, 055308 (2022). doi 10.1103/PhysRevE.106.055308; arXiv 2205.00686 (as "A
    new thermal lattice Boltzmann model for liquid-vapor phase change"). Have, preprint.
    [`wang2022-new-thermal.pdf`]
39. J. Huang, L. Wang, K. He, C. Huang, "An efficient thermal lattice Boltzmann method for
    simulating three-dimensional liquid-vapor phase change", Comput. Fluids 273, 106214 (2024).
    doi 10.1016/j.compfluid.2024.106214; arXiv 2206.00946. Have, preprint.
    [`huang2022-3d-thermal.pdf`]
40. Q. Li, J. Y. Huang, Q. J. Kang, "On the temperature equation in a phase change
    pseudopotential lattice Boltzmann model", Int. J. Heat Mass Transfer 127, 1112–1113 (2018).
    doi 10.1016/j.ijheatmasstransfer.2018.07.139. A technical note on paper 41. Have, accepted
    manuscript (Los Alamos, LA-UR-18-24369). [`li2018-temperature-equation.pdf`]
41. W. Gong, Y. Y. Yan, S. Chen, E. Wright, "A modified phase change pseudopotential lattice
    Boltzmann model", Int. J. Heat Mass Transfer 125, 323–329 (2018).
    doi 10.1016/j.ijheatmasstransfer.2018.04.090. Have, accepted manuscript.
    [`gong2018-modified-phase-change.pdf`]
42. Q. Li, P. Zhou, H. J. Yan, "Improved thermal lattice Boltzmann model for simulation of
    liquid-vapor phase change", Phys. Rev. E 96, 063303 (2017). doi 10.1103/PhysRevE.96.063303;
    arXiv 1709.04400. The 2D forerunner of paper 5. Have, preprint.
    [`li2017-improved-thermal.pdf`]

### Wetting, condensation and methods

Gathered 2026-12-19 and read in full, except 47 (and 28, above), read in their key sections only.
Papers 43, 44 and 47 were checked against Crossref; 48 and 49 could not be, and the rest are as the
papers give them. What they say is in [phase-change-papers.md](phase-change-papers.md).

43. Q. Li, K. H. Luo, Q. J. Kang, Q. Chen, "Contact angles in the pseudopotential lattice
    Boltzmann modeling of wetting", Phys. Rev. E 90, 053301 (2014).
    doi 10.1103/PhysRevE.90.053301; arXiv 1410.2569v2. Have, preprint.
    [`li2014-contact-angle.pdf`]
44. Q. Li, Y. Yu, K. H. Luo, "Implementation of contact angles in the pseudopotential lattice
    Boltzmann simulations with curved boundaries", Phys. Rev. E 100, 053313 (2019).
    doi 10.1103/PhysRevE.100.053313; arXiv 1908.04443v3. Have, preprint.
    [`li2019-contact-angle-curved.pdf`]
45. D. Wang, G. Lin, "Numerical Stability and Accuracy of Contact Angle Schemes in
    Pseudopotential Lattice Boltzmann Model for Simulating Static Wetting and Dynamic Wetting",
    CMES 137(1) (2023). doi 10.32604/cmes.2023.027280. Open access. Its abstract recommends the
    geometric scheme, which this project uses. Have. [`wang2023-contact-angle-schemes.pdf`]
46. W. Zhao, Y. Gao, R. Li, S. Qiu, Y. Zhang, B. Xu, "Hybrid phase-change lattice Boltzmann
    simulation of vapor condensation on vertical subcooled walls", ASME J. Heat Transfer 142(4),
    044503 (2020). doi 10.1115/1.4046304. The one closest to the kettle's roof. Have.
    [`zhao2020-vapor-condensation.pdf`]
47. M. Geier, M. Schönherr, A. Pasquali, M. Krafczyk, "The cumulant lattice Boltzmann equation
    in three dimensions: Theory and validation", Comput. Math. Appl. 70, 507–547 (2015).
    doi 10.1016/j.camwa.2015.05.001. Have.
    [`geier2015-cumulant.pdf`]
48. P. Bailey, J. Myre, S. D. C. Walsh, D. J. Lilja, M. O. Saar, "Accelerating Lattice Boltzmann
    Fluid Flow Simulations Using Graphics Processors" (the A-A in-place streaming pattern). The
    file dates from March 2009; where it appeared is not in it. Have. [`bailey2009-gpu-lbm.pdf`]
49. H. Xu, Y. Wang, "Lattice Boltzmann Simulation of Droplet Collisions at Various Angles in the
    Presence of a Non-Condensable Gas", SSRN 4828790 (2024, from the file's date). Preprint, not
    peer reviewed. Peng-Robinson water and an ideal gas. Have. [`xu2024-droplet-collisions.pdf`]
50. F. Peng, S. Zhang, K. Wu, "Study on Spontaneous Capillary Imbibition in Irregular Geometries
    Using the Lattice Boltzmann Approach", Processes 13, 3527 (2025). doi 10.3390/pr13113527.
    Open access. Have. [`peng2025-capillary-imbibition.pdf`]
51. J. N. Weinmiller, "Multiphase flow in micro-thrusters: using lattice Boltzmann modeling",
    MSc thesis, TU Delft (2021).
    <https://resolver.tudelft.nl/uuid:1ae02b2d-fa0b-485c-a8b4-cb08afd0ff3e>. Read, its text in full
    ([phase-change-papers.md](phase-change-papers.md)). Its code is the OpenLB extension in
    [methods.md](methods.md). Have. [`weinmiller2021-micro-thrusters-thesis.pdf`]

### How boiling starts, and energy

Gathered 2026-12-19. Paper 52 was read for how its boiling starts (step 8c2); the other two are not
read yet.

52. R. Zhang, H. Chen, "Lattice Boltzmann method for simulations of liquid-vapor thermal flows",
    Phys. Rev. E 67, 066711 (2003). doi 10.1103/PhysRevE.67.066711; arXiv physics/0210054. Li et al.
    2015 take their starting disturbances from it. Have, preprint. [`0210054v1.pdf`]
53. R. Huang, H. Wu, N. A. Adams, "Mesoscopic lattice Boltzmann modeling of the liquid-vapor phase
    transition", Phys. Rev. Lett. 126, 244501 (2021). doi 10.1103/PhysRevLett.126.244501;
    arXiv 2106.01557. Have, preprint. [`2106.01557v1.pdf`]
54. Q. Li, K. H. Luo, "Thermodynamic consistency of the pseudopotential lattice Boltzmann model for
    simulating liquid-vapor flows", Appl. Therm. Eng. 72, 56–61 (2014).
    doi 10.1016/j.applthermaleng.2014.03.030. Have. [`1-s2.0-S1359431114002051-main.pdf`]
