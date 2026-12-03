// Embedded KTX2 textures straight to the transcoder.
//
// three's GLTFLoader loads every image stored inside a .glb by wrapping its bytes in a Blob, minting an
// object URL, and fetching that URL back before KTX2Loader.parse() ever runs. For release models
// (KHR_texture_basisu with the image in the binary chunk) that round trip moved each texture into the
// browser's blob store and back again: Blob + createObjectURL + fetch were ~0.57 s of main thread over a
// jump to Ceres and 8 s of flight there (2026-09-13 profile, design/perf/PERF_TOP10_AND_BACKLOG_2026-09-13.md).
//
// GLTFLoader keys its plugins by extension name, so registering this one replaces the built-in
// KHR_texture_basisu handler. It hands the bytes directly to KTX2Loader.parse(); everything else mirrors
// GLTFParser.loadTextureImage and loadImageSource in vendor/addons/loaders/GLTFLoader.js so the resulting
// texture is the same object the stock path produces. Images referenced by URI keep the stock path.
import {
  ClampToEdgeWrapping,
  LinearFilter,
  LinearMipmapLinearFilter,
  LinearMipmapNearestFilter,
  MirroredRepeatWrapping,
  NearestFilter,
  NearestMipmapLinearFilter,
  NearestMipmapNearestFilter,
  NoColorSpace,
  RepeatWrapping,
  SRGBColorSpace,
} from 'three';
import {
  adoptSharedImageSourceClone,
  claimSharedImageTexture,
  imageSourceKeyAsync,
  sharedImageTextureFor,
  texturePayloadIntact,
} from './imageSourceDedupe.js';
import {
  acquireCanonicalBankTexture,
  registerCanonicalBankTexture,
} from './textureBank.js';
import { dedupWarn, dedupError } from '../core/warnDedup.js';

const EXTENSION = 'KHR_texture_basisu';
// Records which userData keys a document's image extras applied, so a dedupe-shared clone can drop
// the first document's extras before stamping its own.
const APPLIED_EXTRAS_KEY = 'spacefaceAppliedImageExtras';
// A loader's simultaneous documents can request identical bytes before either transcode claims
// the shared source. Coalesce that window per loader (different GPU capabilities may differ).
const inFlightDecodes = new WeakMap();

async function sharedOrDecodedTexture(key, bytes, loader) {
  const cached = sharedImageTextureFor(key);
  if (cached) return cached;
  let pending = inFlightDecodes.get(loader);
  if (!pending) { pending = new Map(); inFlightDecodes.set(loader, pending); }
  const existing = pending.get(key);
  if (existing) {
    try {
      await existing;
      // The owner may have been disposed or CPU-detached before this waiter resumed.
      const shared = sharedImageTextureFor(key);
      if (shared) return shared;
    } catch (_) {
      // A failed transcode should not make another document lose its own independent chance.
      // Each waiter makes at most one fallback decode, matching the former failure isolation.
    }
  }
  // The transcoder detaches its input. Only copy verified shared bytes if a decode is needed.
  const buffer = bytes instanceof ArrayBuffer ? bytes : new Uint8Array(bytes).buffer;
  const decode = new Promise((resolve, reject) => loader.parse(buffer, resolve, reject))
    .then((texture) => claimSharedImageTexture(key, texture));
  pending.set(key, decode);
  try { return await decode; }
  finally { if (pending.get(key) === decode) pending.delete(key); }
}

const WEBGL_FILTERS = {
  9728: NearestFilter,
  9729: LinearFilter,
  9984: NearestMipmapNearestFilter,
  9985: LinearMipmapNearestFilter,
  9986: NearestMipmapLinearFilter,
  9987: LinearMipmapLinearFilter,
};

const WEBGL_WRAPPINGS = {
  33071: ClampToEdgeWrapping,
  33648: MirroredRepeatWrapping,
  10497: RepeatWrapping,
};

const SRGB_MATERIAL_TEXTURE_SLOTS = Object.freeze([
  'baseColorTexture',
  'emissiveTexture',
]);

function inspectTextureUsageInJson(json, textureIndex) {
  let colorSpace = '';
  let mixedColorSpace = false;
  let usesCloneTransform = false;
  const materials = Array.isArray(json && json.materials) ? json.materials : null;
  if (!materials) return { colorSpace: '', usesCloneTransform: false };
  const visitInfo = (info, isSrgb) => {
    if (!info || info.index !== textureIndex) return;
    if ((Number(info.texCoord) || 0) > 0) usesCloneTransform = true;
    if (info.extensions && info.extensions.KHR_texture_transform) usesCloneTransform = true;
    const roleSpace = isSrgb ? SRGBColorSpace : NoColorSpace;
    if (!colorSpace) colorSpace = roleSpace;
    else if (colorSpace !== roleSpace) mixedColorSpace = true;
  };
  for (let i = 0; i < materials.length; i++) {
    const mat = materials[i];
    if (!mat || typeof mat !== 'object') continue;
    const pbr = mat.pbrMetallicRoughness;
    if (pbr) {
      visitInfo(pbr.baseColorTexture, true);
      visitInfo(pbr.metallicRoughnessTexture, false);
    }
    visitInfo(mat.emissiveTexture, true);
    visitInfo(mat.normalTexture, false);
    visitInfo(mat.occlusionTexture, false);
    const ext = mat.extensions;
    if (ext && typeof ext === 'object') {
      for (const extDef of Object.values(ext)) {
        if (!extDef || typeof extDef !== 'object') continue;
        for (const [k, v] of Object.entries(extDef)) {
          if (v && typeof v === 'object' && v.index === textureIndex) {
            visitInfo(v, SRGB_MATERIAL_TEXTURE_SLOTS.includes(k) || /color/i.test(k));
          }
        }
      }
    }
  }
  return {
    colorSpace: mixedColorSpace ? '' : colorSpace,
    usesCloneTransform: usesCloneTransform || mixedColorSpace,
  };
}

function samplerDescriptorFor(json, textureDef) {
  const samplers = json.samplers || {};
  const sampler = samplers[textureDef.sampler] || {};
  const magFilter = WEBGL_FILTERS[sampler.magFilter] || LinearFilter;
  const minFilter = WEBGL_FILTERS[sampler.minFilter] || LinearMipmapLinearFilter;
  const wrapS = WEBGL_WRAPPINGS[sampler.wrapS] || RepeatWrapping;
  const wrapT = WEBGL_WRAPPINGS[sampler.wrapT] || RepeatWrapping;
  return {
    magFilter,
    minFilter,
    wrapS,
    wrapT,
    samplerKey: `${magFilter}:${minFilter}:${wrapS}:${wrapT}:0`,
  };
}

function applyTextureSamplerSettings(texture, samplerDesc, textureDef, sourceDef, colorSpace) {
  texture.flipY = false;
  if (!texture.name) texture.name = textureDef.name || sourceDef.name || '';
  texture.magFilter = samplerDesc.magFilter;
  texture.minFilter = samplerDesc.minFilter;
  texture.wrapS = samplerDesc.wrapS;
  texture.wrapT = samplerDesc.wrapT;
  texture.generateMipmaps = !texture.isCompressedTexture
    && texture.minFilter !== NearestFilter && texture.minFilter !== LinearFilter;
  if (colorSpace) texture.colorSpace = colorSpace;
  return texture;
}

export class EmbeddedKtx2TexturePlugin {
  constructor(parser) {
    this.parser = parser;
    this.name = EXTENSION;
    // GLTFLoader deliberately resolves a failed image as null and continues loading the model.
    // Retain the cause on this document's parser so asset diagnostics can identify a model that
    // rendered without its authored surface instead of treating it as a complete success.
    this.textureFailures = [];
  }

  loadTexture(textureIndex) {
    const parser = this.parser;
    const json = parser.json;
    const textureDef = json.textures[textureIndex];
    const extension = textureDef.extensions && textureDef.extensions[EXTENSION];
    if (!extension) return null;

    const loader = parser.options.ktx2Loader;
    if (!loader) {
      if (json.extensionsRequired && json.extensionsRequired.indexOf(EXTENSION) >= 0) {
        throw new Error('THREE.GLTFLoader: setKTX2Loader must be called before loading KTX2 textures');
      }
      // Assumes the extension is optional and a fallback texture is present.
      return null;
    }

    const sourceDef = json.images[extension.source];
    const verifiedExternalBytes = sourceDef?.uri
      ? parser.verifiedExternalKtx2Resources?.get(sourceDef.uri)
      : null;
    if (!sourceDef || (sourceDef.bufferView === undefined && !verifiedExternalBytes)
        || typeof loader.parse !== 'function') {
      return parser.loadTextureImage(textureIndex, extension.source, loader);
    }

    const cacheKey = `${sourceDef.uri || sourceDef.bufferView}:${textureDef.sampler}`;
    if (parser.textureCache[cacheKey]) {
      // See https://github.com/mrdoob/three.js/issues/21559.
      return parser.textureCache[cacheKey];
    }

    const samplerDesc = samplerDescriptorFor(json, textureDef);
    const usage = inspectTextureUsageInJson(json, textureIndex);
    const bankMeta = {
      samplerDesc,
      samplerKey: samplerDesc.samplerKey,
      colorSpace: usage.colorSpace,
      usesCloneTransform: usage.usesCloneTransform,
      textureDef,
      sourceDef,
    };

    const promise = loadEmbeddedSource(parser, extension.source, sourceDef, loader, bankMeta).then((texture) => {
      if (!texture.__sfFromCanonicalBank) {
        applyTextureSamplerSettings(texture, samplerDesc, textureDef, sourceDef, usage.colorSpace);
      } else {
        delete texture.__sfFromCanonicalBank;
      }
      parser.associations.set(texture, { textures: textureIndex });
      return texture;
    }).catch((error) => {
      this.textureFailures.push(Object.freeze({
        textureIndex,
        sourceIndex: extension.source,
        source: sourceDef.uri || `bufferView ${sourceDef.bufferView}`,
        message: error?.message || String(error),
      }));
      return null;
    });

    parser.textureCache[cacheKey] = promise;
    return promise;
  }
}

function loadEmbeddedSource(parser, sourceIndex, sourceDef, loader, bankMeta = null) {
  if (parser.sourceCache[sourceIndex] !== undefined) {
    // The cached texture is a tracked registry user; its clone carries the shared-source key in
    // userData, so re-adopting keeps the per-document refcount honest.
    return parser.sourceCache[sourceIndex].then((texture) => {
      // packageCpuDetach can release this texture's CPU payload after a proven GPU upload while
      // the parse is still in flight; cloning then mints empty mips that crash the next uploader.
      // The package bytes are immutable, so a real re-decode reproduces the same pixels.
      if (!texturePayloadIntact(texture)) return decodeEmbeddedSource(parser, sourceDef, loader, bankMeta);
      return adoptSharedImageSourceClone(texture.clone());
    });
  }

  const promise = decodeEmbeddedSource(parser, sourceDef, loader, bankMeta);
  parser.sourceCache[sourceIndex] = promise;
  return promise;
}

function decodeEmbeddedSource(parser, sourceDef, loader, bankMeta = null) {
  const verifiedExternalBytes = sourceDef.uri
    ? parser.verifiedExternalKtx2Resources?.get(sourceDef.uri)
    : null;
  const sourceBytes = verifiedExternalBytes
    ? Promise.resolve(verifiedExternalBytes)
    : transferableSourceBytes(parser, sourceDef.bufferView);
  return sourceBytes
    .then(async (bytes) => {
      // GFX-10 cross-GLB dedupe + Canonical GPU Texture Bank:
      // Key on the image bytes' SHA-256 content digest. When a canonical GPU-resident texture
      // already exists in textureBank for the exact (contentKey, samplerKey, colorSpace) and this
      // slot won't clone-transform it, return that canonical THREE.CompressedTexture handle
      // directly — skipping Basis WASM transcoding AND duplicate VRAM upload even after
      // packageCpuDetach released CPU mipmaps[].
      const view = bytes instanceof ArrayBuffer
        ? new Uint8Array(bytes)
        : new Uint8Array(bytes.buffer, bytes.byteOffset || 0, bytes.byteLength);
      const key = await imageSourceKeyAsync(view, bytes.byteLength, sourceDef.mimeType || 'image/ktx2');
      if (bankMeta && bankMeta.usesCloneTransform !== true) {
        const canonical = acquireCanonicalBankTexture(
          key,
          bankMeta.samplerKey,
          bankMeta.colorSpace,
          { allowDetachedGpuReuse: true },
        );
        if (canonical) {
          canonical.__sfFromCanonicalBank = true;
          return canonical;
        }
      }
      const decoded = await sharedOrDecodedTexture(key, bytes, loader);
      if (bankMeta && bankMeta.usesCloneTransform !== true && decoded && decoded.isCompressedTexture === true) {
        applyTextureSamplerSettings(
          decoded,
          bankMeta.samplerDesc,
          bankMeta.textureDef,
          bankMeta.sourceDef,
          bankMeta.colorSpace,
        );
        const canonical = registerCanonicalBankTexture(
          key,
          bankMeta.samplerKey,
          bankMeta.colorSpace,
          decoded,
          { allowDetachedGpuReuse: true },
        );
        canonical.__sfFromCanonicalBank = true;
        return canonical;
      }
      return decoded;
    })
    .then((texture) => {
      if (texture && texture.__sfFromCanonicalBank === true) {
        // Canonical bank textures preserve their shared metadata; still ensure mimeType/extras exist.
        if (!texture.userData.mimeType) texture.userData.mimeType = sourceDef.mimeType || 'image/ktx2';
        if (sourceDef.extras !== undefined && typeof sourceDef.extras === 'object') {
          for (const [k, v] of Object.entries(sourceDef.extras)) {
            if (texture.userData[k] === undefined) texture.userData[k] = v;
          }
        }
        return texture;
      }
      // A dedupe-hit clone deep-copied the first document's userData — including its extras. Clear
      // the keys that document applied before stamping this document's extras and mimeType.
      const priorExtras = texture.userData && texture.userData[APPLIED_EXTRAS_KEY];
      if (Array.isArray(priorExtras)) {
        for (const key of priorExtras) delete texture.userData[key];
      }
      delete texture.userData[APPLIED_EXTRAS_KEY];
      if (sourceDef.extras !== undefined) {
        if (typeof sourceDef.extras === 'object') {
          Object.assign(texture.userData, sourceDef.extras);
          texture.userData[APPLIED_EXTRAS_KEY] = Object.keys(sourceDef.extras);
        } else dedupWarn('gltf:primitive-extras-ignored', 'THREE.GLTFLoader: Ignoring primitive type .extras,', sourceDef.extras);
      }
      texture.userData.mimeType = sourceDef.mimeType || 'image/ktx2';
      return texture;
    })
    .catch((error) => {
      dedupError('gltf:ktx2-texture-load-failed', 'THREE.GLTFLoader: Couldn\'t load texture',
        sourceDef.uri || `bufferView ${sourceDef.bufferView}`, error);
      throw error;
    });
}

// KTX2Loader transfers the buffer it is given to the transcoder worker, so it needs bytes nobody else
// holds. The previous path took the parser's cached bufferView (itself a fresh slice of the GLB body)
// and sliced it again: two main-thread copies of every embedded texture, the second ~0.2 s over 10 s of
// flight streaming on the quiet VM. A plain bufferView (no extension decoding it) is exactly
// body[byteOffset, byteOffset + byteLength), so slicing that range straight off the binary buffer gives
// the transcoder the same bytes with one copy, and the parser's bufferView cache is never touched.
// Extension-decoded bufferViews (e.g. EXT_meshopt_compression) keep the parser path.
function transferableSourceBytes(parser, bufferViewIndex) {
  // A GLB pre-pass worker (glbPrepass.js) may already have sliced this image's bytes off the calling
  // thread — the parked buffer transfers straight to the transcoder with no copy here. Serve it once:
  // a bufferView shared by two image defs falls back to the stock path for the second load rather
  // than handing the transcoder a detached buffer.
  const presliced = parser.preslicedSourceBytes;
  const preslicedBuffer = presliced && presliced.get(bufferViewIndex);
  if (preslicedBuffer !== undefined) {
    presliced.delete(bufferViewIndex);
    return Promise.resolve(preslicedBuffer);
  }
  const bufferViews = parser.json && parser.json.bufferViews;
  const def = bufferViews && bufferViews[bufferViewIndex];
  const plain = embeddedKtx2DirectSliceEnabled && def
    && Number.isInteger(def.buffer) && Number.isInteger(def.byteLength) && def.byteLength >= 0
    && !(def.extensions && Object.keys(def.extensions).length > 0);
  if (!plain) {
    return parser.getDependency('bufferView', bufferViewIndex).then((bufferView) => bufferView.slice(0));
  }
  // With the vendored loader's in-place GLB body (#168), slice the same range straight off the fetched
  // GLB so the body itself is never materialized; ArrayBuffer.prototype.slice clamping is preserved.
  const range = typeof parser.glbBodySliceRange === 'function'
    ? parser.glbBodySliceRange(def.buffer, def.byteOffset || 0, def.byteLength)
    : null;
  if (range) {
    return Promise.resolve(range).then((r) => r.source.slice(r.byteOffset, r.byteOffset + r.byteLength));
  }
  return parser.getDependency('buffer', def.buffer).then((buffer) => {
    const byteOffset = def.byteOffset || 0;
    return buffer.slice(byteOffset, byteOffset + def.byteLength);
  });
}

let embeddedKtx2DirectSliceEnabled = true;
/** Bench/proof toggle: false restores the bufferView-then-copy path. Production default ON. */
export function setEmbeddedKtx2DirectSliceForBench(on) { embeddedKtx2DirectSliceEnabled = on !== false; }

/** Stable callback for GLTFLoader.register(): the loader de-duplicates registrations by identity. */
export function registerEmbeddedKtx2Textures(parser) {
  return new EmbeddedKtx2TexturePlugin(parser);
}
