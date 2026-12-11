// Public compatibility facade. legacyTouch.js is the unchanged pre-mobile touch module.
// Preserve the Steam Deck/trackpad helpers and settings API imported by existing consumers.
export * from './legacyTouch.js';
import { createTouch as createLegacyTouch } from './legacyTouch.js';
import { enhanceMobileTouch } from './mobile/bridge.js';
import { createLaneTouchReducer } from './mobile/laneTouchReducer.js';
import { canFly } from './mobile/model.js';
import { inStickZone } from './mobile/view.js';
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
  const contacts = new Map();
  const blocked = 'button,a,input,textarea,select,label,[role="button"],[role="dialog"],[role="slider"],[contenteditable="true"],[data-sf-touch-ignore],.screen,[aria-modal="true"],.sf-radar-wrap,#sf-sector-law,[data-role],.mf-edge';
  const down = e => {
    if (e.pointerType !== 'touch' || !touch?.active || !canFly(ctx.state, doc)
      || doc?.documentElement?.dataset?.sfMobilePortraitGate === '1'
      || doc?.querySelector?.('.sf-mobile-guide[open]') || e.target?.closest?.(blocked)) return;
    const pane = e.target?.closest?.('.sf-leftcontext,[id="alerts"]');
    if (pane && pane.clientHeight > 0 && pane.scrollHeight > pane.clientHeight + 1) return;
    if (contacts.size) for (const contact of contacts.values()) contact.moved = true;
    if (inStickZone(e.clientX, win.innerWidth, doc?.documentElement?.dataset?.sfMobileLefty === '1')) return;
    contacts.set(e.pointerId, { x: e.clientX, y: e.clientY, time: e.timeStamp, moved: contacts.size > 0 });
  };
  const move = e => {
    const p = contacts.get(e.pointerId);
    if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 14) p.moved = true;
  };
  const end = e => {
    const p = contacts.get(e.pointerId); contacts.delete(e.pointerId);
    if (!p || e.type !== 'pointerup' || p.moved || e.timeStamp - p.time > 220
      || e.timeStamp < p.time || Math.hypot(e.clientX - p.x, e.clientY - p.y) > 14
      || !touch?.active || !canFly(ctx.state, doc)) return;
    const world = ctx.helpers?.raycastToPlane?.({ x: e.clientX / win.innerWidth * 2 - 1,
      y: 1 - e.clientY / win.innerHeight * 2 });
    if (!Number.isFinite(world?.x) || !Number.isFinite(world?.z)) return;
    const command = { type: 'touchThrow', select: true, x: world.x, z: world.z };
    if (ctx.sendTouchThrow) ctx.sendTouchThrow(command);
    else host?.ingestLaneDomEvent?.(command);
  };
  // Install before the mobile deck, which consumes flight pointer events in capture.
  if (win?.addEventListener) {
    win.addEventListener('pointerdown', down, true);
    win.addEventListener('pointermove', move, true);
    win.addEventListener('pointerup', end, true);
    win.addEventListener('pointercancel', end, true);
  }
  const legacy = createLegacyTouch(ctx);
  touch = seams.legacy === true ? legacy : enhanceMobileTouch(legacy, ctx, seams);
  const tick = touch.tick.bind(touch), destroy = touch.destroy?.bind(touch) || (() => touch.setEnabled(false));
  touch.tick = (dt, state, inputHost) => { host = inputHost || host; return tick(dt, state, inputHost); };
  touch.destroy = () => {
    for (const [type, fn] of [['pointerdown', down], ['pointermove', move], ['pointerup', end], ['pointercancel', end]])
      win?.removeEventListener?.(type, fn, true);
    contacts.clear();
    return destroy();
  };
  return touch;
}
