// Round nine's Tether Raider against the Foundry's fixed machines. Its rope reaches through steel,
// so one that only closes the distance winds up behind a press the pilot cannot shoot past. This
// finds the corner to fly to. It steers only: nothing here moves a ship or reads a contact list.
import { CombatDoctrineId } from '../data/aiPhaseTable.js';
import { foundryBoxApproach, foundryBoxBlocks, foundryHallRoute } from '../data/foundryHall.js';

const RAIDER_ROUND = 9;
/** Same look as the pack motor's own hazard query, and a little further once it is on its way round. */
const REACH_WU = 420;
const KEEP_REACH_WU = 520;
/** A chosen corner stands this long at most, so a pilot who weaves cannot turn the ship back and forth. */
const KEEP_TICKS = 180;
/** This near the corner it may pick the next one. Wide enough that a fast hull never turns back for it. */
const CORNER_WU = 40;

const corners = new WeakMap();
const near = [];

/** The Raider on its own doctrine, or as one of the last ships pressing in. A last-stand charge keeps its lane. */
export function raiderRoundsSteel(state, self) {
  if (state.run?.wave !== RAIDER_ROUND) return null;
  const hull = state.entities.get(self.id);
  if (hull?.data?.lootTableId !== 'tether_control_raider') return null;
  const doctrine = self.combatDoctrineId;
  return doctrine === CombatDoctrineId.TETHER_CONTROL_RAIDER || doctrine === CombatDoctrineId.PACK_PURSUIT ? hull : null;
}

/** How far along the segment it enters this piece (0 to 1), for a piece known to block it. */
function entryOf(piece, x, z, dx, dz) {
  let enter = 0;
  if (dx) enter = Math.max(enter, (piece.pos.x - Math.sign(dx) * piece.halfX - x) / dx);
  if (dz) enter = Math.max(enter, (piece.pos.z - Math.sign(dz) * piece.halfZ - z) / dz);
  return enter;
}

// The hull must fit, but one already closer to a face may still skim it or leave it.
function legClear(x, z, tx, tz, pad) {
  for (const piece of near) {
    const dx = x - piece.pos.x, dz = z - piece.pos.z;
    const gap = Math.max(Math.abs(dx) - piece.halfX, Math.abs(dz) - piece.halfZ) - 1e-6;
    const margin = Math.max(0, Math.min(pad, gap));
    if (foundryBoxBlocks(dx, dz, tx - piece.pos.x, tz - piece.pos.z, piece.halfX + margin, piece.halfZ + margin)) return false;
  }
  return true;
}

/**
 * Writes the corner to fly to and returns true while a fixed machine stands between the two. False on a
 * clear line, across a partition (the level's own route leads there) and when neighbours seal both ends.
 */
export function raiderSteelApproach(hall, hull, self, target, tick, out) {
  const { x, z } = self.pos;
  const tx = target.pos.x, tz = target.pos.z;
  const dx = tx - x, dz = tz - z;
  let held = corners.get(hull);
  if (held && (held.hall !== hall || tick < held.tick || tick - held.tick >= KEEP_TICKS)) held = null;
  const reach = held ? KEEP_REACH_WU : REACH_WU;
  corners.delete(hull);
  if (!hall || dx * dx + dz * dz > reach * reach) return false;

  // The hall's list is the collision layout: a broken stack or a moved wall is already out of it.
  near.length = 0;
  let first = null, nearest = Infinity;
  for (const piece of hall.solids) {
    const px = piece.pos.x, pz = piece.pos.z;
    if (Math.abs(px - x) - piece.halfX > reach || Math.abs(pz - z) - piece.halfZ > reach) continue;
    near.push(piece);
    if (piece.hallPiece !== 'obstacle'
      || !foundryBoxBlocks(x - px, z - pz, tx - px, tz - pz, piece.halfX, piece.halfZ)) continue;
    const entry = entryOf(piece, x, z, dx, dz);
    if (entry < nearest) { nearest = entry; first = piece; }
  }
  if (!first || foundryHallRoute(hall, x, z, tx, tz, out)) return false;

  const pad = Math.max(8, (self.radius || 10) + 3);
  if (held && Math.hypot(held.x - x, held.z - z) > CORNER_WU && legClear(x, z, held.x, held.z, pad)) {
    corners.set(hull, held);
    out.x = held.x;
    out.z = held.z;
    return true;
  }
  const { x: cx, z: cz } = first.pos;
  const hx = first.halfX, hz = first.halfZ;
  if (!foundryBoxApproach({ hx, hz }, cx, cz, x - cx, z - cz, tx - cx, tz - cz, out, pad, true)) return false;
  if (!legClear(x, z, out.x, out.z, pad)) {
    // A neighbour seals that corner. Try the other end of the same face.
    if (Math.abs(x - cx) - hx > Math.abs(z - cz) - hz) out.z = 2 * cz - out.z;
    else out.x = 2 * cx - out.x;
    if (!legClear(x, z, out.x, out.z, pad)) return false;
  }
  corners.set(hull, { hall, x: out.x, z: out.z, tick });
  return true;
}
