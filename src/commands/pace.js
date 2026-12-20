// The speed control: how many simulation steps a frame of the page runs, so the simulation keeps
// to a chosen number of steps a second whatever the display's refresh rate. A scene with a time
// scale (the kettle) asks for a fraction of real speed; "Full" asks for all the GPU manages.

/**
 * The speeds the page offers, as fractions of real speed. They don't stop at real speed
 * (owner, 2026-12-17): hardware years from now may run faster than real time. Infinity is
 * "Full": as many steps as each frame allows.
 */
export const SPEEDS = [0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, Infinity];

/**
 * @typedef {object} Pace
 * @property {number} owed steps the clock has earned and no frame has run yet; under one, except
 *   while the frames can't keep up
 */

/** @returns {Pace} */
export function createPace() {
  return { owed: 0 };
}

/**
 * The steps to run in this frame. Parts of a step carry over to the next frame, so a rate lower
 * than the frame rate runs a step every few frames. Steps a slow GPU could not run are dropped,
 * not saved up: when the limit is out of reach the simulation runs as fast as it can, and does
 * not burst when it is reached again.
 * @param {Pace} pace
 * @param {number} stepsPerSecond the rate asked for; Infinity for all a frame allows
 * @param {number} elapsedSeconds since the frame before
 * @param {number} most the most steps one frame may run
 * @returns {number}
 */
export function stepsDue(pace, stepsPerSecond, elapsedSeconds, most) {
  if (stepsPerSecond === Infinity) {
    pace.owed = 0;
    return most;
  }
  pace.owed += stepsPerSecond * elapsedSeconds;
  const count = Math.min(Math.floor(pace.owed), most);
  pace.owed = Math.min(pace.owed - count, 1);
  return count;
}
