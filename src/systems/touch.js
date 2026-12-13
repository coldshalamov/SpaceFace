// Touch input: the one touch system. createTouch builds a slim touch device (activity stamps, the
// trackpad verbs, the action and axis slots input.js merges) and hands it to the phone deck
// (mobile/bridge.js), which owns the on-screen controls, enable/auto-detect and the overlay config.
// The Steam Deck helpers, the trackpad mapping and the overlay-config vocabulary that Settings and
// the save sanitizer read live here too.
import { perfNow } from '../core/perfRuntime.js';
import { enhanceMobileTouch } from './mobile/bridge.js';
import { createLaneTouchReducer } from './mobile/laneTouchReducer.js';
import { bindWorldGestures } from './mobile/view.js';

/** Default key codes the trackpad injects — the same seams keyboard Massline already uses. */
export const TRACKPAD_LATCH_CODES = Object.freeze(['Space', 'KeyF']);
export const TRACKPAD_REEL_IN_CODES = Object.freeze(['KeyS', 'ArrowDown']);
export const TRACKPAD_REEL_OUT_CODES = Object.freeze(['KeyW', 'ArrowUp']);
export const TRACKPAD_THROW_CODES = Object.freeze(['KeyY']);
export const TRACKPAD_BOOST_CODES = Object.freeze(['ShiftLeft', 'ShiftRight']);
export const TRACKPAD_FIRST_TEN_VERBS = Object.freeze(['latch', 'reel', 'throw', 'boost']);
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

const TAP_MAX_PX = 14;
const TAP_MAX_MS = 280;
const FLICK_PX = 90;
const REEL_HOLD_TICKS = 12;
const THROW_HOLD_TICKS = 2;
const BOOST_HOLD_TICKS = 4;
const LATCH_HOLD_TICKS = 2;

export function emptyTrackpadState() {
  return {
    latchTicks: 0,
    reelInTicks: 0,
    reelOutTicks: 0,
    throwTicks: 0,
    boostTicks: 0,
    pointer: { down: false, x: 0, y: 0, t: 0, moved: 0, button: 0 },
    lastVerb: null,
    verbs: [],
  };
}

/** Diagnostic wall stamp only — never used for aim/helm arbitration (F4). */
function nowMs() {
  return perfNow();
}

function noteVerb(tp, verb) {
  tp.lastVerb = verb;
  if (tp.verbs[tp.verbs.length - 1] !== verb) tp.verbs.push(verb);
}

function injectCodes(touch, host, codes) {
  if (!host || !host._keys) return;
  for (const code of codes) {
    host._keys[code] = true;
    touch._trackpadInjected.push(code);
  }
}

function clearInjected(touch, host) {
  if (!host || !host._keys) {
    touch._trackpadInjected = [];
    return;
  }
  for (const code of touch._trackpadInjected) host._keys[code] = false;
  touch._trackpadInjected = [];
}

/** Map pending trackpad verbs onto the keyboard/grammar seams the input host already samples. */
export function applyTrackpadToInputHost(touch, inputHost, liveState) {
  if (!touch || !touch.trackpad) return { injected: [] };
  const tp = touch.trackpad;
  clearInjected(touch, inputHost);
  if (tp.latchTicks > 0) {
    injectCodes(touch, inputHost, TRACKPAD_LATCH_CODES);
    tp.latchTicks -= 1;
  }
  if (tp.reelInTicks > 0) {
    injectCodes(touch, inputHost, TRACKPAD_LATCH_CODES);
    injectCodes(touch, inputHost, TRACKPAD_REEL_IN_CODES);
    tp.reelInTicks -= 1;
  }
  if (tp.reelOutTicks > 0) {
    injectCodes(touch, inputHost, TRACKPAD_LATCH_CODES);
    injectCodes(touch, inputHost, TRACKPAD_REEL_OUT_CODES);
    tp.reelOutTicks -= 1;
  }
  if (tp.throwTicks > 0) {
    // A throw holds the Line while it arms: the same key signal F makes, on every device.
    injectCodes(touch, inputHost, TRACKPAD_LATCH_CODES);
    injectCodes(touch, inputHost, TRACKPAD_THROW_CODES);
    tp.throwTicks -= 1;
  }
  if (tp.boostTicks > 0) {
    injectCodes(touch, inputHost, TRACKPAD_BOOST_CODES);
    tp.boostTicks -= 1;
  }
  return { injected: touch._trackpadInjected.slice() };
}

function latched(state) {
  return !!(state && state.player && state.player.tether && state.player.tether.active);
}

/** Two-finger pixel wheel: reel when latched, flick-throw, pinch-boost. Returns true if consumed. */
export function ingestTrackpadWheel(touch, ev, state) {
  if (!touch || !ev) return false;
  const tp = touch.trackpad || (touch.trackpad = emptyTrackpadState());
  const pixel = ev.deltaMode === 0 || ev.deltaMode === undefined;
  const dy = Number(ev.deltaY) || 0;
  const dx = Number(ev.deltaX) || 0;
  if (!pixel && !ev.ctrlKey && !ev.metaKey) return false;
  touch._activityPending = true;
  if (ev.ctrlKey || ev.metaKey) {
    tp.boostTicks = BOOST_HOLD_TICKS;
    noteVerb(tp, 'boost');
    return true;
  }
  const mag = Math.hypot(dx, dy);
  if (!latched(state)) return false;
  if (mag >= FLICK_PX) {
    tp.throwTicks = THROW_HOLD_TICKS;
    noteVerb(tp, 'throw');
    return true;
  }
  if (dy > 0) {
    tp.reelInTicks = REEL_HOLD_TICKS;
    noteVerb(tp, 'reel');
  } else if (dy < 0) {
    tp.reelOutTicks = REEL_HOLD_TICKS;
    noteVerb(tp, 'reel');
  }
  return dy !== 0;
}

/** Pointer tap = latch, flick = throw. */
export function ingestTrackpadPointer(touch, ev, state) {
  if (!touch || !ev) return false;
  const tp = touch.trackpad || (touch.trackpad = emptyTrackpadState());
  const type = ev.type || '';
  const x = Number(ev.clientX) || 0;
  const y = Number(ev.clientY) || 0;
  const t = Number.isFinite(ev.timeStamp) ? ev.timeStamp : nowMs();
  const button = Number.isFinite(ev.button) ? ev.button : 0;
  touch._activityPending = true;
  if (type === 'pointerdown' || type === 'mousedown') {
    tp.pointer = { down: true, x, y, t, moved: 0, button };
    return button === 1;
  }
  if (type === 'pointermove' || type === 'mousemove') {
    if (!tp.pointer.down) return false;
    const dx = x - tp.pointer.x;
    const dy = y - tp.pointer.y;
    tp.pointer.moved += Math.hypot(dx, dy);
    tp.pointer.x = x;
    tp.pointer.y = y;
    return false;
  }
  if (type === 'pointerup' || type === 'mouseup' || type === 'pointercancel') {
    const dt = t - (tp.pointer.t || t);
    const moved = tp.pointer.moved || 0;
    const dx = x - (tp.pointer.x || x);
    const flick = moved >= FLICK_PX || Math.hypot(dx, y - (tp.pointer.y || y)) >= FLICK_PX;
    tp.pointer.down = false;
    if (flick && (latched(state) || tp.pointer.button === 1)) {
      tp.throwTicks = THROW_HOLD_TICKS;
      noteVerb(tp, 'throw');
      return true;
    }
    if (moved <= TAP_MAX_PX && dt <= TAP_MAX_MS && (button === 1 || tp.pointer.button === 1 || button === 0)) {
      // Middle-click, or a short tap that the caller already classified as a Massline tap.
      if (button === 1 || tp.pointer.button === 1) {
        tp.latchTicks = LATCH_HOLD_TICKS;
        noteVerb(tp, 'latch');
        return true;
      }
    }
    return false;
  }
  return false;
}

/** Test/driver helper: apply a named first-ten-minute verb through the same ingest path. */
export function driveTrackpadGesture(touch, verb, payload = {}, state = null) {
  const tp = touch.trackpad || (touch.trackpad = emptyTrackpadState());
  if (verb === 'latch') {
    ingestTrackpadPointer(touch, {
      type: 'pointerdown', clientX: 100, clientY: 100, button: 1, timeStamp: 0,
    }, state);
    ingestTrackpadPointer(touch, {
      type: 'pointerup', clientX: 100, clientY: 100, button: 1, timeStamp: 80,
    }, state);
    return tp.lastVerb;
  }
  if (verb === 'reel') {
    const deltaY = payload.deltaY == null ? 40 : payload.deltaY;
    ingestTrackpadWheel(touch, { deltaMode: 0, deltaY, deltaX: 0 }, state || {
      player: { tether: { active: true } },
    });
    return tp.lastVerb;
  }
  if (verb === 'throw') {
    ingestTrackpadWheel(touch, { deltaMode: 0, deltaY: 120, deltaX: 80 }, state || {
      player: { tether: { active: true } },
    });
    return tp.lastVerb;
  }
  if (verb === 'boost') {
    ingestTrackpadWheel(touch, { deltaMode: 0, deltaY: 10, ctrlKey: true }, state);
    return tp.lastVerb;
  }
  return null;
}

/** First ten minutes of play, in sim seconds — not a five-item checklist. */
export const FIRST_TEN_MINUTES_S = 600;
export const FIRST_TEN_STEP_S = 1;

/** Drive latch/reel/throw/stroke/boost across a 10-minute sim session. */
export function runTrackpadFirstTenMinutes(touch, inputHost, state) {
  const live = state || (inputHost && inputHost.state) || {
    tick: 0,
    simTime: 0,
    player: { tether: { active: true } },
    input: { autoFire: true },
  };
  if (!live.player) live.player = { tether: { active: true } };
  if (!live.player.tether) live.player.tether = { active: true };
  live.player.tether.active = true;
  if (!live.input) live.input = { autoFire: true };
  live.input.autoFire = true;
  const steps = Math.round(FIRST_TEN_MINUTES_S / FIRST_TEN_STEP_S);
  const verbHold = Math.max(1, Math.floor(steps / TRACKPAD_FIRST_TEN_VERBS.length));
  const report = { seed: 16402, verbs: [], keys: {}, durationS: 0, steps: 0 };
  for (let i = 0; i < steps; i++) {
    live.simTime = i * FIRST_TEN_STEP_S;
    live.tick = Math.round(live.simTime * 60);
    const verb = TRACKPAD_FIRST_TEN_VERBS[Math.min(
      TRACKPAD_FIRST_TEN_VERBS.length - 1,
      Math.floor(i / verbHold),
    )];
    driveTrackpadGesture(touch, verb, {}, live);
    if (typeof touch.tick === 'function') touch.tick(FIRST_TEN_STEP_S, live, inputHost);
    const applied = applyTrackpadToInputHost(touch, inputHost, live);
    if (report.verbs[report.verbs.length - 1] !== verb) report.verbs.push(verb);
    report.keys[verb] = applied.injected.slice();
    report.steps += 1;
  }
  report.durationS = report.steps * FIRST_TEN_STEP_S;
  report.complete = report.durationS >= FIRST_TEN_MINUTES_S
    && TRACKPAD_FIRST_TEN_VERBS.every((v) => (touch.trackpad.verbs || []).includes(v));
  report.observed = (touch.trackpad.verbs || []).slice();
  return report;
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

function createTouchDevice(ctx) {
  const state = ctx?.state;
  return {
    active: false, lastActiveTick: -1, lastActiveSeq: -1, lastActiveMs: 0,
    _activityPending: false, axes: { leftX: 0, leftY: 0, rightX: 0, rightY: 0 },
    actions: Object.fromEntries(['fire', 'mine', 'boost', 'localmap', 'missionLog', 'starmap', 'dock', 'pause']
      .map(action => [action, { held: false, pressed: false, released: false, value: 0 }])),
    _overlay: null, _btnHeld: {}, _btnPulse: {}, _enabledByAuto: false,
    trackpad: emptyTrackpadState(), _trackpadInjected: [],
    isConnected() { return this.active; },
    _clearTouchState() {
      Object.assign(this.axes, { leftX: 0, leftY: 0, rightX: 0, rightY: 0 });
      this._btnHeld = {}; this._btnPulse = {}; this._activityPending = false;
      for (const action in this.actions) this.actions[action] = { held: false, pressed: false, released: false, value: 0 };
    },
    ingestTrackpadWheel(ev, live) { return ingestTrackpadWheel(this, ev, live || state); },
    ingestTrackpadPointer(ev, live) { return ingestTrackpadPointer(this, ev, live || state); },
    tick(_dt, tickState = null, host = null) {
      const live = tickState || state;
      applyTrackpadToInputHost(this, host, live);
      if (this._activityPending) {
        if (host && typeof host._bumpActivityStamp === 'function') {
          const stamp = host._bumpActivityStamp(live);
          this.lastActiveTick = stamp.tick; this.lastActiveSeq = stamp.seq;
        } else {
          this.lastActiveTick = Number.isFinite(live?.tick) ? live.tick | 0 : 0;
          this.lastActiveSeq = (this.lastActiveSeq | 0) + 1;
        }
        this._activityPending = false;
      }
      if (!this.active) return;
      for (const act of ['fire', 'mine', 'boost']) {
        const held = !!this._btnHeld[act], pulse = !!this._btnPulse[act];
        const prev = !!this.actions[act]?.held;
        this.actions[act] = { held, pressed: pulse || (held && !prev), released: !held && prev, value: held ? 1 : 0 };
        this._btnPulse[act] = false;
      }
    },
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
  touch = enhanceMobileTouch(createTouchDevice(ctx), ctx, seams);
  const tick = touch.tick.bind(touch), destroy = touch.destroy?.bind(touch) || (() => touch.setEnabled(false));
  touch.tick = (dt, state, inputHost) => { host = inputHost || host; return tick(dt, state, inputHost); };
  touch.destroy = () => {
    unbindWorld();
    return destroy();
  };
  return touch;
}
