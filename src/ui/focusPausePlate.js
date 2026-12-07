// Ruling (owner, 2026-11-21): the world is never held silently. When the focus-loss
// hold stops the clock, a plain plate says so — a frozen world with effects still
// animating and no pause screen reads as a hang. The plate hides the instant the
// hold releases; the scale-0 hold itself resumes with no catch-up jump by
// construction (no wall debt accrues while the clock is held).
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
    gap: '12px',
    background: 'rgba(5, 9, 16, 0.93)',
    fontFamily: 'inherit',
    color: '#dfe8f2',
    textAlign: 'center',
    userSelect: 'none',
    cursor: 'default',
  });
  const title = document.createElement('div');
  title.textContent = 'Paused';
  Object.assign(title.style, {
    fontSize: '34px',
    letterSpacing: '0.18em',
    textTransform: 'uppercase',
    fontWeight: '600',
  });
  const hint = document.createElement('div');
  hint.textContent = 'The window lost focus — click or press any key to continue.';
  Object.assign(hint.style, {
    fontSize: '15px',
    opacity: '0.75',
    letterSpacing: '0.04em',
    padding: '0 24px',
  });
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

export function prepareWorldHoldPicture(stale) {
  clearHoldOnSubmit = !stale && holdPlate !== null;
  if (stale) cancelHoldFreshTimer();
  else if (holdPlate && !holdFreshTimer) holdFreshTimer = setTimeout(clearWorldHoldPlate, HOLD_FRESH_CLEAR_MS);
  if (!stale || holdPlate || typeof document === 'undefined') return;
  holdPlate = document.createElement('div');
  holdPlate.id = 'sf-world-hold';
  Object.assign(holdPlate.style, {
    position: 'fixed', inset: '0', zIndex: '8900', display: 'flex', alignItems: 'center',
    justifyContent: 'center', background: 'rgba(5, 9, 16, 0.55)', color: '#dfe8f2',
    fontFamily: 'inherit', fontSize: '15px', letterSpacing: '0.18em', textTransform: 'uppercase',
    pointerEvents: 'none', userSelect: 'none', opacity: '0', transition: 'opacity ' + HOLD_FADE_MS + 'ms ease',
  });
  holdPlate.textContent = 'Loading…';
  (document.body || document.documentElement).appendChild(holdPlate);
  const shown = holdPlate;
  const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (fn) => setTimeout(fn, 16);
  raf(() => { if (holdPlate === shown) shown.style.opacity = '1'; });
}
