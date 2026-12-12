// Only an authoritative flight clock evaluates the crowd. Title, pause and
// diagnostics can read the current scale without running scanner logic.
import { createTimeEffects, samplePacingRamp, readTimeEffectScale } from './timeEffects.js';
import { isHostileToPlayer } from '../systems/scannerReadModel.js';

// The encounter, not machine speed, decides whether the world gets a slower beat.
// Stop at three: the clock only needs the threshold, and the index owns the hull roster.
function crowdPaceAssist(state) {
  const player = state?.entities?.get(state.playerId);
  if (!player?.alive || !player.pos) return 0;
  let count = 0;
  for (const hull of state.entityIndex?.shipLike || []) {
    if (!hull.alive || hull === player || !hull.pos) continue;
    const dx = hull.pos.x - player.pos.x;
    const dz = hull.pos.z - player.pos.z;
    if (dx * dx + dz * dz <= 900 * 900 && isHostileToPlayer(hull, player.team, state) && ++count >= 3) return 1;
  }
  return 0;
}

const PACE_ASSIST_SOURCE = 'runtime:pace-assist';
const PACE_ASSIST_EASE_MS = 500;

// Called by each authoritative clock host before it samples its shared target.
function updatePaceAssist(state) {
  const assist = crowdPaceAssist(state);
  state.paceAssist = assist;
  const effects = createTimeEffects(state);
  if (assist) {
    if (readTimeEffectScale(state, PACE_ASSIST_SOURCE) !== 0.88) {
      effects.set(PACE_ASSIST_SOURCE, { scale: 0.88, easeMs: PACE_ASSIST_EASE_MS, releaseEaseMs: PACE_ASSIST_EASE_MS });
    }
  } else if (readTimeEffectScale(state, PACE_ASSIST_SOURCE) !== 1) {
    effects.clear(PACE_ASSIST_SOURCE);
  }
  return effects;
}

export function pacingScaleForFrame(state, nowMs) {
  updatePaceAssist(state);
  return samplePacingRamp(state, nowMs);
}

export function effectiveFlightScale(state) {
  return updatePaceAssist(state).getEffectiveScale();
}
