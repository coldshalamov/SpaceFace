import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SIM_DT } from '../src/core/sim.js';
import * as L from '../src/core/battle/battleLayout.js';
import { SWARM_PULL_CARD_ID as PULL, SWARM_SHOVE_CARD_ID as SHOVE } from '../src/data/swarmRanks.js';
import { CARD_TRICKS } from '../src/systems/swarmCardTricks.js';
import { fight } from './helpers/swarmPowerFight.mjs';

// Seed 95 offers either half. A second banked pick offers its partner.
function volley(h, pullZ = 0) {
  h.spawn(290, 0); h.spawn(390, 180);
  h.sim.runTicks(172);
  const table = h.sim.helpers.lightTable();
  const { h: head, shot: q, body, mark } = table.world;
  assert.equal(mark.PHASE[0], L.WINDUP);
  h.cast('Digit1', 36, pullZ);
  h.sim.runTicks(7);
  assert.equal(head[L.H_QN], 1);
  assert.ok(q.Q_VX[0] < -350 && q.Q_TEAM[0] === 1 && q.Q_DAMAGE[0] > 0);
  assert.ok(Math.hypot(body.VX[1], body.VZ[1]) > 10);
  return table;
}

const speed = q => Math.hypot(q.Q_VX[0], q.Q_VZ[0]);
const key = (table, i) => `light:${i}:${table.world.mark.GEN[i]}`;

for (const [label, cards] of [['Pull', [PULL]], ['Shove', [SHOVE]], ['SPIT BACK', [SHOVE, PULL]]]) {
  test(label + ' against the same volley, aimed past the shooter at a second moving Wasp', t => {
    const h = fight(t, cards);
    const table = volley(h);
    const { shot: q, h: header } = table.world;
    const second = key(table, 1);
    const incoming = q.Q_DAMAGE[0];
    h.sim.runTicks(6);
    const paired = cards.length === 2;
    assert.equal(h.tricks.inspect().held, paired ? 1 : 0);
    if (paired) {
      assert.equal(q.Q_TEAM[0], 0);
      assert.equal(q.Q_DAMAGE[0], incoming * CARD_TRICKS.shots.damage);
      assert.ok(Math.abs(speed(q) - CARD_TRICKS.shots.orbitSpeed) < 0.01);
    } else if (cards[0] === PULL) assert.equal(header[L.H_QN], 0, 'swallowed');
    else assert.equal(q.Q_TEAM[0], 1, 'still incoming');
    assert.ok(Math.hypot(table.x(1) - 100, table.z(1) - 69) < 4);
    h.cast('Digit2', 100, 69);
    h.sim.registry.get('input').ingestLaneDomEvent({ type: 'cursorProjection', x: 100, z: -69, active: true });
    h.sim.step();
    if (paired) {
      assert.ok(Math.abs(speed(q) - CARD_TRICKS.shots.speed) < 0.01);
      assert.ok(q.Q_VZ[0] > 400, 'the return follows the aim when Shove was pressed');
      assert.equal(q.Q_DAMAGE[0], incoming * CARD_TRICKS.shots.damage, 'one boost');
      assert.equal(h.pairs.length, 1);
      assert.equal(h.pairs[0].id, 'spit_back');
    }
    h.cast('Digit2', 100, 69);
    h.sim.runTicks(20);
    assert.equal(h.pairs.length, paired ? 1 : 0, 'the repeat cannot spend the same catch');
    assert.deepEqual(h.seen, paired ? ['spit_back'] : []);
    assert.deepEqual(h.deaths.map(d => [d.key, d.credited, d.cause]), paired ? [[second, true, 'direct']] : []);
    assert.equal(h.awards.length, paired ? 1 : 0);
    if (cards.includes(PULL)) assert.equal(h.player.shield, h.player.shieldMax);
    else assert.ok(h.player.shield < h.player.shieldMax && h.hits.every(hit => hit[1] == null));
  });
}

test('a bolt just outside Pull can be batted away, never spent as a catch', t => {
  const h = fight(t, [SHOVE, PULL]);
  const table = volley(h, 192);
  const first = key(table, 0);
  h.sim.runTicks(6);
  assert.equal(h.tricks.inspect().held, 0);
  h.cast('Digit2', 100, 69);
  h.sim.runTicks(20);
  assert.deepEqual(h.deaths.map(d => d.key), [first]);
  assert.deepEqual(h.seen, []);
  assert.equal(h.pairs.length, 0);
});

test('an aimed release that flies past both Wasps earns no kill', t => {
  const h = fight(t, [SHOVE, PULL]);
  volley(h);
  h.sim.runTicks(6);
  h.cast('Digit2', 100, 120);
  h.sim.runTicks(20);
  assert.deepEqual(h.seen, ['spit_back']);
  assert.equal(h.pairs.length, 1);
  assert.equal(h.deaths.length, 0);
  assert.equal(h.awards.length, 0);
});

test('Shove on its own bats a live bolt back at its shooter', t => {
  const h = fight(t, [SHOVE]);
  const table = volley(h);
  const first = key(table, 0);
  h.cast('Digit2', 100, 69);
  h.sim.step();
  assert.ok(table.world.shot.Q_VX[0] > 500);
  h.sim.runTicks(20);
  assert.deepEqual(h.deaths.map(d => [d.key, d.credited]), [[first, true]]);
  assert.equal(h.awards.length, 1);
  assert.equal(h.pairs.length, 0);
});

test('a returned native bolt still belongs to the Kestrel when it hits a full hull', t => {
  const h = fight(t, [SHOVE, PULL]);
  h.spawn(290, 0);
  const target = h.fullWasp(115, 98);
  h.sim.runTicks(172);
  h.cast('Digit1', 36, 0);
  h.sim.runTicks(13);
  assert.equal(h.tricks.inspect().held, 1);
  const before = target.hull;
  h.cast('Digit2', target.pos.x, target.pos.z);
  h.sim.runTicks(25);
  assert.deepEqual(h.seen, ['spit_back']);
  assert.equal(h.hits.length, 1);
  assert.deepEqual(h.hits[0].slice(0, 3), [target.id, h.player.id, 'light_shot']);
  assert.ok(target.hull < before);
});

function enemyBolt(h, x = 36, z = 0) {
  return h.sim.spawn({ type: 'projectile', team: 1, ownerId: 99, ttl: 10, collides: true, mass: 0.1,
    pos: { x, z }, vel: { x: -380, z: 0 }, rot: Math.PI, radius: 0.7,
    data: { kind: 'bolt', weaponId: 'wpn_pulse_laser_s', damage: 6, damageType: 'kinetic',
      damagePacket: { channels: { kinetic: 6 }, statuses: [] }, spawnPos: { x, z }, flightDistance: 900 } });
}

test('dead, recycled and timed-out catches earn no release', t => {
  const h = fight(t, [SHOVE, PULL]);
  h.sim.step();
  h.cast('Digit1', 36, 0);
  const dead = enemyBolt(h), recycled = enemyBolt(h), timed = enemyBolt(h);
  h.sim.step();
  assert.equal(h.tricks.inspect().held, 3);
  const life = recycled.occupantGeneration;
  h.sim.runTicks(Math.round(CARD_TRICKS.shots.holdS / SIM_DT) - 2);
  assert.equal(h.tricks.inspect().held, 3);
  h.cast('Digit2', 100, 69);
  dead.alive = false;
  recycled.occupantGeneration = life + 1;
  h.sim.step();
  assert.equal(timed.alive, false);
  assert.equal(recycled.alive, true);
  assert.equal(h.tricks.inspect().held, 0);
  assert.equal(h.pairs.length, 0);
});

test('a mixed volley shares one hold limit, charge and announcement', t => {
  const h = fight(t, [SHOVE, PULL]);
  const { world: { shot: q, h: header } } = volley(h);
  h.sim.runTicks(3);
  const shots = Array.from({ length: CARD_TRICKS.shots.max }, () => enemyBolt(h));
  h.sim.step();
  assert.equal(shots.filter(s => s.alive).length, CARD_TRICKS.shots.max - 1);
  assert.equal(header[L.H_QN], 1);
  assert.equal(h.tricks.inspect().held, CARD_TRICKS.shots.max);
  h.cast('Digit2', 100, 69);
  h.sim.step();
  assert.equal(h.tricks.inspect().held, 0);
  assert.ok(Math.abs(speed(q) - CARD_TRICKS.shots.speed) < 0.01);
  assert.equal(shots[0].ownerId, h.player.id);
  assert.equal(shots[0].data.damagePacket.channels.kinetic, q.Q_DAMAGE[0]);
  assert.ok(shots[0].vel.z > 0);
  assert.equal(h.pairs.length, 1);
});

test('caught native rounds still circle when the field and shooter are gone and expire harmlessly', t => {
  const h = fight(t, [SHOVE, PULL]);
  h.spawn(290, 0);
  h.sim.runTicks(172);
  h.cast('Digit1', 36, 0);
  h.sim.runTicks(10);
  const table = h.sim.helpers.lightTable();
  assert.equal(h.tricks.inspect().held, 1);
  assert.ok(h.sim.helpers.pack.strikeTarget(key(table, 0), { damage: 100, ownerId: h.player.id }));
  h.sim.runTicks(240);
  assert.equal(h.tricks.inspect().pull, false);
  assert.equal(h.tricks.inspect().held, 1);
  assert.equal(table.world.h[L.H_QN], 1);
  h.sim.runTicks(245);
  assert.equal(table.world.h[L.H_QN], 0);
  h.cast('Digit2', 100, 69);
  h.sim.step();
  assert.equal(h.tricks.inspect().held, 0);
  assert.deepEqual(h.pairs, []);
  assert.equal(h.player.shield, h.player.shieldMax);
});
