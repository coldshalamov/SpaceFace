// Exercise the arena's real wave adapter. Calling broodRows.disc directly misses dropped arguments.
import test from 'node:test';
import assert from 'node:assert/strict';
import { preloadBattleCore } from '../../src/core/battle/battleCore.js';
import * as L from '../../src/core/battle/battleLayout.js';
import { battle } from '../../src/systems/battle.js';
import { swarmArena } from '../../src/systems/swarmArena.js';

await preloadBattleCore();

test('the saucer pulls distant Brood and the departure wall bursts only rows it has crossed', (t) => {
  const pilot = { id: 1, pos: { x: 1e6, z: -1e6 } };
  const telemetry = { saucerFlight: true, discharge: false };
  const state = { playerId: pilot.id, entities: new Map([[pilot.id, pilot]]), simTime: 0,
    run: { kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 1, telemetry } };
  const helpers = {};
  battle.init({ state, helpers });
  swarmArena.init({ state, helpers });
  t.after(() => { swarmArena.destroy(); battle.destroy(); });
  const table = battle._ensureTable();
  table.follow(pilot.pos.x, pilot.pos.z);
  const mite = battle.kinds().broodIndexOf('mite');
  const at = x => table.spawn(mite, L.ENEMY, pilot.pos.x + x, pilot.pos.z);
  const near = at(15), far = at(100);
  const step = () => { state.simTime += 1 / 60; swarmArena._brood.step(state); };
  step();
  assert.equal(table.world.body.VX[near], 0);
  assert.ok(table.world.body.VX[far] < 0, 'the dive reaches past the wall');
  telemetry.discharge = true;
  step();
  assert.equal(table.dead(near), false, 'at the leading edge, 15 units out');
  step();
  assert.equal(table.dead(near), true, 'inside the expanding wall');
  assert.equal(table.world.mark.CAUSE[near], L.C_BLAST);
  assert.equal(table.claimed(near), true);
  assert.equal(table.dead(far), false);
});
