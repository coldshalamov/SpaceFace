// The staged Foundry's inner walls: a plain hall never changes, and a wall that stands closes its gap.
// Pure hall data and the hall's own readers. No runtime.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FOUNDRY_WALL_MAX_HALF_WIDTH, FOUNDRY_WEIGHBRIDGE_SHUTTER, foundryHallFieldSpot, foundryHallOnPartition,
  foundryInnerWalls, planFoundryHall, setFoundryHallWalls,
} from '../src/data/foundryHall.js';
import { FOUNDRY_SAFE_ROOMS, FOUNDRY_STAGE_PLACES, FOUNDRY_STAGES, FOUNDRY_WALLS, foundryWallStates } from '../src/data/foundryStages.js';
import { SWARM_FLOOR_PLANS } from '../src/data/swarmFloor.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { foundryCapitalSolidContact } from '../src/systems/foundryGate.js';

const AT = { x: 300, z: -200 };
const LEVEL = { through: 14 };
const SHUT = foundryWallStates(LEVEL, 1);
const ALL_OPEN = foundryWallStates(null, 1);
const YARD_STACK = 'foundry_obstacle_104';
const staged = (states = SHUT) => {
  const hall = planFoundryHall({ at: AT });
  setFoundryHallWalls(hall, states);
  return hall;
};
const liveState = (telemetry = {}, wave = 0) => ({
  run: { kind: 'survival', ruleset: 'swarm', arenaId: FOUNDRY_ARENA_ID, phase: 'arena_intro', wave, seed: 7, retireToken: 't', telemetry },
  playerId: 1, entities: new Map([[1, { pos: { x: 0, z: 0 } }]]), simTime: 0,
});
/** Hall-local: is this point inside something solid? */
const steelAt = (hall, x, z) => hall.solids.some((s) => Math.abs(x - s.local.x) <= s.halfX && Math.abs(z - s.local.z) <= s.halfZ);

test('with every wall open the hall is the plain hall, piece for piece, also after walls have stood in it', () => {
  const plain = planFoundryHall({ at: AT });
  assert.equal(plain.solids.length, 296);
  const untouched = planFoundryHall({ at: AT });
  assert.deepEqual(setFoundryHallWalls(untouched, ALL_OPEN), { added: [], removed: [] });
  assert.deepEqual(untouched, plain);
  const back = staged();
  assert.ok(back.solids.length > plain.solids.length);
  for (const { round, part } of FOUNDRY_STAGES) setFoundryHallWalls(back, foundryWallStates(LEVEL, round, part));
  setFoundryHallWalls(back, foundryWallStates(LEVEL, 11));
  assert.deepEqual({ ...back, version: 0 }, plain, 'the same pieces in the same order');
});

test('only a stamped run gets walls, and has them from the moment its hall exists', () => {
  const plain = ensureFoundryHall(liveState());
  assert.equal(plain.walls, null);
  assert.equal(plain.solids.length, 296);
  const first = ensureFoundryHall(liveState({ foundryLevel: LEVEL }));
  assert.ok(FOUNDRY_WALLS.every((wall) => first.walls[wall.id] === 'sleeping'));
  const later = ensureFoundryHall(liveState({ foundryLevel: { through: 4 } }, 4));
  assert.equal(later.walls.west_freight, 'open', 'a run resumed after round 4 finds its door down');
  assert.equal(later.walls.west_middle, 'sleeping');
});

test('a standing wall closes its whole gap with no seam, and an open one leaves it clear', () => {
  for (const stage of FOUNDRY_STAGES) {
    const states = foundryWallStates(LEVEL, stage.round, stage.part);
    const hall = staged(states);
    for (const wall of FOUNDRY_WALLS) {
      const x = wall.id === 'west_tunnel' ? wall.x - 24 : wall.x;
      const stands = states[wall.id] !== 'open';
      const past = stands ? 6 : -1; // into the wall at each end, or just inside the gap
      for (let z = wall.z - wall.half - past; z <= wall.z + wall.half + past; z += 0.5) {
        assert.equal(steelAt(hall, x, z), stands, `stage ${stage.number} ${wall.id} at ${z}`);
        if (Math.abs(z - wall.z) < wall.half - 20 && wall.id !== 'west_tunnel') {
          assert.equal(foundryHallOnPartition(hall, AT.x + x, AT.z + z, 10), stands, `${wall.id}: a hull at ${z}`);
          if (stands) assert.equal(foundryHallFieldSpot(hall, AT.x + x, AT.z + z, 10), false);
        }
      }
    }
  }
  for (const piece of foundryInnerWalls()) assert.ok(piece.halfWidth <= FOUNDRY_WALL_MAX_HALF_WIDTH, piece.id);
});

test('the yard and the Weighbridge are closed boxes with one way in on the inside and the freight gap behind', () => {
  // Walk the outline of each room just outside its floor, corners and all.
  const { yard } = FOUNDRY_STAGE_PLACES;
  const { weighbridge } = FOUNDRY_SAFE_ROOMS;
  const leaks = (hall, { x0, x1, z0, z1 }) => {
    const out = [];
    for (let x = x0 - 12; x <= x1 + 12; x += 1) for (const z of [z0 - 12, z1 + 12]) if (!steelAt(hall, x, z)) out.push([x, z]);
    for (let z = z0 - 12; z <= z1 + 12; z += 1) for (const x of [x0 - 12, x1 + 12]) if (!steelAt(hall, x, z)) out.push([x, z]);
    return out;
  };
  const shut = staged({ ...SHUT, [FOUNDRY_WEIGHBRIDGE_SHUTTER]: 'sleeping' });
  assert.deepEqual(leaks(shut, yard), []);
  assert.deepEqual(leaks(shut, weighbridge), []);
  const up = staged();
  assert.equal(up.walls[FOUNDRY_WEIGHBRIDGE_SHUTTER], 'open', 'the shutter is up unless told');
  assert.ok(leaks(up, weighbridge).every(([x, z]) => x === weighbridge.x0 - 12 && Math.abs(z - 800) <= 90));
  const blown = staged({ ...SHUT, fuel_wall: 'open' });
  assert.ok(leaks(blown, yard).every(([x]) => x === yard.x1 + 12));
  // Nothing stands in either room, by the moved stack, or where a ship sits on a shop pad.
  const inside = (box, s) => s.local.x + s.halfX > box.x0 && s.local.x - s.halfX < box.x1 && s.local.z + s.halfZ > box.z0 && s.local.z - s.halfZ < box.z1;
  for (const box of [yard, weighbridge]) assert.deepEqual(shut.solids.filter((s) => inside(box, s)).map((s) => s.id), []);
  const stack = shut.solids.find((s) => s.id === YARD_STACK);
  assert.ok(shut.solids.every((s) => s === stack || Math.hypot(Math.max(0, Math.abs(s.local.x - stack.local.x) - s.halfX - stack.halfX),
    Math.max(0, Math.abs(s.local.z - stack.local.z) - s.halfZ - stack.halfZ)) > 70), 'a ship fits all round it');
  const floor = SWARM_FLOOR_PLANS[FOUNDRY_ARENA_ID];
  for (const pad of [...floor.wallGuns, ...floor.crateSpots, floor.forge, ...floor.taps]) {
    assert.equal(foundryHallOnPartition(shut, AT.x + pad.dx, AT.z + pad.dz, 40), false, `pad ${pad.dx} ${pad.dz}`);
  }
});

test('a stack the pilot broke never comes back when the walls change', () => {
  const hall = staged();
  hall.solids.splice(hall.solids.findIndex((s) => s.id === YARD_STACK), 1);
  const { added, removed } = setFoundryHallWalls(hall, ALL_OPEN);
  assert.deepEqual(added, []);
  assert.ok(removed.length > 0);
  assert.equal(hall.solids.length, 295);
});

test('swapping one wall for another is seen by a list kept from the hall', () => {
  const state = liveState({ foundryLevel: LEVEL });
  const hall = ensureFoundryHall(state);
  const at = (id) => { const { x, z } = FOUNDRY_WALLS.find((wall) => wall.id === id); return { pos: { x: hall.at.x + x, z: hall.at.z + z }, radius: 60 }; };
  const touches = (id) => foundryCapitalSolidContact(state, { ...at(id), pos: { x: at(id).pos.x + 80, z: at(id).pos.z } }) !== null;
  setFoundryHallWalls(hall, { ...SHUT, west_freight: 'open' });
  assert.deepEqual([touches('west_freight'), touches('east_freight')], [false, true]);
  const { length } = hall.solids;
  const { added, removed } = setFoundryHallWalls(hall, { ...SHUT, east_freight: 'open' });
  assert.deepEqual([added.map((p) => p.wallId), removed.map((p) => p.wallId)], [['west_freight'], ['east_freight']]);
  assert.equal(hall.solids.length, length, 'the count is the same');
  assert.deepEqual([touches('west_freight'), touches('east_freight')], [true, false]);
  const { version } = hall;
  setFoundryHallWalls(hall, { ...SHUT, east_freight: 'open', fuel_wall: 'live' });
  assert.equal(hall.version, version, 'waking a wall moves nothing');
  assert.equal(hall.walls.fuel_wall, 'live');
});
