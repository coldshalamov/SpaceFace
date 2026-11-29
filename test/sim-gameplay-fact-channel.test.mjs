import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSharedGameplayFactChannel,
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
  for (let i = 1; i <= 20; i++) {
    assert.equal(writer.write({ factKind: 'entity:killed', lifecycleGeneration: 1, tick: i, payload: { id: i } }), true);
  }
  const first = reader.read();
  assert.equal(first.length, 16);
  assert.equal(first[0].tick, 5);
  assert.equal(first[15].tick, 20);
  assert.equal(reader.stats().overwritten, 4);
  writer.write({ factKind: 'entity:killed', lifecycleGeneration: 1, tick: 21, payload: { id: 21 } });
  const second = reader.read();
  assert.equal(second.length, 1);
  assert.equal(second[0].tick, 21);
  assert.equal(second[0].payload.id, 21);
});
