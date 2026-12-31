// The phone samples gestures locally. On the worker the same complete snapshot
// arrives as a touchFrame descriptor, with only held actions on the wire.
import { TOUCH_ACTIONS } from './catalog.js';

function resetLine(host, state) {
  const grammar = host?._masslineGrammar;
  if (!grammar) return;
  const actions = host.state?.input?.actions || state?.input?.actions;
  // The grammar reuses its command. Keep the last committed tick intact.
  if (grammar.snapshot && actions && actions.massline === grammar.command) {
    actions.massline = grammar.snapshot();
  }
  grammar.reset?.(true);
}

function clearAxes(axes) {
  axes.leftX = axes.leftY = axes.rightX = axes.rightY = 0;
  axes.heading = null;
}

// Resolve the deck before either host samples it. A pinch can suppress a
// contact while its finger is still displaced. Its drag must stop with it.
export function resolveDeckActions({ actions, flight }, toggles) {
  Object.assign(actions, toggles);
  actions.brake = !!flight.brake;
  actions.boost = !!flight.boost;
  let aim = false;
  for (const id in actions) {
    const definition = TOUCH_ACTIONS[id];
    if (definition?.role && !actions[definition.role]) actions[id] = false;
    if (actions[id] && definition?.aim) aim = true;
  }
  return aim;
}

export function createTouchReducer(touch, state = null) {
  touch.active ??= false;
  touch.axes ??= {};
  clearAxes(touch.axes);
  touch.actions ??= Object.create(null);
  touch.lastActiveTick = touch.lastActiveSeq = -1;
  touch._activityPending = false;
  touch.isConnected = () => touch.active;

  let host = null, detach = null;
  function attach(next) {
    if (!next || host === next) return;
    detach?.();
    host = next;
    const originalHeld = next._held, originalExcept = next._heldExcept;
    if (typeof originalHeld !== 'function') return;
    const heldByTouch = id => touch.active && TOUCH_ACTIONS[id]?.viaHeld === true && !!touch.actions[id]?.held;
    const held = function(live, id) { return originalHeld.call(this, live, id) || heldByTouch(id); };
    const except = function(live, id, code) { return originalExcept.call(this, live, id, code) || heldByTouch(id); };
    next._held = held;
    if (typeof originalExcept === 'function') next._heldExcept = except;
    detach = () => {
      if (next._held === held) next._held = originalHeld;
      if (next._heldExcept === except) next._heldExcept = originalExcept;
      detach = null;
    };
  }

  function updateAction(id, held, clearing = false) {
    const slot = touch.actions[id] ??= {};
    const wasHeld = !!slot.held;
    slot.held = held;
    slot.pressed = held && !wasHeld;
    slot.released = !clearing && !held && wasHeld;
    slot.value = held ? 1 : 0;
    if (wasHeld && !held) {
      const latch = TOUCH_ACTIONS[id]?.latch;
      if (latch && host?._holdToggleLatches) host._holdToggleLatches[latch] = false;
    }
  }

  let pendingCancellations = null;
  function clear(neutralFrame = null) {
    if (neutralFrame) neutralFrame.cancelledRoles = pendingCancellations ??= new Set();
    else pendingCancellations = null;
    if (touch.actions.tether?.held || touch.actions.massline?.held
      || (host?._masslineGrammar?.command && state?.input?.actions?.massline === host._masslineGrammar.command)) {
      resetLine(host, state);
    }
    clearAxes(touch.axes);
    for (const id in touch.actions) {
      // The worker can still owe a press after the deck sampled its release.
      // Cancel every action this deck has sent, including completed taps.
      const definition = TOUCH_ACTIONS[id];
      if (definition) pendingCancellations?.add(definition.role || id);
      updateAction(id, false, true);
    }
    touch._btnHeld = {};
    touch._btnPulse = {};
    touch._activityPending = false;
    touch.mobile.frame = neutralFrame;
  }

  function disable() {
    clear();
    touch.active = false;
    detach?.();
    host = null;
  }

  function applyFrame(frame, inputHost) {
    if (!frame || typeof frame !== 'object') return;
    if (frame.active === false) { disable(); return; }
    touch.active = true;
    attach(inputHost);
    if (frame.axes) {
      touch.axes.leftX = Number(frame.axes.leftX) || 0;
      touch.axes.leftY = Number(frame.axes.leftY) || 0;
      touch.axes.rightX = Number(frame.axes.rightX) || 0;
      touch.axes.rightY = Number(frame.axes.rightY) || 0;
      touch.axes.heading = Number.isFinite(frame.axes.heading) ? frame.axes.heading : null;
    }
    const actions = frame.actions || {};
    for (const id in actions) updateAction(id, !!actions[id]);
    for (const id in touch.actions) {
      if (!Object.hasOwn(actions, id)) updateAction(id, false);
    }
    // A full reset can also name an old Rope tap. Only interrupt the
    // grammar when the deck actually lost a live Rope contact.
    if (touch.actions.tether?.released && frame.cancelledRoles) {
      for (const role of frame.cancelledRoles) {
        if (role === 'tether') resetLine(host, state);
      }
    }
    if (frame.activityPending) touch._activityPending = true;
    touch.mobile.frame = frame;
  }

  function tick(live, inputHost) {
    if (touch.active) attach(inputHost);
    // Pause clears the deck on tap and again when the view hides. Finish
    // the outgoing frame after both, so a queued press is cancelled once.
    if (pendingCancellations) {
      const frame = touch.mobile.frame;
      frame.cancelledRoles ??= new Set();
      for (const role of pendingCancellations) {
        if (!frame.actions[role]) frame.cancelledRoles.add(role);
      }
      pendingCancellations = null;
    }
    // Only the input host owns the stamp. The DOM surface forwards the
    // pending bit to that host when it serializes the frame.
    if (!touch._activityPending || !inputHost?._bumpActivityStamp) return;
    const stamp = inputHost._bumpActivityStamp(live);
    touch.lastActiveTick = stamp.tick;
    touch.lastActiveSeq = stamp.seq;
    touch._activityPending = false;
  }

  return { applyFrame, tick, clear, disable, get host() { return host; } };
}

export function createLaneTouchReducer() {
  const touch = { name: 'touch', mobile: { model: null, frame: null }, _overlay: null };
  const reducer = createTouchReducer(touch);
  // A descriptor can span several fixed steps. Its press/release belongs
  // only to the first, even when the deck deduplicates the following frames.
  let newFrame = false, clearEdges = false;
  touch.applyLaneFrame = (frame, host) => {
    reducer.applyFrame(frame, host);
    newFrame = true;
  };
  touch.tick = (_dt, live, host) => {
    if (clearEdges && !newFrame) {
      for (const id in touch.actions) {
        touch.actions[id].pressed = touch.actions[id].released = false;
      }
    }
    clearEdges = newFrame;
    newFrame = false;
    reducer.tick(live, host);
  };
  touch._clearTouchState = () => reducer.clear();
  touch.setEnabled = on => { if (on !== true) reducer.disable(); };
  touch.autoDetect = () => {};
  // Detection, settings and overlay configuration live on the main realm.
  touch.destroy = reducer.disable;
  return touch;
}
