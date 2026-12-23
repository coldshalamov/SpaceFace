// The title has one dwell runner and two door warms. The Swarm door's warm is one RUNWAY load of
// the run's manifest on the loader (plus the forecast scene arm); the Continue door stages the
// adventure opening. There is no stock reserve walk and no lead hand-off any more: the launch
// joins and promotes the title's load, so nothing races a stock timer.
import { getTitleDwellRunner, resetTitleDwellRunnerForTests } from '../src/core/titleDwellRunner.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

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

// LOAD-32 — Adventure's step waits for Swarm's warm. The real Swarm warm runs here on the real
// runner; only its bodies are stubs, and its one shader link is held by the test.
function swarmWarming() {
  resetTitleDwellRunnerForTests();
  let clock = 0;
  const frames = [];
  const runner = getTitleDwellRunner({
    requestFrame: (fn) => frames.push(fn), now: () => clock, isHidden: () => false,
  });
  const started = [];
  let link = null;
  const owner = Object.assign(Object.create(render), {
    scene: new THREE.Scene(), cam: { obj: {} },
    renderer: { extensions: { has: () => false }, info: { programs: [] } },
    state: {
      mode: 'menu', menuContinueSavePresent: false, world: {},
      render: { compileObjectPipelines: () => new Promise((resolve) => { link = resolve; }) },
    },
    _rosterPrewarmRoots: [], _earlyCrucibleWarm: null, _menuSwarmSpec: null,
    _programCensusNote() {}, _noteShadowMeshAdded() {}, _warmTitleSwarmRun() {}, _armMenuSwarmSceneWarm() {},
    _beginCrucibleBoundedRosterWarm: () => {
      const root = new THREE.Group();
      root.add(new THREE.Group());
      return { root, buildsReady: Promise.resolve() };
    },
    _finishCrucibleBoundedRosterWarm: async () => {},
    _beginMenuAdventureOpeningWarm: () => started.push('adventure'),
  });
  // Frames run only while the runner asks for them; an idle runner asks for none.
  const run = async () => {
    for (let i = 0; i < 60; i++) {
      if (frames.length) { clock += 16; frames.shift()(); }
      await new Promise((resolve) => setImmediate(resolve));
    }
  };
  const finish = async () => {
    link();
    await owner._earlyCrucibleWarm.menuCensusPromise;
  };
  owner._offerTitleWarmLanes();
  runner.start();
  return { runner, owner, started, frames, run, finish };
}

test('Adventure waits while the Swarm warm runs, then starts with nobody touching the title', async (t) => {
  t.after(() => resetTitleDwellRunnerForTests());
  const { owner, started, frames, run, finish } = swarmWarming();
  await run();
  assert.equal(owner.state.render.titleSwarmWarm.outcome, 'running');
  assert.deepEqual(started, []);
  assert.equal(frames.length, 0, 'the runner sleeps: only the warm\'s end can start the step');
  await finish();
  assert.equal(owner.state.render.titleSwarmWarm.outcome, 'compiled');
  await run();
  assert.deepEqual(started, ['adventure']);
});

for (const door of ['adventure', 'continue']) {
  test(`Adventure starts at once when the ${door} door has the focus`, async (t) => {
    t.after(() => resetTitleDwellRunnerForTests());
    const { runner, owner, started, run, finish } = swarmWarming();
    await run();
    assert.deepEqual(started, []);
    runner.focusDoor(door, { source: 'focus' });
    await run();
    assert.deepEqual(started, ['adventure']);
    assert.equal(owner.state.render.titleSwarmWarm.outcome, 'running', 'Swarm is still linking');
    await finish();
    await run();
    assert.deepEqual(started, ['adventure'], 'the step runs once');
  });
}

test('a waiting Adventure step keeps its turn through a failed start', async (t) => {
  t.after(() => resetTitleDwellRunnerForTests());
  const { runner, started, run, finish } = swarmWarming();
  await run();
  runner.abortAndHandOver();
  runner.reset();
  runner.start();
  await run();
  assert.deepEqual(started, []);
  await finish();
  await run();
  assert.deepEqual(started, ['adventure']);
});
