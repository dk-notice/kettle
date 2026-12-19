// Which validation suites a run may skip. The full run takes many minutes, most of it in suites
// a change cannot have affected. So each suite that passes leaves a fingerprint of every file it
// loads, and scripts/test.sh validation skips a suite whose fingerprint is the same as when it
// last passed on this machine (docs/features/validation-report.md, "Skipping").
//
// The files a suite loads: itself, every module it imports (followed through), the shaders those
// modules name, and its approved numbers. Shaders are fetched at run time, not imported, so they
// are found as "name.wgsl" text in the module that loads them; tests/fingerprint_test.js fails if
// a shader exists that no module names that way.
//
// scripts/test.sh runs this file, with a name for the run (its process id) so that two runs at
// once keep their notes apart:
//   fingerprint.js plan <run> [--all] [suite file ..]   prints "run <file>" or "skip <file>" a suite
//   fingerprint.js record <run> <junit report>          keeps the fingerprints of those that passed
// Skipping is safe because the guard's approved numbers stay on file either way
// (tests/validation/approved/), and `--all` runs everything regardless.

const ROOT = new URL("../../", import.meta.url);
const PASSED_DIR = new URL("build/validation/passed/", ROOT);
/** @param {string} run @returns {URL} where a run notes its suites' fingerprints as it starts */
const pendingDir = (run) => new URL(`build/validation/pending-${run}/`, ROOT);

// A relative import or re-export, static or dynamic. One in a comment is followed too, which
// only makes a suite run more often.
const IMPORT = /(?:\bfrom\s*|\bimport\s*\(?\s*)"(\.{1,2}\/[^"]+)"/g;
const SHADER = /"([\w./-]+\.wgsl)"/g;

/** @typedef {(file: URL) => Promise<string>} Read a file's text; rejects if there is none */

/** @param {URL} file @returns {string} its path from the repository's root */
function relative(file) {
  return file.pathname.slice(ROOT.pathname.length);
}

/**
 * The approved numbers of a suite: tests/validation/flat_slab_test.js keeps them in
 * approved/flat-slab.json, named after its report page.
 * @param {URL} suite
 * @returns {URL}
 */
function approvedFile(suite) {
  const name = suite.pathname.split("/").at(-1) ?? "";
  return new URL(`approved/${name.replace(/_test\.js$/, "").replaceAll("_", "-")}.json`, suite);
}

/**
 * Every file a suite loads, as sorted paths from the repository's root.
 * @param {URL} suite
 * @param {Read} [read]
 * @returns {Promise<string[]>}
 */
export async function filesRead(suite, read = Deno.readTextFile) {
  const found = new Set([relative(approvedFile(suite))]);
  const queue = [suite];
  for (let file = queue.pop(); file; file = queue.pop()) {
    if (found.has(relative(file))) continue;
    found.add(relative(file));
    let text;
    try {
      text = await read(file);
    } catch (e) {
      // The pattern also matches import-like text in a comment or a string, which may name a
      // file that isn't there. It stays in the list, and fingerprint() notes it as missing.
      if (!(e instanceof Deno.errors.NotFound)) throw e;
      continue;
    }
    for (const [, target] of text.matchAll(IMPORT)) queue.push(new URL(target, file));
    for (const [, shader] of text.matchAll(SHADER)) found.add(relative(new URL(shader, file)));
  }
  return [...found].sort();
}

/**
 * A fingerprint of the files' contents and of Deno's version (its WebGPU runs the kernels): it
 * changes when any of them does.
 * @param {string[]} files paths from the repository's root
 * @param {Read} [read]
 * @returns {Promise<string>}
 */
export async function fingerprint(files, read = Deno.readTextFile) {
  const parts = [`deno ${Deno.version.deno}`];
  for (const file of [...files].sort()) {
    let text;
    try {
      text = await read(new URL(file, ROOT));
    } catch (e) {
      if (!(e instanceof Deno.errors.NotFound)) throw e;
      text = "(no such file)"; // a suite with no approved numbers yet
    }
    parts.push(`${file}\n${text.length}\n${text}`);
  }
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(parts.join("\n")));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * The suites a JUnit report shows as run and passed, by file name ("flat_slab_test.js").
 * @param {string} junit
 * @returns {Set<string>}
 */
export function passedSuites(junit) {
  const passed = new Set();
  for (const [tag] of junit.matchAll(/<testsuite [^>]*>/g)) {
    /** @param {string} name */
    const attribute = (name) => tag.match(new RegExp(` ${name}="([^"]*)"`))?.[1] ?? "";
    const ran = Number(attribute("tests")) > 0;
    if (ran && attribute("failures") === "0" && attribute("errors") === "0") {
      passed.add(attribute("name").split("/").at(-1) ?? "");
    }
  }
  return passed;
}

/** @param {URL} dir @param {string} suite file name @returns {URL} */
const recordOf = (dir, suite) => new URL(`${suite}.txt`, dir);

/** @param {URL} file @returns {Promise<string | null>} */
async function readOrNull(file) {
  try {
    return await Deno.readTextFile(file);
  } catch (e) {
    if (!(e instanceof Deno.errors.NotFound)) throw e;
    return null;
  }
}

/**
 * Decide what runs, and note each suite's fingerprint as it is now, before the run: a file
 * edited while the suites work must not count as tested.
 * @param {string} run
 * @param {string[]} args "--all" and suite files; no files means every suite
 */
async function plan(run, args) {
  const all = args.includes("--all");
  let suites = args.filter((a) => a !== "--all");
  const named = suites.length > 0;
  if (!named) {
    const dir = new URL("tests/validation/", ROOT);
    suites = [...Deno.readDirSync(dir)].map((e) => e.name).filter((n) => n.endsWith("_test.js"))
      .sort().map((n) => `tests/validation/${n}`);
  }
  const pending = pendingDir(run);
  await Deno.mkdir(pending, { recursive: true });
  for (const suite of suites) {
    const name = suite.split("/").at(-1) ?? "";
    const now = await fingerprint(await filesRead(new URL(suite, ROOT)));
    // A suite asked for by name always runs.
    const skip = !all && !named && now === await readOrNull(recordOf(PASSED_DIR, name));
    if (!skip) await Deno.writeTextFile(recordOf(pending, name), now);
    console.log(`${skip ? "skip" : "run"} ${suite}`);
  }
}

/**
 * After a run: a suite that passed keeps the fingerprint noted before it ran; one that failed
 * or did not run loses its record.
 * @param {string} run
 * @param {string} junitPath the run's own report: scripts/test.sh deletes the last run's first,
 *   so a run that died before writing one passes nothing
 */
async function record(run, junitPath) {
  const passed = passedSuites(await readOrNull(new URL(junitPath, ROOT)) ?? "");
  const pending = pendingDir(run);
  await Deno.mkdir(PASSED_DIR, { recursive: true });
  for (const entry of [...Deno.readDirSync(pending)]) {
    const name = entry.name.replace(/\.txt$/, "");
    if (passed.has(name)) {
      await Deno.rename(recordOf(pending, name), recordOf(PASSED_DIR, name));
    } else {
      await Deno.remove(recordOf(PASSED_DIR, name)).catch(() => {});
    }
  }
  await Deno.remove(pending, { recursive: true });
}

if (import.meta.main) {
  const [command, run, ...args] = Deno.args;
  if (command === "plan" && run) await plan(run, args);
  else if (command === "record" && args.length === 1) await record(run, args[0]);
  else {
    console.error(
      "usage: fingerprint.js plan <run> [--all] [suite file ..] | record <run> <junit report>",
    );
    Deno.exit(2);
  }
}
