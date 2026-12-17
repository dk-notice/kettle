#!/usr/bin/env python3
# This project's settings for the shared checks below (the project's own: an update never changes
# them).
# Docs in docs/ that name files not written yet, or files of other projects: check 2 skips them.
NOT_CURRENT = {"plan.md", "finished.md", "ideas.md", "references.md", "_template.md"}
# Paths that tools write and git ignores, so the docs may name them before they exist.
GENERATED = ("build/",)
# Folders a path in the docs may leave out at its start (e.g. "src/" for `model/Scene.py`).
PATH_PREFIXES = ()
# File extensions to check besides the usual ones.
EXTRA_EXTENSIONS = set()
# Names the docs mention that aren't repository files (inside a user's document, on another machine).
# src/render: the renderer's folder, named in the layer table before step 4 creates it; drop it then.
IGNORE = {"src/render"}
# Check 4: the most bytes state.md may hold (None: no limit). Over it, per-feature lines belong on
# their feature pages.
STATE_LIMIT = 16_000

# template:start main
"""Mechanical checks on the docs: things a script can settle exactly, so readers needn't.

    scripts/check-docs.py

1. Every relative Markdown link points at a file that exists, and its #section at a heading there
   (GitHub's rule for heading anchors). Checked in every tracked .md file.
2. Every file path named in backticks (`src/model/Scene.py`, `scripts/test.sh`) exists. Checked:
   names with a known extension, and slash paths that start in a top-level folder of the
   repository. Generated paths (GENERATED, e.g. `build/`) are skipped. Checked in the current
   docs only: the README, CLAUDE.md, docs/*.md and docs/features/, except NOT_CURRENT (the plan
   and the ideas list name files not written yet; so does state.md's "Next", so it's left out) and
   docs/finished.md (history: it names files that have since moved). Placeholders (`X.swift`, `<name>`) are skipped. A bare file
   name passes if any tracked file has that name; a path passes if it exists beside the doc or
   with one of PATH_PREFIXES in front. Names in IGNORE, paths git ignores (local or generated
   files), bare extensions (`.json`), HTML comments and CLAUDE.md's shared rules (they name files
   only some projects have) are skipped.
3. docs/plan.md and docs/ideas.md say each thing once: no "**Planned: step N**" in ideas.md (a
   promoted idea moves into its step), no "**Done" or "**Built" marker there, no section in
   plan.md for a step in the "Finished steps" table (a heading "### 28 — Name" or a line
   "- **28 — Name**"), and each entry under ideas.md's "Not taken" and "Not wanted" at most
   NOT_ENTRY_LIMIT characters (one line: what, a few words why, the tag). The table is read from
   docs/finished.md, or from plan.md in a project that hasn't moved its history yet; with both,
   plan.md's copy is reported (the history belongs in finished.md).
4. state.md is no bigger than STATE_LIMIT bytes, if the settings set one: every session reads it
   in full, so it mustn't turn into a second set of feature pages.
5. The text shared with the template wasn't edited by hand (`scripts/template.py check`).

The settings above the shared block are the project's. Add project-specific checks between the
two shared blocks below (test names named in the docs exist, a count in a doc matches the code).
Prints each problem as file:line and exits 1 if there were any. It cannot tell whether a sentence
is true: that is the fact-check agent's job (docs/howto.md, "Docs for a step").
"""
import re
import subprocess
import sys
from pathlib import Path

root = Path(__file__).resolve().parent.parent
# A project's settings section may lack a setting an older template didn't have.
# finished.md is history whatever the settings say: older settings sections predate it.
NOT_CURRENT = set(globals().get("NOT_CURRENT", {"plan.md", "ideas.md", "references.md",
                                                "_template.md"})) | {"finished.md"}
GENERATED = tuple(globals().get("GENERATED", ("build/",)))
PATH_PREFIXES = tuple(globals().get("PATH_PREFIXES", ()))
IGNORE = set(globals().get("IGNORE", set()))
STATE_LIMIT = globals().get("STATE_LIMIT")
START = re.compile(r"^\s*<!--\s*template:start\s")   # shared-text markers (scripts/template.py)
END = re.compile(r"^\s*<!--\s*template:end\s")
EXTENSIONS = {"md", "py", "sh", "js", "ts", "tsx", "jsx", "json", "toml", "yaml", "yml", "swift",
              "metal", "h", "c", "cc", "cpp", "rs", "go", "rb", "java", "kt", "html", "css",
              "sql"} | set(globals().get("EXTRA_EXTENSIONS", set()))

tracked = subprocess.run(["git", "ls-files", "--cached", "--others", "--exclude-standard"],
                         cwd=root, capture_output=True, text=True, check=True)
files = [root / line for line in tracked.stdout.splitlines()]
existing = {f.relative_to(root).as_posix() for f in files if f.exists()}
names = {Path(p).name for p in existing}
dirs = {Path(p).parent.as_posix() for p in existing}
top_level = {p.split("/")[0] for p in existing if "/" in p}
dirs |= {"/".join(d.split("/")[:i]) for d in list(dirs) for i in range(1, d.count("/") + 2)}
markdown = [f for f in files if f.suffix == ".md" and f.exists()]
current = [f for f in markdown
           if f.name not in NOT_CURRENT and (
               f.parent == root / "docs" / "features" or f.parent == root / "docs"
               or f in (root / "README.md", root / "CLAUDE.md"))]

problems = []


def report(path, line_no, message):
    problems.append(f"{path.relative_to(root)}:{line_no}: {message}")


def anchor(heading):
    """GitHub's anchor for a heading: a link keeps only its text; lower case; punctuation other
    than hyphens and underscores dropped; spaces to hyphens."""
    text = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", heading).strip().lower()
    text = re.sub(r"[^\w\- ]", "", text)
    return text.replace(" ", "-")


def anchors_of(path):
    found, counts, in_code = set(), {}, False
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.startswith("```"):
            in_code = not in_code
        m = None if in_code else re.match(r"#{1,6}\s+(.*)", line)
        if m:
            a = anchor(m.group(1))
            n = counts.get(a, 0)
            found.add(a if n == 0 else f"{a}-{n}")
            counts[a] = n + 1
    return found


def lines_outside_code(path, skip_shared=False):
    """Lines outside fenced code blocks and HTML comments (a comment may span lines or start
    mid-line). With skip_shared, also outside the template's shared blocks: CLAUDE.md's rules name
    files only some projects have (TAKEOVER.md, the CI workflow); the template checks them."""
    text = path.read_text(encoding="utf-8")
    shared, inside = set(), False
    for no, line in enumerate(text.splitlines(), 1):
        if START.match(line):
            inside = True
        elif END.match(line):
            inside = False
        elif inside and skip_shared:
            shared.add(no)
    text = re.sub(r"<!--.*?(?:-->|\Z)", lambda m: "\n" * m.group(0).count("\n"), text, flags=re.DOTALL)
    in_code = False
    for no, line in enumerate(text.splitlines(), 1):
        if line.startswith("```"):
            in_code = not in_code
            continue
        if not in_code and no not in shared:
            yield no, line


def ignored(name):
    """A path git ignores is local or generated (.claude/settings.local.json), not missing."""
    return subprocess.run(["git", "-C", str(root), "check-ignore", "-q", "--no-index", name],
                          capture_output=True).returncode == 0


# 1. Links and anchors.
for md in markdown:
    for no, line in lines_outside_code(md):
        for target in re.findall(r"\]\(([^)\s]+)\)", line):
            if re.match(r"<?[a-z]+:", target) or target.startswith("/"):   # also <https:…>
                continue
            file_part, _, section = target.partition("#")
            dest = (md.parent / file_part).resolve() if file_part else md
            if not dest.exists():
                report(md, no, f"link to missing file: {target}")
            elif section and dest.suffix == ".md" and section not in anchors_of(dest):
                report(md, no, f"link to missing section: {target}")

# 2. Files named in backticks.
for md in current:
    for no, line in lines_outside_code(md, skip_shared=md.name == "CLAUDE.md"):
        for name in re.findall(r"`([^`\s]+)`", line):
            name = name.rstrip("/")
            if name.startswith(GENERATED) or name.startswith(("/", "-", "$", "~", "http")):
                continue
            if name in IGNORE or (name.startswith(".") and "/" not in name
                                  and name not in existing):   # an extension: `.json`
                continue
            base = Path(name).name
            ext = base.rsplit(".", 1)[-1] if "." in base.lstrip(".") else ""
            # A slash path without a known extension (an owner/repo name, a folder) is checked
            # only when it starts in one of the repository's own folders.
            first = name.split("/")[0]
            in_repo = "/" in name and (first in top_level
                                       or any(p + first in dirs for p in PATH_PREFIXES))
            if ext not in EXTENSIONS and not in_repo:
                continue
            # Placeholders: `X.swift`, `XSheets.swift`, `<name>`, `NN-notes.md`, `name.exr.json`.
            if (re.search(r"[<>*{}()…]|(^|/|\+)(X[A-Z.]|NN-)", name)
                    or base.split(".")[0] in {"X", "x", "name"}):
                continue
            if name in existing or name in dirs or ("/" not in name and name in names):
                continue
            if any(p + name in existing or p + name in dirs for p in PATH_PREFIXES):
                continue
            beside = (md.parent / name).resolve()   # relative to the doc itself
            if beside.exists() and root in beside.parents:
                continue
            if ignored(name):
                continue
            report(md, no, f"names a file that doesn't exist: {name}")

# 3. plan.md and ideas.md say each thing once.
NOT_ENTRY_LIMIT = 250   # about two wrapped lines: room for the tag, too short for a paragraph
plan, ideas = root / "docs" / "plan.md", root / "docs" / "ideas.md"
history = root / "docs" / "finished.md"


def finished_steps(doc):
    """Step numbers in doc's "## Finished steps" table, and the heading's line (None: no table)."""
    steps, heading, in_table = set(), None, False
    for no, line in enumerate(doc.read_text(encoding="utf-8").splitlines(), 1):
        if line.startswith("## Finished steps"):
            in_table, heading = True, no
        elif line.startswith("#"):
            in_table = False
        elif in_table and line.startswith("|"):
            cell = line.split("|")[1].strip()
            # "15", "27a", "27a–c" (27a, 27b and 27c), "34c-2", "31a, 31b".
            for num, a, b in re.findall(r"(\d+)([a-z])[–-]([a-z])", cell):
                steps |= {num + chr(c) for c in range(ord(a), ord(b) + 1)}
            steps |= set(re.findall(r"\d+[a-z]?(?:-\d+)?", cell))
    return steps, heading


if plan.exists():
    finished, plan_table = finished_steps(plan)
    if history.exists():
        if plan_table:
            report(plan, plan_table, "finished steps belong in docs/finished.md: move this "
                   "section there (and \"Finished batches\" and \"Batch-end checks\", if here)")
        finished |= finished_steps(history)[0]
    for no, line in lines_outside_code(plan):
        m = re.match(r"(?:#{2,4}\s+|\s*-\s+\*\*)(\d+[a-z]?(?:-\d+)?)\s+[—–]\s", line)
        if m and m.group(1) in finished:
            report(plan, no, f"step {m.group(1)} is finished: delete its section (its row stays)")
if ideas.exists():
    section, entry = None, None   # entry: [line number, text so far]
    def end_entry():
        if entry and len(entry[1]) > NOT_ENTRY_LIMIT:
            report(ideas, entry[0], f"{section} entry is {len(entry[1])} characters, over "
                   f"{NOT_ENTRY_LIMIT}: cut it to one line (longer reasoning: the feature page)")
    for no, line in lines_outside_code(ideas):
        if re.search(r"\*\*Planned: step", line):
            report(ideas, no, "promoted idea left in ideas.md: move its details into its step "
                   "in plan.md and delete it")
        if re.search(r"\*\*(Done|Built)\b", line):
            report(ideas, no, "built idea left in ideas.md: delete it")
        if line.startswith("#"):
            end_entry()
            entry = None
            section = next((s for s in ("Not taken", "Not wanted") if line.startswith("## " + s)),
                           None)
        elif section and line.startswith("- "):
            end_entry()
            entry = [no, line[2:].strip()]
        elif section and entry and line.strip():
            entry[1] += " " + line.strip()
        elif not line.strip():
            end_entry()
            entry = None
    end_entry()

# 4. state.md within its size limit.
state = root / "state.md"
if STATE_LIMIT and state.exists() and state.stat().st_size > STATE_LIMIT:
    report(state, 1, f"state.md is {state.stat().st_size:,} bytes, over {STATE_LIMIT:,}: "
           "move per-feature lines to their feature pages (the rules at its top)")

# 5. Shared template text not edited by hand.
template_script = root / "scripts" / "template.py"
if template_script.exists() and (root / ".template-lock.json").exists():
    result = subprocess.run([sys.executable, str(template_script), "check"],
                            capture_output=True, text=True)
    if result.returncode != 0:
        problems.extend(line for line in result.stdout.splitlines() if line.strip())
# template:end main

# Project-specific checks go here; report each problem with report(path, line_no, message).

# template:start report
for p in problems:
    print(p)
print(f"{len(problems)} problem(s) in {len(markdown)} Markdown files." if problems
      else f"Docs check passed: {len(markdown)} Markdown files.")
# A pass with nothing uncommitted records its commit: the guard lets a branch merge into main
# only once its last commit passed (scripts/guard.py, rule 7).
_marker = root / "build" / "check-docs-passed"
_marker.unlink(missing_ok=True)
_status = subprocess.run(["git", "-C", str(root), "status", "--porcelain"], capture_output=True,
                         text=True)
if not problems and _status.returncode == 0 and not _status.stdout:
    _marker.parent.mkdir(exist_ok=True)
    _marker.write_text(subprocess.run(["git", "-C", str(root), "rev-parse", "HEAD"],
                                      capture_output=True, text=True).stdout)
sys.exit(1 if problems else 0)
# template:end report
