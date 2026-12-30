// What stopped the simulation, kept across the reload that recovers from it.
// The restart succeeds in silence, so this is the only trace of the fault. It
// holds the error, where the game was and the hitch recorder's timing data,
// never commands or save data.
import { describeError } from './errorText.js';
import { wallNowIso } from './wallNow.js';
import STORAGE_KEYS from '../save/storageKeys.json' with { type: 'json' };

export const WORKER_LAST_STOP_KEY = STORAGE_KEYS.ephemeralTabKeys.workerLastStop;

/** Read the stop while the world still stands, and return the write: recovery tears the runtime
 *  down and saves its checkpoint in between. */
export function captureWorkerStop(state, message, site) {
  // A failure with a stack passes it as the site.
  const { message: text, stack } = describeError({ message, stack: site });
  const record = {
    version: state.meta?.version, seed: state.meta?.seed, tick: state.tick,
    at: wallNowIso(), message: text, stack,
    sector: state.world?.currentSectorId, mode: state.mode,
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
  return () => {
    try { globalThis.window?.sessionStorage?.setItem(WORKER_LAST_STOP_KEY, JSON.stringify(record)); }
    catch { /* recovery still runs when storage is full or denied */ }
    // The desktop shell keeps it as a crash report, which outlives the tab.
    try { globalThis.window?.spacefaceShell?.reportSimulationStop?.(record); }
    catch { /* the shell can be closing */ }
  };
}

/** The last time the simulation stopped in this tab, or null. */
export function lastWorkerStop() {
  try { return JSON.parse(globalThis.window?.sessionStorage?.getItem(WORKER_LAST_STOP_KEY) ?? 'null'); }
  catch { return null; }
}
