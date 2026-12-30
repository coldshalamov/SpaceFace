import assert from 'node:assert/strict';
import test from 'node:test';
import { gamepadGlyphForAction, getPromptDevice, setPromptDevice } from '../src/ui/bindings.js';
import { benchStop } from './helpers/bench-stop.mjs';
import { installDom } from './helpers/mini-dom.mjs';
import { loadCrucibleMeta, swarmResumeFor, useCrucibleMetaStorage } from '../src/systems/survivalRecords.js';
import { survivalResults } from '../src/systems/survivalResults.js';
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
  const key = (key, code, repeat = false) => {
    let taken = false;
    root.listeners.keydown[0]({ key, code, repeat, preventDefault() { taken = true; }, stopPropagation() {} });
    return taken;
  };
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
  assert.equal(key('Enter', 'Enter', true), true, 'the Enter that said Stay, still held, never launches');
  assert.equal(state.run.phase, 'refit');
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

test('the door shows exactly what each choice keeps', () => {
  const run = { kind: 'survival', ruleset: 'swarm', phase: 'refit', wave: 20, credits: 1301,
    telemetry: { startWave: 11, nonBankableCredits: 100, securedBounty: 39 } };
  const lines = walkOrStayLines(run);
  // 1,301 less 100 of opening funds, plus 39 this older run had put aside.
  assert.equal(lines.stay, 'Die on the floor, keep 1,240 Scrap.');
  assert.equal(lines.walk, 'Walk out, keep 1,860 Scrap.');
  const wager = walkOrStayLines({ ...run, telemetry: { scrapEarned: 1000, threats: ['thick_pack'] } });
  assert.deepEqual([wager.stay, wager.walk], ['Die on the floor, keep 1,120 Scrap.', 'Walk out, keep 1,620 Scrap.']);
  assert.match(walkOrStayLines({ ...run, practice: true }).walk, /Nothing kept/);
  for (const wave of [11, 30, 40]) assert.equal(walkOrStayLines({ ...run, wave }), null);
  run.telemetry = { circuit: {} };
  assert.equal(walkOrStayLines(run), null);
});

test('a run quit at the door comes back to the door, then launches the next round', t => {
  const bag = new Map();
  const storage = { getItem: k => bag.get(k) ?? null, setItem: (k, v) => bag.set(k, String(v)), removeItem: k => bag.delete(k) };
  useCrucibleMetaStorage(storage);
  t.after(() => useCrucibleMetaStorage(null));
  const { state, bus, tick, opened } = benchStop(t, 10);
  survivalResults.init({ state, bus, helpers: {} });
  t.after(() => survivalResults.destroy());
  assert.ok(walkOrStayLines(state.run));
  const earned = state.run.telemetry.scrapEarned;
  assert.ok(earned > 0);
  bus.emit('game:exitToMenu', { source: 'exit_to_menu' });
  assert.equal(state.run.phase, 'inactive');
  const resume = swarmResumeFor(loadCrucibleMeta(storage));
  assert.equal(resume.wave, 11);
  assert.equal(loadCrucibleMeta(storage).scrap.earned, 0, 'leaving for the menu pays nothing yet');

  state.mode = 'loading';
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: resume.seed,
    arenaId: resume.arenaId, startWave: resume.wave, resume });
  bus.emit('run:loadoutReady', {});
  bus.emit('run:openingPrepareRequested', {});
  state.mode = 'flight';
  opened.length = 0;
  for (let i = 0; i < 5 && state.run.phase !== 'refit'; i++) tick();
  assert.equal(state.run.phase, 'refit');
  assert.deepEqual(opened, ['crucibleRefit']);
  assert.ok(walkOrStayLines(state.run), 'the way out is still open');
  bus.emit('run:refitCloseRequested', {});
  tick();
  assert.equal(state.run.wave, 11);
  assert.equal(swarmResumeFor(loadCrucibleMeta(storage)).run.telemetry.resumeAtStop, undefined, 'past the door, the fight is the saved place');
  bus.emit('run:awardRequested', { credits: 30, reason: 'kill' });
  for (let i = 0; i < 2; i++) bus.emit('run:endRequested', { outcome: 'defeat', reason: 'player_death' });
  tick();
  assert.equal(loadCrucibleMeta(storage).scrap.earned, earned + 30, 'both halves of the run are paid, once');
});
