// FND-SIM-RUN-LUCK: the rounds stay the ones you are learning, and the cards, drops and crates are
// new on every try. A run without a luck number (every recording, bot and old save) draws as before.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { mulberry32 } from '../src/core/rng.js';
import { luckStream, runXpForLevel, swarmLuckSeed } from '../src/core/runState.js';
import { decodeRunShareCode, encodeRunShareCode } from '../src/core/runShareCode.js';
import { CRUCIBLE_WEEKLY_ROTATION } from '../src/data/survivalMutators.js';
import { runSession } from '../src/systems/runSession.js';
import { dailySeedForDateKey } from '../src/systems/survivalRecords.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { selectSwarmDrop } from '../src/data/swarmDrops.js';
import { SWARM_RANK_LONG_REEL_ID, SWARM_RANK_MIND_ID, SWARM_RANK_SHOT_ID, SWARM_RANK_WIDE_ID } from '../src/data/swarmRanks.js';
import {
  buildSwarmAgainRequest, clearCrucibleSetup, freshLuckSeed, lastCrucibleSetup, requestCrucibleRun, swarmPlaySetup,
} from '../src/ui/crucibleLaunch.js';
import { applyRunShareCode, runShareCodeForRun } from '../src/ui/screens/shareCode.js';
import { freightNameFor } from '../src/data/freightTalk.js';

const SEED = 4242;
const begun = (request) => {
  const state = createGameState(SEED);
  const bus = createBus();
  runSession.init({ state, bus });
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: SEED, arenaId: 'helios_core', ...request });
  return { state, bus };
};

/** Fly to the second hand, always taking the first card. */
function hands(request, { rng = null, rounds = 3 } = {}) {
  const { state, bus } = begun(request);
  if (rng) state.rng = rng;
  const dealt = [];
  for (const [from, to] of [['loadout', 'arena_intro'], ['arena_intro', 'wave_intro'], ['wave_intro', 'active']]) {
    bus.emit('run:transitionRequested', { expectedPhase: from, nextPhase: to, reason: 'test', tick: 0 });
  }
  for (let round = 1; round <= rounds; round++) {
    state.run.phase = 'active';
    state.run.wave = round;
    bus.emit('run:awardRequested', { xp: runXpForLevel(round + 1) - state.run.xp, reason: 'kill' });
    state.run.phase = 'draft';
    bus.emit('run:transitioned', { previousPhase: 'active', phase: 'draft' });
    dealt.push([...state.run.pilot.offer.cards]);
    bus.emit('run:pilotCardRequested', { index: 0 });
  }
  return { dealt, run: state.run };
}

test('a run keeps the luck number it was launched with, and only a valid one', () => {
  assert.equal(begun({ luckSeed: 9001 }).state.run.telemetry.luckSeed, 9001);
  for (const bad of [undefined, null, 0, -1, 1.5, 0x100000000, '9001', NaN]) {
    const { state } = begun({ luckSeed: bad });
    assert.equal(Object.hasOwn(state.run.telemetry, 'luckSeed'), false, `${bad} files nothing`);
    assert.equal(swarmLuckSeed(state.run), SEED, 'luck is the run seed, as it always was');
    assert.equal(luckStream(state.run, 'hand'), null);
  }
});

test('runs that everybody must play alike carry no luck of their own', () => {
  const dailyDateKey = '2027-01-01';
  for (const fixed of [
    { practice: true },
    { dailyDateKey, seed: dailySeedForDateKey(dailyDateKey) },
    { weeklyMutatorId: CRUCIBLE_WEEKLY_ROTATION[0] },
    { ghostHash: 77 },
  ]) {
    const { state } = begun({ luckSeed: 9001, ...fixed });
    assert.equal(state.run.telemetry.luckSeed, undefined, JSON.stringify(fixed));
  }
});

test('a resumed run keeps its saved luck, also when it was saved with none', () => {
  const saved = (telemetry) => ({ run: { wave: 3, xp: 0, level: 1, credits: 0, score: 0, telemetry } });
  assert.equal(begun({ luckSeed: 5, resume: saved({ luckSeed: 9001 }) }).state.run.telemetry.luckSeed, 9001);
  assert.equal(begun({ luckSeed: 5, resume: saved({}) }).state.run.telemetry.luckSeed, undefined);
});

test('the same luck deals the same hands whatever else drew from the shared stream', () => {
  const a = hands({ luckSeed: 9001 }, { rng: mulberry32(1) });
  const b = hands({ luckSeed: 9001 }, { rng: mulberry32(2) });
  assert.deepEqual(a.dealt, b.dealt);
  // Without a luck number the shared stream still deals, exactly as recordings expect.
  const counted = (seed) => { const draw = mulberry32(seed); const rng = () => { rng.calls += 1; return draw(); }; rng.calls = 0; return rng; };
  const plain = counted(1), lucky = counted(1);
  hands({}, { rng: plain });
  hands({ luckSeed: 9001 }, { rng: lucky });
  assert.ok(plain.calls > 0);
  assert.equal(lucky.calls, 0);
});

test('two tries in a row deal another second hand at least nine times in ten', () => {
  let different = 0;
  const tries = 200;
  let last = null;
  for (let i = 0; i <= tries; i++) {
    const { dealt } = hands({ luckSeed: freshLuckSeed() }, { rounds: 2 });
    assert.deepEqual(dealt[0].slice(0, 2), [SWARM_RANK_SHOT_ID, SWARM_RANK_LONG_REEL_ID], 'the first hand stays the gun and the rope');
    assert.ok([SWARM_RANK_MIND_ID, SWARM_RANK_WIDE_ID].includes(dealt[0][2]), 'and one Mind card');
    const second = [...dealt[1]].sort().join();
    if (last !== null && second !== last) different += 1;
    last = second;
  }
  assert.ok(different >= tries * 0.9, `${different} of ${tries} second hands differed`);
});

// What a press of Play or Again actually hands to the run: through the real launch request.
function launched(setup) {
  let config = null;
  const bus = { on() { return () => {}; }, emit(name, payload) { if (name === 'game:new') config = payload; } };
  assert.equal(requestCrucibleRun(bus, setup, 'swarm'), true);
  return config.crucibleSetup ?? config;
}

test('Play and Again keep the rounds and change the luck', (t) => {
  t.after(clearCrucibleSetup);
  const first = swarmPlaySetup({ arenaId: 'helios_core' });
  const one = launched(first);
  assert.equal(one.luckSeed, first.luckSeed, 'the number reaches the launch');
  assert.ok(one.luckSeed > 0);
  assert.equal(Object.hasOwn(one.survivalSetup, 'luckSeed'), false, 'beside the closed setup, never inside it');
  const again = buildSwarmAgainRequest({ outcome: 'defeat' }, lastCrucibleSetup(), 'swarm');
  const two = launched(again.setup);
  assert.equal(two.survivalSetup.seed, one.survivalSetup.seed, 'the same room, the same rounds');
  assert.notEqual(two.luckSeed, one.luckSeed);
  const at = (config, wave) => JSON.stringify(planWave({ seed: config.survivalSetup.seed, arenaId: 'helios_core', wave }));
  assert.equal(at(one, 4), at(two, 4));

  const drops = (config) => Array.from({ length: 12 }, (_, index) => selectSwarmDrop(
    mulberry32(((config.luckSeed ^ Math.imul(index + 1, 0x9e3779b9) ^ 0x5d0b5) >>> 0) || 1)));
  assert.notDeepEqual(drops(one), drops(two));
  const crew = (config) => [0, 1, 2].map((n) => freightNameFor(config.luckSeed, n));
  assert.notDeepEqual(crew(one), crew(two));

  assert.equal(launched(swarmPlaySetup({ seed: SEED, arenaId: 'helios_core' })).luckSeed, undefined,
    'a launch that names its seed keeps that seed\'s luck');
});

test('a run code carries the luck there and back, and refuses a broken one', (t) => {
  t.after(clearCrucibleSetup);
  const setup = swarmPlaySetup({ arenaId: 'helios_core' });
  launched(setup);
  const { state } = begun({ seed: setup.seed, luckSeed: setup.luckSeed });
  const code = runShareCodeForRun(lastCrucibleSetup(), { seed: setup.seed, ruleset: 'swarm', arenaId: 'helios_core' }, { run: state.run });
  assert.equal(applyRunShareCode(code).luckSeed, setup.luckSeed);
  const plain = encodeRunShareCode({ v: 1, seed: SEED, ruleset: 'swarm', arenaId: 'helios_core', starterId: 'hull:ship_hornet', hullId: 'ship_hornet' });
  const read = decodeRunShareCode(plain);
  assert.equal(read.ok, true);
  assert.equal(Object.hasOwn(read.spec, 'u'), false, 'an older code reads as it always did');
  for (const u of [0, -3, 2.5, 0x100000000, '7']) {
    assert.equal(encodeRunShareCode({ ...read.spec, u }), null, `${u} is another game, not a code`);
  }
});
