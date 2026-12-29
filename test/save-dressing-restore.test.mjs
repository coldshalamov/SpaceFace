import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { physics } from '../src/core/physics.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { insertDressingRow } from '../src/world/dressingTable.js';

function prop(state, id, x, rot = 0, data = {}) {
  return insertDressingRow(state, { id, pos: { x, z: 80 }, radius: 6, rot, collides: true,
    physicsBody: { dynamic: false, material: 'prop' }, data });
}

async function fixture(t, originals) {
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  t.after(() => owner.dispose());
  owner.syncFromEntities(originals);
  const payload = owner.exportBodyRecords();
  const state = createGameState(44);
  state.mode = 'flight';
  const system = Object.create(physics);
  system.init({ state, bus: createBus(), helpers: {} });
  system._sg02 = owner;
  return { state, payload, owner, restore(entityIdRemap) {
    system.deserialize(payload, { deferNative: true });
    system.completeRestore({ entityIdRemap });
  } };
}

test('Continue restores fixed dressing yaw in saved order even when the sector shifted ids by two', async t => {
  const before = createGameState(44);
  const { state, owner, restore } = await fixture(t, [
    prop(before, 141, 100, 0.7), prop(before, 143, 200, 1.4), prop(before, 150, 300, -0.3),
    prop(before, 170, 400, 0.5, { oneOffId: 'fan' }),
    prop(before, 145, 900, -1), // retired. Its old id now belongs to the second prop.
  ]);
  const ghost = insertDressingRow(state, { id: 141, pos: { x: 600, z: 80 }, data: { placeId: 'place_worklight_tower' } });
  const shifted = prop(state, 143, 100), next = prop(state, 145, 200);
  const same = prop(state, 150, 300), keyed = prop(state, 172, 400, 0, { oneOffId: 'fan' });
  restore(new Map([['170', 172]]));
  assert.deepEqual([...owner.records.keys()], [143, 145, 150, 172]);
  assert.deepEqual([shifted, next, same, keyed].map(row => [row.pos.x, row.rot]),
    [[100, 0.7], [200, 1.4], [300, -0.3], [400, 0.5]]);
  assert.equal(ghost.collides, false);
  assert.equal(Object.hasOwn(ghost, 'physicsBody'), false);
  assert.equal(state.entityList.length, 0);
});

test('the ordinary roster still restores its own resident body alongside a dormant spinner', async t => {
  const before = createGameState(44);
  const { state, owner, payload } = await fixture(t, [prop(before, 11, 100, 1), prop(before, 12, 200, 2)]);
  const active = prop(state, 11, 100), dormant = prop(state, 12, 200);
  owner.rebuildWorldFromEntities([active], { bodyRecords: payload, bodyRecordsTick: 12,
    dressingById: state.world.dressing.byId, liveEntities: state.entities });
  assert.deepEqual([active.rot, dormant.rot], [1, 2]);
  assert.deepEqual([...owner.records.keys()], [11, 12]);
});

test('an invalid save origin cannot authorize an otherwise matching fixed body', async t => {
  const { state, owner, payload, restore } = await fixture(t, [prop(createGameState(44), 1, 100, 1)]);
  const row = prop(state, 1, 100);
  payload.frameOrigin.z = Infinity;
  restore();
  assert.equal(row.rot, 0);
  assert.equal(owner.records.size, 0);
});

test('a saved id cannot create a body for a ghost, a replaced occupant or an ambiguous fixed prop', async t => {
  const before = createGameState(44);
  const originals = Array.from({ length: 11 }, (_, i) => prop(before, i + 1, (i + 1) * 100, 1));
  originals[3].occupantGeneration = 7;
  originals[6].data.oneOffId = 'old';
  const { state, owner, payload, restore } = await fixture(t, originals);
  const rows = originals.map(row => prop(state, row.id, row.pos.x));
  delete rows[0].physicsBody;
  rows[1].physicsBody = false;
  rows[2].physicsBody.dynamic = true;
  rows[3].occupantGeneration = 8;
  payload.bodies['5'].entityType = 'ship';
  payload.bodies['6'].isPlayer = true;
  rows[6].data.oneOffId = 'new';
  prop(state, 88, 800); // same coordinates as row 8
  rows[8].pos.x += 10;
  payload.bodies['11'].x = payload.bodies['10'].x; // two saved claims on row 10
  restore(new Map());
  assert.equal(owner.records.size, 0);
  assert.ok(rows.every(row => row.rot === 0));
});
