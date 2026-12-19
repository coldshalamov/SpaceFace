// Only the lane supervisor decides when startup has failed.
export const SIM_WORKER_UNAVAILABLE_CODE = 'SIM_WORKER_UNAVAILABLE';
export const SIM_WORKER_UNAVAILABLE_TEXT = 'The simulation stopped. Retry to load this flight again.';

// A press subscribes to the existing boot result. Back or a replacement
// intent cancels only that subscription, never the worker's starting state.
export function observeSimLaneReady({ readyPromise, isClosed = () => false, onReady, onFail }) {
  let cancelled = false;
  if (isClosed()) { cancelled = true; onFail('closed'); }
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

const DRAIN_MUTATION_OPS = new Set(['write', 'delete', 'erase']);

// pageSaveHost.drain() resolves with exactly the receipts still outstanding at
// this barrier — or one unscoped { ok:false, reason:'save_worker_failed' } row
// when the writer dies under it. A failed mutation among them means a write
// accepted before quit was lost, even if the durability success for the quit
// save itself already arrived, so the quit must refuse. Failed reads do not
// block closing. Only this returned array is scanned: receipts settled before
// the barrier are history (their owners already saw the verdict and retried
// through their own path), never re-judged here. Returns the first failure as
// { ok:false, reason }, or null for empty, omitted, successful, or read-only
// results.
//
// Bucket order matters: the mutation op is judged first (real file receipts
// carry type:'file' alongside their op, and a failed write refuses whatever
// its type). Next, any other typed row skips like a read — that covers typed
// non-file receipts with no op at all (restore_prepare, peek_card_data,
// encode/validate results, prepare_legacy), whose failure is its owner's to
// retry, not a lost write. Only a completely typeless failed row remains:
// the barrier literal pageSaveHost.fail() resolves stranded barriers with.
export function firstDrainFailure(receipts) {
  if (!Array.isArray(receipts)) return null;
  for (const row of receipts) {
    if (!row || typeof row !== 'object' || row.ok !== false) continue;
    if (!DRAIN_MUTATION_OPS.has(row.op) && (row.op || row.type)) continue;
    return {
      ok: false,
      reason: typeof row.reason === 'string' && row.reason ? row.reason : 'pending-save-failed',
    };
  }
  return null;
}
