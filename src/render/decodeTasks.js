// KTX2, meshopt and whole-package workers share the same CPU seats. A package
// also reserves its transient byte peak before taking a seat.

import { createResourceGovernor } from './resourceGovernor.js';
import {
  afterPresent, promoteAfterPresent,
  FORCED_FRAME_BUDGET_MS, forcedFrameSpend, noteForcedFrameSpend, notePacedFrameSpend, pacedFrameSpend,
  PACED_FRAME_BUDGET_MS, paceEpochNow,
} from '../core/pacedSlice.js';
export {
  FORCED_FRAME_BUDGET_MS, forcedFrameSpend, noteForcedFrameSpend, notePacedFrameSpend, pacedFrameSpend,
  PACED_FRAME_BUDGET_MS, paceEpochNow,
};

const FALLBACK_CORES = 4;

// A load opens a worker for every spare core, and each one keeps its own heap and the largest
// scratch it ever needed: twenty of them on a 14-thread laptop. Once decoding has been quiet for
// this long, each pool goes back to two. Those two stay, so the next asset that streams into a
// fight never waits for a worker to start.
export const DECODER_IDLE_TRIM_MS = 20_000;
export const DECODERS_KEPT_WARM = 2;
// Floor of 2 keeps decode parallel on tiny hosts while still leaving the present thread a core.
const MIN_LIMIT = 2;
// And no more than this many helpers at once, whatever the processor: a load that opened one for every spare
// core added hundreds of megabytes of private heaps in a few seconds.
const MAX_LIMIT = 4;

export function resolveDecodeTaskBudgetLimit(hardwareConcurrency) {
  const cores = Number.isFinite(hardwareConcurrency) ? hardwareConcurrency : FALLBACK_CORES;
  return Math.min(MAX_LIMIT, Math.max(MIN_LIMIT, Math.floor(cores) - 2));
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

// Parse starts and blueprint compiles share the host budget. Only the opaque
// promotion key survives on a cached token, never the captured model or owner.
const parseKeys = new WeakMap();
const compileKeys = new WeakMap();

// A running decode holds a shared slot and reserved bytes. Let it release
// those ahead of per-mesh requests (priorities 1 and 2) on the priority
// turn. The alternating FIFO turn still services the oldest mesh.
const decodePriority = lane => 3 + (DECODE_CLASS_RANK[lane] || 0);

function scheduleDecodeStart(keys, token, run, decodeClass, isCurrent) {
  const key = token ? {} : null;
  if (key) keys.set(token, key);
  return afterPresent({ run, isCurrent, key, priority: decodePriority(decodeClass), estimateMs: 2,
    maxWaitMs: DECODE_CLASS_RANK[decodeClass] ? 48 : 160 });
}

export function scheduleGltfParse(fn, token = null, isLive = null, decodeClass = activeDecodeClass()) {
  return scheduleDecodeStart(parseKeys, token, fn, decodeClass, isLive);
}

export function regradeGltfParse(token, decodeClass) {
  return promoteAfterPresent(parseKeys.get(token), decodePriority(decodeClass));
}

export function scheduleGltfCompile(fn, decodeClass, token) {
  return scheduleDecodeStart(compileKeys, token, fn, decodeClass);
}

export function regradeGltfCompile(token, decodeClass) {
  return promoteAfterPresent(compileKeys.get(token), decodePriority(decodeClass));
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
