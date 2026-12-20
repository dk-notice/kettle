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
  KETTLE_CELL_METRES,
  MAX_SUPERHEAT,
  measureKettle,
  resetKettle,
  setHeater,
  START_SUPERHEAT,
  startKettle,
  stepKettle,
} from "../src/commands/kettle.js";
import { createPace, SPEEDS, stepsDue } from "../src/commands/pace.js";
import {
  endPool,
  measurePool,
  POOL_BOOST,
  POOL_GRAVITY,
  POOL_HEATER,
  POOL_PLUME,
  POOL_SURFACE_TENSION,
  POOL_VISCOSITY,
  resetPool,
  setPoolBoost,
  setPoolGravity,
  setPoolHeater,
  setPoolSurfaceTension,
  setPoolViscosity,
  startPool,
  stepPool,
} from "../src/commands/pool.js";
import { stepsPerRealSecond } from "../src/commands/real_speed.js";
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
/** The canvas is drawn at the screen's own pixels, up to this many per CSS pixel, times the
 * Sharpness chosen. */
const MAX_PIXEL_RATIO = 2;

/** The Sharpness menu: the share of those pixels drawn along each side. */
const SHARPNESS = [
  { name: "Full", share: 1 },
  { name: "Medium (half the pixels)", share: Math.SQRT1_2 },
  { name: "Low (a quarter)", share: 0.5 },
];

/** Steps per frame when a scene starts. The droplets' wobble is over in a thousand steps, so they
 * start slowly; the kettle needs tens of thousands of steps to show anything, so it starts at
 * the most the slider offers. */
const DROPLET_STEPS = 3;
/** Kettle's pools start at as many as still leave a smooth picture on the M4 Max
 * (docs/features/app.md, "Decisions"). */
const POOL_STEPS = 12;

/** The GPU's frames still unfinished when the page stops handing it more. With one, the page
 * would wait for each frame before starting the next, and the GPU would idle until the display's
 * next refresh; with two, one is always waiting its turn (docs/features/app.md, "Decisions"). */
const FRAMES_IN_FLIGHT = 2;

/**
 * The two engines (CLAUDE.md, "Two engines"): each is a heading in the Scene menu, and its name
 * and line stay on screen with the controls hidden, so a visitor always knows which kind of
 * simulation this is.
 */
const ENGINES = {
  lab: { name: "Kettle Lab", line: "Physics first, checked against theory." },
  fun: { name: "Kettle Fun", line: "Made to be watched: some physics is bent." },
};

/**
 * The scenes the page offers, in the menu's order; the page opens on the first, or on the one its
 * address names by `key` (`?scene=boiling`). A scene's `kind` and its engine's key are what a
 * note's `data-scene` names (index.html). `options` are a droplet scene's.
 * @type {Array<{ name: string, key: string, engine: keyof typeof ENGINES,
 *   kind: "kettle" | "floating" | "floor" | "pushed" | "column" | "pool" | "plume",
 *   options?: Parameters<typeof startDroplet>[1] }>}
 */
const SCENES = [
  { name: "Boiling kettle", key: "kettle", engine: "lab", kind: "kettle" },
  { name: "Floating droplet", key: "floating", engine: "lab", kind: "floating" },
  ...FLOOR_ANGLES.map((angle) => ({
    name: `On a floor at ${angle}°`,
    key: `floor-${angle}`,
    engine: /** @type {const} */ ("lab"),
    kind: /** @type {const} */ ("floor"),
    options: { contactAngle: angle },
  })),
  {
    name: `Pushed along a floor, ${PUSH_WINDOW.receding}°–${PUSH_WINDOW.advancing}°`,
    key: "pushed",
    engine: "lab",
    kind: "pushed",
    options: { pushed: true },
  },
  { name: "Glass column", key: "column", engine: "lab", kind: "column", options: { column: true } },
  { name: "Pool with bubbles", key: "pool", engine: "fun", kind: "pool" },
  { name: "Boiling pool", key: "boiling", engine: "fun", kind: "plume" },
];

/**
 * The scene the page's own address names (`?scene=boiling`), as its place in SCENES; the first
 * when it names none or one that doesn't exist. Read once, as the page opens.
 */
const SCENE_AT_OPEN = Math.max(
  0,
  SCENES.findIndex((s) => s.key === new URLSearchParams(location.search).get("scene")),
);

/**
 * Put the scene's key in the address, without reloading, so a reload or a copied link opens it.
 * @param {typeof SCENES[number]} scene
 */
function nameInAddress({ key }) {
  const address = new URL(location.href);
  address.searchParams.set("scene", key);
  history.replaceState(null, "", address);
}

/** How often the pool or the kettle is measured for the numbers shown, in milliseconds. */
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

/**
 * The line for what the page is waiting for or what went wrong; empty while all is well.
 * @param {string} text @param {boolean} [error]
 */
function status(text, error = false) {
  const el = byId("status");
  el.textContent = text;
  el.className = error ? "error" : "";
}

/**
 * The numbers in the panel, a label beside each. The elements are made again only when the
 * labels change, so a selection or the layout isn't disturbed every frame.
 * @param {Array<[label: string, value: string]>} items
 */
function numbers(items) {
  const list = byId("numbers");
  const labels = items.map(([label]) => label).join("|");
  if (list.dataset.labels !== labels) {
    list.dataset.labels = labels;
    list.replaceChildren(...items.map(([label]) => {
      const item = document.createElement("div");
      const dt = document.createElement("dt");
      dt.textContent = label;
      item.append(dt, document.createElement("dd"));
      return item;
    }));
  }
  items.forEach(([, value], k) => {
    const dd = /** @type {HTMLElement} */ (list.children[k].lastChild);
    if (dd.textContent !== value) dd.textContent = value;
  });
}

/** @param {number} n */
const count = (n) => Math.round(n).toLocaleString("en-US");

/**
 * A share as a percentage with two figures that count, or more above 10%: 0.091 is "9.1%".
 * @param {number} share
 */
function percent(share) {
  const p = 100 * share;
  // From 99.5 up, two figures would round to three digits and print as "1.0e+2".
  return `${p >= 99.5 ? count(p) : p.toPrecision(2)}%`;
}

/**
 * A time as a reader says it: "8.4 s", "3 min 20 s".
 * @param {number} seconds
 */
function duration(seconds) {
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  return `${Math.floor(seconds / 60)} min ${Math.floor(seconds % 60)} s`;
}

/**
 * Room for the panel to stand beside the scene: a wide window, or a phone held sideways. The style
 * sheet (index.html) asks the same, the other way round.
 */
const PANEL_BESIDE = matchMedia(
  "(min-width: 60rem), (orientation: landscape) and (min-width: 40rem)",
);

/**
 * The shares of the picture the panel hides: of its width at the right, where the panel stands
 * beside the scene, or of its height at the foot, where it lies over a narrow window's foot. None
 * when folded.
 * @returns {{ covered: number, below: number }}
 */
function panelCovers() {
  const panel = byId("panel");
  if (panel.hidden) return { covered: 0, below: 0 };
  const { left, top } = panel.getBoundingClientRect();
  return PANEL_BESIDE.matches
    ? { covered: 1 - left / innerWidth, below: 0 }
    : { covered: 0, below: Math.max(0, 1 - top / innerHeight) };
}

/** Two taps closer than this in time (milliseconds) and in distance (CSS pixels) are a double tap. */
const DOUBLE_TAP_MS = 350, DOUBLE_TAP_PX = 30;

/** The panel's fold, full screen and their keys: they work whether or not the simulation does. */
function setUpWindow() {
  const panel = byId("panel"), foldButton = byId("fold");
  const fold = (/** @type {boolean} */ hidden) => {
    panel.hidden = hidden;
    foldButton.textContent = hidden ? "Show controls" : "Hide controls";
    foldButton.setAttribute("aria-expanded", String(!hidden));
  };
  fold(!PANEL_BESIDE.matches);
  foldButton.onclick = () => fold(!panel.hidden);

  const fullScreen = /** @type {HTMLButtonElement} */ (byId("full-screen"));
  fullScreen.hidden = !document.fullscreenEnabled;
  const toggleFullScreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      fullScreen.textContent = "Full screen refused";
      fullScreen.disabled = true;
    }
  };
  fullScreen.onclick = toggleFullScreen;
  document.onfullscreenchange = () => {
    fullScreen.textContent = document.fullscreenElement ? "Leave full screen" : "Full screen";
  };

  // Opening a note closes the one open before (index.html). When that one lay above, everything
  // below it moves up: the panel scrolls along, so the heading clicked stays under the mouse.
  for (const heading of document.querySelectorAll("#notes summary")) {
    heading.addEventListener("click", () => {
      const before = heading.getBoundingClientRect().top;
      requestAnimationFrame(() => {
        panel.scrollTop += heading.getBoundingClientRect().top - before;
      });
    });
  }

  addEventListener("keydown", (e) => {
    // With Ctrl or Cmd, a key is the browser's.
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key !== "h" && key !== "f") return;
    // A menu keeps the focus after a pick, and would take the letter as a choice: F in the Scene
    // menu would start the floating droplet.
    e.preventDefault();
    if (key === "h") fold(!panel.hidden);
    if (key === "f" && !fullScreen.hidden && !fullScreen.disabled) toggleFullScreen();
  });
}

/**
 * Show the engine's name and line, and the notes for a scene. A note names the kinds of scene or
 * the engine it is about, with spaces between; one without names is always shown.
 * @param {typeof SCENES[number]} scene
 */
function showNotes({ engine, kind }) {
  byId("engine").textContent = ENGINES[engine].name;
  byId("engine-line").textContent = ENGINES[engine].line;
  for (const note of document.querySelectorAll("[data-scene]")) {
    const el = /** @type {HTMLElement} */ (note);
    const about = (el.dataset.scene ?? "").split(" ");
    el.hidden = !about.includes(kind) && !about.includes(engine);
  }
}

/** @returns {Promise<void>} */
async function main() {
  // At once: the notes are there to read while the GPU opens, or if it cannot.
  showNotes(SCENES[SCENE_AT_OPEN]);
  const canvas = /** @type {HTMLCanvasElement} */ (byId("view"));
  const gpu = await openGpu();
  // The first GPU failure stops the loop below and stays on screen.
  /** @type {string | null} */
  let failure = null;
  watchGpu(gpu, (message) => {
    failure ??= `${message} Reload the page to start again.`;
    status(failure, true);
  });
  // A failure's message stays: nothing that finishes later may clear it.
  const clearStatus = () => {
    if (!failure) status("");
  };
  // Deno's DOM types don't know the "webgpu" canvas context, so say what it is.
  const context = /** @type {GPUCanvasContext | null} */ (
    /** @type {unknown} */ (canvas.getContext("webgpu"))
  );
  if (!context) throw new Error("This browser can't draw with WebGPU on a canvas.");
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device: gpu.device, format, alphaMode: "opaque" });

  status("Starting the simulation…");
  /** @param {typeof SCENES[number]} chosen @returns {Promise<Scene>} */
  const start = (chosen) =>
    chosen.kind === "pool"
      ? startPool(gpu)
      : chosen.kind === "plume"
      ? startPool(gpu, { bubbles: [], plume: POOL_PLUME })
      : chosen.kind === "kettle"
      ? startKettle(gpu)
      : startDroplet(gpu, chosen.options);
  /** @type {Scene} */
  let scene = await start(SCENES[SCENE_AT_OPEN]);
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
    const ratio = Math.min(devicePixelRatio, MAX_PIXEL_RATIO) * Number(sharpness.value);
    const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
    const height = Math.max(1, Math.round(canvas.clientHeight * ratio));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
  };

  // Every scene starts at Full; a choice made stays when the scene changes.
  const sharpness = /** @type {HTMLSelectElement} */ (byId("sharpness"));
  for (const { name, share } of SHARPNESS) sharpness.append(new Option(name, String(share)));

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
  for (const [key, { name }] of Object.entries(ENGINES)) {
    const group = document.createElement("optgroup");
    group.label = name;
    SCENES.forEach((s, k) => {
      if (s.engine === key) group.append(new Option(s.name, String(k)));
    });
    choice.append(group);
  }
  let shown = String(SCENE_AT_OPEN);
  choice.value = shown;
  const switchScene = async () => {
    shown = choice.value;
    switching = true;
    status("Starting the simulation…");
    // Reset, the push and gravity would reach the old scene, destroyed below, until the new one
    // is in place.
    reset.disabled = true;
    byId("speed-control").hidden = true;
    byId("push-control").hidden = true;
    byId("gravity-control").hidden = true;
    byId("pool-controls").hidden = true;
    byId("heater-control").hidden = true;
    // The frames still in flight read the old scene's buffers.
    await gpu.device.queue.onSubmittedWorkDone();
    endView(view);
    end();
    nameInAddress(SCENES[Number(shown)]);
    scene = await start(SCENES[Number(shown)]);
    view = await createView(scene, format);
    setViewMode(view, mode.value);
    clearStatus();
    showScene();
    checks = [];
    measuredAt = 0;
    // The two pool scenes hold different volumes of liquid.
    liquidAtStart = 0;
    reset.disabled = false;
    switching = false;
    countedFrom = performance.now();
    countedSteps = 0;
    rate = null;
  };

  // The speed, shown and used only where a step has a length in seconds: the kettle. Each new
  // scene starts at Full, and at its own steps per frame.
  const speed = /** @type {HTMLInputElement} */ (byId("speed"));
  speed.max = String(SPEEDS.length - 1);
  const speedText = () => {
    const share = SPEEDS[Number(speed.value)];
    byId("speed-value").textContent = share === Infinity
      ? "Full"
      : `${percent(share)} of real speed`;
  };
  speed.oninput = speedText;
  const showScene = () => {
    showNotes(SCENES[Number(shown)]);
    showPush();
    showGravity();
    showPool();
    showHeater();
    byId("speed-control").hidden = !isKettle(scene);
    speed.value = speed.max;
    speedText();
    steps.value = isKettle(scene) ? steps.max : String(isPool(scene) ? POOL_STEPS : DROPLET_STEPS);
    byId("steps-value").textContent = steps.value;
    pace = createPace();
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

  // The pool's three settings, shown and used only in the pool, and the plume's two, only in a
  // pool with a plume; each starts where the scene does. The sliders count in units a reader can
  // take in: gravity in 10⁻⁴, surface tension in 10⁻³, the heater in degrees above
  // boiling.
  const poolSliders = [
    {
      id: "pool-gravity",
      range: { min: 0, ...POOL_GRAVITY },
      unit: 1e-4,
      digits: 1,
      set: setPoolGravity,
    },
    {
      id: "pool-tension",
      range: POOL_SURFACE_TENSION,
      unit: 1e-3,
      digits: 1,
      set: setPoolSurfaceTension,
    },
    { id: "pool-viscosity", range: POOL_VISCOSITY, unit: 1, digits: 3, set: setPoolViscosity },
    {
      id: "pool-heater",
      range: POOL_HEATER,
      unit: 1,
      digits: 0,
      set: setPoolHeater,
      plume: true,
    },
    { id: "pool-boost", range: POOL_BOOST, unit: 1, digits: 0, set: setPoolBoost, plume: true },
  ].map(({ id, range, unit, digits, set, plume }) => {
    const input = /** @type {HTMLInputElement} */ (byId(id));
    input.min = String(range.min / unit);
    input.max = String(range.max / unit);
    const show = () => byId(`${id}-value`).textContent = Number(input.value).toFixed(digits);
    input.oninput = () => {
      show();
      if (isPool(scene) && (scene.plume || !plume) && !switching) {
        set(scene, Number(input.value) * unit);
      }
    };
    return () => {
      input.value = String(range.start / unit);
      show();
    };
  });
  const showPool = () => {
    byId("pool-controls").hidden = !isPool(scene);
    byId("plume-controls").hidden = !(isPool(scene) && scene.plume);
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

  // The pool's or the kettle's checks, measured about once a second: the numbers to show,
  // and the pool's liquid volume when the scene started.
  /** @type {Array<[string, string]>} */
  let checks = [];
  let measuredAt = 0, liquidAtStart = 0;
  const measure = async () => {
    if (isKettle(scene)) {
      const kettle = scene;
      const m = await measureKettle(kettle);
      if (kettle !== scene || failure) return;
      const share = (/** @type {number} */ mass) =>
        // Adding 0 turns a rounded "-0" into 0.
        `${(Number((100 * mass / kettle.startMass).toFixed(2)) + 0).toFixed(2)}%`;
      status(m.failed ? "The run has failed: press Reset." : "", m.failed);
      checks = m.failed ? [] : [
        ["Vapor on the block", `${count(m.attached)} cells`],
        ["Bubbles clear of it", `${count(m.risen)} cells`],
        ["On the roof", share(m.roofLiquid)],
        ["In the pocket", share(m.pocketLiquid)],
        ["Run back over the lip", share(m.returned)],
        ["Heat in, block", m.heatIn.toFixed(3)],
        ["Heat out, roof", m.heatOut.toFixed(3)],
        ["Mass", `${(Number((100 * (m.mass - 1)).toFixed(4)) + 0).toFixed(4)}%`],
        ["Fastest flow", m.fastest.toFixed(3)],
      ];
      return;
    }
    if (!isPool(scene)) return;
    const pool = scene;
    const m = await measurePool(pool);
    if (pool !== scene || failure) return;
    if (pool.lattice.steps <= 1 || !liquidAtStart) liquidAtStart = m.liquid;
    const failed = !Number.isFinite(m.liquid);
    status(failed ? "The run has failed at these settings: press Reset." : "", failed);
    checks = failed ? [] : [
      ["Liquid volume", `${(100 * (m.liquid / liquidAtStart - 1)).toFixed(4)}%`],
      ["Field", `${m.lowest.toFixed(4)} to ${m.highest.toFixed(4)}`],
      ["Fastest flow", m.speed.toFixed(3)],
      ...(pool.plume
        ? /** @type {Array<[string, string]>} */ ([
          ["Small bubbles", count(m.particles.length)],
          [
            "Liquid, on average",
            `${Math.abs(m.temperature).toFixed(2)}° ${
              m.temperature < 0 ? "below" : "above"
            } boiling`,
          ],
        ])
        : []),
    ];
  };

  const steps = /** @type {HTMLInputElement} */ (byId("steps"));
  steps.oninput = () => byId("steps-value").textContent = steps.value;
  let pace = createPace();

  // Steps a second: the steps the GPU finished, counted over about a second of the clock. Null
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
    clearStatus();
    if (!switching) reset.disabled = false;
  };
  pause.disabled = reset.disabled = choice.disabled = false;

  // A mouse, or one finger, turns the view; the right button or Shift slides it. Two fingers
  // pinch to zoom and slide the view as they move together. Each pointer down on the picture is
  // kept here, with where it was at the last move.
  /** @type {Map<number, { x: number, y: number }>} */
  const pointers = new Map();
  let pans = false;
  // Where a lone finger touched down; null once a second finger has joined it, until both lift.
  /** @type {{ x: number, y: number } | null} */
  let touchedAt = null;
  /** @type {{ x: number, y: number, at: number } | null} */
  let lastTap = null;
  const slide = (/** @type {number} */ dx, /** @type {number} */ dy) => {
    const { clientWidth, clientHeight } = canvas;
    const { covered, below } = panelCovers();
    panView(
      view,
      dx / clientHeight,
      -dy / clientHeight,
      clientWidth / clientHeight,
      covered,
      below,
    );
  };
  // The two fingers' middle and how far apart they are.
  const pinch = () => {
    const [a, b] = [...pointers.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, apart: Math.hypot(a.x - b.x, a.y - b.y) };
  };
  canvas.onpointerdown = (e) => {
    if (e.button !== 0 && e.button !== 2) return;
    if (pointers.size >= 2) return;
    // Ctrl-click is a Mac's right-click.
    pans = e.button === 2 || e.shiftKey || e.ctrlKey;
    touchedAt = pointers.size === 0 ? { x: e.clientX, y: e.clientY } : null;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    canvas.setPointerCapture(e.pointerId);
    canvas.classList.add("dragging");
  };
  canvas.onpointermove = (e) => {
    const from = pointers.get(e.pointerId);
    if (!from) return;
    if (switching) {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      return;
    }
    if (pointers.size === 1) {
      const dx = e.clientX - from.x, dy = e.clientY - from.y;
      // Dragging right turns the scene to the right: the camera goes the other way round.
      if (pans) slide(dx, dy);
      else orbitView(view, -dx * TURN_PER_PIXEL, dy * TURN_PER_PIXEL);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      return;
    }
    const before = pinch();
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const after = pinch();
    // Fingers spreading apart bring the camera nearer.
    if (before.apart > 0 && after.apart > 0) zoomView(view, before.apart / after.apart);
    slide(after.x - before.x, after.y - before.y);
  };
  canvas.onpointerup = canvas.onpointercancel = (e) => {
    if (!pointers.delete(e.pointerId)) return;
    // Lifting one of two fingers leaves the other turning the view from where it is now.
    if (pointers.size > 0) return;
    canvas.classList.remove("dragging");
    // A double-click is the browser's for a mouse; a double tap is counted here, since a touch
    // screen sends no double-click to a picture that takes its own gestures. A tap is a lone
    // finger lifted near where it touched down.
    const tapped = touchedAt && Math.hypot(e.clientX - touchedAt.x, e.clientY - touchedAt.y) <
        DOUBLE_TAP_PX;
    if (e.type !== "pointerup" || e.pointerType !== "touch" || !tapped) return;
    const now = performance.now();
    if (
      lastTap && now - lastTap.at < DOUBLE_TAP_MS &&
      Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < DOUBLE_TAP_PX
    ) {
      lastTap = null;
      if (!switching) recenterView(view);
    } else lastTap = { x: e.clientX, y: e.clientY, at: now };
  };
  // A pointer whose capture is lost without an up or a cancel (the system taking over a touch)
  // must not stay counted: a phantom finger would turn every drag into a pinch, and two would
  // block every touch until a reload. After an up it is gone already, and this does nothing.
  canvas.onlostpointercapture = (e) => {
    if (pointers.delete(e.pointerId) && pointers.size === 0) canvas.classList.remove("dragging");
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

  showScene();
  clearStatus();
  const rateLine = byId("rate-line");
  let inFlight = 0, frameAt = performance.now();
  for (;;) {
    await new Promise(requestAnimationFrame);
    if (failure) return;
    // The GPU has enough to do: leave this refresh out, so work can't pile up faster than it is
    // done.
    if (inFlight >= FRAMES_IN_FLIGHT) continue;
    if (choice.value !== shown) await switchScene();
    fit();
    let now = performance.now();
    // Steps a second real speed needs, where a step has a length in seconds.
    const needed = isKettle(scene) ? stepsPerRealSecond(scene.gravity, KETTLE_CELL_METRES) : null;
    let ran = 0;
    if (running) {
      const share = SPEEDS[Number(speed.value)];
      const asked = needed === null || share === Infinity ? Infinity : share * needed;
      ran = stepsDue(pace, asked, (now - frameAt) / 1000, Number(steps.value));
      if (ran > 0) step(ran);
    }
    frameAt = now;
    const target = context.getCurrentTexture().createView();
    const { covered, below } = panelCovers();
    drawView(view, target, canvas.width, canvas.height, covered, below);
    // Steps count once the GPU has finished them, so the rate shown is what it really manages.
    inFlight++;
    const counted = scene;
    gpu.device.queue.onSubmittedWorkDone().then(() => {
      inFlight--;
      if (counted === scene) countedSteps += ran;
    });
    if (!isDroplet(scene) && now - measuredAt >= MEASURE_EVERY) {
      measuredAt = now;
      // Measuring reads the whole field back: its time is no part of the simulation's speed.
      // The frames in flight finish first, on the clock, or their steps would be counted and
      // their time left out.
      await gpu.device.queue.onSubmittedWorkDone();
      const before = performance.now();
      await measure();
      const after = performance.now();
      countedFrom += after - before;
      frameAt += after - before;
      now = after;
    }
    if (now - countedFrom >= 1000) {
      rate = countedSteps * 1000 / (now - countedFrom);
      countedFrom = now;
      countedSteps = 0;
    }
    if (failure) return;
    const { nx, ny, nz } = scene.lattice.dims;
    /** @type {Array<[string, string]>} */
    const shownNumbers = [
      ["Step", count(scene.lattice.steps)],
      ["Steps a second", !running ? "paused" : rate === null ? "…" : count(rate)],
    ];
    if (needed !== null) {
      shownNumbers.push(
        ["Real speed", !running ? "paused" : rate === null ? "…" : percent(rate / needed)],
        ["Simulated", duration(scene.lattice.steps / needed)],
      );
    }
    shownNumbers.push(["Box", `${nx} × ${ny} × ${nz} cells`]);
    numbers(isDroplet(scene) ? shownNumbers : [...shownNumbers, ...checks]);
    // The same rate under the title, seen with the panel folded: on a phone, the one number
    // worth watching without opening it.
    const rateText = !running
      ? "Paused"
      : rate === null
      ? "Counting steps a second…"
      : `${count(rate)} steps a second`;
    if (rateLine.textContent !== rateText) rateLine.textContent = rateText;
  }
}

setUpWindow();
main().catch((e) => status(String(e instanceof Error ? e.message : e), true));
