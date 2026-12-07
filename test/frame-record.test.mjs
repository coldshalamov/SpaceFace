import test from 'node:test';
import assert from 'node:assert/strict';
import { beginFrameRecord, sealFrameRecord, frameRecordOf } from '../src/render/presentedFrameRecord.js';

function makeState() {
  return { entities: new Map([[7, { id: 7, alive: true, pos: { x: 10, z: 20 }, prevPos: { x: 0, z: 0 }, rot: 1, prevRot: 1 }],
    [8, { id: 8, alive: false, pos: { x: 1, z: 1 } }]]), render: {} };
}

test('the frame record carries the fence alpha the hulls and the camera share', () => {
  const state = makeState();
  const rec = beginFrameRecord(state, 0.25, { sequence: 9, presentedTimeS: 3.5 }, 1 / 60, 1 / 144);
  assert.equal(state.render.frameRecord, rec);
  assert.equal(rec.alpha, 0.25);
  assert.equal(rec.sequence, 9);
  assert.equal(rec.presentedTimeS, 3.5);
  assert.equal(rec.cameraSolved, false);
  sealFrameRecord(state, { position: { x: 4, z: 5 } });
  assert.equal(rec.cameraSolved, true);
  assert.equal(rec.camX, 4);
  const again = beginFrameRecord(state, 2, null, NaN, NaN);
  assert.equal(again, rec, 'one object is reused every frame');
  assert.equal(rec.alpha, 1, 'alpha is clamped');
  assert.equal(rec.frame, 2);
  assert.equal(rec.cameraSolved, false);
});

test('presented(id,out) reads the drawn position at the record alpha and drops dead bodies', () => {
  const state = makeState();
  const rec = beginFrameRecord(state, 0.5, null, 0, 0);
  const out = { x: 0, z: 0, rot: 0 };
  assert.equal(rec.presented(7, out), out);
  assert.equal(out.x, 5);
  assert.equal(out.z, 10);
  assert.equal(rec.presented(8, out), null);
  assert.equal(rec.presented(99, out), null);
  assert.ok(frameRecordOf(state) === rec);
});
