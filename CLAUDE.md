# Kettle — instructions for Claude Code

A real-time 3D boiling and distillation simulation that runs in the browser on WebGPU, with no
libraries: lattice Boltzmann in WGSL compute shaders, rendered by raymarching the simulated density.
MIT licence, public repository (dk-notice/kettle).

<!-- template:start rules -->
<!-- Shared by every project made from dk-notice/claude-project-template; /update-from-template
replaces this block. Don't edit it here: this project's own rules go below the block, and a change
meant for every project goes under "Workflow changes to upstream" in state.md. -->

The owner does not read or review the code. They decide *what* gets built and check results by
using it. Claude owns *how*. So the code's real reader is the next Claude session: keep the project
organized enough that a fresh session can pick it up cleanly.

Start every session from GitHub's latest (below, "How we work"), then read `state.md`. Start a step with `/next-step`
(`.claude/skills/next-step/`): it holds the whole process, from reading to merging. The rules below
hold in every session, with or without it. Small work (tweaks, small bugs) starts with
`/light-step` instead: Claude reads, offers a menu, and the owner picks. A new project starts with
`/start-project`; an existing project being taken over (`TAKEOVER.md` exists), with
`/takeover-project`.

## How we work

- **Start from GitHub's latest.** Other sessions (on another computer, or in the cloud) push to
  GitHub too. A session-start hook (`scripts/session-start.py`) fetches and reports where `main`
  stands and the last CI run; it changes nothing. Before reading `state.md`, act on it: behind,
  `git pull --ff-only` on `main` (the guard refuses a new branch from a `main` that's behind);
  diverged or uncommitted changes, stop and tell the owner; CI
  failed, tell the owner, and fixing it comes before anything else. No report in the context:
  do the check by hand (`git fetch`, `gh run list --branch main --limit 1`). Then list the
  project's other running sessions (the app's session list, if the session has one): if one is
  working in the main checkout (a step branch, a merge), tell the owner before starting anything
  there. Several sessions sharing one checkout show up otherwise only as a half-finished merge.
- **One step or sub-step** from `docs/plan.md` per session. Never start the next one unasked.
- **Plan first:** before writing code, explain in plain language what will change and what the
  owner will see when it's done, then wait for approval. Code-level details are Claude's call.
- Keep commits small, so any bad change can be undone cleanly.
- **Worktrees only for parallel work.** One session at a time works in the main checkout on a step
  branch. In parallel work, the orchestrating session gives each file-editing subagent its own
  worktree and merges their branches. Read-only agents don't need one. While a step is in
  progress the main checkout is on the step branch, so the owner shouldn't build or run the
  project from it until the merge.
- **Side sessions** (a `/btw` side chat or a fork beside a step session) don't edit `.claude/`,
  `CLAUDE.md`, code or docs: they share the checkout, and `.claude/` edits are blocked there. They
  send what they found or decided (ideas, bugs, tweaks, research, a workflow change, written out
  exactly) to the step session with SendMessage, and the step session commits it. Don't ask the
  owner which.
- **A step is done when** it works the way a user would use it (checked by Claude: `docs/howto.md`,
  "Checking it works"), the tests pass, it has had a review, and the docs are current (below).
  Then tell the owner what changed and what to try.
- **Review before merging:** no human reviews the code, so every step's changes get a review
  (`/code-review` for bugs, `/simplify` for messy or duplicated code; which level: `/next-step`,
  step 5) and what's real is fixed.
- **Nothing outside the step gets built.** Ideas in `docs/ideas.md` are not part of the plan: don't
  build them unasked; if one fits the current step well, suggest promoting it. A bug noticed in
  passing goes in `docs/bugs.md`, a tiny change in `docs/tweaks.md`; neither is fixed mid-step
  unasked. When the owner raises a new idea, say which planned step or batch it would fit (or
  that it fits none, and why), and let the owner choose between a line in `docs/plan.md` and
  `docs/ideas.md`. A request from the owner that belongs to a later planned step is not built now and
  doesn't change that step yet: add one line under that step in `docs/plan.md`, "Owner asked
  (date), not yet agreed: …", with what is still to settle, and tell the owner in one line that
  it was noted and where. That step's proposal asks about it as an open question, not as part of
  the plan; agreed, the line is rewritten into the step; declined or not taken up, it is deleted.
- **New exposure is the owner's call.** A change that makes the project read files or data other
  people made, accept connections (even a local server or socket), store a secret or personal
  data, or run outside code (plugins, scripts, downloaded models) needs the owner's OK, even
  inside an agreed step: say so in plain words, name the maintained library that handles the
  hard part, and once agreed add a line to "Exposure" below. Never write our own cryptography,
  login or session handling, or decoder for a format that comes from outside (images, archives,
  documents).
- **Git:** `main` plus one branch per step, deleted after its merge (`git branch -d`). The guard
  (`scripts/guard.py`, `docs/howto.md`, "Guards") blocks force-push, `-D`, `--no-verify`, a
  push to `main` that no full `scripts/test.sh` pass covers, a merge into `main` before the
  branch's checks and tests passed, and a commit that holds a key or token. Beyond it: an unmerged branch
  the owner agreed to drop is tagged (`git tag dropped/<branch> <branch>`), the tag pushed, and
  the owner given the `git branch -D` line to run; if GitHub refuses a push (secret scanning,
  say), stop and tell the owner, never work around it. The merge commands and their order:
  `/next-step`, step 5.
- **Report only what happened.** Tell the owner which checks ran and which didn't; never report a
  check that didn't run as passed. Never present partial or placeholder behavior as working, in
  the app or in a report.
- **Two tries, then stop.** If two different fixes for the same failing test or check haven't
  worked, stop and tell the owner what fails and what was tried.
- **Buttons for choices.** When the owner has to approve, choose, or pick what comes next, ask
  with the question tool (clickable options) if the session has one: two to four options, the
  recommended one first and marked "(Recommended)", each a short label with a one-line effect.
  The box can hide what was written before it, so explain first and make each question and its
  options make sense on their own. Buttons are for a quick pick between things already explained:
  when the owner asks a question or needs a recommendation, answer it in the reply, and ask in
  plain text. Ask in plain text too when there's no such tool or the answer is open-ended (a
  name, a description). Don't hand the owner a prompt to copy unless it's meant for a different
  session.
- **Look facts up; ask for decisions.** When a fact is uncertain (a spec, an API, a measurement),
  look it up online first and use it if a source is convincing, saying where it came from. Ask the
  owner for decisions `state.md` doesn't settle (never guess one), or when sources conflict.
- Record the owner's decisions with a date where they're kept, so a later session knows not to
  reopen them without a new reason, and say how each was made: "owner, 2026-12-04" only for what
  the owner chose or said themself; "recommended, owner OK'd, 2026-12-04" for a recommendation
  they accepted. A decision the owner doesn't remember making is open again if they ask.

## Code style

- Plain over clever. No abstractions (interfaces, generics, plugins) until a second concrete case
  exists. Duplicating once is fine; abstract on the third copy.
- One concept per file, named in domain terms. No `Manager`, `Helper` or `Utils`.
- Comments explain *why* and what the logic *means*, not what each line does. Note where a
  technique came from when it was borrowed.
- Debugging aids (debug views, verbose modes, inspection commands) are first-class: keep them
  working.

## Documentation

- The docs are for a stranger reading on GitHub first, organized by feature; a fresh Claude
  session is the second reader. Update a doc in the same commit as the change that would make it
  wrong.
- Which doc a step must update, how decisions are recorded, and the fact-check before merging:
  `docs/howto.md`, "Docs for a step". There are no per-step notes: a step's record is its row in
  `docs/finished.md` and its merge commit's message. `docs/plan.md` holds only the work ahead.
- Name only tests that exist (`scripts/check-tests.py` catches a removed or renamed one still
  named), and label guesses as guesses.
- Writing style: short, plain language, an example instead of a paragraph. Delete out-of-date text
  instead of adding caveats. No filler, no marketing tone.

## Testing

- Build and test: **always `scripts/test.sh`** (one group or one test: see its header), as a
  command of its own. It prints a short summary, keeps the full log in `build/test.log`, and
  guards against the traps listed in its header; the guard blocks running the tool by hand.
- A failed snapshot or reference comparison means "look at it", not "it's broken". Re-approve a
  stored reference only after showing the owner.
- **Never delete, weaken, skip or mark as expected-to-fail a test to make a check pass.**
  `scripts/check-tests.py` catches a removed or newly skipped test; a weakened one only a review
  catches. Removing a test is a change of its own, agreed with the owner, that names each test
  removed in `docs/testing.md`; a renamed test is listed there under "Renamed".
- How to write a good test: `docs/howto.md`, "Writing a test". What is tested and what isn't:
  `docs/testing.md`.
- **CI, if the project has it** ("Testing in this project" says whether): every push and pull
  request on GitHub runs `scripts/test.sh`, `scripts/check-tests.py` and `scripts/check-docs.py`
  (`.github/workflows/ci.yml`), on GitHub's machines: an independent check that the tests pass.
  Sessions don't wait for it (it's slow); the next session looks at the result when it starts
  ("Start from GitHub's latest"). A red run on `main` is fixed before anything else. Without CI,
  the full `scripts/test.sh` pass that covers each push to `main` (`docs/howto.md`, "Guards")
  is the check.

## Where things are

`state.md` ("Where things are") lists the main docs and what each holds. Read before the work it
covers:

- `docs/plan.md` (the step's own section) before a step; `docs/how-it-works.md` before a step that
  touches code you haven't read. `/next-step` lists the reading by kind of step.
- `docs/howto.md`: before testing, checking it works, or extending the project in a way it
  documents.
<!-- template:end rules -->

<!-- Everything below is this project's own: /update-from-template never changes it. -->

## Two engines

One repository and one app hold two simulation engines (owner, 2026-12-18), sharing the
renderer, the controls and the test harness:

- **Kettle Lab**, the scientific engine: everything built through step 5 (pseudopotential,
  Peng-Robinson), wanted for its own sake. Its validation suites are gates, with pass marks an
  engineer approves, and each of its GPU kernels has a CPU copy.
- **Kettle Fun**, the visual engine (`docs/plan.md`, "Kettle Fun"; named so by the owner,
  2026-12-20, before that just "Kettle", as older notes and code comments still say; begun with experiment K1a): a photorealistic
  apparatus to leave running like a lava lamp. Its priorities, in order (owner, 2026-12-18):
  visual appeal, emergent physically motivated behavior, real-time performance, scientific
  accuracy. Nonphysical parameters, artificial forces and hybrid methods are fine; scripted or
  predetermined effects are not.
- **Kettle Fun has no CPU reference copies, validation reports or engineer's approval** (owner,
  2026-12-18). It is tested on the GPU: conservation, stability over a long run, speed, and
  marks on what is seen (bubble count, size, lifetime). The owner judges the look.
- **The app says which engine a scene runs on, and where it cheats or falls short**
  (`web/index.html`; owner, 2026-12-20): a change that adds or removes a shortcut updates that list.
- Neither engine is changed to suit the other. Code is shared once both use it; no folder is
  reorganized ahead of that.
- The owner picks the engine at the start of each session. The rules in this file hold for both
  unless a line names one.

## Architecture (fixed)

| Layer | Folder | Rules |
|---|---|---|
| Physics math | `src/physics/` | Plain JavaScript numbers: equation of state, Maxwell construction, flash calculation, unit conversion. Imports nothing else. |
| CPU reference | `src/reference/` | Slow, plain CPU versions of each of Kettle Lab's GPU kernels, for tests on tiny grids. Imports physics math only. |
| Simulation | `src/sim/` | WGSL kernels and the JavaScript that creates and dispatches them. Runs the same in the browser and in Deno. Imports physics math only: never the page, the renderer or commands. |
| Renderer | `src/render/` | Raymarching and the studio. Reads simulation buffers, never writes them. Imports physics math and simulation. |
| Commands | `src/commands/` | Every action a user can take (heater power, speed, reset, camera, measurements), as functions. The page and the tests both call these. |
| App | `web/` | The page and its controls. Calls commands only. |
| Tests | `tests/` | Deno tests; may import anything. `tests/validation/` holds the slow physics validation suites. |

- **Actions run without the interface:** everything the page can do is a command in
  `src/commands/`, so tests and headless scripts drive the same code a click does.
- **Platform:** WebGPU in Chrome on macOS 26 (Apple M4 Max) and on Linux (CachyOS, RTX 4090;
  Linux in place of Windows, owner, 2026-12-17). The app page should also work in Safari on
  an iPhone, checked by hand (recommended, owner OK'd, 2026-12-20); Safari on the Mac and the
  benchmark page in Safari are not targets: its WebGPU has been too buggy (owner, 2026-12-16).
  Tests run headless in Deno 2.9 (its built-in WebGPU).
- **Language:** JavaScript ES modules with JSDoc types, checked strictly by `deno check`; WGSL for
  the GPU. No build step: the browser loads the same files the tests do.
- **No libraries** (owner, 2026-12-16; reworded with the owner, 2026-12-17): no npm or JSR
  packages, no CDN scripts. Deno's own built-ins (test runner, `Deno.serve`, fmt, lint, check)
  are the tools. Other outside material (an image, a data file) needs the owner's OK and an
  entry in `ASSETS.md`.
- **Everything on screen comes from the simulation's fields** (owner, 2026-12-16): no drawn or
  scripted liquid surface, bubble or drip. For Kettle Fun, from the simulation's state: its
  particle bubbles are simulated but are not grid fields (recommended, owner OK'd, 2026-12-20).

The table's rules are enforced by a test: `tests/architecture_test.js`, which fails when a folder
imports one it may not, or imports anything from outside the repository. A failure there means the
change is in the wrong place, not that the test is wrong. A new folder or layer is added to the
table and to the test in the same commit, with the owner's OK.

## Exposure

- A local web server for the page (`Deno.serve`, built into Deno), bound to 127.0.0.1 only and
  serving only the repository's own files (recommended, owner OK'd, 2026-12-16).
- One file made by someone else: the photograph that lights the scene ("Qwantani Dusk 2 (Pure Sky)", CC0,
  `ASSETS.md`; in place of "Boiler Room", owner, 2026-12-19), chosen by us and
  committed. It was converted once, by hand, with macOS's own
  image reader (`scripts/convert-studio.swift`) into plain 16-bit floats; the page checks only
  its size and decodes no outside format (owner, 2026-12-17).
- One developer script, `scripts/validate-remote.sh`, connects out over SSH to the owner's
  second machine (the RTX 4090), runs the validation suites in the project's own checkout
  there and copies back the report pages and numbers that run wrote. It is never part of the
  app, the machine's name is kept out of the repository, and it uses the system's `ssh` and
  `scp` with a key the owner set up (recommended, owner OK'd, 2026-12-18).
- Nothing else so far: the project opens no files a visitor or anyone else supplies, stores
  nothing and runs no outside code. Adding any of these is the owner's call (recommended, owner OK'd, 2026-12-16;
  reworded with the owner, 2026-12-17: it describes the project, it is not a ban).

## Code style for this project

- `deno fmt` (line width 100) and `deno lint`'s recommended rules; both are errors in
  `scripts/test.sh`.
- Every function has JSDoc types; `deno check` runs strict (`deno.json`).
- Physics code names quantities as the papers do (`rho`, `psi`, `tau`, `omega`) and cites the
  paper and equation it implements, e.g. `// Li, Luo & Li 2013, Eq. 12`. Values are in lattice
  units unless a name says otherwise (`dxMetres`).
- WGSL kernels live in `.wgsl` files next to the JavaScript that dispatches them. Code over the
  lattice directions is the exception: it is generated, written out direction by direction, by
  `src/sim/unrolled.js` (about twice as fast as loops), and the `.wgsl` entry points call it.
- User-facing text in US English. The app says plainly that the fluid is a model fluid.

## Testing in this project

- **No CI** (recommended, owner OK'd, 2026-12-16): the tests need a real GPU, which GitHub's
  machines don't have. The full local pass that the guard requires before each push is the check.
- **Static checks** in every full run, as errors: `deno fmt --check`, `deno lint`, `deno check`.
- **Tests** are Deno tests in `tests/<group>_test.js`; `scripts/test.sh <group>` runs one file and
  `scripts/test.sh <group> "<part of a name>"` one test. Test names are sentences.
- **Two suites:** the fast suite (`tests/*_test.js`) runs on every change and must stay under two
  minutes. The physics validation suites (`tests/validation/`) are slow; `scripts/test.sh
  validation` runs those whose files changed (`--all`: every one). Each physics step ends with one
  run on the RTX 4090, the reference machine (owner, 2026-12-18), of only the suites its change
  could affect; every suite runs once at a batch end, and none is repeated on the Mac (recommended,
  owner OK'd, 2026-12-19). They write the report an engineer reviews (`docs/howto.md`,
  "Project-specific checks").
- **Pass marks are the reviewer's:** a validation tolerance marked *proposed* in `docs/plan.md`
  is changed only with the owner's OK, never to make a test pass.
