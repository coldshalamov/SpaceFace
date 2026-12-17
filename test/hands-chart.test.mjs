import assert from 'node:assert/strict';
import test from 'node:test';
import { handsFlight } from './helpers/handsFlight.mjs';

import { chartKeyAction, chartPadActions } from '../src/ui/chart/chartInput.js';

test('an entire chart visit between ticks cannot turn zoom into a shot or lose a lock', (t) => {
  const { state, pad, bus, step } = handsFlight(t);
  state.player.targetId = 2;
  pad(); step();
  state.ui.screenStack.push('galaxyMap');
  bus.emit('sim:pause', {});
  const buttons = Array.from({ length: 17 }, (_, i) => ({ pressed: [0, 7, 15].includes(i) }));
  const chart = { buttons, axes: [0.6, 0, 0, 0] };
  const commands = chartPadActions(chart, {}, 0.1);
  assert.deepEqual(commands.map(c => c.type), ['pan', 'zoom', 'nextMark', 'select']);
  pad([0, 1, 7, 15], chart.axes);
  state.ui.screenStack.pop();
  bus.emit('sim:resume', {});
  for (let i = 0; i < 3; i++) {
    step();
    assert.equal(state.input.fire, false);
    assert.equal(state.input.moveX, 0);
    assert.equal(state.input.moveZ, 0);
    assert.deepEqual(state.input.selectEdges, []);
    assert.equal(state.player.targetId, 2);
    for (const power of ['pull', 'shove']) {
      assert.ok(!state.input.actions[power].pressed && !state.input.actions[power].held);
    }
  }
  pad(); step();
  pad([7], [0, -0.8, 0, 0]); step();
  assert.equal(state.input.fire, true);
  assert.ok(Math.abs(state.input.moveX) + Math.abs(state.input.moveZ) > 0);
});

test('chart key and pad adapters block held boundary repeats, guard disconnect/swap, and clamp stalled dt', () => {
  // Held discrete keys cannot auto-select, close, or jump on repeat, while continuous pan/zoom still repeats.
  assert.equal(chartKeyAction({ key: 'Enter', repeat: false }), 'select');
  assert.equal(chartKeyAction({ key: 'Enter', repeat: true }), null);
  assert.equal(chartKeyAction({ key: 'Escape', repeat: false }), 'close');
  assert.equal(chartKeyAction({ key: 'Escape', repeat: true }), null);
  assert.equal(chartKeyAction({ key: 'c', repeat: false }), 'returnToShip');
  assert.equal(chartKeyAction({ key: 'c', repeat: true }), null);
  assert.equal(chartKeyAction({ key: 'ArrowRight', repeat: true }), 'panRight');
  assert.equal(chartKeyAction({ key: '+', repeat: true }), 'zoomIn');
  assert.equal(chartKeyAction({ key: 'Enter', ctrlKey: true }), null);
  assert.equal(chartKeyAction({ key: 'Escape', altKey: true }), null);

  // Trigger deadzone ignores resting jitter and stalled dt is clamped.
  const jitterPad = {
    id: 'pad-a', connected: true, axes: [0.05, -0.08],
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: false, value: i === 7 ? 0.09 : 0 })),
  };
  const prev = {};
  assert.deepEqual(chartPadActions(jitterPad, prev, 0.1), []);
  const stalledPad = {
    id: 'pad-a', connected: true, axes: [1, 0],
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: i === 7, value: i === 7 ? 1 : 0 })),
  };
  const clamped = chartPadActions(stalledPad, prev, 5.0);
  assert.equal(clamped[0].x, -90, 'stalled dt clamps to 0.25s');
  assert.ok(clamped[1].factor <= Math.exp(0.25) + 1e-9, 'stalled dt cannot explode zoom');
  assert.deepEqual(chartPadActions(stalledPad, prev, Number.NaN), [], 'non-finite dt produces no NaN actions');

  // Controller swap fences buttons already held on the new pad until released and pressed fresh.
  const swappedHeld = {
    id: 'pad-b', connected: true, axes: [0, 0],
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: i === 0, value: i === 0 ? 1 : 0 })),
  };
  assert.deepEqual(chartPadActions(swappedHeld, prev, 0.05), [], 'held button on swapped pad is fenced');
  assert.deepEqual(chartPadActions(swappedHeld, prev, 0.05), [], 'continued hold stays fenced');

  // Unplugging clears held state cleanly so keyboard Escape closes and reconnecting works.
  assert.deepEqual(chartPadActions({ id: 'pad-b', connected: false }, prev, 0.05), []);
  assert.equal(prev[0], false);
  assert.equal(chartKeyAction({ key: 'Escape', repeat: false }), 'close');
  const freshAfterReconnect = chartPadActions(swappedHeld, prev, 0.05);
  assert.deepEqual(freshAfterReconnect.map(a => a.type), ['select']);
});
