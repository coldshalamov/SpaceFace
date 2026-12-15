import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { campaignFlight, campaignHost } from './helpers/campaignStore.mjs';

test('worker autosave publishes one campaign file without reading other bodies', async t => {
  const { save, calls, h } = await campaignHost(t);
  assert.ok(await save.saveAsync('quick'));
  calls.length = 0;
  const receipt = new Promise((resolve, reject) => {
    h.bus.on('save:completed', resolve);
    h.bus.on('save:error', event => reject(new Error(event.reason)));
  });
  assert.ok(save.requestAutosave('dock', { force: true }));
  const saved = await receipt;
  assert.equal(saved.fileSlot, 'auto');
  assert.deepEqual(calls.filter(op => op.op === 'write').map(op => op.slot), ['auto']);
  assert.equal(calls.filter(op => op.op === 'read').length, 0);
  const cards = await save.listSlots();
  assert.equal(cards[saved.campaignId + ':auto'].savedAt, saved.savedAt);
  assert.ok(cards[saved.campaignId + ':quick']);
});

test('a gzip import becomes the exact recovery generation after a direct overwrite', async t => {
  const { save, state, store } = await campaignFlight(t);
  const env = save.serialize('quick');
  const json = JSON.stringify({ fmt: 'spaceface-save-gz', gz: 1, version: env.version,
    payload: gzipSync(JSON.stringify(env)).toString('base64') });
  assert.ok(await save.importString(json, 'quick'));
  const [id] = await store.campaignIds();
  const file = store.campaign(id);
  const previous = await file.read('quick');
  state.player.credits = 3300;
  assert.ok(await save.saveAsync('quick'));
  assert.deepEqual((await file.readBackup('quick')).payload, previous.payload);
  assert.equal((await save.slotCardData('quick', true)).player.credits, env.data.player.credits);
  assert.equal((await save.slotCardData('quick')).player.credits, 3300);
});

test('the worker preserves serialized player key order across a large inventory', async t => {
  const { save, h } = await campaignHost(t);
  h.state.player.moduleInventory = Array.from({ length: 300 }, (_, i) => ({
    instanceId: 'module-' + i,
    defId: i % 2 ? 'weapon_pulse_laser' : 'module_shield_booster_s',
  }));
  const player = save.serialize('quick').data.player;
  assert.ok(await save.saveAsync('quick'));
  const stored = JSON.parse(await save.exportSlotAsync('quick')).data.player;
  assert.equal(JSON.stringify(stored), JSON.stringify(player));
  assert.deepEqual(Object.keys(stored), Object.keys(player));
  assert.equal(stored.moduleInventory.length, 300);
  assert.equal(stored.ownedShips.length, 1);
});

test('a superseded receipt does not clear the live writer\'s pending marker', async t => {
  const { state, save } = await campaignFlight(t);
  // The dead autosave's superseded receipt races the superseding paced save that
  // just re-pended the same slot — clearing here would tell the UI "no write
  // pending" while a write is still in flight.
  state.save.pendingWrite = { slot: 'auto', trigger: 'exit', autosave: false, at: 1, simTime: 1 };
  save._noteWriteOutcome('auto', { slot: 'auto', ok: false, failure: 'superseded' });
  assert.equal(state.save.pendingWrite && state.save.pendingWrite.slot, 'auto',
    'the live writer\'s pending row survives the dead writer\'s receipt');
  assert.equal(state.save.lastWriteFailure, null,
    'a cancellation must not stamp a failure row');

  // …while a real failure on the same slot still settles the marker and ledger.
  save._noteWriteOutcome('auto', { slot: 'auto', ok: false, failure: 'quota', trigger: 'x', autosave: true });
  assert.equal(state.save.pendingWrite, null);
  assert.equal(state.save.lastWriteFailure.reason, 'quota');
  assert.equal(state.save.consecutiveWriteFailures, 1);

});
