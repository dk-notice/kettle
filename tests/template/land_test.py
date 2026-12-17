"""scripts/land.py in a scratch repository with a scratch remote: checks, merge, push, delete."""
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SCRIPTS = ["land.py", "guard.py", "check-docs.py", "check-tests.py"]


class LandTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)
        self.remote, self.repo = self.tmp / "remote.git", self.tmp / "repo"
        subprocess.run(["git", "init", "-q", "--bare", "-b", "main", str(self.remote)], check=True)
        (self.repo / "scripts").mkdir(parents=True)
        for name in SCRIPTS:
            shutil.copy(ROOT / "scripts" / name, self.repo / "scripts")
        (self.repo / ".gitignore").write_text("build/\n")
        (self.repo / "app.txt").write_text("one\n")
        self.git("init", "-q", "-b", "main")
        self.commit("first")
        self.git("remote", "add", "origin", str(self.remote))
        self.git("push", "-q", "origin", "main")
        self.git("checkout", "-q", "-b", "step-1")
        (self.repo / "app.txt").write_text("two\n")
        self.commit("step 1")

    def git(self, *args):
        return subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@t", "-C",
                               str(self.repo), *args], check=True, capture_output=True,
                              text=True).stdout.strip()

    def commit(self, message):
        self.git("add", "-A")
        self.git("commit", "-q", "-m", message)

    def tested(self):   # what a passing full scripts/test.sh records
        (self.repo / "build").mkdir(exist_ok=True)
        (self.repo / "build" / "tests-passed").write_text(self.git("rev-parse", "HEAD") + "\n")

    def land(self):
        return subprocess.run([sys.executable, str(self.repo / "scripts" / "land.py"), "step-1",
                               "Step 1: two"], capture_output=True, text=True,
                              env={"GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t",
                                   "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@t",
                                   "PATH": "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin"})

    def test_lands_only_a_checked_and_tested_branch(self):
        result = self.land()   # no full test pass recorded
        self.assertEqual(result.returncode, 1)
        self.assertIn("a full scripts/test.sh", result.stdout)
        self.assertEqual(self.git("branch", "--show-current"), "step-1")   # back on the branch
        (self.repo / "notes.txt").write_text("x")
        self.tested()
        self.assertIn("uncommitted or untracked", self.land().stdout)
        (self.repo / "notes.txt").unlink()

        result = self.land()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("Landed step-1", result.stdout)
        remote_main = subprocess.run(["git", "-C", str(self.remote), "log", "-1", "--format=%s",
                                      "main"], capture_output=True, text=True).stdout.strip()
        self.assertEqual(remote_main, "Step 1: two")
        self.assertEqual(self.git("branch", "--list", "step-1"), "")   # deleted

    def test_uses_the_branchs_guard_when_mains_is_older(self):
        # The update that brings land.py in: main's guard predates the merge check.
        self.git("checkout", "-q", "main")
        (self.repo / "scripts" / "guard.py").write_text("# an older guard: no check_merge\n")
        self.commit("old guard")
        self.git("checkout", "-q", "step-1")
        self.git("merge", "-q", "main", "-X", "theirs", "-m", "main in")
        shutil.copy(ROOT / "scripts" / "guard.py", self.repo / "scripts" / "guard.py")
        self.commit("new guard")
        self.tested()
        result = self.land()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_stops_before_the_push_when_main_had_moved_on(self):
        self.git("checkout", "-q", "main")
        (self.repo / "other.txt").write_text("y")
        self.commit("main moved")
        self.git("checkout", "-q", "step-1")
        self.tested()
        result = self.land()
        self.assertEqual(result.returncode, 1)
        self.assertIn("merged, not pushed", result.stdout)
        self.assertEqual(self.git("log", "-1", "--format=%s", "main"), "Step 1: two")
        self.assertNotEqual(self.git("rev-parse", "origin/main"), self.git("rev-parse", "main"))


if __name__ == "__main__":
    unittest.main()
