// The app page's controls. Everything it does is a command in src/commands/.

import { resetDroplet, startDroplet, stepDroplet } from "../src/commands/droplet.js";
import { openGpu } from "../src/commands/gpu.js";
import {
  createView,
  drawView,
  orbitView,
  setViewMode,
  VIEW_MODES,
  zoomView,
} from "../src/commands/view.js";

/** @param {string} id @returns {HTMLElement} */
const byId = (id) => /** @type {HTMLElement} */ (document.getElementById(id));

/** Radians the view turns for each pixel dragged. */
const TURN_PER_PIXEL = 0.006;
/** The canvas is drawn at the screen's own pixels, up to this many per CSS pixel. */
const MAX_PIXEL_RATIO = 2;

/** @param {string} text @param {boolean} [error] */
function readout(text, error = false) {
  const el = byId("readout");
  el.textContent = text;
  el.className = error ? "error" : "";
}

/** @returns {Promise<void>} */
async function main() {
  const canvas = /** @type {HTMLCanvasElement} */ (byId("view"));
  const gpu = await openGpu();
  // Deno's DOM types don't know the "webgpu" canvas context, so say what it is.
  const context = /** @type {GPUCanvasContext | null} */ (
    /** @type {unknown} */ (canvas.getContext("webgpu"))
  );
  if (!context) throw new Error("This browser can't draw with WebGPU on a canvas.");
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device: gpu.device, format, alphaMode: "opaque" });

  readout("Starting the simulation…");
  const scene = await startDroplet(gpu);
  const view = await createView(scene, format);

  const fit = () => {
    const ratio = Math.min(devicePixelRatio, MAX_PIXEL_RATIO);
    canvas.width = Math.max(1, Math.round(canvas.clientWidth * ratio));
    canvas.height = Math.max(1, Math.round(canvas.clientHeight * ratio));
  };
  new ResizeObserver(fit).observe(canvas);
  fit();

  const mode = /** @type {HTMLSelectElement} */ (byId("mode"));
  for (const name of VIEW_MODES) mode.append(new Option(name, name));
  mode.oninput = () => setViewMode(view, mode.value);

  const steps = /** @type {HTMLInputElement} */ (byId("steps"));
  steps.oninput = () => byId("steps-value").textContent = steps.value;

  let running = true;
  const pause = /** @type {HTMLButtonElement} */ (byId("pause"));
  pause.onclick = () => {
    running = !running;
    pause.textContent = running ? "Pause" : "Run";
  };
  const reset = /** @type {HTMLButtonElement} */ (byId("reset"));
  reset.onclick = () => resetDroplet(scene);
  pause.disabled = reset.disabled = false;

  /** @type {{ x: number, y: number } | null} */
  let dragFrom = null;
  canvas.onpointerdown = (e) => {
    dragFrom = { x: e.clientX, y: e.clientY };
    canvas.setPointerCapture(e.pointerId);
    canvas.classList.add("dragging");
  };
  canvas.onpointermove = (e) => {
    if (!dragFrom) return;
    // Dragging right turns the scene to the right: the camera goes the other way round.
    orbitView(
      view,
      -(e.clientX - dragFrom.x) * TURN_PER_PIXEL,
      (e.clientY - dragFrom.y) * TURN_PER_PIXEL,
    );
    dragFrom = { x: e.clientX, y: e.clientY };
  };
  canvas.onpointerup = canvas.onpointercancel = () => {
    dragFrom = null;
    canvas.classList.remove("dragging");
  };
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    zoomView(view, Math.exp(e.deltaY * 0.0015));
  }, { passive: false });

  // Steps a second, counted over about a second of the clock.
  let countedFrom = performance.now(), countedSteps = scene.lattice.steps, rate = 0;
  for (;;) {
    if (running) stepDroplet(scene, Number(steps.value));
    drawView(view, context.getCurrentTexture().createView(), canvas.width, canvas.height);
    // Wait for the GPU before the next frame, so work can't pile up faster than it is done and
    // the rate shown is what the GPU really manages.
    await gpu.device.queue.onSubmittedWorkDone();
    await new Promise(requestAnimationFrame);
    const now = performance.now();
    if (now - countedFrom >= 1000) {
      rate = (scene.lattice.steps - countedSteps) * 1000 / (now - countedFrom);
      countedFrom = now;
      countedSteps = scene.lattice.steps;
    }
    readout(
      `Step ${scene.lattice.steps.toLocaleString("en-US")} · ${
        running ? `${Math.round(rate).toLocaleString("en-US")} steps a second` : "paused"
      }`,
    );
  }
}

main().catch((e) => readout(String(e instanceof Error ? e.message : e), true));
