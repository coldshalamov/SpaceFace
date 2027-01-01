import { hashUnit } from '../contracts.js';
import { AI_PHASE_TABLE, CombatDoctrineId } from '../../data/aiPhaseTable.js';
import { foundryBoxBlocks } from '../../data/foundryRooms.js';
import { INTERCEPTOR_SCISSORS_RECIPE, PINCER_SWEEP_RECIPE } from '../../data/squadChoreography.js';

// Re-use the authored row for both the pack motor and squad planner. An
// assigned pursuit can break a reform without steering back to an absent wing.
export function phaseGeometry(record, assignedTargetBreak) {
  const D = CombatDoctrineId;
  const id = record.doctrineId === D.INTERCEPTOR_FLYBY && record.flightProfile === D.BRAWLER_COMMIT
    ? D.BRAWLER_COMMIT : record.doctrineId;
  const moves = AI_PHASE_TABLE[id] || AI_PHASE_TABLE[D.RANGED_DISENGAGER];
  if (assignedTargetBreak && record.phase === 'reform' && moves.assignedReform) return moves.assignedReform;
  return moves[record.phase] || moves.fallback;
}

// The squad planner and the pack motor must agree on which wing was sent
// in. The same authored close-attack slots budget committed crossing lanes.
export function crossingRecipe(seed, squadKey, fast = true) {
  return hashUnit(seed, String(squadKey), 'squad_recipe') < (fast ? 0.5 : 0.35)
    ? INTERCEPTOR_SCISSORS_RECIPE : PINCER_SWEEP_RECIPE;
}

// Only the current shortlist can block this pass. A new hole takes effect on
// the next steering tick even if this pilot's broadphase slot is still ahead.
// Machines and walls have rectangular footprints and their own approach.
export function coverOnApproach(row, ex, ez, px, pz, radius, canPass = null) {
  const dx = px - ex, dz = pz - ez;
  const distance2 = dx * dx + dz * dz;
  if (distance2 < 1) return null;
  let nearest = 1;
  let cover = null;
  for (let i = 0; i < row.hzCount; ++i) {
    const b = row.hzBodies[i];
    if (!b || !b.pos || b.alive === false || b.collides === false || !(b.radius >= radius)
      || b.data?.foundryHallBox || b.data?.levelSolidBox) continue;
    const bx = b.pos.x - ex, bz = b.pos.z - ez;
    const t = (bx * dx + bz * dz) / distance2;
    if (t <= 0 || t >= nearest) continue;
    const mx = bx - dx * t, mz = bz - dz * t;
    if (mx * mx + mz * mz > b.radius * b.radius) continue;
    if (canPass && canPass(b)) continue;
    nearest = t;
    cover = b;
  }
  return cover;
}

// A pack can see the pilot through a slit it cannot fly through. Looking at
// just the nearest point on each face makes it change sides every few ticks.
// Look for a clear run around the first machine, using only the pilot's live
// shortlist. Inner walls and the gatehouse belong to the level router.
function machine(body) {
  return body?.alive !== false && body?.collides !== false && body?.data?.foundryHallPiece === 'obstacle'
    && !body.data.roomDynamic && body.data.foundryHallBox;
}

function blocks(body, box, ax, az, bx, bz, pad) {
  const x = ax - body.pos.x, z = az - body.pos.z;
  // A hull already at a face may leave or skim it.
  const margin = Math.min(pad, Math.max(0, Math.abs(x) - box.hx, Math.abs(z) - box.hz));
  return foundryBoxBlocks(x, z, bx - body.pos.x, bz - body.pos.z, box.hx + margin, box.hz + margin);
}

export function clearsMachine(body, x, z, dx, dz, target, pad) {
  const box = machine(body);
  return box && !blocks(body, box, x, z, target.x, target.z, pad)
    && !blocks(body, box, x, z, x + dx, z + dz, pad);
}

function clearLeg(row, x, z, tx, tz, pad) {
  for (let i = 0; i < row.hzCount; i++) {
    const body = row.hzBodies[i];
    const box = body?.alive !== false && body?.collides !== false && body?.data?.foundryHallBox;
    if (box && blocks(body, box, x, z, tx, tz, pad)) return false;
  }
  return true;
}

export function machineApproach(row, x, z, tx, tz, radius, out) {
  let nearest = Infinity, obstacle = null;
  for (let i = 0; i < row.hzCount; i++) {
    const body = row.hzBodies[i], box = machine(body);
    if (!box || !blocks(body, box, x, z, tx, tz, radius)) continue;
    const dx = body.pos.x - x, dz = body.pos.z - z;
    const d = dx * dx + dz * dz;
    if (d < nearest) { nearest = d; obstacle = body; }
  }
  if (!obstacle) return false;
  const { hx, hz } = obstacle.data.foundryHallBox;
  const cx = obstacle.pos.x, cz = obstacle.pos.z, turn = radius + 5;
  const acrossX = Math.abs(tx - cx) - hx >= Math.abs(tz - cz) - hz;
  const sx = Math.sign(tx - cx) || 1, sz = Math.sign(tz - cz) || 1;
  let best = Infinity;
  for (let side = -1; side <= 1; side += 2) {
    // Take the pilot-side corner as soon as the hull can reach it.
    const fx = cx + (acrossX ? sx : side) * (hx + turn);
    const fz = cz + (acrossX ? side : sz) * (hz + turn);
    if (!clearLeg(row, fx, fz, tx, tz, radius)) continue;
    let nx = fx, nz = fz;
    if (!clearLeg(row, x, z, fx, fz, radius)) {
      if (acrossX) nx = 2 * cx - fx;
      else nz = 2 * cz - fz;
      if (!clearLeg(row, x, z, nx, nz, radius) || !clearLeg(row, nx, nz, fx, fz, radius)) continue;
    }
    const cost = Math.hypot(nx - x, nz - z) + Math.abs(nx - fx) + Math.abs(nz - fz) + Math.hypot(tx - fx, tz - fz);
    if (cost < best) { best = cost; out.x = nx; out.z = nz; }
  }
  return best < Infinity;
}
