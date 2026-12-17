---
name: harvest-project
description: Read an existing project's AI tooling (Claude, Codex, Cursor and other agents' rules, skills, hooks, CI and scripts) and what actually happens in it (git history, CI runs), and write a report of what is worth keeping in this template's workflow - the dangers, how it really runs, domain lessons and work in flight - with a home for each, the questions for its owner, and what to drop and why. Read-only - changes nothing in the project. Run from a session in the template clone, with the project's folder. Use when the owner types /harvest-project, or asks what is worth keeping from a project's old workflow. The first step of /takeover-project.
---

# Harvest project

A project with its own AI workflow (often a mess: a rules file grown to thousands of lines, rules
the agents break, checks switched off) is moving to this template's workflow, or might. Most of
its process rules are replaced by ours. What isn't is a short list of facts the code can't tell a
new session. This skill finds them, says where each goes, and changes nothing.

**Read-only.** Never edit, commit, stash or switch branches in the project, and run no command
that changes it or anything it talks to (no `--apply`, no deploy, no test run that touches a real
service). `git -C <project>` reading commands and `gh` reading commands only. The project may
belong to someone else; the report is for its owner as much as for this one.

## 1. Start

- The project's folder is the argument (or ask). A repository you can't reach: ask for a clone
  or read access; don't guess from its web page.
- Note its branches (`git -C <p> branch -a`, `gh repo view`): where work lands (where agents
  push), where it is integrated, what is released. Read from where work lands, and note how far
  it is from the others. A shallow or one-branch clone: read other branches' files with
  `gh api 'repos/<owner>/<repo>/contents/<path>?ref=<branch>'`, or ask for a fuller clone.
- One of several repositories sharing tooling (the same rules files and hooks in each): compare
  them (identical, differing, missing) and report the shared set once.
- Rename the session "Harvest: <project>", if it can be renamed and the owner hasn't said
  otherwise.

## 2. Read the old tooling

Find every file that steers an agent or a person's process, at any depth:

- Agent rules: `CLAUDE.md`, `CLAUDE.local.md`, `AGENTS.md`, `GEMINI.md`, `.cursor/rules/`,
  `.cursorrules`, `.windsurfrules`, `.github/copilot-instructions.md`, `.codex/`, and similar.
- `.claude/`: skills, agents, commands, `settings.json` (hooks, permissions).
- Git hooks (`.githooks/`, `.husky/`, `git config core.hooksPath`), CI (`.github/workflows/`
  and others), release and deploy scripts, a `Makefile`, process docs (`CONTRIBUTING.md`,
  `docs/`).
- Rules outside the repository that the tooling defers to (a user-level rules file, another
  repository, a tracker): read them if reachable. Each one you can't reach is listed in the
  report's "Limits" with the rules that point to it, and getting access is the first question.

Large files go to read-only Sonnet helpers, one per group (`docs/howto.md`, "Helpers"), each
returning findings as `file:line — kind — the fact — evidence`, then a count. Without helpers,
read them yourself, the largest and most rule-dense first, and say so in the report.

## 3. See what actually happens

The written rules and the practice differ; the gap is where the mess is. From the last few
months: `git log` (who commits, how merges land, reverts and "fix" commits, pushes straight to
protected branches), CI runs (`gh run list`: red, skipped, disabled workflows), open branches and
pull requests, and anything paused or worked around (a check commented out, a hook that a script
bypasses).

- **Who works in it:** count commit trailers (`Co-Authored-By`) by agent; commits without one may
  be another tool or a person.
- **Why a check didn't run:** for cancelled or skipped runs, find the reason (`gh run view <id>
  --json jobs`, a draft pull request, `[skip ci]` in a merge message). "CI is red" and "CI never
  runs" call for different fixes.

## 4. Sort

Keep only what a new session can't learn from the code itself. Four kinds:

| Kind | Example | Its home in the template |
|---|---|---|
| **Danger** | never push to the production branch; this script moves real money; where the secrets live (never their values) | a guard or test if a script can check it, else `CLAUDE.md`'s project sections |
| **How it really runs** | the deploy path, which machine does what, release steps, outside services | `docs/howto.md` ("Build and run", "Project additions"), `README.md` |
| **Domain lesson** | "the exchange API returns X when Y"; a test that flakes for reason Z | its feature page's "Decisions", or `state.md` |
| **In flight** | a half-done release, a branch someone counts on, promised work | `docs/plan.md` |

For each kept fact: the problem it was solving (a commit, incident or rule that shows it), the
source `file:line`, and its home. For each danger, also what enforces it today (a test, a hook,
a CI step), or that nothing does. Conventions that differ from a tool's defaults count as kept
facts too.

Two kinds of file live among the agent tooling but aren't only that:

- **A project skill the owner uses by name** (a release or design skill, say) may stay as a
  project skill: ask.
- **Scripts that do real work** (release, deploy) kept inside a skill's folder are process files:
  their home is `scripts/`.

Everything else is dropped, each with a short reason:

- **covered by the template** (name the part: `/next-step`, the guard, `state.md`, ...);
- **discoverable from the code** (folder layout, commands a session finds itself);
- **stale or contradicted** (a rule for a problem since fixed, or broken in practice and
  replaced by a newer one).

Not dropped without the owner's answer, but asked about instead:

- a rule that appears in only one file, or rules that conflict;
- a check that is paused, relaxed or worked around (it may be impatience, or a real reason);
- anything the template's workflow assumes that this project differs on: a work branch that
  isn't `main` (the guard protects `main` by name), several people or other AI tools working in
  it, a release process of its own, a test policy of its own (tests disabled on purpose, CI
  paused) against the full test pass before each merge.

Group the questions by what they block: those the takeover can't start without (the work branch,
the test policy, other tools, access to outside rules) first, then those that can wait.

## 5. Write the report

In this session's own folder, never inside the project: `build/harvest/<project>.md` in the
template clone (`build/` is ignored), or the scratchpad. Plain language, for a stranger:

0. **Limits:** what this read couldn't see (a shallow clone, files out of reach, commands that
   failed), so a reader knows what the report doesn't cover.
1. **Summary:** what the project is, the tools steering it today, the old tooling's size
   (files, lines), how work actually flows, and the biggest gap between rules and practice.
2. **Keep:** a table, one row per fact: kind, the fact, why it exists, source, new home.
3. **Questions for the owner:** each with the options and a recommendation.
4. **Drop:** grouped by reason, each line short, so the owner can check nothing is lost.
5. **Other tools:** which stay in use. If any do, the takeover writes their shared facts to
   `AGENTS.md` and `CLAUDE.md` imports it (`@AGENTS.md`, as Anthropic's docs recommend).
6. **In flight:** branches, pull requests, releases half done.

7. **Check against the sources:** every file from step 2 and where its content went (kept rows,
   dropped lines, questions), so a reader can see nothing was skipped. Check each kept row's
   source line says what the row says.

## 6. Tell the owner, then stop

The counts (kept rows, Drop lines, questions), the biggest findings, and where the report is.
If it will be shared with the project's owner, offer to publish it as a private page. Answers to the
questions go into the report. The next move, if wanted, is `/takeover-project`.
