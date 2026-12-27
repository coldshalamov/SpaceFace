import test from 'node:test';
import assert from 'node:assert/strict';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import * as THREE from 'three';
import { beginCameraRoofFrame, cameraRoofAt, endCameraRoofFrame } from '../src/render/cameraClearanceGuard.js';
import { installVigilCutawaySteps } from '../src/render/vigilCutaway.js';

function mount(root, scale = 1) {
  const boundary = new THREE.Group();
  for (const _ of installVigilCutawaySteps(root, boundary, scale)) { /* stepped place build */ }
  boundary.add(root);
  return boundary;
}

test('the three real Ceres wreck levels lift their bridge and aft arch only for the overhead pilot', async () => {
  const document = await new NodeIO().registerExtensions(ALL_EXTENSIONS)
    .read('assets/ships/parts/places/place_landmark_wreck_cathedral.glb');
  const root = new THREE.Group(), scene = new THREE.Scene();
  const { min, max } = document.getRoot().getAsset().extras.spacefaceAsset.lod0Aabb;
  root.position.set(-(min[0] + max[0]) / 2, 0, -(min[2] + max[2]) / 2);
  const levels = [new THREE.Group(), new THREE.Group(), new THREE.Group()];
  root.add(...levels);
  const originals = new Map();
  const material = new THREE.MeshBasicMaterial();
  for (const node of document.getRoot().listNodes()) {
    const level = /^LOD([012])_/.exec(node.getName());
    if (!level || !node.getMesh()) continue;
    const [primitive] = node.getMesh().listPrimitives();
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(primitive.getAttribute('POSITION').getArray(), 3));
    geometry.setIndex(new THREE.BufferAttribute(primitive.getIndices().getArray(), 1));
    geometry.userData.spacefaceSharedAsset = true;
    const mesh = new THREE.Mesh(geometry, material);
    // The package normalises its mesh carriers independently. The static
    // lamp batch instead arrives directly in authored coordinates.
    if (!node.getName().includes('ColdEmergency')) {
      geometry.computeBoundingBox();
      geometry.boundingBox.getCenter(mesh.position);
      const span = geometry.boundingBox.getSize(new THREE.Vector3());
      const unit = Math.max(span.x, span.y, span.z) * 0.5;
      geometry.translate(-mesh.position.x, -mesh.position.y, -mesh.position.z);
      geometry.scale(1 / unit, 1 / unit, 1 / unit);
      mesh.scale.setScalar(unit);
    }
    levels[Number(level[1])].add(mesh);
    originals.set(mesh, geometry);
  }
  const owner = mount(root);
  scene.add(owner);
  scene.updateMatrixWorld(true);
  owner.userData.kind='place';
  const world={_meshes:new Map([[2,owner]]), _meshesVersion:1};
  const roofAt=(height,z,aimZ=z) => {
    beginCameraRoofFrame(height,-152,aimZ);
    try { return cameraRoofAt(world, -220,z); } finally { endCameraRoofFrame(); }
  };
  assert.ok(roofAt(91,-50) > 39,'a high camera still clears the arch');
  assert.equal(roofAt(18,-50),-Infinity,'the stern camera fits through the open bay');
  assert.ok(roofAt(18,-50,27) > 39,'a ray cutting across the wall is excluded');
  assert.ok(roofAt(18,27) > 20,'the pressure wall itself still blocks the eye');
  const eye = new THREE.PerspectiveCamera(), pilot = new THREE.Vector3();
  function view(x, z, height = 157, back = 45) {
    pilot.set(x, 0, z);
    eye.position.set(x, height, z - back);
    scene.userData.updateVigilCutaway(eye, pilot);
  }
  const ray = new THREE.Raycaster();
  function obstruction(level, x, z) {
    ray.set(new THREE.Vector3(x, 157, z - 45), new THREE.Vector3(0, -157, 45).normalize());
    ray.far = Math.hypot(157, 45);
    return ray.intersectObjects(level.children, false)[0];
  }
  for (const level of levels) {
    assert.ok(obstruction(level, 150, -50), 'the uncut bridge is genuinely above the pilot');
    assert.ok(obstruction(level, -252, -50), 'the aft arch crosses the same camera path');
  }
  view(150, -50);
  for (const level of levels) {
    for (const [x, z] of [[150, -50], [205, -45], [100, -85], [-80, -85], [-252, -50], [-173, -50]]) {
      assert.ok(!obstruction(level, x, z), `clear overhead lane at ${x},${z}`);
    }
    // Both pressure walls and the dark walking surface remain physical.
    ray.far = 125;
    for (const direction of [-1, 1]) {
      ray.set(new THREE.Vector3(150, 22, -50), new THREE.Vector3(0, 0, direction));
      assert.ok(ray.intersectObjects(level.children, false).length > 0);
    }
    ray.set(new THREE.Vector3(150, 0, -77), new THREE.Vector3(0, -1, 0));
    assert.ok(ray.intersectObjects(level.children, false).length > 0);
  }
  for (const [mesh, source] of originals) {
    assert.ok(mesh.material === material && mesh.geometry.attributes.position === source.attributes.position);
    assert.equal(mesh.geometry.index.count, source.index.count);
    assert.equal(source.drawRange.count, Infinity, 'the package and previews keep their own draw ranges');
  }
  view(150, -50, 14, 76);
  assert.ok(obstruction(levels[0], 150, -50), 'stern view travels under the intact bridge');
  view(150, -50);
  view(150, -50, 634, 240);
  assert.ok(obstruction(levels[0], 150, -50), 'an establishing shot keeps the clock tower');
  // A real diagonal pass. The look crosses the pressure wall first and the
  // flight camera used to dolly from 1.24x to 7.3x, masking the entire ship.
  pilot.set(-128, 0, 16);
  eye.position.set(-72, 20, 11);
  beginCameraRoofFrame(18, -152, 19.1, pilot);
  try { assert.equal(cameraRoofAt(world, -85, 11.4), -Infinity); } finally { endCameraRoofFrame(); }
  function sternHit(level, z) {
    const aim = new THREE.Vector3(pilot.x, 0, z).sub(eye.position);
    ray.far = aim.length();
    ray.set(eye.position, aim.normalize());
    return ray.intersectObjects(level.children, false)[0];
  }
  assert.ok(sternHit(levels[0], 25), 'the wall really covers a wing');
  scene.userData.updateVigilCutaway(eye, pilot);
  for (const level of levels) {
    for (const z of [7, 16, 25]) assert.ok(!sternHit(level, z), 'pilot and both shoulders are clear');
    ray.set(new THREE.Vector3(150, 22, -50), new THREE.Vector3(0, 0, 1));
    ray.far = 120;
    assert.ok(ray.intersectObjects(level.children, false).length, 'the next bay remains intact');
  }
  view(-128, 16);
  for (const level of levels) assert.ok(!obstruction(level, -128, 16), 'a switch above the same wing stays clear');
  view(150, -50, 634, 240);
  pilot.set(-128, 0, 16);
  eye.position.set(-72, 20, 11);
  assert.ok(sternHit(levels[0], 25), 'crossing indices restore after departure');
});

test('grouped mounted bins keep their cut across a rebase and release it on a replacement or ancestor removal', () => {
  const scene = new THREE.Scene(), scratch = new THREE.Scene();
  const geometry = new THREE.BufferGeometry();
  const points = [];
  for (let i = 0; i < 2; i++) for (const y of [54, -44]) points.push(-2, y, -42, 0, y, -37, 2, y, -42);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geometry.addGroup(0, 6, 0);
  geometry.addGroup(6, 6, 1);
  geometry.userData.spacefaceSharedAsset = true;
  const materials = [new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial()];
  function prepare() {
    const host = new THREE.Group(), root = new THREE.Group();
    const body = new THREE.Mesh(geometry, materials);
    body.scale.setScalar(2);
    const marker = new THREE.Mesh();
    marker.userData.worldSitePresentationFixtureId = 'marker_status';
    root.add(body, marker);
    const boundary = mount(root, 2);
    boundary.rotation.y = Math.PI / 2;
    host.add(boundary);
    return { host, boundary, body, marker };
  }
  const a = prepare();
  scene.add(a.host);
  const first = scene.userData.updateVigilCutaway;
  const pilot = new THREE.Vector3(), eye = new THREE.PerspectiveCamera();
  function show(x) {
    pilot.set(2 * x, 0, -100).applyQuaternion(a.boundary.quaternion).add(a.boundary.position);
    eye.position.copy(pilot).add(new THREE.Vector3(0, 314, -90));
    scene.userData.updateVigilCutaway(eye, pilot);
  }
  show(160);
  assert.equal(a.marker.visible, false);
  a.boundary.position.set(8000, 0, -5400);
  show(337);
  assert.deepEqual(a.body.geometry.groups.map(g => g.count), [3, 3], 'exit buffer keeps the cut stable');
  show(355);
  show(337);
  assert.deepEqual(a.body.geometry.groups.map(g => g.count), [6, 6], 'the same point does not immediately reopen it');
  assert.equal(a.marker.visible, true);
  const b = prepare();
  scratch.add(b.body.parent);
  assert.equal(scratch.userData.updateVigilCutaway, undefined, 'a staging scene never owns the site');
  b.boundary.add(b.body.parent);
  scene.add(b.host);
  assert.ok(scene.userData.updateVigilCutaway !== first);
  scene.remove(b.host);
  assert.ok(scene.userData.updateVigilCutaway === first);
  show(150);
  scene.remove(a.host);
  assert.equal(scene.userData.updateVigilCutaway, undefined);
  assert.equal(a.marker.visible, true);
  assert.deepEqual(a.body.geometry.groups, geometry.groups);
  scene.add(a.host);
  a.body.geometry.dispose();
  assert.equal(scene.userData.updateVigilCutaway, undefined);
  assert.equal(geometry.attributes.position.count, 12, 'disposing the local index leaves the source buffers alive');
});
