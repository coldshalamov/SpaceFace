// Decode a release GLB the way the game does (meshopt, quantized positions, node transforms) and return
// every mesh's vertices in model space. Release place bodies are quantized and meshopt-compressed, so
// reading POSITION bytes as float32 returns garbage; tests must decode.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { Matrix4, Vector3 } from 'three';

export async function readGlbWorldPositions(path) {
  const buf = readFileSync(path);
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error(`${path} is not a glTF binary`);
  const json = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString('utf8'));
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const document = await io.readBinary(new Uint8Array(buf));
  const meshes = [];
  for (const node of document.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const matrix = new Matrix4().fromArray(node.getWorldMatrix());
    for (const primitive of mesh.listPrimitives()) {
      const accessor = primitive.getAttribute('POSITION');
      const positions = [];
      for (let i = 0; i < accessor.getCount(); i += 1) {
        positions.push(new Vector3().fromArray(accessor.getElement(i, [])).applyMatrix4(matrix).toArray());
      }
      meshes.push({ name: mesh.getName(), material: primitive.getMaterial()?.getName(), positions });
    }
  }
  return { json, meshes, sha: createHash('sha256').update(buf).digest('hex') };
}
