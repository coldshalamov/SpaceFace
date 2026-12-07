// Every Settings control is announced by its visible row label (aria-labelledby), on every page.
//
// Run: node --test test/settings-accessible-names.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { settingsScreen } from '../src/ui/screens/settings.js';
import { installDom } from './helpers/mini-dom.mjs';

const TABS = ['Audio', 'Video', 'Gameplay', 'Access', 'Controls', 'Capture'];

function mount(tab) {
  const dom = installDom();
  const doc = dom.document;
  const state = createGameState(4242);
  const bus = { emit() {}, on: () => () => {} };
  const ctx = { state, bus, registry: { get: () => null }, helpers: {} };
  const root = doc.createElement('div');
  doc.body.appendChild(root);
  settingsScreen.mount(root, ctx);
  if (tab !== 'Audio') settingsScreen._select(ctx, tab);
  return { dom, root, pane: root.querySelector('#sf-settings-pane') };
}

const text = (n) => String((n && n.textContent) || '').trim();
const byId = (pane, id) => pane.querySelectorAll(`#${id}`)[0] || null;
const rowOf = (n) => (n.closest && n.closest('[data-sf-row]')) || null;

function accessibleName(pane, node) {
  const by = node.getAttribute('aria-labelledby');
  if (by) {
    const joined = by.split(/\s+/).map((id) => text(byId(pane, id))).filter(Boolean).join(' ');
    if (joined) return joined;
  }
  const aria = node.getAttribute('aria-label');
  if (aria && aria.trim()) return aria.trim();
  const id = node.getAttribute('id');
  if (id) {
    for (const label of pane.querySelectorAll('label')) if (label.htmlFor === id && text(label)) return text(label);
  }
  if (node.tagName === 'BUTTON' && text(node)) return text(node);
  return '';
}

const isControl = (n) => ['INPUT', 'SELECT', 'BUTTON'].includes(n.tagName)
  || ['slider', 'radiogroup', 'radio'].includes(n.getAttribute('role'));

for (const tab of TABS) {
  test(`${tab}: every control has an accessible name`, (t) => {
    const { dom, pane } = mount(tab);
    t.after(() => dom.restore());
    const stack = [pane];
    const controls = [];
    while (stack.length) {
      const n = stack.pop();
      for (const c of n.children || []) { stack.push(c); if (isControl(c)) controls.push(c); }
    }
    assert.ok(controls.length > 0, `${tab} has controls`);
    for (const c of controls) {
      const row = rowOf(c);
      assert.ok(accessibleName(pane, c), `${tab}: ${c.tagName} ${c.getAttribute('role') || ''} in row ${row ? row.getAttribute('data-sf-row') : '(none)'} has no accessible name`);
    }
  });

  test(`${tab}: every slider, select, toggle group and key button is named by its visible row label`, (t) => {
    const { dom, pane } = mount(tab);
    t.after(() => dom.restore());
    const stack = [pane];
    let checked = 0;
    while (stack.length) {
      const n = stack.pop();
      for (const c of n.children || []) {
        stack.push(c);
        const cls = String(c.getAttribute('class') || '');
        const role = c.getAttribute('role');
        const named = role === 'slider' || role === 'radiogroup' || c.tagName === 'SELECT' || cls.includes('sf-bind-btn');
        if (!named) continue;
        const by = c.getAttribute('aria-labelledby');
        const row = rowOf(c);
        const where = `${tab}: ${role || c.tagName} in row ${row ? row.getAttribute('data-sf-row') : '(none)'}`;
        assert.ok(by, `${where} has no aria-labelledby`);
        const first = byId(pane, by.split(/\s+/)[0]);
        assert.ok(first && text(first), `${where}: aria-labelledby does not reach a visible label`);
        assert.ok(row && row.querySelectorAll('label, span').some((l) => l === first), `${where}: the label is not the row's own`);
        checked += 1;
      }
    }
    assert.ok(checked > 0 || tab === 'Capture', `${tab} has named controls`);
  });
}
