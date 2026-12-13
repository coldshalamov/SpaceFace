import test from 'node:test';
import assert from 'node:assert/strict';
import { contest } from './helpers/black-line-contest.mjs';
import { sampleWeighSlip } from '../src/systems/kesslerScaleWorksite.js';

test('the real suspended 47-A body disagrees with its slip without changing its mass', () => {
  const calls = [];
  const { state, sample, rock, tether } = contest(h => h.bus.on('comms:popup', p => {
    if (p.id === 'b0_tare') calls.push(p);
  }));
  // The slip the line weighs against: the body on the rope, read by the scale's own owner.
  const slip = () => sampleWeighSlip(state.entities.get(state.player.tether.targetId));
  const expected = sample.mass.toFixed(1);
  assert.deepEqual(slip(), { ticket: '12.4', scale: expected });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].sender, 'KESSLER');
  assert.ok(calls[0].text.includes(expected));
  const latch = body => {
    state.input.actions.massline = { cut: true };
    tether.update(1 / 60, state);
    state.simTime += 2;
    state.tick += 120;
    state.input.aimWorld = { ...body.pos };
    state.player.targetId = body.id;
    state.input.actions = { tetherFire: true, reelDelta: 0 };
    tether.update(1 / 60, state);
    state.input.actions.tetherFire = false;
    tether.update(1 / 60, state);
    assert.equal(state.player.tether.targetId, body.id);
  };
  latch(rock);
  assert.equal(slip(), null, 'a plain rock carries no 47-A slip');
  latch(sample);
  assert.deepEqual(slip(), { ticket: '12.4', scale: expected });
  assert.equal(calls.length, 1);
});
