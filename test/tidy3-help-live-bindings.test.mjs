// TIDY3 PACKET 6(C) — the Help screen prints the player's live bindings, never stock literals.
//
// The Powers summary row and the five power rows read inputBindingLabels.js (the same resolver
// the HUD uses): the default 1–5 range stays compact, rebinds print the live keys, and an unbound
// power says so instead of keeping a phantom key. The Controls diagram's steer stations follow
// yawLeft/yawRight and read "not bound" when cleared — never a leftover "Mouse" default.

import assert from 'node:assert/strict';
import test from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { resolveActionLabel } from '../src/data/inputBindingLabels.js';
import { controlSections, rigStations, helpScreen } from '../src/ui/screens/help.js';
import { installDom } from './helpers/mini-dom.mjs';

const POWERS = ['pull', 'shove', 'pin', 'bomb', 'rig'];

function flightRows(state) {
  const flight = controlSections(state).find(([heading]) => heading === 'Flight');
  assert.ok(flight, 'the Flight section exists');
  return flight[1];
}

function powersSummary(state) {
  const row = flightRows(state).find(([label]) => /^Powers/.test(String(label)));
  assert.ok(row, 'the Flight sheet has a Powers summary row');
  return row;
}

test('default bindings keep the Powers summary as 1–5 and steer stations on A/D in both schemes', () => {
  const state = createGameState(42);
  assert.equal(powersSummary(state)[2], '1–5', 'the untouched Powers summary reads as the 1–5 range');
  for (const [i, action] of POWERS.entries()) {
    assert.equal(resolveActionLabel(state, action), String(i + 1), `${action} prints its default digit`);
    assert.ok(flightRows(state).some((row) => row[1] === action), `${action} has its Flight row`);
  }

  for (const scheme of ['pilot', 'classic']) {
    const st = createGameState(42);
    st.settings.gameplay.controlScheme = scheme;
    const stations = new Map(rigStations(st).map((station) => [station.id, station]));
    assert.equal(stations.get('yawLeft')?.kb.main, 'A', `${scheme}: Steer left reads A`);
    assert.equal(stations.get('yawRight')?.kb.main, 'D', `${scheme}: Steer right reads D`);
  }
});

test('rebinding the five powers updates the summary and every power row from the live bindings', () => {
  const state = createGameState(42);
  const rebound = { pull: ['KeyZ'], shove: ['KeyH'], pin: ['KeyJ'], bomb: ['KeyB'], rig: ['KeyN'] };
  state.settings.controls.bindings = rebound;

  const summary = powersSummary(state);
  assert.equal(summary[2], 'Z / H / J / B / N', 'the summary prints the five live keys in order');
  assert.doesNotMatch(String(summary[2]), /1–5/, 'the rebounded summary no longer shows the stock range');

  const rows = flightRows(state);
  for (const [action, expected] of [['pull', 'Z'], ['shove', 'H'], ['pin', 'J'], ['bomb', 'B'], ['rig', 'N']]) {
    const row = rows.find((entry) => entry[1] === action);
    assert.ok(row, `${action} still has its Flight row`);
    assert.equal(resolveActionLabel(state, action), expected, `${action} resolves its live key`);
  }
});

test('a partial power rebind shows the live mix, and unbound powers are named honestly', () => {
  const partial = createGameState(42);
  partial.settings.controls.bindings = { pull: ['KeyZ'] };
  assert.equal(powersSummary(partial)[2], 'Z / 2 / 3 / 4 / 5', 'one rebound power shows a live mix, not bare 1–5');

  const mixed = createGameState(42);
  mixed.settings.controls.bindings = { pull: [], shove: ['KeyH'], pin: ['KeyJ'], bomb: [], rig: ['KeyN'] };
  assert.equal(powersSummary(mixed)[2], 'not set / H / J / not set / N',
    'unbound powers leave an honest gap marker in their slot');
  assert.equal(resolveActionLabel(mixed, 'pull'), '', 'the unbound power has no key');
  assert.equal(resolveActionLabel(mixed, 'bomb'), '', 'the unbound power has no key');

  const none = createGameState(42);
  none.settings.controls.bindings = { pull: [], shove: [], pin: [], bomb: [], rig: [] };
  assert.equal(powersSummary(none)[2], 'Not set. Set it in Settings',
    'all five powers unbound use the same unbound convention as other rows');
});

test('the mounted Help ladder paints the live power keys for the summary and the five rows', () => {
  const dom = installDom();
  const state = createGameState(42);
  state.mode = 'flight';
  state.settings.controls.bindings = { pull: ['KeyZ'], shove: ['KeyH'], pin: ['KeyJ'], bomb: ['KeyB'], rig: ['KeyN'] };
  const root = dom.document.createElement('div');
  dom.document.body.appendChild(root);
  try {
    helpScreen._activeTab = 'Controls';
    helpScreen.mount(root, { state });
    const sections = controlSections(state);
    const flightIdx = sections.findIndex(([heading]) => heading === 'Flight');
    const rows = sections[flightIdx][1];
    const rowEls = new Map();
    for (const node of root.querySelectorAll('.orr-hreg__row')) rowEls.set(node.dataset.row, node);
    const keyText = (index) => {
      const row = rowEls.get(`${flightIdx}:${index}`);
      assert.ok(row, `rendered row ${flightIdx}:${index} exists`);
      const glyph = row.querySelector('.orr-hkey');
      assert.ok(glyph, `rendered row ${flightIdx}:${index} has a key glyph`);
      return glyph.textContent;
    };

    const summaryIdx = rows.findIndex(([label]) => /^Powers/.test(String(label)));
    const summaryKey = keyText(summaryIdx);
    assert.doesNotMatch(summaryKey, /1–5/, 'the mounted Help summary does not print the stock range');
    for (const letter of ['Z', 'H', 'J', 'B', 'N']) {
      assert.ok(summaryKey.includes(letter), `the mounted Help summary shows ${letter} (got ${summaryKey})`);
    }
    for (const [action, expected] of [['pull', 'Z'], ['shove', 'H'], ['pin', 'J'], ['bomb', 'B'], ['rig', 'N']]) {
      const idx = rows.findIndex((row) => row[1] === action);
      assert.equal(keyText(idx), expected, `the mounted Help ${action} row paints ${expected}`);
    }
  } finally {
    helpScreen._view?.dispose?.();
    helpScreen._view = null;
    helpScreen.onHide();
    dom.restore();
  }
});

test('the steer stations follow live yaw bindings and never claim a Mouse default when unbound', () => {
  for (const scheme of ['pilot', 'classic']) {
    const state = createGameState(42);
    state.settings.gameplay.controlScheme = scheme;

    state.settings.controls.bindings = { yawLeft: ['KeyJ'], yawRight: ['KeyL'] };
    let stations = new Map(rigStations(state).map((station) => [station.id, station]));
    assert.equal(stations.get('yawLeft')?.kb.main, 'J', `${scheme}: rebound yawLeft reads J`);
    assert.equal(stations.get('yawRight')?.kb.main, 'L', `${scheme}: rebound yawRight reads L`);

    state.settings.controls.bindings = { yawLeft: [], yawRight: [] };
    const unbound = rigStations(state);
    for (const id of ['yawLeft', 'yawRight']) {
      const station = unbound.find((entry) => entry.id === id);
      assert.ok(station, `${scheme}: ${id} still shows on the rig through its left stick`);
      assert.notEqual(station.kb.main, 'Mouse', `${scheme}: ${id} unbound never shows a fake Mouse key`);
      assert.equal(station.kb.main, '', `${scheme}: ${id} unbound leaves the keyboard cell empty`);
      assert.equal(station.pad.main, 'L-stick', `${scheme}: ${id} keeps its pad stick`);
    }
  }
});
