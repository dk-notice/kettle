// The orbit camera: it circles a point, always looking at it, with the grid's z axis up.

/**
 * @typedef {object} Camera
 * @property {[number, number, number]} target the point looked at, in cells
 * @property {number} distance from the target, in cells
 * @property {number} azimuth angle round the z axis, in radians; 0 looks along -x
 * @property {number} elevation angle above the horizontal, in radians
 * @property {number} fov vertical field of view, in radians, in a picture wide enough for the grid
 * @property {number} across how wide a picture must be, as a share of its height, to show the
 *   grid's sides at that field of view; a narrower one sees a taller field (`halfHeight`)
 */

/** How close to straight up or down the camera may go: beyond it "up" has no direction. */
export const MAX_ELEVATION = 85 * Math.PI / 180;

/** Room left beside the grid in a narrow picture: a little over what turning it needs, since a box
 * seen corner on is wider than in the starting view. Tilted far up or down, a tall box can still pass
 * the sides (the kettle by 13%); room for that would shrink every scene in its starting view. */
const SIDE_MARGIN = 1.08;

/**
 * A camera that shows the whole grid from a little above, to one side.
 * @param {import("../sim/collide_stream.js").Dims} dims
 * @returns {Camera}
 */
export function cameraFor({ nx, ny, nz }) {
  /** @type {Camera} */
  const camera = {
    target: [nx / 2, ny / 2, nz / 2],
    distance: 1.6 * Math.hypot(nx, ny, nz),
    azimuth: -Math.PI / 3,
    elevation: Math.PI / 9,
    fov: Math.PI / 5,
    across: 0,
  };
  const { eye, forward, right } = cameraFrame(camera);
  for (const x of [0, nx]) {
    for (const y of [0, ny]) {
      for (const z of [0, nz]) {
        const to = [x - eye[0], y - eye[1], z - eye[2]];
        const along = (/** @type {number[]} */ axis) =>
          to.reduce((sum, t, k) => sum + t * axis[k], 0);
        const aside = Math.abs(along(right)) / along(forward) / Math.tan(camera.fov / 2);
        camera.across = Math.max(camera.across, SIDE_MARGIN * aside);
      }
    }
  }
  return camera;
}

/**
 * Half the height the picture sees, a cell in front of the camera. A picture too narrow for the
 * grid's sides sees a taller field, so that its width takes in what `across` asks for.
 * @param {Camera} camera
 * @param {number} aspect the width over the height of the part of the picture the scene has to
 *   itself
 */
export function halfHeight({ fov, across }, aspect) {
  return Math.tan(fov / 2) * Math.max(1, across / aspect);
}

/**
 * Half the height of the whole picture, a cell in front of the camera, when the page's panel hides
 * a share of its width at the right or of its height at the foot: the scene is fitted to the
 * part left clear, as `halfHeight` fits it to a whole picture of that part's shape.
 * @param {Camera} camera
 * @param {number} aspect the whole picture's width over its height
 * @param {number} [covered] the share of the width hidden at the right
 * @param {number} [below] the share of the height hidden at the foot
 */
export function pictureHalfHeight(camera, aspect, covered = 0, below = 0) {
  return halfHeight(camera, aspect * (1 - covered) / (1 - below)) / (1 - below);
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
 * picture by (right, up), measured in picture heights, at the target's distance. It stops where
 * the middle of the picture, or of the part the page's panel leaves clear, reaches the edge of the
 * grid's outline, so the scene can't be lost
 * from sight. The limit is along the picture's own directions: limiting x, y and z one by one
 * would push the target nearer or farther once one of them stopped.
 * @param {Camera} camera @param {number} right @param {number} up
 * @param {import("../sim/collide_stream.js").Dims} dims
 * @param {number} [aspect] the whole picture's width over its height; leave out for a picture
 *   wide enough for the grid
 * @param {number} [covered] as for `pictureHalfHeight` @param {number} [below] likewise
 * @returns {Camera}
 */
export function pan(camera, right, up, { nx, ny, nz }, aspect = Infinity, covered = 0, below = 0) {
  const frame = cameraFrame(camera);
  const cellsPerHeight = 2 * camera.distance * pictureHalfHeight(camera, aspect, covered, below);
  const half = [nx / 2, ny / 2, nz / 2];
  // How far to slide the target along one of the picture's directions.
  const slide = (/** @type {number[]} */ axis, /** @type {number} */ heights) => {
    const from = axis.reduce((sum, a, k) => sum + a * (camera.target[k] - half[k]), 0);
    const reach = axis.reduce((sum, a, k) => sum + Math.abs(a) * half[k], 0);
    return Math.min(reach, Math.max(-reach, from - heights * cellsPerHeight)) - from;
  };
  const dRight = slide(frame.right, right), dUp = slide(frame.up, up);
  const moved = (/** @type {number} */ k) =>
    camera.target[k] + dRight * frame.right[k] + dUp * frame.up[k];
  return { ...camera, target: [moved(0), moved(1), moved(2)] };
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
 * @param {number} [covered] the share of the picture's width hidden at its right, by the page's
 *   panel @param {number} [below] the share of its height hidden at its foot; the scene is centred
 *   in the rest
 * @returns {{ origin: number[], direction: number[] }} direction of unit length
 */
export function rayThrough(camera, x, y, aspect, covered = 0, below = 0) {
  const { eye, forward, right, up } = cameraFrame(camera);
  const t = pictureHalfHeight(camera, aspect, covered, below);
  // The clear part's middle is at x = -covered, y = below.
  const d = forward.map((f, k) =>
    f + (x + covered) * aspect * t * right[k] + (y - below) * t * up[k]
  );
  const length = Math.hypot(d[0], d[1], d[2]);
  return { origin: eye, direction: d.map((v) => v / length) };
}
