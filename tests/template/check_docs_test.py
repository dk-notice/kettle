"""scripts/check-docs.py in a scratch repository: file paths named in the docs must exist, and
plan.md and ideas.md say each thing once, with the finished steps in finished.md or (before
the move) in plan.md."""
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "check-docs.py"


PLAN = """# Build plan

## Finished steps

| Step | What it built |
|---|---|
| 1 | Skeleton |
| 2a–b | One gear |

## Batch 1

- **3 — Going train:** the wheels turning.
"""
IDEAS = """# Parked ideas

## Working on the project

- **Dark mode** for the window.

## Not wanted

- **Motion blur:** dislikes it in games (owner, 2026-11-30).
"""


def scratch_repo(test, plan=PLAN, ideas=IDEAS):
    """A repository holding the check and the two docs, and a function that runs the check."""
    repo = Path(tempfile.mkdtemp())
    test.addCleanup(shutil.rmtree, repo)
    (repo / "scripts").mkdir()
    shutil.copy(SCRIPT, repo / "scripts")
    (repo / "docs").mkdir()
    (repo / "docs" / "plan.md").write_text(plan)
    (repo / "docs" / "ideas.md").write_text(ideas)
    subprocess.run(["git", "-C", str(repo), "init", "-q"], check=True)
    def check():
        subprocess.run(["git", "-C", str(repo), "add", "-A"], check=True)
        return subprocess.run([sys.executable, str(repo / "scripts/check-docs.py")],
                              capture_output=True, text=True)
    return repo, check


class CheckDocsTest(unittest.TestCase):
    def test_promoted_idea_left_in_ideas_md_fails(self):
        repo, check = scratch_repo(self)
        self.assertEqual(check().returncode, 0, check().stdout)
        (repo / "docs" / "ideas.md").write_text(IDEAS.replace(
            "**Dark mode**", "**Dark mode** (**Planned: step 7**)"))
        result = check()
        self.assertEqual(result.returncode, 1)
        self.assertIn("ideas.md:5: promoted idea left in ideas.md", result.stdout)

    def test_finished_step_with_a_section_fails(self):
        repo, check = scratch_repo(self)
        self.assertEqual(check().returncode, 0, check().stdout)
        # Both forms of a step's section: a heading, and a bold line; "2a–b" covers 2b.
        (repo / "docs" / "plan.md").write_text(
            PLAN + "\n### 1 — Skeleton\n\nThe window.\n\n- **2b — Second gear:** meshing.\n")
        result = check()
        self.assertEqual(result.returncode, 1)
        self.assertIn("plan.md:14: step 1 is finished", result.stdout)
        self.assertIn("plan.md:18: step 2b is finished", result.stdout)
        self.assertNotIn("step 3", result.stdout)

    def test_finished_steps_read_from_finished_md(self):
        # A project that moved its history: plan.md holds only the work ahead.
        plan_ahead = PLAN.split("## Finished steps")[0] + "## Batch 1" + PLAN.split("## Batch 1")[1]
        repo, check = scratch_repo(self, plan=plan_ahead)
        history = ("# Finished work\n\n## Finished steps\n\n| Step | What it built |\n|---|---|\n"
                   "| 1 | Skeleton |\n\n## Batch-end checks\n\nOld path: `src/gone.py`.\n")
        (repo / "docs" / "finished.md").write_text(history)
        result = check()   # an old file name in the history is fine
        self.assertEqual(result.returncode, 0, result.stdout)
        (repo / "docs" / "plan.md").write_text(plan_ahead + "\n### 1 — Skeleton\n\nThe window.\n")
        result = check()
        self.assertEqual(result.returncode, 1)
        self.assertIn("plan.md:7: step 1 is finished", result.stdout)

    def test_finished_steps_left_in_plan_md_after_the_move_fails(self):
        repo, check = scratch_repo(self)
        (repo / "docs" / "finished.md").write_text("# Finished work\n\n## Finished steps\n")
        result = check()
        self.assertEqual(result.returncode, 1)
        self.assertIn("plan.md:3: finished steps belong in docs/finished.md", result.stdout)

    def test_long_not_wanted_entry_fails(self):
        repo, check = scratch_repo(self)
        self.assertEqual(check().returncode, 0, check().stdout)
        # An entry wrapped over lines counts as a whole; the one-line entry above it passes.
        long_entry = "- **Uneven zodiac** as a setting:" + " measured marks from the paper" * 8
        (repo / "docs" / "ideas.md").write_text(IDEAS + long_entry[:90] + "\n  " + long_entry[90:]
                                                + "\n")
        result = check()
        self.assertEqual(result.returncode, 1)
        self.assertIn("ideas.md:10: Not wanted entry is", result.stdout)
        self.assertNotIn("ideas.md:9:", result.stdout)

    def test_paths_in_claude_md_must_exist(self):
        repo = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, repo)
        (repo / "scripts").mkdir()
        shutil.copy(SCRIPT, repo / "scripts")
        (repo / "src").mkdir()
        (repo / "src" / "app.py").write_text("")
        (repo / ".gitignore").write_text("build/\nlocal.json\n")
        claude = ("# Rules\n\n<!-- template:start rules -->\nIf `TAKEOVER.md` exists, take over.\n"
                  "<!-- template:end rules -->\n\nThe app is `src/app.py`. <!-- e.g.\n"
                  "`tests/arch_test.py`, once written -->\nSettings: `local.json`.\n")
        (repo / "CLAUDE.md").write_text(claude)
        (repo / "state.md").write_text("# State\n\nNext: `src/app.py`.\n")
        def check():
            subprocess.run(["git", "-C", str(repo), "add", "-A"], check=True)
            return subprocess.run([sys.executable, str(repo / "scripts/check-docs.py")],
                                  capture_output=True, text=True)
        subprocess.run(["git", "-C", str(repo), "init", "-q"], check=True)
        # Shared rules, an HTML comment and a git-ignored local file are all skipped.
        result = check()
        self.assertEqual(result.returncode, 0, result.stdout)

        (repo / "state.md").write_text("# State\n\nNext: write `src/export.py`.\n")   # not yet
        self.assertEqual(check().returncode, 0)
        (repo / "CLAUDE.md").write_text(claude + "Old: `src/gone.py`. <!-- unclosed `src/x.py`\n")
        result = check()
        self.assertEqual(result.returncode, 1)
        self.assertIn("CLAUDE.md:10: names a file that doesn't exist: src/gone.py", result.stdout)
        self.assertNotIn("src/x.py", result.stdout)


if __name__ == "__main__":
    unittest.main()
