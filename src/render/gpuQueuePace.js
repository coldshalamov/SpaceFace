// On a serial driver, release the task queue between load submissions and
// flush commands without waiting for the GPU. A flight draw must never pay
// for the entire preceding command stream.

import { pacedBootShellYield } from '../core/bootShellPacing.js';
import { postTaskAtBackgroundPriorityBounded } from './compilePresentSlice.js';

const DEFAULT_UNSTICK_MS = 48;

// The driver can link shaders in parallel, but the browser still issues
// buffer, texture and reflection calls on the same thread. Share that work
// across producers on this GL context. Never wait on the GPU in a turn.
const deviceQueues = new WeakMap();
const deviceNow = () => globalThis.performance?.now?.() ?? Date.now();
const UPLOAD_TURN_BYTES = 2 * 1024 * 1024;

const DEVICE_TURN_UNITS = 8;

function deviceQueue(context) {
  let queue = deviceQueues.get(context);
  if (!queue) {
    queue = {
      lifetime: { generation: 0 }, checks: new Map(), immediate: 0,
      timer: null, delay: 0, running: false, turn: null,
    };
    deviceQueues.set(context, queue);
    observeLoss(queue, context.canvas);
  }
  return queue;
}

// A loss and restore can both happen between turns with the same GL object.
// Some WebGL hosts only expose the canvas through the renderer.
function observeLoss(queue, canvas) {
  if (queue.canvas || !canvas?.addEventListener) return;
  queue.canvas = canvas;
  canvas.addEventListener('webglcontextlost', () => { queue.lifetime.generation++; }, false);
}

export function deviceLifetime(context, canvas) {
  const queue = deviceQueue(context);
  if (canvas) observeLoss(queue, canvas);
  return queue.lifetime;
}

export function deviceBudgetRemaining(turn) {
  if (turn.bytes >= UPLOAD_TURN_BYTES || (turn.queries && deviceNow() - turn.started >= 2)) return 0;
  return Math.max(0, DEVICE_TURN_UNITS - turn.queries);
}

export function deviceBudgetSpent(turn) {
  return deviceBudgetRemaining(turn) === 0;
}

// One entry per check function, owned by every live registration of it.
// The entry retires once: when a turn consumes it, or when the last
// registration cancels. A stale cancel (already consumed, or from a
// registration a later turn of the same function replaced) must never
// remove the current entry — identity is the entry object, not the fn.
function removeCheck(queue, check, entry) {
  if (!entry || queue.checks.get(check) !== entry) return;
  if (entry.immediate) queue.immediate--;
  queue.checks.delete(check);
}

function armDeviceQueue(queue) {
  if (queue.running || (!queue.turn && !queue.checks.size)) return;
  // Start new work promptly. Only a pending driver link needs a real pause.
  const delay = queue.immediate || !queue.checks.size ? 0 : 10;
  if (queue.timer !== null) {
    if (delay >= queue.delay) return;
    clearTimeout(queue.timer);
  }
  queue.delay = delay;
  queue.timer = setTimeout(() => {
    queue.timer = null;
    queue.turn = null;
    if (queue.checks.size) runDeviceTurn(queue);
  }, delay);
}

function runDeviceTurn(queue) {
  queue.running = true;
  const turn = queue.turn ??= { started: deviceNow(), queries: 0, bytes: 0, results: new Map() };
  let remaining = queue.checks.size;
  try {
    for (const check of queue.checks.keys()) {
      if (!remaining-- || deviceBudgetSpent(turn)) break;
      // Reserve the head upload against bytes already spent this turn before
      // removing it. Leave it at the head (never rotate it behind newer work);
      // the armDeviceQueue timer in finally clears the spent turn, so an
      // indivisible oversized map runs intact on the next turn at zero bytes.
      if (turn.bytes > 0 && check.uploadBytes > 0
        && turn.bytes + check.uploadBytes > UPLOAD_TURN_BYTES) break;
      removeCheck(queue, check, queue.checks.get(check));
      // Pending links rotate to the back. Never await a nested owner here.
      check(turn);
    }
  } finally {
    queue.running = false;
    // Keep the spent budget through promise continuations and synchronous siblings.
    armDeviceQueue(queue);
  }
}

export function scheduleDeviceCheck(context, check, delay = 10, inline = false) {
  const queue = deviceQueue(context);
  const canStart = inline && !queue.checks.size && (!queue.turn || !deviceBudgetSpent(queue.turn));
  if (canStart && queue.running) {
    // A compile hook can issue another variant. Its parent reserved its
    // units before entering Three, so only the same turn's remainder is free.
    check(queue.turn);
    return () => {};
  }
  // Registering a check that is already queued joins the one entry: the
  // turn runs it once for every consumer, and only the last cancel retires
  // it. The first registration still decides immediacy, as before.
  let entry = queue.checks.get(check);
  if (!entry) {
    entry = { refs: 0, immediate: delay === 0 };
    queue.checks.set(check, entry);
    if (entry.immediate) queue.immediate++;
  }
  entry.refs++;
  const registration = { cancelled: false };
  if (canStart) runDeviceTurn(queue);
  else armDeviceQueue(queue);
  return () => {
    if (registration.cancelled) return;
    registration.cancelled = true;
    if (queue.checks.get(check) !== entry) return;
    if (--entry.refs > 0) return;
    removeCheck(queue, check, entry);
    if (!queue.checks.size && queue.timer !== null && !queue.turn) {
      clearTimeout(queue.timer);
      queue.timer = null;
    }
  };
}

// Upload callbacks issue one synchronous unit. A large indivisible map
// can consume a turn by itself. Do not drop it or reduce its resolution.
export function submitFlightUpload(renderer, issue, bytes = 0) {
  const context = renderer.getContext();
  const lifetime = deviceLifetime(context, renderer.domElement);
  const generation = lifetime.generation;
  const { properties, info } = renderer;
  const requestedBytes = Number(bytes);
  const uploadBytes = Number.isFinite(requestedBytes) && requestedBytes > 0 ? requestedBytes : 0;
  return new Promise((resolve, reject) => {
    const check = turn => {
      try {
        if (renderer.properties !== properties || renderer.info !== info || renderer.getContext() !== context
            || lifetime.generation !== generation || context.isContextLost?.()) {
          throw Object.assign(new Error('Flight upload context changed'), { name: 'AbortError' });
        }
        turn.queries++;
        turn.bytes += uploadBytes;
        resolve(issue());
      } catch (error) { reject(error); }
    };
    // Private reservation cost for runDeviceTurn only. Ordinary status,
    // reflection and slice checks carry no uploadBytes and stay unchanged.
    check.uploadBytes = uploadBytes;
    scheduleDeviceCheck(context, check, 0);
  });
}

/**
 * Returns an async pacing function for the GL context this renderer owns, or null when the
 * driver reports KHR_parallel_shader_compile — the batched-overlap route where pacing would
 * serialize links the driver would otherwise overlap.
 *
 * Each call yields once and submits the current batch. GPU completion
 * belongs to the readiness owner, never to a synchronous queue drain.
 */
export function makeGpuQueuePacer(renderer, options = {}) {
  if (!renderer || typeof renderer.getContext !== 'function'
      || renderer.userData?.spacefaceHiddenLinkWindow?.() === false) return null;
  let parallel = options.parallelCompile;
  if (parallel === undefined) {
    try {
      parallel = renderer.extensions && typeof renderer.extensions.get === 'function'
        ? renderer.extensions.get('KHR_parallel_shader_compile')
        : null;
    } catch (_) {
      parallel = null;
    }
    if (!parallel) {
      try {
        const gl = renderer.getContext();
        parallel = gl && typeof gl.getExtension === 'function'
          ? gl.getExtension('KHR_parallel_shader_compile')
          : null;
      } catch (_) {
        parallel = null;
      }
    }
  }
  if (parallel) return null;
  const unstickMs = Number.isFinite(options.unstickMs) ? options.unstickMs : DEFAULT_UNSTICK_MS;
  // Covered work shares the film's slice. Outside it, give the driver
  // a bounded task turn even when the compositor isn't producing frames.
  const schedule = typeof options.scheduleTask === 'function'
    ? options.scheduleTask : postTaskAtBackgroundPriorityBounded;
  const yieldTask = () => new Promise(resolve => schedule(resolve, unstickMs));
  const paceQueue = async function paceGpuQueue() {
    await pacedBootShellYield(yieldTask);
    let gl = null;
    try {
      gl = renderer.getContext();
    } catch (_) {
      return;
    }
    if (!gl) return;
    if (typeof gl.isContextLost === 'function' && gl.isContextLost()) return;
    if (renderer.userData?.spacefaceHiddenLinkWindow?.() === false) return;
    gl.flush?.();
  };
  paceQueue.submit = createSerialSubmission(renderer, paceQueue);
  return paceQueue;
}

// Queue ownership must begin BEFORE submission. Independent upload/compile producers can
// otherwise all submit during the pacer's yield and leave one finish to drain their sum.
const serialSubmissionQueues = new WeakMap();

export function makeGpuQueueSubmitter(renderer, options = {}) {
  const serialPacer = makeGpuQueuePacer(renderer, options);
  if (!serialPacer) return null; // KHR programs deliberately overlap.
  const paceQueue = typeof options.paceQueue === 'function' ? options.paceQueue : serialPacer;
  return createSerialSubmission(renderer, paceQueue);
}

// Work must not await a nested reservation on this renderer. Current upload callbacks are
// synchronous; the compile callback awaits environment stamping then the no-KHR submission
// result. Do not release on an observer timeout: a late callback could still issue GL work.
function createSerialSubmission(renderer, paceQueue) {
  let queue = serialSubmissionQueues.get(renderer);
  if (!queue) {
    queue = { active: false, urgent: [], ordinary: [], shared: new Map() };
    serialSubmissionQueues.set(renderer, queue);
  }
  queue.shared ??= new Map();
  // Consumers of one actual submission (the same submit function while it
  // is queued or running) share that one promise, its one issue and its
  // one completion drain. The cache entry retires when that promise
  // settles: cleanup is attached at creation, so the delete runs before
  // any consumer continuation (reactions are FIFO) and resubmitting the
  // same function afterwards starts assigned work afresh. There is no
  // cancellation surface: no live caller passes admission.signal.
  const pump = () => {
    if (queue.active) return;
    const entry = queue.urgent.shift() || queue.ordinary.shift();
    if (!entry) return;
    queue.active = true;
    Promise.resolve().then(entry.work).then(entry.resolve, entry.reject).finally(() => {
      queue.active = false;
      pump();
    });
  };
  return (submit, admission = {}) => {
    if (typeof submit !== 'function') return Promise.reject(new TypeError('GPU submission requires work'));
    const cached = queue.shared.get(submit);
    if (cached) {
      // A joiner never inherits the creator's active verdict.
      if (typeof admission.isActive === 'function' && admission.isActive() !== true) {
        return Promise.resolve({ skipped: true, reason: 'owner-inactive' });
      }
      return cached;
    }
    const work = async () => {
      if (typeof admission.isActive === 'function' && admission.isActive() !== true) {
        return { skipped: true, reason: 'owner-inactive' };
      }
      const gl = renderer.getContext();
      if (!gl || (typeof gl.isContextLost === 'function' && gl.isContextLost())) {
        return { skipped: true, contextLost: true, reason: 'WebGL context lost before submission' };
      }
      let result, failure, failed = false;
      try { result = await submit(); }
      catch (error) { failed = true; failure = error; }
      // A throwing producer may already have submitted a prefix. Drain that prefix before
      // the next owner enters, but never replace its original error with a drain error.
      try { await paceQueue(); }
      catch (error) { if (!failed) { failed = true; failure = error; } }
      if (failed) throw failure;
      return result;
    };
    const promise = new Promise((resolve, reject) => {
      (admission.urgent === true ? queue.urgent : queue.ordinary).push({ work, resolve, reject });
      pump();
    });
    // Observation does not consume the error for the returned, awaited owner.
    promise.catch(() => {});
    queue.shared.set(submit, promise);
    // Attached at creation, before any consumer can attach a continuation:
    // reactions run FIFO, so this delete precedes every consumer's, and a
    // resubmission from a consumer continuation is fresh work.
    const retire = () => { if (queue.shared.get(submit) === promise) queue.shared.delete(submit); };
    promise.then(retire, retire);
    return promise;
  };
}

// Serial-route cook pacing debt (live cook cohort compile + touch). Same bound as the opening
// admission's issue loop (openingGpuAdmission PACE_BUDGET_MS / PACE_MAX_UNITS): drain once a few
// units or a frame's worth of main-thread issue time has queued, so the GL backlog stays a handful
// of units deep without a presented-frame wait per unit.
export const COOK_PACE_BUDGET_MS = 24;
export const COOK_PACE_MAX_UNITS = 8;
export function createCookQueuePaceDebt() {
  let units = 0;
  let ms = 0;
  return {
    note(spentMs) {
      units += 1;
      if (Number.isFinite(spentMs) && spentMs > 0) ms += spentMs;
    },
    due() {
      return units >= COOK_PACE_MAX_UNITS || ms >= COOK_PACE_BUDGET_MS;
    },
    clear() {
      units = 0;
      ms = 0;
    },
  };
}
