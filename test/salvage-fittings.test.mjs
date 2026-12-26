import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { loadArenaAuthoredProps } from '../src/render/arenaSets/stageDeckUtils.js';

// Exercise the real material partitions and quantized coordinates without a GPU.
async function readModel(name, lod = '') {
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const doc = await io.read('assets/ships/release/render-packages/' + name + '/render.glb');
  const group = new THREE.Group();
  for (const node of doc.getRoot().listNodes()) {
    if (!node.getName().startsWith(lod)) continue;
    for (const p of node.getMesh()?.listPrimitives() || []) {
      const geometry = new THREE.BufferGeometry();
      for (const [key, source] of Object.entries({ position: 'POSITION', normal: 'NORMAL', uv: 'TEXCOORD_0', tangent: 'TANGENT' })) {
        const a = p.getAttribute(source);
        if (a) geometry.setAttribute(key, new THREE.BufferAttribute(a.getArray(), a.getElementSize(), a.getNormalized()));
      }
      geometry.setIndex(new THREE.BufferAttribute(p.getIndices().getArray(), 1));
      const m = p.getMaterial();
      const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
        name: m.getName(), metalness: m.getMetallicFactor(), roughness: m.getRoughnessFactor(),
      }));
      mesh.name = node.getName();
      mesh.applyMatrix4(new THREE.Matrix4().fromArray(node.getWorldMatrix()));
      group.add(mesh);
    }
  }
  return group;
}

function triangles(group) {
  return group.children.reduce((sum, mesh) => sum + mesh.geometry.index.count / 3, 0);
}

function sameFit(a, b) {
  const original = new THREE.Box3().setFromObject(a), fitted = new THREE.Box3().setFromObject(b);
  assert.ok(original.min.distanceTo(fitted.min) < .01 && original.max.distanceTo(fitted.max) < .01);
  assert.equal(a.children.length, b.children.length);
}

test('the six loose sections ship complete with one draw each, including the ruptured tank', async () => {
  let total = 0;
  for (const [name, size] of [
    ['aft-pressure-tank', [17,12.8,11.36]], ['aft-engine-section', [19.19,14.85,25]],
    ['aft-cockpit-section', [12.5,21,15.63]], ['aft-cargo-module', [11.08,14.77,14.96]],
    ['wreck-corvette-turret', [16,6.55,7.3]], ['aft-weapon-spar', [28,7,5.33]],
  ]) {
    const model = await readModel('aftermath-' + name);
    const clone = model.clone();
    assert.equal(model.children.length, 1, name);
    const box = new THREE.Box3().setFromObject(model);
    assert.ok(box.getCenter(new THREE.Vector3()).length() < .01, name);
    assert.ok(box.getSize(new THREE.Vector3()).distanceTo(new THREE.Vector3(...size)) < .025, name);
    const { geometry, material } = model.children[0];
    assert.equal(clone.children[0].geometry, geometry);
    assert.equal(clone.children[0].material, material);
    assert.ok(geometry.index.array.every(j => j < geometry.attributes.position.count));
    for (const attr of Object.values(geometry.attributes)) assert.ok(attr.array.every(Number.isFinite));
    total += triangles(model);
    if (name === 'aft-pressure-tank') assert.ok(triangles(model) <= 1464);
  }
  assert.ok(total > 0 && total <= 15581, 'at most half the original geometry');
});

test('Cryo keeps its fitted freighter bounds and material draw count over repeated placements', async () => {
  const model = await readModel('dead-hulk', 'LOD1_');
  const primitives = model.children.map(({ name, geometry, material, matrix }) => ({ name, geometry, material, matrix }));
  const placements = [{ x: -88, z: 8, fit: 260 }, { x: 452, z: -86, fit: 260 }];
  async function stage(arenaId) {
    const parent = new THREE.Group();
    await loadArenaAuthoredProps({
      parent, arenaId, jobs: [['place_dead_hulk', placements, 'freighter']],
      renderer: {}, own: value => value, isActive: () => true, loadPart: () => ({ primitives }),
    });
    return parent;
  }
  const normal = await stage('lagrange_crucible'), cryo = await stage('cryo_drift');
  sameFit(normal, cryo);
  const extra = (triangles(cryo) - triangles(normal)) / placements.length;
  assert.ok(extra > 0 && extra <= 210);
});
