// The spherical-cap fit of research/validation.md for a droplet resting on a floor: a sphere fitted
// by least squares to the droplet's upper surface, where the density crosses a set value, leaving
// out the points nearest the wall, where the wall's own density shapes the interface; θ = 2
// atan(2H/L) with H the cap's height and L its base, both from the fitted sphere where it meets
// the wall. Used by the contact-angle and hysteresis suites.

/**
 * Solve a small linear system by Gaussian elimination with partial pivoting.
 * @param {number[][]} a square, overwritten @param {number[]} b overwritten
 * @returns {number[]}
 */
function solve(a, b) {
  const n = b.length;
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(a[r][col]) > Math.abs(a[pivot][col])) pivot = r;
    [a[col], a[pivot]] = [a[pivot], a[col]];
    [b[col], b[pivot]] = [b[pivot], b[col]];
    for (let r = col + 1; r < n; r++) {
      const k = a[r][col] / a[col][col];
      for (let c = col; c < n; c++) a[r][c] -= k * a[col][c];
      b[r] -= k * b[col];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r];
    for (let c = r + 1; c < n; c++) s -= a[r][c] * x[c];
    x[r] = s / a[r][r];
  }
  return x;
}

/**
 * The sphere through points by least squares, in the algebraic form x² + y² + z² + a x + b y +
 * c z + d = 0, which is linear in a, b, c, d.
 * @param {Array<[number, number, number]>} points
 * @returns {{ centre: [number, number, number], radius: number }}
 */
function fitSphere(points) {
  const m = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], v = [0, 0, 0, 0];
  for (const [x, y, z] of points) {
    const row = [x, y, z, 1], rhs = -(x * x + y * y + z * z);
    for (let i = 0; i < 4; i++) {
      v[i] += row[i] * rhs;
      for (let j = 0; j < 4; j++) m[i][j] += row[i] * row[j];
    }
  }
  const [a, b, c, d] = solve(m, v);
  const centre = /** @type {[number, number, number]} */ ([-a / 2, -b / 2, -c / 2]);
  return { centre, radius: Math.sqrt(centre[0] ** 2 + centre[1] ** 2 + centre[2] ** 2 - d) };
}

/**
 * @typedef {object} Look what one look at a droplet measures
 * @property {number} angle the contact angle of the fitted cap, degrees
 * @property {number} height H, the cap's height above the wall
 * @property {number} base L, the cap's base width on the wall
 * @property {number} radius the fitted sphere's radius
 * @property {number} residual root-mean-square distance of the surface points from the fitted
 *   sphere, in cells: near 0 for a spherical cap, larger for a droplet that isn't one
 * @property {number} points surface points in the fit
 * @property {number} maxSpeed largest |u| anywhere
 * @property {number} mass total mass of the fluid
 */

/**
 * Measure a droplet on a floor from the flow field, vec4f(u, rho) a cell.
 * @param {Float32Array} flow
 * @param {{ nx: number, ny: number, nz: number }} box
 * @param {{ mid: number, floor: number, fitGap: number }} where the density taken as the surface,
 *   how many layers of floor, and how far above the wall a surface point must lie to be fitted
 * @returns {Look | null} null if the run blew up or the droplet is gone
 */
export function measureCap(flow, box, { mid: MID, floor: FLOOR, fitGap: FIT_GAP }) {
  const { nx: NX, ny: NY, nz: NZ } = box;
  // The wall lies halfway between the last solid layer and the first fluid one.
  const WALL = FLOOR - 0.5;
  const rhoAt = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z) =>
    flow[4 * (x + NX * (y + NY * z)) + 3];
  let mass = 0, maxSpeed = 0;
  for (let n = 0; n < NX * NY * NZ; n++) {
    mass += flow[4 * n + 3];
    maxSpeed = Math.max(maxSpeed, Math.hypot(flow[4 * n], flow[4 * n + 1], flow[4 * n + 2]));
  }
  if (!Number.isFinite(mass)) return null;
  // The upper surface: in each column, the highest crossing of MID, coming down from the vapor.
  /** @type {Array<[number, number, number]>} */
  const points = [];
  for (let y = 0; y < NY; y++) {
    for (let x = 0; x < NX; x++) {
      for (let z = NZ - 2; z >= FLOOR; z--) {
        const below = rhoAt(x, y, z), above = rhoAt(x, y, z + 1);
        if (below >= MID && above < MID) {
          const surface = z + (below - MID) / (below - above);
          if (surface >= WALL + FIT_GAP) points.push([x, y, surface]);
          break;
        }
      }
    }
  }
  if (points.length < 10) return null;
  const { centre, radius } = fitSphere(points);
  let squares = 0;
  for (const [x, y, z] of points) {
    squares += (Math.hypot(x - centre[0], y - centre[1], z - centre[2]) - radius) ** 2;
  }
  // The centre's height above the wall: below it for a flat cap, above it for a tall one.
  const lift = centre[2] - WALL;
  const height = radius + lift, base = 2 * Math.sqrt(Math.max(0, radius ** 2 - lift ** 2));
  return {
    angle: 2 * Math.atan(2 * height / base) * 180 / Math.PI,
    height,
    base,
    radius,
    residual: Math.sqrt(squares / points.length),
    points: points.length,
    maxSpeed,
    mass,
  };
}
