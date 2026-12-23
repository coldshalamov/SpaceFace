// What one run's mirror left on the page does not greet the next pilot.
import test from 'node:test';
import assert from 'node:assert/strict';

import { noteMirrorLeaf, stageRunProjection } from '../src/sim/runtime/simReadModel.js';
import { SIM_MODE, getSystemEventModeScope } from '../src/sim/schedule.js';

test('a leaf only the last run made leaves with it, the page keeps its own, and a failed launch puts it back', () => {
  const state = { story: { beatIndex: 3, local: 'main' }, ui: { panel: 'open' }, entities: new Map(), entityList: [] };
  noteMirrorLeaf(state, 'story', 'beatIndex');
  noteMirrorLeaf(state, 'story', 'record');
  state.story.record = { deeds: ['a Swarm kill'] };
  noteMirrorLeaf(state, 'ui', 'docked');
  state.ui.docked = true;

  const next = stageRunProjection();
  next.stageDomains([{ segs: ['story', 'beatIndex'], v: 0 }]);
  const before = next.capture(state);
  next.install(state);
  assert.deepEqual(state.story, { beatIndex: 0, local: 'main' });
  assert.deepEqual(state.ui, { panel: 'open' });

  next.restore(state, before);
  assert.deepEqual(state.story, { beatIndex: 3, local: 'main', record: { deeds: ['a Swarm kill'] } });
  assert.deepEqual(state.ui, { panel: 'open', docked: true });

  next.install(state);
  assert.equal('record' in state.story, false, 'a retry clears it again');
  assert.equal('docked' in state.ui, false);
});

test('a Swarm run writes no deeds into the pilot record the bars read', () => {
  const scope = getSystemEventModeScope('deedRecord');
  assert.ok(scope.has(SIM_MODE.FLIGHT));
  assert.equal(scope.has(SIM_MODE.SWARM), false);
});
