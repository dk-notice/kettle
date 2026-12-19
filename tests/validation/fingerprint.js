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
// scripts/test.sh runs this file:
//   fingerprint.js plan [--all] [suite file ..]   prints "run <file>" or "skip <file>" a suite
//   fingerprint.js record <junit report>          keeps the fingerprints of the suites that passed
// Skipping is safe because the guard's approved numbers stay on file either way
// (tests/validation/approved/), and `--all` runs everything regardless.

const ROOT = new URL("../../", import.meta.url);
const PASSED_DIR = new URL("build/validation/passed/", ROOT);
const PENDING_DIR = new URL("build/validation/pending/", ROOT);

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
    const text = await read(file);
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
 * @param {string[]} args "--all" and suite files; no files means every suite
 */
async function plan(args) {
  const all = args.includes("--all");
  let suites = args.filter((a) => a !== "--all");
  const named = suites.length > 0;
  if (!named) {
    const dir = new URL("tests/validation/", ROOT);
    suites = [...Deno.readDirSync(dir)].map((e) => e.name).filter((n) => n.endsWith("_test.js"))
      .sort().map((n) => `tests/validation/${n}`);
  }
  await Deno.remove(PENDING_DIR, { recursive: true }).catch(() => {});
  await Deno.mkdir(PENDING_DIR, { recursive: true });
  for (const suite of suites) {
    const name = suite.split("/").at(-1) ?? "";
    const now = await fingerprint(await filesRead(new URL(suite, ROOT)));
    // A suite asked for by name always runs.
    const skip = !all && !named && now === await readOrNull(recordOf(PASSED_DIR, name));
    if (!skip) await Deno.writeTextFile(recordOf(PENDING_DIR, name), now);
    console.log(`${skip ? "skip" : "run"} ${suite}`);
  }
}

/**
 * After a run: a suite that passed keeps the fingerprint noted before it ran; one that failed
 * or did not run loses its record.
 * @param {string} junitPath
 */
async function record(junitPath) {
  const passed = passedSuites(await readOrNull(new URL(junitPath, ROOT)) ?? "");
  await Deno.mkdir(PASSED_DIR, { recursive: true });
  for (const entry of [...Deno.readDirSync(PENDING_DIR)]) {
    const name = entry.name.replace(/\.txt$/, "");
    if (passed.has(name)) {
      await Deno.rename(recordOf(PENDING_DIR, name), recordOf(PASSED_DIR, name));
    } else {
      await Deno.remove(recordOf(PASSED_DIR, name)).catch(() => {});
    }
  }
  await Deno.remove(PENDING_DIR, { recursive: true });
}

if (import.meta.main) {
  const [command, ...args] = Deno.args;
  if (command === "plan") await plan(args);
  else if (command === "record" && args.length === 1) await record(args[0]);
  else {
    console.error("usage: fingerprint.js plan [--all] [suite file ..] | record <junit report>");
    Deno.exit(2);
  }
}
