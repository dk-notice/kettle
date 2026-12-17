#!/usr/bin/env python3
"""Keep a project's shared workflow text in step with dk-notice/claude-project-template.

    scripts/template.py check                     # did anyone edit the shared text here?
    scripts/template.py update --from <checkout>  # what would an update change? (dry run)
    scripts/template.py update --from <checkout> --apply [--force]
    scripts/template.py stamp                     # in the template only: record the hashes
    scripts/template.py install --from <checkout> --to <project> [--apply]
        # taking over an existing project: copy in every template file it doesn't have yet;
        # a file it has is listed, never overwritten (/takeover-project decides each one)

What the template owns, and a project doesn't edit:

- **Whole files** listed in WHOLE_FILES below (the skills, this script, the feature page
  template). An update replaces them. A project may delete one (e.g. the start-project skill
  after step 0); an update then leaves it deleted.
- **Blocks** of text inside other files, between a start and an end marker:

      <!-- template:start NAME -->          # template:start NAME
      ...                                   ...
      <!-- template:end NAME -->            # template:end NAME

  (HTML comments in Markdown, `#` comments elsewhere.) Everything outside the markers belongs to
  the project. An update replaces only the text between the markers.
- **Keys** of JSON files, listed in OWNED_KEYS (the "hooks" of `.claude/settings.json`). JSON
  can't hold markers, so the template owns named top-level keys instead; the rest of the file
  (a project's permissions) is the project's. An update replaces only those keys. A project's own
  hook would sit inside the template's key, so an update reports it as a conflict rather than
  dropping it.

`.template-lock.json` records a hash of each whole file, block and key as the template last shipped
it, so `check` can tell when one was edited by hand (an update would lose that edit), and
`update` can tell a project's edit from an old version.

`update` runs the incoming template's copy of this script (the skill says how), so a newer
template's file list and rules apply. It changes nothing without --apply, and with --apply it
stops before writing anything if a hand edit would be lost, unless --force is given.
"""
import argparse
import difflib
import hashlib
import json
import os
import re
import subprocess
import sys
from pathlib import Path

WHOLE_FILES = [
    ".claude/skills/next-step/SKILL.md",
    ".claude/skills/light-step/SKILL.md",
    ".claude/skills/start-project/SKILL.md",
    ".claude/skills/update-from-template/SKILL.md",
    "docs/features/_template.md",
    "scripts/land.py",
    "scripts/record-pass.py",
    "scripts/session-start.py",
    "scripts/template.py",
]
# JSON files whose named top-level keys the template owns.
OWNED_KEYS = {
    ".claude/settings.json": ["hooks"],
}
LOCK = ".template-lock.json"
START = re.compile(r"^\s*(?:<!--|#)\s*template:start\s+([\w-]+)\s*(?:-->)?\s*$")
END = re.compile(r"^\s*(?:<!--|#)\s*template:end\s+([\w-]+)\s*(?:-->)?\s*$")
TEXT_SUFFIXES = {".md", ".py", ".sh", ".yml", ".yaml", ".toml", ".txt", ""}


def digest(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]


def read(path):
    return path.read_text(encoding="utf-8") if path.exists() else None


def blocks_of(text, where):
    """{name: (first line index inside, index of end marker)} for one file's text."""
    found, open_name, open_at = {}, None, None
    for i, line in enumerate(text.splitlines()):
        start, end = START.match(line), END.match(line)
        if start:
            if open_name:
                raise SystemExit(f"{where}:{i + 1}: block {start[1]} starts inside {open_name}")
            if start[1] in found:
                raise SystemExit(f"{where}:{i + 1}: block {start[1]} appears twice")
            open_name, open_at = start[1], i + 1
        elif end:
            if end[1] != open_name:
                raise SystemExit(f"{where}:{i + 1}: end of {end[1]} without its start")
            found[open_name] = (open_at, i)
            open_name = None
    if open_name:
        raise SystemExit(f"{where}: block {open_name} has no end marker")
    return found


def block_text(text, span):
    lines = text.splitlines()
    return "\n".join(lines[span[0]:span[1]])


def read_json(path):
    text = read(path)
    if text is None:
        return None
    try:
        return json.loads(text)
    except json.JSONDecodeError as e:
        raise SystemExit(f"{path}: not valid JSON ({e})")


def key_text(value):
    """A key's value as stable text, for hashing and diffs."""
    return json.dumps(value, indent=2, sort_keys=True)


def owned_keys(root):
    """{"file#key": value} for each owned key present under root."""
    found = {}
    for rel, names in OWNED_KEYS.items():
        data = read_json(root / rel)
        if not isinstance(data, dict):
            continue
        for name in names:
            if name in data:
                found[f"{rel}#{name}"] = data[name]
    return found


def tracked_files(root):
    out = subprocess.run(["git", "ls-files", "--cached", "--others", "--exclude-standard"],
                         cwd=root, capture_output=True, text=True, check=True).stdout
    return sorted(p for p in out.splitlines()
                  if Path(p).suffix in TEXT_SUFFIXES or Path(p).name.startswith("."))


def inventory(root):
    """Current hashes of the whole files and every block under root."""
    files, blocks, texts = {}, {}, {}
    for rel in WHOLE_FILES:
        text = read(root / rel)
        if text is not None:
            files[rel] = digest(text)
    for rel in tracked_files(root):
        if rel in WHOLE_FILES:
            continue
        path = root / rel
        if not path.is_file():
            continue
        try:
            text = path.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            continue
        if "template:start" not in text:
            continue
        texts[rel] = text
        for name, span in blocks_of(text, rel).items():
            blocks[f"{rel}#{name}"] = digest(block_text(text, span))
    return files, blocks, texts


def load_lock(root):
    text = read(root / LOCK)
    return json.loads(text) if text else None


def write_lock(root, commit, files, blocks, keys):
    data = {"template_commit": commit, "files": dict(sorted(files.items())),
            "blocks": dict(sorted(blocks.items())), "keys": dict(sorted(keys.items()))}
    (root / LOCK).write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")


def cmd_stamp(root):
    files, blocks, _ = inventory(root)
    keys = {k: digest(key_text(v)) for k, v in owned_keys(root).items()}
    write_lock(root, "template", files, blocks, keys)
    print(f"{LOCK}: {len(files)} files, {len(blocks)} blocks, {len(keys)} keys")


def cmd_check(root):
    lock = load_lock(root)
    if lock is None:
        return 0
    files, blocks, _ = inventory(root)
    problems = []
    for rel, h in files.items():
        if rel in lock["files"] and lock["files"][rel] != h:
            problems.append(f"{rel}: template file edited by hand")
    for key, h in blocks.items():
        if key not in lock["blocks"]:
            problems.append(f"{key.replace('#', ': block ')}: not in {LOCK}")
        elif lock["blocks"][key] != h:
            problems.append(f"{key.replace('#', ': block ')}: shared text edited by hand")
    locked_keys = lock.get("keys", {})
    for key, value in owned_keys(root).items():
        label = key.replace("#", ': key "') + '"'
        if key not in locked_keys:
            problems.append(f"{label}: not in {LOCK}")
        elif locked_keys[key] != digest(key_text(value)):
            problems.append(f"{label}: shared settings edited by hand")
    for p in problems:
        print(p)
    if problems:
        print("An update from the template would overwrite these edits. In a project: move the "
              "change outside the block, or note it under 'Workflow changes to upstream' in "
              "state.md and undo it. In the template itself: run scripts/template.py stamp.")
    return 1 if problems else 0


def show_diff(label, old, new):
    lines = difflib.unified_diff((old or "").splitlines(), (new or "").splitlines(),
                                 f"{label} (here)", f"{label} (template)", lineterm="", n=1)
    for line in lines:
        print("    " + line)


def cmd_update(root, source, apply, force):
    t_lock = load_lock(source)
    if t_lock is None:
        raise SystemExit(f"{source} has no {LOCK}: is it a checkout of the template?")
    t_files, t_blocks, t_texts = inventory(source)
    t_keys = owned_keys(source)
    t_key_hashes = {k: digest(key_text(v)) for k, v in t_keys.items()}
    if (t_files != t_lock["files"] or t_blocks != t_lock["blocks"]
            or t_key_hashes != t_lock.get("keys", {})):
        raise SystemExit(f"the template at {source} isn't stamped (run its scripts/template.py "
                         "stamp there): stopping")
    commit = subprocess.run(["git", "rev-parse", "--short", "HEAD"], cwd=source,
                            capture_output=True, text=True).stdout.strip() or "unknown"
    p_lock = load_lock(root)
    first = p_lock is None
    p_files_old = {} if first else p_lock["files"]
    p_blocks_old = {} if first else p_lock["blocks"]
    p_keys_old = {} if first else p_lock.get("keys", {})
    _, p_blocks, p_texts = inventory(root)

    writes, deletes, notes, conflicts = {}, [], [], []

    # Whole files.
    for rel in WHOLE_FILES:
        new, here = read(source / rel), read(root / rel)
        if new is None:
            continue
        if here is None:
            if rel in p_files_old:
                notes.append(f"{rel}: deleted here earlier; left deleted")
            else:
                writes[rel] = new
                print(f"add      {rel}")
            continue
        if here == new:
            continue
        if rel in p_files_old and digest(here) != p_files_old[rel]:
            conflicts.append(rel)
            print(f"CONFLICT {rel}: edited here since the last update")
        else:
            print(f"update   {rel}")
        show_diff(rel, here, new)
        writes[rel] = new
    for rel in p_files_old:
        if rel not in WHOLE_FILES and (root / rel).exists():
            here = read(root / rel)
            if digest(here) == p_files_old[rel]:
                deletes.append(rel)
                print(f"delete   {rel}: the template no longer has it")
            else:
                notes.append(f"{rel}: the template dropped it, but it was edited here; left alone")

    # Blocks.
    texts = dict(p_texts)
    for key in t_lock["blocks"]:
        rel, name = key.split("#")
        t_text = t_texts[rel]
        new = block_text(t_text, blocks_of(t_text, rel)[name])
        here_text = texts.get(rel, read(root / rel))
        if here_text is None:
            if any(k.startswith(rel + "#") for k in p_blocks_old):
                notes.append(f"{rel}: deleted here earlier; left deleted")
            else:
                texts[rel] = t_text
                writes[rel] = t_text
                print(f"add      {rel} (the template's whole file: fill in its project parts)")
            continue
        spans = blocks_of(here_text, rel)
        if name not in spans:
            marker = "<!--" if rel.endswith(".md") else "#"
            close = " -->" if marker == "<!--" else ""
            added = (f"{marker} template:start {name}{close}\n{new}\n"
                     f"{marker} template:end {name}{close}\n")
            texts[rel] = here_text.rstrip("\n") + "\n\n" + added
            writes[rel] = texts[rel]
            print(f"add      {rel}: block {name}, at the end of the file (move it if it "
                  "belongs elsewhere)")
            continue
        old = block_text(here_text, spans[name])
        if old == new:
            continue
        if not first and key in p_blocks_old and digest(old) != p_blocks_old[key]:
            conflicts.append(key)
            print(f"CONFLICT {rel}: block {name} edited here since the last update")
        else:
            print(f"update   {rel}: block {name}")
        show_diff(f"{rel} [{name}]", old, new)
        lines = here_text.splitlines()
        start, end = spans[name]
        # split("\n"), not splitlines(): a block that ends in a blank line keeps it.
        lines[start:end] = new.split("\n") if new else []
        texts[rel] = "\n".join(lines) + ("\n" if here_text.endswith("\n") else "")
        writes[rel] = texts[rel]
    retired = [k for k in p_blocks if k not in t_lock["blocks"]]
    for key in retired:
        notes.append(f"{key.replace('#', ': block ')}: the template no longer has it; still "
                     "here (remove it by hand if it's no longer wanted)")

    # Keys of JSON files. Each file is parsed once; the project's other keys keep their order.
    p_json, kept_keys = {}, {}
    for key in sorted(set(t_keys) | set(p_keys_old)):
        rel, name = key.split("#")
        if rel not in p_json:
            p_json[rel] = read_json(root / rel)
        data = p_json[rel]
        label = f'{rel}: key "{name}"'
        if data is not None and not isinstance(data, dict):
            raise SystemExit(f"{rel}: not a JSON object")
        here = None if data is None else data.get(name)
        if key not in t_keys:   # the template dropped it
            if here is None:
                continue
            if digest(key_text(here)) == p_keys_old[key]:
                del data[name]
                writes[rel] = None
                print(f"delete   {label}: the template no longer has it")
            else:
                kept_keys[key] = digest(key_text(here))
                notes.append(f"{label}: the template dropped it, but it was edited here; left alone")
            continue
        new = t_keys[key]
        if here == new:
            continue
        if here is not None and key in p_keys_old and digest(key_text(here)) != p_keys_old[key]:
            conflicts.append(key)
            print(f"CONFLICT {label}: edited here since the last update")
        elif here is not None and key not in p_keys_old:
            conflicts.append(key)
            print(f"CONFLICT {label}: the project has its own; the template's would replace it")
        else:
            print(f"{'update  ' if here is not None else 'add     '} {label}")
        show_diff(label, None if here is None else key_text(here), key_text(new))
        if data is None:
            data = p_json[rel] = {}
        data[name] = new
        writes[rel] = None
    for rel, data in p_json.items():
        if rel in writes:
            writes[rel] = json.dumps(data, indent=2) + "\n"

    for n in notes:
        print(f"note     {n}")
    if not writes and not deletes:
        print(f"Nothing to change: up to date with template {commit}.")
    if not apply:
        if writes or deletes:
            print("Dry run: nothing written. Add --apply to make these changes.")
        return 1 if conflicts else 0
    if conflicts and not force:
        print("Stopped: nothing written. The conflicts above would lose edits made here. Move "
              "each edit outside the shared text (or upstream), then run again, or add --force "
              "to overwrite them.")
        return 1
    for rel, text in writes.items():
        (root / rel).parent.mkdir(parents=True, exist_ok=True)
        (root / rel).write_text(text, encoding="utf-8")
        if (source / rel).exists():
            (root / rel).chmod((source / rel).stat().st_mode)   # keeps scripts executable
    for rel in deletes:
        (root / rel).unlink()
    files = dict(t_lock["files"])
    blocks = dict(t_lock["blocks"])
    for key in retired:
        rel, name = key.split("#")
        blocks[key] = digest(block_text(texts[rel], blocks_of(texts[rel], rel)[name]))
    write_lock(root, commit, files, blocks, {**t_lock.get("keys", {}), **kept_keys})
    print(f"Updated to template {commit}: {len(writes)} files written, {len(deletes)} deleted.")
    return 0


def cmd_install(root, source, apply):
    """Copy the template's committed files that the project lacks; list the ones it has."""
    def git(*args, cwd=source):
        return subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True)
    if git("status", "--porcelain").stdout:
        print(f"{source} has uncommitted changes: commit them first, so what is copied is the "
              "template as committed (its lock describes that).", file=sys.stderr)
        return 1
    if git("rev-parse", "--git-dir", cwd=root).returncode != 0:
        print(f"{root} is not a git repository.", file=sys.stderr)
        return 1
    files = [f for f in git("ls-files", "-z").stdout.split("\0") if f]
    # lexists: a broken link counts as there, so nothing is written through it.
    existing = [rel for rel in files if os.path.lexists(root / rel)]
    added = [rel for rel in files if rel not in existing]
    blocked = sorted({str(parent.relative_to(root)) for rel in added
                      for parent in (root / rel).parents
                      if parent != root and root in parent.parents and parent.is_file()})
    for rel in added:
        print(f"add      {rel}")
    for rel in existing:
        print(f"exists   {rel} (kept as it is)")
    if blocked:
        print("A file stands where a template folder goes: " + ", ".join(blocked) +
              ". Nothing copied.", file=sys.stderr)
        return 1
    for rel in added if apply else []:
        (root / rel).parent.mkdir(parents=True, exist_ok=True)
        (root / rel).write_bytes((source / rel).read_bytes())
        (root / rel).chmod((source / rel).stat().st_mode)   # keeps scripts executable
    print(f"{'Installed' if apply else 'Dry run'}: {len(added)} files "
          f"{'added' if apply else 'to add'}, {len(existing)} already there."
          + ("" if apply else " Add --apply to copy them."))
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("check")
    sub.add_parser("stamp")
    up = sub.add_parser("update")
    up.add_argument("--from", dest="source", required=True, type=Path,
                    help="a checkout of the template")
    up.add_argument("--apply", action="store_true")
    up.add_argument("--force", action="store_true")
    up.add_argument("--to", dest="target", type=Path, default=Path.cwd(),
                    help="the project (default: the current folder)")
    ins = sub.add_parser("install")
    ins.add_argument("--from", dest="source", required=True, type=Path,
                     help="a checkout of the template")
    ins.add_argument("--to", dest="target", required=True, type=Path, help="the project")
    ins.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    if args.command == "install":
        sys.exit(cmd_install(args.target.resolve(), args.source.resolve(), args.apply))
    if args.command == "update":
        root = args.target.resolve()
        sys.exit(cmd_update(root, args.source.resolve(), args.apply, args.force))
    root = Path(__file__).resolve().parent.parent
    sys.exit(cmd_stamp(root) if args.command == "stamp" else cmd_check(root))


if __name__ == "__main__":
    main()
