// Creates and runs the surface renderer (surface.wgsl, with the studio's light from studio.wgsl
// and the studio photograph): one full-picture triangle whose fragment shader raymarches a density
// field the simulation wrote. It reads that buffer and never writes it.

import { cameraFrame } from "./camera.js";

/**
 * What the renderer draws: the liquid as clear glass in the studio, or one of the debug views.
 * "shaded" is the surface plainly lit; "normals" colors each point by the surface's direction
 * (red, green, blue for x, y, z, as 0.5 + 0.5 n); "depth" by its distance from the camera (white
 * nearest; depthRange gives the scale); "thickness" by how far the ray runs inside the liquid, as
 * a share of the grid's diagonal.
 * @typedef {"glass" | "shaded" | "normals" | "depth" | "thickness"} ViewMode
 */

/** The order is the shader's: a mode's place here is its MODE_ number in surface.wgsl. */
/** @type {ReadonlyArray<ViewMode>} */
export const VIEW_MODES = ["glass", "shaded", "normals", "depth", "thickness"];

/**
 * The liquid's refractive index: water's. A look, not a property of the model fluid, which has
 * none.
 */
export const REFRACTIVE_INDEX = 1.33;

/**
 * The distances the depth view shows as white and as black: the nearest and farthest the grid
 * can be from this camera.
 * @param {import("./camera.js").Camera} camera
 * @param {import("../sim/collide_stream.js").Dims} dims
 * @returns {{ near: number, far: number }}
 */
export function depthRange(camera, { nx, ny, nz }) {
  const reach = 0.5 * Math.hypot(nx, ny, nz);
  return { near: Math.max(0, camera.distance - reach), far: camera.distance + reach };
}

/**
 * The studio photograph as scripts/convert-studio.swift wrote it: 16-bit floats, red, green, blue
 * and alpha a pixel, rows from the top.
 */
const STUDIO_FILE = "studio_small_09.rgba16f";
const STUDIO_WIDTH = 1024, STUDIO_HEIGHT = 512;

/**
 * The studio photograph as a texture.
 * @param {GPUDevice} device
 * @returns {Promise<GPUTexture>}
 */
async function loadStudio(device) {
  const bytes = await (await fetch(new URL(STUDIO_FILE, import.meta.url))).arrayBuffer();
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
 */
export async function createSurfaceRenderer(device, { dims, density, threshold, format }) {
  const wgsl = async (/** @type {string} */ file) =>
    await (await fetch(new URL(file, import.meta.url))).text();
  const code = await wgsl("studio.wgsl") + "\n\n" + await wgsl("surface.wgsl");
  const module = device.createShaderModule({ code });
  const pipeline = await device.createRenderPipelineAsync({
    layout: "auto",
    vertex: { module, entryPoint: "vertex" },
    fragment: { module, entryPoint: "fragment", targets: [{ format }] },
  });
  const uniforms = device.createBuffer({
    size: 96,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const studio = await loadStudio(device);
  // The photograph's left and right edges meet, so it repeats across; its top and bottom don't.
  const sampler = device.createSampler({
    magFilter: "linear",
    minFilter: "linear",
    addressModeU: "repeat",
    addressModeV: "clamp-to-edge",
  });
  const bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: uniforms } },
      { binding: 1, resource: { buffer: density } },
      { binding: 2, resource: studio.createView() },
      { binding: 3, resource: sampler },
    ],
  });

  return {
    /**
     * Draw the field as it is now into a picture, and submit.
     * @param {GPUTextureView} target
     * @param {import("./camera.js").Camera} camera
     * @param {ViewMode} mode
     * @param {number} aspect the picture's width over its height
     */
    draw(target, camera, mode, aspect) {
      const { eye, forward, right, up } = cameraFrame(camera);
      const { near, far } = depthRange(camera, dims);
      // The layout of `View` in surface.wgsl.
      const data = new ArrayBuffer(96);
      const floats = new Float32Array(data);
      floats.set([...eye, Math.tan(camera.fov / 2)], 0);
      floats.set([...right, aspect], 4);
      floats.set([...up, threshold], 8);
      floats.set(forward, 12);
      new Uint32Array(data)[15] = VIEW_MODES.indexOf(mode);
      floats.set([dims.nx, dims.ny, dims.nz, near, far, REFRACTIVE_INDEX], 16);
      device.queue.writeBuffer(uniforms, 0, data);

      const encoder = device.createCommandEncoder();
      const pass = encoder.beginRenderPass({
        colorAttachments: [{ view: target, loadOp: "clear", storeOp: "store" }],
      });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bindGroup);
      pass.draw(3);
      pass.end();
      device.queue.submit([encoder.finish()]);
    },

    destroy() {
      uniforms.destroy();
      studio.destroy();
    },
  };
}

/** @typedef {Awaited<ReturnType<typeof createSurfaceRenderer>>} SurfaceRenderer */
