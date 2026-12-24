// Where Adventure keeps the thing that becomes your cursor: a coil humming in the break of a dead
// corvette, off the road between the opening seat and the first tow. Read by systems/pointerBond.js.
import { sectorLocalToGlobalForSector } from './sectorCoordinates.js';

const SECTOR = 'sector_helios_prime';
const CENTER = sectorLocalToGlobalForSector({ x: 2250, z: -250 }, SECTOR);
// The hull lies across the way in, so the break is open to a pilot coming from the station.
const LIE = 1.88;
const along = (d) => Object.freeze({ x: CENTER.x + Math.cos(LIE) * d, z: CENTER.z + Math.sin(LIE) * d });

export const POINTER_FIND = Object.freeze({
  sectorId: SECTOR,
  center: Object.freeze(CENTER),
  materializeRadius: 780,
  hull: Object.freeze([
    Object.freeze({ id: 'pointer_find_bow', placeId: 'place_aftermath_wreck_corvette_forward', name: 'Dead corvette', radius: 45, rot: LIE, pos: along(68) }),
    Object.freeze({ id: 'pointer_find_stern', placeId: 'place_aftermath_wreck_corvette_engine', name: 'Dead corvette', radius: 37, rot: LIE + 0.2, pos: along(-62) }),
  ]),
  coil: Object.freeze({ name: 'Humming coil', radius: 9, mass: 70, file: 'hazard-totems/arc-coil.glb' }),
  // Roped and dragged this far from the break, it cracks. Knocked out first, it still takes half that on the Rope.
  pullOut: 34,
});
