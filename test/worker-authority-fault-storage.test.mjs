import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { campaignStore } from './helpers/campaignStore.mjs';
import { createSimHost } from '../src/runtime/laneSimulationService.js';
import { acceptWorkerIntent, SimWorkerHost } from '../src/runtime/simWorkerChannel.js';
import { saveWriterHarness } from './helpers/save-worker-bundle.mjs';
import { openPlayerProfile, installPlayerProfile } from '../src/save/store/playerProfile.js';
import { ACHIEVEMENTS_STORAGE_KEY, mergeAchievementBags } from '../src/systems/achievements.js';

test('worker shutdown retains committed durable writes and refuses the partial world', async t => {
  const receipts = [];
  const { request } = await campaignStore(t);
  const { host } = saveWriterHarness(t, { transport: request, onReceipt: row => receipts.push(row) });
  const page = new SimWorkerHost(host);
  t.after(() => page.dispose());
  const init = Promise.withResolvers();
  const channel = page.start({
    WorkerImpl: class {
      postMessage(msg, transfer) {
        if (msg.kind === 'init') init.resolve(structuredClone(msg, { transfer }));
      }
      terminate() {}
    },
  });
  acceptWorkerIntent(channel, { initFields: { seed: 4242, withPoseChannel: false } });
  channel.raw.onmessage({ data: { kind: 'boot' } });
  const sim = createSimHost({ onFlightCommit() { assert.fail('partial step published'); } });
  await sim.init({ ...await init.promise, combatDrawTransport: {},
    scenarioContract: JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url))) });
  const { runtime, state } = sim.host;
  const save = runtime.getSystem('save');
  assert.deepEqual(await save.listSlots(), {});
  await host.drain();
  assert.ok(receipts.some(r => r.type === 'file' && r.op === 'list' && r.ok), 'live init gave the save owner a private port');
  const input = runtime.getSystem('input');
  const physics = runtime.getSystem('physics');
  let exitSave = 0;
  state.mode = 'flight';
  physics.canStepAuthoritativeWorld = () => true;
  save.requestExitAutosave = () => { exitSave++; };
  input.update = () => {
    sim.host.bus.emit('game:save', { slot: 'partial' });
    throw new Error('injected partial gameplay fault');
  };
  const committed = receipts.length;
  const startingEpoch = save._runEpoch;
  try {
    await assert.rejects(sim.tick({ tick: 1, steps: 1, commands: [] }), /injected partial gameplay fault/);
    await assert.rejects(sim.tick({ tick: 2, steps: 0, commands: [] }), /injected partial gameplay fault/);
    assert.equal(save._runEpoch, startingEpoch + 1);
  } finally {
    sim.shutdown();
  }
  assert.equal(exitSave, 0);
  await host.drain();
  assert.equal(receipts.length, committed, 'a fault cannot publish a partial save');
});

test('speculative worker profile writes wait in the attempt queue until commit and discard on cancel', async t => {
  const { store, request } = await campaignStore(t);
  const { host } = saveWriterHarness(t, { transport: request });
  const profile = openPlayerProfile(store, 'test', { achievements: mergeAchievementBags });
  await profile.ready;
  host.playerReady = profile.ready;
  host.connectAttempt = profile.connectAttempt;
  const page = new SimWorkerHost(host);
  t.after(() => page.dispose());
  let spawned;
  function start() {
    const init = Promise.withResolvers();
    const channel = spawned = page.start({
      WorkerImpl: class {
        postMessage(msg, transfer) {
          if (msg.kind === 'init') init.resolve(structuredClone(msg, { transfer }));
        }
        terminate() {}
      },
    });
    acceptWorkerIntent(channel, { initFields: { withPoseChannel: false } });
    channel.raw.onmessage({ data: { kind: 'boot' } });
    return init.promise;
  }
  const award = JSON.stringify({
    fmt: 'spaceface-achievements', schemaVersion: 1,
    savedAt: '2026-06-01T00:00:00.000Z', updatedAt: '2026-06-01T00:00:00.000Z',
    data: { schemaVersion: 1, unlocked: { berth_assigned: { at: '2026-06-01T00:00:00.000Z', via: 'dock:docked' } }, counters: { docks: 1 } },
  });
  const first = await start();
  const cancelledView = installPlayerProfile(first.playerProfile);
  t.after(() => { try { first.playerProfile.port.close(); } catch { /* cloned */ } });
  cancelledView.setItem(ACHIEVEMENTS_STORAGE_KEY, award);
  await cancelledView.flush();
  page.dispose();
  assert.ok((await profile.flush()).ok);
  assert.equal(await store.profile().read('achievements'), null, 'cancelled worker attempt left no award on disk');

  const second = await start();
  const liveView = installPlayerProfile(second.playerProfile);
  t.after(() => { try { second.playerProfile.port.close(); } catch { /* cloned */ } });
  liveView.setItem(ACHIEVEMENTS_STORAGE_KEY, award);
  await liveView.flush();
  assert.equal(await store.profile().read('achievements'), null, 'candidate award stays off disk before commit');
  // The page commits the warmed worker's attempt on its channel once the run takes it.
  assert.equal(spawned.commitPlayerAttempt(), true);
  assert.ok((await profile.flush()).ok);
  assert.ok(await store.profile().read('achievements'), 'committed worker attempt publishes its award once');
});
