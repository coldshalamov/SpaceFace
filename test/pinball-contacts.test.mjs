import assert from 'node:assert/strict';
import test from 'node:test';
import { foundryHallDefinition } from '../src/data/foundryHall.js';
import { fight } from './helpers/swarmGunFight.mjs';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';

const pinball = ['gunner_bounce', 'gunner_pierce'];
// The first four drafts of the seeded fixed-fire clear, through the fifth round.
const fifthRound = [...pinball, 'gunner_bounce', 'gunner_bounce', ...Array(3).fill('gunner_plus_shot')];

async function shoot(t, nodes) {
  const { sim, ship, fire } = await fight(t, { seed: 5, cards: 0, nodes });
  const hits = [], turns = [], twins = [];
  sim.bus.on('projectile:bounced', e => { if (e.ownerId === ship.id) turns.push(e); });
  sim.bus.on('projectile:hit', e => { if (e.ownerId === ship.id) hits.push(e); });
  sim.bus.on('entity:spawned', ({ entity: p }) => {
    if (p?.ownerId === ship.id && p.data?.splitOnce) twins.push(p.id);
  });
  function enemy(name, x, rot = 0) {
    const body = makeEnemySpawnSpec(name, 1, { x, z: 0 });
    body.data.ai.huntPlayer = true;
    body.rot = rot;
    return sim.spawn(body);
  }
  function volley(ticks = 60) {
    const [v] = fire(1);
    sim.runTicks(ticks);
    return v.shots.map(shot => shot.id);
  }
  function block(type, material, x = 150) {
    const steel = type === 'station' && foundryHallDefinition().solids.find(p => p.id === 'foundry_gatehouse_back');
    return sim.spawn({ type, radius: steel?.radius || 60, mass: 4000, pos: { x, z: 0 }, collides: true,
      ...(steel && { physicsBody: { dynamic: false, collisionProxyManifest: steel.collisionProxyManifest } }),
      hull: 10000, data: { surfaceMaterial: material } });
  }
  return { sim, fire, hits, turns, twins, enemy, volley, block };
}

for (const [type, material, banks] of [
  ['station', 'station', false],
  ['asteroid', 'rock', false],
  ['station', 'furnace', false],
  ['station', 'plate', true],
  ['asteroid', 'bank_stone', true],
]) {
  test(`Pinball + Ricochet meets ${material} cover with a Wasp behind it`, async t => {
    const { hits, turns, twins, enemy, volley, block } = await shoot(t, fifthRound);
    const cover = block(type, material);
    const wasp = enemy('wasp_swarmer', 275);
    const shots = volley();
    assert.equal(shots.length, 4);
    assert.equal(hits.some(hit => hit.targetId === wasp.id), false);
    assert.deepEqual(hits.map(hit => hit.targetId), shots.map(() => cover.id));
    assert.equal(turns.length, banks ? shots.length : 0);
    assert.equal(twins.length, turns.length);
    assert.ok(turns.every(turn => turn.outX < 0 && !turn.reason));
  });
}

test('Pinball stops on gatehouse steel after spending the pierce on a Wasp', async t => {
  const { hits, turns, enemy, volley, block } = await shoot(t, pinball);
  const wasp = enemy('wasp_swarmer', 80), cover = block('station', 'station');
  volley();
  assert.deepEqual(hits.map(hit => hit.targetId), [wasp.id, cover.id]);
  assert.ok(hits[0].pierceThrough);
  assert.equal(turns.length, 0);
});

for (const [name, nodes, rot, banks, override] of [
  ['flank', fifthRound, Math.PI / 2, false],
  ['stern', fifthRound, 0, false],
  ['prow', fifthRound, Math.PI, true],
  ['ordinary Bounce on the prow', ['gunner_bounce'], Math.PI, true],
  ['bare gun on the prow', [], Math.PI, false],
  ['torn prow', ['gunner_bounce'], Math.PI, false, { _prowWindowOpen: true }],
  ['absorbent prow', fifthRound, Math.PI, false, { surfaceMaterial: 'furnace' }],
]) {
  test(`Iron Maw - ${name}`, async t => {
    const { hits, turns, twins, enemy, volley } = await shoot(t, nodes);
    const maw = enemy('dreadnought_boss', 230, rot);
    if (override) Object.assign(maw.data, override);
    const shots = volley();
    assert.deepEqual(hits.map(hit => hit.targetId), shots.map(() => maw.id));
    assert.equal(new Set(hits.map(hit => hit.projectileId)).size, shots.length);
    assert.ok(hits.every(hit => hit.shieldDamage + hit.armorDamage + hit.hullDamage > 0));
    assert.equal(turns.length, banks ? shots.length : 0);
    assert.equal(twins.length, banks && nodes === fifthRound ? shots.length : 0);
    assert.ok(turns.every(turn => turn.outX < 0 && !turn.reason));
    if (rot === Math.PI && !override) assert.ok(hits.every(hit => hit.receipt.material === 'iron_plate'));
    else assert.ok(hits.every(hit => hit.receipt.material !== 'iron_plate'));
  });
}

test('Pinball spends a pierce and retraces the same volley after the next enemy hull', async t => {
  const { hits, turns, twins, enemy, volley } = await shoot(t, pinball);
  const first = enemy('wasp_swarmer', 90), next = enemy('wasp_swarmer', 166);
  const [bolt] = volley();
  assert.deepEqual(hits.map(hit => hit.targetId), [first.id, next.id, first.id]);
  assert.ok(hits[2].before.shield > 0 && hits[2].after.shield === 0, 'return breaks the first shield');
  assert.ok(hits.every(hit => hit.shieldDamage + hit.hullDamage > 0));
  assert.deepEqual(hits.map(hit => Math.sign(hit.impulse.x)), [1, 1, -1]);
  assert.ok(hits.every(hit => hit.projectileId === bolt));
  assert.equal(turns.length, 1);
  assert.equal(turns[0].reason, 'pinball');
  assert.ok(turns[0].outX < 0);
  assert.equal(twins.length, 0);
});

for (const angle of [0.12, 0.32]) {
  test(`a moving Iron Maw takes one impact per lane while the twins clear its bare prow at ${angle} rad`, async t => {
    const { hits, turns, twins, enemy, volley } = await shoot(t, fifthRound);
    const maw = enemy('dreadnought_boss', 230, Math.PI + angle);
    maw.shield = maw.shieldMax = 0;
    maw.armorHp = 0;
    maw.vel.x = -42;
    const shots = volley();
    assert.equal(shots.length, 4);
    assert.equal(hits.length, shots.length);
    assert.deepEqual(new Set(hits.map(hit => hit.projectileId)), new Set(shots));
    assert.ok(hits.every(hit => hit.targetId === maw.id && hit.hullDamage > 0));
    assert.equal(turns.length, 2);
    assert.equal(twins.length, turns.length);
  });
}

test('a round that clears the prow and banks on steel plate can strike the same ship again', async t => {
  const { hits, turns, enemy, volley, block } = await shoot(t, ['gunner_bounce', 'gunner_bounce']);
  const maw = enemy('dreadnought_boss', 230, Math.PI);
  const plate = block('station', 'plate', -78);
  const [bolt] = volley(105);
  assert.deepEqual(hits.map(hit => hit.targetId), [maw.id, plate.id, maw.id]);
  assert.ok(hits.every(hit => hit.projectileId === bolt));
  assert.equal(turns.length, 2);
  assert.ok(hits[0].shieldDamage > 0 && hits[2].shieldDamage > 0);
});

test('the departing round can hit a fresh life in the old hull slot', async t => {
  const { sim, fire, hits, enemy } = await shoot(t, ['gunner_bounce']);
  const maw = enemy('dreadnought_boss', 230, Math.PI);
  const [{ shots }] = fire(1);
  for (let tick = 0; tick < 40 && !hits.length; tick++) sim.step();
  assert.ok(hits[0].bounced);
  const bolt = sim.state.entities.get(shots[0].id);
  const id = maw.id, life = maw.occupantGeneration;
  sim.helpers.removeEntity(id, { immediate: true });
  const spec = makeEnemySpawnSpec('wasp_swarmer', 1, { x: bolt.pos.x - 20, z: bolt.pos.z });
  spec.data.ai.huntPlayer = true;
  const fresh = sim.spawn({ ...spec, id });
  assert.equal(fresh.id, id);
  assert.notEqual(fresh.occupantGeneration, life);
  sim.runTicks(6);
  assert.deepEqual(hits.map(hit => hit.targetGeneration), [life, fresh.occupantGeneration]);
  assert.ok(hits[1].shieldDamage > 0);
});
