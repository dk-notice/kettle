"""scripts/guard.py fed real PreToolUse hook input: exit 2 blocks, exit 0 allows."""
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
GUARD = ROOT / "scripts" / "guard.py"


def git(cwd, *args):
    subprocess.run(["git", "-C", str(cwd), *args], check=True, capture_output=True)


class GuardTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # A scratch repository on main with one commit, so push checks have something to read.
        cls.tmp = Path(tempfile.mkdtemp())
        cls.repo = cls.tmp / "repo"
        cls.repo.mkdir()
        git(cls.repo, "init", "-q", "-b", "main")
        git(cls.repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q",
            "--allow-empty", "-m", "first")
        git(cls.repo, "branch", "step-1")

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.tmp)

    def guard(self, command, script=GUARD, tool="Bash", cwd=None):
        event = {"session_id": "s", "hook_event_name": "PreToolUse", "tool_name": tool,
                 "tool_input": {"command": command}, "cwd": str(cwd or self.repo)}
        return subprocess.run([sys.executable, str(script)], input=json.dumps(event),
                              capture_output=True, text=True)

    def assertBlocked(self, command, says, **kw):
        result = self.guard(command, **kw)
        self.assertEqual(result.returncode, 2, f"not blocked: {command!r}")
        self.assertIn(says, result.stderr)

    def assertAllowed(self, command, **kw):
        result = self.guard(command, **kw)
        self.assertEqual(result.returncode, 0, f"blocked: {command!r}\n{result.stderr}")

    def set_marker(self, text):
        (self.repo / "build").mkdir(exist_ok=True)
        (self.repo / "build" / "tests-passed").write_text(text)

    def set_marker_in(self, repo, text, name="tests-passed"):
        (repo / "build").mkdir(exist_ok=True)
        (repo / "build" / name).write_text(text)

    def head(self):
        return subprocess.run(["git", "-C", str(self.repo), "rev-parse", "main"],
                              capture_output=True, text=True).stdout.strip()

    def test_force_push_in_every_spelling(self):
        for command in ["git push -f origin step-1", "git push --force", "git push -uf origin x",
                        "git push --force-with-lease origin step-1",
                        "git push --force-with-lease=step-1:abc origin step-1",
                        "git push origin +step-1", "cd sub && git push --force",
                        'bash -c "git push -f origin step-1"', "eval git push --force"]:
            self.assertBlocked(command, "force-push")

    def test_branch_capital_d(self):
        for command in ["git branch -D step-1", "git branch --delete --force step-1",
                        "git branch -d -f step-1", "git -C . branch -D x"]:
            self.assertBlocked(command, "git branch -D")
        self.assertAllowed("git branch -d step-1")
        self.assertAllowed("git branch --force other main")   # moving a branch isn't deleting

    def test_no_deleting_main_or_discarding_work(self):
        for command in ["git push origin :main", "git push --delete origin main",
                        "git push -d origin refs/heads/main"]:
            self.assertBlocked(command, "deletes main on GitHub")
        self.assertAllowed("git push origin :step-1")   # a merged step branch's remote copy
        self.assertAllowed("git push --delete origin step-1")
        self.assertBlocked("git reset --hard HEAD~1", "reset --hard on main")   # the repo is on main
        self.assertAllowed("git reset --soft HEAD~1")
        self.assertAllowed("git -C ../elsewhere-not-a-repo reset --hard")   # not main
        for command in ["git clean -fd", "git clean --force", "git checkout .",
                        "git checkout -- .", "git restore .", "git restore --worktree :/"]:
            self.assertBlocked(command, "throws away uncommitted work", )
        for command in ["git clean -n", "git checkout -- src/a.py", "git restore src/a.py",
                        "git restore --staged .", "git checkout main"]:
            self.assertAllowed(command)

    def test_no_verify(self):
        self.assertBlocked("git commit --no-verify -m x", "--no-verify")
        self.assertBlocked("git push --no-verify origin step-1", "--no-verify")
        self.assertBlocked("git commit -n -m x", "--no-verify")
        self.assertBlocked("git commit -anm x", "--no-verify")

    def test_quoted_text_is_not_a_flag(self):
        self.assertAllowed('git commit -m "Never use -D or --force or --no-verify"')
        self.assertAllowed("git commit -m 'git push -f is blocked; so is git branch -D'")
        self.assertAllowed('git commit -m "-n is short for no-verify"')
        self.assertAllowed('grep -n "git push --force" CLAUDE.md')
        # A commit message in a here-document, as Claude Code writes them.
        self.assertAllowed('git commit -m "$(cat <<\'EOF\'\nDon\'t git push -f; -D\nEOF\n)"')
        self.assertAllowed("git commit -F - <<'EOF'\nwe don't git push --force\nEOF")

    def test_test_sh_and_merge_must_stand_alone(self):
        for command in ["scripts/test.sh | tail -5", "scripts/test.sh 2>&1 | tail",
                        "scripts/test.sh && git push origin step-1", "scripts/test.sh; echo ok",
                        "scripts/test.sh\ngit status", "./scripts/test.sh Group | grep FAIL",
                        "sh scripts/test.sh | tail", "git merge --no-ff step-1 -m m && echo ok",
                        "git merge step-1 | cat", "git merge step-1; scripts/test.sh",
                        "scripts/land.py step-1 'Step 1' | tail", "python3 scripts/land.py x m; ls"]:
            self.assertBlocked(command, "as a command of its own")
        for command in ["scripts/test.sh", "scripts/test.sh Group/test",
                        "scripts/test.sh > build/out.txt 2>&1", "cd x && scripts/test.sh",
                        "git checkout main && git merge --no-ff step-1 -m 'Step 1: x'",
                        "git merge --abort && git status", "scripts/test.sh || echo failed",
                        "ls scripts/land.py; echo listed"]:
            self.assertAllowed(command)

    def test_comments_and_trailing_operators(self):
        self.assertBlocked("echo hi # a note\ngit push --force", "force-push")
        self.assertBlocked("# don't forget\ngit branch -D x", "git branch -D")
        self.assertBlocked("scripts/test.sh # all\ngit status", "as a command of its own")
        self.assertAllowed("git commit -m 'issue #12 -D'")
        self.assertAllowed("git status#x")
        self.assertAllowed("scripts/test.sh\n")
        self.assertAllowed("scripts/test.sh;")
        self.assertAllowed("git merge --no-ff step-1 -m m  # the step\n")

    def test_quoted_heredoc_marker_hides_nothing(self):
        self.assertBlocked('git commit -m "see <<EOF"\ngit push -f', "force-push")
        self.assertBlocked('cat <<< "x"\ngit push -f\nx', "force-push")

    def test_unknown_folder_after_cd_still_checks_push_to_main(self):
        self.set_marker("")
        self.assertBlocked("cd - && git push", "tests-passed")
        self.assertBlocked("cd $HOME/elsewhere && git push origin main", "tests-passed")

    def test_push_to_main_needs_a_pass_on_that_commit(self):
        self.set_marker("")
        for command in ["git push origin main", "git push origin HEAD:main",
                        "git push origin step-1:refs/heads/main", "git push",
                        "git push origin", "git push --all origin"]:
            self.assertBlocked(command, "tests-passed")   # the repo is on main
        self.set_marker("0" * 40)
        self.assertBlocked("git push origin main", "last full pass: 000000000000")
        self.set_marker(self.head() + "\n")
        self.assertAllowed("git push origin main")
        self.assertAllowed("git push")

    def test_a_pass_covers_later_commits_that_change_only_files_no_test_reads(self):
        # Its own repository: main gets commits here, which the other tests mustn't see.
        repo = self.tmp / "inputs"
        repo.mkdir()
        git(repo, "init", "-q", "-b", "main")
        (repo / ".gitignore").write_text("build/\n")   # as in a real project

        def commit(path, text):
            Path(repo, path).parent.mkdir(parents=True, exist_ok=True)
            Path(repo, path).write_text(text)
            git(repo, "add", "-A")
            git(repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", path)
            return subprocess.run(["git", "-C", str(repo), "rev-parse", "HEAD"],
                                  capture_output=True, text=True).stdout.strip()

        def mark(sha):
            (repo / "build").mkdir(exist_ok=True)
            (repo / "build" / "tests-passed").write_text(sha + "\n")

        script = Path(self.tmp, "guard_inputs.py")   # a project whose tests read nothing listed
        script.write_text(GUARD.read_text().replace(
            'NOT_READ_BY_TESTS = ["docs/*", "*.md"]', "NOT_READ_BY_TESTS = []", 1))
        push = "git push origin main"
        passed = commit("src/a.py", "1")
        mark(passed)
        # A --no-ff merge of the tested branch into a main that hadn't moved: identical files,
        # so covered with or without the list.
        git(repo, "checkout", "-q", "-b", "step", passed)
        mark(commit("src/a.py", "2"))
        git(repo, "checkout", "-q", "main")
        git(repo, "-c", "user.name=t", "-c", "user.email=t@t", "merge", "-q", "--no-ff",
            "step", "-m", "merge")
        self.assertAllowed(push, cwd=repo)
        self.assertAllowed(push, cwd=repo, script=script)
        self.set_marker_in(repo, "HEAD")   # only a hash counts, not a name that always matches
        self.assertBlocked(push, "isn't a commit hash", cwd=repo)
        mark(subprocess.run(["git", "-C", str(repo), "rev-parse", "HEAD"],
                            capture_output=True, text=True).stdout.strip())
        # A docs-only change is covered, unless the project's tests read the docs.
        commit("docs/a.md", "x")
        commit("README.md", "x")
        self.assertAllowed(push, cwd=repo)
        self.assertBlocked(push, "README.md changed since", cwd=repo, script=script)
        # Anything else is never covered: an edit, a new folder nobody listed, a move out of a
        # code folder, a name git would quote.
        base = commit("docs/b.md", "y")
        mark(base)
        commit("src/b.py", "2")
        self.assertBlocked(push, "src/b.py changed since", cwd=repo)
        git(repo, "reset", "-q", "--hard", base)
        commit("assets/new.json", "{}")
        self.assertBlocked(push, "assets/new.json changed since", cwd=repo)
        git(repo, "reset", "-q", "--hard", base)
        git(repo, "mv", "src/a.py", "docs/a.py")
        git(repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "move")
        self.assertBlocked(push, "src/a.py changed since", cwd=repo)
        git(repo, "reset", "-q", "--hard", base)
        commit("src/café.py", "3")
        self.assertBlocked(push, "changed since", cwd=repo)
        # A pass on a commit outside the pushed history covers nothing.
        git(repo, "checkout", "-q", "-b", "side", passed)
        mark(commit("tests/t.py", "t"))
        git(repo, "checkout", "-q", "main")
        self.assertBlocked(push, "not in its history", cwd=repo)

    def test_merge_into_main_needs_the_branch_checked_and_tested(self):
        repo = self.tmp / "merge"
        repo.mkdir()
        git(repo, "init", "-q", "-b", "main")
        (repo / ".gitignore").write_text("build/\n")
        git(repo, "add", "-A")
        git(repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "first")
        git(repo, "switch", "-q", "-c", "step-1")
        git(repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty",
            "-m", "work")
        tip = subprocess.run(["git", "-C", str(repo), "rev-parse", "HEAD"], capture_output=True,
                             text=True).stdout.strip()
        git(repo, "switch", "-q", "main")
        merge = "git merge --no-ff step-1 -m 'Step 1: work'"
        self.assertBlocked(merge, "check-tests.py, scripts/check-docs.py, a full", cwd=repo)
        for name in ("check-tests-passed", "check-docs-passed", "tests-passed"):
            self.set_marker_in(repo, tip, name)
        self.assertAllowed(merge, cwd=repo)
        self.set_marker_in(repo, "0" * 40, "check-docs-passed")   # docs checked on another commit
        self.assertBlocked(merge, "check-docs.py", cwd=repo)
        self.assertAllowed("git merge --ff-only origin/main", cwd=repo)   # pulling, not a step
        self.assertAllowed("git merge --abort", cwd=repo)
        # The same work by any other name is checked too.
        for command in (f"git merge {tip}", "git merge step-1^0", "git pull . step-1"):
            self.assertBlocked(command, "check-docs.py", cwd=repo)

    def test_no_new_branch_from_main_while_github_is_ahead(self):
        remote, repo = self.tmp / "remote", self.tmp / "behind"
        git(self.tmp, "init", "-q", "--bare", "-b", "main", str(remote))
        git(self.tmp, "clone", "-q", str(remote), str(repo))
        git(repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty",
            "-m", "first")
        git(repo, "push", "-q", "origin", "main")
        self.assertAllowed("git switch -c step-1", cwd=repo)
        # Someone else pushes; this checkout fetches but doesn't pull.
        other = self.tmp / "other"
        git(self.tmp, "clone", "-q", str(remote), str(other))
        git(other, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty",
            "-m", "theirs")
        git(other, "push", "-q", "origin", "main")
        git(repo, "fetch", "-q")
        for command in ("git switch -c step-1", "git checkout -b step-1", "git branch step-1",
                        "git worktree add -b step-1 ../wt"):
            self.assertBlocked(command, "origin/main has 1 commit", cwd=repo)
        for command in ("git checkout -b step-1 HEAD", "git worktree add ../wt",
                        "git branch step-1 --no-track"):
            self.assertBlocked(command, "origin/main has 1 commit", cwd=repo)
        self.assertAllowed("git switch -c step-1 origin/main", cwd=repo)   # from GitHub's latest
        self.assertAllowed("git branch -d old", cwd=repo)
        self.assertAllowed("git branch -a", cwd=repo)

    def test_other_pushes_pass(self):
        self.set_marker("")
        for command in ["git push -u origin step-1", "git push origin dropped/step-1",
                        "git push origin step-1:step-1", "git push --tags origin"]:
            self.assertAllowed(command)

    def test_test_tool_setting(self):
        self.assertAllowed("swift test")   # empty in the template: not checked
        script = Path(self.tmp, "guard_set.py")
        script.write_text(GUARD.read_text().replace(
            'TEST_TOOL = r""', 'TEST_TOOL = r"^swift (build|test)\\b|^xcodebuild\\b"', 1))
        for command in ["swift test", "swift test --filter X 2>&1", "cd a && swift build",
                        "xcodebuild -scheme App test", "FOO=1 swift test"]:
            self.assertBlocked(command, "test tool directly", script=script)
        for command in ["scripts/test.sh", "swift --version", 'git commit -m "swift test"']:
            self.assertAllowed(command, script=script)

    def test_no_commit_that_carries_a_secret(self):
        # Look-alike keys built at run time, so this file holds none for the scan to find.
        aws = "AKIA" + "Q7" * 8
        token = "ghp_" + "a1B2" * 9
        repo = Path(self.tmp, "secrets")
        repo.mkdir()
        git(repo, "init", "-q", "-b", "main")
        (repo / ".gitignore").write_text("build/\n")
        (repo / "config.txt").write_text("region = eu\n")
        (repo / "config.txt").write_text(f"region = eu\nkey = {aws}\n")
        git(repo, "add", "config.txt")   # the first commit (no HEAD yet), staged
        result = self.guard("git commit -m first", cwd=repo)
        self.assertEqual(result.returncode, 2)
        self.assertIn("config.txt:2: an AWS access key", result.stderr)
        self.assertNotIn(aws, result.stderr)   # the value itself is never shown
        (repo / "config.txt").write_text("region = eu\n")
        git(repo, "add", "-A")
        git(repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "first")
        self.assertAllowed("git commit -m x", cwd=repo)

        (repo / "config.txt").write_text(f"region = eu\n{aws}\n")   # changed, not staged
        self.assertBlocked("git commit -am x", "config.txt:2: an AWS access key", cwd=repo)
        self.assertBlocked("cd .. && git -C secrets commit -m x", "AWS", cwd=self.tmp / "repo")
        git(repo, "checkout", "config.txt")
        (repo / "config.txt").write_text(f"{aws}\n")
        git(repo, "add", "config.txt")   # staged, then taken out of the file: still committed
        (repo / "config.txt").write_text("region = eu\n")
        self.assertBlocked("git commit -m x", "config.txt:1: an AWS access key", cwd=repo)
        git(repo, "reset", "-q", "config.txt")
        (repo / "notes.md").write_text(f"one\ntwo\nthree {token}\n")   # a new file
        self.assertBlocked("git add -A && git commit -m x", "notes.md:3: a GitHub token", cwd=repo)
        (repo / "notes.md").unlink()
        (repo / "build").mkdir()
        (repo / "build" / "log.txt").write_text(aws)   # git-ignored: never committed
        (repo / ".env.example").write_text("KEY=\n")
        self.assertAllowed("git commit -m x", cwd=repo)
        (repo / ".env").write_text("KEY=value\n")
        self.assertBlocked("git commit -m x", ".env: a .env file", cwd=repo)
        (repo / ".env").unlink()

        (repo / "fixtures").mkdir()
        (repo / "fixtures" / "sample.txt").write_text(token)
        self.assertBlocked("git commit -m x", "fixtures/sample.txt:1", cwd=repo)
        script = Path(self.tmp, "guard_allow.py")
        script.write_text(GUARD.read_text().replace(
            "SECRET_ALLOW = []", 'SECRET_ALLOW = ["fixtures/"]', 1))
        self.assertAllowed("git commit -m x", script=script, cwd=repo)

    def test_other_tools_and_bad_input_pass(self):
        self.assertAllowed("git push -f", tool="Read")
        self.assertAllowed('echo "unbalanced')
        result = subprocess.run([sys.executable, str(GUARD)], input="not json",
                                capture_output=True, text=True)
        self.assertEqual(result.returncode, 0)


if __name__ == "__main__":
    unittest.main()
