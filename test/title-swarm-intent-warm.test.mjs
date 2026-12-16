// With an Adventure save on disk the title must not spend memory on the Swarm roster, programs and
// scene until the player points at Swarm. Driven through the live caller: the renderer's title lanes
// on the real dwell runner, with door focus fed the way ui:titleDoorIntent feeds it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { getTitleDwellRunner, resetTitleDwellRunnerForTests } from '../src/core/titleDwellRunner.js';
import { render } from '../src/render/renderer.js';

function title({ save }) {
  resetTitleDwellRunnerForTests();
  let clock = 0;
  const frames = [];
  const runner = getTitleDwellRunner({
    requestFrame: (fn) => frames.push(fn), now: () => clock, isHidden: () => false,
  });
  const calls = [];
  const owner = Object.create(render);
  Object.assign(owner, {
    scene: {},
    state: { mode: 'menu', menuContinueSavePresent: save },
    _warmTitleSwarmRun: () => calls.push('load'),
    _stageSwarmProgramCache: () => calls.push('programs'),
    _armMenuSwarmSceneWarm: () => calls.push('scene'),
    _beginMenuAdventureOpeningWarm: () => {},
  });
  // A frame every 16 ms, long enough to pass the hover debounce; an idle runner asks for none.
  const run = () => {
    for (let i = 0; i < 40 && frames.length; i++) { clock += 16; frames.shift()(); }
  };
  owner._offerTitleWarmLanes();
  runner.start();
  run();
  return { runner, owner, calls, run };
}

const SWARM_WARM = ['load', 'programs', 'scene'];

test.afterEach(() => resetTitleDwellRunnerForTests());

test('without a save the Swarm warm starts with the title', () => {
  assert.deepEqual(title({ save: false }).calls, SWARM_WARM);
});

test('with a save the Swarm warm waits, then starts once when the Swarm door is focused', () => {
  const { runner, calls, run } = title({ save: true });
  assert.deepEqual(calls, []);
  runner.focusDoor('adventure', { source: 'focus' });
  run();
  assert.deepEqual(calls, []);
  runner.focusDoor('swarm', { source: 'focus' });
  run();
  assert.deepEqual(calls, SWARM_WARM);
  runner.focusDoor('adventure', { source: 'focus' });
  runner.focusDoor('swarm', { source: 'focus' });
  run();
  assert.deepEqual(calls, SWARM_WARM);
});

test('with a save a resting pointer on the Swarm door starts the warm, also after a failed start', () => {
  const { runner, calls, run } = title({ save: true });
  runner.focusDoor('continue', { source: 'focus' });
  runner.abortAndHandOver();
  runner.reset();
  runner.start();
  run();
  assert.deepEqual(calls, []);
  runner.focusDoor('swarm', { source: 'hover' });
  run();
  assert.deepEqual(calls, SWARM_WARM);
});

test('a Crucible screen opened with a save warms at once', () => {
  const { runner, owner, calls } = title({ save: true });
  // The renderer's ui:screenTop path: focus the door, then begin.
  runner.focusDoor('swarm', { source: 'setup' });
  owner._beginMenuCrucibleRosterWarm();
  assert.deepEqual(calls, SWARM_WARM);
});
