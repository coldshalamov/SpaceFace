import assert from 'node:assert/strict';
import test from 'node:test';
import { handsFlight } from './helpers/handsFlight.mjs';

test('a cast uses this tick’s reticle and consumes both pad buttons in either release order', (t) => {
  for (const [firstUp, chord] of [[4, [4, 2]], [2, [4, 2]], [5, [5, 3]], [3, [5, 3]]]) {
    const { host, state, step, pad } = handsFlight(t);
    if (chord[0] === 5) {
      state.settings.controls.gamepad.bindings = { telekinesis: ['r1+alt'], gyreSnare: ['l1+alt'] };
    }
    pad(); step();
    pad(chord, [0, 0, 0, -1]); step();
    const [down, up] = state.input.telekinesisEdges;
    assert.equal(down?.kind, 'right');
    assert.equal(up?.pressed, false);
    assert.ok((down.z + up.z) / 2 > 0, 'the right stick moved on the cast tick');
    for (const buttons of [null, chord.filter(b => b !== firstUp), []]) {
      if (buttons) { pad(buttons); step(); assert.equal(state.input.telekinesisEdges.length, 0); }
      assert.equal(state.input.boost, false);
      for (const name of ['pin', 'bomb', 'rig']) assert.ok(!host.gamepad.actions[name].pressed, name);
    }
  }
});
