/**
 * One idempotent inline-stylesheet injector for the whole UI.
 *
 * Every component used to carry its own copy of this six-line block:
 *
 *   if (!doc || !doc.head || doc.getElementById(id)) return;
 *   const style = doc.createElement('style');
 *   style.id = id;
 *   style.textContent = css;
 *   doc.head.appendChild(style);
 *
 * Thirty-six private `injectStyle` helpers and every screen sheet had a copy, so a change to the
 * guard, a duplicate-id bug or a new document shape had to be fixed in every one of them. The CSS
 * still lives with the component (each module keeps its constant); only the injection lives here.
 *
 * Idempotent per document: a second call with the same id does nothing and never duplicates the
 * element. Returns the injected element, or null when the document cannot take one or already has
 * it — callers that only inject ignore the return. A document shape without getElementById or
 * createElement (worker shims, test fakes) is treated as one that cannot take a sheet, the same
 * guard the per-component copies carried.
 */
export function ensureStyle(doc, id, css) {
  if (!doc?.head || typeof doc.getElementById !== 'function' || typeof doc.createElement !== 'function') return null;
  if (doc.getElementById(id)) return null;
  const style = doc.createElement('style');
  style.id = id;
  style.textContent = css;
  doc.head.appendChild(style);
  return style;
}

/** True when this document already carries the sheet. Small convenience for callers that branch. */
export function hasStyle(doc, id) {
  return Boolean(doc?.getElementById && doc.getElementById(id));
}
