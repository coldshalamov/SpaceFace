// The rock ladder: every stocked belt carries at least ROCK_LADDER_MIN_PER_TIER bodies on each size
// step. Scatter counts at the middle of its size range and authored boulders at their own radius;
// each short step is topped up with pinned rungs. No shared random draw is spent here.
import { asteroidColliderRadius } from '../data/asteroidColliders.js';
import { ROCK_LADDER_MIN_PER_TIER, ROCK_LADDER_RADII, rockTierForRadius } from '../data/rockSubstances.js';
import { hash32, mulberry32 } from '../core/rng.js';

/** The rungs a field still owes: [{ id, tier, k, radius, colliderRadius }]. */
export function rockLadderRungs(fdef, def, scatterCount) {
  const [szLo, szHi] = def.sizeRange || [6, 14];
  const counts = [0, 0, 0, 0, 0];
  counts[Math.min(4, rockTierForRadius((szLo + szHi) / 2))] += Math.max(0, scatterCount | 0);
  for (const b of fdef.boulders || []) {
    counts[Math.min(4, rockTierForRadius(Math.max(1, Number(b && b.radius) || szHi)))] += 1;
  }
  const rungs = [];
  for (let tier = 0; tier <= 4; tier++) {
    for (let k = counts[tier]; k < ROCK_LADDER_MIN_PER_TIER; k++) {
      rungs.push({ id: `ladder_${fdef.id}_${tier}_${k}`, tier, k, radius: ROCK_LADDER_RADII[tier],
        colliderRadius: asteroidColliderRadius(def.id, ROCK_LADDER_RADII[tier]) });
    }
  }
  return rungs;
}

/** Seats from the field's own composition, biggest first while there is still room for them. */
export function arrangeRockLadder(rungs, arrangement, seed, spawn) {
  const seats = new Map();
  for (const rung of [...rungs].sort((a, b) => b.radius - a.radius)) {
    const roll = mulberry32(hash32(seed, rung.id));
    seats.set(rung, arrangement.placeClear(roll(), roll(), rung.colliderRadius));
  }
  for (const rung of rungs) spawn(rung, seats.get(rung));
}

/**
 * The fixed-angle spokes of saves from before arrangement 2, and of the temporary race layouts,
 * whose corridor reseats what blocks the course. Frozen: moving one moves rocks in those saves.
 */
export function walkRockLadderSpokes(rungs, center, clusterR, blockers, spawn) {
  for (const rung of rungs) {
    const ang = rung.k * 2.399963 + rung.tier * 1.31;
    let cr = Math.max(60, clusterR * (0.55 + 0.09 * (rung.k % 3)));
    const ux = Math.cos(ang), uz = Math.sin(ang);
    const intervals = [];
    for (const blocker of blockers) {
      const dx = blocker.pos.x - center.x, dz = blocker.pos.z - center.z;
      const along = dx * ux + dz * uz, across = dx * uz - dz * ux;
      const reach = rung.colliderRadius + blocker.radius + 4;
      if (Math.abs(across) >= reach) continue;
      const half = Math.sqrt(Math.max(0, reach * reach - across * across));
      if (along + half >= cr) intervals.push([along - half, along + half]);
    }
    intervals.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    for (const [start, end] of intervals) if (cr >= start && cr <= end) cr = end + 1;
    const ent = spawn(rung, ux * cr, uz * cr);
    if (ent) blockers.push({ pos: ent.pos, radius: asteroidColliderRadius(ent.data?.typeId, ent.radius) });
  }
}
