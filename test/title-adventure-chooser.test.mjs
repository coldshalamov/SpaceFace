import assert from 'node:assert/strict';
import test from 'node:test';
import { installDom } from './helpers/mini-dom.mjs';
import { createSimulation } from '../src/core/sim.js';
import { save } from '../src/save/saveSystem.js';
import { campaignStore } from './helpers/campaignStore.mjs';
import { mainMenuScreen } from '../src/ui/screens/mainMenu.js';

test('a real saved adventure reaches the title chooser, and the door never starts flight', async (t) => {
  const priorStorage = globalThis.localStorage, priorWindow = globalThis.window;
  const bytes = new Map();
  globalThis.localStorage = { get length() { return bytes.size; }, key: i => [...bytes.keys()][i] ?? null,
    getItem: k => bytes.get(k) ?? null, setItem: (k, v) => bytes.set(k, String(v)), removeItem: k => bytes.delete(k) };
  const sim = createSimulation({ seed: 4242, systems: [save], updateOrder: [] });
  sim.state.mode = 'flight';
  sim.state.playerId = sim.spawn({ type: 'ship', hull: 100, radius: 8, pos: { x: 0, z: 0 } }).id;
  sim.state.meta.playtimeS = 1;
  const saveSystem = sim.registry.get('save');
  // f736857731 (SAVE-S2): slot cards read through the campaign-storage lane, so
  // wire the disk store the other save tests use before saving/listing.
  const disk = await campaignStore(t);
  saveSystem.helpers.saveFileStore = disk.store;
  // saveAsync's promise is exposed so tests can await the campaign-lane write.
  assert.equal(await saveSystem.saveAsync('quick'), true);
  const cards = await saveSystem.listSlots();
  assert.ok(Object.keys(cards).some((k) => k.endsWith(':quick')), 'the quick slot lands in the campaign store');
  const dom = installDom();
  const create = dom.document.createElement;
  dom.document.createElement = tag => {
    const node = create(tag);
    node.dataset = new Proxy({}, { set(target, key, value) { target[key] = value; node.attributes['data-' + String(key).replace(/[A-Z]/g, c => '-' + c.toLowerCase())] = String(value); return true; } });
    node.style.removeProperty = () => {};
    node.getClientRects = () => [{}];
    return node;
  };
  globalThis.window = { addEventListener() {}, removeEventListener() {}, innerWidth: 1600, innerHeight: 900, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) };
  dom.document.addEventListener = () => {};
  dom.document.removeEventListener = () => {};
  const events = [], pushed = [];
  const ctx = { state: { mode: 'menu', settings: {} }, registry: { get: name => name === 'save' ? saveSystem : null },
    screenManager: { hasScreen: () => true, pushScreen: id => pushed.push(id), syncVisibility() {} },
    bus: { emit: (name, payload) => events.push([name, payload]), on: () => () => {} } };
  let chooser;
  const priorConfirm = mainMenuScreen._confirm;
  mainMenuScreen._confirm = opts => { chooser = opts; return Promise.resolve(null); };
  t.after(() => { mainMenuScreen.onHide(); mainMenuScreen.dispose(); mainMenuScreen._confirm = priorConfirm; dom.restore(); sim.dispose(); globalThis.window = priorWindow; globalThis.localStorage = priorStorage; });
  const root = dom.document.createElement('div'); dom.document.body.appendChild(root);
  mainMenuScreen.mount(root, ctx); mainMenuScreen.onShow(ctx);
  root.querySelector('[data-action="newGame"]').click();
  // f736857731 (SAVE-S2): the door waits for the campaign read (refs.read) before
  // picking, so the chooser opens on a later microtask, not synchronously. On a
  // slow runner that read takes longer than twenty empty turns, so wait on a
  // real deadline instead of a count.
  for (const stop = performance.now() + 10_000; !chooser && performance.now() < stop;)
    await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(chooser, 'the Adventure door opens the chooser');
  assert.deepEqual(chooser.choices.map(c => c.value), ['continue', 'newGame', 'load']);
  assert.match(chooser.choices[0].label, /^Continue — .*quick/i);
  assert.equal(events.some(([name]) => name === 'game:load' || name === 'game:new'), false);
  assert.deepEqual(pushed, []);
});
