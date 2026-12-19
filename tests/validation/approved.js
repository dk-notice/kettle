// The guard on the validation numbers. Most pass marks are 10 to 100 times looser than what is
// measured, so a change could make a result many times worse and still pass. Each suite therefore
// keeps the marked numbers of its last approved run in tests/validation/approved/<suite>.json,
// and a run in which an error is more than twice as large fails and names the number.
//
// A run never writes the approved files: it writes what it measured to build/validation/, and
// scripts/approve-validation.py copies that over once the owner has seen old against new
// (docs/features/validation-report.md, "The guard").

const APPROVED_DIR = new URL("./approved/", import.meta.url);
const FRESH_DIR = new URL("../../build/validation/", import.meta.url);

/**
 * How much larger than its approved value an error may be. Twice, because the suites run on two
 * machines and float32 results differ a little between graphics cards (recommended, owner OK'd,
 * 2026-12-18; docs/features/validation-report.md, "Decisions").
 */
export const FACTOR = 2;

/**
 * The factor for a number that is rounding noise: one that says a run has come to rest (the last
 * change of a settled value, the largest speed in a still pool), or the total mass's change over
 * a long run. Rounding differs between graphics cards: the hydrostatic pool's largest speed is
 * 3.4 times larger on the RTX 4090 than on the M4 Max, seven times inside its pass mark. An
 * instability grows by hundreds of times, so ten still catches it (recommended, owner OK'd,
 * 2026-12-18).
 */
export const ROUNDING_FACTOR = 10;

/**
 * An approved error below this share of its pass mark counts as this share: twice 0.000 cells is
 * still nothing, so a number that small trips once it has used more than FACTOR × FLOOR = 10% of
 * its mark (recommended, owner OK'd, 2026-12-18).
 */
export const FLOOR = 0.05;

/**
 * A number that carries a pass mark: how far it is from where it should be (never negative) and
 * the mark, in the same unit, with `rounding` set if what it measures is rounding noise
 * (ROUNDING_FACTOR); or a count or yes/no result, which must not change at all.
 * @typedef {{ error: number, mark: number, rounding?: boolean } |
 *   { exact: number | string | boolean }} Marked
 */

/** @typedef {Record<string, Marked>} Numbers a suite's marked numbers by name */

/**
 * What a run's comparison with the approved numbers found.
 * @typedef {object} Verdict
 * @property {string[]} moved a line for each number that fails the guard
 * @property {string[]} unapproved names measured now with no approved value yet (not a failure)
 * @property {Array<[string, string, string]>} rows name, approved, this run: for the page
 */

/**
 * A mark of the form "at least this much", as a number the guard can compare: the least allowed
 * over what was found, so it fails its mark at 1 and doubles when what was found halves.
 * @param {number} found @param {number} least
 * @returns {{ error: number, mark: number }}
 */
export function shortfall(found, least) {
  return { error: found > 0 ? least / found : Infinity, mark: 1 };
}

/** @param {Marked | undefined} m @returns {string} */
function shown(m) {
  if (!m) return "none";
  if ("exact" in m) return String(m.exact);
  if (typeof m.error !== "number" || !Number.isFinite(m.error)) return "not a number";
  // Small errors as 9.86e-6, not a row of zeros.
  return m.error !== 0 && m.error < 1e-3
    ? m.error.toExponential(2)
    : String(Number(m.error.toPrecision(3)));
}

/**
 * Compare a run's marked numbers with the approved ones.
 * @param {Numbers | null} approved null when the suite has no approved file yet
 * @param {Numbers} fresh
 * @returns {Verdict}
 */
export function compare(approved, fresh) {
  /** @type {Verdict} */
  const out = { moved: [], unapproved: [], rows: [] };
  for (const [name, was] of Object.entries(approved ?? {})) {
    if (!(name in fresh)) {
      out.moved.push(`${name}: approved at ${shown(was)}, not measured in this run`);
      out.rows.push([name, shown(was), "none"]);
    }
  }
  for (const [name, now] of Object.entries(fresh)) {
    const was = approved?.[name];
    out.rows.push([name, shown(was), shown(now)]);
    if (!was) {
      out.unapproved.push(name);
    } else if ("exact" in now || "exact" in was) {
      if (!("exact" in now) || !("exact" in was) || now.exact !== was.exact) {
        out.moved.push(`${name}: approved ${shown(was)}, now ${shown(now)}; it must not change`);
      }
    } else if (now.mark !== was.mark) {
      out.moved.push(`${name}: its pass mark changed from ${was.mark} to ${now.mark}`);
    } else if (!Number.isFinite(now.error)) {
      out.moved.push(`${name}: approved ${shown(was)}, now not a number`);
    } else {
      const factor = now.rounding ? ROUNDING_FACTOR : FACTOR;
      if (now.error > factor * Math.max(was.error, FLOOR * was.mark)) {
        out.moved.push(
          `${name}: approved ${shown(was)}, now ${shown(now)} (pass mark ${now.mark}), ` +
            `more than ${factor} times its approved size or floor`,
        );
      }
    }
  }
  return out;
}

/**
 * Write a run's marked numbers to build/validation/<suite>.json and compare them with the
 * approved ones.
 * @param {string} suite the report page's name, e.g. "flat-slab"
 * @param {Numbers} numbers
 * @param {string} run the commit and its state (KETTLE_RUN), kept with the numbers
 * @param {string} gpu
 * @returns {Promise<Verdict & { approvedBy: string | null }>} approvedBy: the run and GPU the
 *   approved numbers came from
 */
export async function guardNumbers(suite, numbers, run, gpu) {
  for (const [name, m] of Object.entries(numbers)) {
    if ("error" in m && m.error < 0) {
      throw new Error(`${suite}, ${name}: an error is a size, never negative (${m.error})`);
    }
  }
  const sorted = Object.fromEntries(Object.entries(numbers).sort(([a], [b]) => a < b ? -1 : 1));
  await Deno.mkdir(FRESH_DIR, { recursive: true });
  await Deno.writeTextFile(
    new URL(`${suite}.json`, FRESH_DIR),
    JSON.stringify({ run, gpu, numbers: sorted }, null, 2) + "\n",
  );
  /** @type {{ run: string, gpu: string, numbers: Numbers } | null} */
  let approved = null;
  try {
    approved = JSON.parse(await Deno.readTextFile(new URL(`${suite}.json`, APPROVED_DIR)));
  } catch (e) {
    if (!(e instanceof Deno.errors.NotFound)) throw e;
  }
  return {
    ...compare(approved?.numbers ?? null, numbers),
    approvedBy: approved ? `${approved.run}, on ${approved.gpu}` : null,
  };
}
