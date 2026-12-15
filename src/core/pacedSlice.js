// One presented-frame budget for deferred work. This pure core module also schedules recurring tasks.
export const PACED_FRAME_BUDGET_MS = 8;

// Cross-lane pace ledger: the frame-paced slicers (compose driver, compile drain) each guard
// only their own budget — a busy frame would otherwise carry the SUM of every slicer's budget
// in paced main-thread JS. Slicers report their measured slice spend here; a slicer that runs
// later in the same frame window can read what the frame has already spent and stand down for
// the frame instead of stacking its budget on top.
//
// The wallet is keyed on the present boundary, not a wall-clock window: an 8ms
// anchor re-mints a fresh wallet per >8ms frame, so the effective budget scaled
// with frame length — worst exactly on the heavy frames the ledger exists for.
// A lazily-armed rAF pump bumps the epoch each displayed frame; spend minted
// under an older epoch is invisible to this frame's readers. Headless hosts
// (no rAF) keep the legacy wall-clock window of one paced budget — there are no presents to key.
const paceNow = (typeof performance !== 'undefined' && typeof performance.now === 'function')
  ? () => performance.now()
  : () => Date.now();
let paceFrameStartedAt = -Infinity;
let paceFrameSpentMs = 0;
let paceFrameEpoch = 0;
let paceSpentEpoch = -1;
let pacePumpArmed = false;
// Last pump fire in wall-clock ms: a hidden/occluded window freezes the epoch
// while paced spend keeps accumulating — beyond this age the wallet re-keys on
// the 8ms window instead of reading permanently over-budget. 250ms sits above
// the worst honest presented frame (a 4fps hitch) so ordinary slow frames keep
// epoch-keyed isolation while a genuinely starved pump still falls back.
let pacePumpFiredAt = 0;
const PACE_EPOCH_STALE_MS = 250;

export function paceEpochNow() {
  // Only a real browser frame loop keys the epoch — headless/test hosts that stub
  // globalThis.requestAnimationFrame (often microtask-driven) would either hang the
  // pump's self-re-arm chain or freeze the epoch and livelock paced drains. No
  // `window` means no presents, so the wall-clock window below is the right key.
  if (typeof window !== 'object' || typeof window.requestAnimationFrame !== 'function') return -1;
  if (!pacePumpArmed) {
    pacePumpArmed = true;
    const pump = () => {
      paceFrameEpoch += 1;
      pacePumpFiredAt = paceNow();
      window.requestAnimationFrame(pump);
    };
    window.requestAnimationFrame(pump);
  }
  if (paceNow() - pacePumpFiredAt > PACE_EPOCH_STALE_MS) return -1;
  return paceFrameEpoch;
}

export function notePacedFrameSpend(ms) {
  const epoch = paceEpochNow();
  if (epoch >= 0) {
    if (paceSpentEpoch !== epoch) {
      paceSpentEpoch = epoch;
      paceFrameSpentMs = 0;
    }
    paceFrameSpentMs += Math.max(0, Number(ms) || 0);
    return;
  }
  const t = paceNow();
  if (t - paceFrameStartedAt >= PACED_FRAME_BUDGET_MS) {
    paceFrameStartedAt = t;
    paceFrameSpentMs = 0;
  }
  paceFrameSpentMs += Math.max(0, Number(ms) || 0);
}

export function pacedFrameSpend() {
  const epoch = paceEpochNow();
  if (epoch >= 0) return paceSpentEpoch === epoch ? paceFrameSpentMs : 0;
  const t = paceNow();
  return (t - paceFrameStartedAt < PACED_FRAME_BUDGET_MS) ? paceFrameSpentMs : 0;
}

// Urgent work may use the remainder of the same frame budget up to this ceiling.
export const FORCED_FRAME_BUDGET_MS = 14;
export const noteForcedFrameSpend = notePacedFrameSpend;
export const forcedFrameSpend = pacedFrameSpend;

// Budgeted frame tasks.
//
// A frame has two kinds of work. The first kind must happen every presented frame or the picture
// is wrong: read the newest poses, move the camera, draw. The second kind only has to be *recent*:
// HUD readouts, the minimap, label placement, residency service, activity classification, ambient
// effect logic. Doing the second kind in full on every frame is what put the main thread at
// 70 ms a frame in a round-6 Swarm fight (measured 2026-11-21 at 1920x1080), and at low frame
// rates a plain "at most N times a second" throttle saves nothing, because every frame is already
// further apart than the interval, so every frame still pays for everything.
//
// This scheduler gives each recurring job a wanted rate and gives the whole group a time budget
// per frame. Each call to run() executes the most overdue jobs until the budget is spent and
// leaves the rest for the next frame, so the group's cost per frame is bounded whatever the frame
// rate is. A job that has waited too long runs anyway (one such job per frame), so nothing starves.
//
// Rules for a job: it must tolerate being called late and with any elapsed time (it receives the
// seconds since its own last run), and anything that must track the picture frame-for-frame does
// not belong here.

const defaultNow = paceNow;

const registries = new Map();

/**
 * @param {object} [options]
 * @param {string} [options.name] diagnostic name; schedulers with a name are listed by frameTaskStats().
 * @param {() => number} [options.now] millisecond clock (tests inject one).
 */
export function createFrameTaskScheduler(options = {}) {
  const now = typeof options.now === 'function' ? options.now : defaultNow;
  const tasks = [];
  const byName = new Map();
  const due = [];
  let runs = 0;
  let lastRunCostMs = 0;
  let maxRunCostMs = 0;
  let overBudgetRuns = 0;

  /**
   * @param {string} name
   * @param {(elapsedSeconds: number, nowMs: number) => void} fn
   * @param {object} [spec]
   * @param {number} [spec.hz] wanted runs per second (default 10).
   * @param {number} [spec.priority] higher runs first among jobs that are equally overdue.
   * @param {number} [spec.maxLateMs] a job later than this runs even when the budget is spent
   *   (default four intervals, at least 250 ms).
   */
  function register(name, fn, spec = {}) {
    if (typeof name !== 'string' || !name) throw new TypeError('frame task needs a name');
    if (typeof fn !== 'function') throw new TypeError(`frame task ${name} needs a function`);
    if (byName.has(name)) unregister(name);
    const hz = Number.isFinite(spec.hz) && spec.hz > 0 ? spec.hz : 10;
    const intervalMs = 1000 / hz;
    const maxLateMs = Number.isFinite(spec.maxLateMs) && spec.maxLateMs >= 0
      ? spec.maxLateMs
      : Math.max(250, intervalMs * 4);
    const t = now();
    const task = {
      name,
      fn,
      intervalMs,
      maxLateMs,
      priority: Number.isFinite(spec.priority) ? spec.priority : 0,
      // Stagger first runs so jobs registered together do not all come due on the same frame.
      // lastRunAt is the schedule anchor (it advances by whole intervals so a 10 Hz job really
      // runs 10 times a second at any frame rate); lastActualAt is when the job last really ran.
      lastRunAt: t - intervalMs * ((tasks.length * 0.61803398875) % 1),
      lastActualAt: t,
      requested: true,
      runs: 0,
      errors: 0,
      lastMs: 0,
      emaMs: 0,
      maxMs: 0,
      maxLateSeenMs: 0,
      deferred: 0,
      lateness: 0,
    };
    tasks.push(task);
    byName.set(name, task);
    return {
      name,
      /** Ask for a run at the next frame regardless of the interval (a value just changed). */
      request() { task.requested = true; },
      unregister() { unregister(name); },
    };
  }

  function unregister(name) {
    const task = byName.get(name);
    if (!task) return false;
    byName.delete(name);
    const index = tasks.indexOf(task);
    if (index >= 0) tasks.splice(index, 1);
    return true;
  }

  function request(name) {
    const task = byName.get(name);
    if (task) task.requested = true;
    return !!task;
  }

  // A suspended group had no deadlines while hidden. Keep explicit refresh requests
  // and the actual run times used by callbacks that integrate elapsed seconds.
  function rebaseDeadlines() {
    const t = now();
    for (const task of tasks) task.lastRunAt = t;
  }

  function execute(task, startedAt) {
    const elapsedSeconds = Math.max(0, (startedAt - task.lastActualAt) / 1000);
    const lateMs = Math.max(0, startedAt - task.lastRunAt - task.intervalMs);
    if (lateMs > task.maxLateSeenMs) task.maxLateSeenMs = lateMs;
    // Keep the phase while the job is on time; re-anchor to now once it is a whole interval late
    // or was asked for early, so a stall is never repaid with a burst of catch-up runs.
    const onSchedule = !task.requested && lateMs < task.intervalMs;
    task.lastRunAt = onSchedule ? task.lastRunAt + task.intervalMs : startedAt;
    task.lastActualAt = startedAt;
    task.requested = false;
    try {
      task.fn(elapsedSeconds, startedAt);
    } catch (_) {
      task.errors++;
    }
    const cost = Math.max(0, now() - startedAt);
    task.runs++;
    task.lastMs = cost;
    task.emaMs = task.runs === 1 ? cost : task.emaMs + (cost - task.emaMs) * 0.1;
    if (cost > task.maxMs) task.maxMs = cost;
    return cost;
  }

  /**
   * Run due jobs, most overdue first, until the shared frame budget is spent. At least one due job always runs.
   * Returns the milliseconds spent.
   */
  function run() {
    const spentOnEntry = pacedFrameSpend();
    const budget = Math.max(0, PACED_FRAME_BUDGET_MS - spentOnEntry);
    const ceilingReached = spentOnEntry >= FORCED_FRAME_BUDGET_MS;
    const startedAt = now();
    let count = 0;
    for (let i = 0; i < tasks.length; i++) {
      const task = tasks[i];
      const waited = startedAt - task.lastRunAt;
      if (!task.requested && waited < task.intervalMs) continue;
      // Lateness in intervals: a 30 Hz job two intervals late outranks a 4 Hz job one interval late.
      task.lateness = task.requested ? Infinity : waited / task.intervalMs;
      // The HUD has a handful of jobs. Insert into the reusable buffer in
      // deadline order, keeping registration order for exact ties (including
      // simultaneous requests), without allocating a sort buffer every frame.
      let j = count++;
      while (j > 0) {
        const prev = due[j - 1];
        if (prev.lateness > task.lateness ||
          (prev.lateness === task.lateness && prev.priority >= task.priority)) break;
        due[j] = prev;
        j--;
      }
      due[j] = task;
    }
    if (!count) { lastRunCostMs = 0; return 0; }
    let spent = 0;
    let ranOverBudget = false;
    for (let i = 0; i < count; i++) {
      const task = due[i];
      due[i] = null;
      const t = now();
      spent = t - startedAt;
      if ((i > 0 || ceilingReached) && spent >= budget) {
        // Budget spent. A starving job still runs, one per frame, so the worst case stays bounded.
        const starving = (t - task.lastRunAt - task.intervalMs) >= task.maxLateMs;
        if (!starving || ranOverBudget) { task.deferred++; continue; }
        ranOverBudget = true;
      }
      execute(task, t);
    }
    spent = Math.max(0, now() - startedAt);
    runs++;
    lastRunCostMs = spent;
    // Some tasks debit their own inner slices; charge only the remaining task cost.
    notePacedFrameSpend(Math.max(0, spent - Math.max(0, pacedFrameSpend() - spentOnEntry)));
    if (spent > maxRunCostMs) maxRunCostMs = spent;
    if (spent > budget * 1.5 + 0.5) overBudgetRuns++;
    return spent;
  }

  function stats() {
    return {
      runs,
      lastRunCostMs,
      maxRunCostMs,
      overBudgetRuns,
      tasks: tasks.map((task) => ({
        name: task.name,
        hz: +(1000 / task.intervalMs).toFixed(2),
        runs: task.runs,
        emaMs: +task.emaMs.toFixed(3),
        maxMs: +task.maxMs.toFixed(3),
        maxLateMs: Math.round(task.maxLateSeenMs),
        deferred: task.deferred,
        errors: task.errors,
      })),
    };
  }

  function resetStats() {
    runs = 0; lastRunCostMs = 0; maxRunCostMs = 0; overBudgetRuns = 0;
    for (const task of tasks) {
      task.runs = 0; task.errors = 0; task.lastMs = 0; task.emaMs = 0; task.maxMs = 0;
      task.maxLateSeenMs = 0; task.deferred = 0;
    }
  }

  const scheduler = Object.freeze({ register, unregister, request, rebaseDeadlines, run, stats, resetStats });
  if (typeof options.name === 'string' && options.name) registries.set(options.name, scheduler);
  return scheduler;
}

/** Stats of every named scheduler, for probes: { [name]: stats }. */
export function frameTaskStats() {
  const out = {};
  for (const [name, scheduler] of registries) out[name] = scheduler.stats();
  return out;
}

if (typeof globalThis !== 'undefined' && !globalThis.__SF_FRAME_TASKS__) {
  try { globalThis.__SF_FRAME_TASKS__ = frameTaskStats; } catch (_) { /* frozen global: diagnostics only */ }
}
