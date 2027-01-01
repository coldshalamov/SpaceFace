// W-1 TITLE-DOORS: the title has ONE focus ladder (Tab, Shift+Tab and the arrow keys all move along the
// same ordered list), the first live door is focused when the title shows, and a door whose screen has
// not registered yet looks and reads as loading until it does.
import assert from 'node:assert/strict';
import test from 'node:test';

import { installDom } from './helpers/mini-dom.mjs';

function makeCtx(registered) {
  const listeners = new Map();
  const manager = {
    hasScreen: (id) => registered.has(id),
    pushScreen: (id) => { manager.pushed.push(id); },
    syncVisibility() {},
    pushed: [],
  };
  return {
    manager,
    ctx: {
      screenManager: manager,
      state: { mode: 'menu', settings: {} },
      registry: { get: () => null },
      bus: {
        emit(name, payload) { for (const fn of listeners.get(name) || []) fn(payload); },
        on(name, fn) {
          if (!listeners.has(name)) listeners.set(name, []);
          listeners.get(name).push(fn);
          return () => {};
        },
      },
    },
  };
}

// The harness has no layout: a word is "on screen" unless it or an ancestor is hidden.
function giveLayout(doc) {
  const create = doc.createElement;
  doc.createElement = (tag) => {
    const node = create(tag);
    // the harness's dataset is a plain object; a real one is the data-* attributes, which the ladder queries
    node.dataset = new Proxy({}, {
      set(target, prop, value) {
        target[prop] = value;
        node.attributes['data-' + String(prop).replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())] = String(value);
        return true;
      },
    });
    node.style.removeProperty = (name) => { delete node.style[name]; };
    node.getClientRects = () => {
      for (let n = node; n && n.nodeType === 1; n = n.parentNode) if (n.hasAttribute('hidden')) return [];
      return [{}];
    };
    return node;
  };
}

function key(root, name, extra = {}) {
  const ev = {
    key: name, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; },
    ...extra,
  };
  for (const fn of root.listeners.keydown || []) fn(ev);
  return ev;
}

async function mountTitle(registered, overrides = {}) {
  const dom = installDom();
  giveLayout(dom.document);
  const savedWindow = globalThis.window;
  globalThis.window = { addEventListener() {}, removeEventListener() {}, innerWidth: 1600, innerHeight: 900, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) };
  dom.document.addEventListener = () => {};
  dom.document.removeEventListener = () => {};
  const { mainMenuScreen } = await import('../src/ui/screens/mainMenu.js');
  const root = dom.document.createElement('div');
  dom.document.body.appendChild(root);
  const { ctx, manager } = makeCtx(registered);
  Object.assign(ctx, overrides);
  mainMenuScreen.mount(root, ctx);
  mainMenuScreen.onShow(ctx);
  return {
    dom, root, ctx, manager, screen: mainMenuScreen,
    door: (action) => root.querySelector('[data-screen="mainMenu"] [data-action="' + action + '"]') || root.querySelector('[data-action="' + action + '"]'),
    done() { mainMenuScreen.onHide(); mainMenuScreen.dispose(); dom.restore(); globalThis.window = savedWindow; },
  };
}

const ALL = ['newGame', 'saveLoad', 'settings', 'help', 'sandbox', 'raceBoard', 'crucible'];

test('an empty Adventure list explains a refused old flight once, without a Load door or a modal', async t => {
  const h = await mountTitle(new Set(ALL), { legacyImportIssue: 'older_version' });
  t.after(() => h.done());
  const status = h.root.querySelector('[data-role="title-status"]');
  await new Promise(setImmediate);
  assert.match(status.textContent, /older save/i);
  assert.match(status.textContent, /kept a copy/i);
  assert.equal(status.getAttribute('aria-live'), 'polite');
  assert.equal(h.door('load').parentNode.hasAttribute('hidden'), true);
  assert.equal(h.dom.document.activeElement, h.door('swarm'));
  assert.deepEqual(h.manager.pushed, []);
  h.screen.refresh(h.ctx);
  assert.match(status.textContent, /older save/i);
  h.screen.onHide();
  h.screen.onShow(h.ctx);
  await new Promise(setImmediate);
  assert.equal(status.textContent, '');
});

test('an unreadable copy does not blame the version or survive a successful load', async t => {
  const h = await mountTitle(new Set(ALL), { legacyImportIssue: 'bad_format' });
  t.after(() => h.done());
  await new Promise(setImmediate);
  const status = h.root.querySelector('[data-role="title-status"]');
  assert.match(status.textContent, /couldn’t be imported/i);
  assert.doesNotMatch(status.textContent, /version/i);
  h.ctx.bus.emit('save:loaded', { slot: 'quick' });
  assert.equal(status.textContent, '');
  assert.equal(status.getAttribute('aria-live'), null);
});

test('an unrelated playable save takes precedence over a refused legacy copy', async t => {
  const cards = { quick: { savedAt: '2026-12-13T10:00:00Z', playtimeS: 20 } };
  const h = await mountTitle(new Set(ALL), { legacyImportIssue: 'older_version',
    registry: { get: name => name === 'save' ? { listSlots: async () => cards } : null } });
  t.after(() => h.done());
  await new Promise(setImmediate);
  assert.equal(h.root.querySelector('[data-role="title-status"]').textContent, '');
  assert.equal(h.door('load').parentNode.hasAttribute('hidden'), false);
  assert.equal(h.door('load').disabled, false);
});

test('on show the first live door has focus, with no Tab press', async (t) => {
  const h = await mountTitle(new Set(ALL));
  t.after(() => h.done());
  const active = h.dom.document.activeElement;
  assert.ok(active, 'something is focused');
  assert.equal(active.getAttribute('data-action'), 'swarm', 'the first door on the ladder is Swarm');
});

test('one Tab cycle visits every word exactly once, and Shift+Tab walks it back', async (t) => {
  const h = await mountTitle(new Set(ALL));
  t.after(() => h.done());
  const doc = h.dom.document;
  const first = doc.activeElement;
  const visited = [first];
  for (let i = 0; i < 40; i += 1) {
    const ev = key(h.root, 'Tab');
    assert.equal(ev.defaultPrevented, true, 'the ladder owns Tab');
    if (doc.activeElement === first) break;
    visited.push(doc.activeElement);
  }
  assert.equal(new Set(visited).size, visited.length, 'no word is visited twice in one cycle');
  assert.ok(visited.length >= 5, 'doors, small row and fine line are all on the ladder: ' + visited.length);
  assert.equal(doc.activeElement, first, 'the cycle wraps back to the first word');
  const actions = visited.map((b) => b.getAttribute('data-action'));
  assert.deepEqual(actions.slice(0, 2), ['swarm', 'newGame'], 'doors lead the ladder');
  assert.deepEqual(actions.slice(-3), ['fullscreen', 'credits', 'achievements'], 'the fine line closes it');
  key(h.root, 'Tab', { shiftKey: true });
  assert.equal(doc.activeElement.getAttribute('data-action'), 'achievements', 'Shift+Tab from the first wraps to the last');
});

test('the arrow keys move focus inside that same ladder, never to a word outside it', async (t) => {
  const h = await mountTitle(new Set(ALL));
  t.after(() => h.done());
  const doc = h.dom.document;
  const ladderActions = [];
  const start = doc.activeElement;
  do { key(h.root, 'Tab'); ladderActions.push(doc.activeElement.getAttribute('data-action')); } while (doc.activeElement !== start);
  // the harness has no geometry, so a spatial arrow finds no neighbour: it must hold focus, not jump
  key(h.root, 'ArrowDown');
  assert.equal(doc.activeElement, start);
  assert.ok(ladderActions.includes(start.getAttribute('data-action')));
});

test('a door whose screen is unregistered carries the loading state, and loses it when the screen registers', async (t) => {
  const registered = new Set(ALL.filter((id) => id !== 'crucible'));
  const h = await mountTitle(registered);
  t.after(() => h.done());
  const swarm = h.door('swarm');
  const line = swarm.querySelector('.of-door__line');
  const idleLine = swarm.getAttribute('data-idle-line');
  assert.equal(swarm.getAttribute('data-loading'), '1');
  assert.equal(swarm.getAttribute('aria-busy'), 'true');
  assert.equal(swarm.getAttribute('aria-disabled'), null, 'loading is not disabled: the press stays honest');
  assert.equal(line.textContent, 'Loading…', "the door's own line says so");
  assert.ok(idleLine && idleLine !== 'Loading…', 'the real line is kept for later');
  assert.equal(h.door('newGame').getAttribute('data-loading'), null, 'a registered door is live');
  // focus does not start on a loading door while a live one exists
  assert.notEqual(h.dom.document.activeElement, swarm);
  assert.equal(h.dom.document.activeElement.getAttribute('data-action'), 'newGame');

  // pressing it keeps today's honest path: nothing opens until the screen exists
  swarm.click();
  assert.deepEqual(h.manager.pushed, [], 'a loading door does not push a missing screen');

  registered.add('crucible');
  h.screen.refresh(h.ctx);
  assert.equal(swarm.getAttribute('data-loading'), null);
  assert.equal(swarm.getAttribute('aria-busy'), null);
  assert.equal(line.textContent, idleLine, 'the line comes back the moment the screen registers');
});

test('when every door is still loading focus lands on the lit door, and a live door takes it when one registers', async (t) => {
  const registered = new Set();
  const h = await mountTitle(registered);
  t.after(() => h.done());
  const doc = h.dom.document;
  assert.equal(doc.activeElement.getAttribute('data-action'), 'swarm');
  doc.activeElement = null; // focus fell to the page
  registered.add('newGame');
  h.screen.refresh(h.ctx);
  assert.equal(doc.activeElement.getAttribute('data-action'), 'newGame');
});

test('a press on a still-loading door opens its screen on the first UI frame after it registers, on the UI frame clock', async (t) => {
  const { pumpUiFrame, resetUiFrameClockForTests, uiFrameClockBusy } = await import('../src/ui/uiFrameClock.js');
  resetUiFrameClockForTests();
  const registered = new Set(ALL.filter((id) => id !== 'crucible'));
  const h = await mountTitle(registered);
  const realSetInterval = globalThis.setInterval;
  let intervals = 0;
  globalThis.setInterval = (...args) => { intervals += 1; return realSetInterval(...args); };
  t.after(() => { globalThis.setInterval = realSetInterval; h.done(); resetUiFrameClockForTests(); });
  h.door('swarmSetup').click();
  pumpUiFrame(1000);
  assert.deepEqual(h.manager.pushed, [], 'nothing opens while the screen is missing');
  registered.add('crucible');
  pumpUiFrame(1016);
  assert.deepEqual(h.manager.pushed, ['crucible'], 'the screen opens on the next presented frame after it registers');
  assert.equal(intervals, 0, 'FRAME-LOOP-1: the wait rides the UI frame clock, never a private interval timer');
});

test('a still-loading door gives up after ten seconds of frames and says so', async (t) => {
  const { pumpUiFrame, resetUiFrameClockForTests } = await import('../src/ui/uiFrameClock.js');
  resetUiFrameClockForTests();
  const h = await mountTitle(new Set(ALL.filter((id) => id !== 'settings')));
  t.after(() => { h.done(); resetUiFrameClockForTests(); });
  h.door('settings').click();
  pumpUiFrame(5000);
  pumpUiFrame(14999);
  assert.deepEqual(h.manager.pushed, []);
  pumpUiFrame(15001);
  assert.deepEqual(h.manager.pushed, [], 'a screen that never registers is never pushed');
  assert.match(h.root.textContent, /Settings is still loading — try again in a moment\./, 'the title says why nothing opened');
  pumpUiFrame(16000);
  assert.deepEqual(h.manager.pushed, [], 'the wait is over: a late registration does not open it uninvited');
});

test('Load is live or absent: with no save it is hidden, disabled and off every focus path; a save brings it back live', async (t) => {
  const h = await mountTitle(new Set(ALL));
  t.after(() => h.done());
  await new Promise(setImmediate); // Let the asynchronous slot read render the doors.
  const doc = h.dom.document;
  const load = h.door('load');
  assert.ok(load, 'Load stays in the DOM, so the verb order and its hooks are unchanged');
  assert.equal(load.parentNode.hasAttribute('hidden'), true, 'no save: Load is not on screen');
  assert.equal(load.disabled, true, 'a hidden Load is disabled, never a live word nobody can see');
  assert.equal(load.getAttribute('aria-disabled'), 'true');
  assert.equal(load.tabIndex, -1, 'and out of the focus order');
  const first = doc.activeElement;
  for (let i = 0; i < 40; i += 1) {
    key(h.root, 'Tab');
    assert.notEqual(doc.activeElement, load, 'Tab never lands on the absent Load');
    if (doc.activeElement === first) break;
  }
  for (let i = 0; i < 40; i += 1) {
    key(h.root, 'ArrowDown');
    assert.notEqual(doc.activeElement, load, 'the arrows never land on the absent Load');
  }

  // A save lands (Save, then Main Menu): Load is on screen and live again.
  h.screen.onHide();
  const cards = { quick: { savedAt: '2026-12-13T10:00:00Z', playtimeS: 1 } };
  h.ctx.registry = { get: (name) => (name === 'save' ? { listSlots: async () => cards } : null) };
  h.screen.onShow(h.ctx);
  await new Promise(setImmediate);
  assert.equal(load.parentNode.hasAttribute('hidden'), false, 'a save puts Load on screen');
  assert.equal(load.disabled, false, 'a shown Load is live');
  assert.equal(load.getAttribute('aria-disabled'), null);
  let reached = false;
  for (let i = 0; i < 40 && !reached; i += 1) {
    key(h.root, 'Tab');
    reached = doc.activeElement === load;
  }
  assert.ok(reached, 'Tab reaches the live Load');
});
