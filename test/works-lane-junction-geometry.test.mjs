import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

function glb(path) {
  const bytes = readFileSync(new URL(`../${path}`, import.meta.url));
  const length = bytes.readUInt32LE(12);
  return { bytes, json: JSON.parse(bytes.subarray(20, 20 + length)), bin: 28 + length };
}

test('lane junction connects both belt LODs and retains the shared family textures', () => {
  const asset = glb('assets/ships/parts/works/place_works_conduit_lane_junction.glb');
  for (const lod of [0, 1]) for (const role of ['flow_mesh', 'Merged_Material_Atlas']) {
    const node = asset.json.nodes.find((item) => item.name === `LOD${lod}_${role}`);
    assert.ok(node, `LOD${lod} ${role}`);
    const primitive = asset.json.meshes[node.mesh].primitives[0];
    const accessor = asset.json.accessors[primitive.attributes.POSITION];
    const view = asset.json.bufferViews[accessor.bufferView];
    const start = asset.bin + (view.byteOffset || 0) + (accessor.byteOffset || 0);
    const positions = Array.from({ length: accessor.count }, (_, i) => {
      const offset = start + i * (view.byteStride || 12);
      return [0, 4, 8].map((n) => asset.bytes.readFloatLE(offset + n));
    });
    for (const axis of [0, 2]) for (const sign of [-1, 1]) {
      assert.ok(positions.some((p) => Math.abs(p[axis] - sign * 0.54) < 1e-5
        && Math.abs(p[2 - axis]) < 0.56), `${node.name} ${axis} ${sign}`);
    }
    if (role === 'Merged_Material_Atlas') {
      assert.ok(positions.some((p) => Math.abs(Math.abs(p[0]) - 0.55) < 1e-5
        && Math.abs(Math.abs(p[2]) - 0.55) < 1e-5), `${node.name} enclosure`);
    }
  }
  assert.equal(asset.json.nodes.some((node) => (node.name || '').startsWith('LOD2_')), false);
  function textures(path) {
    const g = glb(path);
    return g.json.images.map((image) => {
      const view = g.json.bufferViews[image.bufferView];
      const start = g.bin + (view.byteOffset || 0);
      return createHash('sha256').update(g.bytes.subarray(start, start + view.byteLength)).digest('hex');
    }).sort();
  }
  assert.deepEqual(textures('assets/ships/release/parts/works/place_works_conduit_lane_junction.glb'),
    textures('assets/ships/release/parts/works/place_works_conduit_lane_straight.glb'));
});
