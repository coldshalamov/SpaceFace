import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { resolveCollisionProxyManifest } from '../src/data/collisionProxyManifests.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { buildComposedShip, wholeShipVisualForEntity } from '../src/render/partsLibrary.js';
import { createReadyPackagedBodyCache } from '../src/render/readyPackagedBodies.js';
import { captureReadyWreck, createVisualFactory, hulkExemplarSpecsForShips, wreckPackagedFile } from '../src/render/visualFactory.js';

const carrier = { ...makeEnemySpawnSpec('nest_carrier', 1, { x: 0, z: 0 }), id: 42, type: 'ship', alive: true };
const options = { requiredWholeShip: true };
const { file, assetId } = wholeShipVisualForEntity(carrier, options);
const bays = root => root.getObjectsByProperty('name', 'Nest Carrier launch bays');

function assembly() {
  const hull = { slot: 'hull', url: 'assets/ships/release/parts/' + file, assetId, markers: [],
    bounds: { size: [2, 1, 1], center: [0, 0, 0] }, metadata: { integratedHardpoints: true },
    primitives: [{ key: 'LOD0_Hull', name: 'LOD0_Hull', tags: { lod: 'lod0' },
      matrix: new THREE.Matrix4(), material: new THREE.MeshStandardMaterial(), geometry: new THREE.BoxGeometry() }] };
  const scene = new THREE.Scene(), library = new Map([['hull', [hull]]]);
  return entity => {
    const owner = new THREE.Group();
    scene.add(owner);
    const { root } = buildComposedShip(entity, library, scene, owner, options);
    root.updateMatrixWorld(true);
    return root;
  };
}

test('the Nest keeps its Reach Span deck and covers the empty necks up to the actual collision skin', () => {
  assert.equal(file, 'wholeships/helios_span_reach.glb');
  const compose = assembly(), root = compose(carrier);
  const [mesh] = bays(root);
  assert.equal(bays(root).length, 1);
  assert.equal(mesh.parent, root.userData.hull);
  assert.equal(mesh.geometry.groups.length, 0);
  assert.ok(mesh.geometry.index.count <= 1600 * 3);
  const { compactHull } = resolveCollisionProxyManifest(carrier);
  // The unconverted Span necks reach only 1.3 and 1.6 WU on either side.
  for (const x of [-14, 13]) for (const sign of [-1, 1]) {
    let extent = 0;
    for (let i = 0; i < compactHull.length; i++) {
      const a = compactHull[i], b = compactHull[(i+1)%compactHull.length];
      const f = (x / carrier.radius - a.x) / (b.x - a.x);
      if (f >= 0 && f <= 1) extent = Math.max(extent, sign * carrier.radius * (a.z + f * (b.z - a.z)));
    }
    const ray = new THREE.Raycaster(new THREE.Vector3(x,0,sign*20), new THREE.Vector3(0,0,-sign));
    const [hit] = ray.intersectObject(mesh);
    assert.ok(extent > 8 && Math.abs(sign * hit.point.z - extent) < .45);
  }
  const [second] = bays(compose({ ...carrier, id: 43 }));
  assert.equal(second.geometry, mesh.geometry);
  assert.equal(second.material, mesh.material);
  const ordinary = { ...carrier, id: 44, data: { ...carrier.data, lootTableId: 'mule_trader' } };
  assert.equal(wholeShipVisualForEntity(ordinary, options).file, file);
  assert.equal(bays(compose(ordinary)).length, 0);
});

test('prepared whole and fractured Nest hulks keep flown geometry without contaminating the ordinary Span', t => {
  const cache = createReadyPackagedBodyCache({ residency: { retain: () => true, releaseOwner() {} } });
  t.after(() => cache.clear());
  const factory = createVisualFactory({ readyPackagedBodies: cache });
  const [spec] = hulkExemplarSpecsForShips([carrier]);
  const body = new THREE.Group();
  body.add(new THREE.Mesh(new THREE.BoxGeometry(30,10,10), new THREE.MeshStandardMaterial()));
  body.position.set(2,3,4);
  body.scale.setScalar(2);
  body.updateMatrix();
  assert.ok(captureReadyWreck(cache, file, spec, body, { assetId, residency: { key: file } }, cache.generation));
  const [live] = bays(assembly()(carrier));
  for (const fracturePiece of [undefined, 'remainder']) {
    const wreck = { ...spec, id: fracturePiece ? 46 : 45, radius: fracturePiece ? 11 : carrier.radius,
      data: { ...spec.data, killedAt: 1, fracturePiece, fractureVictimRadius: carrier.radius } };
    const root = factory.build(wreck);
    root.updateMatrixWorld(true);
    assert.equal(bays(root).length, 1);
    const [dead] = bays(root);
    assert.equal(dead.geometry, live.geometry);
    dead.matrixWorld.elements.forEach((n,i) => assert.ok(Math.abs(n-live.matrixWorld.elements[i]) < 1e-6));
  }
  const other = { ...spec, id: 47, data: { ...spec.data, killedAt: 1,
    hulkVisual: { ...spec.data.hulkVisual, lootTableId: 'mule_trader' } } };
  assert.equal(wreckPackagedFile(other), file);
  assert.equal(bays(factory.build(other)).length, 0);
});
