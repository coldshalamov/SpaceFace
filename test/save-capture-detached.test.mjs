import test from 'node:test';
import assert from 'node:assert/strict';
import { campaignFlight } from './helpers/campaignStore.mjs';
import { checkpointFlight, takeCheckpointTow } from './helpers/checkpoint-flight.mjs';
import { assertSaveCaptureDetached } from '../src/save/saveSystem.js';
import { encodeSavePayload } from '../src/save/saveWorker.js';

test('Quick captures a moving ship and its tow before the first yield', async t => {
  const flight = await campaignFlight(t);
  const { save, state } = flight;
  const tow = takeCheckpointTow(flight);
  const player = state.entities.get(state.playerId);
  const data = save.serializeData();
  assertSaveCaptureDetached(state, data);
  assert.throws(() => assertSaveCaptureDetached(state, { player }), /Live save section: player/);
  const original = encodeSavePayload({ data });
  const writing = save.saveAsync('quick');
  player.pos.x += 480;
  player.hull -= 20;
  tow.title = 'Changed after capture';
  state.player.cargo.capMass += 40;
  assert.deepEqual(encodeSavePayload({ data }), original);
  assert.equal(await writing, true);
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
