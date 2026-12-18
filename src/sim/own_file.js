// Fetching one of the project's own files (a shader, the studio photograph) by URL, the same way
// in the browser and in Deno. fetch() resolves even when the server answers 404, so without the
// check a missing file would arrive as an error page and fail later as a confusing shader or
// size error.

/**
 * @param {URL} url
 * @returns {Promise<Response>}
 */
export async function fetchOwnFile(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Couldn't load ${url.pathname}: ${response.status} ${response.statusText}`);
  }
  return response;
}
