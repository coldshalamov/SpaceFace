import { beginPacedFrame, idlePacedFrames } from '../core/pacedSlice.js';

// Audio can initialize during the title's asynchronous registry setup. Let it
// join that host without pulling the game or Web Audio graph into cold boot.
let titleHost = null;
export function bindStartupAudio(audio) {
  return titleHost?.(audio);
}

// Cold boot cannot import the renderer. Reserve one browser slot here and let the
// runner claim it without cancelling or posting a second callback. Dispatch chooses
// its owner at entry, so even a handoff inside a title job cannot pump twice.
export function startBrowserFrameHost(win) {
  let pending = null;
  let titleInput = null;
  let next = null;
  const doc = win.document;
  let audio = null;
  let hidden = doc?.visibilityState === 'hidden';
  function attachAudio(owner) {
    audio = owner;
    if (hidden) audio.suspendForLifecycle('startup');
    return () => { if (audio === owner) audio = null; };
  }
  function visibilityChanged() {
    hidden = doc.visibilityState === 'hidden';
    if (hidden) {
      idlePacedFrames();
      lastPumpAt = null;
      audio?.suspendForLifecycle('title-hidden');
    } else {
      audio?.resumeFromLifecycle('title-visible');
    }
    // Keep a frame requested either way: a hidden page simply does not deliver it, and Electron
    // can report "hidden" for a window that is on screen (see presentationRunner).
    schedule();
  }
  function releaseTitle() {
    if (titleHost !== attachAudio) return;
    doc?.removeEventListener?.('visibilitychange', visibilityChanged);
    titleHost = null;
    audio = null;
  }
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
    beginPacedFrame();
    schedule();
    const listener = audio;
    try { titleInput?.poll(now); } catch (error) { console.warn('[title] pad poll failed', error); }
    const dt = pumpUiFrame(now);
    try { listener?.update(dt, now); } catch (error) { console.warn('[title] audio update failed', error); }
  }
  function stop() {
    if (pending !== null) win.cancelAnimationFrame(pending);
    pending = null;
    next = null;
    idlePacedFrames();
    lastPumpAt = null;
    audio?.suspendForLifecycle('title-stop');
    releaseTitle();
    endTitle();
  }
  titleHost = attachAudio;
  doc?.addEventListener?.('visibilitychange', visibilityChanged);
  if (hidden) idlePacedFrames();
  schedule();
  return {
    setTitleInput(input) { titleInput = input; },
    requestFrame(frame) { releaseTitle(); next = frame; return schedule(); },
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
let lastPumpAt = null;
let animationTimeMs = 0;
let interrupted = false;

/** UI time for absolute animation deadlines, excluding suspended frames. */
export function uiAnimationNow() {
  return animationTimeMs;
}

/** Subscribe for one visible session. Never spend time from before entry or across resume. */
export function onUiAnimation(listener) {
  let entering = true;
  return onUiFrame((now, uiDt) => {
    const dt = entering || interrupted ? 0 : uiDt;
    entering = false;
    return listener(now, dt);
  });
}

/** Run `listener(now, uiDt)` every browser frame until it returns false or the returned off() runs. */
export function onUiFrame(listener) {
  if (typeof listener !== 'function') return () => {};
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Run `fn(now, uiDt)` once on the next browser frame. Returns an id for cancelUiFrame. */
export function requestUiFrame(fn) {
  if (typeof fn !== 'function') return 0;
  const id = nextId++;
  once.set(id, fn);
  return id;
}

export function cancelUiFrame(id) {
  if (id) once.delete(id);
}

/** The last host frame timestamp in milliseconds (0 before the first pump). */
export function uiFrameNow() {
  return lastPumpAt ?? 0;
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
  // One shared UI delta in seconds (0 on the first frame or a clock reset), clamped to 0.1 s like
  // the frame record's uiDt, so every foreground animator advances from the same host step.
  const uiDt = Number.isFinite(now) && lastPumpAt !== null && now >= lastPumpAt
    ? Math.min(0.1, (now - lastPumpAt) * 0.001)
    : 0;
  // Keep the clamped host delta for services such as audio. All screen motion
  // shares the same suspension boundary, including when visibility events are absent.
  interrupted = lastPumpAt == null || now - lastPumpAt > 250;
  if (!interrupted) animationTimeMs += uiDt * 1000;
  if (Number.isFinite(now)) lastPumpAt = now;
  const active = listeners.size ? Array.from(listeners) : null;
  if (once.size) {
    for (const [id, fn] of Array.from(once)) {
      if (!once.delete(id)) continue;
      try { fn(now, uiDt); } catch (error) { console.warn('[ui] frame job failed', error); }
    }
  }
  if (active) {
    for (const listener of active) {
      if (!listeners.has(listener)) continue;
      let keep = false;
      try { keep = listener(now, uiDt) !== false; } catch (error) { keep = false; console.warn('[ui] frame listener failed', error); }
      if (!keep) listeners.delete(listener);
    }
  }
  return uiDt;
}

/** Test seam: drop every registration. */
export function resetUiFrameClockForTests() {
  listeners.clear();
  once.clear();
  lastPumpAt = null;
  animationTimeMs = 0;
  interrupted = false;
}
