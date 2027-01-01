import test from 'node:test';
import assert from 'node:assert/strict';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { Matrix4, Ray, Vector3 } from 'three';

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

// Probe the packaged, quantized geometry. A material count alone cannot tell
// us that a sealed ballast weight has swallowed its lamp.
async function sightline(key) {
  const doc = await io.read('assets/ships/release/render-packages/' + key + '/render.glb');
  const parts = [];
  doc.getRoot().getDefaultScene().traverse(node => {
    if (!node.getMesh() || /^COLLISION|^UCX_/.test(node.getName())) return;
    const world = new Matrix4().fromArray(node.getWorldMatrix());
    for (const p of node.getMesh().listPrimitives()) {
      const pos = p.getAttribute('POSITION');
      const points = Array.from({ length: pos.getCount() }, (_, i) =>
        new Vector3().fromArray(pos.getElement(i, [])).applyMatrix4(world));
      const indices = p.getIndices()?.getArray() ?? points.map((_, i) => i);
      parts.push({ name: node.getName(), surface: p.getMaterial().getName(), points, indices });
    }
  });
  assert.ok(parts.length, key);
  return (level, eye, target) => {
    const ray = new Ray(eye, target.clone().sub(eye).normalize());
    const hit = new Vector3();
    let nearest = Infinity, face = null;
    for (const { name, surface, points, indices } of parts) {
      if (/^LOD\d/.test(name) && !name.startsWith('LOD' + level + '_')) continue;
      for (let i = 0; i < indices.length; i += 3) {
        if (ray.intersectTriangle(points[indices[i]], points[indices[i + 1]], points[indices[i + 2]], true, hit)) {
          const distance = eye.distanceToSquared(hit);
          if (distance < nearest) { nearest = distance; face = surface; }
        }
      }
    }
    return face;
  };
}

test('Iron Maw exposes three recessed drives while the liners mask their edges', async () => {
  const cast = await sightline('iron-maw');
  for (const level of [0, 1, 2]) {
    for (const z of [-9, 0, 9]) {
      const aft = y => cast(level, new Vector3(-50, y, z), new Vector3(0, y, z));
      assert.equal(aft(.5), 'Material_Thruster');
      assert.equal(aft(2.01), 'Material_Thruster');
      assert.equal(aft(2.68), 'Material_Mechanical');
    }
    if (level === 2) continue;
    for (const side of [-1, 1]) for (let i = 0; i < 9; i++) {
      const x = 2 - (i + .5) * 11 / 9;
      const window = cast(level, new Vector3(x, 2.4, 42 * side), new Vector3(x, 2.4, 0));
      assert.match(window ?? '', /Emissive_Warm/);
    }
  }
});

test('the ash marker shows its ember through the cage from above and from the lane', async () => {
  const cast = await sightline('ash-pin');
  for (const level of [0, 1, 2]) {
    for (const x of [0, 4]) {
      const lamp = new Vector3(.55, 1.2, .25);
      const hit = cast(level, lamp.clone().add(new Vector3(x, 8, 0)), lamp);
      assert.match(hit ?? '', /Emissive_Amber/, 'covered ember at level ' + level);
    }
  }
});

test('the six dim lane markers face out of the ballast where fitted', async () => {
  const cast = await sightline('lane-pin');
  for (const level of [0, 1]) {
    for (let i = 0; i < 6; i++) {
      const a = Math.PI * i / 3;
      const at = (radius, y) => new Vector3(Math.sin(a) * radius, y, Math.cos(a) * radius);
      const hit = cast(level, at(12, 6), at(4.914, -.5));
      assert.match(hit ?? '', /Emissive_Amber/, 'covered marker ' + i + ' at level ' + level);
    }
  }
});

test('the Watcher still frames empty space and keeps its lens on the wake side', async () => {
  const cast = await sightline('triton-aperture-monolith');
  const look = (y, z) => cast(0, new Vector3(2, y, z), new Vector3(0, y, z));
  for (const y of [.34, .95, 1.51]) {
    for (const z of [-.22, 0, .22]) assert.equal(look(y, z), null);
  }
  assert.match(look(1.82, 0) ?? '', /ApertureLamp/);
  assert.match(look(.95, .364) ?? '', /MonolithStone/);
});

test('crew windows face out on all six claim wheels, including the two armoured lower cabins', async () => {
  const offset = 13.5 / Math.SQRT2;
  for (const [key, x, y, rise] of [
    ['claim-outpost-base', offset, -offset, 3.2],
    ['claim-outpost-relay', offset, -offset, 1.76],
    ['outpost-catcher', offset, -offset, 1.76],
    ['outpost-fence', offset, -offset, 1.92],
    ['claim-outpost-refinery', 0, -26, 1.92],
    ['outpost-bastion', 0, -30, 1.76],
  ]) {
    const cast = await sightline(key);
    for (const level of [0, 1]) {
      for (const v of [y - rise, y + rise]) {
        const hit = cast(level, new Vector3(x, v, -60), new Vector3(x, v, 0));
        assert.match(hit ?? '', /Emissive_Warm/, key + ' crew deck at level ' + level);
      }
    }
  }
});

test('transponder strips face the lane and the scanner heads leave its centre open', async () => {
  const cast = await sightline('transponder-gate');
  for (const level of [0, 1, 2]) {
    for (const z of [-3, 0, 3]) {
      assert.equal(cast(level, new Vector3(3, 6.4, z), new Vector3(-3, 6.4, z)), null);
    }
    if (level === 2) continue; // The distant export omits the small side lamps.
    for (const side of [-1, 1]) {
      for (const y of [2.4, 4.4, 6.4, 8.4, 10.4]) {
        const hit = cast(level, new Vector3(0, y, side * 6), new Vector3(0, y, side * 10));
        assert.match(hit ?? '', /Emissive_Cyan/);
      }
    }
  }
});
