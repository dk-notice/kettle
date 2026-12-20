// The speed control's pacing (src/commands/pace.js): the steps each frame of the page runs.

import { createPace, SPEEDS, stepsDue } from "../src/commands/pace.js";

/**
 * Steps run over a number of frames at a steady frame rate.
 * @param {number} stepsPerSecond @param {number} framesPerSecond @param {number} frames
 * @param {number} most
 */
function run(stepsPerSecond, framesPerSecond, frames, most) {
  const pace = createPace();
  let steps = 0;
  for (let k = 0; k < frames; k++) {
    steps += stepsDue(pace, stepsPerSecond, 1 / framesPerSecond, most);
  }
  return steps;
}

Deno.test("a speed limit runs the steps a second asked for at any frame rate, and a rate out of reach is not saved up", () => {
  // Ten seconds at 90 steps a second, on a 60 Hz and a 120 Hz display: 900 steps on both, though
  // neither frame rate divides into the rate.
  for (const fps of [60, 120]) {
    const steps = run(90, fps, 10 * fps, 40);
    if (Math.abs(steps - 900) > 1) throw new Error(`${fps} Hz: ${steps} steps, expected 900`);
  }
  // A rate below the frame rate still runs: 7 steps a second for 10 seconds at 120 Hz.
  const slow = run(7, 120, 1200, 40);
  if (Math.abs(slow - 70) > 1) throw new Error(`7 steps a second: ${slow} steps, expected 70`);
  // A rate each frame can't reach runs the most a frame may, every frame.
  const pace = createPace();
  for (let k = 0; k < 100; k++) {
    const n = stepsDue(pace, 1e6, 1 / 60, 40);
    if (n !== 40) throw new Error(`frame ${k}: ${n} steps, expected the most, 40`);
  }
  // Then the limit comes within reach (2 steps a frame): no burst of the steps missed.
  const after = stepsDue(pace, 120, 1 / 60, 40);
  if (after > 3) throw new Error(`${after} steps in the frame after the limit dropped: a burst`);
  // "Full" is the most a frame may run, and the speeds offered go past real speed.
  if (stepsDue(createPace(), Infinity, 1 / 60, 40) !== 40) throw new Error("Full is not the most");
  if (SPEEDS.at(-1) !== Infinity || !SPEEDS.some((s) => s > 1 && s < Infinity)) {
    throw new Error("the speeds offered stop at real speed");
  }
});
