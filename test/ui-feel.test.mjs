import test from 'node:test';
import assert from 'node:assert/strict';
import { installUiFeel, leanFor, markArrival, turnMenuPage } from '../src/ui/uiFeel.js';
import { HOUSE_FINISH_CSS } from '../src/ui/orrery/houseFinish.js';

const classList = (...on) => {
  const set = new Set(on);
  return { add: (c) => set.add(c), remove: (c) => set.delete(c), contains: (c) => set.has(c) };
};

function menuRoot() {
  const root = {
    ownerDocument: {
      documentElement: { classList: classList() },
      defaultView: {},
      createElement: () => ({
        setAttribute(k, v) { this[k] = v; },
        addEventListener(type, fn) { this[type] = fn; },
        remove() { if (root.ink === this) root.ink = null; },
      }),
    },
    querySelector: () => root.ink,
    appendChild: (el) => { root.ink = el; },
    ink: null,
  };
  return root;
}

test('the ink follows navigation, is disposable, and yields to a second press', () => {
  const root = menuRoot();
  turnMenuPage(root, '', 'mainMenu');
  assert.equal(root.ink, null);
  turnMenuPage(root, 'mainMenu', 'settings');
  const forward = root.ink;
  assert.equal(forward['aria-hidden'], 'true');
  assert.equal(forward['data-back'], undefined);
  turnMenuPage(root, 'settings', 'settings');
  assert.equal(root.ink, forward);
  forward.animationend();
  assert.equal(root.ink, null);
  turnMenuPage(root, 'settings', 'help', true);
  assert.equal(root.ink['data-back'], '');
  turnMenuPage(root, 'help', 'mainMenu');
  assert.equal(root.ink, null);
  turnMenuPage(root, 'mainMenu', 'newGame');
  root.ink.animationcancel();
  assert.equal(root.ink, null);
  turnMenuPage(root, 'mainMenu', 'crucible');
  turnMenuPage(root, 'crucible', '');
  assert.equal(root.ink, null);
});

test('flight, combat choices and reduced settings never raise the menu print', () => {
  const root = menuRoot();
  for (const from of ['', 'pilotCards', 'galaxyMap', 'station']) {
    turnMenuPage(root, from, 'pause');
    assert.equal(root.ink, null);
  }
  for (const mode of ['sf-reduce-motion', 'sf-reduce-flash']) {
    root.ownerDocument.documentElement.classList = classList(mode);
    turnMenuPage(root, 'mainMenu', 'crucible');
    assert.equal(root.ink, null);
  }
  root.ownerDocument.documentElement.classList = classList();
  root.ownerDocument.defaultView.matchMedia = () => ({ matches: true });
  turnMenuPage(root, 'mainMenu', 'crucible');
  assert.equal(root.ink, null);
});

test('a card leans toward the pointer and lies flat under its middle', () => {
  assert.equal(leanFor(50, 50, 100, 100).deg, 0);
  assert.equal(leanFor(0, 0, 0, 0).deg, 0);
  const right = leanFor(100, 50, 100, 100);
  assert.ok(right.y > 0 && right.deg > 0 && right.deg <= 5);
});

test('arrival motion belongs to the opening moment, so a live screen that rebuilds its rows keeps them visible', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const el = { classList: classList() };
  markArrival(el);
  t.mock.timers.tick(500);
  markArrival(el); // reopened mid-arrival: the first timer must not cut the second one short
  t.mock.timers.tick(500);
  assert.ok(el.classList.contains('sf-screen--arriving'));
  t.mock.timers.tick(500);
  assert.ok(!el.classList.contains('sf-screen--arriving'));
  assert.doesNotMatch(HOUSE_FINISH_CSS, /sf-screen--visible/);
});

test('the pointer ticks once per key, never for a dead key, and stops when the screens go', () => {
  const heard = [];
  const listeners = new Map();
  const doc = {
    documentElement: { classList: classList() },
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: (type) => listeners.delete(type),
  };
  let clock = 0;
  const key = (disabled = false) => {
    const el = { disabled, getAttribute: () => null };
    el.closest = () => el;
    return el;
  };
  const off = installUiFeel({ bus: { emit: (id, cue) => heard.push(cue.id) }, doc, now: () => (clock += 100) });
  const over = listeners.get('pointerover');
  const live = key();
  over({ target: live, pointerType: 'mouse' });
  over({ target: live, pointerType: 'mouse' });
  over({ target: key(true), pointerType: 'mouse' });
  over({ target: key(), pointerType: 'touch' });
  assert.deepEqual(heard, ['ui_hover']);
  off();
  assert.equal(listeners.size, 0);
});

test('an activation throws paint once from the hand or the key, never under reduced flash', () => {
  const listeners = new Map();
  const fans = [];
  const doc = {
    documentElement: { classList: classList() },
    body: { animate() {}, appendChild: el => fans.push(el) },
    createElement: () => ({
      setAttribute() {}, appendChild() {},
      animate([first]) { fans.at(-1).origin = first.transform; return {}; },
    }),
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: type => listeners.delete(type),
  };
  const target = {
    closest: () => target, getAttribute: () => null,
    getBoundingClientRect: () => ({ left: 10, top: 20, width: 160, height: 48 }),
  };
  const off = installUiFeel({ doc });
  const press = (type, detail) => listeners.get(type)({ type, target, detail, clientX: 30, clientY: 45 });
  press('pointerdown', 0);
  press('click', 1);
  press('click', 0);
  doc.documentElement.classList.add('sf-reduce-flash');
  press('click', 0);
  press('pointerdown', 0);
  assert.equal(fans.length, 2);
  assert.match(fans[0].origin, /^translate\(30px, 45px\)/);
  assert.match(fans[1].origin, /^translate\(90px, 26px\)/);
  off();
});
