# State

Updated: <date> (<what just finished>)

<!-- template:start state-rules -->
A current snapshot, rewritten at the end of every step, never appended to. How a feature behaves
belongs on its page in `docs/features/`; working rules are in `CLAUDE.md` and `docs/plan.md`.
Don't repeat those here: point to them.

Keeping it short without losing anything:
- **"Now" covers the current batch only**, and says where it stands and what's next: a finished
  step gets one line at most (its number, its name, anything still open). Its detail (sizes,
  sources, what was tried) is on its feature page and in its merge commit, not here. Finished
  batches and steps are in `docs/finished.md`.
- **Nothing here repeats another doc.** A line that would is a pointer instead.
- **Rules are never cut to save space.** A rule leaves this file only to a place every session
  reads, or when a test enforces it (then name the test).
- **Before deleting a line, give it a home** if it holds anything not written elsewhere (a feature
  page, `docs/plan.md`, `docs/finished.md`, `docs/ideas.md`, `docs/tweaks.md`).
- At each batch end, a fresh agent lists stale or repeated lines (`docs/howto.md`, "Batch-end
  checks").
- **"Workflow changes to upstream" holds only what the owner changed or agreed**, tagged as
  decisions are: never a session's own lessons (those are for `/workflow-retro`).
<!-- template:end state-rules -->

## Now

- Template not yet set up: run `/start-project`.

## Decisions that steer future work

Only what a step in any area must respect, one line each, with who decided and when.

### Project

<!-- step 0: project-level decisions (with "owner, date"). Git and worktree rules are in
`CLAUDE.md`, "How we work"; don't repeat them here. -->

### Rules a step in any area can break

<!-- Filled in as the project grows: invariants that a change in one place can silently break
elsewhere, each with the test that guards it. -->

### Owner decided: ask before changing

## Owner's direction

<!-- What the owner wants the project to become, in their words. -->

## Open questions

## Known limits

## Workflow changes to upstream

Changes to how we work that aren't specific to this project, to copy back into
`dk-notice/claude-project-template`. Delete a line once it's been copied.

## Where things are

| Doc | Holds |
|---|---|
| `docs/plan.md` | The work ahead: the current batch, later batches |
| `docs/finished.md` | Finished batches, finished steps (the key to "step N"), batch-end checks |
| `docs/features/` | One page per feature, with its Decisions |
| `docs/how-it-works.md` | Terms, folders, layers |
| `docs/howto.md` | Testing, checking it works, docs for a step, undoing a step, batch-end checks |
| `docs/testing.md` | What's tested and what isn't |
| `docs/ideas.md`, `docs/bugs.md`, `docs/tweaks.md` | Parked ideas, known bugs, tiny changes |

## Machine setup

<!-- step 0: tool versions, signing, anything a fresh machine needs. -->
