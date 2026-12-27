import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { missionOwnsReward } from '../src/combat/rewardEligibility.js';
import { cargo } from '../src/systems/cargo.js';
import { combat } from '../src/systems/combat.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { economy } from '../src/systems/economy.js';
import { lootShardItemsFor, lootShards } from '../src/systems/lootShards.js';
import { mining } from '../src/systems/mining.js';
import { missions } from '../src/systems/missions.js';
import {
  captureEntityRecord,
  createEmptyRecordsBag,
  deserializeRecordsBag,
  serializeRecordsBag,
  spawnSpecFromRecord,
  upsertRecord,
} from '../src/world/worldRecords.js';

const REWARD_TEST_SECTOR = 'sector_reward_test';

// A pilot kill leaves the beam-salvage wreck plus the hull plate(s) it sheds as physical
// pieces; reward exclusivity below is about credits, loot and pickups, not those pieces.
function wrecksOf(run) {
  return run.state.entityList.filter((entity) => entity.type === 'wreck');
}

function salvageWrecksOf(run) {
  return wrecksOf(run).filter((entity) => entity.data?.label === 'Salvage Wreck');
}

function bootRewardScenario({
  missionTarget = false,
  hostile = true,
  authoredReward = true,
  playerKill = true,
  preSpawnCount = 0,
  seed = 0x47a,
  stableIdentity = 'reward-target-alpha',
  targetType = 'ship',
  rewardMarker = null,
  deferKill = false,
  collisionRoute = false,
} = {}) {

  const sim = createSimulation({
    seed,
    systems: collisionRoute
      ? [physics, economy, missions, combat, lootShards, mining, cargo, collisionConsequences]
      : [economy, missions, combat, lootShards, mining, cargo],
  });
  const { state, bus, registry } = sim;
  state.mode = 'flight';

  const player = sim.spawn({
    type: 'ship', team: 0, factionId: 'faction_free', pos: { x: 0, z: 0 },
    hull: 100, hullMax: 100, data: { defId: 'ship_kestrel' },
  });
  state.playerId = player.id;
  registry.get('economy').newGame();
  state.player.credits = 0;

  for (let i = 0; i < preSpawnCount; i++) {
    sim.spawn({
      type: 'marker', pos: { x: -100 - i, z: 0 }, radius: 1, mass: 1,
      data: { kind: 'identity-offset', sequence: i },
    });
  }
  const killer = playerKill ? player : sim.spawn({
    type: 'ship', team: 1, factionId: 'faction_reach', pos: { x: 40, z: 0 },
    hull: 50, hullMax: 50, data: { shipClass: 'fighter', encounter: true },
  });

  const missionId = 'test_hunter_contract';
  const target = sim.spawn({
    type: targetType, team: hostile ? 1 : 2, factionId: 'faction_reach', pos: { x: 80, z: 0 },
    hull: 50, hullMax: 50,
    data: {
      shipClass: 'fighter',
      worldRecordId: stableIdentity,
      ...(hostile ? { encounter: true } : {}),
      ...(authoredReward ? {
        bountyCr: 120,
        lootTableId: 'test_contract_loot',
        loot: {
          creditsRange: [80, 80],
          guaranteed: [{ id: 'cmdty_ore', qtyRange: [1, 1] }],
          drops: [],
        },
      } : {}),
      ...(missionTarget ? {
        missionId,
        missionTag: missionId,
        missionPinned: true,
      } : {}),
      ...((rewardMarker && rewardMarker.data) || {}),
    },
    flags: { ...((rewardMarker && rewardMarker.flags) || {}) },
  });

  if (missionTarget) {
    state.missions.active.push({
      id: missionId,
      title: 'Bring In the Writ',
      type: 'bounty_hunt',
      status: 'active',
      targetEntityIds: [target.id],
      objectiveProgress: 0,
      objectiveTarget: 1,
      reward_cr: 500,
      collateral_cr: 0,
      riskTier: 1,
      factionId: null,
      params: {},
      clauses: [],
    });
  }

  const creditEvents = [];
  const lootDrops = [];
  const killedEvents = [];
  bus.on('credits:changed', (payload) => creditEvents.push(structuredClone(payload)));
  bus.on('loot:drop', (payload) => lootDrops.push(structuredClone(payload)));
  bus.on('entity:killed', (payload) => killedEvents.push(structuredClone(payload)));

  if (!deferKill) {
    registry.get('combat').kill(target, killer.id);
  }
  return { sim, state, bus, player, killer, target, creditEvents, lootDrops, killedEvents };
}

function rematerializeAuthoredRewardTarget(run) {
  const target = run.target;
  target.homeSectorId = REWARD_TEST_SECTOR;
  target.data.homeSectorId = REWARD_TEST_SECTOR;
  target.data.sectorId = REWARD_TEST_SECTOR;
  target.data.durable = true;
  const authored = {
    bountyCr: target.data.bountyCr,
    lootTableId: target.data.lootTableId,
    loot: structuredClone(target.data.loot),
  };
  const bag = createEmptyRecordsBag();
  const record = captureEntityRecord(target, {
    seed: run.state.meta.seed,
    sectorId: REWARD_TEST_SECTOR,
    tick: run.state.tick,
  });
  assert.ok(record);
  upsertRecord(bag, record);
  const saved = JSON.parse(JSON.stringify(serializeRecordsBag(bag)));
  const loaded = deserializeRecordsBag(saved);
  const spec = spawnSpecFromRecord(loaded.byId[record.recordId]);
  assert.ok(spec);
  // Test-only loot table data is not in the authored enemy catalog that production rematerialization
  // rehydrates from, so restore that authored payload while retaining the saved durable identity.
  Object.assign(spec.data, authored);
  target.alive = false;
  return run.sim.spawn(spec);
}

test('contract target settles once through missions without generic bounty or loot', () => {
  const run = bootRewardScenario({ missionTarget: true });

  assert.equal(run.state.player.credits, 500);
  assert.deepEqual(run.creditEvents.map((event) => event.reason), ['mission:test_hunter_contract']);
  assert.equal(run.killedEvents[0]?.bountyCr, 0,
    'generic bounty presentation is also reserved for the mission owner');
  assert.equal(run.lootDrops.length, 0);
  assert.equal(run.state.entityList.some((entity) => entity.type === 'pickup'), false);
  assert.equal(salvageWrecksOf(run).length, 1,
    'the beam-salvage wreck remains the post-kill salvage path');
  assert.equal(wrecksOf(run).length, 2, 'a pilot kill also sheds its hull plate');
  assert.equal(run.state.missions.active.length, 0);
  assert.equal(run.state.missions.completedLog[0]?.success, 1);
  run.sim.dispose();
});

test('every durable mission marker reserves both authored loot and shards for missions', () => {
  const cases = [
    ['missionId', { data: { missionId: 'reserved-by-id' } }],
    ['missionTag', { data: { missionTag: 'reserved-by-tag' } }],
    ['data.missionPinned', { data: { missionPinned: true } }],
    ['flags.missionPinned', { flags: { missionPinned: true } }],
  ];
  for (const [label, rewardMarker] of cases) {
    const run = bootRewardScenario({
      rewardMarker,
      stableIdentity: `reward-marker-${label}`,
    });
    assert.equal(missionOwnsReward(run.target), true, label);
    assert.equal(run.killedEvents[0]?.bountyCr, 0, `${label} suppresses generic bounty presentation`);
    assert.deepEqual(run.creditEvents, [], `${label} excludes generic credits`);
    assert.deepEqual(run.lootDrops, [], `${label} excludes authored drops and shards`);
    assert.equal(run.state.entityList.some((entity) => entity.type === 'pickup'), false, label);
    assert.equal(salvageWrecksOf(run).length, 1,
      `${label} leaves ordinary wreck salvage intact`);
    assert.equal(wrecksOf(run).length, 2, `${label} also sheds its hull plate`);
    run.sim.dispose();
  }
});

test('pinned-only mission ownership survives saved world-record rematerialization', () => {
  const run = bootRewardScenario({
    rewardMarker: { data: { missionPinned: true } },
    stableIdentity: 'reward-pinned-only-rematerialized',
    deferKill: true,
  });
  const rematerialized = rematerializeAuthoredRewardTarget(run);
  assert.equal(rematerialized.data.missionId, null);
  assert.equal(rematerialized.data.missionTag, null);
  assert.equal(rematerialized.data.missionPinned, true);
  assert.equal(missionOwnsReward(rematerialized), true);

  run.bus.emit('save:loaded', { slot: 'reward-test' });
  run.sim.registry.get('combat').kill(rematerialized, run.player.id);

  assert.equal(run.killedEvents[0]?.bountyCr, 0);
  assert.deepEqual(run.creditEvents, []);
  assert.deepEqual(run.lootDrops, []);
  assert.equal(run.state.entityList.some((entity) => entity.type === 'pickup'), false);
  assert.equal(salvageWrecksOf(run).length, 1);
  assert.equal(wrecksOf(run).length, 2, 'the rematerialized pilot kill also sheds its hull plate');
  run.sim.dispose();
});

test('an ambient hostile pays one fee regardless of authored loot or remapped entity id', () => {
  const run = bootRewardScenario({ missionTarget: false });
  const repeat = bootRewardScenario({ missionTarget: false, preSpawnCount: 3, authoredReward: false });
  assert.equal(run.killedEvents[0]?.bountyCr, 0);
  assert.equal(run.creditEvents.length, 1);
  const [fee] = run.creditEvents;
  assert.equal(fee.reason, 'kill:recovery');
  assert.ok(fee.delta > 100 && fee.delta < 220);
  assert.equal(run.state.player.credits, fee.delta);
  assert.deepEqual(run.creditEvents, repeat.creditEvents);
  assert.deepEqual(run.lootDrops, []);
  assert.equal(run.state.entityList.some(e => e.type === 'pickup'), false);
  assert.equal(salvageWrecksOf(run).length, 1,
    'recovery pay preserves beam salvage');
  assert.equal(wrecksOf(run).length, 2, 'the shed hull plate is the only other wreck');

  run.sim.runTicks(36);
  assert.equal(run.creditEvents.length, 1, 'no second payment on a delayed collect or sweep');
  run.sim.dispose();
  repeat.sim.dispose();
});

test('dynamic Rapier craft contact death earns the same automatic recovery fee', async (t) => {
  const run = bootRewardScenario({
    collisionRoute: true,
    deferKill: true,
    hostile: true,
    authoredReward: false,
    stableIdentity: 'reward-contact-hostile',
  });
  Object.assign(run.player, { pos: { x: -8, z: 0 }, vel: { x: 120, z: 0 }, radius: 10, mass: 20 });
  Object.assign(run.target, { pos: { x: 8, z: 0 }, vel: { x: 0, z: 0 }, radius: 10, mass: 20,
    hull: 1, hullMax: 1, shield: 0, shieldMax: 0, armorHp: 0, armorMax: 0 });
  assert.equal(await run.sim.registry.get('physics').prepareBackend(run.state), true);
  for (let i = 0; i < 8 && run.killedEvents.length === 0; i++) run.sim.step();

  assert.equal(run.killedEvents.length, 1, 'collision consequence crosses combat death once');
  assert.equal(run.killedEvents[0].killerId, run.player.id,
    'pre-contact player approach survives through the death receipt');
  assert.deepEqual(run.creditEvents.map(e => e.reason), ['kill:recovery']);
  assert.ok(run.creditEvents[0].delta > 0);
  assert.deepEqual(run.lootDrops, []);
  const wrecks = run.state.entityList.filter((entity) => entity.type === 'wreck');
  assert.equal(wrecks.filter((entity) => !entity.data.hullPlate).length, 1,
    'a small ship you ram yourself leaves one whole wreck; only a throw parts it');
  run.sim.dispose();
});

test('stateless shard rolls follow current New Game seed and replay durable identity after load', () => {
  const original = {
    id: 71, type: 'ship', data: { worldRecordId: 'reward-durable-victim' },
  };
  const rematerialized = {
    id: 9071, type: 'ship', data: { worldRecordId: 'reward-durable-victim' },
  };
  assert.deepEqual(lootShardItemsFor(0x47a, original), lootShardItemsFor(0x47a, rematerialized),
    'save/load entity-id remaps preserve the reward roll through durable identity');
  assert.deepEqual(
    lootShardItemsFor(0x47a, { ...original, type: 'drone' }),
    lootShardItemsFor(0x47a, rematerialized),
    'durable identity survives world-record subtype normalization as well as live-id remapping',
  );
  assert.notDeepEqual(lootShardItemsFor(0x47a, original), lootShardItemsFor(0x47b, original),
    'a different run seed changes the per-victim roll');

  const run = bootRewardScenario({
    authoredReward: false,
    seed: 0x47a,
    stableIdentity: 'reward-durable-victim',
  });
  const nextSeed = 0x47b;
  run.state.meta.seed = nextSeed;
  run.bus.emit('game:newGame', { seed: nextSeed });
  const newRunVictim = run.sim.spawn({
    type: 'ship', team: 1, factionId: 'faction_reach', pos: { x: 90, z: 0 },
    hull: 50, hullMax: 50,
    data: {
      worldRecordId: 'reward-durable-victim',
      shipClass: 'fighter',
      encounter: true,
    },
  });
  run.sim.registry.get('combat').kill(newRunVictim, run.player.id);
  const fee = run.creditEvents.at(-1).delta;
  assert.notEqual(fee, run.creditEvents[0].delta, 'new games immediately use the current seed');

  run.bus.emit('save:loaded', { slot: 'reward-test' });
  const loadedVictim = run.sim.spawn({
    type: 'ship', team: 1, factionId: 'faction_reach', pos: { x: 100, z: 0 },
    hull: 50, hullMax: 50,
    data: {
      worldRecordId: 'reward-durable-victim',
      shipClass: 'fighter',
      encounter: true,
    },
  });
  run.sim.registry.get('combat').kill(loadedVictim, run.player.id);
  assert.equal(run.creditEvents.at(-1).delta, fee, 'the same durable identity and seed replay the fee');
  assert.equal(run.creditEvents.filter(e => e.reason === 'kill:recovery').length, 3);
  run.sim.dispose();
});

test('authored money follows the current seed and durable identity without granting rolled equipment', () => {
  const boot = (seed, deferKill = false) => bootRewardScenario({
    seed, deferKill, hostile: false, stableIdentity: 'authored-reward-durable-victim',
    rewardMarker: { data: { loot: {
      creditsRange: [20, 475],
      guaranteed: [{ id: 'wpn_autocannon_s', qtyRange: [1, 1] }, { id: 'cmdty_ore', qtyRange: [3, 3] }],
    } } },
  });
  const originalSeed = 0x47a, nextSeed = 0x47b;
  const original = boot(originalSeed);
  const freshNext = boot(nextSeed);
  const changed = boot(originalSeed, true);
  changed.state.meta.seed = nextSeed;
  changed.bus.emit('game:newGame', { seed: nextSeed });
  changed.state.player.credits = 0;
  changed.creditEvents.length = 0;
  changed.sim.registry.get('combat').kill(changed.target, changed.player.id);

  const amounts = run => run.creditEvents.filter(e => e.reason === 'loot').map(e => e.delta);
  assert.equal(amounts(changed).length, 1);
  assert.deepEqual(amounts(changed), amounts(freshNext));
  assert.notDeepEqual(amounts(changed), amounts(original));

  const loaded = boot(nextSeed, true);
  const decoy = loaded.sim.spawn({
    type: 'ship', team: 2, factionId: 'faction_reach', pos: { x: -120, z: 0 },
    hull: 20, hullMax: 20,
    data: {
      shipClass: 'fighter', worldRecordId: 'authored-reward-decoy',
      bountyCr: 1, lootTableId: 'test_contract_loot',
      loot: {
        creditsRange: [1, 9],
        guaranteed: [{ id: 'cmdty_ore', qtyRange: [1, 3] }],
        drops: [],
      },
    },
  });
  loaded.sim.registry.get('combat').kill(decoy, loaded.player.id);
  const rematerialized = rematerializeAuthoredRewardTarget(loaded);
  assert.notEqual(rematerialized.id, loaded.target.id);
  loaded.bus.emit('save:loaded', { slot: 'reward-test' });
  loaded.sim.registry.get('combat').kill(rematerialized, loaded.player.id);
  assert.deepEqual(amounts(loaded).slice(-1), amounts(freshNext));
  assert.equal(amounts(loaded).length, 2);
  for (const run of [original, freshNext, changed, loaded]) {
    assert.deepEqual(run.lootDrops, []);
    assert.equal(run.state.entityList.some(e => e.type === 'pickup'), false);
  }

  original.sim.dispose();
  freshNext.sim.dispose();
  changed.sim.dispose();
  loaded.sim.dispose();
});

test('neutral player kill never receives the hostile shard burst', () => {
  const run = bootRewardScenario({ hostile: false, authoredReward: false });

  assert.equal(run.state.player.credits, 0);
  assert.deepEqual(run.creditEvents, []);
  assert.deepEqual(run.lootDrops, []);
  assert.equal(run.state.entityList.some((entity) => entity.type === 'pickup'), false);
  assert.equal(salvageWrecksOf(run).length, 1,
    'neutral destruction still leaves the existing beam-salvage wreck');
  assert.equal(wrecksOf(run).length, 2, 'a pilot kill also sheds its hull plate');
  run.sim.dispose();
});

test('non-player kills publish a deterministic zero-credit receipt without player reward leakage', () => {
  const run = bootRewardScenario({ playerKill: false, authoredReward: true });
  const repeat = bootRewardScenario({
    playerKill: false,
    authoredReward: true,
    preSpawnCount: 3,
  });

  assert.equal(run.target.data.bountyCr, 120, 'the killed NPC carried authored credits and loot');
  assert.ok(run.target.data.loot, 'the regression exercises the authored loot path');
  assert.deepEqual(run.creditEvents, []);
  assert.equal(run.lootDrops.length, 1, 'ambient observers retain the shipped world receipt');
  assert.equal(run.lootDrops[0].credits, 0, 'the NPC receipt cannot expose player credits');
  assert.deepEqual(run.lootDrops[0].items, [{ id: 'cmdty_ore', qty: 1 }]);
  assert.deepEqual(run.lootDrops, repeat.lootDrops,
    'the receipt follows durable victim identity instead of a mutable combat RNG cursor');
  assert.equal(run.state.entityList.some((entity) => entity.type === 'pickup'), false);
  assert.equal(repeat.state.entityList.some((entity) => entity.type === 'pickup'), false,
    'receipt metadata cannot materialize player-collectible cargo');
  assert.equal(run.state.entityList.filter((entity) => entity.type === 'wreck').length, 1,
    'the existing ship-wreck salvage path is independent of shard eligibility');
  run.sim.dispose();
  repeat.sim.dispose();
});

test('a hostile station pays its bounty once without a shard burst', () => {
  const run = bootRewardScenario({ targetType: 'station', authoredReward: false,
    rewardMarker: { data: { baseKind: 'pirate_base', bountyCr: 520 } } });
  assert.equal(run.killedEvents[0]?.targetHostileToPlayer, true);
  assert.equal(run.killedEvents[0]?.bountyCr, 520);
  assert.equal(run.state.player.credits, 520);
  assert.equal(run.creditEvents.length, 1);
  assert.deepEqual(run.lootDrops, []);
  run.sim.dispose();
});

test('hostile drones pay recovery directly without adding ship wrecks', () => {
  const run = bootRewardScenario({ targetType: 'drone' });
  assert.equal(run.killedEvents[0]?.bountyCr, 0);
  assert.equal(run.creditEvents.length, 1);
  assert.equal(run.creditEvents[0].reason, 'kill:recovery');
  assert.ok(run.creditEvents[0].delta > 0);
  assert.deepEqual(run.lootDrops, []);
  assert.equal(run.state.entityList.some(e => e.type === 'pickup'), false);
  assert.equal(run.state.entityList.filter((entity) => entity.type === 'wreck').length, 0,
    'drone rewards do not broaden the ship-only beam-salvage wreck owner');
  run.sim.dispose();
});
