#!/bin/sh
# Run the physics validation suites on another machine over SSH, and bring back what they wrote.
#
#   scripts/validate-remote.sh          the suites whose files changed since they last passed there
#   scripts/validate-remote.sh --all    every suite
#   scripts/validate-remote.sh conduction false_heat ..   these suites only, changed or not
#   VALIDATION_JOBS=<n> scripts/validate-remote.sh ..   n suites at a time there, not three
#
# The other machine has its own checkout of this repository. It fetches the commit this checkout
# is on from GitHub, so that commit must be pushed first, and nothing uncommitted here is tested.
# It runs `scripts/test.sh validation` there, copies the report pages (docs/validation/) and the
# run's numbers (build/validation/*.json) back here, only those this run wrote, then puts that
# checkout back as it was: no approved numbers are stored there and nothing is committed or pushed (its pass
# fingerprints stay, in build/). The pages arrive here as uncommitted changes, to
# look at and commit; the numbers are what scripts/approve-validation.py shows and stores.
#
# Which machine: validation-remote.local in the repository's root (not committed), two lines:
#   host=<user>@<machine>
#   dir=<path of the checkout there>
# The connection uses the SSH key already set up for that machine and never asks for a password:
# if it is refused or times out (the machine is asleep), the script says so and stops.

cd "$(dirname "$0")/.." || exit 1
conf=validation-remote.local
[ -f "$conf" ] || { echo "No $conf: see this script's header."; exit 1; }
host=$(sed -n 's/^host=//p' "$conf")
dir=$(sed -n 's/^dir=//p' "$conf")
[ -n "$host" ] && [ -n "$dir" ] || { echo "$conf needs a host= and a dir= line."; exit 1; }

all=""
suites=""
case "$1" in
    "") ;;
    --all) all="--all" ;;
    *)
        for s in "$@"; do
            case "$s" in *[!a-z0-9_]*) echo "Not a suite's name: $s"; exit 1 ;; esac
            [ -f "tests/validation/${s}_test.js" ] || { echo "No such suite: $s"; exit 1; }
        done
        suites="$*"
        ;;
esac
jobs=${VALIDATION_JOBS:-3}
case "$jobs" in *[!0-9]*|"") echo "VALIDATION_JOBS must be a number."; exit 1 ;; esac

# Report pages an earlier run left uncommitted don't count: they are written, never read.
if [ -n "$(git status --porcelain -- . ':!docs/validation')" ]; then
    echo "Uncommitted changes here: the other machine runs a commit. Commit, push, run this again."
    exit 1
fi
commit=$(git rev-parse HEAD)
git fetch -q origin
if [ -z "$(git branch -r --contains "$commit")" ]; then
    echo "Commit $(git rev-parse --short HEAD) is not on GitHub: push the branch first."
    exit 1
fi

ssh="ssh -o BatchMode=yes -o ConnectTimeout=10"
if ! $ssh "$host" true 2> /dev/null; then
    echo "Can't reach the other machine: it may be asleep, or the SSH key isn't loaded."
    exit 1
fi

# Puts the checkout there back as it was before a run: the report pages as committed, and the
# branch it was on, which the run notes in build/ (not committed).
tidy='
if [ -f build/validate-remote-was ]; then
    git checkout -q -- docs/validation && git clean -fdq docs/validation || exit 3
    git checkout -q "$(cat build/validate-remote-was)" && rm build/validate-remote-was || exit 3
fi'

# A run cut short (the connection dropped, the machine went to sleep) leaves its pages and its
# commit checked out there: tidy that up first, or every later run would refuse to start.
$ssh "$host" sh -s <<EOF
cd "$dir" || exit 3
$tidy
if [ -n "\$(git status --porcelain)" ]; then
    echo "The checkout there has uncommitted changes: nothing was run."
    exit 3
fi
mkdir -p build
(git symbolic-ref -q --short HEAD || git rev-parse HEAD) > build/validate-remote-was
git fetch -q origin && git checkout -q --detach $commit || exit 3
start=\$(date +%s)
touch build/validate-remote-started
status=0
if [ -n "$suites" ]; then
    for s in $suites; do scripts/test.sh validation/\$s || status=1; done
else
    VALIDATION_JOBS=$jobs scripts/test.sh validation $all || status=1
fi
# Only what this run wrote goes back: a skipped suite's page there is the committed one, which
# would overwrite a newer page waiting here to be committed.
rm -rf build/validate-remote-out && mkdir -p build/validate-remote-out/pages build/validate-remote-out/numbers
find docs/validation -type f -newer build/validate-remote-started -exec cp {} build/validate-remote-out/pages/ \;
find build/validation -maxdepth 1 -name '*.json' -newer build/validate-remote-started -exec cp {} build/validate-remote-out/numbers/ \;
echo "Took \$(( \$(date +%s) - start )) s there, $jobs at a time."
exit \$status
EOF
status=$?
[ $status -eq 3 ] && exit 1
if [ $status -eq 255 ]; then
    echo "Lost the connection during the run: nothing was copied back. The next run tidies up there."
    exit 1
fi

# Bring back what the run wrote, trying twice. If that fails the results stay there, untidied,
# rather than being deleted: copy them by hand, or run this again (which tidies up first).
copy_back() {
    scp -q -o BatchMode=yes -o ConnectTimeout=10 -r "$host:$dir/build/validate-remote-out/pages/." docs/validation/ &&
        scp -q -o BatchMode=yes -o ConnectTimeout=10 -r "$host:$dir/build/validate-remote-out/numbers/." build/validation/
}
mkdir -p build/validation
if ! copy_back && ! copy_back; then
    echo "Couldn't copy the results back: they are still in docs/validation and build/validation"
    echo "on the other machine, which is left as the run ended. The next run here tidies it up."
    exit 1
fi

$ssh "$host" sh -s <<EOF || status=1
cd "$dir" || exit 3
$tidy
EOF
exit $status
