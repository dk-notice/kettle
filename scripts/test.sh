#!/bin/sh
# Check and test the project, printing only a short summary. Always run it as a command of its own.
#
#   scripts/test.sh                        all fast tests (tests/*_test.js), after the static checks
#   scripts/test.sh <group>                one file: tests/<group>_test.js, e.g. `architecture`
#   scripts/test.sh <group> "<name part>"  tests in that file whose name contains the text
#   scripts/test.sh validation             the physics validation suites (tests/validation/), slow,
#                                          skipping each whose files are unchanged since it last
#                                          passed on this machine (tests/validation/fingerprint.js);
#   scripts/test.sh validation --all       every one of them, changed or not;
#   scripts/test.sh validation/<group>     one of them, changed or not. Run at the end of each
#                                          physics step (docs/howto.md, "Project-specific checks").
#                                          Three suites run at a time, the fastest measured,
#                                          though by little (docs/features/validation-report.md,
#                                          "Skipping"); VALIDATION_JOBS=<n> sets another number.
#                                          They may write their report to docs/validation/
#                                          and what they measured to build/validation/,
#                                          the only places a test may write.
#
# The full log is build/test.log; a JUnit report of the last run is build/junit.xml. Validation
# runs keep their own, build/validation.log and build/validation-junit.xml, so a fast run started
# while they work in the background doesn't overwrite them.
#
# Validation reports end with the commit they were produced at, whether the checkout had
# uncommitted changes, and the GPU (KETTLE_RUN, read by tests/validation/report.js). A run warns
# if src/ or tests/ changed while it ran: each suite reads the shaders as it starts, so its
# reports may then mix two versions.
#
# Static checks (full run only, before the tests; any failure fails the run): `deno fmt --check`
# (formatting), `deno lint` (recommended rules) and `deno check` (types from JSDoc, strict). WGSL
# shaders are checked by the tests that compile them.
#
# Traps it guards against:
# - Running `deno test` by hand skips the static checks and the pass record (the guard blocks it).
# - Deno colours its output; NO_COLOR keeps the log readable and the summary parseable.
# - Two test runs at once share one GPU and slow each other: timings from such a run mean little.
#
# Pass record: a full run calls scripts/record-pass.py before the tests and again once every test
# passed, with the tests' own time (not the static checks'). It records the commit for
# scripts/guard.py (no push to main without a pass) and the run time for scripts/check-tests.py.
# A full run ends with its time and slowest files, and warns above BUDGET seconds.

BUDGET=120

cd "$(dirname "$0")/.." || exit 1
mkdir -p build
export NO_COLOR=1
[ $# -eq 0 ] && python3 scripts/record-pass.py --start             # pass record

# Which validation suites to skip, and which passed (tests/validation/fingerprint.js).
fingerprint="deno run --allow-read --allow-write=build/validation tests/validation/fingerprint.js"

log=build/test.log
junit=build/junit.xml
case "$1" in validation*) log=build/validation.log; junit=build/validation-junit.xml ;; esac
: > "$log"
if [ $# -eq 0 ]; then
    dirs=$(for d in src web tests; do [ -d "$d" ] && printf '%s ' "$d"; done)
    for check in "deno fmt --check" "deno lint" "deno check $dirs"; do
        if ! $check >> "$log" 2>&1; then
            echo "Static check failed: $check"
            echo "Full log: $log"
            exit 1
        fi
    done
    targets=$(ls tests/*_test.js)
    filter=""
elif [ "$1" = "validation" ]; then
    all=""
    filter="$2"
    [ "$2" = "--all" ] && { all="--all"; filter="$3"; }
    # A name filter picks its own tests: nothing is skipped, and no pass is kept (below).
    [ -n "$filter" ] && all="--all"
    planned=$($fingerprint plan $$ $all) || { echo "Couldn't work out which suites to run."; exit 1; }
    targets=$(echo "$planned" | sed -n 's/^run //p')
    skipped=$(echo "$planned" | sed -n 's|^skip tests/validation/\(.*\)_test\.js$|\1|p' | tr '\n' ' ')
    [ -n "$skipped" ] && echo "Skipped, unchanged since they last passed here (--all runs them): $skipped"
    [ -z "$targets" ] && { echo "Nothing to run: no suite's files have changed."; exit 0; }
else
    targets="tests/$1_test.js"
    [ -f "$targets" ] || { echo "No such group: $targets"; exit 1; }
    filter="$2"
    case "$1" in validation/*) $fingerprint plan $$ "$targets" > /dev/null || exit 1 ;; esac
fi

# The code a validation run reads: the committed src/ and tests/ (their tree ids, which change
# with a commit), what differs from them, and new files not yet added.
code_state() {
    git rev-parse HEAD:src HEAD:tests
    git diff HEAD -- src tests
    git ls-files --others --exclude-standard src tests
}

perms="--allow-read"
case "$1" in validation*)
    perms="--allow-read --allow-write=docs/validation,build/validation --allow-env=KETTLE_RUN"
    mkdir -p build/validation
    # Report pages don't count: an earlier suite of the same run may just have written them.
    if [ -n "$(git status --porcelain --untracked-files=no -- . ':!docs/validation')$(git ls-files --others --exclude-standard src tests)" ]; then
        changes="with uncommitted changes"
    else
        changes="with no uncommitted changes"
    fi
    export KETTLE_RUN="commit $(git rev-parse --short HEAD), $changes"
    before=$(code_state | git hash-object --stdin)
    # Suites side by side: Deno runs VALIDATION_JOBS test files at a time.
    if [ "${VALIDATION_JOBS:=3}" -gt 1 ]; then
        perms="$perms --parallel"
        export DENO_JOBS="$VALIDATION_JOBS"
    fi
    ;;
esac

# The last run's report must not stand in for this one's if Deno stops before writing its own
# (a type error, a crash): the pass record below reads it.
rm -f "$junit"
start=$(python3 -c 'import time; print(time.time())')
if [ -n "$filter" ]; then
    deno test $perms --junit-path="$junit" --filter "$filter" $targets >> "$log" 2>&1
else
    deno test $perms --junit-path="$junit" $targets >> "$log" 2>&1
fi
status=$?
seconds=$(python3 -c "import time; print(round(time.time() - $start, 1))")

summary=$(grep -E '^(ok|FAILED) \|' "$log" | tail -n 1)
echo "${summary:-No test summary: see $log}"
if [ $status -ne 0 ]; then
    grep -E '^\S.* => ' "$log" | head -n 10
    echo "Full log: $log"
fi
if [ -n "${before:-}" ]; then
    after=$(code_state | git hash-object --stdin)
    [ "$before" != "$after" ] && echo "Warning: src/ or tests/ changed during this run; its reports may mix two versions."
fi

# A validation suite that passed whole keeps its fingerprint, so the next run can skip it.
case "$1" in validation*)
    [ -z "$filter" ] && $fingerprint record $$ "$junit"
    echo "Time: ${seconds}s, ${VALIDATION_JOBS} at a time"
    ;;
esac

if [ $# -eq 0 ]; then
    python3 - "$seconds" "$BUDGET" <<'EOF'
import sys, xml.etree.ElementTree as ET
seconds, budget = float(sys.argv[1]), float(sys.argv[2])
try:
    suites = ET.parse("build/junit.xml").getroot().iter("testsuite")
    times = sorted(((float(s.get("time", 0)), s.get("name", "?")) for s in suites), reverse=True)
    slowest = ", ".join(f"{name} {t:.1f}s" for t, name in times[:3])
except (OSError, ET.ParseError):
    slowest = "unknown"
print(f"Time: {seconds:.1f}s; slowest: {slowest}")
if seconds > budget:
    print(f"Warning: over the {budget:.0f}s budget (docs/howto.md, 'Tests still lean').")
EOF
fi

[ $status -eq 0 ] && [ $# -eq 0 ] && python3 scripts/record-pass.py --seconds "$seconds"   # pass record
exit $status
