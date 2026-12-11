// fh2-u-endless-twists — past round 30, endless rounds stack named twists and
// Run Over reads the ledger back.
//
// Every assertion drives the LIVE producer: rounds are built by the real
// planWave (the planner the run launches from), the HUD line is built from a
// real plan's swarm block, and the ledger is banked by emitting the real
// run:waveCleared seam into survivalResults — never by hand-setting a field.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { runSession } from '../src/systems/runSession.js';
import {
  SWARM_RULESET,
  isSwarmBossWave,
  swarmBossFor,
  swarmNextBossFor,
} from '../src/data/swarmMode.js';
import {
  SURVIVAL_ENDLESS_TWISTS,
  survivalEndlessTwistCountFor,
  survivalEndlessTwistsFor,
  waveHealthOverrideIssues,
} from '../src/data/survivalWaves.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { endlessTwistBannerText } from '../src/ui/survivalHud.js';
import { survivalResults, RESULTS_DEATH_DELAY_S } from '../src/systems/survivalResults.js';
import { runOverTwistsLine } from '../src/ui/screens/crucible.js';

const SEED = 73311;
const ARENA = 'helios_core';

function planFor(wave) {
  return planWave({ seed: SEED, arenaId: ARENA, wave, ruleset: SWARM_RULESET });
}

function waveHash(plan) {
  const canon = JSON.stringify({
    packages: plan.packages,
    schedule: plan.schedule,
    swarm: plan.swarm,
    arenaPhase: plan.arenaPhase,
    roomMachines: plan.roomMachines,
    rewards: plan.rewards,
    objective: plan.objective,
    completionRules: plan.completionRules,
  });
  return createHash('sha256').update(canon).digest('hex');
}

// Recorded from HEAD (before fh2-u-endless-twists touched the generator) for
// seed 73311 in helios_core. Rounds 1-30 must stay byte-identical: twists,
// the boss cadence, roster bias and the plan field all start at round 31.
const COURSE_BASELINE_HASHES = Object.freeze({
  1: 'd0adf448a74905a419cc7a62f8f65032954ca0fa8db8bd0fbe50d90b7f8623b7',
  2: '729a0aeca82349118d3a2a53431f3fd6af27d47f0deacac53d4637f177a50b97',
  3: '3e6240be95fb89a7683c554dc61bc1413924e7a8babcc804683d33ab878da457',
  4: 'fedf7ee589a14eba758d7f35604fa09cde25c4f87f6577268d97bd13ac5200b3',
  5: '1bc6b798325266e128d6db340ca708446956dbc43f45d34fe23b221332a08ae1',
  6: 'a3d6e32b95a7251d1b2bdee17871ff6928c7bd6a102561aa549468bd0418fe31',
  7: '44643a353f38cce6ae080ebd92788f0197d31af4ddbea82eb7339ed309c711e8',
  8: 'a5c061ff4e8105295a7df25e614310338da462dc1bf507f2114c726d7aa63f8b',
  9: '138d0ca976744d36fb7c1f0a37fe7a790eff6c8271951b42d3f42d623b4214ce',
  10: 'aa842dffb27a2543c9346539000bc882881b62b9164267e5deabfef9551b5874',
  11: '0a7e9d269b2e22f909429c95f7f26c309a4b856e3b0d0d83def26d3cb46d50cc',
  12: 'd944c39a97f6af4ab3f51abe826bd0f9fef75da053fe90b2048cc27a1ef0448e',
  13: 'e6236ff7fcc734046ae73ddb09392d16c3beac76c668560d05697e365df943bc',
  14: 'c63fe34fed7a8584125254607d421e6e615f9cbd82ce1c1961a748c8f16604ea',
  15: 'c8949acc0c48a3e589c68edfcd7602eeb07264fa00c4712078792cfa052e27c7',
  16: 'd2a456779b6467d58b76bd45941a883934152fa2e221d1f9dc7a26d301203ca3',
  17: '3f97d757bc9395b1c35f4d14a82ac74a441dfa08d94240bb4a9fe215d5a73859',
  18: '3ee8af3ede3ad50df6bb87d73b9cbdcd66aa72b1ccc42cd6d367b588c648e859',
  19: 'ef6e184eb8cf2649c50acd9a5b3981695542ab6f6b83fd2c22ecf483f5428a52',
  20: 'd487a587fc9ddb47f6385b6d8a3a9cca42e2d9d5d25c6723152d6e05df352bdd',
  21: '36edda2fb2d1356fd1e465e6ed9e1422fd023523f403dc94e9cabc788b9f29bc',
  22: '6586f6d1d451c34208aa3d19cb6b18ebd36aeab42dbcccdbb0da8f1e5e8b36ca',
  23: 'f6e9ef03f80b0cecd43b4fff03e9043b67c40d4bc0e29b5ea99f26dd5697a226',
  24: '73e9ebd9942f385c65c3ed38210aee35dfd3af04b835042651299f45b5004b64',
  25: '082a19491cd117e7e52013d09a33738d0fdcc09aafbf1e84cc78fcf1afc98bc4',
  26: 'c1952dbfb7e4fbf64c997cf91831474b6286f3e37ce3df0c988a5634570e9c51',
  27: 'e9b92052faf35773be32ef574eea5e187388cc23ec59d84ad4f7af1dcf6f50dc',
  28: '036a8363789ee21210ca291ea31fd7c0bc8c3053773ae2347148ea17c5036456',
  29: '01f4daaa48aa5f92573f8200cd7ee3083ee7f9d0051d9dc9edc646ffac79c9bc',
  30: '0ba160c7dabcd53f4b950d6fe62882b983b55e8e2e78771eb26556eb77324a88',
});

test('rounds 1-30 are byte-identical to HEAD and carry no twist field', () => {
  for (let wave = 1; wave <= 30; wave += 1) {
    const plan = planFor(wave);
    assert.equal(waveHash(plan), COURSE_BASELINE_HASHES[wave], `wave ${wave} plan changed`);
    assert.equal(plan.swarm.endlessTwists, undefined, `wave ${wave} must not carry twists`);
    assert.deepEqual(survivalEndlessTwistsFor(wave, { boss: isSwarmBossWave(wave) }), []);
  }
});

test('round 31+ carries stacked named twists through the live planner, compatible and within the opening cap', () => {
  const byId = new Map(SURVIVAL_ENDLESS_TWISTS.map((row) => [row.id, row]));
  assert.deepEqual(waveHealthOverrideIssues(SURVIVAL_ENDLESS_TWISTS), [],
    'twists scale by composition, never HP or damage terms');
  for (let wave = 31; wave <= 120; wave += 1) {
    const plan = planFor(wave);
    assert.notEqual(plan.ok, false, `wave ${wave} plan invalid: ${JSON.stringify(plan.issues || [])}`);
    const twists = plan.swarm.endlessTwists;
    assert.ok(Array.isArray(twists) && twists.length >= 1, `wave ${wave} carries twists`);
    assert.equal(twists.length, survivalEndlessTwistCountFor(wave), `wave ${wave} twist stack depth`);
    for (const twist of twists) {
      assert.ok(twist.id && twist.name && twist.line, `wave ${wave} twist is named`);
      assert.ok(byId.has(twist.id), `wave ${wave} twist ${twist.id} is a table row`);
    }
    // No incompatible pair is ever dealt, in either direction of the list.
    for (let i = 0; i < twists.length; i += 1) {
      for (let j = i + 1; j < twists.length; j += 1) {
        const a = byId.get(twists[i].id);
        const b = byId.get(twists[j].id);
        assert.ok(!(a.incompatibleWith || []).includes(b.id)
          && !(b.incompatibleWith || []).includes(a.id),
          `wave ${wave} stacks incompatible twists ${a.id} + ${b.id}`);
      }
    }
    // The twist's bodies really ride the opening burst, and the burst still
    // fits the planner's 24-body cap (twists substitute, they do not flood).
    const openingBodies = plan.packages.reduce((sum, pkg) => sum + pkg.count, 0);
    assert.ok(openingBodies <= 24, `wave ${wave} opening ${openingBodies} exceeds the 24 cap`);
    for (const twist of twists) {
      for (const spec of byId.get(twist.id).opening || []) {
        assert.ok(plan.packages.some((pkg) => pkg.enemyId === spec.enemyId),
          `wave ${wave} twist ${twist.id} fields ${spec.enemyId} in the opening`);
      }
    }
  }
  // The stack grows on the authored steps, and the lead twist rotates.
  assert.equal(planFor(31).swarm.endlessTwists.length, 1);
  assert.equal(planFor(41).swarm.endlessTwists.length, 2);
  assert.equal(planFor(61).swarm.endlessTwists.length, 3);
  assert.notEqual(planFor(31).swarm.endlessTwists[0].id, planFor(32).swarm.endlessTwists[0].id);
});

test('every fifth endless round is a boss round; decade champions keep their authored waves', () => {
  for (let wave = 31; wave <= 150; wave += 1) {
    const boss = wave % 5 === 0;
    assert.equal(isSwarmBossWave(wave), boss, `wave ${wave} boss cadence`);
    const plan = planFor(wave);
    assert.equal(plan.swarm.boss, boss, `wave ${wave} plan boss flag`);
    assert.equal(plan.packages.some((pkg) => pkg.champion === true), boss,
      `wave ${wave} champion packages`);
  }
  // Half-decade rounds field the returning course champions, escalating.
  assert.equal(swarmBossFor(35).id, 'iron_maw');
  assert.equal(swarmBossFor(45).id, 'mirrorjaw_foreman');
  assert.equal(swarmBossFor(55).id, 'forge_regent');
  assert.equal(swarmBossFor(65).label, "Dreadnought 'Iron Maw' II");
  // Decade rounds are untouched: the authored deep clock still answers there.
  assert.equal(swarmBossFor(40).id, 'corsair_wing');
  assert.equal(swarmBossFor(60).id, 'quiet_choir');
  assert.equal(swarmBossFor(80).id, 'brood_tendril');
  assert.equal(swarmBossFor(150).id, 'iron_maw');
  assert.equal(swarmBossFor(150).cycle, 1);
  // The forward call lands on the next fifth round past the win.
  assert.equal(swarmNextBossFor(31).wave, 35);
  assert.equal(swarmNextBossFor(77).id, 'brood_tendril');
  assert.equal(swarmNextBossFor(77).wave, 80);
});

test('the round banner names the stacked twists from the real plan (and derives the same names pre-plan)', () => {
  assert.equal(endlessTwistBannerText(31, planFor(31).swarm), 'Fast Fodder');
  assert.equal(endlessTwistBannerText(31), 'Fast Fodder',
    'the between-rounds plate derives the identical line before the plan lands');
  assert.equal(endlessTwistBannerText(41, planFor(41).swarm),
    planFor(41).swarm.endlessTwists.map((twist) => twist.name).join(' + '));
  assert.equal(endlessTwistBannerText(30, planFor(30).swarm), '');
  assert.equal(endlessTwistBannerText(5, planFor(5).swarm), '');
});

const DEFEAT_RECEIPT = Object.freeze({
  attacker: 'Reaver Corsair',
  faction: 'Crimson Reach',
  weapon: 'Heavy Autocannon M',
  direction: 'behind',
  dominantLayer: 'hull',
  cause: 'Destroyed by Reaver Corsair',
  fatalSummary: 'Autocannon burst through the hull',
  vitalsPct: { shield: 0, armor: 0, hull: 0 },
});

function bootResults() {
  const state = createGameState(7);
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
  const ctx = { state, bus, helpers: {} };
  runSession.init(ctx);
  survivalResults.init(ctx);
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: SWARM_RULESET, seed: 7, arenaId: ARENA });
  let from = 'loadout';
  for (const next of ['arena_intro', 'wave_intro', 'active']) {
    bus.emit('run:transitionRequested', { expectedPhase: from, nextPhase: next, reason: 't', tick: 0 });
    from = next;
  }
  return { state, bus, emitted };
}

function dieAndReadResult(harness) {
  harness.bus.emit('player:death', { ...DEFEAT_RECEIPT });
  harness.state.simTime += RESULTS_DEATH_DELAY_S + 0.1;
  survivalResults.update(1 / 60, harness.state);
  const ready = harness.emitted.filter((entry) => entry.event === 'run:resultsReady');
  assert.equal(ready.length, 1, 'the death publishes one result');
  return ready[0].payload;
}

test('Run Over reads the beaten-twist ledger back from real waveCleared receipts', () => {
  const harness = bootResults();
  // The real emitter's fields (survivalWave's WAVE_CLEARED_SEAM payload).
  harness.bus.emit('run:waveCleared', { wave: 31, requested: 40, admitted: 40, starved: false });
  harness.bus.emit('run:waveCleared', { wave: 32, requested: 40, admitted: 40, starved: false });
  // A duplicate receipt for the same round must not double-bank the twist.
  harness.bus.emit('run:waveCleared', { wave: 31, requested: 40, admitted: 40, starved: false });
  harness.state.run.wave = 33;
  const result = dieAndReadResult(harness);
  assert.deepEqual(result.endlessTwistsBeaten, [
    { wave: 31, id: 'fast_fodder', name: 'Fast Fodder' },
    { wave: 32, id: 'mine_garden', name: 'Mine Garden' },
  ]);
  const line = runOverTwistsLine(result);
  assert.equal(line.main, 'Fast Fodder · Mine Garden');
  assert.match(line.detail, /2 twists beaten, rounds 31–32/);
});

test('a run that never passed round 30 carries no twist ledger and no Run Over line', () => {
  const harness = bootResults();
  harness.bus.emit('run:waveCleared', { wave: 30, requested: 40, admitted: 40, starved: false });
  harness.state.run.wave = 30;
  const result = dieAndReadResult(harness);
  assert.equal(result.endlessTwistsBeaten, undefined);
  assert.equal(runOverTwistsLine(result), null);
  assert.equal(runOverTwistsLine({}), null);
  assert.equal(runOverTwistsLine(null), null);
});
