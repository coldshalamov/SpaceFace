// The Weighbridge's shutter and the dead enemy door in the same room, as numbers: foundrySafeRoom.js times the
// sound by them and foundryShutter.js (render) draws by them. Whether the shutter is solid is hall.walls' to say.
import { FOUNDRY_WEIGHBRIDGE_SHUTTER } from './foundryHall.js';
import { FOUNDRY_SAFE_ROOMS } from './foundryStages.js';

/** From the word until its two leaves meet. It never drops on a pilot nearer than half a second, so he sees it seat. */
export const FOUNDRY_SHUTTER_FALL_S = 0.3;
/** From the word until the doorway is clear. */
export const FOUNDRY_SHUTTER_LIFT_S = 0.18;

const BOX = FOUNDRY_SAFE_ROOMS.weighbridge;

/**
 * The enemy door that opens into the Weighbridge is dead while the level's walls stand. foundryDoorsFrom gives it back
 * to a pilot no other door leads to, which is one shut in there from both sides. Hall-local.
 */
export function foundryDeadDoorBack(walls, x, z) {
  return !!walls && (walls.west_freight ?? 'open') !== 'open' && (walls[FOUNDRY_WEIGHBRIDGE_SHUTTER] ?? 'open') !== 'open'
    && x > BOX.x0 && x < BOX.x1 && z > BOX.z0 && z < BOX.z1;
}
