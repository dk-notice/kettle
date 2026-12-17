#!/usr/bin/env python3
# This project's settings for the guard below (the project's own: an update never changes them).
# Commands that run the test tool directly instead of through scripts/test.sh: a regular
# expression searched for in each simple command, e.g. r"^swift test\b" or r"^pytest\b". Only the
# test commands: a build the project runs for other reasons stays allowed.
# Empty: not checked. /start-project fills it in.
TEST_TOOL = r"^deno test\b"
# Files no test reads, as patterns (`*` also matches across folders). A push to main is allowed
# when only such files changed since the last full pass (a docs-only commit, a merge of a tested
# branch); anything else needs a new full run. So a file left off costs a test run, never an
# untested push. A test that reads a doc takes its pattern out (e.g. "docs/*" if a test checks
# docs/). Empty: only a commit whose files are identical to the passed one.
NOT_READ_BY_TESTS = ["docs/*", "*.md"]
# Files whose look-alike secrets are known not to be real (a vendor's published test key in a
# fixture, say): path prefixes the secret scan (rule 10 below) skips. Never real code or config.
SECRET_ALLOW = []

# template:start guard
"""Block shell commands that break a rule a script can check exactly (CLAUDE.md, "Git" and
"Testing"). Claude Code runs it before every Bash command (.claude/settings.json, "hooks"):

    PreToolUse hook: reads {"tool_name": "Bash", "tool_input": {"command": ...}, "cwd": ...}
    on stdin; exit 2 with a message on stderr blocks the command, and Claude reads the message.

Blocked, each with a one-line reason and what to do instead:

1. A force-push: `git push -f`, `--force`, `--force-with-lease`, `--force-if-includes`, or a
   `+branch` refspec; and deleting `main` on GitHub (`git push origin :main`, `--delete main`).
2. `git branch -D` (or `--delete --force`).
3. `--no-verify` on any git command, and `git commit -n`.
4. `scripts/test.sh`, `scripts/land.py` or `git merge` followed by `|`, `&&`, `;` or a new line:
   the exit code read is then another command's, so a failed test or merge looks like a pass.
5. A push to `main` unless `build/tests-passed` (written by a fully passing `scripts/test.sh`
   run on a clean checkout) holds the commit being pushed, or a commit in its history from which
   only files no test reads changed (NOT_READ_BY_TESTS above: docs, unless the project says so).
6. The test tool run by hand, when TEST_TOOL above is set.
7. `git merge <branch>` on `main`, unless that branch's last commit passed `scripts/check-tests.py`
   and `scripts/check-docs.py` (each records it in build/, as test.sh does) and its last full
   test run covers it (as in 5). A step is merged only once its checks pass.
8. `git reset --hard` on `main`: it throws away commits or uncommitted work. Undo a change
   with `git revert`; uncommitted work is the owner's to discard. On any branch, the commands
   that discard all uncommitted work at once: `git clean -f` (untracked files), and
   `git checkout .` or `git restore .` (or `:/`). Undoing one file (`git checkout <file>`) stays
   allowed: it undoes a planted fault.
9. A new branch from `main` while `origin/main` has commits `main` lacks (as of the last fetch;
   the session-start hook fetches): pull first, so a step never starts from an old `main`.
10. A `git commit` that could carry a secret: a changed line (staged or not) or a new file git
    doesn't ignore holds a private key or a token in a format that is almost never anything else
    (SECRETS below), or a `.env` file is new or changed (`.env.example` and the like are fine).
    It reports the file, line and kind, never the value. SECRET_ALLOW above skips known fakes.

How it reads a command: split like the shell does (quoted text is one word, so
`git commit -m "no -D"` passes), into simple commands at `&&`, `||`, `|`, `;`, `&`, new lines and
parentheses; here-document bodies are dropped first; `bash -c "..."` and `eval "..."` are read
too; `cd DIR` is followed for the commands after it; `# comments` are dropped. It can't see
commands built from variables or run inside another script, git aliases, or a commit-message
text that is a lone `&&`.

    python3 scripts/guard.py --explain 'git push -f'   # debugging: print the verdict
"""
import fnmatch
import json
import os
import re
import shlex
import subprocess
import sys
from pathlib import Path

MARKER = "build/tests-passed"
CHECK_MARKERS = {"scripts/check-tests.py": "build/check-tests-passed",
                 "scripts/check-docs.py": "build/check-docs-passed"}
OPERATORS = {"&&", "||", "|", "|&", ";", ";;", "&", "\n", "(", ")"}
CHAIN_AFTER = {"&&", "|", "|&", ";", "\n"}   # ops that run something after test.sh or a merge
WRAPPERS = {"env", "command", "exec", "nohup", "time", "nice", "sudo"}
SHELLS = {"sh", "bash", "zsh", "dash"}
TEST_TOOL = globals().get("TEST_TOOL", "")
# A project's guard from before the setting gets the default. TEST_INPUTS, the earlier list of
# what the tests read, isn't used: a file it left out could reach main untested.
NOT_READ_BY_TESTS = globals().get("NOT_READ_BY_TESTS", ["docs/*", "*.md"])
SECRET_ALLOW = globals().get("SECRET_ALLOW", [])
# Formats that are almost never anything but a credential, so a match is worth a stop. No
# guessing at "random-looking" strings, which flags hashes and test data. Another vendor's
# format comes in through the template (/update-template), so every project gets it.
SECRETS = {
    "a private key": r"-----BEGIN (?:[A-Z]+ )?PRIVATE KEY(?: BLOCK)?-----",
    "an AWS access key": r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b",
    "a GitHub token": r"\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})",
    "an Anthropic API key": r"\bsk-ant-[A-Za-z0-9_-]{20,}",
    "an OpenAI API key": r"\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{40,}",
    "a Slack token": r"\bxox[abprs]-[A-Za-z0-9-]{10,}",
    "a Google API key": r"\bAIza[0-9A-Za-z_-]{35}\b",
    "a Stripe live key": r"\b[rs]k_live_[0-9A-Za-z]{20,}",
}
ENV_FILE = re.compile(r"(^|/)\.env(\.[\w.-]+)?$")
ENV_EXAMPLE = re.compile(r"\.(example|sample|template|dist)$")
EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904"   # git's empty tree: a repo's first commit


def drop_heredoc_bodies(command):
    """Remove here-document bodies (text, not commands), keeping the line that opens each. A
    body is dropped only up to its closing line, and only if that line exists: a `<<WORD` that
    is really quoted text then costs nothing. `<<<` (a here-string) has no body."""
    out, lines, i = [], command.split("\n"), 0
    while i < len(lines):
        line = lines[i]
        out.append(line)
        i += 1
        for delim in re.findall(r"(?<!<)<<-?(?!<)\s*['\"]?([\w.-]+)['\"]?", line):
            end = next((j for j in range(i, len(lines)) if lines[j].strip() == delim), None)
            if end is not None:
                out.append(lines[end])   # the closing delimiter
                i = end + 1
    return "\n".join(out)


def drop_comments(command):
    """Remove `# ...` comments, keeping the new line that ends each (shlex's own comment
    handling swallows it, which would join the next line's command to this one)."""
    out, quote, i = [], None, 0
    while i < len(command):
        c = command[i]
        if quote:
            if c == "\\" and quote == '"' and i + 1 < len(command):
                out.append(command[i:i + 2])
                i += 2
                continue
            if c == quote:
                quote = None
        elif c == "\\" and i + 1 < len(command):
            out.append(command[i:i + 2])
            i += 2
            continue
        elif c in "'\"":
            quote = c
        elif c == "#" and (i == 0 or command[i - 1] in " \t\n;&|()"):
            while i < len(command) and command[i] != "\n":
                i += 1
            continue
        out.append(c)
        i += 1
    return "".join(out)


def simple_commands(command):
    """[(words, operator after it)] for each simple command; None if it doesn't parse."""
    lexer = shlex.shlex(drop_comments(drop_heredoc_bodies(command)), posix=True,
                        punctuation_chars="();<>|&\n")
    lexer.whitespace = " \t\r"
    lexer.commenters = ""
    lexer.whitespace_split = True
    try:
        tokens = list(lexer)
    except ValueError:   # unbalanced quotes: the shell will refuse it anyway
        return None
    result, words = [], []
    for token in tokens + [None]:
        if token is None or token in OPERATORS:
            if words:
                result.append((words, token))
            words = []
        else:
            words.append(token)
    # An operator with no command after it (a trailing `;` or new line) runs nothing after.
    if result:
        result[-1] = (result[-1][0], None)
    return result


def strip_prefix(words):
    """Drop `VAR=value` assignments and wrappers like `env` or `time` before the command."""
    words = list(words)
    while words and (re.match(r"^[A-Za-z_]\w*=", words[0]) or words[0] in WRAPPERS):
        words.pop(0)
    return words


def run_git(cwd, *args):
    try:
        out = subprocess.run(["git", "-C", str(cwd), *args], capture_output=True, text=True,
                             timeout=10)
    except (OSError, subprocess.SubprocessError):
        return None
    return out.stdout.strip() if out.returncode == 0 else None


def split_git(words, cwd):
    """('subcommand', args, repo folder) for a git command line, after git's own options."""
    i = 1
    while i < len(words) and words[i].startswith("-"):
        if words[i] == "-C" and i + 1 < len(words):
            cwd = Path(cwd, os.path.expanduser(words[i + 1]))
            i += 2
        elif words[i] in ("-c", "--git-dir", "--work-tree", "--namespace") and i + 1 < len(words):
            i += 2
        else:
            i += 1
    if i >= len(words):
        return None, [], cwd
    return words[i], words[i + 1:], cwd


def short_flags(arg):
    """The letters of a combined short-option word (`-uf` -> "uf"), else ""."""
    return arg[1:] if re.match(r"^-[A-Za-z]+$", arg) else ""


def check_push(args, cwd):
    problems = []
    forced = [a for a in args if a in ("--force", "--force-if-includes")
              or a.startswith("--force-with-lease") or "f" in short_flags(a)
              or (a.startswith("+") and len(a) > 1)]
    if forced:
        problems.append(f"force-push ({forced[0]}) rewrites GitHub's history. Never force-push "
                        "(CLAUDE.md, \"Git\"): if the push is refused, stop and tell the owner.")
    deleting = "--delete" in args or any("d" in short_flags(a) for a in args)
    # Which local commits go to main? Positional words: the remote, then refspecs.
    positional, skip = [], False
    for a in args:
        if skip:
            skip = False
        elif a in ("-o", "--push-option", "--repo", "--receive-pack", "--exec"):
            skip = True
        elif not a.startswith("-"):
            positional.append(a)
    sources = []
    current = run_git(cwd, "symbolic-ref", "--short", "-q", "HEAD")
    if "--all" in args or "--branches" in args or "--mirror" in args:
        sources.append("main")
    elif len(positional) <= 1 and "--tags" not in args:   # `git push [origin]`: this branch
        if current in ("main", None):   # None: unknown, so it may be main
            sources.append("main")
    for spec in positional[1:]:
        src, _, dst = spec.lstrip("+").partition(":")
        dst = dst or src
        if (deleting or not src) and dst.removeprefix("refs/heads/") == "main":
            problems.append("deletes main on GitHub. Never delete main; tell the owner what you "
                            "meant to do.")
            continue
        if dst in ("HEAD", "@"):
            dst = current or ""
        if dst.removeprefix("refs/heads/") == "main" and src:
            sources.append(src)
    root = run_git(cwd, "rev-parse", "--show-toplevel")
    for src in sources:
        commit = run_git(cwd, "rev-parse", "--verify", "-q", f"{src}^{{commit}}")
        marker = Path(root or cwd, MARKER)
        passed = marker.read_text().strip() if marker.is_file() else ""
        why = untested_change(cwd, passed, commit) if commit else "it can't be read"
        if why:
            problems.append(
                f"push to main, but {MARKER} doesn't cover the commit being pushed "
                f"({(commit or src)[:12]}; last full pass: {passed[:12] or 'none'}; {why}). Run "
                "scripts/test.sh on main as a command of its own, read that it passed, then push.")
            break
    return problems


def untested_change(cwd, passed, commit):
    """Why the pass on `passed` doesn't cover `commit`, or "" when it does: the same commit, or
    one in its history from which only files no test reads changed."""
    if passed == commit:
        return ""
    if not passed:
        return "no pass recorded"
    if not re.fullmatch(r"[0-9a-f]{40}", passed):   # what test.sh writes; not `HEAD` or a flag
        return "the marker isn't a commit hash"
    if run_git(cwd, "merge-base", "--is-ancestor", passed, commit) is None:
        return "not in its history"
    # --no-renames: a move out of a test folder lists the old path too. -z: paths unquoted
    # (git quotes non-ASCII names, which would then never match a prefix).
    changed = run_git(cwd, "diff", "--name-only", "--no-renames", "-z", passed, commit)
    if changed is None:
        return "its changes can't be read"
    for path in filter(None, changed.split("\0")):
        if not any(fnmatch.fnmatchcase(path, p) for p in NOT_READ_BY_TESTS):
            return f"{path} changed since"
    return ""


def check_command(command, cwd, depth=0):
    problems = []
    commands = simple_commands(command)
    if commands is None:
        return problems
    for raw, op_after in commands:
        words = strip_prefix(raw)
        if not words:
            continue
        name = os.path.basename(words[0])
        # Nested shells: `bash -c "..."`, `eval "..."`.
        if depth < 3 and name in SHELLS and "-c" in words[1:-1]:
            problems += check_command(words[words.index("-c") + 1], cwd, depth + 1)
            continue
        if depth < 3 and name == "eval":
            problems += check_command(" ".join(words[1:]), cwd, depth + 1)
            continue
        if name in SHELLS and len(words) > 1:   # `sh scripts/test.sh` is still test.sh
            words, name = words[1:], os.path.basename(words[1])
        if name == "cd":   # `cd`, `cd -` or `cd $X`: folder unknown, keep the last known one
            if len(words) > 1 and words[1] != "-" and "$" not in words[1]:
                cwd = Path(cwd, os.path.expanduser(words[1]))
            continue

        is_test_sh = words[0].endswith("scripts/test.sh") or (
            words[0] == "test.sh" and Path(cwd).name == "scripts")
        is_land = words[0].endswith("scripts/land.py") or (
            re.match(r"python3?$", name) is not None and len(words) > 1
            and words[1].endswith("scripts/land.py"))
        sub, args, repo = split_git(words, cwd) if name == "git" else (None, [], cwd)
        is_merge = sub == "merge" and not {"--abort", "--quit"} & set(args)
        if (is_test_sh or is_land or is_merge) and op_after in CHAIN_AFTER:
            what = "scripts/test.sh" if is_test_sh else "scripts/land.py" if is_land else "git merge"
            shown = "a new line" if op_after == "\n" else f"`{op_after}`"
            problems.append(
                f"{what} followed by {shown}: the exit code you read is then another command's, "
                f"so a failure looks like a pass. Run {what} as a command of its own and read its "
                "result first (test.sh already prints a short summary).")

        if TEST_TOOL and not is_test_sh and re.search(TEST_TOOL, " ".join(words)):
            problems.append("runs the test tool directly. Use scripts/test.sh (one group or one "
                            "test: see its header); it keeps the log and guards the traps.")

        if name != "git" or sub is None:
            continue
        if "--no-verify" in args or (sub == "commit" and any(
                "n" in short_flags(a) for a in commit_options(args))):
            problems.append("--no-verify skips the repository's checks. Fix what the check "
                            "finds instead; if it is wrong, tell the owner.")
        if sub == "branch":
            flags = "".join(short_flags(a) for a in args)
            deleting = "d" in flags or "D" in flags or "--delete" in args
            forcing = "D" in flags or "f" in flags or "--force" in args
            if deleting and forcing:
                problems.append("git branch -D deletes a branch even with work main lacks. Use "
                                "`git branch -d`; to drop unmerged work, tag it "
                                "(`git tag dropped/<branch> <branch>`), push the tag, and give "
                                "the owner the -D line to run (CLAUDE.md, \"Git\").")
        if sub == "commit":
            problems += check_secrets(repo)
        if discards_everything(sub, args):
            problems.append(f"git {sub} {' '.join(args)} throws away uncommitted work across the "
                            "whole checkout. Undo one file by name (`git checkout <file>`), or "
                            "tell the owner what you meant to discard.")
        if sub == "reset" and "--hard" in args and \
                run_git(repo, "symbolic-ref", "--short", "-q", "HEAD") == "main":
            problems.append("git reset --hard on main throws away commits or uncommitted work. "
                            "Undo a change with `git revert`; tell the owner before discarding "
                            "uncommitted work.")
        if sub == "push":
            problems += check_push(args, repo)
        if is_merge and "--continue" not in args:
            problems += check_merge(args, repo)
        if sub == "pull" and [a for a in args if not a.startswith("-")][:1] == ["."]:
            problems += check_merge([a for a in args if a != "."], repo)   # a local merge
        if creates_branch(sub, args):
            problems += check_new_branch(sub, args, repo)
    return problems


def check_merge(args, cwd):
    """Work merged into main needs its checks and full tests passed on its last commit."""
    if run_git(cwd, "symbolic-ref", "--short", "-q", "HEAD") != "main":
        return []
    skip = {"-m", "--message", "-F", "--file", "-s", "--strategy", "-X", "--strategy-option"}
    refs = [a for i, a in enumerate(args) if not a.startswith("-")
            and not (i and args[i - 1] in skip)]
    root = run_git(cwd, "rev-parse", "--show-toplevel") or str(cwd)
    problems = []
    for ref in refs:
        tip = run_git(cwd, "rev-parse", "--verify", "-q", f"{ref}^{{commit}}")
        if not tip:
            continue   # not a commit: git refuses the merge itself
        # Already in main (nothing comes in) or in GitHub's main (pulling it): not a step.
        if any(run_git(cwd, "merge-base", "--is-ancestor", tip, base) is not None
               for base in ("HEAD", "origin/main")):
            continue
        missing = []
        for script, marker in CHECK_MARKERS.items():
            path = Path(root, marker)
            if (path.read_text().strip() if path.is_file() else "") != tip:
                missing.append(script)
        tested = Path(root, MARKER)
        why = untested_change(cwd, tested.read_text().strip() if tested.is_file() else "", tip)
        if why:
            missing.append(f"a full scripts/test.sh ({why})")
        if missing:
            problems.append(
                f"merging {ref} into main, but its last commit ({tip[:12]}) hasn't passed: "
                f"{', '.join(missing)}. On that branch, with nothing uncommitted, run each as a "
                "command of its own, read that it passed, then merge (/next-step, step 5).")
    return problems


def creates_branch(sub, args):
    """True for `git switch -c`, `git checkout -b`, `git branch <name>` and `git worktree add`
    (which makes a branch named after its folder unless told --detach)."""
    flags = set(args)
    if sub == "switch":
        return bool(flags & {"-c", "-C", "--create", "--force-create"})
    if sub == "checkout":
        return bool(flags & {"-b", "-B"})
    if sub == "worktree":
        return args[:1] == ["add"] and not flags & {"-d", "--detach"}
    if sub == "branch":
        listing = {"-a", "-r", "-l", "--list", "-v", "-vv", "--all", "--remotes", "--show-current",
                   "-d", "-D", "--delete", "-m", "-M", "--move", "-c", "-C", "--copy",
                   "--contains", "--merged", "--no-merged", "--edit-description", "-u",
                   "--set-upstream-to", "--unset-upstream"}
        return bool([a for a in args if not a.startswith("-")]) and not flags & listing
    return False


def check_new_branch(sub, args, cwd):
    """A branch started from main while GitHub's main is ahead would start from old work."""
    words = [a for a in args if not a.startswith("-")]   # the new name, then the start point
    if sub == "worktree":
        words = words[1:]   # drop `add`
        named = bool(set(args) & {"-b", "-B"})
        # worktree add [-b name] <path> [start]: the start comes after the path (and the name).
        start = words[2] if named and len(words) > 2 else words[1] if not named and len(words) > 1 \
            else "HEAD"
    else:
        start = words[1] if len(words) > 1 else "HEAD"
    main_tip = run_git(cwd, "rev-parse", "--verify", "-q", "main^{commit}")
    if not main_tip or run_git(cwd, "rev-parse", "--verify", "-q", f"{start}^{{commit}}") != main_tip:
        return []
    behind = run_git(cwd, "rev-list", "--count", "main..origin/main")
    if not behind or behind == "0":
        return []
    return [f"a new branch from main, but origin/main has {behind} commit(s) main lacks (as of "
            "the last fetch). On main, `git pull --ff-only` first, so the step starts from "
            "GitHub's latest (CLAUDE.md, \"Start from GitHub's latest\")."]


def discards_everything(sub, args):
    """`git clean -f…`, and `git checkout` / `git restore` of the whole tree (`.`, `:/`, `*`).
    `git restore --staged .` only unstages, so it's allowed."""
    if sub == "clean":
        return "--force" in args or any("f" in short_flags(a) for a in args)
    whole = {".", ":/", "*", "./", ":/*"} & set(args)
    if sub == "checkout":
        return bool(whole)
    if sub == "restore":
        unstage_only = ("--staged" in args or "-S" in args) and not (
            "--worktree" in args or "-W" in args)
        return bool(whole) and not unstage_only
    return False


def check_secrets(cwd):
    """What a commit could carry: every changed line of a tracked file, staged or not (so
    `git add -A && git commit` and `commit -a` are covered), and every new file git doesn't
    ignore. A match names the file, line and kind; the value is never shown. (The idea, scanning
    tracked changes and new files rather than only what's staged, is from the git guard in
    github.com/nicholasmartin/claude-workflow-template.)"""
    if run_git(cwd, "rev-parse", "--is-inside-work-tree") != "true":
        return []
    base = "HEAD" if run_git(cwd, "rev-parse", "--verify", "-q", "HEAD") else EMPTY_TREE
    # Twice: the working copy (what `commit -a` takes) and the index (what's staged, which may
    # differ: a key staged, then removed from the file).
    diff = "\n".join(run_git(cwd, "-c", "core.quotePath=false", "diff", *cached, base,
                             "--no-color", "--no-ext-diff", "--no-renames", "-U0") or ""
                     for cached in ((), ("--cached",)))
    found, path, line_no = [], None, 0
    for line in diff.split("\n"):
        if line.startswith("+++ "):
            path = line[6:].rstrip("\t") if line.startswith("+++ b/") else None   # None: deleted
        elif line.startswith("@@"):
            m = re.search(r"\+(\d+)", line)
            line_no = int(m.group(1)) if m else 0
        elif line.startswith("+") and path:
            found += secrets_in(path, line_no, line[1:])
            line_no += 1
        elif line.startswith(" "):
            line_no += 1
    changed = [p for cached in ((), ("--cached",)) for p in (run_git(
        cwd, "-c", "core.quotePath=false", "diff", *cached, base, "--name-only", "--no-renames",
        "--diff-filter=AM", "-z") or "").split("\0")]
    new = (run_git(cwd, "ls-files", "--others", "--exclude-standard", "-z") or "").split("\0")
    root = run_git(cwd, "rev-parse", "--show-toplevel") or str(cwd)
    for rel in filter(None, new):
        try:
            data = Path(root, rel).read_bytes()[:2_000_000]
        except OSError:
            continue
        if b"\0" in data[:8000]:
            continue   # binary
        for i, text in enumerate(data.decode("utf-8", "replace").split("\n"), 1):
            found += secrets_in(rel, i, text)
    for rel in filter(None, changed + new):
        if ENV_FILE.search(rel) and not ENV_EXAMPLE.search(rel) and not allowed(rel):
            found.append(f"{rel}: a .env file (they hold the real settings and keys)")
    found = list(dict.fromkeys(found))   # the same line in both diffs, once
    if not found:
        return []
    shown = "; ".join(found[:5]) + (f"; and {len(found) - 5} more" if len(found) > 5 else "")
    return [f"git commit, but what it could include looks like a secret: {shown}. Take it out "
            "(a key belongs in the environment or a git-ignored file, never in the repository), "
            "and if it was ever pushed, tell the owner so they can replace it. If it is a known "
            "fake, tell the owner: they can add its path to SECRET_ALLOW in scripts/guard.py."]


def allowed(path):
    return any(path.startswith(p) for p in SECRET_ALLOW)


def secrets_in(path, line_no, text):
    if allowed(path):
        return []
    return [f"{path}:{line_no}: {kind}" for kind, pattern in SECRETS.items()
            if re.search(pattern, text)]


def commit_options(args):
    """git commit's option words, leaving out the value after -m, -F, -C and the like."""
    takes_value = {"-m", "-F", "-C", "-c", "-t", "--message", "--file", "--author", "--date",
                   "--template", "--reuse-message", "--reedit-message", "--fixup", "--squash",
                   "--trailer", "--cleanup"}
    out, skip = [], False
    for a in args:
        if skip:
            skip = False
            continue
        out.append(a)
        skip = a in takes_value
    return out


def main():
    if sys.argv[1:2] == ["--explain"]:
        problems = check_command(" ".join(sys.argv[2:]), Path.cwd())
        print("\n".join(problems) or "allowed")
        return 0
    try:
        event = json.load(sys.stdin)
    except ValueError:
        return 0
    if event.get("tool_name") != "Bash":
        return 0
    command = (event.get("tool_input") or {}).get("command") or ""
    problems = check_command(command, Path(event.get("cwd") or os.getcwd()))
    if not problems:
        return 0
    print("Blocked by scripts/guard.py:", file=sys.stderr)
    for p in problems:
        print(f"- {p}", file=sys.stderr)
    return 2


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as e:   # a bug here must not block every command: report it, don't block
        print(f"scripts/guard.py failed ({e!r}); command not checked.", file=sys.stderr)
        sys.exit(1)
# template:end guard
