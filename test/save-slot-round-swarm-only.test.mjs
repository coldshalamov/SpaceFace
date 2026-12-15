import test from 'node:test';
import assert from 'node:assert/strict';

import { createRunState } from '../src/core/runState.js';
import { createSimulation } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createPresentationRegistry } from '../src/runtime/presentationRegistry.js';
import { save } from '../src/save/saveSystem.js';
import { registerLaneRpcHandler } from '../src/core/simLaneCommands.js';
import { listCampaignSlots } from '../src/save/saveSlots.js';
import { campaignHost, campaignStore } from './helpers/campaignStore.mjs';
import { latestContinueSave, mainMenuScreen } from '../src/ui/screens/mainMenu.js';
import { slotRowSubLine, slotSummaryLines } from '../src/ui/screens/saveLoad.js';

async function campaign(t) {
  const { store } = await campaignStore(t);
  const sim = createSimulation({ seed: 47, systems: [save], helpers: { saveFileStore: store } });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_helios_prime';
  state.meta.playtimeS = 900;
  state.player.credits = 4200;
  state.playerId = sim.spawn({ type: 'ship', defId: 'ship_kestrel', pos: { x: 10, z: 20 } }).id;
  return { state, store, writer: sim.registry.get('save') };
}

function assertAdventureLines(slots, campaignId) {
  const latest = latestContinueSave(slots);
  assert.equal(latest?.slot, campaignId + ':quick');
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

test('Adventure writes no round and Continue and Load omit it', async t => {
  const { state, store, writer } = await campaign(t);
  assert.deepEqual(state.run, createRunState());
  assert.equal(await writer.saveAsync('quick'), true);
  const [id] = await store.campaignIds();
  const { header, payload } = await store.campaign(id).read('quick');
  const env = JSON.parse(new TextDecoder().decode(payload));
  assert.equal(header.card.summary.round, null);
  assert.equal(env.summary.round, null);
  assert.equal(Object.hasOwn(env.data, 'run'), false);
  assertAdventureLines(await writer.listSlots(), id);
});

test('cold title and live presentation read old Round 1 as Adventure and reject positive Swarm evidence', async t => {
  const { h, save, store } = await campaignHost(t);
  h.state.meta.playtimeS = 900;
  h.state.player.credits = 4200;
  assert.ok(await save.saveAsync('quick'));
  const [id] = await store.campaignIds();
  const handle = store.campaign(id);
  const { header, payload } = await handle.read('quick');
  // Older Adventure headers stamped Round 1 even for flights with no run.
  header.card.round = header.card.summary.round = 1;
  header.generation++;
  await handle.write('quick', header, payload);
  header.card.round = header.card.summary.round = 2;
  header.savedAt = new Date(Date.parse(header.savedAt) + 1000).toISOString();
  await handle.write('auto', header, payload);
  const page = createPresentationRegistry({ state: createGameState(47), bus: createBus(), helpers: {} });
  t.after(registerLaneRpcHandler('saveList', h.host.rpcHandlers.get('saveList')));
  for (const cards of [await listCampaignSlots(store), await page.get('save').listSlots()]) {
    assertAdventureLines(cards, id);
    assert.equal(cards[id + ':auto'].reason, 'swarm_run');
  }
  assert.equal((await handle.read('quick')).header.card.round, 1, 'reading leaves the file intact');
});

test('only a live Swarm run reports a round and it cannot overwrite a campaign', async t => {
  const { state, store, writer } = await campaign(t);
  assert.equal(await writer.saveAsync('quick'), true);
  const [id] = await store.campaignIds();
  const handle = store.campaign(id);
  const before = await handle.raw('quick');
  state.run = createRunState({ kind: 'survival' });
  assert.equal(writer.serialize('quick').summary.round, null);
  state.run.phase = 'active';
  state.run.wave = 2;
  assert.equal(writer.serialize('quick').summary.round, 3);
  assert.equal(await writer.saveAsync('quick'), false);
  assert.deepEqual(await handle.raw('quick'), before);
  state.run = createRunState({ kind: 'lab' });
  state.run.phase = 'active';
  assert.equal(writer.serialize('quick').summary.round, null);
});
