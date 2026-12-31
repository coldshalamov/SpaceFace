import test from 'node:test';
import assert from 'node:assert/strict';
import { readKickStamp } from '../src/combat/impulseKernel.js';
import * as L from '../src/core/battle/battleLayout.js';
import { boxFight, KNOCK, MIND } from './helpers/swarmBoxFight.mjs';

const pair = [KNOCK, MIND];
const hits = h => h.pairs.filter(p => p.id === 'strike');
const lifeAt = (state, slot) => [...state.entities.values()].find(e => e.data?.lightRow?.slot === slot);

// A promoted Wasp receives a higher entity id than a standing full Reaver. In reverse
// id order the newly stamped victim used to pass STRIKE straight back in the same solve.
for (const row of [false, true]) {
  test(`STRIKE goes one way from a boxed Wasp to a ${row ? 'Blood' : 'full'} Reaver`, async t => {
    for (const [seed, cards] of [[7, []], [7, [KNOCK]], [18, [MIND]], [7, pair]]) {
      const h = await boxFight(t, seed, cards), { sim, state } = h;
      h.spawn(122, 0);
      const full = row ? null : h.fullEnemy('reaver_pirate', 205, 0);
      if (row) assert.ok(sim.helpers.pack.spawn({ enemyId: 'reaver_pirate', swarm: true, x: 205, z: 0 }));
      sim.step();
      h.fling({ x: 122, z: 0 }, 260, 0);
      const ball = lifeAt(state, 0);
      assert.ok(ball.vel.x > 370 && ball.data.thrownByPlayerUntil > state.simTime);
      sim.runTicks(15);
      const target = full || lifeAt(state, 1);
      assert.equal(hits(h).length, cards === pair ? 1 : 0);
      assert.notEqual(readKickStamp(ball, state)?.kickHops, 1);
      if (cards === pair) {
        const kick = readKickStamp(target, state);
        assert.equal(kick.kickHops, 1);
        assert.ok(target.vel.x > 245 && target.data.thrownByPlayerUntil > state.simTime);
        assert.ok(kick.impulse.x > 0);
        assert.ok(target.alive && target.hull > 0);
        if (row) assert.equal(h.deaths.length, 0, 'the overlap after promotion is still the first contact');
      } else assert.ok(!target?.data?.thrownByPlayerUntil);
    }
  });
}

test('a glancing box throw relays three real Wasp wrecks and the fourth hit only pays for its kill', async t => {
  const h = await boxFight(t, 7, pair), { sim, state } = h;
  const ball = h.fullWasp(122, 0);
  h.spawn(205, 17);
  sim.step();
  h.fling(ball.pos, 260, 0);
  const lives = new Set();
  for (let depth = 1; depth <= 3; depth++) {
    for (let i = 0; i < 25 && hits(h).length < depth; i++) sim.step();
    assert.equal(hits(h).length, depth);
    sim.runTicks(3);
    const piece = [...state.entities.values()].find(e => readKickStamp(e, state)?.kickHops === depth);
    assert.equal(piece?.type, 'wreck');
    assert.ok(piece.data.thrownByPlayerUntil > state.simTime);
    lives.add(piece.id);
    assert.equal(lives.size, depth);
    const { pos, vel } = piece, speed = Math.hypot(vel.x, vel.z);
    assert.ok(speed > 200 && vel.z > 120);
    // Feed the next live Wasp down this piece's actual flight path, off the box thrower's lane.
    h.spawn(pos.x + vel.x / speed * 70, pos.z + vel.z / speed * 70);
  }
  sim.runTicks(40);
  assert.equal(hits(h).length, 3);
  assert.equal(new Set(h.deaths.map(d => d.key)).size, 4);
  assert.deepEqual(h.deaths.map(d => [d.credited, d.how]), Array(4).fill([true, 'thrown']));
  assert.equal(h.awards.reduce((n, a) => n + a.killReward.count, 0), 4);
});

test('STRIKE cannot launch a crash-warded Wasp through its ward or claim a clean miss', async t => {
  for (const ward of [true, false]) {
    const h = await boxFight(t, 7, pair), { sim } = h;
    const ball = h.fullWasp(122, 0);
    h.spawn(205, ward ? 0 : 88);
    sim.step();
    const table = sim.helpers.lightTable();
    if (ward) table.world.mark.WARD[0] |= 1 << L.C_CRASH;
    h.fling(ball.pos, 260, 0);
    sim.runTicks(18);
    assert.equal(hits(h).length, 0);
    assert.equal(h.deaths.length, 0);
    assert.equal(h.awards.length, 0);
    assert.equal(lifeAt(h.state, 0), undefined);
  }
});
