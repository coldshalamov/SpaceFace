import test from 'node:test';
import assert from 'node:assert/strict';
import { boxFight, KNOCK, MIND, REEL } from './helpers/swarmBoxFight.mjs';

const flail = [REEL, MIND], both = [KNOCK, MIND, REEL];

async function catchShip(t, seed, cards, row, enemyId = 'wasp_swarmer') {
  const h = await boxFight(t, seed, cards), { sim, state } = h;
  if (row) assert.ok(sim.helpers.pack.spawn({ enemyId, swarm: true, x: 150, z: 0 }));
  else h.fullEnemy(enemyId, 150, 0);
  const ball = h.catchAt(150, 0);
  assert.equal(ball.type, 'ship');
  sim.runTicks(48); // let the live winch settle before the right-drag
  const attachment = state.player.tether.attachmentId;
  assert.ok(attachment && state.player.tether.active && state.player.tether.targetId === ball.id);
  assert.ok(!state.haul?.coreId, 'a single catch is not a compound haul');
  const released = [], refused = [];
  sim.bus.on('tether:released', e => released.push(e.targetId));
  sim.bus.on('telekinesis:refused', e => refused.push(e.reason));
  return Object.assign(h, { ball, attachment, released, refused });
}

for (const row of [true, false]) {
  const kind = row ? 'Blood' : 'full';

  test(`only FLAIL retains a boxed ${kind} Wasp or armed Reaver and F still cuts it`, async t => {
    for (const [seed, cards, enemy] of [[7, []], [18, [MIND]], [9, [REEL]], [9, flail], [9, flail, 'reaver_pirate']]) {
      const h = await catchShip(t, seed, cards, row, enemy);
      const { sim, state, ball, released } = h;
      h.fling(ball.pos);
      assert.ok(ball.vel.z > (enemy ? 100 : 370) && ball.data.thrownByPlayerUntil > state.simTime);
      assert.equal(state.player.tether.active, cards === flail);
      assert.deepEqual(h.pairs.map(p => p.id), cards === flail ? ['flail'] : []);
      if (cards === flail) {
        assert.equal(state.player.tether.attachmentId, h.attachment);
        assert.equal(released.length, 0);
        h.down('KeyF');
        sim.step();
        assert.equal(state.player.tether.active, false);
      }
      assert.deepEqual(released, [ball.id]);
      sim.runTicks(15);
      assert.ok(ball.alive && ball.pos.z > (enemy ? 24 : 91));
      assert.equal(state.player.tether.active, false);
    }
  });

  test(`steer a caught ${kind} Wasp through two ships with STRIKE + FLAIL, or turn wide of the second`, async t => {
    for (const turn of ['KeyA', 'KeyD']) {
      const h = await catchShip(t, 7, both, row), { sim, state, ball } = h;
      const spawn = row ? h.spawn : h.fullWasp;
      h.fling(ball.pos);
      const outgoingSpeed = ball.vel.z;
      h.down('KeyW');
      h.down(turn);
      // Clip the outside edge on the way out. A second ship enters the return lane.
      spawn(row ? 130 : 134, 65);
      sim.runTicks(17);
      assert.deepEqual(h.pairs.map(p => p.id), ['flail', 'strike']);
      assert.ok(h.pairs[1].x > 125 && ball.vel.x < -outgoingSpeed / 4);
      spawn(32, 111);
      sim.runTicks(30);
      const back = turn === 'KeyA';
      assert.deepEqual(h.pairs.map(p => p.id), back ? ['flail', 'strike', 'strike'] : ['flail', 'strike']);
      if (back) assert.ok(h.pairs[2].x < 40 && h.pairs[2].z > 98);
      if (row) assert.deepEqual(h.deaths.map(d => d.how), back ? ['thrown', 'thrown'] : ['thrown']);
      else assert.equal(h.hits.filter(([id]) => id !== ball.id).length, back ? 2 : 1);
      assert.equal(state.player.tether.attachmentId, h.attachment);
      assert.equal(state.player.tether.targetId, ball.id);
      assert.ok(ball.alive && !h.released.length);
      assert.ok(!h.hits.some(([id]) => id === h.player.id));
    }
  });
}

test('queued aim, cancel, blocked exit and empty box leave the line in the player’s hand', async t => {
  for (const reason of ['cancel', 'blocked', 'empty']) {
    const h = await catchShip(t, 7, [], true), { sim, state, ball } = h;
    const { x, z } = ball.pos;
    if (reason === 'blocked') h.fullWasp(h.player.pos.x - 30, h.player.pos.z);
    if (reason === 'empty') h.box(162, 65);
    else h.box(x, z);
    assert.equal(state.player.telekinesis.phase, 'aim');
    assert.equal(state.player.tether.attachmentId, h.attachment);
    if (reason === 'cancel') h.down('Backspace');
    else {
      h.mouse(0, true, x, z);
      assert.equal(state.player.tether.attachmentId, h.attachment);
      h.mouse(0, false, x - 240, z);
    }
    sim.step();
    assert.deepEqual(h.refused, reason === 'blocked' ? ['blocked_exit'] : []);
    assert.equal(state.player.telekinesis.phase, 'idle');
    assert.equal(state.player.tether.attachmentId, h.attachment);
    assert.ok(!ball.data.thrownByPlayerUntil && !h.pairs.length && !h.released.length);
  }
});

test('only the accepted member releases the line, including one cut when F and the throw coincide', async t => {
  for (const action of ['unrelated', 'both', 'cut']) {
    const h = await catchShip(t, 7, [], true), { state, sim, ball } = h;
    const { x, z } = ball.pos;
    const other = h.fullWasp(162, 65);
    if (action !== 'unrelated') h.box(x, z);
    h.box(162, 65);
    h.mouse(0, true, x, z);
    if (action === 'cut') h.down('KeyF');
    h.mouse(0, false, x, z + 240);
    sim.step();
    assert.ok(other.data.thrownByPlayerUntil > state.simTime);
    assert.equal(!!ball.data.thrownByPlayerUntil, action !== 'unrelated');
    assert.equal(state.player.tether.active, action === 'unrelated');
    assert.deepEqual(h.released, action === 'unrelated' ? [] : [ball.id]);
    assert.deepEqual(h.pairs, []);
  }
});
