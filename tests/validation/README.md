# Physics validation suites

Slow tests that compare the simulation with theory and published results, one file per area
(`<area>_test.js`). They run with `scripts/test.sh validation`, at the end of every step that
changes the physics, and write the report an engineer reviews. Their pass marks are in
`docs/plan.md`, each step's section. The first suites arrive in step 2.
