/** Foundry (Helios) arena identity. */
export const FOUNDRY_ARENA_ID = 'helios_core';
/** Top of the factory floor (world y). Ships hover on the play plane at y = 0. */
export const FOUNDRY_FLOOR_TOP_Y = -24;

// Persisted body names. Wave zero belongs to the permanent architecture, while
// the same furniture in two successive rounds has distinct physics occupants.
export function roomSolidId(wave, toyId) {
  return `survival-room-w${wave}-${toyId}`;
}

/**
 * A ceiling on the field AROUND THE FIGHT, so a long run drifting across the sector can never
 * accumulate a rock garden.
 *
 * It counts in-fight rocks only. Ones the fight has left behind are already released and on a
 * twenty-second clock, so counting them here would starve the new field of exactly the rocks it is
 * being built to replace. The live total can therefore sit briefly above this during a drift, and
 * that is bounded by the release clock rather than by luck.
 */
export const SWARM_DEBRIS_MAX = 20;

/** The far edge of the band the rocks are laid in (swarmArena.js owns the layout). */
export const SWARM_DEBRIS_OUTER = 340;

/**
 * The radius the FIELD IS COUNTED IN, which is deliberately much tighter than the radius rocks are
 * kept in.
 *
 * These used to be the same number, and a live walk found the consequence: by wave five the fight
 * had drifted and there were eleven monoliths within 500 units instead of fourteen — the missing
 * ones were sitting 600-900 away, still "kept", still counted, and completely useless. Counting in
 * the band the fight actually happens in means the field stays dense where the player is, while
 * the wider keep radius stops rocks being churned every time they fall a little behind.
 */
export const SWARM_DEBRIS_FIGHT_RADIUS = SWARM_DEBRIS_OUTER + 60;

/** Released bodies inside this radius of the pilot (the normal camera's view plus a margin) wait. */
export const SWARM_VIEW_KEEP_RADIUS = 760;

// Eight distinct bearings, 45 degrees apart, for the eight gate ids in survivalWaves.js.
// Bearings are player-relative at dispatch time: the arena follows the player, so a plan
// reproduces the same fight from the same seed without pinning world coordinates.
const R2 = Math.SQRT1_2;
export const GATE_BEARINGS = Object.freeze({
  front: Object.freeze({ x: 0, z: -1 }),
  ne: Object.freeze({ x: R2, z: -R2 }),
  diagonal_b: Object.freeze({ x: 1, z: 0 }),
  se: Object.freeze({ x: R2, z: R2 }),
  rear: Object.freeze({ x: 0, z: 1 }),
  sw: Object.freeze({ x: -R2, z: R2 }),
  diagonal_a: Object.freeze({ x: -1, z: 0 }),
  nw: Object.freeze({ x: -R2, z: -R2 }),
});

const GATE_FALLBACK = GATE_BEARINGS.front;
/** Unit bearing for a gate id, falling back to `front` for an unknown id. */
export function gateBearing(gateGroup) {
  return Object.hasOwn(GATE_BEARINGS, gateGroup) ? GATE_BEARINGS[gateGroup] : GATE_FALLBACK;
}
