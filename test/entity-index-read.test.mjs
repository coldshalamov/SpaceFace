// The entity-index contract reader: one place answers ready/version/lane, so a renamed marker or
// a changed ready rule cannot silently turn every reader into a full entityList walk.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  entityIndexLane, entityIndexMarked, entityIndexObject, entityIndexReady, entityIndexVersion,
  setEntityIndexReadVerify,
} from '../src/core/entityIndexRead.js';

function markedIndex(over = {}) {
  return {
    __spacefaceEntityIndexV1: true,
    ready: true,
    version: 0,
    ships: [],
    shipLike: [],
    bombs: [],
    ...over,
  };
}

test('no index: every reader falls back', () => {
  for (const state of [null, undefined, {}, { entityIndex: null }]) {
    assert.equal(entityIndexObject(state), null);
    assert.equal(entityIndexReady(state), false);
    assert.equal(entityIndexVersion(state), null);
    assert.equal(entityIndexLane(state, 'ships'), null);
  }
});

test('an index without the marker is not an index', () => {
  const state = { entityIndex: { ready: true, version: 4, ships: [] } };
  assert.equal(entityIndexMarked(state.entityIndex), false);
  assert.equal(entityIndexObject(state), null);
  assert.equal(entityIndexReady(state), false);
  assert.equal(entityIndexVersion(state), null);
  assert.equal(entityIndexLane(state, 'ships'), null);
});

test('ready index serves the version and the live lanes', () => {
  const ships = [];
  const state = { entityIndex: markedIndex({ version: 7, ships }) };
  assert.equal(entityIndexMarked(state.entityIndex), true);
  assert.equal(entityIndexObject(state), state.entityIndex);
  assert.equal(entityIndexReady(state), true);
  assert.equal(entityIndexVersion(state), 7);
  assert.equal(entityIndexLane(state, 'ships'), ships, 'lane identity is the live array');
  assert.equal(entityIndexLane(state, 'bombs').length, 0);
});

test('unready index keeps the version but serves no lane (the walk owns the domain)', () => {
  const state = { entityIndex: markedIndex({ ready: false, version: 3, ships: [] }) };
  assert.equal(entityIndexReady(state), false);
  assert.equal(entityIndexVersion(state), 3);
  assert.equal(entityIndexLane(state, 'ships'), null);
});

test('a flipped marker disables every reader even when ready stays true', () => {
  const state = { entityIndex: markedIndex({ __spacefaceEntityIndexV1: false }) };
  assert.equal(entityIndexReady(state), false);
  assert.equal(entityIndexVersion(state), null);
  assert.equal(entityIndexLane(state, 'ships'), null);
});

test('non-finite version reads as null; non-array or unknown lanes read as null', () => {
  for (const version of [undefined, null, NaN, Infinity, '4']) {
    const state = { entityIndex: markedIndex({ version }) };
    assert.equal(entityIndexVersion(state), null, `version ${String(version)}`);
  }
  const state = { entityIndex: markedIndex({ ships: null, shipLike: {} }) };
  assert.equal(entityIndexLane(state, 'ships'), null);
  assert.equal(entityIndexLane(state, 'shipLike'), null);
  assert.equal(entityIndexLane(state, 'nope'), null);
  assert.equal(entityIndexLane(state, 42), null);
});

test('SF_QUERY_VERIFY assertion fails loudly on contract drift', () => {
  setEntityIndexReadVerify(true);
  try {
    assert.throws(
      () => entityIndexReady({ entityIndex: { ready: true, version: 1 } }),
      /without the entity-index marker/,
    );
    assert.throws(
      () => entityIndexReady({ entityIndex: markedIndex({ ready: 'yes' }) }),
      /ready must be a boolean/,
    );
    assert.throws(
      () => entityIndexReady({ entityIndex: markedIndex({ version: undefined }) }),
      /version must be a finite number/,
    );
    const ok = { entityIndex: markedIndex() };
    assert.equal(entityIndexReady(ok), true);
    assert.equal(entityIndexVersion(ok), 0);
  } finally {
    setEntityIndexReadVerify(false);
  }
});

test('the marker string lives only in coreSystem, the entity index owner, and this leaf', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  // c448bbc32f split entityIndex.js (the index owner that stamps the marker) out of coreSystem.
  const allowed = new Set(['core/coreSystem.js', 'core/entityIndex.js', 'core/entityIndexRead.js']);
  const offenders = [];
  const walk = (rel) => {
    for (const entry of readdirSync(join('src', rel), { withFileTypes: true })) {
      const path = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) { walk(path); continue; }
      if (!entry.name.endsWith('.js') || allowed.has(path)) continue;
      if (readFileSync(join('src', path), 'utf8').includes('__spacefaceEntityIndexV1')) offenders.push(path);
    }
  };
  walk('');
  assert.deepEqual(offenders, [],
    'inline entity-index marker checks must go through src/core/entityIndexRead.js');
});

