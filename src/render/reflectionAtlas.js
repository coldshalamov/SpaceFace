import { runtimeAssetUrl } from '../core/runtimeAssetUrl.js';
import { SPACE_REFLECTION_PMREM_CUBE_SIZE as SIZE } from './spaceReflectionEnvironment.js';

// Same GGX filter, texel addresses and mip bands as the live bake. Only the
// storage differs. A word holds RGB radiance with a shared five-bit exponent.
const WIDTH = 3 * SIZE, HEIGHT = 4 * SIZE;
const BYTE_COUNT = WIDTH * HEIGHT * 4;
const path = 'assets/background/env/deep_space_2k.cube.';
const asset = ext => runtimeAssetUrl(path + ext, import.meta.url);

function compatible(manifest, T) {
  return manifest?.schema === 'spaceface.reflectionAtlas.v1'
    && manifest.revision === T.REVISION && manifest.size === SIZE
    && manifest.width === WIDTH && manifest.height === HEIGHT
    && manifest.pixelFormat === 'rgb9-e5' && manifest.compression === 'gzip'
    && manifest.rawBytes === BYTE_COUNT && Number.isInteger(manifest.payloadBytes)
    && manifest.payloadBytes > 0 && manifest.payloadBytes <= BYTE_COUNT
    && /^[a-f0-9]{64}$/.test(manifest.sha256);
}

async function unpack(bytes) {
  // Consume straight into the final backing store, with a hard upper bound.
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const reader = stream.getReader();
  const target = new Uint8Array(BYTE_COUNT);
  let used = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    if (used + value.byteLength > BYTE_COUNT) {
      await reader.cancel();
      return null;
    }
    target.set(value, used);
    used += value.byteLength;
  }
  return used === BYTE_COUNT ? new Uint32Array(target.buffer) : null;
}

function dataTexture(T, data) {
  const texture = new T.DataTexture(data, WIDTH, HEIGHT, T.RGBFormat, T.UnsignedInt5999Type);
  texture.name = 'Deep space • prefiltered reflections';
  texture.mapping = T.CubeUVReflectionMapping;
  texture.colorSpace = T.LinearSRGBColorSpace;
  texture.magFilter = texture.minFilter = T.LinearFilter;
  texture.generateMipmaps = texture.flipY = false;
  texture.userData.sfFoundryIbl = true;
  texture.needsUpdate = true;
  return texture;
}

// A missing, stale, truncated or unsupported asset leaves the existing
// equirectangular and HDR paths in charge. Never bind an unverified atlas.
export async function loadReflectionAtlas(T, fetchImpl = globalThis.fetch) {
  if (!fetchImpl || typeof DecompressionStream !== 'function'
      || !globalThis.crypto?.subtle || T.UnsignedInt5999Type == null
      || new Uint8Array(new Uint32Array([1]).buffer)[0] !== 1) return null;
  try {
    const meta = await fetchImpl(asset('json'));
    if (!meta.ok) return null;
    const manifest = await meta.json();
    if (!compatible(manifest, T)) return null;
    // Binary assets can be immutable for a year on a stable installer origin.
    const res = await fetchImpl(asset('bin') + '?v=' + manifest.sha256);
    if (!res.ok) return null;
    const bytes = await res.arrayBuffer();
    if (bytes.byteLength !== manifest.payloadBytes) return null;
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    if (Array.from(hash, b => b.toString(16).padStart(2, '0')).join('') !== manifest.sha256) return null;
    const data = await unpack(bytes);
    return data && dataTexture(T, data);
  } catch {
    return null;
  }
}

// Retain only CPU pixels across GL epochs. A fresh Source keeps upload and
// disposal independent of old maps still held by the paced material rebind.
export function reflectionTarget(T, source, upload) {
  if (source?.mapping !== T.CubeUVReflectionMapping || !source.userData?.sfFoundryIbl) return null;
  const texture = dataTexture(T, source.image.data);
  try {
    upload(texture);
    return { texture, dispose: () => texture.dispose() };
  } catch (error) {
    texture.dispose();
    throw error;
  }
}
