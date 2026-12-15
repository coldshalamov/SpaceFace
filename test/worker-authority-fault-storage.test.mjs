import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { campaignStore } from './helpers/campaignStore.mjs';
import { createSimHost } from '../src/runtime/laneSimulationService.js';
import { SimWorkerHost } from '../src/runtime/simWorkerChannel.js';
import { saveWriterHarness } from './helpers/save-worker-bundle.mjs';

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
    initFields: { seed: 4242, withPoseChannel: false },
    censusFetchText: async () => '{}',
  });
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
