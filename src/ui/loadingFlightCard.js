// The one controls card the web loading screen teaches with (WEB-FIRST-RUN-1).
//
// The words are fixed player copy; the keys are read from the live binding map, exactly the way
// Help reads them, so a rebound key is never taught as a phantom. A stranger sees this card while
// the cold boot or a launch is still loading — never after the first flight frame.
import { TARGET_KEY_HOSTILE, TARGET_KEY_OBJECT } from './targetKeys.js';
import { telekinesisOwned } from '../data/telekinesis.js';
import { activePilotRecord } from '../data/pilotTree.js';
import { MOVE_CARD_ACTIONS } from '../data/inputContexts.js';
import { activeScheme, formatBindingCode, resolveActionCodes, resolveActionLabel } from '../data/inputBindingLabels.js';

export const FLIGHT_CARD_TITLE = 'Flight controls';
export const FLIGHT_CARD_FOOTER = 'Best with mouse and keyboard, full screen.';
// UI-VEIL-1: the Line is the game's verb, so it leads the card as one sentence in the display face.
export const FLIGHT_CARD_LINE_LEAD = 'rope it. Hold to reel, let go to throw.';

const POWER_ROWS = Object.freeze([
  Object.freeze({ action: 'pull', name: 'Pull' }),
  Object.freeze({ action: 'shove', name: 'Shove' }),
  Object.freeze({ action: 'pin', name: 'Pin' }),
  Object.freeze({ action: 'bomb', name: 'Bomb' }),
  Object.freeze({ action: 'rig', name: 'Plow' }),
]);

/** The Line's live key (F by default). Right mouse is telekinesis now, never the Line. */
function lineKeys(state) {
  // Right mouse is never part of the Line's label; strip a legacy `RMB / ` prefix so the card is
  // right whichever label table it reads.
  return (resolveActionLabel(state, 'tether', { sep: ' or ' }) || '').replace(/^RMB\s*\/\s*/, '') || 'F';
}

/** Telekinesis lives on right mouse; the binding table may name it, otherwise the fixed seat. */
function telekinesisKeys(state) {
  const live = resolveActionLabel(state, 'telekinesis', { sep: ' or ' });
  return !live || live === 'RMB' ? 'Right mouse' : live;
}

/**
 * Whether this card teaches Telekinesis. The boot state carries an inactive Adventure envelope
 * (createRunState), so "no run set" means no live phase: the card still teaches the verb there.
 * Every other state teaches it only where it is owned: Swarm always, Adventure after the Powers node.
 */
function teachesTelekinesis(state, scene) {
  if (telekinesisOwned(state)) return true;
  // An Adventure launch (or restore) looks like a cold boot in state, but the verb is locked there.
  if (scene === 'adventure' || scene === 'restore') return false;
  const run = state?.run;
  const runLive = !!run && typeof run.phase === 'string' && run.phase !== 'inactive';
  return !runLive && !activePilotRecord(state);
}

function powerKeys(state) {
  const parts = [];
  for (const row of POWER_ROWS) {
    const key = resolveActionLabel(state, row.action);
    parts.push(key ? `${key} ${row.name}` : row.name);
  }
  return parts.join(' · ');
}

/** In the default helm scheme the mouse steers the nose and the turn keys (arrows) also turn it, while
 *  A/D strafe. The note names the live yawLeft/yawRight keys so a rebind is followed; with no key on
 *  either action there is nothing to teach and the note is dropped. */
function turnNote(state) {
  const left = resolveActionCodes(state, 'yawLeft');
  const right = resolveActionCodes(state, 'yawRight');
  if (!left.length || !right.length) return undefined;
  return `${formatBindingCode(left[0])} ${formatBindingCode(right[0])} turn`;
}

/** Rows in the order a first minute needs them: `verb` is the action, `keys` the live binding(s).
 *  The first row is the Line (`lead`): it reads as one sentence, `<keys>: rope something...`. */
export function flightCardRows(input, { scene } = {}) {
  // The presenter can paint before any state exists; a bare card still reads its live defaults.
  const state = input || { settings: {} };
  // One key per direction: the primary seat, not every arrow alias. The card teaches the letter
  // cluster a stranger's hands already know; Help still lists the arrows beside it.
  const moves = MOVE_CARD_ACTIONS
    .map((action) => {
      // Fly = letters only; an arrow seat (helm-assist turns on the arrows) lives in "Steer and aim".
      const codes = resolveActionCodes(state, action).filter((c) => !/^Arrow/.test(String(c)));
      return codes.length ? formatBindingCode(codes[0]) : '';
    })
    .filter(Boolean);
  const boostKey = resolveActionLabel(state, 'boost');
  return [
    { verb: 'The Rope', keys: lineKeys(state), note: FLIGHT_CARD_LINE_LEAD, lead: true },
    { verb: 'Fly', keys: moves.length ? moves.join(' ') : 'W A S D' },
    // Owner 12-11: the default Pilot scheme flies on the keyboard (A/D turn) and the mouse only aims;
    // only a Helm Assist pick steers the nose with the mouse.
    activeScheme(state) === 'helm-assist'
      ? { verb: 'Steer and aim', keys: 'Mouse', note: turnNote(state) }
      : { verb: 'Aim', keys: 'Mouse' },
    { verb: 'Fire', keys: 'Left mouse' },
    { verb: 'Target', keys: TARGET_KEY_HOSTILE, note: `target the next enemy (your guns lead it) · ${TARGET_KEY_OBJECT}: target an object` },
    // Taught on a cold boot (no live run, no pilot record yet) and wherever it is owned: Swarm
    // always, Adventure after the Powers node.
    ...(teachesTelekinesis(state, scene) ? [{ verb: 'Telekinesis', keys: telekinesisKeys(state), note: 'time almost stops, RIGHT-drag a box over what you want to throw, LEFT-drag the arrow, let go' }] : []),
    { verb: 'Powers', keys: powerKeys(state) },
    ...(boostKey ? [{ verb: 'Boost', keys: boostKey }] : []),
    { verb: 'Pause', keys: 'Esc' },
  ];
}

export const FLIGHT_CARD_TOUCH_TITLE = 'Touch controls';
export const FLIGHT_CARD_TOUCH_FOOTER = 'Pause is the corner key.';

/** The phone's version of the card: the thumbs, not the keys. Fixed words (touch has no rebinding). */
export function flightCardTouchRows() {
  return [
    { verb: 'The Rope', keys: 'Rope key', note: FLIGHT_CARD_LINE_LEAD, lead: true },
    { verb: 'Fly', keys: 'Left stick' },
    { verb: 'Fire', keys: 'Right side of the screen' },
    { verb: 'Target', keys: 'Tap a body', note: 'your guns lead it' },
    { verb: 'Boost', keys: 'Boost key' },
  ];
}

/** One row's complete player-visible text, in the card's `action — key` shape. */
export function flightCardRowText(row) {
  if (row.lead) return `${row.keys}: ${row.note}`;
  const keys = row.note ? `${row.keys} · ${row.note}` : row.keys;
  return `${row.verb} — ${keys}`;
}
