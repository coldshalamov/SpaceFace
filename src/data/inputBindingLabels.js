// src/data/inputBindingLabels.js — the binding tables and the label resolver every HUD / help /
// prompt surface prints for a flight action. Pure data and lookup logic: player rebinds win, then
// the active scheme, then classic defaults. Extracted leafward from systems/input.js (which
// re-exports it) so main-thread presentation can print honest key labels without evaluating the
// simulation. The live input tick stays in systems/input.js.

import { powerVerbFor, POWER_VERBS, POWER_VERB_ALIASES, savedCodesForPower } from './powerVerbBindings.js';
import { isSwarmControls, FLIGHT_CORE_KEYS, SWARM_FLIGHT_ACTIONS } from './swarmControls.js';
import { CONTEXT_WHEEL_VERBS, contextActionAllowed, contextStockBindings, FLIGHT_ACTIONS, inputContextFor, isLowHull } from './inputContexts.js';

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
  // Settings swaps owners, but imported bindings may overlap. Resolve only
  // those collisions, in the same order as inputCapture.actionForCode.
  let overlaps = null;
  for (const [code, owners] of byCode) {
    if (owners.size < 2) continue;
    const ordered = OWNER_ORDER.filter(action => owners.has(action));
    if (ordered.length > 1) (overlaps ??= new Map()).set(code, ordered);
  }
  const entry = { byCode, overlaps, snapshot, scheme: null, stock: null, context: null, table: null };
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
  return resolveCodes(cfg, action, power, SCHEME_BINDINGS[activeScheme(state)], contextStockBindings(state), null, state);
}

// Sample once after device polling. Context and physical key state are live
// reads on the host. Only the key assignments survive across samples.
export function flightBindingTable(state) {
  const cfg = state.settings?.controls?.bindings;
  const cache = bindingCache(cfg);
  const scheme = SCHEME_BINDINGS[activeScheme(state)];
  const stock = contextStockBindings(state);
  // A duplicated custom code resolves per context (see resolveCodes), and the
  // low-hull flee toggles inside combat — both belong in the cache key.
  const context = cache.overlaps ? inputContextFor(state) + (isLowHull(state) ? '-low' : '') : null;
  if (cache.table && scheme === cache.scheme && stock === cache.stock && context === cache.context) return cache.table;
  const table = Object.create(null);
  for (const action of SAMPLE_ACTIONS) table[action] = resolveCodes(cfg, action, action, scheme, stock, cache, state);
  cache.scheme = scheme;
  cache.stock = stock;
  cache.context = context;
  return cache.table = table;
}

const OWNER_ORDER = [...new Set([...Object.keys(DEFAULT_BINDINGS).map(key => powerVerbFor(key)), ...SAMPLE_ACTIONS])]
  .filter(action => SAMPLE_ACTIONS.has(action));

function resolveCodes(cfg, action, power, scheme, stock, cache, state) {
  const saved = power === action ? (cfg && cfg[action]) : undefined;
  const custom = saved || (POWER_VERBS.includes(power) ? savedCodesForPower(cfg, power) : undefined);
  const list = custom || stock?.[power] || scheme[power] || DEFAULT_BINDINGS[power];
  // A code another action explicitly owns never also fires its stock seat (was boost/tether
  // only): a saved Comma cycleBomb must not strafe, a saved Digit2 pull must not shove.
  const codes = Array.isArray(list) ? list : (list ? [list] : []);
  if (!cfg) return codes;
  const { byCode, overlaps } = cache || bindingCache(cfg);
  if (!byCode.size) return codes;
  if (!custom) return codes.filter(code => {
    const owners = byCode.get(code);
    return !owners || (owners.size === 1 && owners.has(power));
  });
  if (!overlaps || !SAMPLE_ACTIONS.has(power)) return codes;
  return codes.filter(code => {
    const owners = overlaps.get(code);
    if (!owners) return true;
    return (owners.find(owner => contextActionAllowed(state, owner)) ?? owners[0]) === power;
  });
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

// --- The pad: which button does what, and the name it is printed under. systems/gamepad.js reads the
// pad itself and re-exports these; the tables sit here so the title never loads that reader. ---
export const STD = {
  accept: 0,
  cancel: 1,
  action: 2, // X / Square
  alt: 3,    // Y / Triangle
  l1: 4,
  r1: 5,
  l2: 6,
  r2: 7,
  view: 8,
  menu: 9,
  l3: 10,
  r3: 11,
  dUp: 12,
  dDown: 13,
  dLeft: 14,
  dRight: 15,
  home: 16,
};

/**
 * A chord binding is '<modifier>+<button>' — both names standard buttons, modifier first. It is
 * the ONE name shape that is not itself a button index: the action layer evaluates it as
 * "modifier held while button edges", and the solo verb on the button is suppressed for the
 * hold so a chord never double-fires its key. Returns [modifier, button] or null.
 */
export function parseGamepadChord(name) {
  if (typeof name !== 'string') return null;
  const at = name.indexOf('+');
  if (at <= 0 || at === name.length - 1 || name.indexOf('+', at + 1) !== -1) return null;
  const mod = name.slice(0, at);
  const key = name.slice(at + 1);
  if (STD[mod] == null || STD[key] == null || mod === key) return null;
  return [mod, key];
}

/** True for a standard button name or a well-formed chord name. */
export function isGamepadButtonName(name) {
  return STD[name] != null || parseGamepadChord(name) != null;
}

// An action can be bound to multiple physical buttons (e.g. accept also fires in flight).
// This is the default map; Settings may overlay player remaps (PQ-164.01) stored at
// settings.controls.gamepad.bindings — resolved per tick by resolveGamepadBindings().
export const GAMEPAD_DEFAULT_BINDINGS = Object.freeze({
  // Independent twin-stick is the default. The left stick flies, the right aims.
  // The five powers sit in rank order under the right thumb and the left bumper.
  fire: Object.freeze(['r2']),
  massline: Object.freeze(['l2']),     // LT is the Line — tap latch, tap again to let go
  breakRoll: Object.freeze(['r1']),    // RB rolls: one press, one dodge (a double flick does it too)
  boost: Object.freeze(['l3']),        // click the drive stick: boost until it centres or a second click
  brake: Object.freeze(['dRight']),    // D-pad right is full stop
  // The five powers (owner 2026-10-22, powerVerbs.js) in rank order.
  pull: Object.freeze(['accept']),     // A drops the well at the reticle
  shove: Object.freeze(['cancel']),    // B shoves — the repulsor plus ordnance detonation
  pin: Object.freeze(['action']),      // X fires the anchor seed
  bomb: Object.freeze(['alt']),        // Y throws/detonates; press again to detonate
  rig: Object.freeze(['l1+action']),   // LB+X toggles the Plow
  cycleTarget: Object.freeze(['l1+r3']), // LB+R3 is Tab: pick the nearest enemy, again to walk them (R3 alone is the camera)
  cycleObject: Object.freeze(['l1+l3']), // LB+L3 is Shift-Tab: pick a rock, wreck or crate
  autoTarget: Object.freeze(['l1+dUp']), // LB+D-pad up toggles the G combat stick (auto-target)
  map: Object.freeze(['view']),
  steeringView: Object.freeze(['r3']), // R3: chase / overhead camera
  codex: Object.freeze(['home']),
  pause: Object.freeze(['menu']),
  accept: Object.freeze(['accept']),
  // D-pad up is interact (E) — dock, pads, the depot. One interact muscle-memory.
  dock: Object.freeze(['dUp']),
  cancel: Object.freeze(['cancel']),
  // Hold D-pad down and the overflow wheel opens; the right stick picks the slice and
  // letting go chooses — the same grammar the keyboard's held Q uses.
  contextWheel: Object.freeze(['dDown']),
  tabPrev: Object.freeze(['l1']),
  tabNext: Object.freeze(['r1']),
  // The LB shift layer's spare combat seats — verbs a fight still wants a press for.
  countermeasure: Object.freeze(['l1+accept']), // LB+A pops the flare
  scanPulse: Object.freeze(['l1+cancel']),      // LB+B pings the scanner
  // Telekinesis (right mouse on the keyboard): LB alone opens a single 160 WU box at the reticle
  // in slow time as the button comes up; RT then throws along the aim; LB again cancels.
  telekinesis: Object.freeze(['l1']),
  // The mining beam has a real key on the keyboard (G) — it gets a real held seat here too,
  // not a wheel slice; hold D-pad left to run the beam.
  mine: Object.freeze(['dLeft']),
  // The cargo bag is a wheel slice on a pad; a player can still give it a button.
  cargo: Object.freeze([]),
  // The winch: LB shifts the D-pad's two sideways seats into reel in and pay out, both held.
  reelIn: Object.freeze(['l1+dLeft']),
  reelOut: Object.freeze(['l1+dRight']),
  // The Gyre Snare: hold LB+Y to run the beam and let Y go to bowl the clump.
  gyreSnare: Object.freeze(['l1+alt']),
  // Everything off the table answers to the wheel instead of a dedicated seat; each of
  // these remains rebindable in Settings → Controls.
  travelBurn: Object.freeze([]),
  // One-sided rolls: optional extra buttons for a player who wants to name the side.
  breakLeft: Object.freeze([]),
  breakRight: Object.freeze([]),
  cycleBomb: Object.freeze([]),        // the bay's cycle verb is a wheel tap (BOMB still throws)
  siteBeam: Object.freeze([]),
  cloak: Object.freeze([]),
  cruise: Object.freeze([]),
  deployBeacon: Object.freeze([]),
  deployShieldPylon: Object.freeze([]),
  jettisonLot: Object.freeze([]),
  // The hull burst (Gravity Bumper / Fire Lance / Grip Bumper) has no pad verb (owner principle
  // 2026-09-30): the fitted boost upgrade rides the boost button itself, fired by the hullBurst
  // system polling the player's boost flag. There is nothing to bind.
});
// Player-facing glyph per standard-layout button (PQ-164.01). Short primary names — the
// Settings layout note and Help carry the dual Xbox/PlayStation naming.
export const GAMEPAD_BUTTON_LABELS = Object.freeze({
  accept: 'A',
  cancel: 'B',
  action: 'X',
  alt: 'Y',
  l1: 'LB',
  r1: 'RB',
  l2: 'LT',
  r2: 'RT',
  view: 'View',
  menu: 'Menu',
  l3: 'L3',
  r3: 'R3',
  dUp: 'D-Pad Up',
  dDown: 'D-Pad Down',
  dLeft: 'D-Pad Left',
  dRight: 'D-Pad Right',
  home: 'Home',
});

// CONTROLLER-1 glyph chips. The prompt deck and the HUD power tiles print ONE short token in a
// keycap, so the D-pad speaks as an arrow instead of the eight-character words above (which stay
// the Settings/Help register, where there is room to spell them). A face button is a neutral
// lettered disc: the UI paints it round, the label is just the letter. Never blank.
export const GAMEPAD_BUTTON_GLYPHS = Object.freeze({
  ...GAMEPAD_BUTTON_LABELS,
  dUp: '↑',
  dDown: '↓',
  dLeft: '←',
  dRight: '→',
});

/**
 * CONTROLLER-1: the compact keycap token for ONE binding name, honouring the player's face-button
 * register. A chord prints every button it holds ("RB + Y"); a D-pad binding prints its arrow.
 * This is the register prompt chips, the prompt deck and the HUD power tiles print, where a key
 * cap is one or two characters wide. Empty only for an unknown name.
 */
export function gamepadGlyphForName(name, glyphSet = 'xb') {
  if (typeof name !== 'string' || !name) return '';
  const chord = parseGamepadChord(name);
  if (chord) return `${gamepadGlyphForName(chord[0], glyphSet)} + ${gamepadGlyphForName(chord[1], glyphSet)}`;
  const set = normalizeGamepadGlyphSet(glyphSet);
  const face = FACE_LABEL_SETS[set] && FACE_LABEL_SETS[set][name];
  return face || GAMEPAD_BUTTON_GLYPHS[name] || GAMEPAD_BUTTON_LABELS[name] || '';
}

/**
 * The dual Xbox/PlayStation spelling of each standard button — what the Help sheet has always
 * taught, and the only register a brand-new player can act on. It lives beside
 * GAMEPAD_BUTTON_LABELS rather than in the UI tree so the button vocabulary has exactly one owner:
 * a second map under src/ui is how the four competing token roots started.
 *
 * `home` is deliberately 'Guide' here and 'Home' in GAMEPAD_BUTTON_LABELS. Both are correct in
 * their own lane: 'Home' is the W3C Standard Gamepad button name, 'Guide' is what the button is
 * called on the pad people actually own. Do not "reconcile" them.
 *
 * Keys that need no disambiguation (L3, R3, the D-pad) are absent and fall back to the short label.
 */
export const GAMEPAD_DUAL_LABELS = Object.freeze({
  accept: 'A / Cross',
  cancel: 'B / ○',
  action: 'X / □',
  alt: 'Y / △',
  l1: 'LB / L1',
  r1: 'RB / R1',
  l2: 'LT / L2',
  r2: 'RT / R2',
  view: 'View / Select',
  menu: 'Start / Options',
  home: 'Guide',
});

// FB-117 glyph sets — the face-button vocabulary a prompt prints. 'xb' is the stock Xbox
// spelling (GAMEPAD_BUTTON_LABELS); 'ds' is the DualShock symbol register; 'fh' is the
// Field Hardware filled-letter register, the same filled-glyph language the Power Rail
// speaks. Only the four face buttons differ across sets —
// shoulders, sticks, the D-pad and the menu pair read the same on every pad, so they
// fall through to the stock label. The set lives at settings.controls.gamepad.glyphSet;
// readers pass it through the { glyphSet } option on gamepadButtonLabels.
export const GAMEPAD_DS_FACE_LABELS = Object.freeze({
  accept: '✕',
  cancel: '◯',
  action: '□',
  alt: '△',
});
export const GAMEPAD_FH_FACE_LABELS = Object.freeze({
  accept: 'Ⓐ',
  cancel: 'Ⓑ',
  action: 'Ⓧ',
  alt: 'Ⓨ',
});
const FACE_LABEL_SETS = Object.freeze({ ds: GAMEPAD_DS_FACE_LABELS, fh: GAMEPAD_FH_FACE_LABELS });
export function normalizeGamepadGlyphSet(set) {
  return set === 'ds' || set === 'fh' ? set : 'xb';
}

// PRO-22 — which prompt register the connected pad's family speaks, from the browser
// Gamepad.id the frame already carries. 'ds' for the PlayStation family, 'xb' for the
// Xbox family (also the stock default, so an Xbox pad never needs a swap), null for
// anything else: Nintendo, generic and unknown pads must never re-label the prompts,
// and 'fh' is the player's explicit fictional-register choice with no hardware family.
// Pure and dependency-free — both realms call it on the same id string with no allocation
// beyond the lowercased copy. Checked PlayStation-first: an id naming both vendors still
// reads as the more specific DualShock/DualSense register.
export function detectGamepadGlyphFamily(id) {
  if (typeof id !== 'string' || !id) return null;
  const s = id.toLowerCase();
  if (s.includes('dualshock') || s.includes('dualsense')
    || s.includes('playstation') || s.includes('sony') || s.includes('054c')) return 'ds';
  if (s.includes('xbox') || s.includes('xinput') || s.includes('045e')) return 'xb';
  return null;
}
/** The face-button label under the player's glyph set; non-face names keep the stock register. */
export function gamepadFaceButtonLabel(name, glyphSet) {
  const set = FACE_LABEL_SETS[normalizeGamepadGlyphSet(glyphSet)];
  return (set && set[name]) || GAMEPAD_BUTTON_LABELS[name] || '';
}

/**
 * Every standard button name bound to `action`, in binding order, with unknown names dropped.
 *
 * A binding is an ARRAY because one action may answer to more than one physical button; callers
 * that read `[0]` silently truncate a chord. `gamepadGlyphForAction` (src/ui/bindings.js) keeps
 * first-button-only on purpose — it feeds prompt-deck chips, where a chord cannot fit — so chord
 * readers must ask for the whole list instead.
 *
 * UI-ONLY. These allocate and so may not be called from the per-tick path: `resolveGamepadBindings`
 * carries the no-allocation contract.
 */
export function gamepadButtonNames(action, map) {
  const list = map && map[action];
  return Array.isArray(list) ? list.filter(isGamepadButtonName) : [];
}

/** Player text for one binding name — a chord prints every button it holds. `glyphSet`
 *  overrides the face-button spelling ('ds' symbols, 'fh' filled letters); 'dual' keeps its
 *  stock Xbox/PlayStation register and loses only when a face set is explicitly chosen. */
function gamepadButtonLabel(name, dual, glyphSet) {
  const chord = parseGamepadChord(name);
  const label = (btn) => {
    const set = normalizeGamepadGlyphSet(glyphSet);
    if (set !== 'xb') return gamepadFaceButtonLabel(btn, set);
    return dual ? GAMEPAD_DUAL_LABELS[btn] || GAMEPAD_BUTTON_LABELS[btn] : GAMEPAD_BUTTON_LABELS[btn];
  };
  if (!chord) return label(name);
  return `${label(chord[0])} + ${label(chord[1])}`;
}

/**
 * `gamepadButtonNames` mapped to player text. `dual` selects the Xbox/PlayStation register used by
 * the stock Help sheet; a remapped map prints the short glyph, which is the same register the
 * Settings remap row shows, so the two screens agree after a rebind. `glyphSet` ('xb'|'ds'|'fh')
 * picks the face-button family the prompt prints — Settings → Controls owns the choice.
 */
export function gamepadButtonLabels(action, map, { dual = false, glyphSet = 'xb' } = {}) {
  return gamepadButtonNames(action, map).map(name => gamepadButtonLabel(name, dual, glyphSet));
}

// FB-003: keyboard flight verbs whose pad route is a differently-named channel rather than a
// binding of their own. The rope verb rides the Massline button; the combat stick is the auto-target
// toggle. The help/test
// coverage check reads this so a named route is a route, not a hand-waved "the stick does it".
export const GAMEPAD_VERB_ALIASES = Object.freeze({
  tether: 'massline',
  autoFire: 'autoTarget',
  // The five powers (owner 2026-10-22): an old power verb's pad route is its power's binding.
  ...POWER_VERB_ALIASES,
});

// --- Remapping (PQ-164.01) -------------------------------------------------------------------
// A button may serve two actions only when their contexts are disjoint — a modal-only verb
// (cancel, station tab cycling) is inert in flight, and flight verbs are neutralized while a
// modal owns input — or when the pair is a designed arbitration (A/Cross is the Massline and
// also UI accept; B is dock in flight and cancel on a screen; Plow/roll share LB/RB with
// station tab cycling).
const PAD_ACTION_CONTEXT = Object.freeze({
  accept: 'both',
  map: 'both',
  steeringView: 'flight',
  pause: 'both',
  codex: 'flight',
  fire: 'flight',
  mine: 'flight',
  cargo: 'flight',
  boost: 'flight',
  brake: 'flight',
  breakRoll: 'flight',
  breakLeft: 'flight',
  breakRight: 'flight',
  cycleTarget: 'flight',
  cycleObject: 'flight',
  autoTarget: 'flight',
  countermeasure: 'flight',
  travelBurn: 'flight',
  bomb: 'flight',
  cycleBomb: 'flight',
  massline: 'flight',
  shove: 'flight',
  dock: 'flight',
  contextWheel: 'flight',
  // FB-003 chord-layer verbs are all flight-only: a modal owns the stick and the bumpers, so no
  // chord may reach through a screen.
  scanPulse: 'flight',
  telekinesis: 'flight',
  pin: 'flight',
  pull: 'flight',
  rig: 'flight',
  siteBeam: 'flight',
  cloak: 'flight',
  cruise: 'flight',
  deployBeacon: 'flight',
  deployShieldPylon: 'flight',
  jettisonLot: 'flight',
  gyreSnare: 'flight',
  reelIn: 'flight',
  reelOut: 'flight',
  cancel: 'modal',
  tabPrev: 'modal',
  tabNext: 'modal',
});
// CONTROLLER-1: A is PULL in flight and still UI accept on screens; B is SHOVE in flight and
// still cancel on screens. These are the designed flight-vs-modal arbitrations, kept for old
// remaps that left boost or the Line on A as well.
const PAD_SHARE_PAIRS = new Set(['accept|pull', 'accept|shove', 'accept|boost', 'accept|massline']);

export function gamepadShareAllowed(a, b) {
  if (a === b) return true;
  if (PAD_SHARE_PAIRS.has([a, b].sort().join('|'))) return true;
  const ca = PAD_ACTION_CONTEXT[a] || 'both';
  const cb = PAD_ACTION_CONTEXT[b] || 'both';
  return (ca === 'flight' && cb === 'modal') || (ca === 'modal' && cb === 'flight');
}

/**
 * The action that already owns `stdName` in `map` and may not share it with `action`, or null.
 * Used by the Settings capture for conflict detection and by the resolver to drop illegal shares
 * stored in a stale/hand-edited profile.
 */
export function findGamepadBindConflict(map, action, stdName) {
  for (const other in map) {
    if (other === action) continue;
    const list = map[other];
    if (!list || !list.includes(stdName)) continue;
    if (!gamepadShareAllowed(action, other)) return other;
  }
  return null;
}

/**
 * Resolved action -> [std button names] for the live settings. Player overrides at
 * settings.controls.gamepad.bindings replace an action's whole list; unknown actions/buttons and
 * illegal shares are dropped (canonical declaration order wins). With no overrides this returns
 * the frozen default map — callers on the hot tick path must not allocate.
 */
export function resolveGamepadBindings(settings) {
  const stored = settings && settings.controls && settings.controls.gamepad
    ? settings.controls.gamepad.bindings : null;
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return GAMEPAD_DEFAULT_BINDINGS;
  // A pad remap saved before the five powers names the old verbs (deployWell, dropBomb, …).
  // Carry each one to the power that owns its button now, unless the power has its own entry.
  const custom = { ...stored };
  for (const power of POWER_VERBS) {
    if (Object.prototype.hasOwnProperty.call(custom, power)) continue;
    const legacy = savedCodesForPower(stored, power);
    if (legacy !== undefined) custom[power] = legacy;
  }
  const owners = {}; // std button name -> [actions holding it]
  const claimable = (action, name) =>
    (owners[name] || []).every((other) => gamepadShareAllowed(action, other));
  const place = (action, names) => {
    const kept = [];
    for (const name of names) {
      if (!claimable(action, name)) continue;
      kept.push(name);
      (owners[name] || (owners[name] = [])).push(action);
    }
    return kept;
  };
  const sanitize = (raw) => {
    const names = Array.isArray(raw) ? raw : [raw];
    const out = [];
    for (const n of names) {
      if (typeof n === 'string' && isGamepadButtonName(n) && !out.includes(n)) out.push(n);
    }
    return out;
  };
  const has = (a) => Object.prototype.hasOwnProperty.call(custom, a);
  const out = {};
  // Pass 1: untouched actions keep their shipped defaults (the stock map is internally legal).
  // A saved remap always outranks a DEFAULT seat — G18-02 generalizes the old deployShieldPylon
  // rule: the one-set-of-keys reseat moved a dozen buttons, and a stored claim on one of them
  // keeps its meaning while the default action defers (wheel slice or rebind) instead of eating
  // the player's map.
  for (const action in GAMEPAD_DEFAULT_BINDINGS) {
    if (has(action)) continue;
    const defaults = GAMEPAD_DEFAULT_BINDINGS[action].filter(name => !Object.keys(GAMEPAD_DEFAULT_BINDINGS).some(other => has(other)
      && sanitize(custom[other]).includes(name) && !gamepadShareAllowed(action, other)));
    out[action] = place(action, defaults);
  }
  // Pass 2: overrides claim buttons in canonical order. An override that loses every button to a
  // disallowed share (corrupt or hand-edited profile) falls back to the action's default, so a
  // stored map can never leave the pad worse than stock. An explicitly empty list is a deliberate
  // unbind and stays empty.
  for (const action in GAMEPAD_DEFAULT_BINDINGS) {
    if (!has(action)) continue;
    const raw = custom[action];
    if (Array.isArray(raw) && raw.length === 0) { out[action] = []; continue; }
    const desired = sanitize(raw);
    // An all-invalid or fully conflicted override is corrupt data, not a choice — restore the
    // action's default rather than leave a dead verb.
    let kept = desired.length ? place(action, desired) : [];
    if (kept.length === 0) kept = place(action, GAMEPAD_DEFAULT_BINDINGS[action]);
    out[action] = kept;
  }
  return out;
}
