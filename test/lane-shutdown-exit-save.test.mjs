import assert from 'node:assert/strict';
import test from 'node:test';
import { settleLaneStorageCheck } from '../src/sim/runtime/simRealm.js';
import { createSimTestHost } from '../src/testing/simTestHost.js';

async function flight(hostOptions) {
  const h = await createSimTestHost({ hostOptions, initExtra: { initialSharedStoreKeys: {} } });
  await h.step();
  assert.equal(h.state.mode, 'flight');
  return h;
}

function drainAndAcknowledge(lane) {
  const ops = lane.drainStorageOps() || [];
  for (const { op, key } of ops) {
    if (op === 'check') settleLaneStorageCheck(key, { ok: true });
  }
  return ops;
}

function shutdownWrites(lane) {
  drainAndAcknowledge(lane); // Exclude anything staged before the worker's unload edge.
  lane.shutdown();
  return drainAndAcknowledge(lane).filter(({ op, key }) => op === 'set' && key === 'sf.save.auto');
}

test('worker shutdown stages the current Adventure flight in the autosave slot', async () => {
  const { lane, state } = await flight();
  const { tick, meta: { seed } } = state;
  const writes = shutdownWrites(lane);
  assert.equal(writes.length, 1, 'the bye reply must carry one exit autosave');
  const saved = JSON.parse(writes[0].value);
  assert.equal(saved.slot, 'auto');
  assert.equal(saved.data.meta.seed, seed);
  assert.equal(saved.data.entities.tick, tick);
});

test('a prepared quit suppresses a second autosave on worker shutdown', async () => {
  let relay;
  const { lane, registry } = await flight({ onAsyncSaveReady: () => relay?.() });
  // Acknowledge the paced quit save, then leave the shutdown reply for the caller.
  relay = () => drainAndAcknowledge(lane);
  const save = registry.get('save');
  assert.equal((await save.prepareForQuit()).ok, true);
  assert.equal(save._suppressUnloadExitSave, true);
  relay = null;
  assert.equal(shutdownWrites(lane).length, 0);
});

test('a thrown exit save is reported once and does not block worker shutdown', async t => {
  const { lane, registry } = await flight();
  const failure = new Error('exit save failed');
  t.mock.method(registry.get('save'), 'requestExitAutosave', () => { throw failure; });
  const report = t.mock.method(console, 'error', () => {});
  assert.doesNotThrow(() => lane.shutdown());
  assert.equal(report.mock.callCount(), 1);
  assert.ok(report.mock.calls[0].arguments.includes(failure));
});
