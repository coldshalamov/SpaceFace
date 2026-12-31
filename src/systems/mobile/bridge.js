import { MobileGestures, canFly, shouldEnable, screenDirection, shipOnScreen, steerToward } from './model.js';
import { mountMobileView } from './view.js';
import { TOUCH_ACTIONS } from './catalog.js';
import { createTouchReducer, resolveDeckActions } from './laneTouchReducer.js';
import { resolveSteeringView } from '../racingSteer.js';
import { racingTouchDrive } from '../racingGeometry.js';
import { isChaseFlight } from '../../core/flight/chaseFlight.js';
import { isThrowArmPayload } from '../masslineThrow.js';
import { HAPTIC_VERB_PULSES, hullTrickPulse, normalizeHapticLevel } from '../gamepad.js';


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
  const reducer = createTouchReducer(touch, state);
  let view = null, unsubDock = null, unsubGuide = null;
  let lastMode, lastPlayer, lastGeneration, lastRun, lastTick = -1, allowedLastTick = false;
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
    onVibrationEvent('massline:sling', () => vibrateForPlayerEvent(HAPTIC_VERB_PULSES['massline:sling']));
    onVibrationEvent('hull:trick', (p) => { const row = hullTrickPulse(p); if (row) vibrateForPlayerEvent(HAPTIC_VERB_PULSES[row]); });
    onVibrationEvent('blade:struck', (p) => vibrateForPlayerEvent(HAPTIC_VERB_PULSES[p?.stopped ? 'blade:stopped' : 'blade:struck']));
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
  touch.mobile = { model, vibratePulse, frame: NEUTRAL() };

  function neutralize(role) {
    // Individual cancellations travel once with the model's next sample.
    if (role) return;
    reducer.clear(NEUTRAL());
  }
  function activate({ id }) {
    const power = TOUCH_ACTIONS[id];
    if (!power || !touch.active || !canFly(state, doc)) return;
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
    else if (reducer.host?.ingestLaneDomEvent) reducer.host.ingestLaneDomEvent(command);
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
      model.reset(); reducer.disable();
      allowedLastTick = false; lastTick = -1;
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
    if (!this.active) { reducer.tick(live, inputHost); return; }
    const mix = Number.isFinite(live.camera?.viewMix) ? live.camera.viewMix
      : (resolveSteeringView(live) === 'racing' ? 1 : 0);
    const p = live.entities?.get?.(live.playerId);
    const generation = p?.occupantGeneration;
    const run = live.run?.retireToken;
    const changed = lastTick >= 0 && (live.mode !== lastMode || live.playerId !== lastPlayer
      || generation !== lastGeneration || run !== lastRun);
    const allowed = canFly(live, doc);
    const tick = Number.isFinite(live.tick) ? live.tick : lastTick;
    // A new flight session requires fresh contacts, never inherited holds.
    if ((!allowed && allowedLastTick) || changed || tick < lastTick) {
      this._clearTouchState();
    }
    lastMode = live.mode; lastPlayer = live.playerId; lastGeneration = generation; lastRun = run;
    lastTick = tick; allowedLastTick = allowed;
    const frame = allowed ? model.sample(dt) : NEUTRAL();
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
    const chase = isChaseFlight(live);
    const direction = !chase && mix < 1 && frame.flight.magnitude > 0
      ? screenDirection(frame.flight.x, frame.flight.y, ctx.helpers, p, width, height) : null;
    const drive = steerToward(direction, p?.rot || 0, frame.flight.magnitude);
    if (chase) {
      const { x, y, magnitude } = frame.flight;
      drive.turn = magnitude ? x * magnitude : 0;
      drive.thrust = magnitude ? -y * magnitude : 0;
      if (frame.actions.reverse) frame.flight.brake = true;
      if (frame.flight.brake) frame.flight.boost = false;
    } else if (mix > 0) {
      const racing = racingTouchDrive(frame.flight);
      drive.turn += (racing.turn - drive.turn) * mix;
      drive.thrust += (racing.thrust - drive.thrust) * mix;
      drive.brake = racing.brake && mix >= 0.5;
    }
    // The Back key runs the engines astern while it is held, the keyboard's S on the deck: the
    // ship backs away along its tail, a thumb on the stick still swings the nose, and the
    // input merge brakes a forward glide before it backs up, as it does for S. A resting stick
    // thumb's hold-still brake gives way to the deliberate press.
    if (!chase && frame.actions.reverse) {
      drive.thrust = -1; drive.brake = false;
      frame.flight.brake = false;
    }
    if (!chase && mix >= 0.5) {
      frame.flight.brake = drive.brake;
      frame.flight.boost = frame.flight.boost && !drive.brake && drive.thrust > 0.1;
    }
    const needsAim = resolveDeckActions(frame, allowed ? model.toggle : null);
    // Gun drag is deliberate independent aim; otherwise weapons/tether follow stick or heading.
    let aim = frame.aim ? screenDirection(frame.aim.x, frame.aim.y, ctx.helpers, p, width, height) : direction;
    if (!aim && needsAim) {
      aim = { x:Math.cos(p?.rot || 0), z:Math.sin(p?.rot || 0) };
    }
    frame.axes = { leftX: drive.turn, leftY: -drive.thrust, rightX: aim?.x || 0, rightY: aim ? -aim.z : 0,
      // On the deck the thumb points where to fly. The Back key and the racing stick do not.
      heading: direction && mix < 0.5 && !frame.actions.reverse ? Math.atan2(direction.z, direction.x) : null };
    // What only the view needs to draw: the hull's place and nose on screen, while a thumb is flying or aiming.
    const ship = (frame.flight.active || frame.aim) ? shipOnScreen(ctx.helpers, p) : null;
    frame.shipScreen = ship; frame.heading = ship ? ship.headingDeg : null;
    frame.activityPending = model.activity;
    model.activity = false;
    reducer.applyFrame(frame, inputHost);
    // Rendering is event/tick driven, with numerics throttled by view. No second animation loop.
    view?.render(frame);
    reducer.tick(live, inputHost);
  };
  touch.destroy = function() { this.setEnabled(false); while (vibrationUnsubs.length) vibrationUnsubs.pop()(); };
  return touch;
}
