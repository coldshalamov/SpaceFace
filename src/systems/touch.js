// Public compatibility facade. legacyTouch.js is the unchanged pre-mobile touch module.
// Preserve the Steam Deck/trackpad helpers and settings API imported by existing consumers.
export * from './legacyTouch.js';
import { createTouch as createLegacyTouch } from './legacyTouch.js';
import { enhanceMobileTouch } from './mobile/bridge.js';
import { createLaneTouchReducer } from './mobile/laneTouchReducer.js';
import { bindWorldGestures } from './mobile/view.js';
export function createTouch(ctx) {
  // Test seam. `legacy: true` keeps the old dual-stick overlay for the checks that pin it
  // (scripts/check-input-modalities.mjs); the live route always gets the phone deck. Other keys
  // (win, doc, mountView) are the bridge's own injection points. `lane: 'worker'` is the
  // worker-realm twin: no DOM — resolved frames arrive as lane descriptors.
  const seams = (ctx && ctx.mobileSeams)
    || (ctx && ctx.helpers && ctx.helpers.mobileSeams) || {};
  if (seams.lane === 'worker') return createLaneTouchReducer();
  const win = seams.win || (typeof window !== 'undefined' ? window : null);
  const doc = seams.doc || (typeof document !== 'undefined' ? document : null);
  let touch, host;
  const unbindWorld = bindWorldGestures(ctx, win, doc, () => touch, command => {
    if (ctx.sendTouchThrow) ctx.sendTouchThrow(command);
    else host?.ingestLaneDomEvent?.(command);
  });
  const legacy = createLegacyTouch(ctx);
  touch = seams.legacy === true ? legacy : enhanceMobileTouch(legacy, ctx, seams);
  const tick = touch.tick.bind(touch), destroy = touch.destroy?.bind(touch) || (() => touch.setEnabled(false));
  touch.tick = (dt, state, inputHost) => { host = inputHost || host; return tick(dt, state, inputHost); };
  touch.destroy = () => {
    unbindWorld();
    return destroy();
  };
  return touch;
}
