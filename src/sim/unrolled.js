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
 * @param {string} [suffix] added to the two functions' names, for a shader with two lattices
 * @returns {string}
 */
export function esotericPull(C, lattice, suffix = "") {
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
  return `fn load_esoteric${suffix}(c: Cell, walls: u32) -> array<f32, ${q}> {
  var f: array<f32, ${q}>;
${load.join("\n")}
  return f;
}

fn store_esoteric${suffix}(c: Cell, f: array<f32, ${q}>) {
${store.join("\n")}
}`;
}

/**
 * The face and edge directions of a velocity set as WGSL constant tables, for the wall pass
 * (wetting.wgsl), which loops over them: FACE_DIRS and FACE_BITS (the bit of a cell's wall mask,
 * src/sim/walls.js, that says the neighbour that way is solid), EDGE_DIRS and EDGE_BITS. Written
 * from the velocity set, so they follow its order.
 * @param {VelocitySet} C
 * @returns {string}
 */
export function wallDirections(C) {
  /** @param {number} nonzero @returns {string} */
  const table = (nonzero) => {
    const picked = C.flatMap((d, i) => (d.filter((v) => v !== 0).length === nonzero ? [i] : []));
    const dirs = picked.map((i) => `vec3i(${C[i].join(", ")})`).join(", ");
    const bits = picked.map((i) => `${1 << i}u`).join(", ");
    const name = nonzero === 1 ? "FACE" : "EDGE";
    return `const ${name}_DIRS = array<vec3i, ${picked.length}>(${dirs});
const ${name}_BITS = array<u32, ${picked.length}>(${bits});`;
  };
  return `${table(1)}\n${table(2)}`;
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
  let omega = shear_rate(rho);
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
 * The divergence of the velocity in the flow field, sum_i w_i c_i . u(x + c_i), with the weights
 * and neighbours of the pseudopotential interaction above, so the latent heat of the temperature
 * update sees the fluid spread out exactly where the force's pressure pushes it apart
 * (docs/features/temperature.md, "Decisions"). It is the lattice-based first derivative of Fei
 * et al. 2020, Eq. 18. Bit i - 1 of `walls` says the neighbour along
 * direction i is solid: its velocity is then the mirror of the cell's own, `here`, which puts
 * the wall, where nothing crosses, halfway between the two.
 * @param {VelocitySet} C @param {ReadonlyArray<number>} W
 * @returns {string}
 */
export function divergence(C, W) {
  const lines = C.flatMap((dir, i) =>
    i === 0 ? [] : [
      `  { let u = select(flow[${neighbourIndex(dir, 1)}].xyz, -here, (walls & ${
        1 << (i - 1)
      }u) != 0u);
    s += ${float(3 * W[i])} * (${dot(dir, "u")}); }`,
    ]
  );
  return `fn divergence(c: Cell, walls: u32, here: vec3f) -> f32 {
  var s = 0.0;
${lines.join("\n")}
  return s;
}`;
}

/**
 * How much a flow `u` changes a cell's temperature in one step by carrying it, over the
 * neighbours and weights of the flow's lattice, to second order in time (Lax & Wendroff 1960):
 * -u . grad T + (1/2) (u . grad)² T. The two together are weighted as the lattice's own
 * equilibrium is: sum_i w_i (T(x - c_i) - T) (c_i . u / cs² + (c_i . u)² / 2 cs⁴ - u² / 2 cs²). For a cell with no
 * solid neighbour. As a WGSL function named `carried`.
 * @param {VelocitySet} C @param {ReadonlyArray<number>} W
 * @returns {string}
 */
export function carried(C, W) {
  const lines = C.flatMap((dir, i) =>
    i === 0 ? [] : [
      `  { let cu = 3.0 * (${dot(dir, "u")});
    s += ${float(W[i])} * (t_in[${neighbourIndex(dir, -1)}] - t) * (cu + 0.5 * (cu * cu - uu)); }`,
    ]
  );
  return `fn carried(c: Cell, u: vec3f, t: f32) -> f32 {
  let uu = 3.0 * dot(u, u);
  var s = 0.0;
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
  let s_nu = shear_rate(rho);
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

// The phase-field model (phase_field.wgsl): Kettle's two fluids that do not mix. Equation numbers
// are Fakhari, Mitchell, Leonardi & Bolster, Phys. Rev. E 96, 053301 (2017), unless another paper
// is named; research/phase-field.md has the scheme in one place.

/**
 * The gradient and Laplacian of the phase field by isotropic central differences over the
 * lattice's own neighbours and weights (Eqs. 34-35), as vec4f(grad, laplacian). A solid
 * neighbour counts as the cell's own value: no gradient into a wall, which is a 90-degree contact
 * angle.
 * @param {VelocitySet} C @param {ReadonlyArray<number>} W
 * @returns {string}
 */
export function phiStencil(C, W) {
  const cs2 = 1 / 3;
  const lines = C.flatMap((dir, i) =>
    i === 0 ? [] : [
      `  { let p = select(phi[${neighbourIndex(dir, 1)}], here, ${solid(i)});
    grad += ${float(W[i] / cs2)} * p * vec3f(${dir.map((d) => `${d}.0`).join(", ")});
    lap += ${float(2 * W[i] / cs2)} * (p - here); }`,
    ]
  );
  return `fn phi_stencil(c: Cell, walls: u32, here: f32) -> vec4f {
  var grad = vec3f(0.0);
  var lap = 0.0;
${lines.join("\n")}
  return vec4f(grad, lap);
}`;
}

/**
 * The second moments of the populations, sum_i c_ia c_ib f_i, as the diagonal (xx, yy, zz) and
 * the off-diagonal (xy, xz, yz).
 * @param {VelocitySet} C
 * @returns {string}
 */
export function secondMoments(C) {
  /** @param {number} a @param {number} b @returns {string} */
  const sum = (a, b) =>
    C.flatMap((dir, i) => {
      const v = dir[a] * dir[b];
      return v === 0 ? [] : [`${v > 0 ? "+" : "-"} f[${i}]`];
    }).join(" ").replace(/^\+ /, "");
  return `struct SecondMoments { diagonal: vec3f, off: vec3f }

fn second_moments(f: array<f32, ${C.length}>) -> SecondMoments {
  return SecondMoments(
    vec3f(${sum(0, 0)}, ${sum(1, 1)}, ${sum(2, 2)}),
    vec3f(${sum(0, 1)}, ${sum(0, 2)}, ${sum(1, 2)}),
  );
}`;
}

/**
 * The phase-field model's flow collision, for the velocity-based populations that carry the
 * normalized pressure p* and the velocity (Eqs. 14-17): the weighted multiple-relaxation-time
 * collision of Mitchell, Leonardi & Fakhari, Int. J. Multiphase Flow 107 (2018), Eq. 17, whose
 * shear moments relax at s and every other moment at 1. With every other rate at 1 the
 * populations after collision are the equilibrium, plus what is left of the traceless second
 * moment of the non-equilibrium (`shear`: its diagonal and off-diagonal parts), plus half the
 * forcing term w_i c_i.F / (rho cs²). `accel` is F / rho.
 * @param {VelocitySet} C @param {ReadonlyArray<number>} W
 * @returns {string}
 */
export function relaxPhaseFieldFlow(C, W) {
  const lines = C.map((dir, i) => {
    const [x, y, z] = dir;
    const diag = [x * x, y * y, z * z].flatMap((v, k) => v ? [`sd.${"xyz"[k]}`] : []);
    const off = [x * y, x * z, y * z].flatMap((v, k) =>
      v ? [`${v > 0 ? "+" : "-"} 2.0 * so.${"xyz"[k]}`] : []
    );
    const shear = [diag.join(" + "), ...off].filter(Boolean).join(" ") || "0.0";
    return `  { let cu = ${dot(dir, "u")};
    (*f)[${i}] = ${float(W[i])} * (p + 3.0 * cu + 4.5 * cu * cu - 1.5 * uu
      + 4.5 * keep * (${shear}) + 1.5 * (${dot(dir, "accel")})); }`;
  });
  return `fn relax_flow(f: ptr<function, array<f32, ${C.length}>>, p: f32, u: vec3f, accel: vec3f,
  sd: vec3f, so: vec3f, keep: f32) {
  let uu = dot(u, u);
${lines.join("\n")}
}`;
}

/**
 * The phase-field model's own collision (Eqs. 6-10), with only the first moments relaxing at the
 * mobility's rate and the rest set to equilibrium (Mitchell et al., Phys. Fluids 33, 083325,
 * 2021, Sec. IV). The populations are stored less their weights, so a cell of pure liquid holds
 * zeros and single precision loses no liquid to round-off (Lehmann et al., Phys. Rev. E 106,
 * 015308, 2022, Sec. 2.2): `excess` is phi - 1. `push` is what is left of the first moment's
 * non-equilibrium plus the sharpening flux, divided by cs².
 * @param {VelocitySet} C @param {ReadonlyArray<number>} W
 * @returns {string}
 */
export function relaxPhaseField(C, W) {
  const lines = C.map((dir, i) =>
    `  { let cu = ${dot(dir, "u")};
    (*f)[${i}] = ${float(W[i])} * (excess + phi_here * (3.0 * cu + 4.5 * cu * cu - 1.5 * uu) + ${
      dot(dir, "push")
    }); }`
  );
  return `fn relax_phase(f: ptr<function, array<f32, ${C.length}>>, excess: f32, phi_here: f32,
  u: vec3f, push: vec3f) {
  let uu = dot(u, u);
${lines.join("\n")}
}`;
}
