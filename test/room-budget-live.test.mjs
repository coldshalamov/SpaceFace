// GATE-ROOM-BUDGET-LIVE: the packaged game writes down how long a launch took and how much it draws.
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import * as developerSort from '../src/render/opaqueStateSort.js';
import { ensureHitchRecorder } from '../src/core/hitchRecorder.js';
import { createBus } from '../src/core/eventBus.js';
import { createSimulation } from '../src/core/sim.js';
import { runSession } from '../src/systems/runSession.js';
import { installGameStartRecovery } from '../src/core/gameStartRecovery.js';
import { formatWaveProof } from '../scripts/engine/read-proof.mjs';

async function retailModule(path) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8')
    .replace(/^import \{ SF_DEV \} from .*?;$/m, 'const SF_DEV = false;')
    .replace("from 'three';", `from '${import.meta.resolve('three')}';`);
  return import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
}

test('developer and release builds count the same program and material changes', async () => {
  const release = await retailModule('../src/render/opaqueStateSort.js');
  assert.equal(release.opaqueSortStats, null);
  // Five materials on three programs: sorted, that is two program changes and four material changes.
  const programs = new Map();
  const materials = [1, 1, 2, 3, 3].map((program, index) => {
    const material = { id: index + 1, depthFunc: 3, depthWrite: true, depthTest: true, colorWrite: true };
    for (const flag of ['isMeshStandardMaterial', 'isMeshPhysicalMaterial', 'isMeshLambertMaterial',
      'isMeshPhongMaterial', 'isMeshToonMaterial']) {
      Object.defineProperty(material, flag, { get() { flagReads++; return false; } });
    }
    programs.set(material, program);
    return material;
  });
  let flagReads = 0;
  const rows = () => [3, 0, 4, 2, 1].map((i) => ({ material: materials[i], renderOrder: 0, z: 0 }));
  const renderer = { properties: { get: (material) => ({ currentProgram: { id: programs.get(material) } }) } };
  for (const [name, build] of [['developer', developerSort], ['release', release]]) {
    const sort = build.createOpaqueStateSort(renderer);
    const before = { ...build.opaqueSwitchCounts };
    const changed = () => ({
      programs: build.opaqueSwitchCounts.programs - before.programs,
      materials: build.opaqueSwitchCounts.materials - before.materials,
    });
    const read = flagReads;
    sort(rows());
    assert.deepEqual(changed(), { programs: 2, materials: 4 }, `${name}: one list`);
    sort(rows());
    assert.deepEqual(changed(), { programs: 4, materials: 8 }, `${name}: two lists in one frame add up`);
    if (build === release) assert.equal(flagReads, read, 'release reads no material flag to count');
    else assert.ok(flagReads > read, 'the developer census still runs');
  }
});

// A packaged page: the developer flag off, one real bus, the recorder minted the way the
// presentation host mints it, after the launch recovery owner has its listeners.
function packagedPage() {
  let now = 1000;
  const bus = createBus();
  installGameStartRecovery(bus);
  const state = { mode: 'menu', entities: new Map(), run: null, render: {}, settings: {} };
  const recorder = ensureHitchRecorder(state, { bus, devTooling: false, windowTarget: null, nowMs: () => now });
  const page = {
    bus, state, recorder,
    pass(ms) { now += ms; },
    frame(ms, sample = {}) {
      now += ms;
      recorder.observeFrame({
        frameWallMs: now, rawFrameDtMs: ms, framePresented: true, paceActive: true, presentationEpoch: 1, ...sample,
      }, now);
    },
    // The loading presenter lifting its picture (loadingPresenter.hide).
    lift(kind) {
      state.mode = 'flight';
      state.run = kind ? { kind } : null;
      bus.emit('ui:loadingHidden', { mode: 'flight' });
    },
    // presentationRunner's order: one frame draws the world, lifts the picture inside itself, and
    // is sampled afterwards with the stamp it began with.
    liftingFrame(drawMs, kind) {
      now += 16;
      const began = now;
      now += drawMs;
      page.lift(kind);
      recorder.observeFrame({
        frameWallMs: began, rawFrameDtMs: 16, framePresented: true, paceActive: true, presentationEpoch: 1,
      }, now);
    },
    fly(ms) {
      for (let flown = 0; flown < ms; flown += 16) page.frame(16);
    },
  };
  return page;
}

test('a launch, a death and an Again give two rows in the proof', () => {
  const page = packagedPage();
  const { bus, recorder } = page;
  try {
    bus.emit('game:new', {});
    page.pass(14_968);
    bus.emit('mode:changed', { mode: 'flight', previousMode: 'loading' });
    assert.deepEqual(recorder.launches(), [], 'the mode changes while the picture still covers the screen');
    bus.emit('ui:loadingHidden', { mode: 'loading' });
    assert.deepEqual(recorder.launches(), [], 'the opening armory lowering the picture is not control');
    page.pass(6_000); // the pilot picks a gun
    bus.emit('run:draftResolved', { wave: 0 });
    page.frame(16); // still under the loading picture
    page.liftingFrame(400, 'survival');
    assert.deepEqual(recorder.launches(),
      [{ door: 'swarm', again: false, pressToControlMs: 21_400, firstTwentyGapMs: null, choosingMs: 6_000 }]);
    assert.match(formatWaveProof(recorder.ringReport('test')),
      /^launch {2}swarm {2}press to control 21\.4 s \(6\.0 s of it in the armory\) {2}flight too short$/m);

    // The longest gap is taken from control: the 400 ms the lifting frame drew under the picture is
    // not a frozen moment in flight.
    page.frame(16);
    page.fly(4_000);
    page.frame(84);
    page.frame(5_000, { framePresented: false });
    recorder.interruptFlightTiming();
    page.frame(3_000);
    page.fly(20_000);
    assert.equal(recorder.launches()[0].firstTwentyGapMs, 84, 'a held picture is not a freeze');
    page.frame(900);
    assert.equal(recorder.launches()[0].firstTwentyGapMs, 84, 'only the first twenty seconds count');

    bus.emit('run:ended', { reason: 'destroyed' });
    bus.emit('game:new', {});
    page.pass(2_600);
    page.lift('survival');
    page.fly(3_000);
    assert.deepEqual(recorder.launches()[1],
      { door: 'swarm', again: true, pressToControlMs: 2_600, firstTwentyGapMs: null });
    assert.deepEqual(recorder.ringReport('test').proof.launches, recorder.launches());

    // A second death inside the window closes it unfilled, however long the page then draws.
    bus.emit('run:ended', { reason: 'destroyed' });
    page.fly(25_000);
    assert.equal(recorder.launches()[1].firstTwentyGapMs, null);

    bus.emit('game:exitToMenu', { source: 'pause' });
    bus.emit('game:new', {});
    page.pass(9_000);
    page.lift(null);
    assert.deepEqual(recorder.launches()[2],
      { door: 'adventure', again: false, pressToControlMs: 9_000, firstTwentyGapMs: null });
  } finally {
    recorder.destroy();
  }
});

test('Play again after a won course is an Again', () => {
  let now = 1000;
  const sim = createSimulation({ seed: 4242, systems: [runSession], updateOrder: [] });
  const recorder = ensureHitchRecorder(sim.state,
    { bus: sim.bus, devTooling: false, windowTarget: null, nowMs: () => now });
  try {
    const owner = sim.registry.get('runSession');
    owner.begin({ kind: 'survival', ruleset: 'swarm', seed: 4242 });
    for (const [expectedPhase, nextPhase] of [['loadout', 'arena_intro'], ['arena_intro', 'wave_intro'],
      ['wave_intro', 'active'], ['active', 'cleanup'], ['cleanup', 'victory']]) {
      owner.transition({ expectedPhase, nextPhase });
    }
    assert.equal(sim.state.run.phase, 'victory');
    sim.bus.emit('game:new', {});
    now += 2_000;
    sim.state.mode = 'flight';
    sim.bus.emit('ui:loadingHidden', { mode: 'flight' });
    assert.equal(recorder.launches()[0].again, true);
  } finally {
    recorder.destroy();
    sim.dispose();
  }
});

test('a retry after a failed launch restarts the clock; Continue and a stray retry are no launch', () => {
  const page = packagedPage();
  const { bus, recorder } = page;
  try {
    bus.emit('run:ended', {});
    bus.emit('game:new', {});
    page.pass(5_000);
    bus.emit('game:startFailed', { stage: 'test', error: 'no first picture' });
    page.pass(30_000);
    // The real recovery owner replays the stored press from inside this event.
    bus.emit('game:retryStart', {});
    page.pass(4_000);
    page.lift('survival');
    assert.deepEqual(recorder.launches(),
      [{ door: 'swarm', again: true, pressToControlMs: 4_000, firstTwentyGapMs: null }]);

    bus.emit('game:retryStart', {});
    page.pass(1_000);
    page.lift('survival');
    bus.emit('game:load', { slot: 'manual-1' });
    page.pass(1_000);
    page.lift(null);
    bus.emit('game:new', {});
    bus.emit('game:exitToMenu', {});
    page.pass(1_000);
    page.lift(null);
    assert.equal(recorder.launches().length, 1);
  } finally {
    recorder.destroy();
  }
});

test('the proof keeps the first eight launches and a removed recorder hears nothing', () => {
  const page = packagedPage();
  const { bus, recorder } = page;
  for (let i = 1; i <= 9; i++) {
    bus.emit('game:new', {});
    page.pass(i * 100);
    page.lift('survival');
  }
  assert.deepEqual(recorder.launches().map((row) => row.pressToControlMs),
    [100, 200, 300, 400, 500, 600, 700, 800]);
  recorder.destroy();

  const gone = packagedPage();
  gone.recorder.destroy();
  gone.bus.emit('game:new', {});
  gone.pass(1_000);
  gone.lift('survival');
  assert.deepEqual(gone.recorder.launches(), []);
});

test('the printed page holds each lane to its goal, names the furthest and lists each launch', () => {
  const page = packagedPage();
  const { bus, recorder } = page;
  try {
    bus.emit('game:new', {});
    page.pass(21_400);
    page.lift('survival');
    const lanes = {
      renderPrepareMs: 4.7, renderDrawMs: 4, uiMs: 2, programSwitches: 40, materialSwitches: 30,
    };
    page.frame(16, lanes);
    page.frame(84, lanes);
    for (let i = 0; i < 1250; i++) page.frame(16, lanes);
    bus.emit('run:ended', {});
    bus.emit('game:new', {});
    page.pass(2_600);
    page.lift('survival');

    const report = recorder.ringReport('test');
    const text = formatWaveProof(report);
    assert.match(text, /renderPrepareMs .*goal 1\.5, over by 3\.2$/m);
    assert.match(text, /renderDrawMs .*goal 5, met$/m);
    assert.match(text, /uiMs .*goal 1\.5, over by 0\.5$/m);
    assert.match(text, /materialSwitches  p50=30  p95=30  max=30  goal 24, over by 6$/m);
    assert.doesNotMatch(text, /programSwitches .*goal/);
    assert.match(text, /^Furthest from its goal: renderPrepareMs$/m);
    assert.match(text, /^launch {2}swarm {2}press to control 21\.4 s {2}longest gap in the first 20 s 84 ms$/m);
    assert.match(text, /^again {2}swarm {2}press to control 2\.6 s {2}flight too short$/m);

    const within = structuredClone(report.proof);
    for (const key of ['renderPrepareMs', 'uiMs', 'materialSwitches']) within.cpuLanes[key] = { p50: 1, p95: 1, max: 1 };
    within.launches = [];
    const met = formatWaveProof(within);
    assert.match(met, /^Furthest from its goal: none, every recorded goal is met$/m);
    assert.match(met, /^launches: none reached control$/m);

    const older = structuredClone(report.proof);
    delete older.cpuLanes.materialSwitches;
    delete older.launches;
    const before = formatWaveProof(older, { before: report });
    assert.match(before, /^ {2}materialSwitches {2}not recorded$/m);
    assert.match(before, /^launches: not recorded$/m);
    assert.doesNotThrow(() => formatWaveProof(report, { before: older }));
    const bare = { ...older };
    delete bare.cpuLanes;
    assert.match(formatWaveProof(bare), /^ {2}\(not recorded\)$/m);
  } finally {
    recorder.destroy();
  }
});
