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
  submission that runs too long. Safari is not a
  target (`state.md`); worth a look only if phones become one. The page has no time-out, so a
  stuck row looks the same as a slow one (it now reports a lost GPU, but a wait that never
  returns isn't one). If it is looked at: await each pass rather than queueing a whole row, and
  give each row a time-out (Gemini's review, 2026-12-17).

- **Four wall comparisons fail on a software GPU** (ChatGPT's review, 2026-12-17; Deno 2.9.9 on
  Linux with Mesa's llvmpipe, not reproduced here; both target GPUs pass). In
  `tests/collide_stream_test.js` the cascaded kernels with walls at contact angles, and with
  hysteresis windows, differed from the CPU copy by 8.6% and 12.7% at step 9, in both streaming
  schemes. Changing `d % size` in `offset_index` (`src/sim/wetting.wgsl`) to
  `sign(d) * (abs(d) % size)` made all four pass there. The two are the same in WGSL; the second
  never takes the remainder of a negative number, which that adapter probably gets wrong for
  vectors (a guess: the review could not tell a compiler fault from another effect of
  recompiling). The offsets do go negative and past the grid's size: at 5° the wall pass reads
  up to 12 cells along the wall. Not a target, but the published page runs on visitors' GPUs: make
  the rewrite when step 5e works in this file, with the usual comparisons and the wall pass's
  timing.
