// The title keeps preparing the fight while the mouse moves; input that is really waiting still goes
// first. This drives the live title path (the dwell runner, the title's warm lanes, each door's real
// build loop and census) on a virtual clock; only the built bodies and the shader link are stand-ins.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { getTitleDwellRunner, resetTitleDwellRunnerForTests } from '../src/core/titleDwellRunner.js';
import { idlePacedFrames } from '../src/core/pacedSlice.js';
import { render } from '../src/render/renderer.js';

const FRAME_MS = 16;
const BODY_MS = 3;

// Node has neither: the window the input gate listens on, and the browser's pending-input hint.
const listeners = new Map();
globalThis.addEventListener = (type, listener) => {
  if (!listeners.has(type)) listeners.set(type, []);
  listeners.get(type).push(listener);
};
const send = (type, event = {}) => {
  for (const listener of listeners.get(type) || []) listener({ type, ...event });
};
let inputPending = false;
Object.defineProperty(globalThis.navigator, 'scheduling', {
  configurable: true, value: { isInputPending: () => inputPending },
});

let clock = 1000; // one clock for the whole file: the gate remembers times

function virtualTime(t) {
  let timersAt = clock;
  t.mock.method(performance, 'now', () => clock);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('fixture does not decode GLBs'); });
  idlePacedFrames();
  t.after(() => { inputPending = false; resetTitleDwellRunnerForTests(); });
  return () => {
    clock += FRAME_MS;
    const due = clock - timersAt;
    timersAt = clock;
    t.mock.timers.tick(due);
  };
}

async function settle() {
  for (let i = 0; i < 8; i++) await new Promise((resolve) => setImmediate(resolve));
}

/** One visit to the title with only `door`'s warm running. */
function visitTitle(tick, door) {
  resetTitleDwellRunnerForTests();
  const frames = [];
  const runner = getTitleDwellRunner({
    requestFrame: (fn) => frames.push(fn), now: () => clock, isHidden: () => false,
  });
  const built = [];
  const refused = []; // bodies whose real art was turned away, so they would launch as stand-ins
  const otherDoor = door === 'swarm' ? '_beginMenuAdventureOpeningWarm' : '_beginMenuCrucibleRosterWarm';
  const owner = Object.assign(Object.create(render), {
    scene: new THREE.Scene(), cam: { obj: {} },
    renderer: { extensions: { has: () => false }, info: { programs: [] } },
    vf: {
      build(spec) {
        clock += BODY_MS;
        built.push(spec.id);
        const body = new THREE.Group();
        body.userData.requestAuthoredUpgrade = (_renderer, _scene, options) => {
          if (options.isResidencyOwnerActive() !== true) refused.push(spec.id);
          return Promise.resolve({ status: 'authored' });
        };
        return body;
      },
    },
    state: {
      mode: 'menu', menuContinueSavePresent: false, world: {},
      player: { ownedShips: [{ defId: 'ship_kestrel', fittings: [] }], activeShipIndex: 0 },
      render: { compileObjectPipelines: () => Promise.resolve() },
    },
    _rosterPrewarmRoots: [], _rosterPrewarmPending: new Set(), _rosterPrewarmPendingLabels: new WeakMap(),
    _earlyCrucibleWarm: null, _menuAdventureOpeningWarm: null, _menuSwarmSpec: null,
    _programCensusNote() {}, _noteShadowMeshAdded() {}, _noteShadowMeshRemoved() {},
    _warmTitleSwarmRun() {}, _armMenuSwarmSceneWarm() {},
    _touchOpeningBargeFamilyUnderShell() {}, _touchOpeningEffectFamilyUnderShell() {},
    _warmOpeningHulkProgramKeys() {},
    [otherDoor]() {},
  });
  owner._offerTitleWarmLanes();
  runner.start();
  let warm = null;
  let done = false;
  return {
    built,
    refused,
    done: () => done,
    async frame(input) {
      input?.();
      tick();
      frames.shift()?.();
      await settle();
      if (warm) return;
      warm = door === 'swarm' ? owner._earlyCrucibleWarm : owner._menuAdventureOpeningWarm;
      warm?.buildsReady.then(() => { done = true; });
    },
  };
}

async function runToEnd(title, input) {
  let frames = 0;
  while (!title.done() && frames < 600) {
    await title.frame(input);
    frames += 1;
  }
  assert.ok(title.done(), `the build is unfinished after ${frames} frames, ${title.built.length} bodies in`);
  return frames;
}

async function underWay(tick) {
  const title = visitTitle(tick, 'swarm');
  for (let i = 0; i < 4; i++) await title.frame();
  assert.ok(title.built.length > 0 && !title.done(), 'the build is under way');
  return title;
}

const waveMouse = () => { send('pointermove'); send('mousemove'); };

for (const door of ['swarm', 'adventure']) {
  test(`${door} door: a mouse that moves on every frame does not slow the title build`, async (t) => {
    const tick = virtualTime(t);
    const still = visitTitle(tick, door);
    const stillFrames = await runToEnd(still);
    const waved = visitTitle(tick, door);
    const wavedFrames = await runToEnd(waved, waveMouse);
    assert.ok(still.built.length > 20, `only ${still.built.length} bodies: not the real build`);
    assert.deepEqual(waved.built, still.built);
    assert.ok(wavedFrames <= stillFrames + 2, `${wavedFrames} frames against ${stillFrames} with no input`);
    assert.deepEqual(waved.refused, []);
  });
}

test('a press on the title is answered first: nothing new is built until just after the release', async (t) => {
  const tick = virtualTime(t);
  const title = await underWay(tick);
  send('pointerdown');
  const held = title.built.length;
  for (let i = 0; i < 30; i++) await title.frame();
  assert.equal(title.built.length, held, 'no body is built while the press is held');
  send('pointerup');
  for (let i = 0; i < 12; i++) await title.frame();
  assert.ok(title.built.length > held, 'the build is back within a fifth of a second of the release');
});

test('input the browser has not handed over yet goes ahead of the next body', async (t) => {
  const tick = virtualTime(t);
  const title = await underWay(tick);
  inputPending = true;
  const held = title.built.length;
  for (let i = 0; i < 10; i++) await title.frame();
  assert.equal(title.built.length, held);
  inputPending = false;
  for (let i = 0; i < 3; i++) await title.frame();
  assert.ok(title.built.length > held);
});

test('a held key or a release the window never saw stops holding the build', async (t) => {
  const tick = virtualTime(t);
  const title = await underWay(tick);
  send('keydown');
  await runToEnd(title, () => send('keydown', { repeat: true }));
});

test('the title census stays open until the Swarm build it is counting has finished', async (t) => {
  const tick = virtualTime(t);
  const title = await underWay(tick);
  // A slow machine: the build is still going 40 s on, past every clock the census had.
  await title.frame(() => { clock += 40000; });
  await runToEnd(title);
  assert.deepEqual(title.refused, [], 'every body was let bring its real art');
});

test('the loading cook still stops waiting for the builds at its own cap', async (t) => {
  const tick = virtualTime(t);
  const scene = new THREE.Scene();
  const root = new THREE.Group();
  scene.add(root);
  const owner = Object.assign(Object.create(render), {
    scene, renderer: { extensions: { has: () => false }, info: { programs: [] } },
    state: { mode: 'loading', world: {}, render: {} }, _rosterPrewarmRoots: [root],
  });
  const warm = {
    root, building: true, decodes: [], pendingAttachments: [], buildsReady: new Promise(() => {}),
  };
  let done = false;
  owner._finishCrucibleBoundedRosterWarm(warm, { budgetRemainingMs: () => 120000 }).then(() => { done = true; });
  await settle();
  assert.equal(done, false);
  clock += 30000;
  tick();
  await settle();
  assert.equal(done, true);
});
