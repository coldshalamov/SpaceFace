// META-01: a finished run keeps the Scrap it earned, once, and never touches the Adventure purse. Seed 4242.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import {
  emptyHangar,
  migrateHangar,
} from '../src/data/swarmHangar.js';
import { runScrapEarned } from '../src/data/swarmScrap.js';
import { MAGNET_RANGE, playerPickupMagnetRange } from '../src/systems/mining.js';
import { runSession } from '../src/systems/runSession.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import {
  CRUCIBLE_META_SCHEMA_VERSION,
  emptyCrucibleProfile,
  loadCrucibleMeta,
  parseCrucibleMeta,
  resetCrucibleMetaForTests,
  saveCrucibleMeta,
  settleCrucibleRun,
  useCrucibleMetaClock,
  useCrucibleMetaStorage,
} from '../src/systems/survivalRecords.js';
import { crucibleHullSetupFor, crucibleLaunchConfig } from '../src/ui/crucibleLaunch.js';
import { applySandboxSetup } from '../src/ui/sandbox/sandboxSetup.js';

const SEED = 4242;

function memoryStorage() {
  const map = new Map();
  return {
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(String(key), String(value)); },
    removeItem(key) { map.delete(key); },
  };
}

function resetMeta() {
  resetCrucibleMetaForTests();
  useCrucibleMetaClock(() => '2026-10-03T00:00:00.000Z');
}

function settle(storage, fields) {
  return settleCrucibleRun({
    result: {
      seed: SEED,
      arenaId: 'helios_core',
      wave: fields.wavesCleared,
      wavesCleared: fields.wavesCleared,
      credits: fields.credits,
      outcome: fields.outcome,
      runId: fields.runId,
      score: 0,
      kills: 0,
      xp: 0,
      picks: [],
    },
    run: {
      kind: 'survival',
      ruleset: 'swarm',
      seed: SEED,
      wave: fields.wavesCleared,
      telemetry: { ...fields.telemetry },
    },
    storage,
  });
}

function launchEasySwarm(t, storage) {
  resetMeta();
  useCrucibleMetaStorage(storage);
  const runtime = createAuthoritativeRuntime({ profileId: 'production', nodeSafeOnly: true, seed: SEED });
  t.after(() => { runtime.dispose(); resetCrucibleMetaForTests(); });
  const { state, bus } = runtime;
  state.mode = 'loading';
  state.ui.screenStack = [];
  const setup = crucibleHullSetupFor({ hullId: 'ship_hornet', seed: SEED, swarmStake: 'exhibition' }).value;
  const ships = runtime.getSystem('ships');
  ships.buyShip({ defId: setup.hullId, setActive: true, grant: true });
  state.playerId = runtime.spawn(makeShipEntitySpec(setup.hullId, {
    isPlayer: true, player: state.player, pos: { x: 0, z: 0 },
  })).id;
  const launch = applySandboxSetup({
    state, bus, registry: { get: name => runtime.getSystem(name) }, helpers: runtime.getHelpers(),
  }, crucibleLaunchConfig(setup, 'swarm', { openingLesson: false, swarmStake: 'exhibition' }));
  assert.equal(launch.ok, true);
  state.mode = 'flight';
  // Every Swarm run starts at zero Scrap (04_SWARM.md §5, release list 2026-11-19).
  assert.equal(state.run.credits, 0, 'no stake funds a run any more');
  // Run-only money (a pact's purse, a sell-back, opening funds) can be spent but never kept.
  bus.emit('run:awardRequested', { credits: 2400, reason: 'swarm:stake:exhibition' });
  assert.equal(state.run.credits, 2400);
  return { runtime, state, bus, ships, results: runtime.getSystem('survivalResults') };
}

test('a defeat right after launch keeps none of the opening funds', t => {
  const { bus, results } = launchEasySwarm(t, memoryStorage());
  bus.emit('player:death', {});
  const result = results.lastResult();
  assert.equal(result.outcome, 'defeat');
  assert.equal(result.credits, 2400, 'the results can still show the spendable run purse');
  assert.equal(result.scrapKept, 0);
  assert.equal(loadCrucibleMeta().scrap.earned, 0);
});

test('a fresh same-seed retry keeps what it earned at the same defeat tick', t => {
  const storage = memoryStorage();
  const first = launchEasySwarm(t, storage);
  first.bus.emit('player:death', {});
  const previousEnd = first.results.lastResult().endedAt;
  first.runtime.dispose();
  const retry = launchEasySwarm(t, storage);
  retry.bus.emit('run:awardRequested', { credits: 100, reason: 'crucible:wave1:chip' });
  retry.bus.emit('player:death', {});
  assert.deepEqual(retry.results.lastResult().endedAt, previousEnd);
  assert.equal(retry.results.lastResult().scrapKept, 100);
  assert.equal(loadCrucibleMeta().scrap.earned, 100);
});

function reachBench({ state, bus, runtime }) {
  for (const phase of ['loadout', 'arena_intro', 'wave_intro', 'active', 'cleanup', 'draft']) {
    if (state.run.phase !== phase) continue;
    if (phase === 'active') state.run.wave = 10;
    const nextPhase = { loadout: 'arena_intro', arena_intro: 'wave_intro', wave_intro: 'active',
      active: 'cleanup', cleanup: 'draft', draft: 'refit' }[phase];
    bus.emit('run:transitionRequested', { expectedPhase: phase, nextPhase });
  }
  assert.equal(state.run.phase, 'refit');
  return runtime.getSystem('survivalDraft');
}

function refuseHull(ships, draft, offer) {
  const grant = ships.buyShip;
  ships.buyShip = () => false;
  try { assert.equal(draft.resolvePick({ offerId: offer.id }), false); }
  finally { ships.buyShip = grant; }
  assert.match(draft.lastNotice(), /refunded/);
}

test('Bench purchases, resale and refunds earn nothing', t => {
  const h = launchEasySwarm(t, memoryStorage());
  const { state, bus, ships, results } = h;
  const draft = reachBench(h);
  const offer = draft.currentOffers().find(row => row.kind === 'hull' && row.available && row.price > 0);
  assert.ok(offer);
  refuseHull(ships, draft, offer);
  assert.equal(state.run.credits, 2400);
  assert.equal(draft.resolvePick({ offerId: offer.id }), true);
  assert.equal(state.run.credits, 2400 - offer.price);
  assert.ok(ships.fitModule({ slotIndex: 0, defId: 'wpn_autocannon_s', swarmGrant: true }));
  assert.equal(draft.refitSell({ slotIndex: 0 }), true);
  assert.ok(state.run.credits > 2400 - offer.price);
  assert.equal(runScrapEarned(state.run), 0);
  bus.emit('player:death', {});
  assert.equal(results.lastResult().scrapKept, 0);
  assert.equal(loadCrucibleMeta().scrap.earned, 0);
});

test('spending and refunds in the run leave the kept Scrap alone', t => {
  const h = launchEasySwarm(t, memoryStorage());
  const { state, bus, ships, results } = h;
  const draft = reachBench(h);
  const offer = draft.currentOffers().find(row => row.kind === 'hull' && row.available && row.price > 1);
  assert.ok(offer);
  bus.emit('run:awardRequested', { credits: 50, reason: 'crucible:wave1:chip' });
  const purse = state.run.credits;
  refuseHull(ships, draft, offer);
  assert.equal(state.run.credits, purse);
  assert.equal(draft.resolvePick({ offerId: offer.id }), true);
  bus.emit('run:spendRequested', { credits: state.run.credits, reason: 'equipment' });
  assert.equal(state.run.credits, 0);
  bus.emit('player:death', {});
  assert.equal(results.lastResult().scrapKept, 50, 'everything was spent and all of it is still kept');
  bus.emit('run:ended', { outcome: 'defeat', reason: 'player_death' });
  assert.equal(loadCrucibleMeta().scrap.earned, 50);
});

test('money that was never earned is never kept', t => {
  const h = launchEasySwarm(t, memoryStorage());
  const { state, bus } = h;
  for (const reason of ['swarm:sellBack', 'swarm:theft', 'kiln_wager', 'crucible:pact', 'swarm:checkpoint:w11',
    'crucible:purchaseRefund', 'swarm_floor:refund', 'circuit_repair_refund']) {
    const before = state.run.credits;
    bus.emit('run:awardRequested', { credits: 7, reason });
    assert.equal(state.run.credits, before + 7, reason);
    assert.equal(state.run.telemetry.scrapEarned, 0, reason);
  }
  for (const reason of ['kill', 'brood', 'wave_cleared', 'style_stipend', 'swarm:flourish', 'swarm:supplyPod', 'swarm:doubleScrapBonus']) {
    const before = state.run.telemetry.scrapEarned;
    bus.emit('run:awardRequested', { credits: 7, reason });
    assert.ok(state.run.telemetry.scrapEarned >= before + 7, reason);
  }
});

test('End run keeps everything earned and pays once across a reload', t => {
  const storage = memoryStorage();
  const h = launchEasySwarm(t, storage);
  const { state, bus, results } = h;
  reachBench(h);
  bus.emit('run:awardRequested', { credits: 50, reason: 'crucible:wave1:chip' });
  assert.equal(state.run.credits, 2450);

  const token = state.run.retireToken;
  bus.emit('run:retireRequested', { token });
  const receipt = results.lastResult();
  assert.equal(receipt.unranked, true);
  assert.equal(receipt.scrapKept, 50);
  assert.equal(receipt.scrapTotal, 50);
  bus.emit('run:retireRequested', { token });
  bus.emit('run:ended', { outcome: 'aborted', reason: 'player_retired' });
  const snapshot = JSON.parse(JSON.stringify({ result: receipt, run: state.run }));
  resetCrucibleMetaForTests();
  assert.equal(settleCrucibleRun({ ...snapshot, storage }), null, 'a reloaded receipt cannot pay again');
  assert.equal(loadCrucibleMeta(storage).scrap.earned, 50);
  assert.equal(loadCrucibleMeta(storage).history.length, 0, 'the run is still unranked');
});

test('a death keeps everything earned; a win or a walk-out keeps exactly half as much again', () => {
  resetMeta();
  const storage = memoryStorage();
  const keep = (outcome, fields) => settle(storage, {
    outcome, wavesCleared: 10, credits: 9, telemetry: { scrapEarned: 1001 }, runId: outcome + JSON.stringify(fields), ...fields,
  }).result.scrapKept;
  assert.equal(keep('defeat'), 1001);
  assert.equal(keep('death'), 1001);
  assert.equal(keep('victory'), 1502);
  assert.equal(keep('extracted'), 1502);
  assert.equal(keep('aborted'), 0, 'leaving for the menu pays nothing: the run is still there to resume');
  // Threats add up, and the best possible run keeps exactly twice what it earned.
  const threats = ['thick_pack', 'no_rerolls', 'draftless', 'fast_lane', 'armoured_elites'];
  const pay = (id, list) => keep('defeat', { runId: id, telemetry: { scrapEarned: 1000, threats: list } });
  assert.deepEqual(threats.map((id) => pay(id, [id])), [1120, 1050, 1100, 1100, 1130]);
  assert.equal(pay('all', threats), 1500);
  assert.equal(keep('victory', { runId: 'best', telemetry: { scrapEarned: 1000, threats: [...threats, 'thin_purse'] } }), 2000);
});

test('the same finished run pays once', () => {
  resetMeta();
  const storage = memoryStorage();
  const state = createGameState(SEED);
  state.player.credits = 4242;
  const first = settle(storage, {
    outcome: 'extracted',
    wavesCleared: 10,
    credits: 100,
    runId: 'same-run',
  });
  const second = settle(storage, {
    outcome: 'extracted',
    wavesCleared: 10,
    credits: 100,
    runId: 'same-run',
  });
  assert.equal(first.result.scrapKept, 150);
  assert.equal(second.result.scrapKept, 0);
  assert.equal(second.result.scrapTotal, 150);
  assert.equal(second.profile.scrap.earned, 150);
  assert.equal(second.profile.scrap.settled.includes('run:same-run'), true);
  assert.equal(state.player.credits, 4242);
});

test('the Adventure purse is untouched by a finished run', () => {
  resetMeta();
  const storage = memoryStorage();
  const state = createGameState(SEED);
  state.player.credits = 4242;
  const settled = settle(storage, {
    outcome: 'death',
    wavesCleared: 10,
    credits: 250,
    runId: 'wallet-stays',
  });
  assert.equal(settled.result.scrapKept, 250);
  assert.equal(state.player.credits, 4242);
});

test('migrateProfile at schema 1 keeps hangar', () => {
  const parsed = parseCrucibleMeta({
    schemaVersion: 1,
    unlocks: { keep: { at: 'yes' } },
    records: { byKey: {}, lifetime: { runs: 1, victories: 0, defeats: 1, aborted: 0, deepestWave: 4, bestScore: 10, bestKills: 1 } },
    history: [],
    hangar: {
      bounty: 42,
      ranks: { plating: 3, magnet: 1 },
      settledKeys: ['run:4242'],
      ownedHulls: ['ship_kestrel', 'raider_saucer'],
    },
  });
  assert.equal(parsed.schemaVersion, CRUCIBLE_META_SCHEMA_VERSION);
  assert.equal(parsed.unlocks.keep.at, 'yes');
  assert.equal(parsed.hangar.bounty, 42);
  assert.equal(parsed.hangar.ranks.plating, 3);
  assert.equal(parsed.hangar.ranks.magnet, 1);
  assert.deepEqual(parsed.hangar.settledKeys, ['run:4242']);
  assert.deepEqual(parsed.hangar.ownedHulls, ['ship_kestrel']);
  const fresh = emptyCrucibleProfile();
  assert.deepEqual(fresh.hangar, emptyHangar());
});

test('legacy magnet ranks leave the live pickup reach unchanged', () => {
  const hangar = migrateHangar({ ranks: { magnet: 2 } });
  const survival = {
    run: { kind: 'survival', telemetry: { hangar } },
    playerId: null,
    entities: null,
  };
  const adventure = {
    run: { kind: 'adventure', telemetry: { hangar } },
    playerId: null,
    entities: null,
  };
  const unranked = {
    run: { kind: 'survival', telemetry: { hangar: emptyHangar() } },
    playerId: null,
    entities: null,
  };
  assert.equal(playerPickupMagnetRange(survival), MAGNET_RANGE,
    'with the multiplier retired to 1, survival pickup range is the base range');
  assert.equal(playerPickupMagnetRange(adventure), MAGNET_RANGE);
  assert.equal(playerPickupMagnetRange(unranked), MAGNET_RANGE);
});

test('no Hangar purse reaches a run; a run funded another way keeps its own credits', () => {
  resetMeta();
  const storage = memoryStorage();
  useCrucibleMetaStorage(storage);
  const profile = emptyCrucibleProfile();
  profile.hangar = migrateHangar({ ranks: { war_chest: 2 } });
  assert.equal(saveCrucibleMeta(profile, storage), true);
  const state = createGameState(SEED);
  state.player.credits = 4242;
  const bus = createBus();
  const economy = [];
  const reasons = [];
  bus.on('economy:grantCredits', (payload) => economy.push(payload));
  bus.on('economy:chargeCredits', (payload) => economy.push(payload));
  bus.on('run:awarded', (payload) => reasons.push(payload && payload.reason));
  runSession.init({ state, bus });
  try {
    runSession.begin({ kind: 'survival', ruleset: 'swarm', seed: SEED });
    // Nothing carries power into a run (release list 2026-11-19): the War Chest rank stays on the
    // profile but never reaches the run, so the run opens at zero with no war-chest award.
    assert.equal(state.run.credits, 0);
    assert.deepEqual(state.run.telemetry.hangar, { ownedHulls: [] });
    assert.deepEqual(reasons, []);
    assert.equal(state.player.credits, 4242);
    assert.deepEqual(economy, []);

    state.run = createRunState();
    bus.on('run:started', () => {
      runSession.award({ credits: 40, reason: 'already_funded' });
    });
    runSession.begin({ kind: 'survival', ruleset: 'swarm', seed: SEED });
    assert.equal(state.run.credits, 40);
    assert.deepEqual(reasons, ['already_funded']);
    assert.equal(state.player.credits, 4242);
    assert.deepEqual(economy, []);
  } finally {
    runSession.destroy();
    resetCrucibleMetaForTests();
  }
});

test('a run saved before the update keeps what it could have taken home', () => {
  resetMeta();
  const storage = memoryStorage();
  const settled = settle(storage, {
    outcome: 'defeat', wavesCleared: 10, credits: 110, runId: 'old-run',
    telemetry: { nonBankableCredits: 30, securedBounty: 50 },
  });
  assert.equal(settled.result.scrapKept, 80 + 50, 'its purse less run-only money, plus what it had put aside');
});
