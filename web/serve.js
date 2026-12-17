// The local web server for the page: `deno run --allow-net=127.0.0.1 --allow-read web/serve.js`
// (docs/howto.md, "Build and run"). Listens on 127.0.0.1 only and serves only the files under
// web/ and src/: the page and the code it loads (CLAUDE.md, "Exposure").

const ROOT = new URL("../", import.meta.url);
const SERVED = ["web/", "src/"];
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".wgsl": "text/plain; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
};

/**
 * Answer one request: a file under web/ or src/, a redirect from / to the page, or 404.
 * @param {Request} request
 * @returns {Promise<Response>}
 */
export async function handle(request) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("method not allowed", { status: 405 });
  }
  const url = new URL(request.url);
  if (url.pathname === "/") return Response.redirect(new URL("/web/", url), 302);
  let path;
  try {
    path = decodeURIComponent(url.pathname).slice(1);
  } catch {
    return notFound();
  }
  if (path.endsWith("/")) path += "index.html";
  // The URL parser already folds "/../"; refusing any ".." part, backslash or NUL left after
  // decoding keeps an encoded one ("%2e%2e") from climbing out too.
  const parts = path.split("/");
  if (parts.some((p) => p === ".." || p === ".") || /[\\\0]/.test(path)) return notFound();
  if (!SERVED.some((dir) => path.startsWith(dir))) return notFound();
  const dot = path.lastIndexOf(".");
  const type = TYPES[/** @type {keyof typeof TYPES} */ (path.slice(dot))];
  if (dot < 0 || !type) return notFound();
  try {
    const body = await Deno.readFile(new URL(path, ROOT));
    return new Response(request.method === "HEAD" ? null : body, {
      headers: { "content-type": type, "cache-control": "no-store" },
    });
  } catch {
    return notFound();
  }
}

/** @returns {Response} */
function notFound() {
  return new Response("not found", { status: 404 });
}

if (import.meta.main) {
  const port = Number(Deno.args[0] ?? 8000);
  Deno.serve({ hostname: "127.0.0.1", port }, handle);
}
