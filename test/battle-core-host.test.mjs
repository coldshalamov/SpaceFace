// Lane hosts in one process, one after another: each takes the battle world, only one at a time, and leaves none.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSimHost } from '../src/runtime/laneSimulationService.js';
import { createBrowserChannel } from '../src/runtime/simWorkerChannel.js';
import { laneBattle } from '../src/core/battle/battleCore.js';
import { ColumnVec3 } from '../src/core/transformTable.js';
import scenarioContract from '../src/data/scenarios/47a.scenario.json' with { type: 'json' };

process.env.SPACEFACE_PLAYER_STORE_DIR = '';

function initMessage(attemptId) {
  let init;
  createBrowserChannel({ adapter: { post(msg) { init = msg; }, onMessage() {} } })
    .post({ kind: 'init', seq: attemptId, seed: 47, attemptId });
  return { ...init, scenarioContract };
}

async function open(attemptId) {
  const service = createSimHost();
  await service.init(initMessage(attemptId));
  const { state, sim } = service.host;
  const ship = sim.spawn({ type: 'ship', team: 0, radius: 3, mass: 24, hull: 100, hullMax: 100,
    pos: { x: 12, z: -7 }, vel: { x: 0, z: 0 }, data: { defId: 'ship_kestrel' } });
  return { service, state, ship };
}

function assertOwns({ state, ship }, world) {
  assert.equal(laneBattle(), world);
  assert.equal(state.transforms.buffer, world.memory.buffer);
  assert.equal(ColumnVec3.tableOf(ship.pos), state.transforms);
  assert.deepEqual([ship.pos.x, ship.pos.z], [12, -7]);
}

test('a second live host is refused, shutdown leaves no world, and the next host gets a new one', { timeout: 120_000 }, async () => {
  assert.equal(laneBattle(), null);
  const a = await open(1);
  const first = laneBattle();
  assertOwns(a, first);
  await a.service.tick({ steps: 1, commands: [] });

  await assert.rejects(createSimHost().init(initMessage(2)), /transform columns already claimed/);
  assertOwns(a, first);
  await a.service.tick({ steps: 1, commands: [] });
  assertOwns(a, first);

  a.service.shutdown();
  assert.equal(laneBattle(), null);

  const c = await open(3);
  const second = laneBattle();
  assert.notEqual(second.memory, first.memory);
  assertOwns(c, second);
  a.service.shutdown(); // late and repeated: takes nothing from the newer host
  assert.equal(laneBattle(), second);
  await c.service.tick({ steps: 1, commands: [] });
  assertOwns(c, second);
  c.service.shutdown();
  assert.equal(laneBattle(), null);
});

test('a closer that throws during shutdown still frees the world for the next launch', { timeout: 120_000 }, async () => {
  const a = await open(4);
  a.service.host.playerPort = { close() { throw new Error('dead port'); } };
  assert.throws(() => a.service.shutdown(), /dead port/);
  assert.equal(laneBattle(), null);
  const b = await open(5);
  assertOwns(b, laneBattle());
  b.service.shutdown();
});
