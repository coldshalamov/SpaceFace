import test from 'node:test';
import assert from 'node:assert/strict';
import { beginWorldFrame, resetWorldFrame } from '../src/render/worldFrame.js';
import { applySnapshotPoseToMesh } from '../src/render/snapshotFence.js';
import { createPresentationWorld } from '../src/render/presentationWorld.js';
import { displayFixture } from './helpers/displaySample.mjs';

const dt = 1 / 60;
const boat = (x, rot = 0, life = 3) => ({
  id: 7, type: 'ship', alive: true, occupantGeneration: life, pos: { x, y: 0, z: -x }, rot,
});

test('a selected pair holds at the last commit across a stall, relocation or sector transfer', () => {
  const { display, publish } = displayFixture();
  publish([boat(0)], 0);
  publish([boat(20)], 2 * dt);
  assert.equal(display.sample(dt), 0.5);
  assert.equal(display.presentedPose(7).x, 10);
  for (const t of [3, 9, 120]) {
    display.sample(t * dt);
    assert.equal(display.presentedPose(7).x, 20);
    assert.equal(display.presentedTimeS, 2 * dt);
  }
  publish([boat(21)], 3 * dt, 2);
  display.sample(2.5 * dt);
  assert.equal(display.presentedPose(7).x, 21, 'an old sector is never an interpolation source');
  publish([boat(1000)], 4 * dt, 2);
  display.sample(3.5 * dt);
  assert.equal(display.presentedPose(7).x, 1000);
});

test('a socket awaiting its mesh uses the same height, attitude and sample time as the admitted body', () => {
  const { display, publish, world } = displayFixture(createPresentationWorld({ capacity: 32 }));
  const a = boat(0), b = boat(12);
  a.pos.y = -5; a.pitch = 0; a.bank = 0;
  b.pos.y = 35; b.pitch = .5; b.bank = -1;
  publish([a], 0);
  publish([b], 2 * dt);
  display.sample(dt);
  assert.ok(!(world.getSlotForEntityId(7) >= 0));
  const out = { y: 91, pitch: 1, bank: 1 };
  assert.equal(display.presentedPose(7, out, -1, .25, undefined, 3), out);
  assert.deepEqual([out.x, out.y, out.z, out.pitch, out.bank], [3, 5, -3, .125, -.25]);
  assert.equal(display.presentedPose(7, out, -1, .25, undefined, 4), null);
});

test('mesh, anchor and camera share the short angular path through a wrap', () => {
  const { display, publish } = displayFixture();
  publish([boat(0, Math.PI - 0.1)], dt);
  publish([boat(1, -Math.PI + 0.1)], 2 * dt);
  const alpha = display.sample(1.5 * dt);
  const mesh = { position: {}, rotation: {} };
  assert.equal(applySnapshotPoseToMesh(mesh, display, 7, null, alpha), true);
  const pose = display.presentedPose(7);
  assert.equal(mesh.position.x, pose.x);
  assert.equal(mesh.rotation.y, -pose.rot);
  assert.ok(Math.abs(pose.rot - Math.PI) < 1e-8);
});

test('a reused slot is dark until the replacement has its own publication', () => {
  const { world, display, publish } = displayFixture();
  publish([boat(3)]);
  const old = world.handleForEntityId(7);
  world.retire(7);
  const next = world.allocateEntity(boat(8, 0, 4));
  assert.equal(next.slot, old.slot);
  const mesh = { position: { x: 6 }, rotation: {} };
  assert.equal(applySnapshotPoseToMesh(mesh, display, 7, null, 1, next.slot, next.generation), false);
  assert.equal(mesh.position.x, 6);
  publish([boat(8, 0, 4)]);
  display.sample(dt / 2);
  assert.equal(applySnapshotPoseToMesh(mesh, display, 7, null, display.pair.alpha, next.slot, next.generation), true);
  assert.equal(mesh.position.x, 8);
});

test('telekinesis time dilation never borrows an uncommitted step', () => {
  resetWorldFrame();
  const { display, publish, reader } = displayFixture();
  const history = {};
  let done = 0, last = 0, phase = 0;
  publish([boat(0)], 0);
  for (let frame = 1; frame <= 360; frame++) {
    const rate = frame <= 180 ? 0.1 : 1;
    const now = 1000 * frame / 120;
    phase += rate / 120;
    if (phase >= dt - 1e-12) {
      phase -= dt;
      done++;
      publish([boat(done)], done * dt, 1, rate);
    }
    const record = beginWorldFrame({ frame, wallNowMs: now, wallDt: 1 / 120,
      history: reader.readFrameTicks(history) });
    display.sample(record.gameT, record.bracket);
    const x = display.presentedPose(7).x;
    assert.ok(x >= last - 1e-8 && x <= done);
    last = x;
  }
  assert.ok(last > 90);
});
