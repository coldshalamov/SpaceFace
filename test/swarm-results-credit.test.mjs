import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stampAssistChain } from '../src/combat/impulseKernel.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalResults } from '../src/systems/survivalResults.js';
import { swarmJuice } from '../src/systems/swarmJuice.js';

function start(t) {
  const state = createGameState(11);
  const bus = createBus();
  const player = { id: state.nextEntityId++, alive: true, type: 'ship', pos: { x: 0, z: 0 } };
  state.entities.set(player.id, player);
  state.playerId = player.id;
  for (const system of [runSession, survivalResults, swarmJuice]) {
    system.init({ state, bus, helpers: {} });
    t.after(() => system.destroy());
  }
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: 11, arenaId: 'swarm_pit' });
  for (const nextPhase of ['arena_intro', 'wave_intro', 'active']) {
    bus.emit('run:transitionRequested', { expectedPhase: state.run.phase, nextPhase, reason: 'test', tick: 0 });
  }
  state.run.wave = 2;
  bus.emit('run:waveStarted', { wave: 2 });
  function ship(id, runWave = 2) {
    const victim = { id, type: 'ship', alive: false, pos: { x: 5, z: 0 }, data: { runCohort: 'survival', runWave } };
    state.entities.set(id, victim);
    return victim;
  }
  function kill(id, cause = 'direct', killerId = player.id) {
    bus.emit('entity:killed', { id, type: 'ship', killerId, cause });
  }
  function finish() {
    let result;
    bus.on('run:resultsReady', p => { result = p; });
    bus.emit('player:death', { attacker: 'Wasp', cause: 'rammed', vitalsPct: {} });
    state.simTime += 1.3;
    survivalResults.update(1 / 60, state);
    return result.kills;
  }
  return { state, bus, ship, kill, finish };
}

test('Swarm Run Over credits the same thrown ship and Brood as the draft', t => {
  const { state, bus, ship, kill, finish } = start(t);
  stampAssistChain(ship(21), { rootActorId: state.playerId, rootVerb: 'throw', startedTick: state.tick });
  kill(21, 'terrain_collision', 99);
  bus.emit('swarm:broodKills', { count: 2, removedCount: 3, cause: 'collision', wave: 2 });
  let tally;
  bus.on('swarm:roundClear', p => { tally = p.tally; });
  bus.emit('run:waveCleared', { wave: 2 });
  assert.equal(tally.find(row => row.id === 'kills').value, '3');
  assert.equal(finish(), 3);
});

test('Swarm Run Over ignores incidental contact and stale receipts', t => {
  const { ship, kill, finish } = start(t);
  ship(20);
  kill(20, 'direct_contact');
  ship(21, 1);
  kill(21);
  ship(22).alive = true;
  kill(22);
  assert.equal(finish(), 0);
});

test('Swarm Run Over counts each defeated body once across id reuse', t => {
  const { ship, kill, finish } = start(t);
  ship(22);
  kill(22);
  kill(22);
  const replacement = ship(22);
  replacement.alive = true;
  kill(22);
  replacement.alive = false;
  kill(22);
  assert.equal(finish(), 2);
});
