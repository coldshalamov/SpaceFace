import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function readPanelSurfaces(key, roles) {
  const bytes = readFileSync(new URL(`../assets/ships/release/render-packages/${key}/render.glb`, import.meta.url));
  const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
  const primitives = gltf.meshes.flatMap(mesh => mesh.primitives);
  assert.equal(primitives.length, 2, key);
  const imageFor = (slot) => gltf.images[gltf.textures[slot.index].extensions.KHR_texture_basisu.source];
  return roles.map(role => {
    const index = gltf.materials.findIndex(material => material.name === role);
    assert.notEqual(index, -1, role);
    const material = gltf.materials[index];
    const surface = primitives.filter(primitive => primitive.material === index);
    assert.ok(surface.length, role);
    for (const primitive of surface) assert.notEqual(primitive.attributes.TEXCOORD_0, undefined, role);
    assert.ok(material.pbrMetallicRoughness.baseColorTexture, role);
    assert.ok(material.normalTexture, role);
    return { material, albedo: imageFor(material.pbrMetallicRoughness.baseColorTexture), normal: imageFor(material.normalTexture) };
  });
}

test('Io Reach Wreck uses opaque salvaged alloy and shared relief on both mapped surfaces', () => {
  const [nave, transept] = readPanelSurfaces('io-reach-wreck', ['NaveHull', 'TranseptStub']);
  assert.equal(nave.albedo, transept.albedo);
  assert.equal(nave.albedo.name, 'io_reach_salvaged_alloy');
  assert.equal(nave.albedo.mimeType, 'image/ktx2');
  assert.ok(Number.isInteger(nave.albedo.bufferView));
  assert.equal(nave.normal, transept.normal);
  assert.equal(nave.normal.name, 'io_reach_structural_relief');
  assert.equal(nave.normal.mimeType, 'image/ktx2');
  assert.ok(Number.isInteger(nave.normal.bufferView));
  assert.notEqual(nave.albedo, nave.normal);
  for (const { material } of [nave, transept]) {
    assert.equal(material.alphaMode ?? 'OPAQUE', 'OPAQUE');
    // glTF omits the identity factor when the paint comes from the map and vertex colours.
    const rgba = material.pbrMetallicRoughness.baseColorFactor ?? [1, 1, 1, 1];
    assert.equal(rgba[3], 1);
    assert.ok((material.normalTexture.scale ?? 1) > 0, 'shared relief must be visible');
  }
});

test('Nyx False Gate retains its mapped shared panel image', () => {
  const [gate] = readPanelSurfaces('nyx-false-gate', ['GateRing']);
  assert.equal(gate.albedo.name, 'authority_panels');
  assert.match(gate.albedo.uri, /^\.\.\/_shared\/images\/[a-f0-9]{64}\.ktx2$/);
});
