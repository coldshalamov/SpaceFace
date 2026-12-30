// FND-PLAY-GRACE-THREE-RUNS — a new pilot's first five real runs hit softer, a little less each time.
// A real run is a settled one that reached round 2; a quit in round 1 does not use one up.
//
// Every launch here goes the way a player's does: the door's request builds the config, the new-game
// request carries it, the simulation prepares it, the run systems fly it, and the results system
// files it in the pilot's history.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createImpactHit } from '../src/combat/damage.js';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { crucibleHullSetupFor, crucibleLaunchConfig, requestCrucibleRun } from '../src/ui/crucibleLaunch.js';
import { applyPreparedCrucibleSetup, buildSandboxLaunchConfig } from '../src/ui/sandbox/sandboxSetup.js';
import {
  CRUCIBLE_META_STORAGE_KEY, dailySeedForDateKey, loadCrucibleMeta, resetCrucibleMetaForTests, saveCrucibleMeta,
  swarmResumeFor, useCrucibleMetaStorage,
} from '../src/systems/survivalRecords.js';
import { difficultyDamageScale } from '../src/data/difficulty.js';
import { newPilotSwarmScale } from '../src/data/swarmFeelProfile.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';

const DT = 1 / 60;
const SEED = 4242;
const TABLES = {
  1: [0.35, 0.55, 0.75, 0.9, 1],
  2: [0.45, 0.6, 0.8, 0.95, 1],
  3: [0.55, 0.7, 0.85, 0.95, 1],
  4: [0.7, 0.8, 0.9, 1, 1],
  5: [0.85, 0.9, 0.95, 1, 1],
};
const FULL = [1, 1, 1, 1, 1];

function hullSetup(extras = {}, seed = SEED) {
  return { ...crucibleHullSetupFor({ hullId: 'ship_hornet', seed }).value, ...extras };
}

/** The door's Launch: returns what the new-game request carries to the simulation. */
function pressLaunch(extras = {}, seed = SEED) {
  const sent = [];
  const bus = { emit: (name, payload) => sent.push({ name, payload }) };
  assert.equal(requestCrucibleRun(bus, hullSetup(extras, seed), 'swarm'), true);
  return sent.find((event) => event.name === 'game:new').payload.crucibleSetup;
}

/** The simulation's side of that launch: the worker's own preparation on a fresh runtime. */
function prepare(carried) {
  const runtime = createAuthoritativeRuntime({ profileId: 'production', nodeSafeOnly: true, seed: carried.seed });
  const { state, bus } = runtime;
  state.mode = 'loading';
  state.ui.screenStack = [];
  const hullId = carried.survivalSetup.hullId;
  runtime.getSystem('ships').buyShip({ defId: hullId, setActive: true, grant: true });
  const player = runtime.spawn(makeShipEntitySpec(hullId, { isPlayer: true, player: state.player, pos: { x: 0, z: 0 } }));
  state.playerId = player.id;
  const prepared = applyPreparedCrucibleSetup(
    { state, bus, registry: { get: (name) => runtime.getSystem(name) }, helpers: runtime.getHelpers() },
    carried,
  );
  assert.equal(prepared.ok, true, `the launch must prepare (${prepared.reason})`);
  return { runtime, state, bus };
}

/** Prepare, then fly on until the launched round is live. */
function fly(carried) {
  const h = prepare(carried);
  const { runtime, state, bus } = h;
  state.mode = 'flight';
  bus.emit('run:loadoutReady', {});
  for (let tick = 0; tick < 900 && state.run.phase !== 'active'; tick += 1) {
    if (state.run.phase === 'draft') {
      // A checkpoint start deals the hands it skipped: take them as the card screen does.
      const run = state.run;
      if (run.pilot?.offer) {
        bus.emit('run:pilotCardRequested', {
          index: 0, runToken: run.retireToken, wave: run.wave, banked: run.pilot.banked,
          rerolls: run.pilot.offer.rerolls,
        });
      } else bus.emit('run:draftResolved', {});
    }
    if (state.run.phase === 'wave_intro') bus.emit('run:waveIntroComplete', {});
    runtime.step(DT);
  }
  assert.equal(state.run.phase, 'active', 'the launched round must go live');
  h.player = state.entities.get(state.playerId);
  return h;
}

/** The run ends and the results system files it. */
function die(h) {
  const before = loadCrucibleMeta().history.length;
  h.bus.emit('run:endRequested', { outcome: 'defeat', reason: 'destroyed' });
  h.runtime.step(DT);
  const history = loadCrucibleMeta().history;
  assert.equal(history.length, before + 1, 'the run settled once into the pilot history');
  h.runtime.dispose();
  return history.at(-1);
}

/** One whole run through the door that ends in the given round. */
function playRun(round, seed) {
  const h = fly(pressLaunch({ wave: round }, seed));
  const row = die(h);
  assert.equal(row.highestRoundEntered, round, `the history row must say round ${round}`);
  return row;
}

function hitLoss(h) {
  noteSwarmPilotAction(h.state);
  h.player.shield = 100;
  h.player.shieldMax = 100;
  const hit = h.runtime.getSystem('combat').onHit(createImpactHit({
    targetId: h.player.id, ownerId: 999, damage: 20, damageType: 'kinetic',
    pos: { x: h.player.pos.x, z: h.player.pos.z },
  }));
  assert.equal(hit.ok, true, `the hit must land (${hit.reason})`);
  return 100 - h.player.shield;
}

function ramp(h) {
  const scales = [1, 2, 3, 4, 5].map((wave) => {
    h.state.run.wave = wave;
    assert.equal(difficultyDamageScale(h.state, h.player.id, 999), 1, 'the pilot hits as hard as ever');
    return difficultyDamageScale(h.state, 999, h.player.id);
  });
  h.state.run.wave = 1;
  return scales;
}

/** Shield after one combat tick, 3 s after a hit, on a 4 s recovery delay. */
function shieldAfterThreeSeconds(h) {
  const p = h.player;
  h.state.run.wave = 1;
  p.shieldMax = 100; p.shield = 50; p.shieldRegenRate = 10; p.shieldRegenDelay = 4; p.lastDamageT = 1;
  h.state.simTime = 4;
  h.runtime.getSystem('combat').update(0.1, h.state);
  return p.shield;
}

test('five real runs ramp off run by run, then the pilot is a regular', () => {
  resetCrucibleMetaForTests();
  const losses = [];
  for (const number of [1, 2, 3, 4, 5, 0]) {
    const carried = pressLaunch({}, SEED + number);
    assert.equal(carried.newPilot, number || undefined, `launch for run ${number || 'six'}`);
    // The worker builds the carried setup once more: the number must come out the same.
    assert.equal(buildSandboxLaunchConfig({}, carried).newPilot, number || undefined);

    const h = fly(carried);
    assert.equal(h.state.run.telemetry.newPilot, number || undefined);
    h.state.run.wave = 1;
    losses.push(hitLoss(h));
    assert.deepEqual(ramp(h), number ? TABLES[number] : FULL);
    assert.equal(shieldAfterThreeSeconds(h), number === 1 ? 51 : 50, 'early shield recovery is the first run only');
    h.runtime.dispose();
    if (number) playRun(2, SEED + 10 + number);
  }
  const full = losses[5];
  assert.ok(full > 0, 'a regular takes the hit');
  for (const number of [1, 2, 3, 4, 5]) {
    assert.ok(Math.abs(losses[number - 1] / full - TABLES[number][0]) < 1e-6, `run ${number} round 1: ${losses[number - 1]} of ${full}`);
  }
  // Round 3 is where new pilots die: each run there is a little harder than the last, never a wall.
  const third = [1, 2, 3, 4, 5].map((number) => TABLES[number][2]).concat(1);
  for (let i = 1; i < third.length; i += 1) {
    const harder = third[i] / third[i - 1] - 1;
    assert.ok(harder >= 0.03 && harder <= 0.08, `run ${i + 1} round 3 is ${harder} harder`);
  }
});

test('looking around and quitting in round 1 uses nothing up', () => {
  resetCrucibleMetaForTests();
  for (let i = 0; i < 5; i += 1) playRun(1, SEED + i);
  assert.equal(loadCrucibleMeta().records.lifetime.runs, 5, 'five settled runs, none past round 1');
  const carried = pressLaunch();
  assert.equal(carried.newPilot, 1);
  const h = fly(carried);
  assert.deepEqual(ramp(h), TABLES[1]);
  h.runtime.dispose();

  // A launch that carries no number (a recorded replay's restart) gets the same answer when the
  // simulation prepares it.
  const bare = prepare({ seed: SEED, survivalRuleset: 'swarm', survivalSetup: hullSetup() });
  assert.equal(bare.state.run.telemetry.newPilot, 1);
  bare.runtime.dispose();
});

test('a launch that never settles, like a crash or a restart, uses nothing up', () => {
  resetCrucibleMetaForTests();
  for (let i = 0; i < 3; i += 1) assert.equal(pressLaunch().newPilot, 1);
  assert.equal(loadCrucibleMeta().runsStarted, 3, 'the launches were counted');
});

test('an old pilot whose history no longer shows it is not new', () => {
  resetCrucibleMetaForTests();
  // A schema-1 save as it sits on disk, read through the real migration.
  const disk = new Map([[CRUCIBLE_META_STORAGE_KEY,
    JSON.stringify({ schemaVersion: 1, records: { lifetime: { deepestWave: 9, victories: 1 } } })]]);
  useCrucibleMetaStorage({
    getItem: (key) => disk.get(key) ?? null,
    setItem: (key, value) => disk.set(key, String(value)),
    removeItem: (key) => disk.delete(key),
  });
  assert.equal(loadCrucibleMeta().records.lifetime.deepestWave, 9);
  assert.equal(loadCrucibleMeta().records.lifetime.runs, 0);
  const carried = pressLaunch();
  assert.equal(carried.newPilot, undefined);
  const h = fly(carried);
  assert.equal(h.state.run.telemetry.newPilot, undefined);
  assert.deepEqual(ramp(h), FULL);
  assert.equal(newPilotSwarmScale(h.state, 'shieldRegenDelay'), 1);
  assert.equal(shieldAfterThreeSeconds(h), 50, 'no early shield recovery for an old pilot');
  h.runtime.dispose();

  // Settled runs with no history left at all: the same answer.
  resetCrucibleMetaForTests();
  const counted = loadCrucibleMeta();
  counted.records.lifetime.runs = 2;
  saveCrucibleMeta(counted);
  assert.equal(pressLaunch().newPilot, undefined);
});

test('a daily, weekly, ghost or practice run takes no ramp', () => {
  const dailyDateKey = '2026-12-22';
  const cases = [
    { extras: { dailyDateKey }, seed: dailySeedForDateKey(dailyDateKey) },
    { extras: { weeklyMutatorId: 'weapons_cold' } },
    { extras: { ghostHash: 7 } },
    { extras: { practice: true } },
  ];
  for (const { extras, seed } of cases) {
    resetCrucibleMetaForTests();
    const carried = pressLaunch(extras, seed ?? SEED);
    const name = Object.keys(extras)[0];
    assert.equal(carried.newPilot, undefined, name);
    assert.equal(buildSandboxLaunchConfig({}, carried).newPilot, undefined, `${name}, rebuilt by the worker`);
    const h = prepare(carried);
    assert.equal(h.state.run.telemetry?.newPilot, undefined, name);
    h.runtime.dispose();
  }
});

test('a resumed run keeps the number saved with it', () => {
  resetCrucibleMetaForTests();
  playRun(2, SEED);
  const second = fly(pressLaunch({}, SEED + 1));
  assert.equal(second.state.run.telemetry.newPilot, 2);
  // The round break writes the checkpoint; the window then closes mid-run.
  second.bus.emit('run:waveCleared', { wave: second.state.run.wave, runToken: second.state.run.retireToken });
  for (let tick = 0; tick < 600 && !swarmResumeFor(); tick += 1) second.runtime.step(DT);
  const checkpoint = swarmResumeFor();
  second.runtime.dispose();
  assert.ok(checkpoint, 'the round break left a checkpoint');

  const carried = pressLaunch({ wave: checkpoint.wave, resume: checkpoint }, checkpoint.seed);
  assert.equal(carried.newPilot, undefined, 'a resume stamps nothing new');
  const resumed = prepare(carried);
  assert.equal(resumed.state.run.telemetry.newPilot, 2);
  resumed.runtime.dispose();
});

test('an old code that says true is the first run', () => {
  resetCrucibleMetaForTests();
  const config = buildSandboxLaunchConfig({}, {
    survivalSetup: hullSetup(), survivalRuleset: 'swarm', newPilot: true,
  });
  assert.equal(config.newPilot, 1);
  const h = prepare(config);
  assert.equal(h.state.run.telemetry.newPilot, 1);
  h.runtime.dispose();
});

test('legacy scored codes use the ordinary Swarm course and keep the first-run ramp', () => {
  resetCrucibleMetaForTests();
  for (const choice of [undefined, 'obsolete', 'scored', 'swarm', 'block', 'boss_circuit']) {
    const config = buildSandboxLaunchConfig({}, { survivalSetup: hullSetup(), survivalRuleset: choice });
    // FND-PLAY-BETWEEN-RUNS: the boss circuit is deleted; a remembered pick of it plays Swarm.
    assert.equal(config.survivalRuleset, choice === 'block' ? choice : 'swarm');
    assert.equal(config.newPilot, choice === 'block' ? undefined : 1);
  }
});

test('Adventure stays outside the Swarm newcomer ramp', () => {
  resetCrucibleMetaForTests();
  assert.equal(crucibleLaunchConfig(hullSetup(), 'swarm').newPilot, 1, 'this profile is new');
  const runtime = createAuthoritativeRuntime({ profileId: 'production', nodeSafeOnly: true, seed: SEED });
  const state = runtime.state;
  state.mode = 'flight';
  const player = runtime.spawn(makeShipEntitySpec('ship_hornet', { isPlayer: true, player: state.player, pos: { x: 0, z: 0 } }));
  state.playerId = player.id;
  assert.equal(state.run.kind, 'adventure');
  assert.equal(newPilotSwarmScale(state, 'damageTaken'), 1);
  assert.equal(newPilotSwarmScale(state, 'shieldRegenDelay'), 1);
  assert.equal(shieldAfterThreeSeconds({ runtime, state, player }), 50, 'no shortened shield delay outside Swarm');
  runtime.dispose();
});
