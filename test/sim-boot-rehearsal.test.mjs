import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimTransitionHost } from '../src/testing/simTestHost.js';
import { createBus } from '../src/core/eventBus.js';
import { requestCrucibleRun, swarmPlaySetup } from '../src/ui/crucibleLaunch.js';

async function firstTick(opts, prepareCount) {
  const host = createSimTransitionHost({
    workerUrl: new URL('./fixtures/simBootWorker.mjs', import.meta.url), prepareCount,
  });
  try {
    await host.newGame(opts);
    const { stepsExecuted } = await host.step();
    assert.equal(stepsExecuted, 1);
    const { hash, starts, tick, subscriptions, bound, ruleset, mode } = await host.digest();
    assert.equal(tick, 1);
    assert.equal(starts, 1);
    assert.ok(subscriptions.includes('physics:impact') && subscriptions.includes('entity:killed'));
    assert.ok(bound.length > 0);
    return { hash, subscriptions, plants: bound.length, ruleset, mode };
  } finally {
    await host.dispose();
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
