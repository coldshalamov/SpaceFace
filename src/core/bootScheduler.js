/** Presentation-only cooperative startup scheduling. Does not change fixed-tick simulation. */
import { pacedBootShellYield } from './bootShellPacing.js';

const clock = () => globalThis.performance?.now?.() ?? Date.now();

/** Resume in a task AFTER a paint opportunity; a bounded fallback also works in hidden tabs. */
export function yieldForBootPaint({ host = globalThis, boundMs = 50 } = {}) {
  return new Promise((resolve) => {
    let frame = null, task = null, bound = null, settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      if (frame !== null) host.cancelAnimationFrame?.(frame);
      if (task !== null) host.clearTimeout(task);
      if (bound !== null) host.clearTimeout(bound);
      resolve();
    };
    bound = host.setTimeout(finish, Math.max(1, boundMs));
    if (typeof host.requestAnimationFrame === 'function' && host.document?.hidden !== true) {
      frame = host.requestAnimationFrame(() => {
        frame = null;
        // Resolving inside rAF would run the await continuation BEFORE presentation.
        task = host.setTimeout(finish, 0);
      });
    } else task = host.setTimeout(finish, 0);
  });
}

// Between systems the boot shell's movie needs compositor frames: bare rAF+task hops let the
// init chain run the main thread (and the GPU uploads each system kicks) at ~100% duty, which
// froze the intro for the whole systems phase. Wrapped in boot-shell pacing the same hops hand
// a presented frame back between slices; off-shell the yield is exactly what it was.
const pacedYieldForBootPaint = (options) => pacedBootShellYield(() => yieldForBootPaint(options));

export function createBootScheduler({ budgetMs = 4, now = clock, yieldToMain = pacedYieldForBootPaint,
  isInputPending = () => globalThis.navigator?.scheduling?.isInputPending?.() === true } = {}) {
  const budget = Math.max(1, Math.min(12, Number(budgetMs) || 4));
  let began = now(), tasks = 0, yields = 0, longestTaskMs = 0;
  const timings = [];
  return {
    measure(name, work) {
      const start = now();
      try { return work(); }
      finally {
        const durationMs = Math.max(0, now() - start);
        longestTaskMs = Math.max(longestTaskMs, durationMs);
        // Bounded diagnostics, outside GameState and never used for simulation decisions.
        if (timings.length < 512) timings.push({ name: String(name), durationMs });
        tasks++;
      }
    },
    checkpoint(force = false) {
      let pending = false;
      try { pending = isInputPending(); } catch { /* optional browser hint */ }
      if (!force && !pending && now() - began < budget) return null;
      yields++;
      return Promise.resolve(yieldToMain()).then(() => { began = now(); });
    },
    snapshot() { return { budgetMs: budget, tasks, yields, longestTaskMs, timings: timings.slice() }; },
  };
}

// Input-idle startup gate. Presentation warms use this before minting a unit; a unit already
// in flight always finishes. The listener set is installed once on first use and only records
// a timestamp, so it has no simulation or gameplay effect.
let bootInputListenersHost = null;
let bootLastInputAt = -Infinity;
function noteBootInput() { bootLastInputAt = clock(); }
export function waitForBootInputIdle({ host = globalThis, idleMs = 250, maxWaitMs = 1500, isActive = null,
  yieldToMain = yieldForBootPaint, isInputPending = () => globalThis.navigator?.scheduling?.isInputPending?.() === true } = {}) {
  if (host !== bootInputListenersHost && typeof host.addEventListener === 'function') {
    bootInputListenersHost = host;
    for (const type of ['pointerdown', 'pointermove', 'mousemove', 'mousedown', 'wheel', 'keydown', 'touchstart']) {
      host.addEventListener(type, noteBootInput, { capture: true, passive: true });
    }
  }
  const idle = Math.max(0, Number(idleMs) || 0);
  // A bound, so a pointer that never rests cannot starve the warm, and an owner check, so the gate
  // stops holding as soon as the title is gone (the Launch press is itself an input).
  const startedAt = clock();
  const cap = Math.max(0, Number(maxWaitMs) || 0);
  return (async () => {
    for (;;) {
      if ((typeof isActive === 'function' && !isActive()) || clock() - startedAt >= cap) return;
      let pending = false;
      try { pending = isInputPending(); } catch { /* optional browser hint */ }
      if (!pending && clock() - bootLastInputAt >= idle) return;
      await yieldToMain({ host });
    }
  })();
}
