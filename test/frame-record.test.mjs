import test from 'node:test';
import assert from 'node:assert/strict';
import { beginFrameRecord, sealFrameRecord, frameRecordOf, presentedAlpha } from '../src/render/presentedFrameRecord.js';

function makeState() {
  return { entities: new Map([[7, { id: 7, alive: true, pos: { x: 10, z: 20 }, prevPos: { x: 0, z: 0 }, rot: 1, prevRot: 1 }],
    [8, { id: 8, alive: false, pos: { x: 1, z: 1 } }]]), render: {} };
}

test('the frame record carries the fence alpha the hulls and the camera share', () => {
  const state = makeState();
  const rec = beginFrameRecord(state, 0.25, { sequence: 9, presentedTimeS: 3.5 }, 1 / 60, 1 / 144);
  assert.equal(state.render.frameRecord, rec);
  assert.equal(presentedAlpha(state), 0.25);
  assert.equal(rec.sequence, 9);
  assert.equal(rec.display.presentedTimeS, 3.5);
  assert.equal(rec.cameraSolved, false);
  sealFrameRecord(state, { position: { x: 4, z: 5 } });
  assert.equal(rec.cameraSolved, true);
  assert.equal(rec.camX, 4);
  const again = beginFrameRecord(state, 2, null, NaN, NaN);
  assert.equal(again, rec, 'one object is reused every frame');
  assert.equal(presentedAlpha(state), 1, 'alpha is clamped');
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
  const actor = state.entities.get(7);
  actor.prevPos.y = -10;
  actor.pos.y = 34;
  assert.equal(rec.presented(7, { y: 0 }).y, 12, 'a projected marker interpolates altitude on the same bracket as XZ');
  assert.equal(rec.presented(8, out), null);
  assert.equal(rec.presented(99, out), null);
  assert.ok(frameRecordOf(state) === rec);
});

test('a near gate transfer discards the outgoing pose until the new sector pack lands', () => {
  const state = makeState();
  state.world = { currentSectorId: 'a', enterSerial: 3, frameOrigin: { x: 1, z: 2 } };
  const pack = { poseEpoch: 8 };
  const fence = { newestSnapshot: () => pack };
  const next = () => beginFrameRecord(state, 0.25, fence, 1 / 60, 1 / 60);
  const player = state.entities.get(7);
  const station = { ...player, id: 19, type: 'station', pos: { x: 39, z: 12 } };
  state.entities.set(station.id, station);
  next();
  Object.assign(state.world, { currentSectorId: 'b', enterSerial: 4, frameOrigin: { x: 30, z: 6 } });
  player.prevRot = 0;
  for (let frame = 0; frame < 2; frame++) {
    const rec = next();
    assert.deepEqual(rec.presented(7, {}), { x: 10, z: 20, rot: 1 });
    assert.equal(rec.presented(19, {}).x, 39);
    assert.deepEqual(rec.origin, state.world.frameOrigin);
  }
  pack.poseEpoch++;
  player.prevPos = player.pos;
  player.pos = { x: 14, z: 24 };
  assert.equal(next().presented(7, {}).x, 11, 'forward motion resumes on the new bracket');
});
