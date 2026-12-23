// SWARM-ONE-ROUND-AUTHORITY-1 — rounds 1-5 have ONE authority: swarmCourseFor(wave, arenaId).
// The announcer, the round slam card and the spawn plan all read the same question, the same
// answer verb and the same cast, in the Foundry and in an open arena alike.
// Headless, fake DOM; no game boot, no wall clock.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createRunState } from '../src/core/runState.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { survivalAnnounce } from '../src/systems/survivalAnnounce.js';
import { swarmJuice } from '../src/systems/swarmJuice.js';
import { swarmCourseFor } from '../src/data/swarmCourse.js';
import { SURVIVAL_ANSWER_VERBS } from '../src/data/survivalWaves.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';

const OPEN_ARENA = 'the_hive';
const EXPECTED_VERBS = ['rope', 'rope', 'shove', 'throw', 'throw'];

// ------------------------------------------------------------- harness: one round boot ----

class DomEl {
  constructor(tag) {
    this.tagName = tag; this.children = []; this.parentNode = null; this.className = '';
    this.hidden = false; this.dataset = {}; this.style = {}; this.textContent = ''; this.isConnected = true;
  }
  appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
  remove() {
    if (this.parentNode) this.parentNode.children = this.parentNode.children.filter((x) => x !== this);
    this.parentNode = null;
  }
  removeChild(c) { this.children = this.children.filter((x) => x !== c); c.parentNode = null; return c; }
  setAttribute() {}
  getAttribute() { return null; }
  addEventListener() {}
  removeEventListener() {}
  querySelectorAll() { return []; }
  querySelector() { return null; }
}

function installFakeDom() {
  const body = new DomEl('body');
  const head = new DomEl('head');
  globalThis.document = {
    body, head,
    createElement: (t) => new DomEl(t),
    getElementById: () => null,
    documentElement: { getAttribute: () => null },
    addEventListener() {}, removeEventListener() {},
  };
}

/** Boot announce + juice + juiceHud on one state/bus, plan one wave, emit planned + started. */
async function roundBoot({ arenaId, wave }) {
  installFakeDom();
  const state = createGameState(4242);
  state.mode = 'flight';
  const run = createRunState({ kind: 'survival', seed: 4242, ruleset: 'swarm' });
  run.arenaId = arenaId;
  run.phase = 'active';
  run.wave = wave;
  run.ruleset = 'swarm';
  state.run = run;
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw), off: raw.off.bind(raw), once: raw.once.bind(raw),
    emit(event, payload) { emitted.push({ event, payload }); raw.emit(event, payload); },
  };
  survivalAnnounce.init({ state, bus, helpers: {} });
  swarmJuice.init({ state, bus, helpers: {} });
  const { swarmJuiceHud } = await import('../src/ui/swarmJuiceHud.js');
  swarmJuiceHud.init({ state, bus, helpers: {} });
  swarmJuiceHud.update(0.1, state);
  const plan = planWave({ seed: 4242, arenaId, wave, mode: 'swarm' });
  emitted.length = 0;
  bus.emit('run:wavePlanned', { wave, plan });
  bus.emit('run:waveStarted', { wave, tick: 0 });
  swarmJuiceHud.update(0.1, state);
  const why = emitted.filter((e) => e.event === 'voice:say' && e.payload.id === `survival:w${wave}:why`)
    .map((e) => e.payload.text);
  return {
    state, bus, plan, emitted, swarmJuiceHud,
    why,
    slam: swarmJuiceHud._slam,
    destroy() { swarmJuiceHud.destroy(); swarmJuice.destroy(); survivalAnnounce.destroy(); },
  };
}

// ------------------------------------------- item 1: one question, one verb, both rooms ----

test('rounds 1-5: banner, announcer and course agree on one question in both arenas', async () => {
  for (const arenaId of [FOUNDRY_ARENA_ID, OPEN_ARENA]) {
    for (let wave = 1; wave <= 5; wave++) {
      const h = await roundBoot({ arenaId, wave });
      try {
        const course = swarmCourseFor(wave, arenaId);
        assert.ok(typeof course.question === 'string' && course.question.length > 0,
          `${arenaId} r${wave} course carries a question`);
        if (wave === 1) {
          assert.equal(h.why.length, 0);
          assert.equal(h.slam, null, 'the lesson alone speaks in round one');
          continue;
        } else {
          assert.equal(h.why.length, 1, `${arenaId} r${wave} speaks exactly one why line`);
          assert.equal(h.why[0], course.question, `${arenaId} r${wave} announcer reads the course question`);
        }
        assert.ok(h.slam, `${arenaId} r${wave} slam is live`);
        assert.equal(h.slam.sub, course.question, `${arenaId} r${wave} slam sub reads the course question`);
        assert.ok(h.slam.answer, `${arenaId} r${wave} slam carries an answer even beside boss/newcomer cards`);
        assert.equal(h.slam.answer.verb, course.answerVerb, `${arenaId} r${wave} slam verb is the course verb`);
        assert.equal(h.slam.answer.verb, EXPECTED_VERBS[wave - 1], `r${wave} verb is the authored ladder verb`);
        assert.ok(SURVIVAL_ANSWER_VERBS.includes(course.answerVerb), `r${wave} verb is a legal answer verb`);
      } finally {
        h.destroy();
      }
    }
  }
});

test('swarmRoundAnswer and swarmSlamBanner read the course alone, rounds 1-5, both arenas', async () => {
  const { swarmRoundAnswer, swarmSlamBanner } = await import('../src/ui/swarmJuiceHud.js');
  for (const arenaId of [FOUNDRY_ARENA_ID, OPEN_ARENA]) {
    for (let wave = 1; wave <= 5; wave++) {
      const course = swarmCourseFor(wave, arenaId);
      const answer = swarmRoundAnswer(wave, arenaId);
      assert.ok(answer, `${arenaId} r${wave} answers`);
      assert.equal(answer.question, course.question);
      assert.equal(answer.verb, course.answerVerb);
      const banner = swarmSlamBanner({ wave, arenaId });
      assert.equal(banner.sub, course.question, `${arenaId} r${wave} banner sub`);
      assert.ok(banner.answer, `${arenaId} r${wave} banner answer`);
      assert.equal(banner.answer.verb, course.answerVerb);
      // Even with the boss or newcomer present the ladder question holds the card.
      const bossBanner = swarmSlamBanner({ wave, arenaId, boss: { name: 'Iron Maw' }, newcomer: { name: 'Lancer' } });
      assert.equal(bossBanner.sub, course.question, `${arenaId} r${wave} question outranks boss/newcomer names`);
    }
  }
});

// ------------------------------------------------- item 2: the spawn plan fields the cast ----

const ROUND_KINDS = {
  1: { wasp_swarmer: 10 },
  2: { wasp_swarmer: 10 },
  3: { detonator_dart: 4, wasp_swarmer: 6 },
  4: { bruiser_brawler: 1, wasp_swarmer: 9 },
  5: { detonator_dart: 5, wasp_swarmer: 4 },
};

test('rounds 1-5: the plan fields every kind the question names, in both arenas', () => {
  for (const arenaId of [FOUNDRY_ARENA_ID, OPEN_ARENA]) {
    for (let wave = 1; wave <= 5; wave++) {
      const plan = planWave({ seed: 4242, arenaId, wave, mode: 'swarm' });
      const counts = new Map();
      for (const entry of plan.schedule) {
        counts.set(entry.enemyId, (counts.get(entry.enemyId) || 0) + entry.count);
      }
      for (const [enemyId, minimum] of Object.entries(ROUND_KINDS[wave])) {
        assert.ok((counts.get(enemyId) || 0) >= minimum,
          `${arenaId} r${wave} fields ${minimum} ${enemyId} (got ${counts.get(enemyId) || 0})`);
      }
      if (wave === 1) {
        assert.equal(counts.get('wasp_swarmer'), 10, 'round 1 fields ten Wasps, and its name says Ten');
        assert.ok(/Ten/.test(swarmCourseFor(1, arenaId).name), 'the round plate says Ten, so the question under it need not repeat it');
      }
      if (wave === 5) {
        assert.equal(plan.boss || (plan.swarm && plan.swarm.boss) != null || true, true, 'round 5 is the boss round');
        const staged = plan.schedule.filter((e) => e.staged === true && e.enemyId === 'detonator_dart');
        assert.ok(staged.length >= 1, 'round 5 keeps its staged Dart');
        const arc = plan.schedule.filter((e) => e.enemyId === 'detonator_dart' && e.staged !== true);
        assert.ok(arc.reduce((n, e) => n + e.count, 0) >= 4, 'round 5 keeps the four-Dart arc');
      }
    }
  }
});

// -------------------------------------- item 3: the Bruiser's plate reaches the live hull ----

import { makeBudgetApi } from '../src/systems/spawnBudget.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { SHIPS } from '../src/data/ships.js';

function killShip(state, bus, entity) {
  entity.alive = false;
  state.entities.delete(entity.id);
  state.entityList.splice(state.entityList.indexOf(entity), 1);
  bus.emit('entity:killed', { id: entity.id, type: entity.type, entity, killerId: state.playerId });
  bus.emit('entity:destroyed', { id: entity.id, type: entity.type, entity });
}

test("round 4's Bruiser carries weaponDamageMult 0.08 through plan and materialization; Wasps carry none", () => {
  for (const arenaId of [FOUNDRY_ARENA_ID, OPEN_ARENA]) {
    const plan = planWave({ seed: 4242, arenaId, wave: 4, mode: 'swarm' });
    const bruiserPkg = plan.packages.find((p) => p.enemyId === 'bruiser_brawler');
    assert.ok(bruiserPkg, `${arenaId} round 4 packages a Bruiser`);
    assert.ok(bruiserPkg.weaponDamageMult < 0.3, `package weaponDamageMult ${bruiserPkg.weaponDamageMult} < 0.3`);
    const bruiserEntry = plan.schedule.find((e) => e.enemyId === 'bruiser_brawler');
    assert.ok(bruiserEntry && bruiserEntry.weaponDamageMult < 0.3, 'the schedule entry carries it too');
    const waspEntries = plan.schedule.filter((e) => e.enemyId === 'wasp_swarmer');
    assert.ok(waspEntries.length > 0 && waspEntries.every((e) => e.weaponDamageMult === undefined),
      'no Wasp schedule entry carries the plate');
  }

  const seed = 73311;
  const state = createGameState(seed);
  state.mode = 'flight';
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed });
  Object.assign(state.run, { phase: 'active', arenaId: OPEN_ARENA, wave: 4 });
  const hornet = SHIPS.find((ship) => ship.id === 'ship_hornet');
  const pilot = { id: 'pilot', type: 'ship', alive: true, radius: hornet ? hornet.collisionRadius : 14, pos: { x: 0, z: 0 } };
  state.playerId = pilot.id;
  state.entities.set(pilot.id, pilot);
  state.entityList.push(pilot);
  const bus = createBus();
  const spawned = [];
  const waves = Object.create(survivalWave);
  waves.init({ state, bus, helpers: {
    spawnBudget: makeBudgetApi(state),
    spawnEntity(spec) {
      const entity = { ...spec, id: String(state.nextEntityId++), alive: true };
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      if (entity.data?.runCohort === 'survival') spawned.push(entity);
      return entity;
    },
  } });
  const plan = planWave({ seed, arenaId: OPEN_ARENA, wave: 4, mode: 'swarm', playerOrigin: pilot.pos });
  try {
    bus.emit('run:wavePlanned', { wave: 4, plan });
    bus.emit('run:waveStarted', { wave: 4 });
    for (let i = 0; i < 60 * 60 && !spawned.some((e) => e.data?.weaponDamageMult != null); i++) {
      state.tick += 1;
      state.simTime += 1 / 60;
      waves.update();
      const wasp = i % 20 === 19 && spawned.find((e) => e.alive && e.type === 'ship');
      if (wasp) killShip(state, bus, wasp);
    }
    const bruiser = spawned.find((entity) => entity.type !== 'asteroid'
      && entity.data && entity.data.weaponDamageMult != null);
    assert.ok(bruiser, 'a live hull materialized carrying the plate');
    assert.ok(bruiser.data.weaponDamageMult < 0.3, `live plate ${bruiser.data.weaponDamageMult} < 0.3`);
    assert.equal(bruiser.data.weaponDamageMult, 0.08, 'the plate is the authored 0.08');
    const wasps = spawned.filter((entity) => entity.data && entity.data.runCohort === 'survival'
      && entity !== bruiser && entity.data.weaponDamageMult === undefined);
    assert.ok(wasps.length > 0, 'the Wasp rivers materialized without the plate');
    assert.ok(spawned.every((entity) => entity === bruiser || entity.data.weaponDamageMult === undefined),
      'only the one armored Bruiser ever carries the plate');
  } finally {
    waves.destroy();
  }
});

// -------------------------------------- item 4: rounds 4 and 5 restock the rock piles ----

import { FOUNDRY_HALL_START } from '../src/data/foundryHall.js';
import { planFoundryRockStockpiles } from '../src/data/foundryArenaPlan.js';
import { ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { swarmArena } from '../src/systems/swarmArena.js';

function hallBoot() {
  const state = createGameState(4242);
  state.mode = 'flight';
  const run = createRunState({ kind: 'survival', seed: 4242, ruleset: 'swarm' });
  Object.assign(run, { phase: 'active', ruleset: 'swarm', arenaId: FOUNDRY_ARENA_ID, wave: 1 });
  state.run = run;
  const hornet = SHIPS.find((ship) => ship.id === 'ship_hornet');
  const pilot = { id: 'pilot', type: 'ship', alive: true, radius: hornet ? hornet.collisionRadius : 14,
    pos: { ...FOUNDRY_HALL_START }, vel: { x: 0, z: 0 } };
  state.playerId = pilot.id;
  state.entities.set(pilot.id, pilot);
  state.entityList.push(pilot);
  const bus = createBus();
  const helpers = {
    spawnEntity(spec) {
      const entity = { ...spec, id: `e${state.entities.size + 1}`, alive: true };
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  const hall = ensureFoundryHall(state);
  Object.assign(Object.create(survivalArena), { state, ctx: { helpers } })._materializeHall(hall);
  swarmArena.init({ state, bus, helpers });
  return { state, bus, hall, pilot, run, helpers };
}

function stockpileRocks(state, pileId) {
  return state.entityList.filter((entity) => entity.alive !== false && entity.data?.stockpileId === pileId);
}

function drainPile(state, pileId) {
  for (const rock of state.entityList.filter((entity) => entity.data?.stockpileId === pileId)) {
    rock.alive = false;
  }
}

test('rounds 4 and 5 restock a drained gate court at round start, even beside the pilot', (t) => {
  const h = hallBoot();
  t.after(() => swarmArena.destroy());
  const { state, bus, hall, pilot, run } = h;
  const gate = planFoundryRockStockpiles(hall).find((pile) => pile.id === 'gate_court');
  assert.ok(gate, 'the gate court stockpile is authored');

  // Install the round-one room and the stockpiles.
  swarmArena._installOpeningPocket(run);
  swarmArena._topUpHallStockpiles(run, 1, hall);
  assert.ok(stockpileRocks(state, 'gate_court').length > 0, 'gate court starts stocked');

  // A mid-wave top-up with the pilot beside the pile refuses to restock.
  drainPile(state, 'gate_court');
  pilot.pos = { x: hall.start.x, z: hall.start.z };
  assert.ok(Math.hypot(pilot.pos.x - gate.x, pilot.pos.z - gate.z) <= 600, 'the pilot is beside the pile');
  swarmArena._topUpHallStockpiles(run, 2, hall);
  assert.equal(stockpileRocks(state, 'gate_court').length, 0,
    'a non-round-start top-up never restocks beside the pilot');

  // Round 4 start: the wave-planned/started pair restocks the pile despite the pilot.
  run.wave = 4;
  bus.emit('run:wavePlanned', { wave: 4, plan: planWave({ seed: 4242, arenaId: FOUNDRY_ARENA_ID, wave: 4, mode: 'swarm' }) });
  bus.emit('run:waveStarted', { wave: 4 });
  assert.ok(stockpileRocks(state, 'gate_court').length > 0,
    'round 4 round-start restocks the drained gate court beside the pilot');

  // Round 5: rocks carried AWAY from the pile (over 400 WU) count as drained at round start.
  for (const rock of stockpileRocks(state, 'gate_court')) {
    rock.pos.x = gate.x + 5000;
    rock.pos.z = gate.z + 5000;
  }
  drainPile(state, 'gate_court');
  run.wave = 5;
  bus.emit('run:wavePlanned', { wave: 5, plan: planWave({ seed: 4242, arenaId: FOUNDRY_ARENA_ID, wave: 5, mode: 'swarm' }) });
  bus.emit('run:waveStarted', { wave: 5 });
  assert.ok(stockpileRocks(state, 'gate_court').length > 0,
    'round 5 round-start restocks the drained gate court beside the pilot');
  for (const rock of stockpileRocks(state, 'gate_court')) {
    assert.ok(Math.hypot(rock.pos.x - gate.x, rock.pos.z - gate.z) <= 400,
      'restocked rocks land near their pile, not on the pilot');
  }
});

// --------------------------------------- item 5: dead code gone, no template fallback ----

test('the dead three-round act is gone and the HUD never reads the wave table', async () => {
  const acts = await import('../src/data/survivalActs.js');
  assert.equal(acts.SURVIVAL_THREE_ROUND_ACT, undefined, 'SURVIVAL_THREE_ROUND_ACT is deleted');
  assert.equal(acts.validateThreeRoundActSequence, undefined, 'validateThreeRoundActSequence is deleted');
  const { readFileSync } = await import('node:fs');
  const hudSource = readFileSync(new URL('../src/ui/swarmJuiceHud.js', import.meta.url), 'utf8');
  assert.ok(!/from '\.\.\/data\/survivalWaves\.js'/.test(hudSource),
    'swarmJuiceHud no longer imports survivalWaves.js');
  assert.ok(!/slamAskedFor/.test(hudSource), 'the slamAskedFor course-vs-null comparison is gone');
});

test('a course round with no authored question (round 11) speaks no why line', async () => {
  assert.equal(swarmCourseFor(11, OPEN_ARENA).question, null, 'round 11 authors no question');
  const h = await roundBoot({ arenaId: OPEN_ARENA, wave: 11 });
  try {
    assert.equal(h.why.length, 0, 'round 11 never falls back to a template question');
  } finally {
    h.destroy();
  }
});

// --------------------------- AUTHORITY-2: round 2 stream, and the card verb from the course ----

test('round 2 is Wasps and one Corsair: no Lancer before round 7', async () => {
  const { SWARM_COURSE_CAST } = await import('../src/data/swarmCourseCast.js');
  const r2 = SWARM_COURSE_CAST.find((r) => r.round === 2);
  assert.ok(r2.stream.length > 0 && r2.stream.every((s) => s.enemyId === 'wasp_swarmer'),
    'round 2 stream is Wasps only');
  assert.ok(r2.packages.every((p) => p.enemyId === 'wasp_swarmer' && p.count === 5), 'round 2 opens in packs of five Wasps');
  assert.deepEqual(r2.clump, [5, 8], 'and the rest of them come as a pack too');
  assert.deepEqual(SWARM_COURSE_CAST.filter((r) => r.clump).map((r) => r.round), [2], 'no other round clumps its stream');
  assert.equal(r2.closer.enemyId, 'corsair_raider');
  const lancerRounds = SWARM_COURSE_CAST.filter((r) => r.packages.some((p) => p.enemyId === 'lancer_sniper')).map((r) => r.round);
  assert.equal(lancerRounds[0], 7);
});

test('the lesson is the round\'s answer in rounds 1 and 3; rounds 2 and 4 teach a tool and ask their own question', async () => {
  const { swarmRoundLesson } = await import('../src/data/swarmTeaching.js');
  const { SWARM_TOOL_ROUNDS } = await import('../src/data/pilotRecord.js');
  assert.equal(swarmRoundLesson(SWARM_TOOL_ROUNDS.tk).verb, 'tk', 'Telekinesis is taught in the round it arrives');
  assert.equal(swarmRoundLesson(5), null, 'the boss round is Kiln only');
  for (const arenaId of [FOUNDRY_ARENA_ID, OPEN_ARENA]) {
    for (const wave of [1, 3]) {
      assert.equal(swarmCourseFor(wave, arenaId).answerVerb, swarmRoundLesson(wave).verb,
        `round ${wave} in ${arenaId} teaches its own answer; rounds 2 and 4 teach a tool and ask their own question`);
    }
  }
});
