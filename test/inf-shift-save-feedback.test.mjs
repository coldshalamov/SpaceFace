import test from 'node:test';
import assert from 'node:assert/strict';
import { campaignFlight } from './helpers/campaignStore.mjs';
import { createSaveFileStore } from '../src/save/store/saveFileStore.js';
import { saveErrorText } from '../src/ui/saveFeedback.js';

for (const previous of [true, false]) {
  test('SHIFT-53: staged byte verification only promises a kept save when one exists (' + previous + ')', async t => {
    const { save, request, events } = await campaignFlight(t);
    if (previous) assert.ok(await save.saveAsync('b'));
    const before = previous ? await save.exportBrokenSlot('b') : null;
    save.helpers.saveFileStore = createSaveFileStore(op => request(op.op !== 'write'
      ? op : { ...op, bytes: op.bytes.slice(0, -1) }));
    assert.equal(await save.saveAsync('b'), false);
    const failure = events.find(e => e.name === 'save:error').payload;
    assert.equal(failure.failure, 'write_verify_failed');
    assert.equal(failure.hadPrevious, previous);
    const text = saveErrorText(failure);
    assert.match(text, /Could not verify the Slot b write/);
    assert.equal(text.includes('previous save kept'), previous);
    assert.deepEqual(await save.exportBrokenSlot('b'), before);
  });
}

test('SHIFT-53: the shared gate covers the other previous-save wordings', () => {
  const base = { slot: '2', reason: 'save_failed', trigger: 'manual' };
  assert.match(saveErrorText({ ...base, hadPrevious: true }), /Could not finish saving Slot 2 — previous save kept/);
  assert.equal(saveErrorText({ ...base, hadPrevious: false }), 'Could not finish saving Slot 2');
  // A receipt with no stamp at all (every producer that bypasses the save
  // owner) never promises a kept backup either.
  assert.equal(saveErrorText(base), 'Could not finish saving Slot 2');
});
