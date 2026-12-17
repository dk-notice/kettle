"""scripts/session-start.py: reports how a checkout stands against origin, changes nothing, and
never fails, whatever is missing."""
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "session-start.py"
ID = ["-c", "user.name=t", "-c", "user.email=t@t"]


def git(cwd, *args):
    subprocess.run(["git", *ID, "-C", str(cwd), *args], check=True, capture_output=True)


class SessionStartTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        # origin (bare), a clone to work in, and a second clone that pushes ahead of it.
        git(self.tmp, "init", "-q", "--bare", "-b", "main", "origin.git")
        git(self.tmp, "clone", "-q", "origin.git", "here")
        self.here = self.tmp / "here"
        git(self.here, "checkout", "-q", "-b", "main")
        git(self.here, "commit", "-q", "--allow-empty", "-m", "first")
        git(self.here, "push", "-q", "origin", "main")
        git(self.tmp, "clone", "-q", "origin.git", "other")
        # A PATH with git and nothing else, so `gh` is missing whatever the machine has.
        self.bin = self.tmp / "bin"
        self.bin.mkdir()
        os.symlink(shutil.which("git"), self.bin / "git")

    def tearDown(self):
        shutil.rmtree(self.tmp)

    def report(self, cwd, path=None):
        env = dict(os.environ, PATH=str(path or self.bin))
        result = subprocess.run([sys.executable, str(SCRIPT)], cwd=cwd, env=env,
                                capture_output=True, text=True, timeout=60)
        self.assertEqual(result.returncode, 0)
        return result.stdout

    def test_level_and_clean(self):
        out = self.report(self.here)
        self.assertIn("main is level with origin/main", out)
        self.assertIn("no uncommitted changes", out)
        self.assertIn("No CI in this project", out)

    def test_behind_is_reported_and_not_pulled(self):
        git(self.tmp / "other", "commit", "-q", "--allow-empty", "-m", "elsewhere")
        git(self.tmp / "other", "push", "-q", "origin", "main")
        before = subprocess.run(["git", "-C", str(self.here), "rev-parse", "main"],
                                capture_output=True, text=True).stdout
        self.assertIn("1 commit(s) behind origin/main", self.report(self.here))
        after = subprocess.run(["git", "-C", str(self.here), "rev-parse", "main"],
                               capture_output=True, text=True).stdout
        self.assertEqual(before, after)

    def test_diverged_and_uncommitted(self):
        git(self.tmp / "other", "commit", "-q", "--allow-empty", "-m", "elsewhere")
        git(self.tmp / "other", "push", "-q", "origin", "main")
        git(self.here, "commit", "-q", "--allow-empty", "-m", "here")
        (self.here / "new.txt").write_text("x")
        out = self.report(self.here)
        self.assertIn("have diverged (1 commit(s) only here, 1 only on GitHub)", out)
        self.assertIn("1 uncommitted change(s)", out)

    def test_no_network_no_gh(self):
        git(self.here, "remote", "set-url", "origin", str(self.tmp / "gone.git"))
        (self.here / ".github" / "workflows").mkdir(parents=True)
        out = self.report(self.here)
        self.assertIn("git fetch failed", out)
        self.assertIn("Last CI run on main: unknown (gh: gh not installed)", out)

    def test_not_a_repository_and_no_git(self):
        empty = self.tmp / "empty"
        empty.mkdir()
        self.assertIn("Not a git repository", self.report(empty))
        self.assertIn("Not a git repository", self.report(empty, path=empty))   # no git at all


if __name__ == "__main__":
    unittest.main()
