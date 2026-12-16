// KTX2, meshopt and whole-package workers share the same CPU seats. A package
// also reserves its transient byte peak before taking a seat.

import { postTaskAtBackgroundPriorityBounded } from './compilePresentSlice.js';
import { createResourceGovernor } from './resourceGovernor.js';
import { wallNowMs } from '../core/wallNow.js';
import {
  FORCED_FRAME_BUDGET_MS, forcedFrameSpend, noteForcedFrameSpend, notePacedFrameSpend, pacedFrameSpend,
  PACED_FRAME_BUDGET_MS, paceEpochNow,
} from '../core/pacedSlice.js';
export {
  FORCED_FRAME_BUDGET_MS, forcedFrameSpend, noteForcedFrameSpend, notePacedFrameSpend, pacedFrameSpend,
  PACED_FRAME_BUDGET_MS, paceEpochNow,
};

const FALLBACK_CORES = 4;
// Floor of 2 keeps decode parallel on tiny hosts while still leaving the present thread a core.
const MIN_LIMIT = 2;

export function resolveDecodeTaskBudgetLimit(hardwareConcurrency) {
  const cores = Number.isFinite(hardwareConcurrency) ? hardwareConcurrency : FALLBACK_CORES;
  return Math.max(MIN_LIMIT, Math.floor(cores) - 2);
}

/**
 * FIFO semaphore with deadline classes. `acquire(decodeClass)` resolves a `release` function;
 * release returns the token to the next waiter — 'visible' before 'deadline'/'recovery' before
 * 'ambient', FIFO within each class — or to `available`. Releasing is
 * idempotent per lease, so a stale completion cannot return another task's token.
 * `acquire({ decodeClass, signal })` also lets a retired queued owner leave the gate.
 *
 * Four classes: a 'visible' decode (spawn already at the glass — tGlass below the urgent
 * threshold) never waits behind runway work that still has seconds of slack; a 'deadline'
 * decode (decode-runway / wave-hull / admission-deadline work) never waits behind a queued
 * ambient warm. Recovery refills use a separate four-token ceiling so a context/orientation
 * re-decode cannot fan all the way out to the eight-seat Basis pool; ambient fairness is
 * preserved because the higher classes are rare and capped.
 */
export const DECODE_CLASS_RANK = Object.freeze({ ambient: 0, recovery: 1, deadline: 1, visible: 2 });

// Context/orientation refills run through the same decoder pool as ordinary streaming. Bound
// recovery-class posts at four while leaving the shared budget and pool width unchanged.
export const RECOVERY_DECODE_LIMIT = 4;

export function createDecodeTaskBudget(limit, governor = createResourceGovernor()) {
  if (!Number.isFinite(limit) || limit <= 0) throw new RangeError('Decode budget limit must be finite and positive');
  const size = Math.max(1, Math.floor(limit));
  let available = size;
  let recoveryInFlight = 0;
  const recoveryLimit = Math.min(RECOVERY_DECODE_LIMIT, size);
  const waiters = [];
  // Admit the worker seat and its peak working set together. A byte-blocked
  // GLB never holds a CPU seat needed by a texture transcode or a recovery.
  const canGrant = (waiter) => (
    (waiter.decodeClass !== 'recovery' || recoveryInFlight < recoveryLimit)
    && governor.canReserveDecode(waiter.peakBytes)
  );
  const grant = ({ decodeClass, peakBytes }) => {
    const freeBytes = peakBytes ? governor.reserveDecode(peakBytes) : null;
    available -= 1;
    if (decodeClass === 'recovery') recoveryInFlight += 1;
    let working = true, released = false;
    const returnSeat = () => {
      if (!working) return;
      working = false;
      if (decodeClass === 'recovery') recoveryInFlight -= 1;
      available += 1;
    };
    const release = () => {
      if (released) return;
      released = true;
      returnSeat();
      freeBytes?.();
      drain();
    };
    // A transferred package still owns its output while waiting for the
    // paced parser. Return the seat now so that parser can request KTX2 work.
    release.workerDone = () => { returnSeat(); drain(); };
    return release;
  };
  const drain = () => {
    while (available && waiters.length) {
      let index = -1, blocked = false;
      // Do not let a stream of small warms keep a larger visible package
      // waiting forever. Zero-byte jobs can still use the free CPU seats.
      for (const lane of ['visible', 'deadline', 'recovery', 'ambient']) {
        if (lane === 'recovery' && recoveryInFlight >= recoveryLimit) continue;
        index = waiters.findIndex(w => {
          if (w.decodeClass !== lane) return false;
          if (!w.peakBytes) return true;
          if (!blocked && governor.canReserveDecode(w.peakBytes)) return true;
          blocked = true;
          return false;
        });
        if (index >= 0) break;
      }
      if (index < 0) return;
      const next = waiters.splice(index, 1)[0];
      next.detach();
      next.resolve(grant(next));
    }
  };
  const abortError = (signal) => {
    const reason = signal.reason;
    if (reason instanceof Error && reason.name === 'AbortError') return reason;
    const error = new Error(reason == null ? 'Decode owner became inactive' : String(reason));
    error.name = 'AbortError';
    return error;
  };
  const acquire = (options) => {
    const signal = options && typeof options === 'object' ? options.signal : null;
    const requested = typeof options === 'string' ? options : options?.decodeClass;
    const decodeClass = Object.hasOwn(DECODE_CLASS_RANK, requested) ? requested : 'ambient';
    const peakBytes = options?.peakBytes ?? 0;
    if (signal && signal.aborted) return Promise.reject(abortError(signal));
    if (!Number.isSafeInteger(peakBytes) || peakBytes < 0 || peakBytes > governor.maxCpuBytes) {
      return Promise.reject(new RangeError('Decode peak exceeds the CPU byte ceiling.'));
    }
    const request = { decodeClass, peakBytes, token: options?.token };
    if (available > 0 && (!waiters.length || !peakBytes) && canGrant(request)) {
      return Promise.resolve(grant(request));
    }
    return new Promise((resolve, reject) => {
      const onAbort = () => {
        const index = waiters.indexOf(waiter);
        if (index < 0) return;
        waiters.splice(index, 1);
        waiter.detach();
        reject(abortError(signal));
        drain();
      };
      const waiter = { ...request, resolve, detach: () => signal && signal.removeEventListener('abort', onAbort) };
      waiters.push(waiter);
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
      if (available) drain();
    });
  };
  const promote = (decodeClass, token = null) => {
    const rank = DECODE_CLASS_RANK[decodeClass] || 0;
    let matched = false;
    for (const w of waiters) {
      // Identified packages promote only on their own join. Anonymous
      // decoders still share the ambient promotion window.
      if ((w.token ?? null) !== token || w.decodeClass === 'recovery') continue;
      if ((DECODE_CLASS_RANK[w.decodeClass] || 0) < rank) w.decodeClass = decodeClass;
      matched = true;
    }
    if (matched) drain();
    return matched;
  };
  return Object.freeze({
    acquire,
    promote,
    get limit() { return size; },
    get inFlight() { return size - available; },
    get queued() { return waiters.length; },
  });
}

// Shared decoder intakes without request identity read the active class when they post. A
// recovery worker phase can overlap ordinary work, so ambiguous posts take the bounded class
// while that phase is open, even if another caller asked for visible priority.
let deadlineDecodeDepth = 0;
let visibleDecodeDepth = 0;
let recoveryDecodeDepth = 0;

export function deadlineDecodeActive() {
  // A visible decode is on the tightest clock the system models — everything deadline-scoped
  // applies to it as well.
  return deadlineDecodeDepth > 0 || visibleDecodeDepth > 0;
}

export function visibleDecodeActive() {
  return visibleDecodeDepth > 0;
}

/** The class any worker-decode post made right now should carry. */
export function activeDecodeClass() {
  if (recoveryDecodeDepth > 0) return 'recovery';
  return visibleDecodeDepth > 0 ? 'visible' : (deadlineDecodeDepth > 0 ? 'deadline' : 'ambient');
}

/** Run fn with the deadline-class flag set for the duration of its settlement. */
export function withDeadlineDecodeClass(fn) {
  deadlineDecodeDepth += 1;
  let settled = false;
  const settle = () => {
    if (settled) return;
    settled = true;
    deadlineDecodeDepth -= 1;
  };
  try {
    const result = fn();
    Promise.resolve(result).then(settle, settle);
    return result;
  } catch (error) {
    settle();
    throw error;
  }
}

/** Run fn with the visible-class flag set for the duration of its settlement. */
export function withVisibleDecodeClass(fn) {
  visibleDecodeDepth += 1;
  let settled = false;
  const settle = () => {
    if (settled) return;
    settled = true;
    visibleDecodeDepth -= 1;
  };
  try {
    const result = fn();
    Promise.resolve(result).then(settle, settle);
    return result;
  } catch (error) {
    settle();
    throw error;
  }
}

/** Run a refill that brackets its worker-producing phases. A failed phase closes on settlement. */
export async function withRecoveryDecodeClass(fn) {
  let active = false;
  let finished = false;
  const setWorkerPhase = (next) => {
    if (finished || active === next) return;
    active = next;
    recoveryDecodeDepth += active ? 1 : -1;
  };
  try {
    return await fn(setWorkerPhase);
  } finally {
    setWorkerPhase(false);
    finished = true;
  }
}

// Main-thread GLTF scene-graph construction has no worker offload: the budget above caps
// in-flight worker decodes, but each token releases when the worker returns — so a roster
// warm that posts many decodes can land every parseAsync continuation in one display frame.
// Pace parse STARTS through a per-frame FIFO: at most GLTF_PARSE_FRAME_LIMIT begin per
// animation frame, the rest begin on later frames. Decode order and resolution values are
// unchanged; only the start instant moves. Headless hosts (no rAF) run immediately — there
// are no frames to protect.
const GLTF_PARSE_FRAME_LIMIT = 4;
// The parse start paces through the same three-class lanes the compile tail
// one stage later uses — a flat FIFO let an ambient warm decode sit ahead of
// a visible pop-in's parseAsync, inverting the order the downstream compile
// lanes exist to enforce (a parse re-graded visible downstream could never
// pass the ambient parses queued in front of it).
const gltfParsePending = { visible: [], deadline: [], ambient: [] };
// token -> { entry, lane } for entries still queued — a deadline/visible
// joiner re-grades a parse whose start already enqueued at a lower class
// (mirrors regradeGltfCompile's queued-waiter move one stage later).
const gltfParseEntries = new WeakMap();
let gltfParseDrainScheduled = false;
// Frames skipped in a row because another paced slicer already spent the
// frame's JS budget — the same aging contract the compile drain keeps: a
// perpetually-busy stream cannot starve parse starts forever, and a
// cap-fired run consults the shared forced wallet first.
let gltfParseFramesSkipped = 0;
const GLTF_PARSE_MAX_SKIPPED_FRAMES = 1;

// A hidden or occluded tab can starve rAF for the whole load, wedging every
// queued drain behind the never-firing arm until an outer timeout bounces it.
// Dual-arm with a short timer: under real frames rAF wins and the drain runs
// where it always did; starved hosts converge at timer cadence.
// Whichever arm wins, the drain resumes through the bounded background post —
// a rAF/timer callback that ran the drain inline would land the whole parse
// burst at compositor/timer priority inside the frame it armed in (the same
// defect composeYield's fire() routes around in partsLibrary).
function armFrameDrain(callback) {
  let fired = false;
  const fire = () => {
    if (fired) return;
    fired = true;
    postTaskAtBackgroundPriorityBounded(callback);
  };
  requestAnimationFrame(fire);
  setTimeout(fire, 48);
}

function gltfParseLaneFor(decodeClass) {
  return decodeClass === 'visible' ? gltfParsePending.visible
    : (decodeClass === 'deadline' || decodeClass === 'recovery') ? gltfParsePending.deadline
      : gltfParsePending.ambient;
}

function queuedLaneRank(lane, pending) {
  return lane === pending.visible ? DECODE_CLASS_RANK.visible
    : lane === pending.deadline ? DECODE_CLASS_RANK.deadline
      : DECODE_CLASS_RANK.ambient;
}

function drainGltfParseQueue() {
  const now = wallNowMs;
  // The compile drain one stage later got the wallet contract already; the
  // parse drain never did: a decode burst settling N hulls on one rAF arm
  // used to land GLTF_PARSE_FRAME_LIMIT arbitrary-cost parseAsync scene-graph
  // constructions in the task right after the arm — unmeasured, unconsulted.
  // Same consult + aging + forced-wallet shape as drainGltfCompileQueue.
  const pacedSpent = pacedFrameSpend() >= PACED_FRAME_BUDGET_MS;
  if (pacedSpent
      && (gltfParseFramesSkipped < GLTF_PARSE_MAX_SKIPPED_FRAMES
        || forcedFrameSpend() >= FORCED_FRAME_BUDGET_MS)) {
    gltfParseFramesSkipped = Math.min(gltfParseFramesSkipped + 1, GLTF_PARSE_MAX_SKIPPED_FRAMES);
    armFrameDrain(drainGltfParseQueue);
    return;
  }
  gltfParseFramesSkipped = 0;
  const start = now();
  let ran = 0;
  // Count floor preserved (<=2 starts per arm); the ms box drops a second
  // start when the first parse already spent the frame's budget. Lanes drain
  // in strict visible > deadline > ambient order inside the same box.
  while (ran < GLTF_PARSE_FRAME_LIMIT && (ran === 0 || now() - start < PACED_FRAME_BUDGET_MS)) {
    let task = null;
    for (const lane of [gltfParsePending.visible, gltfParsePending.deadline, gltfParsePending.ambient]) {
      if (lane.length) { task = lane.shift(); break; }
    }
    if (!task) break;
    if (task.token) gltfParseEntries.delete(task.token);
    // A departed owner's queued parse must not burn one of the frame's parse
    // slots (or the whole PACED_FRAME_BUDGET_MS span) ahead of live entries —
    // the compile tail's consumer-liveness consult, one stage earlier.
    // Run inside the drain: a synchronous scene-graph build (parseAsync — the
    // roster-warm burst class the count cap was minted for) pays inside this
    // measured span. fn()'s returned promise can ALSO carry same-frame work —
    // parseAsync's bufferView resolve + object-graph build settles in the
    // microtask checkpoint right after this drain — so the settle debit below
    // measures the tail that lands unmeasured otherwise (a resolved async
    // task frees its lane but its tail still ran this frame).
    try {
      if (typeof task.isLive === 'function' && !task.isLive()) {
        task.resolve(null);
        continue;
      }
      ran += 1;
      const out = task.fn();
      const tailStart = now();
      // Same-frame gate: only a settle inside this frame's microtask
      // checkpoint counts its tail — a genuinely-async settle (network
      // fetch landing frames later) would otherwise debit its whole
      // multi-frame span into whichever frame it lands in.
      Promise.resolve(out).then((value) => {
        const tail = now() - tailStart;
        if (tail > 0 && tail <= 24) {
          notePacedFrameSpend(tail);
        }
        const continuationStart = tail > 24 ? now() : 0;
        task.resolve(value);
        // A settle landing in a later presented frame skips the same-frame
        // debit, but the consumer continuation it unblocks (package tail,
        // retain, commit) still does sync work inside this microtask
        // checkpoint — measure that window against the landing frame.
        if (continuationStart) queueMicrotask(() => {
          const spent = now() - continuationStart;
          if (spent > 0) {
            notePacedFrameSpend(spent);
          }
        });
      }, (error) => {
        const tail = now() - tailStart;
        if (tail > 0 && tail <= 24) {
          notePacedFrameSpend(tail);
        }
        task.reject(error);
      });
    } catch (error) {
      task.reject(error);
    }
  }
  const elapsed = now() - start;
  if (elapsed > 0) {
    notePacedFrameSpend(elapsed);
  }
  // The tail must keep draining without a new push — re-arm while items remain
  // (the flag stays latched so pushes during the drain just enqueue).
  if (gltfParsePending.visible.length
      || gltfParsePending.deadline.length
      || gltfParsePending.ambient.length) armFrameDrain(drainGltfParseQueue);
  else gltfParseDrainScheduled = false;
}

export function scheduleGltfParse(fn, token = null, isLive = null, decodeClass = activeDecodeClass()) {
  if (typeof requestAnimationFrame !== 'function') {
    return Promise.resolve().then(() => isLive && !isLive() ? null : fn());
  }
  return new Promise((resolve, reject) => {
    const lane = gltfParseLaneFor(decodeClass);
    const entry = { fn, resolve, reject, token, isLive };
    lane.push(entry);
    if (token) gltfParseEntries.set(token, { entry, lane });
    if (gltfParseDrainScheduled) return;
    gltfParseDrainScheduled = true;
    armFrameDrain(drainGltfParseQueue);
  });
}

/**
 * Re-grade a queued parse start to `decodeClass` when a live joiner outranks the
 * class it enqueued under. The entry moves to the HEAD of the target lane: its
 * owner is already on the player's deadline, strictly ahead of earlier
 * same-class speculative work. A started entry returns false — the caller's
 * flag window already raises the class of anything still to enqueue.
 */
export function regradeGltfParse(token, decodeClass) {
  const rec = gltfParseEntries.get(token);
  if (!rec) return false;
  const target = gltfParseLaneFor(decodeClass);
  if (rec.lane === target) return true;
  const idx = rec.lane.indexOf(rec.entry);
  if (idx === -1) {
    gltfParseEntries.delete(token);
    return false;
  }
  // A later deadline consumer must not demote a creator that entered as visible. The
  // joiner's bookkeeping tracks earlier joins, not necessarily the creator's original lane.
  if (queuedLaneRank(target, gltfParsePending) <= queuedLaneRank(rec.lane, gltfParsePending)) return true;
  rec.lane.splice(idx, 1);
  target.unshift(rec.entry);
  rec.lane = target;
  return true;
}

// The symmetric hazard sits one stage later: worker/parse replies resolve in clusters, so a
// burst's blueprint compiles — synchronous scene traverse + geometry prep + material policy —
// ran back-to-back inside a single microtask drain. Pace compile tails through per-class
// FIFO lanes (visible > deadline > ambient, mirroring the decode budget) capped per frame;
// the caller's promise stays open until its compile drains. Cached blueprints never reach
// this path (the admit layer resolves before createTask), so the fast path is untouched.
//
// The cap is a time box, not a count: compiles range sub-ms greebles to multi-ms hulls, so a
// count floor starved small-part bursts ~2-5x below the frame budget while two heavy compiles
// could still share a frame. Tasks run synchronously inside the drain so the measured cost is
// the compile itself — one heavy task may exceed the budget exactly as it did before, the
// minimum is one task per frame, and the per-frame worst case stays budget + one compile.
const gltfCompilePending = { visible: [], deadline: [], ambient: [] };
// token -> { entry, lane } for entries still queued — a joiner re-grades a task whose tail
// already enqueued at a lower class (mirrors budget.promote's queued-waiter re-grade).
const gltfCompileEntries = new WeakMap();
let gltfCompileDrainScheduled = false;
// Frames skipped in a row because another paced slicer already spent the frame's JS budget.
// Aging prevents a perpetual visible/deadline stream from starving compile tails forever —
// after the cap the drain runs one entry minimum per frame like before.
let gltfCompileFramesSkipped = 0;
const GLTF_COMPILE_MAX_SKIPPED_FRAMES = 1;

function gltfCompileLaneFor(decodeClass) {
  return decodeClass === 'visible' ? gltfCompilePending.visible
    : (decodeClass === 'deadline' || decodeClass === 'recovery') ? gltfCompilePending.deadline
      : gltfCompilePending.ambient;
}

function drainGltfCompileQueue() {
  const now = wallNowMs;
  // Another paced slicer already ate the frame's JS budget — yield this frame rather than
  // stack a second slice on top. The aging cap keeps a busy visible/deadline stream from
  // starving ambient compile tails indefinitely. A cap-fired run is "forced" work: the
  // shared forced wallet bounds the summed spend of every cap-fired lane that can trip on
  // the same presented frame — over-budget it defers one more frame (counter held at cap
  // so it still forces on the next).
  const pacedSpent = pacedFrameSpend() >= PACED_FRAME_BUDGET_MS;
  if (pacedSpent
      && (gltfCompileFramesSkipped < GLTF_COMPILE_MAX_SKIPPED_FRAMES
        || forcedFrameSpend() >= FORCED_FRAME_BUDGET_MS)) {
    gltfCompileFramesSkipped = Math.min(gltfCompileFramesSkipped + 1, GLTF_COMPILE_MAX_SKIPPED_FRAMES);
    armFrameDrain(drainGltfCompileQueue);
    return;
  }
  gltfCompileFramesSkipped = 0;
  const start = now();
  let ran = 0;
  while (ran === 0 || now() - start < PACED_FRAME_BUDGET_MS) {
    let task = null;
    for (const lane of [gltfCompilePending.visible, gltfCompilePending.deadline, gltfCompilePending.ambient]) {
      if (lane.length) { task = lane.shift(); break; }
    }
    if (!task) break;
    if (task.token) gltfCompileEntries.delete(task.token);
    ran += 1;
    // Same settle-time accounting as the parse drain: a compile fn that
    // returns a promise (preparePackageTail's awaited internals) still runs
    // its tail in this frame's microtask checkpoint — the sync-prefix ms box
    // can't see it, so the settle debit counts it where it lands.
    try {
      const out = task.fn();
      const tailStart = now();
      const accountSettle = () => {
        const tail = now() - tailStart;
        if (tail > 0 && tail <= 24) {
          notePacedFrameSpend(tail);
          return;
        }
        // Late settle: the wait isn't spend, but the consumer continuation
        // this settle unblocks still lands in this frame's microtask
        // checkpoint — measure that window (same contract as the parse drain).
        const continuationStart = now();
        queueMicrotask(() => {
          const spent = now() - continuationStart;
          if (spent > 0) {
            notePacedFrameSpend(spent);
          }
        });
      };
      // Observe both outcomes. A fulfillment-only accounting branch would
      // reject independently even when the task's owner handles cancellation.
      Promise.resolve(out).then(accountSettle, accountSettle);
      task.resolve(out);
    } catch (error) { task.reject(error); }
  }
  const elapsed = now() - start;
  notePacedFrameSpend(elapsed);
  const pending = gltfCompilePending.visible.length
    || gltfCompilePending.deadline.length
    || gltfCompilePending.ambient.length;
  // Same re-arm contract as the parse drain: the tail must keep draining without a new push.
  if (pending) armFrameDrain(drainGltfCompileQueue);
  else gltfCompileDrainScheduled = false;
}

export function scheduleGltfCompile(fn, decodeClass, token) {
  if (typeof requestAnimationFrame !== 'function') return Promise.resolve().then(fn);
  return new Promise((resolve, reject) => {
    const lane = gltfCompileLaneFor(decodeClass);
    const entry = { fn, resolve, reject, token };
    lane.push(entry);
    if (token) gltfCompileEntries.set(token, { entry, lane });
    if (gltfCompileDrainScheduled) return;
    gltfCompileDrainScheduled = true;
    armFrameDrain(drainGltfCompileQueue);
  });
}

/**
 * Re-grade a queued compile tail to `decodeClass` when a live joiner outranks the class the
 * tail enqueued under. The entry moves to the HEAD of the target lane: its owner is already
 * on the player's deadline, strictly ahead of earlier same-class speculative work. A drained
 * entry returns false — the caller's class map still covers any tail not yet enqueued.
 */
export function regradeGltfCompile(token, decodeClass) {
  const rec = gltfCompileEntries.get(token);
  if (!rec) return false;
  const target = gltfCompileLaneFor(decodeClass);
  if (rec.lane === target) return true;
  const idx = rec.lane.indexOf(rec.entry);
  if (idx === -1) {
    gltfCompileEntries.delete(token);
    return false;
  }
  if (queuedLaneRank(target, gltfCompilePending) <= queuedLaneRank(rec.lane, gltfCompilePending)) return true;
  rec.lane.splice(idx, 1);
  target.unshift(rec.entry);
  rec.lane = target;
  return true;
}

let shared = null;

/** Process-wide budget shared by every decoder pool intake. */
export function sharedDecodeTaskBudget() {
  if (!shared) {
    shared = createDecodeTaskBudget(resolveDecodeTaskBudgetLimit(
      typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : FALLBACK_CORES));
  }
  return shared;
}
