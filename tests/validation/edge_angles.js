// The angles at the two edges of a droplet on a floor, in the plane through its middle along x:
// what a camera looking along y would read at the droplet's front and back. A pushed droplet leans
// and is no spherical cap, so the cap fit (cap_fit.js) can't give them.
//
// Two readings at each edge:
// - **The shape's angle.** In each layer the edge is where the density crosses a set value going
//   out from the droplet's middle. A parabola through the edge's place against its height, over
//   layers clear of the wall (where the wall's own density shapes the interface, as in the cap
//   fit), gives the edge's slope where it meets the wall, and the angle through the liquid.
// - **The wall's angle.** What the wall pass measures there (src/sim/wetting.wgsl): the density's
//   change from the first fluid layer to the second, over its gradient along the wall on the
//   first. And the same with the gradient taken as the mean of both layers', so that both are
//   centred between them ("lined up"): a way to see what the half-cell offset between the two
//   costs (docs/plan.md, step 5f).
//
// Used by the hysteresis and clinging-droplet suites.

/**
 * Least-squares parabola d = a + b h + c h² through points; returns [a, b, c].
 * @param {Array<[number, number]>} points [h, d]
 * @returns {[number, number, number]}
 */
function fitParabola(points) {
  // Normal equations, solved by Cramer's rule: three unknowns.
  let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0, t0 = 0, t1 = 0, t2 = 0;
  for (const [h, d] of points) {
    const h2 = h * h;
    s0 += 1, s1 += h, s2 += h2, s3 += h2 * h, s4 += h2 * h2;
    t0 += d, t1 += d * h, t2 += d * h2;
  }
  const det3 = (
    /** @type {number} */ a,
    /** @type {number} */ b,
    /** @type {number} */ c,
    /** @type {number} */ d,
    /** @type {number} */ e,
    /** @type {number} */ f,
    /** @type {number} */ g,
    /** @type {number} */ h,
    /** @type {number} */ i,
  ) => a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  const det = det3(s0, s1, s2, s1, s2, s3, s2, s3, s4);
  return [
    det3(t0, s1, s2, t1, s2, s3, t2, s3, s4) / det,
    det3(s0, t0, s2, s1, t1, s3, s2, t2, s4) / det,
    det3(s0, s1, t0, s1, s2, t1, s2, s3, t2) / det,
  ];
}

/**
 * @typedef {object} Edge one edge of the droplet
 * @property {number} shape the angle of the droplet's shape where it meets the wall, degrees
 * @property {number} wall the angle the wall pass measures at the contact line, degrees
 * @property {number} linedUp the same with the gradient along the wall centred where the change
 *   out from it is, degrees
 */

/**
 * The angles at a droplet's two edges along x, from the flow field, vec4f(u, rho) a cell.
 * @param {Float32Array} flow
 * @param {{ nx: number, ny: number, nz: number }} box wraps round along x
 * @param {{ mid: number, floor: number, fitFrom: number, fitTo: number, centre: number,
 *   y: number }} where the density taken as the surface; how many layers of floor; the heights
 *   above the wall, in cells, between which the edge is fitted; the droplet's middle along x; and
 *   the row along y to read
 * @returns {{ plus: Edge, minus: Edge } | null} the edges towards +x and −x; null if the droplet
 *   isn't there
 */
export function edgeAngles(flow, box, { mid, floor, fitFrom, fitTo, centre, y }) {
  const { nx, ny } = box;
  const wall = floor - 0.5;
  const wrap = (/** @type {number} */ x) => ((x % nx) + nx) % nx;
  const rhoAt = (/** @type {number} */ x, /** @type {number} */ yy, /** @type {number} */ z) =>
    flow[4 * (wrap(x) + nx * (yy + ny * z)) + 3];
  const middle = Math.round(centre);
  /**
   * How far out from the middle, towards `side`, the density crosses `mid` in layer z.
   * @param {number} z @param {number} side +1 or −1 @returns {number | null}
   */
  const edgeAt = (z, side) => {
    if (!(rhoAt(middle, y, z) >= mid)) return null;
    for (let k = 0; k < nx / 2; k++) {
      const here = rhoAt(middle + side * k, y, z), next = rhoAt(middle + side * (k + 1), y, z);
      if (here >= mid && next < mid) return k + (here - mid) / (here - next);
    }
    return null;
  };
  /** @param {number} cot @returns {number} degrees, 0 to 180 */
  const angleOf = (cot) => Math.atan2(1, cot) * 180 / Math.PI;
  /** @param {number} side @returns {Edge | null} */
  const edge = (side) => {
    /** @type {Array<[number, number]>} */
    const points = [];
    for (let z = Math.ceil(wall + fitFrom); z <= wall + fitTo; z++) {
      const d = edgeAt(z, side);
      if (d === null) return null;
      points.push([z - wall, d]);
    }
    // The edge leaning outwards with height is an overhang: an angle above 90°.
    const slope = fitParabola(points)[1];
    const out = edgeAt(floor, side);
    if (out === null) return null;
    // The cell of the first layer nearest the contact line, and what the wall pass reads there.
    const x = middle + side * Math.round(out);
    /** @param {number} z @returns {[number, number]} the gradient along the wall in layer z */
    const along = (z) => [
      0.5 * (rhoAt(x + 1, y, z) - rhoAt(x - 1, y, z)),
      0.5 * (rhoAt(x, y + 1, z) - rhoAt(x, y - 1, z)),
    ];
    const change = rhoAt(x, y, floor + 1) - rhoAt(x, y, floor);
    const first = along(floor), second = along(floor + 1);
    return {
      shape: 90 + Math.atan(slope) * 180 / Math.PI,
      wall: angleOf(-change / Math.hypot(first[0], first[1])),
      linedUp: angleOf(
        -change / Math.hypot(0.5 * (first[0] + second[0]), 0.5 * (first[1] + second[1])),
      ),
    };
  };
  const plus = edge(1), minus = edge(-1);
  return plus && minus ? { plus, minus } : null;
}
