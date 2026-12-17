---
name: update-template
description: In the template repository itself (dk-notice/claude-project-template), bring the projects' "Workflow changes to upstream" lines into the shared text - gather them from every project listed in TEMPLATE.md, group and reword them for any project, show the owner a plain list and wait for OK, edit the shared files and blocks, stamp the lock, dry-run each project's next update to show nothing of theirs is lost, then commit and push to main. Use when the owner types /update-template in a session opened in the template clone, or asks to copy the projects' workflow lessons into the template. Not for projects: there, /update-from-template brings the template in.
---

# Update template

The opposite direction of `/update-from-template`. Projects note workflow lessons that would fit
every project in their `state.md`, under "Workflow changes to upstream". This skill copies them
into the template's shared text: the files in `WHOLE_FILES` and the blocks between
`template:start NAME` and `template:end NAME` markers (`scripts/template.py` explains both).

It runs only in a clone of the template. **The projects are read-only here:** never edit, commit,
switch branches or run `--apply` in a project's own folder. A project deletes its copied lines
itself, at its next `/update-from-template`.

This skill is a maintainer's tool: it is not in `WHOLE_FILES`, so no project receives it, and
`/start-project` deletes it from a new project.

## 1. Start

- Check the session is in the template: `.template-lock.json` says `"template_commit":
  "template"` and `TEMPLATE.md` exists. Otherwise stop and tell the owner.
- Start from GitHub's latest (`CLAUDE.md`, "How we work"). `git status --short` must be empty and
  the branch `main`; `scripts/template.py check` must pass. Otherwise stop and tell the owner.
- Read `TEMPLATE.md`: "Projects made from this template" (the folders to read) and "Considered,
  not adopted" (lines already turned down; don't propose them again unless the project reworded
  them with a new reason).
- Read the shared text the lessons may land in: `CLAUDE.md`'s `rules` block, the skills,
  `docs/howto.md`'s blocks, the other blocks (`grep -rn "template:start" .`).

Rename the session "Template upstream".

## 2. Gather

For each project in the list, its folder is beside this clone (`../<folder>`). Read its `main`, not
whatever branch is checked out (another session may be mid-step there):

```sh
git -C ../<folder> show main:state.md
```

Take the lines under "Workflow changes to upstream" (not the section's two-line intro). Also
`git -C ../<folder> log -1 --format=%h main`, for the record. A missing folder, or a `main`
without the section, is reported, not guessed at. If a line points at project text for details
(a section of its `CLAUDE.md` or `docs/howto.md`, a skill of its own), read that too with
`git show main:<path>`.

## 3. Sort

- **Group** lines that say the same thing in different projects into one change.
- **Reword** each for any project: no project names, file names or numbers that only one project
  has; keep the concrete reason (what went wrong) in a short clause if it explains the rule.
  Match the target's style: short, plain, an example instead of a paragraph.
- **Place** each: which file or block, which section or step, and whether it is a new line or a
  change to an existing one. Prefer a sentence in an existing rule to a new rule. If the template
  already says it, it is "already there" (the project's next update will delete its line).
- **Prune for each one added.** Rules only ever being added is how the skills grow until a
  session skims them. For every new rule or step, look for one to cut, merge into it, or turn
  into a script check (a check enforces it without anyone reading it), and propose that too.
- **Set aside** what doesn't fit every project, each with a one-line reason: specific to one kind
  of project (a GPU, a platform), needs a design decision first, or would make the shared text
  longer than it is worth. When unsure, set it aside and say why: a rule that ships to every
  project should be one every project wants.
- **Bigger items** (a new skill, a new script check, a new block) are listed apart: each needs
  its own yes or no, and may be better as its own session.

## 4. Tell the owner, then stop

A plain list, not diffs:

- **To adopt:** each change in one sentence, where it goes (file, block, section), and which
  project(s) it came from.
- **Bigger items:** what each adds and what it would cost every project (more text to read,
  a new check that could fail).
- **To cut or turn into a check:** the pruning for each adoption, and the net change in lines of
  shared text (from `git diff --stat` once edited; estimated here).
- **Already there:** lines the template already holds.
- **Set aside:** each with its reason.
- **Missing:** projects that couldn't be read.

Ask with the question tool if the session has one. **Wait for the owner's OK.** Take out anything
the owner drops, and add it to "Considered, not adopted" with their reason.

## 5. Edit and stamp

- Edit only the shared text (and `TEMPLATE.md`). A change to a block goes inside its markers; a
  new block needs the same name in every project's copy of that file, and `/update-from-template`
  will add it at the end of the file there, so say so in the report.
- Read each changed passage once as a fresh session would: pointers lead to sections that exist,
  no rule is said twice, nothing contradicts a rule elsewhere.
- In `TEMPLATE.md`, "Considered, not adopted": add the lines set aside or dropped, each with its
  project, reason and date. Remove an entry there if its idea was adopted this time.
- `python3 scripts/template.py stamp`, then `python3 scripts/check-docs.py` and
  `python3 scripts/template.py check`: both must pass.

## 6. Dry-run each project

For each project, a throwaway copy of its `main` in a temporary folder (`$TMP` from
`mktemp -d`); `git clone` only reads the project:

```sh
git clone --quiet --branch main ../<folder> "$TMP/<folder>"
python3 scripts/template.py update --from . --to "$TMP/<folder>"
```

The script uses the template's working tree as it is now, edits included. It prints what this
project's next `/update-from-template` would add, update or delete, with diffs, notes and any
CONFLICT (shared text the project edited by hand, which the update would overwrite).

Then confirm no project text would be lost: apply it in the throwaway copy only, and compare
everything outside the shared blocks before and after.

```sh
python3 scripts/template.py update --from . --to "$TMP/<folder>" --apply --force
cd "$TMP/<folder>" && python3 - "$OLDPWD" <<'EOF'
import json, subprocess, sys
sys.path.insert(0, sys.argv[1] + "/scripts")
import template as t
def run(*a): return subprocess.run(a, capture_output=True, text=True).stdout
old_lock = json.loads(run("git", "show", "HEAD:" + t.LOCK) or "{}")
def outside(text, rel):
    lines, inside = text.splitlines(), set()
    for start, end in t.blocks_of(text, rel).values():
        inside.update(range(start, end))
    return [l for i, l in enumerate(lines) if i not in inside
            and l.strip() and not t.START.match(l) and not t.END.match(l)]
lost = [rel for rel in run("git", "diff", "--name-only", "HEAD").split()
        if rel not in t.WHOLE_FILES and rel != t.LOCK and rel not in old_lock.get("files", {})
        and outside(run("git", "show", "HEAD:" + rel), rel) != outside(open(rel).read(), rel)]
print("changed outside the shared text: " + ", ".join(lost) if lost else
      "project text unchanged")
sys.exit(1 if lost else 0)
EOF
cd "$OLDPWD"
```

"project text unchanged" is the expected result. Anything else is a bug in the edit or the
script: stop and tell the owner. Delete the temporary folder afterwards.

Tell the owner, per project, in plain words: what its next update would bring in, its
conflicts (each one means that project edited shared text; its own `/update-from-template` will
ask it to move the edit out), and which of its "Workflow changes to upstream" lines the update
should then delete.

## 7. Commit and push

One commit on `main` (the template has no step branches for this):

```
Upstream from projects: <one-line summary>

- <change> (from <project> <commit>)
- ...
Set aside: <line> (<project>): <reason>
```

Listing each adopted line with its project lets that project's `/update-from-template` match and
delete its own lines. Run `scripts/test.sh` (the template's own tests) as a command of its own;
after it passes, push `main` (the guard refuses the push without that pass). Never force-push; if GitHub refuses the push, stop and tell
the owner. Tell the owner what changed, which checks ran, and that each project picks the changes
up with `/update-from-template` in its own session.
