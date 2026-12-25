import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

// Render packages carry their KTX2 maps either embedded in the GLB binary chunk or as
// external `_shared/images/<sha>.ktx2` references (the December asset bank re-exported
// them that way), so surface identity is the image bytes either way, not the carrier.
export function readRenderPackage(key) {
  const bytes = readFileSync(new URL(`../../assets/ships/release/render-packages/${key}/render.glb`, import.meta.url));
  const jsonLength = bytes.readUInt32LE(12);
  return { key, bytes, gltf: JSON.parse(bytes.subarray(20, 20 + jsonLength)), binStart: 20 + jsonLength + 8 };
}

export function textureImageIndex(gltf, textureIndex) {
  const texture = gltf.textures?.[textureIndex];
  if (!texture) return null;
  const source = texture.extensions?.KHR_texture_basisu?.source ?? texture.source;
  return Number.isInteger(source) ? source : null;
}

export function baseColorImageIndex(gltf, name) {
  const material = gltf.materials?.find((entry) => entry.name === name);
  const texture = material?.pbrMetallicRoughness?.baseColorTexture;
  return texture ? textureImageIndex(gltf, texture.index) : null;
}

export function imageHash(pkg, imageIndex) {
  const image = pkg.gltf.images?.[imageIndex];
  if (!image) return null;
  if (Number.isInteger(image.bufferView)) {
    const view = pkg.gltf.bufferViews[image.bufferView];
    const start = pkg.binStart + (view.byteOffset || 0);
    return createHash('sha1').update(pkg.bytes.subarray(start, start + view.byteLength)).digest('hex');
  }
  if (typeof image.uri === 'string' && image.uri) {
    const packageDir = new URL(`../../assets/ships/release/render-packages/${pkg.key}/`, import.meta.url);
    return createHash('sha1').update(readFileSync(new URL(image.uri, packageDir))).digest('hex');
  }
  return null;
}

export function baseColorHash(pkg, name) {
  const index = baseColorImageIndex(pkg.gltf, name);
  return index === null ? null : imageHash(pkg, index);
}

export function normalImageIndex(gltf, name) {
  const material = gltf.materials?.find((entry) => entry.name === name);
  const texture = material?.normalTexture;
  return texture ? textureImageIndex(gltf, texture.index) : null;
}

export function primitiveCount(gltf) {
  return gltf.meshes.reduce((count, mesh) => count + mesh.primitives.length, 0);
}

export function primitivesForMaterial(gltf, name) {
  const index = gltf.materials.findIndex((material) => material.name === name);
  if (index < 0) return [];
  return gltf.meshes.flatMap((mesh) => mesh.primitives).filter((primitive) => primitive.material === index);
}
