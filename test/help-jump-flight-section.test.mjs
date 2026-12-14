// Row 21 — Help's "Flight" jump word scrolls to the Flight key list.
//
// The Controls sheet puts a short context card first when the player is docked or has the chart
// up (:424-427, "Station now" / "Map now"), so Flight is section 1 there, not section 0. The jump
// word must resolve the Flight heading by name, exactly as Interface/Pad/Touch already do, or a
// docked/chart pilot lands on the context card instead of the flight keys.
//
// This mounts the real screen in each context and clicks the real jump word.

import test from 'node:test';
import assert from 'node:assert/strict';

import { installDom } from './helpers/mini-dom.mjs';
import { createGameState } from '../src/core/gameState.js';
import { helpScreen } from '../src/ui/screens/help.js';

const CONTEXTS = [
  {
    name: 'station',
    patch(state) { state.mode = 'station'; state.ui.docked = true; state.ui.dockedStationId = 'station-1'; },
    card: 'Station now',
  },
  {
    name: 'map',
    patch(state) { state.mode = 'flight'; state.ui.mapOpen = true; },
    card: 'Map now',
  },
  {
    // Regression guard: in flight the sheet has no context card, so Flight is already section 0.
    name: 'flight',
    patch(state) { state.mode = 'flight'; state.ui.docked = false; },
    card: null,
  },
];

function sectionOffset(index) {
  return 100 + index * 100;
}

function mountHelp(context) {
  const state = createGameState(21);
  context.patch(state);
  const dom = installDom();
  const root = dom.document.createElement('div');
  dom.document.body.appendChild(root);
  try {
    helpScreen.mount(root, { state });
  } catch (err) {
    dom.restore();
    throw err;
  }
  return { dom, root };
}

test('the Flight jump word scrolls to the Flight section, not the docked/chart context card', () => {
  for (const context of CONTEXTS) {
    const { dom, root } = mountHelp(context);
    try {
      const secs = [...root.querySelectorAll('.orr-hreg__sec')];
      assert.ok(secs.length >= 2, `${context.name}: the key ladder has its sections`);
      // The first section is the context card only where one is drawn.
      const first = String(secs[0].textContent);
      if (context.card) assert.equal(first, context.card, `${context.name}: the short context card leads`);
      else assert.match(first, /^Flight/, `${context.name}: no context card, Flight leads`);

      const flightIdx = secs.findIndex((sec) => /^Flight/.test(String(sec.textContent)));
      assert.ok(flightIdx >= 0, `${context.name}: the Flight section exists`);
      if (context.card) assert.equal(flightIdx, 1, `${context.name}: the context card pushes Flight to index 1`);

      // Give every section a distinct measured top; the click reads offsetTop at click time.
      secs.forEach((sec, i) => { sec.offsetTop = sectionOffset(i); });

      const scroll = root.querySelector('.orr-hreg__scroll');
      assert.ok(scroll, `${context.name}: the scrolling ladder exists`);
      const calls = [];
      scroll.scrollTo = (opts) => { calls.push(opts && opts.top); };

      const buttons = [...root.querySelectorAll('.orr-hreg__secword')];
      const jump = buttons.find((b) => b.dataset.action === 'help-section:flight');
      assert.ok(jump, `${context.name}: the Flight jump word is drawn`);
      assert.equal(jump.type, 'button', `${context.name}: the jump word is a real button`);
      assert.equal(jump.textContent, 'Flight', `${context.name}: the jump word reads Flight`);

      jump.click();

      assert.equal(calls.length, 1, `${context.name}: the click scrolls once`);
      assert.equal(calls[0], sectionOffset(flightIdx) - 4, `${context.name}: the scroll lands on the Flight section`);
      if (context.card) {
        assert.notEqual(calls[0], sectionOffset(0) - 4, `${context.name}: it does not land on the context card`);
      }
    } finally {
      helpScreen._view?.dispose?.();
      helpScreen._view = null;
      dom.restore();
    }
  }
});
