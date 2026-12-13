import assert from 'node:assert/strict';
import test from 'node:test';
import { handsFlight } from './helpers/handsFlight.mjs';

import { isTouchPointer, flightPointerDescriptor } from '../src/core/inputCapture.js';

test('a cast follows deliberate movement, never steering, echoes or a held stick', (t) => {
  const { host, state, step, pad, key } = handsFlight(t);
  const point = x => host.ingestLaneDomEvent(flightPointerDescriptor({
    type: 'mousemove', clientX: x, clientY: 200,
  }, null, state));
  pad(); point(100); step();
  assert.equal(state.input.aimWorld.x, 80);
  pad([], [0.8, 0, 0.025, -0.02]); step();
  assert.equal(state.input.aimWorld.x, 80);
  pad([], [0.8, 0, 0, -1]); step();
  const aimed = state.input.aimWorld.z;
  assert.ok(aimed > 0);
  point(101); key(true, 1000, 'KeyW'); step();
  assert.equal(state.input.aimWorld.z, aimed);
  key(true, 1010); key(false, 1018);
  assert.equal(step().tetherCut, true);
  assert.equal(state.input.aimWorld.z, aimed, 'the Line used the stick while the keys drove');
  point(120); step(); step();
  assert.equal(state.input.aimWorld.x, 80, 'a parked stick cannot take it back');
  assert.equal(isTouchPointer({ pointerType: 'touch' }), true);
  assert.equal(isTouchPointer({ sourceCapabilities: { firesTouchEvents: true } }), true);
});
