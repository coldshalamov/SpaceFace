import assert from 'node:assert/strict';
import test from 'node:test';
import { gamepadGlyphForAction, getPromptDevice, setPromptDevice } from '../src/ui/bindings.js';
import { benchStop } from './helpers/bench-stop.mjs';
import { installDom } from './helpers/mini-dom.mjs';
import { crucibleRefitScreen, walkOrStayLines } from '../src/ui/screens/crucibleDraft.js';

function door(t, wave = 10) {
  const ctx = benchStop(t, wave);
  const dom = installDom();
  const root = dom.document.createElement('section');
  dom.document.body.appendChild(root);
  const screen = Object.create(crucibleRefitScreen);
  screen.mount(root, ctx);
  screen.onShow(ctx);
  t.after(() => { screen.dispose(); dom.restore(); });
  const key = (key, code) => root.listeners.keydown[0]({ key, code, preventDefault() {}, stopPropagation() {} });
  assert.equal(dom.document.activeElement, screen._stay);
  assert.equal(screen._panel.hidden, true);
  assert.equal(screen._ship.hidden, true);
  return { ...ctx, root, screen, key };
}

test('Stay owns a lost Enter and disarms Walk until the next door', t => {
  const { screen, key, tick, state } = door(t, 20);
  key('ArrowRight');
  assert.equal(document.activeElement, screen._extract);
  key('Escape');
  assert.equal(document.activeElement, screen._stay);
  document.activeElement = null;
  key('Enter');
  assert.equal(document.activeElement, screen._done);
  screen.refresh();
  assert.equal(screen._door.hidden, true);
  assert.equal(screen._ship.hidden, false);
  screen._feedEndHold(true, 1);
  screen.onPadButton('x', { held: true, heldFor: 1 });
  assert.equal(state.run.phase, 'refit');
  screen._done.click();
  tick();
  assert.equal(state.run.wave, 21);
});

test('Launch names the current accept key and clears it on touch', t => {
  const previous = getPromptDevice();
  t.after(() => setPromptDevice(previous));
  const { screen } = door(t);
  screen._stay.click();
  const cap = screen._done.children.find(node => node.className === 'bench-key');
  setPromptDevice('kbm');
  assert.equal(cap.dataset.keycap, 'Enter');
  setPromptDevice('gamepad');
  assert.ok(cap.dataset.keycap);
  assert.equal(cap.dataset.keycap, gamepadGlyphForAction('accept'));
  setPromptDevice('touch');
  assert.equal(cap.hidden, true);
  setPromptDevice('kbm');
  assert.equal(cap.hidden, false);
});

for (const device of ['mouse', 'touch', 'F', 'X']) {
  test('Walk out holds for 600 ms and ends once on ' + device, t => {
    const { screen, state, bus, key } = door(t);
    const ended = [];
    bus.on('run:ended', p => ended.push(p));
    const press = (type, pointerType) => {
      for (const fn of screen._extract.listeners[type]) fn({ pointerType, button: 0 });
    };
    press('pointerdown', 'mouse');
    press('pointerup', 'mouse');
    assert.equal(ended.length, 0);
    if (device === 'X') screen.onPadButton('x', { held: true, heldFor: .6 });
    else if (device === 'F') {
      key('f', 'KeyF');
      screen._feedEndHold(true, .6);
    } else {
      let now = 0;
      screen._bindExtractWord({ bus }, { now: () => now });
      press('pointerdown', device);
      now = 600;
      press('pointerup', device);
    }
    assert.equal(ended.length, 1);
    assert.equal(ended[0].reason, 'extracted');
    assert.equal(state.run.phase, 'ended');
  });
}

test('door counts earned Scrap and legacy secured Scrap, never checkpoint money', () => {
  const run = { kind: 'survival', ruleset: 'swarm', phase: 'refit', wave: 20, credits: 1301,
    telemetry: { startWave: 11, nonBankableCredits: 100, securedBounty: 39 } };
  const lines = walkOrStayLines(run);
  assert.match(lines.walk, /1,240 Scrap/);
  assert.match(lines.stay, /639 Scrap/);
  assert.match(walkOrStayLines({ ...run, practice: true }).walk, /Nothing kept/);
  for (const wave of [11, 30, 40]) assert.equal(walkOrStayLines({ ...run, wave }), null);
  run.telemetry.tally = { rounds: 0 };
  assert.equal(walkOrStayLines(run), null);
  run.telemetry = { circuit: {} };
  assert.equal(walkOrStayLines(run), null);
});
