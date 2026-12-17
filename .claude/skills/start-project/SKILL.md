---
name: start-project
description: Turn this template into a real project (step 0) - interview the owner about what they want to build, fill in CLAUDE.md's architecture and style, set up the test script, write the first part of docs/plan.md and seed state.md, then commit. Use when the owner types /start-project, or when TEMPLATE.md still exists at the start of a session and TAKEOVER.md doesn't (then it's /takeover-project, part 2).
---

# Start project (step 0)

If `TAKEOVER.md` exists, this is an existing project being taken over: run `/takeover-project`
(part 2) instead.

This repository was made from a template. Step 0 replaces its placeholders (marked
`<!-- step 0 … -->` or `<Project>`) with this project's answers. Nothing else is built in this
session. The owner decides what; Claude proposes how.

## 1. Read

`TEMPLATE.md`, `CLAUDE.md`, `.claude/skills/next-step/SKILL.md`, `state.md`, `docs/plan.md`,
`docs/howto.md`. These are the workflow you're setting up; keep its rules, fill in its blanks.
If the owner pointed at existing code or another repository to start from, read it too.

## 2. Interview

Ask in plain language, a few questions at a time (use the question tool if there is one). Don't
ask what you can propose yourself: offer a recommendation and let the owner correct it.

- **What:** what it is, who uses it, what a first useful version does.
- **"Done" for Part 1, in writing:** a short list the owner agrees to, so Part 1 has an end. If
  the owner doesn't give one, propose it. It goes in `state.md` with the date.
- **Where it runs:** platform, language, how it's launched, the OS version, and the hardware
  (the owner's machine and the oldest one to support). Hardware can settle a design question
  (a GPU feature, memory, speed). Any hard constraints (no dependencies, offline).
- **Outside material:** models, images, data, fonts or code from elsewhere. For each: where it
  comes from and its license, checked before anything is committed. Material that can't be
  redistributed under the project's license is fetched by a script, not committed; code under a
  license that doesn't fit (e.g. GPL in an MIT project) is a source of ideas only. Record sources
  and licenses in an `ASSETS.md` (or similar) at step 0. Material measured from but not
  redistributed sits in a folder git ignores (e.g. `reference/`).
- **Exposure:** does it open files, links or data made by other people? Can anything reach it
  over a network or a local socket, even a server only for the owner's phone? Does it store
  passwords, keys, accounts or personal data? Does it run outside code (plugins, scripts,
  downloaded models)? All no: "None (owner, date)", and move on. Otherwise list each place in
  plain words, with the maintained library that will handle it.
- **How the owner checks results:** running an app, reading output files, a web page, an API.
  This decides "Checking it works".
- **Driven without its interface?** Only for a project with a visual interface (a desktop or web
  app, a game). Recommend by default that every user action is a command the interface calls,
  and that the same commands can be run without the interface (from a command-line tool, a
  script or a test). Explain the trade in plain words: a little more design now; in return Claude
  can check a feature works by running it directly instead of clicking through screenshots, and
  tests drive the real features. Not needed for command-line tools, scripts, libraries or web
  APIs: they are driven without an interface already.
- **CI on GitHub?** GitHub builds and tests every push on its own machines: an independent check,
  free for public repositories, but sessions don't wait for it and a slow or broken run still
  costs time. Recommend it when the tests run quickly on a standard Linux machine (most web,
  Python, Node, Rust or Go projects). Recommend against it for apps whose tests need a real GPU,
  Metal or a recent macOS: GitHub's Macs are slow, virtual and have no real graphics chip, so they
  can run only part of the tests (the owner's Metal apps turned it off, 2026-12-05).
- **Preferences** the owner already has: spelling of user-facing text, license, public or private
  repository, how often to push.

## 3. Propose, then stop

In plain language, briefly:

- **Architecture:** the layers or modules and the one rule that keeps each apart, as the table in
  `CLAUDE.md` expects. Keep it small: a structure that can grow, not one built for a future that
  may not come. Say how a test will enforce it (which folder may not import which), and, if the
  owner chose it, where the commands live that run without the interface.
- **Recommended changes to the brief**, each with a one-line reason, or "None". Challenge the
  brief as `/next-step` challenges a step: a part of it that won't work as stated, or a simpler
  way to the same result.
- **Testing:** the test tool, what `scripts/test.sh` will wrap, and what it guards against.
  CI or not, and if so what it needs installed.
- **Checking it works:** how Claude will use the result the way a user would (the commands run
  without the interface where there are some; otherwise computer use on a desktop app, a browser
  on a web page, running a command and reading its output).
- **Part 1 of the plan:** steps 1…N, each ending in something the owner can see or try. Step 1 is
  usually a skeleton that builds, runs and has one passing test.
- **Tools:** which MCP servers in `.claude/settings.json`'s deny list to keep denied, and any to
  add.

**Stop and wait for the owner's OK.**

## 4. Fill in

On a branch `step-0`. Fill in only outside the shared blocks (the text between
`template:start` and `template:end` markers, which `/update-from-template` replaces later). If
a shared rule doesn't fit this project, tell the owner; the project's own rule goes outside the
block, and a change every project would want goes under "Workflow changes to upstream" in
`state.md`. Keep `.template-lock.json`.

- `CLAUDE.md`: the title, the description, "Architecture (fixed)", "Exposure", "Code style for
  this project" and "Testing in this project". Record in Architecture whether actions run without the
  interface, and where. Remove every `<!-- step 0 -->` comment.
- **Static checks** in `scripts/test.sh`'s full run, before the tests: what the language's tools
  catch without running anything, as errors, not warnings (the stub's header lists examples).
  Ask the owner which, recommending the strictest the tool offers that the skeleton passes;
  name them in `CLAUDE.md`'s "Testing in this project". None is a choice too: record it.
- **The architecture test:** a test, run by `scripts/test.sh`, that reads the project's source
  files and fails when a folder imports one the table forbids. It passes on the skeleton and is
  named in `CLAUDE.md`'s Architecture section. Prove once that it catches a violation (add a
  forbidden import, see it fail, remove it) and say so in the step's commit message.
- CI: record the choice in `CLAUDE.md`'s "Testing in this project". Without CI, delete
  `.github/workflows/ci.yml`. With it, `.github/workflows/ci.yml`: replace the toolchain step with what the project needs (setting up
  the language and its dependencies).
- `scripts/test.sh`: replace the stub with the real wrapper. Its header says how to run all, one
  group and one test, and what traps it guards against. Short summary on screen, full log in
  `build/test.log`, exit code 0 only when every test passed. Keep the stub's two **pass record**
  lines (marked so in it): a full run calls `scripts/record-pass.py --start` first and
  `scripts/record-pass.py` after every test passed. It records the commit for `scripts/guard.py`
  (no push to `main` without it) and the run time for `scripts/check-tests.py`'s test cost. Prove
  it once: a full passing run on a clean checkout writes `build/tests-passed` and a line in
  `build/test-times.log`, a filtered run doesn't. A full run ends with its time and slowest groups and warns above a
  budget the owner sets (a minute, say); the stub's header lists this. Make it executable. If the tool runs
  several test targets with a summary line each (SwiftPM does), add them all up, not just the last.
- `docs/howto.md`: fill in "Build and run", "Tests", "Writing a test" and "Checking it works".
  Add project-specific batch-end checks if any (e.g. a validation run).
  "Reading by kind of step" and "Project additions" start empty and grow with the project.
- The guards' settings, at the top of each script: `TEST_TOOL` in `scripts/guard.py` (the
  commands that run the test tool directly, e.g. `^swift test\b`; not the build commands) and
  `NOT_READ_BY_TESTS` (files no test reads; the default, docs, is right unless a test reads a
  doc), and `TEST_FILES`,
  `TEST_PATTERN` and `SKIP_PATTERN` in `scripts/check-tests.py` (the examples there cover common
  tools). Prove each once: `python3 scripts/guard.py --explain '<the tool command>'` says
  blocked, and `scripts/check-tests.py` counts as many tests as the test tool runs.
- `scripts/check-docs.py`'s settings at the top (e.g. `PATH_PREFIXES` when the code sits in one
  folder the docs leave out).
- `docs/plan.md`: Part 1 as agreed. `docs/how-it-works.md`: the folders and terms as far as they
  exist. `docs/testing.md`: what will be tested.
- `README.md`: what it is, how to build and run (even if "not yet").
- `state.md`: rewrite "Now", the project decisions (dated, and marked as the owner's own or a recommendation they OK'd:
  `CLAUDE.md`, "How we work"), Part 1's
  "done" list, "Owner's direction", "Machine setup".
- `ASSETS.md` if the project uses outside material: each item's source, license and whether it's
  committed or fetched.
- `.gitignore` for the language and tools chosen. `.claude/settings.json` as agreed.
- `scripts/check-docs.py`: if the project has a natural extra check (test names named in docs
  exist, a count in a doc matches the code), add it now, between the two shared blocks, or note
  it in `docs/tweaks.md`.
- Delete `TEMPLATE.md`, `.claude/skills/update-template/` (the template maintainer's tool),
  `.claude/skills/harvest-project/` and `.claude/skills/takeover-project/` (for existing projects
  only) and `tests/template/` (the template's own tests).
  Keep `.claude/skills/start-project/` only if the owner wants it; it does nothing once the
  template is set up.

## 5. Finish

- Commit, then on `step-0` with nothing uncommitted: `scripts/test.sh`, `scripts/check-docs.py`
  (it also fails if shared text was edited) and `scripts/check-tests.py`, each as a command of
  its own, fixing what they find. The guard refuses the merge until all three passed on the
  branch's last commit.
- Land it: `python3 scripts/land.py step-0 "Step 0: project set up from template"`, as a command of its
  own: it reruns the two checks, merges into `main`, pushes and deletes the branch, or says why
  it stopped (`/next-step`, step 5, "Land it").
- With CI: wait for its first run on GitHub this once (`gh run watch`, or the owner looks at the Actions
  tab): it proves CI itself works. If it fails, fix it now: a project whose CI starts red stays
  red. Later sessions don't wait for it.
- Tell the owner what was set up, which checks ran, and that the next session starts with
  `/next-step` (step 1). Mention that Finder hides `.claude/`, `.git` and `.gitignore`: moving
  the project's visible files by hand leaves them behind; move the whole folder instead.
- Don't start step 1 unasked.
