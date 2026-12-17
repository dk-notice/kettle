# Testing

## Running them

`scripts/test.sh` (all), with a group or a single test as arguments; its header gives the forms.
The full log is `build/test.log`.

## Kinds of test

## What each area's tests cover

<!-- One short entry per suite or area: what it covers, the data it checks against, and what
it doesn't cover. Not each test's assertions: the test names and code say that. -->

## Opt-in tests

<!-- Slow or visual suites that run only when asked (an environment variable), and what each is
for. -->


## Removed with the owner's OK

Tests removed, and files given a new skip or expected-failure marker, with the owner's agreement.
`scripts/check-tests.py` lets exactly these through. One line each, e.g.
"- `oldExportTest`: replaced by `exportRoundTrip` (owner, 2026-12-10)".

## Renamed

Tests renamed, so `scripts/check-tests.py` doesn't count the old name as removed. No OK needed.
One line each, e.g. "- `exportTest` -> `exportRoundTrip`: says what it checks (2026-12-10)".
