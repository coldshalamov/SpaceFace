import assert from 'node:assert/strict';
import test from 'node:test';
import { PerspectiveCamera, Scene, Vector3 } from 'three';
import { killRewardOrigin } from '../src/combat/killPayout.js';
import { CombatRewardFlight, REWARD_FLECK_LIMIT } from '../src/render/combat/combatRewardFlight.js';
import { beginFrameRecord } from '../src/render/presentedFrameRecord.js';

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

test('long catches keep a short wake behind distinct run and credit rims in both views', t => {
  for (const viewMix of [0, 1]) {
    const { fx, state } = rig();
    t.after(() => fx.dispose());
    const camera = new PerspectiveCamera(50, 16 / 9, .1, 3000);
    camera.position.set(0, viewMix ? 65 : 260, viewMix ? 250 : 1);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld(true);
    state.camera = { viewMix };
    state.render = { camera, viewport: { height: 900 } };
    fx.burst(paid, state);
    const firstCredit = fx.count;
    fx.burst({ ...paid, wallet: 'adventure' }, state);
    fx.update(.5, state);
    const { position, color } = fx.mesh.geometry.attributes;
    const stride = position.count / REWARD_FLECK_LIMIT;
    const vertex = i => new Vector3().fromBufferAttribute(position, i);
    assert.equal(fx.mesh.geometry.drawRange.count, fx.count * fx.indices);
    for (let i = 0; i < fx.count; i++) {
      const base = i * stride;
      const centre = vertex(base).lerp(vertex(base + 3), .5);
      const diameter = vertex(base + 1).distanceTo(vertex(base + 4));
      const tip = vertex(base + stride - 1);
      assert.ok(tip.distanceTo(centre) <= 2 * diameter, 'wake stays within two rim diameters');
      if (i !== 0 && i !== firstCredit) assert.ok(tip.distanceTo(centre) <= diameter, 'short trace on small change');
      assert.equal(color.getY(base) > color.getX(base), i < firstCredit);
    }
    fx.update(.085, state);
    const view = camera.getWorldDirection(new Vector3());
    for (let i = 0; i < fx.count; i++) {
      const base = i * stride;
      const edge = k => vertex(base + k).sub(vertex(base));
      assert.ok(Math.abs(edge(1).cross(edge(2)).normalize().dot(view)) > .7, 'every incoming rim opens to the eye');
    }
  }
});

test('a recycled pilot slot cannot attract the previous life’s cash or announce its arrival', t => {
  for (const immediate of [false, true]) {
    const { fx, state, player, receipts } = rig();
    t.after(() => fx.dispose());
    player.occupantGeneration = 3;
    fx.burst(paid, state);
    fx.update(.24, state);
    player.occupantGeneration++;
    const next = { ...paid, victimId: 104 };
    if (immediate) fx.burst(next, state);
    fx.update(1, state);
    assert.deepEqual(receipts, immediate ? [next] : []);
    assert.equal(fx.count, 0);
    assert.equal(fx.mesh.visible, false);
  }
});

test('the last facet follows the displayed pilot through a dive and lands once even at zero height', t => {
  const { fx, player, state, receipts } = rig();
  t.after(() => fx.dispose());
  state.render = {};
  player.pos.y = 45;
  const pose = { valid: true, x: 20, y: -40, z: 7, rot: 0 };
  const fence = { presentedPose: (id, out) => id === player.id ? Object.assign(out, pose) : null };
  const vertices = fx.mesh.geometry.attributes.position;
  for (const y of [-40, 0]) {
    const before = receipts.length;
    fx.burst(paid, state);
    pose.y = 45;
    beginFrameRecord(state, .5, fence);
    fx.update(.21, state);
    pose.y = y;
    beginFrameRecord(state, .5, fence);
    fx.update(.449, state);
    const centreY = (vertices.getY(0) + vertices.getY(3)) / 2;
    assert.ok(Math.abs(centreY - (y + player.radius * .21)) < .5);
    assert.equal(receipts.length, before);
    fx.update(.6, state);
    assert.equal(receipts.length, before + 1);
    assert.equal(receipts[before], paid);
    assert.equal(fx.count, 0);
  }
});

test('drift preserves kill height and offscreen bursts catch up without drawing a frame outside view', t => {
  const { fx, player, state, receipts } = rig();
  t.after(() => fx.dispose());
  const camera = new PerspectiveCamera(50, 16 / 9, .1, 3000);
  camera.position.set(0, 146, 200);
  camera.lookAt(0, 20, 0);
  camera.updateMatrixWorld(true);
  state.render = { camera, viewport: { height: 900 }, frameRecord: { fallbackAlpha: .5 } };
  player.prevPos = { x: -20, y: -20, z: 21 };
  player.pos.y = 60;
  const enemy = { id: 10, pos: { x: 710, y: 6, z: -40 }, vel: { x: 0, y: -70, z: 0 } };
  const receipt = { ...paid, ...killRewardOrigin(enemy, enemy.pos, 1, 2) };
  enemy.vel.y = 120;
  fx.burst(receipt, state);
  fx.update(.18, state);
  assert.equal(fx.target.y, 20 + player.radius * .21);
  assert.ok(fx.flecks[0].vy < 0 && fx.count > 0);
  assert.equal(fx.mesh.geometry.drawRange.count, 0);
  assert.equal(fx.mesh.visible, false);
  fx.update(.44, state);
  assert.ok(fx.mesh.visible && fx.mesh.geometry.drawRange.count > 0);
  assert.equal(receipts.length, 0);
  fx.update(.25, state);
  assert.deepEqual(receipts, [receipt]);
});

test('the last flight reels in during the round break even with a short slow-motion tail', () => {
  const { fx, state, receipts } = rig();
  state.run = { kind: 'survival', phase: 'cleanup' };
  fx.burst(paid, state);
  fx.update(0, state);
  assert.equal(fx.flecks[0].age, 0);
  for (let i = 0; i < 10; i++) fx.update(.02, state);
  assert.deepEqual(receipts, [paid]);
  assert.equal(fx.count, 0);
  fx.dispose();
});

test('a whole Swarm wave can pay together before the upgrade deck opens', () => {
  const { fx, state, receipts } = rig();
  for (let i = 0; i < 12; i++) fx.burst({ ...paid, tier: i ? 1 : 4, count: 3, victimId: i }, state);
  assert.ok(fx.count < REWARD_FLECK_LIMIT);
  fx.update(.17, state);
  assert.equal(receipts.length, 0);
  assert.equal(fx.flecks.filter(f => f.receipt).length, 12);
  fx.update(.62, state);
  assert.equal(fx.count, 0);
  assert.equal(new Set(receipts.map(p => p.victimId)).size, 12);
  fx.dispose();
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

test('the richer the kill the more pieces fly, and never more than the pool draws', () => {
  const { fx, state } = rig();
  const pieces = (p) => { fx.clear(); fx.burst({ ...paid, ...p }, state); return fx.count; };
  const small = [10, 25, 100, 400].map((credits) => pieces({ tier: 1, credits }));
  assert.deepEqual(small, [...small].sort((a, b) => a - b));
  assert.equal(small[0], 6, 'a first-round kill looks as it did');
  assert.ok(small[3] >= small[0] + 4);
  assert.ok(pieces({ tier: 4, credits: 4000 }) > pieces({ tier: 4, credits: 300 }));
  assert.ok(pieces({ tier: 4, credits: 1e9 }) <= 18);
  assert.equal(pieces({ tier: 1, credits: 400, wallet: 'adventure' }), 6, 'Adventure money is unchanged');
  state.settings.video = { motionReduce: true };
  assert.equal(pieces({ tier: 4, credits: 4000 }), 2);
  fx.dispose();
});

test('a champion that dies in a full sky still bursts, and nobody\'s payment is lost for it', () => {
  const { fx, state, receipts } = rig();
  for (let i = 0; i < 40; i++) fx.burst({ ...paid, victimId: i }, state);
  assert.equal(fx.count, REWARD_FLECK_LIMIT);
  assert.deepEqual(receipts, [], 'every kill in the crowd is in the air');
  fx.update(.2, state);
  const champion = { ...paid, victimId: 'champion', tier: 4, credits: 1500, pos: { x: 300, y: 0, z: 300 } };
  fx.burst(champion, state);
  assert.equal(fx.count, REWARD_FLECK_LIMIT, 'and it costs no more to draw');
  assert.ok(fx.flecks.filter(f => f.x === 300).length >= 8);
  fx.update(1.3, state);
  assert.equal(fx.count, 0);
  assert.equal(new Set(receipts.map(p => p.victimId)).size, 41);
  assert.equal(receipts.length, 41);
  // Past the point where every piece carries a payment, the amount still arrives at once.
  for (let i = 0; i < REWARD_FLECK_LIMIT + 3; i++) fx.burst({ ...paid, victimId: `b${i}` }, state);
  assert.equal(receipts.length, 41 + 3);
  fx.dispose();
});
