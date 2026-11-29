import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { CERES_WORKFLEET_CONTRACT as CERES } from '../src/data/ceresWorkfleet.js';
import { ceresWorkfleetHardwareSpec } from '../src/data/ceresWorkfleetHardware.js';
import { createCeresReceiptProjection } from '../src/runtime/laneSimulationService.js';

const hardware = (role, id, occupantGeneration = id) => ({
  ...ceresWorkfleetHardwareSpec(role), id, occupantGeneration,
});

test('light Ceres projection keeps live receipt order and sends exact role clears without scanning the roster', () => {
  const cradle = hardware('cradle', 2);
  const breaker = hardware('breaker', 1);
  const head = hardware('cutterHead', 3);
  const state = { tick: 8, simTime: 8 / 60, world: { currentSectorId: CERES.sectorId },
    entities: new Map([[2, cradle], [1, breaker]]), entityList: [cradle, breaker] };
  const bus = createBus();
  const projection = createCeresReceiptProjection(state, bus);
  state.entityList = { [Symbol.iterator]() { throw new Error('steady projection must not scan the roster'); } };
  const project = (vitals = []) => {
    projection.append(vitals, 4);
    return vitals;
  };

  state.entities.set(3, head);
  bus.emit('entity:spawned', { id: 3, entity: head });
  let fields = project();
  assert.deepEqual(fields.map(([id]) => id), [2, 1, 3]);
  assert.deepEqual(fields[0][1].ceresCradlePublic, {
    receipt: null, layout: 'keepers-v2', itineraryLayout: 'keepers-v2',
  });
  assert.equal(fields[1][1].ceresWorkfleetPublic.receipt, null);

  delete cradle.data.ceresWorkfleetRole;
  delete head.data.ceresWorkfleetRole;
  fields = project();
  assert.deepEqual(fields.map(([id]) => id), [1, 2, 3]);
  assert.deepEqual(fields[1][1].ceresCradlePublic, { receipt: null });
  assert.deepEqual(fields[2][1].ceresWorkfleetPublic, { receipt: null });
  assert.deepEqual(project().map(([id]) => id), [1]);

  cradle.data.ceresWorkfleetRole = 'cradle';
  assert.deepEqual(project().map(([id]) => id), [2, 1]);
  const reused = hardware('cutterHead', 2, 47);
  state.entities.set(2, reused);
  bus.emit('entity:spawned', { id: 2, entity: reused });
  bus.emit('entity:destroyed', { id: 2, entity: cradle });
  fields = project([[7, { existing: true }], [2, { existing: true }]]);
  assert.deepEqual(fields.map(([id]) => id), [7, 2, 1]);
  assert.equal(fields[1][1].ceresCradlePublic, undefined);
  assert.equal(fields[1][1].ceresWorkfleetPublic.receipt, null);

  const restored = hardware('cradle', 6, 52);
  state.entities = new Map([[6, restored]]);
  state.entityList = [restored];
  bus.emit('save:loaded', {});
  assert.deepEqual(project().map(([id]) => id), [6]);
});

test('non-Ceres work visits no per-turn entity census', () => {
  const state = { entities: new Map(), entityList: [] };
  const bus = createBus();
  const projection = createCeresReceiptProjection(state, bus, () => {
    throw new Error('empty workset must not fetch physics');
  });
  state.entityList = { [Symbol.iterator]() { throw new Error('non-Ceres projection must not scan the roster'); } };
  const ordinary = { id: 1, type: 'ship', data: {} };
  state.entities.set(1, ordinary);
  bus.emit('entity:spawned', { id: 1, entity: ordinary });
  const vitals = [[1, { hull: 80 }]];
  projection.append(vitals, 0);
  assert.deepEqual(vitals, [[1, { hull: 80 }]]);
});
