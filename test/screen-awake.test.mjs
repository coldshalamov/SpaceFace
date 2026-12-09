import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { createScreenAwake } from '../src/core/screenAwake.js';

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

// A document fake driven through its real registered listeners, the same way a
// browser dispatches visibilitychange.
function fakeDoc(initialState = 'visible') {
  const listeners = new Set();
  return {
    visibilityState: initialState,
    listeners,
    addEventListener(type, cb) {
      assert.equal(type, 'visibilitychange');
      listeners.add(cb);
    },
    removeEventListener(type, cb) {
      assert.equal(type, 'visibilitychange');
      listeners.delete(cb);
    },
    setVisibility(state) {
      this.visibilityState = state;
      for (const cb of [...listeners]) cb();
    },
  };
}

function fakeSentinel() {
  const listeners = new Set();
  return {
    released: false,
    listeners,
    addEventListener(type, cb) {
      assert.equal(type, 'release');
      listeners.add(cb);
    },
    // The system taking the lock away and our own release() both surface as a
    // 'release' event on a real WakeLockSentinel.
    fireRelease() {
      for (const cb of [...listeners]) cb();
    },
    release() {
      if (this.released) return Promise.resolve();
      this.released = true;
      this.fireRelease();
      return Promise.resolve();
    },
  };
}

function fakeNav(mode) {
  const calls = [];
  const sentinels = [];
  return {
    calls,
    sentinels,
    wakeLock: {
      request(type) {
        calls.push(type);
        if (mode === 'reject') return Promise.reject(new Error('NotAllowedError'));
        if (mode === 'throw') throw new Error('NotAllowedError');
        const sentinel = fakeSentinel();
        sentinels.push(sentinel);
        return Promise.resolve(sentinel);
      },
    },
  };
}

test('screen awake: granted while visible, released on hidden, re-asked on visible again', async () => {
  const doc = fakeDoc('visible');
  const nav = fakeNav('grant');
  const awake = createScreenAwake({ nav, doc });

  await awake.start();
  await awake.start(); // idempotent: still one request
  assert.deepEqual(nav.calls, ['screen']);
  assert.equal(nav.sentinels.length, 1);
  assert.equal(nav.sentinels[0].released, false);

  doc.setVisibility('hidden');
  await flush();
  assert.equal(nav.sentinels[0].released, true);
  // Our own release must not be mistaken for the system taking the lock.
  assert.deepEqual(nav.calls, ['screen']);

  doc.setVisibility('visible');
  await flush();
  assert.deepEqual(nav.calls, ['screen', 'screen']);
  assert.equal(nav.sentinels[1].released, false);

  awake.stop();
  assert.equal(nav.sentinels[1].released, true);
  assert.equal(doc.listeners.size, 0);

  doc.setVisibility('hidden');
  doc.setVisibility('visible');
  await flush();
  assert.deepEqual(nav.calls, ['screen', 'screen'], 'no requests after stop');
});

test('screen awake: a system release while visible is re-asked once', async () => {
  const doc = fakeDoc('visible');
  const nav = fakeNav('grant');
  const awake = createScreenAwake({ nav, doc });

  await awake.start();
  assert.equal(nav.sentinels.length, 1);

  nav.sentinels[0].fireRelease();
  await flush();
  assert.deepEqual(nav.calls, ['screen', 'screen']);
  assert.equal(nav.sentinels[1].released, false);

  awake.stop();
  await flush();
  assert.deepEqual(nav.calls, ['screen', 'screen'], 'releasing on stop asks for nothing more');
});

test('screen awake: a refused lock is silent and retried at most once per visibility return', async () => {
  const doc = fakeDoc('visible');
  const nav = fakeNav('reject');
  const awake = createScreenAwake({ nav, doc });

  await awake.start();
  assert.deepEqual(nav.calls, ['screen']);

  // A further visible notification with no intervening hidden must not retry.
  doc.setVisibility('visible');
  await flush();
  assert.deepEqual(nav.calls, ['screen']);

  doc.setVisibility('hidden');
  doc.setVisibility('visible');
  await flush();
  assert.deepEqual(nav.calls, ['screen', 'screen']);

  awake.stop();
});

test('screen awake: a synchronously throwing request never breaks start', async () => {
  const doc = fakeDoc('visible');
  const nav = fakeNav('throw');
  const awake = createScreenAwake({ nav, doc });

  await awake.start();
  assert.deepEqual(nav.calls, ['screen']);
  doc.setVisibility('hidden');
  doc.setVisibility('visible');
  await flush();
  assert.deepEqual(nav.calls, ['screen', 'screen']);
  awake.stop();
});

test('screen awake: missing Wake Lock API is silent and harmless', async () => {
  const doc = fakeDoc('visible');
  for (const nav of [{}, { wakeLock: {} }, { wakeLock: { request: 'nope' } }, undefined]) {
    const awake = createScreenAwake({ nav, doc });
    await awake.start();
    doc.setVisibility('hidden');
    doc.setVisibility('visible');
    await flush();
    awake.stop();
  }
  assert.equal(doc.listeners.size, 0);
});

test('screen awake: starting while hidden asks for nothing until the page is shown', async () => {
  const doc = fakeDoc('hidden');
  const nav = fakeNav('grant');
  const awake = createScreenAwake({ nav, doc });

  await awake.start();
  assert.deepEqual(nav.calls, []);

  doc.setVisibility('visible');
  await flush();
  assert.deepEqual(nav.calls, ['screen']);

  awake.stop();
  assert.equal(nav.sentinels[0].released, true);
});

test('electron shell: the display-sleep blocker starts and stops on the window events', () => {
  const source = readFileSync(fileURLToPath(new URL('../electron/main.cjs', import.meta.url)), 'utf8');

  assert.ok(source.includes("powerSaveBlocker.start('prevent-display-sleep')"));
  assert.ok(source.includes('powerSaveBlocker.stop(id)'));

  const bindStart = source.indexOf('function bindWindowLifecycle(win) {');
  assert.notEqual(bindStart, -1, 'bindWindowLifecycle exists');
  const bindEnd = source.indexOf('\n}\n', bindStart);
  const bindBody = source.slice(bindStart, bindEnd);
  for (const eventName of ['show', 'restore', 'focus']) {
    assert.ok(bindBody.includes(`'${eventName}'`), `blocker syncs on ${eventName}`);
  }
  for (const eventName of ['blur', 'minimize', 'hide', 'closed']) {
    assert.ok(bindBody.includes(`'${eventName}'`), `blocker stops on ${eventName}`);
  }
  assert.ok(bindBody.includes('syncDisplaySleepBlocker(win)'));
  assert.ok(bindBody.includes('stopDisplaySleepBlocker()'));

  const quitStart = source.indexOf("app.on('before-quit'");
  assert.notEqual(quitStart, -1, 'before-quit hook exists');
  const quitBody = source.slice(quitStart, quitStart + 300);
  assert.ok(quitBody.includes('stopDisplaySleepBlocker()'), 'blocker stopped in before-quit');

  // Never two live at once: the single id variable gates every start.
  assert.ok(source.includes('if (displaySleepBlockerId !== null) return;'));
});

test('main boot: the browser holder starts with the runtime and stops in stopPresentation', () => {
  const source = readFileSync(fileURLToPath(new URL('../src/main.js', import.meta.url)), 'utf8');
  assert.ok(source.includes("from './core/screenAwake.js'"));
  assert.ok(source.includes('const screenAwake = createScreenAwake();'));
  assert.ok(source.includes('screenAwake.start();'));

  const stopStart = source.indexOf('stopPresentation() {');
  assert.notEqual(stopStart, -1, 'stopPresentation exists');
  const stopBody = source.slice(stopStart, source.indexOf('detachProducers', stopStart));
  assert.ok(stopBody.includes('screenAwake.stop()'), 'screenAwake released inside stopPresentation');
});
