---
name: update-from-template
description: Bring the latest workflow from dk-notice/claude-project-template into this project - fetch the template, show the owner in plain words what would change, then replace the shared rules, skills and blocks while leaving everything project-specific alone. Also does a project's first move to the shared-block layout. Use when the owner types /update-from-template, or asks to update the project from the template or bring in the template's changes.
---

# Update from template

The template owns some text in this project: whole files (the skills, `scripts/template.py`,
the feature page template) and blocks inside other files, between `template:start NAME` and
`template:end NAME` markers. `scripts/template.py` explains the mechanism in its header.
Everything outside them is the project's, and this skill never changes it without the owner's OK.

The template is `dk-notice/claude-project-template` unless `state.md` names another.

## 1. Read and fetch

- Start from GitHub's latest (`CLAUDE.md`, "How we work"). `git status --short` must then be
  empty and the current branch `main`; otherwise stop and tell the
  owner.
- Read `state.md`, including "Workflow changes to upstream": those lines may now be in the
  template, or may be lost by the update if they were made inside shared text.
- Clone the template into a fresh temporary folder outside the project:
  `git clone https://github.com/dk-notice/claude-project-template "$TMP/template"`
  (`$TMP` from `mktemp -d`; the whole history, which is small, so the project's last update can
  be dated: `git -C "$TMP/template" log -1 --format=%cs <template_commit from the project's
  .template-lock.json>`). Always run the template's own copy of the script, not this
  project's: it knows the template's current file list.

Rename the session "Template update".

## 2. Which case

**`.template-lock.json` exists:** a regular update. Go to step 3.

**It doesn't:** the project was made before the template had shared blocks, so this is its first
move to that layout. Do this first, and show it to the owner as part of step 4:

1. Compare each file that has blocks in the template (`grep -rl "template:start"` there, plus
   `CLAUDE.md`) with the project's copy. Find what is the project's own inside the parts that will
   become shared: a project rule added to "How we work", language rules in "Code style", test-tool
   notes in "Testing", extra entries in `.gitignore`, project checks in `check-docs.py`, extra
   batch-end checks in `docs/howto.md`.
2. Rearrange the project's files to the template's layout: the same markers with the same block
   names, in the same places. Move each project-specific piece outside its block, into the
   matching project section the template has (in `CLAUDE.md`: "Architecture (fixed)", "Code style
   for this project", "Testing in this project", or a new project section after those; in
   `docs/howto.md`: the project sections, "Reading by kind of step", "Project-specific checks" and
   "Project additions"; below the block in `.gitignore`; in `check-docs.py`, the settings at the top
   and checks between the blocks). Give a project section the template's name where one exists
   (e.g. "Checking it works"), and fix the project's links and pointers to any section renamed.
   Copy the template's whole files the project lacks only through the script, in step 5.
3. **The project's skills** (`.claude/skills/` files the template owns): compare each with the
   template's. A step that only fits this project moves to the project's docs where the
   template's skill already looks: "Checking it works" (access to ask for, how to launch),
   "Reading by kind of step", "Project additions", `CLAUDE.md`'s project sections. A step every
   project would want, missing from the template, is a template change: list it for the owner
   and stop the update until the template has it (or the owner drops it); otherwise the update
   would lose it.
4. Keep a list of every piece moved and every project rule that differs from the template's: the
   owner sees it in step 4. Nothing project-specific may be dropped; when unsure whether a line is
   generic or the project's, treat it as the project's and move it out.

## 3. Dry run

From the project's root:

```sh
python3 "$TMP/template/scripts/template.py" update --from "$TMP/template"
```

It prints each file or block it would add, update or delete, a diff of each, notes, and any
CONFLICT: shared text edited here since the last update, which an update would overwrite. It
writes nothing.

Also compare, as suggestions only, the template's versions of files the project owns and the
script doesn't touch: `.github/workflows/ci.yml`, "Part 2" of `docs/plan.md`,
`.claude/settings.json`. Mention a difference only if the project would plausibly want it.

## 4. Tell the owner, then stop

In plain words, grouped, not as diffs:

- **New and changed rules:** what Claude will do differently from now on, one line each.
- **Skills:** new ones and what each is for; changed ones, in a line.
- **Files** added or removed, and **notes** from the script.
- **First move only:** what was moved out of the shared text, and project rules that differ from
  the template's.
- **Conflicts**, each with what the local edit was and a recommendation: move it outside the block
  (it's this project's), or let the template's text replace it and, if every project would want
  it, add a line under "Workflow changes to upstream".
- **Rules the project doesn't meet yet** (no architecture test, ...; CI is optional): offer each as
  a follow-up step for `docs/plan.md` or `docs/tweaks.md`. They aren't built in this session.
- **Guards brought in for the first time** (the update adds `scripts/guard.py`): the hand-made
  parts listed in the template's `TEMPLATE.md`, "Moving a project to the guards", with the
  settings proposed for this project's test tool. They're done in this update, not later: the
  hooks are live as soon as the update is applied, and until the project's `scripts/test.sh`
  writes the pass marker the guard refuses every push to `main`, this update's included.
- **Hand edits** that the template's `TEMPLATE.md` lists in its dated sections ("By hand") added
  since this project's last update: `git -C "$TMP/template" diff <template_commit> -- TEMPLATE.md`
  shows them. For example a line in the project's own `scripts/test.sh`: each with what it
  changes. They're done in this update.
- **New settings** that a shared script reads from its top, outside its block (e.g.
  `NOT_READ_BY_TESTS` in `scripts/guard.py`, the template's `TEMPLATE.md` says which are new): propose
  this project's value. Until it is set, the script keeps its safe default.
- **History still in the plan:** if `docs/finished.md` doesn't exist and `docs/plan.md` has any
  of "Finished batches", "Finished steps" or "Batch-end checks", they move (step 5). Say how many
  lines `plan.md` has now and will have after.
- **Now shared:** project text that only repeats a rule the template has adopted (often a
  project's own workflow fix that went upstream), with a recommendation to delete it.
- **Suggestions** from the comparison in step 3.

**Wait for the owner's OK.**

## 5. Apply

- A new branch from `main`: `template-update-<YYYY-MM-DD>`.
- First move only: commit the rearrangement from step 2 on its own first, so it reviews apart from
  the template's text.
- Run the script again with `--apply`. Add `--force` only when every conflict it lists is one the
  owner agreed to overwrite.
- **History out of the plan** (once per project, when step 4 found it): create
  `docs/finished.md` with the template's intro (its copy in `$TMP/template/docs/finished.md`),
  then move the sections "Finished batches", "Finished steps" and "Batch-end checks" from
  `docs/plan.md` into it, in that order, word for word: headings, intro lines and every row. A
  section the project lacks gets the template's empty one. Then fix the project's own pointers
  to them: `plan.md`'s intro and Part 2 lines ("listed in the table below", "noted under
  'Batch-end checks' above"), `state.md`'s "Where things are" row for `docs/plan.md` plus a row
  for `docs/finished.md`, and any link to `plan.md#finished-steps` or a similar anchor
  (`grep -rn "Finished steps\|Finished batches\|Batch-end checks\|plan.md#" --include='*.md' .`).
  Check nothing was lost: the moved sections' line count in `finished.md` equals what left
  `plan.md`. Commit it on its own ("Step history moves to docs/finished.md").
- Project text that only repeats a rule the template now holds (a project's own copy of a
  workflow change, now shared): list it in step 4 and, with the owner's OK, delete it here.
- Make any project-side changes the owner agreed to (moved pieces, follow-ups written into
  `docs/plan.md` or `docs/tweaks.md`, suggestions taken). In `state.md`, delete "Workflow changes
  to upstream" lines that the template now has.
- Guards brought in for the first time: do the hand-made parts agreed in step 4, and prove the
  pass marker once (a full passing run on a clean checkout writes the commit to
  `build/tests-passed`).
- Commit, then `scripts/test.sh`, `scripts/check-docs.py` and `scripts/check-tests.py` must pass
  on the branch's last commit, with nothing uncommitted (the guard, newly updated, refuses the
  merge otherwise). The doc check also confirms that the shared text matches the lock.
- Read the result once as the next session would: `CLAUDE.md` top to bottom, and each changed
  skill. Pointers must lead to sections that exist, and no project rule may be left inside a
  shared block.

## 6. Merge

As in `/next-step`, step 5 (the "Land it" and CI bullets): `python3 scripts/land.py <branch>
"Template update: <template commit> …"`, the message listing the changes in a line each. No review agent and
no fact-check agent: the template's text was reviewed where it was written. Delete the temporary
clone. Tell the owner what changed, which checks ran, and any follow-ups now in the plan.
