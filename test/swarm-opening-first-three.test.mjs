// PRI-11a — round one opens with three Wasps; the pack and the Brood follow a
// second and a half later whatever the pilot does, or on the first kill if that is sooner.
//
// Drives the REAL wave owner and the REAL arena (with the real Brood engine) on a real
// seed — the same room() fixture swarm-course-cast drives — so the arrivals asserted
// here are the same materialization path the game runs, not a stub of it. The beat's
// own ledger lives in the wave owner; the Brood only ever asks it.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { makeBudgetApi } from '../src/systems/spawnBudget.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { applyOpeningLesson, planWave } from '../src/systems/survivalWavePlanner.js';
import { swarmArena } from '../src/systems/swarmArena.js';
import { SWARM_COURSE_CAST } from '../src/data/swarmCourseCast.js';
import { swarmGateFor, resetSwarmPressureState } from '../src/data/swarmMode.js';
import { fakeBroodRows } from './helpers/broodRows.mjs';

const DT = 1 / 60;
const ARENA = 'helios_core';
const SEED = 7;

// One wave's live room: a real swarm run state, the real wave owner, the real arena
// and its real Brood engine — the wavePlanned/waveStarted pair the phase machine
// emits, scripted straight onto the bus.
function room(seed = SEED, wave = 1, { retireToken = 1 } = {}) {
  resetSwarmPressureState();
  const state = createGameState(seed);
  state.run = Object.assign(
    createRunState({ kind: 'survival', ruleset: 'swarm', seed }),
    { arenaId: ARENA, wave, phase: 'active', retireToken },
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
  bus.on('entity:destroyed', (p) => budget.releaseEntity(p && p.id, p && p.entity));
  const helpers = {
    spawnBudget: budget,
    spawnEntity(spec) {
      const e = {
        ...spec, id: state.nextEntityId++, alive: true,
        pos: { ...(spec.pos || { x: 0, z: 0 }) }, vel: { ...(spec.vel || { x: 0, z: 0 }) },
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
  const waveSys = Object.create(survivalWave);
  const ctx = {
    state,
    bus,
    helpers,
    // The Brood asks the wave owner whether the beat is open; in production the
    // registry resolves by system name. Here the same seam returns the live owner.
    registry: { get: (name) => (name === 'survivalWave' ? waveSys : null) },
  };
  waveSys.init(ctx);
  const arena = Object.create(swarmArena);
  arena.init(ctx);
  helpers.broodRows = fakeBroodRows();
  return { state, bus, helpers, events, budget, player, waveSys, arena, ctx };
}

function beginWave(h, wave = h.state.run.wave, seed = h.state.run.seed, plan = null) {
  const resolved = plan || planWave({ seed, arenaId: ARENA, wave, ruleset: 'swarm' });
  assert.ok(resolved && resolved.ok !== false, `wave ${wave} plans clean`);
  h.bus.emit('run:wavePlanned', { wave, plan: resolved });
  h.bus.emit('run:waveStarted', { wave });
  return resolved;
}

function tick(h, n = 1) {
  for (let i = 0; i < n; i++) {
    h.state.simTime += DT;
    h.state.tick += 1;
    h.arena.update();
    h.waveSys.update();
  }
}

function liveHostiles(h) {
  return h.state.entityList.filter((e) => e
    && e.alive !== false && e.data && e.data.runCohort === 'survival'
    && e.data.swarmGateFlare !== true && e.type !== 'beacon');
}

function liveWasps(h) {
  // The cohort's combatants are ships; flares and beacons are already filtered out.
  // The seat-fillers the full-room test parks are asteroids — they count toward the
  // concurrency ledger without ever reading as one of the round's Wasps.
  return liveHostiles(h).filter((e) => e.type === 'ship');
}

function broodAlive(h) {
  return h.helpers.broodRows.count();
}

// The kill path the real emitters use, minus combat: the killed receipt resolves the
// cohort member, and the destroy receipt drops it and frees the spawn slot.
function kill(h, entity) {
  entity.alive = false;
  h.bus.emit('entity:killed', { id: entity.id, tick: h.state.tick });
  h.helpers.removeEntity(entity.id);
}

function materialized(h) {
  return h.events.filter((e) => e.event === 'run:waveMaterialized'
    && e.payload && e.payload.admitted > 0 && typeof e.payload.enemyId === 'string');
}

function beatEnded(h) {
  return h.events.filter((e) => e.event === 'swarm:openingBeatEnded');
}

function distanceToPlayer(h, entity) {
  return Math.hypot(entity.pos.x - h.player.pos.x, entity.pos.z - h.player.pos.z);
}

// ---------------------------------------------------------------------------
// the authored split
// ---------------------------------------------------------------------------

test('round 1 plans ten Wasps total: three at tick 0, seven owed to the beat, one gate', () => {
  const plan = planWave({ seed: SEED, arenaId: ARENA, wave: 1, ruleset: 'swarm' });
  const wasps = plan.schedule.filter((e) => e.enemyId === 'wasp_swarmer');
  assert.equal(wasps.reduce((s, e) => s + e.count, 0), 10, 'the cast still fields ten Wasps');
  const openers = wasps.filter((e) => e.afterOpeningBeat !== true);
  const owed = wasps.filter((e) => e.afterOpeningBeat === true);
  assert.equal(openers.reduce((s, e) => s + e.count, 0), 3, 'three Wasps open the round');
  assert.equal(owed.reduce((s, e) => s + e.count, 0), 7, 'seven are owed to the beat');
  assert.equal(new Set(wasps.map((e) => e.gateGroup)).size, 1, 'all ten come through one gate');
  assert.equal(openers[0].gateGroup, owed[0].gateGroup, 'the pack follows through the same gate');
});

test('ordinary launch: three Wasps land on the first tick, nothing else, no Brood', () => {
  const h = room();
  beginWave(h, 1);
  const first = materialized(h);
  assert.equal(first.length, 1, 'one materialization receipt on the opening tick');
  assert.equal(first[0].payload.enemyId, 'wasp_swarmer');
  assert.equal(first[0].payload.admitted, 3);
  assert.equal(liveWasps(h).length, 3, 'exactly three bodies stand in the room');
  assert.equal(broodAlive(h), 0, 'the Brood waits for the beat to end');
  // The three stand alone through the beat — no stream top-up beside them.
  tick(h, 60);
  assert.equal(liveWasps(h).length, 3, 'one second in, still the three');
  assert.equal(broodAlive(h), 0, 'the Brood is still held');
  assert.equal(beatEnded(h).length, 0, 'the beat has not ended');
});

test('kill one of the three: the seven follow through the same gate and the Brood begins', () => {
  const h = room();
  beginWave(h, 1);
  const opening = materialized(h)[0].payload;
  const victim = liveWasps(h)[0];
  kill(h, victim);
  // The kill ending releases the Brood on the owner's word — synchronously, not on a
  // second timer.
  assert.equal(beatEnded(h).length, 1, 'the beat ended exactly once');
  assert.equal(beatEnded(h)[0].payload.reason, 'kill');
  assert.equal(beatEnded(h)[0].payload.wave, 1);
  assert.ok(broodAlive(h) > 0, 'the Brood launches on the beat\'s end');
  // The pack dispatches on the owner's next update — through the ordinary owed path.
  tick(h, 1);
  assert.equal(liveWasps(h).length, 9, 'two survivors plus the seven the round was owed');
  const rest = materialized(h).filter((e, i) => i > 0);
  assert.ok(rest.length >= 1, 'the owed package materialized after the kill');
  assert.equal(rest[0].payload.enemyId, 'wasp_swarmer');
  assert.equal(rest[0].payload.gateGroup, opening.gateGroup, 'same gate as the opening three');
  assert.equal(rest[0].payload.gateGroup, swarmGateFor(1, 0), 'the authored gate itself');
  for (const wasp of liveWasps(h)) {
    const d = distanceToPlayer(h, wasp);
    assert.ok(Number.isFinite(d) && d > 10, `a wasp materialized in place, not on the pilot (d=${d})`);
  }
});

for (const [who, fires] of [['never acts', false], ['shoots at once', true]]) {
  test(`a pilot who ${who}: the rest arrive a second and a half in, once`, () => {
    const h = room();
    beginWave(h, 1);
    h.state.input.fire = fires;
    tick(h, 1);
    h.state.input.fire = false;
    tick(h, 78);
    assert.equal(liveWasps(h).length, 3, 'still the three just before it');
    assert.equal(broodAlive(h), 0);
    // A pause is the sim not ticking, and a doubled update inside one tick is no time either.
    h.waveSys.update();
    h.waveSys.update();
    assert.equal(beatEnded(h).length, 0, 'a doubled update spent no beat time');
    tick(h, 30);
    const ended = beatEnded(h);
    assert.equal(ended.length, 1, 'the beat ended exactly once');
    assert.equal(ended[0].payload.reason, 'clock');
    assert.ok(liveWasps(h).length > 3, 'the pack is in the room');
    assert.ok(broodAlive(h) > 0, 'the Brood followed the same ending');
  });
}

test('a stale release receipt cannot free the current run\'s Brood hold', () => {
  const h = room();
  beginWave(h, 1);
  assert.equal(broodAlive(h), 0);
  // A receipt stamped by a different wave cannot free this run's hold.
  h.bus.emit('swarm:openingBeatEnded', { wave: 2, runToken: 1, reason: 'kill', tick: 0 });
  assert.equal(broodAlive(h), 0, 'a mismatched wave did not free the hold');
  // Nor one stamped by a run that no longer exists.
  h.bus.emit('swarm:openingBeatEnded', { wave: 1, runToken: 99, reason: 'kill', tick: 0 });
  assert.equal(broodAlive(h), 0, 'a stale run token did not free the hold');
  // Nor one signed by nobody.
  h.bus.emit('swarm:openingBeatEnded', { wave: 1, reason: 'kill', tick: 0 });
  assert.equal(broodAlive(h), 0, 'an unsigned release did not free the hold');
  assert.equal(liveWasps(h).length, 3, 'the held pack never moved either');
  // The owner's own word still lands — one genuine kill ends it.
  kill(h, liveWasps(h)[0]);
  assert.ok(broodAlive(h) > 0, 'the owner\'s matching receipt releases the Brood');
});

test('retry re-arms the beat on the new run token: three Wasps again', () => {
  const h = room();
  beginWave(h, 1);
  tick(h, 1);
  for (const wasp of [...liveWasps(h)]) kill(h, wasp);
  h.bus.emit('run:ended', { outcome: 'defeat' });
  // Retry mints a new run object with a new retireToken — the same path runSession
  // takes on its next beginRequested.
  h.state.run = Object.assign(
    createRunState({ kind: 'survival', ruleset: 'swarm', seed: SEED }),
    { arenaId: ARENA, wave: 1, phase: 'active', retireToken: 2 },
  );
  beginWave(h, 1);
  assert.equal(liveWasps(h).length, 3, 'a retried round one opens with the three again');
  assert.equal(broodAlive(h), 0, 'and the Brood waits again');
  tick(h, 60);
  assert.equal(liveWasps(h).length, 3, 'run one\'s clock did not release the pack');
  tick(h, 60);
  const ended = beatEnded(h).filter((e) => e.payload && e.payload.runToken === 2);
  assert.equal(ended.length, 1, 'the retried beat ended once, on run two\'s token');
  assert.ok(liveWasps(h).length > 3);
});

test('round 2 opens with its front Wasps, and the Brood at the bell', () => {
  const plan = planWave({ seed: SEED, arenaId: ARENA, wave: 2, ruleset: 'swarm' });
  assert.ok(plan.schedule.every((e) => e.afterOpeningBeat !== true), 'no beat debt rides round 2');
  const firstTick = plan.schedule.filter((e) => e.atTick === 0 && !e.atOwedLeft);
  assert.equal(firstTick.length, 1);
  assert.equal(firstTick[0].enemyId, 'wasp_swarmer');
  const front = SWARM_COURSE_CAST[1].packages.find((p) => p.gate === 'front').count;
  assert.equal(firstTick[0].count, front, 'round 2 opens with the cast\'s own Wasps through the front gate');
  assert.equal(firstTick[0].gateGroup, 'front');
  const h = room(SEED, 2);
  beginWave(h, 2);
  assert.equal(liveWasps(h).length, front, 'the live room fields the same');
  assert.ok(broodAlive(h) > 0, 'and the Brood launches with the wave as it always did');
  assert.equal(beatEnded(h).length, 0, 'round 2 has no opening beat');
});

test('the training lesson keeps its own law: one Wasp, the forty-five-second hold', () => {
  const h = room();
  const base = planWave({ seed: SEED, arenaId: ARENA, wave: 1, ruleset: 'swarm' });
  beginWave(h, 1, SEED, applyOpeningLesson(base));
  const wasps = liveWasps(h);
  assert.equal(wasps.length, 1, 'the lesson fields its single Wasp');
  assert.equal(broodAlive(h), 0, 'the Brood waits on the lesson hold as today');
  tick(h, 120);
  assert.equal(liveWasps(h).length, 1, 'two seconds in the pack is still held');
  kill(h, liveWasps(h)[0]);
  // The lesson releases on the kill the way it always has — the pack lands a short
  // beat later through the held schedule, not through the beat's twenty seconds.
  assert.ok(h.events.some((e) => e.event === 'run:openingLessonReleased'
    || e.event === 'swarm:openingBeatEnded'), 'a release receipt fired');
  tick(h, 240); // the lesson's short release beat
  assert.ok(liveWasps(h).length > 1, 'the pack follows the lesson\'s own release');
  assert.ok(broodAlive(h) > 0, 'the Brood follows it too');
});

test('a full room keeps the owed pack owed — it retries, it does not burst or teleport', () => {
  const h = room();
  beginWave(h, 1);
  // Stand eight more cohort members in the room before ending the beat — joined
  // through the public cohortJoined seam a called pack uses, so the same concurrency
  // ledger the dispatch clamp reads is the one filling. With it full the seven must
  // stay owed at the ordinary retry cadence rather than forcing themselves in.
  const standIns = [];
  for (let i = 0; i < 8; i++) {
    standIns.push(h.helpers.spawnEntity({
      type: 'asteroid', pos: { x: 900 + i * 20, z: 900 }, vel: { x: 0, z: 0 },
      radius: 10, mass: 400, data: { runCohort: 'survival', runWave: 1 },
    }));
  }
  h.bus.emit('survivalWave:cohortJoined', { wave: 1, ids: standIns.map((e) => e.id) });
  kill(h, liveWasps(h)[0]); // ends the beat
  tick(h, 1);
  assert.equal(liveWasps(h).length, 2, 'the pack could not seat — it stays owed');
  tick(h, 60);
  assert.equal(liveWasps(h).length, 2, 'still owed a second of retries later');
  // Free the room and the owed pack lands through the same gate — bounded, not a
  // burst. The stream may top up beside it, so the proof is the owed package's own
  // receipt: one scheduled landing of seven through the authored gate.
  for (const e of standIns) h.helpers.removeEntity(e.id);
  tick(h, 60);
  const owedLandings = materialized(h).filter((e) => e.payload
    && e.payload.reinforcement !== true && e.payload.admitted === 7);
  assert.equal(owedLandings.length, 1, 'the owed seven landed as one package once seats existed');
  assert.equal(owedLandings[0].payload.gateGroup, swarmGateFor(1, 0), 'through the authored gate');
  assert.ok(liveWasps(h).length >= 9, 'the room seats the pack (and any stream top-up)');
  for (const wasp of liveWasps(h)) {
    const d = distanceToPlayer(h, wasp);
    assert.ok(d > 10 && d < 600, `an arrival through the gate ring, not a teleport (d=${d})`);
  }
});

// AUDIT-06 — design/game/12 round 1: "ten Wasps, one gate". The quota is the cast's own
// body count, so the stream cannot trickle Wasps past the authored ten after the beat.
function fieldWholeRound(h) {
  beginWave(h, 1);
  const opening = liveWasps(h).length;
  // Clear every Wasp the tick it lands, for up to ninety seconds, so the stream has every
  // chance to over-deliver after the beat.
  for (let i = 0; i < 90 * 60 && !h.events.some((e) => e.event === 'run:waveCleared'); i++) {
    for (const wasp of liveWasps(h)) kill(h, wasp);
    tick(h, 1);
  }
  return {
    opening,
    wasps: materialized(h).filter((e) => e.payload.enemyId === 'wasp_swarmer')
      .reduce((n, e) => n + e.payload.admitted, 0),
    others: materialized(h).filter((e) => e.payload.enemyId !== 'wasp_swarmer').length,
    cleared: h.events.filter((e) => e.event === 'run:waveCleared').length,
  };
}

test('round 1 fields exactly the authored ten Wasps across the beat and after it, and again on Retry', () => {
  const plan = planWave({ seed: SEED, arenaId: ARENA, wave: 1, ruleset: 'swarm' });
  assert.equal(plan.swarm.killTarget, 10, 'the round owes exactly the cast\'s ten bodies');
  for (const extra of [{ swarmStake: 'exhibition' }, { swarmStake: 'ironbound' }, { swarmThreats: ['thick_pack'] }]) {
    const staked = planWave({ seed: SEED, arenaId: ARENA, wave: 1, ruleset: 'swarm', ...extra });
    assert.equal(staked.swarm.killTarget, 10, `${JSON.stringify(extra)} still fields the authored ten`);
    assert.deepEqual(staked.schedule.map((e) => [e.enemyId, e.count, e.afterOpeningBeat === true]),
      [['wasp_swarmer', 3, false], ['wasp_swarmer', 7, true]], `${JSON.stringify(extra)} opens three, owes seven`);
    assert.ok(staked.swarm.concurrent >= 10, 'the room seats the whole authored pack');
  }
  const h = room();
  const first = fieldWholeRound(h);
  assert.equal(first.opening, 3, 'three open the round');
  assert.equal(first.wasps, 10, 'ten Wasps in all — no stream trickle past the authored cast');
  assert.equal(first.others, 0, 'and nothing but Wasps comes through the gate');
  assert.equal(first.cleared, 1, 'the round clears on the tenth');
  h.bus.emit('run:ended', { outcome: 'defeat' });
  h.events.length = 0;
  h.state.run = Object.assign(
    createRunState({ kind: 'survival', ruleset: 'swarm', seed: SEED }),
    { arenaId: ARENA, wave: 1, phase: 'active', retireToken: 2 },
  );
  const retry = fieldWholeRound(h);
  assert.equal(retry.opening, 3);
  assert.equal(retry.wasps, 10, 'a retried round one fields the same ten');
  assert.equal(retry.cleared, 1);
});

test('same seed, same room, same wave: the opening is deterministic', () => {
  const positionsOf = (h) => liveWasps(h)
    .map((e) => `${Math.round(e.pos.x)},${Math.round(e.pos.z)}`).sort();
  const a = room();
  beginWave(a, 1);
  const b = room();
  beginWave(b, 1);
  assert.deepEqual(positionsOf(a), positionsOf(b), 'the three land identically under one seed');
});
