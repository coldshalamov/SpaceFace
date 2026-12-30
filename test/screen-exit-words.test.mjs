// A screen's way out reads the same each time it is met: Base closes with one key whether or not a claim is
// open, and a screen opened from Pause says where its Back key goes, on every visit.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { achievementsScreen } from '../src/ui/screens/achievements.js';
import { baseScreen } from '../src/ui/screens/base.js';
import { codexScreen } from '../src/ui/screens/codex.js';
import { missionLogScreen } from '../src/ui/screens/missionLog.js';
import { raceBoardScreen } from '../src/ui/screens/raceBoard.js';
import { sandboxScreen } from '../src/ui/screens/sandbox.js';
import { saveLoadScreen } from '../src/ui/screens/saveLoad.js';
import { installDom } from './helpers/mini-dom.mjs';

function stage(t) {
  const dom = installDom();
  t.after(() => dom.restore());
  const root = dom.document.createElement('div');
  dom.document.body.appendChild(root);
  let closed = 0;
  const ctx = {
    state: createGameState(4242),
    bus: createBus(),
    registry: { get: () => null },
    screenManager: { popScreen() { closed += 1; }, pushScreen() {} },
  };
  return { root, ctx, closes: () => closed };
}

test('Base has one exit key, claimed or not, and its spoken name starts with the word it shows', (t) => {
  const { root, ctx, closes } = stage(t);
  const claim = { id: 'claim_1', name: 'Cinder Crown', size: 'L', slots: 4, modules: [], sectorId: 'sector_ashfall_reach', owned: true };
  const exitKey = (bodyId, bodies) => {
    ctx.registry = { get: () => ({ list: () => bodies, ledger: () => null }) };
    const screen = Object.assign(Object.create(baseScreen), { _rootEl: root, _bodyId: bodyId, _ctx: ctx });
    screen._render();
    const keys = root.querySelectorAll('button').filter((button) => button.dataset.baseAction === 'close');
    assert.equal(keys.length, 1);
    keys[0].click();
    return { word: keys[0].textContent, name: keys[0].getAttribute('aria-label'), look: keys[0].className };
  };
  const empty = exitKey(null, []);
  const claimed = exitKey(claim.id, [claim]);
  assert.deepEqual(claimed, empty);
  assert.ok(empty.name.startsWith(empty.word));
  assert.equal(closes(), 2);
});

for (const [name, screen, selector] of [
  ['Achievements', achievementsScreen, '.sf-back'],
  ['Codex', codexScreen, '.sf-back'],
  ['Mission Log', missionLogScreen, '.sf-back'],
  ['Saves', saveLoadScreen, '.sf-back'],
  ['Sandbox', sandboxScreen, '.sf-apron .k-word--emph'],
  ['Circuits', raceBoardScreen, 'button.k-word'],
]) {
  test(`${name} says "Back to pause" when Pause opened it, and "Back" on the next visit from elsewhere`, (t) => {
    const { root, ctx } = stage(t);
    screen.mount(root, ctx);
    const word = (fromPause) => {
      if (fromPause) root.setAttribute('data-from-pause', ''); else root.removeAttribute('data-from-pause');
      screen.onShow(ctx);
      screen.refresh(ctx);
      const back = root.querySelectorAll(selector).find((node) => /^Back/.test(node.textContent));
      assert.equal(back.getAttribute('aria-label'), null, 'the spoken name is the word on the key');
      return back.textContent;
    };
    t.after(() => { screen.onHide?.(ctx); screen.unmount?.(); });
    assert.equal(word(true), 'Back to pause');
    assert.equal(word(false), 'Back');
  });
}
