// A ship that gives up a fight is still flown. It used to be marked passive, which took it out of the
// helmsman's roster, and it drifted off on whatever push it had left. This is the one order both
// quitters use: the crew that loses its nerve (pirateDisengage) and the one the station's guns turn
// away (lawSecurity).
import { ActivityKind, RulesOfEngagement, normalizeActivity } from './doctrine.js';

// Far past EGRESS.distanceWu, so a runner is still running when the egress bound retires it.
export const RUN_OUT_WU = 6000;

/** The point a ship leaving along `away` (a unit vector) steers for. */
export function runOutPoint(entity, away) {
  return {
    x: (Number(entity.pos?.x) || 0) + away.x * RUN_OUT_WU,
    z: (Number(entity.pos?.z) || 0) + away.z * RUN_OUT_WU,
  };
}

/**
 * A crew that yields or is paid off has settled. What it did before no longer makes it fair game
 * (isFairGame), and a verdict from before the deal stops counting once shots already in the air have
 * landed (readPlayerFirstHitTruth).
 */
export function settleFight(ai, now) {
  delete ai.foughtPilot;
  ai.yieldedAt = Number(now) || 0;
}

/** Send `entity` off along `away` (a unit vector) with its guns cold and a pilot at the helm. */
export function orderRun(entity, state, away, { kind = ActivityKind.FLEE, reason, leashRadius }) {
  const data = entity.data || (entity.data = {});
  const ai = data.ai || (data.ai = {});
  ai.passive = true;
  ai.allowPassiveManeuver = true;
  ai.pirateDisengaged = true;
  ai.forcePlayerTarget = false;
  ai.huntPlayer = false;
  ai.roe = RulesOfEngagement.HOLD_FIRE;
  // With no enemy in its senses a retreat flies to this point, so it must be where the ship is going.
  ai.activity = normalizeActivity({
    kind,
    reason,
    anchor: runOutPoint(entity, away),
    leashRadius,
    startedTick: state.tick | 0,
    targetId: null,
  });
  const intent = data.intent || (data.intent = {});
  intent.fire = false;
  intent.fireGroup = null;
  intent.moveX = away.x;
  intent.moveZ = away.z;
  return ai;
}
