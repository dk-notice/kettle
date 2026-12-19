// The orbit camera: it circles a point, always looking at it, with the grid's z axis up.

/**
 * @typedef {object} Camera
 * @property {[number, number, number]} target the point looked at, in cells
 * @property {number} distance from the target, in cells
 * @property {number} azimuth angle round the z axis, in radians; 0 looks along -x
 * @property {number} elevation angle above the horizontal, in radians
 * @property {number} fov vertical field of view, in radians
 */

/** How close to straight up or down the camera may go: beyond it "up" has no direction. */
export const MAX_ELEVATION = 85 * Math.PI / 180;

/**
 * A camera that shows the whole grid from a little above, to one side.
 * @param {import("../sim/collide_stream.js").Dims} dims
 * @returns {Camera}
 */
export function cameraFor({ nx, ny, nz }) {
  return {
    target: [nx / 2, ny / 2, nz / 2],
    distance: 1.6 * Math.hypot(nx, ny, nz),
    azimuth: -Math.PI / 3,
    elevation: Math.PI / 9,
    fov: Math.PI / 5,
  };
}

/**
 * The camera turned round its target.
 * @param {Camera} camera @param {number} dAzimuth @param {number} dElevation radians
 * @returns {Camera}
 */
export function orbit(camera, dAzimuth, dElevation) {
  const elevation = Math.min(
    MAX_ELEVATION,
    Math.max(-MAX_ELEVATION, camera.elevation + dElevation),
  );
  return { ...camera, azimuth: camera.azimuth + dAzimuth, elevation };
}

/**
 * The camera moved towards its target (factor below 1) or away, kept between `nearest` and
 * `farthest`.
 * @param {Camera} camera @param {number} factor @param {number} nearest @param {number} farthest
 * @returns {Camera}
 */
export function zoom(camera, factor, nearest, farthest) {
  return { ...camera, distance: Math.min(farthest, Math.max(nearest, camera.distance * factor)) };
}

/**
 * The camera slid sideways and up or down, without turning, so that the scene moves across the
 * picture by (right, up), measured in picture heights, at the target's distance. The target stays
 * inside the grid, so the scene can't be lost from sight.
 * @param {Camera} camera @param {number} right @param {number} up
 * @param {import("../sim/collide_stream.js").Dims} dims
 * @returns {Camera}
 */
export function pan(camera, right, up, { nx, ny, nz }) {
  const frame = cameraFrame(camera);
  const cellsPerHeight = 2 * camera.distance * Math.tan(camera.fov / 2);
  const slide = (/** @type {number} */ k, /** @type {number} */ n) => {
    const moved = camera.target[k] - cellsPerHeight * (right * frame.right[k] + up * frame.up[k]);
    return Math.min(n, Math.max(0, moved));
  };
  return { ...camera, target: [slide(0, nx), slide(1, ny), slide(2, nz)] };
}

/**
 * Where the camera is and which way it faces: unit vectors forward, right and up.
 * @param {Camera} camera
 * @returns {{ eye: number[], forward: number[], right: number[], up: number[] }}
 */
export function cameraFrame({ target, distance, azimuth, elevation }) {
  const ce = Math.cos(elevation), se = Math.sin(elevation);
  const ca = Math.cos(azimuth), sa = Math.sin(azimuth);
  const forward = [-ce * ca, -ce * sa, -se];
  // right = forward x z, up = right x forward: both stay unit length below the poles.
  const right = [-sa, ca, 0];
  const up = [-se * ca, -se * sa, ce];
  return { eye: target.map((t, k) => t - distance * forward[k]), forward, right, up };
}

/**
 * The ray through a point of the picture, as the shader casts it.
 * @param {Camera} camera
 * @param {number} x from -1 (left) to 1 (right) @param {number} y from -1 (bottom) to 1 (top)
 * @param {number} aspect the picture's width over its height
 * @returns {{ origin: number[], direction: number[] }} direction of unit length
 */
export function rayThrough(camera, x, y, aspect) {
  const { eye, forward, right, up } = cameraFrame(camera);
  const t = Math.tan(camera.fov / 2);
  const d = forward.map((f, k) => f + x * aspect * t * right[k] + y * t * up[k]);
  const length = Math.hypot(d[0], d[1], d[2]);
  return { origin: eye, direction: d.map((v) => v / length) };
}
