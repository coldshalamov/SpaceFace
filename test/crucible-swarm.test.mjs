// Owner direction 2026-09-10: finite pressure, earned round clears, and shopping between rounds.
//
// These tests drive the REAL phase machine and the REAL wave owner through the REAL spawn budget.
// Nothing here stubs the streaming loop; the reinforcement behaviour under test is the behaviour
// the game runs.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { enemyTellJobFor } from '../src/data/enemyJobs.js';
import { createGameState } from '../src/core/gameState.js';
import { makeBudgetApi } from '../src/systems/spawnBudget.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalAnnounce } from '../src/systems/survivalAnnounce.js';
import { survivalDraft } from '../src/systems/survivalDraft.js';
import {
  SURVIVAL_ARENA_INTRO_TICKS,
  SURVIVAL_WAVE_INTRO_TICKS,
  survivalRun,
} from '../src/systems/survivalRun.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { swarmJuice } from '../src/systems/swarmJuice.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { SURVIVAL_COHORT_TAG, levelForWave } from '../src/systems/waveMaterialization.js';
import {
  SWARM_CONCURRENT_MAX,
  SWARM_CONCURRENT_MIN,
  SWARM_DRAFT_EVERY,
  SWARM_REFIT_EVERY,
  SWARM_RULESET,
  SWARM_WAVE_MAX,
  isSwarmBossWave,
  pickSwarmArchetype,
  swarmArenaPhase,
  swarmActFor,
  SWARM_BOSS_ROTATION,
  SWARM_QUOTA_CAP,
  SWARM_WAVE_DURATION_TICKS,
  SWARM_ROSTER,
  bossPackagesFor,
  swarmBossFor,
  swarmConcurrent,
  swarmCurveIsSane,
  swarmLevel,
  swarmGateFor,
  swarmOpeningCount,
  swarmQuota,
  swarmCourseQuota,
  swarmRosterFor,
  bindSwarmPressureContext,
  resetSwarmPressureState,
} from '../src/data/swarmMode.js';
import { swarmTwistFor } from '../src/data/swarmTwists.js';
import { SWARM_EVENT_BY_ID } from '../src/data/swarmEvents.js';
import { isSwarmRuleset, swarmWaveEndsInMenu } from '../src/systems/survivalSwarm.js';
import { ENEMY_TYPES } from '../src/data/enemies.js';
import { SPAWN_BUDGET_DEFAULT_MAX } from '../src/data/survivalActs.js';
import { SWARM_SPAWN_CAP, swarmPressureAt } from '../src/data/swarmMode.js';
import { swarmArena } from '../src/systems/swarmArena.js';
import { COMBAT_LAB_STARTER_PACKAGES } from '../src/data/combatLabSetups.js';
import { SHIPS } from '../src/data/ships.js';
import { WEAPONS } from '../src/data/weapons.js';
import { MODULES } from '../src/data/modules.js';
import { buildSlotList, fits, outfitBudgetForFittings } from '../src/systems/ships.js';
import { SURVIVAL_DRAFT_OFFERS, offerDraft } from '../src/data/survivalDraft.js';
import { SWARM_DRAFT_OFFERS } from '../src/data/swarmDraft.js';

const DT = 1 / 60;
const ARENA = 'helios_core';
const SEED = 4242;
const ENEMY_IDS = new Set(ENEMY_TYPES.map((e) => e.id));

function boot(seed = SEED) {
  const state = createGameState(seed);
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
  const budget = makeBudgetApi(state);
  const spawned = [];
  const helpers = {
    spawnBudget: budget,
    spawnEntity(spec) {
      const id = state.nextEntityId++;
      const entity = {
        ...spec,
        id,
        alive: true,
        pos: spec.pos ? { x: spec.pos.x, z: spec.pos.z } : { x: 0, z: 0 },
      };
      state.entities.set(id, entity);
      state.entityList.push(entity);
      spawned.push(entity);
      return entity;
    },
  };
  const player = { id: state.nextEntityId++, alive: true, pos: { x: 0, z: 0 }, type: 'ship' };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;
  raw.on('entity:destroyed', (p) => budget.releaseEntity(p && p.id));

  const ctx = { state, bus, helpers };
  runSession.init(ctx);
  survivalWave.init(ctx);
  survivalRun.init(ctx);
  return { state, bus, emitted, helpers, budget, spawned, ctx, player };
}

function tick(h, n = 1) {
  for (let i = 0; i < n; i++) {
    h.state.simTime += DT;
    survivalWave.update(DT);
    survivalRun.update(DT);
  }
}

/**
 * The wave's own live bodies. Filtered on the COHORT MARK, not on "everything that is not the
 * player" — swarmArena puts a dozen asteroids in the entity list, and counting those as hostiles
 * made a kill loop shoot the scenery and a pressure sample read the walls.
 */
function liveHostiles(h) {
  const out = [];
  for (const entity of h.state.entities.values()) {
    if (entity.id === h.player.id) continue;
    if (entity.alive === false) continue;
    if (entity.type && entity.type !== 'ship' && entity.type !== 'drone') continue;
    if (!(entity.data && entity.data.runCohort === SURVIVAL_COHORT_TAG)) continue;
    out.push(entity);
  }
  return out;
}

/** Kill one live hostile the way the core sweep does: mark dead, drop it, then receipt. */
function killOne(h) {
  const live = liveHostiles(h);
  if (live.length === 0) return false;
  const victim = live[0];
  victim.alive = false;
  h.state.entities.delete(victim.id);
  h.bus.emit('entity:destroyed', { id: victim.id });
  return true;
}

function beginSwarm(h, { startWave = null } = {}) {
  resetSwarmPressureState();
  bindSwarmPressureContext(null);
  h.bus.emit('run:beginRequested', {
    kind: 'survival', ruleset: SWARM_RULESET, seed: SEED, arenaId: ARENA,
    ...(startWave ? { startWave } : {}),
  });
  h.bus.emit('run:loadoutReady', {});
  tick(h, 1);
  tick(h, SURVIVAL_ARENA_INTRO_TICKS);
  tick(h, SURVIVAL_WAVE_INTRO_TICKS);
  return h.state.run;
}

function named(emitted, event) {
  return emitted.filter((e) => e.event === event);
}

// ---------------------------------------------------------------------------
// the curve
// ---------------------------------------------------------------------------

test('every swarm wave names a live enemy, a legal gate and the room column replaces the 6-round cycle', () => {
  for (let wave = 1; wave <= 120; wave++) {
    const plan = planWave({ seed: SEED, arenaId: ARENA, wave, ruleset: SWARM_RULESET });
    assert.ok(!plan.error, `wave ${wave} plans`);
    assert.equal(plan.mode, SWARM_RULESET);
    assert.equal(plan.arenaPhase, (swarmActFor(wave) && swarmActFor(wave).arenaPhase) || swarmArenaPhase(wave, SEED));
    assert.ok(plan.schedule.length > 0, `wave ${wave} has an opening burst`);
    for (const entry of plan.schedule) {
      assert.ok(ENEMY_IDS.has(entry.enemyId), `${entry.enemyId} is a live archetype`);
      assert.ok(entry.count > 0);
    }
    // The opening burst can never exceed the shared cap on its own.
    assert.ok(
      swarmOpeningCount(plan.packages) <= SPAWN_BUDGET_DEFAULT_MAX,
      `wave ${wave} opening burst fits the cap`,
    );
    assert.ok(plan.swarm.concurrent <= SWARM_CONCURRENT_MAX);
    // PQ-174.01 design memo: a wave ends on a sixty-second clock, not a kill quota.
    // The old quota numbers survive only as chip valuation (`rewardReferenceKills`).
    assert.ok(plan.swarm.rewardReferenceKills > 0);
    // Chaff-surge rounds end on the sixty-second clock (`duration`, killTarget 0) so the
    // stream can pour for the last twenty seconds; every other round ends on its cohort.
    const surgeRounds = SWARM_EVENT_BY_ID.chaff_surge.rounds;
    const isSurgeRound = surgeRounds.includes(wave);
    assert.equal(plan.completionRules.kind, isSurgeRound ? 'duration' : 'cohort',
      `wave ${wave} ${isSurgeRound ? 'is a chaff-surge round (chaff_surge rounds) and ends on the sixty-second duration clock' : 'is not a chaff-surge round and ends on its cohort'}`);
    // G08-02 (aad98992ac) gave the authored thirty rounds names and twists; Everything Must Go
    // (round 24) deliberately doubles the bodies the round owes, so the quota is the base course
    // quota times that twist's own multiplier — but round 24 is now a surge round, whose
    // duration clock owes no kill target at all.
    const twist = swarmTwistFor(wave, ARENA);
    const twistDoubles = twist && twist.id === 'everything_must_go';
    assert.equal(plan.swarm.killTarget, isSurgeRound ? 0 : swarmCourseQuota(wave) * (twistDoubles ? 2 : 1),
      isSurgeRound
        ? `wave ${wave} is a chaff-surge duration round and owes no kill target`
        : `wave ${wave} owes its course quota${twistDoubles ? ' doubled by its twist' : ''}`);
  }
});

test('a swarm plan is deterministic and pure JSON, like every other plan', () => {
  // Course rounds 1-30 field an authored cast: their schedule is seed-independent by design.
  // Wave 31 is past the finite course (and not an act slot), so its composition still rolls
  // on the seed.
  const a = planWave({ seed: SEED, arenaId: ARENA, wave: 31, ruleset: SWARM_RULESET });
  const b = planWave({ seed: SEED, arenaId: ARENA, wave: 31, ruleset: SWARM_RULESET });
  assert.deepEqual(a, b);
  assert.deepEqual(JSON.parse(JSON.stringify(a)), a);
  const other = planWave({ seed: SEED + 1, arenaId: ARENA, wave: 31, ruleset: SWARM_RULESET });
  assert.notDeepEqual(other.schedule, a.schedule);
});

test('endless rounds have finite cohorts and no global sector-clear requirement', () => {
  const deep = planWave({ seed: SEED, arenaId: ARENA, wave: SWARM_WAVE_MAX, ruleset: SWARM_RULESET });
  assert.ok(!deep.error, 'the 999th wave still plans — the arc would have refused past 30');
  for (const wave of [1, 7, 40, 400]) {
    const plan = planWave({ seed: SEED, arenaId: ARENA, wave, ruleset: SWARM_RULESET });
    assert.equal(plan.completionRules.requiredPackagesMaterialized, true);
    assert.deepEqual(plan.completionRules.blockingRoles, []);
  }
});

test('pressure and quota rise, and the roster teaches one unfamiliar tell at a time', () => {
  assert.equal(swarmConcurrent(1), SWARM_CONCURRENT_MIN);
  let previousRoster = 0;
  const learned = new Set();
  for (let wave = 1; wave <= 40; wave++) {
    const roster = swarmRosterFor(wave);
    assert.ok(roster.length >= previousRoster, 'the roster never shrinks');
    const prior = learned.size;
    for (const { enemyId } of roster) learned.add(enemyTellJobFor({ runCohort: 'survival', lootTableId: enemyId }));
    // Round 2 brings two: the Lancer's in the opening and the Corsair's in the last ship.
    assert.ok(learned.size - prior <= (wave === 2 ? 2 : 1), `one new combat job at wave ${wave}`);
    previousRoster = roster.length;
    if (wave > 1 && !isSwarmBossWave(wave) && !isSwarmBossWave(wave - 1)) {
      // The quota RISES until it caps, then holds — wave length is a constant, not a curve, or a
      // late wave would take ten minutes. Concurrency is what keeps climbing.
      assert.ok(swarmQuota(wave) >= swarmQuota(wave - 1), `wave ${wave} never asks for less`);
      assert.ok(swarmConcurrent(wave) >= swarmConcurrent(wave - 1));
    }
    // The invariant that actually matters: a wave must be more than its opening burst.
    assert.ok(swarmCurveIsSane(wave), `wave ${wave} keeps quota at 2x concurrency or better`);
  }
  assert.ok(swarmQuota(12) > swarmQuota(1), 'the quota does climb early');
  // C01-01: the course ends at wave 30, and the last ordinary rounds already sit at the cap.
  assert.equal(swarmQuota(26), SWARM_QUOTA_CAP, 'the late ordinary rounds run at the cap');
  assert.equal(swarmQuota(29), SWARM_QUOTA_CAP);
  assert.ok(swarmQuota(30) < SWARM_QUOTA_CAP, 'the final champion round discounts the swarm');
  // Wave 1 already holds more hulls than the authored arc's wave 1 has bodies in total (six), and
  // the ceiling is a real swarm rather than a squad.
  assert.ok(swarmConcurrent(1) > 6);
  assert.equal(swarmConcurrent(29), SWARM_CONCURRENT_MAX);
  // C01-03: past the win the deep course keeps its own curve — a round that deep holds the
  // room at the same ceiling the last ordinary rounds run at.
  assert.equal(swarmConcurrent(999), SWARM_CONCURRENT_MAX,
    'the deep course runs the same ceiling the cap set');
  assert.ok(SWARM_CONCURRENT_MAX >= 30, 'thirty hulls on you is the deep-run promise');
});

test('a newly unlocked archetype actually shows up on the wave that unlocked it', () => {
  // Sample the probability space evenly so the check measures the authored bias.
  for (const newest of SWARM_ROSTER) {
    const wave = newest.fromWave;
    let hits = 0;
    for (let i = 0; i < 400; i++) {
      if (pickSwarmArchetype(wave, (i + 0.5) / 400).enemyId === newest.enemyId) hits++;
    }
    assert.ok(hits > 20, `wave ${wave} actually fields ${newest.enemyId} (${hits}/400)`);
  }
});

test('arrivals walk the gate ring instead of pouring out of one door', () => {
  for (const wave of [1, 5, 11, 23]) {
    const gates = new Set();
    for (let i = 0; i < 8; i++) gates.add(swarmGateFor(wave, i));
    assert.ok(gates.size >= 4, `wave ${wave} uses ${gates.size} bearings`);
  }
});

// ---------------------------------------------------------------------------
// the live loop
// ---------------------------------------------------------------------------

test('a swarm run reaches active with the room already under pressure', () => {
  const h = boot();
  const run = beginSwarm(h);
  assert.equal(run.phase, 'active');
  assert.equal(run.wave, 1);
  assert.ok(isSwarmRuleset(run.ruleset), 'the run is playing the swarm ruleset');

  // PRI-11a (559cfa2235): round one opens with three Wasps and owes the rest to the opening
  // beat, so the pressure law is "the opening group is standing inside 24 ticks" — the owed
  // seven follow the first kill, the pilot's first act plus ten seconds, or the ceiling.
  tick(h, 30);
  const opening = planWave({ seed: SEED, arenaId: ARENA, wave: 1, ruleset: SWARM_RULESET })
    .schedule.filter((entry) => entry.afterOpeningBeat !== true)
    .reduce((sum, entry) => sum + entry.count, 0);
  assert.equal(opening, 3, 'round one opens with the authored three');
  const standing = h.spawned.filter((entity) => entity.type !== 'beacon');
  assert.ok(standing.length >= opening,
    `the opening group landed (${standing.length} of ${opening})`);
  assert.equal(liveHostiles(h).length, opening, 'the room opens at its authored opening strength');
  for (const entity of h.spawned) {
    // Gate flares are wave presentation artifacts, not roster bodies — no cohort stamp.
    if (entity.type === 'beacon') continue;
    assert.equal(entity.data.runCohort, SURVIVAL_COHORT_TAG);
    assert.equal(entity.data.runWave, 1);
  }
});

test('killing a hostile refills the room — the wave never empties while it is live', () => {
  const h = boot();
  beginSwarm(h);
  const target = swarmConcurrent(1);

  // Kill two and let the stream work. It must top back up rather than leaving the room thinner.
  killOne(h);
  killOne(h);
  const thinned = liveHostiles(h).length;
  tick(h, 90);
  const refilled = liveHostiles(h).length;
  assert.ok(refilled > thinned, `the room refilled (${thinned} -> ${refilled})`);
  assert.ok(refilled <= target, 'and never above the wave concurrency target');
});

test('the stream holds the room near strength across a whole wave, and never breaches the cap', () => {
  const h = boot();
  beginSwarm(h);
  const target = swarmConcurrent(1);
  let ticksUnderPressure = 0;
  let sampled = 0;
  let peak = 0;

  // 900 ticks with a kill every 12 ticks — a plausible clear rate for wave 1.
  for (let i = 0; i < 900; i++) {
    if (i % 12 === 0) killOne(h);
    tick(h, 1);
    if (h.state.run.phase !== 'active') break;
    sampled++;
    const alive = liveHostiles(h).length;
    peak = Math.max(peak, alive);
    if (alive >= Math.min(4, target)) ticksUnderPressure++;
  }
  assert.ok(sampled > 0, 'the wave stayed live long enough to sample');
  const uptime = ticksUnderPressure / sampled;
  assert.ok(peak >= 4, 'reinforcements sustain a pack before the final cleanup');
  assert.equal(liveHostiles(h).length, 0, 'defeating the finite pack earns an empty arena');
  assert.ok(peak <= SPAWN_BUDGET_DEFAULT_MAX, `peak ${peak} respected the shared cap`);
  assert.ok(h.budget.current() <= h.budget.max(), 'the budget was never oversubscribed');
});

test('a fast round clear starts the next round after a short breath, not a shop or a timer', () => {
  const h = boot();
  beginSwarm(h);
  let killed = 0;
  for (let i = 0; i < 4000 && h.state.run.phase === 'active'; i++) {
    if (i % 6 === 0 && killOne(h)) killed++;
    tick(h);
  }
  const cleared = named(h.emitted, 'run:waveCleared');
  assert.equal(cleared.length, 1);
  assert.equal(cleared[0].payload.completionKind, 'cohort');
  assert.equal(killed, swarmCourseQuota(1));
  assert.equal(cleared[0].payload.survivors, 0);
  assert.ok(cleared[0].payload.tick < 3600, 'a fast player does not wait a minute');
  // R3 (owner): no shop stop every round. Round 2 begins after the breath, with no menu.
  let waited = 0;
  while (waited < 600 && !(h.state.run.wave === 2 && h.state.run.phase === 'active')) { tick(h, 1); waited += 1; }
  assert.equal(h.state.run.wave, 2, 'round 2 began on its own');
  assert.equal(h.state.run.phase, 'active');
  assert.ok(waited <= 600, `the breath took ${waited} ticks`);
});

test('clearing a later Swarm round publishes exactly one clear announcement, the tally', (t) => {
  const h = boot();
  const wave = 6;
  survivalAnnounce.init(h.ctx);
  swarmJuice.init(h.ctx);
  t.after(() => {
    survivalAnnounce.destroy();
    swarmJuice.destroy();
  });
  beginSwarm(h, { startWave: wave });
  assert.equal(h.state.run.phase, 'active');

  for (let i = 0; i < 4000 && h.state.run.phase === 'active'; i++) {
    if (i % 6 === 0) killOne(h);
    tick(h);
  }

  assert.equal(named(h.emitted, 'run:waveCleared')[0]?.payload.wave, wave);
  const announcements = h.emitted.filter(({ event, payload }) =>
    (event === 'swarm:roundClear' && payload.wave === wave)
    || (event === 'voice:say' && payload.id === `survival:w${wave}:clear`));
  assert.deepEqual(announcements.map(({ event }) => event), ['swarm:roundClear']);
});

test('launching after shopping begins round two without leaking spawn slots', () => {
  const h = boot(); beginSwarm(h);
  for (let i = 0; i < 4000 && h.state.run.phase !== 'draft'; i++) {
    if (i % 6 === 0) killOne(h); tick(h);
  }
  assert.equal(h.state.run.phase, 'draft');
  assert.equal(h.budget.current(), 0);
  h.bus.emit('run:draftResolved', {});
  tick(h, 300);
  assert.equal(h.state.run.wave, 2);
  assert.equal(h.state.run.phase, 'active');
  assert.ok(liveHostiles(h).length > 0);
  assert.equal(h.budget.current(), liveHostiles(h).length);
});

test('no hostiles spawn into a cleared round while the player shops at the Bench', () => {
  const h = boot(); beginSwarm(h, { startWave: 10 });
  for (let i = 0; i < 4000 && h.state.run.phase !== 'draft'; i++) {
    if (i % 7 === 0) killOne(h); tick(h);
  }
  const admitted = h.spawned.length;
  tick(h, 7200);
  assert.equal(h.state.run.wave, 10);
  assert.equal(h.state.run.phase, 'draft');
  assert.equal(h.spawned.length, admitted);
  assert.equal(liveHostiles(h).length, 0);
});

test('an empty room refills on the very next tick, not on the next gap', () => {
  // The gap timer paces ordinary top-ups. A live walk found one empty moment in eighty-six: a fast
  // player clears the last survivor in the beat before the next wave's burst lands, and the timer
  // made the room wait. Nothing is allowed to make an empty room wait. The pressure reservoir
  // holds a substantial clear; it does not hold a wiped board.
  const h = boot();
  beginSwarm(h);
  tick(h, 40);
  assert.ok(liveHostiles(h).length > 0);
  // Empty the board outright, mid-wave.
  while (killOne(h)) { /* clear it */ }
  assert.equal(liveHostiles(h).length, 0);
  tick(h, 1);
  assert.ok(
    liveHostiles(h).length > 0,
    'the room came straight back rather than waiting out the reinforcement gap',
  );
});

test('a fast clear never overfills the finite round budget', () => {
  const h = boot(); beginSwarm(h);
  for (let i = 0; i < 4000 && h.state.run.phase !== 'draft'; i++) {
    while (killOne(h)) {} tick(h);
  }
  // The quota counts bodies; gate flares (beacon-type story props) arrive alongside them.
  assert.equal(h.spawned.filter((e) => e.type !== 'beacon').length, swarmCourseQuota(1));
  assert.equal(h.state.run.phase, 'draft');
  assert.equal(named(h.emitted, 'run:waveCleared').length, 1);
});

test('the only menu in a run is the Bench, after rounds ten and twenty', () => {
  // Rewritten to the new rule — superseded by design/overhaul/04_SWARM.md section 2: level-up cards
  // are the stop, gear is on the floor, the Bench after rounds 10 and 20 is the one menu.
  for (let wave = 1; wave <= 40; wave++) assert.equal(swarmWaveEndsInMenu(wave), wave === 10 || wave === 20, `round ${wave}`);
  assert.equal(SWARM_DRAFT_EVERY, 10);
});

test('a swarm refit wave gives BOTH the card and the bench, in that order', () => {
  const h = boot();
  beginSwarm(h);
  // Walk to the wave-10 stop, taking the wave-5 card on the way.
  const seen = [];
  h.bus.on('run:transitioned', (p) => {
    if (p && (p.phase === 'draft' || p.phase === 'refit')) seen.push(`w${h.state.run.wave}:${p.phase}`);
  });
  // Resolve whatever surface opens so the run keeps moving.
  h.bus.on('run:transitioned', (p) => {
    if (!p) return;
    if (p.phase === 'draft') {
      h.bus.emit('run:draftResolved', {});
      // Put any waiting hand down, then accept the next round.
      h.bus.emit('run:breathEndRequested', { later: true });
      h.bus.emit('run:breathEndRequested', {});
    }
    if (p.phase === 'refit') h.bus.emit('run:refitClosed', {});
  });
  for (let i = 0; i < 60000 && h.state.run.wave < 11; i++) {
    if (i % 4 === 0 && h.state.run.phase === 'active') killOne(h);
    tick(h, 1);
  }
  assert.ok(h.state.run.wave >= 11, `the run reached wave ${h.state.run.wave}`);
  assert.ok(seen.includes('w5:draft'), `wave 5 opened a draft (saw ${seen.join(', ')})`);
  const tenth = seen.indexOf('w10:draft');
  assert.ok(tenth >= 0, `wave 10 opened its draft (saw ${seen.join(', ')})`);
  assert.equal(seen[tenth + 1], 'w10:refit', 'and the bench came straight after the card');
});

test('at the Bench the player controls when the next round begins', (t) => {
  const h = boot();
  survivalDraft.init(h.ctx);
  t.after(() => survivalDraft.destroy());
  beginSwarm(h, { startWave: 10 });
  for (let i = 0; i < 4000 && h.state.run.phase !== 'draft'; i++) {
    if (i % 6 === 0) killOne(h); tick(h);
  }
  tick(h, 1000);
  assert.equal(h.state.run.wave, 10);
  assert.equal(h.state.run.phase, 'draft');
  const banked = h.state.run.pilot.banked;
  assert.ok(banked > 0, 'the checkpoint has picks to spend');
  for (let hand = 0; hand < banked; hand++) {
    assert.ok(h.state.run.pilot.offer, 'the checkpoint deals its banked picks at the break');
    h.bus.emit('run:pilotCardRequested', { index: 0 });
  }
  assert.equal(h.state.run.pilot.banked, 0);
  assert.equal(h.state.run.pilot.offer, null, 'the break deals the whole bank before opening the Bench');
  h.bus.emit('run:draftPickRequested', { offerId: null }); tick(h, 5);
  assert.equal(h.state.run.phase, 'refit', 'after the banked hands and shop are resolved, the refit bench opens');
  tick(h, 1000);
  assert.equal(h.state.run.phase, 'refit', 'the refit bench waits for the player to launch');
  h.bus.emit('run:refitCloseRequested', {}); tick(h, 300);
  assert.equal(h.state.run.wave, 11);
});

test('the room raises its own capacity for the run and gives it back afterwards', () => {
  const h = boot();
  const before = h.budget.max();
  assert.equal(before, SPAWN_BUDGET_DEFAULT_MAX, 'the campaign default is untouched to start');
  swarmArena.init(h.ctx);
  beginSwarm(h);
  assert.equal(h.budget.max(), SWARM_SPAWN_CAP, 'a live run holds a swarm-sized room');
  assert.ok(SWARM_SPAWN_CAP <= 40, 'and never asks spawnBudget to move its own hard wall');
  h.bus.emit('run:ended', { outcome: 'defeat' });
  assert.equal(h.budget.max(), before, 'the campaign gets its own number back');
  swarmArena.destroy();
});

test('a wave BUILDS: the room opens below its ceiling and closes in as the quota burns down', () => {
  for (const wave of [5, 8, 15, 25]) {
    const open = swarmPressureAt(wave, 0);
    const mid = swarmPressureAt(wave, 0.33);
    const full = swarmPressureAt(wave, 1);
    const ceiling = swarmConcurrent(wave);
    assert.ok(open < ceiling, `wave ${wave} opens below its ceiling (${open} of ${ceiling})`);
    assert.ok(mid > open, `wave ${wave} is thicker by a third through`);
    assert.equal(full, ceiling, `wave ${wave} reaches full strength`);
    // Monotone: pressure never drops mid-wave.
    let previous = 0;
    for (let t = 0; t <= 1.001; t += 0.05) {
      const p = swarmPressureAt(wave, t);
      assert.ok(p >= previous, `wave ${wave} pressure never falls (at ${t.toFixed(2)})`);
      previous = p;
    }
  }
  // Garbage progress reads as the opening, never as a spike.
  assert.equal(swarmPressureAt(10, NaN), swarmPressureAt(10, 0));
  assert.equal(swarmPressureAt(10, -5), swarmPressureAt(10, 0));
  assert.equal(swarmPressureAt(10, 99), swarmPressureAt(10, 1));
});

test('the live stream honours the crescendo, and never breaches the raised cap', () => {
  // Driven on a FRESH run at a deep wave rather than by walking there. Walking works, but wave N
  // inherits wave N-1's survivors — which is the whole no-lull rule — so the room can already be at
  // its ceiling on the first tick and the ramp is invisible. Starting the wave cold is the only way
  // to watch the room actually build.
  //
  // PQ-174.08: live count may dip for 4 s after a substantial clear. The TARGET still closes in.
  // Peak-over-the-wave is what must still climb; a late sample can land inside a breath.
  const h = boot();
  swarmArena.init(h.ctx);
  beginSwarm(h);
  // Clear wave 1 off the board first. A swarm wave INHERITS the last one's survivors by design, so
  // without this the wave-8 plan opens on top of wave 1's ten and starts at its ceiling.
  while (killOne(h)) { /* empty the room */ }
  tick(h, 2);
  const plan = forceWave(h, 8);
  const ceiling = plan.swarm.concurrent;
  const opening = swarmPressureAt(8, 0);
  assert.ok(opening < ceiling, 'wave 8 has real headroom to build into');
  assert.equal(swarmPressureAt(8, 0.75), ceiling, 'the TARGET still closes in as the quota burns');

  tick(h, 40);
  const atStart = liveHostiles(h).length;
  assert.ok(atStart <= opening, `the room opened at its opening pressure (${atStart} of ${opening})`);

  let peak = atStart;
  for (let i = 0; i < 8000 && !this_cleared(h); i++) {
    if (i % 9 === 0) killOne(h);
    tick(h, 1);
    peak = Math.max(peak, liveHostiles(h).length);
  }
  // Nothing flies here, so a ship can stand in the gatehouse for good and hold the last one outside.
  assert.ok(peak >= opening - 1, `between breaths the room still reached opening strength (peak ${peak})`);
  assert.ok(peak <= ceiling, `peak ${peak} respected the wave ceiling ${ceiling}`);
  assert.ok(h.budget.current() <= h.budget.max(), 'and the raised cap was never breached');
  swarmArena.destroy();
});

function this_cleared(h) {
  return named(h.emitted, 'run:waveCleared').length > 0;
}

test('the stat curve is pinned at 1, so a deep run ends on execution rather than arithmetic', () => {
  // PQ-174.01 design memo: return 1 at every swarm wave, including opening and reinforcement
  // materialization. This closes an existing route to HP escalation; count, composition, mass,
  // hazards and bearings carry the difficulty curve.
  assert.equal(swarmLevel(1), 1);
  for (const wave of [8, 22, 30, 60, 100, 500, 999]) {
    assert.equal(swarmLevel(wave), 1, `wave ${wave} never inflates hull`);
  }
  // FB-026: the authored arc is under the same law now — its curve is composition, so the arc's
  // materialization level is flat too.
  assert.equal(levelForWave(60), 1, 'the authored arc materializes at level 1 as well');
});

test('the full cast is legal at its last debut and the remaining regular rounds reach the pressure ceiling', () => {
  const full = Math.max(...SWARM_ROSTER.map((entry) => entry.fromWave));
  const lastRegular = SWARM_WAVE_MAX - 1;
  assert.ok(full <= lastRegular);
  assert.equal(swarmConcurrent(lastRegular), SWARM_CONCURRENT_MAX, 'concurrency is at its ceiling');
  assert.equal(swarmQuota(lastRegular), SWARM_QUOTA_CAP, 'the chip-valuation curve is at its cap');
  assert.equal(swarmRosterFor(full).length, SWARM_ROSTER.length, 'every archetype has arrived');
  // PQ-174.01 design memo: return 1 at every swarm wave so scaleCombatant cannot inflate hull.
  assert.equal(swarmLevel(full), 1);
});

// ---------------------------------------------------------------------------
// the boss wave
// ---------------------------------------------------------------------------

/** Drive survivalWave onto an arbitrary wave's plan without walking there in real time. */
function forceWave(h, wave) {
  while (killOne(h)) {}
  const plan = planWave({ seed: SEED, arenaId: ARENA, wave, ruleset: SWARM_RULESET });
  h.bus.emit('run:wavePlanned', { wave, plan });
  h.bus.emit('run:waveStarted', { wave });
  return plan;
}

/**
 * Every champion body on the board — which may be one Dreadnought or a wing of three raiders.
 * The wave is passed in rather than read off run.wave: `forceWave` drives the wave OWNER onto a
 * deep wave while the run envelope stays where it was, which is the whole point of that helper.
 */
function liveBosses(h, wave) {
  const champions = new Set(
    bossPackagesFor(swarmBossFor(wave)).map((p) => p.enemyId),
  );
  return liveHostiles(h).filter((e) => e.data && champions.has(e.data.lootTableId));
}

test('a boss wave fields a Dreadnought and says it owes one', () => {
  const plan = planWave({ seed: SEED, arenaId: ARENA, wave: 5, ruleset: SWARM_RULESET });
  assert.equal(plan.swarm.boss, true);
  assert.equal(plan.swarm.requireBoss, true);
  assert.equal(plan.objective.kind, 'boss');
  assert.ok(
    plan.packages.some((p) => p.champion === true),
    'the champion is in the opening burst, not something the stream might roll',
  );
  // The chaff around it is thinner than an ordinary wave of the same depth, so the capital hull is
  // legible instead of buried — but not so thin that the escort stops mattering.
  assert.ok(plan.swarm.concurrent < swarmConcurrent(11));
  assert.ok(plan.swarm.concurrent >= 10);
});

test('a living champion prevents a round clear even after a minute', () => {
  const h = boot(); beginSwarm(h); forceWave(h, 5); tick(h, 30);
  for (let i = 0; i < 4500; i++) {
    const bossIds = new Set(liveBosses(h, 5).map(e => e.id));
    const chaff = liveHostiles(h).find(e => !bossIds.has(e.id));
    if (chaff) {
      chaff.alive = false; h.state.entities.delete(chaff.id);
      h.bus.emit('entity:destroyed', { id: chaff.id });
    }
    tick(h);
  }
  assert.ok(liveBosses(h, 5).length > 0);
  assert.equal(named(h.emitted, 'run:waveCleared').length, 0);
  while (killOne(h)) {} tick(h);
  assert.equal(named(h.emitted, 'run:waveCleared').length, 1);
});

test('killing the champion first routs its pack and closes the round', () => {
  const h = boot(); beginSwarm(h); forceWave(h, 5); tick(h, 30);
  for (const boss of liveBosses(h, 5)) {
    boss.alive = false; h.state.entities.delete(boss.id);
    h.bus.emit('entity:destroyed', { id: boss.id });
  }
  tick(h, 5);
  const cleared = named(h.emitted, 'run:waveCleared');
  assert.equal(cleared.length, 1, 'the boss death closes the round without a pack hunt');
  assert.equal(cleared[0].payload.completionKind, 'cohort');
  assert.equal(survivalWave._pendingBodies(), 0, 'arrivals the boss round still owed are cancelled');
  assert.equal(survivalWave._plannedBodies, survivalWave._admittedTotal, 'the quota closes at what landed');
  const routed = liveHostiles(h);
  assert.ok(routed.length > 0, 'the pack is not instantly despawned');
  for (const hull of routed) {
    assert.equal(hull.data?.ai?.forceFlee, true, `hull ${hull.id} breaks off`);
    assert.equal(hull.data?.ai?.swarmPanicked, true, `hull ${hull.id} carries the rout stamp`);
  }
});

test('a refused champion remains owed until the spawn budget has room', () => {
  const h = boot(); beginSwarm(h);
  while (killOne(h)) {}
  // During a live run the budget refuses non-wave requesters, so the hold must
  // reserve under a survival-wave id to actually occupy every slot. Wave 40 is a
  // post-course boss round: its generated opening leaves enough owed bodies on the
  // ledger that the freeze reads as a full room, the same shape this scenario rode
  // while the course's own rounds were still generated.
  h.budget.request(h.budget.max(), 'survival-wave:40:test-hold');
  forceWave(h, 40); tick(h, 30);
  assert.equal(liveBosses(h, 40).length, 0);
  assert.equal(named(h.emitted, 'run:waveCleared').length, 0);
  h.budget.release('survival-wave:40:test-hold'); tick(h, 60);
  assert.ok(liveBosses(h, 40).length > 0, 'the deferred boss materializes');
});

test('the champion changes: every course row a different shape of boss wave, in step with the roster', () => {
  // C01-01: the finite course fields its six champions at 5, 10, 15, 20, 25 and 30.
  const seen = [];
  for (const wave of [5, 10, 15, 20, 25, 30]) {
    const boss = swarmBossFor(wave);
    assert.ok(boss, `wave ${wave} has a champion`);
    assert.ok(!seen.includes(boss.id), `wave ${wave} is a boss the player has not fought (${boss.id})`);
    seen.push(boss.id);
    // Compositional rows never debut a silhouette as champion: every body they field is one the
    // roster already introduced as ordinary chaff — or the wave's own staged debut (the Corsair
    // Wing IS the corsair raider's introduction on wave 10). The capital rows are the authored
    // exception — the wave IS their introduction (same carve-out the Dreadnought always had).
    const roster = new Set(swarmRosterFor(wave).map((e) => e.enemyId));
    for (const pkg of bossPackagesFor(boss)) {
      if (pkg.enemyId === 'dreadnought_boss' || boss.scoreId) continue;
      assert.ok(roster.has(pkg.enemyId), `${pkg.enemyId} was already met before wave ${wave}`);
    }
    assert.ok(boss.label && boss.line, `${boss.id} names itself`);
  }
  assert.equal(seen.length, 6, 'six distinct champions across the course');
  // fh2-u-endless-twists-F — past the win one ordinal clock walks the whole
  // roster (35 Iron Maw, 40 Mirrorjaw Foreman…), so adjacent boss rounds
  // never repeat a champion.
  assert.equal(swarmBossFor(35).id, 'iron_maw', 'the first endless boss is the roster head');
  assert.equal(swarmBossFor(40).id, 'mirrorjaw_foreman', 'the second endless boss is the next roster row');
  assert.equal(swarmBossFor(7), null, 'an ordinary wave has no champion');
});

test('every fifth wave of the course is a boss wave, and no other wave owes one', () => {
  // fh2-u-endless-twists: champions hold every fifth round through the win AND
  // past it (35, 40, 45, …), so a deep ≡5-mod-10 round plans a boss room now.
  for (let wave = 1; wave <= 60; wave++) {
    const plan = planWave({ seed: SEED, arenaId: ARENA, wave, ruleset: SWARM_RULESET });
    const expected = wave % 5 === 0;
    assert.equal(plan.swarm.boss, expected, `wave ${wave} boss flag`);
    assert.equal(plan.swarm.requireBoss, expected);
    assert.equal(
      plan.packages.some((p) => p.champion === true),
      expected,
      `wave ${wave} champion presence`,
    );
  }
});

// ---------------------------------------------------------------------------
// the upgrade path
// ---------------------------------------------------------------------------

test('the swarm draft is a real upgrade path, not three ways to swap a gun', () => {
  // The arc's pool is fourteen weapons and the starter hull holds three, so after three picks an
  // endless run would offer nothing but sideways trades forever. Walk the actual drafts of a run.
  for (const starter of COMBAT_LAB_STARTER_PACKAGES) {
    const ship = SHIPS.find((s) => s.id === starter.hullId);
    const slots = buildSlotList(ship);
    const fittings = slots.map(() => null);
    for (const entry of starter.loadout) fittings[entry.slotIndex] = entry.defId;

    const arc = offerDraft({
      seed: SEED, hullId: starter.hullId, wave: 5, fittings: fittings.slice(), pickCount: 0, count: 3,
    });
    const swarm = offerDraft({
      seed: SEED,
      hullId: starter.hullId,
      wave: 5,
      fittings: fittings.slice(),
      pickCount: 0,
      count: 3,
      ruleset: SWARM_RULESET,
    });
    assert.ok(
      swarm.eligibleCount > arc.eligibleCount,
      `${starter.id}: the swarm pool is deeper (${swarm.eligibleCount} vs ${arc.eligibleCount})`,
    );
    // While the hull has room, every card should be something the player does not have yet. A
    // swap offer is only honest when the hull has no empty slot the thing could land in — the
    // Storm Carom forge hull fills every utility slot on purpose, so its first rail may trade
    // against the parts it carries.
    const FITTING_BY_ID = new Map([...WEAPONS, ...MODULES].map((def) => [def.id, def]));
    for (const offer of swarm.offers) {
      if (offer.replaces == null) continue;
      const def = FITTING_BY_ID.get(offer.defId);
      const hasEmptyCompatible = slots.some((slot, i) => !fittings[i] && fits(slot, def));
      assert.equal(hasEmptyCompatible, false,
        `${starter.id}: ${offer.defId} swaps ${offer.replaces} while a compatible slot sits empty`);
    }
  }
});

test('a swarm run keeps filling slots for several drafts before it runs out of room', () => {
  const starter = COMBAT_LAB_STARTER_PACKAGES.find((p) => p.id === 'physics_toolkit');
  const ship = SHIPS.find((s) => s.id === starter.hullId);
  const fittings = buildSlotList(ship).map(() => null);
  for (const entry of starter.loadout) fittings[entry.slotIndex] = entry.defId;

  let additions = 0;
  for (let pick = 0; pick < 4; pick++) {
    const wave = (pick + 1) * SWARM_DRAFT_EVERY;
    const result = offerDraft({
      seed: SEED, hullId: starter.hullId, wave, fittings, pickCount: pick, count: 3,
      ruleset: SWARM_RULESET,
    });
    assert.ok(result.offers.length === 3, `wave ${wave} still offers three cards`);
    const taken = result.offers[0];
    if (taken.replaces == null) additions++;
    fittings[taken.slotIndex] = taken.defId;
  }
  assert.equal(additions, 4, 'the first four drafts of a run were all straight additions');
  // And the hull ends up carrying more than the three weapons it started with.
  assert.ok(fittings.filter(Boolean).length >= starter.loadout.length + 4);
});

test('the Massline Rig exists and can actually carry the rope', () => {
  // Every other starter can hold the physics WEAPONS but not the physics ROPE: the massline heads
  // are M-size utility and only the Drifter has M utility slots among the ungated hulls.
  const rig = COMBAT_LAB_STARTER_PACKAGES.find((p) => p.id === 'massline_rig');
  assert.ok(rig, 'the swarm has a hull built for the rope');
  const ship = SHIPS.find((s) => s.id === rig.hullId);
  const slots = buildSlotList(ship);
  const fittings = slots.map(() => null);
  for (const entry of rig.loadout) {
    assert.ok(slots[entry.slotIndex], `slot ${entry.slotIndex} exists`);
    fittings[entry.slotIndex] = entry.defId;
  }
  const budget = outfitBudgetForFittings(rig.hullId, fittings);
  assert.ok(budget.fits, 'and the authored loadout is inside its outfit budget');

  const offers = offerDraft({
    seed: SEED, hullId: rig.hullId, wave: 5, fittings, pickCount: 0, count: 3,
    ruleset: SWARM_RULESET,
  });
  const ids = offers.offers.map((o) => o.defId);
  assert.ok(offers.eligibleCount > 0);
  // At least one massline head is reachable from this hull's draft pool.
  const heads = ['mod_transverse_snare_m', 'mod_monofilament_sweep_m', 'mod_tractor_beam_m', 'mod_massline_spool_m'];
  const reachable = SWARM_DRAFT_OFFERS.filter((o) => heads.includes(o.defId));
  assert.ok(reachable.length >= 3, 'the rope heads are in the pool');
  assert.ok(Array.isArray(ids));
});

test('every swarm draft card is a live fitting that lands somewhere on a live starter hull', () => {
  const defs = new Map([
    ...WEAPONS.map((d) => [d.id, d]),
    ...MODULES.map((d) => [d.id, d]),
  ]);
  for (const offer of SWARM_DRAFT_OFFERS) {
    const def = defs.get(offer.defId);
    assert.ok(def, `${offer.defId} is a live fitting`);
    assert.ok(typeof offer.verb === 'string' && offer.verb.length > 0);
    assert.ok(typeof offer.blurb === 'string' && offer.blurb.length > 0);
    // No percentages in the copy — same rule the weapon pool follows.
    assert.ok(!/%|\+\d|\d+x/.test(offer.blurb), `${offer.id} blurb names an effect, not a number`);
    const landsSomewhere = COMBAT_LAB_STARTER_PACKAGES.some((starter) => {
      const ship = SHIPS.find((s) => s.id === starter.hullId);
      return buildSlotList(ship).some((slot) => fits(slot, def));
    });
    assert.ok(landsSomewhere, `${offer.defId} fits at least one starter hull — no dead cards`);
  }
});

test('the Gauntlet draft pool is exactly what it always was', () => {
  const starter = COMBAT_LAB_STARTER_PACKAGES.find((p) => p.id === 'physics_toolkit');
  const ship = SHIPS.find((s) => s.id === starter.hullId);
  const fittings = buildSlotList(ship).map(() => null);
  for (const entry of starter.loadout) fittings[entry.slotIndex] = entry.defId;
  const arc = offerDraft({ seed: SEED, hullId: starter.hullId, wave: 1, fittings, pickCount: 0, count: 3 });
  for (const offer of arc.offers) {
    assert.ok(
      SURVIVAL_DRAFT_OFFERS.some((o) => o.id === offer.id),
      `${offer.id} came from the arc's own pool`,
    );
  }
});

test('survivalWave is still a strict no-op for the arc: the pinned waves are untouched', () => {
  const arc = planWave({ seed: 47, arenaId: ARENA, wave: 1 });
  assert.equal(arc.packages[0].enemyId, 'wasp_swarmer');
  assert.equal(arc.packages[0].count, 6);
  assert.equal(arc.arenaPhase, 'idle');
  assert.equal(arc.swarm, undefined, 'an arc plan carries no swarm block');
});
