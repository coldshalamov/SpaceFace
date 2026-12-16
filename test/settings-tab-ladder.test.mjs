// Settings: one Tab ladder and focus that survives every rebuild (playtest 1325, finding 1).
//
// Tab used to die at the toggle -> slider seam on Audio and every rebuild of the pane dropped focus to
// the page. The screen now owns Tab: tab strip -> every control of the page in order (a toggle group is
// one stop) -> Back -> round again, and after any rebuild focus returns to the same row (`data-sf-row`).
//
// Run: node --test test/settings-tab-ladder.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { settingsScreen } from '../src/ui/screens/settings.js';
import { installDom, dispatch } from './helpers/mini-dom.mjs';

function mount(tab) {
  const dom = installDom();
  const doc = dom.document;
  const state = createGameState(4242);
  const events = [];
  const bus = { emit: (name, payload) => events.push({ name, payload }), on: () => () => {} };
  const ctx = { state, bus, registry: { get: () => null }, helpers: {} };
  const root = doc.createElement('div');
  doc.body.appendChild(root);
  settingsScreen.mount(root, ctx);
  if (tab && tab !== 'Audio') settingsScreen._select(ctx, tab);
  const pane = root.querySelector('#sf-settings-pane');
  const press = (shiftKey = false) => {
    const event = { target: doc.activeElement || root, key: 'Tab', shiftKey, defaultPrevented: false,
      preventDefault() { this.defaultPrevented = true; }, stopPropagation() {} };
    for (const fn of root.listeners.keydown || []) fn(event);
    return event;
  };
  return { dom, doc, ctx, root, pane, events, press };
}

const rowKeys = (pane) => pane.querySelectorAll('[data-sf-row]').map((n) => n.getAttribute('data-sf-row'));
const rowOf = (node) => node && node.closest && node.closest('[data-sf-row]');
const keyOf = (node) => { const row = rowOf(node); return row ? row.getAttribute('data-sf-row') : null; };

test('Audio: Tab visits every toggle and every slider in order, then Back and Next, then wraps; never the page', (t) => {
  const { dom, doc, root, pane, press } = mount('Audio');
  t.after(() => dom.restore());
  const expected = rowKeys(pane);
  assert.ok(expected.length >= 13, `Audio lists its rows (${expected.length})`);
  assert.deepEqual(expected.slice(0, 5), ['mute-all', 'mute-when-the-window-loses-focus', 'mono-audio', 'night-mode-loudness', 'master']);

  // From nowhere, the first Tab lands on the tab strip's one stop.
  const first = press();
  assert.equal(first.defaultPrevented, true);
  assert.equal(doc.activeElement.getAttribute('role'), 'tab');
  assert.equal(doc.activeElement.textContent, 'Audio');

  const visited = [];
  for (let i = 0; i < expected.length; i += 1) {
    press();
    assert.ok(doc.activeElement && doc.activeElement !== doc.body, 'focus is never lost to the body');
    visited.push(keyOf(doc.activeElement));
  }
  assert.deepEqual(visited, expected, 'one stop per row, in visual order, across the toggle -> slider seam');
  const sliders = pane.querySelectorAll('input');
  assert.ok(sliders.length >= 8 && sliders.every((s) => visited.includes(keyOf(s))), 'every slider is a stop');

  press();
  assert.equal(doc.activeElement.dataset.action, 'back', 'Back follows the controls');
  press();
  assert.equal(doc.activeElement.textContent, 'Next · Video');
  press();
  assert.equal(doc.activeElement.getAttribute('role'), 'tab', 'Tab from Next wraps to the tab strip');
  assert.ok(root.contains(doc.activeElement));
});

test('Audio: Shift+Tab walks the same ladder backwards and wraps', (t) => {
  const { dom, doc, pane, press } = mount('Audio');
  t.after(() => dom.restore());
  const expected = rowKeys(pane);
  press(true);
  assert.equal(doc.activeElement.textContent, 'Next · Video');
  press(true);
  assert.equal(doc.activeElement.dataset.action, 'back');
  for (let i = expected.length - 1; i >= 0; i -= 1) {
    press(true);
    assert.equal(keyOf(doc.activeElement), expected[i]);
  }
  press(true);
  assert.equal(doc.activeElement.getAttribute('role'), 'tab');
  press(true);
  assert.equal(doc.activeElement.textContent, 'Next · Video');
});

test('a toggle group is one stop: Tab leaves it, it does not walk Off then On', (t) => {
  const { dom, doc, pane, press } = mount('Audio');
  t.after(() => dom.restore());
  press();
  press();
  const group = rowOf(doc.activeElement);
  assert.equal(keyOf(group), 'mute-all');
  assert.equal(group.querySelectorAll('button').length, 2);
  press();
  assert.equal(keyOf(doc.activeElement), 'mute-when-the-window-loses-focus');
  assert.ok(pane.contains(doc.activeElement));
});

test('toggling a row keeps focus on that row after the pane rebuilds', (t) => {
  const { dom, doc, ctx, pane } = mount('Audio');
  t.after(() => dom.restore());
  const row = pane.querySelector('[data-sf-row="mono-audio"]');
  const on = row.querySelectorAll('button').find((b) => b.dataset.action === 'on');
  on.focus();
  on.click();
  assert.equal(ctx.state.settings.audio.mono, true, 'the press wrote the setting');
  settingsScreen._render(ctx); // what any re-render does: wipe the pane and build it again
  const after = doc.activeElement;
  assert.notEqual(after, on, 'the old node is gone');
  assert.ok(pane.contains(after), 'focus is back inside the rebuilt pane');
  assert.equal(keyOf(after), 'mono-audio', 'on the same row');
  assert.equal(after.dataset.action, 'on', 'and the same control inside it');
});

test('a slider keeps focus across a rebuild, and a vanished row falls back to the first row', (t) => {
  const { dom, doc, ctx, pane } = mount('Audio');
  t.after(() => dom.restore());
  pane.querySelector('[data-sf-row="music"] input').focus();
  settingsScreen._render(ctx);
  assert.equal(keyOf(doc.activeElement), 'music');
  assert.equal(doc.activeElement.tagName, 'INPUT');

  // Focus on a row the next build no longer has: the first row takes it.
  const stale = pane.querySelector('[data-sf-row="music"] input');
  stale.closest('[data-sf-row]').setAttribute('data-sf-row', 'gone');
  stale.focus();
  settingsScreen._render(ctx);
  assert.equal(keyOf(doc.activeElement), 'mute-all');
});

test('a rebuild does not steal focus from outside the pane, and a page change leaves it on the tab strip', (t) => {
  const { dom, doc, ctx, pane, root } = mount('Audio');
  t.after(() => dom.restore());
  const back = root.querySelector('.sf-back');
  back.focus();
  settingsScreen._render(ctx);
  assert.equal(doc.activeElement, back);
  const tab = root.querySelector('#sf-settings-tab-video');
  tab.focus();
  settingsScreen._select(ctx, 'Video');
  assert.equal(doc.activeElement, tab);
  assert.ok(!pane.contains(doc.activeElement));
});

test('Video: the Advanced video word keeps focus through its own rebuild (no per-path focus code)', (t) => {
  const { dom, doc, ctx, pane } = mount('Video');
  t.after(() => dom.restore());
  const word = pane.querySelector('[data-sf-row="video-advanced"]');
  assert.ok(word, 'the word has a stable row key even though its label changes');
  word.focus();
  word.click();
  const now = pane.querySelector('[data-sf-row="video-advanced"]');
  assert.notEqual(now, word);
  assert.equal(now.getAttribute('aria-expanded'), 'true');
  assert.equal(doc.activeElement, now);
  assert.equal(now.textContent, 'Hide advanced video');
});

test('every page is one ladder: no control is only reachable by mouse', (t) => {
  for (const tab of ['Audio', 'Video', 'Gameplay', 'Access', 'Controls']) {
    const { dom, doc, root, pane, press } = mount(tab);
    try {
      const keys = rowKeys(pane);
      assert.equal(new Set(keys).size, keys.length, `${tab}: row keys are unique`);
      const seen = new Set();
      for (let i = 0; i < 400; i += 1) {
        press();
        assert.ok(doc.activeElement && root.contains(doc.activeElement), `${tab}: focus stays on the screen`);
        if (seen.has(doc.activeElement)) break;
        seen.add(doc.activeElement);
      }
      const controls = pane.querySelectorAll('button, input, select')
        .filter((c) => !c.disabled && !c.closest('select') && c.getAttribute('aria-hidden') !== 'true');
      // One stop per toggle/choice group; every other control is its own stop.
      const groups = new Set(controls.map((c) => c.closest('.k-words') || c));
      for (const group of groups) {
        const members = group === controls.find((c) => c === group) ? [group]
          : [...group.querySelectorAll('button'), ...group.querySelectorAll('input'), ...group.querySelectorAll('select')];
        assert.ok(members.some((m) => seen.has(m)), `${tab}: ${keyOf(group) || group.textContent} is reachable by Tab`);
      }
      assert.ok([...seen].some((n) => n.dataset.action === 'back'), `${tab}: Back is on the ladder`);
    } finally {
      dom.restore();
    }
  }
});

test('the More cue is re-read after every build, so Access shows it when rows run below the fold', (t) => {
  const { dom, doc, ctx, root, pane } = mount('Access');
  t.after(() => dom.restore());
  const more = root.querySelector('.orr-set-more');
  assert.ok(more, 'the cue chip exists');
  Object.defineProperty(pane, 'scrollHeight', { value: 1800, configurable: true });
  Object.defineProperty(pane, 'clientHeight', { value: 400, configurable: true });
  settingsScreen._render(ctx);
  assert.equal(more.classList.contains('is-on'), true, 'rows continue below: the cue is lit');
  assert.equal(pane.classList.contains('has-more'), true);
  pane.scrollTop = 1400;
  Object.defineProperty(pane, 'scrollHeight', { value: 1800, configurable: true });
  settingsScreen._select(ctx, 'Gameplay');
  assert.equal(pane.scrollTop, 0, 'a new page opens at its top');
  void doc; void dispatch;
});

test('every Off/On and choice group is a radiogroup named by its row label, its words are radios with aria-checked', (t) => {
  const { dom, pane, ctx } = mount('Audio');
  t.after(() => dom.restore());
  const row = pane.querySelector('[data-sf-row="mono-audio"]');
  const group = row.querySelector('[role="radiogroup"]');
  assert.ok(group, 'the toggle is a radiogroup');
  const label = row.querySelector(`#${group.getAttribute('aria-labelledby')}`);
  assert.ok(label && label.textContent === 'Mono audio', 'its accessible name is the setting label, not a bare Off');
  const radios = group.querySelectorAll('button');
  assert.deepEqual(radios.map((b) => b.getAttribute('role')), ['radio', 'radio']);
  assert.equal(radios.filter((b) => b.getAttribute('aria-checked') === 'true').length, 1);
  radios.find((b) => b.dataset.action === 'on').click();
  assert.equal(ctx.state.settings.audio.mono, true);
  const now = row.querySelectorAll('button');
  assert.equal(now.find((b) => b.dataset.action === 'on').getAttribute('aria-checked'), 'true');
  assert.equal(now.find((b) => b.dataset.action === 'off').getAttribute('aria-checked'), 'false');
  // no settings toggle anywhere is left as a nameless pair of words
  for (const g of pane.querySelectorAll('.k-words')) {
    if (!g.querySelector('[data-action="on"]')) continue;
    assert.equal(g.getAttribute('role'), 'radiogroup');
    assert.ok(g.getAttribute('aria-labelledby'));
  }
});

test('Next opens the named category, focuses its tab and stops at Data', (t) => {
  const { dom, doc, root } = mount('Audio');
  t.after(() => dom.restore());
  const next = root.querySelector('.sf-settings-next');
  const position = root.querySelector('.sf-settings-position');
  assert.equal(position.textContent, '01 / 07');
  for (const [index, name] of ['Video', 'Gameplay', 'Capture', 'Access', 'Controls', 'Data'].entries()) {
    assert.ok(next.textContent.includes(name));
    next.click();
    assert.equal(position.textContent, '0' + (index + 2) + ' / 07');
    assert.equal(doc.activeElement.textContent, name);
    assert.equal(root.dataset.tab, name.toLowerCase());
  }
  assert.equal(next.hidden, true);
});
