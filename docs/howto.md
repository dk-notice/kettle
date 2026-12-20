# How to check, measure and extend

## Build and run

There is no build: the browser and Deno load the source files as they are. Needs Deno 2.9 or
later (`brew install deno`).

- The page: `deno run --allow-net=127.0.0.1 --allow-read=web,src web/serve.js [port]` (port 8000 by
  default), then open <http://127.0.0.1:8000/> for the app (`/web` and `/web/` work too), or
  <http://127.0.0.1:8000/web/benchmark.html> for the benchmark. It serves only `web/` and `src/`.
- Online: every push to `main` is published by GitHub Pages at
  <https://dk-notice.github.io/kettle/> within a few minutes (the repository's Settings, Pages:
  branch `main`, folder `/`).
- Headless benchmark: `deno run --allow-read web/benchmark-headless.js [size ...]`.

## Tests

Always `scripts/test.sh` (`CLAUDE.md`, "Testing"), as a command of its own:

- `scripts/test.sh`: static checks, then every fast test; records the pass for the guard.
- `scripts/test.sh architecture`: one file, `tests/architecture_test.js`.
- `scripts/test.sh architecture "layer table"`: the tests in that file whose name contains the
  text.
- `scripts/test.sh validation`: the slow physics suites whose files changed since they last
  passed on this machine; `scripts/test.sh validation --all`: all of them;
  `scripts/test.sh validation/<group>`: one. `scripts/validate-remote.sh` runs them on the
  RTX 4090 from the Mac (`docs/features/validation-report.md`, "Skipping" and "On another
  machine").

It prints one summary line (and the failing tests); the full log is `build/test.log`, a JUnit
report `build/junit.xml` (for validation runs, `build/validation.log` and
`build/validation-junit.xml`). A full run ends with its time and slowest files and warns over two
minutes. The traps it guards against are in its header.

## Writing a test

- Deno's built-in `Deno.test` in `tests/<group>_test.js`; the name is a sentence about the
  behavior. No assertion library: throw an `Error` that says what was expected and what was found.
- GPU tests request their own device and destroy it at the end.
- A physics test states its reference (the equation or the paper and figure) in a comment, and
  its tolerance with where it came from (`docs/plan.md`, the step's pass marks).

<!-- template:start writing-a-test -->
- A test checks behavior a user would notice or a rule a later change could break silently. Name
  it as a sentence about that behavior.
- A test earns its place by guarding something a plausible change could break and no other test
  catches. Don't test what a reader can check by looking: wiring, constants, or a library's own
  behavior.
- Assert relations ("inside", "larger than", "changed", "unchanged after undo") rather than exact
  values we chose, so changing a default doesn't break tests that aren't about it.
- Before adding a test, name the fault it catches and search the tests for one that already
  catches it. A new case in an existing test beats a new test.
- Build expensive setup (a scene, a renderer, a big table) once per group and share it, unless
  the test changes it. A test that takes more than a second says why in its comment.
- A test that reads a doc (a `.md` file, `docs/`) takes its pattern out of `NOT_READ_BY_TESTS`
  (`scripts/guard.py`; "Guards"), or a change to that doc could reach `main` untested.
- A bug fix comes with a test that fails before the fix.
- To prove a test catches a fault, commit the work first, then plant the fault, see the test fail,
  and undo it with `git checkout <file>`. Never `git checkout` a file with uncommitted edits: it
  throws them away.
- Where the project can be driven without its interface (`CLAUDE.md`, "Architecture"), test
  features through that route: it is the same path a user's action takes.
<!-- template:end writing-a-test -->

## Checking it works

- **Headless:** every action is a command (`src/commands/`), so a feature is first checked by
  running its commands from a test or a Deno script and reading the numbers.
- **In a browser:** the local page in the desktop app's built-in browser (Chromium, with WebGPU
  and GPU timestamps on the M4 Max, checked in step 1a), with screenshots. Shader compilers differ
  between Chrome and Deno, so a new kernel is also compared with its CPU copy once in the browser,
  by importing the modules in the page's console. After the last change to any shader, open its
  scene in the browser once more: Deno accepts WGSL that Chrome refuses (`a > b & c < d` without
  brackets, step K3), and every test passes. The renderer has no CPU copy: its debug views
  (normals, depth) are looked at in the browser.
- **On the RTX 4090, by Claude:** a session of the desktop app on that machine, using its
  built-in browser (Chromium under CachyOS) the same way as on the Mac: scenes, screenshots and
  the speed the page shows, in steps a second (2026-12-20, `docs/features/app.md`). It is not Chrome itself, and
  the Full screen button and the F key do nothing there.
- **By the owner, by hand:** Chrome on the Linux RTX 4090 machine (the benchmark page and the
  app; full screen is checked in Chrome on the 4090); the app page in Safari on the owner's iPhone. Safari on the Mac, and the benchmark page in Safari, are not targets
  (`state.md`, decisions). The iOS Simulator's Safari has no GPU adapter: it shows the page's
  layout, not the scene.
- **On the owner's iPhone, by Claude:** macOS's iPhone Mirroring app, driven by computer use
  with the owner's OK (full-screen control: scroll events sent to the app in the background don't
  reach the phone). It shows the real phone running the online page. Taps arrive late, so look
  before the next one. Open the scene by its address (`?scene=boiling`: `docs/features/app.md`,
  "How to use it") rather than the menu; the steps a second are under the title, with the panel
  folded. A drag on the panel through Mirroring neither selects its text nor scrolls it (seen
  2026-12-20), and the scroll wheel does nothing: Safari's Find on Page (in the ≡ menu) scrolls
  the panel to a word. Text can't be typed into the phone either: the owner types an address.
  The phone can't reach this Mac's local server (it listens on 127.0.0.1 only): it checks the
  online page, so a change is checked there after its merge. Judge speed by the page's numbers,
  not by how smooth the mirrored picture looks.

## Reading by kind of step

<!-- This project's own list, read by /next-step on top of its general one: a kind of step and the
sections it should read first. E.g. "A shader change: 'Timing a shader change'". Empty is fine. -->

<!-- template:start procedures -->
<!-- Shared by every project made from the template; /update-from-template replaces it. This
project's own steps for any procedure below go under "Project additions" at the end of this file;
a session doing a procedure reads both. -->

## Docs for a step

Every step leaves the docs as true as the code (`CLAUDE.md`). Before merging:

1. **Feature page** (`docs/features/`) of each feature the step changed: what it does, how to use
   it, how it works, files (the code and its tests), known limits, decisions (template in
   `docs/features/_template.md`). A new feature gets a new page, listed in
   `docs/features/README.md`.
2. **README** if a user would see the change.
3. **`docs/testing.md`** if a suite, a kind of test or a gap was added or removed: what each suite
   covers and what it doesn't, in a few lines, not each test's assertions (the test names and
   code say that, and a paraphrase of every test goes stale with every step). Name only tests
   that exist.
4. **`docs/how-it-works.md`** for any change to terms, folders or layers.
5. **Decisions and the step's row.** Every choice of the step that a later change could undo by
   mistake goes in the "Decisions" section of its feature page: the choice, the reason, the number
   or the rejected alternative, and the step number, in one to four lines. When a later step
   changes a decision, rewrite the entry; don't add a second one. Add a row to "Finished steps"
   in `docs/finished.md` and delete the step's section from its batch in `docs/plan.md` (anything
   in it a later step still needs moves to that step first). Not for a `/light-step` session: it
   isn't a step.
   What was built and how it was tested go in the merge commit's message (start it "Step NN: …").
   A count of things in the code ("51 settings") goes stale unseen: write one only where a test
   or `scripts/check-docs.py` holds it, or say what to count. In the plan, name the thing, not the
   number.
6. **One-off checks** leave nothing in the repository: a fault planted to prove a test catches it,
   a before/after comparison, a timing, a throwaway test. Each answers one question once: say
   what was done and what happened in the merge commit's message (and the report), not on a
   feature page, where it would pile up and nobody could re-check it.
7. **Fact-check:** run `scripts/check-docs.py`, then a separate agent reads every changed doc
   against the code and lists what's wrong or missing; fix the real ones. (In the project this
   workflow came from, it found real errors in nearly every session.) A `/light-step` session skips
   the agent when only `tweaks.md`, `bugs.md`, `ideas.md`, `plan.md` or `finished.md` changed.
8. **`state.md`:** rewrite it by the rules at its top.
9. **This project's own items**, if any: "Project additions" below.

## Checking a cleanup

A cleanup must not change behavior. Before starting, record what the code produces on the old
commit (stored reference outputs, a throwaway test that writes results to a file in a stable
form, e.g. JSON with sorted keys); record it twice and compare the two first: something can
change from run to run on unchanged code (an order taken from a dictionary, a timestamp), and
it is cheaper to find that before the cleanup. Then do the same on the new commit and compare
byte for byte. Delete
the throwaway test and note the check in the merge commit ("Docs for a step", 6). A tidy-up that could
change a result's last digit is left alone, even where the code repeats itself.

Areas can be tidied in parallel, each on its own branch and worktree, if each owns one set of files
and touches no other: a change that needs another area's files is written down and made after the
merge.

## Undoing a step

For the owner, when a merged step turns out wrong and no session has the context. Every step is
one merge commit on `main`, so it can be undone as a unit.

- **Undo step 7:** find its merge with `git log --oneline --merges --grep "^Step 7:"` (sessions
  that aren't steps say "Bug: …", "Light: …" or "Template update: …"), then
  `git revert -m 1 <commit>`, run `scripts/test.sh`, and `git push`. This adds a new commit that
  reverses the step; nothing is erased.
- **Undo the undo:** find the revert with `git log --oneline --grep "Revert"`, then
  `git revert <that commit>` (no `-m 1`: it isn't a merge). Merging the old branch again does not
  bring the step back.
- **If the revert stops with a conflict,** a later step changed the same lines: run
  `git revert --abort` and ask a Claude session to undo it by hand.
- **Look at an earlier version:** commit or put aside any changes first, then `git checkout v1.1`
  (or any commit), build and try it, then `git checkout main` and build again. Looking changes
  nothing in git.
- **Abandon a step that was never merged:** first keep a way back: `git tag dropped/<branch>
  <branch>` and `git push origin dropped/<branch>`. Then `git checkout main` and
  `git branch -D <branch>`. Only the owner runs the `-D`; Claude never deletes an unmerged branch.
- Never `git reset --hard` or force-push on `main` once it's pushed: revert instead.

A later step that built on the undone one may break even when the revert goes through; the tests
will say so.

## Guards

Rules a script can check exactly are enforced by scripts, not left to a session's memory. The
hooks are in `.claude/settings.json` ("hooks", the template's); each script's header says what
it does in full.

| Script | When it runs | What it does |
|---|---|---|
| `scripts/guard.py` | Before every Bash command Claude runs | Blocks, with the reason and the fix: force-push, deleting `main` on GitHub, `git reset --hard` on `main`, discarding all uncommitted work at once (`git clean -f`, `git checkout .`, `git restore .`), `git branch -D`, `--no-verify`, `scripts/test.sh` or `git merge` followed by `\|`, `&&`, `;` or a new line, a push to `main` that the last full pass doesn't cover (below), a merge of a branch into `main` before `check-tests.py`, `check-docs.py` and a full test run passed on its last commit, a new branch from `main` while `origin/main` is ahead, the test tool run by hand (`TEST_TOOL`), and a commit that could carry a secret (below) |
| `scripts/land.py` | At the end of a step (`/next-step`, step 5) | Lands a step branch: runs `check-docs.py` and `check-tests.py`, merges into `main` with `--no-ff` once the guard's merge check passes, pushes once its push check passes, and deletes the branch; stops at the first problem with what to do next. The guard treats it like `test.sh`: a command of its own |
| `scripts/test.sh` | By hand | A full run calls `scripts/record-pass.py` (shared) before and after: a pass with nothing uncommitted or untracked writes the commit to `build/tests-passed` (the guard's push check reads it) and appends the commit and its run time to `build/test-times.log`; otherwise it says the pass wasn't recorded |
| `scripts/session-start.py` | When a session starts, resumes or is cleared | Reports whether `main` is behind, ahead of or diverged from GitHub, uncommitted changes, and the last CI run (or that the project has no CI). Changes nothing |
| `scripts/check-tests.py` | `/next-step` before the merge, and CI if the project has it | Fails when a test disappeared since the base, even with the count unchanged (a test swapped for another), unless `docs/testing.md` names it under "Removed with the owner's OK" or lists it under "Renamed" with a new name that exists; when a file gained more skip markers than new lines naming it in that list; and when a removed or renamed test is still named in a doc. Prints the step's "Test cost": tests added and gone, and the full-run time at the base and now. A pass with nothing uncommitted is recorded for the guard's merge check, as `check-docs.py`'s is |

- **A pass covers** the commit it ran on, and a later commit in its history whose changes are
  only to files no test reads: `NOT_READ_BY_TESTS` at the top of `scripts/guard.py`, docs by
  default (`docs/*`, `*.md`). So a merge of a tested branch into a `main` that hadn't moved, or a
  docs-only commit, pushes without another run; any other change needs one. A file left off the
  list costs a test run, never an untested push. A test that reads a doc takes its pattern out
  ("Writing a test").
- **No secrets in a commit:** before any `git commit`, the guard reads what it could include:
  every changed line of a tracked file, in the working copy and as staged, and every new file
  git doesn't ignore. It
  blocks on a private key, a token in a format that is almost never anything else (AWS, GitHub,
  Anthropic, OpenAI, Slack, Google, Stripe live keys), or a new or changed `.env` file
  (`.env.example` is fine), naming the file, line and kind but never the value. A key belongs in
  the environment or a git-ignored file. A known fake (a vendor's published test key in a
  fixture) is skipped by adding its path to `SECRET_ALLOW`, with the owner's OK.
- **The project's settings** are at the top of `scripts/guard.py` (`TEST_TOOL`, `NOT_READ_BY_TESTS`,
  `SECRET_ALLOW`)
  and `scripts/check-tests.py` (`TEST_FILES`, `TEST_PATTERN`, `SKIP_PATTERN`), set at step 0;
  the logic below them is shared text.
- **A block that looks wrong:** `python3 scripts/guard.py --explain '<command>'` prints the
  verdict without running anything. If the guard is wrong, tell the owner; don't work around it.
- **Limits:** the guard reads the command as typed. It can't see commands built from variables
  or run inside another script, or git aliases. The secret scan knows only the formats it
  lists: a password or a key in another shape gets through. A guard script that crashes or is missing lets
  the command through with a note, rather than blocking every command. `check-tests.py` reads
  declarations as text: a test weakened from inside (an assertion deleted), one commented out
  with `/* */`, or a case dropped from a parameterized test is the review's to catch. The
  removed-test check catches only names that left on this branch, in backticks, not ones a doc
  named wrongly before. "Behind GitHub" is as of the last fetch: the session-start hook fetches;
  a long session may want `git fetch` before a new branch. The merge check watches `git merge`
  and `git pull .`; other ways onto `main` (`git reset --hard <branch>`, a rebase that
  fast-forwards, cherry-picks) aren't checked: the steps never use them. The pass records are per
  checkout, so checks run in another worktree don't count for a merge in this one.

## Helpers

On a big or reading-heavy step (a batch end, a docs audit, a step that reads many sources), the
session stays the lead and hands self-contained pieces to helper agents. Each helper works in a
fresh context and returns a short report, so the lead's conversation stays small. That matters
because every turn re-reads the whole conversation: its size drives most of a session's cost. One
batch end run this way cost 57% less than the one before it, with comparable findings. A small
step gains little: each helper reads its files from scratch.

- **The lead keeps** the plan, judgment calls, checking findings, the review's verdicts, checking
  it works, the merge and the release.
- **Sonnet helpers:** reading docs against the code, applying fixes already decided, tests the
  plan already spells out, lookups, drafts (a changelog section, stale lines in `state.md`).
- **Opus helpers:** a fresh-eyes review, and careful reading of sources where a slip would end up
  in the product. A large self-contained piece of code goes to an Opus helper in its own worktree
  (`CLAUDE.md`, "Worktrees only for parallel work").
- **The brief:** what to read and what not to, the project's conventions that apply (for example
  which dated tags to keep), and the report format: one line per finding,
  `file:line — what's wrong — fix`, then a count. Free-form reports fill the lead's context, and
  tallies taken from them come out wrong.
- **Order:** run independent helpers at the same time, but don't start one that reads files
  another helper is still changing.
- **Checks:** check any doubtful finding against the code before acting on it, and take counts
  from the reports, not from memory. The last correction check runs after every other edit, the
  lead's own included.
- **Report** to the owner which pieces went to helpers, and on which model.

## Batch-end checks

Before tagging a batch (`docs/plan.md`, Part 2). Note what each found under "Batch-end checks" in
`docs/finished.md`, and add the batch's row to its "Finished batches". The checks below are run
with helpers ("Helpers" above).

### Is the part done?

At the end of a part (or a release), go through its "done when" list (`state.md`, or the part's
section of `docs/plan.md`) one condition at a time, and name for each the test that holds it or
the run that shows it, then run it. A condition with neither is a gap: fix it or raise it with
the owner before tagging.

### Code-only read of the docs

Fresh Sonnet helpers, each given one group of docs (for example the README and `how-it-works.md`; a
few feature pages each; `testing.md` and `howto.md`) and told to read only those docs and the code:
no `state.md`, no `plan.md`, no `finished.md`. Each lists every place where a doc and the code
disagree, with the file and line on both sides. Run `scripts/check-docs.py` first, so the
helpers needn't check links and names. Check each finding against the code, fix the docs (or
note a code fault in `docs/bugs.md`), and commit before the tag. Then one more helper checks the corrections themselves, after all other
doc edits (the lead's included): corrections are often wrong or loose.

### Fresh-eyes code review

The review of each step looks at that step's changes; this one looks at the whole code with no
history, which catches faults that many step reviews pass.

1. Start one fresh Opus helper with the repository only: the code, the README and `CLAUDE.md`
   (so it knows the fixed architecture). No `state.md`, `docs/plan.md`, `docs/finished.md` or
   `docs/ideas.md`.
2. Ask for at most ten points, most serious first, each with the file and line, what could go
   wrong (a concrete case) and a suggested fix: places where a future change breaks something
   silently, rules that live in the wrong layer, code that two places must keep in step by hand,
   tests that would pass while the behavior is wrong. Not style, not naming.
3. Check every point against the code. Then sort them:
   - real and small: fix now, with a test where one fits, before the tag;
   - real and bigger: propose a step to the owner, or park it in `docs/ideas.md` with the reason;
   - not taken: add one line to "Not taken" in `docs/ideas.md` with the reason, so it isn't raised
     again. Points already on that list are dropped without a note.
4. Say under "Batch-end checks" in `docs/finished.md` how many points came back and where each went.

### Dependency audit

When `CLAUDE.md`'s "Exposure" isn't "None" and the project has outside packages, run the
language's audit tool (`pip-audit`, `npm audit`, `cargo audit`, …). A known flaw in a package is
fixed by updating it, or raised with the owner, before the tag.

### Outside review (optional)

A review by a different AI model breaks the blind spots one model family shares (it designed,
wrote, tested and reviewed the same code). Offer it to the owner; they run it, since it's their
account: another model (Gemini, ChatGPT, …) given the repository and asked for a critique with
concrete bugs, file and line. Check every claim against the code before acting on it: some will
be wrong or already handled. Sort the real ones as in "Fresh-eyes code review", step 3, and note
under "Batch-end checks" how many points came back and where each went.

### Trimming `state.md` and `docs/plan.md`

`state.md` is read in full by every session, so it should hold only the current batch, pointers,
and the rules a step must respect. Without this pass, both files only grow.

1. One fresh Sonnet helper reads `state.md` against `docs/plan.md`, the feature pages and the
   code, and only *lists* (doesn't edit) four kinds of line: lines about finished batches, lines
   that repeat another doc (naming the doc), lines that are no longer true (saying what is true
   now), and rules a named test already enforces (naming the test), which move to their feature
   page's "Decisions".
2. Check each one against the rules at the top of `state.md`. A line that holds something written
   nowhere else gets a home first, then is deleted; a pointer-style line moves to "Where things
   are". Rule sections ("Decisions that steer future work", "Owner decided") are never cut to save
   space: a rule there changes only when it is no longer true, and the owner is told.
3. In `docs/plan.md`, any finished step that still has a section in its batch: delete it (its
   row in `docs/finished.md` stays; its detail is in its merge commit and on its feature page).
   `docs/plan.md` holds only the work ahead; `docs/finished.md` is history and isn't trimmed.
4. Note under "Batch-end checks" in `docs/finished.md` the line counts of `state.md` and
   `docs/plan.md` before and after, and where the moved lines went.

### Tests still lean

Tests only grow unless someone prunes them, and a slow suite is paid for at every run. Run this
at each batch end, or sooner when the test script warns that a full run is over its budget.
Nothing is removed without the owner's OK.

1. In a quiet checkout (no other session testing), one full `scripts/test.sh`; note the total
   time and count, and the slowest groups. Time the slowest groups alone too: in a parallel run,
   a group that waits for a shared resource (the main thread, a GPU) shows its waiting time, not
   its own. Note any test that failed or varied between runs (flaky). If a run would touch
   anything outside this machine (a real database, a paid service), ask the owner first.
2. Sonnet helpers, read-only, one per group of tests, given "Writing a test", the kinds below,
   and the tests that must stay: reference data, a past bug or a recorded decision no other test
   holds, broad sweeps, the only guard for a fault. When unsure, keep it. Each returns
   `file:line — kind — time (measured or estimated) — reason — suggestion`, slowest first, then
   a count. The kinds:
   - **Shared fixture:** expensive setup (a scene, server, database, large file) built per test
     when it could be built once per group and shared. Say what is safe to share (no test
     changes it) and what must stay per test. Usually the biggest win.
   - **Lazy initialization:** startup work the tests don't need, which could wait until first
     use.
   - **Memoization:** the same result computed many times.
   - **Test double:** a real wait, network or disk where a fake clock or in-memory stand-in
     would do.
   - **Culling:** a brute-force check where a cheap bound (a bounding box, an index) would skip
     most of the work.
   - **Incremental check:** re-checking what didn't change.
   - **Infrastructure:** tests that could run in parallel but don't, a rebuild forced on every
     run, a test build sharing a folder with the app build.
   - **Duplicate:** a test whose fault another already catches; name the other test.
   - **Low value:** a test of wiring, constants, generated code or a library's own behavior.
3. Check every doubtful finding against the code: a "duplicate" is often stricter than the test
   said to cover it.
4. Report to the owner: time and count today, and the slowest groups; each proposed change with
   the time saved (labeled measured or estimated), the protection given up, and how it will be
   proven safe; a recommended set and the expected total time after it; what not to cut.
5. Stop. Agreed changes are a light step. Each sped-up test is proven safe: the same results
   before and after, and a planted fault it still catches ("Writing a test"). Each removed test
   is named under "Removed with the owner's OK" in `docs/testing.md`. Note under "Batch-end
   checks" in `docs/finished.md` the time and count before and after.

<!-- template:end procedures -->

### Project-specific checks

- **Physics validation, kept light** (recommended, owner OK'd, 2026-12-19):
  - **While building:** the fast tests and short trial runs. A suite being written may be run by
    name on the Mac; its page is the M4 Max's, so it is discarded, not committed.
  - **At the end of a step that changes the physics:** one run on the RTX 4090, after the review
    and the fact-check, so nothing it read changes later. Name only the suites the change could
    affect: push the branch, then `scripts/validate-remote.sh conduction false_heat`. Say in the
    report which were left out and why. No repeat on the Mac.
  - **At the end of a batch:** every suite, once (`scripts/validate-remote.sh --all`). A side
    effect in a suite no step named shows up here.
  - Every suite run must pass with its pass marks; its page (`docs/validation/`) is committed and
    its numbers go in the merge commit's message. If the 4090 is asleep, ask the owner to wake it
    (`docs/features/validation-report.md`, "On another machine").
- **The validation guard:** a suite that fails with "moved since the last approved run" has a
  marked number more than twice as far off as approved. Look at what changed it. The approved
  numbers (`tests/validation/approved/`) are the RTX 4090's, and are replaced only after showing
  the owner old against new (`scripts/approve-validation.py` after a `scripts/validate-remote.sh`
  run, then `--store` with the suites' names, on a run made with nothing uncommitted),
  and are committed with the report. A new suite's numbers are stored the same way in its step
  (`docs/features/validation-report.md`, "The guard").

## Project additions

<!-- This project's own steps for the shared procedures above, under the procedure's name: e.g.
"### Docs for a step" (pictures to regenerate, an extra doc to update), "### Checking a cleanup"
(this project's reference outputs), "### Undoing a step" (an extra build step). Empty is fine. -->
