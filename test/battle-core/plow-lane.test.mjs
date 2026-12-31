// The Plow's actual launch record meets the native light table. The full-size
// contact path has a separate reader in collisionConsequences.
import test from 'node:test';
import assert from 'node:assert/strict';
import { preloadBattleCore } from '../../src/core/battle/battleCore.js';
import { ENEMY } from '../../src/core/battle/battleLayout.js';
import { battle } from '../../src/systems/battle.js';
import { tickPlow, launchPlow } from '../../src/systems/plow.js';
import { createSg02DynamicBodyOwner } from '../../src/core/sg02DynamicBodyOwner.js';

await preloadBattleCore();

async function lane(t, nodes) {
  const pilot = { id: 1, type: 'ship', team: 0, alive: true, pos: { x: 0, z: 0 }, mass: 35, radius: 10, vel: { x: 0, z: 0 }, rot: 0, data: {} };
  const stone = { id: 2, type: 'asteroid', alive: true, collides: true, radius: 6, mass: 30,
    pos: { x: 70, z: 0 }, rot: 0, vel: { x: 0, z: 0 }, data: {},
    physicsBody: { radius: 6, dynamic: true, mass: 30, revision: 1 } };
  const state = { mode: 'flight', tick: 30, simTime: 0.5, run: { kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 1, pilot: { nodes } },
    playerId: 1, player: {}, entityList: [pilot, stone], entities: new Map([[1, pilot], [2, stone]]) };
  const paid = [];
  const bus = { emit(name, e) { if (name === 'light:killed') paid.push(...e.rows); } };
  battle.init({ state, bus, helpers: { routeCombatDamage() {} } });
  t.after(() => battle.destroy());
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  t.after(() => owner.dispose());
  owner.syncFromEntities(state.entityList);
  const table = battle._ensureTable();
  table.follow(0, 0);
  const kind = battle.kinds().indexOf('reaver_pirate', true);
  const slots = [125, 195].map(x => table.spawn(kind, ENEMY, x, 0, 0, 0, -1, 0));
  const flank = table.spawn(kind, ENEMY, 125, 60, 0, 0, -1, 0);
  const keys = slots.map(s => `light:${s}:${table.world.mark.GEN[s]}`);
  const cast = { state, rt: {}, player: pilot, bus, dt: 1 / 60 };
  assert.equal(tickPlow(cast), 1);
  assert.equal(launchPlow(cast), 1);
  for (let i = 0; i < 30; ++i) {
    state.simTime = ++state.tick / 60;
    owner.step(1 / 60, state.tick);
    table.begin();
    battle._writeSettings(table, 1 / 60, state, pilot, pilot);
    battle._writeOutside(table, state, pilot, pilot);
    // Stationary patrol to compare exactly the same two contacts either
    // way. The collision, survival, reward and outside recoil paths run.
    table.world.call.grid();
    table.world.call.collide();
    table.world.call.move();
    table.world.call.reap();
    battle._drain(table);
  }
  // Reap recycles the first slot as debris before the second impact.
  return { paid, keys, flank: table.dead(flank) };
}

test('Meteor Shower punches through two light-table Reavers on the launch line and spares the flank', async t => {
  const result = await lane(t, ['evolution_meteor_shower']);
  assert.deepEqual(result.paid.map(r => r.key), result.keys);
  assert.equal(result.flank, false);
  assert.deepEqual(result.paid.map(r => [r.kind, r.credited, r.how]), Array(2).fill(['reaver_pirate', true, 'thrown']));
});

test('the same stones without Meteor Shower cannot plough through large hulls', async t => {
  const result = await lane(t, []);
  assert.equal(result.flank, false);
  assert.equal(result.paid.length, 0);
});
