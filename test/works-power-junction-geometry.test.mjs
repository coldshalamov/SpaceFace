import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

function glb(path) {
  const bytes = readFileSync(new URL(`../${path}`, import.meta.url));
  const jsonLength = bytes.readUInt32LE(12);
  return { bytes, json: JSON.parse(bytes.subarray(20, 20 + jsonLength)), bin: 28 + jsonLength };
}

test('power junction runs meet the enclosure and keep the shared family textures', () => {
  const source = glb('assets/ships/parts/works/place_works_conduit_power_junction.glb');
  const nodes = source.json.nodes.filter((node) => /LOD\d_Merged_Material_Atlas/.test(node.name || ''));
  assert.deepEqual(nodes.map((node) => node.name).sort(), ['LOD0_Merged_Material_Atlas', 'LOD1_Merged_Material_Atlas']);
  for (const node of nodes) {
    const primitive = source.json.meshes[node.mesh].primitives[0];
    const accessor = source.json.accessors[primitive.attributes.POSITION];
    const view = source.json.bufferViews[accessor.bufferView];
    const start = source.bin + (view.byteOffset || 0) + (accessor.byteOffset || 0);
    const positions = Array.from({ length: accessor.count }, (_, i) => {
      const offset = start + i * (view.byteStride || 12);
      return [0, 4, 8].map((n) => source.bytes.readFloatLE(offset + n));
    });
    for (const axis of [0, 2]) for (const sign of [-1, 1]) {
      assert.ok(positions.some((p) => Math.abs(p[axis] - sign * 0.24) < 1e-5
        && Math.abs(p[2 - axis]) < 0.25 && p[1] < 0.2), `${node.name} ${axis} ${sign}`);
    }
  }
  function textureHashes(path) {
    const asset = glb(path);
    return asset.json.images.map((image) => {
      const view = asset.json.bufferViews[image.bufferView];
      const start = asset.bin + (view.byteOffset || 0);
      return createHash('sha256').update(asset.bytes.subarray(start, start + view.byteLength)).digest('hex');
    }).sort();
  }
  assert.deepEqual(textureHashes('assets/ships/release/parts/works/place_works_conduit_power_junction.glb'),
    textureHashes('assets/ships/release/parts/works/place_works_conduit_power_straight.glb'));
});
