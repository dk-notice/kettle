# Features

<!-- template:start intro -->
One page per feature. Every page has the same sections (copy [_template.md](_template.md)):

- **What it does**, with a picture or an example where one helps
- **How to use it**: a short walk-through
- **How it works**: the idea, in a few paragraphs
- **Files**: where the code is, and the tests that guard it
- **Known limits**: what it doesn't do, and what isn't verified
- **Decisions**: the choices a later change could undo by mistake, each with its reason and the
  step that made it

For the terms and how the code is laid out, see [how-it-works.md](../how-it-works.md).
<!-- template:end intro -->

## The pages

| Page | Covers |
|---|---|
| [collide-and-stream.md](collide-and-stream.md) | The D3Q19 collide-and-stream kernels, two-buffer and Esoteric Pull, with the cascaded or BGK collision, the pseudopotential force and an external force, and their CPU copy |
| [liquid-vapor-force.md](liquid-vapor-force.md) | The pseudopotential force built from the Peng-Robinson equation of state, with the term that brings the liquid and vapor densities to the Maxwell construction's |
| [walls-and-gravity.md](walls-and-gravity.md) | Solid cells with bounce-back, and gravity as buoyancy |
| [contact-angle.md](contact-angle.md) | The angle at which a liquid-vapor surface meets a wall, set per solid cell by the geometric wetting condition, with or without a hysteresis window |
| [temperature.md](temperature.md) | The temperature update, as a finite-difference field or a D3Q7 lattice, and its CPU copy |
| [heated-fluid.md](heated-fluid.md) | The fluid feeling its temperature: the pressure of each cell from its own temperature, with the flow and the temperature stepped in turn |
| [renderer.md](renderer.md) | The renderer: raymarching the simulated density and walls, the glass look with glass and steel walls, the studio, the orbit camera, the debug views |
| [app.md](app.md) | The app page and its scenes: the kettle it opens on, a stretched blob that pulls itself round, droplets on a floor at three contact angles, one pushed along a floor with hysteresis, the glass column with a steel block, and Kettle Fun's two pools, live |
| [kettle.md](kettle.md) | The kettle: a pool over a hot block in a sealed column, where vapor forms by itself, leaves the block as a bubble, condenses on a sloped roof and runs back to the pool through a side pocket |
| [benchmark.md](benchmark.md) | The benchmark page, the headless benchmark and the local server |
| [real-speed.md](real-speed.md) | The real-speed table: how close a full step comes to real speed, per grid and cell size |
| [equation-of-state.md](equation-of-state.md) | The Peng-Robinson equation of state and the Maxwell construction: coexisting liquid and vapor densities, on the CPU |
| [phase-field.md](phase-field.md) | Kettle Fun's fluid, an experiment: a liquid and a gas that do not mix (a phase-field model), and the pool scene with rising bubbles |
| [particle-bubbles.md](particle-bubbles.md) | Kettle Fun's small bubbles, an experiment: bubbles too small for the grid, simulated as points with a radius that form on a hot plate, grow and shrink by heat, rise, push the liquid, merge and burst, and the boiling pool scene |
| [liquid-heat.md](liquid-heat.md) | The temperature of Kettle Fun's liquid: carried by the flow, conducted, taken in from the hot plate and given up to the bubbles |
| [validation-report.md](validation-report.md) | The physics validation suites and the report they write for the reviewing engineer |
