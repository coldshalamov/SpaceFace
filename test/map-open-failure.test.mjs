import { setReceiptPresenter } from '../src/core/receiptPresenter.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { openGalaxyMap } from '../src/ui/mapAuthority.js';
import { inputContextFor } from '../src/data/inputContexts.js';

// Rule (ui-screens.map-authority-one-latch): the map latch is taken once, after the push that can
// fail. A chart that throws while mounting must hand input back to flight and write one plain line.
function flightState() {
  return { mode: 'flight', playerId: 1, run: null, ui: {}, settings: { gameplay: { controlScheme: 'pilot' }, controls: {} } };
}

test('a chart that throws while mounting leaves flight input live and writes exactly one line', () => {
  const state = flightState();
  const lines = [];
  const dispose = setReceiptPresenter(line => lines.push(line));
  const errors = [];
  const realError = console.error;
  console.error = (...args) => errors.push(args);
  try {
    const ctx = {
      state,
      bus: { emit() {} },
      screenManager: { top: () => null, pushScreen() { throw new Error('forced chart mount failure'); } },
    };
    assert.equal(openGalaxyMap(ctx, { focus: 'galaxy', source: 'keyboard' }), false, 'the open reports failure');
    assert.notEqual(state.ui.mapOpen, true, 'the map latch was never taken');
    assert.equal(inputContextFor(state), 'flight', 'ship controls are live again');
    assert.equal(state.ui.mapOpenIntent, null, 'the dead intent is dropped');
    assert.equal(lines.length, 1, 'exactly one player-facing line');
    assert.match(lines[0].text, /chart would not open/i);
    assert.equal(errors.length, 1, 'and one log record');
  } finally { dispose(); console.error = realError; }
});

test('a chart that mounts takes the latch after the push, and a push the screen manager refuses (returns false) fails the same way', () => {
  const state = flightState();
  let top = null;
  const ok = { state, bus: { emit() {} }, screenManager: { top: () => top, pushScreen(id) { top = id; } } };
  assert.equal(openGalaxyMap(ok, { focus: 'galaxy' }), true);
  assert.equal(state.ui.mapOpen, true);
  const state2 = flightState();
  const lines = [];
  const dispose = setReceiptPresenter(line => lines.push(line));
  const realError = console.error; console.error = () => {};
  try {
    const refused = { state: state2, bus: { emit() {} },
      screenManager: { top: () => null, pushScreen() { return false; } } };
    assert.equal(openGalaxyMap(refused, { focus: 'galaxy' }), false);
    assert.notEqual(state2.ui.mapOpen, true);
    assert.equal(lines.length, 1);
  } finally { dispose(); console.error = realError; }
});
