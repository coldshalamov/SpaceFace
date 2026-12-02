import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { collectEntityVitals, createScheduledVitalProjection } from '../src/runtime/laneSimulationService.js';

function actor(id, occupantGeneration = id, extras = {}) {
  return { id, occupantGeneration, type: 'asteroid', alive: true, hull: 100, ...extras };
}

function fixture(count) {
  const entityList = Array.from({ length: count }, (_, index) => actor(index + 1));
  const entities = new Map(entityList.map((entity) => [entity.id, entity]));
  const bus = createBus();
  const state = { entityList, entities, playerId: null, player: {}, combat: {} };
  const shadow = new Map();
  return { state, bus, shadow, projection: createScheduledVitalProjection(state, bus, shadow), entityList };
}

test('a scheduled turn prioritizes player, target, line, specialist and damage outside the periodic prefix', () => {
  const { state, bus, projection, entityList } = fixture(240);
  state.playerId = 240;
  state.player.targetId = 239;
  state.combat.tether = { targetId: 238 };
  const specialist = actor(237, 501, { type: 'mine', data: { armed: true } });
  state.entities.set(specialist.id, specialist);
  entityList[236] = specialist;
  bus.emit('entity:spawned', { id: specialist.id, entity: specialist });
  bus.emit('combat:damage', { targetId: 236 });
  state.entityList = { [Symbol.iterator]() { throw new Error('scheduled collection must use retained lives'); } };

  const first = projection.collect();
  assert.deepEqual(first.slice(0, 5).map(([id]) => id), [240, 239, 238, 237, 236]);
  assert.equal(first.find(([id]) => id === 237)[1].mineArmed, true);
  assert.equal(first.length, 45);

  const visited = new Set(first.map(([id]) => id));
  for (let turn = 1; turn < 6; turn++) {
    const rows = projection.collect();
    assert.ok(rows.length <= 48);
    for (const [id] of rows) visited.add(id);
  }
  assert.equal(visited.size, 240, 'all quiet ordinary lives fit within six scheduled turns');
});

test('scheduled stale dirty entries and retire receipts cannot alter a recycled life', () => {
  const { state, bus, shadow, projection, entityList } = fixture(100);
  const older = state.entities.get(95);
  bus.emit('combat:damage', { targetId: older.id });
  assert.equal(projection.collect().some(([id]) => id === 95), true);
  older.hull = 2;
  bus.emit('combat:damage', { targetId: older.id });
  const replacement = actor(95, 501);
  state.entities.set(95, replacement);
  entityList[94] = replacement;
  bus.emit('entity:spawned', { id: 95, entity: replacement });
  bus.emit('entity:destroyed', { id: 95, entity: older });
  assert.equal(shadow.has(95), false);
  state.player.targetId = 95;
  assert.equal(projection.collect()[0][1].hull, 100);

  const another = actor(95, 502, { hull: 80 });
  entityList[94] = another;
  state.entities.set(95, another);
  assert.equal(collectEntityVitals(state, shadow).find(([id]) => id === 95)[1].hull, 80,
    'explicit full detail also resets the scalar baseline on reuse');
});

test('scheduled retirement preserves the replacement baseline published by a full turn', () => {
  const { state, shadow, projection, entityList } = fixture(1);
  const missileData = (targetId) => ({ kind: 'missile', weaponId: 'wpn_missile_rack_m', targetId });
  const older = entityList[0];
  older.type = 'projectile';
  older.data = missileData(42);
  assert.equal(projection.collect()[0][1].seekerTargetId, 42);

  const replacement = actor(1, 2, { type: 'projectile', data: missileData(43) });
  entityList[0] = replacement;
  state.entities.set(replacement.id, replacement);
  const [[id, fields]] = collectEntityVitals(state, shadow);
  assert.equal(id, replacement.id);
  assert.equal(fields.seekerSourceGeneration, 2);
  assert.equal(fields.seekerTargetId, 43);

  assert.deepEqual(projection.collect(), [], 'the retained old life is retired without a row');
  assert.deepEqual(collectEntityVitals(state, shadow), [], 'the full-turn baseline survives retirement');

  state.player.targetId = replacement.id;
  assert.deepEqual(projection.collect(), [], 'admission into the scheduled workset shares the baseline');
  replacement.data.targetId = 44;
  assert.equal(projection.collect()[0][1].seekerTargetId, 44);
  assert.deepEqual(collectEntityVitals(state, shadow), [], 'the full turn shares the updated metadata');
});

test('save admission reseeds the scheduled workset, while explicit full detail keeps its normal shape', () => {
  const { state, bus, shadow, projection } = fixture(200);
  projection.collect();
  const restored = actor(500, 605, { hull: 9 });
  state.entityList = [restored];
  state.entities = new Map([[500, restored]]);
  bus.emit('save:loaded', {});
  assert.deepEqual(projection.collect().map(([id]) => id), [500]);
  assert.equal(shadow.size, 1);
  restored.hull = 5;
  assert.equal(collectEntityVitals(state, shadow)[0][1].hull, 5);
});

test('a specialty and damage burst is bounded and retained requests advance on the next turn', () => {
  const { state, bus, projection, entityList } = fixture(300);
  for (let id = 101; id <= 220; id++) {
    const mine = actor(id, id + 400, { type: 'mine', data: { armed: true } });
    entityList[id - 1] = mine;
    state.entities.set(id, mine);
    bus.emit('entity:spawned', { id, entity: mine });
  }
  for (let id = 221; id <= 280; id++) bus.emit('combat:damage', { targetId: id });
  const first = projection.collect();
  assert.equal(first.length, 144);
  assert.ok(first.some(([id]) => id === 252));
  assert.ok(!first.some(([id]) => id === 253));
  const next = projection.collect();
  assert.ok(next.some(([id]) => id === 253));
  assert.ok(next.some(([id]) => id === 220));
  assert.ok(next.length <= 144);
});
