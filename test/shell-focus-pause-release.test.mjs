// Shell-focus pause release — the native shell lifecycle port is authoritative
// about focus on Electron (electron/main.cjs publishes win.isFocused() state),
// while the focus-loss pause hold is only cleared by the DOM focus/input path.
// A blur that never gets a matching DOM focus event leaves 'window-focus-loss'
// holding the clock at scale 0 even though the native window is confirmed
// focused. An accepted 'foreground-visible' command must release that hold —
// and only that hold.
import test from 'node:test';
import assert from 'node:assert/strict';

import { startLoop } from '../src/core/loop.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { createLaneSystemFacade } from '../src/runtime/laneSystemFacades.js';
import { createBus } from '../src/core/eventBus.js';
import { createLeanWorkerHarness } from '../scripts/test-kit/leanWorkerHarness.mjs';
import {
  FOCUS_LOSS_TIME_SOURCE,
  syncFocusLossHold,
} from '../src/core/focusLossHold.js';
import { createTimeEffects } from '../src/core/timeEffects.js';

const UI_SOURCE = 'ui:pausing-screen';

function createRaf() {
  let nextId = 1;
  const pending = new Map();
  return {
    requestFrame(callback) {
      const id = nextId++;
      pending.set(id, callback);
      return id;
    },
    cancelFrame(id) {
      pending.delete(id);
    },
    flushOne(now) {
      const entry = pending.entries().next().value;
      assert.ok(entry, 'expected one presentation callback');
      pending.delete(entry[0]);
      entry[1](now);
    },
    count: () => pending.size,
  };
}

function createFocusTarget() {
  const listeners = new Map();
  return {
    addEventListener(type, listener) {
      listeners.set(type, listener);
    },
    removeEventListener(type, listener) {
      if (listeners.get(type) === listener) listeners.delete(type);
    },
    emit(type) {
      const listener = listeners.get(type);
      assert.ok(listener, `expected a ${type} listener`);
      listener();
    },
  };
}

async function createLane(state) {
  const posts = [];
  let receive = null, lean;
  const lane = createSimLaneRuntime({
    state,
    bus: createBus(),
    registry: {},
    flags: { lane: 'worker', warnings: [], sab: false },
    channelFactory: () => ({
      post(message) {
        posts.push(message);
      },
      onMessage(handler) { receive = handler; },
      terminate() {},
    }),
  });
  lean = createLeanWorkerHarness({ init: posts[0], host: null });
  receive({ kind: 'ready', seq: posts[0].seq, leanTransport: lean.ready });
  await lane.readyPromise;
  return { lane, posts, step(tick) {
    lean.publish({ tick, stateTick: tick, lifecycleGeneration: 0, simTime: tick / 60,
      clockDiagnostics: { steps: tick }, events: [] }, { deliver: receive });
  } };
}

async function createHarness({ state, visibilityTarget = new EventTarget() } = {}) {
  const raf = createRaf();
  let now = 1000;
  const focusTarget = createFocusTarget();
  let shellListener = null;
  const lifecyclePort = {
    subscribe(listener) {
      shellListener = listener;
      return () => { shellListener = null; };
    },
  };
  visibilityTarget.visibilityState = 'visible';
  const authoredEntities = state.entities instanceof Map ? [...state.entities] : [];
  const { lane, posts, step } = await createLane(state);
  // createSimLaneRuntime swaps state.entities for the lane read model; the focused
  // fixture rows belong in that map so the presented state stays the authored state.
  if (authoredEntities.length) {
    for (const [id, row] of authoredEntities) state.entities.set(id, row);
    state.entityList.length = 0;
    for (const row of state.entities.values()) state.entityList.push(row);
  }
  const controller = startLoop(state, {
    renderUpdate() {
      if (state.render) state.render.worldSubmittedFrames = (state.render.worldSubmittedFrames || 0) + 1;
    },
    get: createLaneSystemFacade({ state }),
  }, {
    simulationRunner: lane.runner,
    requestFrame: raf.requestFrame,
    cancelFrame: raf.cancelFrame,
    nowMs: () => now,
    visibilityTarget,
    focusTarget,
    inputResumeTarget: null,
    lifecyclePort,
  });
  return { raf, focusTarget, controller, posts, lane, shell: (command) => shellListener(command),
    frame(ms = 17) { now += ms; if (state.timeScale > 0) step((state.tick || 0) + 1); raf.flushOne(now); } };
}

function createState(overrides = {}) {
  return {
    accumulator: 0, timeScale: 1, tick: 0, simTime: 0, mode: 'flight',
    input: { actions: {} }, entities: new Map(), entityList: [],
    ui: { screenStack: [] }, meta: { seed: 1 }, world: {}, settings: { video: {} },
    ...overrides,
  };
}

function pausedSources(state) {
  return Object.keys(createTimeEffects(state).describeRequests()).sort();
}

test('accepted foreground-visible shell command releases the blur hold', async () => {
  const state = createState();
  const { focusTarget, controller, lane, shell } = await createHarness({ state });

  focusTarget.emit('blur');
  assert.equal(state.timeScale, 0, 'DOM blur must raise the focus-loss pause');
  assert.deepEqual(pausedSources(state), [FOCUS_LOSS_TIME_SOURCE]);

  // The native window reports focused, but no DOM focus event arrives — the
  // dropped-event shape the shell command exists to cover.
  shell({ state: 'foreground-visible', sequence: 1, reason: 'focus' });
  assert.equal(controller.getDiagnostics().shellState, 'foreground-visible');
  assert.equal(state.timeScale, 1,
    'an accepted foreground-visible command must release the window-focus-loss hold');
  assert.deepEqual(pausedSources(state), []);

  controller.stop();
  lane.close();
});

test('foreground-visible releases only window-focus-loss, not independent holds', async () => {
  const state = createState();
  const { focusTarget, controller, lane, shell } = await createHarness({ state });

  focusTarget.emit('blur');
  createTimeEffects(state).set(UI_SOURCE, { scale: 0 });
  assert.equal(state.timeScale, 0);
  assert.deepEqual(pausedSources(state), [FOCUS_LOSS_TIME_SOURCE, UI_SOURCE].sort());

  shell({ state: 'foreground-visible', sequence: 1, reason: 'focus' });
  assert.deepEqual(pausedSources(state), [UI_SOURCE],
    'a menu/photo hold owned by another source must survive the focus release');
  assert.equal(state.timeScale, 0, 'the independent hold still pauses the clock');

  createTimeEffects(state).clear(UI_SOURCE);
  assert.equal(state.timeScale, 1);

  controller.stop();
  lane.close();
});

test('invalid, stale, and non-foreground shell commands keep the blur hold', async () => {
  const state = createState();
  const { focusTarget, controller, lane, shell } = await createHarness({ state });

  focusTarget.emit('blur');
  assert.equal(state.timeScale, 0);

  // A genuinely backgrounded shell must not release the focus pause.
  shell({ state: 'hidden-or-minimized', sequence: 1, reason: 'minimize' });
  assert.equal(state.timeScale, 0, 'hidden/minimized keeps the blur hold');
  assert.deepEqual(pausedSources(state), [FOCUS_LOSS_TIME_SOURCE]);

  // Rejected commands never reach the release: stale sequence and bad shape.
  shell({ state: 'foreground-visible', sequence: 0, reason: 'focus' });
  shell({ state: 'foreground-visible', reason: 'focus' });
  assert.equal(state.timeScale, 0, 'invalid commands cannot release the hold');
  const diagnostics = controller.getDiagnostics();
  assert.equal(diagnostics.invalidShellCommandCount, 2);

  // Focused and foregrounded again: the valid command still releases.
  focusTarget.emit('blur');
  shell({ state: 'foreground-visible', sequence: 2, reason: 'focus' });
  assert.equal(state.timeScale, 1);
  assert.deepEqual(pausedSources(state), []);

  // A genuinely occluded native window pauses even without a DOM blur. A stale
  // focused command and a duplicate background command cannot replay a release.
  shell({ state: 'foreground-occluded', sequence: 3, reason: 'blur' });
  shell({ state: 'foreground-visible', sequence: 2, reason: 'focus' });
  shell({ state: 'foreground-occluded', sequence: 3, reason: 'blur' });
  assert.equal(state.timeScale, 0, 'rejected commands are not release paths');
  assert.equal(controller.getDiagnostics().staleShellCommandCount, 1);
  assert.equal(controller.getDiagnostics().duplicateShellCommandCount, 1);

  controller.stop();
  lane.close();
});

test('late DOM blur cannot override accepted native foreground focus', async () => {
  const state = createState();
  const { focusTarget, controller, lane, shell } = await createHarness({ state });
  shell({ state: 'foreground-visible', sequence: 1, reason: 'focus' });
  focusTarget.emit('blur');
  assert.equal(state.timeScale, 1, 'native focus wins over a delayed DOM blur');
  assert.deepEqual(pausedSources(state), []);
  controller.stop();
  lane.close();
});

test('a delayed DOM focus cannot release the hold from a newer native blur', async () => {
  const state = createState();
  const { focusTarget, controller, lane, shell } = await createHarness({ state });
  try {
    shell({ state: 'foreground-visible', sequence: 1, reason: 'focus' });
    shell({ state: 'foreground-occluded', sequence: 2, reason: 'blur' });
    focusTarget.emit('focus');
    assert.equal(state.timeScale, 0);
    assert.deepEqual(pausedSources(state), [FOCUS_LOSS_TIME_SOURCE]);
    shell({ state: 'foreground-visible', sequence: 3, reason: 'focus' });
    assert.equal(state.timeScale, 1);
  } finally {
    controller.stop();
    lane.close();
  }
});

test('native occlusion pauses without DOM blur and native focus resumes without DOM focus', async () => {
  const state = createState();
  const { focusTarget, controller, lane, shell } = await createHarness({ state });
  shell({ state: 'foreground-visible', sequence: 1, reason: 'focus' });
  shell({ state: 'foreground-occluded', sequence: 2, reason: 'blur' });
  assert.equal(state.timeScale, 0);
  assert.deepEqual(pausedSources(state), [FOCUS_LOSS_TIME_SOURCE]);
  shell({ state: 'foreground-visible', sequence: 3, reason: 'focus' });
  assert.equal(state.timeScale, 1);
  focusTarget.emit('blur');
  assert.equal(state.timeScale, 1, 'a late DOM event cannot orphan the pause again');
  controller.stop();
  lane.close();
});

// The 1 Hz flight recorder beats on its own interval clock, not from the frame loop. Hand the
// runner a window whose setInterval the test drives, one beat per ~1 s of frames.
function installWitnessClock(t) {
  const clock = { beat: null, frames: 0 };
  globalThis.window = { setInterval(fn) { clock.beat = fn; return 1; }, clearInterval() { clock.beat = null; } };
  t.after(() => { delete globalThis.window; });
  clock.frame = (h) => { h.frame(); if (++clock.frames % 59 === 0) clock.beat?.(); };
  return clock;
}

test('a silent pose hold records the actual pause owner while world submissions continue', async (t) => {
  const state = createState({
    playerId: 1, render: { worldSubmittedFrames: 0 },
    entities: new Map([[1, { pos: { x: 10, z: 20 }, vel: { x: 200, z: 0 } }]]),
  });
  const clock = installWitnessClock(t);
  const h = await createHarness({ state });
  assert.equal(typeof clock.beat, 'function', 'the witness runs on its own clock');
  const reports = [];
  const original = console.info;
  console.info = (prefix, payload) => { if (prefix === '[world-motion-hold]') reports.push(JSON.parse(payload)); };
  try {
    h.shell({ state: 'foreground-occluded', sequence: 1, reason: 'blur' });
    for (let i = 0; i < 180; i++) clock.frame(h);
    assert.equal(reports.length, 1, 'repeated held frames produce one bounded report');
    assert.equal(reports[0].clockScale, 0);
    assert.equal(reports[0].pauseRequests[FOCUS_LOSS_TIME_SOURCE].scale, 0);
    assert.equal(reports[0].shellState, 'foreground-occluded');
    assert.ok(reports[0].worldSubmissions > 0);
    assert.equal(state.timeScale, 0, 'observation does not clear or create pause requests');
  } finally { console.info = original; h.controller.stop(); h.lane.close(); }
});

test('ordinary movement and a resting ship do not report a motion hold', async (t) => {
  const player = { pos: { x: 10, z: 20 }, vel: { x: 200, z: 0 } };
  const state = createState({
    playerId: 1, render: { worldSubmittedFrames: 0 }, entities: new Map([[1, player]]),
  });
  const clock = installWitnessClock(t);
  const h = await createHarness({ state });
  let reports = 0;
  const original = console.info;
  console.info = (prefix) => { if (prefix === '[world-motion-hold]') reports++; };
  try {
    for (let i = 0; i < 180; i++) { player.pos.x++; state.simTime += 1 / 60; clock.frame(h); }
    player.vel.x = 0;
    for (let i = 0; i < 180; i++) clock.frame(h);
    assert.equal(reports, 0);
  } finally { console.info = original; h.controller.stop(); h.lane.close(); }
});

test('one hidden tab releases the worker once and stale visibility cannot cancel native flight', async (t) => {
  const visibility = Object.assign(new EventTarget(), { visibilityState: 'visible', getElementById: () => null });
  globalThis.document = visibility;
  globalThis.window = Object.assign(new EventTarget(), { requestAnimationFrame: () => 1, cancelAnimationFrame() {} });
  t.after(() => { delete globalThis.document; delete globalThis.window; });
  const h = await createHarness({ state: createState(), visibilityTarget: visibility });
  t.after(() => { h.controller.stop(); h.lane.close(); });
  const hides = () => h.posts.flatMap(p => p.commands || []).filter(e => e.p?.d?.type === 'blur').length;
  visibility.visibilityState = 'hidden';
  visibility.dispatchEvent(new Event('visibilitychange'));
  assert.equal(hides(), 1);
  assert.equal(h.controller.isSuspended(), true);
  h.shell({ state: 'foreground-visible', sequence: 1, reason: 'focus' });
  h.frame();
  visibility.dispatchEvent(new Event('visibilitychange'));
  assert.equal(hides(), 1, 'the native window owns visibility after focus returns');
});
