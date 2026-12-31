import assert from 'node:assert/strict';
import test from 'node:test';
import { withBankStone } from '../src/core/surfaceContact.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { applySwarmFeelSpec } from '../src/systems/waveMaterialization.js';
import { swarmFeel } from '../src/data/swarmFeelProfile.js';
import { ownedSwarmLegendaryIds } from '../src/data/swarmDraft.js';
import * as L from '../src/core/battle/battleLayout.js';
import { fight } from './helpers/swarmGunFight.mjs';

function row(sim, full, count = 11, bank = false) {
  const { state, registry } = sim;
  const host = registry.get('battle');
  const table = host._ensureTable();
  table.follow(0, 0);
  const targets = [];
  for (let n = 0; n <= count; n++) {
    const x = 80 + 34 * n + (n === count ? 70 : 0);
    const kind = 'wasp_swarmer';
    if (full) {
      const spec = makeEnemySpawnSpec(kind, 1, { x, z: 0 });
      spec.data.ai.huntPlayer = true;
      spec.rot = 0;
      const enemy = sim.spawn(applySwarmFeelSpec(spec, kind, swarmFeel(state)));
      targets.push({ id: enemy.id, hp: () => enemy.hull });
    } else {
      const i = table.spawn(host.kinds().indexOf(kind, true), L.ENEMY, x, 0, 0, 0, -1, 0);
      table.tumble(i, 5, 0);
      targets.push({ id: 'light:' + i + ':' + table.world.mark.GEN[i], hp: () => table.world.body.HULL[i] });
    }
  }
  const cover = sim.spawn({ type: 'asteroid', collides: true, radius: 16, mass: 110,
    pos: { x: 80 + 34 * count + 10, z: 0 }, hull: 220, data: bank ? withBankStone({}) : { material: 'rock' } });
  return { targets, cover };
}

function checkRing(shot, aimed) {
  const { origin, dir, shots } = shot;
  assert.equal(shots.length, aimed + 12);
  assert.ok(shots.slice(0, aimed).every(b => b.dir === dir), 'all parallel roots keep the shot bearing');
  for (const [i, bolt] of shots.slice(aimed).entries()) {
    assert.equal(bolt.gun, 'wpn_pulse_laser_s');
    assert.equal(bolt.damage, 14);
    assert.deepEqual(bolt.pos, origin);
    assert.ok(Math.abs(bolt.dir - dir - i * Math.PI / 6) < 1e-10);
  }
}

test('round-five Drumfire works on the bare starter gun with off-axis pointer aim', async t => {
  const { fire, sim } = await fight(t);
  assert.deepEqual(ownedSwarmLegendaryIds(sim.state.run), ['echo']);
  const burst = fire(10, 350, 160);
  assert.deepEqual(burst.map(v => v.shots.length), [1, 1, 1, 1, 13, 1, 1, 1, 1, 13]);
  assert.deepEqual(burst.map(v => v.tick), [1, 9, 17, 25, 33, 41, 49, 57, 65, 73]);
  assert.ok(burst[4].dir > 0.4 && burst[4].dir < 0.5);
  checkRing(burst[4], 1);
  checkRing(burst[9], 1);
  assert.ok(burst.every(v => v.shots.every(b => !b.hot)));
});

test('earn both at rounds five and six, hold Shot III at triple speed and strike the flanks', async t => {
  const { sim, kill, fire, hits } = await fight(t, { seed: 39, cards: 2, nodes: Array(3).fill('gunner_plus_shot') });
  assert.deepEqual(ownedSwarmLegendaryIds(sim.state.run), ['chain_feeder', 'echo']);
  kill(60);
  const host = sim.registry.get('battle'), table = host._ensureTable();
  table.follow(0, 0);
  const slots = [-130, 130].map(z => table.spawn(host.kinds().indexOf('wasp_swarmer', true), L.ENEMY, 12, z, 0, 0, -1, 0));
  for (const i of slots) table.tumble(i, 5, 0);
  const cover = sim.spawn({ type: 'asteroid', collides: true, radius: 16, mass: 100,
    pos: { x: 12, z: 70 }, hull: 220, data: { material: 'rock' } });
  const burst = fire(5);
  assert.deepEqual(burst.map(v => v.shots.length), [4, 4, 4, 4, 16]);
  assert.deepEqual(burst.map(v => v.tick), [1, 4, 7, 9, 12]);
  assert.ok(burst.every(v => v.shots.every(b => b.hot)));
  checkRing(burst[4], 4);
  sim.runTicks(27);
  assert.equal(hits.length, 2);
  assert.equal(hits[0].id, cover.id);
  assert.deepEqual(slots.map(i => table.world.body.HULL[i]), [2, 16]);
});

for (const full of [false, true]) {
  test(`Hot Streak passes eleven ${full ? 'full' : 'Blood'} Wasps once each and stops at cover through chain loss`, async t => {
    const { sim, kill, fire, hits, meter } = await fight(t, { seed: 5 });
    assert.deepEqual(ownedSwarmLegendaryIds(sim.state.run), ['chain_feeder']);
    kill(10);
    sim.runTicks(222); // The chain will lapse between the third and fourth impacts.
    const { targets, cover } = row(sim, full);
    const [first] = fire(1);
    assert.ok(first.shots[0].hot);
    sim.runTicks(16);
    assert.equal(meter.chainState().chain, 10);
    assert.equal(hits.length, 3);
    sim.runTicks(4);
    assert.equal(meter.chainState().chain, 0);
    assert.ok(sim.state.entities.get(first.shots[0].id).data.hotStreak);
    const [next] = fire(1, 0, 550);
    assert.equal(next.shots[0].hot, false);
    sim.runTicks(55);
    assert.deepEqual(hits.map(h => h.id), [...targets.slice(0, -1).map(r => r.id), cover.id]);
    assert.ok(hits.slice(0, -1).every(h => h.through && h.damage === 14));
    assert.ok(targets.slice(0, -1).every(r => r.hp() < 16));
    assert.equal(targets.at(-1).hp(), 16);
  });
}

test('a lethal second hit earns ten, and the next occupant of the same slot fires hot', async t => {
  const { sim, kill, fire, hits, meter } = await fight(t, { seed: 5 });
  kill(9);
  const passed = [];
  sim.bus.on('projectile:pierced', p => passed.push([p.projectileId, p.projectileGeneration]));
  const { targets, cover } = row(sim, false, 3);
  const burst = fire(3).map(v => v.shots[0]);
  assert.equal(meter.chainState().chain, 10);
  assert.deepEqual(burst.map(b => b.hot), [false, false, true]);
  assert.equal(burst[1].id, burst[2].id);
  assert.notEqual(burst[1].life, burst[2].life);
  sim.runTicks(38);
  assert.deepEqual(hits.map(h => h.id), [targets[0].id, targets[0].id, targets[1].id, targets[2].id, cover.id]);
  assert.deepEqual(targets.map(r => r.hp()), [0, 2, 2, 16]);
  assert.deepEqual(passed, Array(2).fill([burst[2].id, burst[2].life]));
});

test('ordinary rock stops a Hot Streak bolt even with Pinball available', async t => {
  const { sim, kill, fire, hits } = await fight(t, { seed: 5,
    nodes: ['gunner_bounce', ...Array(3).fill('gunner_pierce')] });
  kill(10);
  const { targets, cover } = row(sim, true, 1);
  const [shot] = fire(1);
  sim.runTicks(38);
  assert.deepEqual(hits.map(hit => hit.id), [targets[0].id, cover.id]);
  assert.ok(!sim.state.entities.get(shot.shots[0].id)?.alive);
});

for (const hot of [false, true]) {
  test(`a reflected round ${hot ? 'remembers a Hot Streak crossing' : 'keeps ordinary Pierce re-entry'}`, async t => {
    const { sim, kill, fire, hits } = await fight(t, { seed: 5,
      nodes: ['gunner_bounce', ...Array(3).fill('gunner_pierce')] });
    if (hot) kill(10);
    const { targets, cover } = row(sim, true, 1, true);
    const [shot] = fire(1);
    sim.runTicks(38);
    const bolt = sim.state.entities.get(shot.shots[0].id);
    assert.ok(bolt.alive && bolt.pos.x < 0, 'the bank actually returned through the line');
    const id = targets[0].id;
    assert.deepEqual(hits.map(h => h.id), hot ? [id, cover.id] : [id, cover.id, id]);
  });
}
