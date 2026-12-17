// The benchmark page's controls. Everything it does is a command in src/commands/.

import { openGpu } from "../src/commands/gpu.js";
import { runBenchmarkSuite, SCHEMES, SIZES } from "../src/commands/benchmark.js";

/** @param {string} id @returns {HTMLElement} */
const byId = (id) => /** @type {HTMLElement} */ (document.getElementById(id));

const DEFAULT_SIZES = [32, 64, 128];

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

/** @param {number} x @param {number} digits */
const fmt = (x, digits) => x.toLocaleString("en-US", { maximumFractionDigits: digits });

/** @param {import("../src/commands/benchmark.js").BenchmarkRow} row */
function addRow(row) {
  const tr = document.createElement("tr");
  const time = row.gpuSeconds ?? row.wallSeconds;
  const cells = [
    row.scheme,
    `${row.size}³`,
    fmt(row.cells, 0),
    fmt(row.megabytes, 0),
    fmt(row.steps, 0),
    row.gpuSeconds === null ? `${fmt(time, 3)} clock` : fmt(time, 3),
    fmt(row.stepsPerSecond, 0),
    fmt(row.mlups, 0),
  ];
  for (const text of cells) {
    const td = document.createElement("td");
    td.textContent = text;
    tr.append(td);
  }
  byId("rows").append(tr);
}

/** @param {string} text @param {boolean} [error] */
function status(text, error = false) {
  const el = byId("status");
  el.textContent = text;
  el.className = error ? "error" : "";
}

/** @returns {Promise<void>} */
async function main() {
  checkboxes(byId("schemes"), SCHEMES, () => true);
  checkboxes(byId("sizes"), SIZES, (s) => DEFAULT_SIZES.includes(Number(s)));
  let gpu;
  try {
    gpu = await openGpu();
  } catch (e) {
    byId("gpu").textContent = String(e instanceof Error ? e.message : e);
    return;
  }
  byId("gpu").textContent = `GPU: ${gpu.adapterName}. Timestamps: ${
    gpu.timestamps ? "yes" : "no, timing by the clock"
  }.`;
  const run = /** @type {HTMLButtonElement} */ (byId("run"));
  const stop = /** @type {HTMLButtonElement} */ (byId("stop"));
  run.disabled = false;
  /** @type {AbortController | null} */
  let controller = null;
  stop.onclick = () => {
    controller?.abort();
    status("Stopping after this row…");
  };
  run.onclick = async () => {
    const schemes = /** @type {import("../src/commands/benchmark.js").Scheme[]} */ (
      checkedValues(byId("schemes"))
    );
    const sizes = checkedValues(byId("sizes")).map(Number);
    controller = new AbortController();
    run.disabled = true;
    stop.disabled = false;
    byId("rows").replaceChildren();
    status("Running…");
    try {
      const rows = await runBenchmarkSuite(gpu, {
        schemes,
        sizes,
        signal: controller.signal,
        onRow: addRow,
      });
      status(controller.signal.aborted ? `Stopped after ${rows.length} rows.` : "Done.");
    } catch (e) {
      status(String(e instanceof Error ? e.message : e), true);
    } finally {
      run.disabled = false;
      stop.disabled = true;
    }
  };
}

main();
