// Live interaction binding labels (spec §15.4: "prompts use live bindings; docking defaults to E").
//
// A single source of truth for the key a player presses to perform a context action. Prompts
// (alerts), the help screen, and the input handler all read from here, so changing a binding in one
// place updates every prompt automatically — there is no hardcoded "[ ENTER ]" string that can drift
// out of sync with the actual handler. This is the lightweight "live binding registry" the spec asks
// for: prompts render from this registry, not from literal key names.

import { formatBindingCode } from '../data/inputBindingLabels.js';
import { isTextEntryTarget } from '../input/textEntry.js';
import {
  GAMEPAD_DEFAULT_BINDINGS,
  GAMEPAD_VERB_ALIASES,
  gamepadGlyphForName,
  gamepadButtonLabels,
  normalizeGamepadGlyphSet,
} from '../systems/gamepad.js';

export const BINDINGS = Object.freeze({
  // Default interact/dock action is `E` (spec §15.4 / INTEGRATION_MAP §5). The input handler in
  // src/ui/input.js must keep its case clause in sync with this value.
  dock: { key: 'e', code: 'KeyE', label: 'E' },
  // M is the primary "map" key — open at LOCAL (near-field). N is the star chart (galaxy scale).
  localmap: { key: 'm', code: 'KeyM', label: 'M' },
  starmap: { key: 'n', code: 'KeyN', label: 'N' },
  techTree: { key: 't', code: 'KeyT', label: 'T' },
  missionLog: { key: 'j', code: 'KeyJ', label: 'J' },
  drill: { key: 'b', code: 'KeyB', label: 'B' },
  fieldBuild: { key: 'B', code: 'KeyB', label: 'Shift+B', shift: true },
  // U (was C): the C key is the flight-verb SCANNER PULSE in the 2.0 input contract (GDD §7.1);
  // claim-base is a rare contextual action and yields the prime key.
  claimBase: { key: 'u', code: 'KeyU', label: 'U' },
  cargo: { key: 'i', code: 'KeyI', label: 'I' },
  comms: { key: 'l', code: 'KeyL', label: 'L' },
  // The comms line strip (comms.js/speakerCard.js): Space skips the showing line, R replays
  // the last one in a lull. Registry entries like every other UI prompt, so the handler and
  // the printed keycap can never drift apart.
  commsSkip: { key: 'Space', code: 'Space', label: 'Space' },
  commsReplay: { key: 'r', code: 'KeyR', label: 'R' },
  codex: { key: 'k', code: 'KeyK', label: 'K' },
  // O remains the spec-locked overview pin. The Band takes the modified chord so both persistent
  // flight tools retain a discoverable keyboard path without stealing a gameplay verb.
  band: { key: 'O', code: 'KeyO', label: 'Shift+O', shift: true },
  // Wingman command radial (Micro-Loops). The comms LOG owns L, so the quick fleet-comms radial
  // lives on Z — a free key next to the movement cluster for a thumb-reachable "hands stay on the
  // stick" fleet command.
  fleetCommand: { key: 'z', code: 'KeyZ', label: 'Z' },
  // G9: bring the flight objective back. Semicolon is free of the verb tables and does not
  // open the mission log.
  recallObjective: { key: ';', code: 'Semicolon', label: ';' },
  // PQ-183.02 global find. Slash is the classic find key (EVE, vim, quick-find) and free
  // repo-wide; text entry still wins, so typing '/' into a field never opens the palette.
  find: { key: '/', code: 'Slash', label: '/' },
  // PRO-09: the voice floor's pill is dismissable. Every letter belongs to a verb table, so it
  // sits on Delete — free in flight (the drill screen that owns it there is modal) and reads as
  // "clear this" without costing a letter key.
  dismissVoice: { key: 'Delete', code: 'Delete', label: 'DEL' },
  // F6 also dismisses the current voice in flight.
  voiceDismiss: { key: 'F6', code: 'F6', label: 'F6' },
  // Flight HUD navigation is separate from F6's voice dismiss. A saved flight rebind keeps
  // the unmodified F10 and the focus route falls back to Ctrl+F10 for that player.
  focusFlightControls: { key: 'F10', code: 'F10', label: 'F10' },
  // Every letter already owns a flight verb; backslash is the camera-only shortcut.
  steeringView: { key: '\\', code: 'Backslash', label: '\\' },
  // BREAK ROLL (FND-PLAY-BREAK-ROLL): double-tap the strafe key inside 0.25 s (or flick the
  // move stick twice past 0.9 — the breakLeft/breakRight pad actions below, rebindable to a
  // button). The gesture itself is the binding: it reads the pilot's own sideways device
  // travel (strafe keys, move stick, touch thumb) input.js publishes as breakStickX, so it
  // works on keyboard, pad and touch.
  breakLeft: { key: '', code: '', label: 'Double-tap strafe left' },
  breakRight: { key: '', code: '', label: 'Double-tap strafe right' },
  // Time trials own F8 only while their authored mission is active. In ordinary flight
  // the key continues to reach the travel-drive owner; missions still decides restart eligibility.
  raceRestart: { key: 'F8', code: 'F8', label: 'F8' },
  // FB-085: photo mode is a sub-state of the pause screen, so the pause route owns P the same
  // way the UI router owns dock/localmap only where the verb lives. No flight verb claims P
  // (VERB_BINDINGS moved the deploy row to digits precisely because P is the pause key).
  photo: { key: 'p', code: 'KeyP', label: 'P' },
});

/**
 * The pad action names for the break roll, registered in GAMEPAD_DEFAULT_BINDINGS with no
 * default button (the shipped default is the double-flick gesture past 0.9, either side).
 * Both are rebindable in Settings → Controls → Gamepad; a button assigned there lands on the
 * same stepBreakRoll trigger through input.breakLeft/breakRight.
 */
export const BREAK_PAD_ACTION_NAMES = Object.freeze(['breakLeft', 'breakRight']);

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
  const binding = BINDINGS.voiceDismiss;
  if (!ev || !binding || binding.shift || binding.ctrl || binding.alt || binding.meta) return false;
  if (ev.repeat || ev.shiftKey || ev.ctrlKey || ev.altKey || ev.metaKey) return false;
  const target = ev.target;
  if (isTextEntryTarget(target)) return false;
  const key = ev.key != null ? String(ev.key) : '';
  const code = ev.code != null ? String(ev.code) : '';
  return key === binding.key || key.toLowerCase() === String(binding.key).toLowerCase() || code === binding.code;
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

// UI actions that a single pad button performs directly. Verbs with no pad route (drill, cargo,
// comms…) fall back to the keyboard label rather than print a pad lie.
const PAD_ACTION_FOR = Object.freeze({
  dock: 'dock',
  localmap: 'map',
  starmap: 'map',
  codex: 'codex',
  steeringView: 'steeringView',
  breakLeft: 'breakLeft',
  breakRight: 'breakRight',
});

// The touch overlay's own button captions for the UI actions it covers.
const TOUCH_LABEL_FOR = Object.freeze({
  commsSkip: 'Skip',
  commsReplay: 'Replay',
  dock: 'Dock',
  localmap: 'Map',
  starmap: 'Star',
  missionLog: 'Log',
  steeringView: 'View',
});

/** The compact flight card shows both toggle seats even before a pad is connected. */
export function steeringViewKeys(padMap) {
  return [BINDINGS.steeringView.label, ...gamepadButtonLabels('steeringView', padMap)].join(' / ');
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
export function setPromptDevice(device) {
  const next = device === 'gamepad' || device === 'touch' ? device : 'kbm';
  if (next === _promptDevice) return;
  _promptDevice = next;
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

// Render a bracketed prompt label, e.g. "[ E ] DOCK AT STATION" — or "[ A ]" on a gamepad.
export function promptLabel(action, device) {
  const dev = device || _promptDevice;
  const b = BINDINGS[action];
  if (dev === 'gamepad') {
    const padAction = PAD_ACTION_FOR[action];
    // Comms replay borrows the fixed Y/Triangle seat in a lull (comms.js pad handler owns
    // raw buttons[3] by design), so its glyph follows the player's face register, not a remap.
    const glyph = action === 'commsReplay'
      ? gamepadGlyphForName('alt', _padGlyphSet)
      : padAction === 'steeringView'
      ? gamepadButtonLabels(padAction, _padMap || GAMEPAD_DEFAULT_BINDINGS, { glyphSet: _padGlyphSet })[0] || ''
      : padAction ? gamepadGlyphForAction(padAction) : '';
    if (glyph) return `[ ${glyph} ]`;
  } else if (dev === 'touch') {
    const label = TOUCH_LABEL_FOR[action];
    if (label) return `[ ${label} ]`;
  }
  if (dev === 'kbm' && b?.code && /^Key[A-Z]$/.test(b.code) && !b.shift) return `[ ${formatBindingCode(b.code)} ]`;
  return b ? `[ ${b.label} ]` : '';
}
