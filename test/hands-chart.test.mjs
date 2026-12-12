import assert from 'node:assert/strict';
import test from 'node:test';
import { handsFlight } from './helpers/handsFlight.mjs';

import { chartPadActions } from '../src/ui/chart/chartInput.js';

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
