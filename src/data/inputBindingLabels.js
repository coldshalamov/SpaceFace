// src/data/inputBindingLabels.js — the binding tables and the label resolver every HUD / help /
// prompt surface prints for a flight action. Pure data and lookup logic: player rebinds win, then
// the active scheme, then classic defaults. Extracted leafward from systems/input.js (which
// re-exports it) so main-thread presentation can print honest key labels without evaluating the
// simulation. The live input tick stays in systems/input.js.

import { powerVerbFor, POWER_VERBS, savedCodesForPower } from './powerVerbBindings.js';
import { isSwarmControls, FLIGHT_CORE_KEYS, SWARM_FLIGHT_ACTIONS } from './swarmControls.js';
import { CONTEXT_WHEEL_VERBS, contextActionAllowed, contextStockBindings, FLIGHT_ACTIONS } from './inputContexts.js';
import {
  GAMEPAD_VERB_ALIASES, gamepadButtonLabels, normalizeGamepadGlyphSet, resolveGamepadBindings,
} from '../systems/gamepad.js';

/** The fixed mouse seat of telekinesis. Callers print it through resolveActionLabel(state, 'telekinesis'). */
export const TELEKINESIS_MOUSE_LABEL = 'RMB';

// DOM button 3 is the rear thumb switch. Pull back, push forward.
export function thumbButtonCode(button) {
  return button === 3 ? 'Mouse4' : button === 4 ? 'Mouse5' : null;
}

export const VERB_BINDINGS = {
  // G18-02 one set of keys: six inputs are the taught set — WASD move, mouse aim, LMB fire,
  // F for the Line, Shift to boost, 1–5 for powers (E interact, M map stay UI-owned). Other verbs
  // ships unbound by default and lives on the one context wheel held on Q (hold-Y on a pad);
  // each is still rebindable, so a player who wants a dedicated key can put one back.
  contextWheel:   ['KeyQ'],   // hold: the overflow wheel — tap slices are edges, level slices latch
  siteBeam:       [],   // level: contextual beam for an explicitly selected World Site proxy
  ...FLIGHT_CORE_KEYS,
  // The five powers (edges). PULL deploys the Well; SHOVE the Repulsor plus a detonation of every
  // armed charge and drift bomb; PIN the anchor Mass Seed; RIG the cone or, in a planet band, the
  // skim scoop. BOMB is per scheme (the scheme tables below) because it inherits the old
  // charge-throw letter, which differs between schemes.
  pull:           ['Digit1', 'Numpad1', 'Mouse4'],
  shove:          ['Digit2', 'Numpad2', 'Mouse5'],
  pin:            ['Digit3', 'Numpad3'],
  rig:            ['Digit5', 'Numpad5'],
  breakRoll:      ['Space'], // press: rolls the ship out of the way (flight owns it); held: A/D slide
  scanPulse:      ['KeyC'], // edge: scanner pulse (8 s cd owned by scanner system) — R17: a real key
  mine:           ['KeyG'], // level: hold to run the mining beam at the cursor — R17: a real key
  scoop:          [],   // edge: the planet-band skim scoop (R17: its own wheel slice, not key 5)
  cruise:         [],   // edge: toggle cruise charge (cruise system owns state)
  autopursuit:    [],   // retired; retained as an inert save/input compatibility field.
  // Linked shield pylons (Controlled Chaos packet 06): ONE labeled edge whose meaning is named by
  // the HUD pill each time (PLACE FIRST ENDPOINT / LINK SECOND ENDPOINT / RECALL PAIR / CAPACITY
  // REACHED) - it is not folded into another power. The shieldPylons system owns fitting, cost,
  // placement and the pair lifecycle.
  deployShieldPylon: [],
  deployBeacon:   [],   // edge: drop a claim beacon in open space (beacons system owns cost/cap)
  // Massline Physics Identity (Wave M2) level verbs — wheel latch slices; hold-to-toggle latch
  // opt-in via accessibility.holdToToggle.{gyreSnare}.
  // Telekinesis lives on the fixed right mouse button (owner 2026-12-07): no key to bind. The
  // action exists so every label surface asks the table, never a hard-coded string.
  telekinesis:    [],
  cloak:          ['KeyV'], // edge: toggle the cloak (module or the Stealth branch's Cloak; cloak system owns energy/gating)
  // The Gyre Snare — held-key telekinetic katamari lash (gyreSnare system owns the state):
  // hold to beam + hold the clump, release to bowl it.
  gyreSnare:      [],   // level: hold to pull/snag/grow a ball, release to bowl it
  // Drift-bomb bay (design/ORDNANCE_BOMBS_SPEC.md): the bay's cycle verb turns between the sticky
  // impulse charge (the BOMB default while one is aboard) and the loaded drift bombs. The bombs
  // system owns lifecycle/fuze/payload/selection.
  cycleBomb:      [],   // edge: cycle the ordnance (the charge, then the loaded rack cells)
  // VERB-13: dumps the selected hold lot as the payload body cargo already spawns. Cargo owns it.
  jettisonLot:    [],
  // The hull burst has NO verb of its own (owner principle 2026-09-30): the fitted boost upgrade
  // rides the boost itself, and the hullBurst system polls the player's boost flag. There is no
  // burst key to bind on keyboard, mouse or pad.
  travelBurn:     [],   // edge: toggle the travel drive (latch owns the state machine)
};

export const DEFAULT_BINDINGS = {   // CLASSIC scheme (1.x) + the new verbs
  forward:  ['KeyW', 'ArrowUp'],
  reverse:  ['KeyS', 'ArrowDown'],
  yawRight: ['KeyD', 'ArrowRight'],
  yawLeft:  ['KeyA', 'ArrowLeft'],
  // G18-02: strafe left the letters (Q is the context wheel, E is interact) for the < > pair, a
  // direct slide that also rides the wheel's latch slices and rebinds like every other action.
  strafeLeft:  ['Comma'],
  strafeRight: ['Period'],
  fire:     [],                 // LMB fires
  brake:    ['KeyX'],           // R17: X is full stop; S/Down commands governed reverse thrust
  autoFire: [],
  countermeasure: [],          // deploy chaff/ECM (P1-7) — wheel tap by default, remappable
  bomb: ['Digit4', 'Numpad4'],            // the BOMB power's hotbar seat
  reelIn:  ['BracketLeft'],    // held: the winch (design/bible CTRL-01)
  reelOut: ['BracketRight'],
  ...VERB_BINDINGS,
  // LMB fires; keyboard bindings are remappable.
};

export const PILOT_BINDINGS = {     // PILOT (default): keyboard flies, mouse fights
  forward:  ['KeyW', 'ArrowUp'],
  reverse:  ['KeyS', 'ArrowDown'],
  yawRight: ['KeyD', 'ArrowRight'],  // yaw, including under thrust
  yawLeft:  ['KeyA', 'ArrowLeft'],
  // G18-02: Q is the context wheel and E is interact, so strafe sits on the < > pair (and the
  // wheel's latch slices).
  strafeLeft:  ['Comma'],
  strafeRight: ['Period'],
  fire:     [],                      // LMB fires — the mouse is a weapon, not a rudder
  brake:    ['KeyX'],                // R17: X is full stop; S/Down commands governed reverse thrust
  autoFire: [],
  countermeasure: [],
  bomb: ['Digit4', 'Numpad4'],                  // the BOMB power's hotbar seat
  reelIn:  ['BracketLeft'],          // held: the winch (design/bible CTRL-01)
  reelOut: ['BracketRight'],
  ...VERB_BINDINGS,
};

export const SCHEME_BINDINGS = { pilot: PILOT_BINDINGS, classic: DEFAULT_BINDINGS };

// Active control scheme. Pilot is the default (owner 2026-12-11): keyboard yaw, mouse aims.
// The retired 'helm-assist' scheme (the nose followed the cursor) was deleted at the owner's
// direction; a stored profile still naming it resolves to Pilot here, so no save or profile
// can resurrect pointer steering.
export function activeScheme(state) {
  const s = state.settings && state.settings.gameplay && state.settings.gameplay.controlScheme;
  return SCHEME_BINDINGS[s] ? s : 'pilot';
}

// A player can edit a binding in place, including a same-length code swap.
// Snapshot the short custom list, never the stock keys, and invalidate both
// ownership and the compiled flight table together.
const explicitOwnerCache = new WeakMap();
const NO_REBINDS = Object.freeze({});
const SAMPLE_ACTIONS = new Set([...FLIGHT_ACTIONS, ...SWARM_FLIGHT_ACTIONS]);

function explicitSnapshotMatches(cfg, snapshot) {
  let i = 0;
  for (const owner in cfg) {
    if (!Object.hasOwn(cfg, owner)) continue;
    const row = snapshot[i++];
    const codes = cfg[owner];
    if (!row || row.owner !== owner || row.codes !== codes) return false;
    if (!row.keys) continue;
    if (codes.length !== row.keys.length) return false;
    for (let k = 0; k < codes.length; k++) if (codes[k] !== row.keys[k]) return false;
  }
  return i === snapshot.length;
}

function bindingCache(cfg) {
  if (!cfg || typeof cfg !== 'object') cfg = NO_REBINDS;
  const cached = explicitOwnerCache.get(cfg);
  if (cached && explicitSnapshotMatches(cfg, cached.snapshot)) return cached;
  const byCode = new Map();
  const snapshot = [];
  for (const [owner, codes] of Object.entries(cfg)) {
    snapshot.push({ owner, codes, keys: Array.isArray(codes) ? codes.slice() : null });
    const powerOwner = powerVerbFor(owner);
    for (const code of Array.isArray(codes) ? codes : (codes ? [codes] : [])) {
      if (!code) continue;
      let owners = byCode.get(code);
      if (!owners) byCode.set(code, owners = new Set());
      owners.add(powerOwner);
    }
  }
  const entry = { byCode, snapshot, scheme: null, stock: null, table: null };
  explicitOwnerCache.set(cfg, entry);
  return entry;
}

// Resolve the live binding for an action: player rebinds (settings) win, then the active scheme's
// table, then classic defaults. Always returns an array of codes.
//
// An old power verb name (deployWell, chargeDetonate, dropBomb, …) resolves to the power that now
// owns its key, so every surface still asking "which key fires X" reads the live power key. A
// custom code a player saved under an old name keeps driving its power (powerVerbs.js); settings
// only ever stores the actions a player changed, so an untouched save simply reads the new row.
export function binding(state, action) {
  const cfg = state.settings?.controls?.bindings;
  const power = powerVerbFor(action);
  // Adventure labels remain visible even at dock. Swarm publishes only its arcade set.
  if (isSwarmControls(state) && !contextActionAllowed(state, power)) return [];
  return resolveCodes(cfg, action, power, SCHEME_BINDINGS[activeScheme(state)], contextStockBindings(state));
}

// Sample once after device polling. Context and physical key state are live
// reads on the host. Only the key assignments survive across samples.
export function flightBindingTable(state) {
  const cfg = state.settings?.controls?.bindings;
  const cache = bindingCache(cfg);
  const scheme = SCHEME_BINDINGS[activeScheme(state)];
  const stock = contextStockBindings(state);
  if (cache.table && scheme === cache.scheme && stock === cache.stock) return cache.table;
  const table = Object.create(null);
  for (const action of SAMPLE_ACTIONS) table[action] = resolveCodes(cfg, action, action, scheme, stock, cache);
  cache.scheme = scheme;
  cache.stock = stock;
  return cache.table = table;
}

function resolveCodes(cfg, action, power, scheme, stock, cache) {
  const saved = power === action ? (cfg && cfg[action]) : undefined;
  const custom = saved || (POWER_VERBS.includes(power) ? savedCodesForPower(cfg, power) : undefined);
  const list = custom || stock?.[power] || scheme[power] || DEFAULT_BINDINGS[power];
  // A code another action explicitly owns never also fires its stock seat (was boost/tether
  // only): a saved Comma cycleBomb must not strafe, a saved Digit2 pull must not shove.
  const codes = Array.isArray(list) ? list : (list ? [list] : []);
  if (custom || !cfg) return codes;
  const byCode = (cache || bindingCache(cfg)).byCode;
  return byCode.size ? codes.filter(code => {
    const owners = byCode.get(code);
    return !owners || (owners.size === 1 && owners.has(power));
  }) : codes;
}

export const DEFAULTS = { BINDINGS: DEFAULT_BINDINGS, SCHEMES: SCHEME_BINDINGS };

const ARROW_GLYPHS = Object.freeze({
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
});
const ARROW_WORDS = Object.freeze({
  ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
});
// US-layout glyphs for the writing-system punctuation codes. On a non-US layout the printed
// glyph for the physical code differs (AZERTY's Comma key prints ';'), so the layout map
// wins whenever it names one visible character; this table is only the fallback.
const PUNCTUATION_GLYPHS = Object.freeze({
  Backquote: '`', Quote: "'", Backslash: '\\', IntlBackslash: '\\',
  BracketLeft: '[', BracketRight: ']', Comma: ',', Period: '.',
  Minus: '-', Equal: '=', Semicolon: ';', Slash: '/',
});

/** Mouse buttons are not remappable; empty `fire` still means the left mouse button. */
export const MOUSE_ACTION_LABELS = Object.freeze({ fire: 'LMB' });

export function resolveActionCodes(state, action) {
  return binding(state, action);
}

// Presentation reads the printed key. The simulation keeps binding the physical code.
let printedKeys = null;
export async function readKeyboardLayout(keyboard) {
  try {
    printedKeys = await keyboard?.getLayoutMap?.() || null;
  } catch {
    printedKeys = null; // unavailable outside a supported, focused browser context
  }
}

/** Short player-facing name for one KeyboardEvent.code. */
export function formatBindingCode(code, { arrows = 'glyph' } = {}) {
  if (!code) return '';
  const keyLetter = /^Key[A-Z]$/.test(code);
  if (keyLetter || Object.prototype.hasOwnProperty.call(PUNCTUATION_GLYPHS, code)) {
    const printed = printedKeys?.get?.(code);
    if (typeof printed === 'string' && [...printed].length === 1 && /\S/u.test(printed) && printed > ' ' && printed !== '\x7f') {
      return /^\p{L}$/u.test(printed) ? printed.toUpperCase() : printed;
    }
    return keyLetter ? code.slice(3) : PUNCTUATION_GLYPHS[code];
  }
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (code === 'Mouse4') return 'Mouse 4';
  if (code === 'Mouse5') return 'Mouse 5';
  if (/^Numpad\d$/.test(code)) return `Num ${code.slice(6)}`;
  if (code.startsWith('Arrow')) {
    const table = arrows === 'word' ? ARROW_WORDS : ARROW_GLYPHS;
    return table[code] || code;
  }
  if (code === 'Space') return 'Space';
  if (code === 'ShiftLeft') return 'L-Shift';
  if (code === 'ShiftRight') return 'R-Shift';
  if (code === 'ControlLeft') return 'L-Ctrl';
  if (code === 'ControlRight') return 'R-Ctrl';
  if (code === 'AltLeft') return 'L-Alt';
  if (code === 'AltRight') return 'R-Alt';
  if (code === 'NumLock') return 'Num Lock';
  if (code === 'CapsLock') return 'Caps Lock';
  if (code === 'MetaLeft') return 'L-Meta';
  if (code === 'MetaRight') return 'R-Meta';
  if (code === 'Enter') return 'Enter';
  if (code === 'NumpadEnter') return 'Num Enter';
  if (code === 'NumpadAdd') return 'Num +';
  if (code === 'NumpadSubtract') return 'Num -';
  if (code === 'NumpadMultiply') return 'Num *';
  if (code === 'NumpadDivide') return 'Num /';
  if (code === 'NumpadDecimal') return 'Num .';
  if (code === 'PageUp') return 'Pg Up';
  if (code === 'PageDown') return 'Pg Dn';
  if (code === 'Insert') return 'Ins';
  if (code === 'Delete') return 'Del';
  if (code === 'Home') return 'Home';
  if (code === 'End') return 'End';
  if (code === 'Tab') return 'Tab';
  if (code === 'Escape') return 'Esc';
  if (code === 'Backspace') return 'Bksp';
  if (code === 'PrintScreen') return 'PrtSc';
  if (code === 'ScrollLock') return 'ScrLk';
  if (code === 'Pause') return 'Pause';
  if (code === 'ContextMenu') return 'Menu';
  if (code === 'Mouse0' || code === 'mouse0') return MOUSE_ACTION_LABELS.fire;
  if (code === 'Mouse2' || code === 'mouse2') return TELEKINESIS_MOUSE_LABEL;
  // Last resort is never the raw DOM code: strip the mechanical prefix and split the camel case
  // ('NumpadEnter' never reaches here, 'IntlRo' → 'Ro', 'LaunchApp1' → 'Launch App').
  return code.replace(/^(Key|Digit|Numpad)/, '').replace(/([a-z])([A-Z])/g, '$1 $2') || code;
}

/**
 * What this pilot's KEYBOARD AND MOUSE say for a flight action, whatever is in their hands.
 * Only a screen that lists keys (Settings, Help) or a caller that already knows it is on the
 * keyboard wants this. Anything a player reads in flight asks `resolveActionLabel`.
 * An empty `fire` binding still has its fixed left mouse button.
 */
export function keyboardActionLabel(state, action, { sep = '/', arrows = 'glyph', empty = '' } = {}) {
  // Telekinesis owns the right mouse button, fixed (the Line moved to F, which stays rebindable).
  if (action === 'telekinesis') return TELEKINESIS_MOUSE_LABEL;
  const codes = binding(state, action);
  if (!codes.length) {
    if (action === 'fire') return MOUSE_ACTION_LABELS.fire;
    return empty;
  }
  // Keep the stock number row compact. A pilot's own alternatives still belong in the prompt.
  const power = powerVerbFor(action);
  if (codes.length === 1 || (POWER_VERBS.includes(power)
    && !savedCodesForPower(state.settings?.controls?.bindings, power))) return formatBindingCode(codes[0], { arrows });
  if (codes.length === 2 && codes.includes('ShiftLeft') && codes.includes('ShiftRight')) return 'Shift';
  // Two codes that print the same glyph (Backslash / IntlBackslash) are one label, not "\/\\".
  const keyboard = Array.from(new Set(codes.map((c) => formatBindingCode(c, { arrows })).filter(Boolean))).join(sep);
  return keyboard;
}

// --- One action, one label, in the hand that is on the controls -------------------------------

/** What the touch deck prints on the control for each action (src/systems/mobile/catalog.js). */
export const TOUCH_CONTROL_NAMES = Object.freeze({
  fire: 'Fire', mine: 'Mine', boost: 'Boost', tether: 'Rope', brake: 'Back', reverse: 'Back',
  reelIn: 'Slide Rope up', reelOut: 'Slide Rope down', forward: 'Stick', yawLeft: 'Stick', yawRight: 'Stick',
  telekinesis: 'Telekinesis', pull: 'Pull', shove: 'Shove', pin: 'Pin', bomb: 'Bomb', rig: 'Plow',
  gyreSnare: 'Gyre', cycleBomb: 'Next bomb', countermeasure: 'Decoy', cloak: 'Cloak',
  deployBeacon: 'Beacon', deployShieldPylon: 'Pylon', drill: 'Rover', scanPulse: 'Scan', cruise: 'Cruise',
  travelBurn: 'Travel', jettisonLot: 'Jettison', dock: 'Dock', localmap: 'Local map', starmap: 'Star map',
  missionLog: 'Missions', pause: 'Pause', contextWheel: 'More', steeringView: 'View',
  commsSkip: 'Skip', commsReplay: 'Replay',
});
const PAD_STICK = new Set(['forward', 'reverse', 'yawLeft', 'yawRight', 'strafeLeft', 'strafeRight']);

// The page pushes the device here the moment it changes. The simulation worker has its own copy of
// this module and never hears that, so there the device rides in on state.input.promptDevice.
let liveDevice = null;
export function setLivePromptDevice(device) { liveDevice = device || null; }
export function promptDeviceOf(state) {
  return liveDevice || state?.input?.promptDevice || 'kbm';
}

/** The pad button for an action, its wheel slice when it has no button, or nothing. */
export function padActionLabel(state, action, { wheelRoute = true } = {}) {
  const map = resolveGamepadBindings(state?.settings);
  const glyphSet = normalizeGamepadGlyphSet(state?.settings?.controls?.gamepad?.glyphSet);
  const button = gamepadButtonLabels(GAMEPAD_VERB_ALIASES[action] || action, map, { glyphSet })[0];
  if (button) return button;
  // The mining button runs the site beam while a work site is selected.
  if (action === 'siteBeam') return padActionLabel(state, 'mine', { wheelRoute });
  const slice = wheelRoute && CONTEXT_WHEEL_VERBS[action];
  const wheel = slice && gamepadButtonLabels('contextWheel', map, { glyphSet })[0];
  return wheel ? `${wheel} (${slice})` : '';
}

/**
 * The label every prompt must print for a flight action: the control for the device used last,
 * after a rebind too. A device with no control for the action answers `empty`, never another
 * device's key.
 */
export function resolveActionLabel(state, action, options = {}) {
  const device = options.device || promptDeviceOf(state);
  if (device === 'kbm') return keyboardActionLabel(state, action, options);
  const label = device === 'touch' ? TOUCH_CONTROL_NAMES[action] || TOUCH_CONTROL_NAMES[powerVerbFor(action)]
    : PAD_STICK.has(action) ? 'Left stick' : padActionLabel(state, action);
  return label || options.empty || '';
}
