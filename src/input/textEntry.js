// src/input/textEntry.js — the one definition of "the player is typing".
// Every input path (flight router, title router, ui router, screens, the sim-side assists)
// asks this one question before it lets a key fire a game verb. Pure: no imports, no DOM
// globals, safe on the main thread and in the sim worker.

export const TEXT_ENTRY_SELECTOR = 'input, textarea, select, [contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"], [data-text-input]';

const FIELD_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

export function isTextEntryTarget(target) {
  if (!target || typeof target !== 'object') return false;
  // A real node (or a node-like with closest): a key bubbling out of a child span inside an
  // editable or a [data-text-input] composite counts too.
  if (typeof target.closest === 'function') return !!target.closest(TEXT_ENTRY_SELECTOR);
  // A plain-object fake or synthetic target with no closest().
  const tag = typeof target.tagName === 'string' ? target.tagName.toUpperCase() : '';
  return FIELD_TAGS.has(tag) || target.isContentEditable === true;
}
