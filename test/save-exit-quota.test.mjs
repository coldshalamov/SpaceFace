import assert from 'node:assert/strict';
import test from 'node:test';
import { campaignFlight } from './helpers/campaignStore.mjs';
import { createSaveFileStore } from '../src/save/store/saveFileStore.js';
import { isGzippedSaveText, decodeSaveEnvelopeText } from '../src/save/saveWorker.js';

async function largeFlight(t) {
  const h = await campaignFlight(t);
  const history = Array.from({ length: 3000 }, (_, i) => ({ id: 'event-' + i, detail: 'ore recovered from asteroid field; '.repeat(20) }));
  const registry = h.save.registry;
  h.save.registry = { get: id => id === 'world' ? { serialize: () => ({ currentSectorId: h.state.world.currentSectorId, history }) } : registry.get(id) };
  return h;
}

test('an exit save fits beside a large Quick and preserves every saved fact', async t => {
  const { save, state, store } = await largeFlight(t);
  assert.ok(await save.saveAsync('quick'));
  const quick = await save.exportBrokenSlot('quick');
  state.player.credits = 18181;
  assert.ok(await save.requestExitAutosave({ paced: true }));
  assert.deepEqual(await save.exportBrokenSlot('quick'), quick);
  const [id] = await store.campaignIds();
  const raw = new TextDecoder().decode((await store.campaign(id).read('auto')).payload);
  assert.equal(isGzippedSaveText(raw), false, 'SFS stores a canonical envelope');
  const decoded = await decodeSaveEnvelopeText(raw);
  assert.ok(decoded.ok);
  assert.ok(decoded.text.length > 2_000_000);
  const { data } = JSON.parse(await save.exportSlotAsync('auto'));
  assert.equal(data.player.credits, 18181);
  assert.equal(data.world.history.length, 3000);
  assert.equal(data.world.history[2999].id, 'event-2999');
});

test('exit to menu saves once and a resumed flight gets a new shell exit', async t => {
  const { save, state, events, bus } = await campaignFlight(t);
  const done = new Promise(resolve => bus.on('save:completed', resolve));
  bus.emit('game:exitToMenu', { source: 'pause' });
  await done;
  state.mode = 'menu';
  assert.ok((await save.prepareForQuit()).ok);
  assert.equal(events.filter(e => e.name === 'save:completed').length, 1);
  state.mode = 'flight';
  state.player.credits = 1234;
  assert.ok((await save.prepareForQuit()).ok);
  assert.equal(events.filter(e => e.name === 'save:completed').length, 2);
  assert.equal(JSON.parse(await save.exportSlotAsync('auto-2')).data.player.credits, 1234);
});

test('total storage rejection blocks quit and leaves the previous loadable primary intact', async t => {
  const { save, request, state } = await campaignFlight(t);
  assert.ok(await save.saveAsync('quick'));
  const quick = await save.exportBrokenSlot('quick');
  save.helpers.saveFileStore = createSaveFileStore(op => {
    if (op.op === 'write') throw new Error('quota exceeded');
    return request(op);
  });
  state.player.credits = 1;
  assert.equal(await save.saveAsync('quick'), false);
  assert.equal((await save.prepareForQuit()).ok, false);
  assert.deepEqual(await save.exportBrokenSlot('quick'), quick);
  assert.ok(await save.load('quick'));
  assert.equal(state.player.credits, 2000);
});

test('a platform without DecompressionStream refuses an unverifiable exit and retains Quick', async t => {
  const { save } = await largeFlight(t);
  assert.ok(await save.saveAsync('quick'));
  const previous = await save.exportBrokenSlot('quick');
  const stream = globalThis.DecompressionStream;
  try {
    globalThis.DecompressionStream = undefined;
    assert.equal(await save.requestExitAutosave({ paced: true }), false);
  } finally { globalThis.DecompressionStream = stream; }
  assert.equal(await save.exportBrokenSlot('auto'), null);
  assert.deepEqual(await save.exportBrokenSlot('quick'), previous);
});
