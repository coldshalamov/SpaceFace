// The same three controls on every launch. Settings owns the bindings.
import { MOVE_CARD_ACTIONS } from '../data/inputContexts.js';
import { formatBindingCode, resolveActionCodes, keyboardActionLabel } from '../data/inputBindingLabels.js';

/** `padGlyph` is set while a pad is in the hands: it names the button on an action. */
export function flightCardRows(state = { settings: {} }, padGlyph = null) {
  if (padGlyph) return [
    { verb: 'Fly', keys: 'Left stick' },
    { verb: 'Fire', keys: padGlyph('fire') || 'Unbound' },
    { verb: 'Rope', keys: padGlyph('tether') || 'Unbound' },
  ];
  const moves = MOVE_CARD_ACTIONS.map(action => {
    const codes = resolveActionCodes(state, action);
    const key = codes.find(code => !code.startsWith('Arrow')) || codes[0];
    return key && formatBindingCode(key);
  }).filter(Boolean);
  const fire = keyboardActionLabel(state, 'fire');
  return [
    { verb: 'Fly', keys: moves.join(' ') || 'Unbound' },
    { verb: 'Fire', keys: fire === 'LMB' ? 'Left mouse' : fire },
    { verb: 'Rope', keys: keyboardActionLabel(state, 'tether') || 'Unbound' },
  ];
}

export const CALM_SWITCH_LINE = 'Bright lights ahead. Settings has a calm switch.';

/** The calm-switch line shows only on a profile that has never launched a run. */
export function flightCardCalmLine(runsStarted) {
  return runsStarted === 0 ? CALM_SWITCH_LINE : null;
}

export function flightCardTouchRows() {
  return [
    { verb: 'Fly', keys: 'Left stick' },
    { verb: 'Fire', keys: 'Right side' },
    { verb: 'Rope', keys: 'Rope key' },
  ];
}
