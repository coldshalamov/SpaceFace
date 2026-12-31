import assert from 'node:assert/strict';
import test from 'node:test';
import { combatantRuntimeForEntity } from '../src/combat/runtime.js';
import { SWARM_RANK_LONG_REEL_ID as REEL } from '../src/data/swarmRanks.js';
import * as L from '../src/core/battle/battleLayout.js';
import { lineFight } from './helpers/swarmLineFight.mjs';

const FLAME = 'gunner_flame', LASSO = 'rigger_lasso', WIRE = 'rigger_cheese_wire';
const orbit = [REEL, REEL, REEL, 'rigger_quick_latch', 'rigger_hummingbird', LASSO];

async function rope(t, seed, cards, packed) {
  const h = await lineFight(t, seed, cards);
  h.spawn(150, 0);
  if (packed === 'row') h.spawn(70, 0);
  else if (packed === 'full') h.cross = h.fullWasp(70, 0);
  if (packed) h.spawn(70, 45);
  const load = h.catchAt(150, 0);
  assert.equal(load?.data?.lightRow?.slot, 0);
  return Object.assign(h, { load, table: h.sim.helpers.lightTable() });
}

for (const ranked of [false, true]) {
  test(`F then a full W+D circle ${ranked ? 'slings an inside Wasp into the load' : 'without Lasso leaves the pack alone'}`, async t => {
    const h = await rope(t, 29, ranked ? orbit : orbit.slice(0, -1));
    const { player, load, table, sim, state } = h;
    const { body, mark } = table.world;
    sim.runTicks(50);
    h.down('KeyW'); h.down('KeyD');
    const angle = () => Math.atan2(load.pos.z - player.pos.z, load.pos.x - player.pos.x);
    function circle(offsets) {
      const before = h.seen.length;
      // The first wind-up can go slack. Only count uninterrupted turns under load.
      let previous = null, turn = 0, spawned = false;
      for (let i = 0; i < 360; i++) {
        const phase = state.player.tether.phase, now = angle();
        if (phase !== 'loaded' && phase !== 'overload') {
          turn = 0;
          previous = null;
        } else {
          const delta = previous == null ? 0 : now - previous;
          turn += Math.atan2(Math.sin(delta), Math.cos(delta));
          previous = now;
        }
        if (!spawned && turn > 5.87) {
          // Incoming ships cross the line's path just before one complete turn.
          const bearing = now + Math.PI / 2;
          for (const d of offsets) h.spawn(player.pos.x + d * Math.cos(bearing), player.pos.z + d * Math.sin(bearing));
          spawned = true;
        }
        sim.step();
        if (turn >= 2 * Math.PI) return;
        assert.equal(h.seen.length, before, 'no partial swing activates Lasso');
      }
      assert.fail('the held turn did not complete a circle');
    }
    circle([52, 146]);
    const distance = i => Math.hypot(table.x(i) - player.pos.x, table.z(i) - player.pos.z);
    assert.ok(distance(1) < state.player.tether.restLength);
    assert.ok(distance(2) > state.player.tether.restLength);
    assert.ok(!body.TUMBLE[2] && !table.claimed(2));
    assert.equal(mark.CLASS[1], L.ENEMY, 'the thrown ship stays in the pack solver');
    if (!ranked) {
      assert.ok(!body.TUMBLE[1] && !table.claimed(1));
      assert.equal(h.seen.length, 0);
      return;
    }
    assert.deepEqual(h.seen, [LASSO]);
    const dx = load.pos.x - table.x(1), dz = load.pos.z - table.z(1);
    const forward = (body.VX[1] * dx + body.VZ[1] * dz) / Math.hypot(dx, dz);
    assert.ok(forward > 230 && body.TUMBLE[1] > 0 && table.claimed(1));
    const victim = `light:1:${mark.GEN[1]}`, shield = player.shield;
    let closest = Infinity;
    for (let i = 0; i < 14 && mark.CLASS[1] === L.ENEMY; i++) {
      closest = Math.min(closest, Math.hypot(table.x(1) - load.pos.x, table.z(1) - load.pos.z));
      sim.step();
    }
    assert.ok(closest < 26);
    assert.deepEqual(h.deaths.map(d => [d.key, d.credited, d.how]), [[victim, true, 'thrown']]);
    assert.equal(h.awards.length, 1);
    assert.equal(player.shield, shield);
    const start = state.tick;
    circle([52]);
    assert.ok(state.tick - start < 200, 'another loaded orbit fits within the four second cooldown');
    assert.deepEqual(h.seen, [LASSO]);
  });
}

for (const role of ['row', 'full', 'plain']) {
  test(`FUSE on the Rope: ${role} crossing`, async t => {
    const ranked = role !== 'plain';
    const h = await rope(t, 4, ranked ? [REEL, FLAME] : [REEL], role === 'full' ? 'full' : 'row');
    const { body } = h.table.world;
    const missed = h.cross ? 1 : 2;
    const hull = () => h.cross ? h.cross.hull : body.HULL[1];
    const burning = () => h.cross ? !!combatantRuntimeForEntity(h.state, h.cross)?.statuses?.status_burning : body.BURN[1] > 0;
    const touches = [];
    h.sim.bus.on('swarm:pair', e => { if (e.id === 'fuse') touches.push(h.state.tick); });
    h.sim.runTicks(25);
    assert.equal(burning(), ranked);
    assert.equal(hull(), 16, 'no repeated chip damage before the first fire beat');
    assert.equal(touches.length, ranked ? 1 : 0);
    if (!h.cross) assert.equal(h.table.claimed(1), ranked);
    h.sim.runTicks(12);
    assert.equal(hull(), ranked ? 12 : 16);
    assert.equal(body.HULL[missed], 16);
    assert.equal(body.BURN[missed], 0);
    if (h.cross) assert.deepEqual(touches.map(tick => tick - touches[0]), [0, 30]);
    else assert.equal(touches.length, ranked ? 1 : 0);
  });
}

test('a fire ward stops ignition, credit and the FUSE announcement', async t => {
  const h = await rope(t, 4, [REEL, FLAME], 'row');
  const { mark, body } = h.table.world;
  mark.WARD[1] |= 1 << L.C_FIRE;
  h.sim.runTicks(20);
  assert.equal(body.BURN[1], 0);
  assert.equal(body.HULL[1], 16);
  assert.equal(h.table.claimed(1), false);
  assert.equal(h.pairs.length, 0);
});

test('Cheese Wire spares a stationary crossing', async t => {
  const h = await rope(t, 14, [REEL, REEL, REEL, WIRE], 'row');
  h.sim.runTicks(12);
  assert.equal(h.table.world.body.HULL[1], 16);
  assert.equal(h.table.claimed(1), false);
});

test('Cheese Wire cuts through two ships in a fast turn and credits the Rope', async t => {
  const h = await rope(t, 14, [REEL, REEL, REEL, WIRE]);
  const { player, load, sim } = h;
  sim.runTicks(50);
  h.down('KeyW'); h.down('KeyD');
  sim.runTicks(145);
  for (const fraction of [0.68, 0.45]) {
    h.spawn(player.pos.x + (load.pos.x - player.pos.x) * fraction, player.pos.z + (load.pos.z - player.pos.z) * fraction);
  }
  sim.runTicks(10);
  assert.deepEqual(h.deaths.map(d => [d.cause, d.credited]), [['tether', true], ['tether', true]]);
  assert.equal(h.pairs.length, 0);
});
