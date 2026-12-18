// WGSL functions written out direction by direction, generated from a velocity set
// (src/physics/d3q19.js, d3q7.js). The kernels' entry points live in their .wgsl files and call
// these.
//
// Why generate: with loops over the directions and the velocity set in arrays, Esoteric Pull ran
// at 1,400 MLUPS on 128³ in Deno's WebGPU on the M4 Max; written out, with each direction's
// neighbour and weight as constants, the same kernel ran at 3,250 (step 1b). The shader compilers
// didn't unroll the loops themselves.
//
// The generated code expects, from the .wgsl file: a `Cell` with n and the wrapped neighbour
// coordinates (x, xp, xm, ...), `index(x, y, z)`, `params.cells`, and the storage arrays it names.
// Stored values have type `Pop` (f32, or f16 for 16-bit storage) and are converted on load.

import {
  CS2,
  MOMENTS,
  populationsFromRaw,
  rawMomentMatrix,
  shiftTerms,
} from "../physics/cascaded.js";

/** @typedef {ReadonlyArray<readonly [number, number, number]>} VelocitySet */

/**
 * The index of the neighbour of cell `c` that lies `sign` times direction `dir` away.
 * @param {readonly [number, number, number]} dir @param {number} sign
 * @returns {string}
 */
function neighbourIndex(dir, sign) {
  const [dx, dy, dz] = dir.map((v) => v * sign);
  if (dx === 0 && dy === 0 && dz === 0) return "c.n";
  /** @param {number} d @param {string} axis */
  const coord = (d, axis) => `c.${axis}${d > 0 ? "p" : d < 0 ? "m" : ""}`;
  return `index(${coord(dx, "x")}, ${coord(dy, "y")}, ${coord(dz, "z")})`;
}

/** @param {number} x @returns {string} a WGSL float literal */
const float = (x) => {
  const s = x.toPrecision(9);
  return s.includes(".") || s.includes("e") ? s : s + ".0";
};

/**
 * The index of the direction opposite direction i of a velocity set.
 * @param {VelocitySet} C @param {number} i @returns {number}
 */
function opposite(C, i) {
  const [x, y, z] = C[i];
  return C.findIndex(([a, b, c]) => a === -x && b === -y && c === -z);
}

/**
 * Whether the neighbour in direction k is solid, from a cell's wall mask (src/sim/walls.js), as
 * WGSL; false where the pipeline constant WALLS is off, so the compiler drops the test.
 * @param {number} k @returns {string}
 */
const solid = (k) => `(WALLS && (walls & ${1 << k}u) != 0u)`;

/**
 * Two-buffer pull: the populations arriving at cell c, read from where each neighbour put them.
 * With `walls`, the function takes the cell's wall mask, and a population whose sender is solid
 * is the cell's own, sent the opposite way last step: halfway bounce-back (Krüger et al. 2017,
 * "The Lattice Boltzmann Method", Sec. 5.2.3).
 * @param {VelocitySet} C @param {string} from storage array name
 * @param {boolean} [walls]
 * @returns {string}
 */
export function gatherTwoBuffer(C, from, walls = false) {
  const q = C.length;
  const lines = C.map((dir, i) => {
    const pulled = `${i}u * params.cells + ${neighbourIndex(dir, -1)}`;
    if (!walls || i === 0) return `  f[${i}] = f32(${from}[${pulled}]);`;
    const o = opposite(C, i);
    return `  f[${i}] = f32(${from}[select(${pulled}, ${o}u * params.cells + c.n, ${solid(o)})]);`;
  });
  return `fn gather_two_buffer(c: Cell${walls ? ", walls: u32" : ""}) -> array<f32, ${q}> {
  var f: array<f32, ${q}>;
${lines.join("\n")}
  return f;
}`;
}

/**
 * Two-buffer pull: write the cell's populations to its own place.
 * @param {VelocitySet} C @param {string} to storage array name
 * @returns {string}
 */
export function storeTwoBuffer(C, to) {
  const lines = C.map((_, i) => `  ${to}[${i}u * params.cells + n] = Pop(f[${i}]);`);
  return `fn store_two_buffer(n: u32, f: array<f32, ${C.length}>) {
${lines.join("\n")}
}`;
}

/**
 * Esoteric Pull (Lehmann 2022; FluidX3D's load_f and store_f): the even and odd halves of the
 * in-place pattern, chosen by the pipeline constant EVEN. Direction i + 1 reverses odd direction i.
 *
 * Walls: the load takes the cell's wall mask. A population whose sender is solid must be the
 * cell's own, sent towards the solid cell last step (halfway bounce-back). The store of last step
 * put that population in the other slot of the same pair, so the load reads the slot of the
 * other parity. Solid cells don't run, and only this cell writes the slots it reads, so cells
 * still never race.
 * @param {VelocitySet} C @param {string} lattice storage array name
 * @returns {string}
 */
export function esotericPull(C, lattice) {
  const q = C.length;
  const load = [`  f[0] = f32(${lattice}[c.n]);`];
  const store = [`  ${lattice}[c.n] = Pop(f[0]);`];
  for (let i = 1; i < q; i += 2) {
    const j = neighbourIndex(C[i], 1);
    const own = (/** @type {number} */ k) => `${lattice}[${k}u * params.cells + c.n]`;
    const theirs = (/** @type {number} */ k) => `${lattice}[${k}u * params.cells + ${j}]`;
    // f[i] arrives from the neighbour opposite direction i, which is direction i + 1; f[i + 1]
    // from the neighbour in direction i.
    load.push(
      `  if (EVEN != ${solid(i + 1)}) { f[${i}] = f32(${own(i + 1)}); } else { f[${i}] = f32(${
        own(i)
      }); }`,
      `  if (EVEN != ${solid(i)}) { f[${i + 1}] = f32(${theirs(i)}); } else { f[${i + 1}] = f32(${
        theirs(i + 1)
      }); }`,
    );
    store.push(
      `  if (EVEN) { ${theirs(i)} = Pop(f[${i}]); ${own(i + 1)} = Pop(f[${i + 1}]); }`,
      `  else { ${theirs(i + 1)} = Pop(f[${i}]); ${own(i)} = Pop(f[${i + 1}]); }`,
    );
  }
  return `fn load_esoteric(c: Cell, walls: u32) -> array<f32, ${q}> {
  var f: array<f32, ${q}>;
${load.join("\n")}
  return f;
}

fn store_esoteric(c: Cell, f: array<f32, ${q}>) {
${store.join("\n")}
}`;
}

/**
 * The pseudopotential of a solid cell, for its fluid neighbours' interaction sums: the geometric
 * wetting condition (src/physics/wetting.js). For each fluid face neighbour, its psi plus cot θ
 * (`wall_cot`, per solid cell) times the size of psi's gradient along the wall there, kept
 * between the coexisting vapor's and liquid's psi (or the neighbour's own psi, where that lies
 * outside); the mean of those over the cell's fluid faces. The gradient is a central difference
 * along each of the two axes of the face, one-sided where a neighbour is solid, zero where both
 * are. A solid cell with no fluid face neighbour (the edge of a concave corner) takes the mean psi
 * of its fluid diagonal neighbours, at 90°; with none, 0. At θ = 90° (cot θ = 0) every face gives
 * the neighbour's own psi: the fluid mirrored across the wall, so the density has no gradient
 * through it. Reads `psi_out` and `wall_cot`, writes nothing: the pass stores the result.
 * @param {VelocitySet} C
 * @returns {string}
 */
export function wallPsi(C) {
  /** @param {readonly number[]} d @returns {number} */
  const find = (d) => C.findIndex((e) => e[0] === d[0] && e[1] === d[1] && e[2] === d[2]);
  const lines = C.flatMap((dir, i) => {
    if (i === 0) return [];
    if (dir.filter((d) => d !== 0).length !== 1) {
      return [`  if (!${solid(i)}) { edge += vec2f(psi_out[${neighbourIndex(dir, 1)}], 1.0); }`];
    }
    // The face neighbour's neighbours along the wall are this cell's diagonal neighbours.
    const tangents = [0, 1, 2].filter((k) => dir[k] === 0).map((k) => {
      const step = [0, 0, 0];
      step[k] = 1;
      const plus = find(dir.map((d, a) => d + step[a]));
      const minus = find(dir.map((d, a) => d - step[a]));
      const p = `select(base, psi_out[${neighbourIndex(C[plus], 1)}], !${solid(plus)})`;
      const m = `select(base, psi_out[${neighbourIndex(C[minus], 1)}], !${solid(minus)})`;
      const half = `select(1.0, 0.5, !${solid(plus)} && !${solid(minus)})`;
      return `(${p} - ${m}) * ${half}`;
    });
    return [`  if (!${solid(i)}) {
    let base = psi_out[${neighbourIndex(dir, 1)}];
    let along = vec2f(${tangents.join(", ")});
    let wet = base + cot * length(along);
    face += vec2f(clamp(wet, min(base, params.psi_vapor), max(base, params.psi_liquid)), 1.0);
  }`];
  });
  return `fn wall_psi(c: Cell, walls: u32) -> f32 {
  let cot = wall_cot[c.n];
  var face = vec2f(0.0);
  var edge = vec2f(0.0);
${lines.join("\n")}
  if (face.y > 0.0) { return face.x / face.y; }
  if (edge.y > 0.0) { return edge.x / edge.y; }
  return 0.0;
}`;
}

/**
 * The dot product of direction `dir` with a vec3f expression, as WGSL with the zeros left out.
 * @param {readonly [number, number, number]} dir @param {string} v
 * @returns {string}
 */
function dot(dir, v) {
  const terms = dir.flatMap((d, k) => {
    const comp = `${v}.${"xyz"[k]}`;
    return d === 0 ? [] : [d === 1 ? comp : d === -1 ? `-${comp}` : `${d}.0 * ${comp}`];
  });
  return terms.length ? terms.join(" + ").replaceAll("+ -", "- ") : "0.0";
}

/**
 * Density and momentum of the populations, as vec4f(rho, jx, jy, jz).
 * @param {VelocitySet} C
 * @returns {string}
 */
export function moments(C) {
  const rho = C.map((_, i) => `f[${i}]`).join(" + ");
  const j = [0, 1, 2].map((k) =>
    C.flatMap((dir, i) => (dir[k] === 0 ? [] : [`${dir[k] > 0 ? "+" : "-"} f[${i}]`])).join(" ")
      .replace(/^\+ /, "")
  );
  return `fn moments(f: array<f32, ${C.length}>) -> vec4f {
  return vec4f(${rho}, ${j.join(", ")});
}`;
}

/**
 * BGK relaxation towards the second-order equilibrium (Li et al. 2016 review, Eq. 9), with Guo's
 * forcing term (Eq. 25) when any force is on (ANY_FORCE). `u` is (j + F/2) / rho (Eq. 26). It
 * takes the cascaded collision's consistency term `eta` and ignores it: BGK has no such term.
 * @param {VelocitySet} C @param {ReadonlyArray<number>} W
 * @returns {string}
 */
export function relaxFlow(C, W) {
  const lines = C.map((dir, i) => {
    const cu = dot(dir, "u");
    const cf = dot(dir, "force");
    const w = float(W[i]);
    const source = `${w} * (3.0 * (cf - uf) + 9.0 * cu * cf)`;
    return `  { let cu = ${cu}; let cf = ${cf};
    let feq = ${w} * rho * (1.0 + 3.0 * cu + 4.5 * cu * cu - 1.5 * uu);
    (*f)[${i}] += omega * (feq - (*f)[${i}]);
    if (ANY_FORCE) { (*f)[${i}] += half * ${source}; } }`;
  });
  return `fn relax(f: ptr<function, array<f32, ${C.length}>>, rho: f32, u: vec3f, force: vec3f,
  eta: f32) {
  let omega = params.omega;
  let uu = dot(u, u);
  let uf = dot(u, force);
  let half = 1.0 - 0.5 * omega;
${lines.join("\n")}
}`;
}

/**
 * The pseudopotential interaction sum, sum_i w_i psi(x + c_i) c_i (Li et al. 2016 review, Eq. 75,
 * without its -G psi(x) factor), with w_i three times the lattice weights.
 * @param {VelocitySet} C @param {ReadonlyArray<number>} W
 * @returns {string}
 */
export function interaction(C, W) {
  const lines = C.flatMap((dir, i) =>
    i === 0
      ? []
      : [`  s += ${float(3 * W[i])} * psi[${neighbourIndex(dir, 1)}] * vec3f(${
        dir.map((d) => `${d}.0`).join(", ")
      });`]
  );
  return `fn interaction(c: Cell) -> vec3f {
  var s = vec3f(0.0);
${lines.join("\n")}
  return s;
}`;
}

/**
 * BGK relaxation of a temperature lattice towards w_i T (1 + c_i . u / cs²).
 * @param {VelocitySet} C @param {ReadonlyArray<number>} W @param {number} cs2
 * @returns {string}
 */
export function relaxTemperature(C, W, cs2) {
  const lines = C.map((dir, i) =>
    `  (*g)[${i}] += omega * (${float(W[i])} * t * (1.0 + (${dot(dir, "u")}) * ${
      float(1 / cs2)
    }) - (*g)[${i}]);`
  );
  return `fn relax(g: ptr<function, array<f32, ${C.length}>>, t: f32, u: vec3f) {
  let omega = params.omega;
${lines.join("\n")}
}`;
}

/**
 * The cascaded collision (Fei, Luo & Li 2018), written out: raw moments of the populations, the
 * binomial shift to central moments, Fei's collision with the consistent forcing scheme (Eq. 5,
 * A3, A5, A6), the shift back, and the populations rebuilt with M⁻¹. Same signature as the BGK
 * `relax`; `u` is (j + F/2) / rho (Eq. 9); `eta` is the pseudopotential force's consistency term
 * on the diagonal second moments (Fei et al. 2020, Eq. 14), which are a pure trace. The collision
 * lines mirror collideCentral in src/physics/cascaded.js, which the CPU copy calls.
 * @param {VelocitySet} C
 * @returns {string}
 */
export function relaxCascaded(C) {
  const M = rawMomentMatrix();
  const Minv = populationsFromRaw();
  const q = C.length;
  /** @param {[number, number, number]} power @returns {string[]} factors of ux, uy, uz */
  const powers = (power) =>
    power.flatMap((p, k) => (p === 0 ? [] : [`u${"xyz"[k]}${p === 2 ? "2" : ""}`]));
  /** @param {number} c @param {string[]} factors @returns {string} one signed term */
  const term = (c, factors) => {
    const mag = Math.abs(c) === 1
      ? factors.join(" * ")
      : [float(Math.abs(c)), ...factors].join(" * ");
    return `${c < 0 ? "-" : "+"} ${mag}`;
  };
  /** @param {string[]} terms @returns {string} a sum, without a leading + */
  const sum = (terms) => (terms.length ? terms.join(" ").replace(/^\+ /, "") : "0.0");

  const raw = M.map((row, j) =>
    `  let r${j} = ${sum(row.flatMap((v, i) => (v === 0 ? [] : [term(v, [`(*f)[${i}]`])])))};`
  );
  /** @param {string} out @param {string} from @param {1 | -1} sign */
  const shift = (out, from, sign) =>
    MOMENTS.map((_, j) =>
      `  let ${out}${j} = ${
        sum(
          shiftTerms(j, sign).map((t) =>
            term(t.coefficient, [...powers(t.power), `${from}${t.from}`])
          ),
        )
      };`
    );
  const rebuild = Minv.map((row, i) =>
    `  (*f)[${i}] = ${sum(row.flatMap((v, j) => (v === 0 ? [] : [term(v, [`p${j}`])])))};`
  );
  // Third moments take the force component of the axis whose exponent is 1 (Fei 2018, Eq. A6).
  const third = MOMENTS.flatMap((e, j) =>
    e[0] + e[1] + e[2] === 3
      ? [
        `  let c${j} = (1.0 - s3) * k${j} + (1.0 - 0.5 * s3) * force.${"xyz"[e.indexOf(1)]} * CS2;`,
      ]
      : []
  );
  return `fn relax(f: ptr<function, array<f32, ${q}>>, rho: f32, u: vec3f, force: vec3f,
  eta: f32) {
  let s_nu = params.omega;
  let s_b = params.omega_bulk;
  let s3 = params.omega_third;
  let s4 = params.omega_fourth;
  let CS2 = ${float(CS2)};
  let ux = u.x; let uy = u.y; let uz = u.z;
  let ux2 = ux * ux; let uy2 = uy * uy; let uz2 = uz * uz;
  // Raw moments, M f.
${raw.join("\n")}
  // Central moments, by the binomial shift with -u.
${shift("k", "r", -1).join("\n")}
  // Collision (Fei 2018, Eq. 5): density kept; first moments relax at rate 1 to F/2.
  let c0 = rho;
  let c1 = 0.5 * force.x; let c2 = 0.5 * force.y; let c3 = 0.5 * force.z;
  let c4 = (1.0 - s_nu) * k4; let c5 = (1.0 - s_nu) * k5; let c6 = (1.0 - s_nu) * k6;
  // Diagonal second moments: the trace relaxes at s_b to 3 rho cs², the rest at s_nu to zero.
  let tr = k7 + k8 + k9;
  let tr_post = ((1.0 - s_b) * tr + s_b * 3.0 * rho * CS2) / 3.0 + (1.0 - 0.5 * s_b) * eta;
  let c7 = tr_post + (1.0 - s_nu) * (k7 - tr / 3.0);
  let c8 = tr_post + (1.0 - s_nu) * (k8 - tr / 3.0);
  let c9 = tr_post + (1.0 - s_nu) * (k9 - tr / 3.0);
${third.join("\n")}
  let c16 = (1.0 - s4) * k16 + s4 * rho * CS2 * CS2;
  let c17 = (1.0 - s4) * k17 + s4 * rho * CS2 * CS2;
  let c18 = (1.0 - s4) * k18 + s4 * rho * CS2 * CS2;
  // Raw moments again, by the shift with +u.
${shift("p", "c", 1).join("\n")}
  // Populations, M⁻¹ p.
${rebuild.join("\n")}
}`;
}
