import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import * as THREE from 'three';
import { collectShadowLeaves, createFloorMarkAtlasData, createFloorMarksSystem, FLOOR_MARK_BAKE_PATH } from '../src/render/floorMarks.js';
import { spillCrateSteel } from '../src/render/foundrySpillCrate.js';

function deckFixture(t, mesh, type = 'ship') {
  const free = Array.from({ length: 16 }, (_, i) => 15 - i);
  const draws = [];
  const deck = createFloorMarksSystem(new THREE.Scene(), { footprintBaker: {
    slotCount: free.length, acquireSlot: () => free.pop() ?? -1, releaseSlot: slot => free.push(slot),
    slotUniform: slot => [slot / 16, 0], bake(box) { draws.push(box); return true; }, dispose() {},
  } });
  t.after(() => deck.dispose());
  const entity = { type, id: 1, alive: true, hull: 100, hullMax: 100 };
  const ctx = { active: true, floorY: -24, lamps: [], keyLightOffset: { x: -120, y: 100, z: 0 },
    entityFrame: { records: [{ visible: true, mesh, entity }] } };
  const frame = () => deck.update(.1, ctx);
  function settle() {
    frame();
    deck.flushPendingFootprints(16);
    frame();
    frame();
    return deck.shadowMesh.instanceMatrix.array;
  }
  return { deck, frame, settle, entity, ctx, draws };
}

test('a pending ship follows the visible pooled stand-in then the fitted hull and damage fittings', t => {
  const mesh = new THREE.Group(), hull = new THREE.Group();
  mesh.add(hull);
  mesh.userData.hull = hull;
  const { deck, frame, settle, draws, entity } = deckFixture(t, mesh);
  settle();
  assert.equal(deck.shadowMesh.count, 0);
  const marker = new THREE.Group();
  marker.userData.admissionStandInHull = true;
  const proxy = new THREE.Mesh(new THREE.BoxGeometry(10, 4, 6));
  proxy.isMesh = false;
  proxy.userData.spacefaceInstanceProxy = true;
  marker.add(proxy);
  hull.add(marker);
  mesh.userData.resolvingMarker = marker;
  marker.scale.setScalar(2);
  assert.ok(Math.abs(settle()[0] - 22) < .001);
  marker.scale.setScalar(3);
  marker.rotation.y = Math.PI / 2;
  frame();
  assert.ok(Math.abs(deck.shadowMesh.instanceMatrix.array[2] + 33) < .001, 'live yaw and scale stay outside the bake');
  assert.equal(draws.length, 1);
  delete mesh.userData.resolvingMarker;
  hull.remove(marker);
  const body = new THREE.Mesh(new THREE.BoxGeometry(25, 3, 7));
  hull.add(body);
  assert.ok(Math.abs(settle()[0] - 27.5) < .001);
  const fitting = new THREE.Mesh(new THREE.BoxGeometry(4, 1, 16));
  hull.add(fitting);
  settle();
  assert.equal(draws.at(-1).leaves.length, 2);
  entity.hull = 28;
  fitting.geometry = new THREE.BoxGeometry(4, 1, 10);
  frame();
  assert.equal(deck.shadowMesh.count, 2, 'keep the old silhouette while measuring the damaged one');
  hull.add(new THREE.Group());
  frame();
  assert.equal(deck.shadowMesh.count, 2, 'a second attachment change can supersede the pending measurement');
  deck.flushPendingFootprints();
  frame();
  assert.ok(deck.shadowMesh.instanceMatrix.array[11] > .95, 'the old and new hull do not fade through empty space');
  settle();
  assert.ok(draws.at(-1).leaves[1].geometry.getAttribute('position') === fitting.geometry.getAttribute('position'));
  assert.equal(draws.length, 4, 'one bake per actual shape');
});

test('the first hull is not overtaken by later arrivals, and repeated mounts reuse a single bake pass', t => {
  const mesh = new THREE.Group();
  const bracket = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 2));
  mesh.add(bracket, bracket.clone(), bracket.clone());
  mesh.children[1].position.x = -4;
  mesh.children[2].position.x = 4;
  const callbacks = [];
  const idle = globalThis.requestIdleCallback;
  globalThis.requestIdleCallback = fn => callbacks.push(fn);
  t.after(() => {
    if (idle) globalThis.requestIdleCallback = idle;
    else delete globalThis.requestIdleCallback;
  });
  const { deck, ctx, frame, draws } = deckFixture(t, mesh);
  deck.setActive(true);
  callbacks.length = 0; // The separate decal atlas is outside this test.
  for (let id = 2; id <= 4; id++) ctx.entityFrame.records.push({
    visible: true, mesh: new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2)), entity: { type: 'prop', id },
  });
  frame();
  while (!draws.length && callbacks.length) callbacks.shift()({ timeRemaining: () => 10 });
  assert.equal(draws[0]?.leaves.length, 3, 'the opening hull was first in line');
  while (callbacks.length) callbacks.shift()({ timeRemaining: () => 10 });
  assert.equal(draws.length, 4, 'one pass for three instances of the same geometry and one per other geometry');
});

test('a hidden leaf can arrive without changing its parent or geometry identity', t => {
  const mesh = new THREE.Group(), child = new THREE.Mesh(new THREE.BoxGeometry(8, 4, 7));
  mesh.add(child);
  child.visible = false;
  const { deck, settle, draws } = deckFixture(t, mesh);
  settle();
  child.visible = true;
  for (let i = 0; i < 12 && !draws.length; i++) settle();
  assert.equal(deck.shadowMesh.count, 2);
  assert.equal(draws.length, 1);
});

test('same hardware in different mounts gets distinct footprints irrespective of world pose', () => {
  const left = new THREE.Group();
  left.add(new THREE.Mesh(new THREE.BoxGeometry(8, 3, 4)), new THREE.Mesh(new THREE.BoxGeometry(2, 1, 1)));
  left.children[1].position.z = 3;
  const right = left.clone();
  right.position.set(10000, 100, -3800);
  right.rotation.set(.71, .25, 1.93);
  const key = collectShadowLeaves(left).fingerprint;
  assert.equal(collectShadowLeaves(right).fingerprint, key);
  right.children[1].position.z = -3;
  assert.notEqual(collectShadowLeaves(right).fingerprint, key);
});

test('the spill crate blocks side light at rest, keeps contact in shade, and gains separation when hoisted', t => {
  const mesh = new THREE.Mesh(spillCrateSteel(18));
  mesh.position.y = -24 + 18 * .61;
  const { deck, settle, ctx } = deckFixture(t, mesh, 'prop');
  const resting = settle().slice(0, 16);
  assert.ok(resting[4] > 5 && resting[4] < 11, 'light catches the height of the side above the deck');
  assert.equal(deck.shadowMesh.count, 1);
  assert.ok(Math.abs(resting[0] - 32.472) < .001, 'keep actual stamped steel dimensions');
  ctx.keyLightOffset.x *= -1;
  assert.ok(Math.abs(settle()[4] + resting[4]) < .001);
  mesh.position.y += 10;
  assert.ok(Math.abs(settle()[4]) > resting[4] + 10);
  mesh.position.y -= 10;
  deck.setLightDirectionField({ sample(x, z, o) { o.awayX = 1; o.awayZ = 0; o.strength = 0; o.shear = 1.2; } });
  const shaded = settle();
  assert.equal(shaded[4], 0);
  assert.ok(shaded[7] > resting[7], 'diffuse contact is softer than a directional edge');
});

test('a detail-only pool cannot spend a footprint tile', t => {
  const { deck, ctx, settle, draws } = deckFixture(t, new THREE.Group());
  ctx.entityFrame.records.length = 0;
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial(), 1);
  const pool = { geometry, mesh, submittedRecords: [{ detailKey: 'vein' }] };
  ctx.asteroidPool = { variants: [pool] };
  settle();
  assert.equal(draws.length, 0);
  pool.submittedRecords[0] = { entity: { type: 'asteroid', id: 1 } };
  settle();
  assert.equal(draws.length, 1);
  assert.equal(deck.shadowMesh.count, 1);
});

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
