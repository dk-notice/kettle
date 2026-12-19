// The guard on the validation numbers (tests/validation/approved.js): the rule that decides
// whether a number moved, and that every validation suite has approved numbers on file. The
// suites themselves are slow and run apart from the fast tests, so a broken rule or a deleted
// file would otherwise go unseen until the next validation run, or never.

import { compare, FACTOR, FLOOR, ROUNDING_FACTOR } from "./validation/approved.js";

Deno.test("approved numbers: an error more than twice its approved size is named, a smaller one or a better one is not", () => {
  const approved = { "vapor density": { error: 0.0019, mark: 0.05 } };
  // 0.0019 is under the floor (5% of 0.05 = 0.0025), so the limit is 2 × 0.0025 = 0.005.
  for (
    const [error, trips] of /** @type {Array<[number, boolean]>} */ ([
      [0.0001, false],
      [0.0049, false],
      [0.0052, true],
      [NaN, true],
    ])
  ) {
    const { moved } = compare(approved, { "vapor density": { error, mark: 0.05 } });
    if ((moved.length === 1) !== trips) {
      throw new Error(`error ${error}: expected ${trips ? "a" : "no"} trip, got [${moved}]`);
    }
    if (trips && !moved[0].includes("vapor density")) {
      throw new Error(`the trip does not name the number: ${moved[0]}`);
    }
  }
  // Above the floor the approved error itself is what doubles.
  const big = { "liquid density": { error: 0.01, mark: 0.02 } };
  const at = (/** @type {number} */ error) =>
    compare(big, { "liquid density": { error, mark: 0.02 } }).moved.length;
  if (at(0.01 * FACTOR * 0.99) !== 0 || at(0.01 * FACTOR * 1.01) !== 1) {
    throw new Error("an error above the floor does not trip at twice its approved size");
  }
  // A number that is rounding noise (a run come to rest, the mass over a long run) gets ten times.
  const still = { "largest speed at rest": { error: 0.01, mark: 1 } };
  const settlingAt = (/** @type {number} */ error) =>
    compare(still, { "largest speed at rest": { error, mark: 1, rounding: true } }).moved.length;
  if (
    settlingAt(0.05 * ROUNDING_FACTOR * 0.99) !== 0 ||
    settlingAt(0.05 * ROUNDING_FACTOR * 1.01) !== 1
  ) {
    throw new Error(
      "a rounding-noise number does not trip at ten times its approved size or floor",
    );
  }
});

Deno.test("approved numbers: an approved error of zero trips only past a tenth of its pass mark", () => {
  const approved = { "surface offset": { error: 0, mark: 3 } };
  const at = (/** @type {number} */ error) =>
    compare(approved, { "surface offset": { error, mark: 3 } }).moved.length;
  const limit = FACTOR * FLOOR * 3;
  if (at(limit * 0.99) !== 0 || at(limit * 1.01) !== 1) {
    throw new Error(`a zero error should trip just past ${limit}`);
  }
});

Deno.test("approved numbers: a count or yes/no result that changes, a changed pass mark and a number no longer measured all trip; a new number does not", () => {
  const approved = {
    "bubbles that hold": { exact: 2 },
    "slab settled": { exact: true },
    "profile error": { error: 0.0003, mark: 0.01 },
    "dropped": { error: 0.1, mark: 1 },
  };
  const same = compare(approved, approved);
  if (same.moved.length !== 0 || same.unapproved.length !== 0) {
    throw new Error(`unchanged numbers tripped: [${same.moved}] [${same.unapproved}]`);
  }
  const { moved, unapproved } = compare(approved, {
    "bubbles that hold": { exact: 1 },
    "slab settled": { exact: false },
    "profile error": { error: 0.0003, mark: 0.02 },
    "new number": { error: 0.5, mark: 1 },
  });
  for (const name of Object.keys(approved)) {
    if (!moved.some((line) => line.startsWith(name + ":"))) {
      throw new Error(`"${name}" should have tripped: [${moved.join(" | ")}]`);
    }
  }
  if (moved.length !== 4 || unapproved.join() !== "new number") {
    throw new Error(`expected four trips and one new number, got [${moved}] [${unapproved}]`);
  }
  // No approved file at all: everything is new, nothing trips.
  const first = compare(null, { "profile error": { error: 0.0003, mark: 0.01 } });
  if (first.moved.length !== 0 || first.unapproved.length !== 1) {
    throw new Error("a suite with no approved file should report its numbers as new");
  }
});
Deno.test("approved numbers: every validation suite has approved numbers on file", () => {
  const dir = new URL("./validation/", import.meta.url);
  /** @type {string[]} */
  const missing = [];
  for (const entry of Deno.readDirSync(dir)) {
    if (!entry.name.endsWith("_test.js")) continue;
    // one_phase_flow_test.js keeps its numbers in approved/one-phase-flow.json, the page's name.
    const suite = entry.name.replace(/_test\.js$/, "").replaceAll("_", "-");
    try {
      const file = JSON.parse(Deno.readTextFileSync(new URL(`approved/${suite}.json`, dir)));
      if (Object.keys(file.numbers).length === 0) missing.push(`${suite} (no numbers)`);
    } catch (e) {
      if (!(e instanceof Deno.errors.NotFound)) throw e;
      missing.push(suite);
    }
  }
  if (missing.length > 0) {
    throw new Error(
      `no approved numbers for: ${missing.join(", ")}. Run the suite, show the owner its ` +
        `numbers, then scripts/approve-validation.py --store`,
    );
  }
});
