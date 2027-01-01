import { postTaskAtBackgroundPriorityBounded } from './backgroundPost.js';
import { dedupError } from './warnDedup.js';

// One presented-frame budget for deferred work. This pure core module also schedules recurring tasks.
export const PACED_FRAME_BUDGET_MS = 8;

// Cross-lane pace ledger: the frame-paced slicers (compose driver, compile drain) each guard
// only their own budget — a busy frame would otherwise carry the SUM of every slicer's budget
// in paced main-thread JS. Slicers report their measured slice spend here; a slicer that runs
// later in the same frame window can read what the frame has already spent and stand down for
// the frame instead of stacking its budget on top.
//
// The host opens the budget before any work on each callback, including title,
// loading and GPU cap skips. An idle host (or a headless drain) uses a time
// window, and so does a host whose callbacks stopped without saying so: an
// unpainted window must not leave its last budget spent forever, because the
// decoder waits on this between frames. 250 ms sits above the worst presented
// frame, so an ordinary hitch still gets one budget.
const paceNow = (typeof performance !== 'undefined' && typeof performance.now === 'function')
  ? () => performance.now()
  : () => Date.now();
const PACE_STALE_MS = 250;
let paceFrameEpoch = 0;
let presenting = false;
let frameOpenedAt = -Infinity;
let idleStartedAt = -Infinity;
let paceFrameSpentMs = 0;

export function beginPacedFrame(frameMs = 1000 / 60) {
  presenting = true;
  frameOpenedAt = paceNow();
  paceFrameEpoch++;
  paceFrameSpentMs = 0;
  frameDeadline = frameOpenedAt + frameMs;
  expectingFrame = true;
  endPacedFrame();
}

export function idlePacedFrames() {
  presenting = false;
  expectingFrame = false;
  idleStartedAt = -Infinity;
  paceFrameSpentMs = 0;
  through = nextTicket;
  cancelWake();
  armWake();
}

function framesArriving() {
  return presenting && paceNow() - frameOpenedAt < PACE_STALE_MS;
}

export function paceEpochNow() {
  return framesArriving() ? paceFrameEpoch : -1;
}

export function notePacedFrameSpend(ms) {
  if (!framesArriving()) {
    const t = paceNow();
    if (t - idleStartedAt >= PACED_FRAME_BUDGET_MS) {
      idleStartedAt = t;
      paceFrameSpentMs = 0;
    }
  }
  paceFrameSpentMs += Math.max(0, Number(ms) || 0);
}

export function pacedFrameSpend() {
  return framesArriving() || paceNow() - idleStartedAt < PACED_FRAME_BUDGET_MS ? paceFrameSpentMs : 0;
}

// Urgent work may use the remainder of the same frame budget up to this ceiling.
export const FORCED_FRAME_BUDGET_MS = 14;
export const noteForcedFrameSpend = notePacedFrameSpend;
export const forcedFrameSpend = pacedFrameSpend;

// The title host and the runner both open a frame. Posting from the callback
// (never resolving in it) gives the browser its paint before any continuation.
// The runner also closes the frame to include work discovered during the draw.
const MAX_PENDING = 512;
const MAX_STARTS = 4;
const STALLED_FRAME_MS = 48;
const pending = [];
const reservationOrder = new WeakMap();
let nextTicket = 0;
let through = 0;
let posted = false;
let wake = null;
let frameDeadline = 0;
let preferRequired = true;
let preferPriority = true;
let preferShared = false;
let partialTurn = false;
let reservationOwed = false;
let underPressure = false;
let expectingFrame = typeof globalThis.requestAnimationFrame === 'function';

// Read on demand so the queue can be diagnosed without a per-frame log.
export function afterPresentStats() {
  const now = paceNow();
  let required = 0, priority = 0, reserved = 0, sharedReserved = 0, oldestReserved = null;
  for (const task of pending) {
    if (task.required) required++;
    if (task.priority > 0) priority++;
    if (!task.reserved) continue;
    reserved++;
    if (task.shared) sharedReserved++;
    if (!oldestReserved || task.ticket < oldestReserved.ticket) oldestReserved = task;
  }
  return { frame: paceFrameEpoch, posted, wake: wake !== null, pending: pending.length,
    queued: nextTicket, through, required, priority, reserved, sharedReserved,
    preferRequired, preferPriority, preferShared, reservationOwed,
    oldestReserved: oldestReserved && { ticket: oldestReserved.ticket, priority: oldestReserved.priority,
      overdueMs: Math.max(0, Math.round(now - oldestReserved.due)) },
    frameAgeMs: Math.round(now - frameOpenedAt) };
}

function cancelWake() {
  if (wake !== null) clearTimeout(wake);
  wake = null;
}

function armWake() {
  if (!pending.length || posted || wake !== null) return;
  // One wake for the queue, including before the first title callback. Once
  // callbacks stop, keep making progress in separate tasks until they resume.
  wake = setTimeout(() => {
    wake = null;
    expectingFrame = false;
    through = nextTicket;
    runAfterPresent();
  }, expectingFrame ? STALLED_FRAME_MS : (pacedFrameSpend() >= PACED_FRAME_BUDGET_MS ? PACED_FRAME_BUDGET_MS : 0));
}

export function endPacedFrame() {
  if (!pending.length) return;
  through = nextTicket;
  if (posted) return;
  cancelWake();
  posted = true;
  postTaskAtBackgroundPriorityBounded(runAfterPresent);
}

function removeTask(index) {
  const [task] = pending.splice(index, 1);
  task.signal?.removeEventListener('abort', task.cancel);
  if (!pending.length) {
    cancelWake();
    preferRequired = true;
    preferPriority = true;
    preferShared = false;
    reservationOwed = false;
  }
  return task;
}

function pruneRetiredTasks() {
  for (let i = pending.length - 1; i >= 0; i--) {
    const task = pending[i];
    if (!task.isCurrent) continue;
    let current = true;
    try { current = Boolean(task.isCurrent()); } catch { continue; }
    if (!current) removeTask(i).resolve(null);
  }
}

/**
 * Queue a single start, or just yield. A detached owner receives null. A run
 * gets an absolute performance.now() deadline and must split longer work.
 * Never await a returned promise in the drain: it may need another queued job.
 */
export function afterPresent({ run, signal, isCurrent, required = false, priority = 0,
  estimateMs = 0.5, maxWaitMs = required ? STALLED_FRAME_MS : 160, key = null,
  reserved = false, reservation = null, continuation = false } = {}) {
  if (signal?.aborted) return Promise.resolve(null);
  // Leave room for the opening, restore and boot owners even at peak decode.
  const cap = required ? MAX_PENDING : MAX_PENDING - MAX_STARTS;
  if (pending.length >= cap) pruneRetiredTasks();
  if (pending.length >= cap) {
    return Promise.reject(new RangeError('After-present queue full'));
  }
  return new Promise((resolve, reject) => {
    // Carry only a number between stages. Each new stage still needs a
    // fresh ticket for the paint barrier and the oldest-ticket turn.
    const ticket = ++nextTicket;
    const order = reservationOrder.get(reservation) ?? ticket;
    if (reservation && order === ticket) reservationOrder.set(reservation, ticket);
    const task = { ticket, order, run, resolve, reject, signal, isCurrent, key,
      required, reserved, shared: !!reservation, priority, estimateMs, continuation, due: paceNow() + maxWaitMs };
    if (signal) {
      task.cancel = () => {
        const index = pending.indexOf(task);
        if (index >= 0) removeTask(index).resolve(null);
      };
      signal.addEventListener('abort', task.cancel, { once: true });
    }
    pending.push(task);
    armWake();
  });
}

// A cooperative cook can use the balance of this turn. Its next chunk
// competes with every other waiter and still pays both the time and start caps.
export function yieldForLoadWork() {
  return afterPresent({ required: true, estimateMs: 2, continuation: true });
}

// Coalesce repeated requests for the same service. Clear before entering
// it so a partially completed pass can request its next slice.
export function createAfterPresentDispatcher(run, options = {}) {
  let armed = false;
  return () => {
    if (armed || options.signal?.aborted) return false;
    armed = true;
    let entered = false;
    afterPresent({ ...options, run(deadline) {
      entered = true;
      armed = false;
      return run(deadline);
    } }).then(() => {
      if (!entered) armed = false;
    }, error => {
      if (!entered) armed = false;
      dedupError('loop/deferred-service', '[loop] deferred service failed:', error);
    });
    return true;
  };
}

// A joining visible consumer can move a queued decode to the front of
// its new class. Equal or lower priority joins preserve the creator's place.
// `reserve` also gives a job that was queued without one a reserved turn.
export function promoteAfterPresent(key, priority, reserve = false) {
  if (!key) return false;
  const index = pending.findIndex(task => task.key === key);
  if (index < 0) return false;
  const task = pending[index];
  if (reserve) task.reserved = true;
  if (priority > task.priority) {
    task.priority = priority;
    task.due = Math.min(task.due, paceNow() + STALLED_FRAME_MS);
    pending.splice(index, 1);
    pending.unshift(task);
  }
  return true;
}

function earlierPriorityTurn(task, other) {
  if (!other) return true;
  if (task.reserved !== other.reserved) return task.reserved;
  if (task.priority !== other.priority) return task.priority > other.priority;
  return task.order < other.order;
}

function pickTask(now, remaining, allowOverrun) {
  let best = -1, background = -1, required = -1, urgent = -1, shared = -1;
  partialTurn = false;
  underPressure = false;
  for (let i = 0; i < pending.length; i++) {
    const task = pending[i];
    if (task.ticket > through && !task.continuation) continue;
    const fits = task.estimateMs <= remaining;
    if (task.due <= now) {
      // A cheap job may use the tail of this slice, but it cannot spend
      // the next full turn for a waiter that didn't fit. Otherwise every
      // frame can run an opening job and a mesh and never start a parse.
      if (!fits && !allowOverrun) {
        partialTurn = true;
        continue;
      }
      if (task.required) {
        if (required < 0 || task.ticket < pending[required].ticket) required = i;
      } else {
        if (background < 0 || task.ticket < pending[background].ticket) background = i;
        // Once overdue, let an operation holding a shared slot finish on
        // the priority turn. Keep its actual visibility class for promotion.
        if ((task.reserved || task.priority > 0) && earlierPriorityTurn(task, pending[urgent])) urgent = i;
        if (preferShared && task.shared && task.reserved && now - task.due >= PACE_STALE_MS
            && earlierPriorityTurn(task, pending[shared])) shared = i;
      }
    }
    if (!fits) continue;
    if (best < 0 || (task.required !== pending[best].required
      ? task.required : task.priority > pending[best].priority)) best = i;
  }
  if (background < 0 && required < 0) return best;
  // A visible upload reserves a turn, but a package can hold prepass bytes
  // across several stages. When both are overdue, split priority turns so
  // a long queue of individual uploads cannot block the shared decoder.
  if (shared >= 0 && !pending[urgent].shared) urgent = shared;
  // A recurring cook can take half the starts while older mesh requests
  // take another quarter. When a reservation has already waited a stale
  // frame past its due time, give it every other full start. Alternate
  // cooks and oldest tickets in between. If oldest and urgent coincide,
  // the ordinary rotation already gives reservations half the starts.
  underPressure = (required >= 0 || reservationOwed) && urgent >= 0 && urgent !== background
    && pending[urgent].reserved && now - pending[urgent].due >= PACE_STALE_MS;
  if (underPressure) {
    if (reservationOwed) return urgent;
    return preferRequired ? required : background;
  }
  // In a GPU-bound frame everything may already be overdue. Reserve alternating
  // background turns for the highest priority and oldest ticket respectively.
  if (background < 0 || (preferRequired && required >= 0)) return required;
  return preferPriority && urgent >= 0 ? urgent : background;
}

async function runAfterPresent() {
  posted = true;
  // A GPU stall can delay this callback well past the last frame. Use the
  // same idle window as the spend ledger instead of forcing one start per stall.
  const stop = expectingFrame && framesArriving() ? frameDeadline : paceNow() + PACED_FRAME_BUDGET_MS;
  let started = 0;
  try {
    // A fresh wait for a picture cannot requeue itself into this batch.
    while (started < MAX_STARTS && pending.length) {
      const now = paceNow();
      const spent = pacedFrameSpend();
      const remaining = Math.min(stop - now, PACED_FRAME_BUDGET_MS - spent);
      const index = pickTask(now, remaining, !started);
      if (index < 0) break;
      const task = removeTask(index);
      const forced = task.estimateMs > remaining;
      let ran = false;
      try {
        if (task.isCurrent && !task.isCurrent()) {
          task.resolve(null);
          continue;
        }
        started++;
        ran = true;
        if (!partialTurn && task.due <= now && pending.length) {
          if (task.reserved && !task.required && (underPressure ? reservationOwed : preferPriority)) {
            preferShared = !task.shared;
          }
          if (underPressure && reservationOwed) {
            reservationOwed = false;
          } else {
            reservationOwed = underPressure;
            preferRequired = !task.required;
            if (!task.required) preferPriority = !preferPriority;
          }
        }
        const deadline = now + (forced ? task.estimateMs : remaining);
        task.resolve(task.run ? task.run(deadline) : deadline);
      } catch (error) {
        task.reject(error);
      }
      // Include the resumed awaiter's synchronous work. Inner slicers may
      // already have charged the ledger. Network and worker waits cost nothing.
      await Promise.resolve();
      const debited = Math.max(0, pacedFrameSpend() - spent);
      notePacedFrameSpend(Math.max(0, paceNow() - now - debited));
      if (ran && forced) break;
    }
  } finally {
    posted = false;
    armWake();
  }
}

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
      // Owner-scoped: a stale handle must not unregister the replacement job registered
      // under this name after this task was superseded.
      unregister() { if (byName.get(name) === task) unregister(name); },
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
      // An earlier job in this run may have unregistered (superseded) this one; a retired
      // owner's job must not execute in the frame that retired it.
      if (byName.get(task.name) !== task) continue;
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
