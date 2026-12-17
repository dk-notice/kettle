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
 * Two-buffer pull: the populations arriving at cell c, read from where each neighbour put them.
 * @param {VelocitySet} C @param {string} from storage array name
 * @returns {string}
 */
export function gatherTwoBuffer(C, from) {
  const q = C.length;
  const lines = C.map((dir, i) =>
    `  f[${i}] = f32(${from}[${i}u * params.cells + ${neighbourIndex(dir, -1)}]);`
  );
  return `fn gather_two_buffer(c: Cell) -> array<f32, ${q}> {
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
    load.push(
      `  if (EVEN) { f[${i}] = f32(${own(i + 1)}); f[${i + 1}] = f32(${theirs(i)}); }`,
      `  else { f[${i}] = f32(${own(i)}); f[${i + 1}] = f32(${theirs(i + 1)}); }`,
    );
    store.push(
      `  if (EVEN) { ${theirs(i)} = Pop(f[${i}]); ${own(i + 1)} = Pop(f[${i + 1}]); }`,
      `  else { ${theirs(i + 1)} = Pop(f[${i}]); ${own(i)} = Pop(f[${i + 1}]); }`,
    );
  }
  return `fn load_esoteric(c: Cell) -> array<f32, ${q}> {
  var f: array<f32, ${q}>;
${load.join("\n")}
  return f;
}

fn store_esoteric(c: Cell, f: array<f32, ${q}>) {
${store.join("\n")}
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
 * forcing term (Eq. 25) when FORCED. `u` is (j + F/2) / rho (Eq. 26).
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
    if (FORCED) { (*f)[${i}] += half * ${source}; } }`;
  });
  return `fn relax(f: ptr<function, array<f32, ${C.length}>>, rho: f32, u: vec3f, force: vec3f) {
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
