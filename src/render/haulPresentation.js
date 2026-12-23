// What the page can tell about the pilot's haul. The simulation's own list never leaves it, so this reads
// the two things that do: a dead ship aboard has no collider of its own, and the Rope names what it holds.
import { isSwarmRun } from '../core/runState.js';

/** Is this wreck riding the pilot's haul, or carrying it on the Rope? Then it is cargo, and shows no heat or lamps. */
export function wreckIsHauled(state, wreck) {
  if (!wreck || !isSwarmRun(state.run)) return false;
  const line = state.player && state.player.tether;
  return wreck.collides === false || !!(line && line.active && line.targetId === wreck.id);
}
