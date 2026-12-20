// Slow CPU copy of one D3Q19 collide-and-stream step on a periodic grid, BGK or cascaded, with or
// without the pseudopotential force, gravity, an external force field and walls, to check the GPU
// kernels in src/sim/collide_stream.js against.
//
// Walls are taken straight from the solid map, cell by cell, not from the GPU's packed wall masks
// (src/sim/walls.js), so a mistake in those shows as a mismatch.
//
// The state is the populations a cell sees after streaming and before collision ("post-stream"),
// laid out direction by direction: f[i * cells + n], with n = x + nx * (y + ny * z). This is the
// form both GPU schemes read back to, whatever their own memory layout.
//
// Arithmetic is in float64 and rounded to float32 when stored; the GPU computes in float32
// throughout, so the match is to a relative tolerance, not bit for bit (docs/plan.md, Part 1).
//
// The cascaded collision here takes the direct route, on purpose a different one from the GPU's:
// central moments straight from their definition, then the populations rebuilt by solving the
// 19 × 19 system those moments make. The GPU goes through raw moments and the binomial shift
// (src/sim/unrolled.js). Both follow src/physics/cascaded.js, so agreement checks the algebra of
// each.

import {
  centralEquilibrium,
  collideCentral,
  MOMENTS,
  ratesFor,
  shearRateAt,
} from "../physics/cascaded.js";
import { C, equilibrium, OPPOSITE, Q } from "../physics/d3q19.js";
import {
  consistencyEta,
  G,
  guoSource,
  interactionWeight,
  psi as psiOf,
} from "../physics/pseudopotential.js";
import { wettingSlope } from "../physics/wetting.js";

/** @typedef {{ nx: number, ny: number, nz: number }} Dims */

/**
 * What a step computes, as the GPU kernel's options (src/sim/collide_stream.js) set it.
 * @typedef {object} StepOptions
 * @property {number} omega shear relaxation rate, 1/tau
 * @property {import("../physics/pseudopotential.js").Phase} [phase] the fluid, temperature and
 *   sigma of the pseudopotential force; absent for no force
 * @property {"bgk" | "cascaded"} [collision] "cascaded" unless given
 * @property {Partial<Omit<import("../physics/cascaded.js").Rates, "shear">>} [rates] the cascaded
 *   collision's other rates, 1 unless given
 * @property {ArrayLike<number>} [external] external force per cell, [fx, fy, fz, unused], already
 *   scaled
 * @property {number | ReadonlyArray<number>} [gravity] a number g along -z, or the acceleration
 *   [gx, gy, gz]; applied as (rho - rhoMean) g
 * @property {number} [rhoMean] the density gravity's buoyancy is measured from; 1 unless given
 * @property {ArrayLike<number>} [solid] 1 where a cell is solid; absent for no walls
 * @property {WallAngle} [contactAngle] degrees, for every wall or one a cell, fixed or a
 *   hysteresis window; 90 unless given
 * @property {Float64Array} [held] each solid cell's density from the step before, which a
 *   hysteresis window holds, negative where it has none (fill with -1 to start); collideAndStream
 *   updates it, as the GPU keeps it in solid cells from step to step
 * @property {{ closest: number }} [windowEdge] lowered to the closest any judged face's measured
 *   cot θ comes to an end of its hysteresis window, as a share of that cot θ (of 1 if smaller).
 *   A test reads it: within float32's rounding of an end, the GPU can judge the face the other way
 *   and its run part from this one's, rightly
 * @property {import("../physics/cascaded.js").VaporViscosity} [vaporViscosity] a viscosity for
 *   the vapor apart from the liquid's; absent for one viscosity everywhere
 * @property {{ cells: ArrayLike<number>, rho: number }} [openEdge] cells held at the density
 *   `rho`, their velocity staying their own; absent for none
 * @property {ArrayLike<number>} [temperature] the temperature of each cell, which the equation of
 *   state then takes in place of phase.temperature (the GPU's `temperatureField`)
 */

/** As JUDGED_GRADIENT in src/sim/wetting.wgsl: the smallest gradient along a wall that is judged. */
const JUDGED_GRADIENT = 1e-3;

/**
 * A contact angle in degrees, as createCollideStream's in src/sim/collide_stream.js: fixed, or a
 * hysteresis window; one for every wall or one a cell.
 * @typedef {number | ArrayLike<number> | { receding: number | ArrayLike<number>,
 *   advancing: number | ArrayLike<number> }} WallAngle
 */

/**
 * The cell one step from cell n along (dx, dy, dz), wrapping round the grid's edges.
 * @param {Dims} dims @param {number} n @param {number} dx @param {number} dy @param {number} dz
 * @returns {number}
 */
function shifted({ nx, ny, nz }, n, dx, dy, dz) {
  const x = n % nx, y = Math.floor(n / nx) % ny, z = Math.floor(n / (nx * ny));
  // Wrapped for any offset: the wall rule reaches |cot θ| cells, which can exceed a small grid.
  const wrap = (/** @type {number} */ v, /** @type {number} */ n) => ((v % n) + n) % n;
  return wrap(x + dx, nx) + nx * (wrap(y + dy, ny) + ny * wrap(z + dz, nz));
}

/**
 * Density and the total force on every cell, from post-stream populations: the pseudopotential
 * force F = -G psi(x) sum_i w_i psi(x + c_i) c_i (Shan & Chen 1993; Li et al. 2016 review, Eq. 75)
 * plus the external force; and the consistency term eta of the pseudopotential force (Fei et al.
 * 2020, Eq. 15), which the cascaded collision adds.
 * @param {ArrayLike<number>} f @param {Dims} dims @param {StepOptions} options
 * @returns {{ rho: Float64Array, force: Float64Array, eta: Float64Array, psi: Float64Array }}
 *   force as [fx, fy, fz] per cell; psi zero without the force
 */
function densityAndForce(f, dims, options) {
  const { phase, external, omega, rates, gravity, rhoMean = 1, solid } = options;
  const cells = dims.nx * dims.ny * dims.nz;
  const rho = new Float64Array(cells);
  for (let i = 0; i < Q; i++) {
    for (let n = 0; n < cells; n++) rho[n] += f[i * cells + n];
  }
  const force = new Float64Array(3 * cells);
  const eta = new Float64Array(cells);
  let psi = new Float64Array(cells);
  if (phase) {
    const field = options.temperature;
    /** @param {number} temperature @returns {import("../physics/pseudopotential.js").Phase} */
    const at = (temperature) => (field ? { ...phase, temperature } : phase);
    psi = rho.map((r, n) => (solid?.[n] ? 0 : psiOf(r, at(field?.[n] ?? 0))));
    if (solid) {
      const angle = options.contactAngle ?? 90;
      wallPsi(
        psi,
        rho,
        dims,
        solid,
        angle,
        (n) => field?.[n] ?? 0,
        at,
        options.held,
        options.windowEdge,
      );
    }
    const bulk = ratesFor(omega, rates).bulk;
    for (let n = 0; n < cells; n++) {
      for (let i = 1; i < Q; i++) {
        const [cx, cy, cz] = C[i];
        const p = interactionWeight(i) * psi[shifted(dims, n, cx, cy, cz)];
        force[3 * n] += p * cx;
        force[3 * n + 1] += p * cy;
        force[3 * n + 2] += p * cz;
      }
      for (let k = 0; k < 3; k++) force[3 * n + k] *= -G * psi[n];
      eta[n] = consistencyEta(
        phase.sigma ?? 0,
        force[3 * n],
        force[3 * n + 1],
        force[3 * n + 2],
        psi[n],
        bulk,
      );
    }
  }
  if (external) {
    for (let n = 0; n < cells; n++) {
      for (let k = 0; k < 3; k++) force[3 * n + k] += external[4 * n + k];
    }
  }
  if (gravity !== undefined) {
    // Buoyancy, Fei et al. 2020, Eq. 21.
    const g = typeof gravity === "number" ? [0, 0, -gravity] : gravity;
    for (let n = 0; n < cells; n++) {
      for (let k = 0; k < 3; k++) force[3 * n + k] += (rho[n] - rhoMean) * g[k];
    }
  }
  return { rho, force, eta, psi };
}

/**
 * Give each solid cell its psi by the geometric wetting condition with characteristic lines
 * (src/physics/wetting.js; Li, Yu & Luo 2019, Eq. 11), as wall_psi in src/sim/wetting.wgsl, worked
 * out separately here: for each fluid face neighbour, the density in its layer |cot θ| cells
 * either way along the density's gradient along the wall (central differences, one-sided next to
 * a solid cell), interpolated bilinearly with solid cells counting as the neighbour's density; the
 * larger below 90°, the smaller above; psi of that at the neighbour's temperature, averaged over
 * the fluid faces. Failing those, the mean psi of the fluid edge neighbours, or 0. With a
 * hysteresis window, cot θ at each face is the angle measured there, -(density one cell further
 * out - the neighbour's) / |gradient along the wall|, clamped into the window, and the cell's psi
 * is psi of its faces' mean density at their mean temperature. Where every face with a gradient
 * is inside the window, the cell keeps its density from the step before, if it has one (Zhang et
 * al. 2024, Sec. II C).
 * @param {Float64Array} psi fluid cells' psi; solid cells' are filled in
 * @param {Float64Array} rho every cell's density
 * @param {Dims} dims @param {ArrayLike<number>} solid
 * @param {WallAngle} angle
 * @param {(n: number) => number} temperature of a cell (unused where `at` ignores it)
 * @param {(temperature: number) => import("../physics/pseudopotential.js").Phase} at the
 *   equation of state at a temperature
 * @param {Float64Array} [held] each solid cell's density from the step before, negative for
 *   none; updated with the density each cell shows now
 * @param {{ closest: number }} [windowEdge] lowered to the closest call to a window's end
 *   (StepOptions)
 */
function wallPsi(psi, rho, dims, solid, angle, temperature, at, held, windowEdge) {
  const cells = dims.nx * dims.ny * dims.nz;
  /** @param {number} n @param {number[]} d @returns {number} */
  const off = (n, d) => shifted(dims, n, d[0], d[1], d[2]);
  const window = typeof angle === "object" && "receding" in angle
    ? angle
    : { receding: angle, advancing: angle };
  /**
   * cot θ rounded to float32, as the GPU holds it (wallSlopes in src/sim/collide_stream.js), so
   * the window's ends and the tests against them agree with the GPU's.
   * @param {number | ArrayLike<number>} a @param {number} n @returns {number}
   */
  const slope = (a, n) => Math.fround(wettingSlope(typeof a === "number" ? a : a[n]));
  // psi is read from fluid cells only, so filling in solid cells in turn changes nothing.
  for (let n = 0; n < cells; n++) {
    if (!solid[n]) continue;
    const cotR = slope(window.receding, n), cotA = slope(window.advancing, n);
    if (!(cotR >= cotA)) throw new Error("the receding angle must not exceed the advancing angle");
    let face = 0, faces = 0, inside = 0, outside = 0, rhoSum = 0, tSum = 0;
    for (let k = 0; k < 3; k++) {
      for (const side of [-1, 1]) {
        const normal = [0, 0, 0];
        normal[k] = side;
        const f = off(n, normal);
        if (solid[f]) continue;
        const rhoF = rho[f];
        /** @param {number} m @returns {number} */
        const fluidRho = (m) => (solid[m] ? rhoF : rho[m]);
        // The wall's two axes, as unit offsets.
        const axes = [0, 1, 2].filter((a) => a !== k).map((a) => {
          const e = [0, 0, 0];
          e[a] = 1;
          return e;
        });
        const gradient = axes.map((e) => {
          const plus = off(f, e), minus = off(f, e.map((v) => -v));
          const both = !solid[plus] && !solid[minus];
          return (fluidRho(plus) - fluidRho(minus)) * (both ? 0.5 : 1);
        });
        const size = Math.hypot(gradient[0], gradient[1]);
        let rhoWall = rhoF;
        let cot = cotR;
        if (cotR !== cotA && size > 0) {
          const out = fluidRho(off(n, normal.map((v) => 2 * v))) - rhoF;
          // In float32, as the GPU works it out, so the test for inside the window agrees.
          const measured = Math.fround(-Math.fround(out) / Math.fround(size));
          cot = Math.min(cotR, Math.max(cotA, measured));
          // Only an interface is judged: below this the angle is a ratio of rounding errors.
          if (Math.fround(size) > JUDGED_GRADIENT) {
            if (cot === measured) inside++;
            else outside++;
            if (windowEdge) {
              const gap = Math.min(Math.abs(measured - cotR), Math.abs(measured - cotA));
              windowEdge.closest = Math.min(
                windowEdge.closest,
                gap / Math.max(1, Math.abs(measured)),
              );
            }
          }
        }
        if (cot !== 0 && size > 0) {
          /** @param {number} sign @returns {number} the layer's density, sign · |cot θ| along */
          const sample = (sign) => {
            const u = sign * Math.abs(cot) * gradient[0] / size;
            const v = sign * Math.abs(cot) * gradient[1] / size;
            const i = Math.floor(u), j = Math.floor(v), tu = u - i, tv = v - j;
            /** @param {number} p @param {number} q */
            const corner = (p, q) =>
              fluidRho(off(f, [0, 1, 2].map((a) => (i + p) * axes[0][a] + (j + q) * axes[1][a])));
            return (1 - tv) * ((1 - tu) * corner(0, 0) + tu * corner(1, 0)) +
              tv * ((1 - tu) * corner(0, 1) + tu * corner(1, 1));
          };
          const up = sample(1), down = sample(-1);
          rhoWall = cot > 0 ? Math.max(up, down) : Math.min(up, down);
        }
        if (cotR === cotA) face += psiOf(rhoWall, at(temperature(f)));
        rhoSum += rhoWall;
        tSum += temperature(f);
        faces++;
      }
    }
    if (faces) {
      let shown = rhoSum / faces;
      if (cotR === cotA) {
        psi[n] = face / faces;
      } else {
        const kept = held?.[n] ?? -1;
        if (inside > 0 && outside === 0 && kept >= 0) shown = kept;
        psi[n] = psiOf(shown, at(tSum / faces));
      }
      // Rounded as the GPU stores it.
      if (held) held[n] = Math.fround(shown);
      continue;
    }
    let edge = 0, edges = 0;
    for (let i = 1; i < Q; i++) {
      if (C[i].filter((v) => v !== 0).length !== 2) continue;
      const m = off(n, [...C[i]]);
      if (solid[m]) continue;
      edge += psi[m];
      edges++;
    }
    psi[n] = edges ? edge / edges : 0;
  }
}

/**
 * The populations with each cell of the open edge scaled to the edge's density: fluid leaves or
 * comes in there, and the velocity stays.
 * @param {ArrayLike<number>} f @param {number} cells @param {StepOptions["openEdge"]} openEdge
 * @returns {ArrayLike<number>}
 */
function atOpenEdge(f, cells, openEdge) {
  if (!openEdge) return f;
  const held = Float64Array.from(f);
  for (let n = 0; n < cells; n++) {
    if (!openEdge.cells[n]) continue;
    let rho = 0;
    for (let i = 0; i < Q; i++) rho += f[i * cells + n];
    for (let i = 0; i < Q; i++) held[i * cells + n] *= openEdge.rho / rho;
  }
  return held;
}

/**
 * Velocity and density of every cell, as the GPU's flow buffer holds them: [ux, uy, uz, rho],
 * with u = (j + F/2) / rho (Guo et al. 2002; Li et al. 2016 review, Eq. 26; Fei 2018, Eq. 9);
 * zero in solid cells.
 * @param {ArrayLike<number>} f post-stream populations
 * @param {Dims} dims
 * @param {StepOptions | { external?: ArrayLike<number> }} [options] the forces; none if absent
 * @returns {Float32Array}
 */
export function flowOf(f, dims, options = {}) {
  const cells = dims.nx * dims.ny * dims.nz;
  f = atOpenEdge(f, cells, /** @type {StepOptions} */ (options).openEdge);
  // Reading a flow must not move the walls' held densities on: only a step does.
  const step = /** @type {StepOptions} */ (options);
  const { rho, force } = densityAndForce(f, dims, { ...step, held: step.held?.slice() });
  const flow = new Float32Array(4 * cells);
  const solid = /** @type {StepOptions} */ (options).solid;
  for (let n = 0; n < cells; n++) {
    if (solid?.[n]) continue;
    for (let k = 0; k < 3; k++) {
      let j = 0;
      for (let i = 0; i < Q; i++) j += f[i * cells + n] * C[i][k];
      flow[4 * n + k] = (j + force[3 * n + k] / 2) / rho[n];
    }
    flow[4 * n + 3] = rho[n];
  }
  return flow;
}

/**
 * Solve a x = b for a small dense system, by Gaussian elimination with partial pivoting.
 * @param {number[][]} a square, overwritten @param {number[]} b overwritten
 * @returns {number[]} x
 */
function solve(a, b) {
  const n = b.length;
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(a[r][col]) > Math.abs(a[pivot][col])) pivot = r;
    }
    [a[col], a[pivot]] = [a[pivot], a[col]];
    [b[col], b[pivot]] = [b[pivot], b[col]];
    for (let r = col + 1; r < n; r++) {
      const factor = a[r][col] / a[col][col];
      if (factor === 0) continue;
      for (let c = col; c < n; c++) a[r][c] -= factor * a[col][c];
      b[r] -= factor * b[col];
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
 * The matrix taking a cell's populations to its central moments at velocity u:
 * K[j][i] = (cx - ux)^m (cy - uy)^n (cz - uz)^p (Fei 2018, Eq. 2).
 * @param {number} ux @param {number} uy @param {number} uz
 * @returns {number[][]}
 */
function centralMatrix(ux, uy, uz) {
  return MOMENTS.map(([m, n, p]) =>
    C.map(([x, y, z]) => (x - ux) ** m * (y - uy) ** n * (z - uz) ** p)
  );
}

/**
 * One cell's cascaded collision: central moments, Fei 2018's collision, populations rebuilt.
 * @param {number[]} fCell the cell's post-stream populations
 * @param {number} rho @param {number} ux @param {number} uy @param {number} uz
 * @param {[number, number, number]} force
 * @param {import("../physics/cascaded.js").Rates} rates
 * @param {number} eta the pseudopotential force's consistency term
 * @returns {number[]} post-collision populations
 */
function collideCascaded(fCell, rho, ux, uy, uz, force, rates, eta) {
  const k = centralMatrix(ux, uy, uz).map((row) => row.reduce((s, v, i) => s + v * fCell[i], 0));
  const post = collideCentral(k, rho, force, rates, eta);
  return solve(centralMatrix(ux, uy, uz), post);
}

/**
 * Populations whose central moments are the equilibrium ones (Fei 2018, Eq. A5) at density rho
 * and velocity u: the cascaded model's own equilibrium, for starting a run at rest or in motion.
 * @param {number} rho @param {number} ux @param {number} uy @param {number} uz
 * @returns {number[]}
 */
export function cascadedEquilibrium(rho, ux, uy, uz) {
  return solve(centralMatrix(ux, uy, uz), centralEquilibrium(rho));
}

/**
 * One time step: collide every cell (BGK with Guo's forcing term, Li et al. 2016 review, Eq. 25;
 * or cascaded with Fei 2018's consistent forcing and, for the pseudopotential force, Fei et al.
 * 2020's consistency term; BGK has no such term), then stream each population to the neighbour
 * in its direction, wrapping round the grid's edges. A population streamed into a solid cell comes
 * back to its sender reversed (halfway bounce-back); solid cells hold zeros.
 * @param {Float32Array} populations post-stream, before the step
 * @param {Dims} dims grid size
 * @param {StepOptions} options
 * @returns {Float32Array} post-stream populations after the step
 */
export function collideAndStream(populations, dims, options) {
  const { omega, collision = "cascaded" } = options;
  const rates = ratesFor(omega, options.rates);
  const cells = dims.nx * dims.ny * dims.nz;
  const f = atOpenEdge(populations, cells, options.openEdge);
  const flow = flowOf(f, dims, options);
  const { force, eta } = densityAndForce(f, dims, options);
  const next = new Float32Array(f.length);
  const solid = options.solid;
  for (let n = 0; n < cells; n++) {
    if (solid?.[n]) continue;
    const ux = flow[4 * n], uy = flow[4 * n + 1], uz = flow[4 * n + 2], rho = flow[4 * n + 3];
    const fx = force[3 * n], fy = force[3 * n + 1], fz = force[3 * n + 2];
    const fCell = Array.from({ length: Q }, (_, i) => f[i * cells + n]);
    const shear = shearRateAt(omega, rho, options.vaporViscosity);
    const post = collision === "cascaded"
      ? collideCascaded(fCell, rho, ux, uy, uz, [fx, fy, fz], { ...rates, shear }, eta[n])
      : fCell.map((fi, i) =>
        fi + shear * (equilibrium(i, rho, ux, uy, uz) - fi) +
        (1 - shear / 2) * guoSource(i, ux, uy, uz, fx, fy, fz)
      );
    for (let i = 0; i < Q; i++) {
      const to = shifted(dims, n, ...C[i]);
      if (solid?.[to]) next[OPPOSITE[i] * cells + n] = post[i];
      else next[i * cells + to] = post[i];
    }
  }
  return next;
}
