import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

test('station kits preserve their packed draw groups and images while mapping the shell', () => {
  const counts = {
    archive: 24, choir: 21, concord: 18, drift: 21, frontier: 26, fulfillment: 18, helix: 23,
    meridian: 20, pitborn: 26, quiet: 18, reach: 21, understory: 25, vael: 21, verge: 24,
  };
  const manifest = JSON.parse(readFileSync(new URL('../assets/ships/parts/parts_manifest.json', import.meta.url), 'utf8'));
  for (const [family, expected] of Object.entries(counts)) {
    const id = `var_station_kit_${family}_v01`, key = `var-station-kit-${family}-v01`;
    const part = manifest.parts.find((entry) => entry.id === id);
    assert.ok(part, id);
    const source = readFileSync(new URL(`../assets/ships/parts/${part.file}`, import.meta.url));
    assert.equal(source.length, part.bytes, id);
    const model = JSON.parse(source.subarray(20, 20 + source.readUInt32LE(12)));
    const far = model.nodes.filter(node => node.name?.startsWith('LOD2_') && node.mesh != null);
    assert.ok(far.some(node => node.name === 'LOD2_Hull'), `${id} keeps its shell at flight distance`);
    for (const node of far) {
      for (const primitive of model.meshes[node.mesh].primitives) {
        // Automatic decimation used to leave a lone triangle for a beacon or dish.
        const triangles = model.accessors[primitive.indices].count / 3;
        assert.ok(triangles >= 4, `${id}/${node.name} has a solid distant representation`);
      }
    }
    const packageUrl = new URL(`../assets/ships/release/render-packages/${key}/`, import.meta.url);
    const bytes = readFileSync(new URL('render.glb', packageUrl));
    const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
    // Each mapped surface family keeps its released KTX2 images, including shared sidecars.
    const { render } = JSON.parse(readFileSync(new URL('render-package.json', packageUrl), 'utf8'));
    const shared = new Map((render.resources ?? []).map(resource => [resource.uri, resource]));
    assert.ok(gltf.images.length >= 6, key);
    for (const image of gltf.images) {
      assert.equal(image.mimeType, 'image/ktx2', `${key}/${image.name}`);
      if (Number.isInteger(image.bufferView)) continue;
      const resource = shared.get(image.uri);
      assert.ok(resource, `${key}/${image.name} needs a declared shared image`);
      const imageBytes = readFileSync(new URL(resource.uri, packageUrl));
      assert.equal(imageBytes.length, resource.bytes, `${key}/${image.name}`);
      assert.equal(createHash('sha256').update(imageBytes).digest('hex'), resource.sha256, `${key}/${image.name}`);
    }
    assert.equal(gltf.meshes.reduce((n, mesh) => n + mesh.primitives.length, 0), expected, key);
    for (const name of ['Material_Armor', 'Material_Hull']) {
      const materialIndex = gltf.materials.findIndex((m) => m.name === name);
      assert.notEqual(materialIndex, -1, `${key}/${name}`);
      const material = gltf.materials[materialIndex];
      assert.equal(material.extras.spacefaceStationSurfaceV1, true, `${key}/${name}`);
      assert.ok(material.pbrMetallicRoughness.baseColorTexture, `${key}/${name}`);
      for (const mesh of gltf.meshes) for (const primitive of mesh.primitives) {
        if (primitive.material === materialIndex) assert.notEqual(primitive.attributes.TEXCOORD_0, undefined, `${key}/${name}`);
      }
    }
  }
});
