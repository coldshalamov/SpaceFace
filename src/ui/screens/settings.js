import { nav } from '../screenNavigation.js';
import { bigSwarmOn } from '../../core/bigSwarmFlag.js';
import { menuBackLabel } from '../orrery/menuPrint.js';
import { paneBuilder, syncChecklistBead } from '../views/settingsControls.js';
import { preferredSteeringView, racingRigOf, RACING_RIG_DEFAULT } from '../../systems/racingSteer.js';
export { bindCommittedRange } from '../views/settingsControls.js';
// Settings — Field Hardware BENCH (P04/P37). World held behind smoked glass; section keys on the
// left; the live section as engraved rows on one plate. Toggles are machined switches, numbers are
// sliders, choices are keycaps, binds are keycaps. Every setting stays reachable (keyboard, pad,
// rebind, reduced-motion). Unique chrome: styles/settings.css.
// Sections: Audio / Video / Gameplay / Capture / Access / Controls / Data. Setting changes write state.settings and
// emit settings:changed {section,key,value,persist?} (audio/render/save listen + live-apply/profile-persist).
// UI reads state.settings for display; the write to state.settings is the UI/settings
// module's own owned subtree (§3.3 owner: ui/settings), so writing it here is in-scope.

import { laneWriteSetting } from '../../core/simLaneSharedCommands.js';
import { injectDeckplate } from '../deckplate/index.js';
import { DEFAULTS as INPUT_DEFAULTS, formatBindingCode, resolveActionCodes, thumbButtonCode } from '../../data/inputBindingLabels.js';
import { PROMPT_ANSWER_KEYS } from '../../data/inputContexts.js';
import {
  findGamepadBindConflict,
  gamepadButtonLabels,
  resolveGamepadBindings,
} from '../../systems/gamepad.js';
import { reelRebindText } from '../../systems/masslineInputGrammar.js';
import { listUserMods, userContentDirLabel } from '../../data/userContent.js';
import { MASSLINE_BINDING_PROFILE_SPACE } from '../../core/graphicsProfileBootstrap.js';
import { POWER_LEGACY_ACTIONS } from '../../systems/powerVerbs.js';
import { DEFAULT_BLOOM_STRENGTH } from '../../render/post/postPresentation.js';
import { normalizeWorldResolution } from '../../core/videoSettingsDefaults.js';
import { createGameState } from '../../core/gameState.js';
import {
  CANONICAL_QUALITY_PRESET_IDS,
  DEFAULT_QUALITY_PRESET,
  QUALITY_PRESETS,
  applyQualityPreset,
  createFrameCap,
  frameCapLabel,
  matchingQualityPreset,
  normalizeFrameCap,
} from '../../core/videoSettingsDefaults.js';
import { BINDINGS, missionLogPadRoute, setGamepadCaptureHandler } from '../bindings.js';
import { confirm, isConfirmOpen } from '../confirm.js';
import { installCarriedConfirmFence } from '../../core/inputCapture.js';
import { ironmanChoiceChange } from '../../save/ironmanChoice.js';
import { LANGUAGE_OPTIONS, currentGameLocale, ensureLocaleReady, localeIfOffered, localizeText, setGameLocale } from '../../localization/sourceText.js';
import {
  ACCESSIBILITY_STATEMENT_ID,
  evaluateChecklist,
} from '../accessibilityChecklist.js';
import { recordMotionChoice, applyTextScaleFromSettings, applyFirstLightPreset, FIRST_LIGHT_PRESET, applyAccessibility, normalizeFlashIntensity, REDUCED_FLASH_INTENSITY, REDUCED_SHAKE_PERCENT } from '../accessibility.js';
import { el, words, settle, cue, bindFocusLadder, stack } from '../kit/index.js';
// ORRERY (design/frontend/ORRERY.md §6 Meta): the categories on a Ladder with the Hand, the sliders as
// graduated Scales, and a live preview of what the focused row changes beside the list.
import { injectOrrerySettings, dressSettingsPane, attachSpotlight, FOLD_BAND } from '../orrery/settingsLayouts.js';
import { createSettingsPreview, STEERING_SCHEMES } from '../orrery/settingsPreview.js';
import { flightHudSize } from '../hudSize.js';
import { hudLayoutMoved, resetHudLayout } from '../hudLayout.js';
// PRO-08: the touch overlay's own vocabulary lives with the overlay, so the Settings rows and the
// DOM builder can never disagree about what a legal scale or layout is.
import {
  TOUCH_LAYOUTS,
  TOUCH_SCALE_MAX,
  TOUCH_SCALE_MIN,
  normalizeTouchLayout,
  normalizeTouchScale,
  readTouchOverlayConfig,
} from '../../systems/touch.js';
import { requestUiFrame, cancelUiFrame } from '../uiFrameClock.js';
import { runtimeAssetUrl } from '../../core/runtimeAssetUrl.js';

const TOUCH_LAYOUT_LABELS = Object.freeze({
  standard: 'Right hand',
  lefty: 'Left hand',
  compact: 'Compact',
});

const SETTINGS_SHEET_ID = 'of-settings-css';

const QUALITY_MODE_NOTE = 'High performance caps at 30 fps. Balanced caps at 60 fps. High quality adds effects.';
const FRAME_CAP_CHOICES = [30, 45, 60, 0].map((cap) => [String(cap), cap ? frameCapLabel(cap) : 'Uncapped']);

function ensureSettingsStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById(SETTINGS_SHEET_ID)) return;
  const head = document.head || document.documentElement;
  if (!head || typeof head.appendChild !== 'function') return;
  const link = document.createElement('link');
  link.id = SETTINGS_SHEET_ID;
  link.rel = 'stylesheet';
  link.href = runtimeAssetUrl('styles/settings.css', import.meta.url);
  head.appendChild(link);
}

function syncSwitchState(group) {
  const on = group.querySelector('[data-action="on"]');
  group.classList.toggle('is-on', !!(on && on.getAttribute('aria-pressed') === 'true'));
}

function dressSettingsControls(pane) {
  if (!pane || typeof pane.querySelectorAll !== 'function') return;
  // paneBuilder already assigned labelEl.htmlFor = id; keep those labels on the dressed rows.
  for (const row of pane.querySelectorAll('.k-row')) row.classList.add('fh-row');
  for (const cap of pane.querySelectorAll('.k-caps')) {
    cap.classList.add('fh-legend');
    if (!cap.getAttribute('data-fh-lit')) cap.setAttribute('data-fh-lit', 'on');
  }
  for (const btn of pane.querySelectorAll('.sf-bind-btn')) btn.classList.add('fh-key', 'fh-key--small');
  for (const sel of pane.querySelectorAll('.k-select')) sel.classList.add('fh-input');
  for (const note of pane.querySelectorAll('.k-sentence')) note.classList.add('fh-body');
  for (const group of pane.querySelectorAll('.k-words--row')) {
    const actions = [];
    for (const b of group.querySelectorAll('.k-word')) actions.push(b.dataset.action);
    const isToggle = actions.length === 2 && actions.includes('off') && actions.includes('on');
    if (isToggle) {
      group.classList.add('of-settings-switch');
      syncSwitchState(group);
      if (!group.dataset.fhSwitch) {
        group.dataset.fhSwitch = '1';
        group.addEventListener('click', () => syncSwitchState(group));
      }
    } else {
      for (const b of group.querySelectorAll('.k-word')) b.classList.add('fh-key', 'fh-key--legend');
    }
  }
  for (const child of pane.children || []) {
    if (!child.classList || !child.classList.contains('k-words')) continue;
    for (const b of child.querySelectorAll('.k-word')) b.classList.add('fh-key', 'fh-key--secondary');
  }
}

const TABS = ['Audio', 'Video', 'Gameplay', 'Capture', 'Access', 'Controls', 'Data'];
export { TABS as SETTINGS_TABS };

/**
 * PRO-15: one settings key, ONE editable row.
 *
 * Motion effects and UI scale each had an independent editor on BOTH the Video and the Access
 * tab, writing the same key from two places, so a pilot who set one had no way to know a second
 * control existed. Access is the home — its own accessibility statement says "reduced motion,
 * text scale ... are listed below", CHECKLIST_ITEMS names Access, and the Ceres five-minute
 * acceptance actor drives the Access row. Video keeps a read-only labelled mirror.
 *
 * Both rows come from the shared factories below, so the two homes cannot drift again, and the
 * mirror is `build.shortcut`: no label/for, no control, no write path — the shape the ORRERY
 * preview already reads.
 */
export const SETTINGS_ROW_OWNERS = Object.freeze({
  'accessibility.motionPreference': Object.freeze({ home: 'Access', mirror: 'Video', label: 'Motion effects' }),
  uiScale: Object.freeze({ home: 'Access', mirror: 'Video', label: 'UI scale' }),
  'video.screenShake': Object.freeze({ home: 'Access', mirror: 'Video', label: 'Hero moments' }),
});
export const MIRROR_NOTE = 'Set in Access';

const MOTION_WORDS = Object.freeze({ system: 'Follow system', reduce: 'Reduced', full: 'Full' });
const MOTION_CHOICES = Object.freeze([
  ['system', MOTION_WORDS.system], ['reduce', MOTION_WORDS.reduce], ['full', MOTION_WORDS.full],
]);

/** A corrupt profile must render a usable number, not 'NaNx' or a '0.00x' from a null. */
export function fmtUiScale(value) {
  if (value == null || value === '') return '1.00x';
  const n = Number(value);
  return (Number.isFinite(n) ? n : 1).toFixed(2) + 'x';
}

function motionPreferenceOf(settings) {
  const chosen = (settings.accessibility || {}).motionPreference;
  if (chosen && MOTION_WORDS[chosen]) return chosen;
  return (settings.video || {}).motionReduce ? 'reduce' : 'full';
}

/** The Access home for motion effects, or the Video mirror. `editable` picks which. */
export function motionEffectsRow(build, settings, editable) {
  if (!editable) {
    return build.shortcut('Motion effects', MOTION_WORDS[motionPreferenceOf(settings)], MIRROR_NOTE);
  }
  return build.select('Motion effects', () => motionPreferenceOf(settings),
    MOTION_CHOICES.map(pair => pair.slice()),
    (value) => {
      recordMotionChoice(settings, value);
      settingsScreen._set(currentCtx, 'accessibility', 'motionPreference', value);
    });
}

/** Screen shake percent with the shipped 100% default when the key is absent. */
export function screenShakePercent(settings) {
  const raw = settings && settings.video ? settings.video.screenShake : null;
  if (raw == null || raw === '') return 100;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 100;
}

/** One amplitude for the surge on a boost or a launch, shared by Access and its Video mirror. */
export function shakeRow(build, settings, editable, setValue) {
  const label = SETTINGS_ROW_OWNERS['video.screenShake'].label;
  if (!editable) return build.shortcut(label, `${Math.round(screenShakePercent(settings))}%`, MIRROR_NOTE);
  return build.slider(label, () => screenShakePercent(settings), 0, 100, 5, (x) => Math.round(x) + '%', (value, persist) => {
    setValue('video', 'screenShake', value, persist);
  });
}

/** The Access home for UI scale, or the Video mirror. Editor range 80-130% in step-10 stops;
 *  a wider legacy saved value still applies until the player moves this slider. */
export function uiScaleRow(build, settings, editable, setValue) {
  if (!editable) return build.shortcut('UI scale', fmtUiScale(settings.uiScale), MIRROR_NOTE);
  return build.slider('UI scale', () => settings.uiScale, 0.8, 1.3, 0.1, fmtUiScale, (value, persist) => {
    setValue(null, 'uiScale', value, persist);
    const root = document.getElementById('ui-root');
    if (root) root.style.setProperty('--ui-scale', value);
  });
}

/** Flight draws the HUD at UI scale x HUD scale, held to what the window has room for. When the window holds
 *  it, the row says the size the player actually gets instead of leaving a slider that seems to do nothing. */
export function hudSizeNote(settings, width, height, phone = false) {
  if (phone) return 'Phone flight keeps its own HUD size.';
  const drawn = flightHudSize(settings, width, height);
  const asked = (Number(settings.uiScale) || 1) * (Number(settings.video?.hudScale) || 1);
  return Math.abs(drawn - asked) < 0.005 ? '' : `This window draws the HUD at ${Math.round(drawn * 100)}%.`;
}

function syncHudSizeNote(settings, node) {
  const text = hudSizeNote(settings, globalThis.innerWidth, globalThis.innerHeight,
    document.documentElement?.dataset?.sfMobile === '1');
  if (node.dataset.note === text) return;
  node.dataset.note = text;   // the words on screen may be a translation, so they are never compared
  node.textContent = text;
  node.hidden = !text;
}

// The row builders above need the live screen to reach `_set`, but they are also pure data helpers
// the focused test drives directly. One indirection point instead of threading ctx through.
let currentCtx = null;

/** Controls-tab Deck/trackpad sentence. */
export const STEAM_DECK_HEADER = 'Steam Deck';
export const STEAM_DECK_NOTE = '1280×800 • Trackpad aim. Click to fire. Scroll or pinch to zoom. Fly with a keyboard or gamepad.';

// The locale the picker shows: the player's choice when this build offers it,
// otherwise the live runtime locale, otherwise English. A saved choice for a
// language that is not offered yet is left untouched in the profile — opening
// settings never rewrites it; it simply does not show as the current language.
function chosenLocale(settings) {
  const chosen = settings && settings.locale;
  return localeIfOffered(chosen || currentGameLocale() || 'en-US');
}

let refs = null;

// ---- One Tab ladder, one focus owner -------------------------------------------------------------
// The screen owns Tab through the kit's bindFocusLadder (src/ui/kit/focusLadder.js): tab strip (one
// stop, arrows move between tabs) -> every control in the pane in visual order (a toggle group is one
// stop with arrows inside; a slider, select or button is one stop) -> Back -> Next (if any) -> tabs.
// Shift+Tab walks it backwards. Every rebuild of the pane would blur focus to the page, so the ladder
// remembers the row (`data-sf-row`) and the control in it, and puts focus back after the rebuild.
const CONTROL_TAGS = new Set(['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA']);
let settingsLadder = null;

/** The ladder's stops: real controls in document order; roving members parked at tabindex -1 are left out. */
function settingsStops(node, out = []) {
  if (!node || node.hidden === true || (typeof node.getAttribute === 'function' && node.getAttribute('aria-hidden') === 'true')) return out;
  const tag = String(node.tagName || '').toUpperCase();
  if (CONTROL_TAGS.has(tag) && !node.disabled && !(node.tabIndex < 0)) out.push(node);
  if (tag === 'SELECT') return out;
  for (const child of node.children || []) settingsStops(child, out);
  return out;
}

// One frame-cap controller for the whole screen. It resolves the effective cap and publishes it
// to state.render.frameCap; it never rewrites settings.video, so the persisted request and the
// live value stay separate. The loop is display-paced either way, so there is no VSync setting
// here any more: a stored `video.vsync` from an older profile is simply ignored (not migrated).
let frameCapController = null;

function publishFrameCap(ctx) {
  const state = ctx && ctx.state;
  if (!state) return null;
  if (!state.render) state.render = {};
  const vd = (state.settings && state.settings.video) || {};
  if (!frameCapController) {
    frameCapController = createFrameCap({
      apply: (cap) => { state.render.frameCap = cap; },
    });
  }
  return frameCapController.setCap(vd.frameCap);
}
// --- Key rebinding (V2 §12) ---
// input.js owns the binding tables; the settings UI mirrors the active control scheme and overlays
// saved custom keys so "reset to defaults" means the defaults for the selected scheme.
const DEFAULT_BINDINGS = INPUT_DEFAULTS.BINDINGS;
// Flight actions the player may rebind. The Line defaults to F and overflow verbs use the wheel.
export const REBINDABLE = ['forward', 'reverse', 'yawLeft', 'yawRight', 'strafeLeft', 'strafeRight', 'breakRoll', 'boost',
  'brake', 'siteBeam', 'mine', 'tether', 'contextWheel',
  // The five powers (owner 2026-10-22, src/systems/powerVerbs.js), in number-row order.
  'pull', 'shove', 'pin', 'bomb', 'rig', 'cycleBomb',
  'scanPulse', 'cruise', 'reelIn', 'reelOut', 'cloak', 'travelBurn',
  // The rest of the live bound verbs: rebindable in data (input.js VERB_BINDINGS; countermeasure
  // sits in the scheme tables) but until now with no row here — "rebindable in data but no row
  // is not rebindable to a player" (below).
  'countermeasure', 'deployBeacon', 'jettisonLot', 'gyreSnare', 'deployShieldPylon', 'autoFire'];
export const REBIND_LABELS = {
  forward: 'Thrust / chase dive',
  reverse: 'Reverse / chase climb',
  yawLeft: 'Turn left / chase bank left',
  yawRight: 'Turn right / chase bank right',
  strafeLeft: 'Lateral thrust left',
  strafeRight: 'Lateral thrust right',
  breakRoll: 'Roll',
  boost: 'Boost / kick',
  brake: 'Brake / full stop',
  siteBeam: 'World Site beam (selected target)',
  mine: 'Mine beam',
  tether: 'Rope: tap to rope, tap again to let go',
  contextWheel: 'Context wheel: hold, aim a slice, release to choose',
  pull: 'Pull: gravity well at your aim',
  shove: 'Shove: tap for an outward blast',
  pin: 'Pin: drops an anchor for the Line',
  bomb: 'Bomb: sticky charge, or the chosen drift bomb',
  rig: 'Plow: tap to turn the clearing wedge on or off',
  scanPulse: 'Scanner pulse',
  cruise: 'Cruise drive (charge/drop)',
  reelIn: 'Reel the Line in',
  reelOut: 'Reel the Line out',
  cloak: 'Cloak toggle',
  // W1-5. A latch that is rebindable in data but has no row here is not rebindable to a player.
  travelBurn: 'Travel drive (hold a long burn)',
  // The Gather is a held verb: grip to beam/hold, release to throw the clump.
  gyreSnare: 'Gather: hold to gather, release to throw',
  deployShieldPylon: 'Shield pylons: place, link, or recall (needs a Pylon Projector)',
  autoFire: 'Combat stick toggle',
  cycleBomb: 'Cycle bombs (the sticky charge, then your loaded bombs)',
  // Labels mirror the pad grid's names for the same verbs (one verb, one name across devices).
  countermeasure: 'Countermeasure',
  deployBeacon: 'Nav beacon: deploy',
  jettisonLot: 'Cargo: jettison lot',
  cargo: 'Cargo bag (open/close)',
};

// PQ-164.01 pad remap. Every gamepad action is rebindable; labels describe the verb, not the
// default button (the live resolved map prints the button on the right of each row). FB-003 adds
// the chord layer: every keyboard flight verb has a pad route, and capture accepts a held
// modifier + a tapped key as a 'mod+key' chord.
export const GAMEPAD_REBINDABLE = [
  'accept', 'cancel', 'massline', 'dock', 'contextWheel', 'shove', 'fire', 'mine', 'boost', 'brake',
  'cycleTarget', 'autoTarget',
  'map', 'codex', 'pause', 'countermeasure', 'travelBurn', 'bomb', 'cycleBomb', 'tabPrev', 'tabNext',
  'scanPulse', 'cruise', 'cloak', 'siteBeam', 'pin', 'pull',
  'rig', 'deployBeacon', 'jettisonLot', 'gyreSnare', 'steeringView', 'deployShieldPylon', 'cargo', 'telekinesis', 'cycleObject',
  'breakRoll', 'breakLeft', 'breakRight', 'reelIn', 'reelOut',
];
export const GAMEPAD_REBIND_LABELS = {
  accept: 'Accept',
  dock: 'Dock (when prompted)',
  shove: 'Shove: tap for an outward blast',
  cancel: 'Back / cancel',
  massline: 'Rope: tap to rope, tap again to let go',
  contextWheel: 'Context wheel: hold, aim a slice, release to choose',
  fire: 'Fire',
  mine: 'Mine beam',
  boost: 'Boost',
  brake: 'Brake / full stop',
  cycleTarget: 'Target enemy (Tab)',
  cycleObject: 'Target object (Shift-Tab)',
  autoTarget: 'Combat stick toggle',
  map: 'Star map',
  steeringView: 'Chase / overhead camera',
  codex: 'Codex / journal',
  pause: 'Pause menu',
  countermeasure: 'Countermeasure',
  travelBurn: 'Travel drive (hold a long burn)',
  tabPrev: 'Station tab: previous',
  tabNext: 'Station tab: next',
  bomb: 'Bomb: sticky charge, or the chosen drift bomb',
  cycleBomb: 'Cycle bombs (the sticky charge, then your loaded bombs)',
  // CONTROLLER-1 shift layer — hold LB and the face/view buttons take their second seat.
  scanPulse: 'Scanner pulse',
  cruise: 'Cruise drive (charge/drop)',
  cloak: 'Cloak toggle',
  siteBeam: 'World Site beam (selected target)',
  pin: 'Pin: drops an anchor for the Line',
  pull: 'Pull: gravity well at your aim',
  rig: 'Plow: tap to turn the clearing wedge on or off',
  telekinesis: 'Telekinesis · Right-drag a box, then click where to throw',
  deployBeacon: 'Nav beacon: deploy',
  jettisonLot: 'Cargo: jettison lot',
  gyreSnare: 'Gather: hold to gather, release to throw',
  deployShieldPylon: 'Shield pylons: place, link, or recall',
  breakRoll: 'Roll',
  breakLeft: 'Roll left (or flick the move stick left twice)',
  breakRight: 'Roll right (or flick the move stick right twice)',
  reelIn: 'Reel the Rope in',
  reelOut: 'Reel the Rope out',
};

function controlSchemeFor(settings) {
  const scheme = settings && settings.gameplay && settings.gameplay.controlScheme || 'pilot';
  const schemes = INPUT_DEFAULTS.SCHEMES || {};
  return schemes[scheme] ? scheme : 'pilot';
}

function schemeBindingsFor(settings) {
  const schemes = INPUT_DEFAULTS.SCHEMES || {};
  return schemes[controlSchemeFor(settings)] || DEFAULT_BINDINGS;
}

function mergedBindingsFor(settings) {
  const base = schemeBindingsFor(settings);
  const live = {};
  // Use the same ownership and legacy-key rules as flight. A thumb button
  // assigned to Pin should disappear from Pull here as well as in the cockpit.
  const profile = { settings };
  for (const action of REBINDABLE) live[action] = resolveActionCodes(profile, action).slice();
  return { base, live };
}

// Fixed interface keys from the live BINDINGS registry (not rebindable flight codes).
// Gamepad has no direct Mission Log button — Pause → More → Mission Log.
/** PRO-05 — one key the localizer can translate. en-US renders the old concatenation. */

// NXI-003 — the Controls surface reports the input owner's ACCEPTED flight source
// (resolveMovementOwner → host.movementSource), never a hover, a connectivity guess, or a
// local device tally. The row is a static display retexted in place by refresh(), so one
// deliberate device switch flips it once while pointer traffic over this screen cannot move
// the in-flight source at all (UI targets never count as flight pointer activity — see
// noteFlightPointer in systems/input.js).
export const CONTROL_FAMILY_LABELS = Object.freeze({
  keyboard: 'Keyboard & mouse',
  gamepad: 'Gamepad',
  touch: 'Touch',
});

/**
 * The accepted control family, or null when no deliberate source has claimed the helm yet.
 * `ctx.registry.get('input')` is the same seam worldObjectInteraction uses to reach the sim
 * input system; hosts without it (lab, bench) render '—' rather than guessing from which
 * devices happen to be connected.
 */
export function activeControlFamily(ctx) {
  const registry = ctx && ctx.registry;
  const sys = registry && typeof registry.get === 'function' ? registry.get('input') : null;
  const source = sys && typeof sys.movementSource === 'string' ? sys.movementSource : null;
  return CONTROL_FAMILY_LABELS[source] ? source : null;
}

/** Display text for an accepted family (or '—' while none has been accepted). */
export function controlFamilyLabel(family) {
  return CONTROL_FAMILY_LABELS[family] || '—';
}

/**
 * Retext the mounted Active-input value element only when the accepted family changed —
 * the whole point of the "once" is that a deliberate source switch writes exactly one new
 * label, and everything else (hover, repeat refreshes, pad noise) writes nothing.
 */
export function syncActiveControlFamily(ctx, valueEl) {
  const label = controlFamilyLabel(activeControlFamily(ctx));
  if (valueEl && valueEl.textContent !== label) valueEl.textContent = label;
  return label;
}
export function settingsInUseLabel(action) {
  return localizeText('In use: {action}', { action: action == null ? '' : action });
}

let bindingConflictSequence = 0;
/** The conflict is a description, not only the button's new name. */
export function announceBindingConflict(button, label) {
  if (!button || typeof button.setAttribute !== 'function') return label;
  const sentence = label || 'That key is already in use.';
  const row = button.closest ? (button.closest('.k-row') || button.closest('li')) : null;
  const host = row || button.parentNode;
  let note = host && host.querySelector ? host.querySelector('[data-bind-conflict]') : null;
  if (!note && host && typeof host.appendChild === 'function' && typeof document !== 'undefined') {
    note = document.createElement('span');
    note.dataset.bindConflict = '1';
    note.className = 'k-row__sub';
    host.appendChild(note);
  }
  if (note) {
    if (!button.id) button.id = 'sf-bind-live-' + (++bindingConflictSequence);
    note.id = button.id + '-conflict';
    note.textContent = sentence;
    note.setAttribute('role', 'status');
    button.setAttribute('aria-describedby', note.id);
    if (host && host !== button && host.setAttribute) host.setAttribute('aria-describedby', note.id);
  } else {
    button.setAttribute('aria-description', sentence);
  }
  return sentence;
}

export function clearBindingConflict(button) {
  if (!button) return;
  const row = button.closest ? (button.closest('.k-row') || button.closest('li')) : null;
  const host = row || button.parentNode;
  const note = host && host.querySelector ? host.querySelector('[data-bind-conflict]') : null;
  if (note) {
    note.textContent = '';
    if (typeof note.remove === 'function') note.remove();
    else if (note.parentNode && typeof note.parentNode.removeChild === 'function') note.parentNode.removeChild(note);
  }
  if (typeof button.removeAttribute === 'function') {
    button.removeAttribute('aria-describedby');
    button.removeAttribute('aria-description');
  }
  if (host && host !== button && typeof host.removeAttribute === 'function') {
    host.removeAttribute('aria-describedby');
  }
}

function markDangerWord(btn) {
  if (!btn) return btn;
  if (btn.classList) btn.classList.add('k-word--danger');
  if (btn.dataset) btn.dataset.sfRole = 'danger';
  return btn;
}

export function settingsQualityKeepsNote(keeps, substitutes) {
  return localizeText('Keeps {keeps}. Substitutes: {substitutes}.', {
    keeps: keeps == null ? '' : keeps,
    substitutes: substitutes == null ? '' : substitutes,
  });
}

export function settingsPackRestartNote(modsDir) {
  if (modsDir) {
    return localizeText('No content packs installed. Drop a pack folder into {dir} and restart.', { dir: modsDir });
  }
  return localizeText('No content packs installed.');
}

export function settingsWorkshopSubscribedNote(count) {
  // words-ship-sheet-counts: whole singular/plural sentences, never "item(s)".
  return Number(count) === 1
    ? localizeText('Steam Workshop: 1 subscribed item. Sync mirrors it into the content directory; a restart loads it.')
    : localizeText('Steam Workshop: {count} subscribed items. Sync mirrors them into the content directory; a restart loads them.', { count });
}

export function settingsWorkshopSyncedNote(count) {
  return Number(count) === 1
    ? localizeText('Workshop sync mirrored 1 pack — restart to load')
    : localizeText('Workshop sync mirrored {count} packs — restart to load', { count });
}

// `key` is read when the page is drawn: the browser names the printed keys a moment after load.
export const CONTROL_SHORTCUTS = Object.freeze([
  { label: 'Dock / interact', get key() { return BINDINGS.dock.label; }, note: 'when prompted' },
  { label: 'Mission log', get key() { return BINDINGS.missionLog.label; }, note: (settings) =>
    `active + completed contracts · gamepad: ${missionLogPadRoute(resolveGamepadBindings(settings), { glyphSet: settings?.controls?.gamepad?.glyphSet })}` },
  { label: 'Local map', get key() { return BINDINGS.localmap.label; }, note: 'same-system contacts/objectives' },
  { label: 'Star map', get key() { return BINDINGS.starmap.label; }, note: 'jump routes and system objectives' },
  { label: 'Codex', get key() { return BINDINGS.codex.label; }, note: 'reference and unlocked journal' },
  { label: 'Pilot Tree', get key() { return BINDINGS.techTree.label; }, note: 'unlock path and blockers' },
  { label: 'Cargo hold', get key() { return BINDINGS.cargo.label; }, note: 'cargo value and capacity' },
  { label: 'Comms log', get key() { return BINDINGS.comms.label; }, note: 'messages and contacts' },
  { label: 'Drill / asteroid base', get key() { return BINDINGS.drill.label; }, note: 'target asteroid first' },
  { label: 'Claim / open base', get key() { return BINDINGS.claimBase.label; }, note: 'near claimable body/base' },
  { label: 'Pause', get key() { return `Esc / ${BINDINGS.pause.label}`; }, note: 'pause menu: resume, settings, save/load, map review' },
]);

// --- Reserved interface codes (F-CONTROLS-01) ---------------------------------------------------
// The UI key router (src/ui/input.js) owns these codes in flight whether or not a flight verb
// wants them. The three contextual bindings stay OUT: dock (E), claim-base (U) and drill (B)
// share their code with a stock flight verb on purpose — the router claims the key only inside
// its context and lets it fall through to flight everywhere else. Every other interface code is
// an exclusive claim: overlay/instant keys call preventDefault() only, and the window-level
// flight adapter never inspects defaultPrevented (src/systems/input.js domKeyEvent), so a shared
// code would fire BOTH verbs; modal-opener keys flip ui-modal-open before the same press reaches
// flight, so the verb would silently never fire. A flight binding on a reserved code is always a
// defect — refuse it and name the interface owner.
const CONTEXTUAL_UI_CODES = new Set([BINDINGS.dock.code, BINDINGS.claimBase.code, BINDINGS.drill.code]);

// Player-facing verb names for the BINDINGS entries the router claims unconditionally. Codes are
// read live off BINDINGS so a future re-lettering cannot desync the refusal from the handler.
const RESERVED_VERB_BY_BINDING = Object.freeze({
  localmap: 'Local map',
  starmap: 'Star map',
  techTree: 'Pilot Tree',
  missionLog: 'Mission log',
  codex: 'Codex',
  cargo: 'Cargo hold',
  comms: 'Comms log',
  band: 'Overview pin / band',
  fleetCommand: 'Fleet command',
  recallObjective: 'Recall objective',
  find: 'Find',
  dismissVoice: 'Dismiss voice',
  voiceDismiss: 'Dismiss voice',
  steeringView: 'Camera view',
  photo: 'Photo (in Pause)',
  help: 'Help',
});

// Router keys that print the same on every keyboard, so they need no BINDINGS row: screens, save slots, the target
// keys, and the camera-zoom passthrough (Equal/Minus are consumed in the switch's default case).
const RESERVED_LITERAL_CODES = Object.freeze({
  Escape: 'Pause menu',
  F1: 'Help',
  Tab: 'Target enemy (Shift-Tab: object)',
  Backspace: 'Clear target',
  F2: 'Ship',
  F3: 'Frame ledger (Shift-F3: Footprint)',
  F4: 'Range',
  F5: 'Quick save',
  F7: 'Debug overlay',
  F9: 'Quick load',
  Equal: 'Camera zoom',
  NumpadAdd: 'Camera zoom',
  Minus: 'Camera zoom',
  NumpadSubtract: 'Camera zoom',
});

// R17: decision cards, resting chips, the hail panel and the comms / wingman radials answer on
// 6–0, on the number row and on the keypad (src/data/inputContexts.js owns the list). The deck
// routes on the physical code in the capture phase and never reads the pilot's bindings, so a
// verb seated there is dead exactly while a decision wants answering. Stock seats nothing on
// these five digits on purpose (1–5 are the powers), so refusing them displaces no stock key.
const PROMPT_ANSWER_VERB = 'Decision cards (6–0)';

/** code -> interface verb name, or absent when the code may carry a flight verb. */
export const INTERFACE_KEY_OWNERS = (() => {
  const owners = new Map();
  for (const [name, verb] of Object.entries(RESERVED_VERB_BY_BINDING)) {
    const b = BINDINGS[name];
    if (b && b.code && !CONTEXTUAL_UI_CODES.has(b.code)) owners.set(b.code, verb);
  }
  for (const [code, verb] of Object.entries(RESERVED_LITERAL_CODES)) owners.set(code, verb);
  for (const digit of PROMPT_ANSWER_KEYS) {
    for (const prefix of ['Digit', 'Numpad']) owners.set(prefix + digit, PROMPT_ANSWER_VERB);
  }
  return owners;
})();

// --- Reset this page ---------------------------------------------------------------------------
// One word at the foot of Audio, Video, Gameplay and Access returns that page to how the game
// shipped. The shipped values are createGameState(0).settings (the single owner of defaults); each
// changed key goes through `_set`, so the renderer/audio live-apply, the profile persists and the
// worker lane mirrors it exactly as if the player had moved the row by hand.
//
// What a reset never touches, because it is not that page's preference to give back:
//  - Audio: the default-mute migration stamp.
//  - Video: motionReduce, screenShake, hudScale and hudOpacity (Access rows), the shadows
//    migration stamp, and the retired vsync key (the loop is display-paced either way; an old
//    profile's stored value is ignored, never written back). The Video picture goes back through
//    applyQualityPreset, not key by key, so the pinned keys stay consistent and the lamp lights.
//  - Gameplay: the build-contract backends, the control scheme (a Controls row) and, while Ironman
//    is chosen, difficulty (leaving Ironman has its own confirm). Key bindings are never touched.
//  - Access: the recorded motion choice (an explicit Reduce is kept; motion is asked, never assumed)
//    and the language.
const RESET_SKIP = Object.freeze({
  audio: Object.freeze(['defaultMuteVersion']),
  video: Object.freeze(['motionReduce', 'screenShake', 'hudScale', 'hudOpacity', 'shadowsDefaultVersion', 'vsync']),
  gameplay: Object.freeze(['physicsBackend', 'aiBackend', 'runtimeProfile', 'controlScheme', 'controlSchemeV2']),
  accessibility: Object.freeze(['motionPreference', 'motionAsked', 'motionPrompted', 'motionDefaultVersion']),
});
// Keys a page's rows read through a fallback while the shipped defaults leave them out. Writing the
// fallback explicitly is what returns a stored profile to it (a profile merge cannot delete a key).
const RESET_FALLBACKS = Object.freeze({
  gameplay: Object.freeze({
    steeringView: 'auto', chaseTrackpad: 'off', racingRigCustom: false, racingDistance: RACING_RIG_DEFAULT.distance,
    racingHeight: RACING_RIG_DEFAULT.height, racingLookAhead: RACING_RIG_DEFAULT.lookAhead,
    velocityVectoring: true, damageNumbers: true, powerFire: 'press',
  }),
  accessibility: Object.freeze({
    textScale: 1, flashIntensity: 100,
    keyCaptions: { hail: true, lockBreak: true, bossPhase: true, handDeal: true },
  }),
});
const RESET_PAGES = Object.freeze({
  Audio: Object.freeze({ sections: ['audio'] }),
  Video: Object.freeze({ sections: ['video'], preset: true }),
  Gameplay: Object.freeze({ sections: ['gameplay'], extras: [['controls', 'flightMode']] }),
  Capture: Object.freeze({ sections: ['capture'] }),
  Access: Object.freeze({ sections: ['accessibility'], extras: [[null, 'uiScale'], ['video', 'screenShake'], ['video', 'hudScale'], ['video', 'hudOpacity']] }),
});
export const SETTINGS_RESET_PAGES = Object.freeze(Object.keys(RESET_PAGES));

export const SETTINGS_RESET_COPY = Object.freeze({
  Audio: 'Every volume and mute switch on this page returns to its original setting.',
  Video: 'Returns to 720p, Balanced effects and a 60 frames per second cap. Manage motion effects under Access.',
  Gameplay: 'Assists, cameras, autosave and hints return to their original settings. Difficulty returns to Standard unless you are on Ironman. Key bindings are not touched.',
  Capture: 'Flight clip recording returns to off, its original setting.',
  Access: 'Contrast, text size, captions and the rest return to their original settings. Your motion choice and your language stay as you set them.',
});

function sameSettingValue(a, b) {
  if (a === b) return true;
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    try { return JSON.stringify(a) === JSON.stringify(b); } catch (e) { return false; }
  }
  return false;
}

function cloneSettingValue(value) {
  return value && typeof value === 'object' ? JSON.parse(JSON.stringify(value)) : value;
}

/**
 * The writes that return one page to its shipped values: `[{ section, key, value }]`, in the order
 * the page lists them. Pure: `defaults` is `createGameState(0).settings`. Video lists only the keys
 * the quality preset does not pin; `settingsScreen._resetPage` applies the preset first. Items with
 * `fallback: true` are keys the shipped defaults omit and the rows read through a fallback.
 */
export function settingsPageResetPlan(page, defaults) {
  const spec = RESET_PAGES[page];
  if (!spec || !defaults) return [];
  const plan = [];
  for (const section of spec.sections) {
    const shipped = defaults[section] || {};
    const skip = RESET_SKIP[section] || [];
    for (const key of Object.keys(shipped)) {
      if (!skip.includes(key)) plan.push({ section, key, value: cloneSettingValue(shipped[key]) });
    }
    const fallbacks = RESET_FALLBACKS[section] || {};
    for (const key of Object.keys(fallbacks)) {
      if (!(key in shipped)) plan.push({ section, key, value: fallbacks[key], fallback: true });
    }
  }
  for (const [section, key] of spec.extras || []) {
    const shipped = section ? (defaults[section] || {}) : defaults;
    if (key in shipped) plan.push({ section, key, value: cloneSettingValue(shipped[key]) });
  }
  return plan;
}

/**
 * The pane's row builders (Task B §1.3). Rows are `k-row k-row--static` in a `k-rows` list: the label
 * at body size 62 % on the left, the control on the right. A section header is a `k-caps` row; a note
 * is a sentence between lists.
 */

export const settingsScreen = {
  id: 'settings',

  mount(rootEl, ctx) {
    if (refs) {
      if (refs.resizeObserver) { try { refs.resizeObserver.disconnect(); } catch (_) {} }
      if (refs.mutationObserver) { try { refs.mutationObserver.disconnect(); } catch (_) {} }
      if (refs.syncMoreFrame != null) cancelUiFrame(refs.syncMoreFrame);
    }
    injectDeckplate();
    ensureSettingsStyles();
    injectOrrerySettings();
    rootEl.innerHTML = '';
    rootEl.classList.remove('panel', 'sf-menu', 'sf-menu-narrow');
    rootEl.classList.add('k-screen', 'of-settings', 'orr-settings');
    rootEl.dataset.kReady = '0';
    rootEl.dataset.activeSurface = 'settings';
    rootEl.setAttribute('data-fh-register', 'bench');
    rootEl.setAttribute('aria-label', 'Settings');

    const title = el('header', 'k-title');
    title.dataset.typeInk = 'keep';
    title.appendChild(el('h1', 'k-display k-t-title fh-title', 'Settings'));
    const position = el('span', 'sf-settings-position');
    position.setAttribute('aria-hidden', 'true');
    title.appendChild(position);
    rootEl.appendChild(title);

    // Section keys down the left. `dom.words` owns the arrow-key roving; the list is the
    // tablist and each key a tab (`.sf-tabbar` / `.sf-tab` kept as hooks).
    // Kit layout (fh2-d-layout-kit-move-pause-settings): the pane is the screen's one scrolling
    // Stack — it scrolls inside its stage track instead of the old snapFold cut (below) sizing
    // it to a row bottom in JS. FOLD_BAND remains only as the focus-clearance band the sheet's
    // scroll-margin and dressSettingsPane's keyboard scroll already share.
    const pane = stack([], { gap: 'sm', scroll: true });
    pane.classList.add('k-stage', 'k-stage--scroll', 'sf-settings-pane', 'fh-plate', 'fh-plate--sunk');
    pane.id = 'sf-settings-pane';
    pane.setAttribute('role', 'tabpanel');
    pane.style.scrollPaddingTop = `${FOLD_BAND}px`;
    const hang = stack([], { gap: 'sm' });
    hang.classList.add('k-hang');
    const rail = el('div', 'of-settings-rail fh-rail');
    rail.setAttribute('aria-hidden', 'true');
    hang.appendChild(rail);
    const bar = words(TABS.map((t) => ({ action: 'tab:' + t, label: t, current: t === 'Audio' })), {
      size: 'menu', ariaLabel: 'Settings categories', followLayout: true,
      onPick: (action) => this._select(ctx, action.slice('tab:'.length)),
    });
    bar.dataset.typeInk = 'keep';
    bar.classList.add('sf-tabbar');
    bar.setAttribute('role', 'tablist');
    const tabBtns = {};
    for (const b of bar.querySelectorAll('.k-word')) {
      const t = b.dataset.action.slice('tab:'.length);
      b.classList.add('sf-tab', 'fh-key', 'fh-key--legend');
      b.id = `sf-settings-tab-${t.toLowerCase()}`;
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-controls', pane.id);
      b.parentElement.setAttribute('role', 'presentation');
      tabBtns[t] = b;
    }
    hang.appendChild(bar);
    rootEl.appendChild(hang);
    rootEl.appendChild(pane);
    // Scroll cue (UI polish #301): the pane hides its scrollbar, so a tab longer than the stage
    // (Video, Controls at 720p) gave no hint that rows continue below. A quiet "More" chip sits on
    // the stage's bottom edge while there is more to read; clicking it pages the pane down.
    const more = el('button', 'orr-set-more', 'More');
    more.type = 'button';
    more.tabIndex = -1;
    more.setAttribute('aria-hidden', 'true');
    rootEl.appendChild(more);
    const syncMore = () => {
      const left = (Number(pane.scrollHeight) || 0) - (Number(pane.scrollTop) || 0) - (Number(pane.clientHeight) || 0);
      const hasMore = left > 1;
      more.classList.toggle('is-on', hasMore);
      pane.classList.toggle('has-more', hasMore);
    };
    // The pane is a kit scrolling stack bounded by its stage track, so there is no JS fold to
    // re-cut on resize: refit only re-reads whether rows continue below (the More cue).
    const refit = () => { syncMore(); };
    if (settingsLadder) settingsLadder.dispose();
    settingsLadder = bindFocusLadder(rootEl, {
      stops: settingsStops,
      enabled: () => !!refs && refs.root === rootEl && !settingsScreen._capturing && !isConfirmOpen() && !rootEl.inert,
    });
    let resizeObserver = null;
    let mutationObserver = null;
    let syncMoreFrame = null;
    const scheduleSyncMore = () => {
      if (syncMoreFrame != null) cancelUiFrame(syncMoreFrame);
      syncMoreFrame = requestUiFrame(() => {
        syncMoreFrame = null;
        if (refs && refs.pane === pane) syncMore();
      });
      if (refs) refs.syncMoreFrame = syncMoreFrame;
    };
    if (typeof pane.addEventListener === 'function') {
      pane.addEventListener('scroll', syncMore, { passive: true });
      more.addEventListener('click', () => {
        // Page by one visible screenful (less the focus band, so the first new row clears the
        // upper fade); the pane clamps at its end.
        const page = Math.max(1, (Number(pane.clientHeight) || 0) - FOLD_BAND);
        pane.scrollTo({ top: (Number(pane.scrollTop) || 0) + page, behavior: 'smooth' });
      });
      if (typeof ResizeObserver === 'function') { resizeObserver = new ResizeObserver(refit); resizeObserver.observe(pane); resizeObserver.observe(rootEl); }
      if (typeof MutationObserver === 'function') { mutationObserver = new MutationObserver(scheduleSyncMore); mutationObserver.observe(pane, { childList: true }); }
    }

    const foot = el('footer', 'k-foot');
    foot.dataset.typeInk = 'keep';
    const back = el('button', 'k-word k-word--emph sf-back', 'Back');
    back.type = 'button'; back.dataset.action = 'back';
    back.addEventListener('click', () => { cue('confirm'); nav(ctx, 'popScreen'); });
    foot.appendChild(back);
    const next = el('button', 'sf-settings-next');
    next.type = 'button';
    next.addEventListener('click', () => {
      const tab = TABS[TABS.indexOf(refs.active) + 1];
      if (!tab) return;
      this._select(ctx, tab);
      refs.tabBtns[tab].focus();
    });
    foot.appendChild(next);
    rootEl.appendChild(foot);

    // The live preview beside the list (ORRERY §6 Meta). Decoration for sighted players: inert and
    // aria-hidden; it stands down on a document without SVG, and never costs a control.
    let preview = null;
    try { preview = createSettingsPreview(); } catch (e) { preview = null; }
    if (preview) rootEl.insertBefore(preview.el, foot);
    refs = {
      root: rootEl, title, hang, pane, foot, back, next, position, tabBtns, active: 'Audio', preview, arrive: false, spot: null,
      syncMore: refit, ladder: settingsLadder, resizeObserver, mutationObserver, syncMoreFrame,
    };
    if (rootEl.dataset) rootEl.dataset.tab = 'audio';
    try { refs.spot = attachSpotlight(rootEl); } catch (e) { refs.spot = null; }
    if (preview && typeof pane.addEventListener === 'function') {
      const rowOf = (target) => (target && typeof target.closest === 'function' ? target.closest('.k-row') : null);
      const later = (fn) => { if (typeof queueMicrotask === 'function') queueMicrotask(fn); else Promise.resolve().then(fn); };
      pane.addEventListener('focusin', (ev) => { const row = rowOf(ev.target); if (row) preview.focusRow(row); });
      pane.addEventListener('pointerover', (ev) => { const row = rowOf(ev.target); if (row) preview.focusRow(row); });
      const refresh = (ev) => { const row = rowOf(ev.target); if (row) later(() => preview.refreshRow(row)); };
      pane.addEventListener('input', refresh);
      pane.addEventListener('change', refresh);
      pane.addEventListener('click', (ev) => { if (ev.target && ev.target.closest && ev.target.closest('.k-words--row .k-word')) refresh(ev); });
    }
    this._select(ctx, 'Audio', { silent: true });
  },

  _select(ctx, tab, { silent = false } = {}) {
    if (!refs || !TABS.includes(tab)) return;
    refs.active = tab;
    const index = TABS.indexOf(tab);
    const nextTab = TABS[index + 1];
    refs.position.textContent = String(index + 1).padStart(2, '0') + ' / ' + String(TABS.length).padStart(2, '0');
    refs.next.hidden = !nextTab;
    refs.next.textContent = nextTab ? 'Next · ' + nextTab : '';
    Object.entries(refs.tabBtns).forEach(([t, b]) => {
      const active = t === tab;
      b.classList.toggle('active', active);
      b.setAttribute('aria-current', String(active));
      b.setAttribute('aria-selected', String(active));
      b.tabIndex = active ? 0 : -1;
    });
    refs.pane.setAttribute('aria-labelledby', refs.tabBtns[tab].id);
    // the layout reads the open page: Audio has no instrument beside it, so its list takes the width
    if (refs.root.dataset) refs.root.dataset.tab = tab.toLowerCase();
    refs.arrive = true;
    // A new page opens at its top, so its "More" cue (Access, Video, Controls) reads the whole page.
    refs.pane.scrollTop = 0;
    this._render(ctx, { restoreFocus: false });
    try {
      if (refs.preview) {
        refs.preview.show(tab, ctx.state.settings);
        // The phone layout forces a grid even on tabs without a preview.
        const panel = refs.preview.el;
        panel.style.setProperty('display', panel.hidden ? 'none' : '', 'important');
      }
    } catch (e) { /* the preview is cosmetic */ }
    if (!silent) {
      this._cancelSettle();
      try {
        const hPane = settle(refs.pane, { from: 'left', state: 'settings:' + tab });
        if (hPane) this._settleHandles.push(hPane);
      } catch (e) { /* motion is cosmetic */ }
    }
  },

  _set(ctx, section, key, value, persist = true) {
    const s = ctx.state.settings;
    if (section && s[section] && typeof s[section] === 'object') s[section][key] = value;
    else s[key] = value;
    const payload = { section, key, value };
    if (persist === false) payload.persist = false;
    // Worker-lane parity: the same write must land on the sim-owned settings
    // subtree (sink-only on the main lane — falls through to applyLaneSetting).
    laneWriteSetting(ctx.state, 'settings.' + (section ? section + '.' : '') + key, value);
    ctx.bus.emit('settings:changed', payload);
    try { if (refs && refs.preview) refs.preview.changed(section, key, s); } catch (e) { /* the preview is cosmetic */ }
    // The calm preset's "· on" follows every value it bundles, the moment any one of them changes.
    const accessChanged = section === 'accessibility' || (section === 'video' && key === 'motionReduce');
    if (refs && refs.calmPreset && accessChanged) {
      refs.calmPreset.textContent = this._calmPresetOn(s) ? 'Calm preset · on' : 'Calm preset';
    }
    if (refs && refs.checklistBeads && (accessChanged
      || (section === 'gameplay' && (key === 'controlScheme' || key === 'orbitAssistStrength')))) {
      for (const row of evaluateChecklist(s).rows) {
        syncChecklistBead(refs.checklistBeads.get(row.id), row.ok);
      }
    }
  },

  // The calm preset in one press (Settings > Access). Same bundle the retired first-run offer applied;
  // every value is then published through `_set` so persistence, the worker lane and live readers see it.
  _calmPresetOn(settings) {
    const a = (settings && settings.accessibility) || {};
    return a.motionPreference === 'reduce'
      && Object.keys(FIRST_LIGHT_PRESET).every((k) => a[k] === FIRST_LIGHT_PRESET[k]);
  },

  _applyCalmPreset(ctx) {
    const s = ctx.state.settings;
    const keys = [...Object.keys(FIRST_LIGHT_PRESET), 'motionPreference', 'motionAsked', 'motionPrompted', 'firstLightChoice'];
    const before = Object.fromEntries(keys.map((k) => [k, s.accessibility ? s.accessibility[k] : undefined]));
    const motionBefore = s.video ? s.video.motionReduce : undefined;
    if (!applyFirstLightPreset(s)) return false;
    for (const k of keys) if (s.accessibility[k] !== before[k]) this._set(ctx, 'accessibility', k, s.accessibility[k]);
    if (s.video.motionReduce !== motionBefore) this._set(ctx, 'video', 'motionReduce', s.video.motionReduce);
    this._render(ctx);
    return true;
  },

  // Apply a High performance / Balanced / High quality mode (or a hardware bundle). `applyQualityPreset`
  // writes only presentation keys, then we publish each changed key so the renderer live-applies
  // exactly what moved, and keep the live frame-cap mirror in step with the carried request
  // (Integrated GPU caps at 30).
  _applyPreset(ctx, presetId) {
    const applied = applyQualityPreset(ctx.state.settings, presetId);
    if (!applied) return;
    const video = ctx.state.settings.video;
    for (const key of applied.changed) {
      if (key === 'qualityPreset') this._set(ctx, 'video', 'qualityPreset', applied.preset);
      else this._set(ctx, 'video', key, video[key]);
    }
    publishFrameCap(ctx);
    this._render(ctx);
  },

  // The foot of Audio / Video / Gameplay / Access: one word, behind the kit confirm, so a single
  // misclick can never wipe a page of settings.
  _resetFoot(ctx, build, page) {
    build.break();
    markDangerWord(build.word('Reset this page', () => { this._askReset(ctx, page); }, 'Returns this page to its original settings.'));
  },

  // The seam the focused test replaces; the shipped route is the kit confirm.
  _confirmReset(opts) { return confirm(opts); },

  async _eraseAdventureSaves(ctx) {
    const hideToken = this._hideToken || 0;
    const ok = await this._confirmReset({
      title: 'Erase all Adventure saves?',
      body: 'Permanently delete every Adventure campaign and its backups. Your profile and Swarm progress stay. This cannot be undone.',
      confirmLabel: 'Erase all', cancelLabel: 'Keep saves', danger: true, holdToConfirm: true,
    });
    if (!ok || (this._hideToken || 0) !== hideToken) return;
    const save = ctx.registry?.get?.('save');
    let erased = false;
    try { erased = await save?.eraseAdventureSaves?.(); } catch { /* report below */ }
    ctx.bus.emit('toast', {
      text: erased ? 'Adventure saves erased' : 'Could not erase all Adventure saves. Try again.',
      kind: erased ? 'info' : 'warn', ttl: 4,
    });
  },

  _askBindingReset(which) {
    return this._confirmReset({
      title: `Reset ${which}?`, body: `This replaces your custom ${which} with the defaults.`,
      confirmLabel: 'Reset', cancelLabel: 'Keep', danger: true, holdToConfirm: true,
    });
  },

  _askReset(ctx, page) {
    if (!RESET_PAGES[page]) return Promise.resolve(false);
    const hideToken = this._hideToken || 0;
    return Promise.resolve(this._confirmReset({
      title: 'Reset this page?', danger: true, holdToConfirm: true,
      body: SETTINGS_RESET_COPY[page],
      confirmLabel: 'Reset',
      cancelLabel: 'Keep',
    })).then((ok) => {
      if (ok && (this._hideToken || 0) === hideToken) this._resetPage(ctx, page);
      return !!(ok && (this._hideToken || 0) === hideToken);
    });
  },

  // Return `page` to its shipped values (see the notes above RESET_SKIP). Returns how many keys
  // moved; each one published `settings:changed` once through `_set`.
  _resetPage(ctx, page) {
    const spec = RESET_PAGES[page];
    if (!spec || !ctx || !ctx.state || !ctx.state.settings) return 0;
    const s = ctx.state.settings;
    const defaults = createGameState(0).settings;
    let moved = 0;
    const write = (section, key, value, fallback) => {
      if (section && (!s[section] || typeof s[section] !== 'object')) s[section] = {};
      const current = section ? s[section][key] : s[key];
      if (sameSettingValue(current, value)) return;
      // An absent fallback key already reads as the shipped value; writing it would only add noise.
      if (fallback && current == null) return;
      // Leaving Ironman has its own confirm and its own locks; a page reset never decides it.
      if (section === 'gameplay' && key === 'difficulty') {
        const decision = ironmanChoiceChange(ctx.state, value);
        if (!decision.ok || decision.needsConfirm) return;
      }
      this._set(ctx, section, key, cloneSettingValue(value));
      moved++;
    };
    // Apply the Balanced picture through the preset owner before restoring independent settings.
    if (spec.preset) {
      const previousQualityMode = s.video && s.video.qualityMode;
      const applied = applyQualityPreset(s, DEFAULT_QUALITY_PRESET);
      if (applied) {
        if (applied.changed.includes('qualityMode')) {
          s.video.qualityMode = defaults.video.qualityMode;
          if (previousQualityMode !== defaults.video.qualityMode) {
            this._set(ctx, 'video', 'qualityMode', defaults.video.qualityMode);
            moved++;
          }
        }
        for (const key of applied.changed) {
          // The policy was restored with the default above.
          if (key === 'qualityMode') continue;
          this._set(ctx, 'video', key, s.video[key]);
          moved++;
        }
      }
    }
    for (const item of settingsPageResetPlan(page, defaults)) write(item.section, item.key, item.value, item.fallback === true);
    if (page === 'Video') publishFrameCap(ctx);
    if (page === 'Access') {
      if (hudLayoutMoved(ctx.state)) { resetHudLayout(ctx.state, ctx.bus); moved++; }
      applyTextScaleFromSettings(s);
      try {
        const root = typeof document !== 'undefined' ? document.getElementById('ui-root') : null;
        if (root && root.style) root.style.setProperty('--ui-scale', String(s.uiScale));
      } catch (e) { /* the CSS variable is cosmetic; the setting is already written */ }
    }
    this._render(ctx);
    cue('confirm');
    return moved;
  },

  _render(ctx, { restoreFocus: keepFocus = true } = {}) {
    if (!refs) return;
    const pane = refs.pane;
    const held = keepFocus && settingsLadder ? settingsLadder.remember(pane) : null;
    pane.innerHTML = '';
    refs.familyValue = null;
    refs.calmPreset = null;
    refs.checklistBeads = null;
    refs.hudSizeNote = null;
    const s = ctx.state.settings;
    const build = paneBuilder(pane);
    currentCtx = ctx;

    const rowSlider = (label, get, min, max, step, fmt, onInput) => build.slider(label, get, min, max, step, fmt, onInput);
    const rowToggle = (label, get, onChange) => build.toggle(label, get, onChange);
    const rowSelect = (label, get, options, onChange) => build.select(label, get, options, onChange);

    const pct = (v) => Math.round(v * 100) + '%';

    if (refs.active === 'Audio') {
      const a = s.audio;
      // First control: Mute all, so silence is always one press away.
      rowToggle('Mute all', () => a.muted, (v) => this._set(ctx, 'audio', 'muted', v));
      rowToggle('Mute when the window loses focus', () => a.muteOnFocusLoss === true, (v) => this._set(ctx, 'audio', 'muteOnFocusLoss', v));
      rowToggle('Mono audio', () => a.mono === true, (v) => this._set(ctx, 'audio', 'mono', v));
      rowToggle('Night mode (loudness)', () => a.nightMode === true, (v) => this._set(ctx, 'audio', 'nightMode', v));
      rowSlider('Master', () => a.master, 0, 1, 0.01, pct, (v, persist) => this._set(ctx, 'audio', 'master', v, persist));
      rowSlider('SFX', () => a.sfx, 0, 1, 0.01, pct, (v, persist) => this._set(ctx, 'audio', 'sfx', v, persist));
      rowSlider('Music', () => a.music, 0, 1, 0.01, pct, (v, persist) => this._set(ctx, 'audio', 'music', v, persist));
      rowSlider('Engine', () => a.engine == null ? 0.7 : a.engine, 0, 1, 0.01, pct, (v, persist) => this._set(ctx, 'audio', 'engine', v, persist));
      rowSlider('Ambient', () => a.ambient == null ? 0.7 : a.ambient, 0, 1, 0.01, pct, (v, persist) => this._set(ctx, 'audio', 'ambient', v, persist));
      rowSlider('Combat', () => a.combat == null ? 0.7 : a.combat, 0, 1, 0.01, pct, (v, persist) => this._set(ctx, 'audio', 'combat', v, persist));
      rowSlider('UI', () => a.ui == null ? 0.7 : a.ui, 0, 1, 0.01, pct, (v, persist) => this._set(ctx, 'audio', 'ui', v, persist));
      rowSlider('Comms', () => a.comms == null ? 0.7 : a.comms, 0, 1, 0.01, pct, (v, persist) => this._set(ctx, 'audio', 'comms', v, persist));
      // Voice = the bark/speech gate (barkDirector reads `audio.voice !== 0`): a slider keeps
      // parity with the bus rows and 0 silences spoken comms without touching their text.
      rowSlider('Voice', () => a.voice == null ? 1 : a.voice, 0, 1, 0.01, pct, (v, persist) => this._set(ctx, 'audio', 'voice', v, persist));
    } else if (refs.active === 'Video') {
      const vd = s.video;
      const shell = typeof window !== 'undefined' ? window.spacefaceShell : null;
      if (shell && typeof shell.getWindowMode === 'function' && typeof shell.setWindowMode === 'function') {
        if (!refs.windowMode) refs.windowMode = 'windowed';
        rowSelect('Window', () => refs.windowMode, [
          ['windowed', 'Windowed'],
          ['maximized', 'Maximized'],
          ['fullscreen', 'Fullscreen'],
        ], (value) => {
          const mounted = refs;
          const previous = refs.windowMode;
          const request = (refs.windowModeRequest || 0) + 1;
          refs.windowModeRequest = request;
          refs.windowMode = value;
          Promise.resolve(shell.setWindowMode(value)).then((res) => {
            if (refs !== mounted || refs.windowModeRequest !== request) return;
            if (!res || !res.ok) throw new Error('Window mode could not be changed');
            if (res.mode) refs.windowMode = res.mode;
            this._render(ctx);
          }).catch(() => {
            if (refs !== mounted || refs.windowModeRequest !== request) return;
            refs.windowMode = previous;
            ctx.bus.emit('toast', { text: 'Window mode could not be changed.', kind: 'warn', ttl: 3 });
            this._render(ctx);
          });
        });
        if (!refs.windowModeRead) {
          const mounted = refs;
          const request = refs.windowModeRequest || 0;
          refs.windowModeRead = true;
          Promise.resolve(shell.getWindowMode()).then((res) => {
            if (refs !== mounted || (refs.windowModeRequest || 0) !== request || !res || !res.ok || !res.mode || refs.windowMode === res.mode) return;
            refs.windowMode = res.mode;
            this._render(ctx);
          }).catch(() => {});
        }
      }
      rowSelect('Render resolution', () => String(normalizeWorldResolution(vd.resolution)),
        [['720', '720p (faster)'], ['900', '900p'], ['1080', '1080p'], ['native', 'Native']],
        value => this._set(ctx, 'video', 'resolution', normalizeWorldResolution(value === 'native' ? value : Number(value))));
      const matched = matchingQualityPreset(vd);
      const isModePreset = CANONICAL_QUALITY_PRESET_IDS.includes(matched);
      build.choice('Quality mode',
        [['low', 'High performance'], ['medium', 'Balanced'], ['high', 'High quality']],
        () => isModePreset ? matched : '',
        value => this._applyPreset(ctx, value));
      build.note(QUALITY_MODE_NOTE);
      const frameCap = normalizeFrameCap(vd.frameCap);
      const frameCapRow = rowSelect('Frame cap', () => String(frameCap), FRAME_CAP_CHOICES,
        (value) => {
          this._set(ctx, 'video', 'frameCap', normalizeFrameCap(value));
          publishFrameCap(ctx);
        });
      // Show a saved 120 fps cap until the player chooses a new cap.
      if (frameCap === 120) {
        const select = frameCapRow.querySelector('select');
        const saved = el('option', '', frameCapLabel(frameCap));
        saved.value = String(frameCap);
        saved.disabled = true;
        select.appendChild(saved);
        saved.selected = true;
      }
      build.choice('Camera', [['standard', 'Standard'], ['close', 'Close']],
        () => vd.chaseClose === true ? 'close' : 'standard',
        (value) => this._set(ctx, 'video', 'chaseClose', value === 'close'));
      const advancedVideo = build.word(refs.videoAdvanced ? 'Hide advanced video' : 'Advanced video', () => {
        refs.videoAdvanced = !refs.videoAdvanced;
        this._render(ctx);
      }, undefined, { key: 'video-advanced' });
      advancedVideo.setAttribute('aria-expanded', String(refs.videoAdvanced === true));
      if (refs.videoAdvanced) {
        if (isModePreset) {
          const chosen = QUALITY_PRESETS.find((preset) => preset.id === matched);
          if (chosen && Array.isArray(chosen.stays) && Array.isArray(chosen.substitutes)) {
            build.note(settingsQualityKeepsNote(chosen.stays.join(', '), chosen.substitutes.join(', ')));
          }
        } else if (matched) {
          build.note('Hardware preset active.');
        } else {
          build.note('Custom video settings.');
        }
        if (ctx.state && ctx.state.render && ctx.state.render.gpu && ctx.state.render.gpu.tier === 'integrated') {
          build.note('On integrated graphics, the first launch uses Balanced at 60 fps. If motion stutters, try a 45 fps cap or High performance.');
        }
        // The hardware bundles keep their own row: named pictures for a known machine class,
        // applied by the same applyQualityPreset contract. To leave one, pick a quality mode.
        // "None" is only the placeholder shown while no hardware preset is in effect: it is
        // disabled, so picking it can never look like a choice that silently does nothing.
        const hardwareRow = rowSelect('Hardware preset',
          () => (['phone', 'igpu60', 'integrated'].includes(vd.qualityPreset) ? vd.qualityPreset : 'none'),
          [['none', 'None'], ['phone', 'Phone'], ['igpu60', 'iGPU 60'], ['integrated', 'Integrated GPU']],
          (value) => { if (value !== 'none') this._applyPreset(ctx, value); });
        const noneOption = Array.from(hardwareRow.querySelectorAll('option'))
          .find((option) => option.value === 'none');
        if (noneOption) noneOption.disabled = true;
        rowToggle('Bloom', () => vd.bloom, (v) => this._set(ctx, 'video', 'bloom', v));
        // Shadows are a sun-depth pass of nearby ships/rocks/stations so they darken each other.
        // Empty space does not receive them. Off skips that extra pass — now the shipped default
        // (the pooled contact shadow carries grounding); on is an opt-in at a denser map.
        // Live-applied.
        rowToggle('Sun shadows (ships/rocks/stations)', () => vd.shadows !== false, (v) => this._set(ctx, 'video', 'shadows', v));
        rowToggle('Cinematic lighting', () => vd.nocturne !== false, (v) => this._set(ctx, 'video', 'nocturne', v));
        rowToggle('Local light shadows', () => vd.nocturneShadows !== false, (v) => this._set(ctx, 'video', 'nocturneShadows', v));
        rowToggle('Volumetric atmosphere', () => vd.nocturneAtmosphere !== false, (v) => this._set(ctx, 'video', 'nocturneAtmosphere', v));
        rowSelect('Lighting quality', () => vd.nocturneQuality || 'auto',
          [['auto', 'Automatic'], ['integrated', 'Performance'], ['balanced', 'Balanced'], ['high', 'High quality']],
          (v) => this._set(ctx, 'video', 'nocturneQuality', v));
        rowSlider('Bloom strength', () => {
          let v = vd.bloomStrength != null ? vd.bloomStrength : DEFAULT_BLOOM_STRENGTH;
          if (v > 1) v *= 0.5;
          return Math.max(0, Math.min(1, v));
        }, 0, 1, 0.02, pct, (v, persist) => this._set(ctx, 'video', 'bloomStrength', v, persist));
        // HDR energy materials (spec §14.5): shader-driven thruster plume + Massline ribbon that write
        // HDR radiance into the bloom target. On by default for the beautiful flight look.
        if (vd.energyMaterials == null) vd.energyMaterials = true;
        rowToggle('HDR energy materials', () => !!vd.energyMaterials, (v) => this._set(ctx, 'video', 'energyMaterials', v));
        rowSlider('FOV', () => vd.fov, 35, 90, 1, (x) => Math.round(x) + '°', (v, persist) => this._set(ctx, 'video', 'fov', v, persist));
        rowSelect('Particle quality', () => vd.particleQuality, [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']], (v) => this._set(ctx, 'video', 'particleQuality', v));
        rowToggle('Engine trails', () => vd.engineTrails !== false, (v) => this._set(ctx, 'video', 'engineTrails', v));
        // Accessibility (V2 §9/§12): vestibular-sensitive players get hit feedback (numbers, audio,
        // smoke) with the camera shake / FOV punch / hit-stop freeze suppressed. Live-applied: the
        // feel module reads settings.video.motionReduce every trigger, so the preference takes effect now.
        // PRO-15: this used to be a SECOND editor for accessibility.motionPreference, duplicating the
        // Access row below. It is now a read-only mirror pointing at the home.
        motionEffectsRow(build, s, false);
        shakeRow(build, s, false);
        rowSlider('Brightness', () => vd.brightness != null ? vd.brightness : 1, 0.6, 1.6, 0.05, pct, (v, persist) => this._set(ctx, 'video', 'brightness', v, persist));
        // SWARM-02: the Swarm arcade layer's own volume. Reduced keeps the words (kills, chains,
        // boss calls) and drops the motion and hit-stop; Off drops the layer. Reduced motion and
        // reduced flash already read it down to Reduced for whoever set those.
        rowSelect('Arcade effects (Swarm)', () => vd.arcadeEffects || 'full',
          [['full', 'Full'], ['reduced', 'Reduced'], ['off', 'Off']],
          (v) => this._set(ctx, 'video', 'arcadeEffects', v));
        // FB-100 parity rows — keys that already drive the picture/mix but had no control.
        rowToggle('Post-processing', () => vd.postFx !== false, (v) => this._set(ctx, 'video', 'postFx', v));
        rowToggle('Sharpen', () => vd.sharpen === true, (v) => this._set(ctx, 'video', 'sharpen', v));
        rowSelect('Bloom depth', () => String(vd.bloomLevels == null ? 2 : vd.bloomLevels), [['1', 'Tight'], ['2', 'Full']], (v) => this._set(ctx, 'video', 'bloomLevels', Number(v)));
        rowSlider('Bloom threshold', () => vd.bloomThreshold == null ? 1 : vd.bloomThreshold, 0.2, 2, 0.05, (x) => x.toFixed(2), (v, persist) => this._set(ctx, 'video', 'bloomThreshold', v, persist));
        uiScaleRow(build, s, false);
      }
    } else if (refs.active === 'Gameplay') {
      const g = s.gameplay;
      if (!s.controls) s.controls = { bindings: null, flightMode: 'assisted' };
      if (!s.controls.flightMode) s.controls.flightMode = 'assisted';
      g.physicsBackend = 'rapier-dynamic';
      g.aiBackend = 'sg06-tactical';
      rowSelect('Difficulty', () => g.difficulty, [['casual', 'Casual'], ['standard', 'Standard'], ['veteran', 'Veteran'], ['ironman', 'Ironman']], (v) => {
        const decision = ironmanChoiceChange(ctx.state, v);
        if (!decision.ok) {
          if (ctx.bus) ctx.bus.emit('toast', { text: decision.text, kind: 'error', ttl: 4 });
          this._render(ctx);
          return;
        }
        if (!decision.needsConfirm) {
          this._set(ctx, 'gameplay', 'difficulty', v);
          return;
        }
        confirm({
          title: decision.title,
          body: decision.body,
          confirmLabel: v === 'ironman' ? 'Play Ironman' : 'Leave Ironman',
          danger: v === 'ironman',
        }).then((ok) => {
          if (!ok) { this._render(ctx); return; }
          this._set(ctx, 'gameplay', 'difficulty', v);
        });
      });
      rowToggle('Pause when the window loses focus', () => g.pauseOnFocusLoss !== false, (v) => this._set(ctx, 'gameplay', 'pauseOnFocusLoss', v));
      rowSelect('Stunt moments', () => g.stuntMoments === 'cinematic' ? 'cinematic' : 'flow', [
        ['flow', 'Flow · continuous play'],
        ['cinematic', 'Cinematic · brief slowdown'],
      ], (v) => this._set(ctx, 'gameplay', 'stuntMoments', v));
      rowSelect('Game speed', () => String(g.gameSpeed ?? 1), [['1', '100% · full speed'], ['0.9', '90%'], ['0.8', '80%'], ['0.7', '70% · assisted']], (v) => this._set(ctx, 'gameplay', 'gameSpeed', Number(v)));
      rowSelect('Flight model', () => s.controls.flightMode || 'assisted', [
        ['assisted', 'Assisted · easier to stop'],
        ['drift', 'Drift · slides farther'],
        ['newtonian', 'Newtonian · keeps turning after release'],
      ], (v) => this._set(ctx, 'controls', 'flightMode', v));
      rowSelect('Line orbit assist', () => g.orbitAssistStrength || 'standard', [
        ['full', 'Full'],
        ['standard', 'Standard'],
        ['light', 'Light'],
        ['off', 'Off'],
      ], (v) => this._set(ctx, 'gameplay', 'orbitAssistStrength', v));
      rowSelect('Camera view', () => preferredSteeringView({ gameplay: g }), [
        ['auto', 'Auto · third person in races'],
        ['overhead', 'Overhead always'],
        ['racing', 'Third person always'],
      ], (v) => { this._set(ctx, 'gameplay', 'steeringViewChosen', true); this._set(ctx, 'gameplay', 'steeringView', v); });
      const viewButton = gamepadButtonLabels('steeringView', resolveGamepadBindings(s)).join(' / ');
      build.note(`Switch views with Backslash${viewButton ? ' or ' + viewButton : ''}. In 3D chase, bank or pitch to start cruising. Release to level out. Brake to stop. Auto uses third person in races and timed runs, which keep throttle and steering. Mission camera locks release automatically.`);
      rowSelect('Chase trackpad', () => g.chaseTrackpad || 'off', [
        ['off', 'Off'],
        ...(globalThis.window?.spacefaceTrackpad ? [['precision', 'Two fingers + twist']] : []),
        ['scroll', 'Two-finger scroll'],
      ], (v) => this._set(ctx, 'gameplay', 'chaseTrackpad', v));
      build.note('Aim with one finger and click to fire. Slide two fingers to bank or pitch. Lift to level out.'
        + (globalThis.window?.spacefaceTrackpad ? ' On a Windows Precision touchpad, twist to roll.' : '')
        + ' Scroll mode steers instead of zooming or reeling. Pinch still zooms.');
      const adjustRig = (key, value, persist) => {
        // Start a new adjustment from the displayed values, including on a legacy profile.
        const rig = racingRigOf(s);
        for (const [field, current] of Object.entries({
          racingDistance: rig.distance, racingHeight: rig.height, racingLookAhead: rig.lookAhead,
        })) {
          if (field !== key && g[field] != null && g[field] !== current) {
            this._set(ctx, 'gameplay', field, current, false);
          }
        }
        this._set(ctx, 'gameplay', 'racingRigCustom', true, false);
        this._set(ctx, 'gameplay', key, value, persist);
      };
      rowSlider('Third-person distance', () => racingRigOf(s).distance, 24, 140, 1, Math.round, (v, persist) => adjustRig('racingDistance', v, persist));
      rowSlider('Third-person height', () => racingRigOf(s).height, 6, 64, 1, Math.round, (v, persist) => adjustRig('racingHeight', v, persist));
      rowSlider('Third-person look-ahead', () => racingRigOf(s).lookAhead, 0, 120, 1, Math.round, (v, persist) => adjustRig('racingLookAhead', v, persist));
      rowSelect('Auto-target assist', () => g.targetAssistStrength || 'full', [
        ['full', 'Full'],
        ['standard', 'Standard'],
        ['light', 'Light'],
        ['off', 'Off'],
      ], (v) => this._set(ctx, 'gameplay', 'targetAssistStrength', v));
      // Only aimed powers use this preference. Pulse/toggle gestures stay immediate.
      rowToggle('Powers: aim first', () => g.powerFire === 'aim', (v) => this._set(ctx, 'gameplay', 'powerFire', v ? 'aim' : 'press'));
      build.note('Hold Pull, Pin or Bomb to aim. Release to fire. Shove and Plow fire immediately.');
      rowToggle('Velocity vectoring assist', () => g.velocityVectoring !== false, (v) => this._set(ctx, 'gameplay', 'velocityVectoring', v));
      build.note('Thrust bends your drift toward the nose.');
      rowSelect('Autosave', () => String(g.autosaveIntervalS), [['0', 'Off'], ['60', '60s'], ['120', '120s'], ['300', '300s']], (v) => this._set(ctx, 'gameplay', 'autosaveIntervalS', parseInt(v, 10)));
      rowToggle('Tutorial hints', () => g.tutorialHints, (v) => this._set(ctx, 'gameplay', 'tutorialHints', v));
      // Damage numbers are on by default; floatingText suppresses on `=== false`.
      rowToggle('Damage numbers', () => g.damageNumbers !== false, (v) => this._set(ctx, 'gameplay', 'damageNumbers', v));
      rowToggle('Hit markers', () => g.hitPips !== false, (v) => this._set(ctx, 'gameplay', 'hitPips', v));
      rowToggle('Big swarm (experimental)', () => bigSwarmOn(s), (v) => {
        // Off means off, even in a launch that asked for it in the address.
        if (!v && g.bigSwarmLaunch) this._set(ctx, 'gameplay', 'bigSwarmLaunch', false, false);
        this._set(ctx, 'gameplay', 'lightSwarm', v);
      });
      build.note('Swarm rounds bring hundreds of light enemies. Starts with your next round.');
      // Installed content packs (PQ-172.00): JSON the loader validated at boot. Content is
      // read-only here — mods are installed by dropping files into the content directory.
      const mods = listUserMods();
      const modsDir = userContentDirLabel();
      build.header('Mods');
      if (!mods.length) {
        build.note(settingsPackRestartNote(modsDir));
      } else {
        if (modsDir) build.note(`Content packs load from ${modsDir}. Restart to pick up changes.`);
        for (const mod of mods) {
          const counts = ['weapons', 'modules', 'encounters', 'places']
            .map((k) => (mod.counts[k] ? `${mod.counts[k]} ${k}` : null))
            .filter(Boolean).join(' · ');
          const detail = [mod.description || null, counts || null]
            .filter(Boolean).join(' — ')
            + (mod.errors.length ? ` — errors: ${mod.errors.join('; ')}` : '')
            + (mod.rejected.length ? ` — refused: ${mod.rejected.join('; ')}` : '');
          const label = mod.origin === 'workshop' && mod.workshopItemId
            ? `${mod.version || ''} WORKSHOP ${mod.workshopItemId} · ${mod.status}`.trim()
            : `${mod.version || ''} ${mod.status}`.trim();
          build.shortcut(mod.name, label, detail || null);
        }
      }
      // Steam Workshop (PQ-172.01): Electron shell only — the bridge is absent in the browser.
      // Publish words stay hidden until status proves availability, so a direct build or a
      // signed-out Steam client never shows a dead control.
      const shell = typeof window !== 'undefined' ? window.spacefaceShell : null;
      if (shell && typeof shell.workshopStatus === 'function') {
        const wsNote = build.note('Steam Workshop: checking…');
        const workshopReady = shell.workshopStatus().then((s) => {
          wsNote.textContent = s && s.available
            ? settingsWorkshopSubscribedNote(s.items.length)
            : `Steam Workshop unavailable (${(s && s.reason) || 'unknown'}) — publish and sync need the Steam build.`;
          return !!(s && s.available);
        }).catch(() => {
          wsNote.textContent = 'Steam Workshop unavailable.';
          return false;
        });
        const wsWord = (label, fn, note) => {
          const btn = build.word(label, fn, note);
          // .k-word's `all: unset` beats the UA [hidden] rule — hide the wrap with inline style.
          const wrap = btn.parentElement;
          if (wrap) wrap.style.display = 'none';
          workshopReady.then((ok) => { if (wrap) wrap.style.display = ok ? '' : 'none'; });
          return btn;
        };
        wsWord('Sync subscribed Workshop items', () => {
          shell.workshopSync().then((res) => {
            const n = res && Array.isArray(res.synced) ? res.synced.length : 0;
            ctx.bus.emit('toast', {
              text: res && res.ok === false
                ? `Workshop sync failed: ${res.error || res.reason || 'unknown'}`
                : settingsWorkshopSyncedNote(n),
              kind: 'info', ttl: 5,
            });
          }).catch(() => {});
        }, 'Copies subscribed items into the content directory.');
        for (const mod of mods) {
          if (mod.origin === 'workshop' || mod.status === 'invalid') continue;
          wsWord(`Publish ${mod.name} to Workshop`, () => {
            shell.workshopPublish(mod.id).then((res) => {
              ctx.bus.emit('toast', {
                text: res && res.ok
                  ? `Published ${mod.name} — Workshop item ${res.itemId}`
                  : `Publish failed: ${(res && (res.error || res.reason)) || 'unknown'}`,
                kind: 'info', ttl: 5,
              });
            }).catch(() => {});
          });
        }
      }
    } else if (refs.active === 'Capture') {
      const capState = s.capture || {};
      // The encode capability check runs once per screen open — never during play — because the
      // answer decides whether the toggle exists at all. The row names the reason when the
      // machine cannot encode efficiently; a recorder without a power-efficient encoder is the
      // one that used to kill weak machines.
      if (!refs.captureEncode) {
        refs.captureEncode = { state: 'checking' };
        const mounted = refs;
        (async () => {
          const outcome = { state: 'unavailable', reason: 'this browser cannot report what its video encoder costs' };
          try {
            if (typeof navigator !== 'undefined' && navigator.mediaCapabilities
              && typeof navigator.mediaCapabilities.encodingInfo === 'function') {
              const probes = [
                { type: 'record', video: { contentType: 'video/webm;codecs=vp8', width: 1280, height: 720, bitrate: 4000000, framerate: 30 } },
                { type: 'record', video: { contentType: 'video/mp4;codecs=avc1.42E01E', width: 1280, height: 720, bitrate: 4000000, framerate: 30 } },
              ];
              let answered = false;
              let efficient = false;
              let supported = false;
              for (const probe of probes) {
                try {
                  const info = await navigator.mediaCapabilities.encodingInfo(probe);
                  answered = true;
                  if (info && info.supported) {
                    supported = true;
                    if (info.powerEfficient) efficient = true;
                  }
                } catch { /* one codec rejected — try the next */ }
              }
              if (efficient) { outcome.state = 'offered'; outcome.reason = null; }
              else if (!answered) { outcome.state = 'unavailable'; outcome.reason = 'this browser cannot report what its video encoder costs'; }
              else if (!supported) { outcome.state = 'unavailable'; outcome.reason = 'no video encoder on this machine can record flight clips'; }
              else { outcome.state = 'unavailable'; outcome.reason = 'encoding flight clips is not power-efficient on this machine'; }
            }
          } catch { /* keep the default unavailable outcome */ }
          if (refs !== mounted) return;
          refs.captureEncode = outcome;
          if (refs.active === 'Capture') this._render(ctx);
        })();
      }
      const encode = refs.captureEncode;
      if (encode.state === 'offered') {
        rowToggle('Record flight clips', () => capState.recordFlightClips === true,
          (v) => this._set(ctx, 'capture', 'recordFlightClips', v));
        build.note('Off is how the game ships: while recording is off there is no capture cost in flight at all, and the logbook keeps its stills from the flight tape. Turning this on starts recording with your next flight; turning it off stops the recorder and lets its stream go.');
      } else if (encode.state === 'checking') {
        build.note('Checking what video encoding costs on this machine…');
      } else {
        build.note(`Flight clip recording stays off here: ${encode.reason}.`);
      }
    } else if (refs.active === 'Access') {
      const ac = s.accessibility || (s.accessibility = { colorblindMode: 'none', highContrast: false, flashReduce: false, dyslexiaFont: false,
        motionPreference: 'full', motionAsked: false, captions: true, audioCues: true, captionSize: 'medium', captionBackground: true });
      // One press for the calm bundle (high contrast, no flashing, reduced motion, larger text, large captions).
      refs.calmPreset = build.word(this._calmPresetOn(s) ? 'Calm preset · on' : 'Calm preset', () => { this._applyCalmPreset(ctx); },
        'High contrast, reduced flashing and motion, 115% text, large captions on a solid backing.');
      // Language: the default route is English; choosing here switches the live locale and re-renders
      // every mounted screen through the shared document bridge (no reload). With one language on
      // offer there is nothing to choose, so the row is not drawn at all.
      if (LANGUAGE_OPTIONS.length > 1) rowSelect('Language', () => chosenLocale(s), LANGUAGE_OPTIONS.map((option) => [option.id, option.label]),
        async (value) => {
          const request = this._localeRequest = (this._localeRequest || 0) + 1;
          const owner = refs;
          try {
            await ensureLocaleReady(value);
            if (!refs || refs !== owner || this._localeRequest !== request) return;
            setGameLocale(value);
            this._set(ctx, null, 'locale', value);
            this._render(ctx);
          } catch (error) {
            if (!refs || refs !== owner || this._localeRequest !== request) return;
            ctx.bus?.emit?.('toast', { kind: 'warn', text: 'Language could not be loaded. Please try again.' });
            this._render(ctx);
          }
        });
      build.header('Vision');
      rowSelect('Colorblind palette', () => ac.colorblindMode || 'none',
        [['none', 'Off'], ['protanopia', 'Protanopia (red-weak)'], ['deuteranopia', 'Deuteranopia (green-weak)'], ['tritanopia', 'Tritanopia (blue-weak)']],
        (v) => this._set(ctx, 'accessibility', 'colorblindMode', v));
      rowToggle('High contrast', () => !!ac.highContrast, (v) => this._set(ctx, 'accessibility', 'highContrast', v));
      // Flash intensity is the one editor (the old Reduce flashing toggle is derived from it in
      // accessibility.applyAccessibility at or below the reduced preset).
      build.slider('Flash intensity', () => normalizeFlashIntensity(s), 0, 100, 5, (x) => Math.round(x) + '%',
        (value, persist) => {
          this._set(ctx, 'accessibility', 'flashIntensity', value, persist);
          applyAccessibility(s);
        });
      shakeRow(build, s, true, (section, key, value, persist) => this._set(ctx, section, key, value, persist));
      build.word('Reduced shake and flashing', () => {
        this._set(ctx, 'video', 'screenShake', REDUCED_SHAKE_PERCENT);
        this._set(ctx, 'accessibility', 'flashIntensity', REDUCED_FLASH_INTENSITY);
        applyAccessibility(s);
        this._render(ctx);
      }, `Sets Hero moments to ${REDUCED_SHAKE_PERCENT}% and flash intensity to ${REDUCED_FLASH_INTENSITY}%.`);
      build.note('Hostile, friendly and pickup marks keep their own shapes, so colour is never the only read. A colour-blind palette recolours them, hostile vermilion against blue.');
      rowToggle('Readable font', () => !!ac.dyslexiaFont, (v) => this._set(ctx, 'accessibility', 'dyslexiaFont', v));
      motionEffectsRow(build, s, true);
      build.slider('Text scale', () => (Number(ac.textScale) > 0 ? Number(ac.textScale) : 1), 0.85, 1.5, 0.05,
        (value) => Math.round(value * 100) + '%',
        (value, persist) => {
          this._set(ctx, 'accessibility', 'textScale', value, persist);
          applyTextScaleFromSettings(s);
        });
      // CONTROLLER-1: the one-tap handheld switch — same textScale channel, pinned to 130%.
      rowToggle('Large text', () => Number(ac.textScale) >= 1.2, (v) => {
        this._set(ctx, 'accessibility', 'textScale', v ? 1.3 : 1);
        applyTextScaleFromSettings(s);
        this._render(ctx);
      });
      // Every size the player can set stands together: text, the whole interface, then the flight HUD alone.
      uiScaleRow(build, s, true, (section, key, value, persist) => this._set(ctx, section, key, value, persist));
      const vd = s.video;
      const hudRow = rowSlider('HUD scale', () => vd.hudScale == null ? 1 : vd.hudScale, 0.75, 1.5, 0.05, pct, (v, persist) => this._set(ctx, 'video', 'hudScale', v, persist));
      refs.hudSizeNote = el('span', 'k-row__sub');
      refs.hudSizeNote.id = 'sf-settings-hud-size';
      hudRow.querySelector('input').setAttribute('aria-describedby', refs.hudSizeNote.id);
      hudRow.appendChild(refs.hudSizeNote);
      syncHudSizeNote(s, refs.hudSizeNote);
      rowSlider('HUD opacity', () => vd.hudOpacity == null ? 1 : vd.hudOpacity, 0.3, 1, 0.05, pct, (v, persist) => this._set(ctx, 'video', 'hudOpacity', v, persist));
      if (hudLayoutMoved(ctx.state)) {
        build.word('Reset HUD layout', () => { resetHudLayout(ctx.state, ctx.bus); this._render(ctx); },
          'Puts back the HUD panels you moved.');
      }
      // FB-005: rumble has its own axis — it is haptic substitution, not motion. A calmer screen
      // often wants MORE rumble, so this never follows the reduce-motion choice.
      rowSelect('Controller rumble', () => ac.haptics || 'full',
        [['off', 'Off'], ['low', 'Low'], ['full', 'Full']],
        (v) => this._set(ctx, 'accessibility', 'haptics', v));
      // FB-113: press-to-toggle latches for the hold verbs — a hand that cannot hold a button
      // still flies the whole ship. Defaults stay off; each verb opts in on its own row.
      build.header('Hold-to-toggle (press once to hold)');
      const HOLD_TOGGLE_ROWS = [
        ['boost', 'Boost / kick'],
        ['brake', 'Brake / full stop'],
        ['gyreSnare', 'Gather (hold to gather)'],
        ['reelIn', 'Reel the Line in'],
        ['reelOut', 'Reel the Line out'],
      ];
      if (!ac.holdToToggle || typeof ac.holdToToggle !== 'object') ac.holdToToggle = {};
      for (const [verb, label] of HOLD_TOGGLE_ROWS) {
        rowToggle(label, () => ac.holdToToggle[verb] === true,
          (v) => this._set(ctx, 'accessibility', 'holdToToggle', { ...ac.holdToToggle, [verb]: v }));
      }
      build.header('Hearing');
      rowToggle('Gameplay captions', () => ac.captions !== false, (v) => this._set(ctx, 'accessibility', 'captions', v));
      rowToggle('Audio cues', () => ac.audioCues !== false, (v) => this._set(ctx, 'accessibility', 'audioCues', v));
      // Key-sound captions (recipeCaptions KEY_SOUND_CAPTIONS): on by default, and still shown
      // when Gameplay captions above is off, until a player turns that one key off here.
      if (!ac.keyCaptions || typeof ac.keyCaptions !== 'object') ac.keyCaptions = {};
      const keyCapRow = (key, label) => rowToggle(label, () => ac.keyCaptions[key] !== false,
        (v) => this._set(ctx, 'accessibility', 'keyCaptions', { ...ac.keyCaptions, [key]: v }));
      keyCapRow('hail', 'Hail caption');
      keyCapRow('lockBreak', 'Lock-break caption');
      keyCapRow('bossPhase', 'Boss-phase caption');
      keyCapRow('handDeal', 'Hand-deal caption');
      const statement = build.note('Accessibility statement: contrast, motion, remapping, text size, assists and captions are all below. Voiced lines are captioned when Gameplay captions is on.');
      statement.id = ACCESSIBILITY_STATEMENT_ID;
      build.header('Accessibility checklist');
      refs.checklistBeads = new Map();
      for (const row of evaluateChecklist(s).rows) {
        refs.checklistBeads.set(row.id, build.checklistRow(row.label, row.ok));
      }
      rowSelect('Caption size', () => ac.captionSize || 'medium',
        [['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']],
        (v) => this._set(ctx, 'accessibility', 'captionSize', v));
      rowToggle('Solid caption backing', () => ac.captionBackground !== false, (v) => this._set(ctx, 'accessibility', 'captionBackground', v));
      build.note('Colorblind mode also recolors radar blips and adds redundant shapes.');
    } else if (refs.active === 'Controls') {
      rowSelect('Control scheme', () => s.gameplay.controlScheme || 'pilot',
        STEERING_SCHEMES.map((x) => [x.id, x.name]),
        (v) => {
          this._set(ctx, 'gameplay', 'controlScheme', v);
          this._set(ctx, 'gameplay', 'controlSchemeV2', true);
          this._render(ctx);
        });
      const steering = STEERING_SCHEMES.find((x) => x.id === (s.gameplay.controlScheme || 'pilot')) || STEERING_SCHEMES[0];
      const primary = action => formatBindingCode(resolveActionCodes(ctx.state, action)[0]) || 'Not set';
      const pitch = primary('forward') + '/' + primary('reverse');
      const turn = primary('yawLeft') + '/' + primary('yawRight');
      build.note(steering.name + ' overhead: ' + pitch + ' forward/reverse, ' + turn + ' turn. In 3D chase: '
        + pitch + ' dive/climb, ' + turn + ' bank to turn. Mouse aims independently.');
      build.note('Rebind flight keys here. Fixed shortcuts are listed below.');
      // NXI-003: which family actually owns the flight controls right now — the input owner's
      // accepted source, displayed once per deliberate switch. refresh() retexts this row in
      // place; it is not a control and carries no write path.
      const familyRow = build.shortcut('Active input', controlFamilyLabel(activeControlFamily(ctx)));
      refs.familyValue = (familyRow && typeof familyRow.querySelector === 'function'
        ? familyRow.querySelector('.k-t-emph')
        : null) || (familyRow && familyRow.lastElementChild) || null;
      // Each section builds its own lists in order; the pane is one column.
      this._renderControlsRebind(ctx, pane);
      this._renderFixedShortcuts(pane, s);
      this._renderGamepadSettings(ctx, pane);
    } else if (refs.active === 'Data') {
      build.header('Adventure campaigns');
      build.note('This removes all autosaves, quicksaves, manual saves and backups across every campaign. Your settings, achievements and Swarm progress stay.');
      markDangerWord(build.word('Erase all Adventure saves', () => this._eraseAdventureSaves(ctx),
        'Hold to confirm. This cannot be undone.'));
    }
    // Controls has its own, narrower reset (key bindings, below the grid); the other pages share this.
    if (RESET_PAGES[refs.active]) this._resetFoot(ctx, build, refs.active);
    dressSettingsControls(pane);
    // a category arrives row by row when it is opened; a rebuild after a change does not replay it
    dressSettingsPane(pane, { arrive: !!refs.arrive });
    refs.arrive = false;
    if (settingsLadder) settingsLadder.restore(held, pane);
    if (typeof refs.syncMore === 'function') refs.syncMore();
  },

  _renderGamepadSettings(ctx, pane, build = paneBuilder(pane)) {
    build.break();
    build.header('Gamepad');
    const s = ctx.state.settings;
    if (!s.controls) s.controls = { bindings: null, flightMode: 'assisted' };
    if (!s.controls.gamepad) s.controls.gamepad = { enabled: true, deadzone: 0.12, invertY: false };
    const gp = () => s.controls.gamepad;

    build.toggle('Gamepad enabled', () => !!gp().enabled, (v) => this._set(ctx, 'controls', 'gamepad', { ...gp(), enabled: v }));
    build.slider('Stick deadzone', () => gp().deadzone, 0, 0.5, 0.01, (x) => Math.round(x * 100) + '%', (v, persist) => this._set(ctx, 'controls', 'gamepad', { ...gp(), deadzone: v }, persist));
    build.toggle('Invert right-stick Y', () => !!gp().invertY, (v) => this._set(ctx, 'controls', 'gamepad', { ...gp(), invertY: v }));
    // CONTROLLER-1: flight assists own the scheme choice and the aim aid — everything here
    // shapes what the sticks mean, not what the buttons do.
    build.header('Flight assists');
    build.note('In 3D chase, bank with the left stick to turn. Push to dive and pull to climb. The right stick aims independently.');
    build.select('Overhead flight scheme', () => gp().scheme ?? 'independent',
      [['independent', 'Independent — left flies, right aims'],
       ['twinstick', 'Linked — turn toward the sight'],
       ['drive', 'Drive — left stick steers and throttles']],
      (v) => this._set(ctx, 'controls', 'gamepad', { ...gp(), scheme: v }));
    // CONTROLLER-1: the soft pull toward a hostile inside the aim cone — a near-miss aid,
    // never a lock. Twin-stick only.
    build.toggle('Stick aim assist', () => gp().stickAimAssist !== false,
      (v) => this._set(ctx, 'controls', 'gamepad', { ...gp(), stickAimAssist: v }));
    // FB-004: response tuning. The right stick's deadzone is its own axis — aim jitter should
    // never force the fly hand wider. 'Expo' softens the stick's center while the edge still
    // reaches full deflection; the sensitivities scale derived intent, never the raw axes.
    build.slider('Aim deadzone (right stick)', () => gp().deadzoneRight ?? gp().deadzone,
      0, 0.5, 0.01, (x) => Math.round(x * 100) + '%',
      (v, persist) => this._set(ctx, 'controls', 'gamepad', { ...gp(), deadzoneRight: v }, persist));
    build.select('Stick response curve', () => gp().curve === 'expo' ? 'expo' : 'linear',
      [['linear', 'Linear — shipped feel'], ['expo', 'Expo — soft center, full edge']],
      (v) => this._set(ctx, 'controls', 'gamepad', { ...gp(), curve: v }));
    build.slider('Flight stick sensitivity', () => gp().sensitivityFly ?? 1,
      0.25, 3, 0.05, (x) => `${Math.round(x * 100)}%`,
      (v, persist) => this._set(ctx, 'controls', 'gamepad', { ...gp(), sensitivityFly: v }, persist));
    build.slider('Aim stick sensitivity', () => gp().sensitivityAim ?? 1,
      0.25, 3, 0.05, (x) => `${Math.round(x * 100)}%`,
      (v, persist) => this._set(ctx, 'controls', 'gamepad', { ...gp(), sensitivityAim: v }, persist));
    // FB-002/B117: the face-button register prompts and speech print — the same set the
    // rebind rows below render, so a switch re-labels both at once.
    build.select('Button glyphs', () => {
      const v = gp().glyphSet;
      return (v === 'ds' || v === 'fh') ? v : 'xb';
    },
      [['xb', 'Xbox — A B X Y'], ['ds', 'DualShock — ✕ ◯ □ △'], ['fh', 'Field Hardware — Ⓐ Ⓑ Ⓧ Ⓨ']],
      (v) => this._set(ctx, 'controls', 'gamepad', { ...gp(), glyphSet: v }));
    // These settings apply to relative mouse motion in combat-stick mode.
    if (!s.controls.mouse || typeof s.controls.mouse !== 'object') {
      s.controls.mouse = { sensitivity: 1, invertY: false };
    }
    const mo = () => s.controls.mouse;
    build.slider('Combat stick mouse speed', () => mo().sensitivity ?? 1,
      0.25, 3, 0.05, (x) => `${Math.round(x * 100)}%`,
      (v, persist) => this._set(ctx, 'controls', 'mouse', { ...mo(), sensitivity: v }, persist));
    build.toggle('Invert mouse Y (combat stick)', () => !!mo().invertY,
      (v) => this._set(ctx, 'controls', 'mouse', { ...mo(), invertY: v }));

    // PQ-164.01 pad remap: capture-on-press rows, same grammar as the flight keys above — press
    // a word, then press the pad button. Conflict detection honours the designed context shares
    // (A/Cross accept+Shove, B cancel+Bomb, LB tabPrev+chord modifier, RB roll+tabNext);
    // same-context doubles are denied.
    build.header('Gamepad buttons');
    const padMap = resolveGamepadBindings(s);
    GAMEPAD_REBINDABLE.forEach((action) => {
      // Chord names render both halves ('LB + D-Pad Up') through the same label vocabulary the
      // Help sheet uses — the row must never print a raw 'l1+dUp' at a player.
      const keyText = gamepadButtonLabels(action, padMap, { glyphSet: gp().glyphSet }).join(' / ') || '—';
      const button = build.key(GAMEPAD_REBIND_LABELS[action] || action, keyText,
        (btn) => this._capturePad(ctx, btn, action, padMap));
      if (button) button.dataset.flightAction = action;
    });
    markDangerWord(build.word('Reset pad layout', async () => {
      const hideToken = this._hideToken || 0;
      const ok = await this._askBindingReset('pad layout');
      if (!ok || (this._hideToken || 0) !== hideToken) return;
      this._set(ctx, 'controls', 'gamepad', { ...gp(), bindings: null });
      this._render(ctx);
    }, 'Backspace restores one binding.'));
    if (gp().bindings) build.note('Custom pad layout.');

    // Touch (P1-12): virtual dual-stick + buttons for touchscreens. Auto-detects on touch devices;
    // this tri-state lets the player force-enable (e.g. a touchscreen laptop), force-disable, or
    // return to automatic detection.
    build.header('Touch');
    if (!s.controls.touch) s.controls.touch = { enabled: null }; // null = auto-detect
    const touchMode = () => {
      const cfg = s.controls.touch || {};
      return cfg.enabled == null ? 'auto' : (cfg.enabled ? 'on' : 'off');
    };
    const commitTouchValue = (next) => {
      const tp = ctx.touch;
      if (tp && typeof tp.persistEnabled === 'function') {
        tp.persistEnabled(next);
      } else {
        this._set(ctx, 'controls', 'touch', { ...(s.controls.touch || {}), enabled: next });
      }
    };
    build.choice('Touch controls', [['auto', 'Auto'], ['on', 'On'], ['off', 'Off']], touchMode,
      (mode) => commitTouchValue(mode === 'auto' ? null : mode === 'on'));
    // PRO-08: size and thumb placement. Both write into the same `controls.touch` object as the
    // tri-state above and re-apply to a live overlay, so a phone can grow the sticks mid-flight.
    const commitTouchOverlay = (patch) => {
      const next = { ...(s.controls.touch || {}), ...patch };
      const tp = ctx.touch;
      if (tp && typeof tp.applyOverlayConfig === 'function') {
        // applyOverlayConfig reads state.settings, so write first and then let the overlay re-read.
        s.controls.touch = next;
        tp.applyOverlayConfig();
      } else {
        s.controls.touch = next;
      }
      ctx.bus.emit('settings:changed', { section: 'controls', key: 'touch', value: next });
    };
    build.slider('Touch overlay size',
      () => readTouchOverlayConfig(s).scale,
      TOUCH_SCALE_MIN, TOUCH_SCALE_MAX, 0.05,
      (x) => Math.round(x * 100) + '%',
      (value) => commitTouchOverlay({ scale: normalizeTouchScale(value) }));
    build.choice('Touch layout',
      TOUCH_LAYOUTS.map((id) => [id, TOUCH_LAYOUT_LABELS[id]]),
      () => readTouchOverlayConfig(s).layout,
      (mode) => commitTouchOverlay({ layout: normalizeTouchLayout(mode) }));
    // The phone deck is a floating stick plus gun, tether, and the powers wheel.
    build.note('Drag to fly. Swipe for powers.');
    const deckHeader = build.header(STEAM_DECK_HEADER);
    if (deckHeader && typeof deckHeader.setAttribute === 'function') {
      deckHeader.setAttribute('data-sf-deck', 'header');
    }
    const deckNote = build.note(STEAM_DECK_NOTE);
    if (deckNote && typeof deckNote.setAttribute === 'function') {
      deckNote.setAttribute('data-sf-deck', 'note');
    }
  },

  _renderFixedShortcuts(pane, settings, build = paneBuilder(pane)) {
    build.break();
    const header = build.header('Ship and system shortcuts');
    header.parentElement.classList.add('sf-controls-fixed-shortcuts');
    build.note('These shortcuts are fixed. Rebind flight keys above.');
    CONTROL_SHORTCUTS.forEach((shortcut) => {
      build.shortcut(shortcut.label, shortcut.key, typeof shortcut.note === 'function' ? shortcut.note(settings) : shortcut.note);
    });
  },

  // Live rebind UI for flight actions. Reads defaults from input.js + any saved overrides in
  // settings.controls.bindings. Capture-on-press: a pressed word enters "listening" mode and the
  // next keydown sets the binding (with conflict detection — can't bind the same key to two actions
  // in the movement cluster). Escape cancels capture, Backspace clears the binding to default.
  _renderControlsRebind(ctx, pane, build = paneBuilder(pane)) {
    const s = ctx.state.settings;
    if (!s.controls) s.controls = { bindings: null };
    const { base, live } = mergedBindingsFor(s);

    build.break();
    REBINDABLE.forEach((action) => {
      const codes = live[action] || [];
      const hold = reelRebindText(action, codes);
      const keyText = hold ? 'Not set'
        : (codes.map((code) => formatBindingCode(code) || '—').join(' / ') || '—');
      // `.sf-bind-btn--digit` marks a bare digit key (a hook kept from the legacy chip styling).
      const btn = build.key(REBIND_LABELS[action] || action, keyText,
        (b) => this._capture(ctx, b, action, live, base),
        { digit: /^\d$/.test(keyText) });
      if (btn) btn.dataset.flightAction = action;
      if (hold && action === 'reelIn' && btn && btn.parentElement) {
        const sub = el('div', 'k-row__sub', hold);
        sub.style.gridColumn = '1 / -1';
        btn.parentElement.appendChild(sub);
      }
    });

    // reset word
    markDangerWord(build.word('Reset key bindings', async () => {
      const hideToken = this._hideToken || 0;
      const ok = await this._askBindingReset('key bindings');
      if (!ok || (this._hideToken || 0) !== hideToken) return;
      s.controls.bindings = null;
      s.controls.masslineBindingProfile = MASSLINE_BINDING_PROFILE_SPACE;
      laneWriteSetting(ctx.state, 'settings.controls.bindings', null);
      laneWriteSetting(ctx.state, 'settings.controls.masslineBindingProfile', MASSLINE_BINDING_PROFILE_SPACE);
      ctx.bus.emit('settings:changed', { section: 'controls', key: 'bindings', value: null });
      this._render(ctx);
    }, 'Arrow keys always also work for movement.'));
  },

  // Capture a new primary key. A swap can change either slot of the displaced action.
  _capture(ctx, btn, action, live, base) {
    if (this._capturing) return;
    this._capturing = true;
    clearBindingConflict(btn);
    const prev = btn.textContent;
    btn.textContent = 'Press a key…';
    btn.classList.add('sf-bind-btn--capture');
    btn.setAttribute('aria-pressed', 'true'); // the kit lights a pressed word: this one is listening
    const preview = refs && refs.preview;
    try { if (preview) preview.listen(true, btn.closest ? btn.closest('.k-row') : null); } catch (e) { /* cosmetic */ }
    let conflictTimer = 0;

    const done = (commit) => {
      // A stale close (the conflict label's 900 ms timer, a second Escape) must never touch a
      // newer capture's button or handle: only the capture that owns the slot may close it (J5).
      if (this._activeCapture !== done) return;
      if (conflictTimer) { clearTimeout(conflictTimer); conflictTimer = 0; }
      try { if (preview) preview.listen(false); } catch (e) { /* cosmetic */ }
      this._capturing = false;
      btn.classList.remove('sf-bind-btn--capture');
      btn.removeAttribute('aria-pressed');
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('mousedown', onClickAway, true);
      this._activeCapture = null;
      clearBindingConflict(btn);
      if (!commit) btn.textContent = prev;
    };
    const onKey = (ev, code = ev.code) => {
      ev.preventDefault(); ev.stopPropagation();
      if (ev.repeat) return;
      // Escape cancels; Backspace resets this action to default.
      if (ev.code === 'Escape' || ev.key === 'Escape') { done(false); return; }
      const reset = ev.code === 'Backspace' || ev.code === 'Delete';
      const taken = reset ? (base && base[action]) || DEFAULT_BINDINGS[action] || [] : [code];
      // Interface shortcuts cannot swap. Refuse the entire change before touching a flight key.
      const interfaceVerb = taken.map((code) => INTERFACE_KEY_OWNERS.get(code)).find(Boolean);
      if (interfaceVerb) {
        const conflict = settingsInUseLabel(interfaceVerb);
        btn.textContent = conflict;
        announceBindingConflict(btn, conflict);
        cue('deny');
        if (conflictTimer) clearTimeout(conflictTimer);
        conflictTimer = setTimeout(() => { conflictTimer = 0; done(false); }, 900);
        return;
      }
      // A reset can reclaim both keys, even from different verbs. Give away the old primary
      // once, in the first vacated slot, and only if this row is letting it go.
      const prevPrimary = (live[action] || [])[0];
      let replacement = taken.includes(prevPrimary) ? null : prevPrimary;
      for (const other of REBINDABLE) {
        if (other === action) continue;
        const codes = live[other] || [];
        const slot = codes.findIndex((code) => taken.includes(code));
        if (slot < 0) continue;
        const partner = codes.slice();
        partner[slot] = replacement;
        replacement = null;
        const partnerList = [...new Set(partner.filter((code) => code && !taken.includes(code)))];
        this._commitBind(ctx, other, partnerList, live, base);
      }
      this._commitBind(ctx, action, reset ? null : code, live, base);
      done(true);
    };
    const onClickAway = (ev) => {
      const code = thumbButtonCode(ev.button);
      if (code) onKey(ev, code);
      else if (ev.target !== btn) done(false);
    };
    // Registered before any close path can arm: the guard in `done` compares against this slot.
    this._activeCapture = done;
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('mousedown', onClickAway, true);
  },

  // Persist a new primary binding for `action` into settings.controls.bindings. We preserve any
  // secondary code (e.g. ArrowUp alongside KeyW) so arrow players keep working after a rebind.
  _commitBind(ctx, action, code, live, base) {
    const s = ctx.state.settings;
    if (!s.controls) s.controls = {};
    if (!s.controls.bindings) s.controls.bindings = {};
    const schemeBase = base || schemeBindingsFor(s);
    const def = (schemeBase && schemeBase[action]) || DEFAULT_BINDINGS[action] || [];
    if (code == null) {
      delete s.controls.bindings[action]; // reset to default
      live[action] = def.slice();
    } else if (Array.isArray(code)) {
      // Store the partner's exact list, including [] when its last key was taken.
      s.controls.bindings[action] = code.slice();
      live[action] = code.slice();
    } else {
      // Keep the live secondary. Its default may already have been given to another verb.
      const current = live[action] || resolveActionCodes({ settings: s }, action);
      const arr = [code, ...current.slice(1).filter((key) => key !== code)];
      s.controls.bindings[action] = arr;
      live[action] = arr;
    }
    // A power row owns its old verb names (five powers, 2026-10-22): a key saved under deployWell
    // before the merge would otherwise come back through the alias the moment this row is reset.
    for (const old of POWER_LEGACY_ACTIONS[action] || []) delete s.controls.bindings[old];
    // Ship the whole binding map: the delete-to-default path removes the key
    // entirely, which a leaf write cannot express. Spread — the envelope must
    // not carry a live reference (the map keeps mutating per bind).
    laneWriteSetting(ctx.state, 'settings.controls.bindings', { ...s.controls.bindings });
    ctx.bus.emit('settings:changed', { section: 'controls', key: action, value: s.controls.bindings[action] });
    this._render(ctx); // refresh the rows to show the new label
  },

  // --- Gamepad rebinding (PQ-164.01) ---
  // Capture the next pad button press as the new binding for `action`. Pad buttons are not DOM
  // events: the press edge is recorded by src/systems/gamepad.js and forwarded by the UI input
  // tick (src/ui/input.js) to the capture handler registered on the binding registry. While the
  // handler is registered the pad's actions are inert (captureMode), so the press cannot also
  // fire its current verb. Escape or a Back tap cancels. Holding Back arms
  // a binding on release, so it remains available like every other button.
  _capturePad(ctx, btn, action, liveMap) {
    if (this._capturing) return;
    this._capturing = true;
    // Take effect immediately — don't wait a frame for the UI tick to mirror the handler.
    if (ctx.gamepad) ctx.gamepad.captureMode = true;
    const prev = btn.textContent;
    // Use the player's Back button, with physical B as the escape hatch
    // when Back is unbound or assigned only to a chord.
    const back = liveMap.cancel?.find(name => !name.includes('+')) || 'cancel';
    const [label] = gamepadButtonLabels('cancel', { cancel: [back] },
      { glyphSet: ctx.state.settings.controls?.gamepad?.glyphSet });
    const listening = label + ' cancels · Hold ' + label + ' to bind';
    btn.textContent = listening;
    btn.classList.add('sf-bind-btn--capture');
    btn.setAttribute('aria-pressed', 'true'); // listening
    const preview = refs && refs.preview;
    try { if (preview) preview.listen(true, btn.closest ? btn.closest('.k-row') : null); } catch (e) { /* cosmetic */ }

    const done = (commit) => {
      // Same ownership guard as the keyboard capture: a stale conflict timer must never close a
      // newer pad capture's listen (J5).
      if (this._activeCapture !== done) return;
      try { if (preview) preview.listen(false); } catch (e) { /* cosmetic */ }
      this._capturing = false;
      if (ctx.gamepad) ctx.gamepad.captureMode = false;
      btn.classList.remove('sf-bind-btn--capture');
      btn.removeAttribute('aria-pressed');
      setGamepadCaptureHandler(null);
      clearTimeout(timer);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('mousedown', onClickAway, true);
      this._activeCapture = null;
      if (!commit) btn.textContent = prev;
    };
    const timer = setTimeout(() => done(false), 30000);
    const onKey = (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      if (ev.repeat) return;
      if (ev.code === 'Escape' || ev.key === 'Escape') { done(false); return; }
      if (ev.code === 'Backspace' || ev.code === 'Delete') {
        this._commitPadBind(ctx, action, null);
        done(true);
        return;
      }
      // Any other key is not a pad button — keep listening.
    };
    const bindSeconds = 0.6;
    let held = 0, generation;
    const capture = (stdName) => {
      if (this._activeCapture !== done) return;
      if (stdName === back && (held < bindSeconds || generation !== ctx.gamepad?.holdGeneration)) {
        done(false);
        return;
      }
      // Conflict check: the row being rebound cannot conflict with itself; test the candidate
      // button against every other action's claim under the live resolved map.
      const others = { ...liveMap, [action]: [] };
      const conflict = findGamepadBindConflict(others, action, stdName);
      if (conflict) {
        // Pad conflicts swap too (fh2-gap-accessibility-pack): the displaced action takes this
        // action's previous button, or an explicit unbind when it had none.
        const prevBtn = (liveMap[action] || [])[0] || null;
        this._commitPadBind(ctx, conflict, prevBtn ? prevBtn : []);
      }
      this._commitPadBind(ctx, action, stdName);
      done(true);
    };
    capture.onHold = (pad, dt) => {
      if (!pad.modifierHeld?.(back) || generation !== pad.holdGeneration) {
        if (held) btn.textContent = listening;
        held = 0;
        generation = pad.holdGeneration;
        return;
      }
      if (held >= bindSeconds) return;
      held += Math.min(0.1, Math.max(0, Number(dt) || 0));
      if (held >= bindSeconds) btn.textContent = 'Release to bind ' + label;
    };
    setGamepadCaptureHandler(capture);
    const onClickAway = (ev) => { if (ev.target !== btn) done(false); };
    // Registered before any close path can arm: the guard in `done` compares against this slot.
    this._activeCapture = done;
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('mousedown', onClickAway, true);
  },

  // Persist a pad override into settings.controls.gamepad.bindings — a sparse action ->
  // [std button name] map layered over the default layout by resolveGamepadBindings. The whole
  // controls subtree rides the settings profile, so the remap survives boot and old saves.
  _commitPadBind(ctx, action, stdName) {
    const s = ctx.state.settings;
    if (!s.controls) s.controls = {};
    if (!s.controls.gamepad) s.controls.gamepad = { enabled: true, deadzone: 0.12, invertY: false };
    const overrides = { ...(s.controls.gamepad.bindings || {}) };
    if (stdName == null) delete overrides[action];
    else if (Array.isArray(stdName)) overrides[action] = stdName.slice();
    else overrides[action] = [stdName];
    // Same ownership on the pad: an old verb's saved button never outlives its power's own row.
    for (const old of POWER_LEGACY_ACTIONS[action] || []) delete overrides[old];
    const bindings = Object.keys(overrides).length ? overrides : null;
    this._set(ctx, 'controls', 'gamepad', { ...s.controls.gamepad, bindings });
    this._render(ctx); // refresh the rows to show the new glyph
  },

  _cancelSettle() {
    for (const h of this._settleHandles || []) { try { h.cancel?.(); } catch (_) {} }
    this._settleHandles = [];
    if (!refs) return;
    for (const node of [refs.title, refs.hang, refs.pane, refs.foot]) {
      node?.classList?.remove('k-in', 'k-in--top', 'k-in--left', 'k-in--right', 'k-in--bottom');
    }
  },

  onEscape() {
    if (this._capturing && this._activeCapture) {
      this._activeCapture(false);
      return true;
    }
    return false;
  },

  onShow(ctx) {
    if (!refs) return;
    refs.back.textContent = menuBackLabel(refs.root);
    refs.windowModeRead = false;
    if (refs.root) refs.root.dataset.activeSurface = 'settings';
    cue('open');
    refs.arrive = true;
    this._render(ctx);
    try { if (refs.preview) refs.preview.show(refs.active, ctx.state.settings); } catch (e) { /* the preview is cosmetic */ }
    rootReady(refs.root);
    this._cancelSettle();
    if (this._confirmFence) { this._confirmFence(); this._confirmFence = null; }
    if (typeof window !== 'undefined') this._confirmFence = installCarriedConfirmFence(window);
    try {
      this._settleHandles = [
        settle(refs.title, { from: 'top', state: 'settings:open' }),
        settle(refs.hang, { from: 'left', state: 'settings:open' }),
        settle(refs.pane, { from: 'right', state: 'settings:open' }),
        settle(refs.foot, { from: 'bottom', state: 'settings:open' }),
      ].filter(Boolean);
    } catch (e) { /* motion is cosmetic */ }
    if (!isConfirmOpen() && !refs.root?.inert) {
      const active = typeof document !== 'undefined' ? document.activeElement : null;
      const keep = active && refs.root.contains(active) && !active.disabled && !active.hidden;
      if (!keep) {
        try { refs.tabBtns[refs.active].focus({ preventScroll: true }); } catch (e) { try { refs.tabBtns[refs.active].focus(); } catch (_) {} }
      }
    }
  },
  // If the screen closes mid key-capture, bail out so the global keydown/mousedown listeners
  // don't leak / swallow keys after the player navigates away.
  onHide() {
    this._hideToken = (this._hideToken || 0) + 1;
    this._localeRequest = (this._localeRequest || 0) + 1;
    this._cancelSettle();
    if (this._confirmFence) { this._confirmFence(); this._confirmFence = null; }
    cue('close');
    if (this._capturing && this._activeCapture) this._activeCapture(false);
  },
  // IMPORTANT: must never rebuild the DOM. uiRoot.frame() calls screenManager.refreshTop() every
  // ~0.3s for any open screen; a rebuild would destroy a slider/select mid-drag (the "can't drag
  // below 3% / have to keep the mouse on the line" bug). The pane is event-driven — its own
  // controls update their own labels — so refresh only retexts the Active-input row, which changes once per
  // deliberate source switch (NXI-003), and the size note under HUD scale, which UI scale and the window move too.
  refresh(ctx) {
    syncActiveControlFamily(ctx, refs && refs.familyValue);
    if (refs && refs.hudSizeNote) syncHudSizeNote(ctx.state.settings, refs.hudSizeNote);
  },
  dispose() {
    this._hideToken = (this._hideToken || 0) + 1;
    this._localeRequest = (this._localeRequest || 0) + 1;
    this._cancelSettle();
    if (this._confirmFence) { this._confirmFence(); this._confirmFence = null; }
    if (this._capturing && this._activeCapture) this._activeCapture(false);
    if (refs) {
      if (refs.resizeObserver) { try { refs.resizeObserver.disconnect(); } catch (_) {} }
      if (refs.mutationObserver) { try { refs.mutationObserver.disconnect(); } catch (_) {} }
      if (refs.syncMoreFrame != null) cancelUiFrame(refs.syncMoreFrame);
    }
    try { if (refs && refs.preview) refs.preview.dispose(); } catch (e) { /* cosmetic */ }
    try { if (refs && refs.spot) refs.spot.dispose(); } catch (e) { /* cosmetic */ }
    try { if (refs && refs.ladder) refs.ladder.dispose(); } catch (e) { /* cosmetic */ }
    refs = null;
  },
};

/** A screen with no 3D mount is "ready" as soon as it shows (the capture seam's photograph-me signal). */
function rootReady(rootEl) {
  if (rootEl) rootEl.dataset.kReady = '1';
}
