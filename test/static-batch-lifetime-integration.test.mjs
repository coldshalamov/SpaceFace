import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  rememberStaticBatchGeometry,
  takeCachedStaticBatchGeometry,
  retainStaticBatchGeometryForObject,
  releaseStaticBatchGeometryForObject,
  clearStaticBatchGeometryCacheForTests,
} from '../src/render/staticBatchGeometryCache.js';
import { disposeObjectNode } from '../src/render/renderer.js';
import { loadStaticBatchOwners } from './helpers/load-static-batch-owner.mjs';

const owners = await loadStaticBatchOwners();

test('a cached static group binds each ordered draw range to its authored material', (t) => {
  clearStaticBatchGeometryCacheForTests();
  const roots = [];
  const source = new THREE.BoxGeometry();
  const left = new THREE.MeshStandardMaterial({ color: 0xff0000 });
  const right = new THREE.MeshStandardMaterial({ color: 0x0000ff });
  t.after(() => {
    for (const root of roots) owners.disposeDetachedObject(root);
    clearStaticBatchGeometryCacheForTests();
    source.dispose();
    left.dispose();
    right.dispose();
  });
  function bucket(name, x, material) {
    const record = { url: 'ordered-batch-fixture.glb' };
    return { material, tags: { lod: 'lod0' }, urls: new Set([record.url]), entries: [{
      record, primitive: { geometry: source, name, matrix: new THREE.Matrix4() },
      partMatrix: new THREE.Matrix4().makeTranslation(x, 0, 0),
    }] };
  }
  function compose(buckets) {
    const root = new THREE.Group();
    roots.push(root);
    owners.flushStaticBatchGroup(root, owners.createBindings(), buckets);
    assert.equal(root.children.length, 1);
    return root.children[0];
  }
  const a = bucket('left', -10, left);
  const b = bucket('right', 10, right);
  const original = compose([a, b]);
  const reversed = compose([b, a]);
  const warmReversed = compose([b, a]);
  assert.equal(warmReversed.geometry, reversed.geometry, 'a matching draw order reuses the cached geometry');
  for (const mesh of [original, reversed, warmReversed]) {
    const { geometry } = mesh;
    assert.equal(geometry.groups.length, 2);
    for (const group of geometry.groups) {
      const first = geometry.index.getX(group.start);
      const x = geometry.getAttribute('position').getX(first);
      assert.equal(mesh.material[group.materialIndex], x < 0 ? left : right);
    }
  }
});

test('real composed source, template and cloned instances survive cache eviction until last teardown', () => {
  clearStaticBatchGeometryCacheForTests();
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  let disposals = 0;
  geometry.addEventListener('dispose', () => { disposals++; });
  rememberStaticBatchGeometry('source', geometry);

  const root = new THREE.Group();
  const hull = new THREE.Group();
  const bindings = owners.createBindings();
  root.userData = { kind: 'ship', hull, renderContract: { version: 1, proceduralFallbackParts: [] } };
  root.add(hull);
  const material = new THREE.MeshStandardMaterial();
  const source = owners.addStaticBatchMesh(hull, bindings, geometry, material, { lod: 'lod0' }, [], 'LeaseProbe');
  const entry = owners.createFlightRootTemplateEntry({
    root, bindings, authoredHullLevels: new Set(['lod0']), wholeShip: false,
    loadoutFingerprint: 'lease-probe', authoredParts: [], authoredSlots: {},
  });
  const entity = { radius: 1, data: { defId: 'lease-probe' } };
  const first = owners.instantiateFlightRootTemplate(entry, entity, 'lease', 'lease', 1);
  const second = owners.instantiateFlightRootTemplate(entry, entity, 'lease', 'lease', 2);
  entry.packageRecipes = [{}];
  const abandoned = owners.instantiateFlightRootTemplate(entry, entity, 'lease', 'lease', 3);
  entry.packageRecipes = [];
  assert.equal(abandoned, null, 'failed package reconstruction releases its partial clone');
  assert.equal(first.root.getObjectByName(source.name).geometry, geometry);
  owners.storeFlightRootTemplate('template', entry);

  rememberStaticBatchGeometry('evictor', new THREE.BoxGeometry(), 1);
  assert.equal(disposals, 0, 'eviction preserves live source and clones');
  owners.disposeDetachedObject(root);
  assert.equal(disposals, 0, 'source retirement leaves template and instances alive');
  owners.removeFlightRootTemplate('template');
  owners.disposeDetachedObject(first.root);
  first.releaseFlightTemplate();
  assert.equal(disposals, 0, 'second instance still holds the geometry');
  owners.disposeDetachedObject(second.root);
  second.releaseFlightTemplate();
  assert.equal(disposals, 0, 'the cache still owns the now-idle geometry for the next identical compose');
  // A newer idle admission trims the oldest idle record; its last borrower is what frees it.
  rememberStaticBatchGeometry('idle-next', new THREE.BoxGeometry(), 1);
  assert.equal(disposals, 1, 'the last lease retires the evicted geometry exactly once');
  clearStaticBatchGeometryCacheForTests();
});

test('a leased batch keeps its key under pressure and its buffers free once idle', () => {
  clearStaticBatchGeometryCacheForTests();
  const geometry = new THREE.BoxGeometry();
  let disposals = 0;
  geometry.addEventListener('dispose', () => { disposals++; });
  rememberStaticBatchGeometry('first', geometry);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
  assert.equal(retainStaticBatchGeometryForObject(mesh), true);
  assert.equal(takeCachedStaticBatchGeometry('first'), geometry);
  for (let i = 0; i < 48; i++) rememberStaticBatchGeometry(`other-${i}`, new THREE.BoxGeometry());
  // A leased record cannot be freed by dropping its key, and the drop makes the next identical
  // compose build a second copy. The bound therefore counts idle rebuilds, not live keys.
  assert.equal(takeCachedStaticBatchGeometry('first'), geometry,
    'the key a live borrower still uses survives cache pressure');
  assert.equal(disposals, 0);
  for (let i = 0; i < 49; i++) rememberStaticBatchGeometry(`more-${i}`, new THREE.BoxGeometry());
  assert.equal(takeCachedStaticBatchGeometry('first'), geometry, 'still leased, so still never evicted');
  disposeObjectNode(mesh);
  assert.equal(disposals, 0, 'the cache keeps a now-idle geometry for the next identical compose');
  assert.equal(releaseStaticBatchGeometryForObject(mesh), false);
  rememberStaticBatchGeometry('pressure-0', new THREE.BoxGeometry());
  assert.equal(takeCachedStaticBatchGeometry('first'), geometry, 'recently released geometry is the newest idle entry');
  for (let i = 1; i < 48; i++) rememberStaticBatchGeometry(`pressure-${i}`, new THREE.BoxGeometry());
  assert.equal(takeCachedStaticBatchGeometry('first'), null, 'continued pressure eventually evicts the idle geometry');
  assert.equal(disposals, 1, 'the eviction is what frees the last borrower');
  disposeObjectNode(mesh);
  assert.equal(disposals, 1, 'double teardown never disposes twice');
  clearStaticBatchGeometryCacheForTests();
});

test('two cache keys can alias geometry without premature disposal', () => {
  clearStaticBatchGeometryCacheForTests();
  const geometry = new THREE.BoxGeometry();
  let disposals = 0;
  geometry.addEventListener('dispose', () => { disposals++; });
  rememberStaticBatchGeometry('alias-a', geometry, 1);
  rememberStaticBatchGeometry('alias-b', geometry, 1);
  assert.equal(takeCachedStaticBatchGeometry('alias-b'), geometry);
  assert.equal(disposals, 0);
  clearStaticBatchGeometryCacheForTests();
  assert.equal(disposals, 1);
});
