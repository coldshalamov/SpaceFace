import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { fitPressureTank } from '../src/render/salvageFittings.js';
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

test('the Sedna tank fits its old envelope and shares one set of fitted buffers across wrecks', async () => {
  const model = await readModel('aftermath-aft-pressure-tank');
  const a = model.clone(), b = model.clone();
  fitPressureTank(a);
  fitPressureTank(b);
  sameFit(model, a);
  assert.ok(triangles(a) > triangles(model));
  for (const [i, original] of model.children.entries()) {
    const { geometry, material } = a.children[i];
    assert.notEqual(geometry, original.geometry);
    assert.equal(geometry, b.children[i].geometry);
    assert.equal(material, original.material);
    assert.ok(geometry.index.array.every(j => j < geometry.attributes.position.count));
    for (const attr of Object.values(geometry.attributes)) assert.ok(attr.array.every(Number.isFinite));
    let retired = 0;
    geometry.addEventListener('dispose', () => retired++);
    original.geometry.dispose();
    assert.equal(retired, 1);
  }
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
