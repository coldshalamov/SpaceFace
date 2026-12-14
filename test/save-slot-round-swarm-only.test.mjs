import test from 'node:test';
import assert from 'node:assert/strict';

import { createRunState } from '../src/core/runState.js';
import { createSimulation } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createPresentationRegistry } from '../src/runtime/presentationRegistry.js';
import { save } from '../src/save/saveSystem.js';
import { createCampaignSlotReader } from '../src/save/saveSlotIdentity.js';
import STORAGE_KEYS from '../src/save/storageKeys.json' with { type: 'json' };
import { latestContinueSave, mainMenuScreen } from '../src/ui/screens/mainMenu.js';
import { slotRowSubLine, slotSummaryLines } from '../src/ui/screens/saveLoad.js';

function campaign(t) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const items = new Map();
  const storage = {
    get length() { return items.size; },
    key(i) { return [...items.keys()][i] ?? null; },
    getItem(key) { return items.get(key) ?? null; },
    setItem(key, value) { items.set(key, String(value)); },
    removeItem(key) { items.delete(key); },
  };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  });
  const sim = createSimulation({ seed: 47, systems: [save] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_helios_prime';
  state.meta.playtimeS = 900;
  state.player.credits = 4200;
  state.playerId = sim.spawn({ type: 'ship', defId: 'ship_kestrel', pos: { x: 10, z: 20 } }).id;
  return { state, storage, writer: sim.registry.get('save') };
}

function assertAdventureLines(slots) {
  const latest = latestContinueSave(slots);
  assert.equal(latest?.slot, 'quick');
  const card = latest.meta;
  assert.equal(card.summary.round, null);
  assert.equal(card.round, null);
  // The Adventure door builds its Continue text inside _pick. Capture the choices
  // at the dialog boundary so the test uses the title's own line formatter.
  let line;
  mainMenuScreen._pick.call({
    _render() { this._latestSave = latest; },
    async _confirm({ choices }) { line = choices.find(c => c.value === 'continue').label; },
  }, {}, 'adventure');
  assert.match(line, /Continue .*15m played.*4,200 cr/);
  assert.doesNotMatch(line, /Round/);
  assert.match(slotRowSubLine(card), /Adventure/);
  assert.doesNotMatch(slotRowSubLine(card), /Round/);
  assert.doesNotMatch(slotSummaryLines(card).detail, /Round/);
}

test('Adventure writes no round and Continue and Load omit it', (t) => {
  const { state, storage, writer } = campaign(t);
  assert.deepEqual(state.run, createRunState());
  assert.equal(writer.save('quick'), true);
  const env = JSON.parse(storage.getItem('sf.save.quick'));
  assert.equal(env.summary.round, null);
  assert.equal(Object.hasOwn(env.data, 'run'), false);
  assertAdventureLines(writer.listSlots());
});

test('an old Round 1 stamp cannot invent a round on either campaign card path', (t) => {
  const { storage, writer } = campaign(t);
  const env = writer.serialize('quick');
  env.summary.round = 1;
  storage.setItem('sf.save.quick', JSON.stringify(env));
  assertAdventureLines(writer.listSlots());
  // An index update without the file body derives its card from the live run.
  const live = writer._updateIndex('quick', { ...env, data: null });
  assertAdventureLines({ quick: live.card });
});

test('the title and Load ignore a cached Adventure round before and after worker validation', (t) => {
  const { storage, writer } = campaign(t);
  assert.equal(writer.save('quick'), true);
  // An existing installation can have a hash-matching index from the old writer.
  const index = JSON.parse(storage.getItem(STORAGE_KEYS.indexKey));
  index.quick.round = index.quick.summary.round = 1;
  storage.setItem(STORAGE_KEYS.indexKey, JSON.stringify(index));
  const title = createCampaignSlotReader(key => storage.getItem(key));
  assert.equal(title.validatedSlotCards(), null);
  assertAdventureLines(title.index);
  const bus = createBus();
  const page = createPresentationRegistry({ state: createGameState(47), bus, helpers: {} });
  const reader = page.get('save');
  assertAdventureLines(reader.index);
  const slots = writer.listSlots();
  bus.emit('save:slotsValidated', { slots });
  assertAdventureLines(reader.validatedSlotCards());
  assert.equal(JSON.parse(storage.getItem(STORAGE_KEYS.indexKey)).quick.round, 1);
});

test('only a live Swarm run reports a round and it cannot overwrite a campaign', (t) => {
  const { state, writer } = campaign(t);
  state.run = createRunState({ kind: 'survival' });
  assert.equal(writer.serialize('quick').summary.round, null);
  state.run.phase = 'active';
  state.run.wave = 2;
  assert.equal(writer.serialize('quick').summary.round, 3);
  assert.equal(writer.save('quick'), false);
  state.run = createRunState({ kind: 'lab' });
  state.run.phase = 'active';
  assert.equal(writer.serialize('quick').summary.round, null);
});
