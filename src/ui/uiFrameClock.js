// ONE UI FRAME CLOCK (FRAME-LOOP-1).
//
// Every per-frame UI job — ORRERY springs and text effects, open screens' animation loops, the
// post-layout slot's carry-over nudge — runs from here, and here runs from uiRoot.frame, which the
// presentation runner calls once per presented frame. There is no second requestAnimationFrame
// chain in the UI: a screen that is closed has nothing registered, so nothing ticks, and a frame
// the runner does not present (hidden window, frame cap, restore) ticks nothing either.
//
// Two shapes, both cheap when empty:
//   onUiFrame(fn)         fn(now) every presented frame until it returns false or off() is called;
//   requestUiFrame(fn)    fn(now) once on the next presented frame (drop-in for a one-shot rAF),
//                         cancelUiFrame(id) withdraws it.
// `now` is a performance.now() reading taken once per pump, shared by every listener.
//
// Hosts without the game loop (the UI bench page) pump it themselves from their own frame.

const listeners = new Set();
const once = new Map();
let nextId = 1;

const clockNow = () => (globalThis.performance && typeof globalThis.performance.now === 'function'
  ? globalThis.performance.now() : Date.now());

/** Run `listener(now)` every presented frame until it returns false or the returned off() runs. */
export function onUiFrame(listener) {
  if (typeof listener !== 'function') return () => {};
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Run `fn(now)` once on the next presented frame. Returns an id for cancelUiFrame. */
export function requestUiFrame(fn) {
  if (typeof fn !== 'function') return 0;
  const id = nextId++;
  once.set(id, fn);
  return id;
}

export function cancelUiFrame(id) {
  if (id) once.delete(id);
}

/** True while anything is waiting on the clock (tests, and hosts deciding whether to pump). */
export function uiFrameClockBusy() {
  return listeners.size > 0 || once.size > 0;
}

/**
 * Advance the clock one frame. Called by uiRoot.frame (game) or a bench host. Jobs scheduled while
 * this pump runs wait for the next one, exactly like requestAnimationFrame.
 */
export function pumpUiFrame(now = clockNow()) {
  if (once.size) {
    const due = Array.from(once.values());
    once.clear();
    for (const fn of due) {
      try { fn(now); } catch (error) { console.warn('[ui] frame job failed', error); }
    }
  }
  if (listeners.size) {
    for (const listener of Array.from(listeners)) {
      if (!listeners.has(listener)) continue;
      let keep = false;
      try { keep = listener(now) !== false; } catch (error) { keep = false; console.warn('[ui] frame listener failed', error); }
      if (!keep) listeners.delete(listener);
    }
  }
}

/** Test seam: drop every registration. */
export function resetUiFrameClockForTests() {
  listeners.clear();
  once.clear();
}
