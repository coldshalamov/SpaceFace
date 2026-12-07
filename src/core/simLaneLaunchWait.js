// The Launch press waits for the sim worker to be ready. That wait has a hard ceiling: a worker
// that never answers (or died) ends in the "could not finish" pane with Retry, never a veil with
// no way out. The 180 s boot window in main.js stays what it is; this clock starts at the press.
export const SIM_WORKER_LAUNCH_WAIT_MS = 15_000;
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
