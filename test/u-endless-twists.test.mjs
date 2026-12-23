// fh2-u-endless-twists — past round 30, endless rounds stack named twists and
// Run Over reads the ledger back.
//
// Every assertion drives the LIVE producer: rounds are built by the real
// planWave (the planner the run launches from), the HUD line is built from a
// real plan's swarm block, and the ledger is banked by emitting the real
// run:waveCleared seam into survivalResults — never by hand-setting a field.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { runSession } from '../src/systems/runSession.js';
import {
  SWARM_RULESET,
  bossPackagesFor,
  isSwarmBossWave,
  swarmBossFor,
  swarmNextBossFor,
  swarmRosterFor,
} from '../src/data/swarmMode.js';
import { swarmCourseFor } from '../src/data/swarmCourse.js';
import { swarmCastFor } from '../src/data/swarmCourseCast.js';
import {
  SURVIVAL_ENDLESS_TWISTS,
  survivalEndlessTwistCountFor,
  survivalEndlessTwistsFor,
  waveHealthOverrideIssues,
} from '../src/data/survivalWaves.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { endlessTwistBannerText } from '../src/ui/survivalHud.js';
import { isSwarmEventWave, swarmEventFor } from '../src/data/swarmEvents.js';
import { swarmResumeFor, writeSwarmResume } from '../src/systems/survivalRecords.js';
import { survivalResults, RESULTS_DEATH_DELAY_S } from '../src/systems/survivalResults.js';
import { runOverTwistsLine } from '../src/ui/screens/crucible.js';

const SEED = 73311;
const ARENA = 'helios_core';

function planFor(wave, seed = SEED, arenaId = ARENA) {
  return planWave({ seed, arenaId, wave, ruleset: SWARM_RULESET });
}

/** Bodies per ship in a list of packages. */
function bodyCounts(packages) {
  const counts = {};
  for (const pkg of packages) counts[pkg.enemyId] = (counts[pkg.enemyId] || 0) + pkg.count;
  return counts;
}

test('rounds 1-30 carry no twist: the opening, the reinforcements and the champion are only what the course wrote', () => {
  for (let wave = 1; wave <= 30; wave += 1) {
    const plan = planFor(wave);
    const cast = swarmCastFor(wave, ARENA);
    assert.equal('endlessTwists' in plan.swarm, false, `wave ${wave} must not carry twists`);
    assert.deepEqual(survivalEndlessTwistsFor(wave, { boss: isSwarmBossWave(wave) }), []);
    assert.equal(plan.swarm.boss, wave % 5 === 0, `wave ${wave} boss cadence`);
    const champion = plan.swarm.boss ? bossPackagesFor(swarmBossFor(wave)) : [];
    const closer = cast.closer ? [{ ...cast.closer, count: 1 }] : [];
    assert.deepEqual(bodyCounts(plan.packages), bodyCounts([...champion, ...cast.packages, ...closer]),
      `wave ${wave} opens with its written ships and no others`);
    assert.deepEqual(plan.swarm.roster.map((row) => [row.enemyId, row.weight]),
      cast.stream.map((row) => [row.enemyId, row.weight]), `wave ${wave} reinforcements keep their written shares`);
    assert.equal(plan.arenaPhase, swarmCourseFor(wave, ARENA).room.phase, `wave ${wave} keeps its written room law`);
  }
});

test("a round's named twist reaches its reinforcements whatever the build and whatever the round", () => {
  const byId = new Map(SURVIVAL_ENDLESS_TWISTS.map((row) => [row.id, row]));
  const shapes = { boss: 0, wall: 0, act: 0, plain: 0 };
  for (let wave = 31; wave <= 100; wave += 1) {
    const plain = new Map(swarmRosterFor(wave).map((row) => [row.enemyId, row.weight]));
    for (const dominant of [null, 'collision', 'orbit', 'chain']) {
      const { swarm } = planWave({ seed: SEED, arenaId: ARENA, wave, ruleset: SWARM_RULESET,
        buildSummary: dominant && { dominant } });
      shapes[swarm.boss ? 'boss' : swarm.massGap ? 'wall' : swarm.act ? 'act' : 'plain'] += 1;
      for (const row of swarm.roster) {
        const named = swarm.endlessTwists.reduce((weight, { id }) => weight * (byId.get(id).bias[row.enemyId] ?? 1),
          plain.get(row.enemyId));
        assert.ok(row.weight >= named, `wave ${wave}, ${dominant ?? 'no'} build: ${row.enemyId} lost the twist's share`);
      }
    }
  }
  assert.ok(Object.values(shapes).every((count) => count > 0), 'every kind of deep round was planned');
});

test('round 31+ carries stacked named twists through the live planner, compatible and within the opening cap', () => {
  const byId = new Map(SURVIVAL_ENDLESS_TWISTS.map((row) => [row.id, row]));
  assert.deepEqual(waveHealthOverrideIssues(SURVIVAL_ENDLESS_TWISTS), [],
    'twists scale by composition, never HP or damage terms');
  // fh2-u-endless-twists-F: the sweep now runs rounds 31–300 over several
  // seeds and arenas (the old range stopped at 120, before the starved
  // boss-wave openings at 155/165). Boss rounds stack at most two twists.
  for (const seed of [SEED, 7, 4242]) for (const arenaId of [ARENA, 'lagrange_crucible']) for (let wave = 31; wave <= 300; wave += 1) {
    const plan = planFor(wave, seed, arenaId);
    assert.notEqual(plan.ok, false, `wave ${wave} plan invalid: ${JSON.stringify(plan.issues || [])}`);
    const twists = plan.swarm.endlessTwists;
    assert.ok(Array.isArray(twists) && twists.length >= 1, `wave ${wave} carries twists`);
    assert.equal(twists.length, survivalEndlessTwistCountFor(wave, isSwarmBossWave(wave)), `wave ${wave} twist stack depth`);
    if (isSwarmBossWave(wave)) assert.ok(twists.length <= 2, `boss wave ${wave} stacks at most two twists`);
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
  // fh2-u-endless-twists-F — ONE ordinal clock past the win: the endless boss
  // ordinal walks the full roster in order (35 iron_maw, 40 mirrorjaw, 45 forge,
  // 50 corsair, 55 anvil, 60 quiet…), so no two adjacent boss rounds repeat.
  assert.equal(swarmBossFor(35).id, 'iron_maw');
  assert.equal(swarmBossFor(40).id, 'mirrorjaw_foreman');
  assert.equal(swarmBossFor(45).id, 'forge_regent');
  assert.equal(swarmBossFor(55).id, 'the_anvil');
  assert.equal(swarmBossFor(60).id, 'quiet_choir');
  assert.equal(swarmBossFor(65).id, 'brood_queen');
  assert.equal(swarmBossFor(65).label, 'Brood Queen');
  assert.equal(swarmBossFor(80).id, 'casket_worm');
  assert.equal(swarmBossFor(105).label, 'Iron Maw II', 'cycle 1 opens at the 15th endless boss');
  assert.equal(swarmBossFor(150).id, 'casket_worm');
  assert.equal(swarmBossFor(150).cycle, 1);
  // The forward call lands on the next fifth round past the win.
  assert.equal(swarmNextBossFor(31).wave, 35);
  assert.equal(swarmNextBossFor(31).id, 'iron_maw');
  assert.equal(swarmNextBossFor(77).id, 'casket_worm');
  assert.equal(swarmNextBossFor(77).wave, 80);
});

test('through the real planner: no two adjacent endless boss rounds repeat a champion (35..999), every champion fields before any repeat', () => {
  const ids = [];
  for (let wave = 35; wave <= 999; wave += 5) {
    const plan = planFor(wave);
    assert.equal(plan.swarm.boss, true, `wave ${wave} is a boss round`);
    ids.push(plan.swarm.bossId);
  }
  for (let i = 1; i < ids.length; i += 1) {
    assert.notEqual(ids[i], ids[i - 1], `adjacent boss rounds ${i} and ${i + 1} repeat ${ids[i]}`);
  }
  assert.equal(new Set(ids.slice(0, 14)).size, 14, 'the first fourteen endless bosses are the whole roster, distinct');
});

test('past round 30 the major event band deals again on ≡3 rounds — through the real planner consult, never on a boss wave, rounds 1-30 unchanged', () => {
  const majors = [];
  for (let wave = 1; wave <= 150; wave += 1) {
    const major = isSwarmEventWave(wave);
    assert.equal(major, wave <= 30 ? false : wave % 5 === 3 && !isSwarmBossWave(wave), `wave ${wave} major flag`);
    if (!major) continue;
    majors.push(wave);
    assert.equal(isSwarmBossWave(wave), false, `major wave ${wave} is never a boss wave`);
    const card = swarmEventFor({ arenaId: ARENA, wave, seed: SEED });
    assert.ok(card && card.id, `major wave ${wave} deals a named event card`);
    assert.notEqual(planFor(wave).ok, false, `major wave ${wave} plans through the real planner`);
    // The second opening body of every twist on the banner fields (planner-level check).
    const plan = planFor(wave);
    const byId = new Map(SURVIVAL_ENDLESS_TWISTS.map((row) => [row.id, row]));
    for (const twist of plan.swarm.endlessTwists || []) {
      for (const spec of byId.get(twist.id).opening || []) {
        assert.ok(plan.packages.some((pkg) => pkg.enemyId === spec.enemyId),
          `wave ${wave} twist ${twist.id} fields ${spec.enemyId}`);
      }
    }
  }
  assert.ok(majors.length >= 20, `major waves exist in 31-150 (${majors.join(',')})`);
  assert.equal(majors[0], 33);
});

test('two seeds deal different twist orders; one seed is stable', () => {
  const sequenceFor = (seed) => Array.from({ length: 15 }, (_, i) => {
    const wave = 31 + i;
    return planFor(wave, seed).swarm.endlessTwists.map((twist) => twist.id).join('+');
  });
  assert.notDeepEqual(sequenceFor(7), sequenceFor(SEED), 'different run seeds deal different twist orders');
  assert.deepEqual(sequenceFor(SEED), sequenceFor(SEED), 'the same seed deals the same order again');
  assert.equal(
    survivalEndlessTwistsFor(31, { seed: SEED }).map((t) => t.id).join('+'),
    planFor(31).swarm.endlessTwists.map((t) => t.id).join('+'),
    'the generator consult and the planner agree for the run seed');
});

test('the round banner names the stacked twists from the real plan (and derives the same names pre-plan)', () => {
  // Seed 73311's per-run offset seats wave 31 on Double Champions.
  assert.equal(endlessTwistBannerText(31, planFor(31).swarm), 'Double Champions');
  assert.equal(endlessTwistBannerText(31, null, SEED), 'Double Champions',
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

function bootResults(resume = null) {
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
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: SWARM_RULESET, seed: 7, arenaId: ARENA,
    ...(resume ? { resume } : {}) });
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
  // Seed 7's per-run offset seats wave 31 on Screen Wall, 32 on Heavy Weather —
  // derived from the live generator for this harness's seed, not hand-set.
  const expectedRow = (wave) => survivalEndlessTwistsFor(wave, { boss: isSwarmBossWave(wave), seed: 7 })
    .map((twist) => ({ wave, id: twist.id, name: twist.name }));
  assert.deepEqual(result.endlessTwistsBeaten, [...expectedRow(31), ...expectedRow(32)]);
  const line = runOverTwistsLine(result);
  assert.equal(line.main, 'Screen Wall · Heavy Weather');
  assert.match(line.detail, /2 twists beaten, rounds 31–32/);
});

test('the twist ledger survives a checkpoint resume through the real serialize/restore, with the same twist order', () => {
  const first = bootResults();
  first.bus.emit('run:waveCleared', { wave: 31, requested: 40, admitted: 40, starved: false });
  first.bus.emit('run:waveCleared', { wave: 32, requested: 40, admitted: 40, starved: false });
  const telemetry = first.state.run.telemetry;
  const banked = telemetry.endlessTwistsBeaten;
  assert.ok(Array.isArray(banked) && banked.length === 2, 'the results owner mirrors the ledger onto the run bag');
  const offset = telemetry.endlessTwistOffset;
  assert.ok(Number.isInteger(offset) && offset >= 0, 'the per-run twist offset is stamped on the run bag');

  // The checkpoint slot, written the way survivalRun writes it and read back
  // through the real normalizer on an in-memory store.
  const store = new Map();
  const storage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => { store.set(key, String(value)); },
  };
  assert.equal(writeSwarmResume({
    wave: 33, seed: 7, arenaId: ARENA, ruleset: SWARM_RULESET,
    ship: { defId: 'test_hull', loadout: [] },
    run: {
      wave: 32, telemetry,
      endlessTwistsBeaten: banked, endlessTwistOffset: offset,
    },
  }, storage), true, 'the checkpoint slot writes');
  const restored = swarmResumeFor(null, storage);
  assert.ok(restored, 'the checkpoint slot reads back');
  assert.deepEqual(restored.run.endlessTwistsBeaten, banked, 'the ledger rides the slot');
  assert.equal(restored.run.endlessTwistOffset, offset, 'the twist-order offset rides the slot');

  // An old checkpoint without the fields normalizes to the empty ledger.
  const legacyStore = new Map();
  const legacyStorage = {
    getItem: (key) => (legacyStore.has(key) ? legacyStore.get(key) : null),
    setItem: (key, value) => { legacyStore.set(key, String(value)); },
  };
  assert.equal(writeSwarmResume({
    wave: 33, seed: 7, arenaId: ARENA, ruleset: SWARM_RULESET,
    ship: { defId: 'test_hull', loadout: [] },
    run: { wave: 32, telemetry: {} },
  }, legacyStorage), true);
  assert.deepEqual(swarmResumeFor(null, legacyStorage).run.endlessTwistsBeaten, [],
    'an old checkpoint reads the empty ledger default');

  const second = bootResults(restored);
  assert.equal(second.state.run.telemetry.endlessTwistOffset, offset,
    'one seed keeps the same twist order across the save/restore');
  second.bus.emit('run:waveCleared', { wave: 33, requested: 40, admitted: 40, starved: false });
  second.state.run.wave = 33;
  const result = dieAndReadResult(second);
  const expectedRow = (wave) => survivalEndlessTwistsFor(wave, { boss: isSwarmBossWave(wave), seed: 7 })
    .map((twist) => ({ wave, id: twist.id, name: twist.name }));
  assert.deepEqual(result.endlessTwistsBeaten, [...expectedRow(31), ...expectedRow(32), ...expectedRow(33)],
    'twists beaten before the checkpoint are still on the Run Over ledger after resume');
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
