import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { core } from '../src/core/coreSystem.js';
import { actions } from '../src/systems/actions.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { liveShips, taggedSet, activeCombatants } from '../src/core/entityQuery.js';

function boot() {
  const state = createGameState(2929);
  state.mode = 'flight';
  state.runtime = { profileId: 'production' };
  state.meta = { seed: 2929 };
  const bus = createBus();
  const helpers = {};
  core.init({ state, bus, helpers, registry: null });
  const player = helpers.spawnEntity({ type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    radius: 8, mass: 12, hull: 100, hullMax: 100, collides: true, team: 0, data: {} });
  state.playerId = player.id;
  const walls = [];
  for (let i = 0; i < 40; i++) {
    walls.push(helpers.spawnEntity({ type: 'station', pos: { x: 500 + i * 30, z: 200 }, vel: { x: 0, z: 0 },
      radius: 14, mass: 1e6, hull: 500, hullMax: 500, collides: true, team: 0, data: { roomOwner: 'test' } }));
  }
  const ships = [];
  for (let i = 0; i < 4; i++) {
    ships.push(helpers.spawnEntity({ type: 'ship', pos: { x: 100 + i * 20, z: 0 }, vel: { x: 0, z: 0 },
      radius: 8, mass: 10, hull: 80, hullMax: 80, collides: true, team: 1, data: {} }));
  }
  const ctx = { state, bus, helpers, registry: null };
  const act = Object.assign({}, actions);
  act.init(ctx);
  const kernel = getCombatKernel(ctx);
  return { state, helpers, act, kernel, walls, ships, player };
}

function step(act, state, helpers, churn) {
  state.tick++;
  state.simTime += 1 / 60;
  if (churn) { const e = helpers.spawnEntity({ type: 'ship', pos: { x: 900, z: 900 }, vel: { x: 0, z: 0 },
    radius: 8, mass: 10, hull: 10, hullMax: 10, collides: true, team: 1, data: {} }); e.alive = false; }
  act.update(1 / 60, state);
}

test('census accessors answer from the index', () => {
  const { state, ships } = boot();
  state.entityIndex.ready = true;
  assert.ok(Array.isArray(liveShips(state)));
  assert.ok(liveShips(state).length >= ships.length);
  assert.deepEqual(activeCombatants(state), []);
  assert.throws(() => taggedSet(state, '__nope__'));
});

test('idle walls are skipped while ships churn; a wake or the rescan brings them back', () => {
  const { state, helpers, act, walls } = boot();
  const table = state.combat.entities;
  const wall = walls[0];
  // Settle: a full scan finds every wall idle and arms the skip.
  for (let i = 0; i < 4; i++) step(act, state, helpers, true);
  const book = table[String(wall.id)];
  assert.ok(book, 'the wall has its combat book');
  // A silent heat write (no wake) is invisible to a skipped wall: the cooling pass never visits it.
  book.heat = 9;
  for (let i = 0; i < 10; i++) step(act, state, helpers, true);
  assert.equal(book.heat, 9, 'a skipped wall is not cooled');
  // Any combat wake rescans everyone: the wall cools again.
  helpers.requestCombatAction({ actorId: state.playerId, actionId: '__missing_action_for_wake__' });
  step(act, state, helpers, true);
  assert.ok(book.heat < 9, 'the wake brought the wall back into the pass');
  // The 0.5 s rescan also returns: re-silence, wait it out with churn only.
  for (let i = 0; i < 4; i++) step(act, state, helpers, true);
  book.heat = 9;
  for (let i = 0; i < 40; i++) step(act, state, helpers, true);
  assert.ok(book.heat < 9, 'the rescan brought the wall back into the pass');
});
