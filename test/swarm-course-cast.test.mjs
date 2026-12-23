// C01-04 — every round fields the cast its name promises.
//
// The packet's check, run against the REAL materialization path: a live swarm room per
// course round (same harness as swarm-round-shape) collecting `run:waveMaterialized`
// payloads. Two honesty layers:
//   * plan layer — the schedule's non-champion ids and the stream roster are exactly the
//     cast row, and nothing else. The stream roster is the round's whole mix, so this is
//     the strong guarantee that no foreign archetype ever fields.
//   * live layer — every enemyId the wave owner actually materializes (scheduled groups
//     AND `reinforcement: true` stream batches, drawn by scripted kills) belongs to the
//     cast; the champion's own ids ride alongside only on boss rounds.
//
// Plus the rows' own invariants: the table validates, opening pressure equals the wave's
// ordinary burst (the difficulty curve did not move), boss cadence is intact, the named
// formations resolve through the gate seam, and the open ladder past round 30 is the
// same generated wave it always was.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { makeBudgetApi } from '../src/systems/spawnBudget.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { foundryPressApproachPoint } from '../src/systems/foundryGate.js';
import {
  SWARM_COURSE_CAST,
  swarmCastFor,
  swarmCastIdsFor,
  swarmCourseCastIssues,
  swarmDealLessonFrom,
} from '../src/data/swarmCourseCast.js';
import { swarmCharacterFor } from '../src/data/swarmCharacter.js';
import {
  bossPackagesFor,
  isSwarmBossWave,
  resetSwarmPressureState,
  SWARM_DEBUT_TICKS,
  swarmBossFor,
  swarmCastPackages,
  swarmCastQuota,
  swarmPressureAt,
  swarmRosterFor,
} from '../src/data/swarmMode.js';
import { SWARM_COURSE } from '../src/data/swarmCourse.js';
import { pilotCardFace } from '../src/ui/pilotCards.js';

const DT = 1 / 60;
const ARENA = 'helios_core';
const SEED = 7;

// One wave's live room: a real swarm run state, the real wave owner, real spawn
// plumbing — the same fixture swarm-round-shape drives, so both suites read alike.
function room(seed = SEED, wave = 1) {
  resetSwarmPressureState();
  const state = createGameState(seed);
  state.run = Object.assign(
    createRunState({ kind: 'survival', ruleset: 'swarm', seed }),
    { arenaId: ARENA, wave, phase: 'active' },
  );
  state.mode = 'flight';
  const bus = createBus();
  const events = [];
  const emit = bus.emit.bind(bus);
  bus.emit = (event, payload) => { events.push({ event, payload }); emit(event, payload); };
  const player = {
    id: state.nextEntityId++, type: 'ship', alive: true,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 8, mass: 400, data: {},
  };
  state.playerId = player.id;
  state.entities.set(player.id, player);
  state.entityList.push(player);
  const budget = makeBudgetApi(state);
  bus.on('entity:destroyed', (p) => budget.releaseEntity(p.id, p.entity));
  const helpers = {
    spawnBudget: budget,
    spawnEntity(spec) {
      const e = {
        ...spec, id: state.nextEntityId++, alive: true,
        pos: { ...spec.pos }, vel: { ...(spec.vel || { x: 0, z: 0 }) },
      };
      state.entities.set(e.id, e);
      state.entityList.push(e);
      return e;
    },
    removeEntity(id) {
      const entity = state.entities.get(id);
      if (!entity) return;
      entity.alive = false;
      state.entities.delete(id);
      state.entityList = state.entityList.filter((e) => e !== entity);
      bus.emit('entity:destroyed', { id, entity });
    },
  };
  const sys = Object.create(survivalWave);
  sys.init({ state, bus, helpers });
  return { state, bus, helpers, events, budget, player, sys };
}

function beginWave(h, wave = h.state.run.wave, seed = SEED) {
  const plan = planWave({ seed, arenaId: ARENA, wave, ruleset: 'swarm' });
  assert.ok(plan && plan.ok !== false, `wave ${wave} plans clean: ${JSON.stringify(plan && plan.issues)}`);
  h.bus.emit('run:wavePlanned', { wave, plan });
  h.bus.emit('run:waveStarted', { wave });
  return plan;
}

function tick(h, n = 1) {
  for (let i = 0; i < n; i++) {
    h.state.simTime += DT;
    h.state.tick += 1;
    h.sys.update();
  }
}

function liveHostiles(h) {
  return h.state.entityList.filter((e) => e
    && e.alive !== false && e.data && e.data.runCohort === 'survival'
    && e.data.swarmGateFlare !== true && e.type !== 'beacon');
}

// The kill path the real emitters use, minus combat: the receipt releases the
// spawn-budget slot and feeds the stream's read of the room.
function kill(h, entity) {
  entity.alive = false;
  h.bus.emit('entity:killed', { id: entity.id, tick: h.state.tick });
  h.helpers.removeEntity(entity.id);
}

function materialized(h) {
  return h.events.filter((e) => e.event === 'run:waveMaterialized'
    && e.payload && e.payload.admitted > 0 && typeof e.payload.enemyId === 'string');
}

/** Every enemy id the champion's own packages may field on this wave, or []. */
function bossIdsFor(wave) {
  const boss = swarmBossFor(wave);
  if (!boss) return [];
  return [...new Set(bossPackagesFor(boss).map((pkg) => pkg.enemyId))];
}

test('the cast table is honest: 30 frozen rows, every id in the character sheet', () => {
  assert.equal(SWARM_COURSE_CAST.length, 30, 'one cast row per course round');
  assert.deepEqual(swarmCourseCastIssues(), [], 'the table passes its own authoring check');
  for (const cast of SWARM_COURSE_CAST) {
    assert.ok(Object.isFrozen(cast) && Object.isFrozen(cast.stream) && Object.isFrozen(cast.packages));
    for (const entry of cast.stream) {
      assert.ok(swarmCharacterFor(entry.enemyId), `round ${cast.round} streams sheet enemy '${entry.enemyId}'`);
    }
    for (const pkg of cast.packages) {
      assert.ok(swarmCharacterFor(pkg.enemyId), `round ${cast.round} fields sheet enemy '${pkg.enemyId}'`);
    }
  }
});

test('opening pressure equals the ordinary burst — the difficulty curve did not move', () => {
  for (let w = 1; w <= 30; w++) {
    const cast = swarmCastFor(w);
    const authored = cast.packages.reduce((sum, pkg) => sum + pkg.count, 0);
    const opening = swarmPressureAt(w, 0);
    if (isSwarmBossWave(w)) {
      const boss = swarmBossFor(w);
      const bossBodies = bossPackagesFor(boss).reduce((sum, pkg) => sum + pkg.count, 0);
      // CX-021 counts the stationary Anvil as two threats in the pressure budget.
      const bossThreats = bossBodies + (boss.id === 'the_anvil' ? 1 : 0);
      const expectedChaff = Math.max(2, opening - bossThreats);
      assert.equal(authored, expectedChaff,
        `round ${w} chaff ${authored} — the opening pressure calls for ${expectedChaff}`);
    } else {
      assert.equal(authored, opening,
        `round ${w} opening ${authored} !== the wave's own pressure ${opening}`);
    }
  }
});

test('every round 1-30 plans exactly its cast — nothing else fields', () => {
  for (let w = 1; w <= 30; w++) {
    const cast = swarmCastFor(w);
    assert.ok(cast, `round ${w} has a cast row`);
    const plan = planWave({ seed: SEED, arenaId: ARENA, wave: w, ruleset: 'swarm' });
    assert.ok(plan && plan.ok !== false, `wave ${w} plans clean`);
    const allowed = new Set([...swarmCastIdsFor(w), ...bossIdsFor(w)]);
    // The schedule's every body is a cast member or the champion's own.
    for (const entry of plan.schedule) {
      assert.ok(allowed.has(entry.enemyId),
        `round ${w} schedules foreign body '${entry.enemyId}' — the cast promised ${[...allowed].join(', ')}`);
      if (entry.champion !== true) {
        assert.ok(swarmCharacterFor(entry.enemyId),
          `round ${w} schedules '${entry.enemyId}' outside the character sheet`);
      }
    }
    // The stream draws only the row's mix — same ids, weights intact.
    const streamIds = cast.stream.map((entry) => entry.enemyId);
    const rosterIds = (plan.swarm.roster || []).map((entry) => entry.enemyId);
    assert.deepEqual([...rosterIds].sort(), [...streamIds].sort(),
      `round ${w} stream is the cast's mix, not the roster clock's`);
    // Every cast member actually fields somewhere: the opening schedule or the stream.
    const fielded = new Set([...rosterIds, ...plan.schedule.map((entry) => entry.enemyId)]);
    for (const id of swarmCastIdsFor(w)) {
      assert.ok(fielded.has(id), `round ${w} cast member '${id}' never fields`);
    }
    // The newcomer's name is honest: only something the round actually introduces.
    const newcomer = plan.swarm.newcomer;
    if (newcomer) {
      assert.ok(allowed.has(newcomer.enemyId),
        `round ${w} announces '${newcomer.enemyId}' as new — it is not in the cast`);
    }
  }
});

test('boss rounds keep their champions — cadence, flag and bodies intact', () => {
  for (const w of [5, 10, 15, 20, 25, 30]) {
    const plan = planWave({ seed: SEED, arenaId: ARENA, wave: w, ruleset: 'swarm' });
    assert.ok(plan && plan.ok !== false, `wave ${w} plans clean`);
    const boss = swarmBossFor(w);
    assert.ok(boss, `wave ${w} still deals a champion`);
    assert.equal(plan.swarm.boss, true);
    assert.equal(plan.swarm.bossId, boss.id);
    const champions = plan.schedule.filter((entry) => entry.champion === true);
    const authored = bossPackagesFor(boss).reduce((sum, pkg) => sum + pkg.count, 0);
    const fielded = champions.reduce((sum, entry) => sum + entry.count, 0);
    assert.equal(fielded, authored, `wave ${w} fields its champion's own ${authored} bodies`);
    assert.deepEqual(
      [...new Set(champions.map((entry) => entry.enemyId))].sort(),
      [...bossIdsFor(w)].sort(),
      `wave ${w} champion composition is the boss row's own`,
    );
  }
});

test('Foundry round 1 routes only the owed river through the start-press throat', () => {
  const h = room(SEED, 1);
  h.state.run.arenaId = ARENA;
  const hall = ensureFoundryHall(h.state);
  const press = hall.presses.find((row) => row.id === 'foundry_start_press');
  beginWave(h, 1, SEED);
  tick(h);

  const opening = liveHostiles(h).filter((entity) => entity.type === 'ship');
  assert.equal(opening.length, 3, 'the calm opening count is unchanged');
  const firstWaypoint = {};
  assert.equal(foundryPressApproachPoint(h.state, opening[0], firstWaypoint), false,
    'the held opening trio does not take the press route');

  kill(h, opening[0]);
  tick(h);
  const follow = materialized(h).at(-1).payload;
  assert.equal(follow.admitted, 7, 'the opening beat still releases all seven owed Wasps');
  const river = liveHostiles(h).filter((entity) => {
    const out = {};
    return entity.type === 'ship' && foundryPressApproachPoint(h.state, entity, out);
  });
  assert.equal(river.length, 7, 'only the seven newly owed Wasps receive the press approach');

  const first = {};
  assert.equal(foundryPressApproachPoint(h.state, river[0], first), true,
    'the owed group has a live AI approach destination');
  const waypoints = [{ ...first }];
  river[0].pos = { ...first };
  while (foundryPressApproachPoint(h.state, river[0], first)) {
    waypoints.push({ ...first });
    river[0].pos = { ...first };
  }
  assert.deepEqual(waypoints, [
    { x: hall.at.x - 150, z: hall.at.z + 280 },
    { x: hall.at.x, z: hall.at.z + 350 },
    { x: press.pos.x, z: press.pos.z + 170 },
  ], 'the gatehouse river is routed around the start and through the throat to beyond the press');
  assert.ok(press.pos.z > waypoints[1].z && press.pos.z < waypoints[2].z,
    'the final route leg crosses the press throat');
});

test('the materialization path fields exactly the cast — scheduled and stream alike', () => {
  for (let w = 1; w <= 30; w++) {
    const h = room(SEED + w, w);
    const plan = beginWave(h, w, SEED + w);
    const allowed = new Set([...swarmCastIdsFor(w), ...bossIdsFor(w)]);
    const streamIds = new Set((plan.swarm.roster || []).map((entry) => entry.enemyId));
    // Scripted competence: keep the room under strength so the stream keeps spending —
    // ~70 s covers the whole authored schedule plus dozens of stream draws.
    for (let t = 0; t < 60 * 70; t++) {
      tick(h);
      if (t % 45 === 20) {
        const live = liveHostiles(h);
        if (live.length > 4) kill(h, live[live.length - 1]);
      }
    }
    const events = materialized(h);
    // Round 1 owes exactly its authored cast (design/game/12 "ten Wasps"): two arrivals, no stream.
    const exact = swarmCastQuota(w, swarmCastFor(w)) > 0;
    assert.ok(events.length >= (exact ? 2 : 3), `round ${w} materialized a real wave (${events.length} receipts)`);
    const seenScheduled = new Set();
    const seenStream = new Set();
    for (const m of events) {
      const { enemyId, gateGroup, reinforcement } = m.payload;
      assert.ok(allowed.has(enemyId),
        `round ${w} materialized foreign body '${enemyId}' — the cast promised ${[...allowed].join(', ')}`);
      assert.ok(typeof gateGroup === 'string', `round ${w} receipt for '${enemyId}' carries a gate`);
      if (reinforcement === true) {
        assert.ok(streamIds.has(enemyId),
          `round ${w} stream body '${enemyId}' came from outside its own roster`);
        seenStream.add(enemyId);
      } else {
        seenScheduled.add(enemyId);
      }
    }
    // Every scheduled cast id actually lands through the real path.
    const scheduledIds = new Set(plan.schedule.map((entry) => entry.enemyId));
    for (const id of scheduledIds) {
      assert.ok(seenScheduled.has(id),
        `round ${w} scheduled '${id}' but it never materialized`);
    }
    // The stream proves it is alive on every other round: at least one reinforcement batch.
    if (exact) assert.equal(seenStream.size, 0, `round ${w} streamed past its authored cast`);
    else assert.ok(seenStream.size >= 1, `round ${w} stream never fired`);
    // The stream's draws stay inside the cast mix for the whole round.
    for (const id of seenStream) {
      assert.ok(allowed.has(id), `round ${w} stream fielded '${id}' outside the cast`);
    }
  }
});

test('the named formations resolve through the gate seam', () => {
  const gatesFor = (wave, enemyId) => {
    const plan = planWave({ seed: SEED, arenaId: ARENA, wave, ruleset: 'swarm' });
    return plan.packages.filter((pkg) => pkg.enemyId === enemyId).map((pkg) => pkg.gateGroup);
  };
  // Round 1 — ten Wasps, one gate.
  {
    const plan = planWave({ seed: SEED, arenaId: ARENA, wave: 1, ruleset: 'swarm' });
    const wasps = plan.packages.filter((pkg) => pkg.enemyId === 'wasp_swarmer');
    assert.equal(wasps.reduce((sum, pkg) => sum + pkg.count, 0), 10, 'round 1 fields ten wasps');
    assert.equal(new Set(wasps.map((pkg) => pkg.gateGroup)).size, 1, 'round 1 wasps come through one gate');
  }
  // Round 2 — Wasps from two gates.
  assert.deepEqual(gatesFor(2, 'wasp_swarmer').sort(), ['front', 'rear'], 'round 2 fields wasps on two gates');
  // Round 5's counter has its own approach beside the unchanged opening pack.
  {
    const plan = planWave({ seed: SEED, arenaId: ARENA, wave: 5, ruleset: 'swarm' });
    const darts = plan.packages.filter(pkg => pkg.enemyId === 'detonator_dart');
    const reserve = darts.find(pkg => pkg.staged);
    assert.equal(reserve?.count, 1);
    assert.equal(darts.find(pkg => !pkg.staged)?.count, 4);
    assert.ok(plan.packages.every(pkg => pkg === reserve || pkg.gateGroup !== reserve.gateGroup),
      'the reserve uses an unoccupied approach');
    assert.equal(reserve.distance, 335);
  }
  // Round 7 — Lancers at the edges: the first sighting steps out alone on its own
  // bearing, then the packs hold the literal side doors behind it.
  {
    const plan = planWave({ seed: SEED, arenaId: ARENA, wave: 7, ruleset: 'swarm' });
    const lancers = plan.packages.filter((pkg) => pkg.enemyId === 'lancer_sniper' && !pkg.atOwedLeft);
    // SWARM-ONE-ROUND-AUTHORITY-1 — the Lancer debuts on round 2 now, so round 7's solo is a
    // staged body, not a first sighting.
    const packs = lancers.filter((pkg) => pkg.debut !== true && pkg.staged !== true);
    assert.deepEqual(packs.map((pkg) => pkg.gateGroup).sort(), ['diagonal_a', 'diagonal_b'],
      'round 7 lancer packs hold the edge bearings');
    const solo = lancers.find((pkg) => pkg.staged === true);
    assert.ok(solo && !packs.some((pkg) => pkg.gateGroup === solo.gateGroup),
      'round 7\'s staged Lancer takes its own bearing');
  }
  assert.deepEqual(gatesFor(7, 'wasp_swarmer').sort(), ['front', 'rear'],
    'round 7 wasps hold the middle bearings');
  // Round 11 — a Warden shielding gunners: the dome's first sighting rides the gunner line's
  // own gate so the guard link is live from the moment it lands.
  {
    const plan = planWave({ seed: SEED, arenaId: ARENA, wave: 11, ruleset: 'swarm' });
    const warden = plan.packages.filter((pkg) => pkg.enemyId === 'warden_escort' && !pkg.atOwedLeft);
    assert.equal(warden.length, 1, 'round 11 opens with one warden');
    const firstLancers = plan.packages.filter((pkg) => pkg.enemyId === 'lancer_sniper' && pkg.atTick === 0);
    assert.ok(firstLancers.some((pkg) => pkg.gateGroup === warden[0].gateGroup),
      'round 11 warden lands on the gunner line’s gate');
    assert.equal(warden[0].debut, true, 'the Warden still owes a readable first sighting');
  }
  // Round 21 — heavies shoulder to shoulder: the wall crosses the north bearings as one front.
  {
    const heavies = ['bruiser_brawler', 'patrol_lawman', 'field_anchor_controller']
      .flatMap((id) => gatesFor(21, id));
    assert.deepEqual([...heavies].sort(), ['front', 'ne', 'nw'], 'round 21 heavies stand shoulder to shoulder');
  }
  // Round 23 — Zealots in rings: one arrival on every bearing at once.
  {
    const plan = planWave({ seed: SEED, arenaId: ARENA, wave: 23, ruleset: 'swarm' });
    const zealots = plan.packages.filter((pkg) => pkg.enemyId === 'choir_zealot');
    assert.equal(new Set(zealots.map((pkg) => pkg.gateGroup)).size, 8, 'round 23 rings every gate');
    assert.ok(zealots.every((pkg) => pkg.atTick === 0), 'round 23 rings in on one tick');
  }
  // Round 26 — two Wardens, one on each opposing battery.
  {
    const plan = planWave({ seed: SEED, arenaId: ARENA, wave: 26, ruleset: 'swarm' });
    const wardens = plan.packages.filter((pkg) => pkg.enemyId === 'warden_escort');
    assert.deepEqual(wardens.map(pkg => pkg.gateGroup).sort(), ['diagonal_a', 'diagonal_b']);
    const lancerGates = new Set(gatesFor(26, 'lancer_sniper'));
    assert.ok(wardens.every(pkg => lancerGates.has(pkg.gateGroup)), 'each Warden has a gunner wing');
  }
  // Round 29 — the gates all open together: every door on one tick. C01-05: the
  // Quiet hold slides the authored tick-0 slam to the hold's far side, so
  // "together" is the whole sheet sharing the shifted tick, not tick 0 itself.
  {
    const plan = planWave({ seed: SEED, arenaId: ARENA, wave: 29, ruleset: 'swarm' });
    assert.equal(new Set(plan.packages.map((pkg) => pkg.gateGroup)).size, 8, 'round 29 opens every gate');
    const ticks = new Set(plan.packages.map((pkg) => pkg.atTick));
    assert.equal(ticks.size, 1, 'round 29 opens them together — one tick for every door');
    assert.ok([...ticks][0] > 0, 'the slam waits out the forty-second hold');
  }
});

test('the Bounce and Strong Mind cards each name their own answer to the next round that splits them', () => {
  const face = (wave, id, arenaId = ARENA) => {
    const run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: SEED });
    return pilotCardFace({ run: Object.assign(run, { wave, arenaId, phase: 'draft' }) }, id);
  };
  // `run.wave` at a break is the round just cleared.
  for (const [cleared, round] of [[1, 4], [3, 4], [4, 5], [5, 6]]) {
    const bank = face(cleared, 'gunner_bounce').payoff;
    const grip = face(cleared, 'conjurer_strong_mind').payoff;
    assert.ok(bank.startsWith(`Round ${round} `) && /bounce/i.test(bank), bank);
    assert.ok(grip.startsWith(`Round ${round} `) && /throw/i.test(grip), grip);
  }
  assert.equal(face(6, 'gunner_bounce').payoff, null, 'no promise once round six is behind you');
  assert.equal(face(1, 'gunner_plus_shot').payoff, null, 'other cards make no such promise');
  assert.equal(swarmDealLessonFrom(5, 'cryo_drift').round, 6, 'the Cryo champion has no jaw to throw into');
});

test('rounds 4 and 6 field the bodies those cards describe', () => {
  const plated = swarmCastPackages(4).filter((pkg) => pkg.enemyId === 'bruiser_brawler');
  assert.equal(plated.length, 1);
  assert.equal(plated[0].atOwedLeft, 10, 'the heaviest ship comes last');
  assert.ok(plated[0].weaponDamageMult < 1, 'the round-four Bruiser sheds guns on its plate');
  const files = swarmCastFor(6).packages.filter((pkg) => pkg.enemyId === 'bruiser_brawler');
  for (const gate of ['se', 'diagonal_b']) {
    const depths = files.filter((pkg) => pkg.gate === gate).map((pkg) => pkg.distance);
    assert.equal(depths.length, 2, `${gate} sends a lead and a trailing Bruiser`);
    assert.ok(depths[1] > depths[0], `${gate}'s second Bruiser trails the first`);
  }
});

test('the open ladder past the course is the generated wave it always was', () => {
  for (const w of [31, 33, 35, 40]) {
    assert.equal(swarmCastFor(w), null, `wave ${w} carries no cast row`);
    const plan = planWave({ seed: SEED, arenaId: ARENA, wave: w, ruleset: 'swarm' });
    assert.ok(plan && plan.ok !== false, `wave ${w} plans clean`);
    const generated = new Set(swarmRosterFor(w).map((entry) => entry.enemyId));
    const roster = new Set((plan.swarm.roster || []).map((entry) => entry.enemyId));
    assert.deepEqual([...roster].sort(), [...generated].sort(),
      `wave ${w} streams the generated roster — the endless mix is untouched`);
  }
});

test('the breaker-yard act still runs past the course — only its course slots yielded', () => {
  for (const w of [32, 33, 34]) {
    const plan = planWave({ seed: SEED, arenaId: ARENA, wave: w, ruleset: 'swarm' });
    assert.ok(plan && plan.ok !== false, `wave ${w} plans clean`);
    assert.ok(plan.swarm.act && typeof plan.swarm.act.question === 'string',
      `wave ${w} keeps its authored act — the cast ends at 30`);
  }
});

// ---------------------------------------------------------------------------
// THE SHAPE OF THE COURSE — a round is a shape the player reads, not just a cast list.
//
// Pure data over the authored table and the one resolver the planner calls
// (survivalWavePlanner.js asks swarmCastPackages). No sim, no boot, no randomness. Each rule
// answers a plain-words failure or null; a round on its PENDING list must still fail, and a
// round off it must pass. The content job that fixes a round removes it from the list in the
// same change; the job that empties every list deletes PENDING and CEILING.
// ---------------------------------------------------------------------------

// The eight bearings sit 45 degrees apart (src/data/swarmArenaLayout.js GATE_BEARINGS); these
// are the pairs that stand across the room from each other. A bearing with no listed opposite
// fails the explosive check with a plain message rather than passing quietly.
const ACROSS_THE_ROOM = Object.freeze({
  nw: 'se',
  se: 'nw',
  ne: 'sw',
  sw: 'ne',
  front: 'rear',
  rear: 'front',
  diagonal_a: 'diagonal_b',
  diagonal_b: 'diagonal_a',
});

/** Resolved arrivals, with an opening-beat package placed where the beat releases it. */
function shapePackages(packages) {
  return packages.map((pkg) => (pkg.afterOpeningBeat === true
    ? { ...pkg, atTick: SWARM_DEBUT_TICKS }
    // The round's closer lands alone, long after everything else.
    : Number.isInteger(pkg.atOwedLeft) ? { ...pkg, atTick: 100_000 } : pkg));
}

/** The round's opening arrivals, boss packages included, as the wave owner will field them. */
function resolved(round) {
  return shapePackages(swarmCastPackages(round));
}

/** The sliding two-second windows that start on each arrival tick. */
function windows(packages) {
  const starts = [...new Set(packages.map((pkg) => pkg.atTick))].sort((a, b) => a - b);
  return starts.map((start) => {
    const inside = packages.filter((pkg) => pkg.atTick >= start && pkg.atTick < start + 120);
    return {
      start,
      bodies: inside.reduce((sum, pkg) => sum + pkg.count, 0),
      bearings: new Set(inside.map((pkg) => pkg.gateGroup)),
    };
  });
}

/** Second and third arrivals the content job will author; none exist today, so read defensively. */
function beatPackagesOf(row) {
  if (!row || !Array.isArray(row.beats)) return [];
  return row.beats.flatMap((beat) => (beat && Array.isArray(beat.packages) ? beat.packages : []));
}

/** Every enemy kind a round can field: stream, resolved opening, and any state-triggered beat. */
function kindsOf(round) {
  const row = SWARM_COURSE_CAST[round - 1];
  const kinds = new Set();
  for (const entry of row.stream) kinds.add(entry.enemyId);
  for (const pkg of resolved(round)) kinds.add(pkg.enemyId);
  for (const pkg of beatPackagesOf(row)) kinds.add(pkg.enemyId);
  return kinds;
}

/** Kinds this round fields that no earlier round fields — the round's first sightings. */
function debuts(round) {
  const seen = new Set();
  for (let earlier = 1; earlier < round; earlier++) {
    for (const kind of kindsOf(earlier)) seen.add(kind);
  }
  return [...kindsOf(round)].filter((kind) => !seen.has(kind));
}

/** Q2's defensive affix read: a string id, an array of ids, an array of { id }, or none. */
function affixOf(row) {
  const raw = row && row.affix;
  if (typeof raw === 'string') return [raw];
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry) => {
    if (typeof entry === 'string') return [entry];
    if (entry && typeof entry.id === 'string') return [entry.id];
    return [];
  });
}

/** Explosive source ids a row carries, read from its stream, opening and any later beat. */
function explosiveSourcesFor(packages, row, course) {
  const ids = new Set(packages.map((pkg) => pkg.enemyId));
  for (const entry of row.stream || []) ids.add(entry.enemyId);
  for (const pkg of beatPackagesOf(row)) ids.add(pkg.enemyId);
  const sources = new Set();
  if (ids.has('mine_layer_jackal')) sources.add('jackal');
  if (ids.has('detonator_dart')) sources.add('dart');
  if (affixOf(row).some((affix) => /volatile/i.test(affix))) sources.add('volatile');
  if (course && course.twistId === 'mine_drift') sources.add('mine');
  return sources;
}

/** The round's explosive sources, resolved from the real table. */
function explosiveSources(round) {
  return explosiveSourcesFor(resolved(round), SWARM_COURSE_CAST[round - 1], SWARM_COURSE[round - 1]);
}

/** 1. Bodies arriving in any two seconds: ten through round 15, twelve after. */
function wallOfBodies(round, packages) {
  const limit = round <= 15 ? 10 : 12;
  for (const window of windows(packages)) {
    if (window.bodies > limit) {
      return `round ${round} throws ${window.bodies} bodies in two seconds — a wall of bodies the player cannot read`;
    }
  }
  return null;
}

/** 2. Bearings arriving in any two seconds: at most four, or the player is surrounded. */
function surround(round, packages) {
  for (const window of windows(packages)) {
    if (window.bearings.size > 4) {
      return `round ${round} sends enemies from ${window.bearings.size} bearings in two seconds — the player is surrounded before they can pick a target`;
    }
  }
  return null;
}

/** 3. One new enemy kind at a time — a first sighting is a lesson, not a pile of them. */
function newKindsAtOnce(round) {
  // The closer lands alone at the end of the round, long after the opening's own lesson.
  const fresh = debuts(round).filter((id) => id !== SWARM_COURSE_CAST[round - 1].closer?.enemyId);
  if (fresh.length > 1) {
    return `round ${round} introduces ${fresh.join(' and ')} together — two new things to learn at once`;
  }
  return null;
}

/** 4. Rounds 20-29 must each add a new kind, a new room verb, or a new affix pair. */
function teachesNothing(round, packages, row, course) {
  if (round < 20 || round > 29) return null;
  if (debuts(round).length > 0) return null;
  const earlierVerbs = new Set(SWARM_COURSE.slice(0, round - 1)
    .map((earlier) => earlier.twistId)
    .filter((verb) => verb != null));
  if (course.twistId != null && !earlierVerbs.has(course.twistId)) return null;
  // Q3: an affix is new when its (affix id, enemy id) pair has not appeared earlier.
  const earlierPairs = new Set();
  for (let earlier = 1; earlier < round; earlier++) {
    for (const affix of affixOf(SWARM_COURSE_CAST[earlier - 1])) {
      for (const kind of kindsOf(earlier)) earlierPairs.add(`${affix}|${kind}`);
    }
  }
  for (const affix of affixOf(row)) {
    for (const kind of kindsOf(round)) {
      if (!earlierPairs.has(`${affix}|${kind}`)) return null;
    }
  }
  return `round ${round} teaches nothing new — a late round must add a kind, a verb or an affix`;
}

/** 5. A boss round's opening stays light enough that the champion is the fight. */
function bossBuried(round, packages) {
  if (!isSwarmBossWave(round)) return null;
  const opening = packages.reduce((sum, pkg) => sum + pkg.count, 0);
  if (opening > 11) {
    return `round ${round} opens with ${opening} bodies including its champion — the boss is buried under its chaff`;
  }
  return null;
}

/** 6. More than one kind of explosive, unless the round's stated answer names both. */
function selfDetonation(round, packages, row, course) {
  const sources = explosiveSourcesFor(packages, row, course);
  if (sources.size <= 1) return null;
  const answer = typeof row.answer === 'string' ? row.answer : '';
  const named = {
    jackal: /jackal/i.test(answer),
    dart: /dart/i.test(answer),
    mine: /mine/i.test(answer),
    volatile: /volatile|explod/i.test(answer),
  };
  const unnamed = [...sources].filter((source) => !named[source]);
  if (sources.size > 2 || unnamed.length > 0) {
    return `round ${round} carries ${[...sources].sort().join(' + ')} — the room sets itself off, a chain the player did not start`;
  }
  // The one allowed pair: Jackal mines and Dart fuses. The Darts must enter across the room,
  // or the pilot's own shove turns the round into a chain the round started.
  if (sources.has('jackal') && sources.has('dart')) {
    const jackals = packages.filter((pkg) => pkg.enemyId === 'mine_layer_jackal');
    const darts = packages.filter((pkg) => pkg.enemyId === 'detonator_dart');
    const mines = jackals.reduce((largest, pkg) => (!largest || pkg.count > largest.count ? pkg : largest), null);
    if (jackals.some((jackal) => darts.some((dart) => dart.gateGroup === jackal.gateGroup))) {
      return `round ${round} sends its Darts through the minefield's own door — the room can set itself off`;
    }
    if (mines && darts.length > 0) {
      const across = ACROSS_THE_ROOM[mines.gateGroup];
      if (!across) {
        return `round ${round} names a minefield bearing with no opposite — the check cannot prove the Darts come in across the room`;
      }
      for (const dart of darts) {
        if (dart.gateGroup !== across) {
          return `round ${round} sends its Darts in from ${dart.gateGroup}, not across from the mines at ${mines.gateGroup} — the round can set itself off`;
        }
      }
    }
  }
  return null;
}

// Today's offenders, recorded when this check landed. A listed round must still fail its rule
// and an unlisted one must pass: fixing a round removes it here in the same change. `CEILING`
// is each list's length today, so a list can shrink but never grow.
const PENDING = Object.freeze({
  wallOfBodies: Object.freeze([10, 11, 12, 14, 15, 16, 17, 18, 21, 22, 23, 24, 26, 27, 28, 29]),
  surround: Object.freeze([16, 23, 24, 28, 29]),
  newKindsAtOnce: Object.freeze([19]),
  teachesNothing: Object.freeze([26]),
  bossBuried: Object.freeze([]),
  selfDetonation: Object.freeze([8, 28]),
});
const CEILING = Object.freeze({
  wallOfBodies: 16,
  surround: 5,
  newKindsAtOnce: 1,
  teachesNothing: 1,
  bossBuried: 0,
  selfDetonation: 2,
});

/** Run one rule across the course: green outside the list, still red on every listed round. */
function assertRuleHolds(name, rule) {
  const pending = PENDING[name];
  for (let round = 1; round <= 30; round++) {
    const failure = rule(round, resolved(round), SWARM_COURSE_CAST[round - 1], SWARM_COURSE[round - 1]);
    if (pending.includes(round)) {
      assert.ok(failure, `round ${round} now passes: remove it from PENDING`);
    } else {
      assert.equal(failure, null, failure);
    }
  }
  assert.ok(pending.length <= CEILING[name],
    `${name} lists ${pending.length} rounds — the ceiling is ${CEILING[name]}; the list may only shrink`);
}

test('no wall of bodies: no round off the list throws ten (1-15) or twelve (16-30) bodies at the player in two seconds', () => {
  assertRuleHolds('wallOfBodies', wallOfBodies);
});

test('no surround: no round off the list opens five or more bearings inside two seconds', () => {
  assertRuleHolds('surround', surround);
});

test('one new thing at a time: no round off the list debuts more than one enemy kind', () => {
  assertRuleHolds('newKindsAtOnce', newKindsAtOnce);
});

test('late rounds teach something: rounds 20-29 each bring a new kind, room verb or affix', () => {
  assertRuleHolds('teachesNothing', teachesNothing);
});

test('boss openings stay light: no boss round opens above eleven bodies, champion included', () => {
  assertRuleHolds('bossBuried', bossBuried);
});

test('the room never sets itself off: one explosive source, or an answer that names both and Darts across the room', () => {
  assertRuleHolds('selfDetonation', selfDetonation);
});

test('the lists only shrink: every PENDING round is a real round and no list repeats one', () => {
  for (const [name, rounds] of Object.entries(PENDING)) {
    assert.ok(rounds.length <= CEILING[name],
      `${name} grew past its ceiling ${CEILING[name]}`);
    assert.equal(new Set(rounds).size, rounds.length, `${name} lists a round twice`);
    for (const round of rounds) {
      assert.ok(Number.isInteger(round) && round >= 1 && round <= 30,
        `${name} lists round ${round} — PENDING rounds are 1-30`);
    }
  }
});

test('the rules read hand-made rows the way the design says', () => {
  const pkg = (enemyId, count, gateGroup, atTick = 0) => ({ enemyId, count, gateGroup, atTick });

  // Rule 1 — thirteen bodies on one tick is a wall; twelve at round 16 is the late allowance.
  assert.match(wallOfBodies(1, [pkg('wasp_swarmer', 13, 'front')]), /round 1 throws 13 bodies/);
  assert.equal(wallOfBodies(16, [pkg('wasp_swarmer', 12, 'front')]), null);

  // An opening-beat body is not in the opening window; it lands when the beat ends.
  const owed = shapePackages([{ ...pkg('wasp_swarmer', 7, 'ne'), afterOpeningBeat: true }]);
  assert.equal(owed[0].atTick, SWARM_DEBUT_TICKS, 'the owed bodies wait for the opening beat');
  const openingWindow = windows([...owed, pkg('wasp_swarmer', 3, 'ne')]).find((w) => w.start === 0);
  assert.equal(openingWindow.bodies, 3, 'the opening beat releases only the calm first three');

  // Rule 6 — Jackal mines and Dart fuses are allowed when the answer names both and the
  // Darts come in across the room from the largest minefield.
  const answer = { stream: [], answer: "Shove the Darts into the Jackal's own mines" };
  const across = [pkg('mine_layer_jackal', 4, 'nw'), pkg('detonator_dart', 3, 'se')];
  assert.equal(selfDetonation(8, across, answer, { twistId: null }), null);
  assert.match(selfDetonation(8, [pkg('mine_layer_jackal', 4, 'nw'), pkg('detonator_dart', 3, 'nw')],
    answer, { twistId: null }), /own door/);
  assert.match(selfDetonation(8, across, answer, { twistId: 'mine_drift' }), /sets itself off/);
  assert.match(selfDetonation(28, across, { stream: [] }, { twistId: null }), /sets itself off/);
});
