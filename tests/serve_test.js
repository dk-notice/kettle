// The local server (web/serve.js) serves the page and the code it loads, and nothing else
// (CLAUDE.md, "Exposure").

import { handle } from "../web/serve.js";

/** @param {string} path @returns {Promise<Response>} */
const get = (path) => handle(new Request(`http://127.0.0.1:8000${path}`));

Deno.test("the server sends the page, its scripts, the shaders and the studio photograph", async () => {
  for (
    const [path, type] of [
      ["/web/", "text/html"],
      ["/web/benchmark.html", "text/html"],
      ["/web/benchmark-page.js", "text/javascript"],
      ["/web/app-page.js", "text/javascript"],
      ["/src/render/surface.wgsl", "text/plain"],
      ["/src/sim/collide_stream.wgsl", "text/plain"],
      ["/src/render/qwantani_dusk_2_puresky.rgba16f", "application/octet-stream"],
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
  const bare = await get("/web?scene=boiling");
  if (bare.status !== 302 || !bare.headers.get("location")?.endsWith("/web/?scene=boiling")) {
    throw new Error(`/web should redirect to /web/, keeping its search, got ${bare.status}`);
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
      // Encoded twice: decoding once leaves "%2e%2e", which a second URL parse would fold into
      // "..". "%3F" and "%23" would become "?" and "#", hiding the real extension.
      "/web/%252e%252e/deno.json%3F.js",
      "/web/%252e./state.md%23.html",
      "/src/%252e%252e/%252e%252e/%252e%252e/%252e%252e/etc/hosts%3F.css",
      "/web/index.html%3F.js",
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

Deno.test("the server answers only requests addressed to this machine by name or loopback address", async () => {
  // A web page that points its own domain at 127.0.0.1 (DNS rebinding) sends its own Host header.
  const foreign = await handle(new Request("http://attacker.example:8000/web/"));
  await foreign.body?.cancel();
  if (foreign.status !== 403) {
    throw new Error(`foreign Host: status ${foreign.status}, expected 403`);
  }
  const local = await handle(new Request("http://localhost:8000/web/"));
  await local.body?.cancel();
  if (local.status !== 200) throw new Error(`localhost: status ${local.status}, expected 200`);
});
