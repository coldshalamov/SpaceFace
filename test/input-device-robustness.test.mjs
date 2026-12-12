import assert from 'node:assert/strict';
import test from 'node:test';
import { handsFlight } from './helpers/handsFlight.mjs';

import { bindFlightPointerSurface, flightMouseDownDescriptor, flightMouseUpDescriptor } from '../src/core/inputCapture.js';

test('the flight canvas keeps the mouse outside its bounds and loss cancels only that hand', (t) => {
  const { host, key, state, step } = handsFlight(t);
  const canvas = new EventTarget(), win = new EventTarget();
  const dispatch = (surface, type) => surface.dispatchEvent(Object.assign(new Event(type), {
    pointerType: 'mouse', pointerId: 17, button: 0, buttons: 1, clientX: 12, clientY: 12,
  }));
  let captured = null, lost = 0;
  canvas.setPointerCapture = id => { captured = id; };
  canvas.hasPointerCapture = id => captured === id;
  const release = bindFlightPointerSurface({ canvas, windowTarget: win,
    onMouseDown: e => host.ingestLaneDomEvent(flightMouseDownDescriptor(e, canvas, e, state)),
    onMouseCancel: () => { lost++; host.ingestLaneDomEvent({ type: 'tetherPointerLeave', cancelMouse: true }); },
  });
  t.after(release);
  win.addEventListener('mouseup', e => host.ingestLaneDomEvent(flightMouseUpDescriptor(e)));
  key(true, 1000, 'KeyW');
  dispatch(canvas, 'pointerdown'); dispatch(canvas, 'mousedown');
  assert.equal(captured, 17);
  dispatch(canvas, 'pointerleave'); step();
  assert.equal(state.input.fire, true);
  dispatch(win, 'pointerup'); dispatch(canvas, 'lostpointercapture'); dispatch(win, 'mouseup'); step();
  assert.equal(state.input.fire, false);
  assert.equal(lost, 0, 'ordinary pointerup remains the only release');
  dispatch(canvas, 'pointerdown'); dispatch(canvas, 'mousedown');
  dispatch(canvas, 'lostpointercapture'); dispatch(canvas, 'lostpointercapture'); step();
  assert.equal(lost, 1);
  assert.equal(state.input.fire, false);
  assert.equal(state.input.moveZ, 1);
});

test('a replacement pad re-arms on deliberate input and gets a single reconnect cue', (t) => {
  const { pad, step, bus } = handsFlight(t);
  const events = [];
  bus.on('toast', e => events.push(e.text));
  pad(); step();
  pad([], undefined, null); step();
  pad([], undefined, 'other'); step();
  pad([7], undefined, 'other'); step(); step();
  assert.equal(events.filter(s => /Controller disconnected/.test(s)).length, 1);
  assert.equal(events.filter(s => /Controller connected/.test(s)).length, 1);
});
