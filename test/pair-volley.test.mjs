import assert from 'node:assert/strict';
import test from 'node:test';
import { withBankStone } from '../src/core/surfaceContact.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import * as L from '../src/core/battle/battleLayout.js';
import { foldShotIntoYoungestPlayerRow, PLAYER_PROJECTILE_FOLD_CAP } from '../src/systems/weapons.js';
import { fight } from './helpers/swarmGunFight.mjs';

test('a white-hot Ricochet twin keeps piercing after its last bounce', async t => {
  const { sim, kill, fire } = await fight(t, { seed: 5, nodes: ['gunner_plus_shot', 'gunner_bounce'] });
  kill(10);
  const { state } = sim;
  sim.spawn({ type: 'asteroid', collides: true, radius: 38, mass: 4000,
    pos: { x: 270, z: 8 }, hull: 400, data: withBankStone({}) });
  const [shot] = fire(1);
  const originals = shot.shots.map(b => b.id);
  let twin;
  for (let tick = 0; tick < 40 && !twin; tick++) {
    sim.step();
    twin = state.entityIndex.projectiles.find(p => p.data.splitOnce && !originals.includes(p.id));
  }
  assert.ok(twin?.data.hotStreak);
  const twinId = twin.id, hits = [];
  sim.bus.on('projectile:hit', p => { if (p.projectileId === twinId) hits.push(p.targetId); });
  const speed = Math.hypot(twin.vel.x, twin.vel.z);
  const targets = [60, 118].map(d => {
    const spec = makeEnemySpawnSpec('wasp_swarmer', 1, { x: twin.pos.x + d * twin.vel.x / speed, z: twin.pos.z + d * twin.vel.z / speed });
    spec.data.ai.huntPlayer = true;
    return sim.spawn(spec);
  });
  sim.runTicks(30);
  assert.deepEqual(hits, targets.map(b => b.id));
});

const shot = 'gunner_plus_shot', shield = 'juggernaut_shield', rapid = 'gunner_rapid_fire';
const answer = [shot, shield];

for (const full of [false, true]) for (const rank of [1, 2]) {
  test(`Shot ${rank} and Bounce against one ${full ? 'full' : 'Blood'} Wasp`, async t => {
    const { sim, fire, hits } = await fight(t, { seed: 5, cards: 0, nodes: ['gunner_bounce', ...Array(rank).fill(shot)] });
    const pairs = [], bounced = [];
    sim.bus.on('swarm:pair', e => pairs.push(e.id));
    sim.bus.on('projectile:bounced', p => bounced.push([p.targetId, p.outX, p.projectileId]));
    const z = rank === 1 ? 8 : 0; // one adjacent lane at rank I, the central one at II
    if (full) {
      const spec = makeEnemySpawnSpec('wasp_swarmer', 1, { x: 115, z });
      spec.data.ai.huntPlayer = true;
      spec.rot = 0;
      sim.spawn(spec);
    } else {
      const host = sim.registry.get('battle'), table = host._ensureTable();
      table.follow(0, 0);
      const slot = table.spawn(host.kinds().indexOf('wasp_swarmer', true), L.ENEMY, 115, z, 0, 0, -1, 0);
      table.tumble(slot, 5, 0);
    }
    const [first] = fire(1);
    sim.runTicks(37);
    assert.equal(hits.length, 1);
    assert.deepEqual(pairs, rank === 1 ? [] : ['ricochet_wall']);
    assert.equal(bounced.length, rank - 1);
    if (rank === 2) {
      const [[id, vx, bolt]] = bounced;
      assert.equal(id, hits[0].id);
      assert.equal(bolt, first.shots[1].id);
      assert.ok(vx < -450 && sim.state.entities.get(bolt).pos.x < 0, 'same bolt has passed back behind the pilot');
      assert.equal(sim.state.entityIndex.projectiles.length, first.shots.length, 'no recursive split on a hull');
    }
  });
}

test('Hailstorm sweeps a spare lane onto a Wasp only at full spin and leaves the pointer on its own muzzle', async t => {
  const { sim, ship, fire, hits } = await fight(t, { seed: 5, cards: 0, nodes: [shot, rapid, rapid, rapid] });
  const pairs = [];
  sim.bus.on('swarm:pair', e => pairs.push([e.id, sim.state.tick]));
  const host = sim.registry.get('battle'), table = host._ensureTable();
  table.follow(0, 0);
  const slot = table.spawn(host.kinds().indexOf('wasp_swarmer', true), L.ENEMY, 180, 42, 0, 0, -1, 0);
  table.tumble(slot, 8, 0);
  const victim = 'light:' + slot + ':' + table.world.mark.GEN[slot];
  const angles = [];
  for (const v of fire(48)) {
    assert.equal(v.shots.length, 2);
    const [primary, side] = v.shots;
    assert.equal(primary.dir, v.dir);
    if (v.tick < 120) {
      assert.equal(side.dir, v.dir);
      continue;
    }
    assert.deepEqual(primary.pos, v.origin);
    assert.ok(Math.abs(Math.hypot(side.pos.x - v.origin.x, side.pos.z - v.origin.z) - 8) < 1e-9);
    angles.push((side.dir - v.dir) * 180 / Math.PI);
  }
  assert.ok(Math.max(...angles) > 11 && Math.min(...angles) < -11);
  assert.ok(angles.every(a => Math.abs(a) <= 12.00001));
  assert.deepEqual(hits.map(h => h.id), [victim, victim]);
  assert.ok(hits[0].tick > 120 && hits[0].tick < hits[1].tick);
  assert.deepEqual(pairs, [['hailstorm', hits[1].tick]]);
  sim.runTicks(24);
  assert.equal(ship.data.gunnerSpinHeldS, 0);
  const [tap] = fire(1);
  assert.ok(tap.shots.every(s => s.dir === tap.dir));
});

function watchAnswers(sim, ship) {
  const { state, bus } = sim;
  const shots = [], damage = [], pairs = [];
  bus.on('combat:damage', p => {
    if (p.targetId === ship.id) damage.push({ tick: state.tick, shield: p.shieldDamage, from: p.origin?.lightShooter });
  });
  bus.on('combat:fire', p => {
    const b = state.entityIndex.projectiles.at(-1);
    if (p.ownerId === ship.id && b?.data.returnFire) shots.push({
      tick: state.tick, dir: p.dir, owner: b.ownerId, damage: b.data.damage, gun: b.data.weaponId,
    });
  });
  bus.on('swarm:pair', p => pairs.push([p.id, state.tick]));
  return { shots, damage, pairs };
}

test('Return Fire answers the actual attacking Wasp, even among several at different bearings', async t => {
  const { sim, ship, hits, fire } = await fight(t, { seed: 95, cards: 0, nodes: answer });
  const { state } = sim;
  const { shots, damage, pairs } = watchAnswers(sim, ship);
  for (const [x, z] of [[290, 0], [390, 180]]) {
    assert.ok(sim.helpers.pack.spawn({ enemyId: 'wasp_swarmer', swarm: true, x, z }));
  }
  state.run.wave = 3;
  fire(1, -300, 0); // release first-action protection while firing away from both
  const table = sim.registry.get('battle')._ensureTable();
  const [a, b] = [0, 1].map(i => 'light:' + i + ':' + table.world.mark.GEN[i]);
  for (let n = 0; n < 220 && !pairs.length; n++) sim.step();
  assert.deepEqual(hits.map(h => h.id), [a, a]);
  assert.equal(table.world.body.HULL[1], 16, 'second Wasp is still untouched');
  assert.equal(shots.length, 2);
  assert.ok(shots.every(s => s.dir < 0));
  for (let n = 0; n < 85 && pairs.length < 2; n++) sim.step();
  assert.deepEqual(hits.map(h => h.id), [a, a, b, b]);
  assert.deepEqual(pairs, [['return_fire', hits[1].tick], ['return_fire', hits[3].tick]]);
  assert.ok(damage.every(h => h.shield > 0));
  assert.deepEqual(damage.map(h => h.from), [a, a, a, undefined, b, b, b, b],
    'one bolt in flight outlives the first Wasp and cannot assign the second as its source');
  assert.deepEqual(shots.map(s => s.tick), [0, 2, 4, 6].map(i => damage[i].tick + 1));
  assert.equal(shots[1].tick - shots[0].tick, 15);
  assert.ok(shots.slice(2).every(s => s.dir > 0.5));
  assert.ok(shots.every(s => s.damage === 14 && s.owner === ship.id && s.gun === 'wpn_pulse_laser_s'));
});

async function incoming(t, nodes = answer) {
  const { sim, ship, hits, fire } = await fight(t, { seed: 5, cards: 0, nodes });
  const spec = makeEnemySpawnSpec('wasp_swarmer', 1, { x: 145, z: 30 });
  spec.data.ai.huntPlayer = true;
  const enemy = sim.spawn(spec);
  const log = watchAnswers(sim, ship);
  sim.state.run.wave = 3;
  fire(1, -300, 0);
  function hit() {
    sim.helpers.routeCombatDamage({ attackerId: enemy.id, targetId: ship.id,
      origin: { kind: 'weapon', id: 'wpn_pulse_laser_s' }, packet: { channels: { kinetic: 1 } } });
  }
  return { sim, ship, enemy, hits, hit, ...log };
}

test('a full ship earns one answer per quarter-second, never the whole volley', async t => {
  const { sim, enemy, hits, hit, shots, damage } = await incoming(t);
  hit();
  assert.equal(shots.length, 0);
  sim.step();
  hit();
  sim.runTicks(14);
  hit();
  sim.runTicks(55);
  assert.equal(damage.length, 3);
  assert.ok(damage.every(h => h.shield > 0));
  assert.deepEqual(shots.map(s => s.tick), [2, 17]);
  assert.deepEqual(hits.map(h => h.id), [enemy.id, enemy.id]);
});

test('a shield answer can be blocked by rock and earns no kill cue', async t => {
  const { sim, enemy, hits, hit, shots, pairs } = await incoming(t);
  const rock = sim.spawn({ type: 'asteroid', collides: true, radius: 14, mass: 4000,
    pos: { x: 70, z: 13 }, hull: 400, data: withBankStone({}) });
  const health = enemy.hull;
  hit();
  sim.runTicks(32);
  assert.equal(shots.length, 1);
  assert.deepEqual(hits.map(h => h.id), [rock.id]);
  assert.equal(enemy.hull, health);
  assert.deepEqual(pairs, []);
});

for (const condition of ['missing card', 'broken shield', 'retired shooter']) {
  test('no Return Fire with ' + condition, async t => {
    const { sim, ship, enemy, hit, shots, damage } = await incoming(t, condition === 'missing card' ? [shot] : answer);
    if (condition === 'broken shield') ship.shield = 0;
    hit();
    assert.equal(damage.length, 1);
    assert.equal(damage[0].shield > 0, condition !== 'broken shield');
    if (condition === 'retired shooter') enemy.alive = false;
    sim.runTicks(4);
    assert.deepEqual(shots, []);
  });
}

test('a crowded room never shifts shield damage onto an unrelated firing line or vice versa', async t => {
  const { sim, ship, enemy, shots } = await incoming(t);
  const host = sim.registry.get('weapons'), { state } = sim;
  const rows = state.entityIndex.projectiles;
  const gun = rows[0].data.weaponId;
  for (let i = rows.length; i < PLAYER_PROJECTILE_FOLD_CAP - 1; i++) {
    sim.spawn({ type: 'projectile', ownerId: ship.id, team: ship.team, ttl: 1,
      pos: { x: -600, z: rows.length }, data: { weaponId: gun, kind: 'bullet', damage: 14 } });
  }
  host._answerFire(ship, enemy);
  assert.equal(shots.length, 1);
  const answer = rows.at(-1), regular = rows.at(-2);
  assert.ok(answer.data.returnFire);
  host._answerFire(ship, enemy);
  assert.equal(shots.length, 1, 'suppress overflow instead of paying off-target damage');
  assert.equal(regular.data.damage, 14);
  assert.equal(foldShotIntoYoungestPlayerRow(state, ship.id, gun, 14, 'kinetic'), regular);
  assert.equal(answer.data.damage, 14);
  assert.equal(regular.data.damage, 28);
});
