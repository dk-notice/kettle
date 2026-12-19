// Skipping validation suites (tests/validation/fingerprint.js). A validation run skips a suite
// whose files are unchanged since it last passed, so a file the fingerprint misses is a change
// that goes unvalidated without anyone seeing it. The suites are slow and run apart from the fast
// tests; these check the rule itself.

import { filesRead, fingerprint, passedSuites } from "./validation/fingerprint.js";

const root = new URL("../", import.meta.url);
const suite = (/** @type {string} */ name) => new URL(`tests/validation/${name}_test.js`, root);

Deno.test("fingerprint: a suite's files are its imports followed through, the shaders they name and its approved numbers, and nothing of the other engine", async () => {
  const slab = await filesRead(suite("flat_slab"));
  for (
    const file of [
      "tests/validation/flat_slab_test.js",
      "tests/validation/report.js",
      "tests/validation/approved.js", // imported by report.js, not by the suite
      "tests/validation/approved/flat-slab.json",
      "src/sim/collide_stream.js",
      "src/sim/unrolled.js", // imported by collide_stream.js
      "src/sim/collide_stream.wgsl",
      "src/sim/cell.wgsl",
      "src/sim/wetting.wgsl",
      "src/physics/peng_robinson.js",
    ]
  ) {
    if (!slab.includes(file)) throw new Error(`the flat slab's files lack ${file}: ${slab}`);
  }
  // Kettle's phase-field kernel is in the same folder: a change to it must not rerun Kettle Lab.
  const kettle = slab.filter((f) => f.includes("phase_field"));
  if (kettle.length > 0) throw new Error(`the flat slab's files include Kettle's: ${kettle}`);
  // The equation of state runs on the CPU: a kernel change leaves it alone.
  const eos = await filesRead(suite("equation_of_state"));
  const gpu = eos.filter((f) => f.startsWith("src/sim/"));
  if (gpu.length > 0) throw new Error(`the equation of state's files include kernels: ${gpu}`);
  // Import-like text in a comment may name a file that is gone: listed, not a crash that would
  // stop every validation run.
  const gone = await filesRead(
    suite("made_up"),
    (file) =>
      file.pathname.endsWith("made_up_test.js")
        ? Promise.resolve('// was: import { fit } from "./old_fit.js";')
        : Promise.reject(new Deno.errors.NotFound()),
  );
  if (!gone.includes("tests/validation/old_fit.js")) {
    throw new Error(`a missing import is not among the files: ${gone}`);
  }
});

Deno.test("fingerprint: it changes when one of the suite's files changes, and only then", async () => {
  const files = await filesRead(suite("flat_slab"));
  /** @param {string} edited a path whose text gains a character @returns {Promise<string>} */
  const withEdit = (edited) =>
    fingerprint(files, async (file) => {
      const text = await Deno.readTextFile(file);
      return file.pathname.endsWith("/" + edited) ? text + " " : text;
    });
  const untouched = await fingerprint(files);
  if (untouched !== await fingerprint(files)) throw new Error("the same files gave two prints");
  for (const edited of ["src/sim/wetting.wgsl", "tests/validation/approved/flat-slab.json"]) {
    if (await withEdit(edited) === untouched) {
      throw new Error(`a change to ${edited} left the flat slab's fingerprint as it was`);
    }
  }
  if (await withEdit("src/sim/phase_field.wgsl") !== untouched) {
    throw new Error("a change to Kettle's kernel changed the flat slab's fingerprint");
  }
});

Deno.test("fingerprint: every shader is named in full by a module beside it, which is how a suite's shaders are found", () => {
  // A shader loaded under a name built at run time (`${kind}.wgsl`) would be missed, and the
  // suites using it skipped after a change to it.
  for (const dir of ["src/sim", "src/render"]) {
    const names = [...Deno.readDirSync(new URL(dir, root))].map((e) => e.name);
    const modules = names.filter((n) => n.endsWith(".js"))
      .map((n) => Deno.readTextFileSync(new URL(`${dir}/${n}`, root)));
    for (const shader of names.filter((n) => n.endsWith(".wgsl"))) {
      if (!modules.some((text) => text.includes(`"${shader}"`))) {
        throw new Error(`no module in ${dir} names "${shader}": the fingerprint cannot see it`);
      }
    }
  }
});

Deno.test("fingerprint: only a suite that ran and passed whole counts as passed", () => {
  const junit = `<testsuites>
    <testsuite name="./tests/validation/flat_slab_test.js" tests="2" errors="0" failures="0">
    <testsuite name="./tests/validation/hydrostatic_test.js" tests="3" errors="0" failures="1">
    <testsuite name="./tests/validation/poiseuille_test.js" tests="0" errors="0" failures="0">
  </testsuites>`;
  const passed = [...passedSuites(junit)];
  if (passed.length !== 1 || passed[0] !== "flat_slab_test.js") {
    throw new Error(`expected only flat_slab_test.js to count, got [${passed}]`);
  }
});
