import assert from 'node:assert/strict';
import test from 'node:test';
import { handsFlight } from './helpers/handsFlight.mjs';

test('losing a pad mid-reel neither throws nor steals a held thrust key or a keyboard tap', (t) => {
  const { host, key, pad, step, state } = handsFlight(t);
  pad(); step();
  pad([6]);
  for (let i = 0; i < 15; i++) step();
  assert.equal(step().massline.lineControl, true);
  key(true, 1000, 'KeyW');
  pad([], undefined, null);
  assert.ok(!step().throwTap);
  assert.equal(state.input.moveZ, 1);
  assert.equal(host.movementSource, 'keyboard');
  pad([7], undefined, 'other'); step(); step();
  assert.ok(!state.input.fire);
  pad([], undefined, 'other'); step();
  pad([7], undefined, 'other'); step();
  assert.equal(state.input.fire, true);
  key(true, 1300); step();
  key(false, 1308);
  pad([], undefined, null);
  assert.equal(step().throwTap, true, 'the keyboard released, not the lost gamepad');
});
