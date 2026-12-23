// Ruling (owner, 2026-11-21): the world is never held silently. When the focus-loss
// hold stops the clock, a plain plate says so — a frozen world with effects still
// animating and no pause screen reads as a hang. The plate hides the instant the
// hold releases; the scale-0 hold itself resumes with no catch-up jump by
// construction (no wall debt accrues while the clock is held).
//
// Both plates are the printed slip (orrery/menuSlip.js): the focus-loss hold is the pause
// sheet's quiet sibling (the stamp, the spray tag, the reason), and a stale picture is a
// stall, not a pause (the word and an escapement that keeps ticking). Only what a hold's
// guarantee rests on is inline — the plate covers the window and sits above everything.
import { injectMenuSlip } from './orrery/menuSlip.js';

let plate = null;

export function focusPausePlateVisible() {
  return plate !== null;
}

export function setFocusPausePlate(visible) {
  if (typeof document === 'undefined') return;
  if (!visible) {
    if (plate) {
      plate.remove();
      plate = null;
    }
    return;
  }
  if (plate) return;
  injectMenuSlip();
  plate = document.createElement('div');
  plate.id = 'sf-focus-pause';
  Object.assign(plate.style, {
    position: 'fixed',
    inset: '0',
    zIndex: '9000',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    background: 'rgba(6, 10, 13, 0.93)',
    color: '#f5efdf',
    textAlign: 'center',
    userSelect: 'none',
    cursor: 'default',
  });
  const title = document.createElement('div');
  title.textContent = 'Paused';
  const hint = document.createElement('div');
  hint.textContent = 'The window lost focus — click or press any key to continue.';
  plate.append(title, hint);
  // Clicking the window re-focuses it, which releases the hold and hides this
  // plate; the click itself must not also reach the game underneath.
  plate.addEventListener('pointerdown', (event) => event.preventDefault(), { capture: true });
  (document.body || document.documentElement).appendChild(plate);
}

// A stale flight picture needs a visible explanation. Lift it with the first fresh world draw
// so that a recovered action and the removal of the plate reach the same paint.
let holdPlate = null;
let clearHoldOnSubmit = false;
const HOLD_FADE_MS = 160;
// The hold is honest from its first moment (worldHoldPlateVisible), but the word waits for a real stall:
// this long with no new picture of the world at all. On a slow machine a round opens with a second or two
// of pictures that are each a little old; the round is live, F works, and 'Loading…' over it is a lie.
// So every new picture, however late, starts the wait again (holdSourceAt).
const HOLD_SPEAK_MS = 3000;
let holdSourceAt = -Infinity;
function showHoldPlate(on) {
  if (!holdPlate) return;
  holdPlate.style.transition = on ? `opacity ${HOLD_FADE_MS}ms ease ${HOLD_SPEAK_MS}ms` : 'none';
  holdPlate.style.opacity = on ? '1' : '0';
}
// The wait is a CSS delay, so it runs even while this thread is busy. It only starts from a plate the page
// has already laid out as hidden, hence the next frame.
function waitToSpeak() {
  const waiting = holdPlate;
  const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (fn) => setTimeout(fn, 16);
  raf(() => { if (holdPlate === waiting && !clearHoldOnSubmit) showHoldPlate(true); });
}
export function worldHoldPlateVisible() { return holdPlate !== null; }
export function worldHoldPlateWillClearOnSubmit() { return clearHoldOnSubmit; }

// The plate leaves with the first fresh world draw. If that draw never reaches the submit seam (a lean
// path, a paused renderer, a near-freeze cast that publishes rarely) the word 'Loading…' must still not
// sit over live combat: once the picture is fresh again, a short fallback clock takes the plate down.
const HOLD_FRESH_CLEAR_MS = 300;
let holdFreshTimer = 0;
function cancelHoldFreshTimer() {
  if (holdFreshTimer) { clearTimeout(holdFreshTimer); holdFreshTimer = 0; }
}
export function clearWorldHoldPlate() {
  cancelHoldFreshTimer();
  clearHoldOnSubmit = false;
  holdPlate?.remove();
  holdPlate = null;
}

export function submitWorldHoldPicture() {
  if (clearHoldOnSubmit) clearWorldHoldPlate();
}

/** `sourceAt` is when the newest picture of the world was made, on the page's clock. */
export function prepareWorldHoldPicture(stale, sourceAt = null) {
  const wasFresh = clearHoldOnSubmit;
  const moved = Number.isFinite(sourceAt) && sourceAt > holdSourceAt;
  if (moved) holdSourceAt = sourceAt;
  clearHoldOnSubmit = !stale && holdPlate !== null;
  // The picture is live again: the cover is off the glass now, whatever the draw does next.
  if (holdPlate && wasFresh !== clearHoldOnSubmit) showHoldPlate(stale);
  else if (holdPlate && stale && moved) { showHoldPlate(false); waitToSpeak(); }
  if (stale) cancelHoldFreshTimer();
  else if (holdPlate && !holdFreshTimer) holdFreshTimer = setTimeout(clearWorldHoldPlate, HOLD_FRESH_CLEAR_MS);
  if (!stale || holdPlate || typeof document === 'undefined') return;
  injectMenuSlip();
  holdPlate = document.createElement('div');
  holdPlate.id = 'sf-world-hold';
  Object.assign(holdPlate.style, {
    position: 'fixed', inset: '0', zIndex: '8900', display: 'flex', alignItems: 'center',
    justifyContent: 'center', pointerEvents: 'none', userSelect: 'none',
    opacity: '0',
  });
  // The word is the plate's own text (no child element): the flight tests stub this plate as a
  // bare object, and the slip (menuSlip.js) sets the type on the plate itself.
  holdPlate.textContent = 'Loading…';
  (document.body || document.documentElement).appendChild(holdPlate);
  waitToSpeak();
}
