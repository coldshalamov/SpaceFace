import test from 'node:test';
import assert from 'node:assert/strict';
import { lineFight } from './helpers/swarmLineFight.mjs';
import { boxFight } from './helpers/swarmBoxFight.mjs';
import { seedForHand } from './helpers/swarmPowerFight.mjs';
import { weapons } from '../src/systems/weapons.js';
import { tumbleStates } from '../src/systems/tumbleStates.js';
import { swarmElites } from '../src/systems/swarmElites.js';
import * as L from '../src/core/battle/battleLayout.js';

const shield = 'juggernaut_shield', stand = 'juggernaut_last_stand';
const hand = [shield, shield, shield, stand], seed = seedForHand(hand);
const systems = { beforeContact: [swarmElites, tumbleStates], afterContact: [weapons] };

async function arena(t, source, { x = 85, z = 0, enemyId = 'wasp_swarmer', picks = 4, wake = false } = {}) {
  const h = await lineFight(t, seed, hand.slice(0, picks), systems);
  const { sim, player } = h;
  const repairs = [], blasts = [], kills = [];
  sim.bus.on('combat:hullRepair', e => repairs.push([e.source, e.repairs[0].entityId, e.repairs[0].applied]));
  sim.bus.on('charge:detonated', e => blasts.push(e.trigger));
  sim.bus.on('entity:killed', e => kills.push(e.killerId));
  if (wake) h.down('KeyW');
  sim.step();
  const full = source === 'full';
  let enemy = full ? h.fullEnemy(enemyId, x, z) : null;
  if (!full) assert.ok(sim.helpers.pack.spawn({ enemyId, swarm: true, x, z }));
  sim.step();
  const table = sim.helpers.lightTable(), body = table?.world.body;
  const key = full ? null : `light:0:${table.world.mark.GEN[0]}`;
  if (source === 'promoted') enemy = sim.registry.get('battle').bodies.take(key);
  const ram = () => { h.down('KeyW'); h.down('ShiftLeft'); sim.runTicks(34); };
  const paid = () => h.deaths.filter(d => d.credited).length + kills.filter(id => id === player.id).length;
  return Object.assign(h, { repairs, blasts, paid, ram, body, enemy, key, table });
}

for (const source of ['pack', 'full', 'promoted']) {
  test(`Last Stand pays once for the ${source} Wasp's actual lost hull and only below 15%`, async t => {
    for (const mode of ['ram', 'threshold', 'no card', 'miss']) {
      const h = await arena(t, source, { picks: mode === 'no card' ? 3 : 4, z: mode === 'miss' ? 100 : 0 });
      const { player } = h;
      const before = player.hull = player.hullMax * (mode === 'threshold' ? 0.15 : 0.10);
      const hull = h.enemy?.hull ?? h.body.HULL[0];
      h.ram();
      assert.equal(h.paid(), mode === 'miss' ? 0 : 1);
      assert.deepEqual(h.repairs, mode === 'ram' ? [[stand, player.id, hull]] : []);
      assert.equal(player.hull, before + (mode === 'ram' ? hull : 0));
      assert.deepEqual(h.blasts, []);
    }
  });

  test(`an ordinary ${source} gun kill refills Shield without repairing hull`, async t => {
    const h = await arena(t, source, { x: 155 });
    const { player, sim } = h;
    const before = player.hull = 0.1 * player.hullMax;
    player.shield = 10;
    const input = sim.registry.get('input');
    input.ingestLaneDomEvent({ type: 'cursorProjection', x: 155, z: 0, active: true });
    input.ingestLaneDomEvent({ type: 'mousedown', button: 0 });
    let refill = 0;
    for (let i = 0; !h.paid() && i < 75; i++) {
      const last = player.shield;
      sim.step();
      refill = player.shield - last;
    }
    assert.equal(h.paid(), 1);
    assert.ok(refill >= 1, `kill gives back more than a tick of passive recharge (${refill})`);
    assert.equal(player.hull, before);
    assert.deepEqual(h.repairs, []);
  });

  test(`Shield III pushes the ${source} fighter once, and again only after half charge`, async t => {
    const h = await arena(t, source, { x: 90, enemyId: 'reaver_pirate', wake: true });
    const { player, sim, enemy, body } = h;
    const vx = () => enemy?.vel.x ?? body.VX[0];
    const health = () => enemy?.shield ?? body.SHIELD[0];
    const breakShield = () => {
      for (let i = 0; player.shield > 0 && i < 50; i++) sim.helpers.routeCombatDamage({
        attackerId: enemy?.id ?? h.key, targetId: player.id,
        packet: { channels: { kinetic: 10 }, hit: { pos: player.pos } }, origin: { kind: 'weapon', id: 'test' },
      });
      assert.equal(player.shield, 0);
      sim.runTicks(2);
    };
    const before = health();
    breakShield();
    assert.deepEqual(h.blasts, ['shield_break']);
    assert.ok(health() < before && vx() > 40);
    const first = health();
    player.shield = 2;
    breakShield();
    assert.deepEqual(h.blasts, ['shield_break']);
    assert.equal(health(), first);
    player.shield = player.shieldMax / 2;
    sim.step();
    breakShield();
    assert.deepEqual(h.blasts, ['shield_break', 'shield_break']);
    assert.ok(health() < first && vx() > 85);
    assert.deepEqual(h.repairs, []);
  });
}

test('an actual box throw that crunches a Wasp still counts as the pilot’s collision', async t => {
  const h = await boxFight(t, seed, hand);
  const { player, sim } = h;
  const ball = h.fullWasp(122, 0);
  h.spawn(205, 0);
  sim.step();
  const hull = sim.helpers.lightTable().world.body.HULL[0];
  const before = player.hull = 0.1 * player.hullMax;
  h.fling(ball.pos, 260, 0);
  sim.runTicks(25);
  assert.deepEqual(h.deaths.map(d => [d.how, d.credited]), [['thrown', true]]);
  assert.equal(player.hull, before + hull);
});

test('no hull repair for shielding or a ward, and even a heavy ram stops at 30%', async t => {
  const shield = await arena(t, 'pack', { x: 90, enemyId: 'reaver_pirate' });
  shield.player.hull = shield.player.hullMax / 10;
  const before = shield.body.HULL[0], barrier = shield.body.SHIELD[0];
  shield.ram();
  assert.equal(shield.body.HULL[0], before);
  assert.ok(shield.body.SHIELD[0] < barrier);
  assert.deepEqual(shield.repairs, []);
  const ward = await arena(t, 'pack');
  ward.player.hull = ward.player.hullMax / 10;
  ward.table.world.mark.WARD[0] |= 1 << L.C_CRASH;
  ward.ram();
  assert.deepEqual(ward.repairs, []);
  assert.equal(ward.paid(), 0);
  const cap = await arena(t, 'full', { x: 90, enemyId: 'reaver_pirate' });
  const ship = cap.player, target = cap.enemy.hull;
  ship.hull = ship.hullMax * 0.1;
  cap.ram();
  assert.ok(target - cap.enemy.hull > ship.hullMax * 0.2);
  assert.equal(ship.hull, ship.hullMax * 0.3);
  assert.deepEqual(cap.repairs, [[stand, ship.id, ship.hullMax * 0.2]]);
});

test('a surviving pack fighter repairs only the hull lost in the ram', async t => {
  const h = await arena(t, 'pack', { x: 90, enemyId: 'reaver_pirate' });
  const { player, body } = h;
  const before = player.hull = player.hullMax / 10;
  const enemyBefore = body.HULL[0];
  body.SHIELD[0] = 0;
  h.down('KeyW'); h.down('ShiftLeft');
  for (let i = 0; i < 34 && body.HULL[0] === enemyBefore; i++) h.sim.step();
  const after = body.HULL[0], lost = enemyBefore - after;
  assert.ok(after > 0 && lost > 0 && before + lost < player.hullMax * 0.3);
  assert.ok(Math.abs(player.hull - before - lost) < 0.001);
  assert.ok(player.hull > player.hullMax * 0.15);
  const repaired = player.hull;
  h.sim.runTicks(10);
  assert.ok(body.HULL[0] < after, 'more hull lost as the boost continues');
  assert.equal(player.hull, repaired, 'no further repair above 15%');
  assert.equal(h.paid(), 0);
  assert.equal(h.repairs.length, 1);
});
