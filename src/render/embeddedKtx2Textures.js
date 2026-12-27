// Embedded KTX2 textures straight to the transcoder.
//
// three's GLTFLoader loads every image stored inside a .glb by wrapping its bytes in a Blob, minting an
// object URL, and fetching that URL back before KTX2Loader.parse() ever runs. For release models
// (KHR_texture_basisu with the image in the binary chunk) that round trip moved each texture into the
// browser's blob store and back again: Blob + createObjectURL + fetch were ~0.57 s of main thread over a
// jump to Ceres and 8 s of flight there (2026-09-13 profile, retired top-10 perf ledger in git history).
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
import { imageSourceKeyAsync } from './imageSourceDedupe.js';
import {
  adoptSharedImageSourceClone, claimSharedImageTexture, sharedImageTextureFor, texturePayloadIntact,
  acquireCanonicalBankTexture,
  bankTextureEntryFor,
  pendingCanonicalBankAcquisition,
  registerCanonicalBankTexture,
  trackCanonicalBankAcquisition,
} from './textureBank.js';
import { dedupWarn, dedupError } from '../core/warnDedup.js';

const EXTENSION = 'KHR_texture_basisu';

/** Loader-verified external bytes for this image, when the package loader supplied them. */
function verifiedBytesFor(parser, sourceDef) {
  return sourceDef && sourceDef.uri
    ? parser.verifiedExternalKtx2Resources?.get(sourceDef.uri)
    : null;
}

/**
 * The loader-verified content identity for this image, when carried alongside the bytes.
 * Embedded images return null and hash their bytes; verified shared maps never rehash.
 */
function verifiedSourceKeyFor(parser, sourceDef) {
  if (!sourceDef || !sourceDef.uri) return null;
  return parser.verifiedExternalKtx2SourceKeys?.get(sourceDef.uri)
    || parser.verifiedExternalKtx2Resources?.sourceKeys?.get(sourceDef.uri)
    || null;
}

/**
 * Bank restore provider retaining the loader-verified source bytes for one canonical view.
 * The retained view is the verified-resource cache's own copy (never handed to the transcoder,
 * which detaches its input); each refill slices a fresh copy and re-decodes from it, so CPU
 * release plus device loss still recovers without refetching or reparsing the package.
 */
function verifiedRestoreProvider(key, retainedBytes, loader, label) {
  return {
    key: `verified:${key}`,
    assetId: label || 'verified-ktx2',
    isActive: () => true,
    async run() {
      const copy = retainedBytes.slice();
      const donor = await new Promise((resolve, reject) => loader.parse(copy.buffer, resolve, reject));
      return { donors: new Map([[key, donor]]), cleanup: null };
    },
  };
}
// Records which userData keys a document's image extras applied, so a dedupe-shared clone can drop
// the first document's extras before stamping its own.
const APPLIED_EXTRAS_KEY = 'spacefaceAppliedImageExtras';
// In-flight transcodes, per loader and content key. Simultaneous documents on the one
// process-shared loader can request identical bytes before either transcode claims the
// shared source; coalesce that window per loader. Entries live only while a decode is
// pending (identity-checked cleanup on settle), so the map is bounded by concurrent
// decodes, never by cached results — settled sharing stays with the dedupe/bank.
const inFlightDecodes = new WeakMap();

function borrowerAbortError(signal) {
  const reason = signal && signal.reason;
  if (reason && typeof reason === 'object' && reason.name === 'AbortError') return reason;
  const error = new Error('Embedded KTX2 decode borrower aborted.');
  error.name = 'AbortError';
  return error;
}

function throwIfBorrowerAborted(signal) {
  if (signal && signal.aborted) throw borrowerAbortError(signal);
}

async function sharedOrDecodedTexture(key, bytes, loader, signal = null) {
  let pending = inFlightDecodes.get(loader);
  if (!pending) { pending = new Map(); inFlightDecodes.set(loader, pending); }
  const borrower = { signal: signal && typeof signal === 'object' ? signal : null };
  // Join this loader+key's in-flight decode. When a joined decode settles, re-check from the
  // top instead of decoding independently: the shared entry may now serve this caller, a
  // successor decode may already be in flight to join, or neither — and only then does the
  // first waiter to find both empty become the next producer. A failed leader therefore
  // costs exactly one replacement transcode, not one per waiter. The detached-source case
  // takes the same path: an owner CPU-detached before its waiters resume reads as a shared
  // miss, so the waiters re-check, join a successor, or take over the same way.
  for (;;) {
    throwIfBorrowerAborted(borrower.signal);
    const cached = sharedImageTextureFor(key);
    if (cached) return cached;
    const record = pending.get(key);
    if (record) {
      record.borrowers.add(borrower);
      try {
        await record.promise;
      } catch {
        // This borrower's own abort is thrown at the loop-top per-borrower, once the
        // shared decode settles (package borrowers settle sooner at the package
        // admission above this layer). A failed decode also falls to that re-check,
        // where one waiter takes over as the next producer.
      } finally {
        record.borrowers.delete(borrower);
      }
      continue;
    }
    // Become the one producer. The transcoder detaches its input, so only a caller that
    // actually decodes touches its bytes — joiners keep theirs untransferred for a takeover.
    // Producing returns or throws straight out of this call: a caller's own failure rejects
    // that caller alone and it never starts a second parse. Only callers that merely joined
    // may take over, each at most once, so every iteration either returns, joins a live
    // decode owned by another caller, or is that single owned attempt.
    const buffer = bytes instanceof ArrayBuffer ? bytes : new Uint8Array(bytes).buffer;
    const fresh = { borrowers: new Set([borrower]), promise: null };
    // Identity-checked cleanup is chained into the decode itself, so the pending entry is
    // deleted before any joined waiter resumes and re-reads it — a waiter can never
    // re-join the settled entry it just awaited.
    // Publication is the borrowers' to grant: a decode whose borrowers have all aborted
    // disposes its late result here instead of claiming an ownerless shared source;
    // one live borrower (producer, joiner, or registered bank borrower) publishes it.
    const decode = new Promise((resolve, reject) => loader.parse(buffer, resolve, reject))
      .then((texture) => {
        if (!texture) return texture;
        let anyLive = false;
        for (const other of fresh.borrowers) {
          if (!other.signal || !other.signal.aborted) { anyLive = true; break; }
        }
        if (!anyLive) {
          try { texture.dispose(); } catch (_) { /* a never-rendered decode has no GPU entry to remove */ }
          throw borrowerAbortError(borrower.signal);
        }
        return claimSharedImageTexture(key, texture);
      })
      .finally(() => { if (pending.get(key) === fresh) pending.delete(key); });
    fresh.promise = decode;
    pending.set(key, fresh);
    try {
      const decoded = await decode;
      throwIfBorrowerAborted(borrower.signal);
      return decoded;
    } catch (error) {
      // Classify before the post-decode check above can be reached: an aborted
      // producer settles as its own abort, not the shared decode's genuine
      // failure; a live producer rethrows the original error unchanged.
      if (borrower.signal && borrower.signal.aborted) throw borrowerAbortError(borrower.signal);
      throw error;
    } finally {
      fresh.borrowers.delete(borrower);
    }
  }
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
  // NoColorSpace is itself the empty string. A linear slot visited before
  // a colour slot must still count as a mixed view.
  let colorSpace = null;
  let mixedColorSpace = false;
  let usesCloneTransform = false;
  const materials = Array.isArray(json && json.materials) ? json.materials : null;
  if (!materials) return { colorSpace: '', usesCloneTransform: false };
  const visitInfo = (info, isSrgb) => {
    if (!info || info.index !== textureIndex) return;
    if ((Number(info.texCoord) || 0) > 0) usesCloneTransform = true;
    if (info.extensions && info.extensions.KHR_texture_transform) usesCloneTransform = true;
    const roleSpace = isSrgb ? SRGBColorSpace : NoColorSpace;
    if (colorSpace === null) colorSpace = roleSpace;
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
    colorSpace: mixedColorSpace ? NoColorSpace : colorSpace ?? NoColorSpace,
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
  // Preserve the paint across a banked wing without paying to widen every
  // normal/ORM lookup or forcing a finer mip. Sampler and colour space are
  // already part of the bank key. Set both outcomes since a clone may
  // inherit the colour view's sampler when the same image has two uses.
  texture.anisotropy = colorSpace === SRGBColorSpace && texture.magFilter === LinearFilter
    && texture.minFilter === LinearMipmapLinearFilter && texture.mipmaps?.length > 1 ? 2 : 1;
  texture.wrapS = samplerDesc.wrapS;
  texture.wrapT = samplerDesc.wrapT;
  texture.generateMipmaps = !texture.isCompressedTexture
    && texture.minFilter !== NearestFilter && texture.minFilter !== LinearFilter;
  // NoColorSpace is '', so an explicit colour view must still overwrite an inherited clone
  // colour (alternate sampler/colour views share storage but never share their colour space).
  if (colorSpace !== undefined && colorSpace !== null) texture.colorSpace = colorSpace;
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
    const verifiedExternalBytes = verifiedBytesFor(parser, sourceDef);
    if (!sourceDef || (sourceDef.bufferView === undefined && !verifiedExternalBytes)
        || typeof loader.parse !== 'function') {
      return parser.loadTextureImage(textureIndex, extension.source, loader);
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
    // The borrowing document's abort signal, stamped on the parser by the decode
    // producer (renderPackageLoader's decodeGlbBuffer). Null on direct GLTFLoader
    // parses: those borrowers never abandon a decode.
    const borrowerSignal = parser.spacefaceDecodeSignal || null;

    // A parser-cache hit is only the same view when source, resolved sampler (filters, wraps
    // and the mip policy they imply), colour usage and clone-transform requirement all match.
    // The old source+sampler-index key could return an sRGB view for a linear normal slot.
    const cacheKey = [
      sourceDef.uri ? `uri:${sourceDef.uri}` : `bufferView:${sourceDef.bufferView}`,
      `source:${extension.source}`,
      samplerDesc.samplerKey,
      usage.colorSpace || '',
      usage.usesCloneTransform ? 'clone-transform' : 'direct',
    ].join('|');
    if (parser.textureCache[cacheKey]) {
      // See https://github.com/mrdoob/three.js/issues/21559.
      return parser.textureCache[cacheKey];
    }

    const promise = loadEmbeddedSource(parser, extension.source, sourceDef, loader, bankMeta, borrowerSignal).then((texture) => {
      if (!texture.__sfFromCanonicalBank && bankTextureEntryFor(texture)?.canonical !== true) {
        applyTextureSamplerSettings(texture, samplerDesc, textureDef, sourceDef, usage.colorSpace);
      } else {
        delete texture.__sfFromCanonicalBank;
      }
      parser.associations.set(texture, { textures: textureIndex });
      return texture;
    }).catch((error) => {
      // A borrower abort is an intentional abandonment, not a texture failure: the
      // owning package discards the whole document either way.
      if (error && error.name === 'AbortError') return null;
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

function loadEmbeddedSource(parser, sourceIndex, sourceDef, loader, bankMeta = null, signal = null) {
  if (parser.sourceCache[sourceIndex] !== undefined) {
    // The cached texture is a tracked registry user; its clone carries the shared-source key in
    // userData, so re-adopting keeps the per-document refcount honest.
    return parser.sourceCache[sourceIndex].then((texture) => {
      throwIfBorrowerAborted(signal);
      // packageCpuDetach can release this texture's CPU payload after a proven GPU upload while
      // the parse is still in flight; cloning then mints empty mips that crash the next uploader.
      // The package bytes are immutable, so a real re-decode reproduces the same pixels.
      if (!texturePayloadIntact(texture)) return decodeEmbeddedSource(parser, sourceDef, loader, bankMeta, signal);
      return adoptSharedImageSourceClone(texture.clone());
    });
  }

  const promise = decodeEmbeddedSource(parser, sourceDef, loader, bankMeta, signal);
  parser.sourceCache[sourceIndex] = promise;
  return promise;
}

function decodeEmbeddedSource(parser, sourceDef, loader, bankMeta = null, signal = null) {
  const verifiedExternalBytes = verifiedBytesFor(parser, sourceDef);
  const sourceBytes = verifiedExternalBytes
    ? Promise.resolve(verifiedExternalBytes)
    : transferableSourceBytes(parser, sourceDef.bufferView);
  return sourceBytes
    .then(async (bytes) => {
      // Cross-GLB dedupe + Canonical GPU Texture Bank, keyed by content identity:
      // loader-verified shared maps carry their SHA-256 identity in, so they are never
      // rehashed; embedded bytes hash once per distinct buffer. A canonical texture for the
      // exact (contentKey, samplerKey, colorSpace) — intact or proven GPU-resident on the
      // current device — is reused directly, skipping transcoding and duplicate upload.
      // Clone-transform slots never receive the shared handle: they decode/share storage
      // through the dedupe clone path below, keeping a private view shell with real mips.
      const view = bytes instanceof ArrayBuffer
        ? new Uint8Array(bytes)
        : new Uint8Array(bytes.buffer, bytes.byteOffset || 0, bytes.byteLength);
      const key = verifiedSourceKeyFor(parser, sourceDef)
        || await imageSourceKeyAsync(view, bytes.byteLength, sourceDef.mimeType || 'image/ktx2');
      // A departed borrower settles here instead of acquiring, joining, or producing:
      // no bank refcount is taken for a document that will be discarded anyway.
      throwIfBorrowerAborted(signal);
      // The transcoder detaches its input. Verified bytes stay retained for recovery, so hand
      // it a copy (sharedOrDecodedTexture copies typed views); embedded slices are owned
      // outright and transfer without the extra copy.
      const decodeBytes = verifiedExternalBytes && bytes instanceof ArrayBuffer ? view : bytes;
      const restore = verifiedExternalBytes
        ? verifiedRestoreProvider(key, view, loader, sourceDef.name)
        : null;
      if (bankMeta && bankMeta.usesCloneTransform !== true) {
        const canonical = acquireCanonicalBankTexture(
          key,
          bankMeta.samplerKey,
          bankMeta.colorSpace,
          { allowDetachedGpuReuse: true, restore },
        );
        if (canonical) {
          canonical.__sfFromCanonicalBank = true;
          return canonical;
        }
        // Join a concurrent compatible acquisition (same bank key, any loader) instead of a
        // second transcode. A failed leader leaves this caller its own bounded decode.
        const pending = pendingCanonicalBankAcquisition(key, bankMeta.samplerKey, bankMeta.colorSpace);
        if (pending) {
          // Register on the in-flight decode behind the bank leader BEFORE awaiting the
          // leader acquisition, mirroring the clone-transform join (record.borrowers.add
          // in sharedOrDecodedTexture) and the package loader's liveConsumers join: the
          // survivor must be visible to the claim stage's anyLive check while it waits,
          // so a leader abort still publishes the one decode for this borrower instead
          // of disposing it and forcing a second transcode on the fall-through below.
          const inFlight = inFlightDecodes.get(loader)?.get(key) || null;
          const bankBorrower = { signal: signal && typeof signal === 'object' ? signal : null };
          if (inFlight) inFlight.borrowers.add(bankBorrower);
          try {
            try { await pending; } catch (_) { /* fall through to an independent decode */ }
            throwIfBorrowerAborted(signal);
            const joined = acquireCanonicalBankTexture(
              key,
              bankMeta.samplerKey,
              bankMeta.colorSpace,
              { allowDetachedGpuReuse: true, restore },
            );
            if (joined) {
              joined.__sfFromCanonicalBank = true;
              return joined;
            }
            // No canonical registration landed (the leader aborted or the decode
            // failed): fall through to this caller's own acquisition below, which
            // re-checks the shared source, joins any successor decode, or produces —
            // the same bounded path a failed leader took before borrower signals.
          } finally {
            if (inFlight) inFlight.borrowers.delete(bankBorrower);
          }
        }
        const acquisition = (async () => {
          const decoded = await sharedOrDecodedTexture(key, decodeBytes, loader, signal);
          if (decoded && decoded.isCompressedTexture === true) {
            applyTextureSamplerSettings(
              decoded,
              bankMeta.samplerDesc,
              bankMeta.textureDef,
              bankMeta.sourceDef,
              bankMeta.colorSpace,
            );
            const registered = registerCanonicalBankTexture(
              key,
              bankMeta.samplerKey,
              bankMeta.colorSpace,
              decoded,
              { allowDetachedGpuReuse: true, restore },
            );
            registered.__sfFromCanonicalBank = true;
            return registered;
          }
          return decoded;
        })();
        trackCanonicalBankAcquisition(key, bankMeta.samplerKey, bankMeta.colorSpace, acquisition);
        return acquisition;
      }
      return sharedOrDecodedTexture(key, decodeBytes, loader, signal);
    })
    .then((texture) => {
      if (texture && (texture.__sfFromCanonicalBank === true
          || bankTextureEntryFor(texture)?.canonical === true)) {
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
      if (error && error.name === 'AbortError') throw error;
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
  const plain = def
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

/** Stable callback for GLTFLoader.register(): the loader de-duplicates registrations by identity. */
export function registerEmbeddedKtx2Textures(parser) {
  return new EmbeddedKtx2TexturePlugin(parser);
}
