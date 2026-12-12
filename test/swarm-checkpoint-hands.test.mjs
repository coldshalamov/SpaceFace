// fh2 checkpoint catch-up hands — a run opened at a banked zone deals the hands the rounds
// before its start wave would have dealt, one after another, before its first round fights.
//
// Through the live route (the same launch harness as test/swarm-checkpoint-start.test.mjs:
// crucibleSetupFor -> staged config -> game:started -> runSession/survivalRun/survivalWave/
// swarmArena owners), never a hand-fed field:
//   start at Round 11  -> 10 picks banked at begin, first hand carries +1 Shot, ten hands
//                         dealt and taken in the opening draft, then Round 11 plans
//   start at Round 1   -> nothing banked, no hands dealt (a fresh run is untouched)
//   parity             -> a continuous Round-1 run that earns the same ten picks by XP deals
//                         the same hands and ends holding the same build under the same picks
//   old checkpoint     -> a migrated ladder record carrying checkpoint zone 1 launches at
//                         Round 11 with the same ten catch-up hands; purses stay 0 Scrap
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { runXpForLevel } from '../src/core/runState.js';
import { fields } from '../src/systems/fields.js';
import { makeBudgetApi } from '../src/systems/spawnBudget.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRun } from '../src/systems/survivalRun.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { swarmArena } from '../src/systems/swarmArena.js';
import { installSandboxGameStartedHook } from '../src/ui/sandbox/sandboxSetup.js';
import {
  migrateSwarmLadder,
  swarmArcadeSeedFor,
  swarmCheckpointStartWave,
} from '../src/data/swarmLadder.js';
import { pilotPicksRemaining, pilotDoorForRun } from '../src/data/pilotTree.js';
import { SWARM_RANK_SHOT_ID, pilotRankIn } from '../src/data/swarmRanks.js';
import {
  resetCrucibleMetaForTests,
  useCrucibleMetaClock,
  useCrucibleMetaStorage,
} from '../src/systems/survivalRecords.js';
import { clearQueuedChallenge } from '../src/systems/survivalMutators.js';
import { crucibleSetupFor, requestCrucibleRun } from '../src/ui/crucibleLaunch.js';

const LADDER_SEED = swarmArcadeSeedFor('helios_core');
const DT = 1 / 60;

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(String(key), String(value)),
    removeItem: (key) => map.delete(key),
  };
}

function resetMeta() {
  resetCrucibleMetaForTests();
  clearQueuedChallenge();
  useCrucibleMetaClock(() => '2026-10-05T00:00:00.000Z');
  useCrucibleMetaStorage(memoryStorage());
}

// Same real launch harness as test/swarm-checkpoint-start.test.mjs.
let launchBus = null;
let launchCtx = null;

function bootDoor(seed = LADDER_SEED) {
  const state = createGameState(seed);
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    off: raw.off.bind(raw),
    once: raw.once.bind(raw),
    emit(event, payload) { emitted.push({ event, payload }); raw.emit(event, payload); },
  };
  const budget = makeBudgetApi(state);
  const helpers = {
    spawnBudget: budget,
    spawnEntity(spec) {
      const id = state.nextEntityId++;
      const entity = { ...spec, id, alive: true, pos: spec.pos ? { ...spec.pos } : { x: 0, z: 0 } };
      state.entities.set(id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  const player = { id: state.nextEntityId++, alive: true, pos: { x: 0, z: 0 }, type: 'ship' };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;
  raw.on('entity:destroyed', (p) => budget.releaseEntity(p && p.id));
  const registry = { get: (name) => (name === 'fields' ? fields : null) };
  const ctx = { state, bus, helpers, registry };
  fields.init(ctx);
  runSession.init(ctx);
  survivalWave.init(ctx);
  survivalRun.init(ctx);
  swarmArena.init(ctx);
  launchCtx = ctx;
  if (!launchBus) {
    launchBus = bus;
    installSandboxGameStartedHook(bus, () => launchCtx);
  }
  return { state, bus, emitted, ctx };
}

function launch(h, opts) {
  const setup = crucibleSetupFor({ starterId: 'ricochet_runner', seed: LADDER_SEED, ...opts });
  assert.equal(setup.ok, true, JSON.stringify(setup.issues));
  assert.equal(requestCrucibleRun(h.bus, setup.value), true);
  launchBus.emit('game:started');
}

function driveToDraft(h) {
  h.state.mode = 'loading';
  h.bus.emit('run:loadoutReady', { source: 'test' });
  h.bus.emit('run:openingPrepareRequested', { source: 'test' });
  assert.equal(h.state.run.phase, 'draft', 'the opening stop is the draft');
}

function offersDealt(h) {
  return h.emitted.filter((e) => e.event === 'run:pilotOffered').map((e) => e.payload.cards.slice());
}

// Take every banked hand through the real card intent: +1 Shot while it is on the table,
// otherwise the first card. Returns the picked card ids in order.
function takeAllHands(h) {
  const picked = [];
  for (let guard = 0; guard < 64; guard += 1) {
    const pilot = h.state.run.pilot;
    if (!pilot || pilot.banked <= 0) break;
    assert.ok(pilot.offer && pilot.offer.cards.length > 0,
      `a banked pick with none left waiting must have a hand on the table (banked=${pilot.banked})`);
    const shotAt = pilot.offer.cards.indexOf(SWARM_RANK_SHOT_ID);
    const index = shotAt >= 0 ? shotAt : 0;
    picked.push(pilot.offer.cards[index]);
    h.bus.emit('run:pilotCardRequested', { index });
  }
  assert.equal(h.state.run.pilot.banked, 0, 'every banked pick was taken');
  assert.equal(h.state.run.pilot.offer, null, 'no hand is left open');
  return picked;
}

test('a Round-11 checkpoint start banks ten hands and deals them before Round 11 fights', () => {
  resetMeta();
  const h = bootDoor();
  launch(h, { startWave: swarmCheckpointStartWave(1) });

  assert.equal(h.state.run.telemetry.startWave, 11);
  assert.equal(h.state.run.pilot.banked, 10, 'the ten rounds before Round 11 deal ten hands');
  assert.equal(h.state.run.telemetry.catchUpHands, 10);
  assert.equal(h.state.run.xp, runXpForLevel(11), 'xp is preset to the bought level, not earned again');
  assert.equal(h.state.run.level, 11, 'level is preset to the bought wave');
  assert.equal(h.state.run.credits, 0, 'catch-up hands grant no Scrap');

  driveToDraft(h);
  const hands = offersDealt(h);
  assert.ok(hands.length >= 1, 'the opening draft deals the first catch-up hand');
  assert.ok(hands[0].includes(SWARM_RANK_SHOT_ID), 'the first catch-up hand always carries +1 Shot');

  const picked = takeAllHands(h);
  assert.equal(picked.length, 10, 'ten hands were taken one after another');
  assert.equal(picked[0], SWARM_RANK_SHOT_ID);
  assert.equal(offersDealt(h).length, 10, 'exactly ten hands were dealt');
  assert.equal(h.state.run.pilot.nodes.length, 10, 'every taken card joined the build');
  assert.ok(pilotRankIn(h.state.run.pilot, SWARM_RANK_SHOT_ID) >= 1, '+1 Shot rank was taken');

  // The round still opens at its authored wave, after the hands.
  h.bus.emit('run:draftResolved', {});
  for (let i = 0; i < 12 && h.state.run.phase !== 'wave_intro'; i += 1) {
    survivalRun.update(DT);
    if (h.state.run.phase === 'refit') h.bus.emit('run:refitClosed', {});
  }
  assert.equal(h.state.run.phase, 'wave_intro', 'the machine reaches the first fight after the hands');
  const planned = h.emitted.filter((e) => e.event === 'run:wavePlanned').at(-1);
  assert.equal(planned.payload.wave, 11, 'the first fight is the bought Round 11, hands already held');
});

test('a Round-1 start is untouched: no catch-up hands banked or dealt', () => {
  resetMeta();
  const h = bootDoor();
  launch(h, {});

  assert.equal(h.state.run.pilot.banked, 0, 'a fresh run banks no catch-up picks');
  assert.equal(h.state.run.telemetry.catchUpHands ?? null, null);
  driveToDraft(h);
  assert.equal(offersDealt(h).length, 0, 'no hand is dealt at the opening draft');
  assert.equal(h.state.run.pilot.offer, null);
});

test('parity: ten hands earned by XP in a continuous run deal the same and build the same', () => {
  resetMeta();
  const continuous = bootDoor();
  launch(continuous, {});
  // Earn the same ten picks the slow way: XP through the live award seam, before the draft.
  continuous.bus.emit('run:awardRequested', { xp: runXpForLevel(11), reason: 'test_parity_xp' });
  assert.equal(continuous.state.run.pilot.banked, 10, 'ten levels bank ten picks');
  driveToDraft(continuous);
  assert.ok(offersDealt(continuous)[0]?.includes(SWARM_RANK_SHOT_ID),
    'the continuous first hand also carries +1 Shot');
  const continuousPicks = takeAllHands(continuous);
  assert.equal(offersDealt(continuous).length, 10);

  resetMeta();
  const checkpoint = bootDoor();
  launch(checkpoint, { startWave: swarmCheckpointStartWave(1) });
  driveToDraft(checkpoint);
  const checkpointPicks = takeAllHands(checkpoint);

  assert.deepEqual(offersDealt(checkpoint), offersDealt(continuous),
    'the same seed deals the same ten hands');
  assert.deepEqual(checkpointPicks, continuousPicks, 'the same picks under the same policy');
  assert.deepEqual(checkpoint.state.run.pilot.nodes, continuous.state.run.pilot.nodes,
    'the resumed-at-11 build holds the same cards as the run that flew there');
  assert.deepEqual(checkpoint.state.run.pilot.points, continuous.state.run.pilot.points);
  assert.equal(
    pilotRankIn(checkpoint.state.run.pilot, SWARM_RANK_SHOT_ID),
    pilotRankIn(continuous.state.run.pilot, SWARM_RANK_SHOT_ID),
    '+1 Shot rank matches',
  );
});

test('a deeper checkpoint banks no more hands than the tree still holds', () => {
  resetMeta();
  const h = bootDoor();
  launch(h, { startWave: swarmCheckpointStartWave(2) });
  const room = pilotPicksRemaining(h.state.run.pilot, pilotDoorForRun(h.state.run), h.state.run.ruleset);
  const expected = Math.min(20, room);
  assert.equal(h.state.run.pilot.banked, expected, 'Round 21 banks twenty, capped at the tree');
  assert.equal(h.state.run.telemetry.catchUpHands, expected);
});

test('an old saved checkpoint loads and launches with its catch-up hands', () => {
  resetMeta();
  // A pre-checkpoint-era bag: only the arena row a surviving save would carry.
  const migrated = migrateSwarmLadder({
    arenas: { helios_core: { checkpoint: 1, stars: 3, zones: { 0: { stars: 3 } } } },
  });
  const checkpoint = migrated.arenas.helios_core?.checkpoint ?? 0;
  assert.equal(checkpoint, 1, 'the old record keeps its banked checkpoint');

  const h = bootDoor();
  launch(h, { startWave: swarmCheckpointStartWave(checkpoint) });
  assert.equal(h.state.run.pilot.banked, 10, 'the migrated checkpoint deals its ten hands');
  driveToDraft(h);
  assert.ok(offersDealt(h)[0]?.includes(SWARM_RANK_SHOT_ID));
  assert.equal(h.state.run.credits, 0, 'the old checkpoint still opens at 0 Scrap');
});

test('no double-dip: the first award after catch-up banks exactly what a continuous run banks', () => {
  const deltaTo12 = runXpForLevel(12) - runXpForLevel(11);

  resetMeta();
  const continuous = bootDoor();
  launch(continuous, {});
  continuous.bus.emit('run:awardRequested', { xp: runXpForLevel(11), reason: 'test_parity_xp' });
  driveToDraft(continuous);
  takeAllHands(continuous);
  assert.equal(continuous.state.run.level, 11);
  assert.equal(continuous.state.run.pilot.banked, 0);
  continuous.bus.emit('run:awardRequested', { xp: deltaTo12, reason: 'test_next_level' });
  assert.equal(continuous.state.run.level, 12, 'continuous run reaches level 12 on the delta');
  assert.equal(continuous.state.run.pilot.banked, 1, 'and banks exactly one pick for it');

  resetMeta();
  const checkpoint = bootDoor();
  launch(checkpoint, { startWave: swarmCheckpointStartWave(1) });
  assert.equal(checkpoint.state.run.xp, runXpForLevel(11), 'preset xp stands at begin');
  assert.equal(checkpoint.state.run.level, 11, 'preset level stands at begin');
  driveToDraft(checkpoint);
  takeAllHands(checkpoint);
  assert.equal(checkpoint.state.run.level, 11);
  assert.equal(checkpoint.state.run.pilot.banked, 0);
  checkpoint.bus.emit('run:awardRequested', { xp: deltaTo12, reason: 'test_next_level' });
  assert.equal(checkpoint.state.run.xp, runXpForLevel(12), 'the same delta lands on the same xp');
  assert.equal(checkpoint.state.run.level, 12, 'checkpoint run reaches level 12 on the same delta — levels 2..11 are not re-earned');
  assert.equal(checkpoint.state.run.pilot.banked, 1, 'exactly one pick banked, matching the continuous run (no bonus picks)');
});

test('a pilot-less legacy resume at a deep wave banks no catch-up hands and presets nothing', () => {
  resetMeta();
  const h = bootDoor();
  // The interrupted-run record a legacy save can carry: xp/level/wave restored, pilot null.
  // It is a resume, not a bought checkpoint start, so no catch-up banking may ride it.
  h.bus.emit('run:beginRequested', {
    kind: 'survival',
    ruleset: 'swarm',
    seed: LADDER_SEED,
    startWave: 11,
    resume: {
      run: {
        wave: 10,
        xp: runXpForLevel(11),
        level: 11,
        pilot: null,
      },
    },
  });
  assert.equal(h.state.run.phase, 'loadout', 'the resumed run began');
  assert.equal(h.state.run.telemetry.startWave, 11, 'the resumed wave boundary stands');
  assert.equal(h.state.run.pilot.banked, 0, 'no catch-up picks banked on a resume');
  assert.equal(h.state.run.telemetry.catchUpHands ?? null, null, 'no catch-up stamp on a resume');
  assert.equal(h.state.run.xp, runXpForLevel(11), 'the record xp stands as restored');
  assert.equal(h.state.run.level, 11, 'the record level stands as restored');
});

test('a resumed run remembers the checkpoint purchase without reopening the entire bank', () => {
  resetMeta();
  const h = bootDoor();
  h.bus.emit('run:beginRequested', {
    kind: 'survival', ruleset: 'swarm', seed: LADDER_SEED, startWave: 14,
    resume: { run: {
      wave: 13, xp: runXpForLevel(14), level: 14, telemetry: { catchUpHands: 10 },
      pilot: { points: {}, nodes: [SWARM_RANK_SHOT_ID], banked: 4 },
    } },
  });
  driveToDraft(h);
  for (let n = 0; n < 2; n++) {
    assert.ok(h.state.run.pilot.offer);
    h.bus.emit('run:pilotCardRequested', { index: 0 });
  }
  assert.equal(h.state.run.pilot.banked, 2);
  assert.equal(h.state.run.pilot.offer, null);
});
