// FND:SIM-ROUND-HONEST — a Swarm round ends when its ships are dead, not when they are scared.
//
// Round one's gate fields ten Wasps. Kill the first one and let eight seconds pass: the old
// morale scatter marked the nine survivors as out of the fight and the round cleared with
// them still flying. All nine must still read hostile, still sit in the wave's count, and the
// round must still be active.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { input } from '../src/systems/input.js';
import { autoTargetAssist } from '../src/systems/autoTargetAssist.js';
import { combat } from '../src/systems/combat.js';
import { combatOutcome } from '../src/systems/combatOutcome.js';
import { wingMorale } from '../src/systems/wingMorale.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { runSession } from '../src/systems/runSession.js';
import { swarmArena } from '../src/systems/swarmArena.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { survivalRun } from '../src/systems/survivalRun.js';
import { isHostileToPlayer } from '../src/systems/scannerReadModel.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';

const seed = 4242;

function startRoundOne() {
  const sim = createSimulation({
    seed,
    systems: [
      input, autoTargetAssist, spawnBudget, runSession, combat, combatOutcome,
      wingMorale, swarmArena, survivalWave, survivalRun,
    ],
  });
  const { state, bus } = sim;
  state.mode = 'flight';
  const player = sim.spawn(makeShipEntitySpec('ship_hornet', {
    isPlayer: true, player: state.player, pos: { x: 0, z: 0 }, factionId: 'faction_free',
  }));
  state.playerId = player.id;
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed, arenaId: 'helios_core', startWave: 1 });
  bus.emit('run:loadoutReady', { source: 'crucible:launch', arenaId: 'helios_core' });
  for (let i = 0; i < 240 && state.run.phase !== 'active'; ++i) {
    if (state.run.phase === 'arena_intro') bus.emit('run:arenaIntroComplete', {});
    if (state.run.phase === 'wave_intro') bus.emit('run:waveIntroComplete', { wave: state.run.wave });
    sim.step();
  }
  assert.equal(state.run.phase, 'active');
  assert.equal(state.run.wave, 1);
  return { sim, state, bus, player };
}

test('round 1: killing the first Wasp leaves nine hostile, counted and the round open', (t) => {
  const { sim, state, bus, player } = startRoundOne();
  t.after(() => {
    sim.registry.get('autoTargetAssist').destroy();
    sim.registry.get('input').destroy();
    sim.dispose();
  });
  const wave = sim.registry.get('survivalWave');
  const wasps = () => [...state.entities.values()].filter((e) => e
    && e.alive !== false && e.type === 'ship' && e.id !== player.id
    && e.data && e.data.runCohort === 'survival');

  // Let the opening beat close so the gate's whole package of ten is in the room.
  noteSwarmPilotAction(state);
  for (let i = 0; i < 1200 && wasps().length < 10; i++) sim.step();
  assert.equal(wasps().length, 10, 'the round-1 gate fields all ten Wasps');
  assert.ok(wasps().every((e) => e.data.ai && e.data.ai.moraleImmune === true),
    'Swarm cohort hulls are stamped morale-immune');

  const cleared = [];
  let remaining = null;
  bus.on('run:waveCleared', (payload) => cleared.push(payload));
  bus.on('run:waveProgress', (payload) => {
    if (payload && payload.wave === 1 && payload.remaining != null) remaining = payload.remaining;
  });

  const victim = wasps().sort((a, b) => a.id - b.id)[0];
  sim.registry.get('combat').kill(victim, player.id);
  assert.equal(victim.alive, false, 'the first Wasp dies through the real combat kill');
  for (let i = 0; i < 8 * 60; i++) sim.step();

  const alive = wasps();
  assert.equal(alive.length, 9, 'nine Wasps are still flying eight seconds later');
  assert.ok(alive.every((e) => isHostileToPlayer(e, player.team, state)),
    'all nine survivors still read hostile');
  assert.equal(wave._actionableCohortCount(), 9, 'all nine are still counted as fightable');
  assert.equal(remaining, 9, 'the wave counter still reads nine remaining');
  assert.equal(cleared.length, 0, 'the round did not clear');
  assert.equal(state.run.phase, 'active', 'the run is still in its active round');
});
