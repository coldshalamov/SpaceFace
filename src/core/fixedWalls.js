// The room's fixed walls, and who says when one changed.
//
// A Foundry room has about 300 of them and they never move, so nobody should ask each step whether
// one did. A reader keeps its own ready answer and looks again only at the walls named here since it
// last read. Births and removals are already told by the 'stations' lane version.
//
// Whoever changes a wall says so, after the write:
//   survivalArena, foundryLevel      a wall leaves the room (alive = false before core sweeps it)
//   activityJournal                  every death told to the activity owner
//   sg02DynamicBodyOwner, physics    a struck panel's spring starts, comes to rest, or is restored,
//                                    and a new body is moved off a taken spot
//   physicsAuthority                 the native body failed or came back, or the body was rebuilt
//   impulseKernel                    a throw or blast claims the wall for whoever caused it
// New code that moves, turns, resizes or re-teams a wall calls markFixedWall(entity).
// SF_FIXED_VERIFY=1 also asks the slow way every step and stops on the first difference
// (test/fixed-walls.test.mjs).

const KEPT = 128; // marks kept by name; a reader further behind than this looks at every wall
const marks = new Array(KEPT).fill(null);
let count = 0;

/** This wall's facts were just written. Cheap and safe to call for anything; only stations are kept. */
export function markFixedWall(entity) {
  if (entity?.type === 'station') marks[count++ % KEPT] = entity;
}

export function fixedWallMarks() { return count; }

/** Visit what was marked since `since`. False when some of those names are gone: look at everything. */
export function visitFixedWallMarks(since, visit) {
  if (count - since > KEPT) return false;
  for (let i = since; i < count; i++) visit(marks[i % KEPT]);
  return true;
}

/** Steel of the room that stands still now. A sliding shutter or a panel still springing back is not. */
export function isWallAtRest(entity) {
  const d = entity.data, body = entity.physicsBody;
  if (entity.type !== 'station' || entity.alive === false || !d || d.roomSolidId == null || d.roomDynamic !== false
    || !(d.foundryHallBox || d.levelSolidBox) || !body || body.dynamic !== false) return false;
  return !body.anchorRecoil || body.anchorRecoil.settled !== false; // a fresh spring has not moved yet
}

export const FIXED_VERIFY = typeof process !== 'undefined' && process.env?.SF_FIXED_VERIFY === '1';
