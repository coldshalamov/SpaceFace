import assert from 'node:assert/strict';
import test from 'node:test';
import { campaignFlight } from './helpers/campaignStore.mjs';
import { createSaveFileStore } from '../src/save/store/saveFileStore.js';
import { SAVE_WORKER_SOURCE } from './helpers/save-worker-bundle.mjs';
import { encodeSavePayloadFinal, SAVE_WRITE_MAX_BYTES } from '../src/save/saveWorker.js';

const input = {
  descriptor: { fmt: 'spaceface-save', version: 1 },
  data: { entities: { player: { type: 'ship' } }, name: '界'.repeat(SAVE_WRITE_MAX_BYTES / 3) },
};
const self = { addEventListener() {}, postMessage() {} };
const workerEncode = Function('self', SAVE_WORKER_SOURCE + '\nreturn encodeSavePayloadFinal;')(self);

for (const [name, encode] of [['module', encodeSavePayloadFinal], ['browser bundled worker', workerEncode]]) {
  test(`${name}: oversized Unicode saves are refused before creating an unreadable generation`, async () => {
    assert.ok(JSON.stringify(input).length < SAVE_WRITE_MAX_BYTES);
    const result = await encode(input);
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'save_size_limit');
  });
}

test('manual save applies the same UTF-8 byte ceiling before touching either stored generation', async t => {
  const { save, request, events, state } = await campaignFlight(t);
  assert.ok(await save.saveAsync('unicode'));
  assert.ok(await save.saveAsync('unicode'));
  let writes = 0;
  save.helpers.saveFileStore = createSaveFileStore(op => {
    if (op.op === 'write') writes++;
    return request(op);
  });
  state.player.moduleInventory = [{ defId: 'module_shield_booster_s', instanceId: input.data.name }];
  assert.equal(await save.saveAsync('unicode'), false);
  assert.equal(events.find(e => e.name === 'save:error').payload.reason, 'save_size_limit');
  assert.equal(writes, 0);
});
