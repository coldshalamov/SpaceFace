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
import { isUiCommandTarget, shouldNeutralizeFlightInput } from '../data/inputCapturePredicates.js';
import { isTextEntryTarget } from '../input/textEntry.js';
import { frameInsetNdcRect } from './frameInsets.js';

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

/**
 * The raw lane viewport override ({width, height} or null). The input system's stick geometry
 * reads this directly rather than viewportSize(): the pointer floor at 1px would turn a
 * minimized window into a real stick radius and keep commanding thrust.
 */
export function laneViewportOverride() {
  return _laneViewport;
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

export function viewportSize() {
  if (_laneViewport) return { width: _laneViewport.width, height: _laneViewport.height };
  return {
    width: typeof innerWidth === 'number' ? Math.max(1, innerWidth) : 1,
    height: typeof innerHeight === 'number' ? Math.max(1, innerHeight) : 1,
  };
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
  if (!d.blocked && !d.repeat && d.code === 'Tab' && !d.shiftKey) d.selectFrame = frameInsetNdcRect();
  const action = !d.blocked && !d.repeat ? actionForCode(state, d.code) : null;
  // A later pointer projection can arrive before this press gets its fixed tick.
  // Carry only the cast point. Release-to-fire grips still aim until release.
  if ((action === 'pull' || action === 'pin' || action === 'bomb')
    && state?.settings?.gameplay?.powerFire !== 'aim') {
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
      // Use the pictured life while the pointer is still in the same place. A move followed by
      // F before the next draw carries the press point for the sim's next pick instead.
      const mark = state?.render?.getSubmittedLineMark?.();
      if (mark && sameLineAim(mark.aim, aim)) {
        // A submitted mesh pick may carry only pixels. Keep the press world
        // point too, so a miss can rank reachable bodies even after the mouse moves.
        d.tetherPreview = activeWorldPoint(aim) && !activeWorldPoint(mark.aim)
          ? { ...mark, aim: { ...mark.aim, x: aim.x, z: aim.z } } : mark;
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
    return previous?.active === true && previous.pickId === current.pickId
      && previous.pickGeneration === current.pickGeneration
      && previous.screenX === current.screenX && previous.screenY === current.screenY;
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

/** Capture-phase guard on `target`; returns a dispose function. */
export function installCarriedConfirmFence(target, codes) {
  if (!target || typeof target.addEventListener !== 'function') return () => {};
  const fence = createCarriedConfirmFence(codes);
  const swallow = (check) => (ev) => {
    if (!check(ev)) return;
    if (typeof ev.preventDefault === 'function') ev.preventDefault();
    if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
  };
  const onKeyDown = swallow((ev) => fence.swallowKeydown(ev));
  const onKeyUp = swallow((ev) => fence.swallowKeyup(ev));
  target.addEventListener('keydown', onKeyDown, true);
  target.addEventListener('keyup', onKeyUp, true);
  return () => {
    if (typeof target.removeEventListener !== 'function') return;
    target.removeEventListener('keydown', onKeyDown, true);
    target.removeEventListener('keyup', onKeyUp, true);
  };
}

// A right-button press that comes up without travelling is a tap. The worker clock pulls the next
// tick forward on a tap so leaving telekinesis aim is as quick as firing, not a 0.5 s wait.
export const MOUSE_TAP_MAX_TRAVEL_PX = 6;
const mouseDownAt = [null, null, null, null, null];

// The world point under the cursor AT the event, when the lane can raycast. A mouse edge carries it so
// the sim reads the edge where the pointer was, not where a later cursorProjection says it went.
function stampCursorWorld(d, aimSample) {
  const aim = typeof aimSample === 'function' ? aimSample() : null;
  if (aim && Number.isFinite(aim.x) && Number.isFinite(aim.z)) d.cursorWorld = { x: aim.x, z: aim.z };
}

export function flightMouseUpDescriptor(event, aimSample) {
  const down = mouseDownAt[event.button];
  mouseDownAt[event.button] = null;
  const d = { type: 'mouseup', button: event.button, timeStamp: event.timeStamp };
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
  const d = {
    ...pointer,
    type: 'mousedown',
    offCanvas: !!(canvas && event.target !== canvas),
    button: event.button,
    timeStamp: event.timeStamp,
    capturedAt: eventCaptureWallMs(event),
  };
  stampCursorWorld(d, aimSample);
  return d;
}

// A touch contact already has an owner in the mobile controls. Do not also turn
// its compatibility mouse stream into aim, fire or a release on another seat.
export function isTouchPointer(event) {
  return event.pointerType === 'touch' || event.sourceCapabilities?.firesTouchEvents === true;
}

export function flightPointerDescriptor(e, canvas, state) {
  const neutralize = shouldNeutralizeFlightInput(state, modalInputActive());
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
  return {
    type: e.type,
    clientX: e.clientX,
    clientY: e.clientY,
    movementX: e.movementX,
    movementY: e.movementY,
    overFlightCanvas,
    uiCommand: isUiCommandTarget(e.target),
    neutralize,
  };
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
  const pointerDown = (e) => {
    if (isTouchPointer(e) || e.pointerId == null || !canvas || e.target !== canvas) return;
    captured = e.pointerId;
    try { canvas.setPointerCapture?.(captured); } catch { /* native drag: leave below */ }
  };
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
  const mouseDown = (event) => {
    if (isTouchPointer(event)) return;
    onMouseDown(event, canvas);
    if (event.button === 1 && typeof event.preventDefault === 'function') event.preventDefault();
  };
  const contextMenu = (event) => event.preventDefault();
  const attach = () => {
    const surface = canvas || windowTarget;
    surface.addEventListener?.('mousedown', mouseDown);
    surface.addEventListener?.('pointerdown', pointerDown);
    surface.addEventListener?.('pointerleave', leave);
    windowTarget?.addEventListener?.('pointerout', leaveWindow, true);
    windowTarget?.addEventListener?.('pointerleave', leaveWindow);
    surface.addEventListener?.('lostpointercapture', lost);
    windowTarget?.addEventListener?.('pointerup', pointerUp, true);
    if (suppressContextMenu) surface.addEventListener?.('contextmenu', contextMenu);
  };
  const detach = () => {
    const surface = canvas || windowTarget;
    surface.removeEventListener?.('mousedown', mouseDown);
    surface.removeEventListener?.('pointerdown', pointerDown);
    surface.removeEventListener?.('pointerleave', leave);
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
