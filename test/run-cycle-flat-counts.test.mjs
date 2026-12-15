// Same-seed Again should produce the same world and listener/collection
// footprint as the first cold run. See fixtures/simBootWorker for the walk.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimTransitionHost } from '../src/testing/simTestHost.js';
import { swarmLaunchConfig } from '../src/testing/bots/harness.js';

const SEED = 73311;
const TICKS_PER_CYCLE = 600;
const AGAIN_CYCLES = 6;

test('six fresh Again workers keep the cold state, bus listeners and collections flat', async t => {
  const host = createSimTransitionHost({ workerUrl: new URL('./fixtures/simBootWorker.mjs', import.meta.url) });
  t.after(() => host.dispose());
  const opts = { seed: SEED, crucibleLaunch: true, crucibleSetup: swarmLaunchConfig({ seed: SEED }) };
  const threads = new Set();
  let cold;
  for (let cycle = 0; cycle <= AGAIN_CYCLES; cycle++) {
    if (cycle) await host.command({ kind: 'busEmit', emit: 'run:ended',
      payload: { outcome: 'defeat', reason: 'player_death', kind: 'survival' } });
    await host.newGame(opts);
    await host.step(TICKS_PER_CYCLE);
    const run = await host.digest();
    assert.equal(run.ruleset, 'swarm');
    assert.equal(run.tick, TICKS_PER_CYCLE);
    assert.equal(run.physicsReady, true);
    assert.equal(threads.has(run.threadId), false, 'each boot gets a new realm');
    threads.add(run.threadId);
    assert.ok(run.footprint['bus:total'] > 0);
    cold ??= run;
    assert.equal(run.hash, cold.hash, 'state changed on Again ' + cycle);
    assert.deepEqual(run.footprint, cold.footprint, 'footprint changed on Again ' + cycle);
  }
});
