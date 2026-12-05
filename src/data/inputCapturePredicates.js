// src/data/inputCapturePredicates.js — the pure capture predicates the main thread and the sim
// lane share: is this DOM node a text entry or a UI command surface, and is flight input
// neutralized right now. Zero coupling — no lane state, no sim machinery — so presentation can
// ask without evaluating the input tick. Extracted leafward from systems/input.js, which
// re-exported them for its many readers.

export function isTextEntryTarget(target) {
  if (!target || typeof target.closest !== 'function') return false;
  return !!target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""], [data-text-input]');
}

export function isUiCommandTarget(target) {
  if (!target || typeof target.closest !== 'function') return false;
  return !!target.closest('button, [role="button"], a[href], input, textarea, select, [contenteditable="true"], [contenteditable=""], #ui-root, #screens');
}

export function shouldNeutralizeFlightInput(state, modalActive = false) {
  const stack = state && state.ui && state.ui.screenStack;
  return !state || state.mode !== 'flight' || !!(stack && stack.length)
    || modalActive === true || !!(state.input && state.input.blocked) || state.render?.contextRecovery?.simPaused === true;
}
