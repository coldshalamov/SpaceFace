// A refresh of the chart's rail must leave an unchanged row standing. A row rebuilt under the
// player drops keyboard focus, and a click that spans the rebuild is lost.
import assert from 'node:assert/strict';
import test from 'node:test';

import { installDom } from './helpers/mini-dom.mjs';

installDom();
const { chartScreen } = await import('../src/ui/chart/chartScreen.js');
const { createGameState } = await import('../src/core/gameState.js');

function rail(labels) {
  const root = document.createElement('div');
  root.innerHTML = '<div id="gm-rail-bookmarks"></div>';
  const host = root.querySelector('#gm-rail-bookmarks');
  const view = Object.assign(Object.create(chartScreen), {
    _root: { querySelector: (sel) => (sel === '[data-rail-sec="bookmarks"]' ? { open: true }
      : sel === '#gm-rail-bookmarks' ? host : null) },
    _locateGoalButton: null,
    _bookmarks: labels.map((label) => ({ label, focusGlobal: { x: 10, z: 20 }, spanWU: 4000 })),
    _revealAlternatives() {},
  });
  const state = createGameState(4242);
  return { view, host, row: () => host.querySelector('[data-rail-bookmark]'), refresh: () => view._updateRailSections(state) };
}

test('a bookmark with an apostrophe in its name keeps its row and its focus across refreshes', () => {
  const r = rail(["Kite's place"]);
  r.refresh();
  const row = r.row();
  assert.match(row.textContent, /Kite's place/);
  row.focus();
  r.refresh();
  assert.equal(r.row() === row, true, 'the same row is still there');
  assert.equal(document.activeElement === row, true, 'and still focused');
});

test('a renamed bookmark is redrawn', () => {
  const r = rail(["Kite's place"]);
  r.refresh();
  r.view._bookmarks[0].label = 'Long haul';
  r.refresh();
  assert.match(r.row().textContent, /Long haul/);
});
