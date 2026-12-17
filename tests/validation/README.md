# Physics validation suites

Slow tests that compare the simulation with theory and published results, one file per area
(`<area>_test.js`). They run with `scripts/test.sh validation`, at the end of every step that
changes the physics, and write the report an engineer reviews. Their pass marks are in
`docs/testing.md`, "Opt-in tests" (from `docs/plan.md`, the step's section, while it is ahead). The
report is `docs/validation/`; how it is drawn, `docs/features/validation-report.md`.
