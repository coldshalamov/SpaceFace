import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { crucibleHullSetupFor, crucibleLaunchConfig } from '../src/ui/crucibleLaunch.js';
import { applySandboxSetup } from '../src/ui/sandbox/sandboxSetup.js';
import { loadCrucibleMeta, saveCrucibleMeta } from '../src/systems/survivalRecords.js';
import { difficultyDamageScale } from '../src/data/difficulty.js';

function launch(runs, ruleset = 'swarm') {
  const data = new Map();
  globalThis.localStorage = { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)), removeItem: k => data.delete(k) };
  const profile = loadCrucibleMeta(); profile.records.lifetime.runs = runs; saveCrucibleMeta(profile);
  const runtime = createAuthoritativeRuntime({ profileId: 'production', nodeSafeOnly: true, seed: 4242 });
  const state = runtime.state;
  state.mode = 'loading'; state.ui.screenStack = [];
  const setup = crucibleHullSetupFor({ hullId: 'ship_hornet', seed: 4242 }).value;
  runtime.getSystem('ships').buyShip({ defId: setup.hullId, setActive: true, grant: true });
  const player = runtime.spawn(makeShipEntitySpec(setup.hullId, { isPlayer: true, player: state.player, pos: { x: 0, z: 0 } }));
  state.playerId = player.id;
  applySandboxSetup({ state, bus: runtime.bus, registry: { get: name => runtime.getSystem(name) }, helpers: runtime.getHelpers() }, crucibleLaunchConfig(setup, ruleset));
  state.mode = 'flight';
  return { runtime, state, player };
}

test('the real launch carries settled profile history into the round damage ramp', () => {
  const losses = [];
  for (const [runs, scales] of [[0, [0.65, 0.65, 0.8, 0.9, 1]], [1, [1, 1, 1, 1, 1]]]) {
    const h = launch(runs);
    try {
      h.state.run.wave = 1;
      h.player.shield = 100; h.player.shieldMax = 100;
      const hit = h.runtime.getSystem('combat').onHit({ targetId: h.player.id, ownerId: 999, damage: 20, damageType: 'kinetic', pos: { x: 0, z: 0 } });
      assert.equal(hit.ok, true);
      losses.push(100 - h.player.shield);
      for (let wave = 1; wave <= 5; wave++) {
        h.state.run.wave = wave;
        assert.equal(difficultyDamageScale(h.state, 999, h.player.id), scales[wave - 1]);
        assert.equal(difficultyDamageScale(h.state, h.player.id, 999), 1);
      }
    } finally { h.runtime.dispose(); delete globalThis.localStorage; }
  }
  assert.ok(losses[1] > 0);
  assert.ok(Math.abs(losses[0] / losses[1] - 0.65) < 1e-6);
});

test('the launched first pilot recovers shields earlier, returning pilots and other ships do not', () => {
  for (const runs of [0, 1]) {
    const h = launch(runs);
    try {
      h.state.run.wave = 1;
      const p = h.player;
      p.shieldMax = 100; p.shield = 50; p.shieldRegenRate = 10; p.shieldRegenDelay = 4; p.lastDamageT = 1;
      h.state.simTime = 4;
      h.runtime.getSystem('combat').update(0.1, h.state);
      assert.equal(p.shield, runs === 0 ? 51 : 50);
    } finally { h.runtime.dispose(); delete globalThis.localStorage; }
  }
});
