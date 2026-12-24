// The second-tab save guard (src/runtime/tabLock.js): the first browser tab to boot holds
// the `spaceface-save-owner` Web Lock for its page life, a second tab is denied before any
// worker or save write and gets the plain second-tab pane, and Retry rechecks the lock —
// proceeding (fresh boot) only once the owner tab has closed. No Lock API means no guard.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  SAVE_TAB_LOCK_NAME,
  SecondTabError,
  acquireSaveTabLock,
} from '../src/runtime/tabLock.js';
import { createRuntimeFailurePresenter, describeBootFailure } from '../src/ui/runtimeFailurePresenter.js';
import { fakeDom, findAll } from './helpers/fake-dom.mjs';

// A faithful LockManager stand-in for one origin: tabs share this namespace, at most one
// holder at a time, an ifAvailable miss resolves undefined without invoking the callback,
// and a grant holds until release() (owner close / simulated unload).
function stubLocks() {
  let holder = null;
  const calls = [];
  return {
    calls,
    get holder() { return holder; },
    request(name, options, callback) {
      calls.push({ name, options, hasCallback: typeof callback === 'function' });
      if (holder) return Promise.resolve(undefined);
      let finish;
      const requestPromise = new Promise((resolve) => { finish = resolve; });
      const token = { name };
      holder = {
        token,
        release() {
          if (holder?.token === token) holder = null;
          finish(undefined);
        },
      };
      const passed = Promise.resolve(callback({ name }));
      passed.catch(() => {});
      return requestPromise;
    },
  };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

test('absent Lock API proceeds unguarded and never blocks', async () => {
  assert.deepEqual(await acquireSaveTabLock({}), { granted: true, guarded: false });
  assert.deepEqual(await acquireSaveTabLock({ navigator: {} }), { granted: true, guarded: false });
  assert.deepEqual(await acquireSaveTabLock({ locks: {} }), { granted: true, guarded: false });
  assert.deepEqual(await acquireSaveTabLock({ navigator: { locks: { request: 'nope' } } }),
    { granted: true, guarded: false });
});

test('the first tab proceeds promptly and holds the save-owner lock', async () => {
  const locks = stubLocks();
  // The hold callback never resolves; acquire must still answer at once (this test ending
  // at all is half the proof) and the lock must stay held afterwards.
  const result = await acquireSaveTabLock({ locks });
  assert.deepEqual(result, { granted: true, guarded: true });
  assert.equal(locks.calls.length, 1);
  assert.equal(locks.calls[0].name, SAVE_TAB_LOCK_NAME);
  assert.equal(SAVE_TAB_LOCK_NAME, 'spaceface-save-owner');
  assert.deepEqual(locks.calls[0].options, { ifAvailable: true });
  assert.equal(locks.calls[0].hasCallback, true);
  assert.ok(locks.holder, 'the first tab keeps holding after acquire resolves');
});

test('a second tab is denied with SecondTabError carrying a recheck', async () => {
  const locks = stubLocks();
  await acquireSaveTabLock({ navigator: { locks } });
  const ownerToken = locks.holder.token;

  await assert.rejects(acquireSaveTabLock({ navigator: { locks } }), (err) => {
    assert.ok(err instanceof SecondTabError);
    assert.equal(err.name, 'SecondTabError');
    assert.match(err.message, /already open in another tab/);
    assert.equal(typeof err.recheck, 'function', 'the error can recheck once the owner closes');
    return true;
  });
  assert.equal(locks.holder.token, ownerToken, 'the denied tab never took the lock');

  // Recheck while the owner is still there: stays denied.
  const err = await acquireSaveTabLock({ locks }).catch((e) => e);
  assert.equal(await err.recheck(), false);
  assert.equal(locks.holder.token, ownerToken);
});

// --- The pane: describeBootFailure branch rendered through the live presenter -----------

function enhanceNode(node, focused) {
  node.hasAttribute = (name) => Object.prototype.hasOwnProperty.call(node.attributes, name);
  node.removeAttribute = (name) => { delete node.attributes[name]; };
  node.removeChild = (child) => {
    const index = node.children.indexOf(child);
    if (index >= 0) node.children.splice(index, 1);
    child.parentNode = null;
    return child;
  };
  node.contains = (other) => {
    for (let cur = other; cur; cur = cur.parentNode) {
      if (cur === node) return true;
    }
    return false;
  };
  const matches = (n, selector) => {
    if (selector.startsWith('.')) return n.className.split(/\s+/).includes(selector.slice(1));
    return n.tagName === selector;
  };
  const visit = (n, selector, out) => {
    for (const child of n.children || []) {
      if (matches(child, selector)) out.push(child);
      visit(child, selector, out);
    }
    return out;
  };
  node.querySelectorAll = (selector) => visit(node, selector, []);
  node.querySelector = (selector) => visit(node, selector, [])[0] || null;
  node.focus = () => { focused.push(node); };
  return node;
}

function createBootFixture() {
  const doc = fakeDom();
  const focused = [];
  const make = (tag) => enhanceNode(doc._make(tag), focused);
  doc.createElement = make;
  const host = {
    listeners: [],
    addEventListener(type, fn) { this.listeners.push({ type, fn }); },
    removeEventListener(type, fn) {
      const index = this.listeners.findIndex((l) => l.type === type && l.fn === fn);
      if (index >= 0) this.listeners.splice(index, 1);
    },
    location: { reloads: 0, reload() { this.reloads++; } },
  };
  doc.defaultView = host;
  const overlay = make('div');
  overlay.id = 'boot-overlay';
  overlay.classList.add('hidden');
  overlay.setAttribute('aria-busy', 'true');
  const lockup = make('div');
  lockup.className = 'boot-lockup';
  lockup.textContent = 'Initializing systems…';
  overlay.appendChild(lockup);
  doc.head.appendChild(overlay);
  return { doc, host, overlay, focused };
}

function withDocument(doc, fn) {
  const previous = globalThis.document;
  globalThis.document = doc;
  try {
    return fn();
  } finally {
    globalThis.document = previous;
  }
}

// canQuit() reads the GLOBAL window (the desktop shell's hooks); a browser tab has none.
function withGlobalWindow(value, fn) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value });
  try {
    return fn();
  } finally {
    if (previous) Object.defineProperty(globalThis, 'window', previous);
    else delete globalThis.window;
  }
}

function paneOf(fixture) {
  return findAll(fixture.overlay, (n) => n.classList.contains('sf-state'))[0];
}

test('the denied second tab actually renders the second-tab pane: plain copy, Retry, no Quit', async () => {
  const locks = stubLocks();
  await acquireSaveTabLock({ locks }); // the owner tab
  const denied = await acquireSaveTabLock({ locks }).catch((e) => e);
  assert.equal(denied.name, 'SecondTabError');

  const spec = describeBootFailure(denied);
  assert.equal(spec.code, 'SECOND_TAB');
  assert.equal(spec.verbLabel, 'Try again');
  assert.equal(spec.offerQuit, undefined, 'a browser tab is never offered a dead Quit');
  assert.equal(typeof spec.onActivate, 'function', 'Retry rechecks the lock');

  const fixture = createBootFixture();
  let restarts = 0;
  const presenter = createRuntimeFailurePresenter({
    document: fixture.doc,
    host: fixture.host,
    onRestart() { restarts++; },
  });
  try {
    const shown = withGlobalWindow(undefined,
      () => withDocument(fixture.doc, () => presenter.show(spec)));
    assert.equal(shown, true);
    const pane = paneOf(fixture);
    assert.ok(pane, 'the pane rendered');
    assert.match(pane.textContent, /SpaceFace is already open in another tab — close that one first\./);
    assert.match(pane.textContent, /saved games are unaffected/);
    assert.equal(pane.querySelector('.sf-state__word').textContent, 'SECOND TAB');
    assert.equal(pane.sfQuitButton, undefined, 'no Quit button in the browser');
    assert.equal(pane.sfStateVerb.children[0].textContent, 'Try again');
    assert.equal(pane.sfStateVerb.hasAttribute('hidden'), false, 'Retry is visible and reachable');
    assert.equal(fixture.focused.at(-1), pane.sfStateVerb, 'focus lands on Retry');
    assert.equal(fixture.overlay.classList.contains('hidden'), false);

    // Retry while the owner tab is still open: recheck denies, no restart, pane stays.
    const ownerToken = locks.holder.token;
    withDocument(fixture.doc, () => pane.sfStateVerb.click());
    await flush();
    await flush();
    assert.equal(restarts, 0, 'a denied recheck never restarts into a doomed boot');
    assert.equal(locks.holder.token, ownerToken);
    assert.equal(paneOf(fixture), pane, 'still on the same pane');

    // The owner tab closes. Retry now rechecks, takes the lock, and the presenter restarts
    // into a fresh boot — which, after the simulated unload releases this page, acquires
    // the lock again and proceeds. That is the granted path end to end.
    locks.holder.release();
    withDocument(fixture.doc, () => pane.sfStateVerb.click());
    await flush();
    await flush();
    assert.equal(restarts, 1, 'a granted recheck restarts into a fresh boot');
    assert.ok(locks.holder && locks.holder.token !== ownerToken,
      'the recheck itself took the lock for this page');
    locks.holder.release(); // the restart reloads: this page unloads, its lock frees
    const freshBoot = await acquireSaveTabLock({ locks });
    assert.deepEqual(freshBoot, { granted: true, guarded: true },
      'the fresh boot after Retry proceeds under the lock');
  } finally {
    presenter.destroy();
  }
});

test('a SecondTabError without a recheck still renders Retry (the presenter restart rechecks via reboot)', () => {
  const err = new SecondTabError();
  const spec = describeBootFailure(err);
  assert.equal(spec.code, 'SECOND_TAB');
  assert.equal(spec.onActivate, undefined);
  assert.equal(spec.offerQuit, undefined);

  const fixture = createBootFixture();
  let restarts = 0;
  const presenter = createRuntimeFailurePresenter({
    document: fixture.doc,
    host: fixture.host,
    onRestart() { restarts++; },
  });
  try {
    const shown = withGlobalWindow(undefined,
      () => withDocument(fixture.doc, () => presenter.show(spec)));
    assert.equal(shown, true);
    const pane = paneOf(fixture);
    assert.match(pane.textContent, /already open in another tab/);
    withDocument(fixture.doc, () => pane.sfStateVerb.click());
    assert.equal(restarts, 1, 'Retry restarts; the fresh boot re-attempts the lock first');
  } finally {
    presenter.destroy();
  }
});

test('boot takes the tab lock before joining the title census load and adopting the worker', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const body = main.indexOf('async function bootBody');
  const lock = main.indexOf('acquireSaveTabLock(window)', body);
  const census = main.indexOf('loadPageCensus(', body);
  const worker = main.indexOf('adoptPageSimulation({', body);
  assert.ok(body > 0, 'bootBody exists');
  assert.ok(lock > body, 'the lock is taken inside bootBody');
  assert.ok(census > lock, 'bootBody takes the lock before joining the page load');
  assert.ok(worker > lock, 'bootBody takes the lock before adopting the worker');
  assert.match(main, /import \{ acquireSaveTabLock \} from '\.\/runtime\/tabLock\.js';/);
});
