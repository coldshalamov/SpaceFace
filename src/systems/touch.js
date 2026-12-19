// Mobile input uses the same reducer as the worker. Trackpads use the ordinary pointer and wheel bindings.
import { enhanceMobileTouch } from './mobile/bridge.js';
import { createLaneTouchReducer } from './mobile/laneTouchReducer.js';
import { bindWorldGestures } from './mobile/view.js';

export const DECK_VIEWPORT = Object.freeze({ width: 1280, height: 800 });
export const DECK_UI_SCALE = 1;
export const DECK_CAPTURE_SEED = 16402;

export function deckViewportFits(width, height) {
  return Number(width) === DECK_VIEWPORT.width && Number(height) === DECK_VIEWPORT.height;
}

/** Default UI scale at Deck native 1280×800. Same --ui-scale the Video/Access sliders write. */
export function applyDeckUiScale(root, scale = DECK_UI_SCALE) {
  const value = Number(scale);
  const next = Number.isFinite(value) && value > 0 ? value : DECK_UI_SCALE;
  if (root && root.style && typeof root.style.setProperty === 'function') {
    root.style.setProperty('--ui-scale', String(next));
  }
  return next;
}

/**
 * Pin for the PQ-164.02 Deck capture: native 1280×800, default scale, no horizontal overflow,
 * Steam Deck note visible in the sheet.
 */
export function measureDeckCapture(input = {}) {
  const width = Number(input.width);
  const height = Number(input.height);
  const uiScale = Number(input.uiScale);
  const overflowX = Number(input.overflowX);
  const overflowY = Number(input.overflowY);
  const bytes = Number(input.bytes);
  const sizeOk = deckViewportFits(width, height);
  const scaleOk = uiScale === DECK_UI_SCALE;
  const overflowOk = Number.isFinite(overflowX) && overflowX <= 0;
  const noteOk = !!input.noteVisible && !!input.noteInView;
  return {
    seed: DECK_CAPTURE_SEED,
    width: Number.isFinite(width) ? width : 0,
    height: Number.isFinite(height) ? height : 0,
    uiScale: Number.isFinite(uiScale) ? uiScale : 0,
    overflowX: Number.isFinite(overflowX) ? overflowX : 0,
    overflowY: Number.isFinite(overflowY) ? overflowY : 0,
    noteVisible: !!input.noteVisible,
    noteInView: !!input.noteInView,
    bytes: Number.isFinite(bytes) ? bytes : 0,
    sizeOk,
    scaleOk,
    overflowOk,
    noteOk,
    ok: sizeOk && scaleOk && overflowOk && noteOk,
  };
}

// PRO-08: the overlay reads its size and thumb placement from `controls.touch`, so a phone can
// grow the sticks without a rebuild and a left-handed pilot can mirror them. Both are additive to
// the existing { enabled } tri-state; a legacy save that has neither key keeps the authored layout.
export const TOUCH_SCALE_DEFAULT = 1;
export const TOUCH_SCALE_MIN = 0.8;
export const TOUCH_SCALE_MAX = 1.6;
/** `lefty` mirrors the sticks for a left-handed pilot; `compact` tightens them for short thumbs. */
export const TOUCH_LAYOUTS = Object.freeze(['standard', 'lefty', 'compact']);
export const TOUCH_LAYOUT_DEFAULT = 'standard';

/**
 * Clamp an authored or hostile scale onto the slider's own range and snap it to the step.
 *
 * The snap is done in integer hundredths rather than by dividing by 0.05: 0.05 is not exactly
 * representable in binary floating point, so `Math.round(1.234 / 0.05) * 0.05` returns
 * 1.2500000000000002 and that value would be written straight into a CSS custom property and a
 * save file. Scaling by 20 and rounding an integer keeps every legal value exact.
 */
export function normalizeTouchScale(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return TOUCH_SCALE_DEFAULT;
  const hundredths = Math.round(n * 20);
  const clamped = Math.min(TOUCH_SCALE_MAX * 20, Math.max(TOUCH_SCALE_MIN * 20, hundredths));
  return Math.round(clamped) / 20;
}

export function normalizeTouchLayout(value) {
  const key = String(value || '').trim();
  return TOUCH_LAYOUTS.includes(key) ? key : TOUCH_LAYOUT_DEFAULT;
}

/** Read the live overlay config out of settings. Pure — settings.js uses it to render rows. */
export function readTouchOverlayConfig(settings) {
  const tc = (settings && settings.controls && settings.controls.touch) || null;
  return {
    scale: normalizeTouchScale(tc && tc.scale),
    layout: normalizeTouchLayout(tc && tc.layout),
  };
}

export function createTouch(ctx) {
  // Seams: win, doc and mountView are the phone deck's injection points for the browser host and
  // focused tests. `lane: 'worker'` is the worker-realm twin: no DOM, resolved frames arrive as
  // lane descriptors.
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
  touch = enhanceMobileTouch({
    _overlay: null, _enabledByAuto: false, lastActiveMs: 0,
  }, ctx, seams);
  const tick = touch.tick.bind(touch), destroy = touch.destroy.bind(touch);
  touch.tick = (dt, state = ctx?.state, inputHost) => {
    host = inputHost || host;
    return tick(dt, state, inputHost);
  };
  touch.destroy = () => {
    unbindWorld();
    return destroy();
  };
  return touch;
}
