import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createSimHost } from '../src/runtime/laneSimulationService.js';
import { SimWorkerHost } from '../src/runtime/simWorkerChannel.js';
import { saveWriterHarness } from './helpers/save-worker-bundle.mjs';

test('worker shutdown retains committed durable writes and refuses the partial world', async t => {
  const receipts = [];
  const { host } = saveWriterHarness(t, { onReceipt: row => receipts.push(row) });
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
  await save.peekSaveCardData(JSON.stringify(save.serialize('quick')));
  await host.drain();
  assert.ok(receipts.some(r => r.type === 'peek_card_data' && r.ok), 'live init gave the save owner a private port');
  const input = runtime.getSystem('input');
  const physics = runtime.getSystem('physics');
  let exitSave = 0;
  state.mode = 'flight';
  physics.canStepAuthoritativeWorld = () => true;
  save.requestExitAutosave = () => { exitSave++; };
  input.update = () => {
    localStorage.setItem('sf.runtimeFault.partial', 'uncommitted');
    throw new Error('injected partial gameplay fault');
  };
  localStorage.setItem('sf.runtimeFault.committed', 'keep');
  const startingEpoch = save._runEpoch;
  try {
    await assert.rejects(sim.tick({ tick: 1, steps: 1, commands: [] }), /injected partial gameplay fault/);
    await assert.rejects(sim.tick({ tick: 2, steps: 0, commands: [] }), /injected partial gameplay fault/);
    localStorage.setItem('sf.runtimeFault.late', 'poisoned');
    assert.equal(save._runEpoch, startingEpoch + 1);
  } finally {
    sim.shutdown();
  }
  assert.equal(exitSave, 0);
  assert.deepEqual(sim.drainStorageOps(), [{ op: 'set', key: 'sf.runtimeFault.committed', value: 'keep' }]);
});
