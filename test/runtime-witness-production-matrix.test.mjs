import assert from 'node:assert/strict';
import test from 'node:test';

import {
  RUNTIME_WITNESS_PRODUCTION_ROUTES,
  productionRouteById,
  summarizeRuntimeWitnessProductionWindow,
  formatRuntimeWitnessProductionMatrix,
  installStartupRouteMarks,
  readStartupRouteMarks,
  alignStartupRouteMarks,
} from '../scripts/lib/runtimeWitnessProductionMatrix.mjs';
import { getLoadSession } from '../src/render/loadSession.js';

function withStartupMarkRealm(run) {
  const oldWindow = globalThis.window, oldDocument = globalThis.document, oldPerformance = globalThis.performance;
  const handlers = {}, busHandlers = {};
  const state = { mode: 'menu', render: {} };
  let now = 100;
  try {
    globalThis.performance = { now: () => now };
    globalThis.document = { addEventListener: (type, listener) => { handlers[type] = listener; } };
    globalThis.window = { SF: { state, bus: { on: (type, listener) => { busHandlers[type] = listener; } } } };
    run({ state, handlers, busHandlers, setTime: (time) => { now = time; } });
  } finally {
    if (oldWindow === undefined) delete globalThis.window; else globalThis.window = oldWindow;
    if (oldDocument === undefined) delete globalThis.document; else globalThis.document = oldDocument;
    globalThis.performance = oldPerformance;
  }
}

test('startup marks require trusted Launch and align observed milestones without inventing missing data', () => {
  withStartupMarkRealm(({ state, handlers, busHandlers, setTime }) => {
    installStartupRouteMarks();
    const button = { textContent: 'Launch', closest: () => ({}) };
    const target = { closest: () => button };
    handlers.click({ target, isTrusted: false });
    assert.equal(window.__SF_STARTUP_ROUTE_MARKS__.launch, null);
    handlers.click({ target, isTrusted: true });
    setTime(150);
    busHandlers['game:started']();
    state.mode = 'flight';
    setTime(200);
    handlers.keydown({ code: 'KeyW', isTrusted: true });
    const result = alignStartupRouteMarks(window.__SF_STARTUP_ROUTE_MARKS__,
      [{ performanceAtMs: 125 }], [{ performanceAtMs: 175 }, {}]);
    assert.equal(result.launch.sinceLaunchMs, 0);
    assert.equal(result.gameStarted.sinceLaunchMs, 50);
    assert.equal(result.publicInput.sinceLaunchMs, 100);
    assert.equal(result.events[0].sinceLaunchMs, 25);
    assert.equal(result.samples[0].sinceLaunchMs, 75);
    assert.equal(result.samples[1].sinceLaunchMs, null);
    assert.equal(result.firstPlayableFrame, null);
    assert.equal(result.inputPresented, null);
    assert.equal(result.workerHandshake, null);
    assert.equal(alignStartupRouteMarks(null, [{ performanceAtMs: 120 }]).events[0].sinceLaunchMs, null);
  });
});

test('Crucible observes the trusted public Launch button and latches the native first-playable clock', () => {
  withStartupMarkRealm(({ state, handlers, busHandlers, setTime }) => {
    installStartupRouteMarks({ launchRoute: 'crucible' });
    const click = (screen, hasClass, isTrusted) => {
      const button = {
        textContent: 'Launch round 1 Enter',
        matches: (selector) => hasClass && selector === '.sf-play__go',
        closest: (selector) => selector === `[data-screen="${screen}"]` ? {} : null,
      };
      handlers.click({ isTrusted, target: { closest: (selector) => selector === 'button' ? button : null } });
    };
    click('crucible', true, false);
    click('newGame', true, true);
    click('crucible', false, true);
    assert.equal(readStartupRouteMarks().launch, null);

    click('crucible', true, true);
    state.mode = 'loading';
    setTime(150);
    busHandlers['game:started']();
    getLoadSession(state.render).paint.firstPlayableFrameAt = 155;
    assert.equal(readStartupRouteMarks({ captureFirstPlayableFrame: true }).firstPlayableFrame, null, 'still loading');
    state.mode = 'flight';
    getLoadSession(state.render).paint.firstPlayableFrameAt = 99;
    assert.equal(readStartupRouteMarks({ captureFirstPlayableFrame: true }).firstPlayableFrame, null, 'stale launch');
    getLoadSession(state.render).paint.firstPlayableFrameAt = 155;
    assert.equal(readStartupRouteMarks().firstPlayableFrame, null, 'capture is explicit');

    setTime(240);
    const marks = readStartupRouteMarks({ captureFirstPlayableFrame: true });
    assert.deepEqual(marks.firstPlayableFrame, { atMs: 155, observation: 'renderer first playable frame' });
    assert.equal(marks.publicInput, null);
    getLoadSession(state.render).paint.firstPlayableFrameAt = 260;
    setTime(300);
    handlers.keydown({ code: 'KeyW', isTrusted: true });
    const result = alignStartupRouteMarks(readStartupRouteMarks({ captureFirstPlayableFrame: true }));
    assert.equal(result.firstPlayableFrame.sinceLaunchMs, 55);
    assert.equal(result.gameStarted.sinceLaunchMs, 50);
    assert.equal(result.publicInput.sinceLaunchMs, 200);
    assert.equal(result.inputPresented, null);
  });
});

test('production matrix names all seven player-visible routes', () => {
  assert.deepEqual(RUNTIME_WITNESS_PRODUCTION_ROUTES.map((route) => route.id), [
    'cold-opening', 'warm-dense-combat', 'earned-speed-traversal', 'sustained-swarm',
    'dock-refit-undock', 'asteroid-works-roundtrip', 'busy-site-save-reload',
  ]);
  assert.equal(productionRouteById('missing'), null);
});

test('matrix preserves foreground distributions and does not sum CPU phase percentiles', () => {
  const result = summarizeRuntimeWitnessProductionWindow({
    route: 'cold-opening',
    samples: [
      { elapsedMs: 1, intervalMs: 10, frame: { simMs: 3, renderMs: 5, shedBacklogFrames: 0 } },
      { elapsedMs: 2, intervalMs: 20, frame: { simMs: 8, renderMs: 7, shedBacklogFrames: 1 } },
      { elapsedMs: 3, intervalMs: 40, frame: { simMs: 11, renderMs: 9, shedBacklogFrames: 0 } },
    ],
    gpuReport: { available: true, terminals: [{ elapsedMs: 4 }, { elapsedMs: 6 }] },
    manifest: { candidate: 'abc' },
  });
  assert.equal(result.status, 'measured');
  assert.equal(result.foregroundFrames.p95, 20);
  assert.equal(result.foregroundFrames.max, 40);
  assert.equal(result.foregroundFrames.exceedances.over33_3ms, 1);
  assert.equal(result.cpuPhases[0].name, 'simMs');
  assert.equal(result.cpuPhases[0].p95, 8);
  assert.equal(result.gpu.status, 'measured');
  assert.equal(result.gpu.p95, 4, 'real gpuTimers terminal elapsedMs values feed the distribution');
  assert.equal(result.shedSimulation.observedShedFrames, 1);
});

test('matrix reports unavailable GPU and input age as unknown rather than zero', () => {
  const result = summarizeRuntimeWitnessProductionWindow({
    route: 'sustained-swarm',
    samples: [{ intervalMs: 16, frame: { simMs: 2, shedBacklogFrames: 0 } }],
    gpuReport: { available: false, reason: 'EXT_disjoint_timer_query unavailable' },
  });
  assert.equal(result.gpu.status, 'unavailable');
  assert.match(result.gpu.reason, /disjoint/i);
  assert.equal(result.inputAge.status, 'unknown');
  assert.notEqual(result.inputAge.reason, '0');
});

test('missing intervals and phase samples do not become zero-duration measurements', () => {
  const result = summarizeRuntimeWitnessProductionWindow({
    route: 'cold-opening',
    samples: [{ intervalMs: null, frame: { simMs: null } },
      { intervalMs: 20, frame: { simMs: 7 } }],
  });
  assert.equal(result.foregroundFrames.samples, 1);
  assert.equal(result.foregroundFrames.p50, 20);
  assert.equal(result.cpuPhases[0].samples, 1);
  assert.equal(result.cpuPhases[0].p50, 7);
});

test('GPU frame totals group complete frame identities instead of mixing pass durations', () => {
  let nextQueryId = 1;
  const terminal = (renderFrameId, label, elapsedMs) => ({ queryId: nextQueryId++, renderFrameId, label, elapsedMs, state: 'completed' });
  const result = summarizeRuntimeWitnessProductionWindow({
    route: 'warm-dense-combat',
    samples: [{ intervalMs: 16, frame: {} }],
    gpuReport: {
      available: true, captureValid: true,
      terminals: [
        terminal(1, 'bloomScene', 4), terminal(1, 'bloomDownsample', 2), terminal(1, 'bloomComposite', 3),
        terminal(2, 'bloomScene', 10), terminal(2, 'bloomDownsample', 1), terminal(2, 'bloomComposite', 2),
        terminal(3, 'drawPreparedFrame', 20),
        terminal(4, 'bloomDownsample', 5), terminal(4, 'bloomComposite', 6),
      ],
    },
  });
  assert.equal(result.gpu.frameTotals.samples, 3);
  assert.equal(result.gpu.frameTotals.p95, 13);
  assert.equal(result.gpu.frameTotals.max, 20);
  assert.equal(result.gpu.frameTotals.incompleteFrames, 1);
  assert.equal(result.gpu.passes.bloomScene.samples, 2);
  assert.equal(result.gpu.passes.bloomScene.max, 10);
  const text = formatRuntimeWitnessProductionMatrix(result);
  assert.match(text, /GPU timed work per render frame/);
  assert.match(text, /GPU query spans/);
});

test('GPU frame totals exclude missing middle queries and non-completed passes', () => {
  const terminal = (queryId, renderFrameId, label, elapsedMs, state = 'completed') => ({ queryId, renderFrameId, label, elapsedMs, state });
  const result = summarizeRuntimeWitnessProductionWindow({
    route: 'warm-dense-combat',
    gpuReport: { available: true, captureValid: true, terminals: [
      terminal(1, 1, 'bloomScene', 4), terminal(3, 1, 'bloomComposite', 2),
      terminal(4, 2, 'bloomScene', 5), terminal(5, 2, 'bloomDownsample', null, 'backpressure'),
      terminal(6, 2, 'bloomComposite', 2), terminal(7, 3, 'drawPreparedFrame', 12),
    ] },
  });
  assert.equal(result.gpu.frameTotals.samples, 1);
  assert.equal(result.gpu.frameTotals.p95, 12);
  assert.equal(result.gpu.frameTotals.incompleteFrames, 2);
});

test('invalid and disjoint GPU captures remain fail-closed despite completed samples', () => {
  for (const validity of [{ captureValid: false }, { captureValid: true, lastDisjoint: true }]) {
    const result = summarizeRuntimeWitnessProductionWindow({
      route: 'warm-dense-combat',
      gpuReport: { available: true, ...validity, terminals: [
        { queryId: 1, renderFrameId: 1, label: 'drawPreparedFrame', elapsedMs: 4, state: 'completed' },
      ] },
    });
    assert.equal(result.gpu.status, 'invalid');
    assert.equal(result.gpu.samples, 0);
  }
});

test('input-to-present uses only distinct commands observed inside the recorder window', () => {
  const result = summarizeRuntimeWitnessProductionWindow({
    route: 'warm-dense-combat',
    samples: [
      { intervalMs: 16, inputToPresentMs: 12, frame: {} },
      { intervalMs: 16, inputToPresentMs: null, frame: {} },
    ],
    inputToPhotonReport: { samples: 100, p95: 1000, max: 2000 },
  });
  assert.equal(result.inputToPhoton.status, 'measured');
  assert.equal(result.inputToPhoton.samples, 1);
  assert.equal(result.inputToPhoton.p95, 12);
  assert.match(result.inputToPhoton.source, /input-to-present/);
  assert.match(formatRuntimeWitnessProductionMatrix(result), /not physical photon latency/);
  const noInput = summarizeRuntimeWitnessProductionWindow({
    route: 'warm-dense-combat',
    samples: [{ intervalMs: 16, inputToPresentMs: null, frame: {} }],
    inputToPhotonReport: { samples: 100, p95: 1000 },
  });
  assert.equal(noInput.inputToPhoton.status, 'unavailable');
  assert.equal(noInput.inputToPhoton.samples, 0);
});

test('shed simulation counts cumulative counter increments, including load resets', () => {
  const result = summarizeRuntimeWitnessProductionWindow({
    route: 'busy-site-save-reload',
    samples: [[10, 40], [11, 42], [11, 42], [0, 0], [2, 3]].map(([frames, steps]) => ({
      intervalMs: 20, frame: { shedBacklogFrames: frames, shedStepsTotal: steps },
    })),
  });
  assert.equal(result.shedSimulation.observedShedFrames, 3);
  assert.equal(result.shedSimulation.observedShedSteps, 5);
  assert.ok(Math.abs(result.shedSimulation.shedTimeMs - 1000 / 12) < 1e-9);
});
