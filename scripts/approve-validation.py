#!/usr/bin/env python3
"""Show, and with --store keep, the validation numbers of the last run as the approved ones.

Each validation suite writes the numbers that carry a pass mark to build/validation/<suite>.json
and fails when one is more than twice as far off as in tests/validation/approved/<suite>.json
(tests/validation/approved.js). A run never writes the approved files. This script does, and only
when asked:

  scripts/approve-validation.py                    old against new, for every suite that ran
  scripts/approve-validation.py flat-slab          the same for one suite
  scripts/approve-validation.py --store [suite..]  copy the run's numbers over the approved ones

Storing is the owner's decision (CLAUDE.md, "Testing": a stored reference is re-approved only
after showing the owner): show them the table first. --store keeps only numbers the current
commit produced, with nothing uncommitted, and only if every one is a number:

- build/validation/ also holds files from older runs. Storing one would approve the numbers of
  a commit that may since have been undone.
- A run that blew up leaves an error that is not a number (null in the file). Stored, it would
  leave that number with nothing to be compared with.
"""
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FRESH = ROOT / "build" / "validation"
APPROVED = ROOT / "tests" / "validation" / "approved"


def shown(number):
    """A marked number as text: its error, or the value that must not change."""
    if number is None:
        return "none"
    if "exact" in number:
        return json.dumps(number["exact"])
    error = number["error"]
    return "not a number" if error is None else f"{error:.3g}"


def main():
    args = sys.argv[1:]
    store = "--store" in args
    suites = [a for a in args if a != "--store"]
    files = [FRESH / f"{s}.json" for s in suites] if suites else sorted(FRESH.glob("*.json"))
    if not files:
        sys.exit("No numbers in build/validation/: run scripts/test.sh validation first.")
    head = subprocess.run(
        ["git", "rev-parse", "--short", "HEAD"], cwd=ROOT, capture_output=True, text=True, check=True
    ).stdout.strip()
    refused = []
    for file in files:
        if not file.exists():
            sys.exit(f"No run of {file.stem} in build/validation/.")
        fresh = json.loads(file.read_text())
        target = APPROVED / file.name
        approved = json.loads(target.read_text()) if target.exists() else None
        print(f"\n{file.stem}: {fresh['run']}, on {fresh['gpu']}")
        if approved:
            print(f"  approved: {approved['run']}, on {approved['gpu']}")
        old = approved["numbers"] if approved else {}
        for name in sorted(set(old) | set(fresh["numbers"])):
            was, now = old.get(name), fresh["numbers"].get(name)
            mark = f"  (pass mark {now['mark']:g})" if now and "mark" in now else ""
            print(f"  {name}: {shown(was)} -> {shown(now)}{mark}")
        if store:
            broken = [n for n, v in fresh["numbers"].items() if "error" in v and v["error"] is None]
            if fresh["run"] != f"commit {head}, with no uncommitted changes":
                refused.append(f"{file.stem} (its run was at {fresh['run']}, not at commit {head} with nothing uncommitted)")
                continue
            if broken:
                refused.append(f"{file.stem} (not a number: {', '.join(broken)})")
                continue
            APPROVED.mkdir(exist_ok=True)
            target.write_text(file.read_text())
            print("  stored")
    if refused:
        sys.exit(
            "\nNot stored:\n  " + "\n  ".join(refused)
            + "\nCommit, run the suite again on that commit, then store."
        )


if __name__ == "__main__":
    main()
