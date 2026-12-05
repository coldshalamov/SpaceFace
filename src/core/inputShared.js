// Pure input vocabulary and DOM-event descriptors shared by the input system,
// presentation surfaces, and the sim-lane main adapter. Keep this module free of
// simulation system imports: it is evaluated before the title on phones.
import { isPlayerSaucer } from '../data/saucer.js';
import { massline2Flag } from '../data/featureFlags.js';
import { FLIGHT_CORE_KEYS, isSwarmControls } from '../data/swarmControls.js';
import { contextActionAllowed, contextStockBindings } from '../data/inputContexts.js';
import {
  POWER_VERBS, powerVerbFor, savedCodesForPower,
} from '../data/powerVerbs.js';

const VERB_BINDINGS = {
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
  // opt-in via accessibility.holdToToggle.{bulletTime,gyreSnare}.
  bulletTime:     [],   // level: hold for time dilation (bulletTime system owns meter)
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

const DEFAULT_BINDINGS = {   // CLASSIC scheme (1.x) + the new verbs
  forward:  ['KeyW', 'ArrowUp'],
  reverse:  ['KeyS', 'ArrowDown'],
  yawRight: ['KeyD', 'ArrowRight'],
  yawLeft:  ['KeyA', 'ArrowLeft'],
  // G18-02: strafe leaves the letters — Q is the context wheel, E is interact. The verbs stay
  // reachable as wheel latch slices and rebindable like every other action.
  strafeLeft:  [],
  strafeRight: [],
  fire:     [],                 // LMB fires
  brake:    ['KeyX'],           // R17: X is full stop; S/Down commands governed reverse thrust
  autoFire: [],
  countermeasure: [],          // deploy chaff/ECM (P1-7) — wheel tap by default, remappable
  bomb: ['Digit4'],            // the BOMB power's hotbar seat
  // The winch rides the wheel latch slices (or the Line's own hold grammar); both stay rebindable.
  reelIn:  [],
  reelOut: [],
  ...VERB_BINDINGS,
  // LMB fires; keyboard bindings are remappable.
};

const HELM_BINDINGS = {      // HELM ASSIST: mouse owns the nose, so A/D stay strafe here
  forward:  ['KeyW', 'ArrowUp'],
  reverse:  ['KeyS', 'ArrowDown'],
  yawRight: [],                // nose follows cursor — yaw keys retired in this scheme
  yawLeft:  [],
  strafeLeft:  ['KeyA', 'ArrowLeft'],
  strafeRight: ['KeyD', 'ArrowRight'],
  fire:     [],                // LMB only
  brake:    ['KeyX'],          // R17: X is full stop; S/Down commands governed reverse thrust
  autoFire: [],
  countermeasure: [],
  bomb: ['Digit4'],
  reelIn:  [],
  reelOut: [],
  ...VERB_BINDINGS,
};

export const PILOT_BINDINGS = {     // PILOT (default): keyboard flies, mouse fights
  forward:  ['KeyW', 'ArrowUp'],
  reverse:  ['KeyS', 'ArrowDown'],
  yawRight: ['KeyD', 'ArrowRight'],  // yaw, including under thrust
  yawLeft:  ['KeyA', 'ArrowLeft'],
  // G18-02: Q is the context wheel and E is interact — strafe moves to wheel latch slices.
  strafeLeft:  [],
  strafeRight: [],
  fire:     [],                      // LMB fires — the mouse is a weapon, not a rudder
  brake:    ['KeyX'],                // R17: X is full stop; S/Down commands governed reverse thrust
  autoFire: [],
  countermeasure: [],
  bomb: ['Digit4'],                  // the BOMB power's hotbar seat
  reelIn:  [],
  reelOut: [],
  ...VERB_BINDINGS,
};

const SCHEME_BINDINGS = { pilot: PILOT_BINDINGS, classic: DEFAULT_BINDINGS, 'helm-assist': HELM_BINDINGS };

// Active control scheme; pilot is the default — flight physics is the game's toy, and the toy
// is played with the keyboard while the mouse targets/fires/grapples. Helm-assist (mouse-nose)
// remains selectable for players who prefer cursor steering.
export function activeScheme(state) {
  const s = state.settings && state.settings.gameplay && state.settings.gameplay.controlScheme;
  return SCHEME_BINDINGS[s] ? s : 'helm-assist';
}

/**
 * Pure Pilot keyboard projection after rebind resolution.
 *
 * The live input tick and deterministic public-control harness share this one semantic owner:
 * A/D always yaws, strafe rides its own seats (rebound keys or the wheel latches), S reverses,
 * and the dedicated brake stops. A/D must not strafe under
 * thrust. Vectoring would then aim the path at nose + atan2(strafe, throttle), the hull would
 * sit out of its trail while the key was held, and the lead bound would not see it.
 */
export function projectPilotFlightControls({
  forward = false,
  reverse = false,
  brakeHeld = false,
  yawLeft = false,
  yawRight = false,
  strafeLeft = false,
  strafeRight = false,
  boost = false,
} = {}, out = null) {
  const side = (yawRight ? 1 : 0) - (yawLeft ? 1 : 0);
  const explicit = (strafeRight ? 1 : 0) - (strafeLeft ? 1 : 0);
  const projected = out && typeof out === 'object' ? out : {};
  projected.moveX = explicit;
  projected.moveZ = (forward ? 1 : 0) - (reverse ? 1 : 0);
  projected.turnIntent = side;
  projected.lineOrbit = side;
  projected.boost = boost === true;
  projected.brake = brakeHeld === true;
  return projected;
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
  // A returning player's explicit use of a restored default key takes precedence over stock.
  if (!custom && cfg && (power === 'boost' || power === 'tether')) {
    return list.filter(code => !Object.entries(cfg).some(([owner, codes]) =>
      owner !== power && (Array.isArray(codes) ? codes.includes(code) : codes === code)));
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

/** Mouse buttons are not remappable; empty `fire` still means the left mouse button. */
export const MOUSE_ACTION_LABELS = Object.freeze({ fire: 'LMB' });

/** Flight actions the default route teaches. Interface keys live in `src/ui/bindings.js`. */
export const TAUGHT_FLIGHT_ACTIONS = Object.freeze([
  'forward', 'reverse', 'brake', 'yawLeft', 'yawRight', 'strafeLeft', 'strafeRight',
  'boost', 'fire', 'autoFire', 'countermeasure', 'tether', 'reelIn', 'reelOut', 'contextWheel',
  'pull', 'shove', 'pin', 'bomb', 'rig', 'cycleBomb',
  'siteBeam', 'scanPulse', 'cruise', 'deployShieldPylon',
]);

/**
 * Live bound KeyboardEvent.code list for a flight action.
 * Player rebinds win, then the active scheme, then classic defaults.
 */
export function resolveActionCodes(state, action) {
  return binding(state, action);
}

/** Short player-facing name for one KeyboardEvent.code. */
export function formatBindingCode(code, { arrows = 'glyph' } = {}) {
  if (!code) return '';
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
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
  if (code === 'Backquote') return '`';
  if (code === 'Quote') return "'";
  if (code === 'Backslash' || code === 'IntlBackslash') return '\\';
  if (code === 'BracketLeft') return '[';
  if (code === 'BracketRight') return ']';
  if (code === 'Comma') return ',';
  if (code === 'Period') return '.';
  if (code === 'Minus') return '-';
  if (code === 'Equal') return '=';
  if (code === 'Semicolon') return ';';
  if (code === 'Quote') return "'";
  if (code === 'Slash') return '/';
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
  if (code === 'Mouse2' || code === 'mouse2') return 'RMB';
  // Last resort is never the raw DOM code: strip the mechanical prefix and split the camel case
  // ('NumpadEnter' never reaches here, 'IntlRo' → 'Ro', 'LaunchApp1' → 'Launch App').
  return code.replace(/^(Key|Digit|Numpad)/, '').replace(/([a-z])([A-Z])/g, '$1 $2') || code;
}

/**
 * The label every HUD / help / prompt surface must print for a flight action.
 * An empty `fire` binding still has its fixed left mouse button.
 */
export function resolveActionLabel(state, action, { sep = '/', arrows = 'glyph', empty = '' } = {}) {
  const codes = binding(state, action);
  if (!codes.length) {
    if (action === 'fire') return MOUSE_ACTION_LABELS.fire;
    // R17: right mouse is the Line's fixed seat, so an unbound keyboard seat still has a key —
    // never a blank or "unbound".
    if (action === 'tether') return 'RMB';
    return empty;
  }
  if (codes.length === 2 && codes.includes('ShiftLeft') && codes.includes('ShiftRight')) return 'Shift';
  // Two codes that print the same glyph (Backslash / IntlBackslash) are one label, not "\/\\".
  const keyboard = Array.from(new Set(codes.map((c) => formatBindingCode(c, { arrows })).filter(Boolean))).join(sep);
  // R17: right mouse is the fixed Line seat; the keyboard half remains the remappable binding.
  return action === 'tether' ? (keyboard ? `RMB / ${keyboard}` : 'RMB') : keyboard;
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
  '0': 'Digit0',
  ' ': 'Space',
  space: 'Space',
  arrowup: 'ArrowUp',
  arrowdown: 'ArrowDown',
  arrowleft: 'ArrowLeft',
  arrowright: 'ArrowRight',
  shift: 'ShiftLeft',
};

const OPPOSING_ACTIONS = new Map([
  ['forward', 'reverse'],
  ['reverse', 'forward'],
  ['yawRight', 'yawLeft'],
  ['yawLeft', 'yawRight'],
  ['strafeRight', 'strafeLeft'],
  ['strafeLeft', 'strafeRight'],
]);

export function eventCode(e) {
  if (e && e.code) return e.code;
  const key = e && typeof e.key === 'string' ? e.key.toLowerCase() : '';
  return KEY_CODE_FALLBACKS[key] || '';
}

export function actionForCode(state, code) {
  for (const action of Object.keys(DEFAULT_BINDINGS)) {
    if (binding(state, action).includes(code)) return action;
  }
  return null;
}

function clearActionCodes(state, keys, action, exceptCode) {
  for (const code of binding(state, action)) {
    if (code !== exceptCode) keys[code] = false;
  }
}

export function legacySteeringArrowHeld(state, keys, code, yawAction, strafeAction) {
  if (!keys[code]) return false;
  const custom = state.settings?.controls?.bindings;
  // These schemes share the same directional fallback at different throttle settings. An
  // explicit remap to a different action takes over that physical key across scheme changes.
  for (const action in custom) {
    if (!Object.hasOwn(custom, action) || action === yawAction || action === strafeAction) continue;
    const codes = custom[action];
    if (Array.isArray(codes) ? codes.includes(code) : codes === code) return false;
  }
  return true;
}

/**
 * Deterministic keyboard event transition shared by the DOM listener and fixed-tick harnesses.
 * Ordinary opposing axes retain last-input-wins; a player saucer keeps both for cancellation.
 * Dedicated actions such as
 * brake do not need an impossible simultaneous-axis state.
 */
export function transitionFlightKeyState(
  state,
  currentKeys = {},
  {
    code = '',
    pressed = false,
    blocked = false,
  } = {},
) {
  const nextKeys = Object.assign(Object.create(null), currentKeys);
  if (typeof code !== 'string' || code.length === 0) return nextKeys;
  if (blocked || pressed !== true) {
    nextKeys[code] = false;
    return nextKeys;
  }
  const action = actionForCode(state, code);
  const opposingAction = action && OPPOSING_ACTIONS.get(action);
  // A disc averages physically held directions. Conventional ships retain last-input-wins.
  const saucer = isPlayerSaucer(state?.entities?.get?.(state?.playerId));
  if (opposingAction && !saucer) {
    clearActionCodes(state, nextKeys, opposingAction, code);
  }
  nextKeys[code] = true;
  return nextKeys;
}


export function isTextEntryTarget(target) {
  if (!target || typeof target.closest !== 'function') return false;
  return !!target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""], [data-text-input]');
}

export function isUiCommandTarget(target) {
  if (!target || typeof target.closest !== 'function') return false;
  return !!target.closest('button, [role="button"], a[href], input, textarea, select, [contenteditable="true"], [contenteditable=""], #ui-root, #screens');
}

// --- sim-lane overrides ------------------------------------------------------
// When the whole sim runs in a worker (simLane=worker), DOM facts the reducer
// needs — viewport size and the modal-body latch — cannot be read there. The
// main lane ships them in as lane overrides; `null` keeps the DOM read for the
// main lane. The fold arrives over the command channel before any tick applies
// it, so both lanes reduce identical inputs.
let _laneViewport = null;      // {width, height} — replaces innerWidth/innerHeight
let _laneModalActive = null;   // boolean — replaces the document.body class read

export function laneViewport() {
  return _laneViewport;
}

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

export function syncPointerScreen(state, x, y) {
  if (!state || !state.input || !Number.isFinite(x) || !Number.isFinite(y)) return;
  const pointerScreen = state.input.pointerScreen || (state.input.pointerScreen = { x: 0, y: 0, active: false });
  pointerScreen.x = x;
  pointerScreen.y = y;
  pointerScreen.active = true;
}

export function viewportSize() {
  if (_laneViewport) return { width: _laneViewport.width, height: _laneViewport.height };
  return {
    width: typeof innerWidth === 'number' ? Math.max(1, innerWidth) : 1,
    height: typeof innerHeight === 'number' ? Math.max(1, innerHeight) : 1,
  };
}

export function centeredPointer() {
  const { width, height } = viewportSize();
  return {
    width,
    height,
    cx: width * 0.5,
    cy: height * 0.5,
  };
}

function neutralAutoTargetVector() {
  return { active: false, screenX: 0, screenY: 0, worldX: 0, worldZ: 0, magnitude: 0 };
}

export function shouldNeutralizeFlightInput(state, modalActive = false) {
  const stack = state && state.ui && state.ui.screenStack;
  return !state || state.mode !== 'flight' || !!(stack && stack.length)
    || modalActive === true || !!(state.input && state.input.blocked) || state.render?.contextRecovery?.simPaused === true;
}

export function writeAutoTargetVector(
  inp,
  worldX = 0,
  worldZ = 0,
  active = false,
  screenX = worldX,
  screenY = worldZ,
  magnitudeOverride = null,
) {
  const vector = inp.autoTargetVector && typeof inp.autoTargetVector === 'object'
    ? inp.autoTargetVector
    : (inp.autoTargetVector = neutralAutoTargetVector());
  const x = Number.isFinite(worldX) ? worldX : 0;
  const z = Number.isFinite(worldZ) ? worldZ : 0;
  const magnitude = active
    ? Math.min(1, Number.isFinite(magnitudeOverride) ? magnitudeOverride : Math.hypot(x, z))
    : 0;
  vector.active = magnitude > 0.001;
  vector.screenX = Number.isFinite(screenX) ? Math.max(-1, Math.min(1, screenX)) : 0;
  vector.screenY = Number.isFinite(screenY) ? Math.max(-1, Math.min(1, screenY)) : 0;
  vector.worldX = vector.active ? x : 0;
  vector.worldZ = vector.active ? z : 0;
  vector.magnitude = vector.active ? magnitude : 0;
  return vector;
}


export function activePlayerLine(state) {
  const player = state?.player;
  return player?.tether?.active ? player.tether : (player?.remoteMassline?.active ? player.remoteMassline : null);
}


// --- normalized DOM-event reducers -------------------------------------------
// One DOM event, one descriptor, one reducer — shared by the real DOM adapter
// (descriptors built from live events on the presenting lane) and the sim-lane
// path (descriptors shipped to the sim's realm via ingestLaneDomEvent). Field
// names are the wire contract. `uiCommand`/`offCanvas`/`neutralize` are computed
// on the realm that owns the DOM — the sim realm replays them verbatim.
const EMPTY_SUBMITTED_LINE_PREVIEW = Object.freeze({
  submittedPicture: true, selected: null, aim: Object.freeze({ active: false }),
});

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
    timeStamp: e.timeStamp,
    capturedAt: eventCaptureWallMs(e),
    blocked: modalInputActive() || isTextEntryTarget(e.target) || isUiCommandTarget(e.target)
      || state?.render?.contextRecovery?.simPaused === true,
  };
  if (!d.blocked && !d.repeat && actionForCode(state, d.code) === 'tether') {
    d.tetherAttachment = captureDisplayedLineIdentity(state);
    if (d.capturedAt !== null) d.pressWallMs = d.capturedAt;
    if (!d.tetherAttachment) {
      // An empty submission is also authoritative for the press. Preserve it across the input lane.
      if (massline2Flag('enabled') && typeof state?.render?.getSubmittedLineMark === 'function') {
        d.tetherPreview = state.render.getSubmittedLineMark() ?? EMPTY_SUBMITTED_LINE_PREVIEW;
        return d;
      }
      const preview = aimSample === undefined ? state?.masslineAcquisition : null;
      const input = state?.input;
      const aim = (typeof aimSample === 'function' ? aimSample() : aimSample) || (input?.aimWorld && {
        ...input.aimWorld,
        active: (input.aimIntentActive ?? input.pointerScreen?.active === true)
          && !(input.autoFire && input.autoAim?.targetId != null),
      });
      d.tetherPreview = {
        ...preview,
        selected: preview?.selected ? { ...preview.selected } : null,
        aim: Number.isFinite(aim?.x) && Number.isFinite(aim?.z) ? { ...aim } : { active: false },
      };
    }
  }
  return d;
}

export function flightKeyUpDescriptor(event) {
  return { type: 'keyup', code: eventCode(event), pressed: false,
    timeStamp: event.timeStamp, capturedAt: eventCaptureWallMs(event) };
}

export function flightMouseDownDescriptor(event, canvas, pointer, state = null, aimSample) {
  const d = {
    ...pointer,
    type: 'mousedown',
    offCanvas: !!(canvas && event.target !== canvas),
    button: event.button,
    timeStamp: event.timeStamp,
    capturedAt: eventCaptureWallMs(event),
  };
  // R17: right mouse is the fixed mouse seat of the Line. Capture the same press picture as F.
  if (event.button === 2 && state && !d.offCanvas) {
    d.tetherAttachment = captureDisplayedLineIdentity(state);
    if (d.capturedAt !== null) d.pressWallMs = d.capturedAt;
    if (!d.tetherAttachment) {
      if (massline2Flag('enabled') && typeof state?.render?.getSubmittedLineMark === 'function') {
        d.tetherPreview = state.render.getSubmittedLineMark() ?? EMPTY_SUBMITTED_LINE_PREVIEW;
      } else {
        const preview = aimSample === undefined ? state?.masslineAcquisition : null;
        const input = state?.input;
        const aim = (typeof aimSample === 'function' ? aimSample() : aimSample) || (input?.aimWorld && {
          ...input.aimWorld,
          active: (input.aimIntentActive ?? input.pointerScreen?.active === true)
            && !(input.autoFire && input.autoAim?.targetId != null),
        });
        d.tetherPreview = {
          ...preview,
          selected: preview?.selected ? { ...preview.selected } : null,
          aim: Number.isFinite(aim?.x) && Number.isFinite(aim?.z) ? { ...aim } : { active: false },
        };
      }
    }
  }
  return d;
}

export function bindFlightPointerSurface({ bus, canvas, windowTarget, onMouseDown, onCanvasChanged, suppressContextMenu }) {
  let disposed = false;
  const mouseDown = (event) => {
    onMouseDown(event, canvas);
    if (event.button === 1 && typeof event.preventDefault === 'function') event.preventDefault();
  };
  const contextMenu = (event) => event.preventDefault();
  const attach = () => {
    const surface = canvas || windowTarget;
    surface.addEventListener?.('mousedown', mouseDown);
    if (suppressContextMenu) surface.addEventListener?.('contextmenu', contextMenu);
  };
  const detach = () => {
    const surface = canvas || windowTarget;
    surface.removeEventListener?.('mousedown', mouseDown);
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


export const HOLD_TO_TOGGLE_ACTIONS = Object.freeze([
  'boost', 'brake', 'bulletTime', 'gyreSnare', 'massline', 'reelIn', 'reelOut',
]);

export function selectedWorldSiteTarget(state) {
  const id = state && state.player && state.player.targetId;
  const entity = id != null && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(id)
    : null;
  return entity && entity.alive !== false && entity.data && entity.data.worldSiteTargetable === true
    ? entity
    : null;
}

