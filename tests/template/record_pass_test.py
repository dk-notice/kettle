"""scripts/record-pass.py in a scratch repository: a pass is recorded only on a clean checkout."""
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "record-pass.py"


class RecordPassTest(unittest.TestCase):
    def test_a_pass_is_recorded_only_with_nothing_uncommitted_or_untracked(self):
        repo = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, repo)
        (repo / "scripts").mkdir()
        shutil.copy(SCRIPT, repo / "scripts")
        (repo / ".gitignore").write_text("build/\n")
        def git(*args):
            return subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@t", "-C",
                                   str(repo), *args], check=True, capture_output=True,
                                  text=True).stdout.strip()
        def record(*args):
            return subprocess.run([sys.executable, str(repo / "scripts/record-pass.py"), *args],
                                  capture_output=True, text=True).stdout
        git("init", "-q", "-b", "main")
        git("add", "-A")
        git("commit", "-q", "-m", "first")
        marker, log = repo / "build/tests-passed", repo / "build/test-times.log"

        record("--start")
        record()
        head = git("rev-parse", "HEAD")
        self.assertEqual(marker.read_text().strip(), head)
        self.assertRegex(log.read_text(), rf"^{head} \d+\n$")
        record("--seconds", "21.6")   # the test tool's own timing, build left out
        self.assertEqual(log.read_text().splitlines()[-1], f"{head} 22")
        log.write_text(f"{head} 1\n")

        record("--start")   # a new full run forgets the last pass first
        self.assertFalse(marker.exists())
        (repo / "new_test.py").write_text("x")   # untracked: the commit lacks it
        self.assertIn("Pass not recorded", record())
        self.assertFalse(marker.exists())
        (repo / "new_test.py").unlink()
        (repo / ".gitignore").write_text("build/\nout/\n")   # uncommitted change
        self.assertIn("Pass not recorded", record())
        self.assertFalse(marker.exists())
        self.assertEqual(len(log.read_text().splitlines()), 1)


if __name__ == "__main__":
    unittest.main()
