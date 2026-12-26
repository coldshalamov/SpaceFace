// GLB decoding hashes each embedded image once. The texture bank owns the
// live users, sampler views, upload leases and lifetime of the shared pixels.
import { scheduleGltfCompile } from './decodeTasks.js';
import { adoptTextureImageSource, sharedImageStats, resetTextureBankForTests } from './textureBank.js';

let hashedBytesTotal = 0;
let hashMsTotal = 0;
let digestCalls = 0;
let digestMemoHits = 0;
// ArrayBuffer -> `${byteOffset}:${byteLength}:${mimeType}` -> Promise<key>. WeakMap so a cached
// GLB body that gets re-parsed reuses its image digests; entries die with the buffer.
let keyMemoByBuffer = new WeakMap();

const clock = () => (typeof performance !== 'undefined' && performance.now
  ? performance.now() : Date.now());

function fnv1a64Hex(bytes) {
  // Two 32-bit FNV-1a lanes over alternating bytes form the 64-bit content hash.
  let lo = 0x811c9dc5;
  let hi = 0x811c9dc5;
  const length = bytes ? bytes.byteLength : 0;
  for (let i = 0; i < length; i += 2) {
    lo = Math.imul((lo ^ bytes[i]) >>> 0, 0x01000193) >>> 0;
    if (i + 1 < length) hi = Math.imul((hi ^ bytes[i + 1]) >>> 0, 0x01000193) >>> 0;
  }
  return hi.toString(16).padStart(8, '0') + lo.toString(16).padStart(8, '0');
}

function asByteView(bytes) {
  if (!bytes) return null;
  if (bytes instanceof Uint8Array) return bytes;
  if (bytes instanceof ArrayBuffer) return new Uint8Array(bytes);
  if (ArrayBuffer.isView(bytes)) {
    return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  return null;
}

const EMPTY_BYTES = new Uint8Array(0);

async function contentDigestHex(view) {
  const subtle = globalThis.crypto && globalThis.crypto.subtle;
  if (subtle && typeof subtle.digest === 'function') {
    const digest = await subtle.digest('SHA-256', view || EMPTY_BYTES);
    const out = new Uint8Array(digest);
    let hex = '';
    for (let i = 0; i < out.length; i++) hex += out[i].toString(16).padStart(2, '0');
    return `sha256:${hex}`;
  }
  return `fnv1a:${fnv1a64Hex(view)}`;
}

function keyMemoForBuffer(buffer) {
  if (!buffer) return null;
  let memo = keyMemoByBuffer.get(buffer);
  if (!memo) {
    memo = new Map();
    keyMemoByBuffer.set(buffer, memo);
  }
  return memo;
}

/**
 * The content key for bytes whose SHA-256 the package loader already verified (build-time pin
 * plus declared byte length). Formatted exactly like `imageSourceKeyAsync`'s SHA-256 keys so a
 * verified external map and an embedded copy of the same bytes share one dedupe/bank identity
 * with no second hashing pass. Returns null for unverified digests or lengths.
 */
export function verifiedImageSourceKey(sha256, byteLength, mimeType) {
  const digest = String(sha256 || '').toLowerCase();
  const length = Number(byteLength);
  if (!/^[a-f0-9]{64}$/.test(digest) || !Number.isInteger(length) || length < 0) return null;
  return `sha256:${digest}:${length}:${String(mimeType || '')}`;
}

/** Seed the same range key an embedded image of these verified bytes would compute. */
export function rememberVerifiedImageSourceKey(bytes, sha256, mimeType) {
  const view = asByteView(bytes);
  if (!view) return;
  const key = verifiedImageSourceKey(sha256, view.byteLength, mimeType);
  if (!key) return;
  const mime = String(mimeType || '');
  keyMemoForBuffer(view.buffer).set(`${view.byteOffset}:${view.byteLength}:${mime}`,
    Promise.resolve(key));
}

/**
 * Async content key: native SHA-256 via crypto.subtle where available (the digest runs on the
 * platform's own path, not a JS byte loop), FNV-1a otherwise. Memoised by the bytes' underlying
 * buffer so re-parsing a cached GLB never rehashes an image, and an in-flight digest promise is
 * shared between concurrent parses of the same range.
 */
export function imageSourceKeyAsync(bytes, byteLength, mimeType) {
  const view = asByteView(bytes);
  const length = Number.isInteger(byteLength) ? byteLength : (view ? view.byteLength : 0);
  const mime = String(mimeType || '');
  const memoKey = `${view ? view.byteOffset : 0}:${length}:${mime}`;
  const memo = keyMemoForBuffer(view?.buffer);
  const cached = memo && memo.get(memoKey);
  if (cached) {
    digestMemoHits++;
    return cached;
  }
  const start = clock();
  const promise = contentDigestHex(view)
    .then((hex) => `${hex}:${length}:${mime}`)
    .then((key) => {
      hashMsTotal += clock() - start;
      hashedBytesTotal += length;
      digestCalls++;
      return key;
    });
  if (memo) memo.set(memoKey, promise);
  return promise;
}

const MATERIAL_TEXTURE_KEYS = [
  'map', 'normalMap', 'bumpMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap',
  'alphaMap', 'specularMap', 'specularColorMap', 'specularIntensityMap', 'clearcoatMap',
  'clearcoatNormalMap', 'clearcoatRoughnessMap', 'sheenColorMap', 'sheenRoughnessMap',
  'transmissionMap', 'thicknessMap', 'iridescenceMap', 'iridescenceThicknessMap',
  'anisotropyMap', 'displacementMap', 'lightMap', 'envMap', 'matcap', 'gradientMap',
];

/**
 * Dedupe pass for a document the official GLTFLoader just parsed: for every material texture that
 * traces through `parser.associations` to an embedded GLB image, hash that image's bufferView
 * bytes and adopt the canonical source for the content key. Compressed textures are skipped —
 * the embedded-KTX2 plugin already dedupes them at decode time (clone keeps the mipmap chain,
 * which a bare source swap would lose). Returns the number of textures registered.
 */
// External images already have verified source keys. Compressed textures use
// the texture bank. Neither needs to hold a decode slot for another frame.
export function scheduleTextureDedupe(gltf, decodeClass, token, trace) {
  const parser = gltf?.parser;
  if (!parser?.extensions?.KHR_binary_glTF || !(parser.associations instanceof Map)
      || !parser.json?.images?.some(image => Number.isInteger(image?.bufferView))) return;
  // Check the decoded type, so an uncompressed fallback still gets shared.
  for (const object of parser.associations.keys()) {
    if (!object?.isTexture || object.isCompressedTexture) continue;
    trace?.('dedupe:queued');
    return scheduleGltfCompile(() => {
      trace?.('dedupe:start');
      return dedupeGltfTextureSources(gltf);
    }, decodeClass, token).then(() => trace?.('dedupe:complete'));
  }
}

export async function dedupeGltfTextureSources(gltf) {
  const parser = gltf && gltf.parser;
  const json = parser && parser.json;
  const associations = parser && parser.associations;
  if (!json || !(associations instanceof Map)) return 0;
  const binary = parser.extensions && parser.extensions.KHR_binary_glTF;
  // Reading .body on the vendored loader copies the entire BIN chunk.
  // A stock parser or an already materialized chunk has no lazy range.
  const range = binary?.bodyRange?.();
  const body = range?.source ?? binary?.body;
  const length = range?.byteLength ?? body?.byteLength;
  const images = json.images;
  const textures = json.textures;
  const bufferViews = json.bufferViews;
  const buffers = json.buffers;
  if (!Array.isArray(images) || !Array.isArray(textures)) return 0;
  // Only GLB-embedded bytes are content-keyed; an external URI buffer means the bufferView
  // offsets are not relative to `body`.
  const singleEmbeddedBuffer = Array.isArray(buffers)
    && buffers.length === 1 && buffers[0] && buffers[0].uri === undefined;
  const keyByImageIndex = new Map();
  const imageKeyFor = (index) => {
    if (keyByImageIndex.has(index)) return keyByImageIndex.get(index);
    let promise = Promise.resolve(null);
    const image = images[index];
    if (singleEmbeddedBuffer && body && image && Number.isInteger(image.bufferView)) {
      const view = Array.isArray(bufferViews) && bufferViews[image.bufferView];
      const offset = view?.byteOffset ?? 0;
      if (view && (view.buffer === undefined || view.buffer === 0)
        && Number.isSafeInteger(offset) && offset >= 0 && Number.isSafeInteger(view.byteLength)
        && view.byteLength > 0 && offset + view.byteLength <= length) {
        const bytes = new Uint8Array(body, (range?.byteOffset ?? 0) + offset, view.byteLength);
        promise = imageSourceKeyAsync(bytes, view.byteLength, image.mimeType || '');
      }
    }
    keyByImageIndex.set(index, promise);
    return promise;
  };
  const seenTextures = new Set();
  const pending = [];
  const collect = (texture) => {
    if (!texture || !texture.isTexture || seenTextures.has(texture)) return;
    seenTextures.add(texture);
    if (texture.isCompressedTexture) return;
    const association = associations.get(texture);
    const textureIndex = association && association.textures;
    const textureDef = Number.isInteger(textureIndex) ? textures[textureIndex] : null;
    if (!textureDef) return;
    const sourceIndex = Number.isInteger(textureDef.source) ? textureDef.source
      : textureDef.extensions && textureDef.extensions.KHR_texture_basisu
        ? textureDef.extensions.KHR_texture_basisu.source
        : null;
    if (!Number.isInteger(sourceIndex)) return;
    pending.push({ texture, sourceIndex });
  };
  const visitMaterial = (material) => {
    if (!material) return;
    for (const slot of MATERIAL_TEXTURE_KEYS) collect(material[slot]);
  };
  const sceneList = gltf.scenes && gltf.scenes.length ? gltf.scenes : (gltf.scene ? [gltf.scene] : []);
  for (const scene of sceneList) {
    if (!scene || typeof scene.traverse !== 'function') continue;
    scene.traverse((object) => {
      const material = object.material;
      if (Array.isArray(material)) material.forEach(visitMaterial);
      else visitMaterial(material);
    });
  }
  // All distinct images digest concurrently — the memo keeps one image hashed once even when
  // several texture slots reference it.
  const keys = await Promise.all(pending.map((p) => imageKeyFor(p.sourceIndex)));
  for (let i = 0; i < pending.length; i++) {
    if (keys[i]) adoptTextureImageSource(keys[i], pending[i].texture);
  }
  return seenTextures.size;
}

export function imageSourceDedupeStats() {
  return {
    ...sharedImageStats(),
    digests: digestCalls,
    hashedBytes: hashedBytesTotal,
    hashMs: Math.round(hashMsTotal * 10) / 10,
    digestMemoHits,
  };
}

export function resetImageSourceDedupeForTests() {
  resetTextureBankForTests();
  hashedBytesTotal = 0;
  hashMsTotal = 0;
  digestCalls = 0;
  digestMemoHits = 0;
  keyMemoByBuffer = new WeakMap();
}
