// fh2-d-layout-kit-move-pause-settings: Pause, Settings, Save/Load and Help are built from
// the kit. This row drives the live mounts it can run headlessly (Settings and Pause through
// their real screen modules over a real GameState) and asserts the kit layout roots the
// rebuild puts on the ordinary route: a scrolling stack pane and stack hang in Settings, a
// stack verb column and a wrapping row key strip in Pause. Save/Load's mount is covered by
// save-load-standing-mounted.test.mjs (the same live mount, kit caption stack and facts grid
// included); Help's per-tab grid wraps are covered by the ui-bench stills and the kit check.
// The check script's roster is asserted here so dropping a row fails a test, not just a run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { createGameState } from '../src/core/gameState.js';
import { settingsScreen } from '../src/ui/screens/settings.js';
import { pauseScreen } from '../src/ui/screens/pause.js';
import { installDom } from './helpers/mini-dom.mjs';
import { AUTOMATABLE_SURFACES } from '../scripts/ui-grammar-surfaces.mjs';

function bus(recorder) {
  return { emit: recorder ? (name, payload) => recorder.push({ name, payload }) : () => {}, on: () => () => {} };
}

test('Settings mounts on kit stacks: the pane is the one scrolling stack, the hang is a stack', (t) => {
  const dom = installDom();
  t.after(() => dom.restore());
  const doc = dom.document;
  const state = createGameState(4242);
  const events = [];
  const ctx = { state, bus: bus(events), registry: { get: () => null }, helpers: {} };
  const root = doc.createElement('div');
  doc.body.appendChild(root);
  settingsScreen.mount(root, ctx);

  const pane = root.querySelector('#sf-settings-pane');
  assert.ok(pane, 'the settings pane exists');
  assert.equal(pane.getAttribute('data-k-layout'), 'stack', 'pane is a kit stack');
  assert.equal(pane.getAttribute('data-k-scroll'), '', 'the stack is the screen\u2019s scrolling region');
  const hang = root.querySelector('.k-hang');
  assert.ok(hang, 'the category hang exists');
  assert.equal(hang.getAttribute('data-k-layout'), 'stack', 'hang is a kit stack');
  // The live producer still works through the kit pane: rows build, and a row write emits.
  assert.ok(pane.querySelectorAll('[data-sf-row]').length >= 13, 'Audio rows build inside the stack pane');
  const before = events.filter((e) => e.name === 'settings:changed').length;
  settingsScreen._set(ctx, 'audio', 'master', 0.42);
  assert.equal(state.settings.audio.master, 0.42, 'the row write lands on the owned settings subtree');
  assert.ok(events.filter((e) => e.name === 'settings:changed').length > before, 'settings:changed still emits through _set');
  // Switching tabs rebuilds inside the same kit pane. The fold cut itself is sheet-owned
  // (settingsLayouts snapFold sets --orr-fold-h so the visible list ends on a row bottom):
  // the mini DOM has no layout boxes, so no fold is stamped here — in a real browser the
  // bench shot is the evidence that the pane ends on a row, not mid-row under Reset.
  settingsScreen._select(ctx, 'Video');
  assert.equal(pane.getAttribute('data-k-layout'), 'stack', 'pane stays the kit stack after a tab switch');
  assert.ok(pane.querySelectorAll('[data-sf-row]').length >= 5, 'Video rows rebuild in the pane');
});

test('Settings > Data owns Adventure erasure and requires a hold before deleting', async (t) => {
  const dom = installDom();
  t.after(() => dom.restore());
  const root = dom.document.createElement('div');
  dom.document.body.appendChild(root);
  const confirmations = [];
  let erased = 0;
  const save = { eraseAdventureSaves() { erased++; return true; } };
  const ctx = { state: createGameState(4242), bus: bus(), registry: { get: key => key === 'save' ? save : null } };
  const screen = {
    ...settingsScreen,
    _confirmReset(options) { confirmations.push(options); return confirmations.length === 2; },
  };
  screen.mount(root, ctx);
  const pane = root.querySelector('#sf-settings-pane');
  root.querySelector('#sf-settings-tab-gameplay').click();
  assert.doesNotMatch(pane.textContent, /Erase all Adventure saves/);
  root.querySelector('#sf-settings-tab-data').click();
  const erase = [...pane.querySelectorAll('button')].find(b => b.textContent.includes('Erase all Adventure saves'));
  assert.ok(erase);
  erase.click();
  await Promise.resolve();
  assert.equal(confirmations[0].holdToConfirm, true);
  assert.equal(erased, 0);
  erase.click();
  await Promise.resolve();
  assert.equal(erased, 1);
});

test('Pause mounts its verbs in a kit stack and its key strip in a kit row', (t) => {
  const dom = installDom();
  t.after(() => dom.restore());
  const doc = dom.document;
  // The mini DOM has no replaceChildren; the flight brief paints through it. Add the one
  // method the live mount uses, on elements this test creates.
  const make = doc.createElement.bind(doc);
  doc.createElement = (tag) => {
    const node = make(tag);
    if (typeof node.replaceChildren !== 'function') {
      node.replaceChildren = (...kids) => { node.innerHTML = ''; for (const k of kids) node.appendChild(k); };
    }
    return node;
  };
  const state = createGameState(4242);
  state.mode = 'paused';
  const events = [];
  const ctx = {
    state, bus: bus(events),
    registry: { get: () => null },
    screenManager: { pushScreen() {}, popScreen() {} },
    helpers: {},
  };
  const root = doc.createElement('div');
  doc.body.appendChild(root);
  pauseScreen.mount(root, ctx);

  const stage = root.querySelector('[role="navigation"]');
  assert.ok(stage, 'the verb column keeps its navigation landmark');
  assert.equal(stage.getAttribute('aria-label'), 'Paused');
  assert.equal(stage.getAttribute('data-k-layout'), 'stack', 'the verb column is a kit stack');
  const words = stage.querySelector('.sf-pause-words');
  assert.ok(words, 'the verb list is a direct child of the stack (the arc rail requires it)');
  assert.ok(words.querySelectorAll('button').length >= 5, 'the verbs mount through the live route');
  const keys = root.querySelector('.sf-pause-foot__keys');
  assert.ok(keys, 'the key strip exists');
  assert.equal(keys.getAttribute('data-k-layout'), 'row', 'the key strip is a kit row that wraps');
  assert.ok(keys.querySelectorAll('span').length >= 4, 'key hints mount inside the row');
});

test('the kit check folds the four moved screens in by name', () => {
  const driver = readFileSync(new URL('../scripts/check-ui-layout.mjs', import.meta.url), 'utf8');
  assert.match(driver, /KIT_MOVE_SCREENS = \['pause', 'settings', 'save-load', 'help'\]/);
  for (const id of ['pause', 'settings', 'save-load', 'help']) {
    assert.ok(AUTOMATABLE_SURFACES.some((s) => s.id === id), `${id} stays an automatable kit-check row`);
  }
});
