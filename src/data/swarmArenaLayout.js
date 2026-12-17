/** Foundry (Helios) arena identity. */
export const FOUNDRY_ARENA_ID = 'helios_core';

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
