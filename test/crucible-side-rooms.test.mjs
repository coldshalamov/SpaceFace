// The two cut side rooms (Ceres Belt, Tethys Exchange) leave the Swarm route:
// no catalog row, no wave recipes, no debris layout, and a stale run naming one
// plans nothing and installs no side-room furniture. Adventure keeps its
// sector_ceres_belt places; only the Swarm wiring is gone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { COMBAT_LAB_ARENAS } from '../src/data/combatLabSetups.js';
import { SURVIVAL_WAVES } from '../src/data/survivalWaves.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { debrisLayoutForArena } from '../src/systems/swarmArena.js';

const CUT = ['ceres_belt', 'tethys_hub'];

test('the cut side rooms are out of the Swarm catalog, waves and debris layouts', () => {
  const catalog = COMBAT_LAB_ARENAS.map((arena) => arena.id);
  for (const arenaId of CUT) {
    assert.ok(!catalog.includes(arenaId), `${arenaId} has no combat-lab setup`);
    assert.equal(SURVIVAL_WAVES.filter((row) => row.arenaId === arenaId).length, 0,
      `${arenaId} has no authored wave recipes`);
    assert.equal(planWave({ seed: 7, arenaId, wave: 1 }).ok, false,
      `${arenaId} no longer plans a wave`);
    assert.equal(debrisLayoutForArena(arenaId).id, 'banks',
      `${arenaId} keeps no debris layout of its own`);
  }
  assert.notEqual(planWave({ seed: 7, arenaId: 'helios_core', wave: 1 }).ok, false,
    'a remaining room still plans its waves');
});

test('a stale run naming a cut room installs no side-room furniture', t => {
  for (const arenaId of CUT) {
    const state = createGameState(7), bus = createBus();
    const player = { id: 1, type: 'ship', team: 0, alive: true, radius: 8, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: {} };
    state.playerId = 1; state.entities.set(1, player); state.entityList.push(player);
    let id = 10;
    const helpers = { spawnEntity(spec) { const e = { ...spec, id: id++, alive: true }; state.entities.set(e.id, e); state.entityList.push(e); return e; } };
    const owner = Object.create(survivalArena);
    owner.init({ state, bus, helpers, registry: { get: () => null } });
    t.after(() => owner.destroy());
    state.run = createRunState({ kind: 'survival', ruleset: 'scored', seed: 7 });
    Object.assign(state.run, { arenaId, wave: 1, phase: 'active' });
    bus.emit('run:wavePlanned', { wave: 1, plan: planWave({ seed: 7, arenaId, wave: 1 }) });
    const furniture = state.entityList.filter(e => e.alive && e.data?.roomOwner === 'survival-arena');
    assert.deepEqual(furniture, [], `${arenaId} installs no claim rocks, stacks or toll gates`);
  }
});
