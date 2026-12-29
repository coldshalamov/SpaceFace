import { createLoadingProgressModel } from './loadingProgressModel.js';
import { onUiFrame, supportsUiFrames } from './uiFrameClock.js';

const sharedDrivers = new WeakMap();

/** The one loading bar per document. The entry shell and the loading
 *  presenter share it, so boot progress carries into the first launch
 *  without a second bar fighting over the same track. The bar is the
 *  game's linear progress track — never a ring. */
export function getSharedLoadingDriver(document = globalThis.document, host = globalThis) {
  if (!document || (typeof document !== 'object' && typeof document !== 'function')) {
    return createLoadingProgressDriver(host);
  }
  if (sharedDrivers.has(document)) return sharedDrivers.get(document);
  const driver = createLoadingProgressDriver(host);
  sharedDrivers.set(document, driver);
  return driver;
}

export function createLoadingProgressDriver(host = globalThis) {
  const model = createLoadingProgressModel(), listeners = new Set();
  const animated = supportsUiFrames(host);
  model.setReduced(!animated);
  let unsubscribe = null, logicalNow = 0;
  function paint(shown = model.snapshot().shown) {
    if (!listeners.size) return;
    const label = model.format();
    for (const fn of listeners) fn(shown, label);
  }
  function tick(time) {
    logicalNow = time;
    // The tick already returns the new width. Keep the frame path free
    // of per-listener snapshot objects while both boot views are mounted.
    paint(model.tick(time));
  }
  const api = {
    mounted: false, ready: Promise.resolve(false),
    report(stage, { reset = false } = {}) {
      // A minimal shell begins at its first verified step; it has no earlier instrument to inherit.
      if (reset) model.reset(logicalNow, Number(stage.progress) || 0);
      model.report(stage, logicalNow);
      if (!animated) model.tick(logicalNow);
      paint();
    },
    mark() {}, set(value) { model.adopt(value); paint(); },
    start() { if (animated) unsubscribe ??= onUiFrame(tick); },
    stop() { unsubscribe?.(); unsubscribe = null; },
    finish() { model.finish(); },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    snapshot: model.snapshot,
    destroy() { api.stop(); listeners.clear(); },
  };
  return api;
}
