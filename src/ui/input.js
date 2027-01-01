// UI key router (ARCHITECTURE §5.6) — a single document keydown listener for UI-OWNED keys.
//
// UI owns: ESC (back/pause), map bindings, T (tech), mission log, K (codex), F1/H (help),
//          P (pause), E (dock in range / undock station hub; Enter secondary dock),
//          F5/F9 (quick save/load), cargo/comms overlays, mouse-wheel (camera zoom passthrough → camera:zoom).
// The flight input system owns movement, aiming, fire, the Line binding and selection (Tab, Shift-Tab,
// Backspace: it turns them into select edges); this router only keeps Tab from moving DOM focus.
//
// Routing rule: if a modal screen is open and it has a key handler, route there first
// (ESC always = back). Otherwise translate UI-owned keys into intent events / screen pushes.
// The UI never mutates sim state; docking sets ui.docked + emits dock:docked + pushes 'station'.

import { isTextEntryTarget } from '../input/textEntry.js';
import { getLoadSession } from '../core/loadSession.js';
import { isConfirmOpen, confirmGamepadAccept, confirmGamepadCancel, confirmGamepadNav } from './confirm.js';
import { getPromptDeck } from './promptDeck.js';
import { createHitchReadout } from './diagnosticsReport.js';
import { feedFocusedHold } from './kit/holdVerb.js';
import {
  BINDINGS,
  emitVoiceDismissFromBinding,
  flightHudFocusShortcut,
  getPromptDevice,
  setPromptDevice,
  setGamepadPromptBindings,
  setGamepadGlyphSet,
  getGamepadCaptureHandler,
  matchesBinding,
  refreshKeyboardPrompts,
} from './bindings.js';
import { isTouchPointer, openPadDialog, pageGamepads, publishGamepad, registerScreenHandler, selectedWorldSiteTarget, sendChaseStick } from '../core/inputCapture.js';
import { isChaseFlight } from '../core/flight/chaseFlight.js';
import { createChaseTrackpad } from './chaseTrackpad.js';
import { wallNowMs } from '../core/wallNow.js';
import { resolveActionLabel } from '../data/inputBindingLabels.js';
import { captureCommsReplayPad, resolveGamepadBindings } from '../systems/gamepad.js';
import { MAP_FOCUS, openGalaxyMap, isMapScreenId } from './mapAuthority.js';
import { targetDisplayName } from './targetPanel.js';
import { interactionProfileForEntity } from '../data/entityInteractionProfiles.js';
import { resolveDockDeny } from './dockDenyBanner.js';
import { dedupError } from '../core/warnDedup.js';
import { createDockIntent } from '../core/dockIntent.js';
import { dockBiohazardCargo, BIOHAZARD_DECLARATION_FEE, BIOHAZARD_DECLARATION_HOLD_MS } from '../core/dockAccess.js';
import { laneInputWrite } from '../core/simLaneCommands.js';
import { sendWheelVerb } from './contextWheel.js';
import { ROVER_REACH, playerDrillLines, ropedAsteroid, roverControl, roverGap, roverRock } from './drillEntry.js';
import { activeAuthoredRace } from '../systems/racingSteer.js';
import { isSwarmControls } from '../data/swarmControls.js';
import { createPointerLeash, stepPointerLeash, movePointerLeash, resetPointerLeash, leashBreakPx } from './pointerLeash.js';
import { selectionSigilDrawn } from '../render/selectionSigil.js';
import { contextUiAllowed, inputContextFor, topScreenId } from '../data/inputContexts.js';
import { shouldFreezeFlightSubmit } from '../core/presentationFreeze.js';
import { nearestSwarmFloorPad, swarmFloorPadQuote, SWARM_FLOOR_ARM_REQUEST } from '../data/swarmFloor.js';
import { berthAutopilotStation, berthOfferStation, berthAnchorFor, isDockableStation, stationByStationId, stationDisplayName } from './berthOffer.js';

export function isUiInteractionFenced(state) {
  return !!(state && state.ui && state.ui.fulfillmentBlackoutActive === true);
}

// Controller focus follows the composed screen, not incidental DOM order. A directional move ranks
// only candidates that are physically in that direction, then prefers the shortest travel with a
// penalty for cross-axis drift.
export function spatialFocusTarget(items, active, dir) {
  if (!active || !items.includes(active) || typeof active.getBoundingClientRect !== 'function') return null;
  const origin = active.getBoundingClientRect();
  const ox = origin.left + origin.width / 2;
  const oy = origin.top + origin.height / 2;
  const horizontal = dir === 'left' || dir === 'right';
  const sign = dir === 'left' || dir === 'up' ? -1 : 1;
  let best = null;
  let bestScore = Infinity;
  for (const candidate of items) {
    if (candidate === active || typeof candidate.getBoundingClientRect !== 'function') continue;
    const rect = candidate.getBoundingClientRect();
    if (!(rect.width > 0 && rect.height > 0)) continue;
    const dx = rect.left + rect.width / 2 - ox;
    const dy = rect.top + rect.height / 2 - oy;
    const primary = (horizontal ? dx : dy) * sign;
    if (primary <= 1) continue;
    const cross = Math.abs(horizontal ? dy : dx);
    const overlap = horizontal
      ? Math.max(0, Math.min(origin.bottom, rect.bottom) - Math.max(origin.top, rect.top))
      : Math.max(0, Math.min(origin.right, rect.right) - Math.max(origin.left, rect.left));
    const overlapBonus = overlap > 0 ? Math.min(42, overlap * 0.7) : 0;
    const score = primary + cross * 2.35 - overlapBonus;
    if (score < bestScore) { best = candidate; bestScore = score; }
  }
  return best;
}

/**
 * The linear list an element walks, if it sits in one: the nearest ancestor marked
 * `data-pad-linear` (a one-column menu such as Pause).
 */
function padLinearHost(el) {
  for (let p = el && (el.parentElement || el.parentNode); p; p = p.parentElement || p.parentNode) {
    if (typeof p.getAttribute === 'function' && p.getAttribute('data-pad-linear') != null) return p;
  }
  return null;
}

/** The pad follows the visual order on a vertical menu. At its ends it can still
 *  reach nearby controls, like the objective link in the flight brief. */
export function padFocusTarget(items, active, dir) {
  if (active && items.includes(active)) {
    const vertical = dir === 'up' || dir === 'down';
    const step = dir === 'down' || dir === 'right' ? 1 : -1;
    const linear = vertical ? padLinearHost(active) : null;
    if (linear && typeof linear.contains === 'function') {
      const run = items.filter((el) => linear.contains(el));
      const at = run.indexOf(active);
      // at either end of the list, fall through to geometry so the d-pad can still leave the
      // list (e.g. Up from Resume to the tracked-contract link above the column)
      if (at >= 0 && run[at + step]) return run[at + step];
    }
  }
  const next = spatialFocusTarget(items, active, dir);
  // the geometric fallback only ever hands focus to something that takes it
  return next && typeof next.focus === 'function' ? next : null;
}

const PAD_WIDGET_TAG = /^(BUTTON|A|INPUT|SELECT|TEXTAREA)$/;

function isPadWidget(el) {
  if (!el || !el.tagName) return false;
  if (PAD_WIDGET_TAG.test(el.tagName)) return true;
  const role = typeof el.getAttribute === 'function' ? el.getAttribute('role') : null;
  return role === 'tab' || role === 'button' || role === 'menuitem' || role === 'option' || role === 'link';
}

function isPadFocusable(el, root) {
  if (!el) return false;
  if (el.disabled || el.hidden || el.inert) return false;
  // A dropdown's own face (the <button> a customizable select draws its closed box with,
  // settingsControls.js) is part of the dropdown: the select is the stop. Counted on its own it sat
  // on top of its select, took the D-pad's Down, refused focus, and the highlight stalled there.
  if (el.tagName !== 'SELECT' && typeof el.closest === 'function' && el.closest('select')) return false;
  if (typeof el.getAttribute === 'function') {
    if (el.getAttribute('aria-hidden') === 'true') return false;
    if (el.getAttribute('aria-disabled') === 'true') return false;
  }
  const tabindex = typeof el.getAttribute === 'function' ? el.getAttribute('tabindex') : null;
  // Kit words and tablists use roving tabindex: inactive siblings are tabindex=-1 so they stay
  // out of Tab order. The D-pad is the arrow-key analog, so those widgets stay pad-focusable.
  if (tabindex != null && Number(tabindex) < 0 && !isPadWidget(el)) return false;
  let p = el;
  while (p && p !== root) {
    if (p.hidden || p.inert) return false;
    if (p.style && p.style.display === 'none') return false;
    if (typeof p.getAttribute === 'function' && p.getAttribute('aria-hidden') === 'true') return false;
    p = p.parentNode;
  }
  // A folded disclosure hides everything inside it except its <summary>: the summary is the
  // visible word that opens the fold, so it stays a pad stop while its folded descendants
  // (invisible until the details opens) do not. Nested folds are judged per ancestor.
  for (let a = el.parentNode; a; a = a.parentNode) {
    if (a.tagName && String(a.tagName).toUpperCase() === 'DETAILS' && !a.open) {
      let inSummary = false;
      for (let n = el; n && n !== a; n = n.parentNode) {
        if (n.tagName && String(n.tagName).toUpperCase() === 'SUMMARY') { inSummary = true; break; }
      }
      if (!inSummary) return false;
    }
    if (a === root) break;
  }
  return true;
}

const PAD_FOCUS_SELECTOR = 'summary, button, [href], input, select, textarea, [role="tab"], [role="button"], [role="menuitem"], [tabindex]:not([tabindex="-1"])';

/** Visible pad-reachable controls inside a screen root, including roving-tabindex widgets. */
export function listGamepadFocusables(root) {
  if (!root || root.inert || typeof root.querySelectorAll !== 'function') return [];
  return Array.from(root.querySelectorAll(PAD_FOCUS_SELECTOR)).filter(el => isPadFocusable(el, root));
}

// Chart panning only asks whether the current focus owns the stick. Walk its ancestors
// instead of collecting and inspecting every control under the chart on every frame.
function padFocusInside(root) {
  const el = document.activeElement;
  if (!el || !root || root.inert || el === root) return false;
  if (!el.matches || !root.contains) return listGamepadFocusables(root).includes(el);
  return root.contains(el) && el.matches(PAD_FOCUS_SELECTOR) && isPadFocusable(el, root);
}

// ---- pad-driven native value controls --------------------------------------------------------
// A native slider or dropdown owns its own Left/Right. The keyboard steps it; the D-pad has to as
// well, otherwise every volume, deadzone, text size, quality and language row is reachable but
// unchangeable on a controller (Left/Right just hopped the highlight to another row). The value is
// written and then `input` + `change` are dispatched in the order a browser dispatches them for an
// arrow key, so the screen's own handlers preview and persist exactly as for a mouse drag.

/** 'range' | 'select' for a native control the pad steps with Left/Right, else null. */
export function padValueControlKind(el) {
  if (!el || el.disabled || !el.tagName) return null;
  const tag = String(el.tagName).toUpperCase();
  if (tag === 'SELECT') return 'select';
  if (tag === 'INPUT' && String(el.type || '').toLowerCase() === 'range') return 'range';
  return null;
}

function decimalPlaces(n) {
  if (!Number.isFinite(n)) return 0;
  const [mantissa, exp] = String(n).split('e-');
  const fraction = mantissa.indexOf('.') < 0 ? 0 : mantissa.length - mantissa.indexOf('.') - 1;
  return fraction + (exp ? Number(exp) : 0);
}

function fireControlEvent(el, type) {
  if (typeof el.dispatchEvent !== 'function') return;
  el.dispatchEvent(typeof Event === 'function' ? new Event(type, { bubbles: true }) : { type, bubbles: true, target: el });
}

function stepRangeControl(el, dir) {
  const min = Number.isFinite(parseFloat(el.min)) ? parseFloat(el.min) : 0;
  const max = Number.isFinite(parseFloat(el.max)) ? parseFloat(el.max) : 100;
  let step = parseFloat(el.step);
  if (!(step > 0)) step = String(el.step).toLowerCase() === 'any' ? (max - min) / 100 : 1;
  if (!(step > 0)) return false;
  const parsed = parseFloat(el.value);
  const from = Number.isFinite(parsed) ? parsed : min;
  // Snap to the step grid anchored at min, then trim float drift (0.7 + 5 x 0.01 must read 0.75).
  const slot = Math.round((from - min) / step) + (dir === 'right' ? 1 : -1);
  const places = Math.max(decimalPlaces(step), decimalPlaces(min));
  const next = Math.min(max, Math.max(min, Number((min + slot * step).toFixed(places))));
  if (next === from) return false;
  el.value = String(next);
  // The browser may snap the write back to its own grid; only a value that really moved is a change.
  const landed = parseFloat(el.value);
  if (!Number.isFinite(landed) || landed === from) return false;
  fireControlEvent(el, 'input');
  fireControlEvent(el, 'change');
  return true;
}

function stepSelectControl(el, dir) {
  const options = Array.from(el.options || []);
  if (options.length < 2) return false;
  const delta = dir === 'right' ? 1 : -1;
  let at = el.selectedIndex;
  if (!Number.isInteger(at) || at < 0) at = delta > 0 ? -1 : options.length;
  let to = at + delta;
  while (to >= 0 && to < options.length && (options[to].disabled || options[to].hidden)) to += delta;
  // Clamp, never wrap: holding the stick on a short list must not spin it past its ends.
  if (to < 0 || to >= options.length) return false;
  el.selectedIndex = to;
  fireControlEvent(el, 'input');
  fireControlEvent(el, 'change');
  return true;
}

/**
 * Step a focused native slider (by its `step`, clamped to min/max) or dropdown (previous/next
 * enabled option, clamped) one notch left or right. True when the value moved; false for any other
 * control, a vertical direction, or a control already at its limit.
 */
export function stepPadValueControl(el, dir) {
  if (dir !== 'left' && dir !== 'right') return false;
  const kind = padValueControlKind(el);
  if (kind === 'range') return stepRangeControl(el, dir);
  if (kind === 'select') return stepSelectControl(el, dir);
  return false;
}

function sharesRow(a, b) {
  if (typeof a.getBoundingClientRect !== 'function' || typeof b.getBoundingClientRect !== 'function') return false;
  const ra = a.getBoundingClientRect();
  const rb = b.getBoundingClientRect();
  return Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top) > 0;
}

export function createUiInput(ctx, screenManager, shipScreenRequest = {}) {
  const { state, bus } = ctx;
  let hitchReadout = null;
  function showHitches(visible) {
    if (visible) hitchReadout ??= createHitchReadout(state);
    else { hitchReadout?.dispose(); hitchReadout = null; }
  }
  const gp = ctx.gamepad;
  const pads = pageGamepads(ctx);
  let trackpad;
  let disposed = false;
  let dockInRange = false;
  let dockStationId = null;
  let biohazardHold = null;
  let flightHudFocus = null;
  let padDisconnectPending = false;
  const unsubscribers = [];

  // Gamepad UI navigation state.
  const _nav = {
    up: false, down: false, left: false, right: false,
    holdT: 0,
    repeatT: 0,
    initialDelay: 0.36,
    repeatDelay: 0.12,
  };
  const directions = ['up', 'down', 'left', 'right'];
  let navNow = null;
  function resetPadNavigation() {
    _nav.up = _nav.down = _nav.left = _nav.right = false;
    _nav.holdT = _nav.repeatT = 0;
    navNow = null;
  }
  // One tilt gets one step. Taking both axes can wrap a two-button
  // confirmation back to Cancel or change a slider we just moved onto.
  function menuDirection(buttons, x, y, dz) {
    if (buttons?.[12]?.pressed || buttons?.[13]?.pressed || buttons?.[14]?.pressed || buttons?.[15]?.pressed) {
      // A deliberate D-pad step takes precedence over a stick still returning to centre.
      y = Number(!!buttons[13]?.pressed) - Number(!!buttons[12]?.pressed);
      x = Number(!!buttons[15]?.pressed) - Number(!!buttons[14]?.pressed);
    }
    const horizontal = Math.abs(x) > dz ? (x < 0 ? 'left' : 'right') : null;
    const vertical = Math.abs(y) > dz ? (y < 0 ? 'up' : 'down') : null;
    if (!horizontal || !vertical) return horizontal || vertical;
    // A small lead near 45 degrees is thumb wobble. Keep the current
    // direction until the other axis clearly takes over.
    if (navNow === horizontal && Math.abs(y) < Math.abs(x) * 1.25) return horizontal;
    if (navNow === vertical && Math.abs(x) < Math.abs(y) * 1.25) return vertical;
    return Math.abs(x) > Math.abs(y) ? horizontal : vertical;
  }
  // A dialog takes fresh edges. Menus and vertical radio scrolling also accept repeats.
  function directionStep(dir, repeatDt = null) {
    const first = !_nav[dir];
    const down = _nav[dir] = navNow === dir;
    if (!down || repeatDt === null) return down && first;
    if (first) {
      _nav.holdT = _nav.repeatT = 0;
      return true;
    }
    _nav.holdT += repeatDt;
    if (_nav.holdT < _nav.initialDelay + _nav.repeatT) return false;
    _nav.repeatT += _nav.repeatDelay;
    return true;
  }
  // Modal pad-verb tracker (D30): raw X/Y edges + held-for duration for screens that declare
  // `onPadButton` — screen UI like the raw d-pad read, independent of the flight action map.
  const _padVerb = {
    x: { ready: false, held: false, heldFor: 0 },
    y: { ready: false, held: false, heldFor: 0 },
  };
  let padVerbOwner = null;
  let padOwner;
  let nativeFocus = false;
  function sendPadVerb(owner, name, sample) {
    try { owner.onPadButton(name, sample, ctx); }
    catch (e) { dedupError('uiInput.pad-button', '[uiInput] onPadButton error:', e); }
  }
  // Raw X/Y bypass the flight map's release latch. A hold belongs to one foreground
  // screen only. Its successor must see neutral before accepting a fresh press.
  function cancelPadVerbs() {
    if (!padVerbOwner) return;
    const owner = padVerbOwner;
    padVerbOwner = null;
    for (const [name, prev] of Object.entries(_padVerb)) {
      const held = prev.held;
      prev.ready = prev.held = false;
      prev.heldFor = 0;
      if (held) sendPadVerb(owner, name, { held: false, pressed: false, released: true, heldFor: 0 });
    }
  }
  function cancelPadHolds() {
    cancelPadVerbs();
    feedFocusedHold(globalThis.document?.activeElement, null, 0);
    resetPadNavigation();
    _padScroll.t = 0;
    _padScroll.last = null;
    captureCommsReplayPad(null, true);
    publishGamepad(null);
  }
  function onPadBlur() {
    if (pads.blurred) return;
    pads.blur();
    gp?._resetState?.();
    cancelPadHolds();
  }
  // CONTROLLER-1: the right stick scrolls the focused pane on a screen. Throttled so a held
  // stick is a steady walk, not a jump per frame.
  const _padScroll = { t: 0, last: null };
  const PAD_SCROLL_INTERVAL_S = 0.07;
  const PAD_SCROLL_STEP_PX = 64;

  // PQ-164.01: last-used device drives prompt glyphs (bindings.js owns the presentation state).
  // Device order is a local observation counter fed by pad/touch activity *edges* (the shared
  // input sequence stamps) and by DOM key/pointer events — a held stick does not re-stamp, so a
  // keyboard act during pad flight still flips the chips, and a pad edge flips them back.
  const _deviceOrder = { kbm: 0, gamepad: -1, touch: -1 };
  let _deviceCounter = 0;
  const keyboard = globalThis.navigator?.keyboard;
  if (keyboard?.getLayoutMap) {
    const refresh = () => { void refreshKeyboardPrompts(keyboard); };
    refresh();
    keyboard.addEventListener?.('layoutchange', refresh);
    unsubscribers.push(() => keyboard.removeEventListener?.('layoutchange', refresh));
  }
  let _seenPadSeq = -1;
  let _seenTouchSeq = -1;
  // Every new game builds this module again, and the pilot's hands have not moved: start from the device
  // last in use, or a phone and a pad are told to press keys until they are next touched.
  let _lastPromptDevice = getPromptDevice();
  let _padWasLive = false;
  let _seenPadBindings;
  let _seenPadGlyphSet;
  function noteDevice(d) {
    _deviceOrder[d] = ++_deviceCounter;
  }
  noteDevice(ctx.titlePromptDevice ?? _lastPromptDevice);
  if (ctx.titlePromptDevice) delete ctx.titlePromptDevice;
  function syncPromptDevice() {
    let dev = 'kbm';
    if (_deviceOrder.gamepad > _deviceOrder.kbm && _deviceOrder.gamepad >= _deviceOrder.touch) dev = 'gamepad';
    else if (_deviceOrder.touch > _deviceOrder.kbm) dev = 'touch';
    // Sheets hide key caps nobody can press (styles/ui.css, the Pause list).
    if (dev !== getPromptDevice() && typeof document !== 'undefined') document.documentElement?.setAttribute?.('data-sf-hand', dev);
    setPromptDevice(dev);
    // The pad glyph chips read the resolved map, so a remap re-labels live prompts too.
    const custom = state && state.settings && state.settings.controls
      && state.settings.controls.gamepad ? state.settings.controls.gamepad.bindings : undefined;
    if (custom !== _seenPadBindings) {
      _seenPadBindings = custom;
      setGamepadPromptBindings(resolveGamepadBindings(state && state.settings));
    }
    // The face-button register follows the settings address, so a glyph-set switch re-labels
    // live prompt chips and pad speech the same tick.
    const glyphSet = state && state.settings && state.settings.controls
      && state.settings.controls.gamepad ? state.settings.controls.gamepad.glyphSet : undefined;
    if (glyphSet !== _seenPadGlyphSet) {
      _seenPadGlyphSet = glyphSet;
      setGamepadGlyphSet(glyphSet);
    }
    if (dev !== _lastPromptDevice) {
      _lastPromptDevice = dev;
      // Repaint a live dock prompt under the new device's glyph by re-emitting the UI-owned
      // dock:range fact the alert layer already listens to.
      if (dockInRange && bus && bus.emit) {
        bus.emit('dock:range', { stationId: dockStationId, inRange: true });
      }
    }
  }

  function cancelBiohazardDock() {
    if (biohazardHold !== null) clearTimeout(biohazardHold);
    biohazardHold = null;
    getPromptDeck()?.resolveDecision('dockBiohazard');
  }
  // A failed load can leave the current flight in place. Cancel a pending
  // confirmation immediately, but keep the current berth until the swap.
  for (const event of ['game:load', 'game:over', 'player:death']) {
    unsubscribers.push(bus.on(event, () => { cancelPointerGestures(); cancelBiohazardDock(); }));
  }

  function setDockRange({ stationId, inRange }) {
    if (!inRange || (dockInRange && dockStationId !== stationId)) cancelBiohazardDock();
    dockInRange = !!inRange;
    dockStationId = inRange ? stationId : null;
    if (!state.ui) state.ui = {};
    state.ui.dockInRange = dockInRange;
    state.ui.dockInRangeStationId = dockStationId ?? null;
  }
  unsubscribers.push(bus.on('dock:range', setDockRange));
  const clearDockRange = () => setDockRange({ inRange: false });
  for (const event of ['save:loaded', 'game:new', 'game:exitToMenu', 'sector:exit']) {
    unsubscribers.push(bus.on(event, () => { cancelPointerGestures(); clearDockRange(); }));
  }

  // Emit the dock intent; uiRoot's dock:docked handler owns setting ui.docked + pushing the
  // station hub (single owner of the flight→dock transition, avoids a double-push).
  function doDock() {
    // A live jump owns the sector transition — docking mid-charge/mid-tunnel would leave the
    // ui.docked latch on while the jump machine moves the hull into the next sector.
    if (isUiInteractionFenced(state) || !dockInRange || (state.ui && state.ui.docked)) return;
    const jumpState = state.jump && state.jump.state;
    if (jumpState === 'CHARGING' || jumpState === 'JUMPING') return;
    const attempt = createDockIntent(state, { stationId: dockStationId });
    // Publish the attempt before deciding so the existing faction-voiced denial surface can explain
    // a refusal. The same pure selector is the command gate; a banner can never be the authority.
    bus.emit('dock:attempt', attempt);
    if (resolveDockDeny(state, dockStationId)) return;
    const finishDock = (biohazardChoice) => {
      if (!dockInRange || dockStationId !== attempt.stationId || state.mode !== 'flight'
        || state.ui?.docked || isUiInteractionFenced(state)
        || state.jump?.state === 'CHARGING' || state.jump?.state === 'JUMPING'
        || resolveDockDeny(state, dockStationId)) return;
      if (!state.ui) state.ui = {};
      state.ui.activeStationTab = state.ui.activeStationTab || 'market';
      const receipt = biohazardChoice
        ? createDockIntent(state, { stationId: dockStationId, biohazardChoice }) : attempt;
      bus.emit('dock:docked', receipt);
      bus.emit('audio:cue', { id: 'ui_dock' });
    };
    if (!dockBiohazardCargo(state).size) { finishDock(null); return; }
    const deck = getPromptDeck();
    if (!deck || deck.hasDecision('dockBiohazard')) return;
    deck.offerDecision({
      id: 'dockBiohazard', kind: 'warn', sender: 'Dock control',
      headline: 'Biohazard cargo aboard',
      detail: `Declare it for ${BIOHAZARD_DECLARATION_FEE} cr and a short hold, or hide it and risk a customs scan.`,
      choices: [{ id: 'declare', label: 'Declare cargo' }, { id: 'hide', label: 'Hide cargo' }],
      onChoose: (choice) => {
        if (choice !== 'declare' && choice !== 'hide') return;
        if (choice === 'hide') { deck.resolveDecision('dockBiohazard'); finishDock(choice); return; }
        deck.updateDecision('dockBiohazard', { headline: 'Processing declaration', detail: 'Hold near the berth.', choices: [] });
        biohazardHold = setTimeout(() => { biohazardHold = null; deck.resolveDecision('dockBiohazard'); finishDock(choice); }, BIOHAZARD_DECLARATION_HOLD_MS);
      },
    });
  }

  function doFlightInteract() {
    if (isUiInteractionFenced(state) || state.mode !== 'flight' || state.ui?.docked) return false;
    const quote = swarmFloorPadQuote(nearestSwarmFloorPad(state));
    if (quote) {
      bus.emit(SWARM_FLOOR_ARM_REQUEST, quote);
      return true;
    }
    if (dockInRange) { doDock(); return true; }
    // Capture-bot finding (2026-11-20): a stranger could not dock by flying at the ring. Near a
    // station, the interact key hands the approach to the autopilot, which flies the corridor
    // mouth and then the berth (the same berth plan the dock prompt uses); any flight key takes
    // the helm back. In range, the same key docks.
    // Any distance in the sector: the selected or tracked station first, else the nearest one.
    // The pick lives in berthOffer.js so the HUD's "[E] Fly to berth" names this same station.
    const offer = berthOfferStation(state);
    // Mid-run, the interact key does not hand the ship to the autopilot for a station nobody
    // picked: the HUD does not offer it then either (flightHelm.resolveBerthOffer).
    if (offer && (offer.chosen || !activeAuthoredRace(state))) return flyToBerth(offer.station);
    return false;
  }

  // The berth autopilot (2026-11-20): from the station's marker at any distance in the sector.
  // The flight computer cruises there (it owns the boost while it flies), slows for the corridor
  // mouth, rides the lane and docks (finishBerthRun); any steering or the brake takes the helm back.
  function flyToBerth(berth) {
    if (!isDockableStation(berth) || state.mode !== 'flight' || state.ui?.docked) return false;
    // DEMO-ADV-2: the course carries its own provenance. The opening rail retires only the berth
    // run it laid (onboarding._retireArrivedBerthCourse), so the run is stamped where it is plotted:
    // berthAutopilot marks the course as this key's, berthStationId is the stable station id that
    // survives the autopilot dropping its live target bind on arrival. world carries both onto
    // state.nav.waypoint; a course the pilot plots through the chart or the radar has neither.
    // The fix is the hull's own BERTH gate, never the station centre: the same anchor the E chip
    // and the objective measure to (berthAnchorFor). Plotting to the centre quoted "← 79 m" while
    // the tug sat inside a 20 m dock gate.
    const player = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId) : null;
    const fix = berthAnchorFor(berth, player) || berth.pos;
    bus.emit('ui:setCourse', { pos: { x: fix.x, z: fix.z }, targetEntityId: berth.id,
      label: stationDisplayName(berth), waypointKind: 'local', autopilot: true,
      berthAutopilot: true, berthStationId: (berth.data && (berth.data.stationId || berth.data.id)) || berth.id });
    // No toast: the flight-mode chip by the speed dial names the autopilot for as long as it flies
    // ("Autopilot · to <station> berth — steer to take over"), and the lane is drawn in the world.
    bus.emit('audio:cue', { id: 'ui_confirm' });
    state.ui = state.ui || {};
    state.ui.berthAutopilotStationId = berth.id;
    berthRunAsked = false;
    return true;
  }
  // One press is the whole trip: the run asks for the berth the moment the dock gate opens. It asks
  // once, so a refusal speaks once and leaves E on the glass; taking the helm back ends the run.
  let berthRunAsked = false;
  function finishBerthRun() {
    if (berthRunAsked || !dockInRange || isUiInteractionFenced(state)) return;
    const berth = berthAutopilotStation(state);
    if (!berth || ((berth.data && berth.data.stationId) || berth.id) !== dockStationId) return;
    berthRunAsked = true;
    doDock();
  }
  // The berth run's marker is retired when the autopilot lets go (steer, brake, arrival) or the
  // ship docks, so nothing downstream can read a finished run as live.
  const clearBerthRun = () => { if (state.ui && state.ui.berthAutopilotStationId != null) state.ui.berthAutopilotStationId = null; };
  unsubscribers.push(bus.on('nav:autopilot', (ap) => { if (!ap || ap.active !== true) clearBerthRun(); }));
  unsubscribers.push(bus.on('dock:docked', clearBerthRun));
  // The chart's place card asks for the same thing by station id: bus 'nav:flyToBerth' { stationId }.
  unsubscribers.push(bus.on('nav:flyToBerth', (p) => {
    const id = p && p.stationId;
    if (!flyToBerth(stationByStationId(state, id))) bus.emit('toast', { text: 'No berth to fly to from here', kind: 'warn', ttl: 2 });
  }));

  function allowsMissionLogShortcut(def) {
    return !!def && (def.id === 'station' || def.id === 'pause');
  }

  const flightControlSelector = 'button, summary, a[href], input, select, textarea, [role="button"], [role="tab"], [role="menuitem"], [tabindex]';
  function flightHudControl(t) {
    const hud = document.getElementById?.('hud');
    if (!hud || !t || typeof hud.contains !== 'function' || typeof t.closest !== 'function' // window is not a Node
        || !hud.contains(t)) return null;
    const control = t.closest(flightControlSelector);
    return control && hud.contains(control) ? control : null;
  }

  function availableFlightControl(control) {
    if (!control || control.isConnected === false || control.disabled || control.hidden || control.inert
        || control.getAttribute?.('aria-disabled') === 'true'
        || Number(control.getAttribute?.('tabindex')) < 0) return false;
    const hud = document.getElementById?.('hud');
    if (!hud || !hud.contains?.(control)) return false;
    for (let node = control; node && node !== hud.parentNode; node = node.parentNode) {
      if (node.hidden || node.inert || node.getAttribute?.('aria-hidden') === 'true') return false;
      const style = node.style;
      if (style && (style.display === 'none' || style.visibility === 'hidden'
          || (style.opacity != null && style.opacity !== '' && Number(style.opacity) === 0))) return false;
    }
    return true;
  }

  function visibleFlightControl(control) {
    if (!availableFlightControl(control)) return false;
    const hud = document.getElementById?.('hud');
    for (let node = control; node && node !== hud.parentNode; node = node.parentNode) {
      const style = typeof window.getComputedStyle === 'function' ? window.getComputedStyle(node) : null;
      if (style && (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0)) return false;
    }
    return typeof control.getClientRects !== 'function' || control.getClientRects().length > 0;
  }

  function validateFlightHudFocus(checkComputedVisibility = false) {
    if (flightHudFocus && (state.mode !== 'flight' || screenManager.isOpen()
        || !(checkComputedVisibility ? visibleFlightControl(flightHudFocus) : availableFlightControl(flightHudFocus)))) {
      if (document.activeElement === flightHudFocus) flightHudFocus.blur?.();
      flightHudFocus = null;
    } else if (flightHudFocus && document.activeElement !== flightHudFocus) {
      flightHudFocus = null;
    }
  }
  function onFlightHudResize() { if (flightHudFocus) validateFlightHudFocus(true); }

  function onFlightHudFocusIn(ev) {
    if (state.mode !== 'flight' || screenManager.isOpen() || isConfirmOpen()) return;
    const control = flightHudControl(ev.target);
    if (!control) return;
    const enteredFromHud = !!flightHudControl(ev.relatedTarget);
    flightHudFocus = control;
    if (!enteredFromHud) {
      // The same owner/facade handles the main and worker lanes. Drop held flight inputs before
      // a focused button can receive Space or before a key released over it strands thrust.
      ctx.registry?.get?.('input')?.releaseHeldControls?.('flight-hud-focus');
    }
  }

  function onFlightHudFocusKeyDown(ev) {
    if (state.mode !== 'flight' || screenManager.isOpen() || isConfirmOpen()
        || isUiInteractionFenced(state) || isTextEntryTarget(ev.target)) return;
    if (ev.key === 'Escape') {
      const details = document.getElementById('sf-objective-details');
      const closeDetails = details && !details.hidden && details.querySelector('.sf-mt-details-close');
      if (closeDetails) {
        closeDetails.click();
        ev.preventDefault();
        ev.stopPropagation?.();
        return;
      }
    }
    const control = flightHudControl(ev.target) || flightHudControl(document.activeElement);
    const shortcut = flightHudFocusShortcut(state);
    const focusShortcut = shortcut.available && ev.code === shortcut.code
      && !!ev.ctrlKey === shortcut.ctrl && !!ev.altKey === shortcut.alt && !ev.shiftKey && !ev.metaKey;
    if (focusShortcut && ev.repeat && control) {
      ev.preventDefault();
      ev.stopPropagation?.();
      return;
    }
    if (focusShortcut && !ev.repeat) {
      if (control) {
        control.blur?.();
        flightHudFocus = null;
      } else {
        const hud = document.getElementById?.('hud');
        const target = Array.from(hud?.querySelectorAll?.(flightControlSelector) || [])
          .find((el) => visibleFlightControl(el));
        if (!target || typeof target.focus !== 'function') return;
        target.focus();
        if (document.activeElement !== target) return;
      }
      ev.preventDefault();
      ev.stopPropagation?.();
      return;
    }
    // Escape continues to onKeyDown so a focused HUD button cannot
    // swallow the press that closes a flight overlay or pauses the game.
  }

  function closeActiveModal(def) {
    const locked = (screenManager.locked && screenManager.locked()) || (def && def.data && def.data.locked);
    if (locked) return false; // root title / mid-transaction screens trap ESC
    if (def && def.id === 'station') undock();
    else screenManager.popScreen();
    bus.emit('audio:cue', { id: 'ui_back' });
    return true;
  }

  function onKeyDown(ev) {
    noteDevice('kbm');
    // Let text fields keep ordinary typing, but still honor universal modal escape below.
    const t = ev.target;
    const textEntry = isTextEntryTarget(t);

    const key = ev.key;
    const code = ev.code;
    const modalOpen = screenManager.isOpen();

    // Fulfillment transit is a deterministic simulation event, not a paused screen. It still owns
    // every player-facing command surface until the boarding FSM releases the wake_pending phase.
    if (isUiInteractionFenced(state)) { ev.preventDefault(); return; }

    // If a shared confirm dialog is open (UX-2), let it own ALL keys — its own handler traps
    // Esc/Enter/Tab. Bail here so the modal screen underneath doesn't also react to the keystroke.
    // The dialog owns this key. Stopping it here keeps a cancel from also reaching a
    // station or flight listener that is registered further along the same event.
    if (isConfirmOpen()) {
      if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
      ev.preventDefault();
      return;
    }

    // The dossier owns Escape in capture and its buttons keep native Enter/Space.
    if (t?.closest?.('.sf-drawer--entity, .sf-drawer--haildeck, #sf-commsfan')) {
      ev.stopPropagation();
      return;
    }

    // F3 is a live instrument, including while a screen sits over the flight.
    // Shift+F3 still opens the pausing Footprint board.
    if (code === 'F3' && !ev.shiftKey && !textEntry) {
      ev.preventDefault();
      ev.stopPropagation?.();
      if (!ev.repeat) {
        const visible = !hitchReadout;
        state.frameTruth?.setOverlayVisible?.(visible);
        showHitches(visible);
      }
      return;
    }

    // --- if a modal is open, route to its handler, ESC = back ---
    if (modalOpen) {
      // Own the keydown before any close runs. popScreen clears ui-modal-open in this same
      // turn, and the flight listener is on window — if the bubble continues, a remapped
      // close key (Escape bound to drop a bomb) becomes a flight press as the screen goes away.
      // Later document listeners on this node still run; the event does not continue upward.
      if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
      bus.emit('ui:closeCargo');
      const def = screenManager.getActiveScreenDef();
      if (key === 'Escape') {
        if (ev.repeat) return;
        ev.preventDefault();
        // A screen mid-gesture gets first refusal before the generic back/pop (J6): the chart's
        // laid line / filling hold cancels here, so the first Escape undoes the player's current
        // intention instead of losing the whole screen. Locked surfaces keep precedence — a
        // screen that traps ESC (root title, mid-transaction) never receives the refusal.
        const lockedNow = !!(
          (screenManager.locked && screenManager.locked()) || (def && def.data && def.data.locked)
        );
        if (lockedNow) {
          // A locked plate may move focus or close a detail, never pop by default.
          def?.onLockedBack?.(ctx);
          return;
        }
        if (def && typeof def.onEscape === 'function') {
          try { if (def.onEscape(ev, ctx) === true) return; }
          catch (e) { dedupError('uiInput.screen-escape', '[uiInput] screen onEscape error:', e); }
        }
        closeActiveModal(def);
        return;
      }
      if (def && def.id === 'ship' && code === 'F2') {
        ev.preventDefault();
        if (!ev.repeat) {
          closeActiveModal(def);
          bus.emit('audio:cue', { id: 'ui_back' });
        }
        return;
      }
      // Map toggle (M/N) must still close the map when search (or any text field) is focused.
      // Without this, open → autofocus/search → second M types "m" instead of toggling closed.
      // Escape already bypasses textEntry above; treat map bindings the same on map surfaces.
      const mapToggleWhileTyping = !!(
        textEntry
        && def
        && isMapScreenId(def.id)
        && (matchesBinding(ev, BINDINGS.starmap) || matchesBinding(ev, BINDINGS.localmap))
      );
      // F1 is not a text character; keep Help toggleable even from a search field.
      const helpToggleWhileTyping = !!(textEntry && def && def.id === 'help' && code === 'F1');
      if (textEntry && !mapToggleWhileTyping && !helpToggleWhileTyping) return;
      // Mirror the live interact binding while docked: E docks from flight and undocks from the
      // station hub, preserving one airlock muscle-memory action. Leave Enter alone here so focused
      // station buttons and rail tabs keep normal keyboard activation.
      if (def && def.id === 'station' && matchesBinding(ev, BINDINGS.dock)) {
        ev.preventDefault();
        // Docking can open this screen while E is still held. Only a new press is an egress intent.
        if (ev.repeat) return;
        undock();
        bus.emit('audio:cue', { id: 'ui_back' });
        return;
      }
      if (def && typeof def.onKey === 'function') {
        try { if (def.onKey(ev, ctx) === true) { ev.preventDefault(); return; } }
        catch (e) { dedupError('uiInput.screen-key', '[uiInput] screen onKey error:', e); }
      }
      // PQ-183.02: one key finds anything, from anywhere — over a modal screen the palette mounts
      // inside that screen so the dossier still has a host. Runs after def.onKey so a screen that
      // already binds `/` to its own in-context find (the chart's target search) keeps it — one
      // key still finds, it just finds the thing the player is looking at.
      if (matchesBinding(ev, BINDINGS.find)) {
        ev.preventDefault();
        bus.emit('ui:globalFind', {});
        return;
      }
      // Repeat the open binding to close the same instrument (mission log already does this in
      // onKey; maps do it above). Without this, T/K/F1 open a screen they cannot close.
      if (def && (def.id === 'techTree' || def.id === 'pilotTree') && matchesBinding(ev, BINDINGS.techTree)) {
        ev.preventDefault();
        closeActiveModal(def);
        return;
      }
      if (def && def.id === 'codex' && matchesBinding(ev, BINDINGS.codex)) {
        ev.preventDefault();
        closeActiveModal(def);
        return;
      }
      if (def && def.id === 'help' && (code === 'F1' || matchesBinding(ev, BINDINGS.help))) {
        ev.preventDefault();
        closeActiveModal(def);
        return;
      }
      // The Pause menu labels Mission Log with the live binding. Keep that promise there and in
      // the station hub, without teaching root/title/setup modals to open an in-run objective log.
      if (allowsMissionLogShortcut(def) && matchesBinding(ev, BINDINGS.missionLog)) {
        ev.preventDefault();
        screenManager.pushScreen('missionLog');
        bus.emit('audio:cue', { id: 'ui_open' });
        return;
      }
      if (def && def.id === 'station' && matchesBinding(ev, BINDINGS.codex)) {
        ev.preventDefault();
        screenManager.pushScreen('codex');
        bus.emit('audio:cue', { id: 'ui_open' });
        return;
      }
      // global quick-save/load still work over a modal
      if (code === 'F5') { ev.preventDefault(); if (ev.repeat) return; bus.emit('game:save', { slot: 'quick' }); return; }
      if (code === 'F9') { ev.preventDefault(); if (ev.repeat) return; bus.emit('game:load', { slot: 'quick' }); return; }
      return;
    }

    if (textEntry) return;

    // A deliberately focused flight control owns its native Tab/Enter/Space and other keys.
    // Do not prevent their defaults; only keep document/window flight shortcuts from firing.
    if (state.mode === 'flight' && flightHudControl(t)) {
      // Capture-bot finding (2026-11-20): a power tile or HUD button left focused by a click
      // swallowed Esc and M, so pause and the map silently did nothing. Esc always pauses and M/N
      // always open the map: they take focus back from the control and go on.
      const always = key === 'Escape' || matchesBinding(ev, BINDINGS.localmap) || matchesBinding(ev, BINDINGS.starmap);
      if (!always) {
        if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
        return;
      }
      if (t && typeof t.blur === 'function') t.blur();
    }

    // --- pure flight: UI-owned global keys only (mode must be flight) ---
    if (state.mode !== 'flight') return;

    // The arbiter runs in the worker. Route F6 through the same bridge as Delete.
    if (emitVoiceDismissFromBinding(bus, ev)) {
      ev.preventDefault();
      ev.stopPropagation?.();
      return;
    }

    // Camera is a shared flight control, including in Swarm. Allow a switch during boost.
    if (matchesBinding(ev, BINDINGS.steeringView)) {
      if (ev.repeat || ev.ctrlKey || ev.altKey || ev.metaKey || state.input?.blocked) return;
      ev.preventDefault();
      ev.stopPropagation?.();
      bus.emit('race:toggleView', { source: 'keyboard' });
      return;
    }

    // S5 — a live Swarm run admits only its compact set on this route: Esc pause, F1/H help,
    // C scoreboard (Tab is the target pick), the shared interact key (E). Every Adventure instrument key (maps, comms,
    // codex, find, fleet, photo, debug overlays) is inert while the run is live.
    if (isSwarmControls(state)) {
      if (state.run.practice && ev.code === 'KeyN') {
        ev.preventDefault();
        if (!ev.repeat) bus.emit('ui:nextPracticeShip', {});
        return;
      }
      if (key === 'Escape' || matchesBinding(ev, BINDINGS.pause)) {
        if (ev.repeat) return;
        ev.preventDefault();
        screenManager.pushScreen('pause');
        bus.emit('audio:cue', { id: 'ui_open' });
        return;
      }
      if (code === 'F1' || matchesBinding(ev, BINDINGS.help)) {
        ev.preventDefault();
        screenManager.pushScreen('help');
        return;
      }
      if (code === 'Tab') {
        // Tab picks an enemy in Swarm too (the flight input turns this same key event into a select
        // edge); the scoreboard moved to C.
        ev.preventDefault();
        return;
      }
      if (matchesBinding(ev, BINDINGS.scoreboard) && !ev.repeat && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
        ev.preventDefault();
        bus.emit('swarm:scoreboardToggle', {});
        return;
      }
      if (matchesBinding(ev, BINDINGS.dock) && !ev.repeat && doFlightInteract()) {
        ev.preventDefault();
        if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
      }
      return;
    }

    if (matchesBinding(ev, BINDINGS.raceRestart)
      && activeAuthoredRace(state)?.params?.raceMode === 'time-trial') {
      if (ev.repeat || ev.shiftKey || ev.ctrlKey || ev.altKey || ev.metaKey) return;
      ev.preventDefault();
      if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
      bus.emit('race:restart', { source: 'keyboard' });
      return;
    }
    if (matchesBinding(ev, BINDINGS.fieldBuild)) {
      if (!contextUiAllowed(state, 'fieldBuild')) return;
      ev.preventDefault();
      if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
      bus.emit('ui:toggleFieldBuild', { source: 'keyboard' });
      return;
    }
    if (matchesBinding(ev, BINDINGS.band)) {
      if (!contextUiAllowed(state, 'band')) return;
      ev.preventDefault();
      // Consumed UI key: preventDefault alone already keeps it from the flight fallback
      // (inputCapture skips defaultPrevented keydowns other than Tab and Backspace).
      if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
      bus.emit('band:cycle', { source: 'keyboard' });
      return;
    }

    if (matchesBinding(ev, BINDINGS.recallObjective)) {
      if (!contextUiAllowed(state, 'recallObjective')) return;
      ev.preventDefault();
      if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
      bus.emit('hud:recallObjective');
      return;
    }

    // PQ-183.02: one key finds anything. In flight the palette mounts on #screens itself and
    // carries the .screen marker so the dossier drawer still has a host.
    if (matchesBinding(ev, BINDINGS.find)) {
      if (!contextUiAllowed(state, 'find')) return;
      ev.preventDefault();
      if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
      bus.emit('ui:globalFind', {});
      return;
    }

    // PRO-09: dismiss the one-voice floor pill. The arbiter owns what may be cleared (danger and
    // the onboarding floor are protected); the key just asks.
    if (matchesBinding(ev, BINDINGS.dismissVoice)) {
      if (!contextUiAllowed(state, 'dismissVoice')) return;
      ev.preventDefault();
      if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
      bus.emit('voice:dismiss', { source: 'keyboard' });
      return;
    }

    // Escape goes by name, as every screen's close does; every other key is its physical seat.
    switch (key === 'Escape' ? key : code) {
      case 'Escape':
        if (ev.repeat) return;
        if (state.ui && state.ui.fieldBuildActive) {
          ev.preventDefault();
          if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
          bus.emit('ui:closeFieldBuild');
          return;
        }
        if (shipScreenRequest.isShipScreenRequestPending?.()) {
          ev.preventDefault();
          if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
          shipScreenRequest.cancelShipScreenRequest?.();
          return;
        }
        if (state.ui && state.ui.commsBacklogOpen) {
          ev.preventDefault();
          if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
          bus.emit('ui:closeComms');
          return;
        }
        if (state.ui && state.ui.cargoPanelOpen) {
          ev.preventDefault();
          if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
          bus.emit('ui:closeCargo');
          return;
        }
        // fall through to Pause when no flight overlay owns Escape
      case BINDINGS.pause.code:
        ev.preventDefault();
        if (ev.repeat) return;
        screenManager.pushScreen('pause');
        bus.emit('audio:cue', { id: 'ui_open' });
        return;
      // Both keys open the chart: M frames the ship/objective, N frames the current system.
      case BINDINGS.localmap.code:
        if (!contextUiAllowed(state, 'localmap')) return;
        ev.preventDefault();
        openGalaxyMap({ state, bus, screenManager }, { focus: MAP_FOCUS.LOCAL, source: 'keyboard' });
        return;
      case BINDINGS.starmap.code:
        if (!contextUiAllowed(state, 'starmap')) return;
        ev.preventDefault();
        openGalaxyMap({ state, bus, screenManager }, {
          focus: MAP_FOCUS.SYSTEM, sectorId: state.world?.currentSectorId || state.world?.sectorId, source: 'keyboard',
        });
        return;
      case BINDINGS.techTree.code:
        if (!contextUiAllowed(state, 'techTree')) return;
        // T opens the Pilot Tree (progression lead 2026-11-20); Research opens from the station.
        ev.preventDefault(); screenManager.pushScreen('pilotTree'); return;
      case BINDINGS.missionLog.code:
        if (!contextUiAllowed(state, 'missionLog')) return;
        ev.preventDefault(); screenManager.pushScreen('missionLog'); return;
      case BINDINGS.codex.code:
        if (!contextUiAllowed(state, 'codex')) return;
        ev.preventDefault(); screenManager.pushScreen('codex'); return;
      case 'F1':
      case BINDINGS.help.code:
        if (!contextUiAllowed(state, 'help')) return;
        ev.preventDefault(); screenManager.pushScreen('help'); return;
      // Tab / Shift-Tab / Backspace are selection keys. The flight input system turns the same key event
      // into a select edge (the event is not stopped here), so this router only keeps Tab from moving
      // DOM focus and Backspace from navigating back.
      case 'Tab':
      case 'Backspace':
        ev.preventDefault();
        return;
      // Dock / interact: default binding is `E` (spec §15.4), sourced from the live binding
      // registry so the prompt and handler can never drift. Enter remains a secondary trigger.
      case BINDINGS.dock.code:
      case 'Enter':
      case 'NumpadEnter':
        // E is also strafe: entering range while holding it must not manufacture a dock intent.
        // Leave repeats available to flight; a fresh press below owns the contextual action.
        if (ev.repeat) return;
        if (dockInRange) {
          ev.preventDefault();
          // Dock owns E here even when it is also bound to strafe.
          if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
          doDock();
        } else if (matchesBinding(ev, BINDINGS.dock) && inputContextFor(state) !== 'combat') {
          // The HUD offers "[E] Fly to berth" out of range, and the keyboard did nothing with it in
          // Adventure: only touch, the pad and a Swarm run reached doFlightInteract. E is not a
          // flight key in any scheme, so the press is free. In a fight the offer is not on screen
          // (flightHelm.resolveBerthOffer) and the key stays out of it too.
          if (doFlightInteract()) {
            ev.preventDefault();
            if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
          }
        }
        return;
      case 'F2':
        // THE SHIP (grammar §10.5 canonical key table; build map §11.3). uiRoot owns its
        // demand-loaded registration so a repeated F2 can cancel a still-pending open.
        if (!contextUiAllowed(state, 'ship')) return;
        if (ev.repeat) return;
        ev.preventDefault();
        if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
        shipScreenRequest.toggleShipScreenRequest?.();
        return;
      case 'F3':
        if (!ev.shiftKey || ev.repeat) return;
        if (!contextUiAllowed(state, 'footprint')) return;
        ev.preventDefault();
        screenManager.pushScreen('footprint');
        bus.emit('audio:cue', { id: 'ui_open' });
        return;
      case 'F4':
        // THE RANGE (grammar §10.5 / SCREENS_B §2): pausing playable teaching box.
        if (!contextUiAllowed(state, 'range')) return;
        ev.preventDefault();
        screenManager.pushScreen('range');
        bus.emit('audio:cue', { id: 'ui_open' });
        return;
      case 'F7': {
        // Collision / socket / landing-contact debug overlay toggle (graphics spec §12.5).
        if (!contextUiAllowed(state, 'debug')) return;
        ev.preventDefault();
        if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
        const dbg = state.render && state.render.debug;
        if (dbg) { const on = dbg.toggle(); bus.emit('audio:cue', { id: on ? 'ui_open' : 'ui_back' }); }
        return;
      }
      case BINDINGS.drill.code:
        if (!contextUiAllowed(state, 'drill')) return;
        // B is the rebindable contextual World Site beam while a site proxy is explicitly selected.
        // Leave the event unconsumed for the simulation input owner; ordinary asteroid B retains
        // the established drill-view behavior below.
        if (selectedWorldSiteTarget(state)) return;
        // Drill lens (V2 §7 / cut-list #27): open the ant-farm mining screen on the targeted
        // asteroid (or the mining system's soft-locked one). Bails with a toast if no asteroid.
        ev.preventDefault();
        openDrill();
        return;
      case BINDINGS.cargo.code:
        if (!contextUiAllowed(state, 'cargo')) return;
        ev.preventDefault();
        if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
        bus.emit('ui:toggleCargo');
        return;
      case BINDINGS.overview.code:
        // Auto-repeat must not strobe the contacts-strip pin: one toggle per keypress.
        if (!contextUiAllowed(state, 'overview')) return;
        if (ev.repeat) return;
        ev.preventDefault();
        if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
        bus.emit('ui:toggleOverview');
        return;
      case BINDINGS.fleetCommand.code:
        // Wingman command radial (Micro-Loops): pop the quick fleet-command wheel.
        if (!contextUiAllowed(state, 'fleetCommand')) return;
        ev.preventDefault();
        if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
        bus.emit('ui:wingmanRadial');
        return;
      case BINDINGS.comms.code:
        // Comms log (narrative overlay): open the channel backlog. The feed itself
        // streams on the left edge continuously; this opens the full searchable history.
        if (!contextUiAllowed(state, 'comms')) return;
        ev.preventDefault();
        if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
        bus.emit('ui:toggleComms');
        return;
      case BINDINGS.claimBase.code:
        if (!contextUiAllowed(state, 'claimBase')) return;
        // Claim a body (V2 §6 / M3): claim the nearest claimable POI in range, or open the Base
        // screen for an already-claimed body to build modules / teleport. In OPEN SPACE (no claimable
        // body) the UI router does NOT own the key — it falls through so the flight-input verb
        // `deployBeacon` (KeyU) drops a claim beacon. Keeps the claim shortcut from firing an accidental
        // action away from bodies (see check-claim-base-input) while preserving the beacon micro-loop.
        if (claimOrOpenBase()) {
          ev.preventDefault();
          if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
        }
        return;
      case 'F5':
        if (!contextUiAllowed(state, 'save')) return;
        if (ev.repeat) return;
        ev.preventDefault();
        if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
        bus.emit('game:save', { slot: 'quick' });
        return;
      case 'F9':
        if (!contextUiAllowed(state, 'load')) return;
        if (ev.repeat) return;
        ev.preventDefault();
        if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
        bus.emit('game:load', { slot: 'quick' });
        return;
      default:
        // '+'/'-' zoom shortcuts (camera passthrough). Multiplicative like the wheel
        // (~12% per press) so hold-to-repeat glides exponentially instead of stepping
        // linearly. Once emitted the key is consumed like any other UI verb — a flight
        // binding on it would otherwise keep double-firing.
        if (code === 'Equal' || code === 'NumpadAdd') {
          ev.preventDefault();
          if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
          const keyZoomIn = (state.camera && state.camera.zoom) || 144;
          bus.emit('camera:zoom', { delta: keyZoomIn * (1 / 1.12 - 1) });
        } else if (code === 'Minus' || code === 'NumpadSubtract') {
          ev.preventDefault();
          if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
          const keyZoomOut = (state.camera && state.camera.zoom) || 144;
          bus.emit('camera:zoom', { delta: keyZoomOut * (1.12 - 1) });
        }
        return;
    }
  }

  function onBlackoutKeyDown(ev) {
    if (!isUiInteractionFenced(state)) return;
    ev.preventDefault();
    // Capture-phase ownership is required: ScreenManager's Tab trap is registered earlier on the
    // document bubble path, and preventDefault alone cannot stop focus or later UI command handlers.
    if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
    else if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
  }

  function onBlackoutPointerEvent(ev) {
    if (!isUiInteractionFenced(state)) return;
    // The opaque overlay prevents ordinary hit-testing, but global/document listeners and the
    // native context menu still observe the event path. Own it in capture phase just like keys.
    if (typeof ev.preventDefault === 'function') ev.preventDefault();
    if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
    else if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
  }

  // Resolve a drillable asteroid: player's selected target (if it's an asteroid), else the mining
  // system's soft-locked asteroid. Checks range and triggers transition.
  function openDrill() {
    const roped = ropedAsteroid(state);
    const control = roverControl();

    // A live asteroid massline is the drill authority. Selection may change while latched, but it
    // must not redirect B into a wreck-help toast and steal the established drill action.
    const wreck = roped ? null : drillGuidanceWreck();
    if (wreck) {
      const interaction = interactionProfileForEntity(wreck);
      if (interaction.hazardous) {
        bus.emit('toast', {
          text: 'Hazardous reactor wreck — it explodes when its reactor timer runs out. '
            + `${control.name} drills asteroids; hold the mining control to salvage this wreck or tow it clear.`,
          kind: 'warn',
          ttl: 5,
        });
      } else {
        bus.emit('toast', {
          text: `${targetDisplayName(wreck)} is salvage, not an asteroid. `
            + `${control.name} drills asteroids; hold the mining control to salvage this wreck.`,
          kind: 'info',
          ttl: 4,
        });
      }
      return;
    }

    const rock = roped || roverRock(state);
    if (!rock) {
      bus.emit('toast', { text: `No rock in reach. Fly up to an asteroid and ${control.press} to set the rover down.`, kind: 'warn', ttl: 3.5 });
      return;
    }
    const gap = roverGap(state, rock);
    if (Number.isFinite(gap) && gap > ROVER_REACH) {
      bus.emit('toast', { text: 'Too far to set the rover down. Fly closer to the rock.', kind: 'warn', ttl: 3 });
      return;
    }

    const lines = playerDrillLines(state);
    const activeTether = lines.find((line) => line.targetId === rock.id);
    if (!activeTether) {
      // One press sets the rover down. A line already on something else has to come off first;
      // otherwise the line owner puts the Line on this rock and reels in from that latch.
      if (lines.length) {
        const tetherKey = resolveActionLabel(state, 'tether');
        bus.emit('toast', {
          text: `The Line is on something else. Let it go${tetherKey ? ` (${tetherKey})` : ''}, then ${control.press} again.`,
          kind: 'warn', ttl: 4,
        });
        return;
      }
      laneInputWrite(state, 'player.targetId', rock.id);
      bus.emit('drill:approachRequested', { asteroidId: rock.id, attachmentId: null });
      return;
    }
    if (activeTether.defId !== 'tether_standard') {
      bus.emit('toast', {
        text: 'This legacy line has no drill winch. Relatch with the standard line to drill.',
        kind: 'warn',
        ttl: 4,
      });
      return;
    }

    // Request the fixed-tick tether owner to reel and settle the approach. UI observes the owner's
    // started/completed events for fade and screen presentation; it never moves the ship or line.
    bus.emit('drill:approachRequested', { asteroidId: rock.id, attachmentId: activeTether.id });
  }

  function drillGuidanceWreck() {
    const tid = state.player && state.player.targetId;
    if (tid != null) {
      const selected = state.entities && state.entities.get ? state.entities.get(tid) : null;
      if (selected && selected.alive) {
        const interaction = interactionProfileForEntity(selected);
        if (interaction.salvageable) return selected;
        if (interaction.drillable) return null;
      }
    }
    for (const line of playerDrillLines(state)) {
      const attached = state.entities && state.entities.get ? state.entities.get(line.targetId) : null;
      if (attached && attached.alive && interactionProfileForEntity(attached).salvageable) return attached;
    }
    return null;
  }

  // V2 §6 / M3: claim the nearest claimable body POI in range, or — if the player is near an
  // already-claimed body — open the Base screen to build modules / teleport. Bails with a toast
  // if no claimable POI is nearby.
  function openClaimedBase(body, opts = {}) {
    if (!body || !body.id) {
      bus.emit('toast', { text: 'Claim record not ready — try again in a moment', kind: 'warn', ttl: 3 });
      return true;
    }
    if (!state.ui) state.ui = {};
    state.ui.pendingClaimBodyId = body.id;
    if (screenManager.hasScreen && !screenManager.hasScreen('base')) {
      bus.emit('toast', { text: 'Base screen is still loading. Try again in a moment', kind: 'info', ttl: 3 });
      return true;
    }
    screenManager.pushScreen('base');
    if (opts.audio !== false) bus.emit('audio:cue', { id: 'ui_open' });
    return true;
  }

  function claimOrOpenBase() {
    const claimsSys = ctx.registry && ctx.registry.get('claims');
    if (!claimsSys) return false;
    const player = state.entities && state.entities.get ? state.entities.get(state.playerId) : null;
    if (!player || !player.pos) return false;
    const RANGE = 220;
    // find claimable POI entities in range
    let nearest = null, bestD = RANGE * RANGE;
    for (const e of state.entityList || []) {
      if (!e || !e.alive || !e.data || !e.data.poi || !e.data.claimable || !e.pos) continue;
      const d = (e.pos.x - player.pos.x) ** 2 + (e.pos.z - player.pos.z) ** 2;
      if (d < bestD) { bestD = d; nearest = e; }
    }
    if (!nearest) return false;
    const poiDef = {
      id: nearest.data.poiId,
      name: nearest.data.name,
      size: nearest.data.size || 'M',
      pos: { x: nearest.pos.x, z: nearest.pos.z },
    };
    // already claimed? open the Base screen for it
    if (claimsSys.isClaimed(poiDef.id)) {
      return openClaimedBase(claimsSys.list().find((b) => b.poiId === poiDef.id));
    }
    // claim it (the system validates credits + emits feedback)
    const claimed = claimsSys.claim(poiDef);
    if (claimed && typeof claimed.then === 'function') {
      // Worker lane: the rpc resolves to the new body row (or null on refusal).
      claimed.then((body) => {
        if (body) openClaimedBase(body, { audio: false });
      });
      return true;
    }
    if (claimed) {
      return openClaimedBase(claimsSys.list().find((b) => b.poiId === poiDef.id), { audio: false });
    }
    return true;
  }

  // Emit the intent only; uiRoot's dock:undocked handler owns clearing ui.docked and popping
  // the station hub (single owner of the dock→HUD transition, avoids a double-pop).
  function undock() {
    if (isUiInteractionFenced(state)) return;
    if (!(state.ui && state.ui.docked)) { screenManager.popScreen(); return; }
    bus.emit('dock:undocked', {});
  }

  // mouse-wheel / trackpad zoom passthrough (only in flight, not over a modal).
  // The wheel over a scrollable flight overlay (comms backlog, cargo list) scrolls that pane —
  // it must not also drive the camera zoom beneath it.
  function wheelTargetScrolls(target) {
    for (let node = target; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
      if (!(node.scrollHeight > node.clientHeight + 1)) continue;
      const oy = typeof getComputedStyle === 'function' ? getComputedStyle(node).overflowY : node.style && node.style.overflowY;
      if (oy === 'auto' || oy === 'scroll' || oy === 'overlay') return true;
    }
    return false;
  }

  function onWheel(ev) {
    // Chrome/Electron reports a trackpad pinch as a Ctrl/Cmd-modified wheel. Cancel the browser's
    // page-zoom default before the mode gates so the DOM HUD stays at its fixed viewport scale.
    noteDevice('kbm');
    const isPinch = !!(ev.ctrlKey || ev.metaKey);
    if (isPinch && typeof ev.preventDefault === 'function') ev.preventDefault();
    if (isUiInteractionFenced(state) || screenManager.isOpen() || (state.ui && state.ui.docked) || state.mode !== 'flight') return;
    if (!isPinch && wheelTargetScrolls(ev.target)) return;
    if (trackpad && isChaseFlight(state) && trackpad.wheel(ev, wallNowMs())) return true;

    // Chrome turns Shift+wheel sideways, and Shift is Boost: read it as the same roll.
    const dy = Number(ev.deltaY) || (ev.shiftKey ? Number(ev.deltaX) : 0) || 0;
    if (dy === 0) return;
    // With something on the Rope the wheel is the winch. Ctrl+wheel (or a pinch) still zooms.
    if (!isPinch && state.player?.tether?.active) {
      const steps = Math.abs(dy) / (ev.deltaMode === 1 ? 3 : ev.deltaMode === 2 ? 1 : 100);
      if (sendWheelVerb(ctx, { action: dy < 0 ? 'reelIn' : 'reelOut', phase: 'notch', steps })) return;
    }

    let delta = 0;
    if (isPinch) {
      // Proportional smooth zoom for trackpad pinch/expand gestures. Exponential in the
      // wheel delta so the feel matches the per-notch multiplicative step below: equal
      // finger travel always buys the same zoom ratio, and small deltas stay precise.
      const clampedY = Math.max(-100, Math.min(100, dy));
      const currentPinchZoom = (state.camera && state.camera.zoom) || 144;
      delta = currentPinchZoom * (Math.exp(clampedY * 0.002) - 1);
    } else {
      // Multiplicative step zoom for mouse wheel notch / 2-finger scroll: each notch is
      // the same zoom RATIO (~15%) anywhere in the band, the StarCraft contract. The old
      // linear max(16, 8%) step felt stiff far out and jumpy close in, then spent ~1s
      // easing through ZOOM_LERP — that double lag was the molasses.
      const currentZoom = (state.camera && state.camera.zoom) || 144;
      const factor = dy > 0 ? 1.15 : 1 / 1.15;
      delta = currentZoom * (factor - 1);
    }
    if (delta !== 0) {
      bus.emit('camera:zoom', { delta });
    }
  }

  // The blue pointer stays under the hand. The leash only asks selection to let go.
  const leash = createPointerLeash();
  const markScreen = {};
  let leashTarget = null, leashLife, mark, handX, handY, primaryHere = false;
  function clearLeash() {
    resetPointerLeash(leash);
    leashTarget = null;
    mark = handX = handY = undefined;
    const lean = state.render?.pointerLeash;
    if (lean) { lean.x = 0; lean.y = 0; }
  }
  function leashLive() {
    const p = state.player;
    if (pads.blurred || state.mode !== 'flight' || state.paused || state.timeScale === 0 || state.ui?.docked || state.input?.blocked
      || p?.alive === false || p?.targetId == null || p.telekinesis?.phase === 'aim' || state.input?.autoFire
      || isUiInteractionFenced(state) || isConfirmOpen() || screenManager?.isOpen?.()) {
      if (leashTarget != null) clearLeash();
      return false;
    }
    const life = state.entities?.get?.(p.targetId)?.occupantGeneration
      ?? (p.aimLead?.targetId === p.targetId ? p.aimLead.targetGeneration : null);
    if (leashTarget !== p.targetId || leashLife !== life) {
      clearLeash();
      leashTarget = p.targetId;
      leashLife = life;
    }
    return true;
  }
  function lockOnGlass() {
    // Reuse the same drawn pose as the selection ring, including a native Swarm row.
    // A fast mouse can report many times between two pictures.
    if (mark !== undefined) return mark;
    const pos = ctx.helpers?.worldToScreen && selectionSigilDrawn(state);
    const screen = pos?.id === leashTarget && ctx.helpers.worldToScreen(pos, markScreen);
    mark = screen?.onScreen ? screen : null;
    return mark;
  }
  function onLeashPointer(ev) {
    if (ev.type !== 'mousemove' || isTouchPointer(ev) || !leashLive() || leash.broken) return;
    const held = !!(ev.buttons & 1);
    // Ignore the entry jump if the press came from outside. Subsequent movement
    // is the pilot steering, including while the trigger stays down.
    const entering = held && !primaryHere && !state.input?.fire;
    primaryHere = held;
    const absolute = !document.pointerLockElement && Number.isFinite(ev.clientX) && Number.isFinite(ev.clientY);
    const dx = absolute && handX != null ? ev.clientX - handX : ev.movementX || 0;
    const dy = absolute && handY != null ? ev.clientY - handY : ev.movementY || 0;
    handX = absolute ? ev.clientX : undefined;
    handY = absolute ? ev.clientY : undefined;
    if (entering || (!dx && !dy)) return;
    const target = absolute && lockOnGlass();
    const dir = movePointerLeash(leash, dx, dy, leashBreakPx(window.innerWidth || 0, window.innerHeight || 0),
      target ? handX - target.x : undefined, target ? handY - target.y : undefined);
    if (dir) bus.emit('ui:selectBreak', dir);
  }
  function cancelPointerGestures() {
    trackpad?.stop();
    primaryHere = false;
    clearLeash();
  }
  function tickLeash(dt) {
    mark = undefined;
    if (!leashLive()) return;
    const render = state.render;
    stepPointerLeash(leash, dt);
    if (!render) return;
    const lp = render.pointerLeash || (render.pointerLeash = { x: 0, y: 0, max: 0 });
    lp.x = leash.x; lp.y = leash.y;
    lp.max = leashBreakPx(window.innerWidth || 0, window.innerHeight || 0);
  }
  const clearGamepadFocus = (ev) => {
    document.documentElement.classList.remove('sf-gamepad-focus');
    // A pointerdown with pointerType 'touch' is the touch overlay/screen — the user's hand, not a
    // mouse; everything else on a pointer is the keyboard/mouse device class for prompt glyphs.
    noteDevice(ev && ev.pointerType === 'touch' ? 'touch' : 'kbm');
  };

  // The decision deck sits outside #hud (its own stage slot under #ui-root) and gets the same
  // guard: a deck button left focused by a mouse answer made every flight key, Tab included,
  // read as a UI command, so the next Tab locked nothing and W did not thrust.
  function flightDeckControl(t) {
    const deck = document.getElementById?.('sf-prompt-deck');
    if (!deck || !t || typeof deck.contains !== 'function' || !deck.contains(t)
        || typeof t.closest !== 'function') return null;
    const control = t.closest(flightControlSelector);
    return control && deck.contains(control) ? control : null;
  }

  // Mouse activation of a flight-HUD widget must not move keyboard focus onto it. Once it does,
  // held W repeats target that widget and the sim input gate reads them as UI commands, so the
  // ship silently falls to zero thrust while the key is still physically down. Keyboard users
  // still enter the same controls deliberately with the HUD-focus shortcut; click activation is
  // unaffected because preventing mouse default only suppresses focus/text selection.
  const preventFlightHudMouseFocus = (ev) => {
    if (state.mode !== 'flight' || screenManager.isOpen() || ev.button !== 0) return;
    const control = flightHudControl(ev.target) || flightDeckControl(ev.target);
    if (control && !isTextEntryTarget(control)) ev.preventDefault();
  };

  // A click of the mouse wheel is the view key under the hand that is already on the mouse.
  const switchViewOnWheelClick = (ev) => {
    if (ev.button !== 1 || ev.pointerType === 'touch' || state.mode !== 'flight' || state.input?.blocked
      || state.ui?.fieldBuildActive || screenManager.isOpen() || isConfirmOpen() || isTextEntryTarget(ev.target)) return;
    ev.preventDefault();
    bus.emit('race:toggleView', { source: 'mouse' });
  };

  const getScreenId = () => isConfirmOpen() ? 'confirm'
    : topScreenId(state) || screenManager.top?.() || (screenManager.isOpen() ? 'modal' : null);
  const disposeCapture = registerScreenHandler({
    getScreenId,
    onKeyCapture(ev) {
      if (isUiInteractionFenced(state)) onBlackoutKeyDown(ev);
      else onFlightHudFocusKeyDown(ev);
    },
    onKeyDown, onWheel,
    onFocusIn: onFlightHudFocusIn,
    onResize: onFlightHudResize,
    onFocus() { if (!nativeFocus) pads.focus(); },
    onBlur() {
      cancelPointerGestures();
      if (!nativeFocus) onPadBlur();
    },
    onMouseMove: onLeashPointer,
    onPointerCancel: cancelPointerGestures,
    onPointerCapture(ev, type) {
      if (isUiInteractionFenced(state)) return onBlackoutPointerEvent(ev);
      if ((type === 'mousedown' || type === 'mouseup') && ev.button === 0 && !isTouchPointer(ev)) {
        primaryHere = type === 'mousedown';
      }
      if (type === 'pointerdown') clearGamepadFocus(ev);
      if (type === 'mousedown') { preventFlightHudMouseFocus(ev); switchViewOnWheelClick(ev); }
    },
  });

  const stopWatchingPads = pads.watchConnections();
  if (stopWatchingPads) unsubscribers.push(stopWatchingPads);

  // let other modules (uiRoot Undock button) trigger an undock
  unsubscribers.push(bus.on('ui:undock', undock));
  unsubscribers.push(bus.on('touch:uiAction', ({ action } = {}) => { routeTouchUiAction(action); }));
  if (gp && ctx.simLane !== 'worker') {
    unsubscribers.push(bus.on('gamepad:disconnected', () => { padDisconnectPending = true; }));
  }

  // ---- gamepad UI layer -----------------------------------------------------

  function getGamepadConfig() {
    return (state.settings && state.settings.controls && state.settings.controls.gamepad) || {};
  }

  function pauseForLostGamepad() {
    const render = state.render;
    if (state.mode !== 'flight' || state.paused || state.timeScale <= 0 || getGamepadConfig().enabled === false
      || screenManager.isOpen() || isConfirmOpen() || isUiInteractionFenced(state) || shouldFreezeFlightSubmit(state)
      || getLoadSession(render)?.veil.holdsSim || render?.contextLost || render?.contextRecovery?.pending
      || render?.contextRecovery?.simPaused || state.entities?.get?.(state.playerId)?.alive !== true) return false;
    screenManager.pushScreen('pause');
    bus.emit('audio:cue', { id: 'ui_open' });
    return true;
  }

  function activeScreenEl() {
    const screensRoot = document.getElementById('screens');
    if (!screensRoot) return null;
    const top = screenManager.top ? screenManager.top() : null;
    if (top) {
      const owned = screensRoot.querySelector(`[data-screen="${top}"]`);
      if (owned && owned.style.display !== 'none') return owned;
    }
    for (const el of screensRoot.querySelectorAll('[data-screen]')) {
      if (el.style.display !== 'none') return el;
    }
    return null;
  }

  function stationTabButtons() {
    const root = activeScreenEl();
    if (!root || root.dataset.screen !== 'station') return [];
    return Array.from(root.querySelectorAll('[role="tab"][data-nav], [role="tab"][data-tab], .st-rail [data-tab]')).filter((el) => {
      if (!el || el.disabled) return false;
      let p = el;
      while (p && p !== root) {
        if (p.style && p.style.display === 'none') return false;
        p = p.parentNode;
      }
      return true;
    });
  }

  function clickStationTab(btn) {
    if (!btn || btn.disabled) return false;
    if (typeof btn.click === 'function') btn.click();
    else if (typeof MouseEvent !== 'undefined') btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    else return false;
    try { btn.focus(); } catch (e) {}
    return true;
  }

  function cycleStationTab(dir) {
    const tabs = stationTabButtons();
    if (!tabs.length) return false;
    let idx = tabs.findIndex((el) => el.classList && el.classList.contains('active'));
    if (idx < 0) idx = tabs.findIndex((el) => el.getAttribute('aria-selected') === 'true');
    if (idx < 0) idx = 0;
    const next = (idx + dir + tabs.length) % tabs.length;
    return clickStationTab(tabs[next]);
  }

  function moveFocus(dir, root = activeScreenEl(), items = listGamepadFocusables(root)) {
    if (!items.length) return;
    const active = document.activeElement;
    document.documentElement.classList.add('sf-gamepad-focus');
    // The Bench attaches the same step to the offer and both arrow buttons.
    // An unaffordable offer can still be browsed. Only Accept may spend.
    if ((dir === 'left' || dir === 'right') && typeof active?._step === 'function' && root?.contains(active)) {
      active._step(dir === 'right' ? 1 : -1);
      return;
    }
    // Tabs use roving tabindex, so inactive siblings are intentionally absent from `items`.
    // When a pad moves horizontally from a tab, traverse its tablist directly and activate the
    // destination; this matches keyboard ArrowLeft/ArrowRight behavior and keeps focus visible.
    if ((dir === 'left' || dir === 'right') && active && active.getAttribute('role') === 'tab') {
      const tablist = active.closest('[role="tablist"]');
      const tabs = tablist ? Array.from(tablist.querySelectorAll('[role="tab"]')).filter((el) => !el.disabled) : [];
      const tabIndex = tabs.indexOf(active);
      if (tabIndex >= 0 && tabs.length) {
        const delta = dir === 'left' ? -1 : 1;
        const nextTab = tabs[(tabIndex + delta + tabs.length) % tabs.length];
        try { nextTab.focus(); } catch (e) {}
        if (typeof nextTab.click === 'function') nextTab.click();
        return;
      }
    }
    // A roving group (a kit listbox, a vertical tablist) keeps its inactive rows at tabindex -1,
    // which spatial targeting cannot see — a pad could enter such a ladder but never walk it.
    // Hand the press to the group's own arrow handling, exactly as the keyboard gets it; if the
    // group moved focus the press is spent, otherwise spatial targeting carries on below.
    // A widget with its own spatial arrows (the achievements orbit: left/right turn a ring, up/down
    // step rings) opts in with data-pad-owns-arrows, so the pad walks it the way the keys do rather
    // than by screen geometry, which strands medals on a radial layout.
    if (active && typeof KeyboardEvent === 'function' && active.closest('[role="listbox"], [role="radiogroup"], [role="tablist"], [data-pad-owns-arrows="true"]')) {
      const arrow = dir === 'left' ? 'ArrowLeft' : dir === 'right' ? 'ArrowRight' : dir === 'up' ? 'ArrowUp' : 'ArrowDown';
      const before = active;
      const keyEvent = new KeyboardEvent('keydown', { key: arrow, code: arrow, bubbles: true, cancelable: true });
      active.dispatchEvent(keyEvent);
      // Only a widget that opts in keeps the arrow: the kit's roving lists prevent it at their ends too,
      // and the pad must still leave those lists by spatial targeting.
      if (keyEvent.defaultPrevented && active.closest('[data-pad-owns-arrows="true"]')) return;
      const landed = document.activeElement;
      if (landed && landed !== before && (!root || root.contains(landed))) return;
    }
    if (!items.includes(active)) {
      try { items[0].focus(); } catch (e) {}
      return;
    }
    // A focused native slider or dropdown owns Left/Right; Up/Down still walk away from it.
    if ((dir === 'left' || dir === 'right') && padValueControlKind(active)) {
      const slot = items.indexOf(active);
      if (stepPadValueControl(active, dir)) {
        // The change handler may rebuild the pane (Language, hardware preset). Keep the pad's place
        // instead of letting the next press fall back to the first control on the screen.
        if (root && typeof root.contains === 'function' && !root.contains(active)) {
          const fresh = listGamepadFocusables(root);
          const keep = fresh[Math.min(slot, fresh.length - 1)];
          if (keep) { try { keep.focus(); } catch (e) {} }
        }
        return;
      }
      // At its limit the press is spent, so a slider scrubbed to its end never flings the highlight
      // across the screen; only a control sharing this row (a compound row) may take it.
      const mate = spatialFocusTarget(items.filter((el) => el === active || sharesRow(active, el)), active, dir);
      if (mate) { try { mate.focus(); } catch (e) {} }
      return;
    }
    const next = padFocusTarget(items, active, dir);
    if (next) { try { next.focus(); } catch (e) {} }
  }

  // CONTROLLER-1: the right stick scrolls. Prefer the focused control's own scrollable pane (a long
  // station list, the bag, a settings column); fall back to the active screen. The left stick still
  // moves focus, so the two sticks never do the same job.
  function padScrollHost(root) {
    const active = document.activeElement;
    const scrollable = (el) => {
      if (!el || !(el.scrollHeight > (el.clientHeight || 0) + 4)) return false;
      const view = el.ownerDocument && el.ownerDocument.defaultView;
      const style = view && typeof view.getComputedStyle === 'function' ? view.getComputedStyle(el) : null;
      return !style || /(auto|scroll)/.test(style.overflowY || '');
    };
    for (let el = active; el && el !== root && el !== document.body; el = el.parentElement || el.parentNode) {
      if (scrollable(el)) return el;
    }
    if (scrollable(root)) return root;
    const screens = document.getElementById('screens');
    if (scrollable(screens)) return screens;
    return null;
  }

  function scrollFocusedPane(amount, root, dt) {
    if (!amount) { _padScroll.t = 0; _padScroll.last = null; return false; }
    _padScroll.t += Math.max(0, Number(dt) || 0);
    if (_padScroll.last == null) _padScroll.last = 0;
    if (_padScroll.t < (_padScroll.last ? PAD_SCROLL_INTERVAL_S : 0)) return false;
    _padScroll.t = 0;
    _padScroll.last = 1;
    const host = padScrollHost(root ?? activeScreenEl());
    if (!host) return false;
    const before = host.scrollTop;
    host.scrollTop = before + (amount > 0 ? PAD_SCROLL_STEP_PX : -PAD_SCROLL_STEP_PX);
    return host.scrollTop !== before;
  }

  function activateFocused(root = activeScreenEl()) {
    const active = document.activeElement;
    // The screen manager can focus the plate itself before its buttons mount.
    // In that case A still belongs to the declared primary (Again / Keep going).
    const target = (active && root && active !== root && root.contains(active))
      ? active
      : (root && typeof root.querySelector === 'function' ? root.querySelector('[data-pad-primary="true"]') : null);
    if (!target) return;
    document.documentElement.classList.add('sf-gamepad-focus');
    if (typeof target.click === 'function') target.click();
    else {
      target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
    }
  }

  function touchActionPressed(name) {
    const tp = ctx.touch;
    return !!(tp && tp.isConnected && tp.isConnected() && tp.actions && tp.actions[name] && tp.actions[name].pressed);
  }

  function openScreenFromTouch(id) {
    screenManager.pushScreen(id);
    bus.emit('audio:cue', { id: 'ui_open' });
  }

  function openMapFromTouch(focus) {
    openGalaxyMap({ state, bus, screenManager }, { focus, source: 'touch' });
    bus.emit('audio:cue', { id: 'ui_open' });
  }

  function handleTouchUi() {
    if (isUiInteractionFenced(state) || isConfirmOpen()) return;
    if (touchActionPressed('dock')) { routeTouchUiAction('dock'); return; }
    if (touchActionPressed('missionLog')) { routeTouchUiAction('missionLog'); return; }
    if (touchActionPressed('localmap')) { routeTouchUiAction('localmap'); return; }
    if (touchActionPressed('starmap')) { routeTouchUiAction('starmap'); }
    if (touchActionPressed('pause')) { routeTouchUiAction('pause'); }
  }

  function routeTouchUiAction(action) {
    if (isUiInteractionFenced(state) || isConfirmOpen()) return false;
    const top = screenManager.top ? screenManager.top() : null;
    if (screenManager.isOpen()) {
      if (action === 'pause' && top === 'pause') {
        screenManager.popScreen();
        bus.emit('audio:cue', { id: 'ui_back' });
        return true;
      }
      if ((action === 'starmap' || action === 'localmap') && isMapScreenId(top)) {
        screenManager.popScreen();
        bus.emit('audio:cue', { id: 'ui_back' });
        return true;
      }
      return false;
    }
    if (state.mode !== 'flight') return false;
    if (action === 'dock') {
      if (doFlightInteract()) return true;
      bus.emit('toast', { text: 'No dock prompt active', kind: 'info', ttl: 2 });
      return false;
    }
    // Touch shares the keyboard's interface gate, including navigation during combat.
    if (!contextUiAllowed(state, action)) return false;
    if (action === 'drill') {
      if (isSwarmControls(state) || selectedWorldSiteTarget(state)) return false;
      openDrill();
      return true;
    }
    if (action === 'missionLog') { openScreenFromTouch('missionLog'); return true; }
    // Touch Local / Star keep product labels on the overlay but open the unified map with focus.
    if (action === 'localmap') { openMapFromTouch(MAP_FOCUS.LOCAL); return true; }
    if (action === 'starmap') { openMapFromTouch(MAP_FOCUS.GALAXY); return true; }
    if (action === 'pause') { openScreenFromTouch('pause'); return true; }
    return false;
  }

  function handleGamepadUi(dt) {
    const cfg = gp?.isConnected() ? getGamepadConfig() : null;
    if (!cfg || cfg.enabled === false) {
      cancelPadVerbs();
      if (gp?.deviceLostThisFrame) feedFocusedHold(document.activeElement, null, 0);
      return;
    }
    // PQ-164.01: while Settings captures a pad rebind, buttons route to the capture handler and
    // nowhere else — gamepad.js keeps gp.actions inert under captureMode, so the sim merge and
    // the UI navigation below both stay quiet for the duration.
    const captureHandler = typeof getGamepadCaptureHandler === 'function' ? getGamepadCaptureHandler() : null;
    gp.captureMode = !!captureHandler;
    if (captureHandler) {
      cancelPadVerbs();
      const presses = typeof gp.drainButtonPresses === 'function' ? gp.drainButtonPresses() : [];
      resetPadNavigation();
      // Solo bindings arrive on release. Let the listening row preview
      // the current hold without changing the button or chord stream.
      if (!presses.length) captureHandler.onHold?.(gp, dt);
      for (const name of presses) {
        try { captureHandler(name); } catch (e) { dedupError('uiInput.pad-capture', '[uiInput] pad capture error:', e); }
      }
      return;
    }
    if (typeof gp.drainButtonPresses === 'function') gp.drainButtonPresses();
    if (isUiInteractionFenced(state)) {
      cancelPadVerbs();
      resetPadNavigation();
      return;
    }

    const modalOpen = screenManager.isOpen();
    const top = modalOpen && screenManager.top ? screenManager.top() : null;
    const def = modalOpen && screenManager.getActiveScreenDef?.();
    if (padVerbOwner && padVerbOwner !== def) cancelPadVerbs();
    // CONTROLLER-1: a screen opened on the pad shows its focus ring at once, before the first
    // D-pad move — the same class the ring is keyed on. A keyboard user on a pad-connected
    // machine never sees it because the prompt device is the arbiter.
    if (modalOpen && getPromptDevice() === 'gamepad') {
      const focus = document.documentElement.classList;
      if (!focus.contains?.('sf-gamepad-focus')) focus.add('sf-gamepad-focus');
    }

    const rawPad = gp.rawPad;
    if (!rawPad) cancelPadVerbs();
    // The launch and runtime failure presenters both mount inside the boot overlay.
    const confirming = isConfirmOpen();
    const launchFailed = !confirming && document.getElementById?.('boot-overlay')?.querySelector?.('.sf-launch-failed');
    const popup = !confirming && (launchFailed || openPadDialog(ctx));
    const promptDeck = getPromptDeck();
    // Ordinary flight has no navigation owner. Leave the pilot's stick with the helm.
    if (modalOpen || confirming || popup || state.ui?.commsBacklogOpen || state.ui?.cargoPanelOpen || promptDeck?.size) {
      const dz = typeof cfg.deadzone === 'number' ? cfg.deadzone : 0.12;
      navNow = menuDirection(rawPad?.buttons, gp.axes.leftX, gp.axes.leftY, dz);
    }

    // A shared confirm owns the whole pad grammar while it is up: A clicks the focused
    // key, B cancels, and D-pad/stick moves focus between Cancel and the verb — a danger
    // dialog defaults to Cancel, so without nav a pad could never accept one.
    if (confirming) {
      cancelPadVerbs();
      if (gp.actions.cancel?.pressed) { confirmGamepadCancel(); return; }
      const holding = feedFocusedHold(document.activeElement, gp.actions.accept, dt);
      if (!holding && gp.actions.accept?.pressed) confirmGamepadAccept();
      for (const d of directions) {
        if (directionStep(d)) confirmGamepadNav(d);
      }
      return;
    }

    // A popup owns Back and navigation ahead of the screen (or flight)
    // underneath it. Use the same focus graph as screens and native buttons.
    if (popup) {
      cancelPadVerbs();
      if (gp.actions.cancel?.pressed) {
        if (popup === ctx.entityLinks?.padDialog) ctx.entityLinks.close();
        else if (popup === ctx.globalFind?.padDialog) ctx.globalFind.close();
        else popup.querySelector('[data-pad-back]')?.click();
        return;
      }
      if (gp.actions.accept?.pressed) { activateFocused(popup); return; }
      for (const dir of directions) {
        if (directionStep(dir)) moveFocus(dir, popup);
      }
      if (gp.axes.rightY) scrollFocusedPane(gp.axes.rightY, popup, dt);
      return;
    }

    // Flight decision deck (promptDeck) owns the pad while a decision is live — ONE gamepad
    // grammar consumed here, replacing the per-card polls that double-fired one press across two
    // cards and hijacked cycleTarget as a card verb. A/B choose; d-pad/stick up-down moves the
    // highlight. Nothing below (dock, map, cycleTarget) may fire through a live decision.
    // A modal screen above the deck keeps input (the decision is hidden under it anyway).
    // The radio log lives outside the screen stack, so without this seat the pad fell through
    // to flight input (B shoved, the stick steered) while the log was up. B closes it, A
    // presses the focused control, left/right walk its buttons, up/down scrolls the messages.
    if (!modalOpen && state.ui?.commsBacklogOpen) {
      if (gp.actions.cancel?.pressed) {
        bus.emit('ui:closeComms');
        resetPadNavigation();
        return;
      }
      const backlogEl = document.querySelector('#sf-comm-backlog');
      if (gp.actions.accept?.pressed) {
        activateFocused(backlogEl);
        bus.emit('ui:confirm', {});
      }
      const backlogList = backlogEl?.querySelector?.('.sf-comm-backlog__list');
      for (const dir of directions) {
        const vertical = dir === 'up' || dir === 'down';
        if (!directionStep(dir, vertical ? dt : null)) continue;
        if (vertical) {
          if (backlogList) {
            const beforeTop = backlogList.scrollTop;
            backlogList.scrollTop = beforeTop + (dir === 'down' ? PAD_SCROLL_STEP_PX : -PAD_SCROLL_STEP_PX);
            if (backlogList.scrollTop !== beforeTop) {
              bus.emit('audio:cue', { id: 'hover' });
            }
          }
        } else {
          moveFocus(dir, backlogEl);
          bus.emit('audio:cue', { id: 'hover' });
        }
      }
      return;
    }

    const cargoPanel = !modalOpen && state.ui?.cargoPanelOpen
      ? document.querySelector('#hud .sf-bag.is-open, #hud .sf-cargo-panel.open') : null;
    if (cargoPanel) {
      if (gp.actions.cancel?.pressed) {
        bus.emit('ui:closeCargo');
        return;
      }
      if (gp.actions.cargo?.pressed) {
        bus.emit('ui:toggleCargo');
        return;
      }
      const deck = promptDeck?.el && !promptDeck.el.hidden ? promptDeck.el : null;
      const active = document.activeElement;
      const root = deck?.contains(active) ? deck : cargoPanel;
      if (gp.actions.accept?.pressed) {
        activateFocused(root);
        bus.emit('ui:confirm', {});
      }
      for (const dir of directions) {
        if (directionStep(dir)) {
          moveFocus(dir, root, [...listGamepadFocusables(cargoPanel), ...listGamepadFocusables(deck)]);
          bus.emit('audio:cue', { id: 'hover' });
        }
      }
      return;
    }
    if (!modalOpen && promptDeck && promptDeck.size > 0 && promptDeck.gamepadCapture(gp.actions)) {
      let deckNav = false;
      for (const d of directions) {
        if (directionStep(d) && (d === 'up' || d === 'down')) {
          deckNav = promptDeck.gamepadNav(d) || deckNav;
        }
      }
      if (deckNav) bus.emit('audio:cue', { id: 'hover' });
      return;
    }

    if (modalOpen) {
      if (def && def.id === 'station') {
        if (gp.actions.tabPrev && gp.actions.tabPrev.pressed && cycleStationTab(-1)) {
          bus.emit('audio:cue', { id: 'hover' });
          return;
        }
        if (gp.actions.tabNext && gp.actions.tabNext.pressed && cycleStationTab(1)) {
          bus.emit('audio:cue', { id: 'hover' });
          return;
        }
      }

      // View/Select toggles the unified map closed when it (or a legacy map surface) is topmost.
      if (isMapScreenId(top) && gp.actions.map && gp.actions.map.pressed) {
        screenManager.popScreen();
        bus.emit('ui:cancel', {});
        bus.emit('audio:cue', { id: 'ui_back' });
        return;
      }

      if (def && typeof def.onChartPad === 'function' && rawPad) {
        const focused = padFocusInside(activeScreenEl());
        if (def.onChartPad(rawPad, dt, ctx, focused)) return;
      }

      // Accept / Cancel (A / B).
      const holding = feedFocusedHold(document.activeElement, gp.actions.cancel?.pressed ? null : gp.actions.accept, dt);
      if (!holding && gp.actions.accept?.pressed && !gp.actions.cancel?.pressed) {
        activateFocused();
        // The audio system voices ui:confirm itself; a second ui_confirm cue here played the
        // same sample twice on every pad accept.
        bus.emit('ui:confirm', {});
      }
      if (gp.actions.cancel && gp.actions.cancel.pressed) {
        cancelPadVerbs();
        const cabinetEntry = document.activeElement?.closest?.('.sf-cabinet-entry.is-pad-entry');
        if (cabinetEntry) {
          const skip = cabinetEntry.querySelector('.sf-cabinet-entry__skip');
          if (skip) { skip.click(); return; }
        }
        // Same refusal as keyboard Escape: a screen mid-gesture (a station door, a chart line)
        // backs out of that first. Station B on a door returns to the hub; B on the hub undocks.
        const lockedNow = !!(
          (screenManager.locked && screenManager.locked()) || (def && def.data && def.data.locked)
        );
        if (lockedNow && def?.onLockedBack) {
          def.onLockedBack(ctx);
          return;
        }
        if (!lockedNow && def && typeof def.onEscape === 'function') {
          try { if (def.onEscape(null, ctx) === true) return; }
          catch (e) { dedupError('uiInput.screen-escape', '[uiInput] screen onEscape error:', e); }
        }
        if (def && def.id === 'station') undock();
        else if (!lockedNow) screenManager.popScreen();
        bus.emit('ui:cancel', {});
        bus.emit('audio:cue', { id: 'ui_back' });
        return;
      }

      // Named pad verbs for screens that declare `onPadButton` (D30 refit footer): raw X/Y —
      // UI-layer buttons like the d-pad read above, so a screen can offer a tap verb and a
      // hold-to-fire verb without touching the flight action map or owning a timer.
      if (def && typeof def.onPadButton === 'function' && rawPad) {
        // Accept above can synchronously replace the screen or open a confirmation.
        if (screenManager.top?.() !== top || isConfirmOpen()) { cancelPadVerbs(); return; }
        padVerbOwner = def;
        for (const [name, idx] of [['x', 2], ['y', 3]]) {
          const down = !!(rawPad.buttons[idx] && rawPad.buttons[idx].pressed);
          const prev = _padVerb[name];
          if (!prev.ready) {
            prev.ready = !down;
            continue;
          }
          const heldFor = down && prev.held ? prev.heldFor + Math.min(0.1, Math.max(0, Number(dt) || 0)) : 0;
          const st = { held: down, pressed: down && !prev.held, released: !down && prev.held, heldFor };
          prev.held = down;
          prev.heldFor = heldFor;
          if (st.held || st.released) sendPadVerb(def, name, st);
        }
      }

      // CONTROLLER-1: the right stick scrolls the focused pane (right stick down = read on).
      scrollFocusedPane(gp.axes.rightY, null, dt);

      // Direction repeat handling.
      let moved = false;
      for (const d of directions) {
        if (!directionStep(d, dt)) continue;
        moveFocus(d);
        moved = true;
      }
      if (moved) {
        bus.emit('audio:cue', { id: 'hover' });
      }
    }

    // Global UI actions when no modal is open (mode must be flight).
    if (!modalOpen && state.mode === 'flight') {
      if (gp.actions.steeringView && gp.actions.steeringView.pressed
        && !state.ui?.docked && !state.input?.blocked && !state.render?.photoMode?.active
        && state.entities?.get?.(state.playerId)?.alive !== false) {
        bus.emit('race:toggleView', { source: 'gamepad' });
      }
      // The mine binding is free in Swarm. The pad owner still resolves
      // remaps and the LB + D-pad reel chord before this edge arrives.
      if (isSwarmControls(state) && state.run.practice && gp.actions.mine?.pressed) {
        bus.emit('ui:nextPracticeShip', {});
        return;
      }
      if (gp.actions.dock && gp.actions.dock.pressed) doFlightInteract();
      if (gp.actions.pause && gp.actions.pause.pressed) {
        screenManager.pushScreen('pause');
        bus.emit('audio:cue', { id: 'ui_open' });
      }
      if (gp.actions.map && gp.actions.map.pressed) {
        // CONTROLLER-1: View is the map in Adventure and the scoreboard in a live Swarm run.
        if (isSwarmControls(state)) {
          bus.emit('swarm:scoreboardToggle', {});
          bus.emit('audio:cue', { id: 'ui_open' });
        } else if (contextUiAllowed(state, 'map')) {
          openGalaxyMap({ state, bus, screenManager }, { focus: MAP_FOCUS.GALAXY, source: 'gamepad' });
          bus.emit('audio:cue', { id: 'ui_open' });
        }
      }
      if (gp.actions.cargo && gp.actions.cargo.pressed && contextUiAllowed(state, 'cargo')) {
        bus.emit('ui:toggleCargo');
      }
      if (gp.actions.codex && gp.actions.codex.pressed && contextUiAllowed(state, 'codex')) {
        screenManager.pushScreen('codex');
      }
    }

    // Start toggles pause even when the pause menu itself is open.
    if (top === 'pause' && gp.actions.pause && gp.actions.pause.pressed) {
      screenManager.popScreen();
      bus.emit('audio:cue', { id: 'ui_back' });
    }
  }

  function tick(dt) {
    if (disposed) return;
    const owner = getScreenId() || (state.ui?.cargoPanelOpen ? 'cargo'
      : state.ui?.commsBacklogOpen ? 'comms' : openPadDialog(ctx) ? 'dialog' : null);
    if (padOwner !== undefined && padOwner !== owner) {
      pads.handoff({ keepSticks: true });
      gp?._resetState?.();
      cancelPadHolds();
    }
    padOwner = owner;
    // A browser can deliver blur and never the matching focus. A focused document
    // is the proof, unless the desktop shell is the one reporting focus.
    if (pads.blurred && !nativeFocus && globalThis.document?.hasFocus?.() === true) pads.focus();
    const gesture = state.settings?.gameplay?.chaseTrackpad;
    if ((gesture === 'precision' || gesture === 'scroll') && !owner && !pads.blurred
        && state.mode === 'flight' && !state.paused && !state.input?.blocked && !state.ui?.docked
        && !isUiInteractionFenced(state) && state.player?.alive !== false && isChaseFlight(state)) {
      trackpad ??= createChaseTrackpad(sample => sendChaseStick(state, sample), globalThis.window?.spacefaceTrackpad,
        () => bus.emit('toast', { kind: 'info', text: 'Using two-finger scroll. Twist is unavailable on this device.' }));
      trackpad.tick(gesture, wallNowMs());
    } else if (trackpad) trackpad.stop();
    const snapshot = pads.poll();
    // The dev trace shortcut and URL opt into the same display as F3.
    if (state.frameTruth && state.frameTruth.overlayVisible !== !!hitchReadout) {
      showHitches(state.frameTruth.overlayVisible);
    }
    hitchReadout?.tick(dt);
    if (flightHudFocus) validateFlightHudFocus();
    tickLeash(dt);
    // Gesture capture must own the sample itself. Applying this after gp.tick commits the
    // first modifier as a solo press, and eats the first ordinary press after cancellation.
    if (gp) gp.captureMode = !!getGamepadCaptureHandler();
    // Main-lane flight shares its reducer with input.update. The presentation
    // lane reduces every page sample, including covered and paused frames.
    const modalOpen = !!(screenManager && screenManager.isOpen && screenManager.isOpen());
    const menusLive = state.mode !== 'flight' || state.timeScale === 0 || modalOpen
      || !!(state.ui && state.ui.docked);
    const generation = gp?.holdGeneration;
    if (gp && !pads.blurred && (menusLive || ctx.simLane === 'worker')) {
      gp.tick(dt, null, null, snapshot);
    }
    // The local flight sampler stops while docked. The station still has a comms strip.
    if (ctx.simLane !== 'worker' && state.ui?.docked) {
      captureCommsReplayPad(gp?.rawPad?.buttons, !!gp?.captureMode);
    }
    // The worker presentation pad samples hardware without emitting connection events. The
    // main lane instead latches the loss broadcast by its simulation-side input sampler.
    const padLost = ctx.simLane === 'worker' ? gp?.deviceLostThisFrame === true : padDisconnectPending;
    padDisconnectPending = false;
    if (padLost || generation !== gp?.holdGeneration) cancelPadHolds();
    if (!padLost && !pads.blurred) publishGamepad(gp?.rawPad ?? null);
    if (ctx.touch && menusLive) {
      ctx.touch.tick(dt);
    }
    // Presence is not a gesture. On loss keep the last live device's hints until
    // a real button or stick movement on the replacement takes them back.
    const padConnected = gp?.isConnected?.() === true;
    if (_padWasLive && !padConnected) _deviceOrder.gamepad = -1;
    _padWasLive = padConnected;
    // PQ-164.01: fold new pad/touch activity edges into the prompt-device order. When both moved
    // this frame, the shared input sequence decides which was truly later.
    const padSeq = gp && Number.isFinite(gp.lastActiveSeq) ? gp.lastActiveSeq : -1;
    const tp = ctx.touch;
    const touchSeq = tp && Number.isFinite(tp.lastActiveSeq) ? tp.lastActiveSeq : -1;
    const newPad = padConnected && padSeq >= 0 && padSeq !== _seenPadSeq;
    const newTouch = touchSeq >= 0 && touchSeq !== _seenTouchSeq;
    if (newTouch && (!newPad || touchSeq < padSeq)) noteDevice('touch');
    if (newPad) noteDevice('gamepad');
    if (newTouch && newPad && touchSeq >= padSeq) noteDevice('touch');
    _seenPadSeq = padSeq;
    _seenTouchSeq = touchSeq;
    syncPromptDevice();
    finishBerthRun();
    // The host samples through loading, including the callback that attempts
    // reveal. Consume edges without opening a menu behind the opaque shell.
    if (pads.blurred || state.render?.loadSession?.veil?.opaque) {
      cancelPadVerbs();
      gp?.drainButtonPresses?.();
      return;
    }
    if (padLost) {
      cancelPadVerbs();
      if (pauseForLostGamepad()) return;
    }
    handleTouchUi();
    handleGamepadUi(dt);
  }

  return {
    doDock, undock, tick,
    onShellFocus(focused) {
      nativeFocus = true;
      if (!focused) cancelPointerGestures();
      if (focused) pads.focus();
      else onPadBlur();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelPointerGestures();
      showHitches(false);
      cancelBiohazardDock();
      pads.handoff();
      gp?._resetState?.();
      cancelPadHolds();
      disposeCapture();
      for (const unsubscribe of unsubscribers.splice(0)) {
        try { unsubscribe(); } catch (_) {}
      }
    },
  };
}
