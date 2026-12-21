// The renderer (src/render/) and the commands that drive it, headless: pictures are drawn into an
// off-screen float texture and read back, and the debug views' numbers are compared with geometry
// worked out on the CPU.

import {
  DROPLET_STRETCH,
  endDroplet,
  FLOOR_ANGLES,
  MAX_GRAVITY,
  MAX_PUSH,
  setColumnGravity,
  setPush,
  startDroplet,
  stepDroplet,
} from "../src/commands/droplet.js";
import { openGpu } from "../src/commands/gpu.js";
import { LOOP, loopBox } from "../src/commands/kettle.js";
import { endPool, POOL_BOX, POOL_PLUME, startPool, stepPool } from "../src/commands/pool.js";
import {
  createView,
  drawView,
  endView,
  orbitView,
  panView,
  recenterView,
  setViewMode,
  zoomView,
} from "../src/commands/view.js";
import {
  cameraFor,
  cameraFrame,
  MAX_ELEVATION,
  orbit,
  pan,
  rayThrough,
  zoom,
} from "../src/render/camera.js";
import { COLUMN_DROPLETS, GLASS_WINDOW } from "../src/commands/column.js";
import {
  createSurfaceRenderer,
  depthRange,
  GLASS_INDEX,
  INDEX_PER_DEGREE,
  MATERIAL,
  REFRACTIVE_INDEX,
} from "../src/render/surface.js";
import { readBytes, readFloats } from "../src/sim/readback.js";

/**
 * Draw into an off-screen float picture and read it back.
 * @param {GPUDevice} device @param {number} width @param {number} height
 * @param {(target: GPUTextureView) => void} draw
 * @returns {Promise<(col: number, row: number) => Float32Array>} a pixel's red, green, blue and
 *   alpha; row 0 is the top
 */
async function picture(device, width, height, draw) {
  const texture = device.createTexture({
    size: [width, height],
    format: "rgba32float",
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
  });
  draw(texture.createView());
  // WebGPU copies texture rows 256 bytes apart at least.
  const bytesPerRow = Math.ceil(width * 16 / 256) * 256;
  const buffer = device.createBuffer({
    size: bytesPerRow * height,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
  });
  const encoder = device.createCommandEncoder();
  encoder.copyTextureToBuffer({ texture }, { buffer, bytesPerRow }, [width, height]);
  device.queue.submit([encoder.finish()]);
  const floats = new Float32Array(await readBytes(device, buffer));
  buffer.destroy();
  texture.destroy();
  return (col, row) => floats.subarray(row * bytesPerRow / 4 + 4 * col).subarray(0, 4);
}

/**
 * A renderer for a sphere of liquid density in a box of vapor: a tanh profile 5 cells wide (the
 * simulation's interface is about 4), so the half-density surface sampled on the grid lies within
 * a small fraction of a cell of the radius.
 * @param {GPUDevice} device
 * @param {number} n the box's edge in cells @param {number} R the sphere's radius in cells
 * @param {"droplet" | "bubble" | "particle"} [kind] "bubble": the other way round, a sphere of
 *   vapor in a box of liquid; "particle": that bubble as a particle bubble, the field all liquid
 * @param {number} [raised] how far above the box's middle a particle bubble's centre is, in cells
 */
async function sphereRenderer(device, n, R, kind = "droplet", raised = 0) {
  const centre = n / 2, inside = kind === "droplet" ? 6.5 : 0.38;
  const outside = kind === "droplet" ? 0.38 : 6.5;
  const dims = { nx: n, ny: n, nz: n };
  const field = new Float32Array(4 * n ** 3);
  for (let z = 0; z < n; z++) {
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        // Cell x's value sits at x + 0.5.
        const r = Math.hypot(x + 0.5 - centre, y + 0.5 - centre, z + 0.5 - centre);
        field[4 * (x + n * (y + n * z)) + 3] = kind === "particle"
          ? outside
          : 0.5 * (inside + outside) - 0.5 * (inside - outside) * Math.tanh(2 * (r - R) / 5);
      }
    }
  }
  const density = device.createBuffer({
    size: field.byteLength,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(density, 0, field);
  // Two slots as the simulation holds them, the first empty: the simulation's positions put a
  // cell's centre at whole numbers, half a cell from the field's.
  const bubbles = device.createBuffer({
    size: 64,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  const at = centre - 0.5;
  device.queue.writeBuffer(bubbles, 32, new Float32Array([at, at, at + raised, R]));
  const renderer = await createSurfaceRenderer(device, {
    dims,
    density,
    threshold: 0.5 * (inside + outside),
    format: "rgba32float",
    bubbles: kind === "particle" ? () => bubbles : undefined,
  });
  return {
    dims,
    renderer,
    end() {
      renderer.destroy();
      density.destroy();
      bubbles.destroy();
    },
  };
}

/**
 * A renderer for a box of vapor with walls: no liquid anywhere, solid cells as `materialOf` says.
 * @param {GPUDevice} device
 * @param {number} n the box's edge in cells
 * @param {(x: number, y: number, z: number) => number} materialOf a cell's MATERIAL
 */
async function wallRenderer(device, n, materialOf) {
  const dims = { nx: n, ny: n, nz: n };
  const field = new Float32Array(4 * n ** 3);
  const materials = new Uint8Array(n ** 3);
  for (let z = 0; z < n; z++) {
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const k = x + n * (y + n * z);
        materials[k] = materialOf(x, y, z);
        // Solid cells hold nothing, as the simulation leaves them.
        field[4 * k + 3] = materials[k] === MATERIAL.fluid ? 0.38 : 0;
      }
    }
  }
  const density = device.createBuffer({
    size: field.byteLength,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(density, 0, field);
  const renderer = await createSurfaceRenderer(device, {
    dims,
    density,
    threshold: 3.44,
    format: "rgba32float",
    materials,
  });
  return {
    dims,
    renderer,
    end() {
      renderer.destroy();
      density.destroy();
    },
  };
}

/**
 * The ray through the middle of pixel (col, row) of a square picture `size` across.
 * @param {import("../src/render/camera.js").Camera} camera @param {number} size
 * @param {number} col @param {number} row
 */
function pixelRay(camera, size, col, row) {
  return rayThrough(camera, (col + 0.5) / size * 2 - 1, 1 - (row + 0.5) / size * 2, 1);
}

Deno.test("the orbit camera keeps its distance, looks at its target, and stops short of the poles and the zoom limits", () => {
  const start = cameraFor({ nx: 40, ny: 50, nz: 60 });
  let camera = start;
  for (const [dAzimuth, dElevation] of [[1.3, 0.4], [-4, -0.9], [0.2, 5], [7, -9]]) {
    camera = orbit(camera, dAzimuth, dElevation);
    const { eye, forward, right, up } = cameraFrame(camera);
    const toTarget = camera.target.map((t, k) => t - eye[k]);
    const distance = Math.hypot(...toTarget);
    if (Math.abs(distance - start.distance) > 1e-9) {
      throw new Error(`orbiting changed the distance from ${start.distance} to ${distance}`);
    }
    const dot = (/** @type {number[]} */ a, /** @type {number[]} */ b) =>
      a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    if (Math.abs(dot(forward, toTarget) / distance - 1) > 1e-9) {
      throw new Error("the camera no longer looks at its target");
    }
    for (
      const [name, value] of [
        ["right·forward", dot(right, forward)],
        ["up·forward", dot(up, forward)],
        ["right·up", dot(right, up)],
        ["|right| - 1", Math.hypot(...right) - 1],
        ["|up| - 1", Math.hypot(...up) - 1],
      ]
    ) {
      if (Math.abs(/** @type {number} */ (value)) > 1e-9) {
        throw new Error(`the camera's axes are not square: ${name} = ${value}`);
      }
    }
    if (up[2] <= 0) throw new Error("the camera rolled over: z is no longer up in the picture");
    if (Math.abs(camera.elevation) > MAX_ELEVATION) {
      throw new Error(`elevation ${camera.elevation} is past the limit`);
    }
  }
  if (zoom(start, 1e-6, 10, 500).distance !== 10 || zoom(start, 1e6, 10, 500).distance !== 500) {
    throw new Error("zoom went past its limits");
  }
  if (!(zoom(start, 0.5, 10, 500).distance < start.distance)) {
    throw new Error("a zoom factor below 1 should move the camera closer");
  }
});

Deno.test("panning moves the point looked at with the cursor, without turning or changing its depth, and stops at the grid's outline", () => {
  const dims = { nx: 400, ny: 500, nz: 600 };
  const start = orbit(cameraFor(dims), 0.7, 0.3);
  const [right, up] = [0.12, -0.07];
  const moved = pan(start, right, up, dims);
  // The ray through the spot the old target should now be at must pass through it. x and y run
  // from -1 to 1 over the picture, so a picture height is 2; the picture is twice as wide as high.
  const { origin, direction } = rayThrough(moved, 2 * right / 2, 2 * up, 2);
  const to = start.target.map((t, k) => t - origin[k]);
  const along = to[0] * direction[0] + to[1] * direction[1] + to[2] * direction[2];
  const miss = Math.hypot(...to.map((t, k) => t - along * direction[k]));
  if (miss > 1e-9) throw new Error(`the scene missed the cursor by ${miss} cells`);
  const { target: _, ...turn } = moved;
  const { target: __, ...startTurn } = start;
  if (JSON.stringify(turn) !== JSON.stringify(startTurn)) {
    throw new Error("panning changed the camera's angles or distance");
  }
  for (const [r, u] of [[50, 50], [-50, 50], [50, -50], [-50, -50]]) {
    const { target } = pan(start, r, u, dims);
    const frame = cameraFrame(start);
    const along = (/** @type {number[]} */ axis) =>
      target.reduce((sum, t, k) => sum + (t - start.target[k]) * axis[k], 0);
    if (Math.abs(along(frame.forward)) > 1e-9) {
      throw new Error(`panning by ${r}, ${u} moved the scene nearer or farther`);
    }
    // The grid's outline in the picture is as wide and high as its corners reach.
    for (const axis of [frame.right, frame.up]) {
      const reach = (Math.abs(axis[0]) * dims.nx + Math.abs(axis[1]) * dims.ny +
        Math.abs(axis[2]) * dims.nz) / 2;
      if (Math.abs(Math.abs(along(axis)) - reach) > 1e-9) {
        throw new Error(`panning by ${r}, ${u} stopped ${along(axis)} cells out, not ${reach}`);
      }
    }
  }
});

Deno.test("every scene's whole box shows in a wide, a square and a tall picture, beside a panel, under one or without one, and panning keeps up with the cursor there", () => {
  const boxes = [
    loopBox(LOOP),
    POOL_BOX,
    { nx: 96, ny: 96, nz: 96 }, // the floating droplet
    { nx: 96, ny: 96, nz: 48 }, // a floor
    { nx: 64, ny: 64, nz: 112 }, // the glass column
  ];
  const dot = (/** @type {number[]} */ a, /** @type {number[]} */ b) =>
    a.reduce((sum, v, k) => sum + v * b[k], 0);
  for (const dims of boxes) {
    const { nx, ny, nz } = dims;
    const camera = cameraFor(dims);
    const { eye, forward, right, up } = cameraFrame(camera);
    // A panel at the right (covered) or over the foot (below), as in a wide or a narrow window.
    for (
      const [aspect, covered, below] of [
        [2.4, 0, 0],
        [1.7, 0.2, 0],
        [1, 0, 0],
        [1, 0.35, 0],
        [0.45, 0, 0],
        [0.45, 0, 0.5],
        [1.2, 0, 0.3],
      ]
    ) {
      // How far right and up a ray through a spot of the picture goes for each cell forward.
      const through = (/** @type {number} */ x, /** @type {number} */ y) => {
        const { direction } = rayThrough(camera, x, y, aspect, covered, below);
        return [dot(right, direction), dot(up, direction)].map((v) => v / dot(forward, direction));
      };
      const left = through(-1, below)[0], clear = through(1 - 2 * covered, below)[0];
      const top = through(-covered, 1)[1], foot = through(-covered, 2 * below - 1)[1];
      if (Math.abs(left + clear) > 1e-9 || Math.abs(top + foot) > 1e-9) {
        throw new Error(
          `the scene is not centred in the clear part: ${left} to ${clear}, ${foot} to ${top}`,
        );
      }
      for (const corner of [0, 1, 2, 3, 4, 5, 6, 7]) {
        const at = [(corner & 1) * nx, (corner >> 1 & 1) * ny, (corner >> 2) * nz];
        const to = at.map((v, k) => v - eye[k]);
        const across = dot(right, to) / dot(forward, to) / clear;
        const high = dot(up, to) / dot(forward, to) / top;
        // The tallest boxes just touch the picture's top: 1% over is a few pixels.
        if (Math.abs(across) > 1 || Math.abs(high) > 1.01) {
          throw new Error(
            `corner ${at} of ${nx} x ${ny} x ${nz} is outside a picture ${aspect} times as wide ` +
              `as high with ${covered} covered and ${below} below: ${across} across, ${high} up`,
          );
        }
      }
      // The old target was at the clear part's middle, x = -covered, y = below.
      const moved = pan(camera, 0.1, 0.05, dims, aspect, covered, below);
      const { origin, direction } = rayThrough(
        moved,
        0.2 / aspect - covered,
        0.1 + below,
        aspect,
        covered,
        below,
      );
      const to = camera.target.map((t, k) => t - origin[k]);
      const reach = dot(to, direction);
      const miss = Math.hypot(...to.map((t, k) => t - reach * direction[k]));
      if (miss > 1e-9) throw new Error(`panning missed the cursor by ${miss} cells`);
    }
  }
});

Deno.test("after panning, the depth view's scale still spans the grid, and recentering brings the starting view back", () => {
  const dims = { nx: 64, ny: 64, nz: 160 };
  const size = Math.hypot(dims.nx, dims.ny, dims.nz);
  // The camera commands never reach the renderer, so this view has none.
  const view = /** @type {import("../src/commands/view.js").View} */ (
    /** @type {unknown} */ ({ camera: cameraFor(dims), dims, size })
  );
  orbitView(view, 0.9, -0.2);
  panView(view, 0.2, 5);
  zoomView(view, 0.3);
  const { near, far } = depthRange(view.camera, dims);
  const { eye } = cameraFrame(view.camera);
  for (const x of [0, dims.nx]) {
    for (const y of [0, dims.ny]) {
      for (const z of [0, dims.nz]) {
        const away = Math.hypot(x - eye[0], y - eye[1], z - eye[2]);
        if (away < near - 1e-9 || away > far + 1e-9) {
          throw new Error(`corner ${x}, ${y}, ${z} is ${away} cells away, outside ${near}–${far}`);
        }
      }
    }
  }
  recenterView(view);
  if (JSON.stringify(view.camera) !== JSON.stringify(cameraFor(dims))) {
    throw new Error("recentering did not bring the starting view back");
  }
});

Deno.test("a sphere of density is drawn where geometry puts it: its outline, its depth and its surface direction", async () => {
  // The reference is exact geometry: a ray meets a sphere of radius R at distance
  // -b - sqrt(b² - |o - c|² + R²), with b = (o - c)·d, and the surface there faces along the
  // radius.
  const { device } = await openGpu();
  const n = 48, R = 14, centre = n / 2;
  const { dims, renderer, end } = await sphereRenderer(device, n, R);
  // Off every axis, so no error hides behind a symmetry.
  const camera = orbit(cameraFor(dims), 0.7, 0.3);
  const size = 64;
  const depth = await picture(device, size, size, (t) => renderer.draw(t, camera, "depth", 1));
  const normals = await picture(device, size, size, (t) => renderer.draw(t, camera, "normals", 1));
  // A tall picture with a quarter of its width under the page's panel, and one with the panel
  // over the foot of it: the shader and `rayThrough` must widen and shift them alike.
  const narrow = 48;
  const panels = [{ covered: 0.25, below: 0 }, { covered: 0, below: 0.3 }];
  /** @type {Array<(col: number, row: number) => Float32Array>} */
  const pictures = [];
  for (const { covered, below } of panels) {
    pictures.push(
      await picture(
        device,
        narrow,
        size,
        (t) => renderer.draw(t, camera, "depth", narrow / size, covered, below),
      ),
    );
  }
  end();
  device.destroy();

  const { near, far } = depthRange(camera, dims);
  let onSphere = 0, offSphere = 0, worstDepth = 0, worstNormal = 1;
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const { origin, direction: d } = rayThrough(
        camera,
        (col + 0.5) / size * 2 - 1,
        1 - (row + 0.5) / size * 2,
        1,
      );
      const o = origin.map((v) => v - centre);
      const b = o[0] * d[0] + o[1] * d[1] + o[2] * d[2];
      const o2 = o[0] ** 2 + o[1] ** 2 + o[2] ** 2;
      // How far the ray passes from the sphere's centre.
      const miss = Math.sqrt(Math.max(0, o2 - b * b));
      const hit = depth(col, row)[3] === 1;
      if (hit !== (normals(col, row)[3] === 1)) {
        throw new Error(`pixel ${col},${row}: the two views disagree on whether it is surface`);
      }
      // Within a cell of the outline either answer is right.
      if (miss > R + 1) {
        if (hit) throw new Error(`pixel ${col},${row}: surface drawn ${miss - R} cells outside`);
        offSphere++;
      } else if (miss < R - 1) {
        if (!hit) throw new Error(`pixel ${col},${row}: no surface ${R - miss} cells inside`);
        onSphere++;
        const t = -b - Math.sqrt(b * b - o2 + R * R);
        const drawn = near + (1 - depth(col, row)[0]) * (far - near);
        worstDepth = Math.max(worstDepth, Math.abs(drawn - t));
        const [r, g, bl] = normals(col, row);
        const along = [0, 1, 2].reduce(
          (s, k) => s + (2 * [r, g, bl][k] - 1) * (o[k] + t * d[k]) / R,
          0,
        );
        worstNormal = Math.min(worstNormal, along);
      }
    }
  }
  if (onSphere < 150 || offSphere < 1000) {
    throw new Error(`the sphere fills the wrong share of the picture: ${onSphere} pixels on it`);
  }
  panels.forEach(({ covered, below }, k) => {
    const where = `with ${covered} covered and ${below} below`;
    let drawn = 0;
    for (let row = 0; row < size; row++) {
      for (let col = 0; col < narrow; col++) {
        const x = (col + 0.5) / narrow * 2 - 1, y = 1 - (row + 0.5) / size * 2;
        const { origin, direction: d } = rayThrough(camera, x, y, narrow / size, covered, below);
        const o = origin.map((v) => v - centre);
        const b = o[0] * d[0] + o[1] * d[1] + o[2] * d[2];
        const miss = Math.sqrt(Math.max(0, o[0] ** 2 + o[1] ** 2 + o[2] ** 2 - b * b));
        const hit = pictures[k](col, row)[3] === 1;
        if (hit) drawn++;
        if (Math.abs(miss - R) > 1 && hit !== (miss < R)) {
          throw new Error(`${where}, pixel ${col},${row}: the sphere is drawn out of place`);
        }
      }
    }
    if (drawn < 60) throw new Error(`only ${drawn} pixels of sphere ${where}`);
  });
  if (worstDepth > 0.1) throw new Error(`depth off by ${worstDepth} cells, expected under 0.1`);
  // 0.999: within 2.6 degrees of the radius.
  if (worstNormal < 0.999) {
    throw new Error(`a surface direction has cosine ${worstNormal} with the radius, expected 1`);
  }
});

/**
 * The color the glass view should draw for a ray that meets nothing: the studio photograph in
 * the ray's direction, worked out here from the photograph's file as src/render/studio.wgsl does
 * it (the turn, the mapping, the exposure, the PBR Neutral tone mapper, the sRGB curve).
 * @returns {Promise<(d: number[]) => number[]>} red, green and blue for a unit direction
 */
async function studioBackdrop() {
  const wgsl = await Deno.readTextFile(new URL("../src/render/studio.wgsl", import.meta.url));
  const constant = (/** @type {string} */ name) => {
    const found = wgsl.match(new RegExp(`const ${name}: f32 = ([0-9.]+);`));
    if (!found) throw new Error(`studio.wgsl has no ${name}`);
    return Number(found[1]);
  };
  const exposure = constant("EXPOSURE"), turn = constant("STUDIO_TURN");
  const js = await Deno.readTextFile(new URL("../src/render/surface.js", import.meta.url));
  const file = js.match(/const STUDIO_FILE = "([^"]+)";/);
  if (!file) throw new Error("surface.js names no studio photograph");
  const bytes = await Deno.readFile(new URL(`../src/render/${file[1]}`, import.meta.url));
  const texels = new Float16Array(bytes.buffer);
  const width = 2048, height = 1024;
  if (texels.length !== width * height * 4) throw new Error(`${file[1]} is not ${width} wide`);
  const srgb = (/** @type {number} */ c) =>
    c <= 0.0031308 ? 12.92 * c : 1.055 * Math.max(c, 0) ** (1 / 2.4) - 0.055;
  return (d) => {
    const c = Math.cos(turn), s = Math.sin(turn);
    const p = [c * d[0] + s * d[1], d[2], s * d[0] - c * d[1]];
    // The texture is sampled between texel centres, repeating across and held at top and bottom.
    const x = (0.5 + Math.atan2(p[0], -p[2]) / (2 * Math.PI)) * width - 0.5;
    const y = Math.acos(Math.min(1, Math.max(-1, p[1]))) / Math.PI * height - 0.5;
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const texel = (/** @type {number} */ col, /** @type {number} */ row, /** @type {number} */ k) =>
      texels[
        (Math.min(height - 1, Math.max(0, row)) * width + ((col % width) + width) % width) * 4 + k
      ];
    let color = [0, 1, 2].map((k) => {
      const top = texel(x0, y0, k) + (x - x0) * (texel(x0 + 1, y0, k) - texel(x0, y0, k));
      const low = texel(x0, y0 + 1, k) +
        (x - x0) * (texel(x0 + 1, y0 + 1, k) - texel(x0, y0 + 1, k));
      return Math.max(0, top + (y - y0) * (low - top)) * exposure;
    });
    // pbr_neutral, as studio.wgsl has it. Under the dusk sky this picture's backdrop stays in
    // its plain middle range: neither the dark end nor the roll-off towards white is tried.
    const least = Math.min(...color);
    const offset = least < 0.08 ? least - 6.25 * least * least : 0.04;
    color = color.map((v) => v - offset);
    const peak = Math.max(...color);
    if (peak >= 0.76) {
      const newPeak = 1 - 0.24 * 0.24 / (peak + 0.24 - 0.76);
      const g = 1 - 1 / (0.15 * (peak - newPeak) + 1);
      color = color.map((v) => v * newPeak / peak).map((v) => v + (newPeak - v) * g);
    }
    return color.map((v) => srgb(Math.min(1, Math.max(0, v))));
  };
}

Deno.test("light bends into a sphere of liquid as Snell's law says, and the glass view draws the studio photograph behind it", async () => {
  // The reference is exact: a ray meeting a sphere of radius R at angle i to the radius bends to
  // angle r, with sin i = n sin r (Snell), and then runs 2 R cos r through the sphere.
  const { device } = await openGpu();
  const n = 48, R = 14, centre = n / 2;
  const { dims, renderer, end } = await sphereRenderer(device, n, R);
  const camera = orbit(cameraFor(dims), 0.7, 0.3);
  const size = 64;
  const thickness = await picture(
    device,
    size,
    size,
    (t) => renderer.draw(t, camera, "thickness", 1),
  );
  const glass = await picture(device, size, size, (t) => renderer.draw(t, camera, "glass", 1));
  end();
  device.destroy();
  const backdrop = await studioBackdrop();

  const diagonal = Math.hypot(n, n, n);
  let onSphere = 0, worst = 0, behind = 0, worstBackdrop = 0;
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const { origin, direction: d } = rayThrough(
        camera,
        (col + 0.5) / size * 2 - 1,
        1 - (row + 0.5) / size * 2,
        1,
      );
      const o = origin.map((v) => v - centre);
      const b = o[0] * d[0] + o[1] * d[1] + o[2] * d[2];
      const miss = Math.sqrt(Math.max(0, o[0] ** 2 + o[1] ** 2 + o[2] ** 2 - b * b));
      const color = glass(col, row);
      if (!color.every((v) => v >= 0 && v <= 1)) {
        throw new Error(`pixel ${col},${row}: the glass view drew ${[...color]}, not a color`);
      }
      // The box's outline is drawn over the backdrop, so compare only rays that miss the box.
      if (miss > 0.5 * diagonal) {
        behind++;
        backdrop(d).forEach((v, k) => {
          worstBackdrop = Math.max(worstBackdrop, Math.abs(color[k] - v));
        });
      }
      // Near the outline the ray grazes the surface, where a small error in the surface's
      // direction moves the path most: leave the outermost two cells out.
      if (miss < R - 2) {
        onSphere++;
        const sinInside = miss / R / REFRACTIVE_INDEX;
        const expected = 2 * R * Math.sqrt(1 - sinInside ** 2);
        worst = Math.max(worst, Math.abs(thickness(col, row)[0] * diagonal - expected));
      }
    }
  }
  if (onSphere < 100 || behind < 100) {
    throw new Error(
      `the sphere fills the wrong share of the picture: ${onSphere} pixels on it, ${behind} past the box`,
    );
  }
  // Measured 0.0002, over 812 pixels: the GPU blends the photograph's pixels a little coarser.
  if (worstBackdrop > 0.01) {
    throw new Error(`the backdrop is off the photograph by ${worstBackdrop}, expected under 0.01`);
  }
  // Measured 0.13: the surface is placed within 0.1 cells at each end of the path.
  if (worst > 0.2) {
    throw new Error(`a path through the sphere is off by ${worst} cells, expected under 0.2`);
  }
});

/**
 * The path a ray from outside runs through liquid filling a box of edge n, cut flat at its faces,
 * before it meets one of some spheres of gas, against a reference that is exact: the ray bends at
 * the face it enters by (sin i = n sin r) and then runs straight to a sphere of radius R, which
 * it meets after -b - sqrt(b² - |o - c|² + R²), with b = (o - c)·d; missing them all, it runs on
 * to the face it leaves by. The thickness view carries that distance. Null where the answer is in
 * doubt: a ray that misses the box, enters within two cells of its edges, or passes within two
 * cells of a sphere's outline.
 * @param {number[]} origin @param {number[]} d the ray
 * @param {number} n
 * @param {ReadonlyArray<{ centre: number[], R: number }>} spheres
 * @returns {{ path: number, sphere: number } | null} sphere: the one met first, -1 for none
 */
function pathToGas(origin, d, n, spheres) {
  // Where the ray enters the box, and by which face.
  let tIn = -Infinity, tOut = Infinity, face = 0;
  for (let k = 0; k < 3; k++) {
    const a = (0 - origin[k]) / d[k], b = (n - origin[k]) / d[k];
    if (Math.min(a, b) > tIn) [tIn, face] = [Math.min(a, b), k];
    tOut = Math.min(tOut, Math.max(a, b));
  }
  if (tIn >= tOut) return null;
  const at = origin.map((v, k) => v + tIn * d[k]);
  if (at.some((v, k) => k !== face && (v < 2 || v > n - 2))) return null;
  // Snell at a flat face: the part along the face shrinks by the index, the rest makes up unit
  // length.
  const bent = d.map((v) => v / REFRACTIVE_INDEX);
  bent[face] = Math.sign(d[face]) *
    Math.sqrt(1 - (bent[0] ** 2 + bent[1] ** 2 + bent[2] ** 2 - bent[face] ** 2));
  let path = Math.min(...bent.map((v, k) => Math.max((0 - at[k]) / v, (n - at[k]) / v)));
  let sphere = -1;
  for (const [s, { centre, R }] of spheres.entries()) {
    const o = at.map((v, k) => v - centre[k]);
    const b = o[0] * bent[0] + o[1] * bent[1] + o[2] * bent[2];
    const miss = Math.sqrt(Math.max(0, o[0] ** 2 + o[1] ** 2 + o[2] ** 2 - b * b));
    // Near a sphere's outline either answer is right.
    if (Math.abs(miss - R) < 2) return null;
    const t = -b - Math.sqrt(R * R - miss * miss);
    if (miss < R && t < path) [path, sphere] = [t, s];
  }
  return { path, sphere };
}

/**
 * A bubble inside liquid that fills the box, drawn where `pathToGas` puts it.
 * @param {"bubble" | "particle"} kind a bubble of the field, or a particle bubble
 */
async function bubbleInLiquid(kind) {
  const { device } = await openGpu();
  const n = 48, R = 12, centre = n / 2;
  const { dims, renderer, end } = await sphereRenderer(device, n, R, kind);
  const camera = orbit(cameraFor(dims), 0.7, 0.3);
  const size = 64;
  const thickness = await picture(
    device,
    size,
    size,
    (t) => renderer.draw(t, camera, "thickness", 1),
  );
  const glass = await picture(device, size, size, (t) => renderer.draw(t, camera, "glass", 1));
  end();
  device.destroy();

  const diagonal = Math.hypot(n, n, n);
  const spheres = [{ centre: [centre, centre, centre], R }];
  let onBubble = 0, past = 0, worst = 0;
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      if (!glass(col, row).every((v) => v >= 0 && v <= 1)) {
        throw new Error(`pixel ${col},${row}: the glass view drew ${[...glass(col, row)]}`);
      }
      const { origin, direction } = pixelRay(camera, size, col, row);
      const expected = pathToGas(origin, direction, n, spheres);
      if (!expected) continue;
      if (expected.sphere >= 0) onBubble++;
      else past++;
      worst = Math.max(worst, Math.abs(thickness(col, row)[0] * diagonal - expected.path));
    }
  }
  if (onBubble < 100 || past < 100) {
    throw new Error(`too few rays to judge by: ${onBubble} meet the bubble, ${past} pass it`);
  }
  if (worst > 0.2) {
    throw new Error(`a path to the bubble is off by ${worst} cells, expected under 0.2`);
  }
}

Deno.test("a vapor bubble inside liquid is drawn where geometry puts it, seen through the liquid's flat face as Snell's law bends the light", async () => {
  await bubbleInLiquid("bubble");
});

Deno.test("a particle bubble inside liquid is drawn where geometry puts it, as a bubble of the field is", async () => {
  await bubbleInLiquid("particle");
});

Deno.test("a particle bubble that reaches the liquid's face is gas from the face on, not liquid over a hidden bubble", async () => {
  // Liquid fills the box and is cut flat at its top face; the bubble's centre is 4 cells under
  // that face, so the face cuts the sphere in a circle of radius sqrt(R² - 4²). A ray from above
  // that enters inside the circle is in the bubble at once and runs through no liquid: the
  // thickness view draws 0 there. One that enters outside it runs through liquid first.
  const { device } = await openGpu();
  const n = 48, R = 12, under = 4;
  const { dims, renderer, end } = await sphereRenderer(device, n, R, "particle", n / 2 - under);
  const camera = orbit(cameraFor(dims), 0.7, 1);
  const size = 64;
  const thickness = await picture(
    device,
    size,
    size,
    (t) => renderer.draw(t, camera, "thickness", 1),
  );
  end();
  device.destroy();
  const circle = Math.sqrt(R * R - under * under);
  let inBubble = 0, inLiquid = 0;
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const { origin, direction: d } = pixelRay(camera, size, col, row);
      // Rays that come in by the top face, away from its edges.
      const t = (n - origin[2]) / d[2];
      const [x, y] = [origin[0] + t * d[0], origin[1] + t * d[1]];
      if (!(d[2] < 0 && Math.min(x, y) > 2 && Math.max(x, y) < n - 2)) continue;
      const fromAxis = Math.hypot(x - n / 2, y - n / 2);
      const [path, , , alpha] = thickness(col, row);
      if (fromAxis < circle - 1) {
        inBubble++;
        if (path !== 0 || alpha !== 1) {
          throw new Error(`pixel ${col},${row} enters the bubble but shows ${path} of liquid`);
        }
      } else if (fromAxis > circle + 1) {
        inLiquid++;
        if (!(path > 0)) throw new Error(`pixel ${col},${row} enters liquid but shows none`);
      }
    }
  }
  if (inBubble < 50 || inLiquid < 50) {
    throw new Error(`too few rays to judge by: ${inBubble} into the bubble, ${inLiquid} beside it`);
  }
});

Deno.test("particle bubbles in any of the simulation's slots, among empty ones, are each drawn where geometry puts them", async () => {
  // The renderer gathers the live bubbles into a list once a picture: one in the first slot, one
  // in the middle and one in the last, of 64, must all be drawn, each where it is.
  const { device } = await openGpu();
  const n = 48, size = 128;
  const dims = { nx: n, ny: n, nz: n };
  const field = new Float32Array(4 * n ** 3);
  for (let i = 0; i < n ** 3; i++) field[4 * i + 3] = 6.5;
  const density = device.createBuffer({
    size: field.byteLength,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(density, 0, field);
  const spheres = [
    { slot: 0, centre: [16, 16, 18], R: 7 },
    { slot: 31, centre: [32, 18, 30], R: 7 },
    { slot: 63, centre: [18, 32, 32], R: 5 },
  ];
  const slots = new Float32Array(64 * 8);
  // The simulation's positions put a cell's centre at whole numbers, half a cell from the
  // field's.
  for (const { slot, centre, R } of spheres) {
    slots.set([...centre.map((v) => v - 0.5), R], 8 * slot);
  }
  const bubbles = device.createBuffer({
    size: slots.byteLength,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(bubbles, 0, slots);
  const renderer = await createSurfaceRenderer(device, {
    dims,
    density,
    threshold: 3.44,
    format: "rgba32float",
    bubbles: () => bubbles,
  });
  const camera = orbit(cameraFor(dims), 0.7, 0.3);
  const thickness = await picture(
    device,
    size,
    size,
    (t) => renderer.draw(t, camera, "thickness", 1),
  );
  renderer.destroy();
  density.destroy();
  bubbles.destroy();
  device.destroy();

  const diagonal = Math.hypot(n, n, n);
  const met = spheres.map(() => 0);
  let worst = 0;
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const { origin, direction } = pixelRay(camera, size, col, row);
      const expected = pathToGas(origin, direction, n, spheres);
      if (!expected) continue;
      if (expected.sphere >= 0) met[expected.sphere]++;
      worst = Math.max(worst, Math.abs(thickness(col, row)[0] * diagonal - expected.path));
    }
  }
  if (met.some((m) => m < 30)) {
    throw new Error(`too few rays to judge by: ${met.join(", ")} meet each bubble`);
  }
  if (worst > 0.2) {
    throw new Error(`a path to a bubble is off by ${worst} cells, expected under 0.2`);
  }
});

Deno.test("the droplet scene starts stretched, pulls itself round, and is drawn where the simulated field has its surface", async () => {
  // Takes a few seconds: 4,000 steps of the 96³ box, enough for the blob's one damped swing
  // (period about 2,200 steps and decay time about 1,000 at viscosity 0.1, by Rayleigh's and
  // Lamb's formulas for a drop's lowest mode).
  const gpu = await openGpu();
  const scene = await startDroplet(gpu);
  const view = await createView(scene, "rgba32float");
  // From the side: x across the picture, z up, looking along y.
  orbitView(view, -Math.PI / 2 - view.camera.azimuth, -view.camera.elevation);
  setViewMode(view, "depth");
  // An odd size, so the middle pixel's ray runs through the box's centre.
  const size = 97, middle = 48;
  const look = () => picture(gpu.device, size, size, (t) => drawView(view, t, size, size));
  /** @param {(col: number, row: number) => Float32Array} pixels @returns {number} */
  const widthOverHeight = (pixels) => {
    let across = 0, upward = 0;
    for (let k = 0; k < size; k++) {
      across += pixels(k, middle)[3];
      upward += pixels(middle, k)[3];
    }
    return across / upward;
  };

  const atStart = widthOverHeight(await look());
  stepDroplet(scene, 4000);
  const settled = await look();
  const flow = await readFloats(gpu.device, scene.density);
  const { camera } = view;
  const dims = scene.lattice.dims;
  endView(view);
  endDroplet(scene);
  gpu.device.destroy();

  // The ellipsoid is stretch^1.5 times longer than wide; the picture should show most of that.
  if (!(atStart > 0.8 * DROPLET_STRETCH ** 1.5)) {
    throw new Error(`at the start the blob is drawn ${atStart} times wider than tall`);
  }
  const ratio = widthOverHeight(settled);
  if (!(Math.abs(ratio - 1) < 0.1)) {
    throw new Error(
      `after settling the droplet is drawn ${ratio} times wider than tall, not round`,
    );
  }

  // The surface in the field itself, along the middle pixel's ray: the box's centre line lies
  // between four columns of cells, so average them, then find the crossing along y.
  const c = dims.nx / 2;
  const rhoAt = (/** @type {number} */ y) => {
    let sum = 0;
    for (const x of [c - 1, c]) {
      for (const z of [c - 1, c]) sum += flow[4 * (x + dims.nx * (y + dims.ny * z)) + 3];
    }
    return sum / 4;
  };
  let surfaceY = NaN;
  for (let y = 0; y < c; y++) {
    const a = rhoAt(y), b = rhoAt(y + 1);
    if (a < scene.surfaceDensity && b >= scene.surfaceDensity) {
      // Cell y's value sits at y + 0.5.
      surfaceY = y + 0.5 + (scene.surfaceDensity - a) / (b - a);
      break;
    }
  }
  if (!Number.isFinite(surfaceY)) {
    throw new Error("the simulated field has no surface: it blew up or evaporated");
  }
  const { near, far } = depthRange(camera, dims);
  const drawn = near + (1 - settled(middle, middle)[0]) * (far - near);
  // The camera sits `distance` before the centre, on the y axis.
  const expected = camera.distance - (c - surfaceY);
  if (!(Math.abs(drawn - expected) < 0.05)) {
    throw new Error(
      `the surface is drawn ${drawn} cells from the camera; the field has it at ${expected}`,
    );
  }
});

Deno.test("a droplet on a floor spreads wider and sits lower the smaller the floor's contact angle", async () => {
  // Takes a few seconds: 3,000 steps of the 96 × 96 × 48 floor scene at each angle the app offers,
  // enough for each droplet to have spread or beaded up most of the way from its start.
  const gpu = await openGpu();
  /** @type {Array<{ angle: number, footprint: number, height: number }>} */
  const seen = [];
  for (const angle of FLOOR_ANGLES) {
    const scene = await startDroplet(gpu, { contactAngle: angle });
    stepDroplet(scene, 3000);
    const flow = await readFloats(gpu.device, scene.density);
    const { nx, ny, nz } = scene.lattice.dims;
    endDroplet(scene);
    /** @param {number} x @param {number} y @param {number} z */
    const liquid = (x, y, z) => flow[4 * (x + nx * (y + ny * z)) + 3] > scene.surfaceDensity;
    // Cells of liquid in the first fluid layer above the floor (z = 2), and the liquid's top over
    // the middle of the floor.
    let footprint = 0, height = 0;
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) if (liquid(x, y, 2)) footprint++;
    for (let z = 2; z < nz; z++) if (liquid(nx / 2, ny / 2, z)) height = z;
    seen.push({ angle, footprint, height });
  }
  gpu.device.destroy();
  for (let k = 1; k < seen.length; k++) {
    const flatter = seen[k - 1], taller = seen[k];
    if (!(flatter.footprint > taller.footprint && flatter.height < taller.height)) {
      throw new Error(
        `at ${flatter.angle}° the droplet covers ${flatter.footprint} cells of floor and is ` +
          `${flatter.height} tall; at ${taller.angle}°, ${taller.footprint} and ${taller.height}: ` +
          "expected the smaller angle wider and lower",
      );
    }
  }
});

/**
 * A push the pushed scene's droplet slides at only without a headwind: pushed by buoyancy from the
 * fluid's mean density, the vapor blows back past it and it holds to 1.7 times Furmidge's force
 * (docs/validation/hysteresis.md, step 5f).
 */
const FREED_PUSH = 1.5;

Deno.test("the pushed scene's droplet holds still unpushed and slides along the floor when pushed hardest", async () => {
  // Takes a few seconds: the scene settles 8,000 steps of the 96 × 96 × 48 floor scene, then runs
  // 3,000 steps unpushed, 4,000 at FREED_PUSH and 4,000 at the page's largest push, MAX_PUSH times
  // Furmidge's force, which the hysteresis suite (docs/validation/hysteresis.md) saw slide at 3
  // cells a thousand steps or more.
  const gpu = await openGpu();
  const scene = await startDroplet(gpu, { pushed: true });
  const { nx, ny, nz } = scene.lattice.dims;
  /** The liquid's middle along x, a circular mean as the box wraps round. */
  const middle = async () => {
    const flow = await readFloats(gpu.device, scene.density);
    let cos = 0, sin = 0;
    for (let z = 2; z < nz; z++) {
      for (let y = 0; y < ny; y++) {
        for (let x = 0; x < nx; x++) {
          if (flow[4 * (x + nx * (y + ny * z)) + 3] <= scene.surfaceDensity) continue;
          cos += Math.cos(2 * Math.PI * x / nx);
          sin += Math.sin(2 * Math.PI * x / nx);
        }
      }
    }
    return Math.atan2(sin, cos) * nx / (2 * Math.PI);
  };
  /** @param {number} a @param {number} b distance along x, the short way round */
  const apart = (a, b) => Math.abs(b - a - nx * Math.round((b - a) / nx));
  const start = await middle();
  stepDroplet(scene, 3000);
  const still = apart(start, await middle());
  /**
   * How far the droplet moves in 4,000 steps at a push: in steps of 1,000, so it moves less than
   * half the box between looks.
   * @param {number} push
   */
  const movedAt = async (push) => {
    setPush(scene, push);
    let moved = 0, last = await middle();
    for (let k = 0; k < 4; k++) {
      stepDroplet(scene, 1000);
      const here = await middle();
      moved += apart(last, here);
      last = here;
    }
    return moved;
  };
  const freed = await movedAt(FREED_PUSH);
  const moved = await movedAt(MAX_PUSH);
  endDroplet(scene);
  gpu.device.destroy();
  if (!(still < 0.5)) throw new Error(`unpushed, the droplet moved ${still} cells`);
  // From the mean the droplet leans about 5 cells at this push and stops.
  if (!(freed > 9)) throw new Error(`pushed at ${FREED_PUSH}×, it moved only ${freed} cells`);
  if (!(moved > 5)) throw new Error(`pushed at ${MAX_PUSH}×, it moved only ${moved} cells`);
});

Deno.test("a metal wall is drawn where the simulation's bounce-back puts it, halfway between the last fluid cell and the first solid one, facing out", async () => {
  // Metal fills the cells below z = 10, so the fluid's first cell is z = 10, whose centre sits at
  // 10.5, and the wall lies at z = 10 exactly: a ray from above meets it at (10 - o_z) / d_z.
  const { device } = await openGpu();
  const n = 32, top = 10;
  const { dims, renderer, end } = await wallRenderer(
    device,
    n,
    (_x, _y, z) => z < top ? MATERIAL.metal : MATERIAL.fluid,
  );
  const camera = orbit(cameraFor(dims), 0.4, 0.6);
  const size = 64;
  const depth = await picture(device, size, size, (t) => renderer.draw(t, camera, "depth", 1));
  const normals = await picture(device, size, size, (t) => renderer.draw(t, camera, "normals", 1));
  end();
  device.destroy();

  const { near, far } = depthRange(camera, dims);
  let onTop = 0, worstDepth = 0, worstNormal = 1;
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const { origin: o, direction: d } = pixelRay(camera, size, col, row);
      if (d[2] >= 0) continue;
      const t = (top - o[2]) / d[2];
      const x = o[0] + t * d[0], y = o[1] + t * d[1];
      // Leave out a cell round the edges, where the ray may meet the box's side face instead.
      if (!(x > 1 && x < n - 1 && y > 1 && y < n - 1)) continue;
      if (depth(col, row)[3] !== 1) throw new Error(`pixel ${col},${row}: no wall drawn`);
      onTop++;
      const drawn = near + (1 - depth(col, row)[0]) * (far - near);
      worstDepth = Math.max(worstDepth, Math.abs(drawn - t));
      worstNormal = Math.min(worstNormal, 2 * normals(col, row)[2] - 1);
    }
  }
  if (onTop < 600) throw new Error(`only ${onTop} pixels look at the wall's top`);
  if (worstDepth > 0.05) throw new Error(`the wall is drawn ${worstDepth} cells off, expected 0`);
  if (worstNormal < 0.9999) {
    throw new Error(`the wall's direction has cosine ${worstNormal} with straight up, expected 1`);
  }
});

Deno.test("light leaves a flat glass slab parallel to how it came in, and bounces off flat metal as off a mirror", async () => {
  // A glass slab from z = 12 to 16 over a metal floor below z = 4. A ray from above bends into
  // the glass and back out parallel, mirrors off the metal, and passes the glass again on its
  // way up: it leaves heading (dx, dy, -dz), whatever the glass's index. The path is worked out
  // on the CPU by Snell's law, to keep only rays that stay clear of the box's sides.
  const { device } = await openGpu();
  const n = 32, glassLow = 12, glassHigh = 16, metalTop = 4;
  const { dims, renderer, end } = await wallRenderer(
    device,
    n,
    (_x, _y, z) =>
      z < metalTop
        ? MATERIAL.metal
        : z >= glassLow && z < glassHigh
        ? MATERIAL.glass
        : MATERIAL.fluid,
  );
  const camera = orbit(cameraFor(dims), 0.4, 0.6);
  const size = 64;
  const rays = await picture(device, size, size, (t) => renderer.draw(t, camera, "rays", 1));
  end();
  device.destroy();

  let checked = 0, worst = 1;
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const { origin: o, direction: d } = pixelRay(camera, size, col, row);
      if (d[2] >= 0) continue;
      // Horizontal distance the ray covers per cell of height, in vapor and in glass.
      const across = Math.hypot(d[0], d[1]);
      const inVapor = across / -d[2];
      const sinGlass = across / GLASS_INDEX;
      const inGlass = sinGlass / Math.sqrt(1 - sinGlass ** 2);
      // Where it meets the top of the glass, and where it is back there after the mirror.
      const t = (glassHigh - o[2]) / d[2];
      const start = [o[0] + t * d[0], o[1] + t * d[1]];
      const reach = 2 * ((glassHigh - glassLow) * inGlass + (glassLow - metalTop) * inVapor);
      const back = [start[0] + reach * d[0] / across, start[1] + reach * d[1] / across];
      if (![...start, ...back].every((v) => v > 1 && v < n - 1)) continue;
      const pixel = rays(col, row);
      if (pixel[3] !== 1) throw new Error(`pixel ${col},${row}: the ray met nothing`);
      const left = [0, 1, 2].map((k) => 2 * pixel[k] - 1);
      worst = Math.min(worst, left[0] * d[0] + left[1] * d[1] - left[2] * d[2]);
      checked++;
    }
  }
  if (checked < 300) throw new Error(`only ${checked} rays stay clear of the box's sides`);
  if (worst < 0.9995) {
    throw new Error(`a ray left at cosine ${worst} to the mirror image of its start, expected 1`);
  }
});

Deno.test("the droplets in the glass column cling to the glass under gravity, are drawn meeting it inside its window, and slide down at the largest gravity", async () => {
  // Takes a few seconds: the 64 × 64 × 112 column settles 4,000 steps, then runs 3,000 at Furmidge's
  // weight, where a single droplet clings (docs/validation/clinging-droplet.md), and 4,000 at the
  // page's largest gravity, where it slid 50 cells or more in that time when the scene was built.
  const gpu = await openGpu();
  const scene = await startDroplet(gpu, { column: true });
  const { nx, ny, nz } = scene.lattice.dims;
  const first = COLUMN_DROPLETS[0];
  /** The density field, and the height of the liquid's middle in the first droplet's half. */
  const look = async () => {
    const flow = await readFloats(gpu.device, scene.density);
    let liquid = 0, height = 0;
    for (let z = 0; z < nz; z++) {
      for (let y = 0; y < ny; y++) {
        for (let x = 0; x < nx / 2; x++) {
          if (flow[4 * (x + nx * (y + ny * z)) + 3] <= scene.surfaceDensity) continue;
          liquid++;
          height += z;
        }
      }
    }
    return { flow, height: height / liquid };
  };
  const start = await look();
  for (const { at, normal } of COLUMN_DROPLETS) {
    // The first fluid cell off the wall, under the droplet's middle.
    const [x, y, z] = at.map((v, k) => Math.floor(v + 0.5 * normal[k]));
    const rho = start.flow[4 * (x + nx * (y + ny * z)) + 3];
    if (!(rho > scene.surfaceDensity)) {
      throw new Error(`no liquid at ${x},${y},${z}, where a droplet clings: density ${rho}`);
    }
  }

  setColumnGravity(scene, 1);
  stepDroplet(scene, 3000);
  const clinging = await look();
  // From the side, through the glass: x across the picture, z up, looking along y.
  const view = await createView(scene, "rgba32float");
  orbitView(view, -Math.PI / 2 - view.camera.azimuth, -view.camera.elevation);
  const size = 257;
  const draw = (/** @type {string} */ mode) => {
    setViewMode(view, mode);
    return picture(gpu.device, size, size, (t) => drawView(view, t, size, size));
  };
  const depth = await draw("depth");
  const normals = await draw("normals");
  const { camera } = view;
  endView(view);

  setColumnGravity(scene, MAX_GRAVITY);
  stepDroplet(scene, 4000);
  const sliding = await look();
  endDroplet(scene);
  gpu.device.destroy();

  const sagged = start.height - clinging.height;
  if (!(sagged < 5)) {
    throw new Error(`at Furmidge's weight the droplet moved ${sagged} cells down: it should cling`);
  }
  const fell = clinging.height - sliding.height;
  if (!(fell > 20)) {
    throw new Error(`at ${MAX_GRAVITY}× Furmidge's weight the droplet fell only ${fell} cells`);
  }

  // Where the first droplet's surface is drawn within a cell and a half of its wall, its
  // direction: the angle it makes with the wall's own direction is the angle the liquid is drawn
  // meeting the glass at, which should lie in the glass's window, give or take 5°. A field that
  // left vapor or nothing in the wall's cells would draw the liquid curling along the glass.
  const wallAt = first.at[0] + 0.5;
  const { near, far } = depthRange(camera, scene.lattice.dims);
  const limit = Math.cos((GLASS_WINDOW.receding - 5) * Math.PI / 180);
  let checked = 0, worst = 0;
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      if (depth(col, row)[3] !== 1) continue;
      const { origin: o, direction: d } = pixelRay(camera, size, col, row);
      const t = near + (1 - depth(col, row)[0]) * (far - near);
      const x = o[0] + t * d[0], z = o[2] + t * d[2];
      // Clear of the wall's own surface, and of the block and the floor below.
      if (!(x > wallAt + 0.3 && x < wallAt + 1.5 && Math.abs(z - clinging.height) < 30)) continue;
      checked++;
      worst = Math.max(worst, Math.abs(2 * normals(col, row)[0] - 1));
    }
  }
  if (checked < 40) throw new Error(`only ${checked} pixels show the droplet next to its wall`);
  if (!(worst < limit)) {
    throw new Error(
      `next to the glass the surface's direction has cosine ${worst} with the wall's, ` +
        `expected below ${limit}: inside the glass's window`,
    );
  }
});

Deno.test("light through warm liquid bends towards the cooler side, by the change in refractive index the temperature makes", async () => {
  // A box full of liquid, hot (HOT degrees) where x < 10, cooling evenly to boiling by x = 22,
  // and at boiling beyond. Only x changes the index, so inside the liquid n d_y and n d_z keep
  // their values along the ray (the ray equation, d(n d)/ds = grad n), and at the box's faces the
  // components along the face of n d carry across (Snell's law). A ray from above that enters on
  // the hot side and leaves through the floor on the cool side then leaves with d_y as it came,
  // and d_x^2 = d0_x^2 + n_cool^2 - n_hot^2, whatever its path between: larger, since warm liquid
  // has the lower index. Without the shimmer d_x would be d0_x.
  const { device } = await openGpu();
  const n = 32, HOT = 12, rampFrom = 10, rampTo = 22;
  const dims = { nx: n, ny: n, nz: n };
  const field = new Float32Array(4 * n ** 3).fill(6.5);
  const warmth = new Float32Array(n ** 3);
  for (let k = 0; k < n ** 3; k++) {
    const x = k % n + 0.5;
    warmth[k] = HOT * Math.min(1, Math.max(0, (rampTo - x) / (rampTo - rampFrom)));
  }
  /** @param {Float32Array} data */
  const buffer = (data) => {
    const b = device.createBuffer({
      size: data.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(b, 0, data);
    return b;
  };
  const density = buffer(field), temperature = buffer(warmth);
  const renderer = await createSurfaceRenderer(device, {
    dims,
    density,
    threshold: 3.44,
    format: "rgba32float",
    temperature: () => temperature,
  });
  // Looking along +x and down at 45 degrees.
  const start = cameraFor(dims);
  const camera = orbit(start, Math.PI - start.azimuth, 0.8 - start.elevation);
  const size = 96;
  const rays = await picture(device, size, size, (t) => renderer.draw(t, camera, "rays", 1));
  renderer.destroy();
  density.destroy();
  temperature.destroy();
  device.destroy();

  const nHot = REFRACTIVE_INDEX + INDEX_PER_DEGREE * HOT;
  let checked = 0, worst = 0, smallestTurn = 1;
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const { origin: o, direction: d } = pixelRay(camera, size, col, row);
      if (d[2] >= 0) continue;
      // Where it enters the top face, and, straight on at the hot side's index, the floor: only
      // rays well inside the hot side going in and the cool side coming out, clear of the sides.
      const t = (n - o[2]) / d[2];
      const top = [o[0] + t * d[0], o[1] + t * d[1]];
      const dzInside = Math.sqrt(nHot ** 2 - d[0] ** 2 - d[1] ** 2) / nHot;
      const floor = [top[0] + n * d[0] / nHot / dzInside, top[1] + n * d[1] / nHot / dzInside];
      if (!(top[0] > 2 && top[0] < rampFrom - 2 && floor[0] > rampTo + 3 && floor[0] < n - 2)) {
        continue;
      }
      if (![top[1], floor[1]].every((v) => v > 2 && v < n - 2)) continue;
      const pixel = rays(col, row);
      if (pixel[3] !== 1) throw new Error(`pixel ${col},${row}: the ray met nothing`);
      const left = [0, 1, 2].map((k) => 2 * pixel[k] - 1);
      const dx = Math.sqrt(d[0] ** 2 + REFRACTIVE_INDEX ** 2 - nHot ** 2);
      worst = Math.max(worst, Math.abs(left[0] - dx) / (dx - d[0]), Math.abs(left[1] - d[1]));
      smallestTurn = Math.min(smallestTurn, dx - d[0]);
      checked++;
    }
  }
  if (checked < 100) throw new Error(`only ${checked} rays cross from the hot side to the cool`);
  if (smallestTurn < 0.02) {
    throw new Error(`the expected bend, ${smallestTurn}, is too small to test`);
  }
  // The ray is bent a leg at a time, and the half floats hold the temperature to about 0.01
  // degree: a tenth of the turn, and 0.01 across it, is allowed.
  if (worst > 0.1) {
    throw new Error(`a ray left ${worst} of its turn (or of d_y) away from the exact direction`);
  }
});

Deno.test("the hot plate glows red, brighter and more orange the hotter it is, and not at all when off", async () => {
  // A metal floor seen from above, drawn in the glass view with the plate at each temperature.
  const { device } = await openGpu();
  const n = 24;
  let plate = 0;
  const dims = { nx: n, ny: n, nz: n };
  const materials = new Uint8Array(n ** 3);
  for (let k = 0; k < n * n * 4; k++) materials[k] = MATERIAL.metal;
  const field = new Float32Array(4 * n ** 3);
  for (let k = n * n * 4; k < n ** 3; k++) field[4 * k + 3] = 0.38;
  const density = device.createBuffer({
    size: field.byteLength,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(density, 0, field);
  const glowing = await createSurfaceRenderer(device, {
    dims,
    density,
    threshold: 3.44,
    format: "rgba32float",
    materials,
    plate: () => plate,
  });
  const plain = await createSurfaceRenderer(device, {
    dims,
    density,
    threshold: 3.44,
    format: "rgba32float",
    materials,
  });
  const start = cameraFor(dims);
  const camera = orbit(start, 0, 1.2 - start.elevation);
  const size = 33;
  /** @param {import("../src/render/surface.js").SurfaceRenderer} r */
  const middle = async (r) =>
    (await picture(device, size, size, (t) => r.draw(t, camera, "glass", 1)))(16, 16).slice(0, 3);
  const unlit = await middle(plain);
  /** @type {Float32Array[]} */
  const lit = [];
  for (const heat of [0, 8, 16]) {
    plate = heat;
    lit.push(await middle(glowing));
  }
  glowing.destroy();
  plain.destroy();
  density.destroy();
  device.destroy();

  if (lit[0].some((v, k) => v !== unlit[k])) {
    throw new Error(`the plate off drew ${lit[0]}, not the plain steel's ${unlit}`);
  }
  // What the glow adds, red, green, blue.
  const added = lit.map((c) => [0, 1, 2].map((k) => c[k] - unlit[k]));
  if (!(added[1][0] > 0.02 && added[2][0] > added[1][0])) {
    throw new Error(`the glow's red at 8 and 16 degrees: ${added[1][0]}, ${added[2][0]}`);
  }
  // Red over green: at 8 nearly pure red, at 16 orange, with more green beside its red.
  const greenShare = (/** @type {number[]} */ a) => a[1] / a[0];
  if (!(added[1][0] > added[1][2] && greenShare(added[2]) > greenShare(added[1]))) {
    throw new Error(`the glow at 8: ${added[1]}, at 16: ${added[2]}`);
  }
});

Deno.test("the temperature view shows the liquid warmest over the hot plate and colder towards the walls, and nothing above the pool", async () => {
  const gpu = await openGpu();
  // A small boiling pool whose plate is too cool for bubbles, so only conduction and the warm
  // rise move the heat; its liquid starts a degree below boiling.
  const plume = { ...POOL_PLUME, sites: 4, slotsPerSite: 4, plate: POOL_PLUME.readiest - 1 };
  const scene = await startPool(gpu, {
    box: { nx: 36, ny: 36, nz: 64 },
    depth: 36,
    bubbles: [],
    plume,
  });
  stepPool(scene, 3000);
  // From the side: x across the picture, z up, looking along y.
  const view = await createView(scene, "rgba32float");
  orbitView(view, -Math.PI / 2 - view.camera.azimuth, -view.camera.elevation);
  setViewMode(view, "temperature");
  const size = 129;
  const pixel = await picture(gpu.device, size, size, (t) => drawView(view, t, size, size));
  endView(view);
  endPool(scene);
  gpu.device.destroy();

  // The lowest row of liquid in the picture's middle column, and a few rows above it.
  let floor = -1;
  for (let row = size - 1; row >= 0 && floor < 0; row--) {
    if (pixel((size - 1) / 2, row)[3] === 1) floor = row;
  }
  if (floor < 0) throw new Error("no liquid in the picture's middle column");
  const row = floor - 3;
  let left = -1, right = -1;
  for (let col = 0; col < size; col++) {
    if (pixel(col, row)[3] !== 1) continue;
    if (left < 0) left = col;
    right = col;
  }
  // Warm is redder than blue; liquid below boiling bluer than red.
  const warmth = (/** @type {number} */ col) => pixel(col, row)[0] - pixel(col, row)[2];
  const middle = warmth((size - 1) / 2);
  const sides = [warmth(left + 2), warmth(right - 2)];
  if (!(middle > 0.05 && sides.every((w) => w < 0))) {
    throw new Error(`red less blue over the plate: ${middle}; by the walls: ${sides}`);
  }
  // The top of the picture's middle column, above the pool, shows no liquid.
  if (pixel((size - 1) / 2, 2)[3] !== 0) throw new Error("liquid shown above the pool");
});
