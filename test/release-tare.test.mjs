import test from 'node:test';
import assert from 'node:assert/strict';
import { contest } from './helpers/black-line-contest.mjs';
import { lineStrainWords } from '../src/ui/lineStrainReadout.js';
import { readLineVisualProfile } from '../src/render/lineVisualProfile.js';

test('the real suspended 47-A body disagrees with its slip without changing its mass', () => {
  const calls = [];
  const { state, sample, rock, tether } = contest(h => h.bus.on('comms:popup', p => {
    if (p.id === 'b0_tare') calls.push(p);
  }));
  const words = () => lineStrainWords(state, readLineVisualProfile(state));
  const expected = sample.mass.toFixed(1);
  assert.match(words().title, /47-A · SLIP 12.4 t/);
  assert.ok(words().title.includes('LINE ' + expected + ' t'));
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
  assert.doesNotMatch(words().title, /47-A/);
  latch(sample);
  assert.match(words().title, /47-A · SLIP 12.4 t/);
  assert.equal(calls.length, 1);
});
