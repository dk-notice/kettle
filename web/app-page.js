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
  endKettle,
  MAX_SUPERHEAT,
  measureKettle,
  resetKettle,
  setHeater,
  START_SUPERHEAT,
  startKettle,
  stepKettle,
} from "../src/commands/kettle.js";
import {
  endPool,
  measurePool,
  POOL_GRAVITY,
  POOL_SURFACE_TENSION,
  POOL_VISCOSITY,
  resetPool,
  setPoolGravity,
  setPoolSurfaceTension,
  setPoolViscosity,
  startPool,
  stepPool,
} from "../src/commands/pool.js";
import {
  createView,
  drawView,
  endView,
  orbitView,
  panView,
  recenterView,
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
 * floor by hysteresis and pushed along it, droplets clinging to the glass column under gravity,
 * the kettle, a pool over a hot block (`kettle`), and Kettle's pool, an experiment with the
 * phase-field model (`pool`; the rest are droplet scenes with these options).
 * @type {Array<{ name: string, options?: Parameters<typeof startDroplet>[1], pool?: boolean,
 *   kettle?: boolean }>}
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
  { name: "Kettle", kettle: true },
  { name: "Pool with bubbles (experiment)", pool: true },
];

/** How often the pool or the kettle is measured for the readout, in milliseconds. */
const MEASURE_EVERY = 1000;

/**
 * @typedef {import("../src/commands/droplet.js").DropletScene} DropletScene
 * @typedef {import("../src/commands/pool.js").PoolScene} PoolScene
 * @typedef {import("../src/commands/kettle.js").KettleScene} KettleScene
 * @typedef {DropletScene | PoolScene | KettleScene} Scene
 */

/** @param {Scene} scene @returns {scene is PoolScene} */
const isPool = (scene) => "bubbles" in scene;
/** @param {Scene} scene @returns {scene is KettleScene} */
const isKettle = (scene) => "fluid" in scene;
/** @param {Scene} scene @returns {scene is DropletScene} */
const isDroplet = (scene) => !isPool(scene) && !isKettle(scene);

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
  /** @type {Scene} */
  let scene = await startDroplet(gpu);
  let view = await createView(scene, format);
  /** @param {number} count */
  const step = (count) =>
    isPool(scene)
      ? stepPool(scene, count)
      : isKettle(scene)
      ? stepKettle(scene, count)
      : stepDroplet(scene, count);
  const end = () =>
    isPool(scene) ? endPool(scene) : isKettle(scene) ? endKettle(scene) : endDroplet(scene);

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

  // The page's style sheet holds the sizes; the loop below redraws at whatever size results.
  const size = /** @type {HTMLSelectElement} */ (byId("size"));
  const showSize = () => canvas.dataset.size = size.value;
  size.oninput = showSize;
  showSize();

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
    byId("pool-controls").hidden = true;
    byId("heater-control").hidden = true;
    endView(view);
    end();
    const chosen = SCENES[Number(shown)];
    scene = chosen.pool
      ? await startPool(gpu)
      : chosen.kettle
      ? await startKettle(gpu)
      : await startDroplet(gpu, chosen.options);
    view = await createView(scene, format);
    setViewMode(view, mode.value);
    showBox();
    showPush();
    showGravity();
    showPool();
    showHeater();
    checks = "";
    measuredAt = 0;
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
    byId("push-control").hidden = !isDroplet(scene) || !scene.pushed;
    push.value = "0";
    byId("push-value").textContent = "0.0";
  };
  push.oninput = () => {
    byId("push-value").textContent = Number(push.value).toFixed(1);
    if (isDroplet(scene) && scene.pushed && !switching) setPush(scene, Number(push.value));
  };

  // Gravity, shown and used only in the glass column; it starts at none in each new scene.
  const gravity = /** @type {HTMLInputElement} */ (byId("gravity"));
  gravity.max = String(MAX_GRAVITY);
  const showGravity = () => {
    byId("gravity-control").hidden = !isDroplet(scene) || !scene.column;
    gravity.value = "0";
    byId("gravity-value").textContent = "0.0";
  };
  gravity.oninput = () => {
    byId("gravity-value").textContent = Number(gravity.value).toFixed(1);
    if (isDroplet(scene) && scene.column && !switching) {
      setColumnGravity(scene, Number(gravity.value));
    }
  };

  // The pool's three settings, shown and used only in the pool; each starts where the scene does.
  // The sliders count in units a reader can take in: gravity in 10⁻⁴, surface tension in 10⁻³.
  const poolSliders = [
    { id: "pool-gravity", range: { min: 0, ...POOL_GRAVITY }, unit: 1e-4, set: setPoolGravity },
    { id: "pool-tension", range: POOL_SURFACE_TENSION, unit: 1e-3, set: setPoolSurfaceTension },
    { id: "pool-viscosity", range: POOL_VISCOSITY, unit: 1, set: setPoolViscosity },
  ].map(({ id, range, unit, set }) => {
    const input = /** @type {HTMLInputElement} */ (byId(id));
    const digits = unit === 1 ? 3 : 1;
    input.min = String(range.min / unit);
    input.max = String(range.max / unit);
    const show = () => byId(`${id}-value`).textContent = Number(input.value).toFixed(digits);
    input.oninput = () => {
      show();
      if (isPool(scene) && !switching) set(scene, Number(input.value) * unit);
    };
    return () => {
      input.value = String(range.start / unit);
      show();
    };
  });
  const showPool = () => {
    byId("pool-controls").hidden = !isPool(scene);
    for (const toStart of poolSliders) toStart();
  };
  // The kettle's heater, shown and used only there, in percent of the critical temperature
  // above boiling; it starts where the scene does.
  const heater = /** @type {HTMLInputElement} */ (byId("heater"));
  heater.max = String(Math.round(100 * MAX_SUPERHEAT));
  const showHeater = () => {
    byId("heater-control").hidden = !isKettle(scene);
    heater.value = String(Math.round(100 * START_SUPERHEAT));
    byId("heater-value").textContent = heater.value;
  };
  heater.oninput = () => {
    byId("heater-value").textContent = heater.value;
    if (isKettle(scene) && !switching) setHeater(scene, Number(heater.value) / 100);
  };

  // The pool's or the kettle's checks, measured about once a second: the text for the readout,
  // and the pool's liquid volume when the scene started.
  let checks = "", measuredAt = 0, liquidAtStart = 0;
  const measure = async () => {
    if (isKettle(scene)) {
      const kettle = scene;
      const m = await measureKettle(kettle);
      if (kettle !== scene) return;
      const cells = (/** @type {number} */ n) => n.toLocaleString("en-US");
      const share = (/** @type {number} */ mass) =>
        // Adding 0 turns a rounded "-0" into 0.
        `${(Number((100 * mass / kettle.startMass).toFixed(2)) + 0).toFixed(2)}%`;
      checks = m.failed
        ? " · the run has failed: press Reset"
        : ` · vapor on the block ${cells(m.attached)} cells · bubbles clear of it ${
          cells(m.risen)
        } cells · liquid on the roof ${share(m.roofLiquid)}, in the pocket ${
          share(m.pocketLiquid)
        }, run back over the lip ${share(m.returned)} of all the fluid · heat in from the block ${
          m.heatIn.toFixed(3)
        }, out through the roof ${m.heatOut.toFixed(3)} a step · mass ${
          (100 * (m.mass - 1)).toFixed(4)
        }% · fastest flow ${m.fastest.toFixed(3)} cells a step`;
      return;
    }
    if (!isPool(scene)) return;
    const pool = scene;
    const m = await measurePool(pool);
    if (pool !== scene) return;
    if (pool.lattice.steps <= 1 || !liquidAtStart) liquidAtStart = m.liquid;
    checks = !Number.isFinite(m.liquid)
      ? " · the run has failed at these settings: press Reset"
      : ` · liquid volume ${(100 * (m.liquid / liquidAtStart - 1)).toFixed(4)}% · field ${
        m.lowest.toFixed(4)
      } to ${m.highest.toFixed(4)} · fastest flow ${m.speed.toFixed(3)} cells a step`;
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
    if (isPool(scene)) {
      resetPool(scene);
      liquidAtStart = 0;
    } else if (isKettle(scene)) resetKettle(scene);
    else resetDroplet(scene);
    await gpu.device.queue.onSubmittedWorkDone();
    if (!switching) reset.disabled = false;
  };
  pause.disabled = reset.disabled = choice.disabled = false;

  /** @type {{ x: number, y: number, pans: boolean } | null} */
  let dragFrom = null;
  canvas.onpointerdown = (e) => {
    if (e.button !== 0 && e.button !== 2) return;
    // Ctrl-click is a Mac's right-click.
    const pans = e.button === 2 || e.shiftKey || e.ctrlKey;
    dragFrom = { x: e.clientX, y: e.clientY, pans };
    canvas.setPointerCapture(e.pointerId);
    canvas.classList.add("dragging");
  };
  canvas.onpointermove = (e) => {
    if (!dragFrom || switching) return;
    const dx = e.clientX - dragFrom.x, dy = e.clientY - dragFrom.y;
    if (dragFrom.pans) panView(view, dx / canvas.clientHeight, -dy / canvas.clientHeight);
    // Dragging right turns the scene to the right: the camera goes the other way round.
    else orbitView(view, -dx * TURN_PER_PIXEL, dy * TURN_PER_PIXEL);
    dragFrom = { ...dragFrom, x: e.clientX, y: e.clientY };
  };
  canvas.onpointerup = canvas.onpointercancel = () => {
    dragFrom = null;
    canvas.classList.remove("dragging");
  };
  canvas.oncontextmenu = (e) => e.preventDefault();
  canvas.ondblclick = () => {
    if (!switching) recenterView(view);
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
      step(count);
      countedSteps += count;
    }
    drawView(view, context.getCurrentTexture().createView(), canvas.width, canvas.height);
    // Wait for the GPU before the next frame, so work can't pile up faster than it is done and
    // the rate shown is what the GPU really manages.
    await gpu.device.queue.onSubmittedWorkDone();
    await new Promise(requestAnimationFrame);
    let now = performance.now();
    if (!isDroplet(scene) && now - measuredAt >= MEASURE_EVERY) {
      measuredAt = now;
      await measure();
      // Measuring reads the whole field back: its time is no part of the simulation's speed.
      const after = performance.now();
      countedFrom += after - now;
      now = after;
    }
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
    if (!failure) {
      readout(
        `Step ${scene.lattice.steps.toLocaleString("en-US")}${speed}${
          isDroplet(scene) ? "" : checks
        }`,
      );
    }
  }
}

main().catch((e) => readout(String(e instanceof Error ? e.message : e), true));
