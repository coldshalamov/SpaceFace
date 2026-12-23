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

// Input-first startup gate. A title warm asks this before minting a unit; a unit already in flight
// always finishes. It steps back only for input that is really waiting: the browser holds events it
// has not delivered, or a press or a key is still being handled. A pointer that only moves never
// holds it. The listener set is installed once on first use and only records times.
const PRESS_DOWN = Object.freeze(['pointerdown', 'mousedown', 'keydown', 'touchstart']);
const PRESS_UP = Object.freeze(['pointerup', 'pointercancel', 'mouseup', 'keyup', 'touchend', 'touchcancel']);
const PRESS_SETTLE_MS = 80; // the press's handler and the screen it opens go first
const PRESS_HOLD_MAX_MS = 1500; // a release the window never saw stops counting
let bootInputListenersHost = null;
let bootPressedAt = -Infinity;
let bootReleasedAt = -Infinity;
let bootPressHeld = false;
function noteBootPress(event) {
  if (event?.repeat) return; // a held key must not keep extending its own hold
  bootPressHeld = true;
  bootPressedAt = clock();
}
function noteBootRelease() {
  bootPressHeld = false;
  bootReleasedAt = clock();
}
export function waitForBootInput({ host = globalThis, maxWaitMs = PRESS_HOLD_MAX_MS, isActive = null,
  yieldToMain = () => afterPresent({ isCurrent: isActive }), isInputPending = () => globalThis.navigator?.scheduling?.isInputPending?.() === true } = {}) {
  if (host !== bootInputListenersHost && typeof host.addEventListener === 'function') {
    bootInputListenersHost = host;
    for (const type of PRESS_DOWN) host.addEventListener(type, noteBootPress, { capture: true, passive: true });
    for (const type of PRESS_UP) host.addEventListener(type, noteBootRelease, { capture: true, passive: true });
  }
  // A bound, so input that never clears cannot starve the warm, and an owner check, so the gate
  // stops holding as soon as the title is gone (the Launch press is itself an input).
  const startedAt = clock();
  const cap = Math.max(0, Number(maxWaitMs) || 0);
  return (async () => {
    for (;;) {
      if ((typeof isActive === 'function' && !isActive()) || clock() - startedAt >= cap) return;
      let pending = false;
      try { pending = isInputPending(); } catch { /* optional browser hint */ }
      const now = clock();
      const pressing = (bootPressHeld && now - bootPressedAt < PRESS_HOLD_MAX_MS)
        || now - bootReleasedAt < PRESS_SETTLE_MS;
      if (!pending && !pressing) return;
      await yieldToMain({ host });
    }
  })();
}
