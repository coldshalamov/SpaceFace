// Board row 301 (AUDIO-DEVICE-FOLLOW): the mix follows an output-device change without a silent
// launch or doubled loops. Nothing in src/ or electron/ handled devicechange before this.

import assert from 'node:assert/strict';
import test from 'node:test';

import { audio } from '../src/audio/audioSystem.js';
import {
  DEVICE_CHANGE_SETTLE_MS,
  bindOutputDeviceFollow,
  planDeviceChange,
  planSinkRebind,
} from '../src/audio/outputDeviceFollow.js';

function host(ctx, over = {}) {
  const h = Object.create(audio);
  h.bus = { emitted: [], emit(name, payload) { this.emitted.push([name, payload]); } };
  h._isMuted = () => over.muted === true;
  h._loadElementaryRenderer = async () => class {
    initialize() { return { connect() {}, disconnect() {} }; }
    render() {}
  };
  h._resumeMusicSchedulers = () => { h.schedulerResumes = (h.schedulerResumes || 0) + 1; };
  h.rt = {
    ctx,
    _lifecycleSuspended: over.lifecycleSuspended === true,
    _resumeAfterLifecycle: false,
    _resumePromise: null,
    _contextEverRan: over.everRan !== false,
    stems: { A: null, B: null, C: null, D: null },
  };
  return h;
}

function fakeCtx(state) {
  return {
    state,
    resumes: 0,
    createChannelSplitter() { return { connect() {}, disconnect() {} }; },
    suspend() { this.state = 'suspended'; return Promise.resolve(); },
    resume() { this.resumes += 1; this.state = 'running'; return Promise.resolve(); },
  };
}

const settle = async () => { for (let i = 0; i < 4; i++) await Promise.resolve(); };

test('the plan: only a context that ran, stopped, and is not lifecycle-held is resumed', () => {
  const ran = { everRan: true, lifecycleSuspended: false, muted: false };
  assert.equal(planDeviceChange({ ...ran, ctxState: 'suspended' }), 'resume');
  assert.equal(planDeviceChange({ ...ran, ctxState: 'interrupted' }), 'resume');
  assert.equal(planDeviceChange({ ...ran, ctxState: 'running' }), 'none', 'a running context followed the default sink on its own');
  assert.equal(planDeviceChange({ ...ran, ctxState: 'closed' }), 'none');
  assert.equal(planDeviceChange({ ...ran, ctxState: undefined }), 'none');
  assert.equal(planDeviceChange({ ...ran, ctxState: 'suspended', everRan: false }), 'none',
    'SILENT LAUNCH: a device event is not a gesture, an autoplay-locked context stays locked');
  assert.equal(planDeviceChange({ ...ran, ctxState: 'suspended', lifecycleSuspended: true }), 'none',
    'a hidden page resumes through resumeFromLifecycle, not through a device event');
  assert.equal(planDeviceChange({ ...ran, ctxState: 'suspended', muted: true }), 'none');
});

test('a stopped, previously-running context resumes through the lifecycle owner and restarts its loops', async () => {
  const ctx = fakeCtx('suspended');
  const h = host(ctx);
  assert.equal(h._onOutputDeviceChange(), 'resume');
  await settle();
  assert.equal(ctx.resumes, 1, 'resumed exactly once');
  assert.equal(ctx.state, 'running');
  assert.equal(h.rt.ctx, ctx, 'the context is the same object: never rebuilt, so no second set of loops');
  assert.equal(h.schedulerResumes, 1, 'the paused music schedulers restart once');
  assert.equal(h.bus.emitted.length, 1);
  assert.equal(h.bus.emitted[0][0], 'audio:outputDeviceChanged');
  assert.equal(h.bus.emitted[0][1].action, 'resume');
  assert.equal(h.bus.emitted[0][1].state, 'running');
});

test('a sink change during initialization discards the old worklet and mounts one replacement', async t => {
  const ctx = fakeCtx('running');
  const h = host(ctx);
  const pending = [];
  const load = t.mock.method(h, '_loadElementaryRenderer', async () => class {
    initialize() { return new Promise(resolve => pending.push(resolve)); }
    render() {}
  });
  h._onUnlockGesture();
  await settle();
  assert.equal(pending.length, 1);
  h._onOutputDeviceChange();
  h._onOutputDeviceChange();
  assert.equal(load.mock.callCount(), 1, 'do not race addModule calls on the same context');
  const stale = { connect: t.mock.fn(), disconnect: t.mock.fn(), port: { close: t.mock.fn() } };
  pending.shift()(stale);
  await settle();
  assert.equal(stale.connect.mock.callCount(), 0);
  assert.equal(stale.disconnect.mock.callCount(), 1);
  assert.equal(stale.port.close.mock.callCount(), 1);
  assert.equal(pending.length, 1, 'only the last sink needs a new mount');
  const live = { connect: t.mock.fn(), disconnect: t.mock.fn() };
  pending.shift()(live);
  await settle();
  h._onOutputDeviceChange();
  ctx.state = 'interrupted';
  assert.equal(h._onOutputDeviceChange(), 'resume');
  await settle();
  assert.equal(load.mock.callCount(), 2, 'the ready graph follows the context');
  assert.equal(live.connect.mock.callCount(), 1);
  assert.equal(live.disconnect.mock.callCount(), 0);
  h.destroy();
  assert.equal(live.disconnect.mock.callCount(), 1);
});

test('a suspended import cannot initialize, and a worklet returned after destroy cannot connect', async t => {
  const ctx = fakeCtx('running');
  const h = host(ctx);
  let finishImport, finishInit;
  const poller = Symbol('renderer event poller');
  const clear = t.mock.method(globalThis, 'clearInterval', () => {});
  const initialize = t.mock.fn(function () {
    // WebRenderer starts polling before the worklet has sent its load message.
    this._timer = poller;
    return new Promise(resolve => { finishInit = resolve; });
  });
  const Renderer = class { initialize = initialize; };
  const warn = t.mock.method(console, 'warn', () => {});
  h._loadElementaryRenderer = () => new Promise(resolve => { finishImport = () => resolve(Renderer); });
  h._onUnlockGesture();
  h.suspendForLifecycle('hidden');
  finishImport();
  await settle();
  assert.equal(initialize.mock.callCount(), 0);
  h.resumeFromLifecycle('shown');
  await settle();
  finishImport();
  await settle();
  assert.equal(initialize.mock.callCount(), 1);
  h.destroy();
  assert.deepEqual(clear.mock.calls.map(call => call.arguments[0]), [poller],
    'closing the context can prevent the load message from ever arriving');
  const node = { connect: t.mock.fn(), disconnect: t.mock.fn() };
  finishInit(node);
  await settle();
  assert.equal(node.connect.mock.callCount(), 0);
  assert.equal(node.disconnect.mock.callCount(), 1);
  assert.equal(clear.mock.callCount(), 1);
  assert.equal(warn.mock.callCount(), 0);
});

test('a burst of device events resumes once, not once per event', async () => {
  const ctx = fakeCtx('suspended');
  const h = host(ctx);
  assert.equal(h._onOutputDeviceChange(), 'resume');
  assert.equal(h._onOutputDeviceChange(), 'none', 'the second event finds a context that is already moving');
  await settle();
  assert.equal(ctx.resumes, 1);
  assert.equal(h.schedulerResumes, 1);
});

test('a context that never ran stays locked and nothing is emitted as a launch', async () => {
  const ctx = fakeCtx('suspended');
  const h = host(ctx, { everRan: false });
  assert.equal(h._onOutputDeviceChange(), 'none');
  await settle();
  assert.equal(ctx.resumes, 0, 'no silent launch');
  assert.equal(ctx.state, 'suspended');
  assert.notEqual(h.rt._resumeAfterLifecycle, true);
});

test('a running context retargets the default sink without a second context or a resume', () => {
  const ctx = fakeCtx('running');
  const sinks = [];
  ctx.setSinkId = (id) => { sinks.push(id); return Promise.resolve(); };
  const h = host(ctx);
  assert.equal(h._onOutputDeviceChange(), 'none', 'already running: resume is not a second start');
  assert.deepEqual(sinks, [''], 'the same context follows the OS default output');
  assert.equal(ctx.resumes, 0);
  assert.equal(h.rt.ctx, ctx);
  assert.equal(h.schedulerResumes, undefined);
  assert.deepEqual(h.bus.emitted, [['audio:outputDeviceChanged', { action: 'none', sink: 'rebind-default', state: 'running' }]]);
});

test('a stopped context retargets and then resumes once', async () => {
  const ctx = fakeCtx('suspended');
  const sinks = [];
  ctx.setSinkId = (id) => { sinks.push(id); return Promise.resolve(); };
  const h = host(ctx);
  assert.equal(h._onOutputDeviceChange(), 'resume');
  await settle();
  assert.deepEqual(sinks, ['']);
  assert.equal(ctx.resumes, 1);
  assert.equal(h.rt.ctx, ctx, 'retarget does not replace the context');
  assert.equal(h.schedulerResumes, 1);
});

test('an unlocked-never or muted context does not open a device', () => {
  const locked = fakeCtx('suspended');
  locked.setSinkId = () => { throw new Error('must not open'); };
  const h = host(locked, { everRan: false });
  assert.equal(h._onOutputDeviceChange(), 'none');
  const muted = fakeCtx('running');
  let calls = 0;
  muted.setSinkId = () => { calls += 1; return Promise.resolve(); };
  const hm = host(muted, { muted: true });
  assert.equal(hm._onOutputDeviceChange(), 'none');
  assert.equal(calls, 0);
  assert.equal(planSinkRebind({
    ctxState: 'running', everRan: true, muted: false, lifecycleSuspended: true, setSinkIdAvailable: true,
  }), 'none');
  assert.equal(planSinkRebind({
    ctxState: 'closed', everRan: true, muted: false, lifecycleSuspended: false, setSinkIdAvailable: true,
  }), 'none');
});

test('a running context is left alone, and no context at all is a no-op', () => {
  const ctx = fakeCtx('running');
  const h = host(ctx);
  assert.equal(h._onOutputDeviceChange(), 'none');
  assert.equal(ctx.resumes, 0);
  const bare = host(null);
  assert.equal(bare._onOutputDeviceChange(), 'none');
  assert.deepEqual(bare.bus.emitted, []);
});

test('the binder settles a burst into one call and unbinds cleanly', () => {
  const listeners = new Map();
  const mediaDevices = {
    addEventListener: (name, fn) => listeners.set(name, fn),
    removeEventListener: (name, fn) => { if (listeners.get(name) === fn) listeners.delete(name); },
  };
  const timers = [];
  let next = 1;
  const setTimer = (fn, ms) => { const id = next++; timers.push({ id, fn, ms }); return id; };
  const clearTimer = (id) => { const i = timers.findIndex((t) => t.id === id); if (i >= 0) timers.splice(i, 1); };
  let calls = 0;
  const unbind = bindOutputDeviceFollow({ mediaDevices, onChange: () => { calls += 1; }, setTimer, clearTimer });
  const fire = listeners.get('devicechange');
  assert.equal(typeof fire, 'function');
  fire(); fire(); fire();
  assert.equal(timers.length, 1, 'only the newest settle timer is pending');
  assert.equal(timers[0].ms, DEVICE_CHANGE_SETTLE_MS);
  const fired = timers.shift();
  fired.fn();
  assert.equal(calls, 1);
  fire();
  assert.equal(timers.length, 1, 'a new burst arms a new settle');
  unbind();
  assert.equal(listeners.has('devicechange'), false);
  assert.equal(timers.length, 0, 'unbinding cancels a pending settle');
  assert.doesNotThrow(() => bindOutputDeviceFollow({ mediaDevices: null, onChange: () => {} })());
  assert.doesNotThrow(() => bindOutputDeviceFollow({ mediaDevices, onChange: null })());
});

function manualTimers() {
  const queue = [];
  let next = 1;
  return {
    queue,
    setTimer(fn, ms) { const id = next++; queue.push({ id, fn, ms }); return id; },
    clearTimer(id) { const i = queue.findIndex((t) => t.id === id); if (i >= 0) queue.splice(i, 1); },
    runNext() { const t = queue.shift(); if (!t) throw new Error('no pending timer'); t.fn(); return t; },
  };
}

function fakePage(hidden = false) {
  const listeners = new Map();
  return {
    hidden,
    visibilityState: hidden ? 'hidden' : 'visible',
    addEventListener(name, fn) { listeners.set(name, fn); },
    removeEventListener(name, fn) { if (listeners.get(name) === fn) listeners.delete(name); },
    setHidden(next) { this.hidden = next; this.visibilityState = next ? 'hidden' : 'visible'; },
    fire() { const fn = listeners.get('visibilitychange'); if (fn) fn(); },
    get hasVisibilityListener() { return listeners.has('visibilitychange'); },
  };
}

function fakeDevices() {
  const listeners = new Map();
  return {
    addEventListener(name, fn) { listeners.set(name, fn); },
    removeEventListener(name, fn) { if (listeners.get(name) === fn) listeners.delete(name); },
    fire() { const fn = listeners.get('devicechange'); if (fn) fn(); },
  };
}

test('a device change that settles while the page is hidden follows the mix when it returns', async () => {
  const ctx = fakeCtx('suspended');
  const sinks = [];
  ctx.setSinkId = (id) => { sinks.push(id); return Promise.resolve(); };
  const h = host(ctx, { lifecycleSuspended: true });
  const page = fakePage(true);
  const timers = manualTimers();
  const mediaDevices = fakeDevices();
  const unbind = bindOutputDeviceFollow({
    mediaDevices,
    onChange: () => h._onOutputDeviceChange(),
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
    visibilityTarget: page,
  });
  assert.equal(page.hasVisibilityListener, true, 'the binder must observe the page coming back');

  mediaDevices.fire();
  assert.equal(timers.queue.length, 1);
  const superseded = timers.queue[0];
  mediaDevices.fire();
  superseded.fn();
  assert.equal(h.bus.emitted.length, 0, 'a dequeued timer cannot deliver a superseded burst');
  assert.equal(timers.queue.length, 1, 'the current settle remains armed');
  timers.runNext(); // the burst settles while the pilot is away
  assert.deepEqual(sinks, [], 'the suspended mix does not retarget while the pilot is away');
  assert.equal(h.bus.emitted.length, 1);
  assert.equal(h.bus.emitted[0][1].action, 'none', 'the hidden attempt is refused, not followed');

  // The lifecycle owner resumes the mix when the page becomes present again.
  page.setHidden(false);
  h.rt._lifecycleSuspended = false;
  page.fire();
  assert.equal(timers.queue.length, 1, 'the held follow is replayed on return');
  timers.runNext();
  await settle();
  assert.deepEqual(sinks, [''], 'the mix follows the device the pilot chose while away');
  assert.equal(ctx.resumes, 1, 'it resumes once, not once per hidden burst');
  assert.equal(h.bus.emitted.length, 2);
  assert.equal(h.bus.emitted[1][0], 'audio:outputDeviceChanged');
  assert.equal(h.bus.emitted[1][1].action, 'resume');
  assert.equal(h.bus.emitted[1][1].sink, 'rebind-default');
  unbind();
});

test('a settle already queued at teardown cannot deliver into the next runtime', () => {
  const timers = manualTimers();
  const listeners = new Map();
  const mediaDevices = {
    addEventListener: (name, fn) => listeners.set(name, fn),
    // The document is gone: the binder's own teardown path treats this as best-effort.
    removeEventListener: () => { throw new Error('document is gone'); },
  };
  let calls = 0;
  const unbind = bindOutputDeviceFollow({
    mediaDevices,
    onChange: () => { calls += 1; },
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
    visibilityTarget: null,
  });
  listeners.get('devicechange')();
  const queued = timers.queue[0];
  assert.ok(queued, 'a settle is pending when teardown starts');
  unbind();
  assert.equal(timers.queue.length, 0, 'teardown cancels the pending settle');
  queued.fn(); // the host had already dispatched this timer task
  assert.equal(calls, 0, 'teardown ends the follow, including a task the host already queued');
  const stale = listeners.get('devicechange');
  assert.equal(typeof stale, 'function', 'the host kept the listener because removal failed');
  stale(); // a late device event from the dead subscription
  assert.equal(timers.queue.length, 0, 'a dead subscription cannot arm another follow');
  assert.equal(calls, 0);
});

test('the audio system binds on init and unbinds on destroy', () => {
  const h = host(fakeCtx('running'));
  let bound = 0;
  let unbound = 0;
  h._bindOutputDeviceFollow = audio._bindOutputDeviceFollow;
  const listeners = new Set();
  const original = globalThis.navigator;
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      mediaDevices: {
        addEventListener: (name, fn) => { bound += 1; listeners.add(fn); },
        removeEventListener: (name, fn) => { unbound += 1; listeners.delete(fn); },
      },
    },
  });
  try {
    h._bindOutputDeviceFollow();
    assert.equal(bound, 1);
    assert.equal(typeof h.rt._unbindOutputDeviceFollow, 'function');
    h._bindOutputDeviceFollow();
    assert.equal(bound, 2, 're-binding replaces the previous listener');
    assert.equal(unbound, 1, 'the previous listener was removed first');
    h._unbindOutputDeviceFollow();
    assert.equal(unbound, 2);
    assert.equal(listeners.size, 0);
    assert.equal(h.rt._unbindOutputDeviceFollow, null);
  } finally {
    if (original === undefined) delete globalThis.navigator;
    else Object.defineProperty(globalThis, 'navigator', { configurable: true, value: original });
  }
});

test('the real init subscribes to device changes and the real destroy removes the subscription', async () => {
  // Review R08: the test above calls the private binders directly, so it passed with both lifecycle
  // hooks deleted. This one drives audio.init / audio.destroy themselves.
  const { createBus } = await import('../src/core/eventBus.js');
  const listeners = new Map();
  const mediaDevices = {
    addEventListener: (name, fn) => listeners.set(name, fn),
    removeEventListener: (name, fn) => { if (listeners.get(name) === fn) listeners.delete(name); },
  };
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { value: { mediaDevices }, configurable: true, writable: true });
  const player = {
    id: 1, isPlayer: true, alive: true, type: 'ship', team: 'player', pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 }, hull: 100, hullMax: 100, shield: 100, shieldMax: 100, flags: {},
  };
  const state = {
    playerId: 1, tick: 0, simTime: 0,
    entities: new Map([[1, player]]), entityList: [player],
    player: { credits: 0, fuel: 100, cruise: { phase: 'idle' }, cargo: { items: {} } },
    input: { moveX: 0, moveZ: 0, brake: false, fire: false, actions: {} },
    world: { currentSectorId: 'sector_helios_prime', sectors: {}, activeSector: { stations: [] } },
    settings: {
      audio: { muted: true, master: 0.5, sfx: 0.7, music: 0.3, engine: 0.7, ambient: 0.7, combat: 0.7, ui: 0.7, comms: 0.7 },
      video: { motionReduce: true },
      accessibility: { audioCues: true, captions: false },
    },
    ui: { docked: false, screenStack: [] },
  };
  try {
    try { audio.destroy(); } catch (_) { /* a prior test may have left the singleton un-initialised */ }
    audio.init({ state, bus: createBus(), helpers: {} });
    assert.equal(typeof listeners.get('devicechange'), 'function', 'init must subscribe to devicechange by default');
    audio.destroy();
    assert.equal(listeners.has('devicechange'), false, 'destroy must remove the devicechange subscription');
    assert.equal(audio.rt?._unbindOutputDeviceFollow ?? null, null, 'no dangling unbinder is left on the runtime');
  } finally {
    try { audio.destroy(); } catch (_) { /* already destroyed */ }
    if (original) Object.defineProperty(globalThis, 'navigator', original);
    else delete globalThis.navigator;
  }
});
