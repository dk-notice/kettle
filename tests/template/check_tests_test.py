"""scripts/check-tests.py on a scratch repository with Python-style tests: a removed or newly
skipped test fails the check unless docs/testing.md names it as agreed."""
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "check-tests.py"
SETTINGS = '''TEST_FILES = ("tests/**/test_*.py",)
TEST_PATTERN = r"^\\s*def\\s+(test_\\w+)"
SKIP_PATTERN = r"@skip"
'''
TWO_TESTS = "def test_a():\n    pass\n\ndef test_b():\n    pass\n"


class CheckTestsTest(unittest.TestCase):
    def setUp(self):
        self.repo = Path(tempfile.mkdtemp())
        (self.repo / "scripts").mkdir()
        text = SCRIPT.read_text()
        settings_end = text.index("# template:start")
        (self.repo / "scripts" / "check-tests.py").write_text(SETTINGS + text[settings_end:])
        (self.repo / "tests" / "unit").mkdir(parents=True)
        (self.repo / "docs").mkdir()
        self.write("tests/unit/test_one.py", TWO_TESTS)
        self.write("docs/testing.md", "# Testing\n")
        self.write(".gitignore", "build/\n")   # as in a real project
        self.git("init", "-q", "-b", "main")
        self.commit("tests")
        self.git("checkout", "-q", "-b", "step-1")

    def tearDown(self):
        shutil.rmtree(self.repo)

    def git(self, *args):
        subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@t", "-C",
                        str(self.repo), *args], check=True, capture_output=True)

    def write(self, rel, text):
        (self.repo / rel).write_text(text)

    def commit(self, message):
        self.git("add", "-A")
        self.git("commit", "-q", "-m", message)

    def check(self, *args, script=None):
        return subprocess.run([sys.executable, str(script or self.repo / "scripts/check-tests.py"),
                               *args], capture_output=True, text=True)

    def test_unchanged_passes(self):
        result = self.check()
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertIn("2 tests", result.stdout)

    def test_removed_test_fails_and_is_named(self):
        self.write("tests/unit/test_one.py", "def test_a():\n    pass\n")
        result = self.check()
        self.assertEqual(result.returncode, 1)
        self.assertIn("2 tests at", result.stdout)
        self.assertIn("Gone: test_b", result.stdout)

    def test_deleted_file_fails(self):
        (self.repo / "tests/unit/test_one.py").unlink()
        self.assertEqual(self.check().returncode, 1)

    def test_agreed_removal_passes(self):
        self.write("tests/unit/test_one.py", "def test_a():\n    pass\n")
        self.write("docs/testing.md", "# Testing\n\n## Removed with the owner's OK\n\n"
                   "- `test_b`: covered by test_a (owner, 2026-12-10)\n")
        self.assertEqual(self.check().returncode, 0)

    def test_an_old_approval_does_not_cover_a_new_test_of_that_name(self):
        self.git("checkout", "-q", "main")
        self.write("docs/testing.md", "## Removed with the owner's OK\n\n"
                   "- `test_b`: an earlier test_b, gone long ago (owner, 2026-12-01)\n")
        self.commit("old approval")
        self.git("checkout", "-q", "-b", "step-2")
        self.write("tests/unit/test_one.py", "def test_a():\n    pass\n")
        result = self.check()
        self.assertEqual(result.returncode, 1)
        self.assertIn("Gone: test_b", result.stdout)

    def test_a_test_commented_out_line_by_line_is_gone(self):
        text = SCRIPT.read_text()
        swift = ('TEST_FILES = ("tests/**/*.swift",)\n'
                 'TEST_PATTERN = r"@Test\\b[\\s\\S]*?\\bfunc\\s+(\\w+)"\nSKIP_PATTERN = r""\n')
        (self.repo / "scripts" / "check-tests.py").write_text(
            swift + text[text.index("# template:start"):])
        two = "@Test func a() {}\n@Test func b() {}\n"
        self.write("tests/unit/T.swift", two)
        self.commit("swift tests")
        self.git("checkout", "-q", "main")
        self.git("merge", "-q", "step-1")
        self.git("checkout", "-q", "-b", "step-2")
        self.write("tests/unit/T.swift", two.replace("@Test func b", "// @Test func b"))
        result = self.check()
        self.assertEqual(result.returncode, 1, result.stdout)
        self.assertIn("Gone: b", result.stdout)

    def test_name_listed_elsewhere_in_the_doc_does_not_count(self):
        self.write("tests/unit/test_one.py", "def test_a():\n    pass\n")
        self.write("docs/testing.md", "# Testing\n\n- `test_b` is slow\n")
        self.assertEqual(self.check().returncode, 1)

    def test_a_rename_or_swap_fails_unless_listed_as_renamed(self):
        self.write("tests/unit/test_one.py", TWO_TESTS.replace("test_b", "test_b_renamed"))
        result = self.check()   # same count, but test_b is gone
        self.assertEqual(result.returncode, 1)
        self.assertIn("Gone: test_b", result.stdout)
        self.write("docs/testing.md", "# Testing\n\n## Renamed\n\n"
                   "- `test_b` -> `test_b_renamed`: clearer name (2026-12-11)\n")
        self.assertEqual(self.check().returncode, 0)
        # A rename to a test that doesn't exist (a swap for a dummy) still fails, and so does
        # one onto a test that was already there.
        self.write("tests/unit/test_one.py", TWO_TESTS.replace("test_b", "test_dummy"))
        self.assertEqual(self.check().returncode, 1)
        self.write("tests/unit/test_one.py", "def test_a():\n    pass\n")
        self.write("docs/testing.md", "## Renamed\n\n- `test_b` -> `test_a`: merged (2026-12-11)\n")
        self.assertEqual(self.check().returncode, 1)
        # Only the first name on an agreed line is agreed, not the test that replaced it.
        self.write("docs/testing.md", "## Removed with the owner's OK\n\n"
                   "- `test_a`: replaced by `test_b` (owner, 2026-12-11)\n")
        self.write("tests/unit/test_one.py", "")
        result = self.check()
        self.assertEqual(result.returncode, 1)
        self.assertIn("Gone: test_b", result.stdout)

    def test_each_new_skip_needs_its_own_agreed_line(self):
        self.write("tests/unit/test_one.py", TWO_TESTS.replace("def test_b", "@skip\ndef test_b"))
        result = self.check()
        self.assertEqual(result.returncode, 1)
        self.assertIn("tests/unit/test_one.py: 1 new skip", result.stdout)
        agreed = ("## Removed with the owner's OK\n\n"
                  "- `tests/unit/test_one.py`: test_b skipped until the fix (owner, 2026-12-10)\n")
        self.write("docs/testing.md", agreed)
        self.assertEqual(self.check().returncode, 0)
        self.commit("skip agreed")
        self.git("checkout", "-q", "main")
        self.git("merge", "-q", "step-1")
        self.git("checkout", "-q", "-b", "step-2")
        # The file's line was used up on step-1: a second skip there needs a new line.
        self.write("tests/unit/test_one.py",
                   TWO_TESTS.replace("def test_", "@skip\ndef test_"))
        result = self.check()
        self.assertEqual(result.returncode, 1)
        self.assertIn("1 new skip or expected-failure marker(s), 0 agreed", result.stdout)
        self.write("docs/testing.md", agreed + "- `tests/unit/test_one.py`: test_a too (owner)\n")
        self.assertEqual(self.check().returncode, 0)
        # A test file renamed with its skips: nothing new.
        self.write("docs/testing.md", agreed)
        self.write("tests/unit/test_one.py", TWO_TESTS.replace("def test_b", "@skip\ndef test_b"))
        self.git("mv", "tests/unit/test_one.py", "tests/unit/test_moved.py")
        result = self.check()
        self.assertEqual(result.returncode, 0, result.stdout)

    def test_on_main_compares_with_the_commit_before(self):
        self.git("checkout", "-q", "main")
        self.write("tests/unit/test_one.py", "def test_a():\n    pass\n")
        self.commit("drop test_b")
        self.assertEqual(self.check().returncode, 1)
        self.assertEqual(self.check("--base", "HEAD").returncode, 0)

    def test_compares_with_where_the_branch_left_main(self):
        # Main gains a test after the branch starts; the branch didn't remove anything.
        self.git("checkout", "-q", "main")
        self.write("tests/unit/test_two.py", "def test_c():\n    pass\n")
        self.commit("more on main")
        self.git("checkout", "-q", "step-1")
        self.assertEqual(self.check().returncode, 0)

    def test_reports_the_test_cost(self):
        base = subprocess.run(["git", "-C", str(self.repo), "rev-parse", "HEAD"],
                              capture_output=True, text=True).stdout.strip()
        # One test renamed (one gone, one new) and one added on the branch.
        self.write("tests/unit/test_one.py", TWO_TESTS.replace("test_b", "test_c") +
                   "\ndef test_d():\n    pass\n")
        self.commit("tests changed")
        result = self.check()
        self.assertIn("2 -> 3 tests (+2 new, -1 gone)", result.stdout)
        self.assertIn("not recorded", result.stdout)
        head = subprocess.run(["git", "-C", str(self.repo), "rev-parse", "HEAD"],
                              capture_output=True, text=True).stdout.strip()
        (self.repo / "build").mkdir(exist_ok=True)
        (self.repo / "build" / "test-times.log").write_text(f"{base} 20\n")
        self.assertIn("not recorded since the base", self.check().stdout)   # not the base's run
        (self.repo / "build" / "test-times.log").write_text(f"{base} 20\n{head} 23\n")
        self.assertIn("full run 20 s -> 23 s", self.check().stdout)

    def test_a_removed_test_still_named_in_a_doc_fails(self):
        self.write("docs/testing.md", "# Testing\n\n`test_b` checks the second thing.\n"
                   "Prose saying test_b without backticks doesn't count.\n"
                   "`test_a` checks the first thing.\n\n"
                   "## Removed with the owner's OK\n\n### Older\n\n- `test_b`: kept for the record\n"
                   "- `test_a`: the copy in test_two\n\n"
                   "```\n# a shell comment, not a heading\n```\n")
        self.write("docs/plan.md", "Step 3 added `test_b`.\n")   # history: not read
        self.write("docs/finished.md", "| 3 | Added `test_b` |\n")   # history: not read
        self.write("tests/unit/test_two.py", "def test_a():\n    pass\n")   # a second test_a
        self.commit("docs")
        self.git("checkout", "-q", "main")
        self.git("merge", "-q", "step-1")
        self.git("checkout", "-q", "step-1")
        self.write("tests/unit/test_one.py", TWO_TESTS.replace("test_b", "test_c"))  # renamed
        self.write("tests/unit/test_two.py", "")   # one of the two test_a removed (agreed below)
        self.commit("rename")
        result = self.check()
        self.assertEqual(result.returncode, 1, result.stdout)
        self.assertIn("docs/testing.md:3 names `test_b`", result.stdout)
        self.assertNotIn("testing.md:4", result.stdout)    # prose, not a code span
        self.assertNotIn("testing.md:11", result.stdout)   # under a subheading of the agreed list
        self.assertNotIn("docs/plan.md", result.stdout)
        self.assertNotIn("docs/finished.md", result.stdout)
        self.check("--base", "HEAD")                       # CI's comparison records no pass
        self.assertFalse((self.repo / "build" / "check-tests-passed").exists())
        self.assertFalse((self.repo / "build" / "check-tests-passed").exists())
        self.assertNotIn("names `test_a`", result.stdout)   # one test_a is left: still a test
        self.write("docs/testing.md", "# Testing\n\n`test_c` and `test_a` check things.\n\n"
                   "## Removed with the owner's OK\n\n- `test_b`: kept for the record\n"
                   "- `test_a`: the copy in test_two\n"
                   "- `test_a`: the second copy, removed now (owner, 2026-12-11)\n\n"
                   "## Renamed\n\n- `test_b` -> `test_c`: clearer (2026-12-11)\n")
        self.commit("doc follows the rename")
        self.assertEqual(self.check().returncode, 0)
        head = subprocess.run(["git", "-C", str(self.repo), "rev-parse", "HEAD"],
                              capture_output=True, text=True).stdout.strip()
        self.assertEqual((self.repo / "build" / "check-tests-passed").read_text().strip(), head)

    def test_unknown_base_fails(self):
        result = self.check("--base", "no-such-ref")
        self.assertEqual(result.returncode, 1)
        self.assertIn("fetch-depth", result.stdout)

    def test_not_set_up_passes_with_a_note(self):
        result = self.check(script=SCRIPT)
        self.assertEqual(result.returncode, 0)
        self.assertIn("not set up", result.stdout)


if __name__ == "__main__":
    unittest.main()
