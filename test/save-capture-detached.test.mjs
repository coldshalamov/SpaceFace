import test from 'node:test';
import assert from 'node:assert/strict';
import { campaignFlight, campaignHost } from './helpers/campaignStore.mjs';
import { checkpointFlight, takeCheckpointTow } from './helpers/checkpoint-flight.mjs';
import { assertSaveCaptureDetached } from '../src/save/saveSystem.js';
import { encodeSavePayload } from '../src/save/saveWorker.js';
import { registerSaveSection } from '../src/save/registry.js';
import { ships } from '../src/systems/ships.js';

test('a command-only F5 and quit share one projection and drain both slots before closing', async t => {
  const { h, save } = await campaignHost(t);
  const completed = [];
  h.bus.on('save:completed', event => completed.push(event.slot));
  const quit = Promise.withResolvers();
  h.bus.on('save:durabilitySettled', receipt => quit.resolve(receipt));
  let reads = 0;
  t.after(registerSaveSection({
    key: 'boundarySample', scope: 'slot', version: 1,
    capture: (_, state) => ({ tick: state.tick, read: ++reads }), restore() {},
  }, { owner: save }));
  const quick = { kind: 'busEmit', emit: 'game:save', payload: { slot: 'quick' } };
  await h.send(0, quick, { kind: 'rpc', id: 'quit', op: 'savePrepareQuit', args: { token: 9 } });
  assert.equal((await quit.promise).ok, true);
  assert.equal(save._capturePins.size, 0, 'both writes released the shared projection');
  assert.deepEqual(completed, ['quick', 'auto']);
  assert.equal(reads, 1);
  for (const slot of completed) {
    const stored = JSON.parse(await save.exportSlotAsync(slot));
    assert.deepEqual(stored.data.boundarySample, { tick: h.state.tick, read: 1 });
  }
  await h.send(0, quick, { kind: 'rpc', id: 'erase', op: 'saveDelete', args: { allAdventure: true } });
  assert.equal(reads, 1, 'an erased campaign cannot return at the end of the turn');
  assert.deepEqual(await save.listSlots(), {});
});

test('deleting an autosave cancels an undispatched snapshot and preserves dirty facts', async t => {
  const { save, events } = await campaignFlight(t);
  assert.equal(await save.saveAsync('auto'), true);
  events.length = 0;
  save.recordDirty(4, { reason: 'inventory' });
  const tasks = [];
  save._scheduleAutosaveWork = callback => tasks.push(callback);
  assert.equal(save.requestAutosave('interval', { force: true }), true);
  tasks.shift()();
  assert.equal(save._autosaveInFlight, true);
  assert.equal(await save.deleteSlot('auto'), true);
  assert.equal(save._capturePins.size, 0);
  await tasks.shift()();
  assert.equal(save._autosaveInFlight, false);
  assert.equal(save._dirtyJournal.pending, 1);
  assert.deepEqual(await save.listSlots(), {});
  assert.ok(!events.some(e => e.name === 'save:completed'));
});

test('Quick captures a moving ship and its tow before the first yield', async t => {
  const flight = await campaignFlight(t);
  const { save, state } = flight;
  const tow = takeCheckpointTow(flight);
  const player = state.entities.get(state.playerId);
  const data = save.serializeData();
  assertSaveCaptureDetached(state, data);
  assert.throws(() => assertSaveCaptureDetached(state, { player }), /Live save section: player/);
  const original = encodeSavePayload({ data });
  const gate = Promise.withResolvers();
  const dispatch = save._writeSnapshot;
  save._writeSnapshot = async function (...args) {
    await gate.promise;
    return dispatch.apply(this, args);
  };
  const writing = save.saveAsync('quick');
  assert.equal(save._capturePins.size, 1);
  player.pos.x += 480;
  player.hull -= 20;
  tow.title = 'Changed after capture';
  state.player.cargo.capMass += 40;
  assert.deepEqual(encodeSavePayload({ data }), original);
  gate.resolve();
  assert.equal(await writing, true);
  assert.equal(save._capturePins.size, 0);
  assert.equal(flight.events.filter(e => e.name === 'save:completed').length, 1);
  assert.equal(await save.load('quick'), true);
  const restored = state.entities.get(state.playerId);
  assert.equal(restored.pos.x, 50);
  assert.equal(restored.hull, 100);
  assert.notEqual(state.missions.active.find(m => m.id === tow.id).title, tow.title);
});

test('rollback owns its capture while public import still isolates the caller', async t => {
  const { save } = checkpointFlight(t);
  const incoming = save.serialize('quick');
  const imported = save._prepareEnvelope(incoming);
  assert.equal(imported.ok, true, imported.reason);
  assert.notEqual(imported.data, incoming.data);
  const capture = save.serializeData.bind(save);
  let snapshot;
  save.serializeData = () => (snapshot = capture());
  assert.equal(save._captureRollbackSnapshot().data, snapshot);
  assert.equal((await save._captureRollbackSnapshotAsync()).data, snapshot);
});

test('a recovered module shares unchanged provenance and stays usable after rollback', async t => {
  const { save, sim, state } = await campaignFlight(t, [ships]);
  const owner = sim.registry.get('ships');
  const provenance = { source: 'salvage', label: 'Recovered at Ceres' };
  assert.ok(owner.grantModule({ defId: 'mod_engine_ion_m', provenance }));
  const first = save._serializePlayer().moduleInventory[0];
  assert.equal(save._serializePlayer().moduleInventory[0], first);
  assert.ok(Object.isFrozen(first.provenance));
  provenance.label = 'Reappraised at Helios';
  const changed = save._serializePlayer().moduleInventory[0];
  assert.equal(first.provenance.label, 'Recovered at Ceres');
  assert.equal(changed.provenance.label, provenance.label);
  const rollback = save._captureRollbackSnapshot();
  save._restorePlayer(rollback.data.player);
  assert.equal(owner.takeInventoryModuleInstance(first.instanceId).defId, first.defId);
  assert.equal(state.player.moduleInventory.length, 0);
});
