// Cold boot cannot import the renderer. Reserve one browser slot here and let the
// runner claim it without cancelling or posting a second callback. Dispatch chooses
// its owner at entry, so even a handoff inside a title job cannot pump twice.
export function startBrowserFrameHost(win) {
  let pending = null;
  let titleInput = null;
  let next = null;
  function schedule() {
    return pending ??= win.requestAnimationFrame(dispatch);
  }
  function endTitle() {
    titleInput?.stop();
    titleInput = null;
  }
  function dispatch(now) {
    if (pending === null) return;
    pending = null;
    if (next) {
      const frame = next;
      next = null;
      endTitle();
      frame(now);
      return;
    }
    // A title job can adopt or stop this next slot.
    schedule();
    try { titleInput?.poll(now); } catch (error) { console.warn('[title] pad poll failed', error); }
    pumpUiFrame(now);
  }
  function stop() {
    if (pending !== null) win.cancelAnimationFrame(pending);
    pending = null;
    next = null;
    endTitle();
  }
  schedule();
  return {
    setTitleInput(input) { titleInput = input; },
    requestFrame(frame) { next = frame; return schedule(); },
    cancelFrame(id) { if (id === pending) stop(); },
    stop,
  };
}

// Non-browser tools can still display the verified step synchronously.
export function supportsUiFrames(host) {
  return typeof host?.requestAnimationFrame === 'function';
}

// Shell jobs share the host timestamp, including callbacks with no world submission.
const listeners = new Set();
const once = new Map();
let nextId = 1;

/** Run `listener(now)` every browser frame until it returns false or the returned off() runs. */
export function onUiFrame(listener) {
  if (typeof listener !== 'function') return () => {};
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Run `fn(now)` once on the next browser frame. Returns an id for cancelUiFrame. */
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
 * Advance the clock one frame. Called once by the page host or offline bench. Jobs scheduled while
 * this pump runs wait for the next one, exactly like requestAnimationFrame.
 */
export function pumpUiFrame(now) {
  const active = listeners.size ? Array.from(listeners) : null;
  if (once.size) {
    for (const [id, fn] of Array.from(once)) {
      if (!once.delete(id)) continue;
      try { fn(now); } catch (error) { console.warn('[ui] frame job failed', error); }
    }
  }
  if (active) {
    for (const listener of active) {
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
