// Where each member of a WGSL uniform struct sits, worked out from the member list by WGSL's own
// rules, so the JavaScript that fills a kernel's `Params` cannot drift from the shader as the
// struct grows: the host code lists the members once, in the struct's order, and writes values by
// name. tests/uniform_layout_test.js checks each list against the struct in its .wgsl file.

/** The member types the kernels' Params use. @typedef {"u32" | "f32" | "vec2f" | "vec3f" | "vec4f"} MemberType */

/** A struct's members in order: [name, type]. @typedef {ReadonlyArray<readonly [string, MemberType]>} Members */

/**
 * Size and alignment in bytes of each type (WGSL spec, "Alignment and Size": a vec3f takes 12
 * bytes but starts on a multiple of 16).
 * @type {Record<MemberType, { size: number, align: number, count: number }>}
 */
const TYPES = {
  u32: { size: 4, align: 4, count: 1 },
  f32: { size: 4, align: 4, count: 1 },
  vec2f: { size: 8, align: 8, count: 2 },
  vec3f: { size: 12, align: 16, count: 3 },
  vec4f: { size: 16, align: 16, count: 4 },
};

/**
 * The byte offset of every member and the struct's size: each member starts at the next multiple
 * of its alignment, and the struct's size is rounded up to its largest alignment.
 * @param {Members} members
 * @returns {{ offsets: Record<string, number>, size: number }}
 */
export function uniformLayout(members) {
  /** @type {Record<string, number>} */
  const offsets = {};
  let at = 0, widest = 4;
  for (const [name, type] of members) {
    const { size, align } = TYPES[type];
    at = Math.ceil(at / align) * align;
    offsets[name] = at;
    at += size;
    widest = Math.max(widest, align);
  }
  return { offsets, size: Math.ceil(at / widest) * widest };
}

/**
 * A struct's bytes, from values by member name; members left out are zero.
 * @param {Members} members
 * @param {Record<string, number | ReadonlyArray<number>>} values a number, or a vector's components
 * @returns {ArrayBuffer}
 */
export function uniformBytes(members, values) {
  const { offsets, size } = uniformLayout(members);
  const data = new ArrayBuffer(size);
  const view = new DataView(data);
  for (const name of Object.keys(values)) {
    if (!(name in offsets)) throw new Error(`the struct has no member "${name}"`);
  }
  for (const [name, type] of members) {
    const value = values[name];
    if (value === undefined) continue;
    const parts = typeof value === "number" ? [value] : value;
    if (parts.length !== TYPES[type].count) {
      throw new Error(`"${name}" is a ${type}: it takes ${TYPES[type].count} numbers`);
    }
    parts.forEach((v, k) => {
      if (type === "u32") view.setUint32(offsets[name] + 4 * k, v, true);
      else view.setFloat32(offsets[name] + 4 * k, v, true);
    });
  }
  return data;
}
