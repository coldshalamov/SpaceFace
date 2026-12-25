import { WANTED_THRESHOLD } from '../data/wantedThreshold.js';

export function isPlayerWanted(state) {
  const heat = state.player?.heat;
  return typeof heat === 'number' && heat >= WANTED_THRESHOLD;
}

// A late lawful patrol cannot reopen the settled lot. An accepted surrender
// with a cause covers the WANTED sheet alone, never dispatch or faction aggro.
export function wantedForEnforcement(state) {
  if (!isPlayerWanted(state)) return false;
  const hold = state.lawSecurity?.playerSurrender;
  return !(hold?.phase === 'accepted' && typeof hold.causeId === 'string' && hold.causeId.trim());
}
