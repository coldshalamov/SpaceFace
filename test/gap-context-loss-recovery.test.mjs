import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createWorkerRestartSession, trackWorkerRecoverySlot } from '../src/core/gameStartRecovery.js';
import { createPresentationRunner } from '../src/core/presentationRunner.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { createGameState } from '../src/core/gameState.js';
import {
  captureContextRecoverySubmission, commitContextRecoverySubmission, pauseSimForContextLoss,
} from '../src/render/contextResourceLifecycle.js';
import { createRendererLifecycleBindings, runWebGlContextRestoreRebuild } from '../src/render/renderer.js';
import { presentWorkerRestartFailure } from '../src/ui/bootStartupFailure.js';
import { createRuntimeFailurePresenter } from '../src/ui/runtimeFailurePresenter.js';
import { createLeanWorkerHarness } from '../scripts/test-kit/leanWorkerHarness.mjs';
import { fakeDom, findAll } from './helpers/fake-dom.mjs';

function createFailureDocument() {
  const document = fakeDom();
  document.createElement = (tag) => {
    const node = document._make(tag);
    node.hasAttribute = (name) => Object.hasOwn(node.attributes, name);
    node.removeChild = (child) => {
      node.children.splice(node.children.indexOf(child), 1);
      child.parentNode = null;
    };
    node.remove = () => node.parentNode?.removeChild(node);
    node.querySelector = (selector) => findAll(node, (child) => child.classList.contains(selector.slice(1)))[0] ?? null;
    return node;
  };
  document.body = document.createElement('body');
  document.head.appendChild(document.body);
  const overlay = document.createElement('div');
  overlay.id = 'boot-overlay';
  overlay.classList.add('hidden');
  document.body.appendChild(overlay);
  return { document, overlay, reconnecting: () => document.getElementById('runtime-reconnecting') };
}

test('a context-loss event holds the ship under the reconnecting plate through the restored draw', async (t) => {
  const { document, reconnecting } = createFailureDocument();
  const state = createGameState(47);
  state.mode = 'flight';
  state.tick = 120;
  const recovery = { losses: 1, generation: 1, pending: true };
  state.render.contextRecovery = recovery;
  const owner = { state, _contextRecovery: recovery, renderer: {} };
  const presenter = createRuntimeFailurePresenter({ document });
  const simulation = {
    clockOwner: 'worker-local',
    prepareWithoutAdvance() { return { steps: 0, shedBacklog: false, shedSteps: 0, accumulator: 0 }; },
    consumeLatestCompletedTick() { return 0; },
    interpolationAlpha() { return 0; },
  };
  const runner = createPresentationRunner(state, { renderUpdate() {} }, simulation, {
    requestFrame: () => 1, cancelFrame() {}, visibilityTarget: null, lifecyclePort: null,
    onGraphicsRecoveryChanged: (held) => presenter.setReconnecting('graphics', held),
  });
  t.after(() => runner.destroy());

  const canvas = new EventTarget();
  const lifecycle = createRendererLifecycleBindings({ bus: createBus() });
  let restored;
  lifecycle.listen(canvas, 'webglcontextlost', (event) => {
    event.preventDefault();
    pauseSimForContextLoss(state);
  });
  lifecycle.listen(canvas, 'webglcontextrestored', () => {
    restored = runWebGlContextRestoreRebuild(owner, recovery, async () => ({}));
  });
  assert.equal(reconnecting(), null);
  assert.equal(canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true })), false);
  assert.equal(reconnecting().textContent, 'Reconnecting the ship');
  assert.equal(state.timeScale, 0);

  canvas.dispatchEvent(new Event('webglcontextrestored'));
  assert.equal((await restored).ok, true);
  assert.ok(reconnecting(), 'the restored context still owes a world frame');
  assert.equal(commitContextRecoverySubmission(owner, captureContextRecoverySubmission(owner)), true);
  assert.equal(reconnecting(), null);
  assert.equal(state.timeScale, 1);
  assert.equal(state.tick, 120);
});

test('the live lane heartbeat gives recovery two restart attempts at the active autosave', async (t) => {
  const storage = new Map();
  const reloads = [];
  const timers = [];
  const view = {
    sessionStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    },
    setTimeout: (callback) => timers.push(callback),
    location: { reload: () => reloads.push(true) },
    spacefaceShell: { quit: () => { view.quit = true; } },
  };
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('offline'); });
  const priorDocument = globalThis.document;
  const priorWindow = globalThis.window;
  t.after(() => { globalThis.document = priorDocument; globalThis.window = priorWindow; });

  for (let attempts = 0; attempts <= 2; attempts++) {
    const { document, reconnecting, overlay } = createFailureDocument();
    const presenter = createRuntimeFailurePresenter({ document });
    const session = createWorkerRestartSession(view);
    assert.deepEqual(session.pending, attempts ? { attempts, checkpoint: { slot: 'auto' } } : null);
    if (session.pending) presenter.setReconnecting('worker', true);
    const state = createGameState(47 + attempts);
    const bus = createBus();
    const recoverySlot = trackWorkerRecoverySlot(bus);
    if (!attempts) bus.emit('save:completed', { slot: 'auto' });
    bus.on('sim:laneFailed', ({ error, site }) => presentWorkerRestartFailure({
      presenter, session, failure: { message: error, site },
      checkpoint: session.pending?.checkpoint ?? { slot: recoverySlot() },
    }));

    const posts = [];
    let receive, crash;
    const lane = createSimLaneRuntime({
      state, bus, registry: {}, flags: { lane: 'worker', warnings: [], sab: false },
      channelFactory: () => ({
        post: (message) => posts.push(message),
        onMessage: (callback) => { receive = callback; },
        onError: (callback) => { crash = callback; },
        terminate() {},
      }),
    });
    t.after(() => lane.close());
    const init = posts[0];
    const lean = createLeanWorkerHarness({ init, host: null });
    receive({ kind: 'ready', seq: init.seq, leanTransport: lean.ready });
    await lane.readyPromise;
    globalThis.document = document;
    globalThis.window = view;
    state.mode = 'flight';
    state.timeScale = 1;
    lane.runner.setClockActive(true, 'flight');
    if (attempts === 1) {
      crash(new Error('test worker exited'));
      crash(new Error('duplicate error'));
    } else {
      for (let now = 0; now < 2000; now += 100) lane.runner.heartbeat(now);
      assert.equal(lane.runner.isClosed(), false, 'short stalls stay inside the progress budget');
      state.timeScale = 0;
      for (let now = 2000; now < 6000; now += 100) lane.runner.heartbeat(now);
      state.timeScale = 1;
      document.hidden = true;
      for (let now = 6000; now < 10000; now += 100) lane.runner.heartbeat(now);
      document.hidden = false;
      lane.runner.heartbeat(10_000);
      // A long gap in presentation or a live message port cannot substitute for tick progress.
      for (let now = 20_000; now < 22_900; now += 100) {
        lane.runner.heartbeat(now);
        receive({ kind: 'laneHeartbeatSample', steps: 0, active: true });
      }
      assert.equal(lane.runner.isClosed(), false);
      lane.runner.heartbeat(22_900);
    }
    assert.equal(lane.runner.isClosed(), true);
    await Promise.resolve();
    const record = JSON.parse(storage.get('spaceface.worker-last-stop'));
    assert.equal(record.reason, attempts === 1 ? 'worker-error' : 'heartbeat');
    assert.equal(record.tick, state.tick);
    assert.equal(record.seed, 47 + attempts);
    if (attempts < 2) {
      assert.equal(reconnecting().textContent, 'Reconnecting the ship');
      assert.equal(timers.length, 1);
      timers.shift()();
    } else {
      assert.equal(reconnecting(), null);
      assert.equal(timers.length, 0);
      assert.equal(session.pending, null);
      assert.equal(document.getElementById('runtime-failure-headline').textContent, 'The flight simulation could not reconnect');
      const buttons = findAll(overlay, (node) => node.tagName === 'button' && !node.hasAttribute('hidden'));
      assert.deepEqual(buttons.map((button) => button.textContent), ['Copy report', 'Quit']);
      buttons[1].click();
      assert.equal(view.quit, true);
    }
    globalThis.document = priorDocument;
    globalThis.window = priorWindow;
  }
  assert.equal(reloads.length, 2);
});
