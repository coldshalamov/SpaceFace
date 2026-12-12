// A bounded, tab-local record survives the worker restart. Keep only timing
// data already collected by the hitch recorder, never commands or save data.
export function recordWorkerStop(state, site) {
  const record = {
    version: state.meta?.version, seed: state.meta?.seed, tick: state.tick,
    reason: site === 'heartbeat' || site === 'worker-error' ? site : 'lane-failure',
    hitches: [],
  };
  try {
    const ring = state.hitchRecorder?.ringReport('worker-stopped');
    if (ring) {
      const since = ring.sessionSeconds * 1000 - 10000;
      for (const { atMs, ms, tick, class: cause } of ring.worst) {
        if (atMs >= since) record.hitches.push({ atMs, ms, tick, cause });
      }
    }
  } catch { /* the graphics context can fail at the same time */ }
  try { globalThis.window?.sessionStorage?.setItem('spaceface.worker-last-stop', JSON.stringify(record)); }
  catch { /* recovery still runs when storage is full or denied */ }
}
