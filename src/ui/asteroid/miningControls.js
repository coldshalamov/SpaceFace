// What every control in the mine is called and which key it sits on.
//
// Driving uses the pilot's own flight keys, so any letter can turn up as a direction. Movement
// wins it, then the survey key, and an action that loses its key takes the next free one. Help,
// the guide and the spoken lines all read these names, so what is printed is what works.
import { BINDINGS, getGamepadGlyphSet, getPromptDevice } from '../bindings.js';
import { gamepadGlyphForName } from '../../systems/gamepad.js';
import { formatBindingCode } from '../../data/inputBindingLabels.js';

export const DIRECTIONS = Object.freeze(['left', 'right', 'up', 'down']);

// Escape is always Back and Tab always turns the drawers, whatever the flight keys say.
const FIXED = new Set(['Escape', 'Tab']);
const ACTION_KEYS = Object.freeze({
  build: [BINDINGS.drill.code],
  charge: ['KeyR'],
  prev: ['KeyQ'],
  next: ['KeyE'],
  act: ['Enter', 'Space'],
  remove: ['KeyX', 'Delete'],
  zoom: ['KeyZ'],
  lens: ['KeyV'],
});
const SPARE_KEYS = Object.freeze(['KeyF', 'KeyG', 'KeyT', 'KeyY', 'KeyH', 'KeyJ', 'KeyK', 'KeyL',
  'KeyU', 'KeyI', 'KeyO', 'KeyP', 'KeyN', 'KeyM', 'Comma', 'Period', 'Slash', 'Semicolon', 'Quote',
  'BracketLeft', 'BracketRight', 'Minus', 'Equal', 'Backslash', 'Backquote']);

// Standard pad button names; miningPad.js reads the same table by index.
export const PAD_BUTTONS = Object.freeze({
  act: 'accept', back: 'cancel', charge: 'action', remove: 'action', build: 'alt',
  prev: 'l1', next: 'r1', zoom: 'r3', lens: 'l3', screen: 'view',
});
const TOUCH_WORDS = Object.freeze({
  survey: 'Survey', charge: 'Charge', prev: 'Payload', build: 'Build', act: 'Place',
  remove: 'Remove', zoom: 'Zoom', lens: 'Lens', back: 'Leave', screen: 'Log',
});
const ARROWS = Object.freeze({ left: '←', right: '→', up: '↑', down: '↓' });

/** `move` is resolveDrillControlMap's answer: the codes and labels for driving and survey. */
export function resolveMiningControls(move) {
  if (move?.actionFor) return move;
  const owner = new Map();
  const claim = (codes, action) => {
    const won = codes.filter((code) => code && !FIXED.has(code) && !owner.has(code));
    for (const code of won) owner.set(code, action);
    return won;
  };
  for (const direction of DIRECTIONS) claim(move?.[direction] || [], { name: 'move', arg: direction });
  const keys = { survey: claim(move?.scan || [], { name: 'survey' }) };
  for (const name of Object.keys(ACTION_KEYS)) keys[name] = claim(ACTION_KEYS[name], { name });
  for (const name of Object.keys(keys)) {
    if (keys[name].length || (name === 'survey' && !move?.scanDisplaced)) continue;
    keys[name] = claim([SPARE_KEYS.find((code) => !owner.has(code))], { name });
  }
  const digits = [];
  for (let i = 0; i < 9; i += 1) digits.push(claim([`Digit${i + 1}`], { name: 'pick', arg: i }).length > 0);

  function label(name, device = getPromptDevice()) {
    if (device === 'gamepad') {
      if (name === 'move') return 'D-pad';
      return gamepadGlyphForName(PAD_BUTTONS[name === 'survey' ? 'act' : name], getGamepadGlyphSet());
    }
    if (device === 'touch') return name === 'move' ? 'Arrows' : TOUCH_WORDS[name];
    if (name === 'move') return move?.movementLabel || 'UNBOUND';
    if (name === 'survey') return keys.survey.map((code) => formatBindingCode(code)).join(' / ') || 'UNBOUND';
    if (name === 'back') return formatBindingCode('Escape');
    if (name === 'screen') return formatBindingCode('Tab');
    return formatBindingCode(keys[name][0]);
  }
  return {
    /** The action this key performs, or null when the mine has no use for it. */
    actionFor: (code) => owner.get(code) || null,
    label,
    /** The one key that drives this way, for "Hold S to drive down". Null when none is bound. */
    directionLabel(direction, device = getPromptDevice()) {
      if (device !== 'kbm') return ARROWS[direction];
      const code = (move?.[direction] || []).find((key) => {
        const action = owner.get(key);
        return action?.name === 'move' && action.arg === direction;
      });
      return code ? formatBindingCode(code, { arrows: 'word' }) : null;
    },
    /** The number printed on a palette key. Blank when that number is a driving key. */
    pickLabel: (index) => (digits[index] ? String(index + 1) : ''),
    /** How to place and how to stop, appended to the guide's building steps. */
    buildHint(device = getPromptDevice()) {
      if (device === 'touch') return 'Tap a cell to place. Drive returns to driving.';
      const place = label('act', device);
      return `${device === 'gamepad' ? place : `Click or ${place}`} places. ${label('build', device)} returns to driving.`;
    },
  };
}
