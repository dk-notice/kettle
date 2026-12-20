# Kettle

A sealed glass column, simulated in 3D in real time in the browser. A heated metal block at the
bottom boils a pool of liquid, vapor bubbles rise through it, perforated trays sit above, a cold
plate at the top condenses the vapor, and the condensate runs into a side pocket. Nothing is
drawn or scripted: the liquid surface, the bubbles and the condensate all come out of the simulated
fluid, and the picture is a raymarch of its density.

The fluid is a **model fluid**, not water: a Peng-Robinson fluid in lattice units, chosen so the
simulation stays stable and fast. Its liquid is about 17 times denser than its vapor (water's is
about 1600), it is thicker than water, and its bubbles are centimetres across.

**Status:** being built. The app page opens on the kettle: a pool over a hot block boils by
itself: vapor grows on the block, pinches off as one
large bubble and rises, while vapor condensing on a sloped roof runs into a side pocket and spills
back into the pool ([docs/features/kettle.md](docs/features/kettle.md)). It runs in slow motion,
and the page says how slow: about 8% of real speed on an Apple M4 Max. The fluid is drawn as
clear glass lit by a photograph of a sky at dusk, in a picture that fills the window. Its other Kettle Lab scenes: a stretched droplet in its vapor that surface tension pulls round, a droplet on a
glass floor that spreads or beads up to the contact angle chosen, or that clings to the floor until
pushed hard enough, and a sealed glass column with a steel block, whose droplets cling to the
glass until a gravity slider makes them run down it.
A benchmark page times the simulation's kernels on the GPU and shows how close they come to real
speed (a few percent on an Apple M4 Max, for a grid big enough to boil in), and the
[validation report](docs/validation/README.md) checks the physics against exact answers. The plan is in [docs/plan.md](docs/plan.md).

**Try it:** <https://dk-notice.github.io/kettle/> in Chrome on a computer with a recent GPU, or in Safari on an
iPhone. It shows the latest `main`.

## How it works, briefly

- **Lattice Boltzmann method (LBM):** the fluid is a 3D grid of cells, each holding 19 numbers for
  how much fluid moves in each lattice direction (D3Q19). Each time step, every cell relaxes those
  numbers towards equilibrium (collision, with the cascaded model) and passes them to its
  neighbours (streaming).
- **Pseudopotential multiphase:** cells attract their neighbours through a force derived from a
  real-gas equation of state, so the fluid separates into liquid and vapor on its own, with surface
  tension. Li's corrections keep the liquid and vapor densities right.
- **Heat and phase change:** a temperature field is carried with the flow; because the equation of
  state depends on temperature, liquid near the hot block boils and vapor at the cold lid condenses.
  Fluid that expands cools and fluid that is squeezed warms, so evaporating takes heat and
  condensing gives it back.
- **WebGPU:** the simulation runs in WGSL compute shaders and the picture in a WGSL fragment
  shader, with no libraries.

That engine is called **Kettle Lab**. A second one, **Kettle Fun**, is made to be watched rather than
measured: a liquid and a gas that do not mix, which can hold small bubbles
([docs/features/phase-field.md](docs/features/phase-field.md)), and small bubbles simulated as
particles ([docs/features/particle-bubbles.md](docs/features/particle-bubbles.md)). It takes
shortcuts for looks, such as bubbles with three times the lift they should have. The app's menu lists its two
scenes, a pool of rising bubbles and a pool that boils on a hot plate, under its own heading, and
each scene has a note on where it cheats.

The research behind it (similar projects, methods, benchmarks) is in [research/](research/).

## Build and run

Needs [Deno](https://deno.com) 2.9 or later and Chrome (the app is built for Chrome's WebGPU, and the app page is also checked by hand in Safari on an iPhone), and
Python 3 for the test script and the checks it runs. There is nothing to build: the browser
loads the source files as they are.

- Tests: `scripts/test.sh` (see [docs/testing.md](docs/testing.md)).
- The app: `deno run --allow-net=127.0.0.1 --allow-read=web,src web/serve.js`, then open
  <http://127.0.0.1:8000/> in Chrome. Drag to turn the view, right-drag or Shift-drag to
  slide it, scroll to zoom; on a touch screen, pinch to zoom and slide with two fingers
  ([docs/features/app.md](docs/features/app.md)).
- The benchmark page: linked from the app, or <http://127.0.0.1:8000/web/benchmark.html>
  ([docs/features/benchmark.md](docs/features/benchmark.md)).
- The same benchmark without a browser: `deno run --allow-read web/benchmark-headless.js`.

## Documentation

- [Features](docs/features/README.md): one page per feature
- [How it works](docs/how-it-works.md): terms and how the code is laid out
- [Testing](docs/testing.md): what is tested and what isn't
- [Validation report](docs/validation/README.md): the physics checked against exact answers
- [Plan](docs/plan.md): the work ahead; [finished steps](docs/finished.md)

## Credits and licence

The physics follows published work by Q. Li, K. H. Luo, L. Fei and colleagues; full citations
are in [research/README.md](research/README.md). The scene is lit by the photograph
"Qwantani Dusk 2 (Pure Sky)" by Greg Zaal and Jarod Guest (Poly Haven, CC0). Outside material: [ASSETS.md](ASSETS.md).

MIT licence: see [LICENSE](LICENSE).
