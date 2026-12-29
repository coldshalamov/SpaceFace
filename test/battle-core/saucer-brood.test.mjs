// Exercise the arena's real wave adapter. Calling broodRows.disc directly misses dropped arguments.
import test from 'node:test';
import assert from 'node:assert/strict';
import { preloadBattleCore } from '../../src/core/battle/battleCore.js';
import * as L from '../../src/core/battle/battleLayout.js';
import { battle } from '../../src/systems/battle.js';
import { swarmArena } from '../../src/systems/swarmArena.js';

await preloadBattleCore();

function room(t) {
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
  const at = (x, z = 0, kind = mite) => table.spawn(kind, L.ENEMY, pilot.pos.x + x, pilot.pos.z + z);
  return { pilot, state, telemetry, rows: helpers.broodRows, table, at };
}

test('the saucer pulls distant Brood and the departure wall bursts only rows it has crossed', (t) => {
  const { state, telemetry, rows, table, at } = room(t);
  swarmArena._brood.prepareWave(state.run, 1);
  assert.ok(swarmArena._brood.spawnWave(state) > 0, 'accepted births count towards the next refill');
  rows.live = () => assert.fail('a saucer step must not build row snapshots just to count them');
  const near = at(15), far = at(100), lost = at(430);
  const step = () => { state.simTime += 1 / 60; swarmArena._brood.step(state); };
  step();
  assert.equal(table.world.mark.CLASS[lost], 0, 'the arena forwards the cull boundary');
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

test('the saucer counts pending births, culls stragglers once and ignores held and flight rows', (t) => {
  const { pilot, rows, table, at } = room(t);
  const { body, mark, call } = table.world;
  const stop = at(24), close = at(429), lost = at(430), held = at(500);
  const light = at(600, 0, battle.kinds().indexOf('wasp_swarmer', true));
  call.hold(held);
  const gen = mark.GEN[lost];
  rows.spawn('mite', pilot.pos.x + 120, pilot.pos.z);
  const count = rows.disc(pilot.pos.x, pilot.pos.z, 128, 0.55 / 60, 0, 430);
  assert.equal(count, 3, 'two surviving plus one queued');
  assert.equal(count, rows.live().length);
  assert.equal(body.VX[stop], 0);
  assert.equal(body.VX[close], Math.fround(-128 * (0.55 / 60)));
  assert.equal(body.FLUNG[close], Math.fround(0.1));
  assert.equal(table.claimed(close), false);
  assert.equal(mark.CLASS[lost], 0);
  assert.equal(mark.GEN[lost], gen + 1);
  assert.equal(mark.CLASS[held], L.HELD);
  assert.equal(mark.CLASS[light], L.ENEMY);
  assert.equal(body.VX[light], 0);
});

test('Rope swings bat and crush every crossed Brood row before the first grid, with the usual protections', (t) => {
  const { pilot, state, table, at } = room(t);
  const load = { id: 2, pos: { x: pilot.pos.x + 300, z: pilot.pos.z }, vel: { x: 0, z: 33 },
    data: { broodRemain: { whipMult: 1.9 } } };
  state.entities.set(load.id, load);
  state.player = { tether: { active: true, targetId: load.id } };
  const { body, mark, call } = table.world;
  const crossed = Array.from({ length: 500 }, (_, i) => at(300 * i / 499));
  const edge = body.RAD[crossed[0]] + 3.8;
  const inside = at(150, edge - 0.01), outside = at(150, edge + 0.01), past = at(300 + edge + 0.01);
  const held = at(30), shield = at(50), buried = at(70), ward = at(90);
  const ship = at(100, 0, battle.kinds().indexOf('wasp_swarmer', true));
  call.hold(held);
  mark.FLAGS[shield] |= L.FLAG_SHIELDED;
  mark.PHASE[buried] = L.BURIED;
  mark.WARD[ward] |= 1 << L.C_ROPE;
  battle._whip(table, state);
  assert.equal(body.VZ[crossed[0]], 0);
  load.vel.z = 34;
  battle._whip(table, state);
  for (const i of [...crossed, inside]) {
    assert.equal(body.VZ[i], Math.fround(34 * 0.55));
    assert.equal(table.claimed(i), true);
  }
  for (const i of [outside, past, held, ship]) assert.equal(body.VZ[i], 0);
  load.vel.z = 60;
  battle._whip(table, state);
  for (const i of [...crossed, inside]) {
    assert.equal(table.dead(i), true);
    assert.equal(mark.CAUSE[i], L.C_ROPE);
  }
  for (const i of [outside, past, held, ship, shield, buried, ward]) assert.equal(table.dead(i), false);
});
