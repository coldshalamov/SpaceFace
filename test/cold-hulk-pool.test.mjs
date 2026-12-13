// Spent hulls share the exact material and the same draw as their cold siblings.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createReadyPackagedBodyCache } from '../src/render/readyPackagedBodies.js';
import { deadenPackagedHulkSteps, settleColdHulk, HULK_EMBER_SECONDS } from '../src/render/visualFactory.js';
import { createCrowdDraw } from '../src/render/instanceLayer/bodyArchetypes.js';

const liveHull = new THREE.MeshStandardMaterial({ name: 'Material_Hull', color: 0x8899aa, roughness: 0.4 });
const liveArmor = new THREE.MeshStandardMaterial({ name: 'Material_Armor', color: 0x667788, roughness: 0.5 });
const hullGeo = new THREE.BoxGeometry(2, 1, 1);
const armorGeo = new THREE.BoxGeometry(1, 1, 3);

function deadenPackagedHulk(group, options) {
  const steps = deadenPackagedHulkSteps(group, options);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

function deadHulk(killedAt = 0) {
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  body.add(new THREE.Mesh(hullGeo, liveHull), new THREE.Mesh(armorGeo, liveArmor));
  const mats = deadenPackagedHulk(body);
  root.userData.hulkEmber = { mats, killedAt };
  return root;
}
const leaves = (root) => { const out = []; root.traverse((o) => { if (o.geometry) out.push(o); }); return out; };

test('spent hulks of one hull end on the same cold materials; a fresh one keeps its own until spent', () => {
  const a = deadHulk(); const b = deadHulk();
  const before = leaves(a).map((m) => m.material);
  assert.notEqual(before[0], leaves(b)[0].material, 'each fresh hulk owns its clones (its ember cools alone)');
  assert.equal(settleColdHulk(a), 0, 'the first spent hulk donates its clones as the shared set');
  assert.equal(settleColdHulk(b), 2);
  assert.deepEqual(leaves(b).map((m) => m.material), leaves(a).map((m) => m.material));
  assert.ok(leaves(a).every((m) => m.material.userData.spacefaceSharedAsset === true), 'teardown never disposes the shared set');
  assert.equal(a.userData.hulkEmber, null);
  assert.ok(leaves(a).every((m) => m.material.emissiveIntensity === 0), 'cold is dark');
});

test('a hulk acquired from the ready-body cache joins the same cold set as a deadened one', () => {
  const residency = { retain() { return true; }, releaseOwner() {} };
  const cache = createReadyPackagedBodyCache({ residency });
  const exemplar = deadHulk();
  const record = { assetId: 'cold-hulk-fixture', residency: { key: 'fixture' },
    renderPackage: { released: false, evicted: false, onStale() { return () => {}; } } };
  assert.equal(cache.capture('hulk', exemplar.children[0], { record, fitRadius: 4, gpuAdmitted: true, admissionGeneration: cache.generation }), true);
  const ready = cache.acquire('hulk', { fitRadius: 4 });
  const root = new THREE.Group(); root.add(ready.root);
  root.userData.hulkEmber = { mats: ready.materials, killedAt: 0 };
  const deadened = deadHulk();
  settleColdHulk(deadened);
  settleColdHulk(root);
  assert.deepEqual(leaves(root).map((m) => m.material.name), ['Material_Hull', 'Material_Armor']);
  assert.deepEqual(leaves(root).map((m) => m.material), leaves(deadened).map((m) => m.material),
    'ready clone -> blueprint -> captured dead clone -> live material: one cold set per live material');
});

test('cooling changes the fitted material in place and admits thrown hulks to the crowd', () => {
  const scene = new THREE.Scene();
  const hulks = [deadHulk(), deadHulk(), deadHulk()];
  const crowd = createCrowdDraw(scene);
  hulks.forEach((root, i) => {
    root.position.x = i * 10;
    scene.add(root);
    crowd.bind(root, null, i, 1, 'wreck', null);
  });
  assert.equal(crowd.sync(hulks).drawCalls, 0, 'hot materials remain independent');
  for (const h of hulks) settleColdHulk(h);
  assert.equal(crowd.sync(hulks).drawCalls, 2);
  const batches = scene.children.filter(m => m.isInstancedMesh);
  assert.equal(batches.length, 2);
  assert.ok(batches.every(m => m.count === 3));
  const matrix = new THREE.Matrix4();
  hulks[1].position.x = -25;
  crowd.sync(hulks);
  for (const m of batches) {
    m.getMatrixAt(1, matrix);
    assert.equal(matrix.elements[12], -25);
  }
  crowd.end();
  crowd.release(hulks[1], 1);
  hulks[1].removeFromParent();
  crowd.sync([hulks[0], hulks[2]]);
  assert.ok(batches.every(m => m.count === 2));
  crowd.dispose();
  assert.ok(batches.every(m => !m.parent));
});
