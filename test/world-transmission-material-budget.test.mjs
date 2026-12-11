import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createVisualFactory, asteroidLeafResources, asteroidPoolWarmResources } from '../src/render/visualFactory.js';
import {
  opticCellBodyMaterial, opticCellPoolResources, syncOpticCellSkin,
  OPTIC_DETAILS_USERDATA_KEY,
} from '../src/render/opticCellPresentation.js';
import { makeCanopyMaterial } from '../src/render/assetLoader.js';
import { createAsteroidInstancePool, registerAsteroidBaseLeaf } from '../src/render/instanceLayer/instanceLayer.js';

// CPU material construction uses the same canvas shim as the factory's focused tests;
// pixels/GPU appearance remain the pilot's separate check.
const context = {
  createImageData: (width, height) => ({ data: new Uint8ClampedArray(width * height * 4), width, height }),
  getImageData: (_x, _y, width, height) => ({ data: new Uint8ClampedArray(width * height * 4), width, height }),
  putImageData() {}, fillRect() {}, strokeRect() {}, clearRect() {}, drawImage() {}, fillText() {},
  save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, setTransform() {},
  beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {}, rect() {}, fill() {}, stroke() {},
  bezierCurveTo() {}, quadraticCurveTo() {},
  createLinearGradient() { return { addColorStop() {} }; },
  createRadialGradient() { return { addColorStop() {} }; },
  measureText() { return { width: 10 }; },
};
globalThis.document = {
  createElement: () => ({ width: 256, height: 256, style: {}, getContext: () => context, addEventListener() {} }),
};

const factory = createVisualFactory();
const body = (typeId, opticMaterial = null) => {
  const entity = { id: `budget:${typeId}:${opticMaterial}`, type: 'asteroid', radius: 13,
    pos: { x: 0, y: 0, z: 0 }, data: { typeId, ...(opticMaterial ? { opticMaterial } : {}) } };
  const root = factory.build(entity);
  assert.ok(root?.userData?.asteroidBody, 'actual factory built the world body');
  return { entity, root, material: root.userData.asteroidBody.material };
};
const params = material => ({ transmission: material.transmission ?? 0, opacity: material.opacity,
  transparent: material.transparent, depthWrite: material.depthWrite });

test('real factory ice and volatile rocks keep their identity on opaque surfaces', () => {
  // LOOK-04 (owner 2026-11-13, "why do they wash out white"): ordinary ice is no longer a see-through clear-coated
  // glass body — it is an opaque, satin, cool-blue stone in the terrain value band. It leaves the alpha budget.
  const ice = body('ast_icy').material;
  assert.equal(ice, asteroidLeafResources('ast_icy', 0).material, 'actual leaf getter shares the ice material');
  assert.equal(ice.isMeshPhysicalMaterial, undefined, 'ice is a standard (opaque) material');
  assert.equal(ice.transparent, false);
  assert.equal(ice.depthWrite, true);
  assert.ok(ice.roughness >= 0.3, 'satin, not mirror');
  assert.ok(ice.emissiveIntensity <= 0.1, 'a faint cold glow, not a light source');
  assert.equal(ice.userData.spacefaceTransmissionBudget, undefined);

  const gas = body('ast_gas_cloud');
  assert.deepEqual(gas.root.children.filter(node => node.isMesh), [gas.root.userData.asteroidBody]);
  assert.equal(gas.material.userData.spacefaceTriplanarRock, 'gas');
  assert.equal(gas.material.transparent, false);
  assert.equal(gas.material.depthWrite, true);
  assert.equal(gas.material.userData.spacefaceTransmissionBudget, undefined);
});

test('pool warm resources bind the ice and live/spent optic materials', () => {
  const ice = asteroidLeafResources('ast_icy', 0).material;
  const resources = asteroidPoolWarmResources();
  assert.ok(resources.some(resource => resource.material === ice));
  const optics = opticCellPoolResources(() => new THREE.IcosahedronGeometry(1, 0));
  for (const kind of ['diamond', 'spent']) {
    assert.equal(optics.find(resource => resource.key === `o:${kind}`).material, opticCellBodyMaterial(kind));
  }
});

test('live and spent prisms enter their own instance buckets with the authored materials', () => {
  const scene = new THREE.Scene();
  const pool = createAsteroidInstancePool(scene);
  for (const kind of ['diamond', 'spent']) {
    const { entity, root, material } = body('ast_crystalline', kind);
    scene.add(root);
    assert.equal(registerAsteroidBaseLeaf(pool, entity, root), true);
    const { bucket, record } = pool.byEntity.get(entity.id);
    assert.equal(record.leaf, root.userData.asteroidBody);
    assert.equal(bucket.mesh.material, material);
  }
});

test('spend and rekindle preserve body geometry, shared materials, facets and charged/dead tells', () => {
  const { entity, root, material: live } = body('ast_crystalline', 'diamond');
  const mesh = root.userData.asteroidBody, geometry = mesh.geometry;
  const details = root.userData[OPTIC_DETAILS_USERDATA_KEY];
  assert.ok(live.isMeshPhysicalMaterial && live.transmission >= 0.5);
  assert.equal(live.transparent, false);
  assert.equal(live.depthWrite, true);
  assert.ok(details.length >= 3 && details.every(node => node.parent === mesh));
  const liveDetail = details[0].material;
  entity.data.opticMaterial = 'spent';
  assert.equal(syncOpticCellSkin(entity, root), true);
  const spent = mesh.material;
  assert.deepEqual(params(spent), { transmission: 0, opacity: 1, transparent: false, depthWrite: true });
  assert.equal(mesh.geometry, geometry);
  assert.ok(spent.emissiveIntensity < live.emissiveIntensity / 2);
  assert.notEqual(details[0].material, liveDetail);
  assert.ok(details[0].material.emissiveIntensity < liveDetail.emissiveIntensity);
  entity.data.opticMaterial = 'diamond';
  assert.equal(syncOpticCellSkin(entity, root), true);
  assert.equal(mesh.material, live);
  assert.equal(details[0].material, liveDetail);
  assert.equal(syncOpticCellSkin(entity, root), false, 'steady-state sync remains idle');
});

test('optic provenance records the effective live refraction and spent opaque settings', () => {
  for (const [kind, strategy] of [['diamond', 'transmission-refraction'], ['spent', 'opaque-soot']]) {
    const material = opticCellBodyMaterial(kind);
    assert.deepEqual(material.userData.spacefaceTransmissionBudget, {
      family: `optic-${kind}`, strategy, original: params(material),
    });
  }
});

test('ordinary opaque/mirror bodies and authored canopy optics stay on their owners', () => {
  for (const kind of ['stone', 'metal']) {
    const material = opticCellBodyMaterial(kind);
    assert.equal(material.userData.spacefaceTransmissionBudget, undefined);
    assert.equal(material.transparent, false);
    assert.equal(material.opacity, 1);
  }
  const common = asteroidLeafResources('ast_common_rock', 0).material;
  assert.equal(common.userData.spacefaceTransmissionBudget, undefined);
  const authored = makeCanopyMaterial(new THREE.MeshPhysicalMaterial({ transmission: 0.63, opacity: 0.59, ior: 1.42 }));
  assert.equal(authored.transmission, 0.63);
  assert.equal(authored.opacity, 0.59);
  assert.equal(authored.ior, 1.42);
  assert.equal(authored.userData.spacefaceTransmissionBudget, undefined);
});
