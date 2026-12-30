// Asteroid screen input controller — DRIVE / BUILD mode state machine.
// DRIVE delegates to the fixed-step drill input controller, which owns the surgical drive cadence
// (PQ-130.02 / design law §11.7): a tap seats exactly one cell, a hold past MOVE_HOLD_DELAY_S
// cruises one cell per beat, and a tap into rock is a bore bite. This layer's whole job is to make
// sure the *keyboard* never becomes a second, competing clock — OS auto-repeat keydowns are
// dropped on the floor here, and physical key state is tracked so releasing one of two held
// directions hands the rig to the other instead of stalling it.
// BUILD parks the rover and moves a cell cursor instead: the driving keys move it, and the act,
// remove and cycle commands work the palette. The whole build loop is reachable without a pointer.
//
// Every device speaks to press / release / command below. The keyboard table is miningControls.js;
// the pad and the touch buttons are miningPad.js and miningTouch.js.
//
// PQ-130.09: the build cursor now runs on the SAME clock discipline as the rig (law §11.7 / §6.7
// "placement is chess: deliberate, snapped"). It used to ride the OS key-repeat stream, so how far
// one press moved the cursor was a function of the player's keyboard settings — a hold shot it
// across the board in a burst, and a tap on a slow-repeat machine was indistinguishable from a
// hold. Now a press is exactly one cell, the first repeat cannot land before MOVE_HOLD_DELAY_S,
// and every cell after that arrives on the MOVE_CRUISE_INTERVAL_S beat driven by tick(dt).
import { createDrillInputController } from '../screens/drill.js';
import { DRILL_CONST } from '../../systems/drill.js';
import { resolveMiningControls } from './miningControls.js';

const { COLS, ROWS, MOVE_HOLD_DELAY_S, MOVE_CRUISE_INTERVAL_S } = DRILL_CONST;

export const MODES = Object.freeze({ DRIVE: 'drive', BUILD: 'build' });

/** The second half of arming a charge, in the words of the device in hand. */
export function chargeSetHint(controls) {
  return `— face the cut, then ${controls.label('charge')} again to set it. ${controls.label('back')} backs off.`;
}

// The charge quote the screen speaks at arm time: cost, what the blast banks, what it
// spills to a full hold, and the hazards in the cut — the numbers the preview already
// computed, never a second math pass. Null when there is nothing honest to quote. Pure:
// lives here so tests and the worker-lane screen path share one formatter.
export function chargeQuoteText(pv, controls = resolveMiningControls(null)) {
  if (!pv || !pv.ok) return null;
  // "6 iron", "2 silica": the count and the material, the way a miner says it. No unit word to
  // get wrong at one, no raw id on the glass.
  const oreWord = (id) => String(id || '').replace(/^cmdty_(ore_|gem_|crystal_|ice_|exotic_|gas_)?/, '').replace(/_/g, ' ');
  const list = (map) => Object.entries(map || {}).filter(([, q]) => q > 0)
    .map(([id, q]) => `${q} ${oreWord(id)}`).join(' · ');
  const parts = [`${pv.payloadLabel || 'Bore charge'} — ${pv.cost > 0 ? `${Number(pv.cost).toLocaleString('en-US')} cr` : 'from stock'}`];
  const banked = list(pv.yields);
  if (banked) parts.push(`banks ${banked}`);
  const spilled = list(pv.spill);
  if (spilled) parts.push(`spills ${spilled}`);
  const hazards = [];
  if (pv.selfDanger) hazards.push('backblast');
  if (pv.tierBlocked > 0) hazards.push(`${pv.tierBlocked} too hard`);
  if (pv.gasCount > 0) hazards.push(`${pv.gasCount} gas`);
  if (pv.structureSurvives) hazards.push('housing survives');
  if (hazards.length) parts.push(hazards.join(' · '));
  parts.push(chargeSetHint(controls));
  return parts.join(' ');
}

export function createAsteroidController({ drillSys, getDrillState, controlMap, hooks }) {
  const drive = createDrillInputController({ drillSys, getState: getDrillState });
  let controls = resolveMiningControls(controlMap);
  // What is holding each direction, in press order: key codes, the pad, touch arrows. Aliases stay
  // separate: releasing ArrowDown must not retire a still-held S, or manufacture another tap when
  // both mean the same direction.
  const pressedDirections = new Map();
  const heldDirection = () => [...pressedDirections.values()].pop() || null;
  // The build cursor's own clock. `cursorHold` is the direction currently earning repeats;
  // `cursorTimer` is the seconds still owed before the next cell may land.
  let cursorHold = null;
  let cursorTimer = 0;
  const state = {
    mode: MODES.DRIVE,
    cursor: { col: Math.floor(COLS / 2), row: 1 },
    paletteIndex: 0,
    dragPaint: null, // 'on' | 'off' while pointer-painting overlays
  };

  function stopCursorHold() {
    cursorHold = null;
    cursorTimer = 0;
  }

  function setMode(mode) {
    if (state.mode === mode) return false;
    state.mode = mode;
    stopCursorHold();
    pressedDirections.clear();
    drive.cancel();
    // The demolition verb belongs to DRIVE — a planted charge keeps cooking either way, but the
    // aim brackets must not fight the build palette's own marks.
    if (drillSys && typeof drillSys.disarmCharge === 'function') drillSys.disarmCharge();
    if (mode === MODES.BUILD) {
      const d = getDrillState();
      if (d && d.avatar) {
        state.cursor.col = Math.max(0, Math.min(COLS - 1, d.avatar.col));
        state.cursor.row = Math.max(0, Math.min(ROWS - 1, d.avatar.row));
      }
    } else {
      state.dragPaint = null;
    }
    if (hooks.onModeChanged) hooks.onModeChanged(mode);
    return true;
  }

  function moveCursor(dc, dr) {
    const col = Math.max(0, Math.min(COLS - 1, state.cursor.col + dc));
    const row = Math.max(0, Math.min(ROWS - 1, state.cursor.row + dr));
    const moved = col !== state.cursor.col || row !== state.cursor.row;
    state.cursor.col = col;
    state.cursor.row = row;
    if (hooks.onCursorMoved) hooks.onCursorMoved(state.cursor);
    return moved;
  }

  function stepCursor(direction) {
    const v = CURSOR_VECTORS[direction];
    if (!v) return false;
    return moveCursor(v[0], v[1]);
  }

  const CURSOR_VECTORS = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };

  /** A source starts holding a direction. One press is one cell; every beat after it is tick()'s. */
  function press(source, direction) {
    if (pressedDirections.has(source)) return;
    const previous = heldDirection();
    pressedDirections.set(source, direction);
    if (previous !== direction) steer(direction);
  }

  // A new direction is a new tap and earns its cruise from scratch, in either mode.
  function steer(direction) {
    if (state.mode === MODES.BUILD) {
      cursorHold = direction;
      cursorTimer = MOVE_HOLD_DELAY_S;
      stepCursor(direction);
    } else if (drive.press(direction) && hooks.onDriveStep) hooks.onDriveStep();
  }

  function release(source) {
    const direction = pressedDirections.get(source);
    if (!direction) return;
    const previous = heldDirection();
    pressedDirections.delete(source);
    const next = heldDirection();
    if (previous === next) return;
    // Two held, one let go: hand over to the one still held instead of stalling until a re-press.
    if (state.mode === MODES.BUILD) {
      stopCursorHold();
      if (next) { cursorHold = next; cursorTimer = MOVE_HOLD_DELAY_S; }
    } else if (drive.release(direction) && next) steer(next);
  }

  // What a command would do right now, or null when it has no meaning here. Asking changes
  // nothing except a palette pick, which is the same pick however often it is made.
  function actFor(name, arg) {
    const build = state.mode === MODES.BUILD;
    const armed = !build && !!getDrillState?.()?.chargeArmed;
    switch (name) {
      case 'back': // one layer per press: the aimed charge, then building, then the screen's own exit
        if (armed) return () => hooks.onChargeCancel?.();
        return build ? () => setMode(MODES.DRIVE) : null;
      case 'build': return () => setMode(build ? MODES.DRIVE : MODES.BUILD);
      // A number is an intent to build in EITHER mode (law §6.7). The hook answers false when no
      // palette key owns that index, and the press is left to whatever else wants it.
      case 'pick':
        if (!hooks.onSelectPalette || hooks.onSelectPalette(arg) === false) return null;
        return () => setMode(MODES.BUILD);
      case 'survey': return build ? null : () => hooks.onScan?.();
      case 'charge': return build ? null : () => hooks.onCharge?.();
      case 'prev':
        if (build) return () => hooks.onCyclePalette?.(-1);
        return armed ? () => hooks.onChargePayload?.() : null;
      case 'next': return build ? () => hooks.onCyclePalette?.(1) : null;
      case 'act':
        if (build) return () => hooks.onPlace?.(state.cursor);
        return armed ? () => hooks.onCharge?.() : null;
      case 'remove': return build ? () => hooks.onRemove?.(state.cursor) : null;
      case 'zoom': return () => hooks.onZoom?.();
      case 'lens': return () => hooks.onLens?.();
      default: return null;
    }
  }

  function command(name, arg) {
    const act = actFor(name, arg);
    if (!act) return false;
    act();
    return true;
  }

  function onKeyDown(ev) {
    const action = ev.code === 'Escape' ? { name: 'back' } : controls.actionFor(ev.code);
    if (!action) return false;
    // ev.repeat is the OS key-repeat stream. The press is still claimed, but only the first acts:
    // holds belong to the drill clock.
    if (action.name === 'move') {
      if (!ev.repeat) press(ev.code, action.arg);
    } else {
      if (ev.ctrlKey || ev.altKey || ev.metaKey) return false; // a browser or system chord
      const act = actFor(action.name, action.arg);
      if (!act) return false;
      if (!ev.repeat) act();
    }
    ev.preventDefault();
    return true;
  }

  function onKeyUp(ev) {
    if (controls.actionFor(ev.code)?.name !== 'move') return false;
    release(ev.code);
    ev.preventDefault();
    return true;
  }

  function cancel() {
    pressedDirections.clear();
    drive.cancel();
    stopCursorHold();
    state.dragPaint = null;
  }

  return {
    state,
    drive,
    setMode,
    moveCursor,
    press,
    release,
    command,
    onKeyDown,
    onKeyUp,
    get controls() { return controls; },
    /** Take the pilot's current keys. Anything held belongs to the old ones, so it is let go. */
    setControlMap(map) {
      cancel();
      controls = resolveMiningControls(map);
    },
    tick(dt) {
      if (state.mode === MODES.DRIVE) return drive.tick(dt);
      // Planning parks the controls, not the rig clock: cooling, capacitor recovery, bite
      // retirement and survey cooldown keep advancing through the same fixed-step owner.
      drive.tick(dt);
      if (!cursorHold) return false;
      cursorTimer -= dt;
      if (cursorTimer > 0) return false;
      // At most one cell per rendered frame, like the rig's bounded catch-up: a stalled frame must
      // never teleport the cursor several cells past the seat the player was aiming at.
      const moved = stepCursor(cursorHold);
      cursorTimer = MOVE_CRUISE_INTERVAL_S;
      if (!moved) stopCursorHold(); // pinned against an edge — stop burning beats
      return moved;
    },
    cancel,
  };
}
