import { createImpactHit } from '../src/combat/damage.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { crucibleHullSetupFor, crucibleLaunchConfig, launchSwarmDoor, swarmRunsStarted } from '../src/ui/crucibleLaunch.js';
import { applySandboxSetup, buildSandboxLaunchConfig } from '../src/ui/sandbox/sandboxSetup.js';
import { loadCrucibleMeta, saveCrucibleMeta, CRUCIBLE_META_STORAGE_KEY } from '../src/systems/survivalRecords.js';
import { difficultyDamageScale } from '../src/data/difficulty.js';
import { newPilotSwarmScale } from '../src/data/swarmFeelProfile.js';
import { noteSwarmPilotAction, swarmNewcomerIncomingScale } from '../src/systems/swarmSafety.js';

function launch({ runs, stake, scored = false, legacyRaw = null, adventure = false, configOverride = null, keepStorage = false } = {}) {
  const data = new Map();
  if (!keepStorage) {
    globalThis.localStorage = { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)), removeItem: k => data.delete(k) };
  }
  let migrated = null;
  if (keepStorage) {
    // Caller already staged storage (and may have launched through the door).
  } else if (legacyRaw) {
    data.set(CRUCIBLE_META_STORAGE_KEY, JSON.stringify(legacyRaw));
    migrated = loadCrucibleMeta();
  } else {
    const profile = loadCrucibleMeta();
    if (runs != null) profile.records.lifetime.runs = runs;
    saveCrucibleMeta(profile);
  }
  const runtime = createAuthoritativeRuntime({ profileId: 'production', nodeSafeOnly: true, seed: 4242 });
  const state = runtime.state;
  state.mode = 'loading'; state.ui.screenStack = [];
  const setup = crucibleHullSetupFor({ hullId: 'ship_hornet', seed: 4242 }).value;
  runtime.getSystem('ships').buyShip({ defId: setup.hullId, setActive: true, grant: true });
  const player = runtime.spawn(makeShipEntitySpec(setup.hullId, { isPlayer: true, player: state.player, pos: { x: 0, z: 0 } }));
  state.playerId = player.id;
  if (!adventure) {
    const config = configOverride || (scored
      ? buildSandboxLaunchConfig({}, { survivalSetup: setup, survivalRuleset: 'scored' })
      : crucibleLaunchConfig(setup, 'swarm', stake ? { swarmStake: stake } : {}));
    applySandboxSetup({ state, bus: runtime.bus, registry: { get: name => runtime.getSystem(name) }, helpers: runtime.getHelpers() }, config);
  }
  state.mode = 'flight';
  return { runtime, state, player, migrated };
}

function hitLoss(h) {
  h.player.shield = 100; h.player.shieldMax = 100;
  const hit = h.runtime.getSystem('combat').onHit(createImpactHit({ targetId: h.player.id, ownerId: 999, damage: 20, damageType: 'kinetic', pos: { x: 0, z: 0 } }));
  assert.equal(hit.ok, true);
  return 100 - h.player.shield;
}

function dispose(h) {
  h.runtime.dispose();
  delete globalThis.localStorage;
}

test('the real launch carries settled profile history into the round damage ramp', () => {
  const losses = [];
  for (const [runs, scales] of [[0, [0.65, 0.65, 0.8, 0.9, 1]], [1, [1, 1, 1, 1, 1]]]) {
    const h = launch({ runs });
    try {
      h.state.run.wave = 1;
      h.player.shield = 100; h.player.shieldMax = 100;
      const hit = h.runtime.getSystem('combat').onHit(createImpactHit({ targetId: h.player.id, ownerId: 999, damage: 20, damageType: 'kinetic', pos: { x: 0, z: 0 } }));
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
    const h = launch({ runs });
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

test('an old-shape save that already played gets no new-pilot ramp', () => {
  const veteran = launch({ runs: 1 });
  let baseline;
  try {
    veteran.state.run.wave = 1;
    baseline = hitLoss(veteran);
  } finally { dispose(veteran); }

  const h = launch({
    legacyRaw: { schemaVersion: 1, records: { lifetime: { deepestWave: 9, victories: 1 } } },
  });
  try {
    // The fixture is veteran-shaped only through the real migration: absent `runs`
    // defaults to 0, while deepest wave marks the save as already played.
    assert.equal(h.migrated.records.lifetime.runs, 0);
    assert.equal(h.migrated.records.lifetime.deepestWave, 9);
    assert.equal(swarmRunsStarted(h.migrated), 1);
    assert.notEqual(h.state.run.telemetry?.newPilot, true);
    h.state.run.wave = 1;
    const loss = hitLoss(h);
    assert.ok(Math.abs(loss / baseline - 1) < 1e-6, `old-save veteran loss ${loss} vs baseline ${baseline}`);
    for (let wave = 1; wave <= 5; wave++) {
      h.state.run.wave = wave;
      assert.equal(difficultyDamageScale(h.state, 999, h.player.id), 1);
      assert.equal(newPilotSwarmScale(h.state, 'damageTaken'), 1);
      assert.equal(newPilotSwarmScale(h.state, 'shieldRegenDelay'), 1);
    }
    const p = h.player;
    p.shieldMax = 100; p.shield = 50; p.shieldRegenRate = 10; p.shieldRegenDelay = 4; p.lastDamageT = 1;
    h.state.run.wave = 1;
    h.state.simTime = 4;
    h.runtime.getSystem('combat').update(0.1, h.state);
    assert.equal(p.shield, 50, 'no early shield recovery for the migrated veteran');
  } finally { dispose(h); }
});

test('a first Easy run takes the stronger newcomer ease once, never the product', () => {
  const measure = (runs) => {
    const h = launch({ runs, stake: 'exhibition' });
    try {
      h.state.run.phase = 'active';
      const losses = [], ramp = [], grace = [];
      for (let wave = 1; wave <= 5; wave++) {
        h.state.run.wave = wave;
        noteSwarmPilotAction(h.state);
        ramp.push(difficultyDamageScale(h.state, 999, h.player.id));
        grace.push(swarmNewcomerIncomingScale(h.state, { kind: 'weapon' }));
        losses.push(hitLoss(h));
      }
      return { losses, ramp, grace };
    } finally { dispose(h); }
  };
  const fresh = measure(0);
  const veteran = measure(1);
  assert.deepEqual(fresh.ramp, [0.65, 0.65, 0.8, 0.9, 1], 'the first-run ramp operands');
  assert.deepEqual(fresh.grace, [0.35, 0.55, 0.75, 1, 1], 'the Easy teaching-grace operands');
  assert.deepEqual(veteran.ramp, [1, 1, 1, 1, 1]);
  // min(ramp, grace) per round against the veteran Easy pilot: rounds 1-3 and 5 are
  // identical to the veteran (grace or nothing wins), round 4 keeps the ramp's 0.9.
  // The old stacking would read 0.65 against the veteran in round 1 (0.65 x 0.35).
  const expectedRatio = [1, 1, 1, 0.9, 1];
  for (let i = 0; i < 5; i++) {
    assert.ok(Math.abs(fresh.losses[i] / veteran.losses[i] - expectedRatio[i]) < 1e-6,
      `round ${i + 1}: fresh ${fresh.losses[i]} vs veteran ${veteran.losses[i]}`);
  }
});

test('a first door launch keeps the ramp after the launch itself counts the run', () => {
  const data = new Map();
  globalThis.localStorage = { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)), removeItem: k => data.delete(k) };
  const setup = crucibleHullSetupFor({ hullId: 'ship_hornet', seed: 4242 }).value;
  const config = crucibleLaunchConfig(setup, 'swarm');
  assert.equal(config.newPilot, true, 'stamped when the launch config is built');
  launchSwarmDoor({ emit() {} });
  assert.equal(swarmRunsStarted(), 1, 'the launch counted itself before the setup applies');
  const h = launch({ keepStorage: true, configOverride: config });
  try {
    assert.equal(h.state.run.telemetry?.newPilot, true);
    h.state.run.wave = 1;
    assert.equal(difficultyDamageScale(h.state, 999, h.player.id), 0.65);
  } finally { dispose(h); }
});

test('Adventure and scored survival stay at new-pilot scale 1', () => {
  const veteran = launch({ runs: 1 });
  let baseline;
  try {
    veteran.state.run.wave = 1;
    baseline = hitLoss(veteran);
  } finally { dispose(veteran); }

  const adventure = launch({ runs: 0, adventure: true });
  try {
    assert.equal(adventure.state.run.kind, 'adventure');
    assert.equal(newPilotSwarmScale(adventure.state, 'damageTaken'), 1);
    assert.equal(newPilotSwarmScale(adventure.state, 'shieldRegenDelay'), 1);
    const p = adventure.player;
    p.shieldMax = 100; p.shield = 50; p.shieldRegenRate = 10; p.shieldRegenDelay = 4; p.lastDamageT = 1;
    adventure.state.simTime = 4;
    adventure.runtime.getSystem('combat').update(0.1, adventure.state);
    assert.equal(p.shield, 50, 'no shortened shield delay outside Swarm');
  } finally { dispose(adventure); }

  const scored = launch({ runs: 0, scored: true });
  try {
    assert.equal(scored.state.run.ruleset, 'scored');
    for (let wave = 1; wave <= 3; wave++) {
      scored.state.run.wave = wave;
      assert.equal(newPilotSwarmScale(scored.state, 'damageTaken'), 1);
      assert.equal(newPilotSwarmScale(scored.state, 'shieldRegenDelay'), 1);
      assert.equal(difficultyDamageScale(scored.state, 999, scored.player.id), 1);
    }
    scored.state.run.wave = 1;
    noteSwarmPilotAction(scored.state);
    const loss = hitLoss(scored);
    assert.ok(Math.abs(loss / baseline - 1) < 1e-6, `scored fresh loss ${loss} vs baseline ${baseline}`);
    const p = scored.player;
    p.shieldMax = 100; p.shield = 50; p.shieldRegenRate = 10; p.shieldRegenDelay = 4; p.lastDamageT = 1;
    scored.state.simTime = 4;
    scored.runtime.getSystem('combat').update(0.1, scored.state);
    assert.equal(p.shield, 50, 'no shortened shield delay in scored survival');
  } finally { dispose(scored); }
});
