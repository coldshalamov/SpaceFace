import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import * as THREE from 'three';
import { createFloorMarkAtlasData, createFloorMarksSystem, FLOOR_MARK_BAKE_PATH } from '../src/render/floorMarks.js';

test('a deck loads the shipped RGBA once, recovers from a broken stream and releases its texture', async t => {
  const bytes = await readFile(new URL('../' + FLOOR_MARK_BAKE_PATH, import.meta.url));
  const expected = createFloorMarkAtlasData();
  const idle = [];
  const oldIdle = globalThis.requestIdleCallback, oldDocument = globalThis.document;
  t.after(() => {
    if (oldIdle === undefined) delete globalThis.requestIdleCallback;
    else globalThis.requestIdleCallback = oldIdle;
    if (oldDocument === undefined) delete globalThis.document;
    else globalThis.document = oldDocument;
  });
  globalThis.document = {};
  globalThis.requestIdleCallback = fn => idle.push(fn);
  let good = false;
  const requests = t.mock.method(globalThis, 'fetch', async url => {
    assert.ok(url.endsWith(FLOOR_MARK_BAKE_PATH));
    return new Response(good ? bytes : bytes.subarray(0, 20));
  });
  const broken = createFloorMarksSystem(new THREE.Scene());
  assert.equal(idle.length, 0, 'open space does no deck work');
  broken.setActive(true);
  await idle.shift()();
  assert.equal(idle.length, 1, 'a truncated file schedules the sliced fallback');
  const fallback = idle.shift();
  // Start a second deck while the first is still painting. Neither may
  // publish partially initialized bytes from the other.
  const deck = createFloorMarksSystem(new THREE.Scene());
  good = true;
  deck.setActive(true);
  await idle.shift()();
  assert.equal(deck.stats.atlasSource, 'shipped');
  assert.equal(idle.length, 0);
  const atlas = deck.marksMaterial.uniforms.uAtlas.value;
  assert.deepEqual(atlas.image.data, expected.data);
  let released = false;
  atlas.addEventListener('dispose', () => { released = true; });
  deck.dispose();
  assert.equal(released, true);
  fallback();
  while (idle.length) idle.shift()();
  assert.equal(broken.stats.atlasSource, 'fallback');
  assert.deepEqual(broken.marksMaterial.uniforms.uAtlas.value.image.data, expected.data);
  broken.dispose();
  const again = createFloorMarksSystem(new THREE.Scene());
  again.setActive(true);
  await idle.shift()();
  assert.equal(again.stats.atlasSource, 'cached');
  assert.equal(requests.mock.callCount(), 2);
  again.dispose();
});
