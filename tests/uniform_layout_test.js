// The kernels' uniform structs: the member lists the JavaScript fills them from
// (src/sim/uniform_layout.js) against the `Params` struct each .wgsl file declares. A member
// added to one and not the other, or in another order, would shift every value after it and the
// kernel would run on with the wrong numbers.

import { PARAMS as FLOW_PARAMS } from "../src/sim/collide_stream.js";
import { PARAMS as LIQUID_HEAT_PARAMS } from "../src/sim/liquid_heat.js";
import { PARAMS as BUBBLE_PARAMS } from "../src/sim/particle_bubbles.js";
import { PARAMS as HEAT_PARAMS } from "../src/sim/temperature.js";
import { uniformBytes, uniformLayout } from "../src/sim/uniform_layout.js";

/**
 * The members of `struct Params` in a WGSL file, in order, comments dropped.
 * @param {string} file @returns {Promise<Array<[string, string]>>}
 */
async function declared(file) {
  const source = await Deno.readTextFile(new URL(`../src/sim/${file}`, import.meta.url));
  const body = /struct Params \{([^}]*)\}/.exec(source)?.[1];
  if (!body) throw new Error(`${file} declares no Params struct`);
  return body.split("\n").map((line) => line.replace(/\/\/.*/, "").trim()).filter(Boolean)
    .map((line) => {
      const member = /^(\w+): (\w+),$/.exec(line);
      if (!member) throw new Error(`${file}: can't read the member "${line}"`);
      return [member[1], member[2]];
    });
}

Deno.test("the JavaScript fills each kernel's Params member for member as its shader declares it", async () => {
  for (
    const [file, members] of /** @type {const} */ ([
      ["collide_stream.wgsl", FLOW_PARAMS],
      ["temperature.wgsl", HEAT_PARAMS],
      ["particle_bubbles.wgsl", BUBBLE_PARAMS],
      ["liquid_heat.wgsl", LIQUID_HEAT_PARAMS],
    ])
  ) {
    const inShader = JSON.stringify(await declared(file));
    if (inShader !== JSON.stringify(members)) {
      throw new Error(
        `${file}: Params is ${inShader}, but the JavaScript fills ${JSON.stringify(members)}`,
      );
    }
  }
});

Deno.test("a uniform struct's members sit where WGSL puts them, a vec3f on a multiple of 16", () => {
  // WGSL spec, "Alignment and Size": f32 and u32 align to 4, vec2f to 8, vec3f and vec4f to 16;
  // a vec3f takes 12 bytes, so an f32 may follow in its last 4.
  /** @type {import("../src/sim/uniform_layout.js").Members} */
  const members = [["n", "u32"], ["v", "vec3f"], ["w", "f32"], ["p", "vec2f"], ["q", "f32"]];
  const { offsets, size } = uniformLayout(members);
  const expected = { n: 0, v: 16, w: 28, p: 32, q: 40 };
  if (JSON.stringify(offsets) !== JSON.stringify(expected) || size !== 48) {
    throw new Error(
      `offsets ${JSON.stringify(offsets)}, size ${size}; expected ${JSON.stringify(expected)}, 48`,
    );
  }
  const bytes = uniformBytes(members, { n: 7, v: [1, 2, 3], q: 0.5 });
  const floats = new Float32Array(bytes);
  if (new Uint32Array(bytes)[0] !== 7 || floats[6] !== 3 || floats[7] !== 0 || floats[10] !== 0.5) {
    throw new Error(`values written to the wrong place: ${[...floats]}`);
  }
});
