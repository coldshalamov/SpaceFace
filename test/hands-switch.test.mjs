import assert from 'node:assert/strict';
import test from 'node:test';
import { handsFlight } from './helpers/handsFlight.mjs';

import { isTouchPointer, flightPointerDescriptor } from '../src/core/inputCapture.js';
import { createInputRing } from '../src/core/inputRing.js';
import { createSimCommandRing } from '../src/sim/runtime/simCommandChannel.js';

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

for (const stall of ['page', 'worker']) {
  test(`a thumb move followed by a still sample keeps its turn against the pad during a ${stall} stall`, t => {
    const { host, state, step, pad } = handsFlight(t);
    const page = createSimCommandRing(), worker = createInputRing();
    const ship = () => { for (const env of page.drain()) worker.push(env); };
    const frame = activityPending => Object.freeze({
      active: true, axes: { rightX: -1, rightY: 0 }, actions: {}, activityPending,
    });
    pad(); step();
    pad([], [0, 0, 0, -1]);
    page.pushControl({ type: 'touchFrame', frame: frame(true), edge: false });
    if (stall === 'worker') ship();
    const held = frame(false);
    page.pushControl({ type: 'touchFrame', frame: held, edge: false });
    ship();
    const batch = worker.drain();
    assert.equal(batch.length, 1, 'no extra traffic for a held stick');
    host.ingestLaneDomEvent(batch[0].p.d);
    step();
    assert.ok(state.input.aimWorld.x < -Math.abs(state.input.aimWorld.z), JSON.stringify(state.input.aimWorld));
    assert.equal(host.touch.lastActiveTick, state.tick);
    assert.equal(held.activityPending, false, 'the sampled descriptor belongs to the producer');
    const stamp = host.touch.lastActiveSeq;
    host.ingestLaneDomEvent(flightPointerDescriptor({ type: 'mousemove', clientX: 100, clientY: 200 }, null, state));
    step();
    step();
    assert.equal(state.input.aimWorld.x, 80, 'an unmoved thumb cannot reclaim the pointer');
    assert.equal(host.touch.lastActiveSeq, stamp, 'the stamp is one-shot');
  });
}

test('an unclassified touch tap stays ordered through both queues', t => {
  const { host, step } = handsFlight(t);
  const page = createSimCommandRing(), worker = createInputRing();
  for (const actions of [{ cloak: true }, {}]) page.pushControl({ type: 'touchFrame', frame: { active: true, actions } });
  for (const env of page.drain()) worker.push(env);
  for (const env of worker.drain()) host.ingestLaneDomEvent(env.p.d);
  assert.equal(step().cloakToggle, true);
  assert.notEqual(step().cloakToggle, true);
});
