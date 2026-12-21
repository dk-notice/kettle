// Creates and runs the surface renderer (surface.wgsl, with the studio's light from studio.wgsl
// and the studio photograph): one full-picture triangle whose fragment shader raymarches a density
// field the simulation wrote, and the scene's walls from a map of what each cell is made of. Once a
// picture, a compute pass (field.wgsl) gathers both into one 3D texture the raymarch samples. It
// reads the simulation's buffer and never writes it.

import { fetchOwnFile } from "../sim/own_file.js";
import { cameraFrame, pictureHalfHeight } from "./camera.js";

/**
 * What the renderer draws: the liquid as clear glass in the studio, or one of the debug views.
 * "shaded" is the surface plainly lit; "normals" colors each point by the surface's direction
 * (red, green, blue for x, y, z, as 0.5 + 0.5 n); "depth" by its distance from the camera (white
 * nearest; depthRange gives the scale); "thickness" by how far the ray runs inside the liquid, as
 * a share of the grid's diagonal; "rays" by the direction the glass view's light finally came
 * from (as 0.5 + 0.5 d); "temperature" by the hottest liquid along each line of sight, looking
 * through everything else (TEMPERATURE_SCALE). The debug views and "shaded" see the liquid and
 * metal and look through glass; "glass" and "rays" follow light through all of them.
 * @typedef {"glass" | "shaded" | "normals" | "depth" | "thickness" | "rays" | "temperature"} ViewMode
 */

/** The order is the shader's: a mode's place here is its MODE_ number in surface.wgsl. */
/** @type {ReadonlyArray<ViewMode>} */
export const VIEW_MODES = [
  "glass",
  "shaded",
  "normals",
  "depth",
  "thickness",
  "rays",
  "temperature",
];

/**
 * The temperature view's colors, in degrees above boiling: blue at COLDEST and below, white at
 * boiling, yellow halfway to HOTTEST and red at it and above (temperature_color in surface.wgsl).
 * HOTTEST is the boiling pool's hottest plate. A scene without a temperature shows its liquid
 * white.
 */
export const TEMPERATURE_SCALE = { coldest: -5, hottest: 16 };

/**
 * The liquid's refractive index: water's. A look, not a property of the model fluid, which has
 * none.
 */
export const REFRACTIVE_INDEX = 1.33;

/**
 * How many times water's own change of refractive index with temperature the shimmer uses: a
 * cheat, listed in the app. At water's own, the boiling pool's plume would bend light by a
 * fraction of a degree, too little to see at this scale (an estimate, not measured).
 */
export const SHIMMER_BOOST = 25;

/**
 * How much the liquid's refractive index changes a degree, in a scene with a temperature: water's
 * near boiling, -2.7e-4 a degree at 589 nm (from the IAPWS 1997 formulation, Harvey et al. 1998,
 * between 99 and 101 C), times SHIMMER_BOOST. Warm liquid bends light less, so a ray running
 * through a warm plume turns towards the cooler liquid round it, and what is seen through the
 * plume wavers as it moves: the shimmer over a hot plate.
 */
export const INDEX_PER_DEGREE = -2.7e-4 * SHIMMER_BOOST;

/** The glass walls' refractive index: ordinary window glass's. */
export const GLASS_INDEX = 1.5;

/**
 * The light a hot plate gives off, linear red, green and blue, for its temperature in degrees
 * above boiling: none when off, dull red at half the Heater's range, orange at its top, like a
 * stove ring. A cheat, listed in the app: a plate 16 degrees above boiling gives off no light
 * anyone could see. Its color is a black body's (Planck's law at 610, 550 and 465 nm), taken from
 * 750 K, just under where hot metal starts to glow, to 1,250 K at the Heater's top; its
 * brightness rises with the square of the setting, since a black body's own would make it
 * invisible over most of the range.
 * @param {number} plate degrees above boiling
 * @returns {[number, number, number]}
 */
export function plateGlow(plate) {
  const share = Math.min(Math.max(plate / GLOW_FULL_AT, 0), 1);
  if (share === 0) return [0, 0, 0];
  const kelvin = 750 + 500 * share;
  // Planck's law up to a constant; 0.0143878 m K is h c / k.
  const radiance = (/** @type {number} */ nm) =>
    nm ** -5 / Math.expm1(0.0143878 / (nm * 1e-9 * kelvin));
  const red = radiance(610);
  const brightness = GLOW_BRIGHTNESS * share * share;
  return [brightness, brightness * radiance(550) / red, brightness * radiance(465) / red];
}

/** The plate's temperature at which the glow is at its full: the Heater's top. */
const GLOW_FULL_AT = 16;
/** The glow's red at full, in the studio's units (its sky peaks at 10): by eye. */
const GLOW_BRIGHTNESS = 3;

/**
 * What a cell is made of, as the renderer's material map holds it: fluid (liquid or vapor, as
 * the density says), or a solid cell drawn as glass or as metal. The simulation only knows solid
 * or not; the material is a look.
 */
export const MATERIAL = { fluid: 0, glass: 1, metal: 2 };

/**
 * How many surfaces a ray in the glass view is followed through: more in a scene with particle
 * bubbles, each of which takes two, and only there, since every surface more costs drawing time.
 */
const SURFACES = 10, SURFACES_WITH_BUBBLES = 16;

/** A particle bubble's slot in the simulation's buffer (src/sim/particle_bubbles.wgsl), and the
 * head of the live bubbles' list before its entries (bubble_list.wgsl): the count and the box. */
const BUBBLE_BYTES = 32, LIST_HEAD_BYTES = 32;

/** The size of `View` in surface.wgsl, in bytes. */
const VIEW_BYTES = 128;

/**
 * The distances the depth view shows as white and as black: the nearest and farthest the grid
 * can be from this camera.
 * @param {import("./camera.js").Camera} camera
 * @param {import("../sim/collide_stream.js").Dims} dims
 * @returns {{ near: number, far: number }}
 */
export function depthRange(camera, { nx, ny, nz }) {
  const reach = 0.5 * Math.hypot(nx, ny, nz);
  // From the grid's centre, not the camera's target: panning moves the target off the centre.
  const { eye } = cameraFrame(camera);
  const centre = Math.hypot(eye[0] - nx / 2, eye[1] - ny / 2, eye[2] - nz / 2);
  return { near: Math.max(0, centre - reach), far: centre + reach };
}

/**
 * The studio photograph as scripts/convert-studio.swift wrote it: 16-bit floats, red, green, blue
 * and alpha a pixel, rows from the top.
 */
const STUDIO_FILE = "qwantani_dusk_2_puresky.rgba16f";
const STUDIO_WIDTH = 2048, STUDIO_HEIGHT = 1024;

/**
 * The studio photograph as a texture.
 * @param {GPUDevice} device
 * @returns {Promise<GPUTexture>}
 */
async function loadStudio(device) {
  const bytes = await (await fetchOwnFile(new URL(STUDIO_FILE, import.meta.url))).arrayBuffer();
  if (bytes.byteLength !== STUDIO_WIDTH * STUDIO_HEIGHT * 8) {
    throw new Error(`${STUDIO_FILE} is ${bytes.byteLength} bytes, not the studio photograph`);
  }
  const texture = device.createTexture({
    size: [STUDIO_WIDTH, STUDIO_HEIGHT],
    format: "rgba16float",
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  device.queue.writeTexture({ texture }, bytes, { bytesPerRow: STUDIO_WIDTH * 8 }, [
    STUDIO_WIDTH,
    STUDIO_HEIGHT,
  ]);
  return texture;
}

/**
 * A renderer for one density field.
 * @param {GPUDevice} device
 * @param {object} scene
 * @param {import("../sim/collide_stream.js").Dims} scene.dims
 * @param {GPUBuffer} scene.density vec4f a cell with the density in w (the simulation's flow
 *   field), cell (x, y, z) at x + nx (y + ny z)
 * @param {number} scene.threshold the density drawn as the surface
 * @param {GPUTextureFormat} scene.format the format of the pictures drawn into
 * @param {Uint8Array} [scene.materials] what each cell is made of (MATERIAL), cell (x, y, z) at
 *   x + nx (y + ny z); leave out for no walls. Solid cells here should be the simulation's.
 * @param {() => GPUBuffer | null} [scene.bubbles] the buffer that holds the scene's particle
 *   bubbles now (src/sim/particle_bubbles.js), asked for at each picture; leave out for none
 * @param {() => GPUBuffer | null} [scene.temperature] the buffer that holds the liquid's
 *   temperature now, a float a cell (src/sim/liquid_heat.js), asked for at each picture; leave
 *   out for none
 * @param {() => number} [scene.plate] the hot plate's temperature now, in degrees above boiling,
 *   asked for at each picture: the scene's metal glows by it (plateGlow); leave out for no glow
 */
export async function createSurfaceRenderer(
  device,
  { dims, density, threshold, format, materials, bubbles, temperature, plate },
) {
  const wgsl = async (/** @type {string} */ file) =>
    await (await fetchOwnFile(new URL(file, import.meta.url))).text();
  const code = await wgsl("studio.wgsl") + "\n\n" + await wgsl("surface.wgsl");
  const module = device.createShaderModule({ code });
  const pipeline = await device.createRenderPipelineAsync({
    layout: "auto",
    vertex: { module, entryPoint: "vertex" },
    fragment: {
      module,
      entryPoint: "fragment",
      targets: [{ format }],
      constants: { SURFACES: bubbles ? SURFACES_WITH_BUBBLES : SURFACES },
    },
  });
  const gatherModule = device.createShaderModule({ code: await wgsl("bubble_list.wgsl") });
  const gatherPipeline = await device.createComputePipelineAsync({
    layout: "auto",
    compute: { module: gatherModule, entryPoint: "gather" },
  });
  const fillModule = device.createShaderModule({ code: await wgsl("field.wgsl") });
  const fillPipeline = await device.createComputePipelineAsync({
    layout: "auto",
    compute: { module: fillModule, entryPoint: "fill" },
  });
  const uniforms = device.createBuffer({
    size: VIEW_BYTES,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const studio = await loadStudio(device);
  // One byte a cell, four to a 32-bit word, as field.wgsl reads them; all fluid without walls.
  const cells = dims.nx * dims.ny * dims.nz;
  if (materials && materials.length !== cells) {
    throw new Error("the material map needs one value a cell");
  }
  const packed = new Uint8Array(Math.ceil(cells / 4) * 4);
  if (materials) packed.set(materials);
  const materialBuffer = device.createBuffer({
    size: packed.byteLength,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(materialBuffer, 0, packed);
  // Half floats: filterable, so the hardware interpolates between cells. Density near 6.5 keeps
  // about 0.004 of precision, a few thousandths of a cell where the surface lies.
  const field = device.createTexture({
    dimension: "3d",
    size: [dims.nx, dims.ny, dims.nz],
    format: "rgba16float",
    usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
  });
  // A scene without a temperature fills from one value, which field.wgsl does not read.
  const noTemperature = device.createBuffer({ size: 4, usage: GPUBufferUsage.STORAGE });
  /** The fill's bind groups for each buffer the temperature has been in: the simulation swaps
   * between two. */
  /** @type {Map<GPUBuffer, GPUBindGroup>} */
  const fillBindGroups = new Map();
  /** @param {GPUBuffer} warmth @returns {GPUBindGroup} */
  const fillBindGroupFor = (warmth) => {
    let group = fillBindGroups.get(warmth);
    if (!group) {
      group = device.createBindGroup({
        layout: fillPipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: density } },
          { binding: 1, resource: { buffer: materialBuffer } },
          { binding: 2, resource: field.createView() },
          { binding: 3, resource: { buffer: warmth } },
        ],
      });
      fillBindGroups.set(warmth, group);
    }
    return group;
  };
  const fieldSampler = device.createSampler({
    magFilter: "linear",
    minFilter: "linear",
    addressModeU: "clamp-to-edge",
    addressModeV: "clamp-to-edge",
    addressModeW: "clamp-to-edge",
  });
  // The photograph's left and right edges meet, so it repeats across; its top and bottom don't.
  const sampler = device.createSampler({
    magFilter: "linear",
    minFilter: "linear",
    addressModeU: "repeat",
    addressModeV: "clamp-to-edge",
  });
  // A scene without particle bubbles gathers from one empty slot.
  const noBubbles = device.createBuffer({ size: BUBBLE_BYTES, usage: GPUBufferUsage.STORAGE });
  // The live bubbles' list (bubble_list.wgsl): its head, then a place for every slot, made once
  // the slots' number is known. Both of the simulation's buffers have the same slots.
  /** @type {GPUBuffer | null} */
  let list = null;
  /** The bind groups for each buffer the bubbles have been in: the simulation swaps between two. */
  /** @type {Map<GPUBuffer, { gather: GPUBindGroup, draw: GPUBindGroup, slots: number }>} */
  const bindGroups = new Map();
  /** @param {GPUBuffer} bubbleBuffer */
  const bindGroupsFor = (bubbleBuffer) => {
    let groups = bindGroups.get(bubbleBuffer);
    if (!groups) {
      const slots = bubbleBuffer.size / BUBBLE_BYTES;
      const size = LIST_HEAD_BYTES + 16 * slots;
      if (!list || list.size < size) {
        list?.destroy();
        list = device.createBuffer({
          size,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        bindGroups.clear();
      }
      groups = {
        gather: device.createBindGroup({
          layout: gatherPipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: bubbleBuffer } },
            { binding: 1, resource: { buffer: list } },
          ],
        }),
        draw: device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: uniforms } },
            { binding: 1, resource: field.createView() },
            { binding: 2, resource: studio.createView() },
            { binding: 3, resource: sampler },
            { binding: 4, resource: fieldSampler },
            { binding: 5, resource: { buffer: list } },
          ],
        }),
        slots,
      };
      bindGroups.set(bubbleBuffer, groups);
    }
    return groups;
  };
  // The list's head before each picture: no bubbles, and a box that any bubble widens.
  const emptyHead = new Int32Array([
    0,
    2 ** 31 - 1,
    2 ** 31 - 1,
    2 ** 31 - 1,
    -(2 ** 31),
    -(2 ** 31),
    -(2 ** 31),
    0,
  ]);

  return {
    /**
     * Draw the field as it is now into a picture, and submit.
     * @param {GPUTextureView} target
     * @param {import("./camera.js").Camera} camera
     * @param {ViewMode} mode
     * @param {number} aspect the picture's width over its height
     * @param {number} [covered] the share of the picture's width hidden at its right
     * @param {number} [below] the share of its height hidden at its foot; the scene is centred in
     *   the rest
     */
    draw(target, camera, mode, aspect, covered = 0, below = 0) {
      const { eye, forward, right, up } = cameraFrame(camera);
      const { near, far } = depthRange(camera, dims);
      // The layout of `View` in surface.wgsl.
      const data = new ArrayBuffer(VIEW_BYTES);
      const floats = new Float32Array(data);
      floats.set([...eye, pictureHalfHeight(camera, aspect, covered, below)], 0);
      floats.set([...right, aspect], 4);
      floats.set([...up, threshold], 8);
      floats.set(forward, 12);
      new Uint32Array(data)[15] = VIEW_MODES.indexOf(mode);
      floats.set([dims.nx, dims.ny, dims.nz, near, far, REFRACTIVE_INDEX], 16);
      floats[22] = covered;
      floats[23] = GLASS_INDEX;
      floats[24] = below;
      floats[25] = TEMPERATURE_SCALE.coldest;
      floats[26] = TEMPERATURE_SCALE.hottest;
      // The shimmer only where the liquid has a temperature.
      floats[27] = temperature ? INDEX_PER_DEGREE : 0;
      floats.set(plateGlow(plate?.() ?? 0), 28);
      device.queue.writeBuffer(uniforms, 0, data);

      const groups = bindGroupsFor(bubbles?.() ?? noBubbles);
      device.queue.writeBuffer(/** @type {GPUBuffer} */ (list), 0, emptyHead);

      const encoder = device.createCommandEncoder();
      const gather = encoder.beginComputePass();
      gather.setPipeline(gatherPipeline);
      gather.setBindGroup(0, groups.gather);
      gather.dispatchWorkgroups(Math.ceil(groups.slots / 64));
      gather.end();
      const fill = encoder.beginComputePass();
      fill.setPipeline(fillPipeline);
      fill.setBindGroup(0, fillBindGroupFor(temperature?.() ?? noTemperature));
      fill.dispatchWorkgroups(
        Math.ceil(dims.nx / 4),
        Math.ceil(dims.ny / 4),
        Math.ceil(dims.nz / 4),
      );
      fill.end();
      const pass = encoder.beginRenderPass({
        colorAttachments: [{ view: target, loadOp: "clear", storeOp: "store" }],
      });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, groups.draw);
      pass.draw(3);
      pass.end();
      device.queue.submit([encoder.finish()]);
    },

    destroy() {
      uniforms.destroy();
      studio.destroy();
      materialBuffer.destroy();
      field.destroy();
      noBubbles.destroy();
      noTemperature.destroy();
      list?.destroy();
    },
  };
}

/** @typedef {Awaited<ReturnType<typeof createSurfaceRenderer>>} SurfaceRenderer */
