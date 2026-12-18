// The benchmark page's controls. Everything it does is a command in src/commands/.

import { openGpu, watchGpu } from "../src/commands/gpu.js";
import { kernelsFor, runBenchmarkSuite, SIZES } from "../src/commands/benchmark.js";
import { DEFAULT_GRAVITY, realSpeedTable } from "../src/commands/real_speed.js";

/** @param {string} id @returns {HTMLElement} */
const byId = (id) => /** @type {HTMLElement} */ (document.getElementById(id));

const DEFAULT_SIZES = [32, 64, 128];
/** The real-speed table's kernels at first: the ones the simulation uses
 * (docs/features/real-speed.md). */
const DEFAULT_FLOW = "esoteric-pull + force, cascaded";
const DEFAULT_TEMPERATURE = "temperature, finite difference";

/**
 * Add a checkbox per value to a container.
 * @param {HTMLElement} container @param {ReadonlyArray<string | number>} values
 * @param {(v: string | number) => boolean} checked
 */
function checkboxes(container, values, checked) {
  for (const value of values) {
    const label = document.createElement("label");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.value = String(value);
    box.checked = checked(value);
    label.append(box, ` ${value}`);
    container.append(label);
  }
}

/** @param {HTMLElement} container @returns {string[]} the checked values */
function checkedValues(container) {
  return [...container.querySelectorAll("input:checked")].map((b) =>
    /** @type {HTMLInputElement} */ (b).value
  );
}

/**
 * Fill a select with options, choosing one.
 * @param {HTMLSelectElement} select @param {ReadonlyArray<string>} values @param {string} chosen
 */
function options(select, values, chosen) {
  for (const value of values) select.append(new Option(value, value, false, value === chosen));
}

/** @param {number} x @param {number} digits */
const fmt = (x, digits) => x.toLocaleString("en-US", { maximumFractionDigits: digits });

/** @param {HTMLElement} body @param {ReadonlyArray<string>} cells */
function addTableRow(body, cells) {
  const tr = document.createElement("tr");
  for (const text of cells) {
    const td = document.createElement("td");
    td.textContent = text;
    tr.append(td);
  }
  body.append(tr);
}

/** @param {import("../src/commands/benchmark.js").BenchmarkRow} row */
function addRow(row) {
  const time = row.gpuSeconds ?? row.wallSeconds;
  addTableRow(byId("rows"), [
    row.kernel,
    `${row.size}³`,
    fmt(row.cells, 0),
    fmt(row.megabytes, 0),
    fmt(row.steps, 0),
    row.gpuSeconds === null ? `${fmt(time, 3)} clock` : fmt(time, 3),
    fmt(row.stepsPerSecond, 0),
    fmt(row.mlups, 0),
  ]);
}

/**
 * Redraw the real-speed table from the rows measured so far.
 * @param {ReadonlyArray<import("../src/commands/benchmark.js").BenchmarkRow>} rows
 */
function showRealSpeed(rows) {
  const flow = /** @type {HTMLSelectElement} */ (byId("flow-kernel")).value;
  const temperature = /** @type {HTMLSelectElement} */ (byId("temperature-kernel")).value;
  const gravity = Number(/** @type {HTMLInputElement} */ (byId("gravity")).value);
  const body = byId("real-speed");
  body.replaceChildren();
  if (!(gravity > 0)) {
    byId("real-speed-note").textContent = "The lattice gravity must be a positive number.";
    return;
  }
  const table = realSpeedTable(rows, { flow, temperature, gravity });
  byId("real-speed-note").textContent = table.length
    ? ""
    : "Run the benchmark with both kernels chosen above to fill the table.";
  for (const r of table) {
    addTableRow(body, [
      `${r.size}³`,
      `${fmt(r.cellMetres * 1000, 1)} mm`,
      `${fmt(r.edgeMetres * 100, 1)} cm`,
      fmt(r.stepsPerSecond, 0),
      fmt(r.stepsNeeded, 0),
      `${fmt(r.fraction * 100, 1)}%`,
      `${fmt(r.bubbleMetres * 100, 1)} cm (${fmt(r.bubbleCells, 0)} cells)`,
      fmt(r.bubblesAcross, 1),
      fmt(r.viscosity * 1e6, 0),
      fmt(r.viscosityVsWater, 0),
    ]);
  }
}

/** @param {string} text @param {boolean} [error] */
function status(text, error = false) {
  const el = byId("status");
  el.textContent = text;
  el.className = error ? "error" : "";
}

/** @returns {Promise<void>} */
async function main() {
  let gpu;
  try {
    gpu = await openGpu();
  } catch (e) {
    byId("gpu").textContent = String(e instanceof Error ? e.message : e);
    return;
  }
  const kernels = kernelsFor(gpu);
  checkboxes(byId("kernels"), kernels.map((k) => k.name), () => true);
  checkboxes(byId("sizes"), SIZES, (s) => DEFAULT_SIZES.includes(Number(s)));
  /** @param {"flow" | "temperature"} part */
  const named = (part) => kernels.filter((k) => k.part === part).map((k) => k.name);
  options(/** @type {HTMLSelectElement} */ (byId("flow-kernel")), named("flow"), DEFAULT_FLOW);
  options(
    /** @type {HTMLSelectElement} */ (byId("temperature-kernel")),
    named("temperature"),
    DEFAULT_TEMPERATURE,
  );
  /** @type {HTMLInputElement} */ (byId("gravity")).value = String(DEFAULT_GRAVITY);
  byId("gpu").textContent = `GPU: ${gpu.adapterName}. Timestamps: ${
    gpu.timestamps ? "yes" : "no, timing by the clock"
  }. 16-bit storage: ${gpu.f16 ? "yes" : "no"}.`;

  /** @type {import("../src/commands/benchmark.js").BenchmarkRow[]} */
  let measured = [];
  for (const id of ["flow-kernel", "temperature-kernel", "gravity"]) {
    byId(id).addEventListener("input", () => showRealSpeed(measured));
  }
  const run = /** @type {HTMLButtonElement} */ (byId("run"));
  const stop = /** @type {HTMLButtonElement} */ (byId("stop"));
  run.disabled = false;
  /** @type {AbortController | null} */
  let controller = null;
  // The first GPU failure ends the run and stays on screen: rows after it would mean nothing.
  /** @type {string | null} */
  let failure = null;
  watchGpu(gpu, (message) => {
    failure ??= `${message} Reload the page to start again.`;
    controller?.abort();
    run.disabled = stop.disabled = true;
    status(failure, true);
  });
  stop.onclick = () => {
    controller?.abort();
    status("Stopping after this row…");
  };
  run.onclick = async () => {
    const sizes = checkedValues(byId("sizes")).map(Number);
    controller = new AbortController();
    run.disabled = true;
    stop.disabled = false;
    byId("rows").replaceChildren();
    measured = [];
    showRealSpeed(measured);
    status("Running…");
    try {
      const rows = await runBenchmarkSuite(gpu, {
        kernels: checkedValues(byId("kernels")),
        sizes,
        signal: controller.signal,
        onRow: (row) => {
          measured.push(row);
          addRow(row);
          showRealSpeed(measured);
        },
      });
      if (!failure) {
        status(controller.signal.aborted ? `Stopped after ${rows.length} rows.` : "Done.");
      }
    } catch (e) {
      status(failure ?? String(e instanceof Error ? e.message : e), true);
    } finally {
      run.disabled = failure !== null;
      stop.disabled = true;
    }
  };
}

main();
