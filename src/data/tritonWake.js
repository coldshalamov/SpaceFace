import { sectorLocalToGlobalForSector } from './sectorCoordinates.js';

// The inner curl of the Wake Marker, outside both the debris scatter and
// the straight Veil–Lab approach. The outflow points toward the Lab.
export const TRITON_WAKE = Object.freeze({
  sectorId: 'sector_triton_wake', poiId: 'poi_triton_beacon',
  start: Object.freeze(sectorLocalToGlobalForSector({ x: -1660, z: -1090 }, 'sector_triton_wake')),
  length: 1170, bend: 166, width: 94, cut: 960, deep: -42,
});

export function wakeZ(x) {
  const t = Math.min(1, Math.max(0, (x - TRITON_WAKE.start.x) / TRITON_WAKE.length));
  return TRITON_WAKE.start.z - TRITON_WAKE.bend * Math.sin(Math.PI * t) ** 2;
}

export function wakeSlope(x) {
  const f = Math.PI / TRITON_WAKE.length;
  return -TRITON_WAKE.bend * f * Math.sin(2 * f * (x - TRITON_WAKE.start.x));
}

// The outgoing shoulder widens where the rider and the leading foil
// diverge. A loose throw needs both sides of the trough.
export function wakeWidth(x) {
  return TRITON_WAKE.width + 84 * Math.min(1, Math.max(0, (x - TRITON_WAKE.start.x - 600) / 290));
}
