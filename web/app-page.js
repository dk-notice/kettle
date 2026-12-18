// The app page's controls. Everything it does is a command in src/commands/.

import {
  endDroplet,
  FLOOR_ANGLES,
  MAX_GRAVITY,
  MAX_PUSH,
  PUSH_WINDOW,
  resetDroplet,
  setColumnGravity,
  setPush,
  startDroplet,
  stepDroplet,
} from "../src/commands/droplet.js";
import { openGpu, watchGpu } from "../src/commands/gpu.js";
import {
  createView,
  drawView,
  endView,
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

/**
 * The scenes the page offers: the floating droplet, one on a floor at each angle, one held on a
 * floor by hysteresis and pushed along it, and droplets clinging to the glass column under gravity.
 */
const SCENES = [
  { name: "Floating droplet", options: {} },
  ...FLOOR_ANGLES.map((angle) => ({
    name: `On a floor at ${angle}°`,
    options: { contactAngle: angle },
  })),
  {
    name: `Pushed along a floor, ${PUSH_WINDOW.receding}°–${PUSH_WINDOW.advancing}°`,
    options: { pushed: true },
  },
  { name: "Glass column", options: { column: true } },
];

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
  // The first GPU failure stops the loop below and stays on screen.
  /** @type {string | null} */
  let failure = null;
  watchGpu(gpu, (message) => {
    failure ??= `${message} Reload the page to start again.`;
    readout(failure, true);
  });
  // Deno's DOM types don't know the "webgpu" canvas context, so say what it is.
  const context = /** @type {GPUCanvasContext | null} */ (
    /** @type {unknown} */ (canvas.getContext("webgpu"))
  );
  if (!context) throw new Error("This browser can't draw with WebGPU on a canvas.");
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device: gpu.device, format, alphaMode: "opaque" });

  readout("Starting the simulation…");
  let scene = await startDroplet(gpu);
  let view = await createView(scene, format);

  // Called every frame: the page's size and the screen's pixel ratio (a window dragged to
  // another display) can both change, and setting a canvas's size clears it.
  const fit = () => {
    const ratio = Math.min(devicePixelRatio, MAX_PIXEL_RATIO);
    const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
    const height = Math.max(1, Math.round(canvas.clientHeight * ratio));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
  };
  const showBox = () => {
    const { nx, ny, nz } = scene.lattice.dims;
    byId("box-size").textContent = `${nx} × ${ny} × ${nz}`;
  };
  showBox();

  const mode = /** @type {HTMLSelectElement} */ (byId("mode"));
  for (const name of VIEW_MODES) mode.append(new Option(name, name));
  // While a scene is switching, its view and droplet are destroyed before the new ones exist:
  // the controls leave them alone, and the new scene picks up their settings when it starts.
  let switching = false;
  mode.oninput = () => {
    if (!switching) setViewMode(view, mode.value);
  };

  // A new scene is started between frames, by the loop below, never while one is being drawn.
  const choice = /** @type {HTMLSelectElement} */ (byId("scene"));
  SCENES.forEach((s, k) => choice.append(new Option(s.name, String(k))));
  let shown = "0";
  const switchScene = async () => {
    shown = choice.value;
    switching = true;
    readout("Starting the simulation…");
    // Reset, the push and gravity would reach the old scene, destroyed below, until the new one
    // is in place.
    reset.disabled = true;
    byId("push-control").hidden = true;
    byId("gravity-control").hidden = true;
    endView(view);
    endDroplet(scene);
    scene = await startDroplet(gpu, SCENES[Number(shown)].options);
    view = await createView(scene, format);
    setViewMode(view, mode.value);
    showBox();
    showPush();
    showGravity();
    reset.disabled = false;
    switching = false;
    countedFrom = performance.now();
    countedSteps = 0;
    rate = null;
  };

  // The push, shown and used only in the pushed scene; it starts at none in each new scene.
  const push = /** @type {HTMLInputElement} */ (byId("push"));
  push.max = String(MAX_PUSH);
  const showPush = () => {
    byId("push-control").hidden = !scene.pushed;
    push.value = "0";
    byId("push-value").textContent = "0.0";
  };
  push.oninput = () => {
    byId("push-value").textContent = Number(push.value).toFixed(1);
    if (scene.pushed && !switching) setPush(scene, Number(push.value));
  };

  // Gravity, shown and used only in the glass column; it starts at none in each new scene.
  const gravity = /** @type {HTMLInputElement} */ (byId("gravity"));
  gravity.max = String(MAX_GRAVITY);
  const showGravity = () => {
    byId("gravity-control").hidden = !scene.column;
    gravity.value = "0";
    byId("gravity-value").textContent = "0.0";
  };
  gravity.oninput = () => {
    byId("gravity-value").textContent = Number(gravity.value).toFixed(1);
    if (scene.column && !switching) setColumnGravity(scene, Number(gravity.value));
  };

  const steps = /** @type {HTMLInputElement} */ (byId("steps"));
  steps.oninput = () => byId("steps-value").textContent = steps.value;

  // Steps a second: the steps this page ran, counted over about a second of the clock. Null
  // until a full second has been counted since the page opened or the simulation resumed.
  let countedFrom = performance.now(), countedSteps = 0;
  /** @type {number | null} */
  let rate = null;
  let running = true;
  const pause = /** @type {HTMLButtonElement} */ (byId("pause"));
  pause.onclick = () => {
    running = !running;
    pause.textContent = running ? "Pause" : "Run";
    countedFrom = performance.now();
    countedSteps = 0;
    rate = null;
  };
  const reset = /** @type {HTMLButtonElement} */ (byId("reset"));
  // The pushed scene's and the column's reset queue thousands of settling steps: one at a time,
  // so quick clicks can't pile them up.
  reset.onclick = async () => {
    reset.disabled = true;
    resetDroplet(scene);
    await gpu.device.queue.onSubmittedWorkDone();
    if (!switching) reset.disabled = false;
  };
  pause.disabled = reset.disabled = choice.disabled = false;

  /** @type {{ x: number, y: number } | null} */
  let dragFrom = null;
  canvas.onpointerdown = (e) => {
    if (e.button !== 0) return;
    dragFrom = { x: e.clientX, y: e.clientY };
    canvas.setPointerCapture(e.pointerId);
    canvas.classList.add("dragging");
  };
  canvas.onpointermove = (e) => {
    if (!dragFrom || switching) return;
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
    if (switching) return;
    zoomView(view, Math.exp(e.deltaY * 0.0015));
  }, { passive: false });

  for (;;) {
    if (failure) return;
    if (choice.value !== shown) await switchScene();
    fit();
    if (running) {
      const count = Number(steps.value);
      stepDroplet(scene, count);
      countedSteps += count;
    }
    drawView(view, context.getCurrentTexture().createView(), canvas.width, canvas.height);
    // Wait for the GPU before the next frame, so work can't pile up faster than it is done and
    // the rate shown is what the GPU really manages.
    await gpu.device.queue.onSubmittedWorkDone();
    await new Promise(requestAnimationFrame);
    const now = performance.now();
    if (now - countedFrom >= 1000) {
      rate = countedSteps * 1000 / (now - countedFrom);
      countedFrom = now;
      countedSteps = 0;
    }
    const speed = !running
      ? " · paused"
      : rate === null
      ? ""
      : ` · ${Math.round(rate).toLocaleString("en-US")} steps a second`;
    if (!failure) readout(`Step ${scene.lattice.steps.toLocaleString("en-US")}${speed}`);
  }
}

main().catch((e) => readout(String(e instanceof Error ? e.message : e), true));
