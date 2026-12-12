import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deferSectorEnterMaterialization, drainDeferredEnterMaterializers,
  dropDeadDeferredEnterEntries,
} from '../src/core/sectorEnterDefer.js';

test('the first queued arrival owns its clock and a drained provider can register again', () => {
  const render = { sectorEnterCookWillRun: () => true };
  const state = { render, world: { enterSerial: 1 } };
  const calls = [];
  const a = () => calls.push(['a', render._deferredEnterClock]);
  const b = () => calls.push(['b', render._deferredEnterClock]);
  const add = (provider, enterSimTime) =>
    deferSectorEnterMaterialization(state, { enterSimTime }, provider);
  add(a, 10);
  add(a, 11);
  add(b, 12);
  assert.equal(render.deferredEnterMaterializers.length, 2);
  render.deferredEnterMaterializers.shift();
  add(a, 13);
  add(b, 14);
  drainDeferredEnterMaterializers(state, {});
  assert.deepEqual(calls, [['b', 12], ['a', 13]]);
  add(b, 15);
  state.world.enterSerial++;
  add(b, 16);
  dropDeadDeferredEnterEntries(state);
  add(b, 17);
  drainDeferredEnterMaterializers(state, {});
  assert.deepEqual(calls, [['b', 12], ['a', 13], ['b', 16]]);
});
