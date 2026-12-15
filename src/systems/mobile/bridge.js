import { MobileGestures, canFly, shouldEnable, screenDirection, shipOnScreen, steerToward } from './model.js';
import { mountMobileView } from './view.js';
import { ALL_POWERS } from './catalog.js';
import { resolveSteeringView } from '../racingSteer.js';
import { racingTouchDrive } from '../racingGeometry.js';
import { isThrowArmPayload } from '../masslineThrow.js';
import { HAPTIC_VERB_PULSES, normalizeHapticLevel } from '../gamepad.js';


export const MOBILE_VIBRATE_MIN_GAP_S = 0.08;

function clamp01(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0;
}

/**
 * Android's Vibration API has no amplitude channel, so the haptics level and pulse strength
 * scale duration. Strong-low beats are one thud; weak/high beats read as a short double tap.
 */
export function mobileVibrationPattern(spec, haptics = 'full') {
  const level = normalizeHapticLevel(haptics);
  if (!spec || level === 'off') return null;
  const motor = level === 'low' ? 0.5 : 1;
  const strong = clamp01(spec.strong) * motor;
  const weak = clamp01(spec.weak) * motor;
  const peak = Math.max(strong, weak);
  if (peak < 0.06) return null;
  const base = Math.max(18, Math.round((Number(spec.ms) || 70) * (0.45 + 0.55 * peak)));
  if (weak > strong * 1.25) {
    const first = Math.max(12, Math.round(base * 0.45));
    const second = Math.max(12, Math.round(base * 0.55));
    return [first, 24, second];
  }
  return base;
}

function mobileVibrateSupported(navigatorRef) {
  return !!(navigatorRef && typeof navigatorRef.vibrate === 'function');
}

const NEUTRAL = () => ({ flight: { active:false, magnitude:0, boost:false, brake:false }, actions:{}, aim:null });
const VIRTUAL_ACTIONS = new Set(['tether','reelIn','reelOut','brake', ...ALL_POWERS.filter(p => p.kind !== 'ui').map(p => p.id)]);

/**
 * Adapts mobile intent to the existing input instance. No fake KeyboardEvents, physics writes,
 * global key mutations, duplicate gameplay owners, or replacement of input.update.
 * Trackpad input and activity bookkeeping share the device owned by input.js.
 */
export function enhanceMobileTouch(touch, ctx = {}, {
  mountView = mountMobileView, win = globalThis.window, doc = globalThis.document,
} = {}) {
  const state = ctx.state;
  const model = new MobileGestures();
  const deviceTick = touch.tick.bind(touch), clearDevice = touch._clearTouchState.bind(touch);
  let view = null, host = null, detach = null, frame = NEUTRAL(), unsubDock = null, unsubGuide = null;
  let lastContext = '', lastTick = -1, allowedLastTick = false, previousHolds = {};
  let previousLinePoint = null, linePointer = null;
  let observedTouch = false, stopDiscovery = null;
  const cfg = () => state?.settings?.controls?.touch || {};
  let lastVibrateAtS = -Infinity;
  const vibrationClock = () => Number.isFinite(state?.simTime) ? state.simTime : (Number.isFinite(state?.tick) ? state.tick / 60 : 0);
  const vibratePulse = (spec) => {
    const nav = win?.navigator;
    if (!touch.active || !mobileVibrateSupported(nav) || !canFly(state, doc)) return false;
    const pattern = mobileVibrationPattern(spec, state?.settings?.accessibility?.haptics);
    if (!pattern) return false;
    const now = vibrationClock();
    if (now - lastVibrateAtS < MOBILE_VIBRATE_MIN_GAP_S) return false;
    try {
      if (nav.vibrate(pattern) === false) return false;
      lastVibrateAtS = now;
      return true;
    } catch (_) {
      return false;
    }
  };
  const vibrateForPlayerEvent = (spec) => vibratePulse(spec);
  const vibrationUnsubs = [];
  const onVibrationEvent = (event, fn) => {
    const off = ctx.bus?.on?.(event, fn);
    if (typeof off === 'function') vibrationUnsubs.push(off);
  };
  if (ctx.bus?.on) {
    for (const event of ['tether:latched', 'tether:cut', 'massline:snareCaught', 'cloak:engaged', 'massline:playerLineCut', 'tether:whipSnap']) {
      onVibrationEvent(event, () => vibrateForPlayerEvent(HAPTIC_VERB_PULSES[event]));
    }
    onVibrationEvent('charge:detonated', (p) => {
      if (p && (p.trigger === 'manual' || p.trigger === 'proximity')) vibrateForPlayerEvent(HAPTIC_VERB_PULSES['charge:detonated']);
    });
    onVibrationEvent('ship:dash', (p) => {
      if (state?.playerId != null && p?.shipId === state.playerId) vibrateForPlayerEvent(HAPTIC_VERB_PULSES['ship:dash']);
    });
    onVibrationEvent('projectile:hit', (p) => {
      if (state?.playerId != null && p?.targetId === state.playerId) vibrateForPlayerEvent(HAPTIC_VERB_PULSES['projectile:hit']);
    });
    onVibrationEvent('entity:killed', (p) => {
      if (state?.playerId != null && p?.killerId === state.playerId) vibrateForPlayerEvent(HAPTIC_VERB_PULSES[p?.cause === 'massline_whip' ? 'kill:thrown' : 'entity:killed']);
    });
    onVibrationEvent('combat:baseDestroyed', (p) => {
      if (state?.playerId != null && p?.killerId === state.playerId) vibrateForPlayerEvent(HAPTIC_VERB_PULSES['combat:baseDestroyed']);
    });
  }
  const setConfig = (key, value) => {
    if (!state?.settings) return;
    state.settings.controls ||= {}; state.settings.controls.touch ||= {};
    state.settings.controls.touch[key] = value;
    ctx.bus?.emit?.('settings:changed', { section:'controls' });
  };
  // Test/debug inspectable device state, not part of the serialized simulation.
  touch.mobile = { model, vibratePulse, get frame() { return frame; } };

  function attach(nextHost) {
    if (!nextHost || nextHost === host) return;
    detach?.(); host = nextHost;
    const originalHeld = host._held, originalExcept = host._heldExcept;
    if (typeof originalHeld !== 'function') return;
    const virtual = action => touch.active && VIRTUAL_ACTIONS.has(action) && frame.actions[action] === true;
    const held = function(live, action) { return originalHeld.call(this, live, action) || virtual(action); };
    const except = function(live, action, code) { return originalExcept.call(this, live, action, code) || virtual(action); };
    host._held = held;
    if (typeof originalExcept === 'function') host._heldExcept = except;
    const attached = host;
    detach = () => {
      if (attached._held === held) attached._held = originalHeld;
      if (attached._heldExcept === except) attached._heldExcept = originalExcept;
      detach = null;
    };
  }
  function neutralize(role = null) {
    // A lost contact is NOT a short tether tap. Reset the authoritative grammar silently.
    if (!role || role === 'tether') {
      const grammar = host?._masslineGrammar;
      const actions = host?.state?.input?.actions || state?.input?.actions;
      // The grammar reuses a command object: preserve the last committed input snapshot.
      if (grammar?.snapshot && actions?.massline === grammar.command) actions.massline = grammar.snapshot();
      grammar?.reset?.(true);
    }
    if (!role) {
      frame = NEUTRAL();
      clearDevice();
      if (host?._holdToggleLatches) {
        for (const verb of ['boost','brake','massline','reelIn','reelOut','gyreSnare']) host._holdToggleLatches[verb] = false;
      }
    } else if (role === 'fire' || role === 'mine') {
      frame.actions[role] = false; touch._btnHeld[role] = false;
      if (touch.actions[role]) touch.actions[role].held = false;
    } else if (role === 'reverse') {
      frame.actions.reverse = false; touch.axes.leftY = 0;
    } else if (role === 'stick') {
      touch.axes.leftX = 0; touch.axes.leftY = 0; touch._btnHeld.boost = false;
    }
  }
  function activate(power) {
    if (!touch.active || !canFly(state, doc)) return;
    if (power.kind === 'ui') {
      model.reset(); neutralize();
      ctx.bus?.emit?.('touch:uiAction', { action:power.id });
    } else if (power.kind === 'toggle') {
      model.toggle[power.id] = !model.toggle[power.id]; model.activity = true;
    } else {
      model.pulse(power.id); model.activity = true;
    }
  }
  function onFlick(flick) {
    if (!canFly(state, doc) || !isThrowArmPayload(state)) return false;
    const player = state.entities?.get(state.playerId);
    const direction = screenDirection(flick.x, flick.y, ctx.helpers, player, win.innerWidth, win.innerHeight);
    if (!direction) return false;
    const { targetId, attachmentId } = state.player.tether;
    const command = { type: 'touchThrow', targetId, attachmentId, ...direction };
    if (ctx.sendTouchThrow) ctx.sendTouchThrow(command);
    else if (host?.ingestLaneDomEvent) host.ingestLaneDomEvent(command);
    else return false;
    return true;
  }
  touch.mobile.activate = activate;
  touch._clearTouchState = () => {
    // The mounted view cancels pointer capture and calls neutralize. The device also
    // needs to clear before a view mounts.
    const cancelSerial = model.cancelSerial;
    view?.cancelAll?.();
    if (model.cancelSerial === cancelSerial) {
      model.reset();
      neutralize();
    }
    model.activity = false;
  };
  touch.setEnabled = function(on) {
    stopDiscovery?.(); stopDiscovery = null;
    const enable = on === true && !!doc?.body;
    if (enable && !view) {
      if (doc.documentElement?.dataset) doc.documentElement.dataset.sfMobile = '1';
      view = mountView({ state, model, activate, onFlick, reset:neutralize, config:cfg,
        saveConfig:setConfig, win, doc });
      const mountedView = view;
      mountedView.cssReady?.catch((error) => {
        if (view !== mountedView || !touch.active) return;
        console.error('[mobile] touch stylesheet failed; disabling touch controls:', error);
        touch.setEnabled(false);
      });
      this._overlay = view.root;
      // The station prompt is a real key on the phone, lit only while a berth is in range.
      const dock = ctx.bus?.on?.('dock:range', (payload) => view?.setDockReady?.(!!payload?.inRange));
      unsubDock = typeof dock === 'function' ? dock : null;
      // Pause > Help on a phone opens the touch guide rather than the keyboard reference.
      const guide = ctx.bus?.on?.('touch:guide', () => view?.openGuide?.());
      unsubGuide = typeof guide === 'function' ? guide : null;
    } else if (!enable && view) {
      unsubDock?.(); unsubDock = null; unsubGuide?.(); unsubGuide = null;
      view.destroy(); view = null; this._overlay = null;
      if (doc.documentElement?.dataset) {
        delete doc.documentElement.dataset.sfMobile;
        delete doc.documentElement.dataset.sfMobileFlight;
        delete doc.documentElement.dataset.sfMobileWheel;
      }
    }
    const changed = this.active !== (enable && !!view);
    this.active = enable && !!view;
    if (!this.active) {
      model.reset(); neutralize(); detach?.(); host = null;
      allowedLastTick = false; lastContext = ''; lastTick = -1;
      if (mobileVibrateSupported(win?.navigator)) {
        try { win.navigator.vibrate(0); } catch (_) { /* vibration is best-effort */ }
      }
    }
    if (changed) ctx.bus?.emit?.(this.active ? 'touch:enabled' : 'touch:disabled', {});
  };
  touch.autoDetect = function() {
    const coarse = !!win?.matchMedia?.('(pointer: coarse)')?.matches;
    // Some WebKit hosts expose Touch Events but report zero maxTouchPoints. Keep
    // the coarse-pointer gate: a narrow desktop window is not itself a phone.
    const touchPoints = win?.navigator?.maxTouchPoints
      || (coarse && win && 'ontouchstart' in win ? 1 : 0);
    const enable = shouldEnable(cfg(), win?.innerWidth || 0, win?.innerHeight || 0,
      coarse || observedTouch, touchPoints || (observedTouch ? 1 : 0));
    this._enabledByAuto = cfg().enabled == null && enable;
    this.setEnabled(enable);
    if (!enable && cfg().enabled == null && win?.addEventListener) {
      // Actual touch outranks incomplete capability hints (including hybrid
      // devices). The first menu tap can discover the deck without a settings
      // detour. These listeners are passive and never consume the user's tap.
      const discover = event => {
        if (event.pointerType !== 'touch' && !(event.type === 'touchstart' && event.touches?.length)) return;
        observedTouch = true;
        this.autoDetect();
      };
      const options = { capture: true, passive: true };
      win.addEventListener('pointerdown', discover, options);
      win.addEventListener('touchstart', discover, options);
      stopDiscovery = () => {
        win.removeEventListener('pointerdown', discover, options);
        win.removeEventListener('touchstart', discover, options);
      };
    }
  };
  touch.applyOverlayConfig = function() { view?.applyConfig(); return cfg(); };
  touch.persistEnabled = function(on) {
    setConfig('enabled', on == null ? null : !!on);
    this.autoDetect();
  };
  touch.tick = function(dt, live = state, inputHost = null) {
    if (!this.active) { deviceTick(dt, live, inputHost); return; }
    attach(inputHost);
    const chase = resolveSteeringView(live) === 'racing';
    const context = `${live.mode}:${live.playerId}:${chase}`;
    const allowed = canFly(live, doc);
    const tick = Number.isFinite(live.tick) ? live.tick : lastTick;
    if (!allowed || (lastContext && context !== lastContext) || tick < lastTick) {
      model.reset(); neutralize();
    }
    lastContext = context; lastTick = tick;
    // Entering a different flight session requires fresh contacts, never inherited holds.
    if (!allowed && allowedLastTick) view?.cancelAll();
    allowedLastTick = allowed;
    frame = allowed ? model.sample(dt) : NEUTRAL();
    frame.actions.brake = !!frame.flight.brake;
    if (allowed) for (const [action, held] of Object.entries(model.toggle)) frame.actions[action] = !!held;
    if (frame.cancelledRoles?.has('tether')) neutralize('tether');
    const p = live.entities?.get?.(live.playerId);
    const width = win?.innerWidth || 1280, height = win?.innerHeight || 800;
    const linePoint = allowed ? model.linePoint : null;
    if (linePoint !== previousLinePoint) {
      previousLinePoint = linePoint;
      const world = linePoint && ctx.helpers?.raycastToPlane?.({
        x: linePoint.x / width * 2 - 1, y: 1 - linePoint.y / height * 2,
      });
      linePointer = Number.isFinite(world?.x) && Number.isFinite(world?.z)
        ? { x: world.x, z: world.z, active: true } : null;
    }
    frame.linePointer = linePointer;
    const direction = !chase && frame.flight.magnitude > 0
      ? screenDirection(frame.flight.x, frame.flight.y, ctx.helpers, p, width, height) : null;
    const drive = chase ? racingTouchDrive(frame.flight)
      : steerToward(direction, p?.rot || 0, frame.flight.magnitude);
    // The Back key runs the engines astern while it is held, the keyboard's S on the deck: the
    // ship backs away along its tail, a thumb on the stick still swings the nose, and the
    // input merge brakes a forward glide before it backs up, as it does for S. A resting stick
    // thumb's hold-still brake gives way to the deliberate press.
    if (frame.actions.reverse) {
      drive.thrust = -1; drive.brake = false;
      frame.flight.brake = frame.actions.brake = false;
    }
    if (chase) {
      frame.flight.brake = frame.actions.brake = drive.brake;
      frame.flight.boost = frame.flight.boost && !drive.brake && drive.thrust > 0.1;
    }
    // The main-lane surface ships action snapshots, so boost must cross the same boundary as fire/brake.
    frame.actions.boost = !!frame.flight.boost;
    this.axes.leftX = drive.turn; this.axes.leftY = -drive.thrust;
    this.axes.rightX = 0; this.axes.rightY = 0;
    // Gun drag is deliberate independent aim; otherwise weapons/tether follow stick or heading.
    let aim = frame.aim ? screenDirection(frame.aim.x, frame.aim.y, ctx.helpers, p, width, height) : direction;
    if (!aim && (frame.actions.fire || frame.actions.mine || frame.actions.tether
      || Object.keys(frame.actions).some(a => VIRTUAL_ACTIONS.has(a) && frame.actions[a]))) {
      aim = { x:Math.cos(p?.rot || 0), z:Math.sin(p?.rot || 0) };
    }
    if (aim) { this.axes.rightX = aim.x; this.axes.rightY = -aim.z; }
    // What only the view needs to draw: the hull's place and nose on screen, while a thumb is flying or aiming.
    const ship = (frame.flight.active || frame.aim) ? shipOnScreen(ctx.helpers, p) : null;
    frame.shipScreen = ship; frame.heading = ship ? ship.headingDeg : null;
    // Gesture holds never inherit desktop accessibility latches after the thumb lifts.
    const holds = { boost:frame.flight.boost, brake:frame.actions.brake, massline:frame.actions.tether,
      reelIn:frame.actions.reelIn, reelOut:frame.actions.reelOut,
      gyreSnare:frame.actions.gyreSnare };
    for (const key of Object.keys(holds)) {
      if (previousHolds[key] && !holds[key] && host?._holdToggleLatches) host._holdToggleLatches[key] = false;
    }
    previousHolds = holds;
    this._btnHeld.fire = !!frame.actions.fire;
    this._btnHeld.mine = !!frame.actions.mine;
    this._btnHeld.boost = !!frame.flight.boost;
    if (model.activity) { this._activityPending = true; model.activity = false; }
    deviceTick(dt, live, inputHost);
    // Rendering is event/tick driven, with numerics throttled by view. No second animation loop.
    view?.render(frame);
  };
  touch.destroy = function() { this.setEnabled(false); while (vibrationUnsubs.length) vibrationUnsubs.pop()(); };
  return touch;
}
