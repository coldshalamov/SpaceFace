// The ?bigSwarm=1 key, carried into the production sim host before the new game boots, plans a light wave there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';
import { createBus } from '../src/core/eventBus.js';
import { CRUCIBLE_ARENA_ID, CRUCIBLE_DEFAULT_STARTER_ID, crucibleSetupFor, requestCrucibleRun } from '../src/ui/crucibleLaunch.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';

test('the launch flag survives the new-game boot in the sim', async (t) => {
  const bus = createBus();
  let opts = null;
  bus.on('game:new', (payload) => { opts = structuredClone(payload); });
  const setup = crucibleSetupFor({ starterId: CRUCIBLE_DEFAULT_STARTER_ID, arenaId: CRUCIBLE_ARENA_ID,
    ruleset: SWARM_RULESET, seed: 73311 });
  assert.ok(setup?.ok && requestCrucibleRun(bus, setup, SWARM_RULESET));
  const h = await bootSimHost({ seed: 73311, boot: { kind: 'swarm', opts,
    beforeCommands: [{ kind: 'settings', key: 'settings.gameplay.bigSwarmLaunch', value: true }] } });
  t.after(() => h.dispose());
  await h.send(0, { kind: 'busEmit', emit: 'run:draftPickRequested', payload: { offerId: null } });
  await h.enterFlight({ steps: 1 });
  const wave = h.registry.get('survivalWave');
  for (let i = 0; i < 300 && !wave._light; i++) {
    await new Promise((ok) => setImmediate(ok));
    await h.send(4);
  }
  assert.equal(h.state.settings.gameplay.lightSwarm, false);
  assert.ok(wave._light?.total > 0);
});
