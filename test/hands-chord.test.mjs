import assert from 'node:assert/strict';
import test from 'node:test';
import { handsFlight } from './helpers/handsFlight.mjs';

test('stock LB opens the box on release, while LB+X spends the modifier on Rig', t => {
  for (const remaining of [[4], [2]]) {
    const { state, step, pad } = handsFlight(t);
    pad(); step();
    pad([4, 2]); step();
    assert.equal(state.input.actions.rig.pressed, true);
    assert.equal(state.input.telekinesisEdges.length, 0);
    for (const buttons of [remaining, []]) {
      pad(buttons); step();
      assert.equal(state.input.telekinesisEdges.length, 0);
      assert.equal(state.input.actions.rig.pressed, false);
      assert.equal(state.input.actions.pin.pressed, false);
    }
    pad([4]); step();
    assert.equal(state.input.telekinesisEdges.length, 0);
    pad(); step();
    assert.deepEqual(state.input.telekinesisEdges.map(e => [e.kind, e.pressed]), [['right', true], ['right', false]]);
  }
});

test('a rebound cast uses this tick’s reticle and consumes both pad buttons in either release order', (t) => {
  for (const [firstUp, chord] of [[4, [4, 2]], [2, [4, 2]], [5, [5, 3]], [3, [5, 3]]]) {
    const { host, state, step, pad } = handsFlight(t);
    state.settings.controls.gamepad.bindings = { telekinesis: [chord[0] === 5 ? 'r1+alt' : 'l1+action'] };
    pad(); step();
    pad(chord, [0, 0, 0, -1]); step();
    const [down, up] = state.input.telekinesisEdges;
    assert.equal(down?.kind, 'right');
    assert.equal(down.pressed, true);
    assert.equal(up?.pressed, false);
    assert.ok((down.z + up.z) / 2 > 0, 'the right stick moved on the cast tick');
    assert.equal((down.z + up.z) / 2, state.input.aimWorld.z);
    for (const buttons of [null, chord.filter(b => b !== firstUp), []]) {
      if (buttons) { pad(buttons); step(); assert.equal(state.input.telekinesisEdges.length, 0); }
      assert.equal(state.input.boost, false);
      assert.ok(!state.input.breakLeft && !state.input.breakRight, 'the bumper cannot also roll the ship');
      for (const name of ['pin', 'bomb', 'rig']) assert.ok(!host.gamepad.actions[name].pressed, name);
    }
  }
});
