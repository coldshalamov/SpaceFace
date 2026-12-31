// Help / codex screen (ARCHITECTURE §5.6; design/specs/09; design/frontend/ORRERY.md §6 Meta).
//
// ORRERY: six instruments behind one tab ladder, no table anywhere.
// - CONTROLS is the Controls Rig (src/ui/orrery/helpRig.js): the player's own hull in its plan render on a
//   lit berth, its verb stations round it on leaders to the parts they drive, each binding a lit key
//   glyph. "Press anything": while Help is open every key, mouse button and pad button is echoed on the
//   rig -- the glyph flares, a pulse runs the leader into the ship and the part lights -- and on the
//   ladder of every key beside it. Nothing is dispatched: Help is a modal, the flight input layer is
//   neutralised under it, and the echo only reads raw events.
// - LOOPS turns an orrery of the six core loops; SHIPS stands the chosen hull in a dial of arc gauges;
//   COMMODITIES lays every good on one price scale you scrub; ORES opens an asteroid type into its ore
//   mix; FACTIONS puts the fourteen crests on an orbit (src/ui/orrery/helpInstruments.js, crestOrbit.js).
// The Controls tab reads the LIVE keybindings the player set in Settings → Controls
// (state.settings.controls.bindings), falling back to the input system's DEFAULT_BINDINGS for flight
// actions and the UI binding registry for fixed interface actions, so the help always reflects what
// the keys actually do. Dismissed via the Close word or ESC (screen manager handles ESC).
// `.sf-help-now`, `.sf-tab` and `.sf-lc__search` stay on their elements as hooks.

import { nav } from '../screenNavigation.js';
import { menuBackLabel } from '../orrery/menuPrint.js';
import { isTextEntryTarget } from '../../input/textEntry.js';
import { SHIPS, SHIP_BY_ID } from '../../data/ships.js';
import { kicksInTank } from '../../data/hullFeel.js';
import { COMMODITIES , COMMODITY_BY_ID } from '../../data/commodities.js';
import { inShipStores, storeCapacity } from '../../systems/shipStores.js';
import { ORES, ASTEROIDS } from '../../data/mining.js';
import { FACTION_META, FACTION_BY_ID } from '../../data/factions.js';
import { createListControls } from '../listControls.js';
import { formatBindingCode, keyboardActionLabel, resolveActionCodes } from '../../data/inputBindingLabels.js';
import { isChaseFlight } from '../../core/flight/chaseFlight.js';
import { powersFireOnPress } from '../../systems/powerVerbs.js';
import { telekinesisOwned } from '../../data/telekinesis.js';
import { staticVerbSentence } from '../../data/arsenalWords.js';
import { TARGET_LINE, TARGET_KEY_HOSTILE, TARGET_KEY_OBJECT } from '../targetKeys.js';
import { readCloakState, resolveArsenalPresentation } from '../../data/arsenalPresentation.js';
import { resolveGamepadBindings, GAMEPAD_DEFAULT_BINDINGS, GAMEPAD_BUTTON_LABELS, gamepadButtonNames, gamepadButtonLabels } from '../../systems/gamepad.js';
import { BINDINGS, VIEW_CLICK_LABEL, missionLogPadRoute, gamepadGlyphForAction, steeringViewKeys } from '../bindings.js';
import { SLICES } from '../contextWheel.js';
import { FLIGHT_ZOOM_HELP, isSwarmControls } from '../../data/swarmControls.js';
import { contextActionAllowed, contextHelpRows, contextUiAllowed, inputContextFor } from '../../data/inputContexts.js';
import { el, words, settle, cue, stack, panel, grid, row } from '../kit/index.js';
import { decorateEntityNode } from '../entityResolver.js';
import { injectDeckplate } from '../deckplate/index.js';
import { injectHelpLayouts } from '../orrery/helpLayouts.js';
import { createControlsRig, createInputEcho } from '../orrery/helpRig.js';
import { createLoopOrrery, createHullDial, createPriceDial, createOreMix, keyGlyph } from '../orrery/helpInstruments.js';
import { commodityGlyphHtml } from '../views/commodityGlyphs.js';
import { createCrestOrbit } from '../orrery/crestOrbit.js';
import { syncScrollExtent } from '../orrery/scrollExtent.js';
import { decrypt } from '../orrery/text.js';
import { reducedMotion } from '../orrery/motion.js';
import { requestUiFrame } from '../uiFrameClock.js';

export function legalityRole(legality) {
  if (legality === 'contraband') return 'foe';
  if (legality === 'restricted') return 'goal';
  return 'calm';
}

// The control profile the Controls tab describes (settings.gameplay.controlScheme; the Settings
// screen offers the same two). Named in the title's second line.
const SCHEME_NAMES = { pilot: 'Pilot', classic: 'Classic Throttle' };
function profileName(state) {
  const scheme = state && state.settings && state.settings.gameplay && state.settings.gameplay.controlScheme;
  return (SCHEME_NAMES[scheme] || SCHEME_NAMES.pilot) + ' profile';
}
/** The title's second line on Controls: the control scheme the rig describes. */
function schemeLine(state) {
  const scheme = state && state.settings && state.settings.gameplay && state.settings.gameplay.controlScheme;
  return 'Control scheme · ' + (SCHEME_NAMES[scheme] || SCHEME_NAMES.pilot);
}

// action -> default human-readable key. Sections group the rows.
// Each row: [label, actionId (or null for fixed/non-rebindable), documented default text].
// actionId matches the input system's binding() keys. UI-owned keys (dock/map/tech/…) are
// handled in src/ui/input.js and are NOT rebindable, so they carry null + a registry label.
function liveBoostLabel(state) {
  const codes = resolveActionCodes(state, 'boost');
  if (!codes.length) return '';
  return codes.every((c) => String(c).startsWith('Shift'))
    ? 'Shift'
    : keyboardActionLabel(state, 'boost');
}

function liveLineLabel(state) {
  return keyboardActionLabel(state, 'tether', { sep: ' / ' }) || UNBOUND_BY_PLAYER;
}

const POWER_SUMMARY_ACTIONS = Object.freeze(['pull', 'shove', 'pin', 'bomb', 'rig']);

// The Powers summary row names the five live power keys in order: the default 1–5 reads as one
// range, any rebound mix prints each key, and an unbound power says so instead of keeping a
// phantom key.
function livePowersLabel(state) {
  const labels = POWER_SUMMARY_ACTIONS.map((action) => keyboardActionLabel(state, action, { sep: ' / ' }));
  if (labels.every((label, i) => label === String(i + 1))) return '1–5';
  if (!labels.some(Boolean)) return UNBOUND_BY_PLAYER;
  return labels.map((label) => label || 'not set').join(' / ');
}

// INF-059: the gamepad section printed stock button names as literals, so a pad remap
// (Settings → Controls, PQ-164.01) re-labeled the dock chip and the pad itself while the game's
// own instructions kept teaching the old buttons. The section is now a projection of the resolved
// pad map. The sheet is a PROJECTION of the resolved map on both paths: a stock map (or none)
// renders the dual Xbox/PlayStation register, a remapped map names each action's current button,
// and an action with no button says so honestly instead of printing a phantom one.
export const GAMEPAD_ROW_ACTIONS = Object.freeze([
  ['Hold to fire', 'fire', (g) => g],
  ['Mine beam', 'mine', (g) => g],
  ['Boost', 'boost', (g) => g],
  // G18-02: the overflow verbs are the wheel's slices; hold-Y names the wheel itself.
  ['Context wheel (hold: aim a slice, release to choose)', 'contextWheel', (g) => `hold ${g}`],
  ['Brake / full stop', 'brake', (g) => g],
  ['Shove: blasts things back', 'shove', (g) => g],
  ['Accept / confirm', 'accept', (g) => g],
  ['Rope', 'massline', (g) => g],
  ['Countermeasure', 'countermeasure', (g) => g],
  ['Bomb (press again to detonate)', 'bomb', (g) => g],
  ['Cycle bombs', 'cycleBomb', (g) => g],
  ['Target enemy (Tab)', 'cycleTarget', (g) => g],
  ['Open chart', 'map', (g) => g],
  ['Open codex', 'codex', (g) => `${g} (or Pause → Codex)`],
  ['Pause', 'pause', (g) => g],
  ['Dock / activate', 'dock', (g) => `${g} (when prompted)`],
  ['Cancel / back', 'cancel', (g) => g],
  ['Station tab: previous', 'tabPrev', (g) => g],
  ['Station tab: next', 'tabNext', (g) => g],
  ['Travel burn', 'travelBurn', (g) => g],
  ['Auto-target', 'autoTarget', (g) => g],
  // FB-003 chord layer — LB is the shift.
  ['Scanner pulse', 'scanPulse', (g) => g],
  ['Pin (anchor)', 'pin', (g) => g],
  ['Pull (gravity well)', 'pull', (g) => g],
  ['Plow (clearing wedge)', 'rig', (g) => g],
  ['World Site beam', 'siteBeam', (g) => g],
  ['Cloak', 'cloak', (g) => g],
  ['Cruise drive', 'cruise', (g) => g],
  ['Deploy nav beacon', 'deployBeacon', (g) => g],
  ['Jettison cargo lot', 'jettisonLot', (g) => g],
  ['Cargo bag (open / close)', 'cargo', (g) => g],
  ['Gather (hold: gather; release: throw)', 'gyreSnare', (g) => g],
  ['Shield pylons (place / link / recall)', 'deployShieldPylon', (g) => g],
  ['Chase / overhead camera', 'steeringView', (g) => g],
  ['Telekinesis (opens one box; RT throws along your aim)', 'telekinesis', (g) => g],
  ['Target object (Shift-Tab)', 'cycleObject', (g) => g],
  ['Roll', 'breakRoll', (g) => g],
  ['Roll left (flick the move stick left twice)', 'breakLeft', (g) => g],
  ['Roll right (flick the move stick right twice)', 'breakRight', (g) => g],
  ['Reel the Rope in', 'reelIn', (g) => g],
  ['Reel the Rope out', 'reelOut', (g) => g],
]);

// Every entry of GAMEPAD_DEFAULT_BINDINGS gets a row, so the row list IS the sheet's order.
// Gaps between action rows are the static ones above; see gamepadControlRows.
const ROVER_ROW = 'Set the rover down on a rock in reach';
const GAMEPAD_ROW_ORDER = Object.freeze([
  'Fly (yaw + throttle)', 'Aim weapons',
  'Hold to fire', 'Mine beam', 'Boost', 'Context wheel (hold: aim a slice, release to choose)', 'Brake / full stop', 'Shove: blasts things back', 'Accept / confirm',
  'Rope', 'Countermeasure', 'Bomb (press again to detonate)', 'Cycle bombs',
  'Target enemy (Tab)', 'Open chart', 'Open codex', 'Open mission log', 'Pause', 'Dock / activate',
  'Cancel / back', 'Station tab: previous', 'Station tab: next', 'Travel burn', 'Auto-target',
  'Cloak', 'Cruise drive',
  'Scanner pulse', 'Pin (anchor)', 'Pull (gravity well)', 'Plow (clearing wedge)',
  'World Site beam', 'Deploy nav beacon', 'Jettison cargo lot', 'Cargo bag (open / close)',
  'Gather (hold: gather; release: throw)',
  'Shield pylons (place / link / recall)',
  'Chase / overhead camera',
  'Telekinesis (opens one box; RT throws along your aim)', 'Target object (Shift-Tab)',
  'Roll', 'Roll left (flick the move stick left twice)', 'Roll right (flick the move stick right twice)',
  'Reel the Rope in', 'Reel the Rope out',
  ROVER_ROW,
]);

// The static rows carry no action, so their text is authored here. Everything else is derived.
const GAMEPAD_STATIC_TEXT = Object.freeze({
  'Fly (yaw + throttle)': 'Left stick',
  'Aim weapons': 'Right stick',
});

// Two different reasons a row can name no button. A player who cleared a binding chose that; a
// verb the game ships with no default button at all is on the context wheel under G18-02 — the
// sheet says where it lives instead of calling it a gap.
const UNBOUND_BY_PLAYER = 'Not set. Set it in Settings';
// Every verb the context wheel actually carries, straight from the wheel's own slice list (SLICES)
// — one source for "no seat of its own but still reachable". Both the keyboard rows and the pad
// rows ask this set, so a verb the wheel does not hold is never taught as a wheel route.
const WHEEL_SLICE_ACTIONS = Object.freeze(new Set(SLICES.map((s) => s.action)));

const GAMEPAD_ROW_BY_LABEL = new Map(GAMEPAD_ROW_ACTIONS.map((row) => [row[0], row]));


/**
 * The Gamepad section: one projection, one code path. `map` is the resolved pad map (see
 * resolveGamepadBindings); a null or stock map renders the dual register, because only the shipped
 * layout is entitled to the Xbox/PlayStation pairing. A chord names every button it holds.
 */
export function gamepadControlRows(map) {
  const stock = map == null || map === GAMEPAD_DEFAULT_BINDINGS;
  // A null map is "no overrides configured", which IS the default map — resolve it rather than
  // letting the lookup read through an empty object.
  const resolved = map == null ? GAMEPAD_DEFAULT_BINDINGS : map;
  return GAMEPAD_ROW_ORDER.map((label) => {
    if (label === 'Open mission log') return [label, null, missionLogPadRoute(resolved, { dual: stock })];
    if (label === ROVER_ROW) {
      const wheel = gamepadButtonLabels('contextWheel', resolved, { dual: stock }).join(' or ');
      return [label, null, wheel ? `hold ${wheel}, choose Rover` : UNBOUND_BY_PLAYER];
    }
    if (GAMEPAD_STATIC_TEXT[label]) return [label, null, GAMEPAD_STATIC_TEXT[label]];
    const [, action, format] = GAMEPAD_ROW_BY_LABEL.get(label);
    const labels = gamepadButtonLabels(action, resolved, { dual: stock });
    if (!labels.length) {
      // G18-02: a slice with no pad seat lives on the wheel — name the wheel's own button.
      if (WHEEL_SLICE_ACTIONS.has(action)) {
        const wheel = gamepadButtonLabels('contextWheel', resolved, { dual: stock }).join(' or ') || 'Y';
        return [label, null, `hold ${wheel} — context wheel`];
      }
      // A player who cleared a binding chose that; a verb the game ships with no default button is
      // the game's own gap, and saying otherwise blames the profile for the design.
      const shipped = gamepadButtonNames(action, GAMEPAD_DEFAULT_BINDINGS);
      return [label, null, shipped.length ? UNBOUND_BY_PLAYER : 'No default button. Set it in Settings'];
    }
    // A dual Xbox/PlayStation spelling already uses ' / ' as its own separator, so a chord must
    // join with ' or ' — otherwise the two separators are indistinguishable in the cell.
    return [label, null, format(labels.join(' or '))];
  });
}

// X5 final review: the short context card dropped refused verbs, but the long reference below it
// still taught Star-map / Local map / Tech tree / Codex in a fight. The gates own "may this act";
// the sheet only labels what the gate refuses. A row keeps its label (the echo and pad lookups key
// off it) and carries the reason as an optional fourth cell.
const UNAVAILABLE_IN_COMBAT = 'Unavailable in combat';
// The telekinesis row on the Flight sheet (a locked pilot's row adds where it opens). The diagram's
// right-mouse station and the echo find the row by this start.
const TK_ROW = 'Telekinesis · Right-drag to box a group in slow motion. Click to throw it toward the pointer, or left-drag a direction.';
const UI_ACTION_BY_ROW = Object.freeze(new Map([
  ['Chart', 'starmap'],
  ['Local system map', 'localmap'],
  ['Pilot Tree', 'techTree'],
  ['Codex', 'codex'],
  ['Mission log', 'missionLog'],
  ['Cargo hold', 'cargo'],
  ['Comms log', 'comms'],
  ['Pause', 'pause'],
  ['Help', 'help'],
  ['Open chart', 'starmap'],
  ['Open local map', 'localmap'],
  ['Open codex', 'codex'],
  ['Open mission log', 'missionLog'],
  ['Pause / Help route', 'help'],
]));

/** Why a long-sheet row is not available where the player is, or null when it is. */
function unavailableNote(state, label, action) {
  if (inputContextFor(state) !== 'combat') return null;
  if (action) return contextActionAllowed(state, action) ? null : UNAVAILABLE_IN_COMBAT;
  const uiAction = UI_ACTION_BY_ROW.get(label);
  return uiAction && !contextUiAllowed(state, uiAction) ? UNAVAILABLE_IN_COMBAT : null;
}

// The Q wheel seats its Cloak slice only for a fitted shroud (contextWheel.js's cloakFitted reads
// this same sim flag). The sheet's verb rows follow the wheel so a pilot with no cloak is not taught
// a verb they cannot use; Settings keeps the key binding so it can be rebound before one is owned.
// The sim refreshes `available` only on a flight tick and a station freezes the sim, so a pilot who
// fits their first cloak at Outfitting still reads the owned-ship fittings until they launch.
function cloakFitted(state) {
  const runtime = state && state.massline2 && state.massline2.cloak;
  if (runtime && runtime.available === true) return true;
  return readCloakState(state).state !== 'unavailable';
}

const FREE_STICK = 'Fly and turn toward the stick';
const LINKED_STICK = 'Thrust in any direction';
const LINKED_AIM = 'Aim and turn toward the sight';
const CHASE_STICK = 'Bank left or right · push to dive · pull to climb';
const CHASE_VERBS = { forward: 'Pitch down', reverse: 'Pitch up', yawLeft: 'Bank left', yawRight: 'Bank right' };

export function controlSections(state) {
  const chase = isChaseFlight(state);
  const lefty = state?.settings?.controls?.touch?.layout === 'lefty';
  const viewNote = chase
    ? 'Bank or pitch to start cruising. Release to level out. Brake to stop.'
    : 'In 3D chase, the thrust keys pitch down and up. The turn keys bank.';
  // S5: a live Swarm run's Help is the compact arcade set only — nothing Adventure on the card.
  if (isSwarmControls(state)) {
    const pad = resolveGamepadBindings(state.settings);
    const rows = contextHelpRows(state, action => {
      if (action === 'steeringView') return steeringViewKeys(pad);
      if (Object.hasOwn(CHASE_VERBS, action)) return formatBindingCode(resolveActionCodes(state, action)[0]) || 'Not set';
      const keyboard = BINDINGS[action]?.label || keyboardActionLabel(state, action);
      if (!chase || !['brake', 'boost', 'breakRoll'].includes(action)) return keyboard;
      return [keyboard, ...gamepadButtonLabels(action, pad)].filter(Boolean).join(' / ');
    }).map(([keys, verb]) => {
      if (verb === 'Chase / overhead camera') return [verb, null, keys, viewNote];
      if (chase && verb === 'Thrust') return ['Pitch down · pitch up', null, keys];
      if (chase && verb === 'Turn') return ['Bank left · bank right', null, keys];
      return [verb, null, keys];
    });
    if (chase) rows.splice(2, 0, [CHASE_STICK, null, 'Left stick']);
    return [['Controls', rows]];
  }
  // The words for the powers, the fitted weapons and the combination come from the arsenal presentation
  // (one source: the same sentences the rail's tips read), never retyped on this sheet.
  const arsenal = resolveArsenalPresentation(state || {});
  const power = (id, action) => [`${arsenal.entries[id].name} — ${staticVerbSentence(id)}`, action];
  // G18-02: a flight verb with no key seat that lives on the context wheel names the wheel
  // instead of an em-dash; verbs that are NOT wheel slices never falsely claim the wheel.
  const wheelKey = keyboardActionLabel(state, 'contextWheel', { sep: ' ' }) || 'Q';
  // A verb a keyboard player has no key for (and no wheel seat) gets no row: an emptied reel key drops
  // its row, and Gather and the combination that teaches it wait until Gather has a key.
  const bound = (action) => !!keyboardActionLabel(state, action);
  const gatherBound = bound('gyreSnare');
  const tkKey = keyboardActionLabel(state, 'telekinesis', { sep: ' / ', empty: 'RMB' });
  const tkNote = telekinesisOwned(state) ? '' : ' (opens in the Pilot Tree: Powers, pilot level 3)';
  const withWheelDef = (rows) => rows.map((r) => (r[1] && r.length === 2
    && !keyboardActionLabel(state, r[1])
    && WHEEL_SLICE_ACTIONS.has(r[1])
    ? [r[0], r[1], `hold ${wheelKey} — context wheel`]
    : r));
  const steerRows = [
    [chase ? 'Bank right to turn' : 'Steer right (yaw + bank)', 'yawRight'],
    [chase ? 'Bank left to turn' : 'Steer left (yaw + bank)', 'yawLeft'],
  ];
  // gamepadControlRows stays the pure projection (its stock callers pin every row, Cloak included);
  // the Help section drops the Cloak row for an unfitted pilot, same gate as the Flight list below.
  const padRows = gamepadControlRows(resolveGamepadBindings(state && state.settings));
  const scheme = state?.settings?.controls?.gamepad?.scheme;
  if (chase) padRows[0] = [CHASE_STICK, null, 'Left stick', 'The right stick aims independently.'];
  else if (scheme === 'twinstick') {
    padRows[0][0] = LINKED_STICK;
    padRows[1][0] = LINKED_AIM;
  } else if (scheme !== 'drive') padRows[0][0] = FREE_STICK;
  const helpPadRows = cloakFitted(state) ? padRows : padRows.filter(([label]) => label !== 'Cloak');
  const sections = [
    // The one flight list (lead, FH1-HELP-SETTINGS-WORDS-1): every flight key once, the verbs a pilot
    // uses every minute first (fly, shoot, the Line, telekinesis, target, the powers), then the wheel
    // and the verbs that live on it.
    ['Flight', withWheelDef([
      [chase ? 'Pitch down to dive' : 'Throttle forward', 'forward'],
      [chase ? 'Pitch up to climb' : 'Brake, then reverse', 'reverse'],
      ...steerRows,
      // A and D steer; the lateral thrusters sit on the < > pair (a rebind to none drops the rows).
      ...(bound('strafeLeft') ? [['Lateral thruster (left)', 'strafeLeft']] : []),
      ...(bound('strafeRight') ? [['Lateral thruster (right)', 'strafeRight']] : []),
      ['Brake / full stop', 'brake'],
      ['Evasive roll toward your turn or away from your sight. Break missile lock and dodge hits mid-roll. Keep it held to slide: your turn keys push you sideways and the nose stays on target.', 'breakRoll'],
      ['Boost. Tap to kick your ship the way your turn, forward or back keys point. Keep it held to run. Each kick takes a notch from your boost tank, and a low tank kicks softer.', 'boost'],
      ['Hold to fire. Keep shooting as you steer or use the Rope.', 'fire'],
      // What is actually fitted, and what its fitted modifiers change (the compiled result, in plain words).
      ...arsenal.weapons.slice(0, 4).map((w) => [`${w.name} — ${[w.sentence, ...w.changes].join(' ')}`, 'fire']),
      ['Rope: tap to rope under aim (or Shift-Tab object). Steer to orbit. Tap again to let go and launch yourself.', 'tether'],
      ...(bound('reelIn') ? [['Reel the Rope in', 'reelIn']] : []),
      ...(bound('reelOut') ? [['Reel the Rope out', 'reelOut']] : []),
      // Right mouse is telekinesis (owner 2026-12-07): the world slows, drag boxes round what you want
      // to move, drag an arrow, let go. The Line is its own key.
      [TK_ROW + tkNote, null, tkKey],
      ['Telekinesis: clear the boxes', null, 'Backspace'],
      // Targeting (owner 2026-12-07): Tab picks the next enemy, Shift-Tab an object; the guns lead the pick.
      [TARGET_LINE, null, `${TARGET_KEY_HOSTILE} / ${TARGET_KEY_OBJECT}`],
      // The five powers (owner 2026-10-22): one row each, in number-row order. Row 493: how a
      // power key behaves follows Settings → Gameplay → Powers.
      powersFireOnPress(state)
        ? ['Powers: each acts the moment you press its key, at the cursor', null, livePowersLabel(state)]
        : ['Powers (aim first is on): hold Pull, Pin or Bomb to see what it moves, let go to use it', null, livePowersLabel(state)],
      power('pull', 'pull'),
      power('shove', 'shove'),
      power('pin', 'pin'),
      power('bomb', 'bomb'),
      power('rig', 'rig'),
      // The bomb cycle follows the five so 1–5 read as one block.
      ['Cycle bombs (the sticky charge, then your loaded bombs)', 'cycleBomb'],
      // The worked example: a physical proposition, not a rotation — built from the same entries and the
      // pilot's live keys, so it never teaches a key that was rebound or removed. The cell reads the
      // bare keys ('1 → G → release').
      ...(gatherBound ? [
        power('gyre', 'gyreSnare'),
        [`Combination — ${arsenal.combo.text} ${arsenal.combo.note}`, null,
          arsenal.combo.steps.map((step, i) => (i === 2 ? 'release' : step.key.replace(/^\(|\)$/g, '')))
            .filter(Boolean).join(' → ')],
      ] : []),
      // The wheel itself is a held key, not a slice — every verb below that names it lives here.
      ['Context wheel — hold, aim a slice, release to choose', 'contextWheel'],
      ['Mine beam (hold)', 'mine'],
      ['Countermeasure', 'countermeasure'],
      // The keyboard sheet is COMPLETE: every live rebindable flight verb gets a row, same as the
      // pad sheet.
      ['Scanner pulse (reveals contacts and bright seams)', 'scanPulse'],
      ['World Site beam (selected target)', 'siteBeam'],
      ['Skim scoop (in a planet harvest band)', 'scoop'],
      ['Cruise drive (charge/drop)', 'cruise'],
      ['Auto-Aim (toggle)', 'autoFire'],
      ...(cloakFitted(state) ? [['Cloak toggle', 'cloak']] : []),
      ['Deploy nav beacon (open space)', 'deployBeacon'],
      ['Shield pylons — place one endpoint, then link a second: hostile ships and shots stop at the wall between them, you and your allies pass; aim at a pylon to recall its pair (needs a Pylon Projector)', 'deployShieldPylon'],
      ['Jettison cargo lot', 'jettisonLot'],
      ['Travel burn (hold a long burn)', 'travelBurn'],
    ])],
    ['Interface (fixed keys)', [
      ['Aim weapons freely', null, 'Backspace, then Mouse'],
      ['Mine far inside big rocks', null, `${BINDINGS.drill.label} (target an asteroid)`],
      ['Claim body / open base', null, `${BINDINGS.claimBase.label} (near a colony/moon)`],
      ['Release combat lock', null, 'Backspace'],
      ['Dock', null, `${BINDINGS.dock.label} (when prompted)`],
      ['Pause', null, `ESC / ${BINDINGS.pause.label}`],
      ['Chart', null, BINDINGS.starmap.label],
      ['Local system map', null, BINDINGS.localmap.label],
      ['Pilot Tree', null, BINDINGS.techTree.label],
      [FLIGHT_ZOOM_HELP[1], null, FLIGHT_ZOOM_HELP[0]],
      ['Chase / overhead camera', null, `${VIEW_CLICK_LABEL} / ${BINDINGS.steeringView.label}`, viewNote + ' Races keep throttle and steering.'],
      ['Restart time trial', null, BINDINGS.raceRestart.label],
      ['Mission log', null, BINDINGS.missionLog.label],
      ['Cargo hold', null, BINDINGS.cargo.label],
      ['Comms log', null, BINDINGS.comms.label],
      ['Codex', null, BINDINGS.codex.label],
      ['Help', null, `F1 / ${BINDINGS.help.label}`],
      ['Quick save / load', null, 'F5 / F9'],
    ]],
    ['Gamepad (Xbox / PlayStation)', helpPadRows],
    ['Touch (phone / tablet)', [
      [chase ? CHASE_STICK : 'Drag to fly', null, lefty ? 'Right side' : 'Left side'],
      ['Brake / full stop', null, chase ? 'Back or hold the stick still' : 'Hold the stick still'],
      ['Aim weapons', null, lefty ? 'Left side: drag to aim' : 'Right side: drag to aim'],
      ['Fire', null, lefty ? 'Hold your thumb on the left side' : 'Hold your thumb on the right side'],
      ['Rope: latch and let go', null, 'Rope key: tap to rope, tap again to let go, hold and slide up to reel in'],
      ['Boost', null, 'Boost key'],
      ['Target', null, 'Tap an enemy or an object to target it (your guns lead it); tap empty space to let go'],
      ['Dock / activate', null, 'Dock key (when a station is in range)'],
      ['Open local map', null, 'More panel → Local map'],
      ['Open mission log', null, 'More panel → Missions'],
      ['Open chart', null, 'More panel → Star map'],
      ['Pause / Help route', null, 'Pause button → Help / Controls'],
    ]],
  ];
  // X5 final review: the long reference is checked by the same gates. A refused row says so
  // instead of teaching a key that does nothing where the player is.
  const annotated = sections.map(([heading, rows]) => [heading, rows.map((row) => {
    const note = unavailableNote(state, row[0], row[1]);
    return note ? [...row, note] : row;
  })]);
  // X5: a station or a map gets its short card first (Select, Back, Pan, Zoom: keys the long sheet
  // does not teach). In flight and combat the card only repeated the Flight list, so the sheet stands
  // alone and every flight key is listed once.
  const context = inputContextFor(state);
  if (context === 'station' || context === 'map') {
    const card = contextHelpRows(state, (action) => BINDINGS[action]?.label || keyboardActionLabel(state, action)).map(([keys, verb]) => [verb, null, keys]);
    return [[context === 'station' ? 'Station now' : 'Map now', card], ...annotated];
  }
  return annotated;
}

function keyLabel(state, action, def) {
  if (action === 'tether') return liveLineLabel(state);
  if (action) return keyboardActionLabel(state, action, { sep: ' / ' }) || def || UNBOUND_BY_PLAYER;
  return def || UNBOUND_BY_PLAYER;
}

const TABS = ['Controls', 'Loops', 'Ships', 'Commodities', 'Ores', 'Factions'];

const gameplayLoops = () => [
  ['Dock and choose work', `${BINDINGS.dock.label} near a station → Missions or Bar → Accept + Track → Undock`, 'Contracts become Mission Log entries and tracked nav markers; rewards fund ship upgrades and supplies.'],
  ['Trade for upgrades', 'Market → buy cheap cargo → Best Trades Set Nav → sell high', 'Trade profits and enemy hull payouts buy guns at the Shipyard. Guns and parts take no cargo space.'],
  ['Mine into economy', 'Asteroid field → mine ore → sell at mining/refinery markets or manufacture', 'Mining rewards cargo space and mining slots; refined goods feed modules and hull production.'],
  ['Refit for a job', 'Shipyard -> Pick a slot -> Buy & Fit or Fit free', 'In Adventure, buy a part once. The Shipyard keeps it on file for free refits on any hull with a matching slot.'],
  ['Recover from losses', 'Services → Hull Insurance → launch; a normal death puts you back beside a station, repaired, with your cargo lost', 'Ironman is final: Run over shows the cause and your sortie stats. Saves avoid death limbo. Save before quitting.'],
  ['Track objectives', `Mission Log (${BINDINGS.missionLog.label}) → Track Nav → HUD marker / local chart (${BINDINGS.localmap.label}) / galaxy chart (${BINDINGS.starmap.label})`, 'The log is the active objective home when you forget what the current flight is for.'],
];

// ------------------------------------------------------------------------------------------------
// The Controls diagram: the verbs that live on the ship, the part each drives and its pad binding.
// `pad`: a pad action (its live button) or a left-stick direction.
const RIG_STATIONS = Object.freeze([
  { id: 'yawLeft', action: 'yawLeft', verb: 'Steer left', part: 'bowL', fx: 'steerL', partName: 'bow', side: 'left', stick: 'left' },
  { id: 'fire', action: 'fire', verb: 'Fire', part: 'hardpoint', fx: 'fire', partName: 'hardpoint', side: 'left', padAction: 'fire', mouse: 'Mouse0' },
  { id: 'strafeLeft', action: 'strafeLeft', verb: 'Lateral left', part: 'flankL', fx: 'flankL', partName: 'port thruster', side: 'left' },
  { id: 'tether', action: 'tether', verb: 'Rope', part: 'winch', fx: 'winch', partName: 'winch', side: 'left', padAction: 'massline' },
  { id: 'forward', action: 'forward', verb: 'Throttle', part: 'drive', fx: 'drive', partName: 'drive', side: 'left', stick: 'up', order: 0 },
  { id: 'brake', action: 'brake', verb: 'Brake', part: 'drive', fx: 'brake', partName: 'drive', side: 'left', padAction: 'brake', order: 1 },
  { id: 'yawRight', action: 'yawRight', verb: 'Steer right', part: 'bowR', fx: 'steerR', partName: 'bow', side: 'right', stick: 'right' },
  { id: 'mine', action: 'mine', verb: 'Mine beam', part: 'mining', fx: 'mine', partName: 'mining head', side: 'right', padAction: 'mine' },
  { id: 'scanPulse', action: 'scanPulse', verb: 'Scan', part: 'helm', fx: 'none', partName: 'scanner', side: 'right', padAction: 'scanPulse' },
  { id: 'reverse', action: 'reverse', verb: 'Reverse', part: 'bow', fx: 'retro', partName: 'bow', side: 'right', stick: 'down' },
  { id: 'breakRoll', action: 'breakRoll', verb: 'Roll', part: 'flankR', fx: 'flankR', partName: 'both thrusters', side: 'right', padAction: 'breakRoll' },
  { id: 'strafeRight', action: 'strafeRight', verb: 'Lateral right', part: 'flankR', fx: 'flankR', partName: 'starboard thruster', side: 'right' },
  { id: 'countermeasure', action: 'countermeasure', verb: 'Countermeasure', part: 'belly', fx: 'belly', partName: 'belly', side: 'right', padAction: 'countermeasure' },
  { id: 'boost', action: 'boost', verb: 'Boost', part: 'bloom', fx: 'bloom', partName: 'drive', side: 'right', padAction: 'boost' },
]);
const STICK_GLYPH = { up: '↑', down: '↓', left: '←', right: '→' };

// The fixed interface and context-card keys by KeyboardEvent.code, so the echo lights their rows.
function fixedRowCodes(state) {
  const code = (b) => (b && b.code ? [b.code] : []);
  return new Map([
    [TARGET_LINE, ['Tab']],
    ['Telekinesis: clear the boxes', ['Backspace']],
    ['Aim weapons freely', ['Backspace']],
    ['Mine far inside big rocks', code(BINDINGS.drill)],
    ['Claim body / open base', code(BINDINGS.claimBase)],
    ['Release combat lock', ['Backspace']],
    ['Dock', code(BINDINGS.dock)],
    ['Pause', ['Escape', ...code(BINDINGS.pause)]],
    ['Chart', code(BINDINGS.starmap)],
    ['Local system map', code(BINDINGS.localmap)],
    ['Pilot Tree', code(BINDINGS.techTree)],
    ['Chase / overhead camera', code(BINDINGS.steeringView)],
    ['Restart time trial', code(BINDINGS.raceRestart)],
    ['Mission log', code(BINDINGS.missionLog)],
    ['Cargo hold', code(BINDINGS.cargo)],
    ['Comms log', code(BINDINGS.comms)],
    ['Codex', code(BINDINGS.codex)],
    ['Help', ['F1', ...code(BINDINGS.help)]],
    ['Quick save / load', ['F5', 'F9']],
  ]);
}
// Pad rows that follow a stick rather than a button.
const FLY_AXES = ['up', 'down', 'left', 'right'];
const PAD_STATIC_AXES = new Map([['Fly (yaw + throttle)', FLY_AXES], [CHASE_STICK, FLY_AXES],
  [FREE_STICK, FLY_AXES], [LINKED_STICK, FLY_AXES], [LINKED_AIM, ['aim']], ['Aim weapons', ['aim']]]);
const PAD_ROW_ACTION = new Map(GAMEPAD_ROW_ACTIONS.map(([label, action]) => [label, action]));
PAD_ROW_ACTION.set('Open mission log', 'pause');

function playerHullId(state) {
  const p = state && state.player;
  const owned = p && Array.isArray(p.ownedShips) ? p.ownedShips : [];
  const ship = owned[Number(p && p.activeShipIndex) || 0] || owned[0] || null;
  return (ship && ship.defId) || 'ship_kestrel';
}

/**
 * A pad cell from a binding list: the first button is the main glyph and any chord partners go in
 * the alt line. Reading `[0]` alone (as this used to, and as `gamepadGlyphForAction` still does for
 * prompt-deck chips) drops the rest of a chord, so the help and the pad disagree about a verb.
 */
function padCell(action, map) {
  const labels = gamepadButtonLabels(action, map);
  return { main: shortPad(labels[0]), alt: labels.slice(1).map(shortPad).join(' or ') };
}
function shortPad(label) {
  // The rig cell is narrow, so it spells the D-pad compactly while the ladder prints the full
  // 'D-Pad Up'. Deliberate: both spellings appear on this screen and neither is a typo.
  return String(label || '').replace(/^D-Pad /, 'D-pad ');
}

/** The diagram's stations with their live bindings (keyboard from input.js, pad from the resolved map). */
export function rigStations(state) {
  const chase = isChaseFlight(state);
  const padMap = resolveGamepadBindings(state && state.settings);
  const wheelKey = keyboardActionLabel(state, 'contextWheel', { sep: ' ' }) || 'Q';
  const out = [];
  for (const s of RIG_STATIONS) {
    let kb;
    if (s.id === 'boost') {
      const label = liveBoostLabel(state);
      kb = { main: label.length > 8 ? label.split('/')[0] : label };
    } else {
      const codes = resolveActionCodes(state, s.action);
      // A wheel slice with no key seat stays reachable — the card names the wheel. A core verb
      // the player unbound (forward, boost, steer…) has no wheel seat and stays a dead "not bound";
      // the steer stations remain on the rig through their left stick.
      if (!codes.length) kb = s.action === 'fire'
        ? { main: keyboardActionLabel(state, 'fire') }
        : WHEEL_SLICE_ACTIONS.has(s.action)
          ? { main: `hold ${wheelKey}`, alt: 'wheel' }
          : { main: '' };
      else kb = { main: formatBindingCode(codes[0]), alt: codes[1] ? formatBindingCode(codes[1]) : '' };
    }
    if (s.action === 'fire' && kb.main !== 'LMB') kb.alt = 'LMB';
    let pad;
    if (s.stick) pad = { main: 'L-stick', alt: STICK_GLYPH[s.stick] };
    else if (s.padAction) pad = padCell(s.padAction, padMap);
    else pad = { main: '' };
    // A wheel-slice station with no pad seat names the wheel's own button; a slice a player
    // deliberately unbound still reads honestly because the wheel keeps it reachable.
    if (s.padAction && !pad.main && WHEEL_SLICE_ACTIONS.has(s.padAction)) {
      pad = { main: `hold ${shortPad(gamepadButtonLabels('contextWheel', padMap)[0] || 'Y')}`, alt: 'wheel' };
    }
    // A station with no key and no pad seat teaches nothing (the lateral thrusters where A and D steer):
    // it leaves the diagram rather than reading 'not bound' twice.
    if (!kb.main && !pad.main) continue;
    out.push({ ...s, verb: chase ? CHASE_VERBS[s.action] || s.verb : s.verb, kb, pad });
  }
  // Right mouse is telekinesis (owner 2026-12-07), never the Line: the mouse seat beside Fire. A pilot
  // who has not opened it in the Pilot Tree sees it marked locked rather than an unexplained gap.
  out.push({ id: 'telekinesis', action: null, verb: telekinesisOwned(state) ? 'Telekinesis' : 'Telekinesis (locked)',
    part: 'helm', fx: 'none', partName: 'helm', side: 'left', mouse: 'Mouse2', padAction: 'telekinesis',
    kb: { main: keyboardActionLabel(state, 'telekinesis', { empty: 'RMB' }), alt: '' },
    pad: padCell('telekinesis', padMap) });
  return out;
}

/** code -> { stations, rows } for the echo; rows are the ladder rows' keys ("section:index"). */
function echoIndex(state, sections, stations) {
  const liveStations = stations || rigStations(state);
  const byCode = new Map();
  const put = (code, kind, value) => {
    if (!code) return;
    if (!byCode.has(code)) byCode.set(code, { stations: [], rows: [] });
    const e = byCode.get(code);
    if (!e[kind].includes(value)) e[kind].push(value);
  };
  for (const s of liveStations) {
    if (s.mouse) put(s.mouse, 'stations', s.id);
    if (s.action) for (const c of resolveActionCodes(state, s.action)) put(c, 'stations', s.id);
  }
  const fixed = fixedRowCodes(state);
  const padSecIndex = sections.findIndex(([heading]) => String(heading).startsWith('Gamepad'));
  const touchSecIndex = sections.findIndex(([heading]) => String(heading).startsWith('Touch'));
  sections.forEach(([heading, rows], si) => {
    if (si === padSecIndex || si === touchSecIndex) return;
    rows.forEach(([label, action], ri) => {
      const key = `${si}:${ri}`;
      if (action) {
        for (const c of resolveActionCodes(state, action)) put(c, 'rows', key);
        if (action === 'fire') put('Mouse0', 'rows', key);
      } else if (String(label).startsWith(TK_ROW)) put('Mouse2', 'rows', key);
      else for (const c of fixed.get(label) || []) put(c, 'rows', key);
    });
  });
  // the pad: std button name / stick axis -> stations and Gamepad rows
  const padMap = resolveGamepadBindings(state && state.settings);
  const byPad = new Map();
  const putPad = (name, kind, value) => {
    if (!name) return;
    if (!byPad.has(name)) byPad.set(name, { stations: [], rows: [] });
    const e = byPad.get(name);
    if (!e[kind].includes(value)) e[kind].push(value);
  };
  for (const s of liveStations) {
    if (s.id === 'steer') { putPad('axis:left', 'stations', s.id); putPad('axis:right', 'stations', s.id); }
    else if (s.stick) putPad(`axis:${s.stick}`, 'stations', s.id);
    else if (s.padAction) for (const n of padMap[s.padAction] || []) putPad(n, 'stations', s.id);
  }
  const padRows = padSecIndex >= 0 && sections[padSecIndex] ? sections[padSecIndex][1] : [];
  padRows.forEach(([label], ri) => {
    const key = `${padSecIndex}:${ri}`;
    const axes = PAD_STATIC_AXES.get(label);
    if (axes) { for (const a of axes) putPad(`axis:${a}`, 'rows', key); return; }
    const action = PAD_ROW_ACTION.get(label);
    if (action) for (const n of padMap[action] || []) putPad(n, 'rows', key);
    if (label === 'Travel burn') for (const n of padMap.travelBurn || ['l3']) putPad(n, 'rows', key);
  });
  return { byCode, byPad };
}

// ------------------------------------------------------------------------------------------------

function fmtPrice(v) {
  v = Math.round(v || 0);
  if (v === 0) return 'Free';
  if (v >= 1e6) return (v / 1e6).toFixed(v >= 1e7 ? 0 : 1) + 'M';
  if (v >= 1e4) return (v / 1e3).toFixed(0) + 'k';
  return v.toLocaleString();
}

/** A ladder of choices: one spine, a tick per rung, the chosen rung carries the Hand. */
function ladder({ items, ariaLabel, chosenId, onPick, cls = '' }) {
  const list = el('ul', `orr-help-ladder ${cls}`.trim());
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', ariaLabel);
  const buttons = [];
  for (const item of items) {
    if (item.head) {
      const head = el('li', 'orr-help-ladder__head', item.head);
      head.setAttribute('role', 'presentation');
      if (item.glyph) { const g = el('span', 'orr-help-ladder__glyph'); g.innerHTML = item.glyph; head.prepend(g); }
      list.appendChild(head);
      continue;
    }
    const li = el('li', 'orr-help-ladder__rung');
    li.setAttribute('role', 'presentation');
    const b = el('button', 'orr-help-ladder__item');
    b.type = 'button';
    b.setAttribute('role', 'option');
    b.dataset.id = item.id;
    b.dataset.action = 'help-pick:' + item.id;
    if (item.search) b.dataset.search = item.search.toLowerCase();
    b.setAttribute('aria-selected', String(item.id === chosenId));
    b.tabIndex = item.id === chosenId ? 0 : -1;
    const name = el('span', 'orr-help-ladder__name', item.name);
    b.appendChild(name);
    if (item.figure != null) b.appendChild(el('span', 'orr-help-ladder__fig' + (item.figureCls ? ' ' + item.figureCls : ''), item.figure));
    b.addEventListener('click', () => onPick(item.id, { focus: true }));
    li.appendChild(b);
    list.appendChild(li);
    buttons.push(b);
  }
  list.addEventListener('keydown', (ev) => {
    const live = buttons.filter((b) => !b.closest('li').hidden);
    const i = live.indexOf(ev.target);
    if (i < 0) return;
    let next = -1;
    if (ev.key === 'ArrowDown') next = Math.min(live.length - 1, i + 1);
    else if (ev.key === 'ArrowUp') next = Math.max(0, i - 1);
    else if (ev.key === 'Home') next = 0;
    else if (ev.key === 'End') next = live.length - 1;
    if (next < 0 || next === i) return;
    ev.preventDefault();
    onPick(live[next].dataset.id, { focus: true });
  });
  return {
    el: list,
    buttons,
    choose(id, { focus = false } = {}) {
      for (const b of buttons) {
        const on = b.dataset.id === id;
        b.setAttribute('aria-selected', String(on));
        b.tabIndex = on ? 0 : -1;
        if (on) {
          if (focus && typeof b.focus === 'function') b.focus();
          // a pick from the instrument centres its rung; a step along the ladder only keeps it in view
          if (typeof b.scrollIntoView === 'function') b.scrollIntoView({ block: focus ? 'nearest' : 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
        }
      }
    },
    filter(q) {
      let shown = 0;
      for (const b of buttons) {
        const hit = !q || (b.dataset.search || '').includes(q);
        b.closest('li').hidden = !hit;
        if (hit) shown += 1;
      }
      // a group head hides when none of its rungs is left
      let head = null; let any = false;
      for (const li of list.children) {
        if (li.classList.contains('orr-help-ladder__head')) { if (head) head.hidden = !any; head = li; any = false; continue; }
        if (!li.hidden) any = true;
      }
      if (head) head.hidden = !any;
      return shown;
    },
  };
}

/** The reading beside an instrument: a pool of shade, its figure, then a ledger of terms. */
function termLedger(terms) {
  const dl = el('dl', 'orr-help-terms');
  for (const [k, v, cls] of terms) {
    if (v == null || v === '') continue;
    const row = el('div', 'orr-help-terms__row' + (cls ? ' ' + cls : ''));
    row.append(el('dt', '', k), el('dd', '', v));
    dl.appendChild(row);
  }
  return dl;
}

export const helpScreen = {
  id: 'help',
  _activeTab: 'Controls',

  mount(rootEl, ctx) {
    injectDeckplate();
    injectHelpLayouts();
    this._disposeView();
    rootEl.innerHTML = '';
    rootEl.classList.remove('panel', 'sf-menu', 'sf-menu-wide', 'sf-help');
    rootEl.classList.add('k-screen', 'of-help', 'orr-help');
    rootEl.dataset.kReady = '0';
    rootEl.setAttribute('aria-label', 'Help');
    this._root = rootEl;
    this._ctx = ctx;

    // Title: "Help" and the control profile the Controls tab describes.
    const title = el('header', 'k-title orr-help__title');
    const heading = el('h1', 'k-display k-t-title', 'Help');
    heading.dataset.typeInk = 'keep';
    title.appendChild(heading);
    const now = el('p', 'k-t-emph k-62 sf-help-now', schemeLine(ctx.state));
    title.appendChild(now);
    rootEl.appendChild(title);
    this._nowEl = now;

    // The six sections on a ladder: words on a spine, a tick each, the Hand on the open one.
    // Kit layout (fh2-d-layout-kit-move-pause-settings): the rail is a Stack in the hang
    // track; role=navigation keeps the landmark the nav element carried.
    const hang = stack([], { gap: 'sm' });
    hang.classList.add('k-hang', 'orr-help__rail');
    hang.setAttribute('role', 'navigation');
    hang.setAttribute('aria-label', 'Help sections');
    const tabs = words(TABS.map((t) => ({ action: t, label: t, current: t === this._activeTab })), {
      ariaLabel: 'Help sections', followLayout: true,
      onPick: (t) => { if (t === this._activeTab) return; this._activeTab = t; this._q = ''; this._render(ctx); },
    });
    tabs.dataset.typeInk = 'keep';
    tabs.classList.add('orr-help__tabs');
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-orientation', 'vertical');
    this._tabBtns = {};
    for (const b of tabs.querySelectorAll('.k-word')) {
      b.classList.add('sf-tab');
      b.id = `orr-help-tab-${b.dataset.action.toLowerCase()}`;
      b.setAttribute('role', 'tab');
      b.parentElement?.setAttribute('role', 'presentation');
      b.setAttribute('aria-selected', String(b.dataset.action === this._activeTab));
      b.setAttribute('aria-controls', 'orr-help-stage');
      this._tabBtns[b.dataset.action] = b;
    }
    hang.appendChild(tabs);
    rootEl.appendChild(hang);

    // The stage: the chosen tab's instrument; rebuilt by _render. A kit Panel bounds it in
    // the stage track (the help sheet's own stage rules still govern its paint and overflow).
    const body = panel([], { gap: 'sm' });
    body.classList.add('k-stage', 'orr-help__stage');
    body.id = 'orr-help-stage';
    body.setAttribute('role', 'tabpanel');
    rootEl.appendChild(body);

    // Foot: Close, a word with its key glyph.
    const foot = el('footer', 'k-foot orr-help__foot');
    const close = el('button', 'k-word k-word--emph sf-back orr-help__close');
    close.type = 'button';
    close.dataset.action = 'close';
    close.dataset.typeInk = 'keep';
    close.setAttribute('aria-keyshortcuts', 'Escape');
    this._backWord = el('span', 'orr-help__close-word', menuBackLabel(rootEl));
    close.append(this._backWord, keyGlyph('Esc'));
    close.addEventListener('click', () => { cue('confirm'); nav(ctx, 'popScreen'); });
    foot.appendChild(close);
    rootEl.appendChild(foot);

    this._body = body;
    this._regions = { title, hang, stage: body, foot };
    this._render(ctx);
    rootEl.dataset.kReady = '1';
  },

  _disposeView() {
    if (this._view && typeof this._view.dispose === 'function') {
      try { this._view.dispose(); } catch (e) { /* a view that failed to dispose must not block the next */ }
    }
    this._view = null;
  },

  _render(ctx) {
    if (!this._body) return;
    this._helpSigVal = this._helpSig(ctx);
    this._disposeView();
    this._body.innerHTML = '';
    // S5: Help in a live Swarm run is the one arcade card — no section ladder, no ship rig.
    const swarmHelp = isSwarmControls(ctx.state);
    if (swarmHelp) this._activeTab = 'Controls';
    if (this._regions && this._regions.hang) this._regions.hang.hidden = swarmHelp;
    this._body.dataset.tab = this._activeTab.toLowerCase();
    if (this._root) this._root.dataset.tab = this._activeTab.toLowerCase();
    if (this._nowEl) this._nowEl.textContent = swarmHelp ? 'Swarm' : schemeLine(ctx.state);

    if (this._tabBtns) {
      this._body.setAttribute('aria-labelledby', this._tabBtns[this._activeTab].id);
      for (const t of TABS) {
        const b = this._tabBtns[t];
        if (!b) continue;
        const on = t === this._activeTab;
        b.setAttribute('aria-selected', String(on));
        if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
      }
      // ui-polish-421: on the phone strip FACTIONS (and Ores) sit past the fold — keep the open
      // tab in view so the selected word is the scroll peek, not off-frame.
      const openTab = this._tabBtns[this._activeTab];
      if (openTab && typeof openTab.scrollIntoView === 'function') {
        try { openTab.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'auto' }); } catch (e) { /* layout-free host */ }
      }
    }

    switch (this._activeTab) {
      case 'Controls': this._view = this._renderControls(ctx); break;
      case 'Loops': this._view = this._renderLoops(); break;
      case 'Ships': this._view = this._renderShips(ctx); break;
      case 'Commodities': this._view = this._renderCommodities(); break;
      case 'Ores': this._view = this._renderOres(); break;
      case 'Factions': this._view = this._renderFactions(); break;
      default: break;
    }
    this._bindHelpPageFold();
  },

  /** ui-polish-421: phone Help page scrolls as one column — mark when the foot still hides more. */
  _syncHelpPageFold() {
    const root = this._root;
    if (!root) return;
    const sh = Number(root.scrollHeight) || 0;
    const ch = Number(root.clientHeight) || 0;
    const st = Number(root.scrollTop) || 0;
    const over = sh - ch > 6;
    const left = sh - st - ch;
    root.dataset.overflow = over ? '1' : '0';
    root.dataset.foldFoot = over && left > 6 ? '1' : '0';
  },

  _bindHelpPageFold() {
    const root = this._root;
    if (!root || typeof root.addEventListener !== 'function') return;
    if (!this._helpFoldBound) {
      this._helpFoldBound = true;
      root.addEventListener('scroll', () => this._syncHelpPageFold(), { passive: true });
      if (typeof ResizeObserver === 'function') {
        try { new ResizeObserver(() => this._syncHelpPageFold()).observe(root); } catch (e) { /* shim */ }
      }
    }
    const run = () => this._syncHelpPageFold();
    run();
    if (typeof requestAnimationFrame === 'function') requestUiFrame(run);
  },

  /** The search field on the long-list tabs; filters the ladder in place. */
  _search(host, placeholder, onFilter) {
    const ctrls = createListControls({
      search: true,
      placeholder,
      onSearch: (q) => { this._q = q; onFilter(q); },
    });
    ctrls.el.classList.add('orr-help-search');
    const input = ctrls.el.querySelector('.sf-lc__search');
    if (input) {
      input.setAttribute('data-text-input', '');
      if (this._q) input.value = this._q;
    }
    host.appendChild(ctrls.el);
    return input;
  },

  // ---------------------------------------------------------------- CONTROLS: the rig
  _renderControls(ctx) {
    const state = ctx.state;
    const swarmHelp = isSwarmControls(state);
    const sections = controlSections(state);
    const wrap = grid([], { gap: 'sm' });
    wrap.classList.add('orr-help-controls');
    const rigHost = el('div', 'orr-help-controls__rig');
    rigHost.setAttribute('role', 'group');
    rigHost.setAttribute('aria-label', 'Ship controls diagram: press any key, mouse button or pad button to highlight what it controls');
    const reg = el('div', 'orr-hreg');
    // S5: in a live Swarm run the diagram and its Adventure stations stay off the card.
    if (swarmHelp) wrap.append(reg); else wrap.append(rigHost, reg);
    this._body.appendChild(wrap);

    // the ladder of every key, beside the diagram
    const head = el('div', 'orr-hreg__head');
    head.appendChild(el('p', 'orr-hreg__title', 'Every key'));
    const secNav = row([], { gap: 'sm' });
    secNav.classList.add('orr-hreg__secs');
    const scroll = el('div', 'orr-hreg__scroll');
    scroll.tabIndex = 0;
    scroll.setAttribute('aria-label', 'Every key, by section');
    const list = el('ul', 'orr-hreg__list');
    const rowEls = new Map();
    const secEls = [];
    sections.forEach(([heading, rows], si) => {
      const sec = el('li', 'orr-hreg__sec', heading);
      sec.dataset.sec = String(si);
      list.appendChild(sec);
      secEls.push(sec);
      rows.forEach(([label, action, def, note], ri) => {
        const row = el('li', 'orr-hreg__row');
        const key = `${si}:${ri}`;
        row.dataset.row = key;
        const name = el('span', 'orr-hreg__name', label);
        if (note) name.appendChild(el('span', 'orr-hreg__note', ` — ${note}`));
        row.appendChild(name);
        const bind = keyLabel(state, action, def);
        // both shift keys boost: the ladder draws them as the one key they are
        row.appendChild(keyGlyph(bind === 'L-Shift / R-Shift' ? 'Shift' : bind, { small: true }));
        list.appendChild(row);
        rowEls.set(key, row);
      });
    });
    scroll.appendChild(list);
    // Map each jump button to its real section heading (sections[0] is the live context card,
    // followed by Flight, Interface, Gamepad, Touch — never assume 0..3).
    const findSec = (prefix) => sections.findIndex(([h]) => String(h).startsWith(prefix));
    const padSecIndex = findSec('Gamepad');
    const navEntries = [
      ['Flight', findSec('Flight')],
      ['Interface', findSec('Interface')],
      ['Pad', padSecIndex],
      ['Touch', findSec('Touch')],
    ].filter(([, idx]) => idx >= 0 && secEls[idx]);
    const secBtns = navEntries.map(([w, targetIdx]) => {
      const b = el('button', 'orr-hreg__secword', w);
      b.type = 'button';
      b.dataset.action = 'help-section:' + w.toLowerCase();
      b.addEventListener('click', () => {
        const target = secEls[targetIdx];
        if (target) scroll.scrollTo({ top: target.offsetTop - 4, behavior: reducedMotion() ? 'auto' : 'smooth' });
      });
      secNav.appendChild(b);
      return { btn: b, targetIdx };
    });
    if (navEntries.length > 1) head.appendChild(secNav);
    // with a pad, the drawn pad stands at the head of the ladder and lights the button pressed
    const padHost = el('div', 'orr-hreg__pad');
    padHost.setAttribute('aria-hidden', 'true');
    head.appendChild(padHost);
    const fine = el('p', 'orr-hreg__fine', 'Flight keys can be rebound in Settings, under Controls. Interface keys are fixed.');
    reg.append(head, scroll, fine);
    const spy = () => {
      const top = scroll.scrollTop + 8;
      let cur = 0;
      secBtns.forEach(({ targetIdx }, i) => {
        const target = secEls[targetIdx];
        if (target && target.offsetTop <= top) cur = i;
      });
      secBtns.forEach(({ btn }, i) => btn.setAttribute('aria-current', String(i === cur)));
    };
    scroll.addEventListener('scroll', spy, { passive: true });
    spy();
    syncScrollExtent(scroll);

    // the diagram
    const stations = rigStations(state);
    const index = echoIndex(state, sections, stations);
    const stationById = new Map(stations.map((s) => [s.id, s]));
    let lastPad = [];
    const rig = createControlsRig(rigHost, {
      onPreview: (id) => {
        const s = stationById.get(id);
        if (!s) return;
        rig.flare([id]);
        const glyph = rig.device() === 'pad' ? [s.pad.main, s.pad.alt].filter(Boolean).join(' ') : s.kb.main;
        rig.echo(glyph || '—', `${s.verb} → ${s.partName}`);
        lightRows(rowsForStation(s), false);
      },
      onDevice: (dev) => { if (dev === 'pad' && padSecIndex >= 0) scrollToSec(padSecIndex); },
      padHost,
    });
    rig.set({ hullId: playerHullId(state), stations });

    // Plain-words prompt below the ship diagram (replaces the banned "the rig lights what it drives").
    const echoEl = rigHost.querySelector && rigHost.querySelector('.orr-hrig__echo');
    const sanitizeEchoPrompt = () => {
      if (!echoEl || echoEl.classList.contains('is-live')) return;
      const expected = rig.device() === 'pad'
        ? 'Press any pad button to highlight'
        : 'Press any key or click to highlight';
      if (echoEl.textContent !== expected) echoEl.textContent = expected;
    };
    sanitizeEchoPrompt();
    let echoMo = null;
    if (echoEl && typeof MutationObserver === 'function') {
      echoMo = new MutationObserver(sanitizeEchoPrompt);
      echoMo.observe(echoEl, { childList: true, characterData: true, subtree: true });
    }

    const rowsForStation = (s) => {
      const out = [];
      sections.forEach(([heading, rows], si) => {
        if (String(heading).startsWith('Touch')) return;
        if (si === padSecIndex && rig.device() !== 'pad') return;
        rows.forEach(([label, action], ri) => {
          if (action && action === s.action) out.push(`${si}:${ri}`);
          else if (!action && s.id === 'telekinesis' && String(label).startsWith(TK_ROW)) out.push(`${si}:${ri}`);
          else if (!action && s.id === 'steer' && String(label).startsWith('Steer & aim')) out.push(`${si}:${ri}`);
          else if (si === padSecIndex && s.padAction && PAD_ROW_ACTION.get(label) === s.padAction) out.push(`${si}:${ri}`);
        });
      });
      return out;
    };
    const scrollToSec = (si) => {
      const target = secEls[si];
      if (target) scroll.scrollTo({ top: target.offsetTop - 4, behavior: reducedMotion() ? 'auto' : 'smooth' });
    };
    const rowTimers = new Map();
    const lightRows = (keys, hold) => {
      let first = null;
      for (const k of keys) {
        const row = rowEls.get(k);
        if (!row) continue;
        row.classList.add('is-echo');
        if (!first) first = row;
        if (rowTimers.has(k)) { clearTimeout(rowTimers.get(k)); rowTimers.delete(k); }
        if (!hold) rowTimers.set(k, setTimeout(() => { row.classList.remove('is-echo'); rowTimers.delete(k); }, 1300));
      }
      if (first) {
        const top = first.offsetTop;
        const bottom = top + first.offsetHeight;
        if (top < scroll.scrollTop + 8 || bottom > scroll.scrollTop + scroll.clientHeight - 8) {
          scroll.scrollTo({ top: Math.max(0, top - scroll.clientHeight / 2), behavior: reducedMotion() ? 'auto' : 'smooth' });
        }
      }
    };
    const unlightRows = (keys) => {
      for (const k of keys) {
        const row = rowEls.get(k);
        if (!row) continue;
        rowTimers.set(k, setTimeout(() => { row.classList.remove('is-echo'); rowTimers.delete(k); }, 420));
      }
    };
    const rowName = (k) => { const r = rowEls.get(k); const n = r && r.querySelector('.orr-hreg__name'); return n ? n.textContent : ''; };

    const echo = createInputEcho({
      root: this._root || rigHost,
      rigHost: () => rigHost,
      onInput: (ev) => {
        let entry = null;
        let glyph = '';
        let src = '';
        if (ev.device === 'pad') {
          if (rig.device() !== 'pad' && ev.down) { rig.setDevice('pad'); if (padSecIndex >= 0) scrollToSec(padSecIndex); }
          if (ev.button) {
            src = 'pad:' + ev.button;
            entry = index.byPad.get(ev.button);
            glyph = shortPad(GAMEPAD_BUTTON_LABELS[ev.button] || ev.button);
            rig.padLight([ev.button], ev.down);
          } else if (ev.axis) {
            src = 'axis:' + ev.axis;
            entry = index.byPad.get('axis:' + ev.axis);
            glyph = ev.axis === 'aim' ? 'R-stick' : `L-stick ${STICK_GLYPH[ev.axis] || ''}`.trim();
            rig.padLight([ev.axis === 'aim' ? 'r3' : 'l3'], ev.down);
          }
          lastPad = ev.down ? [src] : [];
        } else {
          if (rig.device() !== 'kbm' && ev.down) rig.setDevice('kbm');
          src = 'kbm:' + ev.code;
          entry = index.byCode.get(ev.code);
          glyph = formatBindingCode(ev.code);
          if (ev.code === 'Escape') glyph = 'Esc';
          if (ev.code === 'Mouse1') glyph = 'MMB';
        }
        const stationIds = entry ? entry.stations : [];
        const rowKeys = entry ? entry.rows : [];
        if (!ev.down) {
          rig.release(stationIds, src);
          unlightRows(rowKeys);
          return;
        }
        if (stationIds.length) rig.flare(stationIds, { hold: true, source: src });
        lightRows(rowKeys, true);
        const verbs = stationIds.map((id) => stationById.get(id)).filter(Boolean);
        if (verbs.length) {
          const parts = [...new Set(verbs.map((v) => v.partName))];
          rig.echo(glyph, `${verbs.map((v) => v.verb).join(' · ')} → ${parts.join(', ')}`);
        } else if (rowKeys.length) {
          const names = rowKeys.map(rowName).filter(Boolean);
          rig.echo(glyph, names.join(' · '));
          rig.whisper(glyph, names[0] || '', ev.x, ev.y);
        } else {
          rig.echo(glyph, 'not bound · nothing on this key', { none: true });
          rig.whisper(glyph, 'not bound', ev.x, ev.y, { none: true });
        }
      },
    });
    this._echo = echo;
    this._rig = rig;
    return {
      dispose: () => {
        if (echoMo) { echoMo.disconnect(); echoMo = null; }
        echo.dispose();
        rig.dispose();
        for (const t of rowTimers.values()) clearTimeout(t);
        this._echo = null;
        this._rig = null;
        void lastPad;
      },
    };
  },

  // ---------------------------------------------------------------- LOOPS: the loop orrery
  _renderLoops() {
    const host = el('div', 'orr-help-loops');
    this._body.appendChild(host);
    const glyphs = ['dock', 'trade', 'mine', 'refit', 'recover', 'track'];
    const loops = gameplayLoops().map(([name, route, value], i) => ({
      id: 'loop' + i, name, glyph: glyphs[i] || 'track', steps: route.split(/\s*->\s*/).filter(Boolean), why: value,
    }));
    if (this._loop == null) this._loop = 0;
    const view = createLoopOrrery(host, {
      loops,
      onPick: (i) => { this._loop = i; view.set({ selected: i, swing: true }); },
    });
    view.set({ selected: this._loop, swing: false });
    return view;
  },

  // ---------------------------------------------------------------- SHIPS: the hull dial
  _renderShips(ctx) {
    const q = (this._q || '').trim().toLowerCase();
    const sorted = SHIPS.slice().sort((a, b) => a.tier - b.tier || a.name.localeCompare(b.name));
    if (!this._ship || !sorted.some((s) => s.id === this._ship)) this._ship = playerHullId(ctx && ctx.state);
    if (!sorted.some((s) => s.id === this._ship)) this._ship = sorted[0].id;
    const wrap = grid([], { gap: 'sm' });
    wrap.classList.add('orr-help-list');
    const side = el('div', 'orr-help-list__side');
    const stage = el('div', 'orr-help-list__stage');
    wrap.append(side, stage);
    this._body.appendChild(wrap);
    let tier = -1;
    const items = [];
    for (const s of sorted) {
      if (s.tier !== tier) { tier = s.tier; items.push({ head: 'Tier ' + tier }); }
      items.push({ id: s.id, name: s.name, figure: s.role.replace(/_/g, ' '), search: s.name + ' ' + (s.role || '') });
    }
    // the dial reads every hull against a pinned one: the player's own until they pin another (C)
    if (!this._pin || !sorted.some((s) => s.id === this._pin)) this._pin = playerHullId(ctx && ctx.state);
    const pick = (id, { focus = false } = {}) => {
      if (!sorted.some((s) => s.id === id)) return;
      this._ship = id;
      lad.choose(id, { focus });
      paint(true);
    };
    const pin = () => {
      if (this._pin === this._ship) return;
      this._pin = this._ship;
      cue('confirm');
      markPin();
      paint(false);
    };
    const markPin = () => {
      for (const b of lad.buttons) {
        let tag = b.querySelector('.orr-help-ladder__pin');
        const on = b.dataset.id === this._pin;
        if (on && !tag) { tag = el('span', 'orr-help-ladder__pin'); tag.appendChild(el('span', 'orr-help-ladder__pin-word', 'pinned')); tag.setAttribute('aria-label', 'pinned'); b.querySelector('.orr-help-ladder__name').appendChild(tag); }
        if (!on && tag) tag.remove();
      }
    };
    const onKey = (ev) => {
      if (ev.code !== 'KeyC' || ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey) return;
      const t = ev.target;
      if (isTextEntryTarget(t)) return;
      pin();
    };
    document.addEventListener('keydown', onKey);
    const input = this._search(side, 'Search ships…', (qq) => { const n = lad.filter(qq); empty.hidden = n > 0; });
    const lad = ladder({ items, ariaLabel: 'Ships', chosenId: this._ship, onPick: pick, cls: 'orr-help-ladder--ships' });
    const empty = el('p', 'k-empty orr-help-empty', 'No ship matches that search.');
    empty.hidden = true;
    side.append(lad.el, empty);
    const dialHost = el('div', 'orr-help-list__hero');
    const reading = el('div', 'orr-help-reading');
    stage.append(dialHost, reading);
    const dial = createHullDial(dialHost, { maxima: fleetMaxima(SHIPS) });
    const pinBtn = el('button', 'orr-help-verb');
    pinBtn.type = 'button';
    pinBtn.dataset.action = 'help-pin-hull';
    pinBtn.addEventListener('click', pin);
    const paint = (swing) => {
      const s = SHIP_BY_ID.get(this._ship);
      if (!s) return;
      const pinned = SHIP_BY_ID.get(this._pin) || s;
      dial.set({ ship: s, pinned, swing });
      reading.innerHTML = '';
      const name = el('h2', 'orr-help-reading__name', s.name);
      decorateEntityNode(name, 'hull:' + s.id);
      reading.append(el('p', 'orr-help-reading__kicker', `Tier ${s.tier} · ${s.role.replace(/_/g, ' ')}`), name);
      // the dial carries hull, shield, handling, cargo and price; the reading says what the hull is built round
      const slots = s.slots ? Object.entries(s.slots).filter(([, list]) => Array.isArray(list) && list.length)
        .map(([k, list]) => `${list.length > 1 ? list.length + ' ' : ''}${k}`).join(', ') : '';
      reading.appendChild(termLedger([
        ['Mass', s.mass != null ? s.mass + ' t' : ''], ['Outfit space', s.outfitSpace != null ? String(s.outfitSpace) : ''],
        ['Weapon cap', s.weaponCapacity != null ? String(s.weaponCapacity) : ''], ['Energy', s.energyCap != null ? `${s.energyCap} (+${s.energyRegen || 0}/s)` : ''],
        ['Boost', s.boost && s.boost.max ? [s.boost.max, kicksInTank(s.id) && `${kicksInTank(s.id)} kicks to a tank`].filter(Boolean).join(' · ') : ''], ['Slots', slots],
        ['Price', s.price ? fmtPrice(s.price) + ' cr' : 'Free (the starter)'],
      ]));
      // what the dial measures against, and the Pin verb that changes it
      const isPinned = s.id === this._pin;
      if (!isPinned) {
        const vsLine = el('p', 'orr-help-reading__vs');
        vsLine.append(el('i', 'orr-help-reading__vs-bead'), el('span', '', 'The dial reads against '), el('b', '', pinned.name));
        reading.appendChild(vsLine);
      }
      pinBtn.textContent = '';
      pinBtn.append(el('span', 'orr-help-verb__word', isPinned ? 'Pinned' : 'Pin to compare'), keyGlyph('C', { small: true }));
      pinBtn.setAttribute('aria-disabled', String(isPinned));
      pinBtn.setAttribute('aria-label', isPinned ? `${s.name} is pinned: every hull reads against it` : `Pin ${s.name}: read every hull against it (C)`);
      reading.appendChild(pinBtn);
      if (swing && !reducedMotion()) decrypt(name, s.name, { duration: 240 });
    };
    if (q) { const n = lad.filter(q); empty.hidden = n > 0; }
    markPin();
    paint(false);
    syncScrollExtent(lad.el);
    void input;
    return { dispose: () => { document.removeEventListener('keydown', onKey); dial.dispose(); } };
  },

  // ---------------------------------------------------------------- COMMODITIES: the price scale
  _renderCommodities() {
    const q = (this._q || '').trim().toLowerCase();
    const sorted = COMMODITIES.slice()
      .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
    if (!this._good || !sorted.some((c) => c.id === this._good)) this._good = sorted[0].id;
    const wrap = grid([], { gap: 'sm' });
    wrap.classList.add('orr-help-list', 'orr-help-list--goods');
    const side = el('div', 'orr-help-list__side');
    const stage = el('div', 'orr-help-list__stage');
    wrap.append(side, stage);
    this._body.appendChild(wrap);
    const items = [];
    let cat = '';
    for (const c of sorted) {
      if (c.category !== cat) { cat = c.category; items.push({ head: cat }); }
      // The word carries the state; colour only says "against you" (contraband reads in the bad red).
      const legalRole = legalityRole(c.legality);
      const legalCls = legalRole === 'calm' ? '' : 'is-' + legalRole + (legalRole === 'foe' ? ' k-bad' : '');
      items.push({ id: c.id, name: c.name, figure: c.basePrice + ' cr', figureCls: legalCls, search: c.name + ' ' + (c.category || '') });
    }
    const reading = el('div', 'orr-help-reading');
    const pick = (id, { focus = false } = {}) => {
      if (!sorted.some((c) => c.id === id)) return;
      this._good = id;
      lad.choose(id, { focus });
      dial.set({ selectedId: id, swing: true });
      paint(true);
    };
    this._search(side, 'Search commodities…', (qq) => {
      const n = lad.filter(qq);
      empty.hidden = n > 0;
      dial.set({ filter: qq });
    });
    const lad = ladder({ items, ariaLabel: 'Commodities', chosenId: this._good, onPick: pick, cls: 'orr-help-ladder--goods' });
    const empty = el('p', 'k-empty orr-help-empty', 'No commodity matches that search.');
    empty.hidden = true;
    side.append(lad.el, empty);
    const dialHost = el('div', 'orr-help-list__hero');
    stage.append(dialHost, reading);
    const dial = createPriceDial(dialHost, { items: sorted, glyph: (cat) => commodityGlyphHtml(cat, 'orr-hpdial__svg'), onPick: (id) => pick(id) });
    const paint = (swing) => {
      const c = COMMODITY_BY_ID.get(this._good);
      if (!c) return;
      const rackLimit = storeCapacity(c.id);
      reading.innerHTML = '';
      const legalRole = legalityRole(c.legality);
      const name = el('h2', 'orr-help-reading__name', c.name);
      decorateEntityNode(name, 'commodity:' + c.id);
      const kicker = el('p', 'orr-help-reading__kicker', c.category);
      reading.append(kicker, name);
      if (c.displayName) reading.appendChild(el('p', 'orr-help-reading__sub', c.displayName));
      const legal = el('span', 'orr-help-legal' + (legalRole === 'calm' ? '' : ' is-' + legalRole), c.legality);
      reading.appendChild(termLedger([
        ['Base price', c.basePrice + ' cr'], ['Swing', `±${Math.round((c.volatility || 0) * 100)}%`],
        ...(inShipStores(c.id) ? [
          ['Ship stores', Number.isFinite(rackLimit) ? rackLimit + ' max' : 'No rack limit'],
          ['Hold space', 'None'],
        ] : [
          ['Volume', c.volPerU != null ? c.volPerU.toFixed(1) + ' per unit' : '-'],
          ['Mass', c.massPerU != null ? c.massPerU.toFixed(1) + ' t per unit' : ''],
        ]),
        ['Made by', (c.producedBy || []).join(', ').replace(/_/g, ' ')], ['Bought by', (c.consumedBy || []).join(', ').replace(/_/g, ' ')],
      ]));
      const legalRow = el('p', 'orr-help-reading__legal');
      legalRow.append(el('span', 'orr-help-terms__k', 'Legality'), legal);
      reading.appendChild(legalRow);
      if (c.desc) reading.appendChild(el('p', 'orr-help-reading__body', c.desc));
      if (c.lore) reading.appendChild(el('p', 'orr-help-reading__lore', c.lore));
      if (swing && !reducedMotion()) decrypt(name, c.name, { duration: 240 });
    };
    if (q) { const n = lad.filter(q); empty.hidden = n > 0; dial.set({ filter: q }); }
    dial.set({ selectedId: this._good, swing: false });
    paint(false);
    syncScrollExtent(lad.el);
    return { dispose: () => dial.dispose() };
  },

  // ---------------------------------------------------------------- ORES: the asteroid mix
  _renderOres() {
    // Raw extraction ores only (category 'raw').
    // `o.baseValue` is now merged straight from COMMODITIES[].basePrice at module load
    // (src/data/mining.js), so this reading quotes the same equilibrium price the market does. It used
    // to read a hand-maintained duplicate that had drifted — iron read 12 cr here and 28 cr at every
    // trade terminal in the game — which meant the codex actively taught new players wrong prices.
    const q = (this._q || '').trim().toLowerCase();
    const rawOres = ORES
      .filter((o) => o.category === 'raw')
      .sort((a, b) => a.tier - b.tier || a.baseValue - b.baseValue);
    // an ore is always chosen (the ladder's Hand rests on it); the open rock is its richest source
    if (!this._ore || !rawOres.some((o) => o.id === this._ore)) {
      this._ore = rawOres[0].id;
      const best = ASTEROIDS.slice().sort((a, b) => (b.oreTable[this._ore] || 0) - (a.oreTable[this._ore] || 0))[0];
      if (best && (best.oreTable[this._ore] || 0) > 0) this._rock = best.id;
    }
    if (!this._rock || !ASTEROIDS.some((a) => a.id === this._rock)) this._rock = ASTEROIDS[0].id;
    const wrap = grid([], { gap: 'sm' });
    wrap.classList.add('orr-help-list', 'orr-help-list--ores');
    const side = el('div', 'orr-help-list__side');
    const stage = el('div', 'orr-help-list__stage');
    wrap.append(side, stage);
    this._body.appendChild(wrap);
    let tier = -1;
    const items = [];
    for (const o of rawOres) {
      if (o.tier !== tier) { tier = o.tier; items.push({ head: 'Tier ' + tier }); }
      items.push({ id: o.id, name: o.name, figure: o.baseValue + ' cr', search: o.name + ' ' + (o.id || '') + ' ' + (o.tags || []).join(' ') });
    }
    const reading = el('div', 'orr-help-reading orr-help-reading--ore');
    const pickOre = (id, { focus = false } = {}) => {
      if (!rawOres.some((o) => o.id === id)) return;
      this._ore = id;
      lad.choose(id, { focus });
      // the ore's richest source becomes the open rock
      const best = ASTEROIDS.slice().sort((a, b) => (b.oreTable[id] || 0) - (a.oreTable[id] || 0))[0];
      if (best && (best.oreTable[id] || 0) > 0 && best.id !== this._rock) this._rock = best.id;
      mix.set({ rockId: this._rock, oreId: id, swing: true });
      paint(true);
    };
    this._search(side, 'Search ores…', (qq) => { const n = lad.filter(qq); empty.hidden = n > 0; });
    const lad = ladder({ items, ariaLabel: 'Mineable ores', chosenId: this._ore, onPick: pickOre, cls: 'orr-help-ladder--ores' });
    const empty = el('p', 'k-empty orr-help-empty', 'No ore matches that search.');
    empty.hidden = true;
    side.append(lad.el, empty);
    const mixHost = el('div', 'orr-help-list__hero');
    stage.appendChild(mixHost);
    const mix = createOreMix(mixHost, {
      asteroids: ASTEROIDS,
      ores: rawOres,
      onPickRock: (id) => { this._rock = id; mix.set({ rockId: id, oreId: this._ore, swing: true }); paint(true); },
      onPickOre: (id) => pickOre(id, { focus: false }),
    });
    stage.appendChild(reading);
    const paint = (swing) => {
      const a = ASTEROIDS.find((x) => x.id === this._rock);
      const o = rawOres.find((x) => x.id === this._ore) || null;
      reading.innerHTML = '';
      if (o) {
        const name = el('h2', 'orr-help-reading__name', o.name);
        decorateEntityNode(name, 'commodity:' + o.id);
        reading.append(el('p', 'orr-help-reading__kicker', `Tier ${o.tier} ore`), name);
        reading.appendChild(termLedger([
          ['Value', o.baseValue + ' cr'], ['Mass', o.mass.toFixed(1) + ' t per unit'], ['Volume', o.vol.toFixed(1) + ' per unit'],
          ['Tags', o.tags ? o.tags.join(', ') : ''],
          ['Found in', ASTEROIDS.filter((r) => (r.oreTable[o.id] || 0) > 0).map((r) => `${rockName(r)} ${Math.round(r.oreTable[o.id] * 100)}%`).join(', ') || 'no asteroid type (deep seams only)'],
        ]));
        if (swing && !reducedMotion()) decrypt(name, o.name, { duration: 240 });
      } else if (a) {
        reading.append(el('p', 'orr-help-reading__kicker', 'Asteroid type'), el('h2', 'orr-help-reading__name', rockName(a)));
        reading.appendChild(termLedger([
          ['Tier cap', 'T' + a.tierCap], ['Placement weight', String(a.spawnWeight)],
          ['Ore drops', Object.entries(a.oreTable).map(([id, w]) => { const ore = ORES.find((x) => x.id === id); return (ore ? ore.name : id) + ' ' + Math.round(w * 100) + '%'; }).join(', ')],
        ]));
      }
    };
    if (q) { const n = lad.filter(q); empty.hidden = n > 0; }
    mix.set({ rockId: this._rock, oreId: this._ore || null, swing: false });
    paint(false);
    syncScrollExtent(lad.el);
    return { dispose: () => mix.dispose() };
  },

  // ---------------------------------------------------------------- FACTIONS: the crest orbit
  _renderFactions() {
    const wrap = grid([], { gap: 'sm' });
    wrap.classList.add('orr-help-factions');
    const orbitHost = el('div', 'orr-help-factions__orbit');
    const reading = el('div', 'orr-help-reading orr-help-reading--faction');
    wrap.append(orbitHost, reading);
    this._body.appendChild(wrap);
    if (!this._fac || !FACTION_META.some((f) => f.id === this._fac)) this._fac = FACTION_META[0].id;
    const orbit = createCrestOrbit(orbitHost, { crestSize: 46, centreSize: 124 });
    const relationsOf = (f) => Object.entries(f.relations || {})
      .map(([id, weight]) => ({ id, weight: Number(weight) || 0 }))
      .filter((r) => Math.abs(r.weight) >= 0.19);
    const paint = (swing) => {
      const f = FACTION_BY_ID.get(this._fac);
      if (!f) return;
      orbit.set({
        items: FACTION_META.map((x) => ({ id: x.id, name: x.name, short: x.short, rep: Number(x.startingRep) || 0, hostile: (Number(x.startingRep) || 0) <= -100 })),
        selectedId: f.id,
        swing,
        relations: relationsOf(f),
      });
      reading.innerHTML = '';
      const fname = el('h2', 'orr-help-reading__name', f.name + ' (' + f.short + ')');
      decorateEntityNode(fname, 'faction:' + f.id);
      reading.append(el('p', 'orr-help-reading__kicker', f.personality ? f.personality.replace(/_/g, ' ') : 'power'), fname);
      const rep = Number(f.startingRep) || 0;
      const allies = relationsOf(f).filter((r) => r.weight > 0).map((r) => (FACTION_BY_ID.get(r.id) || {}).short).filter(Boolean);
      const rivals = relationsOf(f).filter((r) => r.weight < 0).map((r) => (FACTION_BY_ID.get(r.id) || {}).short).filter(Boolean);
      reading.appendChild(termLedger([
        ['Controls', f.controls && f.controls.length ? f.controls.join(', ') : ''],
        ['Starting rep', (rep > 0 ? '+' : rep < 0 ? '−' : '') + Math.abs(rep), rep < 0 ? 'is-against' : ''],
        ['Allied with', allies.join(', ')],
        ['At odds with', rivals.join(', ')],
      ]));
      if (swing && !reducedMotion()) decrypt(fname, fname.textContent, { duration: 260 });
    };
    orbitHost.addEventListener('click', (ev) => {
      const b = ev.target && ev.target.closest && ev.target.closest('[data-fac]');
      if (!b) return;
      this._fac = b.getAttribute('data-fac');
      paint(true);
    });
    orbitHost.addEventListener('keydown', (ev) => {
      const b = ev.target && ev.target.closest && ev.target.closest('[data-fac]');
      if (!b) return;
      const dir = ev.key === 'ArrowRight' || ev.key === 'ArrowDown' ? 1 : ev.key === 'ArrowLeft' || ev.key === 'ArrowUp' ? -1 : 0;
      if (!dir) return;
      ev.preventDefault();
      const i = FACTION_META.findIndex((x) => x.id === this._fac);
      const next = FACTION_META[(i + dir + FACTION_META.length) % FACTION_META.length];
      this._fac = next.id;
      paint(true);
      const nb = orbitHost.querySelector(`[data-fac="${next.id}"]`);
      if (nb && typeof nb.focus === 'function') nb.focus();
    });
    paint(false);
    // ui-polish-421: only the ≤760 column makes .orr-help-factions the scroll owner; syncing the
    // extent on the desktop grid would insert .orr-extent as a first grid cell and shove the orbit.
    try {
      const narrow = typeof matchMedia === 'function'
        && matchMedia('(max-width:760px) and (min-height:461px)').matches;
      if (narrow) syncScrollExtent(wrap);
    } catch (e) { /* layout-free host */ }
    return { dispose: () => orbit.dispose() };
  },

  onShow(ctx) {
    this._backWord.textContent = menuBackLabel(this._root);
    this._render(ctx);
    const r = this._regions;
    if (r && typeof requestAnimationFrame === 'function') {
      try {
        cue('open');
        settle(r.title, { from: 'top', state: 'help:open' });
        settle(r.hang, { from: 'left', state: 'help:open' });
        settle(r.stage, { from: 'right', state: 'help:open' });
        settle(r.foot, { from: 'bottom', state: 'help:open' });
      } catch (e) { /* motion is cosmetic */ }
    }
  },
  onHide() {
    try { cue('close'); } catch (e) {}
    this._disposeView();
  },
  // Help renders static content keyed by tab + control scheme; the scheme can only change through
  // Settings (a stack return re-renders non-periodically), so the periodic pass skips the rebuild
  // when both are unchanged. (The search query filters in place; it never rebuilds the instrument.)
  _helpSig(ctx) {
    return [this._activeTab, profileName(ctx && ctx.state)].join('\u0000');
  },
  refresh(ctx, options = {}) {
    if (options && options.periodic && this._body && this._helpSigVal != null
      && this._helpSigVal === this._helpSig(ctx)) return;
    this._render(ctx);
  },
};

/** The fleet's best figure on each gauge (the dial's full scale). */
function fleetMaxima(ships) {
  const max = (k) => Math.max(1, ...ships.map((s) => Number(s[k]) || 0));
  return { hull: max('hull'), shield: max('shield'), handling: max('handling'), cargo: max('cargo'), price: max('price') };
}

function rockName(a) {
  return a.id.replace('ast_', '').replace(/_/g, ' ');
}
