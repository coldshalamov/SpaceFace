import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { BufferAttribute, BufferGeometry, Mesh, Raycaster, Vector3 } from 'three';
import { formContainerRack } from '../scripts/engine/form-container-rack.mjs';

test('freight rack skids clear the lamps, seats and two free bays at both approach distances', async () => {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const doc = await io.read(fileURLToPath(new URL('../assets/ships/parts/places/place_container_rack.glb', import.meta.url)));
  const before = await io.writeBinary(doc);
  formContainerRack(doc);
  assert.ok(Buffer.from(before).equals(await io.writeBinary(doc)), 'a repeat finish must not pile up geometry');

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
    assert.equal(objects.length, 12);
    assert.ok(objects.reduce((n, m) => n + m.geometry.index.count / 3, 0) <= (level ? 6100 : 14000));
    const hits = (x, y, z, dx, dy, dz) => new Raycaster(
      new Vector3(x, y, z), new Vector3(dx, dy, dz)).intersectObjects(objects);
    for (const side of [-1, 1]) {
      const [skid, beam] = hits(.41, -6, side * 3.288, 0, 1, 0);
      assert.match(skid.object.name, /_Mechanical$/);
      assert.match(beam.object.name, /_Armor$/);
      assert.ok(beam.distance - skid.distance > .05, 'no coincident underside');
      assert.ok(hits(3.7 + side, 7.255, -.8, -side, 0, 0)[0]?.distance < .55, 'winch clears trolley walls');
    }
    for (const x of [-3.7, 0, 3.7]) assert.match(hits(x, -3.93, -5, 0, 0, 1)[0].object.name, /_HOOK_NAV_STARBOARD$/);
    assert.equal(hits(-3.7, 1.5, -5, 0, 0, 1).length, 0);
    assert.equal(hits(3.7, 4, -5, 0, 0, 1).length, 0);
    assert.match(hits(0, 6.9, -4, 0, 0, 1)[0].object.name, /_Armor$/, 'continuous crane bearing');
  }
});
