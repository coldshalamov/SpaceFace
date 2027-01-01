// Use the real plan, kill classification, round ledger and wallet. No flight boot.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { swarmCourseTwists } from '../src/systems/swarmCourseTwists.js';
import { chainGangResult, cutNow, partnerOf, watchGangReceipts } from './helpers/swarmRound22.mjs';

const wave = 22, seed = 73311, arenaId = 'helios_core';
const plan = planWave({ wave, seed, arenaId, ruleset: SWARM_RULESET });

function fight(t) {
  const state = createGameState(seed), bus = createBus();
  function ship(lootTableId, occupantGeneration) {
    const e = { id: state.nextEntityId++, occupantGeneration, alive: true, type: 'ship', team: lootTableId ? 2 : 1,
      pos: { x: 100, z: 100 }, vel: { x: 0, z: 0 }, radius: 10, mass: 40, hull: 50, hullMax: 50,
      data: lootTableId ? { runCohort: 'survival', lootTableId } : {} };
    state.entities.set(e.id, e);
    state.entityList.push(e);
    return e;
  }
  const pilot = ship(null, 1);
  state.playerId = pilot.id;
  state.tick = 0;
  state.simTime = 0;
  state.run = Object.assign(createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed }), { wave, arenaId, phase: 'active' });
  const ctx = { state, bus, pilot, helpers: {}, registry: { get: () => null } };
  runSession.init(ctx);
  survivalRewards.init(ctx);
  swarmCourseTwists.init(ctx);
  t.after(() => { swarmCourseTwists.destroy(); survivalRewards.destroy(); runSession.destroy(); });
  const row = { kills: 0, bonuses: [], catches: [], releases: [], hits: [], phase: 'cleanup', alive: true };
  watchGangReceipts(ctx, row);
  const emit = (name, payload) => { bus.emit(name, payload); bus.flush(); };
  emit('run:wavePlanned', { wave, plan });
  emit('run:waveStarted', { wave });
  const club = ship('wasp_swarmer', 3), mate = ship('reaver_pirate', 4);
  Object.assign(mate.data, { swarmGangPartner: club.id, swarmGangPartnerGeneration: 3 });
  assert.equal(partnerOf(state, club), mate, 'the other end can remember the link');
  emit('tether:latched', { sourceId: pilot.id, targetId: club.id, targetGeneration: 3 });
  emit('tether:released', { targetId: club.id, targetGeneration: 3 });
  return { club, mate, state, finish(change = {}, clear = {}) {
    state.tick = 6;
    state.simTime = 0.1;
    mate.alive = false;
    mate.hull = 0;
    emit('entity:killed', { id: mate.id, targetHostileToPlayer: true, killerId: pilot.id, impactorId: club.id,
      impactorGeneration: 3, presentation: { cause: 'body_collision' }, ...change });
    emit('run:waveCleared', { wave, runWave: wave, completionKind: 'cohort', starved: false, admitted: plan.swarm.killTarget, ...clear });
    return row;
  } };
}

test('R22 stock ledger, live partner kill and one 110 Scrap payment agree', t => {
  const row = fight(t).finish();
  assert.equal(row.stamped, true);
  assert.equal(row.kills, 1);
  assert.equal(row.clearPay, 1100);
  assert.equal(row.hits[0].rope, 'cut');
  assert.deepEqual(row.bonuses, [{ wave, line: 'Swung one into the other.', credits: 110 }]);
  assert.equal(chainGangResult(row), null);
  for (const change of [{ alive: false }, { stamped: false }, { hits: [] }, { ledger: [{ cls: 'room', by: 'rock' }] },
    { bonuses: [] }, { bonuses: [...row.bonuses, ...row.bonuses] }, { bonuses: [{ ...row.bonuses[0], credits: 109 }] },
    { bonuses: [{ ...row.bonuses[0], wave: 21 }] }, { bonuses: [{ ...row.bonuses[0], line: 'other' }] }]) {
    assert.notEqual(chainGangResult({ ...row, ...change }), null);
  }
});

for (const [name, change] of [['gun', { cause: 'player_gun', presentation: {} }],
  ['stale impactor', { impactorGeneration: 2 }], ['unowned', { killerId: null }]]) {
  test('R22 rejects a ' + name + ' kill even with the right partner id', t => {
    const row = fight(t).finish(change);
    assert.equal(row.stamped, false);
    assert.deepEqual(row.hits, []);
    assert.deepEqual(row.bonuses, []);
  });
}

for (const end of ['club', 'mate']) {
  test('R22 a fresh ' + end + ' in the same slot cannot inherit the earlier swing', t => {
    const h = fight(t);
    // Even a new legal partnership can only prove a new kill, never the old release.
    h[end].occupantGeneration++;
    h.mate.data.swarmGangPartnerGeneration = h.club.occupantGeneration;
    const row = h.finish({ impactorGeneration: h.club.occupantGeneration });
    assert.equal(chainGangResult(row), null);
    assert.equal(row.hits[0].rope, null);
  });
}

test('R22 a reused id with no new link cannot score a partner kill', t => {
  const h = fight(t);
  h.club.occupantGeneration++;
  assert.equal(partnerOf(h.state, h.mate), null);
  const row = h.finish({ impactorGeneration: h.club.occupantGeneration });
  assert.equal(row.stamped, false);
  assert.deepEqual(row.hits, []);
  assert.deepEqual(row.bonuses, []);
});

test('R22 a starved clear records the partner hit without paying it', t => {
  const row = fight(t).finish({}, { starved: true });
  assert.equal(row.stamped, true);
  assert.deepEqual(row.bonuses, []);
  assert.equal(chainGangResult(row), 'missing ordinary round 22 clear');
});

test('R22 cut only on a closing path after the next solve and within six ticks', () => {
  const club = { pos: { x: 0, z: 0 }, vel: { x: 120, z: 0 }, radius: 10 };
  const mate = (x, z = 0) => ({ pos: { x, z }, vel: { x: 20, z: 0 }, radius: 10 });
  assert.equal(cutNow(club, mate(25)), true);
  for (const miss of [mate(-25), mate(25, 24), mate(21), mate(32)]) assert.equal(cutNow(club, miss), false);
});
