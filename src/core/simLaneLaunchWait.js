// Only the lane supervisor decides when startup has failed.
export const SIM_WORKER_UNAVAILABLE_CODE = 'SIM_WORKER_UNAVAILABLE';
export const SIM_WORKER_UNAVAILABLE_TEXT = 'The simulation stopped. Retry to load this flight again.';

// A press subscribes to the existing boot result. Back or a replacement
// intent cancels only that subscription, never the worker's starting state.
export function observeSimLaneReady({ readyPromise, isClosed = () => false, onReady, onFail }) {
  let cancelled = false;
  if (isClosed()) onFail('closed');
  else Promise.resolve(readyPromise).then(
    result => {
      if (cancelled) return;
      if (result?.ok && !isClosed()) onReady();
      else onFail('failed');
    },
    () => { if (!cancelled) onFail('failed'); },
  );
  return () => { cancelled = true; };
}

// Quit while the simulation worker is dead, failed to start, or has not answered yet: no run
// ever started in that state, so there is nothing to save, and asking the dead worker to
// prepare would leave the Quit buttons doing nothing (closed worker) or hanging for minutes
// (silent worker). Returns the quit answer to give at once, or null to take the normal save path.
export function simLaneQuitShortcut({ hasLane, isClosed = () => false, readyOk = false } = {}) {
  if (hasLane !== true) return null;
  if (isClosed() === true || readyOk !== true) return { ok: true, reason: 'sim-lane-unavailable' };
  return null;
}
