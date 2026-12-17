#!/usr/bin/env python3
"""Record a full, passing test run, so the guard and the tests check can read it.

scripts/test.sh calls it twice in a full run (no arguments), and never for one group or test:

    python3 scripts/record-pass.py --start   # before the tests: forget the last pass
    python3 scripts/record-pass.py           # after every test passed
    python3 scripts/record-pass.py --seconds 21.5   # the same, with the test tool's own timing

Without --seconds the run time is the whole run since --start, a build included, so a cold build
reads as slower tests. When the test tool reports how long the tests took, test.sh passes that.

The second call, on a checkout with nothing uncommitted and no untracked files git doesn't
ignore (`git status --porcelain` empty), writes the commit to build/tests-passed (scripts/guard.py
lets a push to main through only when a pass covers it) and appends "<commit> <seconds>" to
build/test-times.log (scripts/check-tests.py reports a step's test cost from it). With anything
uncommitted or untracked it records nothing and says so: the tests may have passed only because
of a file the commit lacks.

Shared with the template (WHOLE_FILES in scripts/template.py), so a change here reaches every
project with /update-from-template; each project's own test.sh only calls it.
"""
import subprocess
import sys
import time
from pathlib import Path

root = Path(__file__).resolve().parent.parent
build = root / "build"
MARKER = build / "tests-passed"
STARTED = build / "tests-started"
TIMES_LOG = build / "test-times.log"


def git(*args):
    out = subprocess.run(["git", "-C", str(root), *args], capture_output=True, text=True)
    return out.stdout if out.returncode == 0 else None


def main():
    build.mkdir(exist_ok=True)
    if sys.argv[1:] == ["--start"]:
        MARKER.unlink(missing_ok=True)
        STARTED.write_text(f"{time.time():.0f}\n")
        return 0
    status = git("status", "--porcelain")
    if status is None:
        print("Pass not recorded: git status failed.")
        return 0
    if status:
        print("Pass not recorded: uncommitted or untracked files (git status --short). Commit "
              "them, or ignore what the tests write, and run again.")
        return 0
    head = (git("rev-parse", "--verify", "-q", "HEAD") or "").strip()
    if not head:
        print("Pass not recorded: no commit yet.")
        return 0
    MARKER.write_text(head + "\n")
    try:
        if sys.argv[1:2] == ["--seconds"]:
            seconds = round(float(sys.argv[2]))
        else:
            seconds = round(time.time() - float(STARTED.read_text()))
    except (OSError, ValueError, IndexError):
        return 0   # no time known: the pass stands, its time isn't logged
    with TIMES_LOG.open("a") as log:
        log.write(f"{head} {seconds}\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
