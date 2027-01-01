// src/core/inputCapture.js — the DOM/input capture seam, extracted leafward from
// src/systems/input.js so the presenting realm can capture and describe flight input without
// evaluating the input system (or anything under src/(systems|sim|ai|combat)/).
//
// One DOM event, one descriptor, one reducer — the descriptors built here are the wire contract
// shared by the real DOM adapter (input.js on a main-realm sim) and the sim-lane path
// (simLaneMain.js captures on the title thread, ships descriptors to the worker, and the input
// reducer replays them verbatim). `uiCommand`/`offCanvas`/`neutralize` are computed on the realm
// that owns the DOM; the sim realm never re-reads them.
//
// This module is a LEAF: it imports only data leaves (binding tables and capture predicates). It must never import the input system, a sim barrel, render, or ui — the
// boot-diet gate in scripts/build-bundle.mjs counts what the title thread evaluates.
//
// The lane override latch (setLaneViewport/setLaneModalActive) is module state BY DESIGN and it
// is per-realm: the worker lane host seeds it inside the sim realm, where the input reducer
// reads it through the same module instance; the title thread's own copy stays null, so capture
// there keeps reading the live DOM.

import { binding, DEFAULT_BINDINGS } from '../data/inputBindingLabels.js';
import { isPointerControlTarget, isUiCommandTarget, shouldNeutralizeFlightInput } from '../data/inputCapturePredicates.js';
import { topScreenId } from '../data/inputContexts.js';
import { isTextEntryTarget } from '../input/textEntry.js';
import { frameInsetNdcRect } from './frameInsets.js';
import { pollGamepads } from './gamepadFrame.js';
export { PAD_SLOT_LIMIT, gamepadActuator, gamepadSnapshot, snapshotGamepads } from './gamepadFrame.js';

// A page keeps this owner on the context adopted from the cold title. Only the
// current host's input phase advances it. The worker and UI jobs borrow current.
export function pageGamepads(ctx) {
  return ctx.gamepadCapture ??= createGamepadCapture(ctx);
}

export function createGamepadCapture(ctx) {
  let current = { pads: [], sampledAtMs: null };
  let blurred = false;
  let rearm = false;
  const carried = [];
  // Events only wake the page sampler. A connection can arrive before its
  // slot becomes readable; never stop sampling while the OS advertises a pad.
  let hardware = null, empty = false;
  function watchConnections(win = globalThis.window) {
    if (!win?.navigator || !win.addEventListener || !win.removeEventListener
        || !('ongamepadconnected' in win) || !('ongamepaddisconnected' in win)) return;
    // The UI mounts before the title releases its frame. Preserve a connection
    // announced in that gap even if the browser hasn't published the slot yet.
    let source = hardware;
    if (!source || source.win !== win || source.nav !== win.navigator) {
      source = hardware = { win, nav: win.navigator, connected: new Set(), owners: 0, change };
      empty = false;
      win.addEventListener('gamepadconnected', change);
      win.addEventListener('gamepaddisconnected', change);
    }
    function change({ type, gamepad }) {
      if (hardware === source) empty = false;
      if (type === 'gamepadconnected') source.connected.add(gamepad?.index);
      else source.connected.delete(gamepad?.index);
    }
    source.owners++;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      if (--source.owners) return;
      win.removeEventListener('gamepadconnected', source.change);
      win.removeEventListener('gamepaddisconnected', source.change);
      if (hardware === source) hardware = null;
    };
  }
  function heldControls(pad) {
    const config = ctx?.state?.settings?.controls?.gamepad;
    const dz = config?.deadzone ?? 0.12;
    let bits = 0;
    for (let j = 0; j < pad.buttons.length; j++) {
      if (pad.buttons[j].pressed) bits |= 1 << j;
    }
    if (Math.hypot(pad.axes[0], pad.axes[1]) > dz) bits |= 1 << 17;
    if (Math.hypot(pad.axes[2], pad.axes[3]) > (config?.deadzoneRight ?? dz)) bits |= 1 << 18;
    return bits;
  }
  function handoff({ keepSticks = false } = {}) {
    empty = false;
    // Keep the connection, but require neutral on every control the old owner
    // was using. Preserve other controls' first fresh edges on the next frame.
    // Menus opening and closing keep the sticks: a held stick goes on steering.
    const pads = current.pads.map((pad, i) => {
      if (!pad) return null;
      const mask = carried[i] || (carried[i] = { id: pad.id, bits: 0 });
      mask.bits |= heldControls(pad) & (keepSticks ? ~(1 << 17 | 1 << 18) : -1);
      return { ...pad, axes: [], buttons: [] };
    });
    current = { pads, sampledAtMs: current.sampledAtMs };
  }
  return {
    get current() { return current; },
    get blurred() { return blurred; },
    handoff, watchConnections,
    blur() { blurred = true; handoff(); },
    focus() { if (blurred) rearm = true; blurred = false; empty = false; },
    poll(nav = globalThis.navigator) {
      if (blurred) return current;
      // Browser getGamepads lives on Navigator.prototype. A synthetic pad
      // can override the instance at any time without posting device events.
      const native = hardware && nav === hardware.nav && !Object.hasOwn(nav, 'getGamepads');
      if (native && empty) return current;
      const next = pollGamepads(nav);
      // A blocked API did not confirm an empty list. Keep trying as before.
      empty = native && next.sampledAtMs != null && !hardware.connected.size;
      // The new snapshot is still private here. Never patch a published sample.
      for (let i = 0; i < Math.max(next.pads.length, carried.length); i++) {
        const pad = next.pads[i];
        if (!pad) { carried[i] = null; continue; }
        empty = false;
        let mask = carried[i];
        if (rearm) mask = carried[i] = { id: pad.id, bits: -1 };
        if (!mask || mask.id !== pad.id) { carried[i] = null; continue; }
        mask.bits &= heldControls(pad);
        if (!mask.bits) { carried[i] = null; continue; }
        for (let j = 0; j < pad.buttons.length; j++) {
          if (mask.bits & (1 << j)) pad.buttons[j] = { pressed: false, value: 0 };
        }
        if (mask.bits & (1 << 17)) pad.axes[0] = pad.axes[1] = 0;
        if (mask.bits & (1 << 18)) pad.axes[2] = pad.axes[3] = 0;
      }
      rearm = false;
      return current = next;
    },
  };
}

const livePadDialog = (dialog) => (dialog?.isConnected && dialog.open !== false ? dialog : null);

/**
 * The dialog holding the pad outside the screen stack, topmost first, or null: a dossier, the find
 * pane, the mine's plan or its extraction report, then the comms wheel, hail deck or story choice.
 */
export function openPadDialog(ctx) {
  return livePadDialog(ctx?.entityLinks?.padDialog) || livePadDialog(ctx?.globalFind?.padDialog)
    || livePadDialog(ctx?.padDialog) || livePadDialog(ctx?.comms?.padDialog);
}

/** Flight runs on under the bag, the radio log and such a dialog. Its pad does not. */
export function uiOwnsFlightPad(state, ctx) {
  return state?.ui?.cargoPanelOpen === true || state?.ui?.commsBacklogOpen === true || !!openPadDialog(ctx);
}

/** Any button, or a stick pushed well off centre, on a raw pad: the pilot is moving on. */
export function padIsMoving(pad) {
  return !!pad && (pad.axes.some((axis) => Math.abs(axis) > 0.5)
    || pad.buttons.some((button) => button?.pressed || button?.value > 0.5));
}

// Passive devices such as Help follow the same selected controller as the UI.
const padObservers = new Set();
export function observeGamepad(listener) {
  padObservers.add(listener);
  return () => padObservers.delete(listener);
}
export function publishGamepad(pad) {
  for (const listener of padObservers) listener(pad);
}

const KEY_CODE_FALLBACKS = {
  w: 'KeyW',
  a: 'KeyA',
  s: 'KeyS',
  d: 'KeyD',
  q: 'KeyQ',
  e: 'KeyE',
  f: 'KeyF',
  c: 'KeyC',
  x: 'KeyX',
  g: 'KeyG',
  r: 'KeyR',
  v: 'KeyV',
  t: 'KeyT',
  '1': 'Digit1',
  '2': 'Digit2',
  '3': 'Digit3',
  '4': 'Digit4',
  '5': 'Digit5',
  '6': 'Digit6',
  '7': 'Digit7',
  '8': 'Digit8',
  '9': 'Digit9',
  '0': 'Digit0',
  ' ': 'Space',
  space: 'Space',
  arrowup: 'ArrowUp',
  arrowdown: 'ArrowDown',
  arrowleft: 'ArrowLeft',
  arrowright: 'ArrowRight',
  shift: 'ShiftLeft',
};

export function eventCode(e) {
  if (e && e.code) return e.code;
  // A key-only event mid-composition names a candidate, not a flight key; with no
  // physical code to trust, the key fallback must not guess one.
  if (e && e.isComposing === true) return '';
  const key = e && typeof e.key === 'string' ? e.key.toLowerCase() : '';
  return KEY_CODE_FALLBACKS[key] || '';
}

/**
 * Flight action owning a bound KeyboardEvent.code, or null. Player rebinds win, then the
 * active scheme, then classic defaults — the same resolution order the input reducer uses.
 */
export function actionForCode(state, code) {
  for (const action of Object.keys(DEFAULT_BINDINGS)) {
    if (binding(state, action).includes(code)) return action;
  }
  return null;
}

// --- sim-lane overrides ------------------------------------------------------
// When the whole sim runs in a worker (simLane=worker), DOM facts the reducer
// needs — viewport size and the modal-body latch — cannot be read there. The
// main lane ships them in as lane overrides; `null` keeps the DOM read for the
// main lane. The fold arrives over the command channel before any tick applies
// it, so both lanes reduce identical inputs.
let _laneViewport = null;      // {width, height} — replaces innerWidth/innerHeight
let _laneModalActive = null;   // boolean — replaces the document.body class read

export function setLaneViewport(width, height) {
  _laneViewport = Number.isFinite(width) && Number.isFinite(height)
    ? { width, height }
    : null;
}

export function setLaneModalActive(active) {
  _laneModalActive = active === null || active === undefined ? null : active === true;
}

export function modalInputActive() {
  if (_laneModalActive !== null) return _laneModalActive;
  const body = typeof document !== 'undefined' ? document.body : null;
  if (!body || !body.classList || typeof body.classList.contains !== 'function') return false;
  // Pausing modals AND live overlays both own the keyboard: a screen over a running sim must not
  // double as flight input (FRONTEND_DIRECTION §3.5 un-blinds the player, it does not hand the
  // stick back while a map is open).
  return body.classList.contains('ui-modal-open') || body.classList.contains('ui-live-screen');
}

export function rawViewportSize(fallback = 1) {
  return _laneViewport || {
    width: typeof innerWidth === 'number' ? innerWidth : fallback,
    height: typeof innerHeight === 'number' ? innerHeight : fallback,
  };
}

export function viewportSize() {
  if (_laneViewport) return _laneViewport;
  const { width, height } = rawViewportSize();
  return { width: Math.max(1, width), height: Math.max(1, height) };
}

// --- line identity reads ------------------------------------------------------
// The tether press picture is captured on the presenting realm at press time: which line the
// player SEES is the line the press means. These reads are pure state projections — the render
// commitment (state.render.combatLine) wins when the line presentation is managed, otherwise
// the player's own tether/remoteMassline record answers.

export function activePlayerLine(state) {
  const player = state?.player;
  return player?.tether?.active ? player.tether : (player?.remoteMassline?.active ? player.remoteMassline : null);
}

export function captureLineIdentity(state) {
  const line = activePlayerLine(state);
  if (line?.targetId == null) return null;
  const attachment = state.combat?.attachments?.byId?.[line.attachmentId];
  const sourceId = attachment?.ownerId ?? line.sourceId ?? state.playerId;
  return {
    targetId: line.targetId, attachmentId: line.attachmentId, sourceId,
    sourceGeneration: attachment?.ownerGeneration ?? state.entities?.get?.(sourceId)?.occupantGeneration,
    targetGeneration: attachment?.targetGeneration ?? state.entities?.get?.(line.targetId)?.occupantGeneration,
  };
}

export function displayedPlayerLine(state) {
  const committed = state?.render?.combatLine;
  return committed?.managed === true ? committed.tether : activePlayerLine(state);
}

export function captureDisplayedLineIdentity(state) {
  const line = displayedPlayerLine(state);
  if (state?.render?.combatLine?.managed !== true) return captureLineIdentity(state);
  if (!line) return null;
  const { attachmentId, sourceId, sourceGeneration, targetId, targetGeneration, worldEpoch, remote } = line;
  return { attachmentId, sourceId, sourceGeneration, targetId, targetGeneration, worldEpoch, remote };
}

/**
 * The selected entity when it is a world site the pilot can act on, else null. Input-owned
 * selection (state.player.targetId) is the one read; presentation never writes it here.
 */
export function selectedWorldSiteTarget(state) {
  const id = state && state.player && state.player.targetId;
  const entity = id != null && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(id)
    : null;
  return entity && entity.alive !== false && entity.data && entity.data.worldSiteTargetable === true
    ? entity
    : null;
}

// --- normalized DOM-event descriptors -----------------------------------------

export function eventCaptureWallMs(event) {
  const origin = globalThis.performance?.timeOrigin;
  return event.isTrusted === true && Number.isFinite(origin) && Number.isFinite(event.timeStamp)
    ? origin + event.timeStamp : null;
}

export function flightKeyDownDescriptor(state, e, aimSample) {
  const d = {
    type: 'keydown',
    code: eventCode(e),
    pressed: true,
    repeat: e.repeat === true,
    shiftKey: e.shiftKey === true,
    timeStamp: e.timeStamp,
    capturedAt: eventCaptureWallMs(e),
    blocked: modalInputActive() || isTextEntryTarget(e.target) || isUiCommandTarget(e.target)
      || state?.render?.contextRecovery?.simPaused === true,
  };
  // The HUD measures the covered edges on this lane. Send its open rectangle only on
  // a hostile pick, so the worker can rank the displayed hulls without reading the DOM.
  if (!d.blocked && !d.repeat && d.code === 'Tab') {
    if (!d.shiftKey) d.selectFrame = frameInsetNdcRect();
    const aim = typeof aimSample === 'function' ? aimSample() : aimSample;
    if (activeWorldPoint(aim)) stampCursorWorld(d, aim);
  }
  const action = !d.blocked && !d.repeat ? actionForCode(state, d.code) : null;
  // A later pointer projection can arrive before this press gets its fixed tick.
  // Carry only the cast point. Release-to-fire grips still aim until release.
  if (action === 'fire' || ((action === 'pull' || action === 'pin' || action === 'bomb')
    && state?.settings?.gameplay?.powerFire !== 'aim')) {
    stampCursorWorld(d, aimSample);
  }
  if (action === 'tether') {
    d.tetherAttachment = captureDisplayedLineIdentity(state);
    if (d.capturedAt !== null) d.pressWallMs = d.capturedAt;
    if (!d.tetherAttachment) {
      const preview = aimSample === undefined ? state?.masslineAcquisition : null;
      const input = state?.input;
      const aim = (typeof aimSample === 'function' ? aimSample() : aimSample)
        || (input && 'tetherPointer' in input ? input.tetherPointer || { active: false } : null)
        || (input?.aimWorld && {
          ...input.aimWorld,
          active: (input.aimIntentActive ?? input.pointerScreen?.active === true)
            && !(input.autoFire && input.autoAim?.targetId != null),
        });
      // The edge carries the displayed ray and its picked life; the worker consumes this
      // capture instead of re-picking against a later view.
      if (activeWorldPoint(aim)) stampCursorWorld(d, aim);
      // Use the pictured life while the pointer is still in the same place. A move followed by
      // F before the next draw carries the press point for the sim's next pick instead.
      const mark = state?.render?.getSubmittedLineMark?.();
      if (mark && sameLineAim(mark.aim, aim)) {
        // Send the drawn object itself: the HUD flashes the press for that one only.
        d.tetherPreview = mark;
        // A submitted mesh pick may carry only pixels. Send the press world point
        // beside it, so a miss can rank reachable bodies even after the mouse moves.
        if (activeWorldPoint(aim) && !activeWorldPoint(mark.aim)) {
          d.tetherPressPoint = { x: aim.x, z: aim.z };
        }
        return d;
      }
      d.tetherPreview = {
        ...preview,
        selected: preview?.selected && sameLineAim(preview.aim, aim) ? { ...preview.selected } : null,
        aim: Number.isFinite(aim?.x) && Number.isFinite(aim?.z) ? { ...aim } : { active: false },
      };
    }
  }
  return d;
}

function activeWorldPoint(point) {
  return point?.active === true && Number.isFinite(point.x) && Number.isFinite(point.z);
}

function sameLineAim(previous, current) {
  const active = current?.active === true;
  if (active && 'pickId' in current) {
    // The drawn mark has pointermove's subpixels, the press mousemove's whole pixels.
    return previous?.active === true && previous.pickId === current.pickId
      && previous.pickGeneration === current.pickGeneration
      && Math.floor(previous.screenX) === Math.floor(current.screenX)
      && Math.floor(previous.screenY) === Math.floor(current.screenY);
  }
  return (previous?.active === true) === active
    && (!active || (previous.x === current.x && previous.z === current.z));
}

export function flightKeyUpDescriptor(event) {
  return { type: 'keyup', code: eventCode(event), pressed: false,
    timeStamp: event.timeStamp, capturedAt: eventCaptureWallMs(event) };
}

// --- carried dock-confirm fence (fh2-hands-dock) -----------------------------------
// The berth key (Enter, the secondary dock trigger) is also the station's Confirm.
// A press held through docking must not activate the first focused station button:
// its auto-repeat keydowns and its release belong to the outgoing flight press.
// The fence swallows repeats and the carried release per code; the first fresh
// (non-repeat) keydown clears the fence and passes, so a press that was released
// before the station showed still confirms normally.
export const CARRIED_CONFIRM_CODES = Object.freeze(['Enter', 'NumpadEnter', 'Space']);

function fenceCodeOf(ev) {
  if (ev && typeof ev.code === 'string' && ev.code) return ev.code;
  if (ev && ev.key === 'Enter') return 'Enter';
  if (ev && (ev.key === ' ' || ev.key === 'Spacebar')) return 'Space';
  return '';
}

export function createCarriedConfirmFence(codes = CARRIED_CONFIRM_CODES) {
  const held = new Set(Array.isArray(codes) ? codes : []);
  return {
    get armed() { return held.size > 0; },
    swallowKeydown(ev) {
      const code = fenceCodeOf(ev);
      if (!held.has(code)) return false;
      if (ev && ev.repeat === true) return true;
      held.delete(code); // a non-repeat press is a new edge (the carried release was lost)
      return false;
    },
    swallowKeyup(ev) {
      const code = fenceCodeOf(ev);
      if (!held.has(code)) return false;
      held.delete(code);
      return true;
    },
  };
}

// One listener lifetime per presenting window. The normal UI registration reads
// ScreenManager's actual top, so changing screens never requires rebinding DOM
// events. Temporary owners can sit above it until their disposer is called.
const captures = new WeakMap();

// Use the same ordered input transport as keys and pointer edges. A UI from
// the previous world may dispose after its successor binds to the window.
export function sendChaseStick(state, sample, target = globalThis.window) {
  const flight = captures.get(target)?.flight;
  if (flight?.state === state && sample?.type === 'chaseStick') flight.emit(sample);
}

function consume(event) {
  event.preventDefault?.();
  event.stopPropagation?.();
}

function inputCapture(win, doc = win?.document ?? globalThis.document) {
  const target = win || doc;
  if (captures.has(target)) return captures.get(target);
  const cleanup = [];
  function listen(target, type, handler, options) {
    if (!target?.addEventListener) return;
    target.addEventListener(type, handler, options);
    cleanup.push(() => target.removeEventListener?.(type, handler, options));
  }

  const stack = [];
  // Only registration changes the screen owner. Pointer and focus events
  // go straight to it even with several flight shortcuts installed.
  let owner;
  const top = () => owner;
  const fences = new Set();
  let carried = createCarriedConfirmFence([]);
  let focus = null;
  function syncFocus() {
    const owner = top();
    const next = owner?.getScreenId ? owner.getScreenId() : owner || topScreenId(capture.flight?.state);
    if (next !== focus) {
      focus = next;
      carried = createCarriedConfirmFence();
    }
    return next;
  }
  function swallow(event, method) {
    syncFocus();
    let blocked = carried[method](event);
    for (const fence of fences) if (fence[method](event)) blocked = true;
    if (blocked) consume(event);
    return blocked;
  }
  const lifecycleObservers = new Set();
  function notifyLifecycle(method) {
    for (const observer of lifecycleObservers) {
      observer[method]();
    }
  }
  const capture = {
    flight: null,
    observeLifecycle(listener) {
      lifecycleObservers.add(listener);
      return () => {
        if (!lifecycleObservers.delete(listener)) return;
        capture.release();
      };
    },
    register(handler) {
      if (!handler.shortcut && !handler.getScreenId) capture.flight?.cancel('input-context-changed');
      stack.push(handler);
      if (!handler.shortcut) owner = handler;
      syncFocus();
      return () => {
        const index = stack.lastIndexOf(handler);
        if (index < 0) return;
        stack.splice(index, 1);
        if (owner === handler) owner = stack.findLast(entry => !entry.shortcut);
        syncFocus();
        capture.release();
      };
    },
    fence(codes) {
      const fence = createCarriedConfirmFence(codes);
      fences.add(fence);
      return () => { if (fences.delete(fence)) capture.release(); };
    },
    release() {
      if (stack.length || capture.flight || fences.size || lifecycleObservers.size) return;
      for (const off of cleanup) off();
      captures.delete(target);
    },
    syncFocus,
  };
  captures.set(target, capture);

  // Capture guards precede focused controls. Let element-local handlers and
  // document shortcuts consume the press before the window flight fallback.
  const keyOwners = new WeakMap();
  // Leave native typing, held navigation and proportional zoom alone.
  const repeatable = /^(Arrow(Up|Down|Left|Right)|PageUp|PageDown|Home|End|Tab|Backspace|[+=_-])$/;
  function runShortcuts(e, method) {
    // Releases must reach held controls even if focus changed since the press.
    if (method !== 'onKeyUp' && top() && !top().getScreenId) return false;
    if (method === 'onKeyCapture' && isTextEntryTarget(e.target)) return false;
    for (let i = stack.length - 1; i >= 0; i--) {
      const handler = stack[i];
      if (!handler.shortcut) continue;
      if (method !== 'onKeyUp' && focus && handler.shortcut === 'flight') continue;
      if (handler[method]?.(e) === true) {
        consume(e);
        return true;
      }
      if (e.cancelBubble) return true;
    }
    return false;
  }
  function beginKey(e) {
    notifyLifecycle('onInputResume');
    if (swallow(e, 'swallowKeydown')) return false;
    keyOwners.set(e, focus);
    if (top()?.onKeyCapture?.(e) === true) consume(e);
    return !e.cancelBubble && !runShortcuts(e, 'onKeyCapture');
  }
  function routeKey(e) {
    if (keyOwners.get(e) !== syncFocus() || e.cancelBubble || runShortcuts(e, 'onKeyDown')) return;
    const owner = top();
    if (!owner) return;
    const typing = isTextEntryTarget(e.target);
    if (!owner.getScreenId && typing) return;
    if (e.repeat && !typing && !repeatable.test(e.key)) {
      if (focus || CARRIED_CONFIRM_CODES.includes(fenceCodeOf(e))) consume(e);
      return;
    }
    if (owner.onKeyDown?.(e) === true) consume(e);
  }
  listen(doc, 'keydown', beginKey, true);
  listen(doc, 'keydown', routeKey);
  listen(win, 'keydown', e => {
    // Events dispatched directly on the window have no document phase.
    if (!keyOwners.has(e)) {
      if (!beginKey(e)) return;
      routeKey(e);
    }
    // A close can pop the last screen during this very keydown.
    if (keyOwners.get(e) || syncFocus() || e.cancelBubble) return;
    if (e.defaultPrevented && e.key !== 'Tab' && e.key !== 'Backspace') return;
    capture.flight?.keyDown(e);
  });
  listen(target, 'keyup', e => {
    // Release flight state even when the screen or a carried confirm
    // consumes the event before it reaches the focused element.
    capture.flight?.keyUp(e);
    if (!swallow(e, 'swallowKeyup') && !runShortcuts(e, 'onKeyUp') && !isTextEntryTarget(e.target)) {
      if (top()?.onKeyUp?.(e) === true) consume(e);
    }
  }, true);

  function loseFocus(reason) {
    carried = createCarriedConfirmFence();
    mouseDownAt.fill(null);
    top()?.onBlur?.();
    capture.flight?.cancel(reason);
  }
  listen(win, 'blur', () => {
    loseFocus('window-blur');
    notifyLifecycle('onWindowBlur');
  });
  listen(win, 'focus', () => {
    top()?.onFocus?.();
    notifyLifecycle('onWindowFocus');
  });
  listen(win, 'resize', () => {
    capture.flight?.onResize?.();
    top()?.onResize?.();
  });
  listen(doc, 'visibilitychange', () => {
    if (doc.visibilityState === 'hidden') loseFocus('visibility-hidden');
    else if (doc.hasFocus?.() !== false) top()?.onFocus?.();
    notifyLifecycle('onVisibilityChange');
  });
  listen(doc, 'pointerlockchange', () => {
    if (!doc.pointerLockElement) capture.flight?.cancel('pointerlock-released');
  });
  listen(win, 'pointercancel', e => {
    if (isTouchPointer(e)) return;
    capture.flight?.cancel('pointercancel');
    top()?.onPointerCancel?.(e);
  });
  listen(doc, 'focusin', e => top()?.onFocusIn?.(e));
  for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click',
    'dblclick', 'auxclick', 'contextmenu', 'touchstart', 'touchend', 'wheel']) {
    listen(doc, type, e => top()?.onPointerCapture?.(e, type), { capture: true, passive: false });
  }
  listen(doc, 'mousemove', e => top()?.onMouseMove?.(e), true);
  listen(win, 'wheel', e => {
    if (top()?.onWheel?.(e) === true) consume(e);
  }, { passive: false });
  const move = e => {
    const owner = top();
    if (!isTouchPointer(e) && (!owner || owner.getScreenId)) capture.flight?.move(e);
  };
  listen(win, 'mousemove', move, true);
  listen(win, 'pointermove', move, true);
  listen(win, 'mouseup', e => {
    if (!isTouchPointer(e)) capture.flight?.mouseUp(e);
  }, true);
  for (const type of ['pointerdown', 'touchstart']) {
    listen(win, type, () => notifyLifecycle('onInputResume'), { capture: true, passive: true });
  }
  return capture;
}

/** Observe focus, visibility and active-input edges from the central router. */
export function observeInputLifecycle(listener, win, doc) {
  if (!win?.addEventListener && !doc?.addEventListener) return () => {};
  return inputCapture(win, doc).observeLifecycle(listener);
}

/**
 * Push one screen until disposed. The top handler receives onKeyDown, onKeyUp
 * and onWheel (return true to consume), plus capture/focus notifications.
 * Only the permanent UI router supplies getScreenId, returning null in flight.
 * Shortcuts run newest first, until one returns true. Flight shortcuts yield
 * to screens. Capture shortcuts also yield to native text input.
 */
export function registerScreenHandler(handler, target = globalThis.window, doc = target?.document ?? globalThis.document) {
  const win = target?.addEventListener ? target : null;
  if (!win && !doc?.addEventListener) return () => {};
  return inputCapture(win, doc).register(handler);
}

export function installCarriedConfirmFence(target, codes) {
  if (!target?.addEventListener) return () => {};
  return inputCapture(target).fence(codes);
}

// A right-button press that comes up without travelling is a tap. The worker clock pulls the next
// tick forward on a tap so leaving telekinesis aim is as quick as firing, not a 0.5 s wait.
export const MOUSE_TAP_MAX_TRAVEL_PX = 6;
const mouseDownAt = [null, null, null, null, null];

// The world point under the cursor AT the event, when the lane can raycast. A mouse edge carries it so
// the sim reads the edge where the pointer was, not where a later cursorProjection says it went.
function stampCursorWorld(d, aimSample) {
  const aim = typeof aimSample === 'function' ? aimSample() : aimSample;
  if (!aim || !Number.isFinite(aim.x) || !Number.isFinite(aim.z)) return;
  const world = { x: aim.x, z: aim.z };
  if (Number.isFinite(aim.y)) world.y = aim.y;
  if (aim.active === true) world.active = true;
  if ('pickId' in aim) world.pickId = aim.pickId ?? null;
  if ('pickGeneration' in aim) world.pickGeneration = aim.pickGeneration ?? null;
  if (Number.isFinite(aim.pickDistance)) world.pickDistance = aim.pickDistance;
  d.cursorWorld = world;
}

export function flightMouseUpDescriptor(event, aimSample, pointer) {
  const down = mouseDownAt[event.button];
  mouseDownAt[event.button] = null;
  const d = { type: 'mouseup', button: event.button, timeStamp: event.timeStamp };
  if (pointer) {
    d.clientX = pointer.clientX;
    d.clientY = pointer.clientY;
    d.overFlightCanvas = pointer.overFlightCanvas;
    d.modalBlocked = pointer.modalBlocked;
    d.neutralize = pointer.neutralize;
  }
  stampCursorWorld(d, aimSample);
  if (down && Number.isFinite(event.clientX) && Number.isFinite(event.clientY)
      && Math.hypot(event.clientX - down.x, event.clientY - down.y) <= MOUSE_TAP_MAX_TRAVEL_PX) d.tap = true;
  return d;
}

export function flightMouseDownDescriptor(event, canvas, pointer, state = null, aimSample) {
  if (event.button >= 0 && event.button < mouseDownAt.length
      && Number.isFinite(event.clientX) && Number.isFinite(event.clientY)) {
    mouseDownAt[event.button] = { x: event.clientX, y: event.clientY };
  }
  // A passive HUD plate inside the flight canvas is transparent to world aim and fire; an
  // interactive control is flagged `uiCommand` and still owns its click, and a modal or
  // off-canvas press is neutralized. Only a press outside the displayed canvas is off-canvas.
  const offCanvas = pointer?.overFlightCanvas !== true && !!canvas && event.target !== canvas;
  const d = {
    ...pointer,
    type: 'mousedown',
    offCanvas,
    button: event.button,
    timeStamp: event.timeStamp,
    capturedAt: eventCaptureWallMs(event),
  };
  if (!d.cursorWorld) stampCursorWorld(d, aimSample);
  return d;
}

// A touch contact already has an owner in the mobile controls. Do not also turn
// its compatibility mouse stream into aim, fire or a release on another seat.
export function isTouchPointer(event) {
  return event.pointerType === 'touch' || event.sourceCapabilities?.firesTouchEvents === true;
}

export function flightPointerDescriptor(e, canvas, state, captureWorld) {
  const modal = modalInputActive();
  const neutralize = shouldNeutralizeFlightInput(state, modal);
  const overFlightCanvas = flightPointerOnCanvas(e, canvas, neutralize);
  if (!neutralize && canvas && e.target !== canvas && (e.type === 'pointermove' || e.type === 'mousemove')) {
    // The hover card listens on the canvas itself. Send only its over/leave
    // notification, never a second motion sample or a press through a HUD button.
    if (overFlightCanvas) {
      const type = typeof window !== 'undefined' && 'PointerEvent' in window ? 'pointerover' : 'mouseover';
      canvas.dispatchEvent?.(Object.assign(new Event(type), { clientX: e.clientX, clientY: e.clientY }));
    } else {
      canvas.dispatchEvent?.(new Event('mouseleave'));
    }
  }
  const modalBlocked = modal || !!(state?.ui?.screenStack?.length)
    || state?.input?.blocked === true || state?.render?.contextRecovery?.simPaused === true;
  const d = {
    type: e.type,
    clientX: e.clientX,
    clientY: e.clientY,
    movementX: e.movementX,
    movementY: e.movementY,
    overFlightCanvas,
    uiCommand: isPointerControlTarget(e.target),
    neutralize,
    modalBlocked,
  };
  // Capture the presented ray and picked life on the input edge. Every later consumer reads
  // this payload instead of re-projecting or re-picking against a newer view.
  // Motion is coalesced by the frame host. A mesh walk on every raw mouse sample stalls flight.
  if ((e.type === 'mousedown' || e.type === 'mouseup') && overFlightCanvas && typeof captureWorld === 'function') {
    const world = captureWorld(e.clientX, e.clientY, true);
    if (world) d.cursorWorld = world;
  }
  return d;
}

export function flightPointerOnCanvas(event, canvas, neutralize = modalInputActive()) {
  if (neutralize || !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return false;
  // A HUD plate can own the click without taking the world under the pointer away from F.
  const bounds = canvas?.getBoundingClientRect?.();
  return !bounds || (event.clientX >= bounds.left && event.clientX < (bounds.right ?? bounds.left + bounds.width)
    && event.clientY >= bounds.top && event.clientY < (bounds.bottom ?? bounds.top + bounds.height));
}

export function bindFlightPointerSurface({ bus, canvas, windowTarget, onMouseDown, onCanvasChanged, onPointerLeave, onMouseCancel, suppressContextMenu }) {
  let disposed = false;
  // Capture begins on pointerdown. The compatibility mouseup is still the only
  // ordinary release, so implicit lostpointercapture after pointerup cannot cancel it.
  let captured = null;
  const capturePointer = (e) => {
    if (isTouchPointer(e) || e.pointerId == null || !canvas?.setPointerCapture) return;
    try {
      canvas.setPointerCapture(e.pointerId);
      captured = e.pointerId;
    } catch { /* A native drag may refuse capture. Check buttons on return. */ }
  };
  const pointerDown = e => { if (e.target === canvas) capturePointer(e); };
  const pointerUp = (e) => {
    if (captured === e.pointerId) captured = null;
  };
  const lost = (e) => {
    if (captured == null || (e?.pointerId != null && captured !== e.pointerId)) return;
    captured = null;
    onMouseCancel?.();
  };
  const leave = (e) => {
    if (isTouchPointer(e)) return;
    if (!e.relatedTarget || !flightPointerOnCanvas(e, canvas)) onPointerLeave?.(e);
    if (e.buttons && captured != null && !canvas?.hasPointerCapture?.(captured)) lost(e);
  };
  const leaveWindow = (e) => {
    // Leaving via the HUD can send only pointerout on its last button.
    // A destination inside the page is just a transition between elements.
    if (!canvas || e.relatedTarget || isTouchPointer(e)) return;
    onPointerLeave?.(e);
    canvas.dispatchEvent?.(new Event('mouseleave'));
  };
  // A thumb press over flight is a game action. Keep browser history
  // available on the rest of the page.
  const thumbClick = (event) => {
    if (event.button === 3 || event.button === 4) event.preventDefault?.();
  };
  const mouseDown = (event) => {
    if (isTouchPointer(event)) return;
    thumbClick(event);
    onMouseDown(event, canvas);
    if (event.button === 1 && typeof event.preventDefault === 'function') event.preventDefault();
  };
  // A passive HUD plate (radar dock, visor plate) sits over the canvas but is not an
  // interactive control: its press belongs to the world aim underneath. Interactive controls
  // keep their own click, and modal/off-canvas presses are left to the UI.
  const overPlate = e => canvas && e.target !== canvas && !isTouchPointer(e)
    && !isPointerControlTarget(e.target) && flightPointerOnCanvas(e, canvas);
  const hudPointerDown = e => {
    if (e.isTrusted && e.pointerType === 'mouse' && e.button === 0 && overPlate(e)) capturePointer(e);
  };
  const hudMouseDown = e => { if (overPlate(e)) mouseDown(e); };
  const contextMenu = (event) => event.preventDefault();
  const attach = () => {
    const surface = canvas || windowTarget;
    surface.addEventListener?.('mousedown', mouseDown);
    surface.addEventListener?.('auxclick', thumbClick);
    surface.addEventListener?.('pointerdown', pointerDown);
    surface.addEventListener?.('pointerleave', leave);
    windowTarget?.addEventListener?.('mousedown', hudMouseDown, true);
    windowTarget?.addEventListener?.('pointerdown', hudPointerDown, true);
    windowTarget?.addEventListener?.('pointerout', leaveWindow, true);
    windowTarget?.addEventListener?.('pointerleave', leaveWindow);
    surface.addEventListener?.('lostpointercapture', lost);
    windowTarget?.addEventListener?.('pointerup', pointerUp, true);
    if (suppressContextMenu) surface.addEventListener?.('contextmenu', contextMenu);
  };
  const detach = () => {
    const surface = canvas || windowTarget;
    surface.removeEventListener?.('mousedown', mouseDown);
    surface.removeEventListener?.('auxclick', thumbClick);
    surface.removeEventListener?.('pointerdown', pointerDown);
    surface.removeEventListener?.('pointerleave', leave);
    windowTarget?.removeEventListener?.('mousedown', hudMouseDown, true);
    windowTarget?.removeEventListener?.('pointerdown', hudPointerDown, true);
    windowTarget?.removeEventListener?.('pointerout', leaveWindow, true);
    windowTarget?.removeEventListener?.('pointerleave', leaveWindow);
    surface.removeEventListener?.('lostpointercapture', lost);
    windowTarget?.removeEventListener?.('pointerup', pointerUp, true);
    if (!disposed) lost();
    if (suppressContextMenu) surface.removeEventListener?.('contextmenu', contextMenu);
  };
  // Keep the binding on the node so Orrery's non-bubbling redispatch also reaches flight input.
  attach();
  const off = bus?.on?.('render:canvas-replaced', ({ previousCanvas, canvas: replacement }) => {
    if (disposed || previousCanvas !== canvas || !replacement || replacement === canvas) return;
    detach();
    canvas = replacement;
    onCanvasChanged?.(canvas);
    attach();
  });
  return () => {
    disposed = true;
    if (typeof off === 'function') off();
    detach();
  };
}

// Both realms consume the same descriptors. Only the worker transport needs
// cursor reseating before the projection is sampled and coalesced repeat traffic.
export function bindFlightInput({ state, bus, emit, sampleAim, cursorAim, captureWorld, beforeMouseEdge,
  finishMouseUp, onResize, onCancelMouse, acceptRepeat, workerLane = false, windowTarget = globalThis.window }) {
  if (!windowTarget?.addEventListener) return null;
  captures.get(windowTarget)?.flight?.dispose();
  const capture = inputCapture(windowTarget);
  let canvas = globalThis.document?.getElementById?.('gl-canvas') || null;
  const pointer = e => flightPointerDescriptor(e, canvas, state, captureWorld);
  function mousePosition(e) {
    const position = pointer(e);
    // A modal must still deliver releases without moving the flight cursor.
    if (!position.neutralize) beforeMouseEdge?.(position, e);
    return position;
  }
  // An in-bounds miss is already a complete answer. Outside the canvas a
  // right drag still needs its ground endpoint, but never a Rope pick.
  const fallbackAim = p => p.neutralize || (p.overFlightCanvas && captureWorld) ? null : cursorAim;
  function cancelMouse() {
    mouseDownAt.fill(null);
    onCancelMouse?.();
    emit({ type: 'tetherPointerLeave', cancelMouse: true });
  }
  const physicalMouse = e => e?.isTrusted && e.pointerType === 'mouse' && e.pointerId != null && !isTouchPointer(e);
  function leave(e) {
    if (mouseDownAt[0] && physicalMouse(e) && !e.relatedTarget) mouseDownAt[0].outsideId = e.pointerId;
    emit({ type: 'tetherPointerLeave' });
  }
  // Without capture the OS may deliver the release to another window. Only
  // the returning mouse can confirm all buttons are up. Leaving alone cannot.
  function checkReturn(e) {
    const down = mouseDownAt[0];
    if (down?.outsideId == null || down.outsideId !== e.pointerId || !physicalMouse(e)) return;
    if (e.buttons === 0) cancelMouse();
    else if (e.type === 'pointerover' && (e.buttons & 1)) down.outsideId = null;
  }
  windowTarget.addEventListener('pointerover', checkReturn, true);
  const detach = bindFlightPointerSurface({
    bus, canvas, windowTarget, suppressContextMenu: true,
    onCanvasChanged(replacement) { mouseDownAt.fill(null); canvas = replacement; leave(); },
    onMouseDown(e) {
      if (capture.syncFocus()) return;
      const position = mousePosition(e);
      emit(flightMouseDownDescriptor(e, canvas, position, state, fallbackAim(position)));
    },
    onPointerLeave: leave,
    onMouseCancel: cancelMouse,
  });
  const off = bus?.on?.('ui:screenTop', capture.syncFocus);
  const flight = {
    state, onResize, emit,
    keyDown(e) {
      if (e.repeat && acceptRepeat && !acceptRepeat()) return;
      emit(flightKeyDownDescriptor(state, e, sampleAim));
    },
    keyUp(e) { emit(flightKeyUpDescriptor(e)); },
    move(e) {
      checkReturn(e);
      // The worker takes the compatibility mousemove for unlocked mouse
      // hover. Captured drags and pen motion can be pointer-only.
      if (workerLane && e.type === 'pointermove' && e.pointerType === 'mouse' && !e.buttons) return;
      emit(pointer(e));
    },
    mouseUp(e) {
      // A release may land outside the canvas. Only a press that began in flight owns it.
      if ((e.button === 3 || e.button === 4) && mouseDownAt[e.button]) e.preventDefault?.();
      const position = mousePosition(e);
      const up = flightMouseUpDescriptor(e, position.cursorWorld || fallbackAim(position), position);
      up.capturedAt = eventCaptureWallMs(e);
      finishMouseUp?.(up);
      emit(up);
    },
    cancel(reason) {
      mouseDownAt.fill(null);
      // The worker's presentation runner already releases on suspension.
      // Native shell focus takes precedence over stale hidden notifications.
      if (workerLane && reason === 'visibility-hidden') return;
      emit({ type: 'blur', reason });
    },
    dispose() {
      if (capture.flight !== flight) return;
      capture.flight = null;
      windowTarget.removeEventListener('pointerover', checkReturn, true);
      off?.();
      detach();
      mouseDownAt.fill(null);
      capture.release();
    },
  };
  capture.flight = flight;
  capture.syncFocus();
  return flight.dispose;
}
