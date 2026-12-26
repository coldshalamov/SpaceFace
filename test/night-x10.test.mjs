// X10 — banking and rewards: one enumeration per transaction, once-only commits.
// Hand-derived expectations throughout: balances per case, grant order logs,
// enumeration counts, duplicate/retry/restart once-only assertions.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import {
  evaluateUnlocks,
  meetsUnlockCondition,
  availableOptions,
  isStarterAvailable,
  isModeAvailable,
} from '../src/systems/survivalUnlocks.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { survivalDraft, CRUCIBLE_PURCHASE_SPEND_REASON, SWARM_SERVICE_OFFER_KIND } from '../src/systems/survivalDraft.js';
import { buildRecoveryPlan } from '../src/combat/playerDefeat.js';
import { swarmBankEligible } from '../src/systems/swarmBank.js';

/** An array that counts how many times anything iterates it. */
class CountingArray extends Array {
  static get [Symbol.species]() { return Array; }
  constructor(...items) { super(...items); this.iterations = 0; }
  [Symbol.iterator]() { this.iterations++; return super[Symbol.iterator](); }
}

// ---------------------------------------------------------------- unlocks

test('evaluateUnlocks enumerates result.picks once for the whole catalog pass, grants the first met row only', () => {
  const picks = new CountingArray({ verb: 'Web' }, { verb: 'Tag' }, { verb: null }, { verb: 'Web' });
  const catalog = [];
  for (let i = 0; i < 12; i++) {
    catalog.push({ id: `u_pick_${i}`, earn: { kind: 'pick_and_waves', verb: i % 2 ? 'Tag' : 'Whip', minWaves: 5 }, grants: {} });
    catalog.push({ id: `u_waves_${i}`, earn: { kind: 'waves_cleared', min: 10 }, grants: {} });
  }
  const result = { wavesCleared: 10, deepestWave: 10, seed: 7, outcome: 'defeat', picks };
  const { unlocks, newly } = evaluateUnlocks({}, result, catalog);
  // Hand-derived: waves 10 clears every waves_cleared row; picks carry Tag (odd rows) but
  // never Whip (even rows). FND-PLAY-BETWEEN-RUNS: one thing opens per run, the earliest
  // met row in catalog order (u_pick_0 wants Whip, so u_waves_0 is first).
  assert.deepEqual(newly, ['u_waves_0']);
  assert.equal(picks.iterations, 1, 'the picks list is enumerated once per transaction, not once per unlock check');
  assert.deepEqual(unlocks.u_waves_0, { condition: 'waves_cleared', seed: 7, wavesCleared: 10, outcome: 'defeat' });
  assert.equal(unlocks.u_pick_1, undefined, 'a second met row waits for a later run');
});

test('evaluateUnlocks is once-only across a restart: the same result re-evaluated grants nothing', () => {
  const picks = new CountingArray({ verb: 'Web' });
  const catalog = [{ id: 'u_web', earn: { kind: 'pick_and_waves', verb: 'Web', minWaves: 5 }, grants: {} }];
  const result = { wavesCleared: 10, seed: 3, outcome: 'defeat', picks };
  const first = evaluateUnlocks({}, result, catalog);
  assert.deepEqual(first.newly, ['u_web']);
  const second = evaluateUnlocks({ unlocks: first.unlocks }, result, catalog);
  assert.deepEqual(second.newly, [], 'a restored profile never re-earns the same unlock');
  assert.deepEqual(second.unlocks, first.unlocks);
});

test('meetsUnlockCondition direct calls keep their exact answers', () => {
  assert.equal(meetsUnlockCondition({ kind: 'pick_and_waves', verb: 'Web', minWaves: 5 },
    { wavesCleared: 5, picks: [{ verb: 'Web' }] }), true);
  assert.equal(meetsUnlockCondition({ kind: 'pick_and_waves', verb: 'Web', minWaves: 5 },
    { wavesCleared: 4, picks: [{ verb: 'Web' }] }), false);
  assert.equal(meetsUnlockCondition({ kind: 'pick_and_waves', verb: 'Web', minWaves: 5 },
    { wavesCleared: 9, picks: [{ verb: 'Tag' }] }), false);
  assert.equal(meetsUnlockCondition({ kind: 'waves_cleared', min: 10 },
    { wavesCleared: 10, picks: [] }), true);
});

test('real catalog: a fresh pilot\'s first finished run opens the queue head; availability matches', () => {
  const profile = evaluateUnlocks({}, {
    wavesCleared: 10, deepestWave: 10, seed: 1, outcome: 'defeat', picks: [{ verb: 'Web' }],
  });
  // FND-PLAY-BETWEEN-RUNS: one thing per finished run, the between-runs queue first.
  assert.deepEqual(profile.newly, ['unlock_kit_web']);
  const restored = { unlocks: profile.unlocks };
  assert.equal(isStarterAvailable(restored, 'web_weaver'), true);
  assert.equal(isStarterAvailable(restored, 'massline_rig'), false);
  assert.equal(isStarterAvailable(restored, 'ricochet_runner'), true, 'default-unlocked row, never stored');
  assert.equal(isModeAvailable(restored, 'boss_circuit'), false, 'the boss circuit is deleted');
  assert.equal(isModeAvailable(restored, 'no_such_mode'), false);
  const options = availableOptions(restored);
  assert.deepEqual(options.starters, [
    'boomerang_bomb_run', 'energy_baseline', 'kinetic_baseline',
    'mirror_demonstrator', 'pinball_rush', 'ricochet_runner', 'veil_step', 'web_weaver',
  ]);
  assert.deepEqual(options.modes, []);
  assert.deepEqual(options.trials, []);
});

// ---------------------------------------------------------------- rewards

function rewardsWorld() {
  const state = createGameState(4242);
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4242 });
  Object.assign(state.run, { phase: 'active', wave: 2, arenaId: 'helios_core', arenaMutators: [] });
  state.playerId = 1;
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 6, data: {} };
  state.entities.set(1, player);
  state.entityList.push(player);
  state.stunts = { combo: { banks: [] } };
  const bus = createBus();
  const awards = [];
  bus.on('run:awardRequested', (p) => awards.push({ ...p }));
  survivalRewards.init({ state, bus, helpers: {}, registry: { get: () => null } });
  return { state, bus, awards, rewards: state.stunts.rewards };
}

test('duplicate stunt notifications pay each bank once; restart replays nothing', () => {
  const w = rewardsWorld();
  w.rewards.baseCash = 1000;
  w.state.stunts.combo.banks = [
    { bankId: 1, points: 50, acts: [{ name: 'Bank Shot' }, { name: 'Bank Shot' }, { name: 'Throw' }] },
    { bankId: 2, points: 30, acts: [] },
  ];
  w.bus.emit('stunt:trickDetected');
  // Hand-derived: bank1 50 (acts deduped in order), bank2 30, roundStyle 80;
  // stipend = min(floor(.02*80)=1, floor(.20*1000)=200) = 1.
  const expected = [
    { score: 50, reason: 'stunt_bank', wave: 2, bankActs: ['Bank Shot', 'Throw'] },
    { score: 30, reason: 'stunt_bank', wave: 2, bankActs: [] },
    { credits: 1, reason: 'style_stipend', wave: 2 },
  ];
  assert.deepEqual(w.awards, expected);
  assert.equal(w.rewards.roundStyle, 80);
  assert.equal(w.rewards.stipendPaid, 1);
  // The same banks announced again on the sibling channels: nothing pays twice.
  w.bus.emit('stunt:styleBanked');
  w.bus.emit('stunt:trickDetected');
  assert.deepEqual(w.awards, expected);
  // Restart: serialize/deserialize carries lastBankId + stipendPaid, still nothing.
  const saved = survivalRewards.serialize();
  survivalRewards.deserialize(saved);
  w.bus.emit('stunt:trickDetected');
  assert.deepEqual(w.awards, expected);
  assert.equal(w.state.stunts.rewards.roundStyle, 80);
  assert.equal(w.state.stunts.rewards.stipendPaid, 1);
});

test('wave-clear pays sweep then clear award exactly once; delayed sweep and retry pay zero', () => {
  const w = rewardsWorld();
  w.state.stunts.combo = undefined;
  survivalRewards._onWavePlanned({ plan: { ok: true, rewards: { xp: 40, credits: 0 } }, wave: 2 });
  const r = w.state.stunts.rewards;
  r.entitlements = {
    e1: { credits: 30, settled: false, wave: 2 },
    e2: { credits: 20, settled: true, wave: 2 },
  };
  r.waveTotalKills = 2;
  r.waveCreditedKills = 2;
  const payload = {
    wave: 2, runWave: 2, runToken: w.state.run.retireToken,
    completionKind: 'cohort', starved: false, admitted: 5, killed: 2,
  };
  survivalRewards._onWaveCleared(payload);
  // Hand-derived order: sweep settles e1 only (30; e2 already settled), then the clear
  // award: baseCredits = round(50 * wave2 * scale1) = 100, share 2/2 = 1, xp = plan 40.
  assert.deepEqual(w.awards, [
    { credits: 30, reason: 'sweep:round_clear', wave: 2 },
    { xp: 40, reason: 'wave_cleared', wave: 2, credits: 100 },
  ]);
  // Duplicate wave-end notification: the clearedWaves latch refuses it whole.
  survivalRewards._onWaveCleared(payload);
  assert.equal(w.awards.length, 2);
  // Delayed sweep landing after the clear: entitlements already settled, pays 0.
  assert.equal(survivalRewards.sweepChips('cleanup_retry'), 0);
  // Retry of a single settlement: already settled, pays 0.
  assert.equal(survivalRewards._settleEntitlement('e1', 'retry'), 0);
  assert.equal(w.awards.length, 2);
  // Restart with the settled ledger restored: sweep still pays 0, no resurrection.
  survivalRewards.deserialize(survivalRewards.serialize());
  assert.equal(survivalRewards.sweepChips(), 0);
  assert.equal(w.awards.length, 2);
});

test('unbound chip spawn binds the first free equal entitlement, reading the bound set once', () => {
  const w = rewardsWorld();
  const r = w.rewards;
  r.entitlements = {
    a: { credits: 10, settled: false, wave: 2 },
    b: { credits: 10, settled: false, wave: 2 },
    c: { credits: 15, settled: false, wave: 2 },
  };
  let ownKeysCalls = 0;
  r.chips = new Proxy({ p1: 'a' }, {
    ownKeys(target) { ownKeysCalls++; return Reflect.ownKeys(target); },
  });
  const entity = { id: 99, type: 'pickup', alive: true, data: { wallet: 'run', credits: 10 } };
  survivalRewards._onEntitySpawned({ entity });
  // Hand-derived: 'a' is already bound to chip p1, so the equal-value free row is 'b'.
  assert.equal(entity.data.entitlementId, 'b');
  assert.equal(r.chips['99'], 'b');
  assert.equal(ownKeysCalls, 1, 'the bound-entitlement set is built once, not once per candidate');
});

// ---------------------------------------------------------------- draft

test('one purchase transaction reads the armory shelf once', () => {
  const original = survivalDraft.currentOffers;
  let calls = 0;
  const offered = [{ id: 'offer_x', available: false, price: 25, unavailableReason: 'Save 25 more cr' }];
  survivalDraft.state = {
    run: { phase: 'draft' },
    player: { ownedShips: [{ defId: 'ship_kestrel', fittings: [null] }], activeShipIndex: 0, moduleInventory: [] },
    playerId: 1,
    entities: new Map([[1, { id: 1, hull: 5, hullMax: 10, armorHp: 0, armorMax: 0 }]]),
  };
  survivalDraft.bus = { emit: () => {}, on: () => () => {} };
  survivalDraft.registry = { get: () => null };
  survivalDraft._armoryGeneration = 1;
  survivalDraft._wave = 3;
  survivalDraft._preparationPending = null;
  survivalDraft._pendingPurchase = null;
  survivalDraft._pendingReroll = null;
  survivalDraft._preparationSequence = 0;
  survivalDraft._preparationReceipt = null;
  survivalDraft._trials = new Map();
  survivalDraft.currentOffers = () => { calls++; return offered; };
  try {
    assert.equal(survivalDraft._purchaseOffer('offer_x', null, offered), false);
    assert.equal(calls, 0, 'a shared snapshot is used as-is, never re-derived');
    assert.equal(survivalDraft._purchase('offer_x'), false);
    assert.equal(calls, 1, 'quote + purchase check share the one shelf read');
  } finally {
    survivalDraft.currentOffers = original;
  }
});

// f8fe38aaf0 ("Take the hand straight to the Bench... [FND:STRUCT-SWARM-ONE-BENCH]")
// deleted the stock-module purchase path (_fitStockOffer and the armory tests):
// the Bench now sells hulls and services only, and a module-kind pending can no
// longer arise from currentOffers(). The duplicate-receipt guard it pinned —
// _onSpent clears _pendingPurchase before resolving, so a replayed receipt
// refunds nothing — still protects refused hull/service purchases.
test('a duplicated spend receipt refunds once, not twice', () => {
  const emitted = [];
  survivalDraft.state = {
    run: { phase: 'draft' },
    player: { ownedShips: [{ defId: 'ship_kestrel', fittings: [null] }], activeShipIndex: 0 },
    playerId: 1,
    entities: new Map([[1, { id: 1, hull: 10, hullMax: 10, armorHp: 0, armorMax: 0 }]]),
  };
  survivalDraft.bus = { emit: (event, payload) => emitted.push({ event, payload }), on: () => () => {} };
  survivalDraft.registry = { get: () => null };
  survivalDraft._preparationPending = null;
  survivalDraft._trials = new Map();
  survivalDraft._wave = 3;
  // A hull_patch on an already-sound hull refuses after the charge, so the
  // wallet is refunded — once, however many times the receipt is replayed.
  survivalDraft._pendingPurchase = { id: 'offer_x', price: 25, kind: SWARM_SERVICE_OFFER_KIND, service: 'hull_patch' };
  const receipt = { reason: CRUCIBLE_PURCHASE_SPEND_REASON, credits: 25 };
  survivalDraft._onSpent(receipt);
  survivalDraft._onSpent(receipt);
  const refunds = emitted.filter((e) => e.event === 'run:awardRequested');
  assert.deepEqual(refunds, [
    { event: 'run:awardRequested', payload: { credits: 25, reason: 'crucible:purchaseRefund' } },
  ]);
  assert.equal(survivalDraft._pendingPurchase, null);
});

// ---------------------------------------------------------------- defeat cargo

test('buildRecoveryPlan walks the mission log once and prices each good exactly', () => {
  const active = new CountingArray(
    { status: 'active', type: 'cargo_delivery', params: { cmdtyId: 'cmdty_ore_iron', qty: 3 } },
    { status: 'active', type: 'salvage_retrieval', params: { cmdtyId: 'cmdty_ore_iron', qty: 2 } },
    { status: 'active', type: 'smuggling_run', params: { cmdtyId: 'cmdty_salvage_electronics', qty: 10 } },
    { status: 'completed', type: 'cargo_delivery', params: { cmdtyId: 'cmdty_ore_iron', qty: 9 } },
    { status: 'active', type: 'tender_haul', params: { cmdtyId: 'cmdty_ore_iron', qty: 9 } },
  );
  const state = {
    tick: 0, simTime: 0, playerId: 1,
    player: {
      credits: 100000,
      insurance: { rate: 0.6, deductibleCr: 500, insuredModules: false, lastStationId: 'station_helios' },
      ownedShips: [{ defId: 'ship_kestrel', fittings: [] }],
      activeShipIndex: 0,
      cargo: { items: { cmdty_ore_iron: 12, cmdty_salvage_electronics: 10, cmdty_water: 7 }, usedVolume: 0 },
      cargoPolicy: null, hints: {},
    },
    missions: { active },
    story: { persistentCargo: [] },
    world: {
      currentSectorId: 'sector_helios_prime',
      activeSector: { stations: [{ stationId: 'station_helios', pos: { x: 0, z: 0 } }] },
    },
    entities: new Map(), entityList: [],
  };
  const playerEntity = { data: { defId: 'ship_kestrel' }, pos: { x: 0, z: 0 }, cap: 10, capMax: 10 };
  const plan = buildRecoveryPlan(state, playerEntity);
  // Hand-derived (goods in sorted order; loss = floor(free/2), free = held - reserved):
  //   cmdty_ore_iron 12, reserved 3 + 2    -> free 7 -> 3   (completed + tender_haul excluded)
  //   cmdty_salvage_electronics 10, res. 10 -> free 0 -> no row
  //   cmdty_water 7, reserved 0            -> free 7 -> 3
  assert.deepEqual(plan.cargoLosses, [
    { commodityId: 'cmdty_ore_iron', qty: 3 },
    { commodityId: 'cmdty_water', qty: 3 },
  ]);
  assert.equal(plan.cargoLostQty, 6);
  // Enumeration: 1 pass for the reserved-freight map + 1 sellableCargoQuantity scan per
  // good (3 goods, inside cargoReservations) = 4. Per-good re-walks would make it 6.
  assert.equal(active.iterations, 4);
});

// ---------------------------------------------------------------- swarm bank

test('swarmBankEligible reads the plan once and keeps first-row family counts', () => {
  const run = { arenaId: 'helios_core', arenaMutators: [] };
  const plan = new CountingArray({ id: 'charger', count: 2 }, { id: 'spitter', count: 1 }, { id: 'dart', count: 9 });
  assert.equal(swarmBankEligible(run, 7, plan), true);
  assert.equal(plan.iterations, 1, 'one pass over the plan, not one find per family');
  // First row wins, exactly as find did:
  assert.equal(swarmBankEligible(run, 7, [{ id: 'charger', count: 1 }, { id: 'charger', count: 3 }, { id: 'spitter', count: 1 }]), false);
  assert.equal(swarmBankEligible(run, 7, [{ id: 'charger', count: 2 }, { id: 'charger', count: 0 }, { id: 'spitter', count: 1 }]), true);
  assert.equal(swarmBankEligible(run, 7, [{ id: 'spitter', count: 1 }]), false);
  assert.equal(swarmBankEligible(run, 6, [{ id: 'charger', count: 2 }, { id: 'spitter', count: 1 }]), false, 'wave 7 gate');
  assert.equal(swarmBankEligible({ ...run, arenaMutators: ['reef'] }, 7,
    [{ id: 'charger', count: 2 }, { id: 'spitter', count: 1 }]), false, 'mutator gate');
  assert.equal(swarmBankEligible({ ...run, arenaId: 'the_hive' }, 7,
    [{ id: 'charger', count: 2 }, { id: 'spitter', count: 1 }]), false, 'arena gate');
});
