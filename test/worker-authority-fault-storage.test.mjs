import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createSimHost } from '../src/runtime/laneSimulationService.js';

test('worker shutdown retains committed durable writes and refuses the partial world', async () => {
  const sim = createSimHost({ onFlightCommit() { assert.fail('partial step published'); } });
  await sim.init({ profile: 'production', seed: 4242, bridgeAll: true, combatDrawTransport: {},
    scenarioContract: JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url))) });
  const { runtime, state } = sim.host;
  const save = runtime.getSystem('save');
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
