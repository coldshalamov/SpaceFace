import test from 'node:test';
import assert from 'node:assert/strict';
import { createLightPacks } from '../../src/systems/lightPacks.js';
import { LIGHT_PACK as P } from '../../src/data/lightPacks.js';
import { DT, L, open, room, spawn } from './sim.mjs';

function retreat(x, z) {
  const world = room(open(), { at: [0, 0] });
  const { body, mark } = world;
  const state = { simTime: 0, playerId: 1, entities: new Map([[1, { pos: { x: 0, z: 0 } }]]) };
  const packs = createLightPacks({ state, kinds: () => ({ meta: [] }) });
  const table = { world, x: i => body.X[i], z: i => body.Z[i], free: i => world.call.free(i) };
  const born = (atX = x) => {
    const i = spawn(world, atX, z);
    packs.born(i, mark.GEN[i], { packId: 'finished', n: 0 });
    return i;
  };
  const slot = born();
  const steer = () => {
    state.simTime += DT;
    world.call.begin();
    packs.steer(table, []);
  };
  return { world, packs, slot, born, steer };
}

test('a retreating raider backs out between two ships and flies off screen before removal', () => {
  // r7_raid, relative to the pilot. The two parked ships leave less than a raider's width between them.
  const { world: w, slot: i, steer, packs } = retreat(-303.53, 762.15);
  w.h[L.H_ON] = 3;
  w.out.O_X.set([-328.42, -279.91], 1);
  w.out.O_Z.set([785.41, 784.07], 1);
  w.out.O_R.fill(22, 1, 3);
  w.out.O_KIND.fill(2, 1, 3);
  w.out.O_INVM.fill(1 / 60, 1, 3);
  let reversed = false;
  for (let tick = 0; tick < 20 / DT; tick++) {
    const x = w.body.X[i], z = w.body.Z[i];
    steer();
    if (Math.hypot(x, z) > P.goneWu) {
      assert.equal(w.mark.CLASS[i], 0);
      assert.equal(packs.active, false);
      assert.ok(reversed, 'the blocked raider changed course');
      return;
    }
    assert.equal(w.mark.CLASS[i], L.ENEMY);
    assert.ok(w.mark.FLAGS[i] & L.FLAG_NOSTEER);
    if (x * w.body.VX[i] + z * w.body.VZ[i] < 0) reversed = true;
    if (tick === 30) assert.ok(reversed, 'the blocked raider responded within half a second');
    w.call.grid(); w.call.collide(); w.call.move();
    w.drain(() => {});
  }
  assert.fail('raider stayed wedged between ships');
});

test('a stalled row is never retired by time and the next occupant flies straight away', () => {
  const { world: w, slot: i, steer, born } = retreat(P.goneWu, 0);
  // Hold the row in place, even through retries, then reuse its slot mid-turn.
  for (let tick = 0; tick < 21 / DT; tick++) steer();
  assert.equal(w.mark.CLASS[i], L.ENEMY);
  for (let tick = 0; tick < 1 / DT && w.body.VX[i] >= 0; tick++) steer();
  assert.ok(w.body.VX[i] < 0, 'a stationary row tries to back out');
  w.call.free(i);
  assert.equal(born(500), i);
  for (let tick = 0; tick < 1 / DT; tick++) {
    steer();
    assert.equal(w.body.VX[i], P.leaveSpeed);
    assert.equal(w.body.VZ[i], 0);
    assert.ok(w.mark.FLAGS[i] & L.FLAG_NOSTEER);
    w.call.move();
  }
});

test('the Rope owns a captured row and releasing it drops the interrupted escape turn', () => {
  const { world: w, slot: i, steer } = retreat(600, 0);
  for (let tick = 0; tick < 0.55 / DT; tick++) steer();
  assert.equal(Math.abs(w.body.VZ[i]), P.leaveSpeed, 'the blocked row was sidestepping');
  w.mark.CLASS[i] = L.HELD;
  w.body.VZ[i] = 17;
  steer();
  assert.equal(w.body.VZ[i], 17);
  w.mark.CLASS[i] = L.ENEMY;
  steer();
  assert.equal(w.body.VX[i], P.leaveSpeed);
  assert.equal(w.body.VZ[i], 0);
});
