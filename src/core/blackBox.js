// A bounded, tab-local record survives the worker restart. Keep only timing
// data already collected by the hitch recorder, never commands or save data.
import STORAGE_KEYS from '../save/storageKeys.json' with { type: 'json' };

export const WORKER_LAST_STOP_KEY = STORAGE_KEYS.ephemeralTabKeys.workerLastStop;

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
  try { globalThis.window?.sessionStorage?.setItem(WORKER_LAST_STOP_KEY, JSON.stringify(record)); }
  catch { /* recovery still runs when storage is full or denied */ }
}
