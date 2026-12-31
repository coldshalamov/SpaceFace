// src/data/inputContexts.js — one short control set per place the player is.
//
// X5 generalises SWARM lane S5. S5 proved the mechanism (a pure predicate, an action allowlist,
// a stock-binding overlay after saved rebinds, a compact Help card, the same gate on the pad) but
// keyed it to a Swarm ruleset, so the rest of the game kept thirty-odd live keys. This module
// keys it to the CONTEXT instead:
//
//   swarm   — a live Swarm run (S5's exact set)
//   station — docked / a station screen is open (no flight verbs)
//   map     — the chart or local map is open (no flight verbs)
//   combat  — a hostile is targeted or the hull is low (the fight set, plus a low-hull flee)
//   flight  — everything else (the full Adventure set)
//
// Two gates, both pure:
//   contextActionAllowed — the SIM/input tick: may this flight verb drive the ship here?
//   contextUiAllowed     — the UI letter layer: may this interface key open its screen here?
// They differ deliberately. A docked pilot still has to be able to read "Travel burn — Shift+T"
// in Help (so `binding()` stays ungated for labels), and the UI owns Undock (`E`) on the station
// hub, which is never a flight verb.
//
// Pure. Data only; no imports from systems or ui. The Swarm table stays in swarmControls.js and is
// imported here, never copied. The map ids below mirror `src/ui/mapAuthority.js` (`isMapScreenId`);
// data cannot import ui, so the list is restated once, here.

import {
  isSwarmControls,
  SWARM_DEFAULT_BINDINGS,
  SWARM_FLIGHT_ACTIONS,
  SWARM_HELP_ROWS,
} from './swarmControls.js';

// Chart actions are shared by the screen and its device adapters.
export const CHART_KEYS = Object.freeze({
  arrowleft: 'panLeft', arrowright: 'panRight', arrowup: 'panUp', arrowdown: 'panDown',
  '+': 'zoomIn', '=': 'zoomIn', '-': 'zoomOut', '_': 'zoomOut',
  '[': 'previousMark', ']': 'nextMark', enter: 'select', escape: 'close',
});

// R17 (2026-11-20): "Nothing may steal keys 1–5 in flight." Decision cards, the hail panel and
// the comms / wingman radials answer on the five digits the powers never use: 6, 7, 8, 9, 0.
export const PROMPT_ANSWER_KEYS = Object.freeze(['6', '7', '8', '9', '0']);
/** Slot index (0-based) a key answers, or -1. Accepts KeyboardEvent.code or .key. */
export function promptAnswerSlot(key) {
  const m = /^(?:Digit|Numpad)?([0-9])$/.exec(String(key || ''));
  return m ? PROMPT_ANSWER_KEYS.indexOf(m[1]) : -1;
}
/** The keycap printed for an answer slot ('' past the last answer key). */
export function promptAnswerKey(slot) {
  return PROMPT_ANSWER_KEYS[slot] || '';
}

/** The one chart screen. */
export const MAP_CONTEXT_SCREEN_IDS = Object.freeze(['galaxyMap']);

// Every flight-owned action in the Adventure sim. Kept explicit so a new verb has to be admitted
// here deliberately; a typo or a retired action simply resolves to no binding.
export const FLIGHT_ACTIONS = Object.freeze([
  'forward', 'reverse', 'yawLeft', 'yawRight', 'strafeLeft', 'strafeRight', 'brake', 'boost',
  // FND-PLAY-BREAK-ROLL: the break roll is a fight verb in both doors (Swarm admits it via
  // SWARM_FLIGHT_ACTIONS in swarmControls.js).
  'breakRoll', 'breakLeft', 'breakRight',
  'fire', 'autoFire', 'countermeasure', 'bomb', 'reelIn', 'reelOut',
  'siteBeam', 'tether', 'pull', 'shove', 'pin', 'rig', 'scanPulse', 'cruise',
  'deployShieldPylon', 'deployBeacon', 'telekinesis', 'cloak', 'gyreSnare',
  'cycleBomb', 'jettisonLot', 'travelBurn', 'massline', 'contextWheel',
  // CONTROLLER-1 shift layer: LB+R3 / LB+L3 are the pad's Tab / Shift-Tab. The chords were
  // bound but never admitted here, so a pad pilot could not pick a target or an object.
  'cycleTarget', 'cycleObject',
  // R17: the planet-band skim scoop left key 5; it is its own labelled wheel slice.
  'scoop',
  // R17: the mining beam has a real key (G), held.
  'mine',
]);

// G18-02 context wheel, spoken roster. The visual slice copy is owned by `src/ui/contextWheel.js`
// (SLICES.label) — data cannot import ui, so the words are restated once, here. `verbBindingLabel`
// composes them into the player's real route: "<wheel key> (<slice>)", e.g. "Q (Counter)".
// When a slice is added, both this map and that SLICES entry move together.
export const CONTEXT_WHEEL_VERBS = Object.freeze({
  siteBeam: 'Site Beam',
  scoop: 'Scoop',
  cloak: 'Cloak',
  countermeasure: 'Counter',
  cycleBomb: 'Bomb type',
  autoFire: 'Auto-Aim',
  travelBurn: 'Travel Burn',
  cruise: 'Cruise',
  deployBeacon: 'Beacon',
  jettisonLot: 'Jettison',
  deployShieldPylon: 'Pylon',
  callIn: 'Call-in',
  drill: 'Rover',
  cargo: 'Cargo bag',
});

// The fight set: movement, the gun, the Line, the five powers, the defensive/utility verbs that
// matter in contact. Travel drive, autopilot, cruise and the other off-fight verbs are out —
// except the low-hull flee below (X5 #10): a pilot about to die may always light the long burn.
export const COMBAT_ACTIONS = Object.freeze([
  'forward', 'reverse', 'yawLeft', 'yawRight', 'strafeLeft', 'strafeRight', 'brake', 'boost',
  'breakRoll', 'breakLeft', 'breakRight',
  // Auto-Aim is a fight verb: it is on the wheel in flight, and the guns' lock it produces is
  // exactly the combat context, so a fight that hides it is the one place the pilot cannot undo
  // it. Swarm keeps its own set (swarmControls.js) and never admits autoFire.
  'fire', 'autoFire', 'countermeasure', 'bomb', 'reelIn', 'reelOut', 'massline', 'tether',
  'pull', 'shove', 'pin', 'rig', 'scanPulse', 'telekinesis', 'cloak', 'gyreSnare',
  'cycleBomb', 'jettisonLot', 'deployShieldPylon', 'contextWheel', 'scoop',
  // CONTROLLER-1: the pad's Tab / Shift-Tab stay live in a fight — picking the next hostile
  // or the rock to throw is exactly what a fight needs.
  'cycleTarget', 'cycleObject',
]);

/** A pilot under this hull fraction is in the fight whether or not they have a lock. */
export const LOW_HULL_FRACTION = 0.25;

const FLIGHT_SET = new Set(FLIGHT_ACTIONS);
const COMBAT_SET = new Set(COMBAT_ACTIONS);
const SWARM_SET = new Set(SWARM_FLIGHT_ACTIONS);
const MAP_SCREEN_SET = new Set(MAP_CONTEXT_SCREEN_IDS);

function playerEntity(state) {
  return state && state.entities && typeof state.entities.get === 'function' && state.playerId != null
    ? state.entities.get(state.playerId)
    : null;
}

/** The hull is low enough that survival, not the objective, is the current task. */
export function isLowHull(state) {
  const player = playerEntity(state);
  if (!player) return false;
  const hullMax = Number(player.hullMax);
  const hull = Number(player.hull);
  return Number.isFinite(hullMax) && hullMax > 0 && Number.isFinite(hull)
    && hull / hullMax < LOW_HULL_FRACTION;
}

/** A hostile is targeted, or the hull is low: the fight is the current task. */
export function isCombatContext(state) {
  const player = playerEntity(state);
  if (!player) return false;
  if (isLowHull(state)) return true;
  const targetId = state.player && state.player.targetId;
  if (targetId == null) return false;
  const target = state.entities && typeof state.entities.get === 'function' ? state.entities.get(targetId) : null;
  return !!(target && target.alive !== false && target.team != null && player.team != null
    && target.team !== player.team);
}

/** Top screen id from the screen manager's live stack (`state.ui.screenStack`, string[]). */
export function topScreenId(state) {
  const stack = state && state.ui && state.ui.screenStack;
  if (!Array.isArray(stack) || !stack.length) return null;
  const top = stack[stack.length - 1];
  if (typeof top === 'string') return top;
  if (top && typeof top === 'object' && typeof top.id === 'string') return top.id;
  return null;
}

// Only continuous steering can recover from a missed keyup on an OS repeat.
// A selection, a trigger or another command always needs a new physical press.
const STEERING_ACTIONS = new Set(['forward', 'reverse', 'yawLeft', 'yawRight', 'strafeLeft', 'strafeRight', 'brake', 'boost']);
export function canResumeFlightHold(state, action) {
  return STEERING_ACTIONS.has(action) && contextActionAllowed(state, action);
}

/** Is a map surface on top right now? `ui.mapOpen` is the map owner's own latch. */
export function isMapContext(state) {
  if (!state) return false;
  if (state.ui && state.ui.mapOpen === true) return true;
  if (state.mode === 'map') return true;
  if (state.ui && state.ui.screen === 'map') return true;
  const top = topScreenId(state);
  return !!top && MAP_SCREEN_SET.has(top);
}

/**
 * X5 #8 — MAP BEFORE STATION. The chart opens on top of the station hub, so a docked pilot with
 * the galaxy map up is reading the map; the station set would otherwise win and mislabel every
 * key on the screen they are actually looking at.
 */
export function inputContextFor(state) {
  if (isSwarmControls(state)) return 'swarm';
  if (isMapContext(state)) return 'map';
  // Only the MAP context reads the screen stack: a modal over flight must not silently turn the
  // ship's verbs off (the input lifecycle owns modal freeze; a gate here would synthesize a
  // falling edge on a physically held key). Docking is `ui.docked` / station mode.
  if (state && (state.ui?.docked === true || state.mode === 'station' || state.ui?.screen === 'station')) {
    return 'station';
  }
  if (isCombatContext(state)) return 'combat';
  return 'flight';
}

/**
 * The one allowlist for the ship's verbs. Swarm keeps S5's exact set. Station and map have no
 * flight verbs at all; combat has the fight set plus the low-hull flee; flight has everything.
 */
export function contextActionAllowed(state, action) {
  const ctx = inputContextFor(state);
  if (ctx === 'swarm') return SWARM_SET.has(action);
  if (ctx === 'station' || ctx === 'map') return false;
  if (ctx === 'combat') {
    if (COMBAT_SET.has(action)) return true;
    // X5 #10: the escape the fight set would otherwise take away exactly when it is needed.
    return action === 'travelBurn' && isLowHull(state);
  }
  return FLIGHT_SET.has(action);
}

// ---- the UI letter layer ---------------------------------------------------------------------
// Keyboard, gamepad and touch share this interface gate. An active target or low hull still
// allows an explicit navigation choice, including the chart action advertised by the mission HUD.
// The combat set reserves unrelated full screens for ordinary flight.
export const UI_ACTIONS = Object.freeze([
  'pause', 'help', 'map', 'localmap', 'starmap', 'techTree', 'missionLog', 'codex', 'find',
  'cargo', 'comms', 'fleetCommand', 'claimBase', 'drill', 'fieldBuild', 'band', 'recallObjective',
  'dismissVoice', 'zoom', 'save', 'load', 'ship', 'footprint', 'range', 'overview', 'debug',
  // Station / map surfaces
  'select', 'confirm', 'back', 'undock',
]);

export const COMBAT_UI_ACTIONS = Object.freeze([
  'pause', 'help', 'map', 'localmap', 'starmap', 'missionLog', 'cargo', 'comms', 'find',
  'recallObjective', 'dismissVoice',
  'zoom', 'save', 'load',
]);

const UI_SET = new Set(UI_ACTIONS);
const COMBAT_UI_SET = new Set(COMBAT_UI_ACTIONS);

/** May this interface key act where the player is? Combat is the only reduced context. */
export function contextUiAllowed(state, uiAction) {
  const action = String(uiAction || '');
  if (!action || !UI_SET.has(action)) return false;
  if (inputContextFor(state) === 'combat') return COMBAT_UI_SET.has(action);
  return true;
}

/** Stock bindings consulted after the player's saved rebinds. Swarm keeps S5's overlay. */
export function contextStockBindings(state) {
  return isSwarmControls(state) ? SWARM_DEFAULT_BINDINGS : null;
}

// ---- Help card -------------------------------------------------------------------------------
// X5 #5 — the card is DERIVED, not hand-copied. Each row names either rebindable flight actions
// (live keys come from the caller's resolver) or a fixed interface key (text, because those are
// not rebindable). A saved rebind therefore moves the card, and an action the context refuses is
// dropped instead of being taught.
// The Move row names the keys that move the ship: W/S thrust and A/D turn the nose, so it reads
// WASD. The sideways slide (the < > pair) is not a first-minute verb; the Help sheet's Flight list
// teaches it on its own Lateral thruster rows.
export const MOVE_CARD_ACTIONS = Object.freeze(['forward', 'yawLeft', 'reverse', 'yawRight']);
const CARD_SPECS = Object.freeze({
  flight: Object.freeze([
    Object.freeze({ actions: MOVE_CARD_ACTIONS, verb: 'Move' }),
    Object.freeze({ fixed: 'Mouse', verb: 'Aim' }),
    Object.freeze({ actions: Object.freeze(['fire']), verb: 'Hold to fire' }),
    Object.freeze({ actions: Object.freeze(['tether']), verb: 'Rope: tap to latch, tap again to let go' }),
    Object.freeze({ actions: Object.freeze(['pull', 'shove', 'pin', 'bomb', 'rig']), verb: 'Pull · Shove · Pin · Bomb · Plow' }),
    Object.freeze({ actions: Object.freeze(['boost', 'breakRoll']), verb: 'Boost · Roll' }),
    Object.freeze({ actions: Object.freeze(['contextWheel']), verb: 'Wheel — hold · aim · release' }),
    Object.freeze({ fixed: 'Tab / Backspace', verb: 'Target · clear' }),
    Object.freeze({ fixed: 'E', ui: 'dock', verb: 'Dock / interact' }),
    Object.freeze({ fixed: 'M', ui: 'localmap', verb: 'Map' }),
    Object.freeze({ fixed: 'Esc', verb: 'Pause' }),
  ]),
  combat: Object.freeze([
    Object.freeze({ actions: MOVE_CARD_ACTIONS, verb: 'Move' }),
    Object.freeze({ fixed: 'Mouse', verb: 'Aim' }),
    Object.freeze({ actions: Object.freeze(['fire']), verb: 'Hold to fire' }),
    Object.freeze({ actions: Object.freeze(['tether']), verb: 'Rope: tap to latch, tap again to let go' }),
    Object.freeze({ actions: Object.freeze(['pull', 'shove', 'pin', 'bomb', 'rig']), verb: 'Pull · Shove · Pin · Bomb · Plow' }),
    Object.freeze({ actions: Object.freeze(['boost', 'breakRoll']), verb: 'Boost · Roll' }),
    Object.freeze({ actions: Object.freeze(['contextWheel']), verb: 'Wheel — hold · aim · release' }),
    Object.freeze({ fixed: 'Tab / Backspace', verb: 'Target · clear' }),
    Object.freeze({ actions: Object.freeze(['countermeasure']), verb: 'Countermeasure' }),
    // X5 #10: only a pilot under the low-hull line is offered the flee, and only then is the key
    // real (see contextActionAllowed), so the card and the gate cannot disagree.
    Object.freeze({ actions: Object.freeze(['travelBurn']), verb: 'Flee — travel burn', lowHullOnly: true }),
    Object.freeze({ fixed: 'Esc', verb: 'Pause' }),
  ]),
  station: Object.freeze([
    Object.freeze({ fixed: 'Click', verb: 'Select' }),
    Object.freeze({ fixed: 'Enter', verb: 'Confirm' }),
    Object.freeze({ fixed: 'Esc', verb: 'Back' }),
    // `E` is the UI's undock (contextUiAllowed('undock')) — never a flight verb on this screen.
    Object.freeze({ fixed: 'E', ui: 'dock', verb: 'Undock' }),
  ]),
  map: Object.freeze([
    Object.freeze({ fixed: 'Drag', verb: 'Pan' }),
    Object.freeze({ fixed: 'Wheel', verb: 'Zoom' }),
    Object.freeze({ fixed: 'Click', verb: 'Select' }),
    Object.freeze({ fixed: 'Esc', verb: 'Close' }),
  ]),
});

/** Join live key glyphs: single characters run together ("WASD"), words stay spaced. */
export function compactKeys(keys) {
  const list = keys.filter(Boolean);
  if (!list.length) return '';
  if (list.every((k) => k.length === 1)) return list.join('');
  return list.join(' ');
}

/**
 * The short Help card for the current context. Rows are `[keys, verb]`.
 *
 * `resolveKey(action)` must return the player's live key label for a flight action (Help passes
 * `resolveActionLabel`), and for the interface key a `ui` row names (src/ui/bindings.js).
 * Without a resolver the action id is printed rather than a blank, so a
 * caller that forgets one is obviously broken instead of silently teaching an empty key.
 */
export function contextHelpRows(state, resolveKey = null) {
  const ctx = inputContextFor(state);
  if (ctx === 'swarm') return SWARM_HELP_ROWS.map(([stock, verb, action, ui]) => {
    if (typeof resolveKey !== 'function') return [stock, verb];
    if (!action) return [(ui && resolveKey(ui)) || stock, verb];
    const keys = [].concat(action).map(resolveKey).filter(Boolean);
    return [keys.join(' ') || 'Not set', verb];
  });
  const specs = CARD_SPECS[ctx] || CARD_SPECS.flight;
  const rows = [];
  for (const spec of specs) {
    if (spec.actions) {
      if (spec.lowHullOnly && !isLowHull(state)) continue;
      const keys = spec.actions
        .filter((action) => contextActionAllowed(state, action))
        .map((action) => (typeof resolveKey === 'function' ? resolveKey(action) : action))
        // Fly names letters only: an arrow seat turns the nose and is taught by the Steer and aim row.
        .filter((k) => !/^[←→↑↓]$/.test(String(k || '')));
      const label = compactKeys(keys.map((k) => String(k || '')));
      if (label) rows.push([label, spec.verb]);
    } else {
      rows.push([(spec.ui && resolveKey?.(spec.ui)) || spec.fixed, spec.verb]);
    }
  }
  return rows;
}
