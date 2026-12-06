// W-2: the kit's one Tab ladder (src/ui/kit/focusLadder.js). Title, pause and settings all stand on it.
import assert from 'node:assert/strict';
import test from 'node:test';

import { bindFocusLadder } from '../src/ui/kit/index.js';
import { installDom } from './helpers/mini-dom.mjs';

function build() {
  const dom = installDom();
  const doc = dom.document;
  const root = doc.createElement('div');
  doc.body.appendChild(root);
  const add = (parent, tag, name, attrs = {}) => {
    const n = doc.createElement(tag);
    n.setAttribute('data-name', name);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    parent.appendChild(n);
    return n;
  };
  const press = (shiftKey = false) => {
    const ev = { key: 'Tab', shiftKey, defaultPrevented: false, stopped: false,
      preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; } };
    for (const fn of root.listeners.keydown || []) fn(ev);
    return ev;
  };
  const at = () => doc.activeElement && doc.activeElement.getAttribute('data-name');
  return { dom, doc, root, add, press, at };
}
const all = (root) => root.querySelectorAll('button');

test('Tab and Shift+Tab wrap both ways; from outside, forward is first and backward is last', (t) => {
  const h = build(); t.after(() => h.dom.restore());
  for (const n of ['a', 'b', 'c']) h.add(h.root, 'button', n);
  bindFocusLadder(h.root, { stops: (r) => all(r) });
  h.doc.activeElement = h.doc.body;
  assert.equal(h.press().defaultPrevented, true);
  assert.equal(h.at(), 'a', 'forward from outside lands on the first stop');
  h.press(); h.press();
  assert.equal(h.at(), 'c');
  h.press();
  assert.equal(h.at(), 'a', 'forward wraps');
  h.press(true);
  assert.equal(h.at(), 'c', 'backward wraps');
  h.doc.activeElement = h.doc.body;
  h.press(true);
  assert.equal(h.at(), 'c', 'backward from outside lands on the last stop');
});

test('it skips disabled, aria-disabled and hidden stops, and stops propagation only when focus moved', (t) => {
  const h = build(); t.after(() => h.dom.restore());
  h.add(h.root, 'button', 'a');
  h.add(h.root, 'button', 'dead').disabled = true;
  h.add(h.root, 'button', 'soft', { 'aria-disabled': 'true' });
  h.add(h.root, 'button', 'gone', { 'aria-hidden': 'true' });
  const wrap = h.add(h.root, 'div', 'wrap'); wrap.hidden = true;
  h.add(wrap, 'button', 'inside-hidden');
  h.add(h.root, 'button', 'z');
  bindFocusLadder(h.root, { stops: (r) => all(r) });
  h.root.querySelectorAll('button')[0].focus();
  const ev = h.press();
  assert.equal(h.at(), 'z');
  assert.equal(ev.stopped, true);
  h.press();
  assert.equal(h.at(), 'a');
  // one stop only: Tab cannot move, still owned, nothing leaks
  for (const b of all(h.root)) if (b.getAttribute('data-name') === 'z') b.disabled = true;
  const stay = h.press();
  assert.equal(h.at(), 'a');
  assert.equal(stay.defaultPrevented, true);
  assert.equal(stay.stopped, false, 'no move, no stopPropagation');
});

test('a radiogroup is one stop (its checked member); focus parked inside a roving group counts as that group', (t) => {
  const h = build(); t.after(() => h.dom.restore());
  h.add(h.root, 'button', 'before');
  const group = h.add(h.root, 'div', 'g', { role: 'radiogroup' });
  h.add(group, 'button', 'off', { role: 'radio', 'aria-checked': 'false' });
  h.add(group, 'button', 'on', { role: 'radio', 'aria-checked': 'true' });
  h.add(h.root, 'button', 'after');
  bindFocusLadder(h.root, { stops: (r) => all(r) });
  all(h.root)[0].focus();
  h.press();
  assert.equal(h.at(), 'on', 'Tab lands on the checked member');
  h.press();
  assert.equal(h.at(), 'after', 'and leaves the group, not walking Off then On');
  // an arrow parked focus on the unchecked member: Tab continues from the group's place
  all(h.root).find((b) => b.getAttribute('data-name') === 'off').focus();
  h.press();
  assert.equal(h.at(), 'after');
  h.press(true);
  assert.equal(h.at(), 'on');
});

test('isUsable is honoured, and enabled() can hand Tab back', (t) => {
  const h = build(); t.after(() => h.dom.restore());
  for (const n of ['a', 'skip', 'b']) h.add(h.root, 'button', n);
  let on = true;
  bindFocusLadder(h.root, { stops: (r) => all(r), isUsable: (b) => b.getAttribute('data-name') !== 'skip', enabled: () => on });
  all(h.root)[0].focus();
  h.press();
  assert.equal(h.at(), 'b');
  on = false;
  assert.equal(h.press().defaultPrevented, false, 'a disabled ladder leaves Tab alone');
});

test('remember/restore keeps the place by row key and index after the row is rebuilt', (t) => {
  const h = build(); t.after(() => h.dom.restore());
  const fill = () => {
    h.root.innerHTML = '';
    const row1 = h.add(h.root, 'li', 'r1', { 'data-sf-row': 'mute' });
    h.add(row1, 'button', 'off'); h.add(row1, 'button', 'on');
    const row2 = h.add(h.root, 'li', 'r2', { 'data-sf-row': 'music' });
    h.add(row2, 'input', 'slider');
  };
  fill();
  const ladder = bindFocusLadder(h.root, { stops: (r) => all(r) });
  all(h.root)[1].focus();
  const memory = ladder.remember();
  assert.deepEqual(memory, { key: 'mute', index: 1 });
  const old = h.doc.activeElement;
  fill();
  ladder.restore(memory);
  assert.notEqual(h.doc.activeElement, old);
  assert.equal(h.at(), 'on', 'same row, same control inside it');
  // the row vanished: the first row takes it
  h.root.querySelector('[data-sf-row="mute"]').setAttribute('data-sf-row', 'gone');
  ladder.restore({ key: 'mute', index: 0 });
  assert.equal(h.doc.activeElement.closest('[data-sf-row]').getAttribute('data-sf-row'), 'gone');
  // focus outside the scope remembers nothing
  h.doc.activeElement = h.doc.body;
  assert.equal(ladder.remember(), null);
});

test('dispose takes the same listener off in the same phase it was added', () => {
  const calls = [];
  const root = { addEventListener: (...a) => calls.push(['add', ...a]), removeEventListener: (...a) => calls.push(['remove', ...a]) };
  const ladder = bindFocusLadder(root, { stops: () => [], capture: true });
  ladder.dispose();
  assert.equal(calls.length, 2);
  assert.equal(calls[0][1], 'keydown');
  assert.equal(calls[1][2], calls[0][2], 'same function');
  assert.equal(calls[1][3], true, 'same capture flag');
});
