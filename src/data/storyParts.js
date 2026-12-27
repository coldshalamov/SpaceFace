// The parts the story hands over. Each one gives the pilot's own hull a new move that builds on
// what that hull already does; none is a second copy of the kit it left the yard with.
// Rows for the hull in use are tried first, then `any`, in order: the first part this pilot does
// not hold and this hull can carry is the one handed over (ships.canIssuePart decides).
// `replaces` is the stock part it takes the mount from when there is no free one. A set with
// `fit` goes on the ship at the desk, so the next flight has the move.
import { SHIP_BY_ID } from './ships.js';

const row = (defId, line, replaces = null) => Object.freeze({ defId, line, replaces });

const SWING = 'Hook something heavy, then boost. It throws you round it.';
const THROW = 'It doesn\'t kill, it throws. Rocks do the killing.';
const BURN = 'Get close, wash them once and leave. They keep burning.';

export const STORY_PARTS = Object.freeze({
  // Kessler, when the 47-A sample is turned in: the first payment of the game.
  kessler: Object.freeze({
    id: 'kessler', giver: 'KESSLER', fit: true,
    // The grant older saves made at this beat. A save that holds it has been paid.
    legacyDefId: 'mod_mining_laser_s',
    byHull: Object.freeze({
      ship_kestrel: Object.freeze([row('mod_swing_drive_s', SWING, 'mod_drill_amp')]),
      ship_mule: Object.freeze([row('wpn_snarl_s', 'Web them together, then put your bow through the knot.', SHIP_BY_ID.get('ship_mule').stockGuns[0])]),
      ship_wasp: Object.freeze([row('wpn_concussion_cannon_s', 'Kick them spinning as you pass, then ram.', SHIP_BY_ID.get('ship_wasp').stockGuns[0])]),
    }),
    any: Object.freeze([
      row('mod_swing_drive_s', SWING), row('wpn_concussion_cannon_s', THROW), row('wpn_flamethrower_s', BURN),
    ]),
  }),
  // Rook, when the cinder board is cleared. The pilot chooses when to fit it.
  rook: Object.freeze({
    id: 'rook', giver: 'ROOK', fit: false,
    legacyDefId: 'wpn_pulse_laser_s',
    byHull: Object.freeze({
      ship_kestrel: Object.freeze([row('wpn_concussion_cannon_s', THROW)]),
      ship_mule: Object.freeze([row('wpn_glaive_s', 'It cuts going out and again coming home.')]),
      ship_wasp: Object.freeze([row('wpn_flamethrower_s', BURN)]),
    }),
    any: Object.freeze([row('wpn_concussion_cannon_s', THROW), row('wpn_flamethrower_s', BURN)]),
  }),
});

/** Every row this set could hand to a hull, best first. */
export function storyPartRows(set, shipId) {
  return set ? [...(set.byHull[shipId] || []), ...set.any] : [];
}
