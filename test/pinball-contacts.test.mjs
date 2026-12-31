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
  function volley() {
    const [v] = fire(1);
    sim.runTicks(60);
    return v.shots.map(shot => shot.id);
  }
  function block(type, material) {
    const steel = type === 'station' && foundryHallDefinition().solids.find(p => p.id === 'foundry_gatehouse_back');
    return sim.spawn({ type, radius: steel?.radius || 60, mass: 4000, pos: { x: 150, z: 0 }, collides: true,
      ...(steel && { physicsBody: { dynamic: false, collisionProxyManifest: steel.collisionProxyManifest } }),
      hull: 10000, data: { surfaceMaterial: material } });
  }
  return { hits, turns, twins, enemy, volley, block };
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
  const paid = hits.filter(hit => hit.shieldDamage + hit.hullDamage > 0);
  assert.deepEqual(paid.map(hit => hit.targetId), [first.id, next.id, first.id]);
  assert.ok(hits.every(hit => hit.projectileId === bolt));
  assert.equal(turns.length, 1);
  assert.equal(turns[0].reason, 'pinball');
  assert.ok(turns[0].outX < 0);
  assert.equal(twins.length, 0);
});
