// The same three controls on every launch. Settings owns the bindings.
import { NEW_GAME_STARTERS, resolveNewGameStarter } from '../data/newGameDefaults.js';
import { MOVE_CARD_ACTIONS } from '../data/inputContexts.js';
import { formatBindingCode, resolveActionCodes, resolveActionLabel } from '../data/inputBindingLabels.js';

export function releaseDocket(opts) {
  const ship = resolveNewGameStarter(opts) || NEW_GAME_STARTERS.find(s => s.shipId === opts?.shipId);
  return ship ? `${ship.name} · Ignition key issued` : '';
}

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
  const fire = resolveActionLabel(state, 'fire');
  return [
    { verb: 'Fly', keys: moves.join(' ') || 'Unbound' },
    { verb: 'Fire', keys: fire === 'LMB' ? 'Left mouse' : fire },
    { verb: 'Rope', keys: resolveActionLabel(state, 'tether') || 'Unbound' },
  ];
}

export function flightCardTouchRows() {
  return [
    { verb: 'Fly', keys: 'Left stick' },
    { verb: 'Fire', keys: 'Right side' },
    { verb: 'Rope', keys: 'Rope key' },
  ];
}
