// Where a ship of a staged Foundry round comes in, and the late ships of a door stage.
//
// Every ship still goes through materializeWaveBatch. This only says which of the hall's doors will do.

import { FOUNDRY_DOOR_NEAR_WU, foundryGatehouseBay, foundryHallJoined } from '../data/foundryHall.js';
import { foundryStageCastFor } from '../data/foundryStageCast.js';
import { foundryLevelOf, foundryStageAt } from '../data/foundryStages.js';
import { SWARM_MIN_ARRIVAL_WU } from '../data/swarmMode.js';

/** The gatehouse is worth using this far from the pilot. Its ships are lifted in behind a shut door. */
const GATEHOUSE_REACH_WU = 900;
/** A ship may stand this deep in the bay, and must still be a fair way off. */
const GATEHOUSE_DEEP_WU = 100;
/** Farther than this a named door would leave the pilot waiting. A doorway to be guarded is worth any distance. */
const DOOR_REACH_WU = 1200;

const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/**
 * Null for every round that is not staged. Otherwise:
 *   doorId  a hall door by name, or null
 *   gate    out of the gatehouse, because the pilot is where no other door is near and faces him
 *   file    seat them one behind the other
 *   joined  is this spot joined to the pilot with the walls as they stand?
 *   bay     is this spot, with this radius, inside the gatehouse?
 *   busy    does a ship of the round still stand in there?
 *   guard, late  marks for the ship itself
 * `req.foundryShip` gives the row of a late ship. A planned one is found by its package.
 */
export function foundryStageArrival(state, hall, pilot, req) {
  if (!hall?.walls || req.swarm !== true) return null;
  const stage = foundryStageAt(foundryLevelOf(state.run), req.wave);
  if (!stage) return null;
  const planned = foundryStageCastFor(stage.id)?.packages[req.packageIndex];
  const ship = req.foundryShip ?? (planned?.enemyId === req.enemyId ? planned : null);
  const at = pilot?.pos ?? hall.start;
  const joined = (seat) => foundryHallJoined(hall, seat.x, seat.z, at.x, at.z);
  const fair = (door, deep = 0) => distance(door.pos, at) > SWARM_MIN_ARRIVAL_WU + deep;
  const named = ship?.door && hall.doors.find((door) => door.id === ship.door);
  const doorId = named && (ship.guard || distance(named.pos, at) <= DOOR_REACH_WU) ? named.id : null;
  const nearDoor = () => hall.doors.some((door) => door !== hall.gateDoor && distance(door.pos, at) <= FOUNDRY_DOOR_NEAR_WU
    && (at.x - door.pos.x) * door.normal.x + (at.z - door.pos.z) * door.normal.z >= 0
    && fair(door, GATEHOUSE_DEEP_WU) && joined({ x: door.pos.x + door.normal.x * 40, z: door.pos.z + door.normal.z * 40 }));
  // Round 1 opens at the gatehouse by its own rule.
  const gate = stage.round > 1 && !doorId && !!hall.gateDoor && fair(hall.gateDoor)
    && distance(hall.gateDoor.pos, at) <= GATEHOUSE_REACH_WU && (ship?.file === true || !nearDoor());
  return {
    doorId,
    gate,
    file: gate && ship?.file === true,
    joined,
    bay: (seat, radius) => foundryGatehouseBay(hall, seat.x, seat.z, radius),
    busy: () => state.entityList.some((e) => e.type === 'ship' && e.alive !== false && e.data?.runCohort === 'survival'
      && foundryGatehouseBay(hall, e.pos.x, e.pos.z)),
    guard: ship?.guard ?? null,
    late: req.foundryShip != null,
  };
}
