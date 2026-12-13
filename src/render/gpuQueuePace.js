// On a serial driver, release the task queue between load submissions and
// flush commands without waiting for the GPU. A flight draw must never pay
// for the entire preceding command stream.

import { bootShellPacingActive, pacedBootShellYield } from '../core/bootShellPacing.js';

const DEFAULT_UNSTICK_MS = 48;

function paceYield(unstickMs, scheduleTask) {
  if (bootShellPacingActive()) return pacedBootShellYield(() => Promise.resolve());
  return waitForPresentedFrame(unstickMs, scheduleTask);
}

/**
 * One real task-queue slot: resume in a macrotask after the next rAF (falling back to a plain
 * task when there is no compositor cadence). Mirrors the shape of yieldToNextPresent in
 * residencyManager.js — reimplemented here to keep this module import-cycle free.
 */
function waitForPresentedFrame(unstickMs = DEFAULT_UNSTICK_MS, scheduleTask = null) {
  return new Promise((resolve) => {
    const requestFrame = typeof globalThis.requestAnimationFrame === 'function'
      ? globalThis.requestAnimationFrame.bind(globalThis)
      : null;
    // Resume outside the current frame's work.
    const schedule = typeof scheduleTask === 'function'
      ? scheduleTask
      : (callback) => setTimeout(callback, 0);
    if (!requestFrame) {
      schedule(resolve);
      return;
    }
    let fired = false;
    const fire = () => {
      if (fired) return;
      fired = true;
      schedule(resolve);
    };
    requestFrame(fire);
    // An occluded or starved compositor may stall rAF; a parked admission must still advance.
    setTimeout(fire, unstickMs);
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
  const paceQueue = async function paceGpuQueue() {
    await paceYield(unstickMs, options.scheduleTask);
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
    queue = { active: false, urgent: [], ordinary: [] };
    serialSubmissionQueues.set(renderer, queue);
  }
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
