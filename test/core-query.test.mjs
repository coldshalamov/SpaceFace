import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { core } from '../src/core/coreSystem.js';
import { syncStepSpatialQuery } from '../src/core/spatialQuery.js';
import { queryEntities, queryRadiusIds, rowDistance, CORE_FLAGS } from '../src/core/coreQuery.js';
import { primeCoreRows } from './helpers/primeCoreRows.js';
import { createSimulation } from '../src/core/sim.js';
import { packCombatTable } from '../src/core/combatTable.js';
import { buildStepSpatialQuery } from '../src/core/spatialQuery.js';
import { shieldPylons } from '../src/systems/shieldPylons.js';
import { PYLON_MODULE_ID } from '../src/data/shieldPylons.js';
import { combat } from '../src/systems/combat.js';

test('core queries resolve live spawned entities in ascending id order and filter lanes', () => {
  const state = createGameState(12), helpers = {};
  state.mode = 'flight';
  core.init({ state, helpers, bus: createBus(), registry: { get() { return null; } } });
  const ship = helpers.spawnEntity({ type: 'ship', pos: { x: 10, z: 0 }, radius: 2, data: {} });
  const projectile = helpers.spawnEntity({ type: 'projectile', pos: { x: 5, z: 0 }, radius: 1, data: {} });
  const wreck = helpers.spawnEntity({ type: 'wreck', pos: { x: 8, z: 0 }, radius: 2, data: {} });
  helpers.spawnEntity({ type: 'pickup', pos: { x: 2, z: 0 }, radius: 1, data: {} });
  state.playerId = ship.id;
  primeCoreRows(state);
  assert.deepEqual(queryRadiusIds(state, 0, 0, 20), [ship.id, projectile.id, wreck.id].sort((a,b) => a-b));
  assert.deepEqual(queryEntities(state, 0, 0, 20, [], CORE_FLAGS.PLAYER), [ship]);
  assert.deepEqual(queryEntities(state, 0, 0, 20, [], CORE_FLAGS.PROJECTILE | CORE_FLAGS.WRECK), [projectile, wreck].sort((a,b) => a.id-b.id));
  ship.pos.x = 200;
  syncStepSpatialQuery(state);
  assert.deepEqual(queryEntities(state, 0, 0, 20, [], CORE_FLAGS.SHIP), []);
  assert.equal(rowDistance(state, ship.id, 0, 0), 200);
});

test('a mid-tick spawned shooter damages a deployed shield pylon with a beam', () => {
  const sim = createSimulation({ seed: 6060, bus: createBus(), systems: [shieldPylons, combat] });
  try {
    const { state } = sim;
    state.mode = 'flight';
    state.player.credits = 5000;
    const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 12,
      hull: 200, hullMax: 200, flags: {}, data: { fittings: [PYLON_MODULE_ID] } });
    state.playerId = player.id;
    state.input.actions = { deployShieldPylon: true };
    state.input.aimWorld = { x: 100, z: 0 };
    sim.step();
    const endpoint = [...state.entities.values()].find(e => e.data?.shieldPylonEndpoint);
    assert.ok(endpoint, 'the real deployment created an endpoint');
    packCombatTable(state);
    buildStepSpatialQuery(state);
    const shooter = sim.spawn({ type: 'ship', team: 1, pos: { x: 200, z: 0 }, radius: 6,
      hull: 100, hullMax: 100, flags: {}, data: {} });
    const beam = { from: { x: 190, z: 0 }, to: { x: 50, z: 0 },
      ownerId: shooter.id, dpsThisTick: 10, dmgType: 'kinetic' };
    state.combat.beams = [beam];
    const hull = endpoint.hull;
    sim.registry.get('combat')._applyBeamDamage(state);
    assert.ok(endpoint.hull < hull, 'the real damage authority damages the pylon');
    assert.ok(beam.to.x > endpoint.pos.x, 'the beam stops at the endpoint');
  } finally { sim.dispose(); }
});
