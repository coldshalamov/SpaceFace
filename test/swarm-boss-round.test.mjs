// SF-068 — a boss round is ammunition, not escorts as chores.
//
// The champion is the work, so the round around it is composed, not padded: the opening chaff
// draws only from the light pursuer roles the room's berm, mines and pull can be fed, the
// stream keeps bending light so the reduced swarm stays ammunition, and the quota/concurrency
// shrink because the boss itself is the fight. Boss progress is still honest damage — the
// champion is a real cohort body that must be defeated, never a minion-count gate.

import test from 'node:test';
import assert from 'node:assert/strict';

import { planWave } from '../src/systems/survivalWavePlanner.js';
import {
  SWARM_FODDER_ROLES,
  SWARM_RULESET,
  swarmBossFor,
  swarmConcurrent,
  swarmCourseQuota,
  swarmQuota,
  swarmRosterFor,
} from '../src/data/swarmMode.js';
import { swarmCastFor } from '../src/data/swarmCourseCast.js';
import { SURVIVAL_ENDLESS_TWISTS } from '../src/data/survivalWaves.js';

const SEED = 4242;
const ARENA = 'helios_core';

function swarmPlan(wave, opts = {}) {
  return planWave({ seed: SEED, arenaId: ARENA, wave, mode: SWARM_RULESET, ...opts });
}

test('a boss wave fields its champion at tick 0 and owes it as a real kill', () => {
  const plan = swarmPlan(5);
  assert.ok(!plan.error);
  assert.equal(plan.arenaPhase, 'boss');
  assert.equal(plan.objective.kind, 'boss');
  assert.equal(plan.swarm.boss, true);
  assert.equal(plan.swarm.requireBoss, true,
    'the champion is a real cohort body — never a vulnerable-only-after-minions flag');
  const champions = plan.packages.filter((pkg) => pkg.champion === true);
  assert.equal(champions.length, 1);
  assert.equal(champions[0].enemyId, 'dreadnought_boss');
  assert.equal(champions[0].atTick, 0, 'the capital leads the wave, not trails it');
  // The flag rides the schedule so materialization owes it like a debut.
  assert.ok(plan.schedule.some((e) => e.champion === true));
});

test('the champion rotation walks the thirty-round course — capital rows are the exceptions', () => {
  // C01-01: the finite course's six champion rounds — a champion on every fifth round.
  const expected = new Map([[5, 'iron_maw'], [10, 'corsair_wing'], [15, 'mirrorjaw_foreman'],
    [20, 'yardmaster'], [25, 'the_anvil'], [30, 'forge_regent']]);
  for (const [wave, bossId] of expected) {
    const plan = swarmPlan(wave);
    assert.equal(plan.swarm.bossId, bossId, `wave ${wave}`);
    assert.equal(plan.swarm.bossRoom, swarmBossFor(wave).room);
    const championIds = plan.packages.filter((p) => p.champion === true).map((p) => p.enemyId);
    const rosterIds = new Set(swarmRosterFor(wave).map((e) => e.enemyId));
    for (const id of championIds) {
      assert.ok(
        rosterIds.has(id) || id === 'dreadnought_boss'
          || id === 'mirrorjaw_foreman' || id === 'yardmaster' || id === 'forge_regent'
          || id === 'the_anvil',
        `wave ${wave} champion ${id} must be an archetype the player already met — or an authored capital debut`,
      );
    }
  }
  // Past the win every fifth round is still a champion's, walked down the roster in order. The
  // rounds between are ordinary, nobody comes twice running, and the first pass wears no numeral.
  const deepExpected = new Map([[35, 'iron_maw'], [40, 'mirrorjaw_foreman'], [45, 'forge_regent']]);
  let previous = expected.get(30);
  for (let wave = 31; wave <= 45; wave += 1) {
    const { swarm } = swarmPlan(wave);
    const bossId = deepExpected.get(wave) ?? null;
    assert.equal(swarm.boss, bossId !== null, `wave ${wave} is ${bossId ? 'a champion round' : 'an ordinary room'}`);
    assert.equal(swarm.bossId, bossId, `wave ${wave}`);
    if (!bossId) continue;
    assert.notEqual(bossId, previous, `wave ${wave} repeats the last champion`);
    assert.equal(swarm.bossCycle, 0, 'the first deep pass wears no numeral');
    previous = bossId;
  }
});

test('the opening chaff is pure ammunition — light pursuer roles only', () => {
  // The first two champions open with pure ammunition; later bosses legitimately arrive with
  // their own escorts (see swarm-boss-escort), so the law is pinned where it was written.
  for (const wave of [5, 15]) {
    const plan = swarmPlan(wave);
    const chaff = plan.packages.filter(
      (pkg) => !pkg.champion && !pkg.debut && !pkg.wall,
    );
    assert.ok(chaff.length > 0, `wave ${wave} still fields a reduced swarm`);
    for (const pkg of chaff) {
      assert.ok(
        SWARM_FODDER_ROLES.includes(pkg.role),
        `wave ${wave} opening ${pkg.enemyId}/${pkg.role} is escort work, not ammunition`,
      );
      assert.ok(pkg.atTick <= 48, 'the ammunition arrives with the champion, not after');
    }
  }
});

test('the stream keeps feeding light bodies on a boss wave — fodder share bends up', () => {
  // On a course round the stream IS the authored cast: Iron Maw's chaff feeds Detonators,
  // the ammunition its counter asks for — the generated roster never enters the mix.
  const course = swarmPlan(5);
  assert.deepEqual(
    course.swarm.roster.map((e) => e.enemyId).sort(),
    ['detonator_dart', 'wasp_swarmer'],
    'wave 5 streams its authored cast, not the generated roster',
  );
  // The generated ammunition bend still owns the deep ladder's boss rounds.
  const plan = swarmPlan(40);
  const stream = plan.swarm.roster;
  const legal = swarmRosterFor(40);
  assert.equal(stream.length, legal.length, 'every unlocked role keeps its seat');
  // The round's named twist multiplies its own ships first, champion or no champion.
  const twists = plan.swarm.endlessTwists.map(({ id }) => SURVIVAL_ENDLESS_TWISTS.find((row) => row.id === id));
  assert.ok(twists.length > 0);
  for (const entry of stream) {
    const base = legal.find((e) => e.enemyId === entry.enemyId);
    const named = twists.reduce((weight, twist) => weight * (twist.bias[entry.enemyId] ?? 1), base.weight);
    if (SWARM_FODDER_ROLES.includes(entry.role)) {
      assert.ok(entry.weight > named, `${entry.enemyId} fodder share should bend up`);
    } else {
      assert.equal(entry.weight, named, `${entry.enemyId} bends only as the named twist says`);
    }
  }
});

test('the swarm is reduced, not inflated — quota and concurrency shrink, hull untouched', () => {
  const plan = swarmPlan(5);
  assert.equal(plan.swarm.killTarget, swarmCourseQuota(5),
    'wave 5 owes its approved round budget — approved round budgets in swarmCourseCast.js (director 2026-11-20)');
  assert.equal(plan.swarm.concurrent, swarmConcurrent(5));
  assert.ok(plan.swarm.concurrent <= 18, 'a boss room holds fewer bodies so the capital is legible');
  assert.ok(plan.swarm.killTarget > 0, 'the swarm is reduced, not removed — chaff still flows');
  assert.equal(plan.swarm.level, 1, 'no stat inflation — the shape changed, not the numbers');
});

test('a non-boss wave keeps the plain roster, and heavies_only owns its room outright', () => {
  // On the course an ordinary round streams exactly its written cast: nothing doubles a ship.
  for (let wave = 1; wave <= 30; wave += 1) {
    const { swarm } = swarmPlan(wave);
    if (swarm.boss) continue;
    assert.equal(swarm.endlessTwists, undefined, `wave ${wave} carries no deep twist`);
    assert.deepEqual(swarm.roster.map((e) => [e.enemyId, e.weight]),
      swarmCastFor(wave, ARENA).stream.map((e) => [e.enemyId, e.weight]), `wave ${wave} streams its cast as written`);
  }

  // Past the course the only thing that bends a share is the twist the round announces.
  const plain = swarmPlan(31);
  const legal = swarmRosterFor(31);
  assert.equal(plain.swarm.massGap, undefined);
  assert.ok(!plain.swarm.boss);
  assert.equal(plain.swarm.roster.length, legal.length, 'every unlocked role keeps its seat');
  assert.ok(plain.swarm.endlessTwists.length > 0, 'a deep round names its twist');
  const twists = plain.swarm.endlessTwists.map(({ id }) => SURVIVAL_ENDLESS_TWISTS.find((row) => row.id === id));
  for (const entry of plain.swarm.roster) {
    const base = legal.find((e) => e.enemyId === entry.enemyId);
    const named = twists.reduce((weight, twist) => weight * (twist.bias[entry.enemyId] ?? 1), base.weight);
    assert.equal(entry.weight, named, `${entry.enemyId} bends only as the named twist says`);
  }
  assert.equal(plain.swarm.roster.some(
    (e) => !SWARM_FODDER_ROLES.includes(e.role),
  ), true, 'a plain wave keeps its heavies in the stream');

  const heavy = swarmPlan(10, { mutators: ['heavies_only'] });
  assert.ok(!heavy.error);
  for (const entry of heavy.swarm.roster) {
    assert.ok(!SWARM_FODDER_ROLES.includes(entry.role),
      `heavies_only must own the room: ${entry.enemyId} is light`);
  }
  for (const pkg of heavy.packages) {
    assert.ok(!SWARM_FODDER_ROLES.includes(pkg.role) || pkg.champion === true,
      `heavies_only rewrote ${pkg.enemyId} like every other package`);
  }
});

test('build pressure outranks the ammunition bend — the run read wins', () => {
  // Wave 40: the deep ladder's boss round, where the generated bend is still the machinery.
  const plan = swarmPlan(40, { buildSummary: { dominant: 'collision' } });
  assert.ok(!plan.error);
  assert.equal(plan.swarm.buildPressure, 'collision');
  const legal = swarmRosterFor(40);
  const wasp = plan.swarm.roster.find((e) => e.enemyId === 'wasp_swarmer');
  const baseWasp = legal.find((e) => e.enemyId === 'wasp_swarmer');
  assert.equal(wasp.weight, baseWasp.weight,
    'under build pressure the fodder bend does not stack on top');
  // But the build read still lands: the roles that test a collision build carry the pressure scale.
  const anchor = plan.swarm.roster.find((e) => e.role === 'anchor');
  const baseAnchor = legal.find((e) => e.role === 'anchor');
  assert.ok(anchor.weight > baseAnchor.weight, 'the testing roles still carry their bend');
});

test('boss plans are deterministic — same seed, same composition', () => {
  for (const wave of [10, 20, 30, 40]) {
    const a = swarmPlan(wave);
    const b = swarmPlan(wave);
    assert.deepEqual(a.packages, b.packages, `wave ${wave} packages drifted`);
    assert.deepEqual(a.swarm.roster, b.swarm.roster);
  }
});
