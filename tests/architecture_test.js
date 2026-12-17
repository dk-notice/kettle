// Enforces the layer table in CLAUDE.md ("Architecture (fixed)"): which folder may import which,
// and no imports from outside the repository (the project has no third-party dependencies).
// A failure means a change is in the wrong place, not that this test is wrong.

/** Each layer and the layers it may import from (itself included).
 * @type {Record<string, string[]>} */
const ALLOWED = {
  "src/physics": ["src/physics"],
  "src/reference": ["src/physics", "src/reference"],
  "src/sim": ["src/physics", "src/sim"],
  "src/render": ["src/physics", "src/sim", "src/render"],
  "src/commands": ["src/physics", "src/sim", "src/render", "src/commands"],
  "web": ["src/commands", "web"],
};

const IMPORT =
  /(?:^|\n)\s*(?:import|export)\b[^;'"`]*?\bfrom\s*["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']\s*\)|(?:^|\n)\s*import\s*["']([^"']+)["']/g;

const root = new URL("../", import.meta.url).pathname;

/** @param {string} dir @returns {string[]} repository-relative paths of .js files under dir */
function jsFiles(dir) {
  /** @type {string[]} */
  const out = [];
  let entries;
  try {
    entries = [...Deno.readDirSync(root + dir)];
  } catch (e) {
    if (e instanceof Deno.errors.NotFound) return out;
    throw e;
  }
  for (const entry of entries) {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory) out.push(...jsFiles(path));
    else if (entry.name.endsWith(".js")) out.push(path);
  }
  return out;
}

/** @param {string} path repository-relative @returns {string | undefined} its layer */
function layerOf(path) {
  return Object.keys(ALLOWED).find((layer) => path === layer || path.startsWith(layer + "/"));
}

/** @param {string} from file path @param {string} spec relative import @returns {string} */
function resolve(from, spec) {
  const parts = from.split("/").slice(0, -1);
  for (const part of spec.split("/")) {
    if (part === "..") parts.pop();
    else if (part !== ".") parts.push(part);
  }
  return parts.join("/");
}

/** @returns {string[]} one line per import the table forbids */
export function violations() {
  /** @type {string[]} */
  const found = [];
  for (const file of [...jsFiles("src"), ...jsFiles("web")]) {
    const layer = layerOf(file);
    if (!layer) {
      found.push(`${file}: not in any layer of the table`);
      continue;
    }
    const text = Deno.readTextFileSync(root + file);
    for (const match of text.matchAll(IMPORT)) {
      const spec = match[1] ?? match[2] ?? match[3];
      if (!spec.startsWith(".")) {
        found.push(`${file}: imports "${spec}" from outside the repository`);
        continue;
      }
      const target = layerOf(resolve(file, spec));
      if (!target || !ALLOWED[layer].includes(target)) {
        found.push(`${file}: ${layer} may not import "${spec}" (${target ?? "no layer"})`);
      }
    }
  }
  return found;
}

Deno.test("every import follows the layer table in CLAUDE.md", () => {
  const found = violations();
  if (found.length) throw new Error("\n" + found.join("\n"));
});
