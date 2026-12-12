import { el } from './dom.js';
import { cancelUiFrame } from '../uiFrameClock.js';

export const DESTRUCTIVE_HOLD_MS = 1200;
const padHolds = new WeakMap();

export function feedFocusedHold(button, action, dt) {
  const feed = padHolds.get(button);
  if (!feed) return false;
  feed(action, dt);
  return true;
}

// A single gesture across pointer, keyboard and pad. A pad press is admitted at
// the focused word only, never carried into it by a menu move or a reconnect.
export function bindDestructiveHold(button, { onFire, now } = {}) {
  button.setAttribute?.('data-hold', '');
  const hold = attachHoldVerb(button, { ms: DESTRUCTIVE_HOLD_MS, onFire });
  const activation = bindHoldActivation(button, { hold, now });
  let padSeconds = null;
  function cancelPad() {
    if (padSeconds !== null) hold.feed(false);
    padSeconds = null;
  }
  button.addEventListener?.('blur', cancelPad);
  const win = button.ownerDocument?.defaultView;
  win?.addEventListener?.('blur', cancelPad);
  const control = {
    hold, activation,
    cancel() {
      activation.cancel?.();
      cancelPad();
      hold.feed(false);
    },
    pad(action, dt) {
      if (!action?.held || button.disabled || button.ownerDocument?.activeElement !== button) {
        cancelPad();
        return;
      }
      if (action.pressed) padSeconds = 0;
      else if (padSeconds === null) return;
      else padSeconds += Math.min(0.1, Math.max(0, Number(dt) || 0));
      hold.feed(true, padSeconds);
    },
    dispose() {
      cancelPad();
      padHolds.delete(button);
      win?.removeEventListener?.('blur', cancelPad);
      button.removeEventListener?.('blur', cancelPad);
      activation.dispose();
      hold.dispose();
    },
  };
  padHolds.set(button, control.pad);
  return control;
}

/**
 * Hold-to-fire verb (D30): a footer word whose consequence is big enough that a tap must not
 * fire it — ending a run, taking the win. Keyboard and pad feed the same helper, so the two
 * devices share one timer and one filling ring.
 *
 * `feed(held)` is called by the owner however its device reports state: the keyboard path
 * calls it on keydown/keyup edges and the helper clocks the hold itself on rAF; a per-frame
 * pad path passes `feed(held, heldForSeconds)` and the helper paints and fires from that.
 * At `ms` the verb fires exactly once; it must be released before it can arm again.
 *
 * The ring is a `span.dp-holdring` appended to the button (aria-hidden), painted by the
 * `--sf-hold-p` custom property the component sheet turns into a conic fill.
 */
export function attachHoldVerb(button, { ms = 600, onFire } = {}) {
  if (!button || typeof button.appendChild !== 'function') {
    return { feed() {}, dispose() {} };
  }
  let ring = button.querySelector && button.querySelector('.dp-holdring');
  if (!ring) {
    ring = el('span', 'dp-holdring');
    ring.setAttribute('aria-hidden', 'true');
    button.appendChild(ring);
  }
  const paint = (p) => {
    const v = Math.max(0, Math.min(1, p));
    if (ring.style && typeof ring.style.setProperty === 'function') ring.style.setProperty('--sf-hold-p', String(v));
  };
  const raf = globalThis.requestAnimationFrame || null;
  const now = () => (globalThis.performance && performance.now ? performance.now() : Date.now());

  let armedAt = -1;   // ms timestamp the current hold began (clocked path), -1 when disarmed
  let fired = false;  // the hold that fired is done until release — no double-fire on the edge
  let frame = 0;

  const step = () => {
    frame = 0;
    if (armedAt < 0 || fired) return;
    const p = (now() - armedAt) / ms;
    if (p >= 1) { fired = true; disarm(); if (onFire) onFire(); return; }
    paint(p);
    if (raf) frame = raf(step);
  };
  const disarm = () => {
    armedAt = -1;
    if (frame && globalThis.cancelAnimationFrame) cancelUiFrame(frame);
    frame = 0;
    paint(0);
  };

  return {
    /** @param {boolean} held is the verb's key/button currently down?
     *  @param {number} [heldForSec] seconds already held, when the caller owns the clock. */
    feed(held, heldForSec) {
      if (!held) { disarm(); fired = false; return; }
      if (fired) return;
      if (typeof heldForSec === 'number') {
        const p = (heldForSec * 1000) / ms;
        if (p >= 1) { fired = true; paint(0); if (onFire) onFire(); return; }
        paint(p);
        return;
      }
      if (armedAt < 0) { armedAt = now(); if (raf && !frame) frame = raf(step); }
    },
    dispose() { disarm(); fired = false; },
  };
}


/**
 * The gesture binder for a hold verb: pointer and Enter/Space presses feed the
 * hold; only a completed hold reaches onFire. The click a real press produces on
 * release is swallowed, so one press cannot fire twice; a click with no press
 * behind it (pad A synth-click, assistive tech) is a zero-length hold and commits
 * nothing. Moved here from crucibleDraft (its first home) so every screen binds
 * holds the same way; crucibleDraft re-exports it for its existing callers.
 */
function holdClockNow() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

/**
 * D30 hold grammar for a word that ends a run. `attachHoldVerb` owns the timer and the filling
 * ring; this binder owns the gesture around it:
 *  - pointer and Enter/Space presses feed the hold; only a completed hold reaches its onFire;
 *  - the click a real press produces on release is swallowed, so one press cannot fire twice;
 *  - a click with no press behind it — pad A on the focused word, assistive tech, a script — is a
 *    zero-length hold: the ring shows the gesture and lets go, and nothing commits.
 * Exported for the focused test; the refit's Extract word binds through bindRefitExtractWord
 * below, and its done word through the screen's _bindDoneWord.
 */
export function bindHoldActivation(node, { hold, now = holdClockNow, enabled } = {}) {
  if (!node || typeof node.addEventListener !== 'function') return { dispose() {} };
  // An optional live predicate (default: always on). While it returns false the binder is fully
  // inert — no feed, no click swallow, no key prevention — so a word that is only sometimes a
  // hold (the refit's done word: Launch mid-run, Take the win on the last wave) answers a tap
  // exactly as an unbound button would until the run makes it a hold.
  const isEnabled = () => {
    if (typeof enabled !== 'function') return true;
    try { return !!enabled(); } catch { return false; }
  };
  // A native click lands right after the release that produced it. Anything within this window is
  // that press's own activation, never a fresh one.
  const AFTER_PRESS_CLICK_MS = 700;
  let pressedAt = -1;
  let releasedAt = -1;

  const begin = () => {
    if (pressedAt >= 0) return;
    pressedAt = now();
    releasedAt = -1;
    if (hold) hold.feed(true);
  };
  const end = (cancelled = false) => {
    if (pressedAt < 0) return;
    const heldForSec = Math.max(0, (now() - pressedAt) / 1000);
    pressedAt = -1;
    releasedAt = now();
    if (!hold) return;
    // The verb's own rAF clock may already have fired at the threshold; its one-shot latch makes
    // this release feed a no-op, so a completed hold can never fire twice.
    if (!cancelled) hold.feed(true, heldForSec);
    hold.feed(false);
  };
  // A gesture that began while enabled but ends while disabled must not complete: drop the local
  // press stamp and disarm the ring (feed(false) only — never a completion), then go inert.
  const abandon = () => {
    const wasPressed = pressedAt >= 0;
    pressedAt = -1;
    releasedAt = -1;
    if (wasPressed && hold) hold.feed(false);
  };
  const onPointerDown = (event) => {
    if (!isEnabled()) return;
    if (event && event.button != null && event.button !== 0) return;
    begin();
  };
  const onPointerUp = (event) => {
    if (!isEnabled()) { abandon(); return; }
    if (event && event.button != null && event.button !== 0) return;
    end(false);
  };
  const onPointerCancel = () => {
    if (!isEnabled()) { abandon(); return; }
    end(true);
  };
  const onKeyDown = (event) => {
    const key = event && event.key;
    if (key !== 'Enter' && key !== ' ' && key !== 'Spacebar') return;
    if (!isEnabled()) return;
    // The word is its own hold: stop the native click Enter/Space would fire, so the gesture cannot
    // also read as a tap. The screen's root Enter/Space handlers ignore a prevented key.
    if (typeof event.preventDefault === 'function') event.preventDefault();
    if (typeof event.stopPropagation === 'function') event.stopPropagation();
    if (event.repeat) return;
    begin();
  };
  const onKeyUp = (event) => {
    const key = event && event.key;
    if (key !== 'Enter' && key !== ' ' && key !== 'Spacebar') return;
    if (!isEnabled()) { abandon(); return; }
    if (typeof event.preventDefault === 'function') event.preventDefault();
    end(false);
  };
  const onClick = (event) => {
    if (!isEnabled()) return;
    // The press is still down, or just ended: this click is that press's own activation, already
    // fed. Swallow it rather than counting the same gesture twice.
    if (pressedAt >= 0 || (releasedAt >= 0 && now() - releasedAt < AFTER_PRESS_CLICK_MS)) {
      releasedAt = -1;
      if (event && typeof event.preventDefault === 'function') event.preventDefault();
      return;
    }
    // No press behind it: pad A on the focused word, assistive tech, a script. Run a zero-length
    // hold so the ring shows the gesture and lets go, and the run is untouched.
    if (hold) { hold.feed(true); hold.feed(false); }
  };
  const onBlur = () => {
    if (!isEnabled()) { abandon(); return; }
    end(true);
  };

  node.addEventListener('pointerdown', onPointerDown);
  node.addEventListener('pointerup', onPointerUp);
  node.addEventListener('pointercancel', onPointerCancel);
  node.addEventListener('keydown', onKeyDown);
  node.addEventListener('keyup', onKeyUp);
  node.addEventListener('click', onClick);
  node.addEventListener('blur', onBlur);
  // A press dragged off the word still ends when the pointer is released anywhere; without this the
  // rAF timer would keep filling and could commit from a gesture the player walked away from.
  const view = node.ownerDocument && node.ownerDocument.defaultView;
  if (view && typeof view.addEventListener === 'function') {
    view.addEventListener('pointerup', onPointerUp);
    view.addEventListener('pointercancel', onPointerCancel);
    view.addEventListener('blur', onBlur);
  }
  return {
    cancel: abandon,
    dispose() {
      if (typeof node.removeEventListener !== 'function') return;
      node.removeEventListener('pointerdown', onPointerDown);
      node.removeEventListener('pointerup', onPointerUp);
      node.removeEventListener('pointercancel', onPointerCancel);
      node.removeEventListener('keydown', onKeyDown);
      node.removeEventListener('keyup', onKeyUp);
      node.removeEventListener('click', onClick);
      node.removeEventListener('blur', onBlur);
      if (view && typeof view.removeEventListener === 'function') {
        view.removeEventListener('pointerup', onPointerUp);
        view.removeEventListener('pointercancel', onPointerCancel);
        view.removeEventListener('blur', onBlur);
      }
    },
  };
}

