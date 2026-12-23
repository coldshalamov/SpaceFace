// Settings pressed before its screen has loaded leaves the player on the title, so the title goes on
// preparing the fight. This drives the live path: the title's early press capture, the dwell runner,
// the title's warm lanes and the Swarm build; only the built bodies and the shader link are stand-ins.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';
import { getTitleDwellRunner, resetTitleDwellRunnerForTests } from '../src/core/titleDwellRunner.js';
import { idlePacedFrames } from '../src/core/pacedSlice.js';
import { createEarlyPressCapture, OPENING_SCREEN_ID } from '../src/ui/gameGraphWaves.js';
import { presentTitle } from '../src/ui/titleEntry.js';
import { pumpUiFrame } from '../src/ui/uiFrameClock.js';
import { render } from '../src/render/renderer.js';

function title(t) {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('fixture does not decode GLBs'); });
  idlePacedFrames();
  resetTitleDwellRunnerForTests();
  t.after(resetTitleDwellRunnerForTests);
  let clock = 0;
  const frames = [];
  const runner = getTitleDwellRunner({ requestFrame: (fn) => frames.push(fn), now: () => clock, isHidden: () => false });
  const bus = createBus();
  const early = createEarlyPressCapture({ bus, runner, waves: { drainNow: async () => true } });
  const built = [];
  const owner = Object.assign(Object.create(render), {
    scene: new THREE.Scene(), cam: { obj: {} },
    renderer: { extensions: { has: () => false }, info: { programs: [] } },
    vf: {
      build(spec) {
        built.push(spec.id);
        const body = new THREE.Group();
        body.userData.requestAuthoredUpgrade = async () => ({ status: 'authored' });
        return body;
      },
    },
    state: {
      mode: 'menu', menuContinueSavePresent: false, world: {},
      player: { ownedShips: [{ defId: 'ship_kestrel', fittings: [] }], activeShipIndex: 0 },
      render: { compileObjectPipelines: () => Promise.resolve() },
    },
    _rosterPrewarmRoots: [], _rosterPrewarmPending: new Set(), _rosterPrewarmPendingLabels: new WeakMap(),
    _earlyCrucibleWarm: null, _menuSwarmSpec: { sectorId: 'fixture', seed: 1 },
    _programCensusNote() {}, _noteShadowMeshAdded() {}, _noteShadowMeshRemoved() {},
    _warmTitleSwarmRun() {}, _armMenuSwarmSceneWarm() {}, _beginMenuAdventureOpeningWarm() {},
    _touchOpeningBargeFamilyUnderShell() {}, _touchOpeningEffectFamilyUnderShell() {},
    _warmOpeningHulkProgramKeys() {},
  });
  const frame = async () => {
    clock += 16;
    frames.shift()?.();
    for (let i = 0; i < 4; i++) await new Promise((resolve) => setImmediate(resolve));
  };
  const pump = async (until) => {
    for (let i = 0; i < 900 && !until(); i++) await frame();
    return until();
  };
  return { runner, bus, early, owner, built, pump };
}

test('a screen pressed before it has loaded leaves the dwell running and the Swarm build finishes', async (t) => {
  const { runner, bus, early, owner, built, pump } = title(t);
  runner.start(); // the title is up and interactive; the game graph is still streaming
  bus.emit('game:loadingProgress', { id: OPENING_SCREEN_ID, destination: 'Settings' });
  assert.equal(early.leaving(), false, 'Settings keeps the player on the title');
  assert.equal(runner.isAborted(), false);

  owner._offerTitleWarmLanes(); // the graph has landed and the game registers its lanes
  const settled = await pump(() => owner.state.render.titleSwarmWarm
    && owner.state.render.titleSwarmWarm.outcome !== 'running');
  assert.ok(settled, `the Swarm warm never finished, ${built.length} bodies in`);
  const record = owner.state.render.titleSwarmWarm;
  assert.equal(record.outcome, 'compiled');
  assert.ok(record.units > 20 && record.compiledUnits === record.units, `${record.compiledUnits}/${record.units} units`);
});

test('Play after a screen press still takes the dwell down', (t) => {
  const { runner, bus, early } = title(t);
  runner.start();
  bus.emit('game:loadingProgress', { id: OPENING_SCREEN_ID, destination: 'Settings' });
  bus.emit('game:new', {});
  assert.equal(early.leaving(), true);
  assert.equal(runner.isAborted(), true);
  assert.equal(early.kind(), OPENING_SCREEN_ID, 'the first press is still the one that raised the veil');
});

test('a screen pressed before the title has painted still starts the dwell, under that screen\'s veil', async (t) => {
  const { runner, bus, early } = title(t);
  let lowered = 0;
  const shown = presentTitle({
    doc: {
      baseURI: 'https://example.org/build/', getElementById: () => ({ textContent: '[]' }),
      createElement: () => ({}), createDocumentFragment: () => ({ appendChild() {} }), head: { appendChild() {} },
    },
    runner, early, content: { start() {} }, warmDecoders: async () => {},
    loadingPresenter: { hide() { lowered += 1; } },
  });
  bus.emit('game:loadingProgress', { id: OPENING_SCREEN_ID, destination: 'Settings' });
  pumpUiFrame(16);
  await shown;
  assert.equal(runner.isStarted() && !runner.isAborted(), true);
  assert.equal(lowered, 0, 'the veil belongs to the press: the screen lowers it when it opens');
  pumpUiFrame(32);
});
