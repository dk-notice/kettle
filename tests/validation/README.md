# Physics validation suites

Slow tests that compare the simulation with theory and published results, one file per area
(`<area>_test.js`). They run with `scripts/test.sh validation` (only the suites whose files changed;
`--all` runs every one), and at the end of every step that changes the physics with
`scripts/validate-remote.sh` on the RTX 4090, the reference machine (`docs/howto.md`,
"Project-specific checks"). They write the report an engineer reviews. Their pass marks are in
`docs/testing.md`, "Opt-in tests" (from `docs/plan.md`, the step's section, while it is ahead). The
report is `docs/validation/`; how it is drawn, `docs/features/validation-report.md`.

Each suite hands `writeReport` the numbers that carry a pass mark. They are compared with the last
approved run's, in `approved/<page>.json`: a suite fails when one is more than twice as far off
(`approved.js`; `docs/features/validation-report.md`, "The guard"). The approved files change only
through `scripts/approve-validation.py --store`, with the owner's OK.
