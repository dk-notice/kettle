# Bugs

<!-- template:start intro -->
Known faults that are not fixed yet. A small one can be fixed in a `/light-step` session; a
bigger one gets a `/next-step` session of its own ("Kind of session" there). An entry says what
was seen, where and when, whether it has been reproduced, and a first guess at the cause. A
fixed bug is deleted from here in the commit that fixes it. Limits accepted on purpose are not
bugs: they are under "Known limits" on the feature's page in
[features/](features/).
<!-- template:end intro -->

- **The benchmark page stops at the second 64³ row in Safari on an iPhone** (owner, 2026-12-17;
  iPhone 18 Pro, the published page, not reproduced on another machine). Every 32³ row and
  "two-buffer, BGK" at 64³ finished (3,523 steps a second); the next row, "two-buffer + force,
  BGK" at 64³, never appeared after several minutes, with the page still showing "Running…" and
  the phone not warm. At the first row's speed it should take about 4 seconds, so it is stuck,
  not slow. A guess: one of the waits on the GPU in `src/commands/benchmark.js`
  (`onSubmittedWorkDone`, the pipeline's creation or the timestamp read-back) never comes back
  in Safari's WebGPU, or iOS dropped the page's GPU work without an error.
  A second run with only 16³ and 32³ ticked finished every row, the force kernels included, so
  the stall goes with the grid's size, not with one kernel. But the app's droplet page, a 96³
  grid with the force on, runs fine on the same phone, so size alone isn't it either. What
  differs: the benchmark submits steps in large batches and reads GPU timestamps; the app
  submits a few steps a frame and waits for each. A guess: Safari gives up on a single
  submission that runs too long. The benchmark page in
  Safari is not a target (`state.md`), though the app page on an iPhone is. The page has no time-out, so a
  stuck row looks the same as a slow one (it now reports a lost GPU, but a wait that never
  returns isn't one). If it is looked at: await each pass rather than queueing a whole row, and
  give each row a time-out (Gemini's review, 2026-12-17).

- **Thousands shown without commas on the app page, once** (owner, 2026-12-19, on the published
  site just after step 8d1; not reproduced). The owner saw the step count and the steps a second
  written in a way that looked British or European to them, and minutes later the same page showed
  commas. What was on screen was not recorded (a period, a space or nothing), nor the browser. The
  page formats these as US English whatever the browser's region (`count` in `web/app-page.js`),
  and showed "47,561" and "1,528" in the desktop app's built-in Chromium, locally and published.
  No cause found. If it is seen again: a screenshot and the browser's name.

- **The app page once stuck at "Opening the GPU…" on the iPhone** (2026-12-20, iPhone 18 Pro,
  Safari, the published page about two minutes after a push; not reproduced). The page's script
  had not run (every scene's text showed, the title read "Kettle"); a reload opened it normally.
  A guess: GitHub Pages still serving a mix of old and new files just after it republished. If it
  is seen again away from a push, look for a script that fails to load.

- **Deno crashed once as it closed** (segmentation fault, after a passing run of one hysteresis
  test; RTX 4090, Deno 2.9.9, NVIDIA driver 620.85, 2026-12-20; not seen again in some ten runs).
  The test had passed and `scripts/test.sh` printed its result. A guess: the GPU device torn down
  while Deno exits. If it comes back: the run's `build/test.log` and how often.

- **Since K5a the boiling pool fails on the iPhone: "Compute library failed creation"** (2026-12-20,
  iPhone 18 Pro, Safari, the online page at `ce26936`, seen through iPhone Mirroring after two
  reloads; the page showed K5a's new text, so not a mix of old and new files). The scene menu is
  greyed out after it, so other scenes were not tried there. Before the merge the same page ran
  the boiling pool at 121 to 127 steps a second. Chrome on the Mac runs it, and all tests pass in
  Deno. Safari could not compile one of the compute shaders that K5a changed:
  `src/sim/phase_field.wgsl` (a temperature binding and the `HEAT` switch),
  `src/sim/particle_bubbles.wgsl` (the burst's negative radius) or `src/render/field.wgsl` (a
  temperature binding read with `arrayLength`). A guess, not tested: something in WebKit's
  translation to Metal; both `arrayLength` and override switches were already used in shaders that
  ran on the phone. Next: the scene `?scene=floating` on the phone (field.wgsl without the phase
  field) and `?scene=pool` (the phase field without heat) say which; Safari's Web Inspector may
  show the compiler's message.
