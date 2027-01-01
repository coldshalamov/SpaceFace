// Controlled deaths around the real Quiet turn. The award comes from
// the stock ledger and purse, independent of the production pilot's aim.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation } from '../src/core/sim.js';
import { createRunState } from '../src/core/runState.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { swarmCourseTwists } from '../src/systems/swarmCourseTwists.js';
import { burstCount, burstInput, quietResult, watchQuietReceipts } from './helpers/swarmRound29.mjs';

const wave = 29, seed = 73311, arenaId = 'helios_core';
const paid = { wave, line: 'Dropped ten in ten seconds.', credits: 145 };

function conduct(tenth = 'on time') {
  const sim = createSimulation({ seed, systems: [runSession, survivalRewards, swarmCourseTwists] });
  const { state, bus } = sim;
  try {
    state.mode = 'flight';
    state.run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed }), { wave, arenaId, phase: 'active' });
    const ship = data => sim.spawn({ type: 'ship', team: data.runCohort ? 1 : 0, pos: { x: 0, z: 0 },
      vel: { x: 0, z: 0 }, radius: 10, mass: 40, hull: 50, hullMax: 50, data });
    state.playerId = ship({}).id;
    const plan = planWave({ wave, seed, arenaId, ruleset: 'swarm' }), admitted = plan.swarm.killTarget;
    assert.ok(admitted > 10 && Math.min(...plan.schedule.map(e => e.atTick)) === 2400);
    const setClock = tick => { state.tick = 600 + tick; state.simTime = state.tick / 60; };
    setClock(0);
    bus.emit('run:wavePlanned', { wave, plan });
    bus.emit('run:waveStarted', { wave });
    const row = watchQuietReceipts(sim);
    function sink(at, cls = 'gun') {
      setClock(at);
      const victim = ship({ runCohort: 'survival', lootTableId: 'wasp_swarmer', runWave: wave });
      victim.alive = false;
      bus.emit('entity:killed', { id: victim.id, targetHostileToPlayer: true,
        killerId: cls === 'unowned' ? null : state.playerId,
        ...(cls === 'room' ? { presentation: { cause: 'body_collision' } } : { cause: 'player_gun' }) });
      bus.flush();
    }
    if (tenth === 'early') sink(2399);
    setClock(2400);
    sim.registry.get('swarmCourseTwists').update(0);
    for (let i = 0; i < 9; i++) sink(2400 + i * 60);
    if (tenth !== 'early') sink(tenth === 'late' ? 3001 : 3000, tenth === 'unowned' ? 'unowned' : 'room');
    // The rest are unowned. The reduced clear cannot change the stock 145 bonus.
    for (let i = 10; i < admitted; i++) sink(3000 + i, 'unowned');
    bus.emit('run:waveCleared', { wave, runWave: wave, completionKind: 'cohort', admitted, starved: false,
      killed: admitted, left: 0 });
    bus.flush();
    return { ...row, alive: true, phase: 'cleanup' };
  } finally { sim.dispose(); }
}

test('both endpoints count and a physical tenth kill pays 145 even on a partial clear purse', () => {
  const row = conduct();
  assert.deepEqual(row.turns, [{ turnOn: 'twist', atS: 40 }]);
  assert.equal(burstCount(row.facts), 10);
  assert.ok(row.clearPay > 0 && row.clearPay < 1450);
  assert.deepEqual(row.bonuses, [paid]);
  assert.equal(quietResult(row), null);
  for (const change of [
    { bonuses: [] }, { bonuses: [paid, paid] }, { bonuses: [{ ...paid, credits: 144 }] },
    { bonuses: [{ ...paid, wave: 24 }] }, { turns: [] }, { turns: [...row.turns, ...row.turns] },
    { facts: { ...row.facts, turnAtS: null } }, { facts: null }, { clear: { ...row.clear, starved: true } },
    { clear: { ...row.clear, completionKind: 'duration' } }, { alive: false }, { phase: 'active' },
  ]) assert.ok(quietResult({ ...row, ...change }), JSON.stringify(change));
});

test('one tick early, one tick late or an unowned tenth kill does not pay', () => {
  for (const play of ['early', 'late', 'unowned']) {
    const row = conduct(play);
    assert.equal(burstCount(row.facts), 9, play);
    assert.deepEqual(row.bonuses, [], play);
    assert.ok(quietResult(row));
    assert.equal(quietResult({ ...row, bonuses: [paid] }), 'paid without ten in ten seconds');
  }
});

test('throw once into the pack, then press again only for the armed plate clear of the pilot', () => {
  const pilot = { id: 1, pos: { x: 0, z: 0 } }, keys = [];
  const plate = { type: 'charge', alive: true, pos: { x: 200, z: 0 }, data: { ownerId: 1, armed: false } };
  const pack = [{ pos: plate.pos }, { pos: { x: 215, z: 0 } }];
  const state = { simTime: 51, playerId: pilot.id, player: { cargo: { items: { cmdty_impulse_charge: 1 } } },
    entities: new Map([[2, plate]]), entityList: [plate] };
  const press = (row, foes = pack) => burstInput({ state, pilot, tap: code => keys.push(code) }, row, foes);
  const row = { bell: 50 };
  press({});
  press(row, [pack[0]]);
  assert.deepEqual(keys, []);
  press(row);
  press(row);
  assert.deepEqual(keys.splice(0), ['Digit4']);
  row.charge = 2;
  press(row);
  plate.data.armed = true;
  press({ ...row, bell: 52 });
  press({ ...row, bell: 40 });
  press(row, [pack[0]]);
  pilot.pos.x = 170;
  press(row);
  assert.deepEqual(keys, []);
  pilot.pos.x = 0;
  press(row);
  press(row);
  assert.deepEqual(keys, ['Digit4']);
});
