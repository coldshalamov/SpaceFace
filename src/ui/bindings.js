// The one table of interface actions and the physical key each sits on (spec §15.4).
//
// A row names a KeyboardEvent.code, the same way flight bindings do, so an interface key can never
// land on top of a flight key when the keyboard prints other letters. `label` is what that key
// prints on this player's keyboard. The router, prompts, Help and Settings all read these rows.

import {
  formatBindingCode, padActionLabel, readKeyboardLayout, setLivePromptDevice, TOUCH_CONTROL_NAMES,
} from '../data/inputBindingLabels.js';
import { isTextEntryTarget } from '../input/textEntry.js';
import {
  GAMEPAD_DEFAULT_BINDINGS,
  GAMEPAD_VERB_ALIASES,
  gamepadGlyphForName,
  gamepadButtonLabels,
  normalizeGamepadGlyphSet,
} from '../systems/gamepad.js';

function keyRow(code, { shift = false } = {}) {
  const row = {
    code,
    get label() { return (shift ? 'Shift+' : '') + formatBindingCode(this.code); },
  };
  if (shift) row.shift = true;
  return row;
}

export const BINDINGS = Object.freeze({
  // Default interact/dock action is `E` (spec §15.4 / INTEGRATION_MAP §5). The input handler in
  // src/ui/input.js reads this row.
  dock: keyRow('KeyE'),
  // Escape also pauses, F1 also opens Help: both are the same key on every keyboard.
  pause: keyRow('KeyP'),
  help: keyRow('KeyH'),
  // M is the primary "map" key — open at LOCAL (near-field). N is the star chart (galaxy scale).
  localmap: keyRow('KeyM'),
  starmap: keyRow('KeyN'),
  techTree: keyRow('KeyT'),
  missionLog: keyRow('KeyJ'),
  drill: keyRow('KeyB'),
  fieldBuild: keyRow('KeyB', { shift: true }),
  // U (was C): the C key is the flight-verb SCANNER PULSE in the 2.0 input contract (GDD §7.1);
  // claim-base is a rare contextual action and yields the prime key.
  claimBase: keyRow('KeyU'),
  cargo: keyRow('KeyI'),
  comms: keyRow('KeyL'),
  // The comms line strip (comms.js/speakerCard.js): Space skips the showing line, R replays
  // the last one in a lull. Registry entries like every other UI prompt, so the handler and
  // the printed keycap can never drift apart.
  commsSkip: keyRow('Space'),
  commsReplay: keyRow('KeyR'),
  codex: keyRow('KeyK'),
  // O remains the spec-locked overview pin. The Band takes the modified chord so both persistent
  // flight tools retain a discoverable keyboard path without stealing a gameplay verb.
  overview: keyRow('KeyO'),
  band: keyRow('KeyO', { shift: true }),
  // Wingman command radial (Micro-Loops). The comms LOG owns L, so the quick fleet-comms radial
  // lives on Z — a free key next to the movement cluster for a thumb-reachable "hands stay on the
  // stick" fleet command.
  fleetCommand: keyRow('KeyZ'),
  // G9: bring the flight objective back. Semicolon is free of the verb tables and does not
  // open the mission log.
  recallObjective: keyRow('Semicolon'),
  // PQ-183.02 global find. Slash is the classic find key (EVE, vim, quick-find) and free
  // repo-wide; text entry still wins, so typing '/' into a field never opens the palette.
  find: keyRow('Slash'),
  // PRO-09: the voice floor's pill is dismissable. Every letter belongs to a verb table, so it
  // sits on Delete — free in flight (the drill screen that owns it there is modal) and reads as
  // "clear this" without costing a letter key.
  dismissVoice: keyRow('Delete'),
  // F6 also dismisses the current voice in flight.
  voiceDismiss: keyRow('F6'),
  // Flight HUD navigation is separate from F6's voice dismiss. A saved flight rebind keeps
  // the unmodified F10 and the focus route falls back to Ctrl+F10 for that player.
  focusFlightControls: keyRow('F10'),
  // Every letter already owns a flight verb; backslash is the camera-only shortcut.
  steeringView: keyRow('Backslash'),
  // The one-sided rolls have no key: the roll itself is the rebindable flight action `breakRoll`
  // (Space, RB). These two name the move-stick flick, and a pad button if the player sets one.
  breakLeft: { code: '', label: 'Flick left twice' },
  breakRight: { code: '', label: 'Flick right twice' },
  // A live Swarm run only: C is the scanner pulse in Adventure.
  scoreboard: keyRow('KeyC'),
  // Time trials own F8 only while their authored mission is active. In ordinary flight
  // the key continues to reach the travel-drive owner; missions still decides restart eligibility.
  raceRestart: keyRow('F8'),
  // FB-085: photo mode is a sub-state of the pause screen, so the pause route owns P the same
  // way the UI router owns dock/localmap only where the verb lives. No flight verb claims P
  // (VERB_BINDINGS moved the deploy row to digits precisely because P is the pause key).
  photo: keyRow('KeyP'),
});

/** True when this key event is the row's physical key. Only a Shift row cares about modifiers. */
export function matchesBinding(ev, binding) {
  if (!ev || !binding || !binding.code || ev.code !== binding.code) return false;
  return !binding.shift || !!ev.shiftKey;
}

/** The keyboard focus chord, without stealing an existing saved flight-action binding. */
export function flightHudFocusShortcut(state) {
  const code = BINDINGS.focusFlightControls.code;
  const saved = state?.settings?.controls?.bindings;
  const uses = (candidate) => !!saved && Object.values(saved).some((value) => (
    Array.isArray(value) ? value.includes(candidate) : value === candidate
  ));
  if (!uses(code)) return { code, ctrl: false, alt: false, available: true, label: BINDINGS.focusFlightControls.label };
  if (!uses('ControlLeft') && !uses('ControlRight')) {
    return { code, ctrl: true, alt: false, available: true, label: `Ctrl+${BINDINGS.focusFlightControls.label}` };
  }
  if (!uses('AltLeft') && !uses('AltRight')) {
    return { code, ctrl: false, alt: true, available: true, label: `Alt+${BINDINGS.focusFlightControls.label}` };
  }
  return { code: null, ctrl: false, alt: false, available: false, label: 'Rebind F10 to focus flight controls' };
}

/** True when this keydown is the floor-voice dismiss binding and not a chord. */
export function voiceDismissBindingMatches(ev) {
  if (!matchesBinding(ev, BINDINGS.voiceDismiss)) return false;
  if (ev.repeat || ev.shiftKey || ev.ctrlKey || ev.altKey || ev.metaKey) return false;
  return !isTextEntryTarget(ev.target);
}

/** Emit voice:dismiss once when the registered binding matches. Returns whether it emitted. */
export function emitVoiceDismissFromBinding(bus, ev) {
  if (!bus || typeof bus.emit !== 'function' || !voiceDismissBindingMatches(ev)) return false;
  bus.emit('voice:dismiss', { source: 'binding', binding: 'voiceDismiss' });
  return true;
}

// --- Device-aware prompt glyphs (PQ-164.01) ----------------------------------------------------
// The bracket chip follows the last-used input device: ui/input.js owns device arbitration and
// pushes it here (plus the resolved pad map, so a remapped button prints its own glyph), and
// every caller of promptLabel() gets the live answer without threading a device argument.

// Interface actions whose pad button goes by another name.
const PAD_ACTION_FOR = Object.freeze({ localmap: 'map', starmap: 'map' });

/** The view key's seat on the mouse (src/ui/input.js). */
export const VIEW_CLICK_LABEL = 'Wheel click';

export function missionLogPadRoute(map = _padMap || GAMEPAD_DEFAULT_BINDINGS, options = { glyphSet: _padGlyphSet }) {
  const pause = gamepadButtonLabels('pause', map, options).join(' or ');
  return pause ? `${pause} → More → Mission Log` : 'Set a Pause button in Settings to open the Mission Log';
}

/** The compact flight card shows every toggle seat even before a pad is connected. */
export function steeringViewKeys(padMap) {
  return [VIEW_CLICK_LABEL, BINDINGS.steeringView.label, ...gamepadButtonLabels('steeringView', padMap)].join(' / ');
}

let _promptDevice = 'kbm';
let _padRevision = 0;
let _padMap = null;            // resolved gamepad action -> [std button names]
let _padGlyphSet = 'xb';       // settings.controls.gamepad.glyphSet, pushed by the device arbiter
let _padCaptureHandler = null; // Settings pad-remap capture (one at a time)

const promptListeners = new Set();
export function onPromptControlsChanged(listener) {
  promptListeners.add(listener);
  return () => promptListeners.delete(listener);
}
function promptControlsChanged() {
  for (const listener of promptListeners) listener();
}
/** Learn what this keyboard prints, then repaint every prompt that already named a key. */
export async function refreshKeyboardPrompts(keyboard) {
  await readKeyboardLayout(keyboard);
  promptControlsChanged();
}
export function setPromptDevice(device) {
  const next = device === 'gamepad' || device === 'touch' ? device : 'kbm';
  if (next === _promptDevice) return;
  _promptDevice = next;
  setLivePromptDevice(next);
  // Sheets hide key caps nobody can press (styles/ui.css, the Pause list).
  if (typeof document !== 'undefined') document.documentElement?.setAttribute?.('data-sf-hand', next);
  promptControlsChanged();
}
export function getPromptDevice() {
  return _promptDevice;
}
export function setGamepadPromptBindings(map) {
  _padMap = map || null;
  _padRevision++;
  if (_promptDevice === 'gamepad') promptControlsChanged();
}
export function setGamepadGlyphSet(set) {
  _padGlyphSet = normalizeGamepadGlyphSet(set);
  _padRevision++;
  if (_promptDevice === 'gamepad') promptControlsChanged();
}
export function getGamepadPromptRevision() { return _padRevision; }
export function getGamepadGlyphSet() {
  return _padGlyphSet;
}
export function setGamepadCaptureHandler(fn) {
  _padCaptureHandler = typeof fn === 'function' ? fn : null;
}
export function getGamepadCaptureHandler() {
  return _padCaptureHandler;
}

/** Glyph for the first button bound to a gamepad action under the live (or given) map.
 *  Keyboard-verb names resolve through GAMEPAD_VERB_ALIASES so 'tether' prints the
 *  Massline button, never a blank; the face label honors the player's glyph set and a
 *  D-pad binding prints its arrow (CONTROLLER-1). */
export function gamepadGlyphForAction(action, map) {
  const src = map || _padMap || GAMEPAD_DEFAULT_BINDINGS;
  const padAction = GAMEPAD_VERB_ALIASES[action] || action;
  const name = src && src[padAction] && src[padAction][0];
  return (name && gamepadGlyphForName(name, _padGlyphSet)) || '';
}

/**
 * The control that performs an interface action on the device in hand: its key, its pad button or
 * wheel slice, or the word on its touch button. Empty when that device has none, so a sentence can
 * leave the control out; it never names another device's key.
 */
export function promptText(action, device = _promptDevice) {
  if (device === 'touch') return TOUCH_CONTROL_NAMES[action] || '';
  if (device !== 'gamepad') return BINDINGS[action]?.label || '';
  // Comms replay borrows the fixed Y/Triangle seat in a lull (comms.js pad handler owns
  // raw buttons[3] by design), so its glyph follows the player's face register, not a remap.
  if (action === 'commsReplay') return gamepadGlyphForName('alt', _padGlyphSet);
  const map = _padMap || GAMEPAD_DEFAULT_BINDINGS;
  if (action === 'steeringView') return gamepadButtonLabels(action, map, { glyphSet: _padGlyphSet })[0] || '';
  return gamepadGlyphForAction(PAD_ACTION_FOR[action] || action)
    || padActionLabel({ settings: { controls: { gamepad: { bindings: _padMap, glyphSet: _padGlyphSet } } } }, action);
}

/** The same control as a bracketed chip, "[ E ]" or "[ A ]"; empty when the device has none. */
export function promptLabel(action, device) {
  const text = promptText(action, device);
  return text && `[ ${text} ]`;
}
