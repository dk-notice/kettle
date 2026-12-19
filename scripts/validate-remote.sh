#!/bin/sh
# Run the physics validation suites on another machine over SSH, and bring back what they wrote.
#
#   scripts/validate-remote.sh          the suites whose files changed since they last passed there
#   scripts/validate-remote.sh --all    every suite
#   VALIDATION_JOBS=<n> scripts/validate-remote.sh ..   n suites at a time there, not three
#
# The other machine has its own checkout of this repository. It fetches the commit this checkout
# is on from GitHub, so that commit must be pushed first, and nothing uncommitted here is tested.
# It runs `scripts/test.sh validation` there, copies the report pages (docs/validation/) and the
# run's numbers (build/validation/*.json) back here, then puts that checkout back as it was:
# nothing is stored, committed or pushed there. The pages arrive here as uncommitted changes, to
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
case "$1" in
    "") ;;
    --all) all="--all" ;;
    *) echo "usage: scripts/validate-remote.sh [--all]"; exit 1 ;;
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

# Remembers what the checkout there was on, in build/ (not committed), for the tidy-up below.
$ssh "$host" sh -s <<EOF
cd "$dir" || exit 3
if [ -n "\$(git status --porcelain)" ]; then
    echo "The checkout there has uncommitted changes: nothing was run."
    exit 3
fi
mkdir -p build
(git symbolic-ref -q --short HEAD || git rev-parse HEAD) > build/validate-remote-was
git fetch -q origin && git checkout -q --detach $commit || exit 3
start=\$(date +%s)
VALIDATION_JOBS=$jobs scripts/test.sh validation $all
status=\$?
echo "Took \$(( \$(date +%s) - start )) s there, $jobs at a time."
exit \$status
EOF
status=$?
[ $status -eq 3 ] && exit 1

mkdir -p build/validation
scp -q -o BatchMode=yes -r "$host:$dir/docs/validation/." docs/validation/ || status=1
scp -q -o BatchMode=yes "$host:$dir/build/validation/*.json" build/validation/ || status=1

$ssh "$host" sh -s <<EOF || status=1
cd "$dir" || exit 1
git checkout -q -- docs/validation && git clean -fdq docs/validation || exit 1
git checkout -q "\$(cat build/validate-remote-was)" && rm build/validate-remote-was
EOF
exit $status
