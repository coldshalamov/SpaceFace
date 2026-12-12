import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CIVILIAN_MANIFEST_PAYLOAD_TYPE,
  enforceCivilianManifestPayloadCap,
} from '../src/systems/lootShards.js';

function manifestBody(id) {
  return {
    id, type: 'payload', alive: true,
    pos: { x: id, z: 0 }, vel: { x: 0, z: 0 },
    radius: 4, mass: 24, hull: 100, hullMax: 100,
    data: { payloadType: CIVILIAN_MANIFEST_PAYLOAD_TYPE, salvagePool: { cmdty_food: 1 } },
  };
}

function shipBody(id) {
  return {
    id, type: 'ship', alive: true,
    pos: { x: id, z: 0 }, vel: { x: 0, z: 0 },
    radius: 8, mass: 80, hull: 100, hullMax: 100,
    data: {},
  };
}

// Fake removal lane mirroring core: the batch resolves indices to the objects
// sitting at those slots and removes exactly those, once each; a by-id delete
// only drops the map entry when it still holds that same object.
function fakeHelpers(state) {
  const batchCalls = [];
  const singleCalls = [];
  const helpers = {
    removeEntitiesAtIndices(indices, opts) {
      batchCalls.push({ indices: [...indices], opts });
      const doomed = [...new Set(indices.map((i) => state.entityList[i]).filter(Boolean))];
      for (const e of doomed) {
        e.alive = false;
        if (state.entities.get(e.id) === e) state.entities.delete(e.id);
      }
      const gone = new Set(doomed);
      state.entityList = state.entityList.filter((e) => !gone.has(e));
      return doomed.length;
    },
    removeEntity(id, opts) {
      singleCalls.push({ id, opts });
      const e = state.entities.get(id);
      if (!e) return false;
      e.alive = false;
      const at = state.entityList.indexOf(e);
      if (at >= 0) state.entityList.splice(at, 1);
      state.entities.delete(id);
      return true;
    },
  };
  return { helpers, batchCalls, singleCalls };
}

test('rush-cap: mixed burst removes oldest originals once, spares recycled id, falls back for missing row', () => {
  const v1 = manifestBody(10);
  const v2 = manifestBody(22);
  const missing = manifestBody(33);
  const s1 = manifestBody(44);
  const s2 = manifestBody(55);
  const recycled = shipBody(22); // new occupant reusing v2's id, ahead of it in the list
  const filler = shipBody(77);

  const state = {
    // entityList order is deliberately not id order, and the recycled ship
    // sits at index 0 sharing v2's id: an id-based or list-order pass would
    // take the wrong body and emit indices in the wrong order.
    entityList: [recycled, s2, v2, filler, v1, s1],
    entities: new Map([
      [22, recycled], // map now belongs to the recycled occupant
      [10, v1], [44, s1], [55, s2], [77, filler],
      // 33 absent: the missing row has no live map entry
    ]),
    entityIndex: {
      __spacefaceEntityIndexV1: true, ready: true, version: 1,
      payloads: [v1, v2, missing, s1, s2], // scan lane still holds the missing row
    },
  };
  const { helpers, batchCalls, singleCalls } = fakeHelpers(state);

  // Cap 2 over 5 found bodies: the three oldest (10, 22, missing 33) go.
  const removed = enforceCivilianManifestPayloadCap(state, helpers, 2);

  assert.equal(removed, 3);
  assert.equal(batchCalls.length, 1, 'one batched removal for the located victims');
  // Victim order preserved: v1 sits at index 4, v2 at index 2.
  assert.deepEqual(batchCalls[0].indices, [4, 2]);
  assert.deepEqual(batchCalls[0].opts, { immediate: true, reason: 'manifest_payload_cap' });
  assert.equal(v1.alive, false, 'original v1 removed');
  assert.equal(v2.alive, false, 'original v2 removed');
  assert.equal(recycled.alive, true, 'recycled-id occupant must survive');
  assert.ok(state.entityList.includes(recycled), 'recycled occupant stays in the live list');
  assert.equal(state.entities.get(22), recycled, 'recycled map entry untouched');
  assert.deepEqual(singleCalls, [{ id: 33, opts: { immediate: true, reason: 'manifest_payload_cap' } }],
    'missing row falls through to the existing per-entity fallback exactly once');
  assert.deepEqual(state.entityList, [recycled, s2, filler, s1],
    'only the original victims leave the list; younger bodies stay');
});

test('rush-cap: single eviction stays on the cheap batched path', () => {
  const old = manifestBody(1);
  const keep = manifestBody(2);
  const state = {
    entityList: [keep, old],
    entities: new Map([[1, old], [2, keep]]),
    entityIndex: null,
  };
  const { helpers, batchCalls, singleCalls } = fakeHelpers(state);

  assert.equal(enforceCivilianManifestPayloadCap(state, helpers, 1), 1);
  assert.deepEqual(batchCalls.map((c) => c.indices), [[1]]);
  assert.deepEqual(singleCalls, []);
  assert.equal(old.alive, false);
  assert.deepEqual(state.entityList, [keep]);
});

test('rush-cap: single missing victim uses only the fallback; at/under cap is a no-op', () => {
  const keep = manifestBody(2);
  const missing = manifestBody(1);
  const state = {
    entityList: [keep],
    entities: new Map([[2, keep]]),
    entityIndex: {
      __spacefaceEntityIndexV1: true, ready: true, version: 1,
      payloads: [missing, keep],
    },
  };
  const { helpers, batchCalls, singleCalls } = fakeHelpers(state);

  assert.equal(enforceCivilianManifestPayloadCap(state, helpers, 1), 1);
  assert.deepEqual(batchCalls, [], 'no located victim means no batched call');
  assert.deepEqual(singleCalls.map((c) => c.id), [1]);
  assert.equal(keep.alive, true);

  assert.equal(enforceCivilianManifestPayloadCap(state, helpers, 5), 0);
  assert.equal(singleCalls.length, 1, 'no further fallback calls at/under cap');
});
