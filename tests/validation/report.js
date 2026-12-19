// Writing the validation report: Markdown pages with SVG charts in docs/validation/, so an
// engineer can read the results on GitHub without running anything. The charts are drawn here,
// with no library (CLAUDE.md, "No libraries").

import { adapterNameOf } from "../../src/commands/gpu.js";
import { FACTOR, guardNumbers, ROUNDING_FACTOR } from "./approved.js";

const REPORT_DIR = new URL("../../docs/validation/", import.meta.url);

/**
 * A data series: a line through its points, or dots at them.
 * @typedef {object} Series
 * @property {string} name legend text
 * @property {Array<[number, number]>} points
 * @property {"line" | "dots"} style
 */

/**
 * @typedef {object} Chart
 * @property {string} title
 * @property {string} xLabel
 * @property {string} yLabel
 * @property {Series[]} series
 * @property {boolean} [logX] logarithmic x axis
 * @property {boolean} [logY] logarithmic y axis
 * @property {boolean} [sameScale] one unit as long on both axes, for shapes (linear axes only)
 */

// Two colours that stay apart for colour-blind readers and in print: simulation and theory.
const COLOURS = ["#1f6fb4", "#d1661f", "#2a9d57", "#7a4fb5"];
const WIDTH = 640, HEIGHT = 400;
const MARGIN = { left: 72, right: 20, top: 36, bottom: 56 };

/** @param {string} s @returns {string} */
const escape = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Round, readable tick values across [lo, hi].
 * @param {number} lo @param {number} hi @param {boolean} log
 * @returns {number[]}
 */
function ticks(lo, hi, log) {
  if (log) {
    const out = [];
    for (let e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e++) {
      for (const m of [1, 2, 5]) {
        const v = m * 10 ** e;
        if (v >= lo * 0.999 && v <= hi * 1.001) out.push(v);
      }
    }
    return out;
  }
  const raw = (hi - lo) / 6;
  const step10 = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * step10).find((s) => s >= raw) ?? raw;
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) {
    out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  }
  return out;
}

/** @param {number} v @returns {string} a short label for a tick */
function tickLabel(v) {
  if (v === 0) return "0";
  const a = Math.abs(v);
  return a >= 1e4 || a < 1e-3 ? v.toExponential(0) : String(Number(v.toPrecision(3)));
}

/**
 * The chart as an SVG document.
 * @param {Chart} chart
 * @returns {string}
 */
export function svgChart(
  { title, xLabel, yLabel, series, logX = false, logY = false, sameScale = false },
) {
  const all = series.flatMap((s) => s.points);
  // A log axis can't show zero or less; refuse rather than loop forever looking for its ticks.
  if (all.some(([x, y]) => (logX && !(x > 0)) || (logY && !(y > 0)))) {
    throw new Error(`chart "${title}": a log axis needs values above zero`);
  }
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  /** @param {number[]} v @param {boolean} log @returns {[number, number]} */
  const range = (v, log) => {
    let lo = Math.min(...v), hi = Math.max(...v);
    // Half a step of room either side, so points and lines stay off the frame.
    if (log) return [10 ** Math.floor(Math.log10(lo / 1.5)), 10 ** Math.ceil(Math.log10(hi * 1.5))];
    if (lo === hi) [lo, hi] = [lo - 1, hi + 1];
    const pad = (hi - lo) * 0.05;
    return [lo - pad, hi + pad];
  };
  let [x0, x1] = range(xs, logX), [y0, y1] = range(ys, logY);
  const plotW = WIDTH - MARGIN.left - MARGIN.right, plotH = HEIGHT - MARGIN.top - MARGIN.bottom;
  if (sameScale) {
    if (logX || logY) throw new Error(`chart "${title}": same scale needs linear axes`);
    // Widen the axis with fewer units a pixel, about its middle, to match the other.
    const perPixel = Math.max((x1 - x0) / plotW, (y1 - y0) / plotH);
    const xm = (x0 + x1) / 2, ym = (y0 + y1) / 2;
    [x0, x1] = [xm - perPixel * plotW / 2, xm + perPixel * plotW / 2];
    [y0, y1] = [ym - perPixel * plotH / 2, ym + perPixel * plotH / 2];
  }
  /** @param {number} v @param {number} lo @param {number} hi @param {boolean} log */
  const frac = (v, lo, hi, log) =>
    log ? Math.log(v / lo) / Math.log(hi / lo) : (v - lo) / (hi - lo);
  /** @param {number} x */
  const px = (x) => MARGIN.left + frac(x, x0, x1, logX) * plotW;
  /** @param {number} y */
  const py = (y) => MARGIN.top + (1 - frac(y, y0, y1, logY)) * plotH;
  const f = (/** @type {number} */ v) => v.toFixed(1);

  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" ` +
    `viewBox="0 0 ${WIDTH} ${HEIGHT}" font-family="Helvetica, Arial, sans-serif" font-size="12">`,
    `<rect width="${WIDTH}" height="${HEIGHT}" fill="white"/>`,
    `<text x="${WIDTH / 2}" y="22" text-anchor="middle" font-size="14">${escape(title)}</text>`,
  ];
  for (const t of ticks(x0, x1, logX)) {
    parts.push(
      `<line x1="${f(px(t))}" x2="${f(px(t))}" y1="${MARGIN.top}" y2="${MARGIN.top + plotH}" ` +
        `stroke="#e4e4e4"/>`,
      `<text x="${f(px(t))}" y="${MARGIN.top + plotH + 16}" text-anchor="middle">${
        tickLabel(t)
      }</text>`,
    );
  }
  for (const t of ticks(y0, y1, logY)) {
    parts.push(
      `<line x1="${MARGIN.left}" x2="${MARGIN.left + plotW}" y1="${f(py(t))}" y2="${f(py(t))}" ` +
        `stroke="#e4e4e4"/>`,
      `<text x="${MARGIN.left - 6}" y="${f(py(t) + 4)}" text-anchor="end">${tickLabel(t)}</text>`,
    );
  }
  parts.push(
    `<rect x="${MARGIN.left}" y="${MARGIN.top}" width="${plotW}" height="${plotH}" fill="none" ` +
      `stroke="#555"/>`,
    `<text x="${MARGIN.left + plotW / 2}" y="${HEIGHT - 14}" text-anchor="middle">${
      escape(xLabel)
    }</text>`,
    `<text transform="translate(16 ${MARGIN.top + plotH / 2}) rotate(-90)" ` +
      `text-anchor="middle">${escape(yLabel)}</text>`,
  );
  series.forEach((s, k) => {
    const colour = COLOURS[k % COLOURS.length];
    if (s.style === "line") {
      const d = s.points.map(([x, y], i) => `${i ? "L" : "M"}${f(px(x))} ${f(py(y))}`).join(" ");
      parts.push(`<path d="${d}" fill="none" stroke="${colour}" stroke-width="2"/>`);
    } else {
      for (const [x, y] of s.points) {
        parts.push(`<circle cx="${f(px(x))}" cy="${f(py(y))}" r="3.5" fill="${colour}"/>`);
      }
    }
    const ly = MARGIN.top + 16 + 18 * k, lx = MARGIN.left + plotW - 190;
    parts.push(
      s.style === "line"
        ? `<line x1="${lx}" x2="${lx + 20}" y1="${ly - 4}" y2="${ly - 4}" stroke="${colour}" ` +
          `stroke-width="2"/>`
        : `<circle cx="${lx + 10}" cy="${ly - 4}" r="3.5" fill="${colour}"/>`,
      `<text x="${lx + 28}" y="${ly}">${escape(s.name)}</text>`,
    );
  });
  parts.push("</svg>");
  return parts.join("\n") + "\n";
}

/**
 * Write a report page and its charts to docs/validation/, and check the page's marked numbers
 * against the approved ones (approved.js). The page ends with that comparison.
 * @param {string} name page file name without extension, e.g. "one-phase-flow"
 * @param {string} markdown the page; refer to a chart as `![...](name-chart.svg)`
 * @param {Record<string, Chart>} charts SVG file name (without extension) to chart
 * @param {import("./approved.js").Numbers} [numbers] the numbers that carry a pass mark; left
 *   out by a run that failed before it had any
 * @returns {Promise<string[]>} a line for each number that moved too far from its approved
 *   value: the suite fails on any, after the page is written
 */
export async function writeReport(name, markdown, charts, numbers) {
  await Deno.mkdir(REPORT_DIR, { recursive: true });
  for (const [file, chart] of Object.entries(charts)) {
    await Deno.writeTextFile(new URL(`${file}.svg`, REPORT_DIR), svgChart(chart));
  }
  const { run, gpu } = await producedBy();
  let guard = "";
  /** @type {string[]} */
  let moved = [];
  if (numbers) {
    const verdict = await guardNumbers(name, numbers, run, gpu);
    moved = verdict.moved;
    guard = `\n\n${guardSection(verdict, numbers)}`;
  }
  await Deno.writeTextFile(
    new URL(`${name}.md`, REPORT_DIR),
    `${markdown.trimEnd()}${guard}\n\n---\n\n*Produced at ${run}, on ${gpu}.*\n`,
  );
  return moved;
}

/**
 * Write a picture a suite drew itself (a cross-section, say) beside its page.
 * @param {string} file SVG file name without extension @param {string} svg
 */
export async function writePicture(file, svg) {
  await Deno.mkdir(REPORT_DIR, { recursive: true });
  await Deno.writeTextFile(new URL(`${file}.svg`, REPORT_DIR), svg);
}

/**
 * Fail the suite if the guard found a number that moved. Called last, after the pass marks'
 * own failures, so those are reported first.
 * @param {string[]} moved what writeReport returned
 */
export function failIfMoved(moved) {
  if (moved.length > 0) {
    throw new Error(
      `moved since the last approved run (look at it; docs/features/validation-report.md, ` +
        `"The guard"): ${moved.join("; ")}`,
    );
  }
}

/**
 * The page's section on the guard: each marked number beside its approved value.
 * @param {Awaited<ReturnType<typeof guardNumbers>>} verdict
 * @param {import("./approved.js").Numbers} numbers
 * @returns {string}
 */
function guardSection({ moved, unapproved, rows, approvedBy }, numbers) {
  const status = (/** @type {string} */ name) =>
    moved.some((line) => line.startsWith(name + ":"))
      ? "**moved**"
      : unapproved.includes(name)
      ? "new"
      : "ok";
  const rounding = rows.some((r) => numbers[r[0]] && "rounding" in numbers[r[0]]);
  const intro = approvedBy
    ? `Each number with a pass mark, as how far it is from where it should be, beside the same\n` +
      `number from the last approved run (${approvedBy}).\n` +
      `The suite fails when one is more than ${FACTOR} times as far off as approved, however much\n` +
      `room its pass mark leaves` +
      (rounding
        ? `; a number that is rounding noise (a run come to rest, the mass over a\n` +
          `long run) may be ${ROUNDING_FACTOR} times as far off `
        : ` `) +
      `(\`docs/features/validation-report.md\`, "The guard").`
    : `This suite has no approved numbers on file yet, so nothing was compared\n` +
      `(\`docs/features/validation-report.md\`, "The guard").`;
  return `## Against the last approved run\n\n${intro}\n\n${
    table(
      ["Number", "Approved", "This run", ""],
      rows.map((r) => [
        ...r,
        status(r[0]) + (numbers[r[0]] && "rounding" in numbers[r[0]] ? " (rounding noise)" : ""),
      ]),
    )
  }${moved.length > 0 ? `\n\n${moved.map((line) => `- **${line}**`).join("\n")}` : ""}`;
}

/**
 * Where a page came from: the commit it was produced at and whether the checkout had
 * uncommitted changes (scripts/test.sh passes both in KETTLE_RUN), and the GPU, so a reader can
 * tell which code and machine a number came from.
 * @returns {Promise<{ run: string, gpu: string }>}
 */
async function producedBy() {
  let run = "";
  try {
    run = Deno.env.get("KETTLE_RUN") ?? "";
  } catch {
    // No permission to read it: not run through scripts/test.sh.
  }
  const adapter = await navigator.gpu?.requestAdapter({ powerPreference: "high-performance" });
  return {
    run: run || "an unknown commit (not run through scripts/test.sh)",
    gpu: adapter ? adapterNameOf(adapter) : "no GPU",
  };
}

/**
 * A Markdown table.
 * @param {string[]} head @param {Array<Array<string | number>>} rows
 * @returns {string}
 */
export function table(head, rows) {
  const line = (/** @type {Array<string | number>} */ cells) => `| ${cells.join(" | ")} |`;
  return [line(head), line(head.map(() => "---")), ...rows.map(line)].join("\n");
}
