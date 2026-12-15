import test from 'node:test';
import assert from 'node:assert/strict';
import { saveSlotIntent } from '../src/ui/screens/saveLoad.js';
import { SLOT_THUMB_MAX_BYTES } from '../src/save/slotStill.js';
import { flattenEventPayload } from '../src/sim/runtime/simEventBridge.js';
import { campaignFlight } from './helpers/campaignStore.mjs';

class Canvas {
  toDataURL() { return 'data:image/png;base64,' + 'A'.repeat(48000); }
}

test('public slot intent bounds its canvas still before forwarding and native save completion', async t => {
  const source = new Canvas();
  const png = source.toDataURL();
  assert.equal(typeof flattenEventPayload({ slot: 'quick', thumbnail: png, thumbnailSource: source }), 'symbol',
    'the old screen payload loses the entire save intent at the real worker boundary');
  const priorDocument = globalThis.document;
  const { save: owner, bus, state } = await campaignFlight(t);
  let drawn = null;
  const bounded = 'data:image/jpeg;base64,' + 'A'.repeat(128);
  globalThis.document = { createElement(type) {
    assert.equal(type, 'canvas');
    return { getContext: () => ({ drawImage(...args) { drawn = args; } }),
      toDataURL: () => bounded };
  } };
  try {
    const intent = saveSlotIntent('quick', { label: 'Helios route', thumbnail: png, thumbnailSource: source });
    assert.deepEqual(drawn, [source, 0, 0, 160, 90]);
    assert.deepEqual(intent, { slot: 'quick', label: 'Helios route', thumbnail: bounded });
    assert(!('thumbnailSource' in intent));
    assert(bounded.length < SLOT_THUMB_MAX_BYTES);
    const wire = flattenEventPayload(intent);
    assert.notEqual(typeof wire, 'symbol');
    assert.deepEqual(structuredClone(wire), wire);

    state.mode = 'paused';
    state.player.credits = 4242;
    const completed = [];
    bus.on('save:completed', payload => completed.push(payload));
    bus.emit('game:save', wire);
    assert.equal(completed.length, 0, 'a sent command is not a durable completion receipt');
    assert.equal(await owner._activePacedSave.promise, true);
    assert.equal(completed.length, 1);
    assert.equal(completed[0].ok, true);
    assert.equal(completed[0].reason, 'manual');
    const envelope = JSON.parse(await owner.exportSlotAsync('quick'));
    assert.equal(envelope.label, 'Helios route');
    assert.equal(envelope.thumbnail, bounded);
    assert.equal(envelope.data.player.credits, 4242);
    assert.equal(state.save.currentSlot, 'quick');
  } finally {
    if (priorDocument === undefined) delete globalThis.document; else globalThis.document = priorDocument;
  }
});

test('optional or unusable thumbnails cannot block the public save intent', () => {
  assert.deepEqual(saveSlotIntent('quick', { label: '' }), { slot: 'quick', label: '' });
  const intent = saveSlotIntent('2', { thumbnail: 'data:image/png;base64,' + 'A'.repeat(48000),
    thumbnailSource: new Canvas() });
  assert.deepEqual(intent, { slot: '2', label: undefined, thumbnail: null });
  assert.notEqual(typeof flattenEventPayload(intent), 'symbol');
});
