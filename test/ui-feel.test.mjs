import test from 'node:test';
import assert from 'node:assert/strict';
import { installUiFeel, leanFor, markArrival } from '../src/ui/uiFeel.js';
import { HOUSE_FINISH_CSS } from '../src/ui/orrery/houseFinish.js';

const classList = (...on) => {
  const set = new Set(on);
  return { add: (c) => set.add(c), remove: (c) => set.delete(c), contains: (c) => set.has(c) };
};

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
