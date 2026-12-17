---
name: takeover-project
description: Move an existing project with its own (often messy) AI workflow onto this template's workflow, instead of /start-project - harvest what is worth keeping, replace the old agent tooling with the template's on a branch in the project's own repository (history kept), place each kept fact in its new home, set up the test script, guards and plan as step 0 does, and merge once the tests pass. Part 1 runs from a session in the template clone; part 2 in a session in the project. Use when the owner types /takeover-project, or asks to bring an existing project onto the template's workflow.
---

# Take over a project

An existing project keeps its code and its git history; its old agent tooling is replaced by
this template's. The spirit of the old workflow survives as the facts `/harvest-project` kept,
each moved to the place our workflow keeps it. Nothing else is built in this work: fixing the
code is a step of the plan afterwards (tests that already fail: step 1 below).

Two parts, because a session reads its rules when it starts: part 1 puts the template's files in
the project, and part 2 runs in a fresh session there, under the new rules.

- **Part 1**, from a session in the template clone, with the project's folder as the argument.
- **Part 2**, from a session opened in the project, on its `takeover` branch: `TAKEOVER.md`
  exists there.

This takeover changes the project's repository. It needs its owner's OK, and is done on their
machine or with their write access, never on a clone someone else owns.

## Part 1: from the template

### 1. Check

- The project: `git status --short` empty, up to date with its remote, and no other session
  working in it (the app's session list, if there is one). Else stop and tell the owner.
- The template: start from GitHub's latest (`CLAUDE.md`, "How we work"), with nothing
  uncommitted: `install` copies the template as committed and refuses otherwise.
- A harvest report for this project (`build/harvest/<project>.md`), with the owner's answers to
  its questions. None: run `/harvest-project` first, and stop for the owner's OK on it. The owner
  agrees to its Keep and Drop lists here, and answers the questions that block the takeover.
- **Tests:** the merge needs a full `scripts/test.sh` pass on the branch (the guard refuses the
  merge and the push to `main` without one). If the project's tests fail today, the owner picks
  now: make them pass on the `takeover` branch as part of the takeover, or the owner merges and
  pushes `main` by hand (Claude gives the commands), with making them pass as step 1 of the plan.
- **The work branch:** the template's workflow and guard assume work merges into `main`. A
  project without one decides here: work moves to a `main` (a new branch, or its integration
  branch renamed), with any release branch kept as it is; or stop. The guard protecting another
  branch name would be a template change. A rename that changes GitHub's default branch is
  the owner's to approve.

### 2. Replace the old tooling

1. **`main` first:** check out `main` in the project, creating it or renaming to it as agreed
   (and pushing it, if it's new on GitHub). Then `git -C <project> switch -c takeover`.
2. **Remove the old agent tooling:** every file in the report's "Check against the sources" list
   that only steers agents (rules files, `.claude/`, Cursor and Codex rules). Process files people
   also use (CI, git hooks, release scripts) stay: part 2 decides each. Scripts that do real work
   move out of a skill's folder to `scripts/` first (`git mv`), and a project skill the owner
   chose to keep stays in `.claude/skills/`. Commit: "Takeover: remove the old agent tooling",
   with the report's Drop list in the message (each line and its reason) so nothing dropped is
   lost. The kept facts are in the report, so nothing kept is lost either.
3. **Bring in the template:** `python3 scripts/template.py install --from . --to <project>`, read
   the list, then again with `--apply`. It copies every template file the project lacks and lists
   the ones it has, overwriting none. Then `python3 scripts/template.py update --from . --to
   <project>`, read it, and again with `--apply`: it adds the template's shared blocks to the
   files the project already had (at the end of each file: part 2 moves them into place) and the
   `hooks` key to its `.claude/settings.json`, keeping the project's own text and permissions.
4. **Carry the harvest over:** copy the report to `TAKEOVER.md` at the project's top, adding a
   section "Files the project already had" with every file `install` listed, and add `TAKEOVER.md`
   to the project's `.git/info/exclude`. It is never committed: it can name where secrets live
   and holds questions meant for the owner, and a deleted file stays in git history. (The report
   names where a secret is, never its value.)
5. Commit: "Takeover: template files added".

Tell the owner to open a new session in the project's folder (its checkout is on `takeover`)
and type `/takeover-project` there. Stop.

## Part 2: in the project

### 3. Read

`TAKEOVER.md`, then what `/start-project` reads (its step 1), and the code as far as the plan
needs: the template's workflow is set up around code that exists, not a blank page.

### 4. Interview and propose

`/start-project`, steps 2 and 3, with these changes:

- Ask only what `TAKEOVER.md` and the code don't answer.
- **Architecture** describes the structure the code has. Where the code breaks a rule the table
  sets, don't restructure now: the architecture test lists today's known violations, each with
  the later step in `docs/plan.md` that fixes it, and fails on any new one. Each fix step
  removes its entry.
- **Testing** wraps the tests the project has. Run them once (ask first if they touch a real
  service), and follow what the owner chose in step 1 if some fail (`CLAUDE.md`'s test rules
  hold: never delete or skip one to get a pass). Tests the old workflow disabled on purpose stay
  as they are: `scripts/check-tests.py` counts only newly skipped ones. Turning them back on, or
  removing them, is a later step agreed with the owner.
- **Exposure** comes from the code, not memory: look for what opens outside files, listens on a
  port or socket, stores secrets, or loads outside code. A project that grew without the
  template likely has some nobody wrote down.
- **Each kept fact's placement:** list the rows of `TAKEOVER.md`'s Keep table with the file and
  section each goes to, and which dangers become a guard or test.
- **Files the project already had:** for each, how it merges with the template's (its sections
  and shared blocks added in place, the project's text kept).
- **Other tools** that stay in use: what goes in `AGENTS.md`.
- **Part 1 of the plan** starts with the report's In flight items.

**Stop and wait for the owner's OK.**

### 5. Fill in

`/start-project`, step 4, on the `takeover` branch (not `step-0`), with these additions:

- Place every kept fact where the owner agreed; remove its row from `TAKEOVER.md` as you do.
  A danger a script can check becomes a test or stays enforced where it was (a git hook, CI).
- **Files the project already had** (`README.md`, `.gitignore`, CI, the test script, any docs or
  `state.md`): merged as agreed. The shared blocks `update` appended move to their place in the
  file; the template's sections the workflow points to ("Checking it works", "Docs for a step",
  ...) are added. `scripts/test.sh` keeps or gains the pass marker. `scripts/template.py check`
  passes afterwards.
- **Other tools:** `AGENTS.md` with the facts every tool needs (dangers, how it runs, commands,
  domain lessons) and a pointer to `state.md` and `docs/plan.md`. `CLAUDE.md` starts with an
  `@AGENTS.md` line; our workflow rules follow it. Thin files for the other tools (a Cursor rule,
  say) point to `AGENTS.md` instead of repeating it.
- CI or hooks the project kept: each stays, is replaced by a guard, or is dropped with the
  owner's OK, named in the merge message.
- Delete, as `/start-project` does, `TEMPLATE.md`, `.claude/skills/update-template/` and
  `tests/template/`. The other skills for setting up stay until the merge (step 6 follows one).

### 6. Finish

- `TAKEOVER.md`'s Keep table and its "Files the project already had" are empty: anything left is
  placed or raised with the owner first.
- `/start-project`, step 5, on `takeover`: the tests and both checks on its last commit, then
  `python3 scripts/land.py takeover "<message>"`: the message starts "Step 0: taken over from <old
  workflow>", and its body says where each kept fact went and what of the old CI and hooks
  changed. It merges, pushes and deletes the branch. If the owner chose in step 1 to merge by hand, give them the commands
  instead (`git checkout main`, `git merge --no-ff takeover -m …`, `git push origin main`,
  `git branch -d takeover`).
- After the merge, in a commit on `main`: delete `.claude/skills/harvest-project/`,
  `.claude/skills/takeover-project/` and `.claude/skills/start-project/` (they do nothing once
  the project is set up), and `TAKEOVER.md` (never committed: just remove the file).
- Tell the owner what changed for anyone else working in the project (other people, other
  tools), and that the next session starts with `/next-step`. Add a line under "Workflow changes
  to upstream" for anything the old workflow did better than the template.
