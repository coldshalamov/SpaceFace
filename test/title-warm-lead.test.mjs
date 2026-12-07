// The title has one dwell runner and two door warms. The Swarm door's warm is one RUNWAY load of
// the run's manifest on the loader (plus the forecast scene arm); the Continue door stages the
// adventure opening. There is no stock reserve walk and no lead hand-off any more: the launch
// joins and promotes the title's load, so nothing races a stock timer.
import { getTitleDwellRunner, resetTitleDwellRunnerForTests } from '../src/core/titleDwellRunner.js';
import assert from 'node:assert/strict';
import test from 'node:test';

import { render } from '../src/render/renderer.js';

test('the title offers two runner lanes, the Swarm door first, and no stock reserve lane', () => {
  resetTitleDwellRunnerForTests();
  const owner = { _titleSwarmWarm: null, state: { mode: 'menu' } };
  render._offerTitleWarmLanes.call(owner);
  const runner = getTitleDwellRunner();
  const warmIds = runner.laneIds().filter((id) => !id.startsWith('title-yield-')).sort();
  assert.deepEqual(warmIds, ['title-adventure-opening', 'title-roster']);
  assert.deepEqual(runner.order().filter((id) => !id.startsWith('title-yield-')),
    ['title-roster', 'title-adventure-opening'],
    'the default door is Swarm: its run load first, then the Continue door');
  assert.equal(render._stockLeadStaged, undefined, 'the stock lead hand-off is deleted');
  resetTitleDwellRunnerForTests();
});
