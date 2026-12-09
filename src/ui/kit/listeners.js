// Owned global listeners: every window/document listener is added through
// ownListener, which returns the remover. Push that remover onto the owner's
// disposer list (the HUD's hudUnsubscribers, the cargo bag's offs, a screen's
// stored off) so teardown removes exactly what this instance added — a rebuilt
// HUD, bag or screen never leaves ghost handlers behind.

export function ownListener(target, type, fn, opts) {
  if (!target || typeof target.addEventListener !== 'function' || typeof fn !== 'function') {
    return () => {};
  }
  target.addEventListener(type, fn, opts);
  let live = true;
  return function removeOwnListener() {
    if (!live) return;
    live = false;
    if (typeof target.removeEventListener === 'function') {
      target.removeEventListener(type, fn, opts);
    }
  };
}
