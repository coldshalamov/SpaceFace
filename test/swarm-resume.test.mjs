// SAVE-AND-SOAK-1 Part B — the interrupted Swarm run's durable slot: written at each round's
// own start boundary (the draft opening), surviving a quit, replayed through the ordinary
// run:beginRequested seam, and cleared only when the run truly ends.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { pauseResumeRound } from '../src/ui/screens/pause.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { runSession } from '../src/systems/runSession.js';
import {
  SURVIVAL_CLEANUP_TICKS,
  WAVE_CLEARED_SEAM,
  survivalRun,
} from '../src/systems/survivalRun.js';
import {
  CRUCIBLE_RESUME_STORAGE_KEY,
  clearSwarmResume,
  loadCrucibleMeta,
  mergeCrucibleProfiles,
  swarmResumeFor,
  useCrucibleMetaStorage,
  writeSwarmResume,
} from '../src/systems/survivalRecords.js';
import {
  ACHIEVEMENTS_STORAGE_KEY,
  installAchievements,
  loadAchievementBag,
  mergeAchievementBags,
  parseAchievementBag,
  useAchievementStorage,
} from '../src/systems/achievements.js';
import { openPlayerProfile, installPlayerProfile } from '../src/save/store/playerProfile.js';
import {
  installRacingProfile,
  racingSnapshot,
  racingStorage,
  stageRacingSnapshot,
} from '../src/save/store/racingStorage.js';
import { openRacingProfile } from '../src/save/store/racingProfile.js';
import { rememberRaceRecord, raceRecordKey, readRaceRecords } from '../src/systems/racingSteer.js';
import {
  clearRacingGhostByKey,
  listRacingGhosts,
  observeRacingGhost,
} from '../src/systems/racingGhosts.js';
import { campaignStore } from './helpers/campaignStore.mjs';
import { benchStop } from './helpers/bench-stop.mjs';

const SEED = 4242;
const ARENA = 'helios_core';
const DT = 1 / 60;

function memoryStorage() {
  const bag = new Map();
  return {
    getItem: (key) => (bag.has(key) ? bag.get(key) : null),
    setItem: (key, value) => { bag.set(key, String(value)); },
    removeItem: (key) => { bag.delete(key); },
  };
}

function stateWithShip() {
  const state = createGameState(SEED);
  state.mode = 'loading';
  state.player.ownedShips = [{
    defId: 'ship_kestrel',
    fittings: ['wpn_pulse_laser_s', 'mod_shield_booster_s', null, null, 'mod_engine_ion_m'],
    held: 0,
  }];
  state.player.activeShipIndex = 0;
  return state;
}

function makeRig() {
  const state = stateWithShip();
  const raw = createBus();
  const bus = {
    on: raw.on.bind(raw),
    off: raw.off.bind(raw),
    once: raw.once.bind(raw),
    emit: raw.emit.bind(raw),
  };
  runSession.init({ state, bus });
  survivalRun.init({ state, bus });
  return { state, bus };
}

function dropRig() {
  survivalRun.destroy();
  runSession.destroy();
}

test('the opening stop leaves no slot: nothing is resumable before a round is flown', () => {
  // Only a cleared round stamps the slot.
  const storage = memoryStorage();
  useCrucibleMetaStorage(storage);
  clearSwarmResume(storage);
  const { state, bus } = makeRig();
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: SEED, arenaId: ARENA });
  bus.emit('run:loadoutReady', {});
  bus.emit('run:openingPrepareRequested', {});
  assert.equal(state.run.phase, 'active');
  assert.equal(swarmResumeFor(loadCrucibleMeta(storage)), null, 'the round-1 opening writes no slot');
  dropRig();

  // A checkpoint start parks one below its first round; its opening writes nothing either.
  const rig = makeRig();
  rig.bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: SEED, arenaId: ARENA, startWave: 3 });
  rig.bus.emit('run:loadoutReady', {});
  rig.bus.emit('run:openingPrepareRequested', {});
  assert.equal(rig.state.run.phase, 'active');
  assert.equal(swarmResumeFor(loadCrucibleMeta(storage)), null, 'a checkpoint opening writes no slot');
  dropRig();
});

test('a cleared round advances the slot and a quit keeps it for resume', () => {
  const storage = memoryStorage();
  useCrucibleMetaStorage(storage);
  clearSwarmResume(storage);
  const { state, bus } = makeRig();
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: SEED, arenaId: ARENA });
  bus.emit('run:loadoutReady', {});
  bus.emit('run:openingPrepareRequested', {});
  assert.equal(state.run.phase, 'active');
  bus.emit('run:awardRequested', { credits: 350, reason: 'swarm:stake:exhibition' });
  assert.equal(state.run.wave, 1);
  bus.emit(WAVE_CLEARED_SEAM, { wave: 1 });
  survivalRun.update(DT);
  assert.equal(state.run.phase, 'cleanup');
  // The slot covers the break and the next fight, including any purchases on exit.
  for (let i = 0; i < SURVIVAL_CLEANUP_TICKS + 10; i++) survivalRun.update(DT);
  assert.equal(pauseResumeRound(state), 2);
  const resume = swarmResumeFor(loadCrucibleMeta(storage));
  assert.ok(resume, 'a cleared round stamps the slot');
  assert.equal(resume.seed, SEED >>> 0);
  assert.equal(resume.arenaId, ARENA);
  assert.equal(resume.ship.defId, 'ship_kestrel');
  assert.deepEqual(resume.ship.loadout, [
    { slotIndex: 0, defId: 'wpn_pulse_laser_s' },
    { slotIndex: 1, defId: 'mod_shield_booster_s' },
    { slotIndex: 4, defId: 'mod_engine_ion_m' },
  ]);
  assert.equal(resume.wave, 2, 'the slot names the next round');
  assert.equal(resume.run.wave, 1, 'the run counter sits at the cleared wave');
  assert.equal(resume.run.credits, state.run.credits);
  assert.ok(resume.run.credits >= 350, 'the wallet the round starts with is banked');
  // A failed enqueue is different from a round with no checkpoint due.
  const setItem = storage.setItem;
  storage.setItem = (key, value) => {
    if (key === CRUCIBLE_RESUME_STORAGE_KEY) throw new Error('checkpoint storage unavailable');
    setItem(key, value);
  };
  try {
    assert.equal(survivalRun.checkpointForQuit(), false);
  } finally {
    storage.setItem = setItem;
  }
  assert.equal(survivalRun.checkpointForQuit(), true);
  const retried = swarmResumeFor(loadCrucibleMeta(storage));
  assert.equal(retried.wave, resume.wave);
  assert.equal(retried.run.credits, resume.run.credits);
  assert.deepEqual(retried.ship, resume.ship);
  // A quit is an aborted end, not a defeat — the slot survives it.
  bus.emit('game:exitToMenu', { source: 'exit_to_menu' });
  assert.equal(state.run.phase, 'inactive');
  const kept = swarmResumeFor(loadCrucibleMeta(storage));
  assert.ok(kept, 'the slot survives a quit');
  assert.equal(kept.wave, 2);

  // Resuming replays the record through the ordinary begin seam: the run envelope
  // restores wallet/build/pilot and parks the counter so the planner replans round 2.
  const rig2 = makeRig();
  rig2.bus.emit('run:beginRequested', {
    kind: 'survival', ruleset: 'swarm', seed: SEED, arenaId: ARENA,
    startWave: kept.wave, resume: kept,
  });
  const run = rig2.state.run;
  assert.equal(run.phase, 'loadout');
  assert.equal(run.wave, 1, 'the wave counter parks before the replanned round');
  assert.equal(run.credits, kept.run.credits);
  assert.equal(run.telemetry.startWave, 2);
  assert.equal(run.seed, SEED >>> 0);
  rig2.bus.emit('run:loadoutReady', {});
  rig2.bus.emit('run:openingPrepareRequested', {});
  assert.equal(rig2.state.run.phase, 'active', 'resume starts the saved round in flight');
  dropRig();
});

test('a defeat retires the slot', () => {
  const storage = memoryStorage();
  useCrucibleMetaStorage(storage);
  clearSwarmResume(storage);
  const { state, bus } = makeRig();
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: SEED, arenaId: ARENA });
  bus.emit('run:loadoutReady', {});
  bus.emit('run:openingPrepareRequested', {});
  // A slot an earlier cleared round left behind.
  assert.ok(writeSwarmResume({ wave: 2, seed: SEED, arenaId: ARENA, ruleset: 'swarm',
    ship: { defId: 'ship_kestrel', loadout: [] }, run: { wave: 1 } }, storage));
  assert.ok(swarmResumeFor(loadCrucibleMeta(storage)));
  bus.emit('run:endRequested', { outcome: 'defeat', reason: 'player_down', tick: 10 });
  assert.equal(swarmResumeFor(loadCrucibleMeta(storage)), null);
  dropRig();
});

test('a fresh launch retires the old slot — quitting the new run revives nothing', () => {
  const storage = memoryStorage();
  useCrucibleMetaStorage(storage);
  clearSwarmResume(storage);
  // Run A's slot: the interrupted run a real Swarm door would offer Resume for.
  assert.ok(writeSwarmResume({ wave: 5, seed: SEED, arenaId: ARENA, ruleset: 'swarm',
    ship: { defId: 'ship_kestrel', loadout: [] }, run: { wave: 4 } }, storage));
  assert.ok(swarmResumeFor(loadCrucibleMeta(storage)));

  // The player launches fresh run B instead of pressing Resume, then quits mid-round-1.
  const { state, bus } = makeRig();
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: SEED + 1, arenaId: ARENA });
  assert.equal(swarmResumeFor(loadCrucibleMeta(storage)), null,
    'the fresh start retires run A\'s slot up front');
  bus.emit('game:exitToMenu', { source: 'exit_to_menu' });
  assert.equal(state.run.phase, 'inactive');
  assert.equal(swarmResumeFor(loadCrucibleMeta(storage)), null,
    'no resume for A is offered afterward');
  dropRig();

  // A resume launch itself must never clear the slot it is replaying.
  assert.ok(writeSwarmResume({ wave: 5, seed: SEED, arenaId: ARENA, ruleset: 'swarm',
    ship: { defId: 'ship_kestrel', loadout: [] }, run: { wave: 4 } }, storage));
  const resume = swarmResumeFor(loadCrucibleMeta(storage));
  const rig = makeRig();
  rig.bus.emit('run:beginRequested', {
    kind: 'survival', ruleset: 'swarm', seed: SEED, arenaId: ARENA,
    startWave: resume.wave, resume,
  });
  assert.ok(swarmResumeFor(loadCrucibleMeta(storage)), 'a resumed start keeps its own slot');
  dropRig();

  // A checkpoint start that did not press Resume is a fresh launch too: it retires the old slot.
  const rig2 = makeRig();
  rig2.bus.emit('run:beginRequested', {
    kind: 'survival', ruleset: 'swarm', seed: 73311, arenaId: ARENA, startWave: 3,
  });
  assert.equal(swarmResumeFor(loadCrucibleMeta(storage)), null,
    'a non-resume checkpoint start clears the old slot');
  dropRig();
});

test('quitting to the menu from the Bench keeps what was bought there', (t) => {
  const storage = memoryStorage();
  useCrucibleMetaStorage(storage);
  t.after(() => useCrucibleMetaStorage(null));
  const { state, bus, offers, pick } = benchStop(t, 10);
  const opened = swarmResumeFor(loadCrucibleMeta(storage));
  const ship = offers().find((row) => row.kind === 'hull' && row.available && row.price > 0);
  assert.ok(ship, 'the Bench sells a ship');
  pick(ship.id);
  assert.equal(state.run.credits, opened.run.credits - ship.price, 'the ship was paid for');
  bus.emit('game:exitToMenu', { source: 'pause' });
  const kept = swarmResumeFor(loadCrucibleMeta(storage));
  assert.equal(kept.wave, 11);
  assert.equal(kept.ship.defId, ship.defId);
  assert.equal(kept.run.credits, opened.run.credits - ship.price);
  assert.equal(kept.run.telemetry.resumeAtStop, true, 'Resume comes back to the Bench');
});

test('a non-swarm run writes no slot', () => {
  const storage = memoryStorage();
  useCrucibleMetaStorage(storage);
  clearSwarmResume(storage);
  const { state, bus } = makeRig();
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'scored', seed: SEED, arenaId: ARENA });
  bus.emit('run:loadoutReady', {});
  survivalRun.update(DT);
  for (let i = 0; i < 400; i++) survivalRun.update(DT);
  assert.equal(swarmResumeFor(loadCrucibleMeta(storage)), null);
  dropRig();
});

function raceParams(courseId = 'course') {
  return { courseId, racingContractId: 'trial', raceStartSimS: 0,
    gates: [{ x: 0, z: 0 }, { x: 10, z: 0 }], laps: 1 };
}

// Finish one short clean circuit on a racing storage and return its ghost key.
function finishTestRace(storage, elapsed = 0.1, courseId = 'course') {
  const params = raceParams(courseId);
  const player = { alive: true, pos: { x: 0, z: 0 }, rot: 0, mass: 10 };
  const state = { simTime: 0, playerId: 1, entities: new Map([[1, player]]) };
  observeRacingGhost(params, player, state, { storage, events: [{ lap: 0, gateIndex: 0, elapsedS: 0 }] });
  player.pos.x = 10;
  state.simTime = elapsed;
  params.raceClean = true;
  const { tape } = observeRacingGhost(params, player, state, { storage, finish: true,
    events: [{ lap: 0, gateIndex: 1, elapsedS: elapsed, finished: true }] });
  const key = raceRecordKey(params, tape.meta.category);
  rememberRaceRecord(storage, key, elapsed);
  return { key, ghostKey: tape.meta.key };
}

const unlockRaw = (ids, docks) => JSON.stringify({
  fmt: 'spaceface-achievements',
  schemaVersion: 1,
  savedAt: '2026-06-01T00:00:00.000Z',
  updatedAt: '2026-06-01T00:00:00.000Z',
  data: {
    schemaVersion: 1,
    unlocked: Object.fromEntries(ids.map(id => [id, { at: '2026-06-01T00:00:00.000Z', via: 'dock:docked' }])),
    counters: { docks },
  },
});

test('candidate profile awards and ghosts stay off disk until commit; duplicate delivery keeps one record', async t => {
  const { store } = await campaignStore(t);
  const profile = openPlayerProfile(store, 'test', {
    achievements: mergeAchievementBags,
    crucible: mergeCrucibleProfiles,
  });
  await profile.ready;
  const racing = openRacingProfile(store.profile(), 'test');
  await racing.ready;

  // Attempt one forces a legitimate startup award and a racing finish, then is cancelled.
  const cancelled = profile.connectAttempt();
  t.after(() => { cancelled.cancel(); cancelled.port.close(); });
  const cancelledView = installPlayerProfile({ port: cancelled.port, rows: cancelled.rows });
  cancelledView.setItem(ACHIEVEMENTS_STORAGE_KEY, unlockRaw(['berth_assigned'], 1));
  stageRacingSnapshot(racingSnapshot(racing), (key, value, base) =>
    cancelled.port.postMessage({ type: 'race', key, value, base }));
  finishTestRace(racingStorage(), 0.2, 'cancelled_course');
  await cancelledView.flush();
  assert.ok(cancelled.pendingEffects >= 2, 'candidate effects wait in the attempt queue');
  cancelled.cancel();
  assert.equal(cancelled.cancelled, true);
  assert.ok((await profile.flush()).ok);
  assert.ok((await racing.flush()).ok);
  assert.equal(profile.getItem(ACHIEVEMENTS_STORAGE_KEY), null, 'cancelled award never reached the profile');
  assert.equal(await store.profile().read('achievements'), null, 'cancelled award never reached disk');
  assert.equal(await store.profile().read('racing'), null, 'cancelled ghost never reached disk');

  // Attempt two queues the same award twice, then commits; only one record survives.
  const committed = profile.connectAttempt();
  t.after(() => { committed.cancel(); committed.port.close(); });
  const committedView = installPlayerProfile({ port: committed.port, rows: committed.rows });
  const award = unlockRaw(['berth_assigned'], 1);
  committedView.setItem(ACHIEVEMENTS_STORAGE_KEY, award);
  committed.port.postMessage({ type: 'record', field: 'achievements', raw: award });
  committed.port.postMessage({ type: 'record', field: 'achievements', raw: award });
  const sent = [];
  stageRacingSnapshot(racingSnapshot(racing), (key, value, base) => {
    sent.push({ type: 'race', key, value, base });
    committed.port.postMessage({ type: 'race', key, value, base });
  });
  finishTestRace(racingStorage(), 0.1, 'committed_course');
  for (const message of sent) committed.port.postMessage(message);
  await committedView.flush();
  assert.ok(committed.pendingEffects >= 2, 'queued candidate effects did not apply before commit');
  await profile.flush();
  await racing.flush();
  assert.equal(await store.profile().read('achievements'), null, 'candidate writes stay off disk before commit');
  assert.equal(await store.profile().read('racing'), null, 'candidate racing stays off disk before commit');
  installRacingProfile(racing);
  assert.equal(committed.commit(), true);
  assert.equal(committed.committed, true);
  assert.equal(committed.commit(), true, 'commit is idempotent and publishes once');
  await profile.flush();
  await racing.flush();
  const committedBag = parseAchievementBag(profile.getItem(ACHIEVEMENTS_STORAGE_KEY));
  assert.ok(committedBag.unlocked.berth_assigned);
  assert.equal(committedBag.counters.docks, 1, 'duplicate delivery produced one record');
  const persisted = await store.profile().read('achievements');
  assert.ok(persisted, 'committed award reached disk');
  const persistedBag = parseAchievementBag(new TextDecoder().decode(persisted.payload));
  assert.ok(persistedBag.unlocked.berth_assigned);
  assert.equal(persistedBag.counters.docks, 1);
  assert.equal(Object.keys(readRaceRecords(racing)).length, 1);
  assert.equal(listRacingGhosts(racing).length, 1, 'committed ghost reached the racing scope');

  // Live awards after commit write as earned and survive closing the attempt.
  committedView.setItem(ACHIEVEMENTS_STORAGE_KEY, unlockRaw(['berth_assigned', 'made_contact'], 2));
  commitLiveRace(committed.port, racing, 0.22, 'live_course');
  await committedView.flush();
  assert.ok((await profile.flush()).ok);
  assert.ok((await racing.flush()).ok);
  committed.cancel(); // closes the worker connection like worker shutdown
  assert.ok((await profile.flush()).ok);
  assert.ok((await racing.flush()).ok);
  const reopened = openRacingProfile(store.profile(), 'test');
  await reopened.ready;
  assert.deepEqual(listRacingGhosts(reopened).map(row => row.courseId).sort(),
    ['committed_course', 'live_course']);
  assert.equal(Object.keys(readRaceRecords(reopened)).length, 2);
  const fresh = openPlayerProfile(store, 'test');
  await fresh.ready;
  const finalBag = parseAchievementBag(fresh.getItem(ACHIEVEMENTS_STORAGE_KEY));
  assert.ok(finalBag.unlocked.made_contact, 'live achievement survives close');
  assert.equal(finalBag.counters.docks, 2);
});

function commitLiveRace(port, racing, elapsed, courseId) {
  const snapshot = racingSnapshot(racing);
  installRacingProfile(racing); // the page owns the committed racing rows
  stageRacingSnapshot(snapshot, (key, value, base) => port.postMessage({ type: 'race', key, value, base }));
  finishTestRace(racingStorage(), elapsed, courseId);
  installRacingProfile(racing);
}

test('a ghost deleted on the page since prewarm is not resurrected by a committed worker result', async t => {
  const { store } = await campaignStore(t);
  const profile = openPlayerProfile(store, 'test', { achievements: mergeAchievementBags });
  await profile.ready;
  const racing = openRacingProfile(store.profile(), 'test');
  await racing.ready;
  const first = finishTestRace(racing, 0.2, 'prewarm_course');
  assert.ok((await racing.flush()).ok);
  const prewarmed = racingSnapshot(racing);
  installRacingProfile(racing);
  const attempt = profile.connectAttempt();
  t.after(() => { attempt.cancel(); attempt.port.close(); });
  const view = installPlayerProfile({ port: attempt.port, rows: attempt.rows });
  assert.ok(view);

  // The board deletes the ghost while the worker attempt still holds the prewarm snapshot.
  assert.ok(clearRacingGhostByKey(racing, first.ghostKey).ok);
  assert.ok((await racing.flush()).ok);
  assert.deepEqual(listRacingGhosts(racing), []);

  stageRacingSnapshot(prewarmed, (key, value, base) => attempt.port.postMessage({ type: 'race', key, value, base }));
  finishTestRace(racingStorage(), 0.24, 'after_delete_course');
  installRacingProfile(racing);
  await view.flush();
  assert.equal(attempt.commit(), true);
  await racing.flush();
  assert.deepEqual(listRacingGhosts(racing).map(row => row.courseId), ['after_delete_course'],
    'deleted prewarm ghost stays deleted while the new ghost lands');
  const reopened = openRacingProfile(store.profile(), 'test');
  await reopened.ready;
  assert.deepEqual(listRacingGhosts(reopened).map(row => row.courseId), ['after_delete_course']);
  assert.equal(Object.keys(readRaceRecords(reopened)).length, 2, 'old and new clean records both remain');
});

test('restore-time historical events do not award achievements, while live play after restore does', () => {
  const storage = memoryStorage();
  useAchievementStorage(storage);
  const bus = createBus();
  const state = createGameState(71);
  const ledger = installAchievements({ bus, state, storage });
  try {
    bus.emit('save:restoring', { slot: 'auto' });
    bus.emit('dock:docked', { stationId: 'station_helios' });
    bus.emit('credits:changed', { delta: 500 });
    assert.equal(loadAchievementBag(storage).counters.docks || 0, 0, 'restored history is not replayed as a counter');
    assert.equal(ledger.isUnlocked('berth_assigned'), false, 'restored history does not unlock an achievement');
    bus.emit('save:restoreCommitted', {});
    bus.emit('dock:docked', { stationId: 'station_helios' });
    assert.equal(ledger.isUnlocked('berth_assigned'), true, 'live play after the restore awards normally');
  } finally {
    ledger.dispose({ flush: false });
    useAchievementStorage(null);
  }
});
