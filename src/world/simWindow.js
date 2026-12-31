// How wide the player's window is, as the rules see it. One of four steps, rounded up, kept with the
// run (state.meta.simWindow) so a replay and a load read the same value. It only ever grows.
export const SIM_WINDOW_ASPECTS = Object.freeze([16 / 9, 21 / 9, 32 / 9, 48 / 9]);
export const SIM_WINDOW_WIDEST = SIM_WINDOW_ASPECTS.length - 1;

export function simWindowStep(width, height) {
  if (!(width > 0) || !(height > 0) || !Number.isFinite(width / height)) return null;
  // A window a few pixels over a named shape (taskbars, rounding) is still that shape.
  const step = SIM_WINDOW_ASPECTS.findIndex(aspect => width / height <= aspect * 1.03);
  return step < 0 ? SIM_WINDOW_WIDEST : step;
}

export const isSimWindow = step => Number.isInteger(step) && step >= 0 && step < SIM_WINDOW_ASPECTS.length;

/** The step this run was given, or null when nobody has named a window. */
export function simWindowOf(state) {
  const step = state?.meta?.simWindow;
  return isSimWindow(step) ? step : null;
}

/** Record the window at the start of a run; later calls can only widen it. */
export function noteSimWindow(state, width, height) {
  const meta = state?.meta, step = simWindowStep(width, height);
  if (!meta || step === null) return;
  if (!isSimWindow(meta.simWindow) || step > meta.simWindow) meta.simWindow = step;
}
