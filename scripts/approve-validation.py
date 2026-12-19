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
after showing the owner): show them the table first. --store refuses numbers from a checkout
with uncommitted changes, so every approved file names a commit that produced it.
"""
import json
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
            if "with no uncommitted changes" not in fresh["run"]:
                refused.append(file.stem)
                continue
            APPROVED.mkdir(exist_ok=True)
            target.write_text(file.read_text())
            print("  stored")
    if refused:
        sys.exit(
            "\nNot stored, the run had uncommitted changes: " + ", ".join(refused)
            + ". Commit, run the suite again, then store."
        )


if __name__ == "__main__":
    main()
