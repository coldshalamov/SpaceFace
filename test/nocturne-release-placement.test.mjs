import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { BufferGeometry, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial, Scene } from 'three';
import { light47aOpeningLandmarks } from '../src/core/newGameBoot.js';
import { NocturneContent } from '../src/render/nocturne/content.js';
import { NocturneRegistry } from '../src/render/nocturne/registry.js';

// Exercise the actual release lens positions, including meshopt quantization
// and the scan-arm transforms. No need to upload paint or boot a renderer.
async function fixtures(t, name, type, tier = 0) {
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const bytes = await readFile(new URL('../assets/ships/release/parts/places/' + name + '.glb', import.meta.url));
  const doc = await io.readBinary(bytes);
  const root = new Group();
  new Scene().add(root);
  for (const node of doc.getRoot().listNodes()) {
    if (!node.getName().startsWith('LOD' + tier + '_')) continue;
    for (const part of node.getMesh()?.listPrimitives() ?? []) {
      const paint = part.getMaterial();
      if (!paint?.getEmissiveFactor().some(c => c > 0)) continue;
      const material = new MeshStandardMaterial();
      material.name = paint.getName();
      material.emissive.fromArray(paint.getEmissiveFactor());
      const positions = part.getAttribute('POSITION'), xyz = [];
      for (let i = 0; i < positions.getCount(); ++i) xyz.push(...positions.getElement(i, []));
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new Float32BufferAttribute(xyz, 3));
      if (part.getIndices()) geometry.setIndex(Array.from(part.getIndices().getArray()));
      geometry.computeBoundingSphere();
      const lens = new Mesh(geometry, material);
      lens.name = node.getName();
      lens.matrix.fromArray(node.getWorldMatrix());
      lens.matrixAutoUpdate = false;
      root.add(lens);
    }
  }
  const data = { archetypeGlb: name };
  const entity = { id: 2, type, data, pos: { x: 0, z: 0 }, radius: 100 };
  if (type === 'wreck') {
    entity.radius = 92;
    root.scale.setScalar(92 / 27.6);
    data.scenarioActorId = 'carrier_wreck_bourse';
    light47aOpeningLandmarks({ carrier: entity });
  }
  const content = new NocturneContent(new NocturneRegistry());
  t.after(() => {
    content.dispose();
    for (const lens of root.children) { lens.geometry.dispose(); lens.material.dispose(); }
  });
  content.update({ entityList: [entity], simTime: 1 }, .25, null, { center: entity.pos, meshes: new Map([[2, root]]) });
  return Object.fromEntries(content.records.get(2).lights.map(row => [row.definition.id, row]));
}

test('the released jump gate lights opposite banks of the open lane', async t => {
  const { collar, return: back } = await fixtures(t, 'place_gate_jump_ring', 'gate');
  assert.ok(collar.source.position.z < 0 && back.source.position.z > 0);
  assert.notEqual(collar.socket, back.socket);
});

test('the released refinery and factory put light on their moving tools', async t => {
  for (const name of ['place_station_refinery', 'place_station_fab']) {
    const { work, process } = await fixtures(t, name, 'station');
    assert.match(work.socket.name, /MOTION_.*(SCAN|WRIST)_Lights_Cyan$/);
    assert.doesNotMatch(process.socket.name, /HOOK_NAV/);
  }
});

test('the released Bourse keeps distinct lights at all three levels of detail', async t => {
  for (const tier of [0, 1, 2]) {
    const { warning_fore: fore, warning_aft: aft } = await fixtures(t, 'place_dead_hulk', 'wreck', tier);
    assert.match(fore.socket.name, /HOOK_NAV_PORT$/);
    assert.match(aft.socket.name, /Beacon_Amber$/);
    assert.ok(fore.source.position.distanceTo(aft.source.position) > 46);
  }
});
