// The real-speed table (src/commands/real_speed.js) and the unit conversion behind it.

import { realSpeedTable, stepsPerRealSecond } from "../src/commands/real_speed.js";

/** @param {number} got @param {number} want @param {number} rel @param {string} what */
function near(got, want, rel, what) {
  if (!(Math.abs(got - want) <= rel * want)) throw new Error(`${what}: ${got}, expected ${want}`);
}

Deno.test("the real-speed table gives the published budget at lattice gravity 3e-5 and adds flow and temperature times", () => {
  /** @param {string} kernel @param {number} stepsPerSecond */
  const row = (kernel, stepsPerSecond) => ({
    kernel,
    size: 100,
    cells: 1e6,
    megabytes: 1,
    steps: 1000,
    gpuSeconds: 1,
    wallSeconds: 1,
    stepsPerSecond,
    mlups: stepsPerSecond,
  });
  // 3,000 steps/s of flow and 6,000 of temperature make 2,000 full steps a second.
  const rows = [row("flow", 3000), row("temp", 6000), { ...row("flow", 1), size: 50 }];
  const table = realSpeedTable(rows, { flow: "flow", temperature: "temp", gravity: 3e-5 });
  // Size 50 has no temperature row, so only size 100 appears, once per cell size.
  if (table.length !== 2 || table.some((r) => r.size !== 100)) {
    throw new Error(`expected two rows for size 100, got ${JSON.stringify(table)}`);
  }
  const [mm1, mm2] = table;
  near(mm1.stepsPerSecond, 2000, 1e-9, "full steps a second");
  // docs/features/real-speed.md: at 3e-5, real speed needs about 18,000 steps a second with 1 mm cells
  // and 12,800 with 2 mm cells; bubbles depart at about 46 cells (Li, Yu & Luo 2022).
  near(mm1.stepsNeeded, 18000, 0.01, "steps needed, 1 mm");
  near(mm2.stepsNeeded, 12800, 0.01, "steps needed, 2 mm");
  near(mm1.fraction, 2000 / mm1.stepsNeeded, 1e-9, "fraction of real speed");
  // What the app's kettle shows is worked out from the same number.
  near(stepsPerRealSecond(3e-5, 0.001), mm1.stepsNeeded, 1e-9, "a running scene's steps needed");
  near(mm1.bubbleCells, 46, 0.01, "bubble cells");
  near(mm2.bubbleMetres, 0.092, 0.01, "bubble size, 2 mm");
  near(mm1.bubblesAcross, 100 / 46.2, 0.01, "bubbles across");
  // nu dx² / dt: 0.1 × (1 mm)² / 55.3 µs = 1.8e-3 m²/s.
  near(mm1.viscosity, 1.81e-3, 0.01, "viscosity, 1 mm");
});
