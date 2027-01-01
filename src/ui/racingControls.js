// Shared setting writer for settings-independent flight controls and the circuit board.
import { activeSteerLock, normalizeSteeringView, requestedSteeringView, resolveSteeringView } from '../systems/racingSteer.js';
export function setSteeringView(state, bus, value) {
  if (!state) return null;
  const next = normalizeSteeringView(value);
  if (!state.settings) state.settings = {};
  if (!state.settings.gameplay) state.settings.gameplay = {};
  state.settings.gameplay.steeringView = next;
  bus?.emit?.('settings:changed', { section: 'gameplay', key: 'steeringView', value: next });
  // From here on the view is the pilot's own choice, 'overhead' included (preferredSteeringView).
  if (state.settings.gameplay.steeringViewChosen !== true) {
    state.settings.gameplay.steeringViewChosen = true;
    bus?.emit?.('settings:changed', { section: 'gameplay', key: 'steeringViewChosen', value: true });
  }
  return next;
}
export function toggleSteeringView(state, bus) {
  if (!state || state.mode !== 'flight' || state.ui?.docked || state.render?.photoMode?.active) return false;
  const player = state.entities?.get?.(state.playerId);
  if (player?.alive === false) return false;
  if (activeSteerLock(state)) {
    bus?.emit?.('toast', { text: 'This mission section owns the chase view. Your preferred view returns afterward.', kind: 'warn', ttl: 3 });
    return false;
  }
  const next = requestedSteeringView(state) === 'racing' ? 'overhead' : 'racing';
  setSteeringView(state, bus, next);
  if (next === 'overhead' && resolveSteeringView(state) === 'racing') {
    bus?.emit?.('toast', { text: 'Fly clear to return overhead', kind: 'warn', ttl: 2 });
  }
  return true;
}

let result = null;
export function rememberRacingResult(payload) {
  if (!payload?.racingContractId || !Number.isFinite(payload.raceElapsedS)) return;
  result = { ...payload, raceLapTimesS: (payload.raceLapTimesS || []).slice(0,100) };
}
export function lastRacingResult() { return result; }
