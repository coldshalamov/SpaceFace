// A checkpoint queued before a handover belongs to the old run: draining it after the handover
// must not overwrite the new run's exit save or any other slot.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { makeEntity } from '../src/core/entity.js';
import { save } from '../src/save/saveSystem.js';
import { campaignStore } from './helpers/campaignStore.mjs';

function flightState(credits = 4242) {
  const state = createGameState(4242);
  state.mode = 'flight';
  state.simTime = 900;
  state.meta.playtimeS = 900;
  state.world.currentSectorId = 'sector_helios_prime';
  state.economy.credits = credits;
  state.player.credits = credits;
  const player = {
    id: 1, alive: true, type: 'ship', team: 0, factionId: 'faction_free',
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
    radius: 9, mass: 18, hull: 100, hullMax: 100,
    flags: { isPlayer: true }, data: { defId: 'ship_kestrel' },
  };
  state.playerId = player.id;
  state.entities.set(player.id, player);
  state.entityList.push(player);
  for (const key of ['claims', 'aceMemory', 'lossLedger', 'aftermathWrecks', 'fieldDepletion',
    'livingPoiBehaviors', 'signalInvestigation', 'recoveryEncounters', 'regionalEcology']) {
    state[key] = { history: [] };
  }
  state.careers.origins = { history: [] };
  state.careers.ladders = { history: [] };
  return state;
}

async function harness(t) {
  const disk = await campaignStore(t);
  const state = flightState();
  const bus = createBus();
  const instance = Object.create(save);
  instance.init({ state, bus, helpers: {
    saveFileStore: disk.store,
    getEntity: id => state.entities.get(id),
    player: () => state.entities.get(state.playerId),
    spawnEntity(spec) {
      const body = makeEntity({ ...spec, id: state.nextEntityId++ });
      state.entities.set(body.id, body);
      state.entityList.push(body);
      return body;
    },
  }, registry: { get() { return null; } } });
  const queue = [];
  instance._scheduleAutosaveWork = (callback) => { queue.push(callback); return queue.length; };
  const write = async (slot, options) => assert.equal(await instance.saveAsync(slot, options), true);
  const slots = async (campaignId) => (await disk.store.campaign(campaignId).list()).map(row => row.slot).sort();
  const stored = async (campaignId, slot) => Buffer.from(
    (await disk.store.campaign(campaignId).read(slot)).payload).toString('utf8');
  return { state, bus, instance, queue, write, slots, stored };
}

test('a queued pre-handover checkpoint cannot overwrite the new run exit save', async t => {
  const h = await harness(t);
  const { state, bus, instance, queue } = h;

  await h.write('keep', { reason: 'seed' });
  const oldCampaign = instance._campaignId;
  const keepBytes = await h.stored(oldCampaign, 'keep');
  assert.equal(instance.requestAutosave('handover', { force: true }), true);
  assert.equal(queue.length, 1, 'the checkpoint really is waiting');

  bus.emit('game:new', {});
  bus.emit('game:newGame', {});
  bus.emit('game:started', {});
  state.player.credits = state.economy.credits = 7777;
  await h.write('auto', { reason: 'exit' });
  const newCampaign = instance._campaignId;
  assert.notEqual(newCampaign, oldCampaign);
  const autoBytes = await h.stored(newCampaign, 'auto');

  for (const run of queue.splice(0)) await run();
  assert.equal(queue.length, 0, 'the queued callbacks settle');
  assert.equal(await h.stored(newCampaign, 'auto'), autoBytes, 'stale checkpoint kept its hands off the exit save');
  assert.deepEqual(await h.slots(oldCampaign), ['keep'], 'and wrote nothing into the old run');
  assert.equal(await h.stored(oldCampaign, 'keep'), keepBytes);
});

// The control for the case above: the same wait with no handover does write.
test('a queued checkpoint with no handover reaches the auto slot', async t => {
  const h = await harness(t);
  const { instance, queue } = h;
  await h.write('keep', { reason: 'seed' });
  assert.equal(instance.requestAutosave('handover', { force: true }), true);
  // Capture and write are two hops; the bound stops a calm-gate retry from looping here.
  for (let hop = 0; hop < 4 && queue.length; hop++) for (const run of queue.splice(0)) await run();
  assert.equal(queue.length, 0, 'the checkpoint finishes without retrying');
  assert.deepEqual(await h.slots(instance._campaignId), ['auto', 'keep']);
});

// Writes and reads share one queue in the order they were pressed, so a write accepted before Load
// lands first, in its own slot, and Load still reads the career the player picked.
test('manual load during a pending write leaves the player in the career they picked', async t => {
  const h = await harness(t);
  const { state, instance } = h;
  await h.write('keep');
  const campaign = instance._campaignId;
  const keepBytes = await h.stored(campaign, 'keep');
  state.mode = 'paused';
  state.player.credits = state.economy.credits = 12;
  const writing = instance.saveAsync('auto', { reason: 'exit' });
  assert.equal(await instance.load('keep'), true);
  assert.equal(await writing, true);
  assert.equal(JSON.parse(await h.stored(campaign, 'auto')).data.player.credits, 12, 'the accepted write kept its own slot');
  assert.equal(await h.stored(campaign, 'keep'), keepBytes);
  assert.equal(state.player.credits, 4242);
});
