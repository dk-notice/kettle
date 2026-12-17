#!/usr/bin/env python3
"""Report, at the start of a session, how this checkout stands against GitHub (CLAUDE.md,
"Start from GitHub's latest"). Claude Code runs it as a SessionStart hook
(.claude/settings.json, "hooks"); what it prints is added to the session's context.

    python3 scripts/session-start.py      # the same report, by hand

It runs `git fetch`, then says whether `main` is behind, ahead of or diverged from `origin/main`,
whether the checkout has uncommitted changes, and the last CI run on `main` if `gh` is installed.
It only reports: it never pulls, switches branch or changes a file. Acting on the report is the
session's job. Anything missing (no network, no `gh`, not a git repository) gives a one-line note;
it always exits 0, so it can't stop a session from starting.
"""
import json
import os
import subprocess
import sys
from pathlib import Path

ENV = dict(os.environ, GIT_TERMINAL_PROMPT="0")   # never wait for a password prompt


def run(*args, timeout=10):
    """(exit code, output) of a command; (None, reason) if it couldn't run or took too long."""
    try:
        out = subprocess.run(args, capture_output=True, text=True, timeout=timeout, env=ENV)
    except FileNotFoundError:
        return None, f"{args[0]} not installed"
    except subprocess.TimeoutExpired:
        return None, f"no answer in {timeout} s"
    return out.returncode, (out.stdout.strip() or out.stderr.strip())


def report():
    lines = []
    code, root = run("git", "rev-parse", "--show-toplevel")
    if code != 0:
        return ["Not a git repository (or git is missing): no GitHub check."]
    os.chdir(root)

    code, why = run("git", "fetch", "--quiet", "origin", timeout=15)
    if code != 0:
        first = why.splitlines()[0] if why else "failed"
        lines.append(f"git fetch failed ({first}): comparing with the last fetch.")

    _, branch = run("git", "symbolic-ref", "--short", "-q", "HEAD")
    _, changes = run("git", "status", "--porcelain")
    lines.append(f"Checkout is on {branch or 'a detached HEAD'}, " + (
        f"with {len(changes.splitlines())} uncommitted change(s): stop and tell the owner."
        if changes else "with no uncommitted changes."))

    code, counts = run("git", "rev-list", "--left-right", "--count", "main...origin/main")
    if code != 0:
        lines.append("No main or no origin/main to compare.")
    else:
        ahead, behind = (int(n) for n in counts.split())
        if ahead and behind:
            lines.append(f"main and origin/main have diverged ({ahead} commit(s) only here, "
                         f"{behind} only on GitHub): stop and tell the owner.")
        elif behind:
            lines.append(f"main is {behind} commit(s) behind origin/main: `git pull --ff-only` "
                         "on main.")
        elif ahead:
            lines.append(f"main is {ahead} commit(s) ahead of origin/main (not pushed).")
        else:
            lines.append("main is level with origin/main.")

    if not Path(".github/workflows").is_dir():
        lines.append("No CI in this project.")
    else:
        code, out = run("gh", "run", "list", "--branch", "main", "--limit", "1", "--json",
                        "status,conclusion,displayTitle,createdAt")
        if code != 0:
            first = out.splitlines()[0] if out else "failed"
            lines.append(f"Last CI run on main: unknown (gh: {first}).")
        else:
            runs = json.loads(out or "[]")
            if not runs:
                lines.append("Last CI run on main: none yet.")
            else:
                r = runs[0]
                result = r.get("conclusion") or r.get("status")
                verdict = (": fixing it comes before anything else, tell the owner."
                           if result == "failure" else ".")
                lines.append(f"Last CI run on main: {result} ({r.get('displayTitle', '')[:60]}, "
                             f"{r.get('createdAt', '')[:10]}){verdict}")
    return lines


def main():
    try:
        lines = report()
    except Exception as e:   # never block or break the session start
        lines = [f"scripts/session-start.py failed ({e!r}): do the check by hand."]
    print("Session start (scripts/session-start.py; reports only, changed nothing):")
    for line in lines:
        print(f"- {line}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
