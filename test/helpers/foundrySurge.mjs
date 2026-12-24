import assert from 'node:assert/strict';
import { createBus } from '../../src/core/eventBus.js';
import { createGameState } from '../../src/core/gameState.js';
import { createRunState } from '../../src/core/runState.js';
import { getCombatKernel } from '../../src/combat/kernel.js';
import { planFoundryHall } from '../../src/data/foundryHall.js';
import { planFoundryToys } from '../../src/data/foundryArenaPlan.js';
import { buildKillPresentationReceipt } from '../../src/systems/combat.js';
import { makeEnemySpawnSpec } from '../../src/systems/enemySpawnSpec.js';
import { noteSwarmPilotAction } from '../../src/systems/swarmSafety.js';
import { makeShipEntitySpec } from '../../src/systems/ships.js';
import { survivalArena } from '../../src/systems/survivalArena.js';
import { survivalRewards } from '../../src/systems/survivalRewards.js';

export const DT = 1 / 60;

export function boot() {
  const hall = planFoundryHall({ at: { x: 700, z: -650 } });
  const state = createGameState(4);
  state.mode = 'flight';
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4 });
  Object.assign(state.run, { arenaId: 'helios_core', wave: 1, phase: 'active' });
  const bus = createBus();
  const ctx = { state, bus, helpers: {} };
  const pilot = { ...makeShipEntitySpec('ship_kestrel', { team: 0, pos: hall.start }), id: 1, alive: true };
  state.entities.set(pilot.id, pilot);
  state.playerId = pilot.id;
  const awards = [];
  const chips = [];
  const kills = [];
  const rewards = Object.create(survivalRewards);
  rewards.init(ctx);
  bus.on('run:awardRequested', payload => { if (payload.reason === 'kill') awards.push(payload); });
  bus.on('loot:drop', payload => { if (payload.source === 'kill_burst') chips.push(...payload.items); });
  getCombatKernel(ctx).setKillHandler((victim, killerId, lethal) => {
    victim.alive = false;
    const receipt = { id: victim.id, killerId, presentation: buildKillPresentationReceipt(state, victim, killerId, lethal) };
    kills.push(receipt);
    bus.emit('entity:killed', receipt);
  });
  const toys = planFoundryToys({ phase: 'idle', at: hall.at,
    lane: { x: 1, z: 0 }, across: { x: 0, z: 1 }, spin: 0, wave: 1, seed: 4, hall });
  const room = Object.assign(Object.create(survivalArena), {
    ctx, bus, _hall: { hall, machineStartedAt: 0 }, _toys: toys, _installedAt: 0,
    // The opening lesson's room still is irrelevant here: the ram is a machine, so it runs.
    _deferredFields: [],
  });
  const ram = toys.find(toy => toy.ram === true);
  assert.ok(ram, 'the start press installs its ram');
  return { hall, state, bus, pilot, room, ram, awards, chips, kills, rewards };
}

export function wasp(state, id, pos) {
  const enemy = { ...makeEnemySpawnSpec('wasp_swarmer', 1, pos), id, alive: true };
  Object.assign(enemy.data, { runCohort: 'survival', runWave: 1 });
  state.entities.set(id, enemy);
  return enemy;
}

export function enterSurge(state, ram, seconds = 0.2) {
  state.simTime = ram.firstWarningDelayS + ram.cycle.warningS + seconds;
  state.tick = Math.round(state.simTime * 60);
  // The pilot has taken the controls (the throw): the opening cohort's input hold is spent.
  noteSwarmPilotAction(state);
}

export function stepIntoSurge({ state, room, ram, seconds = 0.2 }) {
  enterSurge(state, ram, seconds);
  room._tickToys(DT, state);
}
