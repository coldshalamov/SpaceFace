// Void-Reach's recovery strip runs beside the inverted hull, on its
// north face. A launch goes east (-X), clear of the Bazaar itself.
import { sectorLocalToGlobalForSector } from './sectorCoordinates.js';
import { KEPLER_SURPLUS_MOVE } from './landmarkMissions.js';

const { sectorId, poiId, targetLocalPos } = KEPLER_SURPLUS_MOVE;
export const KEPLER_DECK = Object.freeze({
  sectorId, poiId,
  start: Object.freeze(sectorLocalToGlobalForSector(targetLocalPos, sectorId)),
  offset: 168, wires: Object.freeze([138, 0, -138]),
  reach: 36, halfWidth: 41, low: -28, end: -318,
});

// Winches pay out on opposite sides in succession. The actual catch band
// and the light at each end of its cable use the same world-space motion.
export function keplerWireZ(i, time) {
  return KEPLER_DECK.offset + 20 * Math.sin(.6 * time + i * Math.PI * 2 / 3);
}

export function keplerWireAt(x, z, time) {
  const d = KEPLER_DECK;
  for (let i = 0; i < d.wires.length; i++) {
    if (Math.abs(x - d.wires[i]) <= d.reach && Math.abs(z - keplerWireZ(i, time)) <= d.halfWidth) return i;
  }
  return -1;
}

// The race manager may displace a POI. Never activate a separate floating
// strip in the original coordinates or infer one from an old chart entry.
export function keplerDeckPresent(bag) {
  const d = KEPLER_DECK;
  if (!bag || (bag.id != null && bag.id !== d.sectorId)) return false;
  const row = bag.pois?.find(p => p.poiId === d.poiId);
  return row?.id != null && row.pos?.x === d.start.x && row.pos.z === d.start.z;
}
