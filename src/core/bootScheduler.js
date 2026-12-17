/** Presentation-only cooperative startup scheduling. Does not change fixed-tick simulation. */
import { afterPresent, PACED_FRAME_BUDGET_MS } from './pacedSlice.js';

const clock = () => globalThis.performance?.now?.() ?? Date.now();

export function createBootScheduler({ budgetMs = 4, now = clock,
  yieldToMain = null,
  isInputPending = () => globalThis.navigator?.scheduling?.isInputPending?.() === true } = {}) {
  const budget = Math.max(1, Math.min(PACED_FRAME_BUDGET_MS, Number(budgetMs) || 4));
  let deadline = Infinity;
  let began = now(), tasks = 0, yields = 0, longestTaskMs = 0;
  const timings = [];
  function resume(until) {
    began = now();
    deadline = Number.isFinite(until) ? until : Infinity;
  }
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
      const t = now();
      if (!force && !pending && t < deadline && t - began < budget) return null;
      yields++;
      // Resolve the caller's checkpoint directly from the grant so the
      // drain measures the hooks resumed by this await.
      return yieldToMain ? Promise.resolve(yieldToMain()).then(resume)
        : afterPresent({ required: true, run: resume });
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
  yieldToMain = () => afterPresent({ isCurrent: isActive }), isInputPending = () => globalThis.navigator?.scheduling?.isInputPending?.() === true } = {}) {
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
