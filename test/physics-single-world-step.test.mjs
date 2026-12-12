import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { installRealmFs } from '../src/sim/runtime/simRealm.js';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';

test('the production simulation host calls Rapier world.step once per fixed tick', async () => {
  installRealmFs({ readFileSync, resolve });
  const sim = createSimHost();
  try {
    await sim.init({ profile: 'production', seed: 4242, viewport: { w: 1280, h: 720 } });
    await sim.tick({ steps: 0, commands: [{ t: 'rpc', seq: 1, p: {
      id: 'boot', op: 'newGameBoot', payload: { opts: { seed: 4242 } },
    } }] });
    await sim.tick({ steps: 2, commands: [
      { t: 'settings', seq: 2, p: { path: 'timeScale', value: 1 } },
      { t: 'mode', seq: 3, p: { mode: 'flight' } },
    ] });
    const world = sim.host.registry.get('physics')._sg02.world;
    const step = world.step;
    let solves = 0;
    world.step = function (...args) {
      solves++;
      return step.apply(this, args);
    };
    for (let i = 1; i <= 4; i++) {
      const tick = sim.host.state.tick;
      await sim.tick({ steps: 1, commands: [] });
      assert.equal(sim.host.state.tick, tick + 1);
      assert.equal(solves, i);
    }
  } finally {
    sim.shutdown();
  }
});
