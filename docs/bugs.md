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

- **Two kernel tests fail on the RTX 4090** (2026-12-20, Deno 2.9.9, NVIDIA driver 620.85;
  reproduced three times; on the M4 Max they pass, as every push's full run there shows). In `tests/collide_stream_test.js`, "the
  two-buffer kernel, cascaded, with the force, tilted gravity and walls with hysteresis windows
  matches the CPU copy…" and the same for the esoteric-pull kernel: both kernels give the same
  worst difference, 2.3×10⁻⁴ of the largest population at step 10 (one value, 0.05589 on the GPU
  against 0.05597), against a tolerance of 10⁻⁵; step 9 passes. At step 5c's commit, where these
  tests were added, they already failed here, by 0.13 at step 9, so they have never passed on the
  4090 (`state.md` said `scripts/test.sh` passed there, which must predate step 5c). Every other
  test passes. A guess: a solid cell's held density lands on the other side of a hysteresis
  window's edge on NVIDIA through rounding, so one wall's choice flips and the GPU and CPU part.
  Until it is fixed no push to `main` can come from the 4090, since the guard needs a full pass.
  Possibly related: on the 4090 the app's glass column, at gravity 1, had its grown droplet run
  down to the floor about 40,000 steps after Reset (`features/app.md`); not compared with the M4
  Max.
