import assert from 'node:assert/strict';
import test from 'node:test';
import { createCircuitState, circuitChoicesFor } from '../src/systems/survivalCircuit.js';
import { walkOrStayLines, crucibleRefitScreen } from '../src/ui/screens/crucibleDraft.js';
import { REFIT_CSS } from '../src/ui/orrery/crucible-refitLayouts.js';
import { screenShellDisplay } from '../src/ui/screenManager.js';
import { benchStop } from './helpers/bench-stop.mjs';
import { installDom } from './helpers/mini-dom.mjs';

test('the Bench keeps its width when the game opens it as a kit screen', () => {
  assert.equal(screenShellDisplay({ classList: { contains: name => name === 'k-screen' } }), 'grid');
  for (const root of ['sf-workshop', 'block-hand']) {
    const rule = REFIT_CSS.split('.k-screen.' + root + ' {')[1].split('}')[0];
    assert.match(rule, /display:(block|flex) !important/, root + ' must beat the inline grid');
  }
});

for (const wave of [10, 20]) test('one stop after round ' + wave + ' with draft registered before run', t => {
  const { opened, state, draft, tick } = benchStop(t, wave);
  assert.deepEqual(opened, ['crucibleRefit']);
  assert.ok(walkOrStayLines(state.run));
  assert.ok(draft.closeRefit());
  tick();
  assert.equal(state.run.wave, wave + 1);
  assert.equal(state.run.phase, 'wave_intro');
});

test('a Circuit stage opens only the Bench and cannot launch past an owed destination', t => {
  const ctx = benchStop(t, 4, 900, createCircuitState('helios_core', 'helios_core'));
  const { state, draft, opened, tick } = ctx;
  assert.deepEqual(opened, ['crucibleRefit']);
  assert.equal(walkOrStayLines(state.run), null);
  assert.equal(draft.closeRefit(), false);
  const dom = installDom();
  t.after(() => dom.restore());
  const root = document.createElement('section');
  document.body.appendChild(root);
  const screen = Object.create(crucibleRefitScreen);
  screen.mount(root, ctx);
  screen.onShow(ctx);
  t.after(() => screen.dispose());
  const choice = circuitChoicesFor(state.run)[0];
  assert.equal(screen._done.hidden, true);
  assert.ok(document.activeElement.textContent.includes(choice.label));
  document.activeElement.click();
  assert.equal(state.run.arenaId, choice.arenaId);
  assert.equal(screen._done.hidden, false);
  assert.equal(draft.resolvePick({ offerId: choice.id }), false);
  screen._done.click();
  tick();
  assert.equal(state.run.wave, 5);
});
