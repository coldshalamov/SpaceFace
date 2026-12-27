import assert from 'node:assert/strict';
import test from 'node:test';

import { core } from '../src/core/coreSystem.js';
import { planFoundryHall } from '../src/data/foundryHall.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { createRenderTable, createRenderTableWriter } from '../src/core/renderTable.js';
import { queryRoomSolid, setEntityType, needsRoomPose } from '../src/core/entityQuery.js';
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

test('the Foundry keeps one wall body, independent repairs and exact contact owners through a room change', async () => {
  const { arena, spawn, state } = setup();
  const hall = planFoundryHall();
  arena._materializeHall(hall);
  const solids = [...arena._hall.solids.values()];
  const wall = hall.solids.find(s => s.hallPiece === 'wall' && s.side === 'east' && Math.abs(s.pos.z) < 500);
  const east = arena._hall.solids.get(wall.id);
  const shutter = arena._spawnRoomSolid({ kind: 'plate', hallPiece: 'wall', id: 'shutter',
    pos: { x: 0, z: 0 }, dynamic: true }, 'shutter', { clearPilot: false, hall });
  const rock = spawn('asteroid', 0, { pos: { x: east.pos.x - 45, z: east.pos.z }, vel: { x: 155, z: 0 },
    physicsBody: { dynamic: true, mass: 20, radius: 10 } });
  const owner = await createSg02DynamicBodyOwner();
  try {
    const bodies = [...solids, shutter, rock];
    owner.syncFromEntities(bodies);
    const root = owner.records.get(east.id).body;
    const patches = [...arena._hall.patches.values()];
    assert.equal(patches.length, hall.solids.filter(s => s.breach).length);
    assert.equal(owner.world.bodies.len(), 1 + patches.length + 2);
    assert.ok(patches.every(e => owner.records.get(e.id).body !== root));
    assert.ok(owner.records.get(shutter.id).body.isDynamic());
    const walls = solids.filter(e => !e.data.foundryBreach);
    for (const e of walls) assert.equal(owner.records.get(e.id).body, root);
    const poses = createRenderTableWriter(createRenderTable({ shared: false }), { include: needsRoomPose });
    assert.equal(poses.writeTick(state, 1, 1 / 60, 0), patches.length + 2);
    const count = root.numColliders();
    owner.syncFromEntities(bodies);
    assert.equal(root.numColliders(), count);
    // Move the simulation frame and hit the narrow face of a rotated wall.
    owner.setFrameOrigin({ x: 450, z: -150 }, 1);
    let hit;
    for (let tick = 1; !hit && tick <= 14; tick++) {
      owner.step(1 / 60, tick);
      hit = owner.drainContactImpacts().find(e => e.aId === rock.id || e.bId === rock.id);
    }
    assert.ok(hit && (hit.aId === east.id || hit.bId === east.id));
    assert.ok(Math.abs(hit.normal.x) > 0.99);
    assert.ok(Math.abs(hit.pos.x - (wall.pos.x - wall.halfDepth)) < 2);
    assert.ok(Math.abs(hit.pos.z - wall.pos.z) < 2);
    const first = owner.records.get(walls[0].id).collider.handle;
    owner.syncFromEntities([east]);
    assert.equal(owner.world.getCollider(first), null);
    assert.equal(owner.records.get(east.id).body, root);
    assert.equal(root.numColliders(), owner.records.get(east.id).colliders.length);
    owner.syncFromEntities([]);
    // A dynamic rock may stay disabled in the pool. No part of the hall may.
    assert.equal(owner.world.getRigidBody(root.handle), null);
    assert.equal(owner.records.size, 0);
    const pooled = owner.world.bodies.len();
    owner.world.forEachRigidBody(body => assert.equal(body.isEnabled(), false));
    assert.equal(owner._colliderOwners.size, 0);
    arena._releaseHall('round_reset');
    core.preStep(1 / 60, state);
    arena._materializeHall(hall);
    const rebuilt = arena._hall.solids.get(wall.id);
    assert.notEqual(rebuilt, east);
    assert.equal(queryRoomSolid(state, east.data.roomSolidId), rebuilt);
    owner.syncFromEntities([...arena._hall.solids.values()]);
    assert.equal(owner.world.bodies.len(), pooled + 1 + patches.length);
    assert.equal(owner.records.get(rebuilt.id).body.numColliders(), count);
  } finally { owner.dispose(); }
});
