// What the page can tell about the pilot's haul. The simulation's own list never leaves it, so this reads
// the two things that do: a dead ship aboard has no collider of its own, and the Rope names what it holds.
import { isSwarmRun } from '../core/runState.js';
import { HAUL } from '../data/haul.js';

/** A ship that joins the haul lies level when it reaches its place there. */
export const SEAT_LEVEL_S = HAUL.seatEaseTicks / 60;

/**
 * Is this a dead ship in its place on a haul? Then that place is its whole pose, and nothing here may move it.
 * A mission's wreck that nothing can touch was never killed, and drifts on.
 */
export function wreckIsSeated(wreck) {
  const { data } = wreck;
  return wreck.collides === false && !!data && data.parentType === 'ship' && Number.isFinite(data.killedAt);
}

/** Is this wreck riding the pilot's haul, or carrying it on the Rope? Then it is cargo, and shows no heat or lamps. */
export function wreckIsHauled(state, wreck) {
  if (!wreck || !isSwarmRun(state.run)) return false;
  const line = state.player && state.player.tether;
  return wreck.collides === false || !!(line && line.active && line.targetId === wreck.id);
}
