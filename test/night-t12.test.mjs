// T12 (NIGHT-2 20261219T000100Z, card LIFE-W7) — a completed Swarm result settles
// exactly once across duplicate end notifications, a failed profile write + retry,
// and an immediate same-seed Again. Reward values and record schema are pinned
// byte-identical to the pre-fix derivation (test v).
//
// DERIVED BEFORE-BEHAVIOUR (traces on the pre-fix code):
// - Settlement entry: survivalResults._publish (bus run:ended / victory transition)
//   calls settleCrucibleRun inside a try/catch that swallowed failure. Guard was
//   slot-only: `_result && _resultEnded && phase terminal` — a publish that ran
//   while the run was still live (raw receipt) was NOT locked, so the real end
//   re-entered settle; the records layer refused the second purse only when a
//   runId existed (ordinal/token), and applyBank never spent the settle key for
//   zero-fraction (aborted) endings, so those re-filed history/lifetime/daily.
// - Failed write: saveCrucibleMeta false -> settleCrucibleRun null -> swallowed.
//   The terminal lock then blocked every duplicate receipt, so no retry seam
//   existed and the purse/record were lost. survivalRun cleared the resume slot
//   unconditionally on the same fan-out (its clear ran after results', init
//   ranks 50 < 190 in schedule.js), taking the checkpoint with the settlement.
// - Identity: result carried no id. Durable identity was hangarBankInput.runId
//   (explicit runId, else swarm-purse:<ordinal>:<deep> minted per begin, else
//   null -> content key seed:endedAt:wave:outcome). Non-Swarm runs and manual
//   harnesses had null: a same-seed Again at the same end tick collided with the
//   settled content key and its bank read as a duplicate. _onRunEnded ignored
//   payload.runToken, so a stale duplicate after Again settled the NEW run.
// - Credits literals (unchanged): bankFraction (swarmHangar.js) death/defeat
//   0.5, victory 1, extracted-after-boss 1 (SWARM_BOSS_EVERY=5), else 0.5;
//   banked = secured + floor(credits * fraction). 250 defeat -> 125; 100
//   extracted-after-boss -> 100. Medals: ladder zone 0 cleared at wavesCleared
//   5 (SWARM_BOSS_FIRST=5), chain target 12+(0*6)=12 — flawless+chain = 3 stars,
//   checkpoint zone 1 startWave 11 purse 0 (swarmLadder.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalResults } from '../src/systems/survivalResults.js';
import { survivalRun } from '../src/systems/survivalRun.js';
import {
  CRUCIBLE_META_STORAGE_KEY,
  clearSwarmResume,
  loadCrucibleMeta,
  pendingCrucibleSettlement,
  resetCrucibleMetaForTests,
  settleCrucibleRun,
  swarmResumeFor,
  useCrucibleMetaClock,
  useCrucibleMetaStorage,
  writeSwarmResume,
} from '../src/systems/survivalRecords.js';
import { swarmLadderStarTotal } from '../src/data/swarmLadder.js';

const SEED = 4242;
const ARENA = 'helios_core';
const DEATH_TICK = 7200;
const DEATH_TIME = 120;

const DEATH_RECEIPT = Object.freeze({
  attacker: 'Reaver Corsair',
  faction: 'Crimson Reach',
  weapon: 'Heavy Autocannon M',
  direction: 'behind',
  dominantLayer: 'hull',
  cause: 'Destroyed by Reaver Corsair',
  fatalSummary: 'Autocannon burst through the hull',
  vitalsPct: { shield: 0, armor: 0, hull: 0 },
});

function memoryStorage() {
  const map = new Map();
  const storage = {
    failMetaWrites: false,
    metaWrites: 0,
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) {
      if (key === CRUCIBLE_META_STORAGE_KEY) storage.metaWrites += 1;
      if (storage.failMetaWrites && key === CRUCIBLE_META_STORAGE_KEY) {
        throw new Error('profile storage unavailable');
      }
      map.set(String(key), String(value));
    },
    removeItem(key) { map.delete(key); },
  };
  return storage;
}

function writeCheckpointSlot(storage) {
  assert.equal(writeSwarmResume({
    wave: 2, seed: SEED, arenaId: ARENA, ruleset: 'swarm',
    ship: { defId: 'ship_kestrel', loadout: [] }, run: { wave: 1 },
  }, storage), true);
}

function boot(storage) {
  resetCrucibleMetaForTests();
  useCrucibleMetaStorage(storage);
  useCrucibleMetaClock(() => '2026-10-03T00:00:00.000Z');
  const state = createGameState(SEED);
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    off: raw.off.bind(raw),
    once: raw.once.bind(raw),
    emit(event, payload) {
      emitted.push({ event, payload });
      raw.emit(event, payload);
    },
  };
  const player = { id: 1, alive: true, pos: { x: 0, z: 0 }, type: 'ship' };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;
  state.nextEntityId = 2;
  // Production subscription order (schedule init ranks: runSession core,
  // survivalResults 50, survivalRun 190) — the checkpoint gate depends on it.
  runSession.init({ state, bus, helpers: {} });
  survivalResults.init({ state, bus, helpers: {} });
  survivalRun.init({ state, bus, helpers: {} });
  return { state, bus, emitted };
}

function teardown() {
  survivalRun.destroy();
  survivalResults.destroy();
  runSession.destroy();
  resetCrucibleMetaForTests();
}

function beginActive(h) {
  h.bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: SEED, arenaId: ARENA });
  let from = 'loadout';
  for (const next of ['arena_intro', 'wave_intro', 'active']) {
    h.bus.emit('run:transitionRequested', { expectedPhase: from, nextPhase: next, reason: 't', tick: 0 });
    from = next;
  }
  assert.equal(h.state.run.phase, 'active');
}

function dieAt(h, tick = DEATH_TICK, simTime = DEATH_TIME) {
  h.state.tick = tick;
  h.state.simTime = simTime;
  h.bus.emit('player:death', { ...DEATH_RECEIPT, tick, simTime });
}

function openPlate(h) {
  h.state.tick += 300;
  h.state.simTime += 2;
  survivalResults.update();
}

const resultsReady = (h) => h.emitted.filter((e) => e.event === 'run:resultsReady');

test('T12(i) same result twice: credits, record and plate land exactly once', () => {
  const storage = memoryStorage();
  const h = boot(storage);
  try {
    beginActive(h);
    h.bus.emit('run:awardRequested', { credits: 250, xp: 0, score: 0 });
    writeCheckpointSlot(storage);
    dieAt(h);

    const first = survivalResults.lastResult();
    assert.ok(first, 'the death published a result');
    assert.equal(first.bankedBounty, 125, 'defeat banks floor(250 * 0.5)');
    const firstRevision = survivalResults.resultRevision();
    let profile = loadCrucibleMeta(storage);
    assert.equal(profile.hangar.bounty, 125);
    assert.equal(profile.history.length, 1);
    assert.equal(profile.records.lifetime.runs, 1);
    assert.equal(swarmResumeFor(profile, storage), null,
      'checkpoint released only after the durable settlement');

    // Duplicate end notifications: a second raw run:ended, a second death
    // receipt (re-emits run:endRequested into runSession's phase guard), and
    // extra plate ticks.
    const token = h.state.run.retireToken;
    h.bus.emit('run:ended', { outcome: 'defeat', reason: 'player_death', runToken: token });
    h.bus.emit('player:death', { ...DEATH_RECEIPT, tick: DEATH_TICK, simTime: DEATH_TIME });
    openPlate(h);
    openPlate(h);

    assert.deepEqual(survivalResults.lastResult(), first, 'duplicates never rewrite the record');
    assert.equal(survivalResults.resultRevision(), firstRevision, 'no revision bump on duplicates');
    assert.equal(resultsReady(h).length, 1, 'the plate opens once');
    profile = loadCrucibleMeta(storage);
    assert.equal(profile.hangar.bounty, 125, 'credits paid once');
    assert.equal(profile.history.length, 1, 'record filed once');
    assert.equal(profile.records.lifetime.runs, 1, 'lifetime counted once');
  } finally { teardown(); }
});

test('T12(i-b) a duplicate receipt landing while the run is still live cannot re-settle', () => {
  const storage = memoryStorage();
  const h = boot(storage);
  try {
    beginActive(h);
    h.bus.emit('run:awardRequested', { credits: 250, xp: 0, score: 0 });
    h.state.tick = DEATH_TICK;
    h.state.simTime = DEATH_TIME;
    // Raw abort receipt while live: publishes + settles non-terminally (the
    // pre-fix lock explicitly allowed the real end to publish after this).
    h.bus.emit('run:ended', { outcome: 'defeat', reason: 'player_death' });
    assert.equal(survivalResults.lastResult().bankedBounty, 125);
    // Same receipt again at the same stamp: pre-fix this re-entered settle and
    // the records duplicate shape overwrote bankedBounty with 0.
    h.bus.emit('run:ended', { outcome: 'defeat', reason: 'player_death' });
    const again = survivalResults.lastResult();
    assert.equal(again.bankedBounty, 125, 'the settled figures survive the duplicate');
    assert.equal(loadCrucibleMeta(storage).history.length, 1);
    // The real end: same token, same death stamp — still the same identity.
    dieAt(h);
    const fin = survivalResults.lastResult();
    assert.equal(fin.bankedBounty, 125, 'real end keeps the one settlement figures');
    const profile = loadCrucibleMeta(storage);
    assert.equal(profile.hangar.bounty, 125);
    assert.equal(profile.history.length, 1, 'never re-filed');
    assert.equal(profile.records.lifetime.runs, 1);
  } finally { teardown(); }
});

test('T12(ii)+(iv) failed profile write: checkpoint kept, retry settles exactly once', () => {
  const storage = memoryStorage();
  storage.failMetaWrites = true;
  const h = boot(storage);
  try {
    beginActive(h);
    h.bus.emit('run:awardRequested', { credits: 250, xp: 0, score: 0 });
    writeCheckpointSlot(storage);
    dieAt(h);

    // The write failed: result published, settlement owed, nothing persisted —
    // and the checkpoint survived the fan-out instead of dying with the purse.
    const owed = survivalResults.lastResult();
    assert.ok(owed, 'results are still owed to the player');
    assert.equal(owed.bankedBounty, undefined, 'no figures until the write lands');
    assert.equal(pendingCrucibleSettlement(), true);
    let profile = loadCrucibleMeta(storage);
    assert.equal(profile.hangar.bounty, 0, 'nothing persisted');
    assert.equal(profile.history.length, 0);
    const kept = swarmResumeFor(profile, storage);
    assert.ok(kept, 'checkpoint kept while settlement is pending');
    assert.equal(kept.wave, 2);

    // Storage recovers: the tick retry lands the retained snapshot once.
    storage.failMetaWrites = false;
    survivalResults.update();
    assert.equal(pendingCrucibleSettlement(), false);
    const settled = survivalResults.lastResult();
    assert.equal(settled.bankedBounty, 125, 'retry pays the exact derived purse');
    assert.match(settled.bankLine, /hangar banked 125/);
    profile = loadCrucibleMeta(storage);
    assert.equal(profile.hangar.bounty, 125);
    assert.equal(profile.history.length, 1);
    assert.equal(swarmResumeFor(profile, storage), null, 'checkpoint released after the retry lands');

    // A duplicate receipt after the retry cannot pay or file twice; the held
    // plate then opens once, reading the settled figures.
    h.bus.emit('run:ended', { outcome: 'defeat', reason: 'player_death', runToken: h.state.run.retireToken });
    openPlate(h);
    assert.equal(resultsReady(h).length, 1);
    assert.equal(resultsReady(h)[0].payload.bankedBounty, 125);
    profile = loadCrucibleMeta(storage);
    assert.equal(profile.hangar.bounty, 125);
    assert.equal(profile.history.length, 1);
  } finally { teardown(); }
});

test('T12(iii) immediate Again, same seed, same end tick: distinct identity, stale receipt ignored', () => {
  const storage = memoryStorage();
  const h = boot(storage);
  try {
    beginActive(h);
    const firstToken = h.state.run.retireToken;
    h.bus.emit('run:awardRequested', { credits: 250, xp: 0, score: 0 });
    dieAt(h);
    assert.equal(survivalResults.lastResult().bankedBounty, 125);

    // Again through the ordinary route: exit to inactive, fresh begin, same seed.
    h.bus.emit('game:exitToMenu', { source: 'exit_to_menu' });
    assert.equal(h.state.run.phase, 'inactive');
    beginActive(h);
    const secondToken = h.state.run.retireToken;
    assert.notEqual(secondToken, firstToken, 'Again mints a fresh run token');
    assert.equal(survivalResults.lastResult(), null, 'the new run starts unpublished');

    // A stale duplicate of the FIRST ending lands in the new run: pre-fix this
    // published and settled the live (second) run under the old ending.
    h.state.tick = DEATH_TICK;
    h.state.simTime = DEATH_TIME;
    h.bus.emit('run:ended', { outcome: 'defeat', reason: 'player_death', runToken: firstToken });
    assert.equal(survivalResults.lastResult(), null, 'stale receipt does not settle the new run');
    assert.equal(loadCrucibleMeta(storage).hangar.bounty, 125);
    assert.equal(loadCrucibleMeta(storage).history.length, 1);

    // The new run earns and dies at the identical tick/time: a fresh identity.
    h.bus.emit('run:awardRequested', { credits: 250, xp: 0, score: 0 });
    dieAt(h);
    const second = survivalResults.lastResult();
    assert.equal(second.bankedBounty, 125, 'legitimate same-seed settlement is not blocked');
    assert.deepEqual(second.endedAt, { tick: DEATH_TICK, simTime: DEATH_TIME });
    const profile = loadCrucibleMeta(storage);
    assert.equal(profile.hangar.bounty, 250, 'both runs paid, each once');
    assert.equal(profile.history.length, 2, 'old result not re-settled; new result filed');
    assert.equal(profile.records.lifetime.runs, 2);
  } finally { teardown(); }
});

test('T12(iv) records seam: failed settle keeps the checkpoint and stays retryable; gate lifts on success', () => {
  resetCrucibleMetaForTests();
  const storage = memoryStorage();
  try {
    writeCheckpointSlot(storage);
    const result = {
      seed: SEED, arenaId: ARENA, outcome: 'defeat', wave: 1, wavesCleared: 1,
      deepestWave: 1, credits: 100, score: 0, kills: 0, xp: 0, picks: [],
      runId: 't12-ckpt', endedAt: { tick: 10, simTime: 1 },
    };
    const run = { kind: 'survival', ruleset: 'swarm', arenaId: ARENA, seed: SEED, wave: 1, telemetry: {} };
    storage.failMetaWrites = true;
    assert.equal(settleCrucibleRun({ result, run, storage }), null, 'failed write settles nothing');
    assert.equal(pendingCrucibleSettlement(), true);
    assert.ok(swarmResumeFor(loadCrucibleMeta(storage), storage), 'failure keeps the checkpoint');
    assert.equal(clearSwarmResume(storage), false, 'clear is gated while a settlement is owed');
    assert.ok(swarmResumeFor(loadCrucibleMeta(storage), storage), 'still there after the gated clear');

    storage.failMetaWrites = false;
    const retried = settleCrucibleRun({ result, run, storage });
    assert.equal(retried.result.bankedBounty, 50, 'retry banks floor(100 * 0.5) exactly once');
    assert.equal(pendingCrucibleSettlement(), false);
    assert.equal(clearSwarmResume(storage), true, 'gate lifts after the durable settlement');
    assert.equal(swarmResumeFor(loadCrucibleMeta(storage), storage), null);
  } finally { resetCrucibleMetaForTests(); }
});

test('T12(v) exact literals parity: credits, medals, duplicate shape, aborted key, token identity', () => {
  resetCrucibleMetaForTests();
  const storage = memoryStorage();
  try {
    const base = { seed: SEED, arenaId: ARENA, wave: 10, wavesCleared: 10, deepestWave: 10,
      credits: 100, score: 0, kills: 0, xp: 0, picks: [] };
    const runFx = { kind: 'survival', ruleset: 'swarm', arenaId: ARENA, seed: SEED, wave: 10, telemetry: {} };

    // Defeat 250 -> 125 (fraction 0.5), cashOut false.
    const defeat = settleCrucibleRun({
      result: { ...base, outcome: 'defeat', credits: 250, runId: 't12-lit-defeat', endedAt: { tick: 1, simTime: 1 } },
      run: runFx, storage,
    });
    assert.equal(defeat.result.bankedBounty, 125);
    assert.equal(defeat.result.hangarBounty, 125);
    assert.equal(defeat.result.cashOut, false);

    // Extracted cash-out after a boss (10 clears >= first boss wave 5) -> all 100.
    const cashed = settleCrucibleRun({
      result: { ...base, outcome: 'extracted', cashOut: true, runId: 't12-lit-cash', endedAt: { tick: 2, simTime: 1 } },
      run: runFx, storage,
    });
    assert.equal(cashed.result.bankedBounty, 100);
    assert.equal(cashed.result.hangarBounty, 225);
    assert.equal(cashed.result.cashOut, true);

    // Duplicate of the same identity: the pinned early-return shape, no movement.
    const dup = settleCrucibleRun({
      result: { ...base, outcome: 'extracted', cashOut: true, runId: 't12-lit-cash', endedAt: { tick: 2, simTime: 1 } },
      run: runFx, storage,
    });
    assert.equal(dup.result.bankedBounty, 0);
    assert.equal(dup.result.hangarBounty, 225);
    assert.equal(loadCrucibleMeta(storage).hangar.bounty, 225);

    // Zero-fraction aborted ending: pays 0, but now spends its settle key, so a
    // duplicate replay cannot re-file (pre-fix: key unspent, history grew).
    const aborted = settleCrucibleRun({
      result: { ...base, outcome: 'aborted', wave: 2, wavesCleared: 2, runId: 't12-lit-abort', endedAt: { tick: 3, simTime: 1 } },
      run: runFx, storage,
    });
    assert.equal(aborted.result.bankedBounty, 0);
    assert.equal(aborted.profile.hangar.settledKeys.includes('run:t12-lit-abort'), true);
    const abortedDup = settleCrucibleRun({
      result: { ...base, outcome: 'aborted', wave: 2, wavesCleared: 2, runId: 't12-lit-abort', endedAt: { tick: 3, simTime: 1 } },
      run: runFx, storage,
    });
    assert.equal(abortedDup.result.bankedBounty, 0);
    const afterAbort = loadCrucibleMeta(storage);
    assert.equal(afterAbort.history.filter((r) => r.outcome === 'aborted').length, 1, 'aborted filed once');
    assert.equal(afterAbort.records.lifetime.aborted, 1);

    // Token identity for ordinal-less runs: same seed + same end stamp, new
    // token settles again; same token replays as the duplicate shape.
    const scoredRun = (retireToken) => ({
      kind: 'survival', ruleset: 'scored', arenaId: ARENA, seed: SEED, wave: 3,
      arenaMutators: [], telemetry: {}, retireToken,
    });
    const scoredResult = {
      seed: SEED, arenaId: ARENA, outcome: 'defeat', wave: 3, wavesCleared: 3, deepestWave: 3,
      credits: 100, score: 0, kills: 0, xp: 0, picks: [], endedAt: { tick: 5, simTime: 1 },
    };
    const tok7 = settleCrucibleRun({ result: scoredResult, run: scoredRun(7), storage });
    assert.equal(tok7.result.bankedBounty, 50);
    assert.equal(tok7.profile.hangar.settledKeys.includes('run:retire:7:4242:5:1:3:defeat'), true);
    const tok7Dup = settleCrucibleRun({ result: scoredResult, run: scoredRun(7), storage });
    assert.equal(tok7Dup.result.bankedBounty, 0, 'same token + same stamp is the same ending');
    const tok8 = settleCrucibleRun({ result: scoredResult, run: scoredRun(8), storage });
    assert.equal(tok8.result.bankedBounty, 50, 'Again at the identical stamp still settles');
    // The token serial restarts every page load: a later session's run reusing token 7 on the
    // same seed and end stamp but a different wave is a different ending, filed and paid.
    const nextSession = settleCrucibleRun({
      result: { ...scoredResult, wave: 4, wavesCleared: 4, deepestWave: 4 }, run: scoredRun(7), storage,
    });
    assert.equal(nextSession.result.bankedBounty, 50, 'token reuse across sessions is not a duplicate');
    assert.equal(loadCrucibleMeta(storage).hangar.bounty, 225 + 50 + 50 + 50);
  } finally { resetCrucibleMetaForTests(); }
});

test('T12(v-b) ladder medals literal: zone 0 pays 3 stars once, checkpoint zone 1 at wave 11', () => {
  resetCrucibleMetaForTests();
  const storage = memoryStorage();
  try {
    // helios_core authored ladder seed is 73311 (swarmLadder SWARM_ARCADE_SEEDS).
    const result = {
      ruleset: 'swarm', arenaId: 'helios_core', seed: 73311, outcome: 'defeat',
      wave: 5, startWave: 1, wavesCleared: 5, deepestWave: 5, credits: 100,
      score: 0, kills: 0, xp: 0, picks: [], runId: 't12-lit-ladder',
      endedAt: { tick: 9, simTime: 2 }, zoneChains: { '0': 12 }, zoneDeaths: { '0': 0 },
    };
    const run = { kind: 'survival', ruleset: 'swarm', arenaId: 'helios_core', seed: 73311, wave: 5, arenaMutators: [], telemetry: {} };
    const settled = settleCrucibleRun({ result, run, storage });
    assert.equal(settled.result.bankedBounty, 50);
    assert.deepEqual(settled.result.ladderDelta, {
      zones: { '0': { stars: 3, gained: 3, flawless: true, chainHit: true, chainTarget: 12 } },
      newStars: 3,
      newCheckpoint: { zoneIndex: 1, startWave: 11, purse: 0 },
      arenaId: 'helios_core',
    });
    let profile = loadCrucibleMeta(storage);
    assert.equal(profile.ladder.arenas.helios_core.zones['0'].stars, 3);
    assert.equal(profile.ladder.arenas.helios_core.bestWave, 5);
    assert.equal(profile.ladder.arenas.helios_core.checkpoint, 1);
    assert.equal(swarmLadderStarTotal(profile.ladder), 3);

    const dup = settleCrucibleRun({ result, run, storage });
    assert.equal(dup.result.bankedBounty, 0, 'duplicate replay pays nothing');
    profile = loadCrucibleMeta(storage);
    assert.equal(swarmLadderStarTotal(profile.ladder), 3, 'medals never double');
    assert.equal(profile.hangar.bounty, 50);
  } finally { resetCrucibleMetaForTests(); }
});

test('T12(vi) storage-down win then deep death: queued settlements drain oldest-first, exactly once', () => {
  const storage = memoryStorage();
  storage.failMetaWrites = true;
  const h = boot(storage);
  try {
    beginActive(h);
    const token = h.state.run.retireToken;
    h.bus.emit('run:awardRequested', { credits: 300, xp: 0, score: 0 });
    writeCheckpointSlot(storage);
    // Stage the cleared round 30 through the live receipts, then land the win
    // phase the way runSession's table allows (cleanup -> victory).
    h.state.run.wave = 30;
    h.state.tick = 3600;
    h.state.simTime = 60;
    h.bus.emit('run:waveStarted', { wave: 30 });
    h.bus.emit('run:waveCleared', { wave: 30 });
    h.bus.emit('run:transitionRequested', { expectedPhase: 'active', nextPhase: 'cleanup', reason: 't', tick: 3600 });
    h.bus.emit('run:transitionRequested', { expectedPhase: 'cleanup', nextPhase: 'victory', reason: 'act_complete', tick: 3600 });

    // Storage down: the win published but its settlement is owed, not paid.
    const win = survivalResults.lastResult();
    assert.ok(win, 'the win published a result');
    assert.equal(win.outcome, 'victory');
    assert.equal(win.bankedBounty, undefined, 'no figures until the write lands');
    assert.equal(pendingCrucibleSettlement(), true);
    assert.deepEqual(survivalResults._pendingSettlements.map((e) => e.identity),
      [`r${token}|victory|3600:60|0`], 'win queued by identity');
    let profile = loadCrucibleMeta(storage);
    assert.equal(profile.hangar.bounty, 0);
    assert.equal(profile.history.length, 0);
    assert.ok(swarmResumeFor(profile, storage), 'checkpoint kept while the win is owed');

    // Keep Going through the live deep request: _result clears, the queued win stays.
    h.bus.emit('run:swarmDeepRequested', {});
    assert.equal(h.state.run.phase, 'draft', 'deep continue lands in the draft pause');
    assert.equal(h.state.run.telemetry.deepContinued, true);
    assert.equal(survivalResults.lastResult(), null, 'deep continue clears the win plate result');
    assert.equal(pendingCrucibleSettlement(), true, 'the win settlement survives Keep Going');
    assert.equal(survivalResults._pendingSettlements.length, 1);

    // The deep run earns and dies with storage still down: its settlement queues
    // behind the win instead of overwriting it.
    h.bus.emit('run:transitionRequested', { expectedPhase: 'draft', nextPhase: 'wave_intro', reason: 't', tick: 3600 });
    h.bus.emit('run:transitionRequested', { expectedPhase: 'wave_intro', nextPhase: 'active', reason: 't', tick: 3600 });
    assert.equal(h.state.run.phase, 'active');
    h.state.run.wave = 31;
    h.bus.emit('run:awardRequested', { credits: 400, xp: 0, score: 0 });
    dieAt(h, DEATH_TICK, DEATH_TIME);
    assert.equal(survivalResults.lastResult().outcome, 'defeat');
    assert.deepEqual(survivalResults._pendingSettlements.map((e) => e.identity),
      [`r${token}|victory|3600:60|0`, `r${token}|defeat|${DEATH_TICK}:${DEATH_TIME}|1`],
      'both endings queued oldest-first');
    profile = loadCrucibleMeta(storage);
    assert.equal(profile.hangar.bounty, 0, 'neither settlement persisted');
    assert.equal(profile.history.length, 0);
    assert.ok(swarmResumeFor(profile, storage), 'checkpoint kept while both are owed');

    // A duplicate of the queued deep ending retries in place — never double-queues.
    h.bus.emit('run:ended', { outcome: 'defeat', reason: 'player_death', runToken: token });
    assert.equal(survivalResults._pendingSettlements.length, 2, 'duplicate publish does not double-queue');

    // Storage recovers: one tick drains win THEN deep, each exactly once.
    storage.failMetaWrites = false;
    survivalResults.update();
    assert.equal(pendingCrucibleSettlement(), false);
    assert.equal(survivalResults._pendingSettlements.length, 0, 'queue spent');
    profile = loadCrucibleMeta(storage);
    assert.deepEqual(profile.history.map((r) => r.outcome), ['victory', 'defeat'],
      'history files win before deep death');
    assert.deepEqual(profile.history.map((r) => r.bankedBounty), [300, 200],
      'win banks 300 in full, deep death banks half of 400');
    assert.equal(profile.hangar.bounty, 500);
    assert.equal(profile.records.lifetime.runs, 2);
    assert.equal(profile.records.lifetime.victories, 1);
    assert.equal(swarmResumeFor(profile, storage), null, 'checkpoint released after the last drain');
    assert.equal(survivalResults.lastResult().bankedBounty, 200, 'deep result stamped by the drain');

    // The held deep plate opens once, stamped; a late duplicate pays nothing again.
    openPlate(h);
    assert.equal(resultsReady(h).at(-1).payload.bankedBounty, 200);
    h.bus.emit('run:ended', { outcome: 'defeat', reason: 'player_death', runToken: token });
    survivalResults.update();
    profile = loadCrucibleMeta(storage);
    assert.equal(profile.hangar.bounty, 500, 'drained identities never re-pay');
    assert.equal(profile.history.length, 2);
  } finally { teardown(); }
});

test('T12(vii) storage recovers mid-deep: tick drain lands the win, the live deep draft checkpoint survives', () => {
  const storage = memoryStorage();
  storage.failMetaWrites = true;
  const h = boot(storage);
  try {
    beginActive(h);
    const token = h.state.run.retireToken;
    h.bus.emit('run:awardRequested', { credits: 300, xp: 0, score: 0 });
    writeCheckpointSlot(storage);
    // The cleared round 30 lands the win with storage down (same staging as vi).
    h.state.run.wave = 30;
    h.state.tick = 3600;
    h.state.simTime = 60;
    h.bus.emit('run:waveStarted', { wave: 30 });
    h.bus.emit('run:waveCleared', { wave: 30 });
    h.bus.emit('run:transitionRequested', { expectedPhase: 'active', nextPhase: 'cleanup', reason: 't', tick: 3600 });
    h.bus.emit('run:transitionRequested', { expectedPhase: 'cleanup', nextPhase: 'victory', reason: 'act_complete', tick: 3600 });
    assert.equal(survivalResults.lastResult().outcome, 'victory');
    assert.equal(survivalResults.lastResult().bankedBounty, undefined, 'win settlement owed, not paid');
    assert.deepEqual(survivalResults._pendingSettlements.map((e) => e.identity),
      [`r${token}|victory|3600:60|0`], 'win queued by identity');

    // Keep Going: the same run (same retire token) continues deep into draft.
    h.bus.emit('run:swarmDeepRequested', {});
    assert.equal(h.state.run.phase, 'draft', 'deep continue lands in the draft pause');
    assert.equal(h.state.run.telemetry.deepContinued, true);
    assert.equal(h.state.run.retireToken, token, 'deep continuation keeps the win run token');
    assert.equal(survivalResults.lastResult(), null, 'deep continue clears the win plate result');
    // The deep draft checkpoint: survivalRun writes the slot on draft entry in
    // production; the harness player carries no owned hull, so the slot is
    // written through the same records seam the other rows use.
    writeCheckpointSlot(storage);
    assert.ok(swarmResumeFor(loadCrucibleMeta(storage), storage), 'deep draft checkpoint written');

    // Deep is live (active) when storage recovers.
    h.bus.emit('run:transitionRequested', { expectedPhase: 'draft', nextPhase: 'wave_intro', reason: 't', tick: 3600 });
    h.bus.emit('run:transitionRequested', { expectedPhase: 'wave_intro', nextPhase: 'active', reason: 't', tick: 3600 });
    assert.equal(h.state.run.phase, 'active');
    storage.failMetaWrites = false;
    survivalResults.update();

    // The tick drain landed the win exactly once — but the per-entry checkpoint
    // release must not fire: the slot is the live deep run's draft checkpoint.
    assert.equal(pendingCrucibleSettlement(), false, 'win no longer owed');
    assert.equal(survivalResults._pendingSettlements.length, 0, 'win queue spent');
    let profile = loadCrucibleMeta(storage);
    assert.deepEqual(profile.history.map((r) => r.outcome), ['victory'], 'win filed by the drain');
    assert.deepEqual(profile.history.map((r) => r.bankedBounty), [300], 'win banks 300 in full');
    assert.equal(profile.hangar.bounty, 300);
    assert.equal(survivalResults.lastResult(), null, 'draining the win does not resurrect its plate');
    const kept = swarmResumeFor(profile, storage);
    assert.ok(kept, 'deep draft checkpoint SURVIVES the mid-deep drain');
    assert.equal(kept.wave, 2);
    survivalResults.update();
    assert.ok(swarmResumeFor(loadCrucibleMeta(storage), storage), 'checkpoint still there on the next tick');

    // The deep run dies: its own ending settles under deep flag :1 and its own
    // settle releases the checkpoint.
    h.state.run.wave = 31;
    h.bus.emit('run:awardRequested', { credits: 400, xp: 0, score: 0 });
    dieAt(h, DEATH_TICK, DEATH_TIME);
    const deep = survivalResults.lastResult();
    assert.equal(deep.outcome, 'defeat');
    assert.equal(deep.bankedBounty, 200, 'deep death banks half of 400 under :1');
    profile = loadCrucibleMeta(storage);
    assert.deepEqual(profile.history.map((r) => r.outcome), ['victory', 'defeat']);
    assert.deepEqual(profile.history.map((r) => r.bankedBounty), [300, 200]);
    assert.equal(profile.hangar.bounty, 500);
    assert.equal(profile.records.lifetime.runs, 2);
    assert.equal(swarmResumeFor(profile, storage), null, 'deep ending releases the checkpoint');
    openPlate(h);
    assert.equal(resultsReady(h).at(-1).payload.bankedBounty, 200);
  } finally { teardown(); }
});

test('T12(viii) settle throws before its own owed note: catch queues AND notes, gate holds, recovery drains', () => {
  const storage = memoryStorage();
  const h = boot(storage);
  try {
    beginActive(h);
    const token = h.state.run.retireToken;
    h.bus.emit('run:awardRequested', { credits: 250, xp: 0, score: 0 });
    writeCheckpointSlot(storage);
    // Fault seam: the injected meta clock is the one settle input that throws
    // straight out of nowIso (load/save swallow storage faults into false/null
    // + records' own owed note, so ordinary storage-down never reaches the
    // publish catch). The throw lands inside settleCrucibleRun, before its
    // save-failure note could run.
    useCrucibleMetaClock(() => { throw new Error('meta clock fault'); });
    dieAt(h);

    const owed = survivalResults.lastResult();
    assert.ok(owed, 'results are still owed to the player');
    assert.equal(owed.bankedBounty, undefined, 'no figures until the write lands');
    assert.equal(pendingCrucibleSettlement(), true, 'catch noted the owed settlement');
    assert.deepEqual(survivalResults._pendingSettlements.map((e) => e.identity),
      [`r${token}|defeat|${DEATH_TICK}:${DEATH_TIME}|0`], 'throwing ending queued by identity');
    let profile = loadCrucibleMeta(storage);
    assert.equal(profile.hangar.bounty, 0, 'nothing persisted');
    assert.equal(profile.history.length, 0);
    const kept = swarmResumeFor(profile, storage);
    assert.ok(kept, 'checkpoint survived the same fan-out clear');
    assert.equal(kept.wave, 2);
    assert.equal(clearSwarmResume(storage), false, 'gate blocks clear while the catch-noted settlement is owed');
    assert.ok(swarmResumeFor(loadCrucibleMeta(storage), storage), 'still there after the gated clear');

    // Recovery: the tick drain settles the snapshot once. The owed flag lifting
    // proves the catch note used the records layer's own settle key — a foreign
    // key would survive noteSettlementLanded and keep the gate shut forever.
    useCrucibleMetaClock(() => '2026-10-03T00:00:00.000Z');
    survivalResults.update();
    assert.equal(pendingCrucibleSettlement(), false, 'drain landed the catch-noted key');
    assert.equal(survivalResults._pendingSettlements.length, 0, 'queue spent');
    assert.equal(survivalResults.lastResult().bankedBounty, 125, 'retry pays the derived purse');
    profile = loadCrucibleMeta(storage);
    assert.equal(profile.hangar.bounty, 125);
    assert.equal(profile.history.length, 1);
    assert.equal(swarmResumeFor(profile, storage), null, 'checkpoint released after the drain lands');

    h.bus.emit('run:ended', { outcome: 'defeat', reason: 'player_death', runToken: token });
    openPlate(h);
    assert.equal(resultsReady(h).length, 1);
    assert.equal(resultsReady(h)[0].payload.bankedBounty, 125);
    profile = loadCrucibleMeta(storage);
    assert.equal(profile.hangar.bounty, 125, 'drained identity never re-pays');
    assert.equal(profile.history.length, 1);
  } finally { teardown(); }
});

test('T12(ix) persistent write failure: tick retries back off, recovery still settles once', () => {
  const storage = memoryStorage();
  storage.failMetaWrites = true;
  const h = boot(storage);
  try {
    beginActive(h);
    h.bus.emit('run:awardRequested', { credits: 250, xp: 0, score: 0 });
    dieAt(h);
    assert.equal(pendingCrucibleSettlement(), true);
    // Cost of one settle attempt in profile writes, measured off the backoff path.
    const probe = storage.metaWrites;
    survivalResults._retryPendingSettlement();
    const perAttempt = storage.metaWrites - probe;
    assert.ok(perAttempt >= 1, 'a settle attempt tries the profile write');

    // Two seconds of ticks against a full disk: a couple of attempts, not 120.
    const before = storage.metaWrites;
    for (let i = 0; i < 120; i += 1) survivalResults.update();
    const attempts = (storage.metaWrites - before) / perAttempt;
    assert.ok(attempts >= 1 && attempts <= 2, `120 failing ticks made ${attempts} settle attempts`);
    assert.equal(pendingCrucibleSettlement(), true, 'still owed, still queued');
    assert.equal(survivalResults._pendingSettlements.length, 1);

    // Storage recovers: within the capped backoff the tick retry lands it, exactly once.
    storage.failMetaWrites = false;
    let ticks = 0;
    while (pendingCrucibleSettlement() && ticks < 4000) { survivalResults.update(); ticks += 1; }
    assert.equal(pendingCrucibleSettlement(), false, 'the backed-off retry still lands');
    assert.equal(survivalResults.lastResult().bankedBounty, 125);
    h.bus.emit('run:ended', { outcome: 'defeat', reason: 'player_death', runToken: h.state.run.retireToken });
    for (let i = 0; i < 120; i += 1) survivalResults.update();
    const profile = loadCrucibleMeta(storage);
    assert.equal(profile.hangar.bounty, 125, 'paid once');
    assert.equal(profile.history.length, 1, 'filed once');
  } finally { teardown(); }
});

test('T12(x) failed save, Again, flush lands: runSession mints past the owed purse, both bank once', () => {
  const storage = memoryStorage();
  storage.failMetaWrites = true;
  const h = boot(storage);
  try {
    beginActive(h);
    assert.equal(h.state.run.telemetry.swarmBankOrdinal, 1);
    h.bus.emit('run:awardRequested', { credits: 250, xp: 0, score: 0 });
    dieAt(h);
    assert.equal(pendingCrucibleSettlement(), true, 'purse 1 owed');

    // Again with storage back: runSession mints at begin, BEFORE run:started flushes purse 1.
    h.bus.emit('game:exitToMenu', { source: 'exit_to_menu' });
    storage.failMetaWrites = false;
    beginActive(h);
    assert.equal(h.state.run.telemetry.swarmBankOrdinal, 2, 'the owed ordinal is never handed out');
    assert.equal(pendingCrucibleSettlement(), false, 'run:started flushed the queued purse');
    let profile = loadCrucibleMeta(storage);
    assert.equal(profile.hangar.bounty, 125);
    assert.ok(profile.hangar.settledKeys.includes('run:swarm-purse:1:0'));

    h.bus.emit('run:awardRequested', { credits: 250, xp: 0, score: 0 });
    dieAt(h);
    assert.equal(survivalResults.lastResult().bankedBounty, 125, 'the new run is not read as a duplicate');
    profile = loadCrucibleMeta(storage);
    assert.equal(profile.hangar.bounty, 250, 'each run banked once');
    assert.equal(profile.history.length, 2);
    assert.ok(profile.hangar.settledKeys.includes('run:swarm-purse:2:0'));
  } finally { teardown(); }
});

test('Again during storage failure retains both purses and protects the same-seed replacement checkpoint', () => {
  const storage = memoryStorage();
  storage.failMetaWrites = true;
  const h = boot(storage);
  try {
    beginActive(h);
    writeCheckpointSlot(storage);
    h.bus.emit('run:awardRequested', { credits: 250, xp: 0, score: 0 });
    dieAt(h);
    assert.ok(swarmResumeFor(), 'failure protects the ended run until replaced');
    h.bus.emit('game:exitToMenu', { source: 'exit_to_menu' });
    beginActive(h);
    assert.equal(h.state.run.telemetry.swarmBankOrdinal, 2);
    assert.equal(pendingCrucibleSettlement(), true, 'Again cannot discard an unpaid purse');
    assert.equal(swarmResumeFor(), null, 'the previous slot is replaced on a fresh launch');
    writeCheckpointSlot(storage);
    storage.failMetaWrites = false;
    survivalResults.update();
    assert.equal(loadCrucibleMeta(storage).hangar.bounty, 125);
    assert.equal(survivalResults.lastResult(), null, 'the previous result stays off the new plate');
    assert.ok(swarmResumeFor(), 'the old payment cannot clear the new checkpoint');
    h.bus.emit('run:awardRequested', { credits: 250, xp: 0, score: 0 });
    dieAt(h);
    assert.equal(swarmResumeFor(), null);
    const profile = loadCrucibleMeta(storage);
    assert.equal(profile.hangar.bounty, 250);
    assert.equal(profile.history.length, 2);
    assert.equal(pendingCrucibleSettlement(), false);
  } finally { teardown(); }
});
