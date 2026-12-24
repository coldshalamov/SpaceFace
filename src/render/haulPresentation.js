// What the page can tell about the pilot's haul. The simulation's own list never leaves it, so this reads
// the two things that do: a dead ship aboard has no collider of its own, and the Rope names what it holds.
import { isSwarmRun } from '../core/runState.js';
import { HAUL } from '../data/haul.js';
import { markPlowRim, PLOW_RIM_STRENGTH } from './forceLanguage/plowRim.js';

/** A ship that joins the haul lies level when it reaches its place there. */
export const SEAT_LEVEL_S = HAUL.seatEaseTicks / 60;

/**
 * Is this a dead ship in its place on a haul? Then that place is its whole pose, and nothing here may move it.
 * A mission's wreck that nothing can touch was never killed, and drifts on.
 */
export function wreckIsSeated(wreck) {
  return wreck.collides === false && wreckOfShip(wreck.data);
}

const wreckOfShip = data => !!data && data.parentType === 'ship' && Number.isFinite(data.killedAt);

/** Is this wreck riding the pilot's haul, or carrying it on the Rope? Then it is cargo, and shows no heat or lamps. */
export function wreckIsHauled(state, wreck) {
  if (!wreck) return false;
  const line = state.player && state.player.tether;
  const held = !!(line && line.active && line.targetId === wreck.id);
  if (isSwarmRun(state.run)) return wreck.collides === false || held;
  // Adventure has wrecks nothing can touch that belong to a mission, and their lamp warns of a reactor.
  return wreckIsSeated(wreck) || (held && wreckOfShip(wreck.data));
}

/**
 * What the pilot has gathered wears the same lit edge whichever tool holds it. A dead ship is dark and its lamps
 * are out, so without this a haul of four is a bare rock on an unlit floor. The ball itself wears it once a ship
 * is aboard. `worn` keeps what is marked between pictures; `thrownId` is a ball let go and not yet burst.
 */
export function wearHaulRims(state, wrecks, worn, thrownId = null) {
  const meshes = state.render?.meshes, line = state.player?.tether;
  const coreId = line?.active && line.targetId != null ? line.targetId : thrownId;
  const wear = id => {
    const root = meshes?.get(id);
    if (!root) return;
    const was = worn.get(id), hull = root.userData.hull ?? null, parts = root.children.length;
    if (was && was.root === root && was.hull === hull && was.parts === parts) { was.kept = true; return; }
    // A hull that arrived under a marked root has no mark of its own yet.
    if (was) markPlowRim(was.root, 0);
    markPlowRim(root, PLOW_RIM_STRENGTH);
    worn.set(id, { root, hull, parts, kept: true });
  };
  let aboard = 0;
  for (const wreck of wrecks || []) {
    if (!wreck || wreck.alive === false || wreck.id === coreId || !wreckIsSeated(wreck)) continue;
    aboard++;
    wear(wreck.id);
  }
  if (aboard && coreId != null) wear(coreId);
  for (const [id, mark] of worn) {
    if (!mark.kept || meshes?.get(id) !== mark.root) { markPlowRim(mark.root, 0); worn.delete(id); } else mark.kept = false;
  }
  return worn.size;
}
