import assert from 'node:assert/strict';
import { once } from 'node:events';
import { parentPort, workerData, threadId } from 'node:worker_threads';
import { createSimHost } from '../../src/runtime/laneSimulationService.js';
import { laneBattle } from '../../src/core/battle/battleCore.js';
import { ColumnVec3 } from '../../src/core/transformTable.js';
import { queryTypes, queryVersion, typeVersionKey } from '../../src/core/entityQuery.js';
import { projectileStoreFor } from '../../src/core/projectileFlight.js';
import scenarioContract from '../../src/data/scenarios/47a.scenario.json' with { type: 'json' };

const { init, fail } = workerData;
const frees = { world: 0, queue: 0 };
const service = createSimHost({
  onOperationSlice({ name }) {
    if (name !== 'sg02-ready') return;
    const owner = service.host.registry.get('physics')._sg02;
    for (const [key, handle] of [['world', owner.world], ['queue', owner._eventQueue]]) {
      const free = handle.free.bind(handle);
      handle.free = () => { frees[key]++; free(); };
    }
    if (fail) throw new Error('injected failure after native allocation');
  },
});

const ready = await service.init({ ...init, scenarioContract });
const { state, sim, registry } = service.host;
const physics = registry.get('physics');
const core = laneBattle();
assert.equal(state.transforms.buffer, core.memory.buffer);
assert.ok(core.memory.buffer instanceof ArrayBuffer);
const ship = x => sim.spawn({
  type: 'ship', team: 0, radius: 3, mass: 24, hull: 100, hullMax: 100,
  pos: { x, z: 0 }, vel: { x: 0, z: 0 }, collides: true, data: { defId: 'ship_kestrel' },
  physicsBody: { schemaVersion: 1, radius: 3, mass: 24, inertiaY: 48,
    dynamic: true, shape: 'ball', ccd: false, revision: 0 },
});
const a = ship(fail ? 90 : 0), b = ship(5.99);
state.playerId = a.id;
const bolt = sim.spawn({
  type: 'projectile', pos: { x: 30, z: 20 }, vel: { x: 60, z: 0 },
  ttl: 10, radius: 0.1, team: 0, ownerId: a.id, data: { kind: 'bullet', damage: 1, ownerId: a.id },
});
const reply = await service.tick({ steps: 0, commands: [
  { t: 'rpc', seq: 1, p: { id: 'prepare', op: 'physicsPrep', payload: {} } },
] });
const [ack] = reply.rpcAcks;
assert.equal(ack.ok, !fail, ack.reason);
assert.deepEqual(ack.nativeReceipt, ready.nativeReceipt);
const result = { threadId, ready: ready.nativeReceipt, ack };
if (!fail) {
  const step = () => service.tick({ steps: 1, commands: [] });
  await service.tick({ steps: 1, commands: [{ t: 'mode', seq: 2, p: { mode: 'flight' } }] });
  const owner = physics._sg02, world = owner.world, record = owner.records.get(a.id);
  const transforms = state.transforms;
  const store = projectileStoreFor(state);
  const picture = () => {
    assert.equal(laneBattle(), core);
    assert.equal(ColumnVec3.tableOf(a.pos), transforms);
    assert.equal(physics._sg02.world, world);
    assert.equal(owner.records.get(a.id), record);
    assert.ok(record.body.isValid());
    assert.equal(store.x.buffer, core.memory.buffer);
    assert.equal(store.entities[bolt._slot], bolt);
    return {
      tick: state.tick, nativeTick: owner.tick,
      claims: [...transforms].map(slot => [slot, transforms.entityIds[slot]]),
      ships: queryTypes(state, 'ship').map(e => e.id),
      epoch: queryVersion(state, typeVersionKey('ship')),
      contacts: owner.sampleSolidContacts(a.id, { targetId: b.id }),
      bodies: owner.quantizedSnapshot(),
      bolt: [bolt._slot, store.generation[bolt._slot], bolt.pos.x, bolt.pos.z],
    };
  };
  const before = picture();
  assert.ok(before.contacts.length > 0);
  assert.ok(before.epoch >= 0);
  assert.deepEqual(before.ships, [a.id, b.id]);
  parentPort.postMessage({ ...result, before });
  await once(parentPort, 'message');
  assert.deepEqual(picture(), before);
  await step();
  result.after = picture();
  assert.equal(result.after.nativeTick, before.nativeTick + 1);
  assert.ok(result.after.bolt[2] > before.bolt[2]);
}
service.shutdown();
service.shutdown();
assert.equal(laneBattle(), null);
assert.equal(physics._sg02, null);
assert.deepEqual(frees, { world: 1, queue: 1 });
parentPort.postMessage(result);
