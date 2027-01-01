// Earned Swarm bonuses activate on the kill. The Black Friday course can also place
// these same effects on its floor as optional merchandise.

export const SWARM_DROP_KIND = 'swarm_drop';

/** One automatic bonus for every 12 credited kills. */
export const SWARM_DROP_INTERVAL = 12;

/** TTL in seconds before an unclaimed drop despawns */
export const SWARM_DROP_TTL_S = 12;

/** Timed effects (seconds). */
export const SWARM_DROP_HEAVY_HANDS_S = 20;
export const SWARM_DROP_DEAD_WEIGHT_S = 20;
export const SWARM_DROP_DOUBLE_SCRAP_S = 30;
export const SWARM_DROP_LOOSE_CANNON_S = 60;
/** How long the Magnet's vacuum window stays open. */
export const SWARM_DROP_MAGNET_S = 5;
export const SWARM_MAGNET_KILL_MULT = 1.5;
/** Big Bang's Shove radius: the Pit floor reaches about this far from the middle. */
export const SWARM_DROP_ARENA_RADIUS = 1200;
/** Dead Weight: a heavy keeps this fraction of its max hull taken off per touch (spec: 60 %). */
export const SWARM_DROP_HEAVY_FRACTION = 0.6;
/** Loose Cannon turret: weapon it fires, seconds between shots, reach. */
export const SWARM_DROP_CANNON = Object.freeze({
  weaponId: 'wpn_autocannon_s', intervalS: 0.5, range: 450, damage: 8,
});
/** Earnings reasons Double Scrap doubles (run:awardRequested.reason). Refunds, sell-backs and pacts are not earnings. */
export const SWARM_DROP_EARNING_REASON = /^(chip_scooped|sweep:|brood$|style_stipend$|swarm:millOre$|swarm:haul$)/;

/**
 * Kill bonuses show name + effect on a two-line receipt. Floor pickups use the quip.
 * Equal weights (1.0), with free_forge at 1/4 weight (0.25).
 */
export const SWARM_DROP_DEFS = Object.freeze([
  Object.freeze({
    id: 'full_rack',
    name: 'Full Rack',
    effect: 'Guns and powers ready',
    line: 'Reload, darling.',
    weight: 1.0,
    durationS: 0,
  }),
  Object.freeze({
    id: 'heavy_hands',
    name: 'Heavy Hands',
    effect: '2× gun knockback for 20s',
    line: 'Oh, now you\'ve done it.',
    weight: 1.0,
    durationS: SWARM_DROP_HEAVY_HANDS_S,
  }),
  Object.freeze({
    id: 'dead_weight',
    name: 'Dead Weight',
    effect: 'Throws kill for 20s. Heavies lose 60%',
    line: 'Throw something. Anything.',
    weight: 1.0,
    durationS: SWARM_DROP_DEAD_WEIGHT_S,
  }),
  Object.freeze({
    id: 'magnet',
    name: 'Magnet',
    effect: 'Pull loot, +50% kill Scrap for 5s',
    line: 'Tidy.',
    weight: 1.0,
    durationS: SWARM_DROP_MAGNET_S,
  }),
  Object.freeze({
    id: 'big_bang',
    name: 'Big Bang',
    effect: 'Room-wide Shove from your ship',
    line: 'Everybody out.',
    weight: 1.0,
    durationS: 0,
  }),
  Object.freeze({
    id: 'double_scrap',
    name: 'Double Scrap',
    effect: 'Earn 2× Scrap for 30s',
    line: 'The sponsors are generous.',
    weight: 1.0,
    durationS: SWARM_DROP_DOUBLE_SCRAP_S,
  }),
  Object.freeze({
    id: 'loose_cannon',
    name: 'Loose Cannon',
    effect: 'Rope the auto-turret. Lasts 60s',
    line: 'It\'s not house-trained.',
    weight: 1.0,
    durationS: SWARM_DROP_LOOSE_CANNON_S,
  }),
  Object.freeze({
    id: 'free_forge',
    name: 'Free Forge',
    effect: 'Next job on the house',
    line: 'On the house. Once.',
    weight: 0.25,
    durationS: 0,
  }),
]);

export const SWARM_DROP_BY_ID = new Map(SWARM_DROP_DEFS.map((d) => [d.id, d]));

export const SWARM_DROP_TOTAL_WEIGHT = SWARM_DROP_DEFS.reduce((sum, d) => sum + d.weight, 0);

/**
 * Pick a drop deterministically using rng (equal weights, free_forge at 1/4 weight).
 * Pure.
 */
export function selectSwarmDrop(rng) {
  const roll = (typeof rng === 'function' ? rng() : 0.5) * SWARM_DROP_TOTAL_WEIGHT;
  let acc = 0;
  for (const def of SWARM_DROP_DEFS) {
    acc += def.weight;
    if (roll < acc) return def;
  }
  return SWARM_DROP_DEFS[0];
}
