// src/data/inputBindingLabels.js — the binding tables and the label resolver every HUD / help /
// prompt surface prints for a flight action. Pure data and lookup logic: player rebinds win, then
// the active scheme, then classic defaults. Extracted leafward from systems/input.js (which
// re-exports it) so main-thread presentation can print honest key labels without evaluating the
// simulation. The live input tick stays in systems/input.js.

import { powerVerbFor, POWER_VERBS, savedCodesForPower } from './powerVerbBindings.js';
import { isSwarmControls, FLIGHT_CORE_KEYS } from './swarmControls.js';
import { contextActionAllowed, contextStockBindings } from './inputContexts.js';

/** The fixed mouse seat of telekinesis. Callers print it through resolveActionLabel(state, 'telekinesis'). */
export const TELEKINESIS_MOUSE_LABEL = 'RMB';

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
  pull:           ['Digit1'],
  shove:          ['Digit2'],
  pin:            ['Digit3'],
  rig:            ['Digit5'],
  breakRoll:      ['Space'], // edge: one press rolls the ship out of the way (flight owns the roll)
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
  bomb: ['Digit4'],            // the BOMB power's hotbar seat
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
  bomb: ['Digit4'],                  // the BOMB power's hotbar seat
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

// Explicit owners of saved custom codes, keyed by the resolved power (legacy aliases fold onto
// their power). Cached per bindings object — `binding()` runs every tick — and revalidated by
// entry identity/length, because the Settings screen mutates this same object in place when a
// player rebinds on the main lane (a fresh identity alone would serve the pre-rebind map there).
const explicitOwnerCache = new WeakMap();

function explicitSnapshotMatches(cfg, snapshot) {
  if (Object.keys(cfg).length !== snapshot.length) return false;
  for (const [owner, codes, length] of snapshot) {
    if (!Object.prototype.hasOwnProperty.call(cfg, owner) || cfg[owner] !== codes) return false;
    if (length >= 0 && cfg[owner].length !== length) return false;
  }
  return true;
}

function explicitOwnersByCode(cfg) {
  if (!cfg || typeof cfg !== 'object') return null;
  const cached = explicitOwnerCache.get(cfg);
  if (cached && explicitSnapshotMatches(cfg, cached.snapshot)) return cached.byCode;
  const byCode = new Map();
  const snapshot = [];
  for (const [owner, codes] of Object.entries(cfg)) {
    snapshot.push([owner, codes, Array.isArray(codes) ? codes.length : -1]);
    const powerOwner = powerVerbFor(owner);
    for (const code of Array.isArray(codes) ? codes : (codes ? [codes] : [])) {
      if (!code) continue;
      let owners = byCode.get(code);
      if (!owners) byCode.set(code, owners = new Set());
      owners.add(powerOwner);
    }
  }
  explicitOwnerCache.set(cfg, { byCode, snapshot });
  return byCode;
}

// Resolve the live binding for an action: player rebinds (settings) win, then the active scheme's
// table, then classic defaults. Always returns an array of codes.
//
// An old power verb name (deployWell, chargeDetonate, dropBomb, …) resolves to the power that now
// owns its key, so every surface still asking "which key fires X" reads the live power key. A
// custom code a player saved under an old name keeps driving its power (powerVerbs.js); settings
// only ever stores the actions a player changed, so an untouched save simply reads the new row.
export function binding(state, action) {
  const cfg = state.settings && state.settings.controls && state.settings.controls.bindings;
  const scheme = SCHEME_BINDINGS[activeScheme(state)];
  const power = powerVerbFor(action);
  // X5 P0 — LABELS STAY HONEST. This resolver feeds the Help sheet, HUD prompts and the tick.
  // Gating it by CONTEXT blanked every verb the player's current place refuses (a docked pilot
  // read "-" for the whole flight sheet, a fighter lost Travel burn), so the Adventure contexts
  // resolve the full binding here and the TICK gates in `_held` / `_heldExcept` / `_padEdge` /
  // `_padHeld`. Swarm is the one exception: S5's compact arcade set IS the run's published
  // contract, and `test/swarm-controls.test.mjs` pins that every Adventure-only verb is inert.
  if (isSwarmControls(state) && !contextActionAllowed(state, power)) return [];
  const saved = power === action ? (cfg && cfg[action]) : undefined;
  const custom = saved || (POWER_VERBS.includes(power) ? savedCodesForPower(cfg, power) : undefined);
  const list = custom
    || (contextStockBindings(state)?.[power] || undefined)
    || scheme[power] || DEFAULT_BINDINGS[power];
  // A code another action explicitly owns never also fires its stock seat (was boost/tether
  // only): a saved Comma cycleBomb must not strafe, a saved Digit2 pull must not shove.
  if (!custom && cfg) {
    const ownersByCode = explicitOwnersByCode(cfg);
    if (ownersByCode && ownersByCode.size) {
      const stock = Array.isArray(list) ? list : (list ? [list] : []);
      return stock.filter((code) => {
        const owners = ownersByCode.get(code);
        return !owners || (owners.size === 1 && owners.has(power));
      });
    }
  }
  return Array.isArray(list) ? list : (list ? [list] : []);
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
 * The label every HUD / help / prompt surface must print for a flight action.
 * An empty `fire` binding still has its fixed left mouse button.
 */
export function resolveActionLabel(state, action, { sep = '/', arrows = 'glyph', empty = '' } = {}) {
  // Telekinesis owns the right mouse button, fixed (the Line moved to F, which stays rebindable).
  if (action === 'telekinesis') return TELEKINESIS_MOUSE_LABEL;
  const codes = binding(state, action);
  if (!codes.length) {
    if (action === 'fire') return MOUSE_ACTION_LABELS.fire;
    return empty;
  }
  if (codes.length === 2 && codes.includes('ShiftLeft') && codes.includes('ShiftRight')) return 'Shift';
  // Two codes that print the same glyph (Backslash / IntlBackslash) are one label, not "\/\\".
  const keyboard = Array.from(new Set(codes.map((c) => formatBindingCode(c, { arrows })).filter(Boolean))).join(sep);
  return keyboard;
}
