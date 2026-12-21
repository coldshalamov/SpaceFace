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

test('light Ceres projection reads supplied vitals once regardless of receipt count', () => {
  const cradle = hardware('cradle', 2);
  const breaker = hardware('breaker', 1);
  const head = hardware('cutterHead', 3);
  const state = { tick: 8, simTime: 8 / 60, world: { currentSectorId: CERES.sectorId },
    entities: new Map([[2, cradle], [1, breaker], [3, head]]), entityList: [cradle, breaker, head] };
  const bus = createBus();
  const projection = createCeresReceiptProjection(state, bus);
  state.entityList = { [Symbol.iterator]() { throw new Error('steady projection must not scan the roster'); } };

  const unrelated = (base, count) => Array.from({ length: count }, (_, i) => [base + i, { unrelated: base + i }]);
  const publicFields = {
    receipt: null, playerOwned: false, dataPlayerOwned: false, controlled: false, disabled: false,
  };
  const counting = (target) => {
    let reads = 0;
    const vitals = new Proxy(target, {
      get(t, prop, receiver) {
        if (/^\d+$/.test(prop)) reads++;
        return Reflect.get(t, prop, receiver);
      },
    });
    return { vitals, reads: () => reads };
  };

  const cradleFields = { hull: 10 };
  const breakerFields = { hull: 20 };
  const rows = [
    ...unrelated(1000, 30),
    [2, cradleFields],
    ...unrelated(1030, 30),
    [1, breakerFields],
    ...unrelated(1060, 20),
  ];
  const suppliedIds = rows.map(([id]) => id);
  const suppliedCount = rows.length;
  const breakerRowIndex = 61;
  assert.equal(suppliedCount, 82);
  assert.equal(rows[breakerRowIndex][0], 1);

  const first = counting(rows);
  projection.append(first.vitals, 4);
  // One index pass over the 82 supplied rows, plus the two tuple reads
  // (fields fetch + assignment target) for each of the two pre-existing
  // receipt rows. The pushed cutterHead row reads nothing back, so three
  // hardware receipts cost no per-receipt rescan of the unrelated rows.
  assert.equal(first.reads(), suppliedCount + 4);
  assert.deepEqual(rows.map(([id]) => id), [...suppliedIds, 3]);
  assert.deepEqual(
    rows.filter(([id]) => id >= 1000),
    [...unrelated(1000, 30), ...unrelated(1030, 30), ...unrelated(1060, 20)],
  );
  assert.strictEqual(rows[30][1], cradleFields);
  assert.deepEqual(cradleFields, {
    hull: 10,
    ceresCradlePublic: { receipt: null, layout: 'keepers-v2', itineraryLayout: 'keepers-v2' },
  });
  assert.strictEqual(rows[breakerRowIndex][1], breakerFields);
  assert.deepEqual(breakerFields, { hull: 20, ceresWorkfleetPublic: publicFields });
  assert.equal(rows[82].length, 2, 'ordinary appended row is a bare tuple');
  assert.equal(rows[82][0], 3);
  assert.deepEqual(rows[82][1].ceresWorkfleetPublic, publicFields);

  delete cradle.data.ceresWorkfleetRole;
  projection.append(rows, 4);
  assert.deepEqual(rows.map(([id]) => id), [...suppliedIds, 3]);
  assert.strictEqual(rows[30][1], cradleFields);
  assert.deepEqual(cradleFields.ceresCradlePublic, { receipt: null });
  assert.deepEqual(breakerFields.ceresWorkfleetPublic, publicFields);
  assert.deepEqual(rows[82][1].ceresWorkfleetPublic, publicFields);

  const reused = hardware('breaker', 1, 99);
  state.entities.set(1, reused);
  bus.emit('entity:spawned', { id: 1, entity: reused });
  bus.emit('entity:destroyed', { id: 1, entity: breaker });
  const rows2 = unrelated(2000, 80);
  const suppliedIds2 = rows2.map(([id]) => id);
  const second = counting(rows2);
  projection.append(second.vitals, 4, true);
  assert.equal(second.reads(), 80, 'rebuilt index is one pass; two table-fed pushes rescan nothing');
  assert.deepEqual(rows2.map(([id]) => id), [...suppliedIds2, 3, 1]);
  assert.deepEqual(
    rows2[breakerRowIndex],
    [2000 + breakerRowIndex, { unrelated: 2000 + breakerRowIndex }],
    'a stale index from the prior append must not write this decoy row',
  );
  assert.equal(rows2[80].length, 3, 'table-fed appended row carries the occupant generation');
  assert.equal(rows2[80][0], 3);
  assert.equal(rows2[80][2], 3);
  assert.deepEqual(rows2[80][1], { ceresWorkfleetPublic: publicFields });
  assert.equal(rows2[81].length, 3);
  assert.equal(rows2[81][0], 1);
  assert.equal(rows2[81][2], 99);
  assert.deepEqual(rows2[81][1], { ceresWorkfleetPublic: publicFields });
});
