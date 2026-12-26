import assert from 'node:assert/strict';
import test from 'node:test';
import { readVisualFlight } from '../scripts/lib/visualProbeFlight.mjs';
import { exerciseControls, flightResponse } from '../scripts/probe-flight-visual.mjs';
import { sampleVisualStability } from '../scripts/probe-ship-visual-stability.mjs';

test('visual admission waits for the player, the submitted world and the actual veil release', t => {
  const player = { alive: true, hull: 1, mesh: {} };
  const session = { paint: { firstPlayableFrameAt: 1 }, veil: { holdsSim: true } };
  const state = { mode: 'flight', tick: 2, playerId: 3, entities: new Map([[3, player]]),
    render: { worldSubmittedFrames: 0, loadSession: session } };
  globalThis.window = { SF: { state } };
  globalThis.document = { querySelector: () => null,
    getElementById: id => id === 'screens' ? { getAttribute: () => 'true' } : null };
  t.after(() => { delete globalThis.window; delete globalThis.document; });
  assert.equal(readVisualFlight(), false);
  state.render.worldSubmittedFrames++;
  assert.equal(readVisualFlight(), false);
  session.veil.holdsSim = false;
  assert.deepEqual(readVisualFlight(), { frame: 1, tick: 2, playerId: 3 });
  player.alive = false;
  assert.equal(readVisualFlight(), false);
  document.querySelector = () => ({ getAttribute: () => 'startup rejected' });
  assert.deepEqual(readVisualFlight(), { failed: 'startup rejected' });
});

test('turn verdict requires a new tick, submitted frame, same pilot and rendered bank across the yaw seam', () => {
  const before = { player: 7, frame: 3, tick: 4, rot: Math.PI - 0.04 };
  const after = { player: 7, frame: 4, tick: 5, rot: -Math.PI + 0.04, bank: 0.2, hullRotX: 0.1 };
  assert.ok(flightResponse('right', before, after));
  for (const diff of [{ player: 5 }, { frame: 3 }, { tick: 4 }, { bank: -0.2 }, { hullRotX: 0 }]) {
    assert.equal(flightResponse('right', before, { ...after, ...diff }), false);
  }
});

test('the real stock controls require movement, boost expenditure, braking and reverse in fresh frames', async () => {
  const samples = [
    {}, { rot: 0.1, bank: 0.1, hullRotX: 0.1 }, { rot: 0.1 }, { rot: 0.1 },
    { bank: -0.1, hullRotX: -0.1 }, {}, {}, { lateral: 2 },
    { x: 3, forward: 25, speed: 25 }, { speed: 90, boosting: true, energy: 70 },
    { speed: 63 }, { forward: -3 },
  ].map((sample, i) => ({ player: 7, frame: i, tick: 12 * i, x: 0, z: 0, rot: 0,
    angVel: 0, lateral: 0, speed: 0, energy: 100, ...sample }));
  const keys = [];
  const page = {
    evaluate: async () => samples.shift(),
    keyboard: { down: key => keys.push('+' + key), up: key => keys.push('-' + key) },
    waitForTimeout: async () => assert.fail('unexpected extra sample'),
  };
  const result = await exerciseControls(page, () => {});
  assert.deepEqual(keys, ['+KeyD', '-KeyD', '+KeyA', '-KeyA', '+Period', '-Period', '+KeyW',
    '+ShiftLeft', '-ShiftLeft', '-KeyW', '+KeyX', '-KeyX', '+KeyS', '-KeyS']);
  assert.equal(flightResponse('boost', result.throttle, { ...result.boost, energy: 100 }), false);
  assert.equal(flightResponse('reverse', result.brake, { ...result.reverse, forward: 0 }), false);
  page.evaluate = async () => result.initial;
  page.waitForTimeout = async () => {};
  await assert.rejects(exerciseControls(page, () => {}, 0), /No right response/);
  assert.deepEqual(keys.slice(-2), ['+KeyD', '-KeyD']);
});

test('stability counts only distinct submissions and rejects a missing final ship', async t => {
  const render = { worldSubmittedFrames: 1 };
  globalThis.window = { SF: { state: { render, entityList: [] } } };
  let callbacks = 0;
  globalThis.requestAnimationFrame = fn => setImmediate(() => {
    if (++callbacks % 2 === 0) render.worldSubmittedFrames++;
    fn();
  });
  t.after(() => { delete globalThis.window; delete globalThis.requestAnimationFrame; });
  const result = await sampleVisualStability({ evaluate: (fn, args) => fn(args) }, {
    frames: 3, warmupFrames: 1, minInspectedFrames: 2, sampleMs: 1000,
  });
  assert.equal(callbacks, 4);
  assert.equal(result.inspectedFrameCount, 2);
  assert.equal(result.failures[0].reason, 'player-ship-missing-from-final-visual-snapshot');
});
