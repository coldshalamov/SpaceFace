// src/data/inputCapturePredicates.js — the pure capture predicates the main thread and the sim
// lane share: is this DOM node a UI command surface, and is flight input neutralized right now.
// ("Is the player typing" lives in src/input/textEntry.js.") Zero coupling — no lane state, no sim machinery — so presentation can
// ask without evaluating the input tick. Extracted leafward from systems/input.js, which
// re-exported them for its many readers.

export function isUiCommandTarget(target) {
  if (!target || typeof target.closest !== 'function') return false;
  return !!target.closest('button, [role="button"], a[href], input, textarea, select, [contenteditable="true"], [contenteditable=""], #ui-root, #screens');
}

/**
 * An interactive control for pointer aim and fire: a real control keeps its click, a panel
 * mounted outside the flight HUD keeps its keys, but a passive HUD plate (the radar dock edge,
 * a readout plate) is transparent to world aim underneath it.
 */
export function isPointerControlTarget(target) {
  if (!target || typeof target.closest !== 'function') return false;
  if (target.closest('button, [role="button"], a[href], input, textarea, select, [contenteditable="true"], [contenteditable=""], .sf-overview-row, #screens')) return true;
  return !!target.closest('#ui-root') && !target.closest('#hud');
}

export function shouldNeutralizeFlightInput(state, modalActive = false) {
  const stack = state && state.ui && state.ui.screenStack;
  return !state || state.mode !== 'flight' || !!(stack && stack.length)
    || modalActive === true || !!(state.input && state.input.blocked) || state.render?.contextRecovery?.simPaused === true;
}
