#!/usr/bin/env python3
"""Land a finished step branch on main: the end of /next-step, step 5, in one command.

    python3 scripts/land.py <branch> "Step NN: what it did"

Run in the main checkout, on the branch, with nothing uncommitted, after the full
scripts/test.sh passed on its last commit. In order, stopping at the first problem with what to
do next:

1. scripts/check-docs.py, then scripts/check-tests.py (its "Test cost" line is for the report).
2. `git checkout main`, then the guard's merge check (scripts/guard.py, rule 7): both checks and a
   full test run passed on the branch's last commit.
3. `git merge --no-ff <branch> -m <message>`. On a conflict it stops on main mid-merge: resolve,
   check `git status` shows nothing unmerged, commit, run scripts/test.sh, then push by hand.
4. The guard's push check (a full pass covers what goes to main; it does when main hadn't moved
   on), then `git push origin main`. Not covered: it stops before pushing; run scripts/test.sh
   on main, then `git push origin main`. GitHub refuses: it stops; tell the owner.
5. `git branch -d <branch>`.

It runs the same checks the guard runs on hand-typed commands, so landing this way is never
looser. Shared with the template (WHOLE_FILES in scripts/template.py).
"""
import importlib.util
import subprocess
import sys
from pathlib import Path

root = Path(__file__).resolve().parent.parent


def git(*args):
    return subprocess.run(["git", "-C", str(root), *args], capture_output=True, text=True)


def say(text):
    print(text, flush=True)


def stop(text):
    say(f"Stopped: {text}")
    return 1


def load_guard():
    sys.dont_write_bytecode = True   # no __pycache__ left behind as an untracked file
    spec = importlib.util.spec_from_file_location("guard", root / "scripts" / "guard.py")
    guard = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(guard)
    return guard


def main():
    if len(sys.argv) != 3 or not sys.argv[2].strip():
        print(__doc__.split("\n\n")[1])
        return 2
    branch, message = sys.argv[1], sys.argv[2]
    current = git("symbolic-ref", "--short", "-q", "HEAD").stdout.strip()
    if branch == "main" or current != branch:
        return stop(f"run it on the step branch {branch} (now on {current or 'no branch'}).")
    if git("status", "--porcelain").stdout:
        return stop("uncommitted or untracked files (git status --short): commit them or tell "
                    "the owner.")

    for script in ("scripts/check-docs.py", "scripts/check-tests.py"):
        say(f"--- {script}")
        result = subprocess.run([sys.executable, str(root / script)], cwd=root)
        if result.returncode != 0:
            return stop(f"{script} failed: fix what it reports, commit, and run land.py again.")

    say("--- merge")
    # The branch's guard, loaded before the switch: main's may be older (the update that brings
    # this script in also brings the guard's merge check, and main has neither yet).
    guard = load_guard()
    if git("checkout", "-q", "main").returncode != 0:
        return stop("couldn't switch to main.")
    problems = guard.check_merge([branch], root)
    if problems:
        git("checkout", "-q", branch)
        return stop(" ".join(problems))
    merge = git("merge", "--no-ff", branch, "-m", message)
    say((merge.stdout + merge.stderr).strip())
    if merge.returncode != 0:
        return stop("the merge didn't go through (a conflict?). On main: resolve, check git "
                    "status shows nothing unmerged, commit, run scripts/test.sh, then "
                    "git push origin main and git branch -d " + branch + ".")

    say("--- push")
    problems = guard.check_push(["origin", "main"], root)
    if problems:
        return stop("merged, not pushed: main had moved on, so the branch's test pass doesn't "
                    "cover the merge. Run scripts/test.sh on main, then git push origin main and "
                    f"git branch -d {branch}.")
    push = git("push", "origin", "main")
    say((push.stdout + push.stderr).strip())
    if push.returncode != 0:
        return stop("GitHub refused the push. Don't work around it: tell the owner what it said. "
                    f"Then git branch -d {branch} once main is pushed.")

    say("--- branch")
    delete = git("branch", "-d", branch)
    say((delete.stdout + delete.stderr).strip())
    if delete.returncode != 0:
        return stop(f"merged and pushed, but the branch wasn't deleted: {branch}.")
    say(f"Landed {branch} on main and pushed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
