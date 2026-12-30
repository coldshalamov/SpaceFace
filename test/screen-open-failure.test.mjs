// A screen or station tab that cannot open says so once, changes nothing else, and the next press
// tries again.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createScreenManager } from '../src/ui/screenManager.js';
import { createStationApp } from '../src/ui/station/stationApp.js';
import { serviceQuote } from '../src/ui/station/serviceQuotes.js';
import { beginScreenRegistrationCycle, ui } from '../src/ui/uiRoot.js';
import { installDom } from './helpers/mini-dom.mjs';

function page(t) {
  const dom = installDom();
  const quiet = [console.error, console.warn];
  console.error = console.warn = () => {};
  const closing = [];
  t.after(() => { for (const close of closing) close(); [console.error, console.warn] = quiet; dom.restore(); });
  document.addEventListener = document.removeEventListener = () => {};
  for (const id of ['ui-root', 'screens', 'modal-backdrop', 'hud']) {
    const el = document.createElement('div');
    el.setAttribute('id', id);
    document.body.appendChild(el);
  }
  const bus = createBus();
  const toasts = [];
  bus.on('toast', (toast) => toasts.push(toast.text));
  return { bus, toasts, closing };
}

test('a station tab that throws while it is built keeps the open tab and says so', (t) => {
  const { bus, toasts, closing } = page(t);
  globalThis.window = { addEventListener() {}, removeEventListener() {}, devicePixelRatio: 1 };
  closing.push(() => { delete globalThis.window; });
  const state = createGameState(4242);
  state.mode = 'flight';
  state.playerId = 1;
  state.entities = new Map([[1, { id: 1, type: 'ship', alive: true, hull: 100, hullMax: 100, data: {} }]]);
  state.ui = { ...(state.ui || {}), docked: true, dockedStationId: 'station_helios' };
  const screenMemory = { read: () => null, write() {}, get: () => null, set() {} };
  const root = document.createElement('div');
  document.getElementById('screens').appendChild(root);
  const app = createStationApp(root, { state, bus, screenMemory }, { serviceQuote });
  closing.unshift(() => app.dispose());
  app.onShow({ state, bus });
  app.navigate('industry');
  assert.equal(app.el.dataset.activeSurface, 'industry');
  const shownTab = () => root.querySelector('.sx-screen__body').childNodes[0];
  const body = shownTab();
  assert.ok(body);
  const rail = () => root.querySelectorAll('[data-nav][aria-selected="true"]').map((el) => el.getAttribute('data-nav'));
  const railBefore = rail();
  toasts.length = 0;

  const createElement = document.createElement;
  document.createElement = () => { throw new Error('cannot build'); };
  try { assert.equal(app.navigate('factions'), false); } finally { document.createElement = createElement; }
  assert.deepEqual(toasts, ['Factions did not open. Try again.']);
  assert.equal(app.el.dataset.activeSurface, 'industry');
  assert.deepEqual(rail(), railBefore);
  assert.equal(shownTab() === body, true);

  app.navigate('factions');
  assert.equal(app.el.dataset.activeSurface, 'factions', 'the next press opens it');
  assert.equal(toasts.length, 1);
});

/** The real UI owner over the real screen stack, with every screen file already asked for. */
async function shell(t) {
  const { bus, toasts, closing } = page(t);
  const state = createGameState(1);
  state.mode = 'flight';
  const owner = Object.create(ui);
  Object.assign(owner, { state, bus, ctx: { state, bus }, _drainScreenPrewarmQueue() {}, _failedScreenEntries: new Set() });
  owner.screenManager = createScreenManager({ state, bus });
  owner.screenManager.onOpenFailed = (id) => owner._screenOpenFailed(id);
  closing.push(() => owner.screenManager.destroy());
  owner._screenRegistrationCycle = beginScreenRegistrationCycle(owner, owner.screenManager);
  await owner.registerScreens();
  owner._failedScreenEntries.clear();
  return { owner, manager: owner.screenManager, toasts };
}

test('a screen whose mount throws gives one toast on every road, and opens when it can', async (t) => {
  const { manager, toasts } = await shell(t);
  let broken = true;
  manager.register({ id: 'board', mount() { if (broken) throw new Error('no board'); } });
  assert.equal(manager.pushScreen('board'), false);
  assert.deepEqual(toasts, ['That screen did not open. Try again.']);
  assert.equal(manager.top(), null);
  broken = false;
  manager.pushScreen('board');
  assert.equal(manager.top(), 'board');
  assert.equal(toasts.length, 1);
  manager.closeAll();

  // The chart puts its own failure into words.
  manager.register({ id: 'galaxyMap', mount() { throw new Error('no chart'); } });
  manager.pushScreen('galaxyMap');
  assert.equal(toasts.length, 1);
});

test('a screen file that failed to load is asked for again by the next press', async (t) => {
  const { owner, manager, toasts } = await shell(t);
  let online = false;
  const entry = {
    path: './late.js', name: 'lateScreen',
    load: async () => { if (!online) throw new Error('offline'); return { lateScreen: { id: 'late', mount() {} } }; },
  };
  await owner._registerScreenEntry(entry);
  const press = async () => { manager.pushScreen('late'); await owner._screenReload; };
  await press();
  assert.deepEqual(toasts, ['That screen did not open. Try again.']);
  online = true;
  await press();
  assert.equal(manager.top(), 'late');
  assert.equal(toasts.length, 1);
});
