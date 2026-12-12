/** Non-authoritative progress receipts. No timers, asset imports, GameState writes, or bus writes.
 * Listeners are scoped by renderer/render identity at the presenter; faults never break loading.
 */
const listeners = new Set();
let serial = 0;
export function observeBootWork(listener) {
  if (typeof listener !== 'function') throw new TypeError('Expected a progress observer');
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export function reportBootWork(owner, receipt) {
  if (!listeners.size) return;
  for (const listener of listeners) {
    try { listener({ ...receipt, owner }); } catch { /* display is never a readiness gate */ }
  }
}
export function beginBootWork(owner, kind, total) {
  const key = ++serial;
  const count = Math.max(0, Math.floor(Number(total) || 0));
  let completed = 0;
  const send = (status) => reportBootWork(owner, { key, serial: key, kind, total: count, completed, status });
  send('started');
  return {
    update(value, success = true) {
      if (!success) { send('failed'); return; }
      const next = Math.min(count, Math.floor(Number(value) || 0));
      if (next <= completed) return;
      completed = next;
      send(completed === count ? 'complete' : 'progress');
    },
  };
}

// One liveness record for a launch, including the title-to-flight handoff.
// Completed units only ever advance. A renderer may be reused on Retry, so
// a job created for its previous launch cannot keep this one alive.
export function createBootWorkMeter() {
  const jobs = new Map();
  const milestones = new Set();
  const bornAfter = serial;
  return {
    jobs, sequence: 0, last: null,
    accept(receipt) {
      if (!receipt || receipt.status === 'failed' || receipt.serial <= bornAfter) return false;
      if (receipt.kind === 'cook-step') {
        if (receipt.outcome !== 'resolved' || !receipt.step || receipt.step === 'lane'
            || milestones.has(receipt.step) || milestones.size >= 256) return false;
        milestones.add(receipt.step);
        this.last = receipt.step;
      } else {
        const { key, kind, completed, total } = receipt;
        if (key == null || !Number.isSafeInteger(total) || total <= 0
            || !Number.isSafeInteger(completed) || completed < 0 || completed > total) return false;
        let job = jobs.get(key);
        if (!job) {
          if (jobs.size >= 512) return false;
          job = { kind, completed: 0, total };
          jobs.set(key, job);
        } else if (kind !== job.kind || total !== job.total || completed <= job.completed) return false;
        if (completed === 0) return true; // reveal an outstanding batch without crediting it
        job.completed = completed;
        this.last = key;
      }
      this.sequence++;
      return true;
    },
    pending() {
      let waiting = null;
      for (const [key, job] of jobs) {
        if (job.completed < job.total) waiting = { key, kind: job.kind, completed: job.completed, total: job.total };
      }
      return waiting;
    },
  };
}

/** Map REAL sub-work into the current coarse stage. Denominators can grow; the model, not the
 * readiness code, absorbs that uncertainty. Counted work (programs linked of total, uploads
 * of total) is the honest fraction of the stage's band — complete work reaches the ceiling.
 * FIRST-PICTURE-1: the old 18% reserve parked the bar at 88–89% for half a minute after the
 * counted work finished, reading as a hang. Honesty now: every unit a receipt counts for
 * moves the bar, and each warm-up milestone earns a visible slice of the band too, so while
 * work is happening the bar never sits still for more than a second or two.
 */
export function createBootWorkAccumulator(stage) {
  const base = Number(stage.progress) || 0;
  const end = Number(stage.ceiling) || ({
    'authored-library': .50, 'authored-visuals': .78,
    'render-pipelines': .90, 'gpu-resources': .94,
  }[stage.id] ?? base);
  const jobs = new Map();
  const milestones = new Set();
  let high = base;
  let touchSeq = 0;
  // POLISH-2 (FRAME-QA-4 row 12): two counted passes share one stage band, and each finishing
  // report used to take the detail line back from the other, so a load parked at 90 % flipped
  // between two finished verdicts and read as stuck. The line names the pass still being worked;
  // when every pass is in, one verdict holds, named by the pass that finished last.
  let lastCompletedKind = '';
  return {
    accept(receipt) {
      if (!receipt || receipt.status === 'failed' || receipt.outcome === 'timeout'
          || receipt.outcome === 'error' || receipt.step === 'lane') return null;
      if (receipt.kind === 'cook-step') {
        if (receipt.outcome !== 'resolved') return null;
        milestones.add(receipt.step);
      } else {
        if (!Number.isFinite(receipt.total) || receipt.total <= 0 || !Number.isFinite(receipt.completed)) return null;
        // A bounded table; overwrite updates of the same pass rather than accumulate every event.
        if (jobs.size >= 128 && !jobs.has(receipt.key)) return null;
        const previous = jobs.get(receipt.key);
        const wasComplete = !!previous && previous.completed >= previous.total;
        const job = {
          total: receipt.total,
          completed: Math.min(receipt.total, receipt.completed),
          kind: receipt.kind,
          seq: ++touchSeq,
        };
        jobs.set(receipt.key, job);
        if (!wasComplete && job.completed >= job.total) lastCompletedKind = job.kind;
      }
      let total = 0, completed = 0, pending = null;
      for (const job of jobs.values()) {
        total += job.total; completed += job.completed;
        if (job.completed < job.total && (!pending || job.seq > pending.seq)) pending = job;
      }
      const workFraction = total ? Math.min(1, completed / total) : 0;
      // Cook steps have no promised total. Each distinct milestone earns a twentieth of the
      // band — visible in whole percents at every step, capped at the ceiling so a long
      // warm-up can never claim the next phase. Counted work outranks milestones.
      const stepFraction = Math.min(1, milestones.size / 20);
      const fraction = Math.max(workFraction, stepFraction);
      high = Math.max(high, base + Math.max(0, end - base) * fraction);
      return {
        progress: high, completed, total, milestones: milestones.size, lastCompletedKind,
        pending: pending
          ? { kind: pending.kind, completed: pending.completed, total: pending.total }
          : null,
      };
    },
  };
}
