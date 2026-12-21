// Looking at a scene: the camera a user turns, slides and zooms, the choice of view, and drawing.

import { cameraFor, orbit, pan, zoom } from "../render/camera.js";
import { createSurfaceRenderer, VIEW_MODES } from "../render/surface.js";

export { VIEW_MODES };

/**
 * @typedef {object} View
 * @property {import("../render/camera.js").Camera} camera
 * @property {import("../render/surface.js").ViewMode} mode
 * @property {import("../render/surface.js").SurfaceRenderer} renderer
 * @property {import("../sim/collide_stream.js").Dims} dims the grid's size, which bounds the pan
 * @property {number} size the grid's diagonal in cells, which bounds the zoom
 */

/**
 * A view of a scene, with the camera showing the whole grid.
 * @param {{ device: GPUDevice, lattice: { dims: import("../sim/collide_stream.js").Dims },
 *   density: GPUBuffer, surfaceDensity: number, materials: Uint8Array | null,
 *   bubbleBuffer?: () => GPUBuffer | null, temperatureBuffer?: () => GPUBuffer | null,
 *   plateTemperature?: () => number }} scene
 *   a droplet scene or the pool: its field, vec4f a cell with the density (or phase field) in w,
 *   the value drawn as the surface, its material map, and, if it has particle bubbles or a
 *   temperature, the buffer that holds them now; if it has a hot plate, its temperature now
 * @param {GPUTextureFormat} format the format of the pictures it will draw into
 * @returns {Promise<View>}
 */
export async function createView(scene, format) {
  const dims = scene.lattice.dims;
  const renderer = await createSurfaceRenderer(scene.device, {
    dims,
    density: scene.density,
    threshold: scene.surfaceDensity,
    format,
    materials: scene.materials ?? undefined,
    bubbles: scene.bubbleBuffer,
    temperature: scene.temperatureBuffer,
    plate: scene.plateTemperature,
  });
  return {
    camera: cameraFor(dims),
    mode: "glass",
    renderer,
    dims,
    size: Math.hypot(dims.nx, dims.ny, dims.nz),
  };
}

/**
 * Turn the camera round the scene.
 * @param {View} view @param {number} dAzimuth @param {number} dElevation radians
 */
export function orbitView(view, dAzimuth, dElevation) {
  view.camera = orbit(view.camera, dAzimuth, dElevation);
}

/**
 * Slide the scene across the picture; turning and zooming then centre on the new spot. It stops
 * at the edge of the grid's outline in the picture.
 * @param {View} view
 * @param {number} right @param {number} up how far the scene moves, in picture heights
 * @param {number} [aspect] the picture's width over its height, and the shares of its width
 *   and height the page's panel hides, for the scene to keep up with the cursor in a narrow one
 * @param {number} [covered] @param {number} [below]
 */
export function panView(view, right, up, aspect, covered = 0, below = 0) {
  view.camera = pan(view.camera, right, up, view.dims, aspect, covered, below);
}

/**
 * Put the camera back where it started, showing the whole grid.
 * @param {View} view
 */
export function recenterView(view) {
  view.camera = cameraFor(view.dims);
}

/**
 * Move the camera towards the scene (factor below 1) or away, between a quarter of the grid's
 * diagonal and four times it.
 * @param {View} view @param {number} factor
 */
export function zoomView(view, factor) {
  view.camera = zoom(view.camera, factor, 0.25 * view.size, 4 * view.size);
}

/**
 * Choose what is drawn: the liquid as glass in the studio, or a debug view.
 * @param {View} view @param {string} mode one of VIEW_MODES
 */
export function setViewMode(view, mode) {
  const known = VIEW_MODES.find((m) => m === mode);
  if (!known) throw new Error(`no view called "${mode}"`);
  view.mode = known;
}

/**
 * Draw the scene as it is now.
 * @param {View} view
 * @param {GPUTextureView} target a picture of the view's format
 * @param {number} width @param {number} height the picture's size in pixels
 * @param {number} [covered] the share of its width hidden at its right, by the page's panel
 * @param {number} [below] the share of its height hidden at its foot: the scene is centred in the
 *   rest
 */
export function drawView(view, target, width, height, covered = 0, below = 0) {
  view.renderer.draw(target, view.camera, view.mode, width / height, covered, below);
}

/** @param {View} view */
export function endView(view) {
  view.renderer.destroy();
}
