import assert from 'node:assert/strict';
import test from 'node:test';
import { campaignFlight } from './helpers/campaignStore.mjs';
import { selectLatestOccupiedSlot } from '../src/save/saveSystem.js';
import { mainMenuScreen } from '../src/ui/screens/mainMenu.js';
import { installDom } from './helpers/mini-dom.mjs';

test('autosave publishes its current card while Quick retains its previous generation', async t => {
  const { state, save, store, bus } = await campaignFlight(t);
  state.player.credits = 100;
  assert.ok(await save.saveAsync('quick', { label: 'First watch' }));
  state.player.credits = 200;
  assert.ok(await save.saveAsync('quick'));
  state.player.credits = 300;
  const done = new Promise(resolve => bus.on('save:completed', resolve));
  assert.ok(save.requestAutosave('dock', { force: true }));
  await done;
  const [id] = await store.campaignIds();
  const cards = await save.listSlots();
  assert.equal(cards[id + ':auto'].credits, 300);
  assert.equal(cards[id + ':quick'].credits, 200);
  assert.equal((await save.slotCardData('auto')).player.credits, 300);
  assert.equal((await save.slotCardData('quick', true)).player.credits, 100);
  assert.equal(selectLatestOccupiedSlot(cards), id + ':auto');
});

test('a campaign written elsewhere stays visible after a local save', async t => {
  const { save, seed } = await campaignFlight(t);
  assert.deepEqual(await save.listSlots(), {});
  const env = save.serialize();
  await seed('external', 'quick', env);
  assert.ok(await save.saveAsync('quick'));
  const cards = await save.listSlots();
  assert.ok(cards['external:quick']);
  assert.equal(Object.keys(cards).length, 2);
});

test('the title Load button picks up the completed campaign when shown again', async t => {
  const { save: owner, store, state, bus } = await campaignFlight(t);
  const ctx = { state, bus };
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
  let reading;
  const facade = { listSlots: () => (reading = owner.listSlots()) };
  ctx.registry = { get: name => name === 'save' ? facade : null };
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

  assert.ok(await owner.saveAsync('quick'));
  screen.onShow(ctx);
  await Promise.resolve();
  await reading;
  await new Promise(setImmediate);
  assert.equal(load.getAttribute('aria-disabled'), null);
  assert.equal(screen._latestSave.slot, (await store.campaignIds())[0] + ':quick');
});
