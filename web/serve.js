// The local web server for the page, run from the repository's folder:
//   deno run --allow-net=127.0.0.1 --allow-read=web,src web/serve.js [port]
// (docs/howto.md, "Build and run"). Listens on 127.0.0.1 only and serves only the files under
// web/ and src/: the page and the code it loads (CLAUDE.md, "Exposure"). The read permission
// limits Deno itself to those folders, as a second fence behind the path checks below.

/** The repository's folder. */
const ROOT = new URL("../", import.meta.url);
const LOCAL_HOSTS = ["127.0.0.1", "localhost"];
const SAFE_PATH = /^[A-Za-z0-9_\-./]+$/;
const SERVED = ["web/", "src/"];
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".wgsl": "text/plain; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  // The studio photograph as plain 16-bit floats (src/render/, ASSETS.md).
  ".rgba16f": "application/octet-stream",
};

/**
 * Answer one request: a file under web/ or src/, a redirect from / or /web to the page, or 404.
 * @param {Request} request
 * @returns {Promise<Response>}
 */
export async function handle(request) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("method not allowed", { status: 405 });
  }
  const url = new URL(request.url);
  // A web page can point its own domain at 127.0.0.1 (DNS rebinding) and read our answers as its
  // own; its requests carry its own Host, so answer only to the loopback names.
  if (!LOCAL_HOSTS.includes(url.hostname)) return new Response("forbidden", { status: 403 });
  // A typed address without the page's closing slash finds it too; the search (?scene=…) stays.
  if (url.pathname === "/" || url.pathname === "/web") {
    return Response.redirect(new URL(`/web/${url.search}`, url), 302);
  }
  let path;
  try {
    path = decodeURIComponent(url.pathname).slice(1);
  } catch {
    return notFound();
  }
  if (path.endsWith("/")) path += "index.html";
  // After one decoding the path must be plain: letters, digits, "-", "_", "." and "/", with no
  // "." or ".." part. Anything else ("%", "?", "#", ":", "\") could be read differently by
  // the file system or a second URL parse, e.g. "%252e%252e" decoding to "%2e%2e", then "..".
  if (!SAFE_PATH.test(path)) return notFound();
  if (path.split("/").some((p) => p === ".." || p === "." || p === "")) return notFound();
  if (!SERVED.some((dir) => path.startsWith(dir))) return notFound();
  const type = TYPES[/** @type {keyof typeof TYPES} */ (path.slice(path.lastIndexOf(".")))];
  if (!type) return notFound();
  try {
    // Safe to resolve as a URL now: the path holds no "%", "?", "#" or ".." for it to reinterpret.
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
