// The staged Foundry level's keeper: which inner walls are sleeping, live and open in the run being played.
//
// survivalArena owns it, as `foundryLevel`, and lends it the hall's bodies. The stage table
// (src/data/foundryStages.js) says how each stage starts. hall.walls remembers what has been opened since, and
// an open wall stays open for the rest of the run. In a run without the level nothing here does anything.
//
// Every change is told once, for the pictures, the sound and whoever sends the train:
//   foundry:wall { wallId, from, to, how, pos, half, bodyId, speed, mass, dirX, dirZ, byPilot, wave, t }
// `from` and `to` are 'sleeping', 'live' or 'open'. `how` is 'stage' when the stage did it, and otherwise what
// the caller of openWall gave. The hit's own fields are null and 0 when nothing hit the wall.

import { FOUNDRY_WEIGHBRIDGE_SHUTTER, setFoundryHallWalls } from '../data/foundryHall.js';
import { FOUNDRY_SAFE_ROOMS, FOUNDRY_WALLS, foundryLevelOf, foundryStageAt, foundryWallStates } from '../data/foundryStages.js';
import { activeFoundryHall } from './foundryHallRuntime.js';

const DOOR = FOUNDRY_WALLS.find((wall) => wall.id === 'west_freight');
const PLACES = new Map([...FOUNDRY_WALLS,
  { id: FOUNDRY_WEIGHBRIDGE_SHUTTER, x: FOUNDRY_SAFE_ROOMS.weighbridge.shutter, z: DOOR.z, half: DOOR.half }].map((wall) => [wall.id, wall]));

export function createFoundryLevel(room) {
  let stage = null;

  const hallNow = () => activeFoundryHall(room.state);

  /**
   * Bring the hall's bodies into line with its pieces. The physics looks at its fixed bodies again only when
   * their version changes, and a dead body leaves the version alone until the end of the tick: without this a
   * wall taken away before the step would still stop everything in that step.
   */
  function moveBodies(hall, { added, removed }) {
    const record = room._hall;
    if (!record || record.hall !== hall || !(added.length || removed.length)) return;
    for (const { id } of removed) {
      const body = record.solids.get(id);
      record.solids.delete(id);
      if (!body) continue;
      if (room._roomSolids.get(id) === body) room._roomSolids.delete(id);
      record.patches.delete(body.id);
      record.hits.delete(body);
      record.ids.splice(record.ids.indexOf(body.id), 1);
      body.alive = false;
    }
    room._standSolids(record, added);
    room._adoptSolids(record);
    const index = room.state.entityIndex;
    if (index && Number.isFinite(index.physicsStaticVersion)) index.physicsStaticVersion++;
  }

  function setWalls(hall, states, how, hit = {}) {
    const before = hall.walls;
    moveBodies(hall, setFoundryHallWalls(hall, states));
    if (!before) return;
    for (const [id, from] of Object.entries(before)) {
      const to = hall.walls ? hall.walls[id] : 'open';
      if (from === to) continue;
      const wall = PLACES.get(id);
      room._emit('foundry:wall', {
        wallId: id, from, to, how, pos: { x: hall.at.x + wall.x, z: hall.at.z + wall.z }, half: wall.half,
        bodyId: hit.bodyId ?? null, speed: hit.speed ?? 0, mass: hit.mass ?? 0, dirX: hit.dirX ?? 0, dirZ: hit.dirZ ?? 0,
        byPilot: hit.byPilot === true, wave: room.state.run.wave, t: room.state.simTime,
      });
    }
  }

  /** The table for a stage, with what has been opened left open and the shutter as it is. */
  function follow(round, part, cleared) {
    const hall = hallNow();
    const level = foundryLevelOf(room.state?.run);
    if (!hall || !level) return;
    const states = { ...foundryWallStates(level, round, part, cleared) };
    for (const id in states) if (hall.walls?.[id] === 'open') states[id] = 'open';
    states[FOUNDRY_WEIGHBRIDGE_SHUTTER] = hall.walls?.[FOUNDRY_WEIGHBRIDGE_SHUTTER];
    setWalls(hall, states, 'stage');
  }

  return {
    /** A stage begins. survivalArena calls it as a round is set up, for part 1. A round's later parts are the round planner's to begin. */
    startStage(round, part = 1) {
      stage = foundryStageAt(foundryLevelOf(room.state?.run), round, part);
      follow(round, part, false);
    },

    /** The whole round is won: its walls are down, and until the next one nothing can be broken. */
    endRound(round) {
      stage = null;
      follow(round, 1, true);
    },

    /** The stage being played, a row of FOUNDRY_STAGES. Null in a break and without the level. */
    stage: () => stage,

    /** 'sleeping', 'live' or 'open'. A wall is 'open' in any run without the level. */
    wallState: (wallId) => hallNow()?.walls?.[wallId] ?? 'open',

    /**
     * Take a wall away now, sleeping or live: who may do that is the caller's to decide. `how` names what did
     * it, and `hit` is { bodyId, speed, mass, dirX, dirZ, byPilot }. False when it is not standing.
     */
    openWall(wallId, how, hit) {
      const hall = hallNow();
      if (!hall || (hall.walls?.[wallId] ?? 'open') === 'open') return false;
      setWalls(hall, { ...hall.walls, [wallId]: 'open' }, how, hit);
      return true;
    },

    /** The Weighbridge's inner door, down or up. It only sparks while it is down. */
    setShutter(down, how = 'stage') {
      const hall = hallNow();
      if (hall?.walls) setWalls(hall, { ...hall.walls, [FOUNDRY_WEIGHBRIDGE_SHUTTER]: down ? 'sleeping' : 'open' }, how);
    },
  };
}
