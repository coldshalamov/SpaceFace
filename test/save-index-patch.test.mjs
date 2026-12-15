import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createLaneSystemFacade } from '../src/runtime/laneSystemFacades.js';
import { save } from '../src/save/saveSystem.js';
import { handleSaveWorkerRequest } from '../src/save/saveWorker.js';
import { mainMenuScreen } from '../src/ui/screens/mainMenu.js';
import { installDom } from './helpers/mini-dom.mjs';

const legacy = readFileSync(new URL('./fixtures/fb-save-v01.json', import.meta.url), 'utf8');

function harness(t, entries = {}) {
  const previousStorage = globalThis.localStorage;
  const values = new Map(Object.entries(entries));
  const reads = [];
  const storage = {
    get length() { return values.size; },
    key: (i) => [...values.keys()][i] ?? null,
    getItem(key) { reads.push(key); return values.get(key) ?? null; },
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
  globalThis.localStorage = storage;
  t.after(() => {
    if (previousStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previousStorage;
  });

  const state = createGameState(47);
  state.mode = 'flight';
  state.meta.playtimeS = 600;
  state.world.currentSectorId = 'sector_helios_prime';
  const player = {
    id: 1, alive: true, type: 'ship', team: 0, factionId: 'faction_free',
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
    radius: 9, mass: 18, hull: 100, hullMax: 100,
    flags: { isPlayer: true }, data: { defId: 'ship_kestrel' },
  };
  state.playerId = player.id;
  state.nextEntityId = player.id + 1;
  state.entities.set(player.id, player);
  state.entityList.push(player);

  const owner = Object.create(save);
  const bus = createBus();
  const ctx = { state, bus, helpers: {}, registry: { get: (name) => name === 'save' ? owner : null } };
  const tasks = [];
  owner._scheduleAutosaveWork = (task) => tasks.push(task);
  owner._restoreFrameYield = async () => {};
  owner.init(ctx);
  t.after(() => owner.destroy());
  return { owner, ctx, storage, reads, tasks, values };
}

test('autosave publication patches the primary, recovery rotation and history without rereading slots', async (t) => {
  const { owner, ctx, reads, tasks, values } = harness(t, { 'sf.save.expedition': legacy });
  await Promise.resolve(); // The save owner's init schedules the one initial validation.
  await owner._slotIndexValidationInFlight?.promise;
  owner._saveClient = { openRequest: () => ({
    postMessage(message) {
      const payload = structuredClone(message);
      tasks.push(() => {
        const reply = handleSaveWorkerRequest(payload);
        if (reply) this.onmessage?.({ data: reply });
      });
    },
    close() {},
  }) };
  assert.equal(owner.save('auto', { label: 'First watch' }), true);
  const first = values.get('sf.save.auto');
  ctx.state.player.credits = 200;
  assert.equal(owner.save('auto'), true);
  const second = values.get('sf.save.auto');

  ctx.state.player.credits = 300;
  assert.equal(owner.requestAutosave('dock', { force: true }), true);
  let pacedWrite = false;
  while (tasks.length) {
    await tasks.shift()();
    pacedWrite ||= !!owner._activeAutosaveTransaction;
  }
  assert.equal(pacedWrite, true, 'the real worker codec led to the paced autosave writer');
  assert.equal(await owner._lastSaveDurability, true);

  reads.length = 0;
  const cards = owner.listSlotsIndexCards();
  assert.equal(cards.auto.credits, 300);
  assert.ok(cards.expedition);
  assert.equal(owner.slotCardData('auto').player.credits, 300);
  assert.equal(await owner._latestSlotAsync(), 'auto');
  assert.deepEqual(reads, [], 'the title and latest-slot consult use the patched cards');
  assert.equal(values.get('sf.recovery.auto'), second);
  assert.equal(values.get('sf.recovery.index'), first);
  assert.equal(JSON.parse(values.get('sf.save.index')).auto._recoveryCard.credits, 200);
});

test('a write outside the save owner still triggers one scan, including when a local save follows it', async (t) => {
  const { owner, storage, reads } = harness(t);
  assert.deepEqual(owner.listSlots(), {});
  storage.setItem('sf.save.from-another-tab', legacy);
  assert.equal(owner.save('quick'), true);

  reads.length = 0;
  owner.listSlotsIndexCards();
  await owner._slotIndexValidationInFlight?.promise;
  assert.deepEqual(Object.keys(owner.listSlotsIndexCards()).sort(), ['from-another-tab', 'quick']);
  const blobs = reads.filter(key => key.startsWith('sf.save.') && key !== 'sf.save.index');
  assert.deepEqual(blobs.sort(), ['sf.save.from-another-tab', 'sf.save.quick']);
});

test('the title Load button uses the new slot card when shown in the same task as a save', (t) => {
  const { owner, ctx, reads } = harness(t);
  const dom = installDom();
  const previousWindow = globalThis.window;
  globalThis.window = {
    addEventListener() {}, removeEventListener() {}, innerWidth: 1600, innerHeight: 900,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  };
  const create = dom.document.createElement;
  dom.document.createElement = (tag) => {
    const node = create(tag);
    // The title builds its buttons with dataset and queries them by data-action.
    node.dataset = new Proxy({}, {
      set(target, prop, value) {
        target[prop] = value;
        node.attributes['data-' + String(prop).replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase())] = String(value);
        return true;
      },
    });
    node.style.removeProperty = (name) => { delete node.style[name]; };
    node.getClientRects = () => {
      for (let parent = node; parent?.nodeType === 1; parent = parent.parentNode) {
        if (parent.hasAttribute('hidden')) return [];
      }
      return [{}];
    };
    return node;
  };
  dom.document.addEventListener = () => {};
  dom.document.removeEventListener = () => {};
  const facade = createLaneSystemFacade(ctx)('save');
  ctx.registry = { get: (name) => name === 'save' ? facade : null };
  ctx.screenManager = { hasScreen: () => true, syncVisibility() {} };
  const root = dom.document.createElement('div');
  dom.document.body.appendChild(root);
  const screen = Object.create(mainMenuScreen);
  t.after(() => {
    screen.dispose();
    dom.restore();
    globalThis.window = previousWindow;
  });
  screen.mount(root, ctx);
  const load = root.querySelector('[data-action="load"]');
  assert.equal(load.getAttribute('aria-disabled'), 'true');

  assert.equal(owner.save('quick'), true);
  reads.length = 0;
  screen.onShow(ctx);
  assert.equal(load.getAttribute('aria-disabled'), null);
  assert.equal(screen._latestSave.slot, 'quick');
  assert.ok(reads.every(key => key === 'sf.save.index'), 'the default title facade only needs the index');
});
