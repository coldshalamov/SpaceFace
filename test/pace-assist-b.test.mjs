import test from 'node:test';
import assert from 'node:assert/strict';
import { pacingScaleForFrame } from '../src/core/flightPacing.js';
import { createPacePresentation } from '../src/render/pacePresentation.js';
import { updatePaceAudio } from '../src/audio/audioSystem.js';

test('the live crowd request pulses and sounds once on entry and exit', () => {
  const player = { id: 1, alive: true, type: 'ship', team: 0, pos: { x: 0, z: 0 } };
  const foes = [2, 3, 4].map(id => ({ id, alive: true, type: 'ship', team: 1, pos: { x: 100, z: 0 }, data: { encounter: true } }));
  const state = { mode: 'flight', playerId: 1, entities: new Map([[1, player]]), entityIndex: { shipLike: [player, ...foes] } };
  const elements = [];
  const doc = { body: { appendChild: element => elements.push(element) }, createElement: () => ({ style: {}, setAttribute() {} }) };
  const presentation = createPacePresentation(state, doc);
  const runtime = {};
  const tones = [];
  const frame = (time, dt) => { pacingScaleForFrame(state, time); presentation.frame(dt); const transition = updatePaceAudio(state, runtime); if (transition) tones.push(transition); };
  frame(0, 0.1);
  assert.ok(Number(elements[0].style.opacity) > 0);
  frame(1000, 1);
  frame(1100, 0.1);
  assert.equal(Number(elements[0].style.opacity), 0);
  assert.deepEqual(tones, [1]);
  foes[0].alive = false;
  frame(1200, 0.1);
  assert.ok(Number(elements[0].style.opacity) > 0);
  frame(2200, 1);
  assert.deepEqual(tones, [1, -1]);
  assert.equal(Number(elements[0].style.opacity), 0);
});
