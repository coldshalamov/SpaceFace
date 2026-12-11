import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { core } from '../src/core/coreSystem.js';
import { syncStepSpatialQuery } from '../src/core/spatialQuery.js';
import { queryEntities, queryRadiusIds, rowDistance, CORE_FLAGS } from '../src/core/coreQuery.js';
import { primeCoreRows } from './helpers/primeCoreRows.js';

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
