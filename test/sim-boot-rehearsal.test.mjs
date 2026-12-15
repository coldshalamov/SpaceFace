import assert from 'node:assert/strict';
import test from 'node:test';
import { Worker } from 'node:worker_threads';
import { once } from 'node:events';
import { createBus } from '../src/core/eventBus.js';
import { requestCrucibleRun, swarmPlaySetup } from '../src/ui/crucibleLaunch.js';

async function firstTick(opts, prepareCount) {
  const worker = new Worker(new URL('./fixtures/simBootWorker.mjs', import.meta.url), {
    workerData: { opts, prepareCount },
  });
  try {
    const [result] = await once(worker, 'message', { signal: AbortSignal.timeout(90_000) });
    return result;
  } finally {
    await worker.terminate();
  }
}

for (const door of ['Adventure', 'Swarm']) {
  test(door + ' after two prepares starts with the cold first tick and one set of plant listeners', async () => {
    const seed = 73311;
    let opts = { seed };
    if (door === 'Swarm') {
      const page = createBus();
      page.on('game:new', payload => { opts = structuredClone(payload); });
      assert.equal(requestCrucibleRun(page, swarmPlaySetup({ seed }), 'swarm'), true);
      assert.equal(opts.crucibleLaunch, true);
    }
    const cold = await firstTick(opts, 0);
    assert.equal(cold.mode, 'flight');
    assert.equal(cold.ruleset === 'swarm', door === 'Swarm');
    assert.deepEqual(await firstTick(opts, 2), cold);
  });
}
