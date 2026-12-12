import { hashUnit } from '../contracts.js';
import { INTERCEPTOR_SCISSORS_RECIPE, PINCER_SWEEP_RECIPE } from '../../data/squadChoreography.js';

// The squad planner and the pack motor must agree on which wing was sent
// in. The same authored close-attack slots budget committed crossing lanes.
export function crossingRecipe(seed, squadKey, fast = true) {
  return hashUnit(seed, String(squadKey), 'squad_recipe') < (fast ? 0.5 : 0.35)
    ? INTERCEPTOR_SCISSORS_RECIPE : PINCER_SWEEP_RECIPE;
}

// Only the current shortlist can block this pass. A new hole takes effect on
// the next steering tick even if this pilot's broadphase slot is still ahead.
// Foundry boxes are handled by the level's gap router.
export function coverOnApproach(row, ex, ez, px, pz, radius) {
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
    nearest = t;
    cover = b;
  }
  return cover;
}
