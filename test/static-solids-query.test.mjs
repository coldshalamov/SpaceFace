import assert from 'node:assert/strict';
import test from 'node:test';

import { core } from '../src/core/coreSystem.js';
import { queryRoomSolid, setEntityType } from '../src/core/entityQuery.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { survivalArena } from '../src/systems/survivalArena.js';

function setup() {
  const state = createGameState(2930);
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_helios_prime';
  const ctx = { state, bus: createBus(), helpers: {}, registry: null };
  core.init(ctx);
  const spawn = (type, x, options = {}) => ctx.helpers.spawnEntity({
    type, pos: { x, z: 0 }, vel: { x: 0, z: 0 }, radius: 10,
    mass: 20, hull: 100, hullMax: 100, collides: true, team: 1, ...options,
  });
  const arena = Object.assign(Object.create(survivalArena), { state, ctx });
  return { state, ctx, spawn, arena };
}

test('room solid query resolves wall and shutter, rejects duplicate wall, ignores station', () => {
  const { state, spawn, arena } = setup();

  const wall = arena._spawnRoomSolid({ id: 'wall', pos: { x: 300, z: 0 } }, 'wall', { clearPilot: false });
  assert.ok(wall);
  assert.equal(queryRoomSolid(state, 'wall'), wall);

  const duplicate = arena._spawnRoomSolid({ id: 'wall', pos: { x: 300, z: 0 } }, 'wall', { clearPilot: false });
  assert.equal(duplicate, null);
  assert.equal(queryRoomSolid(state, 'wall'), wall);

  const shutter = arena._spawnRoomSolid({ id: 'shutter', dynamic: true, pos: { x: 330, z: 0 } },
    'shutter', { clearPilot: false });
  assert.ok(shutter);
  assert.equal(queryRoomSolid(state, 'shutter'), shutter);
  setEntityType(state, shutter, 'wreck');
  assert.equal(queryRoomSolid(state, 'shutter'), shutter, 'the key survives a change of body type');

  const desk = spawn('station', 350, { data: { stationId: 'station_helios' } });
  assert.ok(desk);
  assert.equal(queryRoomSolid(state, 'station_helios'), null);
  assert.equal(queryRoomSolid(state, 'wall'), wall);
  assert.equal(queryRoomSolid(state, 'shutter'), shutter);
  assert.equal(queryRoomSolid(state, 'missing'), null);
});

test('room solid query returns replacement immediately after wall is killed before sweep', () => {
  const { state, arena } = setup();

  const wall = arena._spawnRoomSolid({ id: 'wall', pos: { x: 300, z: 0 } }, 'wall', { clearPilot: false });
  assert.ok(wall);
  assert.equal(queryRoomSolid(state, 'wall'), wall);

  wall.alive = false;
  assert.equal(queryRoomSolid(state, 'wall'), null);

  const replacement = arena._spawnRoomSolid({ id: 'wall', pos: { x: 300, z: 0 } }, 'wall', { clearPilot: false });
  assert.ok(replacement);
  assert.notEqual(replacement, wall);
  assert.equal(queryRoomSolid(state, 'wall'), replacement);
  core.lifetimeSweep(1 / 60, state);
  assert.equal(queryRoomSolid(state, 'wall'), replacement);
  const recycled = arena._spawnRoomSolid({ id: 'gate', pos: { x: 400, z: 0 } }, 'gate', { clearPilot: false });
  assert.equal(recycled.id, wall.id);
  assert.notEqual(recycled.occupantGeneration, wall.occupantGeneration);
  assert.equal(queryRoomSolid(state, 'gate'), recycled);
  assert.equal(queryRoomSolid(state, 'wall'), replacement);
  recycled.alive = replacement.alive = false;
  core.lifetimeSweep(1 / 60, state);
  assert.equal(queryRoomSolid(state, 'gate'), null);
  assert.equal(queryRoomSolid(state, 'wall'), null);
  assert.equal(state.entityIndex.byRoomSolidId.size, 0);
});

test('installing a room does not revisit unrelated bodies for each wall', () => {
  const { state, spawn, arena } = setup();
  const desk = spawn('station', 350, { data: { stationId: 'station_helios' } });
  let visits = 0;
  Object.defineProperty(desk.data, 'roomSolidId', { get() { visits++; return undefined; } });
  for (let i = 0; i < 64; i++) {
    const id = 'wall-' + i;
    const wall = arena._spawnRoomSolid({ id, pos: { x: 500 + 40 * i, z: 0 } }, id, { clearPilot: false });
    assert.equal(queryRoomSolid(state, id), wall);
  }
  assert.equal(visits, 0);
});

test('list replacement uses live order before and after the core rebuild', () => {
  const { state, spawn } = setup();
  const first = spawn('station', 30, { data: { roomSolidId: 'same' } });
  const second = spawn('station', 60, { data: { roomSolidId: 'same' } });
  assert.equal(queryRoomSolid(state, 'same'), first);
  state.entityList = [second, first];
  assert.equal(queryRoomSolid(state, 'same'), second);
  core.preStep(1 / 60, state);
  assert.equal(queryRoomSolid(state, 'same'), second);
  state.entityList = [];
  state.entities.clear();
  core.preStep(1 / 60, state);
  assert.equal(queryRoomSolid(state, 'same'), null);
  assert.equal(state.entityIndex.byRoomSolidId.size, 0);
});
