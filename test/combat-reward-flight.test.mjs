import assert from 'node:assert/strict';
import test from 'node:test';
import { Scene } from 'three';
import { CombatRewardFlight, REWARD_FLECK_LIMIT } from '../src/render/combat/combatRewardFlight.js';

const paid = { playerId: 7, wallet: 'run', credits: 35, xp: 4, tier: 2, count: 1,
  victimId: 98, pos: { x: 90, y: 2, z: -40 }, vel: { x: 70, z: 50 } };

function rig() {
  const player = { id: 7, pos: { x: -20, z: 21 }, radius: 12, alive: true };
  const state = { playerId: 7, entities: new Map([[7, player]]), settings: {}, mode: 'flight' };
  const scene = new Scene(), origin = { x: 0, z: 0 }, receipts = [];
  const fx = new CombatRewardFlight(scene, (x, z, out) => {
    out.x = x - origin.x; out.z = z - origin.z;
  }, p => receipts.push(p));
  return { scene, player, state, fx, origin, receipts };
}

test('one moving reward fan leaves the blast, homes into the new rendered hull after a rebase and seats once', () => {
  const { fx, player, receipts, origin, state, scene } = rig();
  fx.burst(paid, state);
  fx.update(.21, state);
  assert.ok(fx.count >= 4);
  assert.equal(scene.children.length, 1);
  assert.ok(fx.mesh.visible && fx.mesh.geometry.drawRange.count > 0);
  const vertices = fx.mesh.geometry.attributes.position;
  const centre = () => [(vertices.getX(0) + vertices.getX(3)) / 2, (vertices.getZ(0) + vertices.getZ(3)) / 2];
  const [x, z] = centre();
  assert.ok(Math.hypot(x - paid.pos.x, z - paid.pos.z) > 10);
  assert.deepEqual(receipts, []);
  origin.x = 2048;
  origin.z = -2048;
  player.pos = { x: -65, z: -44 };
  fx.update(.448, state);
  const [lastX, lastZ] = centre();
  assert.ok(Math.hypot(lastX + origin.x - player.pos.x, lastZ + origin.z - player.pos.z) < 3);
  fx.update(.026, state);
  assert.deepEqual(receipts, [paid]);
  fx.update(.65, state);
  assert.equal(receipts.length, 1);
  assert.equal(fx.mesh.visible, false);
  assert.equal(fx.mesh.geometry.drawRange.count, 0);
  assert.equal(state.entities.size, 1);
  fx.dispose();
  assert.equal(scene.children.length, 0);
});

test('overflow preserves settled amounts, and a boundary cannot carry a pending fan into a new run', () => {
  const { fx, state, receipts, scene } = rig();
  fx.burst({ ...paid, playerId: 99 }, state);
  fx.burst({ ...paid, credits: 0, xp: 0 }, state);
  fx.burst({ ...paid, pos: null }, state);
  assert.equal(fx.count, 0);
  for (let i = 0; i < 35; i++) fx.burst(paid, state);
  fx.update(.18, state);
  assert.equal(fx.count, REWARD_FLECK_LIMIT);
  assert.equal(fx.mesh.geometry.drawRange.count, fx.mesh.geometry.index.count);
  assert.equal(scene.children.length, 1);
  fx.update(1.3, state);
  assert.equal(receipts.length, 35);
  state.settings.video = { motionReduce: true, flashReduce: true };
  fx.burst({ ...paid, credits: 0, xp: 7 }, state);
  fx.update(.4, state);
  assert.equal(fx.count, 2);
  assert.ok(fx.mesh.visible && fx.mesh.geometry.attributes.position.array.every(Number.isFinite));
  fx.clear();
  fx.update(1, state);
  assert.equal(fx.count, 0);
  assert.equal(receipts.length, 35);
  fx.dispose();
});
