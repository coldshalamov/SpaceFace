import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { BufferAttribute, BufferGeometry, Mesh, Raycaster, Vector3 } from 'three';
import { formConveyorTruss } from '../scripts/engine/form-conveyor-truss.mjs';

const file = fileURLToPath(new URL('../assets/ships/parts/places/place_conveyor_truss.glb', import.meta.url));
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

test('the ore bridge finish repeats exactly and protects shared far warning indices', async () => {
  const doc = await io.read(file);
  const before = await io.writeBinary(doc);
  formConveyorTruss(doc);
  assert.ok(Buffer.from(before).equals(await io.writeBinary(doc)));

  // Forge can reuse a single index accessor for both identical hazard bands.
  const warning = level => doc.getRoot().listMeshes().find(m => m.getName() === `LOD${level}_Warning`).listPrimitives()[0];
  const far = warning(2).getIndices();
  const original = far.getArray().slice();
  warning(1).setIndices(far);
  formConveyorTruss(doc);
  assert.ok(warning(1).getIndices() !== far);
  assert.deepEqual(warning(2).getIndices().getArray(), original);
});

test('the six ore bridge lights have seats and the drum faces clear their casings on both sides', async () => {
  const doc = await io.read(file);
  for (const level of [0, 1]) {
    const meshes = doc.getRoot().listMeshes().filter(m => m.getName().startsWith(`LOD${level}_`));
    const objects = meshes.flatMap(m => m.listPrimitives()).map(p => {
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(p.getAttribute('POSITION').getArray(), 3));
      geometry.setIndex(new BufferAttribute(p.getIndices().getArray(), 1));
      return new Mesh(geometry);
    });
    assert.equal(objects.length, 6);
    assert.ok(objects.reduce((n, m) => n + m.geometry.index.count / 3, 0) <= (level ? 1400 : 2900));
    const hit = (x, y, z, a, b, c) => new Raycaster(
      new Vector3(x, y, z), new Vector3(a, b, c)).intersectObjects(objects)[0]?.point;
    for (const sign of [-1, 1]) {
      assert.ok(hit(11.5, 5.4, sign * 4, 0, 0, -sign)?.z * sign > 2.41, 'drive proud of the hazard band');
      assert.ok(hit(-11.5, 4.2, sign * 4, 0, 0, -sign)?.z * sign > 2.1, 'feed proud of the housing');
    }
    assert.ok(hit(11.5, 6.78, 3, 0, 0, -1)?.z > 2.2, 'drive beacon support');
    for (const x of [-7.6, -3.8, 0, 3.8, 7.6]) {
      assert.ok(hit(x, 7.245, 3, 0, 0, -1)?.z > 1.7, 'lamp seat');
      assert.ok(hit(x + .5, 5.97, 1.31, -1, 0, 0)?.x > x, 'arm mounted to the gallery');
    }
  }
});
