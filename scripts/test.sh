#!/bin/sh
# Build and run the project's tests, printing only a short summary.
#
# Placeholder: /start-project (step 0) replaces this with the real wrapper. The real one:
#   scripts/test.sh                 all tests
#   scripts/test.sh <group>         one group
#   scripts/test.sh <group>/<test>  one test
# keeps the full log in build/test.log, prints a short summary, guards against the traps of
# running the tool by hand (listed here once known), and exits 0 only when every test passed.
# A full run also ends with its total time and its slowest groups, and warns (doesn't fail) above
# the project's time budget (docs/howto.md, "Tests still lean"). Where the tool allows, the tests
# build into their own folder, so an app build with other settings doesn't force a rebuild.
#
# Static checks (in every real test.sh the tool allows): a full run first runs what the
# language's tools catch without running anything, as errors, and a failure fails the run. For
# example `swift build -Xswiftc -warnings-as-errors`, `ruff check` and `mypy --strict`,
# `tsc --noEmit` and `eslint`, `cargo clippy -- -D warnings`, `go vet`. Which ones:
# CLAUDE.md, "Testing in this project".
#
# Pass record (every real test.sh keeps it): a full run (no arguments) calls
# scripts/record-pass.py before the tests and again once every test passed; it records the commit
# for scripts/guard.py (no push to main without a pass) and the run time for
# scripts/check-tests.py (a step's test cost). The two lines are marked "pass record" below;
# copy them into the real wrapper. The logic is in record-pass.py, shared with the template.
# Where the test tool reports how long the tests took, pass it (`record-pass.py --seconds 21.5`)
# so a build before the tests doesn't count as test time.
#
# Until step 0 (while TEMPLATE.md exists) this runs the template's own tests, tests/template/:
#   scripts/test.sh                                  all of them
#   scripts/test.sh guard_test.GuardTest.test_no_verify   one file, class or test

cd "$(dirname "$0")/.." || exit 1
mkdir -p build
[ $# -eq 0 ] && python3 scripts/record-pass.py --start             # pass record

if [ ! -f TEMPLATE.md ]; then
    echo "scripts/test.sh is not set up yet: run /start-project." >&2
    exit 1
fi

if [ $# -eq 0 ]; then
    python3 -m unittest discover -s tests/template -p '*_test.py' > build/test.log 2>&1
else
    (cd tests/template && python3 -m unittest "$@") > build/test.log 2>&1
fi
status=$?
tail -n 3 build/test.log | grep -E '^(Ran|OK|FAILED)'
[ $status -ne 0 ] && echo "Full log: build/test.log"

[ $status -eq 0 ] && [ $# -eq 0 ] && python3 scripts/record-pass.py   # pass record
exit $status
