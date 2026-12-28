import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { installVisualOverrides, lodStandInFor } from '../src/render/visualOverrides.js';
import { intactCarriageGeometry } from '../src/render/ships/hostileFittings.js';
import { canonicalizeAuthoredProgramState } from '../src/render/programCanon.js';
import { joinStandInBatch } from '../src/render/standInBatch.js';

test('waiting Swarmers keep their swept enamel wings in the three existing hull draws', () => {
  const part = (name, color, map = null) => ({
    name: 'LOD2_MOTION_HULL_CORE_' + name, tags: { lod: 'lod2' },
    geometry: new THREE.BoxGeometry(16, 1, 3),
    material: new THREE.MeshStandardMaterial({ color, map }),
  });
  const record = {
    assetId: 'SF_WHOLESHIP_ASHLINE_DART', bounds: { size: [16, 2, 7] },
    primitives: [part('Hull', 0xd9981e, new THREE.Texture()), part('Mechanical', 0x858a90, new THREE.Texture()),
      part('CANOPY', 0x101924)],
  };
  const ship = { type: 'ship', radius: 12, team: 1, data: { lootTableId: 'wasp_swarmer' } };
  const leaves = marker => marker.userData.standInMergedGroup.children;
  const plain = leaves(lodStandInFor({ ...ship, team: 0 }, record));
  const cooked = leaves(lodStandInFor({ type: 'ship' }, record, null, {}));
  const marker = lodStandInFor(ship, record);
  const fitted = leaves(marker);
  assert.equal(fitted.length, 3);
  for (const [i, mesh] of fitted.entries()) {
    assert.equal(mesh.material.uuid, plain[i].material.uuid);
    assert.equal(mesh.geometry.uuid, cooked[i].geometry.uuid);
  }
  const wing = intactCarriageGeometry('wasp_swarmer');
  const bare = plain[2].geometry, combined = fitted[2].geometry;
  assert.equal(combined.index.count, bare.index.count + wing.index.count);
  assert.ok(Math.abs(combined.boundingBox.max.z * marker.scale.z - .649 * ship.radius) < 1e-5);
  assert.deepEqual(combined.attributes.color.array.slice(bare.attributes.color.array.length), wing.attributes.color.array);
  assert.ok(fitted[0].geometry.attributes.color.getX(0) < .1);
  assert.ok(plain[0].geometry.attributes.color.getX(0) > .6);
  assert.equal(record.primitives[0].material.color.getHex(), 0xd9981e);
  const scene = new THREE.Scene();
  for (let i = 0; i < 10; ++i) assert.ok(joinStandInBatch(scene, {}, lodStandInFor(ship, record)));
  assert.equal(scene.children.length, 3);
});

test('authored stand-in color prevents bright textured surfaces from becoming white while loading', () => {
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff });
  material.userData.spacefaceStandInColor = [.096, .096, .0936];
  const record = { url: 'test/stand-in-color.glb', assetId: 'SF_TEST_COLOR',
    bounds: { min: [-1,-.5,-.5], max: [1,.5,.5], size: [2,1,1], center: [0,0,0] },
    residency: { state: 'resident' }, primitives: [{ key: 'a', name: 'LOD2_Hull',
      geometry: new THREE.BoxGeometry(2,1,1), material, matrix: new THREE.Matrix4(), tags: { lod: 'lod2' } }] };
  const factory = { build() { return new THREE.Group(); } };
  installVisualOverrides(factory, { releaseMode: true, directAuthoredMount: true, admissionStandInRecord: () => record });
  const boundary = factory.build({ id: 94021, type: 'ship', isPlayer: true, alive: true, radius: 10, data: { defId: 'ship_kestrel' } });
  const substrate = boundary.children.find(child => child.userData?.authoredAdmissionSubstrate);
  const meshes = []; substrate.userData.resolvingMarker.traverse(o => { if (o.isMesh) meshes.push(o); });
  assert.equal(meshes.length, 1);
  assert.ok(Math.abs(meshes[0].geometry.getAttribute('color').getX(0) - .096) < .002);
  assert.equal(meshes[0].material.map, null, 'stand-in keeps its warmed map-free shader');
});

test('mirrored ship stand-ins keep decoded package UVs on their original corners', () => {
  const material = new THREE.MeshStandardMaterial({ map: new THREE.Texture() });
  const matrix = new THREE.Matrix4().makeScale(-2, 3, .5);
  for (const indexed of [true, false]) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([0,0,0, 1,0,1, 0,1,1], 3));
    if (indexed) {
      geometry.setIndex([0, 1, 2]);
      geometry.setAttribute('uv', new THREE.Uint16BufferAttribute([0,0, 65535,0, 0,65535], 2, true));
    } else {
      const data = new THREE.InterleavedBuffer(new Uint16Array([9,0,0, 8,65535,0, 7,0,65535]), 3);
      geometry.setAttribute('uv', new THREE.InterleavedBufferAttribute(data, 2, 1, true));
    }
    geometry.computeVertexNormals();
    const marker = lodStandInFor({ type: 'ship', radius: 1 }, {
      bounds: { size: [2, 3, .5] }, primitives: [{ geometry, matrix, material, name: 'Hull' }],
    });
    const [plate] = marker.userData.standInMergedGroup.children;
    assert.equal(plate.material.map, material.map);
    const { attributes: { position, normal, uv }, index } = plate.geometry;
    const points = [0, 1, 2].map(k => new THREE.Vector3().fromBufferAttribute(position, index ? index.getX(k) : k));
    const face = new THREE.Triangle(...points).getNormal(new THREE.Vector3());
    assert.ok(face.z > 0);
    for (let i = 0; i < position.count; i++) {
      assert.ok(face.dot(new THREE.Vector3().fromBufferAttribute(normal, i)) > .9999);
      assert.ok(uv.getX(i) === position.getX(i) / -2 && uv.getY(i) === position.getY(i) / 3);
    }
    assert.equal(geometry.attributes.uv.getX(1), 1, 'source buffers stay intact');
  }
});

test('wreck and ship stand-ins never spread a masked white light across the base paint', () => {
  const map = new THREE.Texture();
  const mask = new THREE.Texture();
  const hull = new THREE.MeshStandardMaterial({
    color: 0x364452, map, emissive: 0xffffff, emissiveMap: mask, emissiveIntensity: 3.4,
  });
  const record = { bounds: { size: [2, 1, 1] }, primitives: [
    { name: 'aft_engine_section_rupture', geometry: new THREE.BoxGeometry(2, 1, 1), material: hull },
  ] };
  const wreck = lodStandInFor({ type: 'wreck' }, record);
  assert.equal(wreck.children.length, 1);
  const proxy = wreck.children[0].material;
  assert.equal(proxy.map, map);
  assert.equal(proxy.emissive.getHex(), 0);
  assert.equal(proxy.emissiveMap, null);
  const ship = lodStandInFor({ type: 'ship' }, record);
  const [merged] = ship.userData.standInMergedGroup.children;
  assert.equal(merged.material.map, map);
  assert.ok(Math.abs(merged.geometry.attributes.color.getX(0) - hull.color.r) < 1e-6);
  assert.equal(hull.emissiveMap, mask);
  assert.equal(hull.emissiveIntensity, 3.4);
});

test('whole-part lamps keep their glow through program normalization and honor power-off', () => {
  const lamp = new THREE.MeshStandardMaterial({ emissive: 0x22aacc });
  const record = { bounds: { size: [1, 1, 1] }, primitives: [
    { name: 'Beacon', geometry: new THREE.BoxGeometry(), material: lamp },
  ] };
  const glow = () => lodStandInFor({ type: 'wreck' }, record).children[0].material.emissive.getHex();
  assert.equal(glow(), 0x22aacc);
  canonicalizeAuthoredProgramState(lamp);
  assert.equal(lamp.emissiveMap.isSpacefaceNeutralMap, true);
  assert.equal(glow(), 0x22aacc);
  lamp.emissiveIntensity = 0;
  assert.equal(glow(), 0);
});
