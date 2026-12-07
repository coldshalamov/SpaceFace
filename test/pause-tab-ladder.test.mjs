// Pause Tab ladder: every verb row is a stop, then the brief pins, then back round; focus never falls to the page.
// (T4 playtest: Tab used to cycle only between the brief pin and Resume.)
import assert from 'node:assert/strict';
import test from 'node:test';

import { bindFocusLadder } from '../src/ui/kit/index.js';
import { pauseTabStops } from '../src/ui/screens/pause.js';
import { installDom } from './helpers/mini-dom.mjs';

test('pause: Tab visits every verb in order, then the brief pin, then wraps; Shift+Tab reverses; never the page', (t) => {
  const dom = installDom(); t.after(() => dom.restore());
  const doc = dom.document;
  const root = doc.createElement('div');
  doc.body.appendChild(root);
  const verbs = ['resume', 'settings', 'save', 'load', 'missions', 'ship', 'codex', 'menu'];
  for (const v of verbs) {
    const b = doc.createElement('button');
    b.setAttribute('data-action', v);
    root.appendChild(b);
  }
  const pin = doc.createElement('a');
  pin.setAttribute('role', 'link');
  pin.setAttribute('data-name', 'pin');
  root.appendChild(pin);
  bindFocusLadder(root, { stops: pauseTabStops });
  const press = (shiftKey = false) => {
    const ev = { key: 'Tab', shiftKey, preventDefault() {}, stopPropagation() {} };
    for (const fn of root.listeners.keydown || []) fn(ev);
  };
  const at = () => {
    const a = doc.activeElement;
    return a === doc.body ? 'BODY' : (a.getAttribute('data-action') || a.getAttribute('data-name'));
  };
  doc.activeElement = doc.body;
  const seen = [];
  for (let i = 0; i < verbs.length + 1; i += 1) { press(); seen.push(at()); }
  assert.deepEqual(seen, [...verbs, 'pin'], 'every verb is reached in visual order, then the pin');
  press();
  assert.equal(at(), 'resume', 'forward wraps to the first verb');
  press(true);
  assert.equal(at(), 'pin', 'backward wraps to the last stop');
  press(true);
  assert.equal(at(), 'menu');
  assert.notEqual(seen.includes('BODY'), true, 'focus never falls to the page mid-walk');
});
