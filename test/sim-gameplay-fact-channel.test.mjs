import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSharedGameplayFactChannel,
  GAMEPLAY_FACT_SLOT_COUNT,
  createGameplayFactReader,
  createGameplayFactWriter,
} from '../src/core/simGameplayFactChannel.js';

test('gameplay fact ring preserves order and reports overwrite loss honestly', () => {
  if (typeof SharedArrayBuffer !== 'function') return;
  const descriptor = createSharedGameplayFactChannel();
  if (!descriptor) return;
  const writer = createGameplayFactWriter(descriptor);
  const reader = createGameplayFactReader(descriptor);
  assert.ok(writer);
  assert.ok(reader);
  for (let i = 1; i <= GAMEPLAY_FACT_SLOT_COUNT + 4; i++) {
    assert.equal(writer.write({ factKind: 'entity:killed', lifecycleGeneration: 1, tick: i, payload: { id: i } }), true);
  }
  const first = reader.read();
  assert.equal(first.length, GAMEPLAY_FACT_SLOT_COUNT);
  assert.equal(first[0].tick, 5);
  assert.equal(first[GAMEPLAY_FACT_SLOT_COUNT - 1].tick, GAMEPLAY_FACT_SLOT_COUNT + 4);
  assert.equal(reader.stats().overwritten, 4);
  writer.write({ factKind: 'entity:killed', lifecycleGeneration: 1, tick: GAMEPLAY_FACT_SLOT_COUNT + 5, payload: { id: GAMEPLAY_FACT_SLOT_COUNT + 5 } });
  const second = reader.read();
  assert.equal(second.length, 1);
  assert.equal(second[0].tick, GAMEPLAY_FACT_SLOT_COUNT + 5);
  assert.equal(second[0].payload.id, GAMEPLAY_FACT_SLOT_COUNT + 5);
});


test('gameplay fact writer degrades when shared memory is unavailable', (t) => {
  const prior = Object.getOwnPropertyDescriptor(globalThis, 'SharedArrayBuffer');
  Object.defineProperty(globalThis, 'SharedArrayBuffer', { configurable: true, writable: true, value: undefined });
  t.after(() => {
    if (prior) Object.defineProperty(globalThis, 'SharedArrayBuffer', prior);
    else delete globalThis.SharedArrayBuffer;
  });
  assert.equal(createGameplayFactWriter(null), null);
  assert.equal(createGameplayFactWriter({ sab: null }), null);
});
