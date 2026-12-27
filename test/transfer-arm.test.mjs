import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { BufferAttribute, BufferGeometry, Mesh, Raycaster, Vector3 } from 'three';
import { formTransferArm } from '../scripts/engine/form-transfer-arm.mjs';

test('transfer crane rests on four separate soles with the original work lighting exposed', async () => {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const doc = await io.read(fileURLToPath(new URL('../assets/ships/parts/places/place_transfer_arm.glb', import.meta.url)));
  const before = await io.writeBinary(doc);
  formTransferArm(doc);
  assert.ok(Buffer.from(before).equals(await io.writeBinary(doc)), 'stable across repeated source cooks');

  for (const level of [0, 1]) {
    const objects = doc.getRoot().listMeshes().filter(m => m.getName().startsWith(`LOD${level}_`))
      .flatMap(m => m.listPrimitives().map(p => {
        const g = new BufferGeometry();
        g.setAttribute('position', new BufferAttribute(p.getAttribute('POSITION').getArray(), 3));
        g.setIndex(new BufferAttribute(p.getIndices().getArray(), 1));
        const obj = new Mesh(g);
        obj.name = m.getName();
        return obj;
      }));
    assert.equal(objects.length, 9);
    assert.ok(objects.reduce((n, m) => n + m.geometry.index.count / 3, 0) <= (level ? 2100 : 4250));
    const hits = (x, y, z, dx, dy, dz) => new Raycaster(
      new Vector3(x, y, z), new Vector3(dx, dy, dz)).intersectObjects(objects);
    for (const side of [-1, 1]) {
      for (const x of [-3.8, -.2]) {
        const [sole, bed] = hits(x, -3, 1.7 * side, 0, 1, 0);
        assert.match(sole.object.name, /_Hull_aged$/);
        assert.match(bed.object.name, /_Armor$/);
        assert.ok(bed.distance - sole.distance > .15, 'no coplanar underside');
      }
      assert.match(hits(-2.6, 2, 1.9 * side, 0, -1, 0)[0].object.name, /_Beacon_Amber$/);
      assert.match(hits(-2, 2.6, 3 * side, 0, 0, -side)[0].object.name, /_Beacon_Amber$/);
    }
    assert.match(hits(-.91, 6.1, 3, 0, 0, -1)[0].object.name, /_Lights_Warm$/);
    assert.match(hits(16.8, 9.85, 2, 0, 0, -1)[0].object.name, /_Hull_aged$/, 'strobe seat');
    assert.match(hits(16.4, 7.5, 2, 0, 0, -1)[0].object.name, /_MechanicalDark$/, 'wire above jaws');
  }
});
