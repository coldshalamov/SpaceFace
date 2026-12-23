// Swarm is the first door: the Adventure shader compile waits while Swarm's warm is running, and
// starts at once when the player points at Adventure. Live lanes on the live dwell runner; only the
// precompile module is a stand-in.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createTitleDwellRunner } from '../src/core/titleDwellRunner.js';
import { registerTitleWarmLanes } from '../src/render/titlePipelineWarm.js';

function title() {
  let clock = 0;
  const frames = [];
  const runner = createTitleDwellRunner({ requestFrame: (fn) => frames.push(fn), now: () => clock, isHidden: () => false });
  const started = [];
  // state.render: the GPU handles, and the record the Swarm title warm keeps on it.
  const gpu = {
    renderer: { extensions: { get: () => ({}) } }, scene: {}, camera: {},
    titleSwarmWarm: { outcome: 'running' },
  };
  registerTitleWarmLanes({
    runner, now: () => clock, isLive: () => true, gpu,
    registry: new Map([['render', { _compilePostRoute: async () => {} }]]),
    loadPrecompile: async () => ({
      precompileGlobalPipelines: async () => { started.push('global'); return {}; },
      precompileAdventureOpeningPipelines: async () => { started.push('adventure'); return {}; },
    }),
  });
  runner.start();
  const drive = async (frameCount = 40) => {
    for (let i = 0; i < frameCount; i++) {
      clock += 16;
      frames.shift()?.();
      for (let k = 0; k < 4; k++) await new Promise((resolve) => setImmediate(resolve));
    }
  };
  return { runner, gpu, started, drive };
}

test('with no door pointed at, the Adventure compile waits for the Swarm warm to finish', async () => {
  const { runner, gpu, started, drive } = title();
  await drive();
  assert.deepEqual(started, ['global']);
  gpu.titleSwarmWarm.outcome = 'compiled';
  runner.wake(); // the Swarm warm wakes the runner when it ends
  await drive();
  assert.deepEqual(started, ['global', 'adventure']);
});

test('pointing at Adventure starts its compile while the Swarm warm is still running', async () => {
  const { runner, started, drive } = title();
  await drive();
  runner.focusDoor('adventure');
  await drive();
  assert.deepEqual(started, ['global', 'adventure']);
});
