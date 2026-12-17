#!/usr/bin/env python3
# This project's settings for the check below (the project's own: an update never changes them).
# /start-project fills them in for the project's test tool. Empty TEST_PATTERN: not checked.
# Test source files, as globs from the repository root ("**/" is any folders), e.g.
# ("Tests/**/*.swift",) or ("tests/**/test_*.py",).
TEST_FILES = ("tests/**/*_test.js",)
# One match per test declaration; group 1, if any, is the test's name. Examples:
# Swift Testing r"@Test\b[^\n]*\n?\s*func\s+(\w+)", XCTest r"func\s+(test\w*)\s*\(",
# pytest r"^\s*def\s+(test_\w+)", Rust r"#\[test\]\s*(?:#\[[^\]]*\]\s*)*fn\s+(\w+)".
TEST_PATTERN = r"Deno\.test\(\s*(?:\{\s*name:\s*)?[\"'`]([^\"'`]+)"
# One match per skip or expected-failure marker, e.g. Swift Testing r"\.disabled\(|withKnownIssue",
# XCTest r"XCTSkip", pytest r"@pytest\.mark\.(skip|xfail)|pytest\.skip\(", Rust r"#\[ignore\b".
SKIP_PATTERN = r"\bignore:\s*true|Deno\.test\.ignore\(|Deno\.test\.only\(|\bonly:\s*true"

# template:start check-tests
"""Fail when tests were removed or skipped (CLAUDE.md, "Testing": never delete or skip a test to
make a check pass). It reads the test source, it doesn't run anything:

    scripts/check-tests.py                 # compare with where this branch left main
    scripts/check-tests.py --base <ref>    # compare with another commit (CI passes one)

The base, by default: on `main`, the commit before; on another branch, where it left `main`.
Compared with the base, it fails when

1. a test disappeared (matches of TEST_PATTERN in TEST_FILES; group 1 is its name), unless a
   line naming it was added to `docs/testing.md` under "Removed with the owner's OK" since the
   base (an old line for a test of the same name doesn't count), or it's under "Renamed" as
   `old` -> `new` with `new` a test that exists. Checked even when the count holds, so a test
   deleted and a trivial one added in its place doesn't pass. Without a name group in the
   pattern, only a drop in the count is seen.
2. more skip or expected-failure markers (SKIP_PATTERN) appear in a file than lines naming that
   file were added to the "Removed with the owner's OK" list since the base: one new line per
   new skip, so one agreed skip doesn't let later ones through. A test file renamed since the
   base keeps its old count. Only the first name on a line is agreed ("- `oldTest`: replaced by
   `newTest`" agrees to removing `oldTest` only); a Renamed line's new name must be a new test.
3. a test that disappeared (removed or renamed) is still named in a doc (CLAUDE.md: name only
   tests that exist). The plan and the parking lists (ideas, bugs, tweaks) are history and
   aren't read; neither are the two lists in `docs/testing.md`.

A pass on a checkout with nothing uncommitted records the commit in build/check-tests-passed:
the guard lets a branch merge into main only once its last commit passed.

The lists' lines look like: - `testName` or `Tests/File.swift`: why (owner, 2026-12-10), and
- `oldName` -> `newName`: why (2026-12-10). A rename needs no OK; a weakened replacement is the
review's to catch. A test commented out line by line (`//`, `# `) doesn't count; one inside a
block comment (`/* */`) still does, and a case removed from a parameterized test isn't seen: the
check reads text, it doesn't parse.
It can't tell a test weakened from inside (an assert deleted): that stays the reviewer's job.

It also prints the change's test cost, for the step's report: tests added and gone, and the
full-run time at the base and now, from build/test-times.log (written by scripts/test.sh).
Tests only ever being added, and slow ones, are what this line makes visible.
"""
import argparse
import re
import subprocess
import sys
from collections import Counter
from pathlib import Path

root = Path(__file__).resolve().parent.parent
AGREED_DOC = root / "docs" / "testing.md"
AGREED_HEADING = "Removed with the owner's OK"
RENAMED_HEADING = "Renamed"
TIMES_LOG = root / "build" / "test-times.log"
PASS_MARKER = root / "build" / "check-tests-passed"
# Whole-line comments: `//` (Swift, C, JS, Rust, Go) and `# ` with a space (Python; Swift's
# `#expect` and `#if` have none). Block comments aren't stripped: `/*` inside a string (a glob
# like "**/*.swift") would hide everything up to the next `*/`.
COMMENT_LINE = re.compile(r"^[ \t]*(?://|# ).*$", re.MULTILINE)
HISTORY_DOCS = {"docs/plan.md", "docs/finished.md", "docs/ideas.md", "docs/bugs.md",
                "docs/tweaks.md"}
TEST_FILES = tuple(globals().get("TEST_FILES", ()))
TEST_PATTERN = globals().get("TEST_PATTERN", "")
SKIP_PATTERN = globals().get("SKIP_PATTERN", "")


def git(*args):
    out = subprocess.run(["git", "-C", str(root), *args], capture_output=True, text=True)
    return out.stdout if out.returncode == 0 else None


def glob_regex(pattern):
    """A glob as a regular expression: "**/" any folders, "*" within one name, "?" one char."""
    out, i = "", 0
    while i < len(pattern):
        if pattern.startswith("**/", i):
            out, i = out + "(?:.*/)?", i + 3
        elif pattern[i] == "*":
            out, i = out + "[^/]*", i + 1
        elif pattern[i] == "?":
            out, i = out + "[^/]", i + 1
        else:
            out, i = out + re.escape(pattern[i]), i + 1
    return re.compile(out + r"\Z")


def is_test_file(path, globs=[glob_regex(g) for g in TEST_FILES]):
    return any(g.match(path) for g in globs)


def scan(texts):
    """(Counter of test names, {file: number of skip markers}) for {path: text}."""
    tests, skips = Counter(), {}
    test_re = re.compile(TEST_PATTERN, re.MULTILINE)
    skip_re = re.compile(SKIP_PATTERN, re.MULTILINE) if SKIP_PATTERN else None
    for path, text in texts.items():
        text = COMMENT_LINE.sub("", text)   # a test commented out isn't a test
        for m in test_re.finditer(text):
            tests[m.group(1) if test_re.groups else m.group(0).strip()] += 1
        if skip_re:
            skips[path] = len(skip_re.findall(text))
    return tests, skips


def texts_now():
    listed = git("ls-files", "--cached", "--others", "--exclude-standard") or ""
    out = {}
    for path in listed.splitlines():
        if is_test_file(path) and (root / path).is_file():
            out[path] = (root / path).read_text(encoding="utf-8", errors="replace")
    return out


def texts_at(ref):
    listed = git("ls-tree", "-r", "--name-only", ref) or ""
    return {p: git("show", f"{ref}:{p}") or "" for p in listed.splitlines() if is_test_file(p)}


def prose_lines(text):
    """(line number, line, the list section it's in or None) for each line outside fenced code
    blocks. A section ends at the next heading of its level or higher, not at a subheading."""
    fence, level, section = False, None, None
    for number, line in enumerate(text.splitlines(), 1):
        if line.lstrip().startswith("```"):
            fence = not fence
            continue
        if fence:
            continue
        heading = re.match(r"(#+)\s+(.*)", line)
        if heading:
            depth = len(heading.group(1))
            if heading.group(2).strip() in (AGREED_HEADING, RENAMED_HEADING):
                level, section = depth, heading.group(2).strip()
            elif level is not None and depth <= level:
                level, section = None, None
            continue
        yield number, line, section


def agreed(text):
    """From docs/testing.md's text: the names and paths in "Removed with the owner's OK" (a
    Counter: how many lines name each), and {old: new} from "Renamed"."""
    names, renamed = Counter(), {}
    for _, line, section in prose_lines(text or ""):
        if not line.lstrip().startswith("-"):
            continue
        spans = re.findall(r"`([^`]+)`", line)
        if section == AGREED_HEADING and spans:
            names[spans[0]] += 1   # the first name: "replaced by `newTest`" agrees to nothing
        elif section == RENAMED_HEADING and len(spans) >= 2:
            renamed[spans[0]] = spans[1]
    return names, renamed


def docs_naming(names):
    """(path, line number, name) for each doc that names one of `names` in a code span (the
    docs' way of naming a test: `testName`), so a test called `render` doesn't match prose."""
    if not names:
        return []
    found = []
    for path in (git("ls-files", "*.md") or "").splitlines():
        if path in HISTORY_DOCS or not (root / path).is_file():
            continue
        text = (root / path).read_text(encoding="utf-8", errors="replace")
        for number, line, section in prose_lines(text):
            if not section:
                found += [(path, number, span) for span in re.findall(r"`([^`]+)`", line)
                          if span.strip().rstrip("()") in names]
    return found


def record_pass():
    """Note the commit this pass was on, if nothing is uncommitted (the guard's merge check)."""
    if git("status", "--porcelain") == "":
        PASS_MARKER.parent.mkdir(exist_ok=True)
        PASS_MARKER.write_text((git("rev-parse", "HEAD") or "").strip() + "\n")


def run_time_at(ref, since=None):
    """Seconds of the latest recorded full run on `ref` or a commit in its history (and not in
    `since`'s, so a branch never shows its base's run as its own), else None."""
    if not TIMES_LOG.exists():
        return None
    def has(commit, ref):
        return git("merge-base", "--is-ancestor", commit, ref) is not None
    for line in reversed(TIMES_LOG.read_text(encoding="utf-8").splitlines()):
        commit, _, seconds = line.partition(" ")
        if seconds.strip().isdigit() and has(commit, ref) and not (since and has(commit, since)):
            return int(seconds)
    return None


def cost_line(base, old_tests, new_tests):
    """One line for the step's report: how the tests and the full run's time changed."""
    added, gone = sum((new_tests - old_tests).values()), sum((old_tests - new_tests).values())
    before, now = run_time_at(base), run_time_at("HEAD", since=base)
    time = (f"full run {before} s -> {now} s" if before is not None and now is not None
            else f"full run {now} s (none recorded at the base)" if now is not None
            else "full run time not recorded since the base (a passing full scripts/test.sh "
                 "records it)")
    return (f"Test cost: {sum(old_tests.values())} -> {sum(new_tests.values())} tests "
            f"(+{added} new, -{gone} gone); {time}.")


def default_base():
    branch = (git("symbolic-ref", "--short", "-q", "HEAD") or "").strip()
    if branch == "main":
        return "HEAD^"
    for main in ("main", "origin/main"):
        base = git("merge-base", "HEAD", main)
        if base:
            return base.strip()
    return None


def main():
    parser = argparse.ArgumentParser(description="Fail when tests were removed or skipped.")
    parser.add_argument("--base", help="commit to compare with")
    args = parser.parse_args()
    PASS_MARKER.unlink(missing_ok=True)
    record = (lambda: None) if args.base else record_pass   # --base (CI) proves nothing locally
    if not TEST_PATTERN or not TEST_FILES:
        print("Tests check: not set up (TEST_PATTERN and TEST_FILES at the top of "
              "scripts/check-tests.py are empty): nothing checked.")
        record()
        return 0
    base = args.base or default_base()
    if base and not git("rev-parse", "--verify", "-q", f"{base}^{{commit}}"):
        if base == "HEAD^" and not git("rev-parse", "--verify", "-q", "HEAD^"):
            print("Tests check: the first commit, nothing to compare with.")
            record()
            return 0
        base = None
    if not base:
        print(f"Tests check: can't find the commit to compare with ({args.base or 'main'}). "
              "In CI, check out the full history (fetch-depth: 0).")
        return 1

    old_tests, old_skips = scan(texts_at(base))
    new_tests, new_skips = scan(texts_now())
    doc = AGREED_DOC.relative_to(root).as_posix()
    ok, renamed = agreed(AGREED_DOC.read_text(encoding="utf-8") if AGREED_DOC.exists() else "")
    ok_before, _ = agreed(git("show", f"{base}:{doc}"))
    problems = []
    named = bool(re.compile(TEST_PATTERN).groups)
    if named or sum(new_tests.values()) < sum(old_tests.values()):
        fresh = ok - ok_before   # agreed since the base: an old line doesn't cover a new test
        gone = sorted(n for n in (old_tests - new_tests) if n not in fresh and not (
            renamed.get(n) and new_tests[renamed[n]] > old_tests[renamed[n]]))
        if gone:
            problems.append(f"{sum(old_tests.values())} tests at {base[:12]}, "
                            f"{sum(new_tests.values())} now. Gone: {', '.join(gone)}")
    moved, words = {}, (git("diff", "--find-renames", "--name-status", "-z", base) or "").split("\0")
    i = 0   # entries: status, path; a rename (R100) has two paths, old then new
    while i < len(words) - 1:
        if words[i][:1] in "RC" and i + 2 < len(words):
            moved[words[i + 2]] = words[i + 1]
            i += 3
        else:
            i += 2
    for path, count in sorted(new_skips.items()):
        added = count - old_skips.get(path, old_skips.get(moved.get(path), 0))
        if added > ok[path] - ok_before[path]:
            problems.append(f"{path}: {added} new skip or expected-failure marker(s), "
                            f"{max(ok[path] - ok_before[path], 0)} agreed since the base")
    if named:   # names are only known when the pattern captures them
        for path, number, name in docs_naming(set(old_tests) - set(new_tests)):
            problems.append(f"{path}:{number} names `{name}`, a test that no longer exists: "
                            "update the doc to the test that replaced it, or drop the mention")
    print(cost_line(base, old_tests, new_tests))
    for p in problems:
        print(f"Tests check: {p}")
    if problems:
        print(f"Tests may be removed or skipped only with the owner's OK, named in "
              f"docs/testing.md under \"{AGREED_HEADING}\" (CLAUDE.md, \"Testing\"); and docs "
              "name only tests that exist.")
        return 1
    print(f"Tests check passed: {sum(new_tests.values())} tests "
          f"(base {base[:12]}: {sum(old_tests.values())}), no new skip markers.")
    record()
    return 0


if __name__ == "__main__":
    sys.exit(main())
# template:end check-tests
