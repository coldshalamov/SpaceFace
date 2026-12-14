import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createSimulation } from '../src/core/sim.js';
import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';
import { combat } from '../src/systems/combat.js';
import { runSession } from '../src/systems/runSession.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { CIRCUIT_COMMANDER_NAME, circuitRoundFor } from '../src/systems/survivalCircuit.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { swarmJuice } from '../src/systems/swarmJuice.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { swarmJuiceHud } from '../src/ui/swarmJuiceHud.js';
import { installDom } from './helpers/hud-fake-dom.mjs';

test('the Circuit commander falls by name in the Swarm call line before the round tally', (t) => {
  const seed = 4242;
  const arenaId = 'helios_core';
  const wave = 11;
  const sim = createSimulation({ seed, systems: [combat, spawnBudget, runSession, survivalWave, swarmJuice] });
  t.after(() => sim.dispose());
  const { state, bus } = sim;
  state.mode = 'flight';
  const pilot = sim.spawn({ type: 'ship', team: 0, isPlayer: true, hull: 200, hullMax: 200,
    radius: 14, pos: { x: 825, z: -350 }, vel: { x: 0, z: 0 } });
  state.playerId = pilot.id;
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', arenaId, seed });

  // Start at stage three, then let the planner and wave system choose and mark the commander.
  state.run.wave = wave;
  state.run.phase = 'active';
  state.run.telemetry.circuit = {
    version: 1, startArenaId: arenaId, clearedStages: 2, revision: 2, status: 'running', wonAtWave: null,
    route: [arenaId, 'lagrange_crucible', 'cryo_drift'].map((id, i) => ({
      stage: i + 1, arenaId: id, nodeId: id,
    })),
  };
  const circuitRound = circuitRoundFor(state.run, wave);
  const plan = planWave({ seed, arenaId, wave, mode: 'swarm', circuitRound });
  bus.emit('run:wavePlanned', { wave, plan, tick: 0 });
  bus.emit('run:waveStarted', { wave, tick: 0 });
  let commander;
  for (let i = 0; i < 600 && !commander; i++) {
    sim.step();
    commander = [...state.entities.values()].find((e) => e.alive && e.data?.boss?.kind === 'commander');
  }
  assert.ok(commander, 'the wave marked a live commander');

  const dom = installDom();
  const hudBus = createBus();
  swarmJuiceHud.init({ state, bus: hudBus, helpers: {} });
  t.after(() => { swarmJuiceHud.destroy(); dom.restore(); });
  swarmJuiceHud.update(0, state);
  for (const type of ['run:objectiveKill', 'swarm:roundClear']) {
    bus.on(type, (payload) => hudBus.emit(type, projectBridgeEvent(type, payload).flat));
  }
  noteSwarmPilotAction(state);
  bus.emit('projectile:hit', {
    targetId: commander.id, ownerId: pilot.id, pos: commander.pos, weaponId: 'wpn_pulse_laser_s',
    damagePacket: { channels: { kinetic: 1e6 }, subsystemShare: 0, flags: {} },
  });
  sim.step();
  swarmJuiceHud.update(1 / 60, state);
  const { calls, tally } = swarmJuiceHud._dom;
  assert.equal(calls.textContent, `${CIRCUIT_COMMANDER_NAME.toUpperCase()} DOWN`);
  assert.equal(calls.hidden, false, 'the simultaneous clear does not cover the name');
  assert.equal(tally.hidden, true);
  state.simTime += 1.5;
  swarmJuiceHud.update(1.5, state);
  assert.equal(calls.hidden, true);
  assert.equal(tally.hidden, false, 'the tally still appears after the name');
});
