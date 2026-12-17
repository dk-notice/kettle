// The local server (web/serve.js) serves the page and the code it loads, and nothing else
// (CLAUDE.md, "Exposure").

import { handle } from "../web/serve.js";

/** @param {string} path @returns {Promise<Response>} */
const get = (path) => handle(new Request(`http://127.0.0.1:8000${path}`));

Deno.test("the server sends the page, its scripts and the shaders", async () => {
  for (
    const [path, type] of [
      ["/web/", "text/html"],
      ["/web/benchmark-page.js", "text/javascript"],
      ["/src/sim/collide_stream.wgsl", "text/plain"],
    ]
  ) {
    const response = await get(path);
    if (response.status !== 200) throw new Error(`${path}: status ${response.status}`);
    const got = response.headers.get("content-type") ?? "";
    if (!got.startsWith(type)) throw new Error(`${path}: content type ${got}, expected ${type}`);
    await response.body?.cancel();
  }
  const home = await get("/");
  if (home.status !== 302 || !home.headers.get("location")?.endsWith("/web/")) {
    throw new Error(`/ should redirect to /web/, got ${home.status}`);
  }
});

Deno.test("the server refuses every file outside web/ and src/, however the path is written", async () => {
  for (
    const path of [
      "/state.md",
      "/scripts/guard.py",
      "/.git/config",
      "/web/../state.md",
      "/web/%2e%2e/state.md",
      "/src/%2e%2e/%2e%2e/etc/passwd",
      "/web/..%2fstate.md",
      "/web%5c..%5cstate.md",
      "/web/missing.js",
      "/%E0%A4%A",
    ]
  ) {
    const response = await get(path);
    await response.body?.cancel();
    if (response.status !== 404) {
      throw new Error(`${path}: status ${response.status}, expected 404`);
    }
  }
});
