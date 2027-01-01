// The stop in the Weighbridge, safe room 1 of the staged Foundry: the break after a round whose last stage names
// it (foundrySafeRoomAfter). survivalArena's level keeper ticks this, before the physics.
//
//   The freight door the pilot came in by lies smashed and cannot shut. The shutter on the Melt's side can: it
//   comes down behind him once he is in and no ship is in there with him, before he can fly through the room.
//   It goes up again after his cards, once he has settled for a rest and comes up to it fresh; parked right
//   beside it, thrust held at it does the same. It stays up for the rest of the stop. It goes up at once for a
//   train (raise), and whenever the run is anywhere but in this break, so it is never down round him while a
//   round is set up or fought: ships could not reach him, and would stay owed.
//   Leaving starts the next round, by either side. There is no clock. A pilot who is out again before his cards are
//   dealt gets them first, and the round starts when he has answered.

import { FOUNDRY_WALL_HALF_DEPTH, FOUNDRY_WEIGHBRIDGE_SHUTTER } from '../data/foundryHall.js';
import { FOUNDRY_SHUTTER_FALL_S } from '../data/foundryShutter.js';
import { FOUNDRY_SAFE_ROOMS, FOUNDRY_WALLS, foundryLevelOf, foundrySafeRoomAfter } from '../data/foundryStages.js';
import { swarmFloorOpen } from '../data/swarmFloor.js';

const ID = 'weighbridge';
const BOX = FOUNDRY_SAFE_ROOMS[ID];
const DOOR = FOUNDRY_WALLS.find((wall) => wall.id === 'west_freight');
/** The steel of the shutter, hall-local. */
const SHUTTER = Object.freeze({ x0: BOX.shutter - 2 * FOUNDRY_WALL_HALF_DEPTH, x1: BOX.shutter, z0: DOOR.z - DOOR.half, z1: DOOR.z + DOOR.half });
/** Clear of both doorways, so that a ship parked in one has not left yet. */
const LEFT_EAST = DOOR.x + FOUNDRY_WALL_HALF_DEPTH + 26;
const LEFT_WEST = SHUTTER.x0 - 12;
/** This close to the shutter, in line with it, he wants through. */
const ASKS_WU = 90;
/** It does not drop on a hull this near the steel. */
const STOP_WU = 40;
/** He has settled for a rest after his cards when this slow for this long. */
const REST_WU = 15;
const REST_S = 0.2;
/** Parked at the shutter, thrust held at it this long is asking through. */
const PUSH_S = 0.55;
const PUSH_THRUST = 0.5;
const CUE = 'sfx_dock_clunk';

const within = (box, x, z, pad) => x > box.x0 - pad && x < box.x1 + pad && z > box.z0 - pad && z < box.z1 + pad;

/** The pilot's stick pushes toward the shutter, in the world. */
function thrustWest(state, pilot) {
  const input = state.input;
  if (!input || input.brake) return false;
  const ix = Number(input.moveX) || 0;
  const iz = Number(input.moveZ) || 0;
  if (Math.hypot(ix, iz) < PUSH_THRUST) return false;
  const rot = Number(pilot.rot) || 0;
  return iz * Math.cos(rot) - ix * Math.sin(rot) < -PUSH_THRUST;
}

/** `room` is survivalArena, and `setShutter(down)` the keeper's. */
export function createFoundrySafeRoom(room, setShutter) {
  let down = false;      // down, and by this stop's doing
  let wayOut = false;    // it has gone up to let him out
  let left = false;
  let seatAt = null;     // when the falling leaves meet, for the sound
  let nearShutter = false;
  let rested = false;
  let restAt = null;
  let pushAt = null;
  let at = null;         // the hall's middle, for the row test below
  let rowInside = false;
  const middle = { x: 0, z: 0 };
  const reach = Math.hypot(BOX.x1 - BOX.x0, BOX.z1 - BOX.z0) / 2 + 20;
  const noteRow = (t, i) => { rowInside ||= within(BOX, t.x(i) - at.x, t.z(i) - at.z, 0); };

  function move(to) {
    if (down === to) return;
    down = to;
    setShutter(to);
    // It is solid at once and is heard as it goes up, but it lands when its leaves have fallen.
    seatAt = to ? room.state.simTime + FOUNDRY_SHUTTER_FALL_S : null;
    if (!to) clunk(0.9);
  }

  function clunk(rate) {
    const hall = room._hall?.hall;
    if (hall) room.bus?.emit?.('audio:cue', { id: CUE, position: { x: hall.at.x + BOX.shutter, z: hall.at.z + DOOR.z }, gain: 0.7, rate });
  }

  /** No ship is in the room with the pilot, and nothing solid lies across the doorway. */
  function empty(state, hall) {
    at = hall.at;
    for (const e of state.entityList) {
      if (e.alive === false || !e.pos || e.id === state.playerId || e.physicsBody?.dynamic === false) continue;
      const ship = e.type === 'ship' || e.type === 'drone';
      if (!ship && (!e.collides || e.type === 'pickup' || e.type === 'projectile')) continue;
      const x = e.pos.x - at.x, z = e.pos.z - at.z, r = e.radius || 0;
      if ((ship && within(BOX, x, z, r)) || within(SHUTTER, x, z, r + 4)) return false;
    }
    // The smallest ships are rows of the battle table, not entities.
    rowInside = false;
    middle.x = at.x + (BOX.x0 + BOX.x1) / 2;
    middle.z = at.z + (BOX.z0 + BOX.z1) / 2;
    room.ctx?.helpers?.pack?.visit?.(middle, reach, noteRow);
    return !rowInside;
  }

  return {
    /** A round is set up, or the run is another one. */
    reset() {
      move(false);
      wayOut = left = nearShutter = rested = false;
      restAt = pushAt = null;
    },

    /** The run is over. The hall stays as it is behind the last screen. */
    forget() {
      down = wayOut = left = nearShutter = rested = false;
      seatAt = restAt = pushAt = null;
    },

    /** The rail wants the doorway. It comes down again behind the train if he is still in there. */
    raise: () => move(false),

    /** Every tick with inner walls standing. */
    update(state, hall) {
      if (seatAt !== null && state.simTime >= seatAt) {
        seatAt = null;
        clunk(0.75);
      }
      const { run } = state;
      if ((run.phase !== 'cleanup' && run.phase !== 'draft') || foundrySafeRoomAfter(foundryLevelOf(run), run.wave) !== ID) return move(false);
      const pilot = state.entities.get(state.playerId);
      if (!pilot?.pos || pilot.alive === false) return;
      const x = pilot.pos.x - hall.at.x, z = pilot.pos.z - hall.at.z;
      const open = swarmFloorOpen(run);
      if (!(x > LEFT_WEST && x < LEFT_EAST && z > BOX.z0 && z < BOX.z1)) {
        nearShutter = false;
        pushAt = null;
        if (!open || left) return;
        left = true;
        move(false);
        room.bus?.emit?.('run:breathEndRequested', { wave: run.wave, runToken: run.retireToken });
        return;
      }
      const asking = x < BOX.shutter + ASKS_WU && z > SHUTTER.z0 - 20 && z < SHUTTER.z1 + 20;
      const fresh = asking && !nearShutter;
      nearShutter = asking;
      if (!open) {
        rested = false;
        restAt = pushAt = null;
      } else {
        if (!rested) {
          if (Math.hypot(pilot.vel?.x || 0, pilot.vel?.z || 0) <= REST_WU) {
            restAt ??= state.simTime;
            if (state.simTime - restAt >= REST_S) rested = true;
          } else restAt = null;
        }
        if (asking && thrustWest(state, pilot)) pushAt ??= state.simTime;
        else pushAt = null;
        if (asking && ((fresh && rested) || (pushAt !== null && state.simTime - pushAt >= PUSH_S))) {
          wayOut = true;
          return move(false);
        }
      }
      if (down || wayOut || !within(BOX, x, z, 0)) return;
      if (x - (pilot.radius || 0) - BOX.shutter < STOP_WU) return;
      if (room._freight?.railDue?.(SHUTTER.x0, SHUTTER.x1) || !empty(state, hall)) return;
      move(true);
    },
  };
}
