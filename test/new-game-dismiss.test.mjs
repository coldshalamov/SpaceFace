import assert from 'node:assert/strict';
import test from 'node:test';

import { showFirstRunSplash } from '../src/ui/screens/newGame.js';

// The splash's window capture listener is the first handler a press meets after Launch.
// These tests pin the consume-once contract with a fake window/document: the dismissing
// press is consumed, the next press and key releases are not, early (<400 ms) presses and
// presses aimed at a text field neither dismiss nor are consumed.

function fakeElement(tagName = 'DIV') {
  const classes = new Set();
  const el = {
    tagName,
    className: '',
    textContent: '',
    parentNode: null,
    children: [],
    classList: {
      add: (...names) => names.forEach((n) => classes.add(n)),
      remove: (...names) => names.forEach((n) => classes.delete(n)),
      contains: (name) => classes.has(name),
    },
    setAttribute() {},
    appendChild(child) {
      child.parentNode = el;
      el.children.push(child);
      return child;
    },
    remove() {
      if (el.parentNode) {
        const siblings = el.parentNode.children;
        const index = siblings.indexOf(el);
        if (index >= 0) siblings.splice(index, 1);
        el.parentNode = null;
      }
    },
  };
  return el;
}

function fakeEvent(type, target) {
  return {
    type,
    target,
    defaultPrevented: false,
    propagationStopped: false,
    immediatePropagationStopped: false,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { this.propagationStopped = true; },
    stopImmediatePropagation() { this.immediatePropagationStopped = true; },
  };
}

function setup(t) {
  const listeners = new Map();
  const fakeWindow = {
    addEventListener(type, fn, capture) {
      const list = listeners.get(type) || [];
      list.push({ fn, capture: capture === true });
      listeners.set(type, list);
    },
    removeEventListener(type, fn, capture) {
      const list = listeners.get(type) || [];
      listeners.set(type, list.filter((entry) => !(entry.fn === fn && entry.capture === (capture === true))));
    },
  };
  const root = fakeElement('DIV');
  const fakeDocument = {
    createElement: (tagName) => fakeElement(String(tagName).toUpperCase()),
    getElementById: (id) => (id === 'ui-root' ? root : null),
    body: fakeElement('BODY'),
  };
  const emitted = [];
  const ctx = {
    pageProfile: { getItem: () => null, setItem: () => {} },
    bus: { emit: (name, payload) => emitted.push({ name, payload }) },
  };

  let now = 1000;
  const realNow = Date.now;
  const previousWindow = globalThis.window;
  const previousDocument = globalThis.document;
  globalThis.window = fakeWindow;
  globalThis.document = fakeDocument;
  Date.now = () => now;

  t.after(() => {
    Date.now = realNow;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  });

  return {
    ctx,
    emitted,
    root,
    advance: (ms) => { now += ms; },
    dispatch(type, event) {
      for (const entry of [...(listeners.get(type) || [])]) entry.fn(event);
      return event;
    },
    listenerCount: (type) => (listeners.get(type) || []).length,
    doneCount: () => emitted.filter((e) => e.name === 'ui:firstRunSplash:done').length,
  };
}

function assertConsumed(event) {
  assert.equal(event.defaultPrevented, true, 'dismissing press must be preventDefaulted');
  assert.equal(event.propagationStopped, true, 'dismissing press must not reach handlers under the splash');
  assert.equal(event.immediatePropagationStopped, true, 'dismissing press must stop same-node capture listeners');
}

function assertUntouched(event) {
  assert.equal(event.defaultPrevented, false);
  assert.equal(event.propagationStopped, false);
  assert.equal(event.immediatePropagationStopped, false);
}

test('dismissing keydown is consumed once; the next legitimate press passes', (t) => {
  const h = setup(t);
  showFirstRunSplash(h.ctx);
  assert.equal(h.listenerCount('keydown'), 1);
  assert.equal(h.listenerCount('keyup'), 0, 'splash must never listen for key releases');

  h.advance(1000);
  const dismissing = h.dispatch('keydown', fakeEvent('keydown', { tagName: 'BODY' }));
  assertConsumed(dismissing);
  assert.equal(h.doneCount(), 1);
  assert.equal(h.root.children.length, 0, 'splash node is removed on dismiss');
  assert.equal(h.listenerCount('keydown'), 0, 'capture listener removed after consuming');
  assert.equal(h.listenerCount('pointerdown'), 0);

  const next = h.dispatch('keydown', fakeEvent('keydown', { tagName: 'BODY' }));
  assertUntouched(next);
  assert.equal(h.doneCount(), 1, 'done fires exactly once');
});

test('dismissing pointerdown is consumed the same way', (t) => {
  const h = setup(t);
  showFirstRunSplash(h.ctx);

  h.advance(1000);
  const dismissing = h.dispatch('pointerdown', fakeEvent('pointerdown', { tagName: 'BODY' }));
  assertConsumed(dismissing);
  assert.equal(h.doneCount(), 1);
  assert.equal(h.listenerCount('pointerdown'), 0);

  const next = h.dispatch('pointerdown', fakeEvent('pointerdown', { tagName: 'BODY' }));
  assertUntouched(next);
  assert.equal(h.doneCount(), 1);
});

test('a press inside the 400 ms launch guard neither dismisses nor is consumed', (t) => {
  const h = setup(t);
  showFirstRunSplash(h.ctx);

  h.advance(200);
  const early = h.dispatch('keydown', fakeEvent('keydown', { tagName: 'BODY' }));
  assertUntouched(early);
  assert.equal(h.doneCount(), 0);
  assert.equal(h.listenerCount('keydown'), 1, 'guard press leaves the listener armed');
  assert.equal(h.root.children.length, 1, 'splash still up');

  h.advance(500);
  const dismissing = h.dispatch('keydown', fakeEvent('keydown', { tagName: 'BODY' }));
  assertConsumed(dismissing);
  assert.equal(h.doneCount(), 1);
});

test('a press aimed at a text field keeps precedence: no dismiss, no consume', (t) => {
  const h = setup(t);
  showFirstRunSplash(h.ctx);

  h.advance(1000);
  const typing = h.dispatch('keydown', fakeEvent('keydown', { tagName: 'INPUT' }));
  assertUntouched(typing);
  assert.equal(h.doneCount(), 0);
  assert.equal(h.listenerCount('keydown'), 1);

  const dismissing = h.dispatch('keydown', fakeEvent('keydown', { tagName: 'BODY' }));
  assertConsumed(dismissing);
  assert.equal(h.doneCount(), 1);
});

test('key releases are never consumed and never dismiss', (t) => {
  const h = setup(t);
  showFirstRunSplash(h.ctx);

  h.advance(1000);
  const release = h.dispatch('keyup', fakeEvent('keyup', { tagName: 'BODY' }));
  assertUntouched(release);
  assert.equal(h.doneCount(), 0, 'a lone release must not dismiss the splash');
  assert.equal(h.listenerCount('keydown'), 1);

  const dismissing = h.dispatch('keydown', fakeEvent('keydown', { tagName: 'BODY' }));
  assertConsumed(dismissing);
  assert.equal(h.doneCount(), 1);

  const releaseAfter = h.dispatch('keyup', fakeEvent('keyup', { tagName: 'BODY' }));
  assertUntouched(releaseAfter);
});
