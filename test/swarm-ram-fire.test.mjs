import assert from 'node:assert/strict';
import test from 'node:test';
import { combatantRuntimeForEntity } from '../src/combat/runtime.js';
import { weapons } from '../src/systems/weapons.js';
import { tumbleStates } from '../src/systems/tumbleStates.js';
import { masslineThrow } from '../src/systems/masslineThrow.js';
import { lineFight } from './helpers/swarmLineFight.mjs';
import { seedForHand } from './helpers/swarmPowerFight.mjs';

const systems = { beforeContact: [tumbleStates], afterContact: [weapons], afterRope: [masslineThrow] };
const fire = ['gunner_flame', 'bruiser_knockback'];
const ram = ['juggernaut_shield', 'juggernaut_plating'];
const ramSeed = seedForHand(ram);

// Two direct kills in one step can be paid on a single receipt.
const rewardCount = h => h.awards.reduce((n, award) => n + award.killReward.count, 0);

async function room(t, seed, cards) {
  const h = await lineFight(t, seed, cards, systems);
  const blasts = [];
  h.sim.bus.on('charge:detonated', e => blasts.push({ id: e.trigger, tick: h.state.tick, radius: e.radius }));
  return Object.assign(h, { blasts });
}

for (const variant of ['row', 'full', 'pack', 'no plating', 'low shield', 'inbound', 'wide']) {
  test(`BATTERING RAM on a Wasp: ${variant}`, async t => {
    const h = await room(t, ramSeed, variant === 'no plating' ? ram.slice(0, 1) : ram);
    const { sim, player } = h;
    const full = variant === 'full', fires = full || variant === 'row' || variant === 'pack';
    const first = full ? h.fullWasp(85, 0) : null;
    if (variant === 'inbound') {
      assert.ok(sim.helpers.pack.spawn({ enemyId: 'wasp_swarmer', swarm: true, x: 34, z: 0, vx: -160 }));
    } else if (variant === 'pack') {
      h.spawn(85, -10);
      h.spawn(85, 10);
    } else if (!full) h.spawn(85, variant === 'wide' ? 118 : 0);
    const witness = h.fullWasp(110, 65);
    h.spawn(110, -65);
    if (variant === 'low shield') player.shield = 6;
    if (variant !== 'inbound') { h.down('KeyW'); h.down('ShiftLeft'); }
    sim.runTicks(34);
    assert.deepEqual(h.pairs.map(p => p.id), fires ? ['battering_ram'] : []);
    assert.deepEqual(h.blasts.map(e => e.id), fires ? ['battering_ram'] : []);
    assert.equal(witness.alive, !fires);
    if (fires) {
      assert.ok(player.shield < 0.1 * player.shieldMax && player.hull === player.hullMax);
      assert.ok(h.blasts[0].radius >= 169);
      assert.ok(h.pairs[0].x > 60 && h.pairs[0].x < 100);
      assert.ok(h.hits.some(([id, owner, kind]) => id === witness.id && owner === player.id && kind === 'battering_ram'));
      if (first) assert.equal(first.alive, false);
      assert.equal(rewardCount(h), variant === 'pack' ? 4 : 3);
      assert.ok(h.deaths.every(d => d.credited));
      assert.equal(h.deaths.filter(d => d.how === 'ram').length, full ? 0 : variant === 'pack' ? 2 : 1);
    } else {
      assert.equal(rewardCount(h), variant === 'inbound' || variant === 'wide' ? 0 : 1);
      if (variant === 'inbound') assert.ok(player.vel.x < -1, 'the inbound Wasp really made contact');
      if (variant === 'low shield') assert.ok(player.shield > 6 && player.shield < player.shieldMax / 4);
      else assert.ok(player.shield > 0.9 * player.shieldMax);
    }
  });
}

function lightWasp(h) {
  const { sim } = h;
  h.spawn(150, 0);
  sim.step();
  const input = sim.registry.get('input');
  input.ingestLaneDomEvent({ type: 'cursorProjection', x: 150, z: 0, active: true });
  input.ingestLaneDomEvent({ type: 'mousedown', button: 0 });
  sim.step();
  input.ingestLaneDomEvent({ type: 'mouseup', button: 0 });
  sim.runTicks(20);
  const table = sim.helpers.lightTable();
  assert.ok(table.world.body.BURN[0] > 1.5);
  assert.equal(h.pairs.length, 0);
  return table;
}

function burnsOnce(h, slot) {
  assert.deepEqual(h.pairs.map(p => p.id), ['firestorm']);
  assert.deepEqual(h.blasts.map(e => [e.id, e.radius]), [['firestorm', 90]]);
  const { body } = h.sim.helpers.lightTable().world;
  assert.ok(body.BURN[slot] > 3.5 && body.BURN[slot] <= 4, 'the neighbouring Reaver takes the fire');
  assert.ok(body.SHIELD[slot] > 0 && body.SHIELD[slot] < 40);
  assert.ok(body.CREDIT[slot] > 0);
}

for (const target of ['row', 'full', 'miss']) {
  test(`FIRESTORM after a shot, F, W+D and a second F: ${target}`, async t => {
    const h = await room(t, 12, fire);
    const { sim, state } = h;
    const table = lightWasp(h);
    const ball = h.catchAt(table.x(0), table.z(0));
    assert.equal(ball?.data?.lightRow?.slot, 0);
    sim.runTicks(4);
    h.down('KeyW'); h.down('KeyD');
    sim.runTicks(78);
    assert.ok(combatantRuntimeForEntity(state, ball)?.statuses?.status_burning?.expiresTick > state.tick + 20);
    h.catchAt(ball.pos.x, ball.pos.z);
    assert.ok(!state.player.tether.active && ball.data.thrownByPlayerUntil > state.simTime);
    const speed = Math.hypot(ball.vel.x, ball.vel.z);
    assert.ok(speed > 70);
    // Put a real contact or a clean miss across the measured release vector.
    const dx = ball.vel.x / speed, dz = ball.vel.z / speed;
    const at = (along, across) => [ball.pos.x + dx * along - dz * across, ball.pos.z + dz * along + dx * across];
    const mark = at(27, target === 'miss' ? -50 : 0);
    const [x, z] = at(34, 63);
    const full = target === 'full';
    const struck = full ? h.fullWasp(...mark) : h.spawn(...mark);
    assert.ok(sim.helpers.pack.spawn({ enemyId: 'reaver_pirate', swarm: true, x, z }));
    assert.equal(h.pairs.length, 0);
    sim.runTicks(16);
    if (target === 'miss') {
      assert.equal(h.pairs.length + h.blasts.length, 0);
      assert.equal(table.world.body.BURN[2], 0);
      assert.equal(rewardCount(h), 0);
      return;
    }
    burnsOnce(h, full ? 1 : 2);
    assert.equal(rewardCount(h), 2);
    if (full) assert.equal(struck.alive, false);
    else assert.ok(h.deaths.some(d => d.how === 'thrown' && d.credited));
    assert.ok(Math.hypot(h.pairs[0].x - mark[0], h.pairs[0].z - mark[1]) < 28);
    assert.equal(h.hits.filter(([id, owner, kind]) => id === ball.id && owner === h.player.id && kind === 'firestorm').length, 1);
  });
}

for (const paired of [false, true]) {
  test(`a lit Wasp bowled by Shove ${paired ? 'lands a FIRESTORM even when it dies' : 'needs Knockback for FIRESTORM'}`, async t => {
    const h = await room(t, 12, paired ? fire : fire.slice(0, 1));
    const table = lightWasp(h);
    const { body, mark } = table.world, firstLife = mark.GEN[0];
    h.spawn(232, 0);
    assert.ok(h.sim.helpers.pack.spawn({ enemyId: 'reaver_pirate', swarm: true, x: 235, z: 63 }));
    h.cast('Digit2', 150, 0);
    h.sim.runTicks(36);
    assert.ok(body.VX[0] > 75 && body.TUMBLE[0] > 0 && body.BURN[0] > 0 && body.CREDIT[0] > 0);
    assert.equal(h.pairs.length, 0);
    h.sim.runTicks(24);
    assert.notEqual(mark.GEN[0], firstLife);
    assert.equal(rewardCount(h), paired ? 2 : 1);
    assert.equal(h.deaths.filter(d => d.how === 'thrown' && d.credited).length, 1);
    if (paired) {
      burnsOnce(h, 2);
      assert.ok(h.pairs[0].x > 170 && h.pairs[0].x < 210);
    } else {
      assert.equal(h.pairs.length + h.blasts.length, 0);
      assert.equal(body.BURN[2], 0);
    }
  });
}
