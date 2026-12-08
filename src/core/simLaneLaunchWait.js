// The Launch press waits for the sim worker to be ready. That wait has a hard ceiling: a worker
// that never answers (or died) ends in the "could not finish" pane with Retry, never a veil with
// no way out. The 180 s boot window in main.js stays what it is; this clock starts at the press.
export const SIM_WORKER_LAUNCH_WAIT_MS = 60_000;
export const SIM_WORKER_UNAVAILABLE_CODE = 'SIM_WORKER_UNAVAILABLE';
export const SIM_WORKER_UNAVAILABLE_TEXT = 'The opening did not finish loading. Try Launch again.';

/**
 * Wait for `readyPromise` (resolves `{ ok }`) for at most `timeoutMs`.
 * Exactly one of `onReady()` / `onFail(reason)` runs, once; a late answer after the failure is
 * dropped so it cannot start a launch underneath the failure pane.
 * Returns `cancel()` for a press that is replaced.
 */
export function waitForSimLaneLaunch({
  readyPromise, isClosed = () => false, onReady, onFail,
  timeoutMs = SIM_WORKER_LAUNCH_WAIT_MS, setTimer = setTimeout, clearTimer = clearTimeout,
}) {
  let done = false;
  let timer = null;
  const finish = (fn, arg) => {
    if (done) return;
    done = true;
    if (timer !== null) clearTimer(timer);
    timer = null;
    fn(arg);
  };
  if (isClosed() === true) {
    finish(onFail, 'closed');
    return () => {};
  }
  timer = setTimer(() => finish(onFail, 'timeout'), timeoutMs);
  Promise.resolve(readyPromise).then(
    (ready) => finish(ready && ready.ok === true ? onReady : onFail, 'failed'),
    () => finish(onFail, 'failed'),
  );
  return () => { done = true; if (timer !== null) clearTimer(timer); timer = null; };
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
