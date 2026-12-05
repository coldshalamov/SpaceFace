// Sound must unlock on the first input a phone counts as a user activation, and one missed unlock
// must never leave the game silent for the session (iPhone: a touch activates on pointerup/touchend,
// not pointerdown; WebKit parks a resume() made outside an activation instead of rejecting it).
import assert from 'node:assert/strict';
import test from 'node:test';

import { audio, AUDIO_UNLOCK_EVENTS } from '../src/audio/audioSystem.js';

async function settle() {
  for (let i = 0; i < 6; i++) await Promise.resolve();
}

// A window stub that keeps real add/remove semantics (type + listener + capture flag).
function fakeWindow() {
  const listeners = [];
  const removed = [];
  return {
    listeners,
    removed,
    addEventListener(type, listener, options) {
      const capture = typeof options === 'boolean' ? options : !!(options && options.capture);
      if (listeners.some((l) => l.type === type && l.listener === listener && l.capture === capture)) return;
      listeners.push({ type, listener, capture, options });
    },
    removeEventListener(type, listener, options) {
      const capture = typeof options === 'boolean' ? options : !!(options && options.capture);
      const index = listeners.findIndex((l) => l.type === type && l.listener === listener && l.capture === capture);
      removed.push({ type, capture });
      if (index >= 0) listeners.splice(index, 1);
    },
    dispatch(type) {
      for (const l of listeners.slice()) if (l.type === type) l.listener({ type, isTrusted: true });
    },
  };
}

// A context that behaves like WebKit: a resume() the platform will not honour stays pending.
function fakeContext(state = 'suspended') {
  const ctx = {
    state,
    resumeCalls: 0,
    stateListener: null,
    // Each call decides how its promise behaves; default: the platform honours it.
    nextResume: 'honour',
    resume() {
      ctx.resumeCalls++;
      const mode = ctx.nextResume;
      if (mode === 'park') return new Promise(() => {}); // never settles (WebKit outside activation)
      ctx.state = 'running';
      return Promise.resolve();
    },
    suspend() {
      ctx.state = 'suspended';
      return Promise.resolve();
    },
    addEventListener(type, listener) {
      assert.equal(type, 'statechange');
      ctx.stateListener = listener;
    },
    removeEventListener() {},
    setState(next) {
      ctx.state = next;
      if (ctx.stateListener) ctx.stateListener();
    },
  };
  return ctx;
}

function createHost(ctx, { muted = false } = {}) {
  const host = Object.create(audio);
  host.state = { settings: { audio: { muted } } };
  host.rt = {
    ctx,
    _rafId: 0,
    _lifecycleSuspended: false,
    _lifecycleReason: null,
    _resumeAfterLifecycle: false,
    _lifecycleSuspendPromise: null,
    _resumePromise: null,
    _contextEverRan: !!ctx && ctx.state === 'running',
    _contextStateChangeHandler: null,
    _lastWallTime: 12,
    stems: { A: null, B: null, C: null, D: null, E: null },
  };
  host.schedulerResumes = 0;
  host.rt.stems.A = {
    pauseScheduler() {},
    resumeScheduler() { host.schedulerResumes++; },
  };
  return host;
}

// rAF stub: hands out ids but never runs the audio frame body (it would post background work).
function withEnv(win, fn) {
  const prevWindow = globalThis.window;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancel = globalThis.cancelAnimationFrame;
  let nextId = 1;
  globalThis.window = win;
  globalThis.requestAnimationFrame = () => nextId++;
  globalThis.cancelAnimationFrame = () => {};
  const restore = () => {
    if (prevWindow === undefined) delete globalThis.window; else globalThis.window = prevWindow;
    if (prevRaf === undefined) delete globalThis.requestAnimationFrame; else globalThis.requestAnimationFrame = prevRaf;
    if (prevCancel === undefined) delete globalThis.cancelAnimationFrame; else globalThis.cancelAnimationFrame = prevCancel;
  };
  return Promise.resolve().then(fn).finally(restore);
}

test('unlock listens on every activation input, including the touch ones an iPhone uses', () => {
  for (const type of ['pointerup', 'touchend', 'click']) {
    assert.ok(AUDIO_UNLOCK_EVENTS.includes(type),
      `${type} is where a touch becomes a user activation; without it an iPhone can stay silent`);
  }
  for (const type of ['pointerdown', 'keydown']) {
    assert.ok(AUDIO_UNLOCK_EVENTS.includes(type), `${type} keeps the earliest unlock for mouse and keyboard`);
  }
});

test('init binds the unlock listeners in capture phase, re-init never stacks them, destroy removes them all', async () => {
  const win = fakeWindow();
  await withEnv(win, () => {
    const bus = { on() { return () => {}; }, emit() {} };
    const state = {
      mode: 'menu',
      playerId: 0,
      entities: new Map(),
      entityList: [],
      settings: { audio: { master: 0.55, sfx: 0.7, music: 0.32, muted: true }, video: {} },
      ui: { docked: false },
      world: {},
      input: { actions: {} },
    };
    const host = Object.create(audio);
    host.init({ state, bus, helpers: {} });
    const unlock = () => win.listeners.filter((l) => AUDIO_UNLOCK_EVENTS.includes(l.type));
    assert.deepEqual(unlock().map((l) => l.type).sort(), [...AUDIO_UNLOCK_EVENTS].sort());
    for (const l of unlock()) {
      assert.equal(l.capture, true, `${l.type}: capture, so a control that stops propagation cannot eat the unlock`);
      assert.equal(l.options.passive, true, `${l.type}: passive, the unlock never blocks scrolling or input`);
    }

    host.init({ state, bus, helpers: {} });
    assert.equal(unlock().length, AUDIO_UNLOCK_EVENTS.length, 're-init replaces the unlock listeners, never stacks them');

    host.destroy();
    assert.equal(unlock().length, 0, 'destroy removes every unlock listener (same capture flag)');
    assert.equal(host._gestureHandler, null);
  });
});

test('a resume parked by a non-activating touch never blocks the next tap from unlocking', async () => {
  const win = fakeWindow();
  await withEnv(win, async () => {
    const ctx = fakeContext('suspended');
    const host = createHost(ctx);
    host._bindGestureUnlock();

    // pointerdown from a finger is not a user activation: WebKit parks this resume forever.
    ctx.nextResume = 'park';
    win.dispatch('pointerdown');
    assert.equal(ctx.resumeCalls, 1);
    assert.ok(host.rt._resumePromise, 'the parked resume is pending');

    // touchend is the activation: it must call resume() again rather than wait on the parked one.
    ctx.nextResume = 'honour';
    win.dispatch('touchend');
    assert.equal(ctx.resumeCalls, 2, 'the tap re-issues resume() past the parked promise');
    await settle();
    assert.equal(ctx.state, 'running');
    assert.ok(host.rt._rafId, 'the audio frame loop starts once the context runs');
    assert.equal(host.schedulerResumes, 1, 'music schedulers resume once');
    assert.equal(host.rt._resumePromise, null);
    host._unbindGestureUnlock();
  });
});

test('a WebKit tap (state stays suspended until the device starts) ends with one live loop and no stale resume', async () => {
  const win = fakeWindow();
  await withEnv(win, async () => {
    // WebKit: an honoured resume() still leaves state 'suspended' until the output device starts,
    // so the later events of the same tap (pointerup, click) arrive while it is pending.
    const ctx = fakeContext('suspended');
    const waiting = [];
    ctx.resume = () => {
      ctx.resumeCalls++;
      return new Promise((resolve) => waiting.push(resolve));
    };
    const host = createHost(ctx);
    host._bindContextState(ctx);
    host._bindGestureUnlock();

    for (const type of ['pointerdown', 'touchend', 'pointerup', 'click']) win.dispatch(type);
    assert.equal(ctx.state, 'suspended');
    assert.ok(ctx.resumeCalls >= 2, 'the activating events of the tap re-issue resume() past the pending one');

    // The device starts: state flips, statechange fires, every outstanding resume() settles.
    ctx.setState('running');
    for (const resolve of waiting.splice(0)) resolve();
    await settle();
    assert.ok(host.rt._rafId, 'the frame loop runs once the device starts');
    assert.equal(host.rt._resumePromise, null, 'no superseded resume is left pending');

    const resumes = ctx.resumeCalls;
    let ensures = 0;
    const realEnsure = host._ensureContext;
    host._ensureContext = function () { ensures++; return realEnsure.call(this); };
    for (let i = 0; i < 20; i++) {
      for (const type of ['pointerdown', 'pointerup', 'touchend', 'click']) win.dispatch(type);
    }
    assert.equal(ctx.resumeCalls, resumes, 'later taps call no resume()');
    assert.equal(ensures, 0, 'later taps do no audio work');
    host._unbindGestureUnlock();
  });
});

test('once the context runs, taps on the touch sticks do no audio work at all', async () => {
  const win = fakeWindow();
  await withEnv(win, async () => {
    const ctx = fakeContext('suspended');
    const host = createHost(ctx);
    host._bindGestureUnlock();
    win.dispatch('pointerdown'); // desktop mouse: honoured at once
    await settle();
    assert.equal(ctx.state, 'running');
    assert.ok(host.rt._rafId);
    const resumes = ctx.resumeCalls;
    const schedulerResumes = host.schedulerResumes;
    host.rt._lastWallTime = 5;
    let ensures = 0;
    const realEnsure = host._ensureContext;
    host._ensureContext = function () { ensures++; return realEnsure.call(this); };

    for (let i = 0; i < 20; i++) {
      for (const type of ['pointerdown', 'pointerup', 'touchend', 'click']) win.dispatch(type);
    }
    assert.equal(ensures, 0, 'a running context with a live loop is left alone');
    assert.equal(ctx.resumeCalls, resumes);
    assert.equal(host.schedulerResumes, schedulerResumes, 'no per-tap scheduler re-arm');
    assert.equal(host.rt._lastWallTime, 5, 'no per-tap wall-clock reset');
    host._unbindGestureUnlock();
  });
});

test('a running context whose resume promise never settled still gets its frame loop on the next tap', async () => {
  const win = fakeWindow();
  await withEnv(win, async () => {
    const ctx = fakeContext('running');
    const host = createHost(ctx);
    host.rt._resumePromise = new Promise(() => {}); // stuck: running, but the transfer never came
    host._bindGestureUnlock();

    win.dispatch('touchend');
    assert.ok(host.rt._rafId, 'the tap takes the stale transfer and starts the loop');
    assert.equal(host.schedulerResumes, 1);
    assert.equal(ctx.resumeCalls, 0, 'a running context needs no resume() call');
    assert.equal(host.rt._resumePromise, null);
    host._unbindGestureUnlock();
  });
});

test('after an iOS interruption (a call) the next tap brings sound back, even if a tap during the call parked', async () => {
  const win = fakeWindow();
  await withEnv(win, async () => {
    const ctx = fakeContext('running');
    const host = createHost(ctx);
    host._bindGestureUnlock();
    host._bindContextState(ctx);
    host._startFrameLoop();
    assert.ok(host.rt._rafId);

    // The call takes the audio session: WebKit reports 'interrupted'; the frame loop stops.
    ctx.setState('interrupted');
    assert.equal(host.rt._rafId, 0);

    // A tap during the call: resume() parks until the interruption ends.
    ctx.nextResume = 'park';
    win.dispatch('touchend');
    assert.equal(ctx.resumeCalls, 1);

    // The call ends without the platform resuming: the context drops to 'suspended'.
    ctx.setState('suspended');
    ctx.nextResume = 'honour';
    win.dispatch('touchend');
    assert.equal(ctx.resumeCalls, 2, 'the next tap re-issues resume() instead of waiting on the call-time promise');
    await settle();
    assert.equal(ctx.state, 'running');
    assert.ok(host.rt._rafId, 'the frame loop is back');
    host._unbindGestureUnlock();
  });
});

test('returning to the foreground re-issues resume past a promise parked before the page hid', async () => {
  const win = fakeWindow();
  await withEnv(win, async () => {
    const ctx = fakeContext('interrupted');
    const host = createHost(ctx);
    host.rt._contextEverRan = true;
    host._bindGestureUnlock();

    ctx.nextResume = 'park';
    win.dispatch('touchend');
    assert.equal(ctx.resumeCalls, 1);

    host.suspendForLifecycle('document-visibility');
    assert.equal(host.rt._resumeAfterLifecycle, true);
    ctx.state = 'suspended';
    ctx.nextResume = 'honour';
    host.resumeFromLifecycle('restore-frame-complete');
    await settle();
    assert.equal(ctx.resumeCalls, 2, 'the visibility return does not wait on the parked promise');
    assert.equal(ctx.state, 'running');
    assert.ok(host.rt._rafId);
    host._unbindGestureUnlock();
  });
});

test('a visibility return still never resumes an autoplay-locked context the game never ran', async () => {
  const ctx = fakeContext('suspended');
  const host = createHost(ctx);
  ctx.nextResume = 'park';
  host._resumeAudioContext(true, true); // a non-activating gesture parked a resume
  assert.equal(ctx.resumeCalls, 1);

  host.suspendForLifecycle('hidden');
  host.resumeFromLifecycle('restore-frame-complete');
  await settle();
  assert.equal(ctx.resumeCalls, 1, 'lifecycle return keeps the autoplay gate: only a gesture may unlock');
});

test('muted, lifecycle-suspended and destroyed runtimes stay inert under taps', async () => {
  const win = fakeWindow();
  await withEnv(win, async () => {
    const muted = createHost(fakeContext('suspended'), { muted: true });
    muted._bindGestureUnlock();
    win.dispatch('touchend');
    assert.equal(muted.rt.ctx.resumeCalls, 0, 'muted audio never claims the device');
    muted._unbindGestureUnlock();

    const hidden = createHost(fakeContext('suspended'));
    hidden.rt._lifecycleSuspended = true;
    hidden._bindGestureUnlock();
    win.dispatch('touchend');
    assert.equal(hidden.rt.ctx.resumeCalls, 0, 'a hidden page never resumes from a tap');
    hidden._unbindGestureUnlock();

    const dead = createHost(fakeContext('suspended'));
    dead._bindGestureUnlock();
    const handler = dead._gestureHandler;
    dead.rt._destroyed = true;
    handler({ type: 'touchend' });
    assert.equal(dead.rt.ctx.resumeCalls, 0);
    dead._unbindGestureUnlock();
    assert.equal(win.listeners.length, 0);
  });
});

test('ordinary resume callers still share one pending resume', () => {
  const ctx = fakeContext('suspended');
  ctx.nextResume = 'park';
  const host = createHost(ctx);
  host.rt._contextEverRan = true;
  host.rt._resumeAfterLifecycle = true;
  const first = host._resumeAudioContext(false);
  const second = host._resumeAudioContext(false);
  assert.equal(second, first, 'device-follow and suspend-completion retries do not stack resume() calls');
  assert.equal(ctx.resumeCalls, 1);
});
