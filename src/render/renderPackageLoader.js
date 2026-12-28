import {
  assertValidRenderPackage,
  renderPackageContentIdentity,
  RENDER_PACKAGE_SEMANTIC_EXTRAS_KEY,
  RENDER_PACKAGE_SEMANTIC_EXTRAS_SCHEMA,
  stableJsonStringify,
} from '../contracts/renderPackage.js';
import {
  createAssetResidencyRegistry,
  getAssetResidency,
} from './residencyManager.js';
import * as THREE from 'three';
import { activeDecodeClass, DECODE_CLASS_RANK, regradeGltfCompile, regradeGltfParse, scheduleGltfCompile, scheduleGltfParse, sharedDecodeTaskBudget } from './decodeTasks.js';
import { createAsyncAdmission } from './asyncAdmission.js';
import { noteHitchTelemetryEvent } from '../core/hitchTelemetry.js';
import { sharedGlbPrepasser } from './glbPrepass.js';
import {
  createPackageDetachManifest,
  dropPackageDetachManifest,
  packageDetachDiagnostics,
} from './packageCpuDetach.js';
import { scheduleTextureDedupe, rememberVerifiedImageSourceKey, verifiedImageSourceKey } from './imageSourceDedupe.js';
import { dedupWarn } from '../core/warnDedup.js';
import { cloneObjectPreservingUserData } from './userDataClone.js';
import {
  deriveShipTierContract,
  SHIP_TIER_LEVELS,
} from './wholeShipLodPolicy.js';
import { isPlainObject } from '../core/jsonTree.js';

// The one build-time asset index. Render consumers read it through this module; sim data
// modules import src/render/assetIndex.js directly (this module carries Three).
export { ASSET_INDEX, assetIndexEntries, lookupAsset } from './assetIndex.js';

const ABSOLUTE_URL_RE = /^[a-z][a-z\d+.-]*:/i;
const SHA256_RE = /^[a-f0-9]{64}$/;

let defaultDecoderModules = null;

const VERIFIED_RESOURCE_CACHE_MAX = 128;
const VERIFIED_RESOURCE_CACHE_MAX_BYTES = 8 * 1024 * 1024;

function createPackageEvictionHandler(entry, loaded, cache, contentHash, assetId) {
  return function onEvict() {
    entry.evicted = true;
    loaded.markEvicted();
    if (cache.get(contentHash) === entry) cache.delete(contentHash);
    // A content hash can have multiple decoded generations in separate loaders. Retire
    // only the manifest registered by this residency generation; a hash-only drop could
    // erase a still-mounted sibling package during preview/runtime teardown.
    if (entry.detachManifest) {
      dropPackageDetachManifest(contentHash, entry.detachManifest);
    }
    // Once decode settles, the LoadedRenderPackage may keep its lifecycle entry alive for the
    // whole resident generation. The decode-only admission must not keep an abort reason and its
    // ErrorStackData scope on that long-lived entry. Pending decodes still abort on eviction.
    if (entry.admission) {
      entry.admission.abort(new Error(`Render package ${assetId} was evicted mid-decode.`));
    }
  };
}

export function createRenderPackageLoader(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const defaultResourceCache = typeof options.loadGlb === 'function' ? null : createVerifiedRenderResourceCache();
  const prepasser = defaultResourceCache ? options.prepasser || sharedGlbPrepasser() : null;
  const decodeGlb = defaultResourceCache ? createDefaultGlbDecoder({
    fetchImpl,
    configureGltfLoader: options.configureGltfLoader,
    resourceCache: defaultResourceCache,
    prepasser,
  }) : options.loadGlb;
  const residency = options.residency
    || options.registry
    || (options.renderer ? getAssetResidency(options.renderer) : null)
    || createAssetResidencyRegistry(options.residencyOptions);
  const sourceFallback = typeof options.loadSourceFallback === 'function'
    ? options.loadSourceFallback
    : null;
  const prepareDecoded = typeof options.prepareDecoded === 'function'
    ? options.prepareDecoded
    : null;
  // Tier-1 causal counter sink (default null). All counting is guarded by the counter set's own
  // enabled flag, so a present-but-disabled set costs one boolean read per recorded unit of work.
  const counters = options.counters && typeof options.counters.isEnabled === 'function'
    ? options.counters
    : null;
  const cache = new Map();
  let ownerSequence = 0;
  let disposed = false;

  // Admission ledger: each decode generation rides one async-admission token. An evicted or
  // superseded generation's token aborts so a late decode fails its assertActive instead of
  // resurrecting private resources into a replaced package; dispose aborts every live token.
  const activeAdmissions = new Set();
  const newAdmission = (label, signal = null) => {
    const admission = createAsyncAdmission({ label, ...options.admissionTimers, signal });
    activeAdmissions.add(admission);
    return admission;
  };

  const createOwner = (role, contentHash) => Object.freeze({
    type: 'render-package',
    role,
    contentHash,
    sequence: ++ownerSequence,
  });

  async function load(metadataOrUrl, loadOptions = {}) {
    if (disposed) throw new Error('Render package loader has been disposed.');
    const admission = newAdmission('render-package-request', loadOptions.signal || loadOptions.asyncAdmission?.signal);
    // Byte progress re-arms this request's admission deadline: the wall retires wedged work,
    // not work that is actively arriving on a slow network (D188).
    const callerProgress = typeof loadOptions.onFetchProgress === 'function' ? loadOptions.onFetchProgress : null;
    const decodeOptions = {
      ...loadOptions,
      onFetchProgress: () => {
        admission.touch();
        if (callerProgress) callerProgress();
      },
    };
    const expectedContentHash = loadOptions.expectedContentHash ?? options.expectedContentHash ?? null;
    const expectedRuntimeHash = loadOptions.expectedRuntimeHash ?? options.expectedRuntimeHash ?? null;
    try {
      // Content-hash fast path: the pilot already knows the exact package identity, and this
      // loader's cache is keyed by that verified hash. A resident hit needs no metadata request,
      // no re-canonicalization and no re-hash — it is the same trusted bytes, already decoding or
      // decoded. Misses fall through to the authoritative metadata route below.
      const fastHash = typeof metadataOrUrl === 'string'
        ? normalizeExpectedContentHash(expectedContentHash) : null;
      const resident = fastHash && cache.get(fastHash);
      if (resident && !resident.evicted) {
        const joined = await admission.wait(loadResolved(
          resident.metadata, null, fastHash, expectedRuntimeHash, decodeOptions, admission, metadataOrUrl, resident,
        ));
        if (joined) return joined;
        admission.assertActive();
      }
      // Join an inline package before a same-turn creator abort can retire
      // the worker that the new caller also needs.
      const resolved = metadataOrUrl && typeof metadataOrUrl === 'object'
        ? { metadata: metadataOrUrl, baseUrl: decodeOptions.baseUrl || '' }
        : await admission.wait(resolveMetadata(metadataOrUrl, admission.signal, fetchImpl, 'no-cache'));
      try {
        return await admission.wait(loadResolved(resolved.metadata, resolved.baseUrl, expectedContentHash, expectedRuntimeHash, decodeOptions, admission, metadataOrUrl));
      } catch (error) {
        // A stale immutable cache may win once at Electron's persistent origin.
        if (!isStalePackageCacheError(error) || typeof metadataOrUrl !== 'string') throw error;
        admission.assertActive();
        const reloaded = await admission.wait(resolveMetadata(metadataOrUrl, admission.signal, fetchImpl, 'reload'));
        return await admission.wait(loadResolved(reloaded.metadata, reloaded.baseUrl, expectedContentHash, expectedRuntimeHash, decodeOptions, admission, metadataOrUrl));
      }
    } finally {
      admission.finish();
      activeAdmissions.delete(admission);
    }
  }

  // A fast hash hit skips metadata work, but still goes through the same live consumer
  // checks and owner handoff as a metadata hit. A stale hit falls back to resolving the URL.
  async function loadResolved(metadataValue, baseUrl, expectedContentHash, expectedRuntimeHash, loadOptions, requestAdmission, metadataUrl, resident = null) {
    requestAdmission.assertActive();
    if (disposed) throw new Error('Render package loader has been disposed.');
    if (!resident) assertValidRenderPackage(metadataValue);
    const metadata = resident ? resident.metadata : deepFreeze(metadataValue);
    const expectedHash = normalizeExpectedContentHash(expectedContentHash);
    const expectedRuntime = normalizeExpectedRuntimeHash(expectedRuntimeHash);
    // First-party packages verify once at build time: scripts/build-asset-index.mjs pins every
    // contentHash and provenance SHA-256 into src/render/assetIndex.json, checked byte-fresh by
    // scripts/check-release-manifest-pins.mjs before any push. The runtime route therefore only
    // binds the fetched metadata to the index row the caller asked for; the bytes themselves are
    // bound by the declared byte length at fetch (fetchVerifiedRenderBytes / Resource) instead of
    // a runtime SHA-256 pass over ~125 MB of GLB per boot.
    if (expectedHash && metadata.contentHash !== expectedHash) {
      throw new Error(
        `Render package trust-anchor mismatch for ${metadata.assetId}: ${metadata.contentHash} != ${expectedHash}.`,
      );
    }
    if (expectedRuntime && metadata.runtimeHash !== expectedRuntime) {
      throw new Error(
        `Render package runtime trust-anchor mismatch for ${metadata.assetId}: `
        + `${metadata.runtimeHash || 'missing'} != ${expectedRuntime}.`,
      );
    }
    const signature = resident ? resident.signature : runtimePackageSignature(metadata);
    const contentHash = metadata.contentHash;
    // The consumer's presentation owner lands on the entry synchronously — at commit for fresh
    // decodes, before resolve on cache hits. Without it a just-decoded package sits strictly
    // cache-owned until the caller's async retain continuation runs, and a byte-pressure eviction
    // inside that gap sends the loader into a decode→evict→retry livelock (the PQ-033.02
    // save/load station-shell hang: the gate-required package was always the eviction victim).
    const consumerOwner = loadOptions.residencyOwner || null;
    // A source-URL task can represent several owners above this content-hash cache. Read
    // that live set at both compile and commit: B may join after A posted the decode, and
    // only B's own active residency claim may protect the result when A has departed.
    const sharedConsumers = () => typeof loadOptions.getSharedDecodeConsumers === 'function'
      ? loadOptions.getSharedDecodeConsumers()
      : [loadOptions];
    const consumerIsActive = (consumer) => typeof consumer.isResidencyOwnerActive !== 'function'
      || consumer.isResidencyOwnerActive() === true;
    const decodeConsumerActive = () => !requestAdmission.signal.aborted
      && sharedConsumers().some(consumerIsActive);
    // Warm-purpose decodes must carry the flag through this route too — a retracted prewarm or
    // runway residue otherwise reads identical to ambient package-cache residue and loses the
    // soft-eviction LRU race first, exactly the pop the flag exists to prevent.
    const decodeWarm = /warm|runway|prewarm|armory|predicted/i.test(String(loadOptions.residencyRole || ''));
    // A package a boundary actually served outranks speculative residue the same way the decode
    // cache's served flag does — on departure it keeps sweep immunity and loses the byte-pressure
    // sort last instead of first. Without a consumer owner the load is ambient, not served.
    const decodeServed = !decodeWarm && !!consumerOwner;
    const retainConsumer = (key) => {
      if (requestAdmission.signal.aborted) return;
      for (const consumer of sharedConsumers()) {
        const owner = consumer.residencyOwner;
        if (!owner || !consumerIsActive(consumer)) continue;
        const ownerRole = consumer.residencyOwnerRole || consumer.residencyRole || 'live-boundary';
        const warm = /warm|runway|prewarm|armory|predicted/i.test(String(ownerRole));
        residency.retain(key, owner, {
          role: ownerRole,
          sectorId: consumer.residencySectorId || null,
          decodeWarm: warm,
          decodeServed: !warm,
          // Ownerless warms keep their existing soft lease; an active joiner is never
          // permission to turn the creator's warm or departed owner into a hard retain.
          ...(consumer.residencySoftLease === true ? { softLease: true } : {}),
        });
      }
    };
    const joinDecode = (entry) => {
      const signal = requestAdmission.signal;
      const consumer = { signal, isLive: decodeConsumerActive, retain: retainConsumer,
        progress: loadOptions.onFetchProgress, noteStage: requestAdmission.noteStage };
      consumer.cancel = () => {
        const group = entry.liveConsumers;
        if (!group || !group.delete(consumer) || entry.loaded) return;
        for (const other of group) if (other.isLive()) return;
        if (cache.get(contentHash) === entry) cache.delete(contentHash);
        entry.admission?.abort(signal.reason);
      };
      entry.liveConsumers.add(consumer);
      signal.addEventListener('abort', consumer.cancel, { once: true });
    };
    const decodeClass = loadOptions.getDecodeClass?.() ?? activeDecodeClass();
    const existing = resident || cache.get(contentHash);
    if (existing) {
      if (existing.signature !== signature) {
        throw new Error(`Render package content hash collision for ${contentHash}.`);
      }
      if (existing.liveConsumers && !existing.loaded) {
        joinDecode(existing);
        promoteEntry(existing, decodeClass);
      }
      let loaded;
      try {
        loaded = await existing.promise;
      } catch (error) {
        // A sibling borrower's departure (or an eviction) aborts the shared entry's
        // admission with someone else's reason; that abort is not this borrower's. A
        // departed consumer resolves null exactly as the settled path below does, an
        // evicted generation retries fresh, and only a genuine decode failure — which
        // is published to every borrower — rethrows.
        requestAdmission.assertActive();
        if (!decodeConsumerActive()) return null;
        if (existing.evicted) {
          if (cache.get(contentHash) === existing) cache.delete(contentHash);
          if (resident) return null;
          return loadResolved(metadata, baseUrl, expectedHash, expectedRuntime, loadOptions, requestAdmission, metadataUrl);
        }
        throw error;
      }
      requestAdmission.assertActive();
      if (existing.evicted) {
        if (cache.get(contentHash) === existing) cache.delete(contentHash);
        if (resident) return null;
        return loadResolved(metadata, baseUrl, expectedHash, expectedRuntime, loadOptions, requestAdmission, metadataUrl);
      }
      // A shared entry that resolved null produced no mountable package generation. Drop it so
      // the next request decodes fresh instead of inheriting the miss forever (the GLB lane's
      // settled-null eviction); this request takes the miss, never a nested retry.
      if (loaded == null) {
        if (cache.get(contentHash) === existing) cache.delete(contentHash);
        return null;
      }
      if (!decodeConsumerActive()) return null;
      retainConsumer(existing.key);
      // retainPackageOwner owns both cases: an entry still held bumps its lease count, an
      // evicted-owner entry reacquires residency — with the decodeWarm flag threaded so a warm
      // re-decode keeps its soft-eviction protection (and a failed reacquire still throws).
      if (!retainPackageOwner(existing, decodeWarm, decodeServed)) {
        if (resident) return null;
        throw new Error(`Render package ${metadata.assetId} could not reacquire residency.`);
      }
      return loaded;
    }

    const renderUrl = resolveRenderUrl(metadata.render.uri, baseUrl);
    const entry = {
      key: `render-package:${contentHash}`,
      signature,
      metadata,
      metadataUrl: typeof metadataUrl === 'string' ? metadataUrl : null,
      renderUrl,
      promise: null,
      loaded: null,
      packageOwner: createOwner('package-cache', contentHash),
      request: null,
      evicted: false,
      admission: newAdmission(`render-package:${metadata.assetId || contentHash}`),
      parseToken: {},
      decodeClass,
      refCount: 1,
      liveConsumers: new Set(),
    };
    joinDecode(entry);
    const isLive = () => {
      if (entry.evicted || cache.get(contentHash) !== entry || !entry.liveConsumers) return false;
      for (const consumer of entry.liveConsumers) if (consumer.isLive()) return true;
      return false;
    };
    // Keep decode-time callbacks on a local admission reference. The promise exposed to the
    // package cache may settle on cancellation before an underlying GLB decode does; those late
    // callbacks still need a valid admission to no-op/throw the original cancellation reason.
    // `entry.admission` is detached at settlement so a completed package does not retain it.
    let decodeAdmission = entry.admission;
    entry.request = residency.beginRequest(entry.key, entry.packageOwner, {
      role: 'render-package-cache',
      decodeWarm,
      decodeServed,
    });
    // Entry and borrower deadlines can expire in either order. Keep the last
    // real phase on both without extending the timeout or retaining a trace.
    const noteStage = phase => {
      if (!entry.liveConsumers) return;
      if (entry.request) entry.request.stage = phase;
      decodeAdmission.noteStage(phase);
      for (const consumer of entry.liveConsumers) consumer.noteStage(metadata.assetId + '/' + phase);
    };
    const decodeWork = Promise.resolve()
      .then(() => {
        if (counters && counters.isEnabled()) counters.countPackageDecode(metadata.assetId);
        const decodeStartedAt = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
        noteHitchTelemetryEvent('packageDecodeStart', {
          assetId: metadata.assetId,
          bytes: metadata.render?.bytes,
          contentHash,
        });
        const finishDecodeNote = (outcome, decodedOrError) => {
          const endedAt = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
          noteHitchTelemetryEvent(outcome === 'ok' ? 'packageDecode' : 'packageDecodeFailed', {
            assetId: metadata.assetId,
            bytes: metadata.render?.bytes,
            contentHash,
            durationMs: Math.max(0, endedAt - decodeStartedAt),
            error: outcome === 'ok' ? null : String(decodedOrError && decodedOrError.message || decodedOrError).slice(0, 160),
          });
        };
        const decoding = decodeGlb(renderUrl, metadata, () => {
          decodeAdmission?.touch();
          if (entry.liveConsumers) {
            for (const consumer of entry.liveConsumers) consumer.progress?.();
          }
        }, noteStage, { signal: decodeAdmission.signal, isLive, token: entry.parseToken,
          get decodeClass() { return entry.decodeClass; } });
        return Promise.resolve(decoding).then((decoded) => {
          finishDecodeNote('ok', decoded);
          return decoded;
        }, (error) => {
          finishDecodeNote('failed', error);
          throw error;
        });
      })
      .then((decoded) => {
        // A decoder can return a full scene after its owner has gone. Release
        // it now, even if a paused renderer never grants another compile turn.
        if (!decoded || !isLive()) return abandonDecode(decoded);
        noteStage('compile:queued');
        return scheduleGltfCompile(() => {
          // The last consumer can also leave while live work waits its turn.
          if (!isLive()) return abandonDecode(decoded);
          noteStage('compile:start');
          return preparePackageTail(decoded);
        }, entry.decodeClass, entry.parseToken);
      });

    function abandonDecode(decoded, resources) {
      disposeDecodedResources(decoded, resources);
      entry.request?.cancel('owner-departed-during-compile');
      entry.request = null;
      if (cache.get(contentHash) === entry) cache.delete(contentHash);
      return null;
    }

    // The cache-facing wait can reject on cancellation while decodeWork continues. Keep the
    // admission only until that underlying work (including its compile tail) actually settles,
    // then clear the shared closure binding so a retained package callback cannot pin it.
    const decodeCompletion = decodeWork.finally(() => {
      decodeAdmission = null;
    });

  function preparePackageTail(decoded) {
    return (async () => {
        try { decodeAdmission.assertActive(); } catch (error) {
          disposeDecodedResources(decoded);
          throw error;
        }
        // The instance plan is compiled BEFORE prepareDecoded so the preparation step can be handed
        // the plan: it is the seam through which package-carried semantics eventually replace
        // source recompilation (render-package v2). Compiling it first also means a structurally
        // invalid package fails before any blueprint work is spent on it.
        const template = decoded?.scene || decoded;
        let plan = null;
        try {
          plan = buildInstancePlan(template, metadata, counters);
        } catch (error) {
          disposeDecodedResources(decoded);
          throw error;
        }
        let prepared = null;
        try {
          prepared = prepareDecoded
            ? await prepareDecoded(decoded, metadata, renderUrl, plan)
            : null;
        } catch (error) {
          disposeDecodedResources(decoded, plan.resources);
          throw error;
        }
        try {
          decodeAdmission.assertActive();
        } catch (error) {
          disposeDecodedResources(decoded, plan.resources);
          throw error;
        }
        // NXI-230: Superseded old-generation check releases only this decode's private resources
        if (cache.get(contentHash) !== entry || entry.evicted) {
          disposeDecodedResources(decoded, plan.resources);
          if (entry.request) entry.request.cancel('superseded-old-generation');
          entry.request = null;
          decodeAdmission.abort(new Error(`Render package decode for ${metadata.assetId} was superseded.`));
          throw new Error(`Render package decode for ${metadata.assetId} was superseded.`);
        }
        if (!isLive()) return abandonDecode(decoded, plan.resources);
        const loaded = createLoadedPackage(metadata, decoded, renderUrl, {
          residency,
          entry,
          createOwner,
          releasePackageOwner,
        }, prepared, counters, plan);
        entry.loaded = loaded;
        try {
          residency.registerAsset(entry.key, loaded.resources, {
            // The encoded .glb size is CPU/cache residency. Decoded GPU bytes are measured from
            // each geometry buffer/texture resource by assetResidency; never spread package bytes
            // across materials or unknown wrappers as a GPU fallback.
            cpuPackageBytes: metadata.render.bytes,
            metadata: {
              assetId: metadata.assetId,
              contentHash,
            },
            // Keep this callback outside preparePackageTail(decoded)'s activation so its
            // persistent residency record cannot retain the completed GLTF parser/binary.
            onEvict: createPackageEvictionHandler(entry, loaded, cache, contentHash, metadata.assetId),
          });
        } catch (error) {
          disposeDecodedResources(decoded, loaded.resources);
          throw error;
        }
        // Claim every live boundary before commit can trigger eviction. The
        // creator holds one package lease whenever it will receive the package:
        // only an aborted request never sees it (and so can never release it).
        entry.refCount = requestAdmission.signal.aborted ? 0 : 1;
        for (const consumer of entry.liveConsumers) consumer.retain(entry.key);
        const retained = entry.request.commit();
        entry.request = null;
        if (retained) {
          noteHitchTelemetryEvent('packageUploadCommit', {
            assetId: metadata.assetId,
            bytes: metadata.render?.bytes,
            contentHash,
            resources: loaded.resources && typeof loaded.resources.size === 'number' ? loaded.resources.size : 0,
          });
        }
        // `retain()` emits synchronously. A registry listener can retire the whole residency
        // registry from that event, so the request can report success after this entry has
        // already been evicted and its admission aborted. Do not build a detach manifest for
        // that dead generation (it would otherwise outlive the registry entry as an orphan).
        try {
          decodeAdmission.assertActive();
          if (!retained || entry.evicted || cache.get(contentHash) !== entry) {
            throw new Error(`Render package ${metadata.assetId} load was released before decode completed.`);
          }
        } catch (error) {
          disposeDecodedResources(decoded, loaded.resources);
          throw error;
        }
        // Mark the package's textures for post-upload CPU-payload detach. The manifest pairs each
        // texture with its ordinal in the deterministic resource walk so a context restore can
        // re-decode the immutable render.glb and refill the same texture objects. Detach is
        // opportunistic: a manifest failure must not fail an otherwise-good package load.
        try {
          entry.detachManifest = createPackageDetachManifest(loaded, {
            redecode: (trace) => decodeGlb(renderUrl, metadata, null, trace),
            collectResources: collectImmutableResources,
            keptPositions: decoded.keptPositions,
          });
        } catch (error) {
          dedupWarn('renderPackageLoader:cpu-detach-manifest', '[renderPackageLoader] cpu detach manifest failed', error);
        }
        // The source scene and flat instance plan now own everything runtime needs. Drop the
        // decoder wrapper too: it can retain the GLTFParser and its large binary body.
        decoded = null;
        return loaded;
      })();
  }
    entry.promise = decodeAdmission.wait(decodeCompletion);
    cache.set(contentHash, entry);
    const admissionSettled = () => {
      // Consumer predicates keep boundary/entity request state alive. Their only job
      // is protecting a pending decode/compile from a departed creator; a fulfilled
      // package uses its residency owners and must not retain every past request.
      for (const consumer of entry.liveConsumers) {
        consumer.signal.removeEventListener('abort', consumer.cancel);
      }
      entry.liveConsumers = null;
      // Persistent package callbacks share this load's closure scope. Drop its
      // settled request bag too, so they cannot pin the creator's callbacks.
      loadOptions = null;
      // A completed package keeps `entry` reachable through LoadedRenderPackage's lifecycle.
      // Its AbortSignal is only meaningful during decode; detach it now so later cache eviction
      // cannot attach a cancellation Error/stack closure to an otherwise completed generation.
      const settledAdmission = entry.admission;
      entry.admission = null;
      if (settledAdmission) {
        settledAdmission.finish();
        activeAdmissions.delete(settledAdmission);
      }
    };
    entry.promise.then(admissionSettled, admissionSettled);
    entry.promise.catch(() => {
      if (entry.request) entry.request.cancel('render-package-decode-failed');
      entry.request = null;
      if (cache.get(contentHash) === entry) cache.delete(contentHash);
    });
    return entry.promise;
  }

  function retainPackageOwner(entry, decodeWarm = false, decodeServed = false) {
    if (disposed || entry.evicted) return false;
    if (entry.packageOwner) {
      entry.refCount += 1;
      // A live-boundary serve upgrades a speculation-warm package lease in place —
      // residency .retain merges decodeServed onto the existing owner record.
      if (decodeServed === true) {
        residency.retain(entry.key, entry.packageOwner,
          { role: 'render-package-cache', decodeWarm, decodeServed });
      }
      return true;
    }
    const owner = createOwner('package-cache', entry.metadata.contentHash);
    if (!residency.retain(entry.key, owner, { role: 'render-package-cache', decodeWarm, decodeServed })) return false;
    entry.packageOwner = owner;
    entry.loaded?.markRetained();
    entry.refCount = 1;
    return true;
  }

  function releasePackageOwner(entry, reason = 'render-package-released', force = false) {
    if (!entry) return false;
    if (!force && entry.refCount > 1) {
      entry.refCount--;
      return true;
    }
    entry.refCount = 0;
    const owner = entry.packageOwner;
    if (!owner) return false;
    entry.packageOwner = null;
    entry.loaded?.markReleased();
    residency.releaseOwner(owner, reason);
    return true;
  }

  async function loadWithSourceFallback(metadataOrUrl, loadOptions = {}) {
    try {
      const renderPackage = await load(metadataOrUrl, loadOptions);
      return Object.freeze({
        route: 'render-package',
        value: renderPackage,
        renderPackage,
        source: null,
        packageError: null,
      });
    } catch (packageError) {
      if (disposed || packageError?.name === 'AbortError') throw packageError;
      const fallback = typeof loadOptions.loadSourceFallback === 'function'
        ? loadOptions.loadSourceFallback
        : sourceFallback;
      if (!fallback) throw packageError;
      const source = await fallback(Object.freeze({
        metadataOrUrl,
        packageError,
      }));
      if (source == null) {
        throw new Error(`Render package source fallback returned no value after: ${packageError.message}`);
      }
      return Object.freeze({
        route: 'source-fallback',
        value: source,
        renderPackage: null,
        source,
        packageError,
      });
    }
  }

  function release(contentHash, reason = 'render-package-released') {
    const entry = cache.get(String(contentHash || ''));
    return entry ? releasePackageOwner(entry, reason) : false;
  }

  function dispose(reason = 'render-package-loader-disposed') {
    if (disposed) return false;
    disposed = true;
    defaultResourceCache?.dispose();
    for (const entry of cache.values()) {
      // Repeated loads share one package-cache owner but each contributes a lease. Retirement
      // must release that owner's entire claim; independent live instance/boundary owners keep
      // their own residency until they are released separately.
      releasePackageOwner(entry, reason, true);
    }
    for (const admission of [...activeAdmissions]) {
      admission.abort(new Error('Render package loader has been disposed.'));
    }
    return true;
  }

  function diagnostics() {
    return Object.freeze({
      schema: 'spaceface.renderPackageLoader.v1',
      disposed,
      cacheEntries: cache.size,
      residency: residency.canonicalDiagnostics(),
      cpuDetach: packageDetachDiagnostics(),
    });
  }

  function promoteEntry(entry, joinClass) {
    if (entry.decodeClass === 'recovery' || !(DECODE_CLASS_RANK[joinClass] > DECODE_CLASS_RANK[entry.decodeClass])) {
      return false;
    }
    entry.decodeClass = joinClass;
    const worker = prepasser?.promote?.(entry.parseToken, joinClass);
    const parse = regradeGltfParse(entry.parseToken, joinClass);
    const compile = regradeGltfCompile(entry.parseToken, joinClass);
    return worker || parse || compile;
  }

  function regradeCompileFor(metadataUrl, joinClass) {
    if (!metadataUrl) return false;
    for (const entry of cache.values()) {
      if (entry.liveConsumers && (entry.metadataUrl === metadataUrl || entry.metadata === metadataUrl)) {
        return promoteEntry(entry, joinClass);
      }
    }
    return false;
  }
  return Object.freeze({
    load,
    loadWithSourceFallback,
    regradeCompileFor,
    release,
    dispose,
    diagnostics,
  });
}

export function createLoadedPackage(metadata, decoded, renderUrl, lifecycle, prepared = null, counters = null, plan = null) {
  const template = decoded?.scene || decoded;
  assertSceneRoot(template, metadata);
  const instancePlan = plan || buildInstancePlan(template, metadata, counters);
  try {
    const shipTiers = verifyLoadedShipTiers(metadata, instancePlan);
    return new LoadedRenderPackage(
      metadata,
      template,
      renderUrl,
      instancePlan.resources,
      lifecycle,
      prepared,
      counters,
      instancePlan,
      shipTiers,
    );
  } catch (error) {
    disposeUnregisteredResources(instancePlan.resources);
    throw error;
  }
}

/**
 * Derive and verify the package-carried ship tier contract at load time. Fresh packages carry
 * the sealed contract in runtime.shipTiers; previously cooked packages predate it and derive the
 * exact same contract from their existing node/geometry/anchor/dynamic-group records. The decoded
 * flat plan and runtime primitive tags must both agree before any consumer may switch tiers
 * in-file.
 */
function verifyLoadedShipTiers(metadata, plan) {
  if (!metadata || metadata.kind !== 'ship') return null;
  const derived = deriveShipTierContract(metadata);
  const declared = metadata.runtime && Object.hasOwn(metadata.runtime, 'shipTiers')
    ? metadata.runtime.shipTiers
    : null;
  if (declared != null && stableJsonStringify(declared) !== stableJsonStringify(derived)) {
    throw new Error(`Render package ${metadata.assetId} ship tier contract does not match its metadata.`);
  }
  if (derived.complete && Array.isArray(metadata.runtime?.primitives)) {
    const tagged = new Set();
    for (const entry of metadata.runtime.primitives) {
      if (entry?.tags?.lod) tagged.add(entry.tags.lod);
    }
    for (const level of SHIP_TIER_LEVELS) {
      if (!tagged.has(level)) {
        throw new Error(`Render package ${metadata.assetId} complete ship tiers have no ${level} runtime primitive tag.`);
      }
    }
  }
  if (Array.isArray(plan?.nodePlanIndices) && plan.nodePlanIndices.length !== (metadata.nodes || []).length) {
    throw new Error(`Render package ${metadata.assetId} ship tier nodes do not match its instance plan.`);
  }
  if (Array.isArray(plan?.anchorPlanIndices) && plan.anchorPlanIndices.length !== (metadata.anchors || []).length) {
    throw new Error(`Render package ${metadata.assetId} ship tier sockets do not match its instance plan.`);
  }
  return deepFreeze(derived);
}

/**
 * Compile the decoded package template into a FLAT instance plan, in exactly one traversal.
 *
 * This is the load-time half of removing per-instance scene-graph work. The traversal does, once:
 *
 *   - assigns every node a plan index in depth-first pre-order and records its parent's index, so
 *     an instance can be rebuilt by iterating an array instead of recursing a graph;
 *   - marks and collects the immutable geometry/material/texture resources (previously its own
 *     separate full traversal);
 *   - validates every semantic locator payload and resolves it to a plan index (previously redone
 *     from scratch on every single instance);
 *   - resolves the dynamic-group records to plan indices, so a bad package fails here rather than
 *     once per instance forever;
 *   - rejects node kinds a rigid flat plan cannot faithfully reconstruct.
 *
 * Rejecting rather than falling back is deliberate. Silently reverting to a recursive clone for
 * skinned content would reintroduce exactly the per-instance cost this exists to remove, and would
 * do it invisibly. All 26 shipping packages are rigid (no skins, animations, cameras or lights),
 * so anything else is a pipeline change that should announce itself.
 */
function buildInstancePlan(template, metadata, counters = null) {
  assertSceneRoot(template, metadata);
  const counting = counters && counters.isEnabled() ? counters : null;
  const records = new Map(
    [...metadata.nodes, ...metadata.anchors].map((record) => [record.id, record]),
  );
  const entries = [];
  const resources = new Set();
  const indexByRecordId = new Map();
  const seenTextures = new Set();
  const berthLenses = metadata.assetId === 'sf.render.helios-trade-hub' ? [] : null;

  // Instance roots retain the template transform. Store boxes in root-local
  // coordinates so placement, normalization and recentering apply exactly once.
  const full = new THREE.Box3();
  const shared = new THREE.Box3();
  const tiers = new Map();
  const tags = new Map((metadata.runtime?.primitives || []).map(p => [p.name, p.tags?.lod]));
  const visit = (object, parentIndex, parentMatrix = null, inherited = null) => {
    const matrix = new THREE.Matrix4();
    if (parentMatrix) {
      if (object.matrixAutoUpdate) matrix.compose(object.position, object.quaternion, object.scale);
      else matrix.copy(object.matrix);
      matrix.premultiply(parentMatrix);
    }
    const tier = object.userData?.spacefaceTags?.lod || tags.get(object.name)
      || /^lod[012](?=[_-])/i.exec(object.name)?.[0].toLowerCase() || inherited;
    const geometry = object.geometry;
    if (geometry?.computeBoundingBox) {
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      if (geometry.boundingBox && !geometry.boundingBox.isEmpty()) {
        const box = geometry.boundingBox.clone().applyMatrix4(matrix);
        full.union(box);
        if (!tier) shared.union(box);
        else {
          if (!tiers.has(tier)) tiers.set(tier, new THREE.Box3());
          tiers.get(tier).union(box);
        }
      }
    }
    assertRigidPlanNode(object, metadata);
    const planIndex = entries.length;
    entries.push({
      source: object,
      parentIndex,
      name: object.name || '',
      isMesh: object.isMesh === true,
      recordIds: null,
    });

    if (object.geometry) markImmutableResource(object.geometry, resources);
    const materials = Array.isArray(object.material)
      ? object.material
      : object.material ? [object.material] : [];
    for (const material of materials) {
      markImmutableResource(material, resources);
      collectTextures(material, resources, seenTextures);
    }

    // Older hubs kept individual lamp meshes. Capture their centers in the one decode walk,
    // before any geometry CPU arrays can detach. Current merged hubs have empty carriers.
    if (berthLenses && object.isMesh && /^LOD0_Light_Berth_\d+_.*_floodlamp$/.test(object.name)) {
      if (!object.geometry.boundingBox) object.geometry.computeBoundingBox();
      const center = object.geometry.boundingBox.getCenter(new THREE.Vector3());
      berthLenses.push({ name: object.name, center: template.worldToLocal(object.localToWorld(center)) });
    }

    const recordIds = readSemanticRecordIds(object, records, indexByRecordId, planIndex);
    if (recordIds) entries[planIndex].recordIds = recordIds;

    for (const child of object.children) visit(child, planIndex, matrix, tier);
  };
  visit(template, -1);
  const stamp = box => box.isEmpty() ? null : deepFreeze({
    center: box.getCenter(new THREE.Vector3()).toArray(),
    size: box.getSize(new THREE.Vector3()).toArray(),
  });
  const packageBounds = stamp(full);
  const tierBounds = {};
  if (tiers.size) {
    for (const level of SHIP_TIER_LEVELS) tierBounds[level] = null;
    for (const [level, box] of tiers) tierBounds[level] = stamp(box.union(shared));
  }
  Object.freeze(tierBounds);

  for (const recordId of records.keys()) {
    if (!indexByRecordId.has(recordId)) {
      throw new Error(`Render package semantic locator ${recordId} is missing from decoded render.glb.`);
    }
  }

  // Resolve the three lookup tables to plan indices once. createInstance then materialises them
  // by array index with no name matching, no userData reads and no validation.
  const nodePlanIndices = metadata.nodes.map((record) => indexByRecordId.get(record.id));
  const anchorPlanIndices = metadata.anchors.map((record) => indexByRecordId.get(record.id));
  const dynamicGroupPlanIndices = metadata.dynamicGroups.map((record) => {
    const planIndex = indexByRecordId.get(record.nodeId);
    if (planIndex === undefined) {
      throw new Error(`Render package ${metadata.assetId} dynamic group ${record.id} has no instance node.`);
    }
    return planIndex;
  });

  if (counting) {
    // One traversal, one semantic compile, for the whole package. Both are load-time by
    // construction now; the per-instance path records neither.
    counting.countGraphTraversal(entries.length, 'package-plan-compile');
    counting.countRuntimeSemanticCompile('package-plan-compile', entries.length);
  }

  return Object.freeze({
    entries,
    packageBounds, tierBounds,
    templateNodes: new Set(entries.map((entry) => entry.source)),
    resources,
    nodePlanIndices,
    anchorPlanIndices,
    dynamicGroupPlanIndices,
    berthLenses,
    nodeCount: entries.length,
  });
}

/**
 * A flat rigid plan reconstructs nodes with cloneObjectPreservingUserData(source, false), which
 * copies the transform, visibility, shadow flags, layers and plain userData but shares geometry,
 * materials and their texture references. That is exact for Object3D/Group/Mesh and wrong for
 * anything carrying rebindable structure (skeletons, LOD level tables, per-instance matrices) or
 * scene-level state (lights, cameras).
 */
function assertSceneRoot(template, metadata) {
  if (
    !template
    || typeof template.clone !== 'function'
    || typeof template.traverse !== 'function'
    || !Array.isArray(template.children)
  ) {
    throw new Error(`Render package ${metadata.assetId} decoder did not return a Three.js scene root.`);
  }
}

function assertRigidPlanNode(object, metadata) {
  const unsupported = object.isSkinnedMesh ? 'a skinned mesh'
    : object.isBone ? 'a bone'
      : object.isInstancedMesh ? 'an instanced mesh'
        : object.isLOD ? 'an LOD group'
          : object.isLight ? 'a light'
            : object.isCamera ? 'a camera'
              : null;
  if (unsupported) {
    throw new Error(
      `Render package ${metadata.assetId} node ${object.name || '(unnamed)'} is ${unsupported}; `
      + 'render packages must contain only rigid Object3D/Group/Mesh nodes.',
    );
  }
}

/** Validate one node's semantic locator payload and bind its record ids to this plan index. */
function readSemanticRecordIds(object, records, indexByRecordId, planIndex) {
  const payload = object.userData?.[RENDER_PACKAGE_SEMANTIC_EXTRAS_KEY];
  if (payload == null) return null;
  if (!isPlainObject(payload)) {
    throw new Error(`Render package semantic locator on ${object.name || '(unnamed)'} must be an object.`);
  }
  const unknownKeys = Object.keys(payload).filter(
    (key) => !['schema', 'recordIds', 'rawNodeName'].includes(key),
  );
  if (unknownKeys.length > 0 || payload.schema !== RENDER_PACKAGE_SEMANTIC_EXTRAS_SCHEMA) {
    throw new Error(`Render package semantic locator on ${object.name || '(unnamed)'} has an unsupported schema.`);
  }
  if (!Array.isArray(payload.recordIds) || payload.recordIds.length === 0) {
    throw new Error(`Render package semantic locator on ${object.name || '(unnamed)'} has no record IDs.`);
  }
  if (typeof payload.rawNodeName !== 'string') {
    throw new Error(`Render package semantic locator on ${object.name || '(unnamed)'} has no raw node name.`);
  }

  const localIds = new Set();
  for (const recordId of payload.recordIds) {
    if (typeof recordId !== 'string' || !records.has(recordId)) {
      throw new Error(`Render package semantic locator references unknown record ${String(recordId)}.`);
    }
    if (localIds.has(recordId) || indexByRecordId.has(recordId)) {
      throw new Error(`Render package semantic locator ${recordId} is duplicated in decoded render.glb.`);
    }
    localIds.add(recordId);
    const record = records.get(recordId);
    if (payload.rawNodeName !== record.nodeName) {
      throw new Error(
        `Render package semantic locator ${recordId} names ${payload.rawNodeName || '(unnamed)'} instead of ${record.nodeName}.`,
      );
    }
    indexByRecordId.set(recordId, planIndex);
  }
  return [...localIds];
}

/**
 * Whether this authored record can bind through the package's flat flight-static instance route.
 * Mirrored placements stay on the ordinary instance producer because their face winding is a
 * placement-time mirror, and packages with dynamic groups or a retired generation keep the
 * generic hierarchy route.
 */
export function isFlightStaticRenderPackageEligible(record, options = {}) {
  if (!record || record.flightStaticV3 !== true || options.mirrorFinZ === true) return false;
  const pkg = record.renderPackage;
  if (!pkg || typeof pkg.createFlightInstance !== 'function') return false;
  if (pkg.released === true || pkg.evicted === true) return false;
  const dynamicGroups = pkg.metadata && pkg.metadata.dynamicGroups;
  if (Array.isArray(dynamicGroups) && dynamicGroups.length > 0) return false;
  return true;
}

/**
 * Whether an object belongs to an already-flat flight-static package range. Flat lane meshes carry
 * their own marker; package roots and generic package instances publish the route on userData.
 * Procedural or mirrored package consumers remain outside this predicate so their own producers
 * still collect and merge them.
 */
export function isFlightStaticPackageObject(object) {
  if (!object) return false;
  for (let node = object; node; node = node.parent) {
    const data = node.userData;
    if (!data) continue;
    if (data.spacefaceFlightStaticLane === true) return true;
    if (data.spacefaceRenderPackageDirect === true) {
      return data.spacefaceFlightStaticV3 === true
        || data.spacefaceFlightRenderPackage?.route === 'flight-static-v3';
    }
    if (data.spacefaceFlightRenderPackage?.route === 'flight-static-v3') return true;
  }
  return false;
}

function applyFlightSourcePresentation(object, source) {
  if (!source || !object) return object;
  object.castShadow = source.castShadow === true;
  object.receiveShadow = source.receiveShadow === true;
  object.renderOrder = Number.isFinite(source.renderOrder) ? source.renderOrder : 0;
  object.visible = source.visible !== false;
  object.frustumCulled = source.frustumCulled !== false;
  if (source.layers && object.layers) object.layers.mask = source.layers.mask;
  object.matrixAutoUpdate = source.matrixAutoUpdate !== false;
  return object;
}

/**
 * Flatten an eligible flight-static package into direct mesh children of `parent` for producers
 * that only consume flat primitives (foundry/arena props and scenario packaged props). The package
 * geometry and materials stay shared; no runtime static merge runs. The temporary flight instance
 * lease is released immediately because every caller already retains the package through its
 * boundary or lease owner, and the returned meshes are marked as flat package geometry so later
 * merge passes skip them.
 */
export function* materializeFlightStaticPackagePrimitivesSteps(record, parent, options = {}) {
  if (!parent || !isFlightStaticRenderPackageEligible(record, options)) return false;
  const includeAllLods = options.includeAllLods === true;
  const prepared = record.renderPackage.prepared?.primitives || record.primitives || [];
  // Foundry can select a lower LOD and rename it to LOD0 for placement. Two
  // placements may share geometry but differ in transforms, tags or materials.
  const selected = record.primitives && record.primitives.length < prepared.length
    ? new Map(record.primitives.map(p => [p.planIndex, p])) : null;
  const instance = record.renderPackage.createFlightInstance({
    name: options.name || `RenderPackage_${record.assetId || record.url || 'Prop'}`,
  });
  const moved = [];
  try {
    const packageRoot = instance?.root;
    if (!packageRoot?.isObject3D) return false;
    packageRoot.updateMatrixWorld(true);
    const rootInverse = packageRoot.matrixWorld.clone().invert();
    const relative = new THREE.Matrix4();
    let primitiveIndex = 0;
    for (const node of instance.planNodes) {
      if (!node?.isMesh) continue;
      const primitive = prepared[primitiveIndex++];
      if (primitiveIndex % 64 === 0) yield;
      if (selected) {
        const choice = selected.get(primitive?.planIndex);
        if (!choice) continue;
        node.name = choice.name;
        node.userData.spacefaceTags = choice.tags || {};
      } else if (!includeAllLods) {
        const lod = node.userData.spacefaceTags?.lod?.toLowerCase();
        if ((lod && lod !== 'lod0') || /LOD[12][_-]/i.test(node.name)) continue;
      }
      // Use the matrix snapshot from before any retained parents were moved.
      relative.multiplyMatrices(rootInverse, node.matrixWorld);
      relative.decompose(node.position, node.quaternion, node.scale);
      node.matrix.copy(relative);
      node.userData.spacefacePartUrl = record.url;
      node.userData.spacefaceRenderPackageDirect = true;
      parent.add(node);
      moved.push(node);
    }
  } finally {
    instance?.dispose?.('flight-static-flattened');
  }
  if (!moved.length) return false;
  // The flat prop producer owns these shadow flags after the temporary
  // instance drops its claim. The parent boundary retains the package.
  for (const node of moved) node.castShadow = node.receiveShadow = true;
  parent.userData.spacefaceFlightStaticV3 = true;
  return true;
}

// Cancellation can happen while a package is staged but not yet on screen.
// The package owns its shared buffers and materials across all placements.
export function* disposeDetachedPackagedGroupSteps(group) {
  const stack = [group];
  const instances = new Set();
  let visited = 0;
  while (stack.length) {
    const object = stack.pop();
    if ((++visited % 128) === 0) yield;
    if (object.userData?.renderPackageInstance) instances.add(object.userData.renderPackageInstance);
    if (!object.geometry?.userData?.spacefaceSharedAsset) object.geometry?.dispose?.();
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      if (!material?.userData?.spacefaceSharedAsset) material?.dispose?.();
    }
    for (let i = object.children.length - 1; i >= 0; i--) stack.push(object.children[i]);
  }
  for (const instance of instances) instance.dispose?.('detached-packaged-group-disposed');
}

// The bound table stores root-relative transforms in flat draw order. Resolve the
// retained parents once per package, even when a marker follows its children in
// that order. Never overwrite a parent's root-relative matrix with its local one.
function compileFlightLayout(plan, prepared) {
  const records = [...prepared.primitives, ...prepared.markers];
  const retained = new Map();
  for (const [index, record] of records.entries()) {
    if (Number.isInteger(record.planIndex)) retained.set(record.planIndex, index);
  }
  return records.map(record => {
    let ancestor = plan.entries[record.planIndex]?.parentIndex;
    while (ancestor > 0 && !retained.has(ancestor)) ancestor = plan.entries[ancestor].parentIndex;
    const parent = ancestor > 0 ? retained.get(ancestor) : -1;
    const matrix = parent < 0 ? record.matrix
      : records[parent].matrix.clone().invert().multiply(record.matrix);
    return { parent, matrix };
  });
}

class LoadedRenderPackage {
  #flightLayout;
  #hullBindings;
  #template;
  #lifecycle;
  #counters;
  #staleListeners;

  #plan;

  constructor(metadata, template, renderUrl, resources, lifecycle, prepared, counters = null, plan = null, shipTiers = null) {
    Object.defineProperties(this, {
      assetId: { value: metadata.assetId, enumerable: true },
      contentHash: { value: metadata.contentHash, enumerable: true },
      metadata: { value: metadata, enumerable: true },
      renderUrl: { value: renderUrl, enumerable: true },
      residencyKey: { value: lifecycle.entry.key, enumerable: true },
      resources: { value: Object.freeze([...resources]), enumerable: true },
      prepared: { value: prepared, enumerable: true },
      /** Verified package-carried ship tiers (null for non-ship packages). */
      packageBounds: { value: plan?.packageBounds ?? null, enumerable: true },
      tierBounds: { value: plan?.tierBounds ?? null, enumerable: true },
      shipTiers: { value: shipTiers, enumerable: true },
      /** Node count of the load-time instance plan; the per-instance work is exactly this many. */
      planNodeCount: { value: plan ? plan.nodeCount : 0, enumerable: true },
    });
    this.#template = template;
    this.#lifecycle = lifecycle;
    this.#counters = counters;
    this.#plan = plan;
    this.#staleListeners = null;
    this.released = false;
    this.evicted = false;
  }

  /**
   * Subscribe to the moment this package generation stops being mountable — the package-cache
   * lease released (the entry may be reacquired through the loader) or the residency entry
   * evicted (a permanently dead generation). Outer caches such as assetLoader's runtime.assets
   * hold assembled records, so their fulfilled tasks pin this entire decoded graph; without
   * this signal a stale task only cleared when the same source URL was requested again, which
   * kept every generation evicted between requests resident for the session (D24 heap slope).
   * Listeners run synchronously; each fires at most once per stale transition. Returns an
   * unsubscribe function.
   */
  onStale(listener) {
    if (typeof listener !== 'function') return () => {};
    const listeners = this.#staleListeners || (this.#staleListeners = new Set());
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  #notifyStale() {
    const listeners = this.#staleListeners;
    this.#staleListeners = null;
    if (!listeners) return;
    for (const listener of listeners) {
      try { listener(this); } catch (_) {}
    }
  }

  #assertExternalOwnerActive(owner) {
    if (!owner) return;
    const isOwnerReleased = this.#lifecycle.residency.isOwnerReleased;
    if (typeof isOwnerReleased === 'function' && isOwnerReleased.call(this.#lifecycle.residency, owner)) {
      throw new Error(`Render package ${this.assetId} residency owner has been released.`);
    }
  }

  markReleased() {
    if (this.released) return;
    this.released = true;
    this.#notifyStale();
  }

  markRetained() {
    this.released = false;
  }

  // Owned by this decoded generation. Neither the compiler nor any live owner
  // is retained. Device loss retires GPU admissions, not these CPU indices.
  hullBindingsFor(record, compile) {
    if (!this.shipTiers?.complete || !this.metadata.runtime || this.evicted || this.released
        || !this.prepared || record.renderPackage !== this || record.url !== this.prepared.url
        || record.primitives !== this.prepared.primitives || record.markers !== this.prepared.markers
        || record.motionBank?.bank !== this.prepared.motionBank?.bank) return null;
    return this.#hullBindings ??= compile(record, this.#plan.entries,
      record.motionBank?.bank && isFlightStaticRenderPackageEligible(record)
        ? (this.#flightLayout ??= compileFlightLayout(this.#plan, this.prepared)) : null);
  }

  get hullBindings() { return this.#hullBindings ?? null; }

  markEvicted() {
    this.#hullBindings = undefined;
    // The decoded source graph is retiring; instances own distinct Object3Ds.
    for (const entry of this.#plan?.entries || []) entry.source.castShadow = false;
    this.released = true;
    this.evicted = true;
    this.#notifyStale();
  }

  release(reason = 'render-package-released') {
    return this.#lifecycle.releasePackageOwner(this.#lifecycle.entry, reason);
  }

  dispose(reason = 'render-package-disposed') {
    return this.release(reason);
  }

  retain(owner, metadata = {}) {
    if (this.released || this.evicted || !this.#lifecycle.entry.packageOwner) return false;
    return this.#lifecycle.residency.retain(this.#lifecycle.entry.key, owner, metadata);
  }

  createInstance(instanceOptions = {}) {
    const iter = this.createInstanceSteps(instanceOptions);
    let step = iter.next();
    while (!step.done) step = iter.next();
    return step.value;
  }

  // Stepped twin: identical instantiation body, yielding per 512 plan nodes so an
  // async driver can pace the clone loop across browser beats. Sync callers
  // exhaust it inline for the same result; failure paths release identically.
  *createInstanceSteps(instanceOptions = {}) {
    if (this.released || this.evicted || !this.#lifecycle.entry.packageOwner) {
      throw new Error(`Render package ${this.assetId} must be retained before creating an instance.`);
    }
    const externalOwner = instanceOptions.residencyOwner || null;
    this.#assertExternalOwnerActive(externalOwner);
    const owner = externalOwner || this.#lifecycle.createOwner('render-instance', this.contentHash);
    const retained = this.#lifecycle.residency.retain(this.#lifecycle.entry.key, owner, {
      role: instanceOptions.residencyRole || 'render-package-instance',
      sectorId: instanceOptions.sectorId || null,
    });
    this.#assertExternalOwnerActive(externalOwner);
    if (!retained && !externalOwner) {
      throw new Error(`Render package ${this.assetId} could not retain instance residency.`);
    }

    try {
      const { metadata } = this;
      const counters = this.#counters && this.#counters.isEnabled() ? this.#counters : null;
      const plan = this.#plan;
      const { entries } = plan;
      const count = entries.length;
      const createNode = typeof instanceOptions.createNode === 'function'
        ? instanceOptions.createNode
        : null;
      const templateNodes = createNode ? plan.templateNodes : null;
      const instanceNodes = createNode ? new Set() : null;

      // ONE flat pass. Every node is reconstructed rigidly with the projected-userData clone —
      // transform, visibility, shadow flags, layers and plain userData copied; geometry, materials
      // and their texture references SHARED with the template — and attached by its recorded
      // parent index. Depth-first pre-order means a parent is always built before its children,
      // so no fixup pass is needed.
      //
      // This replaces a recursive SkeletonUtils graph clone plus a full re-traversal that
      // revalidated every semantic locator payload from scratch, per instance. The validation and
      // the record->node resolution now happened once, at load, in buildInstancePlan.
      const objects = new Array(count);
      for (let i = 0; i < count; i++) {
        // objects[] is index-addressed so a stride boundary costs nothing; the
        // partial instance is unreachable outside this leg until it returns.
        if (i > 0 && (i % 512) === 0) {
          yield;
          this.#assertExternalOwnerActive(externalOwner);
        }
        const entry = entries[i];
        const created = createNode ? createNode({
          source: entry.source,
          planIndex: i,
          parentIndex: entry.parentIndex,
        }) : null;
        const object = created == null ? cloneObjectPreservingUserData(entry.source, false) : created;
        if (!object?.isObject3D) {
          throw new TypeError(
            `Render package ${this.assetId} createNode() must return an Object3D or null for plan index ${i}.`,
          );
        }
        if (templateNodes?.has(object)) {
          throw new TypeError(
            `Render package ${this.assetId} createNode() cannot return a template node at plan index ${i}.`,
          );
        }
        if (instanceNodes?.has(object)) {
          throw new TypeError(
            `Render package ${this.assetId} createNode() must return a unique Object3D for plan index ${i}.`,
          );
        }
        if (created != null && object.children.length > 0) {
          throw new TypeError(
            `Render package ${this.assetId} createNode() must return an Object3D without children at plan index ${i}.`,
          );
        }
        if (object.parent) {
          throw new TypeError(
            `Render package ${this.assetId} createNode() must return an unattached Object3D at plan index ${i}.`,
          );
        }
        instanceNodes?.add(object);
        objects[i] = object;
        if (entry.parentIndex >= 0) objects[entry.parentIndex].add(object);
      }

      const root = objects[0];
      if (instanceOptions.name != null) root.name = String(instanceOptions.name);
      root.userData = {
        ...(root.userData || {}),
        ...(instanceOptions.userData || {}),
        packageBounds: this.packageBounds,
        tierBounds: this.tierBounds,
        spacefaceRenderPackage: {
          assetId: metadata.assetId,
          contentHash: metadata.contentHash,
        },
      };

      if (counters) {
        // Honest accounting for what replaced the clone+traverse: a flat plan iteration over
        // `count` nodes. Recording it as its own family is the point — a silent drop of
        // graphClone/graphTraversal to zero would read as elimination when it was relabelling.
        counters.countPlanInstantiation(count, 'package-instance');
        counters.countObject3dConstructed(count, 'package-instance-plan');
      }

      // Semantic maps are materialised by array index: no name matching, no userData reads, no
      // validation, and no Map built from a spread of the metadata record arrays.
      const nodes = new Map();
      const metaNodes = metadata.nodes;
      for (let i = 0; i < metaNodes.length; i++) {
        nodes.set(metaNodes[i].id, objects[plan.nodePlanIndices[i]]);
      }
      const anchors = new Map();
      const metaAnchors = metadata.anchors;
      for (let i = 0; i < metaAnchors.length; i++) {
        anchors.set(metaAnchors[i].id, objects[plan.anchorPlanIndices[i]]);
      }
      const dynamicGroups = new Map();
      const metaGroups = metadata.dynamicGroups;
      for (let i = 0; i < metaGroups.length; i++) {
        dynamicGroups.set(metaGroups[i].id, objects[plan.dynamicGroupPlanIndices[i]]);
      }

      this.#assertExternalOwnerActive(externalOwner);

      let disposed = false;
      return Object.freeze({
        route: 'render-package',
        assetId: metadata.assetId,
        contentHash: metadata.contentHash,
        root,
        nodes,
        anchors,
        dynamicGroups,
        /**
         * The instance's nodes in plan order, root first. Consumers that need to touch every node
         * (partsLibrary's tag/material specialisation) iterate this instead of calling
         * root.traverse(), which is what keeps per-instance recursive traversal at zero.
         */
        planNodes: objects,
        planEntries: entries,
        get disposed() {
          return disposed;
        },
        dispose: (reason = 'render-package-instance-disposed') => {
          if (disposed) return false;
          disposed = true;
          for (const object of objects) object.castShadow = false;
          if (!externalOwner) this.#lifecycle.residency.releaseOwner(owner, reason);
          return true;
        },
      });
    } catch (error) {
      if (!externalOwner) this.#lifecycle.residency.releaseOwner(owner, 'render-package-instance-create-failed');
      throw error;
    }
  }

  /**
   * Instantiate a rigid, package-prepared flight asset without rebuilding the decoded GLB graph.
   *
   * The ordinary v2 route clones every node in the flat plan so arbitrary authored hierarchy and
   * semantic records remain available. A flight-static v3 package has already baked that hierarchy
   * into root-relative primitive and marker matrices offline. Replaying only those declared records
   * deletes the empty carrier/group objects from the live opening scene while sharing the exact same
   * immutable geometry, materials, and textures as the decoded package.
   */
  createFlightInstance(instanceOptions = {}) {
    if (this.released || this.evicted || !this.#lifecycle.entry.packageOwner) {
      throw new Error(`Render package ${this.assetId} must be retained before creating a flight instance.`);
    }
    if ((this.metadata.dynamicGroups || []).length > 0) {
      throw new Error(`Render package ${this.assetId} has dynamic groups and cannot use the flight-static route.`);
    }
    const prepared = this.prepared;
    if (!prepared || !Array.isArray(prepared.primitives) || !Array.isArray(prepared.markers)) {
      throw new Error(`Render package ${this.assetId} has no prepared flight records.`);
    }

    const externalOwner = instanceOptions.residencyOwner || null;
    this.#assertExternalOwnerActive(externalOwner);
    const owner = externalOwner || this.#lifecycle.createOwner('flight-render-instance', this.contentHash);
    const retained = this.#lifecycle.residency.retain(this.#lifecycle.entry.key, owner, {
      role: instanceOptions.residencyRole || 'flight-render-package-instance',
      sectorId: instanceOptions.sectorId || null,
    });
    this.#assertExternalOwnerActive(externalOwner);
    if (!retained && !externalOwner) {
      throw new Error(`Render package ${this.assetId} could not retain flight instance residency.`);
    }

    try {
      const root = new THREE.Group();
      root.name = instanceOptions.name == null
        ? `FlightRenderPackage_${this.assetId}`
        : String(instanceOptions.name);
      root.userData = {
        ...(instanceOptions.userData || {}),
        spacefaceRenderPackage: {
          assetId: this.assetId,
          contentHash: this.contentHash,
        },
        packageBounds: this.packageBounds,
        tierBounds: this.tierBounds,
        spacefaceFlightRenderPackage: {
          schema: 'spaceface.flightRenderPackage.v1',
          route: 'flight-static-v3',
          fallback: false,
          primitiveCount: prepared.primitives.length,
          markerCount: prepared.markers.length,
        },
      };

      const planNodes = [root];
      if (this.#plan.berthLenses) {
        for (const { name, center } of this.#plan.berthLenses) {
          const lens = new THREE.Object3D();
          lens.name = name;
          lens.position.copy(center);
          root.add(lens);
          planNodes.push(lens);
        }
      }

      const firstRecord = planNodes.length;
      for (const primitive of prepared.primitives) {
        const source = this.#plan.entries[primitive.planIndex]?.source || null;
        const object = new THREE.Mesh(primitive.geometry, primitive.material);
        object.name = primitive.name || `FlightPrimitive_${planNodes.length}`;
        applyFlightSourcePresentation(object, source);
        object.userData = {
          ...(source?.userData || {}),
          spacefacePartUrl: prepared.url,
          spacefaceTags: primitive.tags || {},
          spacefaceFlightStaticLane: true,
        };
        planNodes.push(object);
      }

      const markerNodes = new Map();
      for (const marker of prepared.markers) {
        const source = this.#plan.entries[marker.planIndex]?.source || null;
        const object = new THREE.Object3D();
        object.name = marker.name || `FlightMarker_${planNodes.length}`;
        applyFlightSourcePresentation(object, source);
        object.userData = {
          ...(source?.userData || {}),
          ...(marker.userData || {}),
          spacefacePartUrl: prepared.url,
          spacefaceTags: marker.tags || {},
        };
        planNodes.push(object);
        markerNodes.set(object.name, object);
      }

      const layout = this.#flightLayout ??= compileFlightLayout(this.#plan, prepared);
      let previous = null;
      for (let i = 0; i < layout.length; i++) {
        const { parent, matrix } = layout[i];
        const object = planNodes[firstRecord + i];
        object.matrix.copy(matrix);
        // Material splits of one quantized mesh share the same transform.
        if (previous && previous.matrix.equals(matrix)) {
          object.position.copy(previous.position);
          object.quaternion.copy(previous.quaternion);
          object.scale.copy(previous.scale);
        } else {
          matrix.decompose(object.position, object.quaternion, object.scale);
        }
        previous = object;
        (parent < 0 ? root : planNodes[firstRecord + parent]).add(object);
      }

      const nodes = new Map();
      const anchors = new Map();
      for (const record of this.metadata.anchors || []) {
        const object = markerNodes.get(record.nodeName);
        if (object) anchors.set(record.id, object);
      }

      this.#assertExternalOwnerActive(externalOwner);

      const counters = this.#counters && this.#counters.isEnabled() ? this.#counters : null;
      if (counters) {
        counters.countPlanInstantiation(planNodes.length, 'flight-static-v3');
        counters.countObject3dConstructed(planNodes.length, 'flight-static-v3');
      }

      let disposed = false;
      return Object.freeze({
        route: 'flight-static-v3',
        assetId: this.assetId,
        contentHash: this.contentHash,
        root,
        nodes,
        anchors,
        dynamicGroups: new Map(),
        planNodes,
        planEntries: null,
        get disposed() {
          return disposed;
        },
        dispose: (reason = 'flight-render-package-instance-disposed') => {
          if (disposed) return false;
          disposed = true;
          for (const object of planNodes) object.castShadow = false;
          if (!externalOwner) this.#lifecycle.residency.releaseOwner(owner, reason);
          return true;
        },
      });
    } catch (error) {
      if (!externalOwner) {
        this.#lifecycle.residency.releaseOwner(owner, 'flight-render-package-instance-create-failed');
      }
      throw error;
    }
  }
}

function deepFreeze(value, seen = new Set()) {
  if (!value || typeof value !== 'object' || seen.has(value)) return value;
  seen.add(value);
  for (const child of Object.values(value)) deepFreeze(child, seen);
  return Object.freeze(value);
}

function normalizeExpectedContentHash(value) {
  if (value == null) return null;
  if (typeof value !== 'string' || !SHA256_RE.test(value)) {
    throw new Error('Render package expectedContentHash must be lowercase SHA-256 hex.');
  }
  return value;
}

function normalizeExpectedRuntimeHash(value) {
  if (value == null) return null;
  if (typeof value !== 'string' || !SHA256_RE.test(value)) {
    throw new Error('Render package expectedRuntimeHash must be lowercase SHA-256 hex.');
  }
  return value;
}

// Metadata reaching the signature is deep-frozen canonical output, so the signature of one object
// never changes; verified re-loads hand back the same object and hit this cache.
const runtimePackageSignatures = new WeakMap();
function runtimePackageSignature(metadata) {
  const frozen = metadata && typeof metadata === 'object' && Object.isFrozen(metadata);
  if (frozen) {
    const cached = runtimePackageSignatures.get(metadata);
    if (cached !== undefined) return cached;
  }
  const signature = computeRuntimePackageSignature(metadata);
  if (frozen) runtimePackageSignatures.set(metadata, signature);
  return signature;
}

function computeRuntimePackageSignature(metadata) {
  return stableJsonStringify({
    content: renderPackageContentIdentity(metadata),
    runtimeHash: metadata.runtimeHash || null,
  });
}

function throwIfAborted(signal) {
  if (!signal || !signal.aborted) return;
  if (signal.reason !== undefined) throw signal.reason;
  const error = new Error('Render package request aborted.');
  error.name = 'AbortError';
  throw error;
}

async function resolveMetadata(metadataOrUrl, signal, fetchImpl, cacheMode = 'no-cache') {
  if (typeof metadataOrUrl !== 'string' || !metadataOrUrl) {
    throw new Error('Render package loader requires metadata or a render-package.json URL.');
  }
  if (typeof fetchImpl !== 'function') throw new Error('Render package loader requires fetch to load metadata URLs.');
  // The request admission owns this fetch: disposal or the caller's own abort stops the
  // download instead of letting it run on unwatched. admission.wait() still owns releasing
  // the caller if an injected fetch ignores the signal.
  throwIfAborted(signal);
  const response = await fetchImpl(metadataOrUrl, signal ? { cache: cacheMode, signal } : { cache: cacheMode });
  throwIfAborted(signal);
  if (!response.ok) throw new Error(`Render package metadata fetch failed: HTTP ${response.status} ${metadataOrUrl}`);
  const metadata = await response.json();
  throwIfAborted(signal);
  const responseUrl = typeof response.url === 'string' && response.url
    ? response.url
    : metadataOrUrl;
  return { metadata, baseUrl: resourceBaseUrl(responseUrl) };
}

function isStalePackageCacheError(error) {
  const message = String(error && error.message || error);
  return /trust-anchor mismatch|content hash mismatch|SHA-256 mismatch|byte length mismatch/i.test(message);
}

// A hung fetch would wedge the package task forever: the cache entry only evicts on settle,
// so an unsettled corpse pins every later request to the same dead promise. The stall bound
// below rejects a fetch that stops moving bytes for this long. It is armed per chunk, not as a
// fixed wall over the whole download: a throttled handset's flowing multi-megabyte render.glb
// takes longer than one wall yet never stalls, and a fixed bound aborted it mid-download and
// failed the boot closed (D188: every in-flight package died at its own +90s under Fast 3G).
const RENDER_PACKAGE_FETCH_STALL_MS = 90000;

// Only use a preallocated output when both the package and the wire agree on
// the size of the decoded body. A compressed Content-Length counts wire bytes.
function canStreamIntoExactBuffer(response, expected) {
  if (!Number.isSafeInteger(expected) || expected <= 0) return false;
  const headers = response.headers;
  const length = headers?.get?.('content-length');
  const encoding = headers?.get?.('content-encoding');
  return /^\d+$/.test(length) && Number(length) === expected
    && (!encoding || encoding.trim().toLowerCase() === 'identity');
}

async function fetchWithStallBound(fetchImpl, url, cache, expected, onProgress, { signal, stallMs = RENDER_PACKAGE_FETCH_STALL_MS }) {
  throwIfAborted(signal);
  const controller = new AbortController();
  const abort = () => controller.abort(signal.reason);
  let onAbort;
  const stalled = new Promise((_, reject) => {
    onAbort = () => reject(controller.signal.reason);
    controller.signal.addEventListener('abort', onAbort, { once: true });
  });
  let timer = null;
  let reader = null;
  let consumed = false;
  const arm = () => {
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      const error = new Error(`[render-package] render.glb fetch stalled for ${stallMs}ms: ${url}`);
      error.name = 'TimeoutError';
      controller.abort(error);
    }, stallMs);
    timer?.unref?.();
  };

  async function receive() {
    const response = await fetchImpl(url, { cache, signal: controller.signal });
    // An abandoned fetch may deliver headers after its owner has already left.
    throwIfAborted(controller.signal);
    if (!response.ok) throw new Error(`Render package GLB fetch failed: HTTP ${response.status} ${url}`);
    arm();
    if (typeof response.body?.getReader !== 'function') {
      const bytes = new Uint8Array(await response.arrayBuffer());
      return { bytes, received: bytes.byteLength };
    }
    reader = response.body.getReader();
    const exact = canStreamIntoExactBuffer(response, expected) ? new Uint8Array(expected) : null;
    const chunks = exact ? null : [];
    let received = 0;
    for (;;) {
      const { done, value } = await reader.read();
      throwIfAborted(controller.signal);
      if (done) { consumed = true; break; }
      if (!value?.byteLength) continue;
      arm();
      if (typeof onProgress === 'function') onProgress(value.byteLength);
      throwIfAborted(controller.signal);
      const offset = received;
      received += value.byteLength;
      // The manifest bounds decoded bytes even for compressed and headerless
      // responses. A stale stream that keeps flowing will never hit the stall timer.
      if (received > expected) return { bytes: null, received };
      if (exact) exact.set(value, offset);
      else chunks.push(value);
    }
    if (received !== expected) return { bytes: null, received };
    if (exact) return { bytes: exact, received };
    const bytes = new Uint8Array(received);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { bytes, received };
  }

  signal?.addEventListener('abort', abort, { once: true });
  try {
    arm();
    // One race for headers and body. A non-cooperative reader cannot hold the
    // caller indefinitely, even if cancellation itself never resolves.
    return await Promise.race([receive(), stalled]);
  } finally {
    signal?.removeEventListener('abort', abort);
    controller.signal.removeEventListener('abort', onAbort);
    if (timer !== null) clearTimeout(timer);
    if (reader) {
      if (!consumed) {
        try { reader.cancel?.()?.catch?.(() => {}); } catch { /* best effort */ }
      }
      try { reader.releaseLock?.(); } catch { /* pending read */ }
    }
  }
}

// Release metadata pins the identity. Both GLB and external resources retry a
// stale immutable read once, without publishing partial bytes or retrying aborts.
async function fetchSizedBytes(fetchImpl, url, expected, onProgress, options, label) {
  const read = cache => fetchWithStallBound(fetchImpl, url, cache, expected, onProgress, options);
  let result = await read('force-cache');
  if (result.received !== expected) result = await read('reload');
  if (result.received !== expected) {
    throw new Error(`${label}: ${result.received} != ${expected}.`);
  }
  return result.bytes;
}

export async function fetchVerifiedRenderBytes(fetchImpl, url, metadata, onProgress = null, options = {}) {
  return fetchSizedBytes(fetchImpl, url, metadata.render.bytes, onProgress, options,
    `Render package byte length mismatch for ${metadata.assetId}`);
}

export function createVerifiedRenderResourceCache({
  maxEntries = VERIFIED_RESOURCE_CACHE_MAX, maxBytes = VERIFIED_RESOURCE_CACHE_MAX_BYTES,
} = {}) {
  const ready = new Map();
  const inFlight = new Map();
  let retainedBytes = 0;
  let disposed = false;

  function read(key, fetchBytes, onProgress) {
    const hit = ready.get(key);
    if (hit) {
      ready.delete(key);
      ready.set(key, hit);
      return hit;
    }
    let request = inFlight.get(key);
    if (!request) {
      if (disposed || inFlight.size >= maxEntries) return fetchBytes(onProgress);
      const listeners = new Set();
      const promise = fetchBytes(byteLength => {
        for (const notify of listeners) {
          try { notify(byteLength); } catch (_) { /* Progress cannot fail a sibling decode. */ }
        }
      }).then(bytes => {
        if (disposed || bytes.byteLength > maxBytes) return bytes;
        while (ready.size >= maxEntries || retainedBytes + bytes.byteLength > maxBytes) {
          const oldest = ready.keys().next().value;
          retainedBytes -= ready.get(oldest).byteLength;
          ready.delete(oldest);
        }
        ready.set(key, bytes);
        retainedBytes += bytes.byteLength;
        return bytes;
      }).finally(() => {
        inFlight.delete(key);
        listeners.clear();
      });
      request = { promise, listeners };
      inFlight.set(key, request);
    }
    if (typeof onProgress === 'function') request.listeners.add(onProgress);
    return request.promise;
  }

  return { read, dispose() {
    disposed = true;
    ready.clear();
    retainedBytes = 0;
    for (const request of inFlight.values()) request.listeners.clear();
    inFlight.clear();
  } };
}

async function fetchVerifiedRenderResource(fetchImpl, url, assetId, resource, onProgress) {
  const bytes = await fetchSizedBytes(fetchImpl, url, resource.bytes, onProgress, {},
    `Render package resource byte length mismatch for ${assetId} ${resource.uri}`);
  rememberVerifiedImageSourceKey(bytes, resource.sha256, resource.mimeType);
  return bytes;
}

export async function fetchVerifiedRenderResources(fetchImpl, renderUrl, metadata, onProgress = null, cache = null) {
  const resources = Array.isArray(metadata?.render?.resources) ? metadata.render.resources : [];
  const verified = new Map();
  // The verified content identity travels with the bytes (uri -> source key) so the texture
  // plugin keys dedupe/the canonical bank by the loader-verified SHA-256 instead of rehashing
  // every shared map on every package parse. Legacy readers keep the plain uri -> bytes shape.
  const sourceKeys = new Map();
  verified.sourceKeys = sourceKeys;
  if (resources.length === 0) return verified;
  const fetched = await Promise.all(resources.map(async resource => {
    const url = resolveRenderUrl(resource.uri, renderUrl);
    const fetchBytes = progress => fetchVerifiedRenderResource(fetchImpl, url, metadata.assetId, resource, progress);
    const key = `${url}\n${resource.bytes}:${resource.sha256}`;
    const bytes = await (cache ? cache.read(key, fetchBytes, onProgress) : fetchBytes(onProgress));
    return [resource, bytes];
  }));
  for (const [resource, bytes] of fetched) {
    verified.set(resource.uri, bytes);
    const sourceKey = verifiedImageSourceKey(resource.sha256, bytes.byteLength, resource.mimeType);
    if (sourceKey) sourceKeys.set(resource.uri, sourceKey);
  }
  return verified;
}

export function assertRenderResourceBindings(renderBytes, metadata) {
  verifiedRenderJson(renderBytes, metadata);
  return true;
}

function verifiedRenderJson(renderBytes, metadata) {
  const bytes = renderBytes instanceof Uint8Array ? renderBytes : new Uint8Array(renderBytes);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 20 || view.getUint32(0, true) !== 0x46546c67) {
    throw new Error(`Render package GLB is invalid for ${metadata.assetId}.`);
  }
  const jsonLength = view.getUint32(12, true);
  if (view.getUint32(16, true) !== 0x4e4f534a || 20 + jsonLength > bytes.byteLength) {
    throw new Error(`Render package GLB JSON chunk is invalid for ${metadata.assetId}.`);
  }
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLength)));
  const imageUris = new Set();
  for (const [index, image] of (json.images || []).entries()) {
    if (typeof image?.uri !== 'string' || /^data:/i.test(image.uri)) continue;
    if (image.mimeType !== 'image/ktx2') {
      throw new Error(`Render package ${metadata.assetId} image ${index} has an unsupported external URI; only declared KTX2 resources are supported.`);
    }
    imageUris.add(image.uri);
  }
  const resourceUris = new Set((metadata.render.resources || []).map((resource) => resource.uri));
  for (const uri of imageUris) {
    if (!resourceUris.has(uri)) throw new Error(`Render package ${metadata.assetId} references an undeclared external KTX2 image: ${uri}`);
  }
  for (const uri of resourceUris) {
    if (!imageUris.has(uri)) throw new Error(`Render package ${metadata.assetId} declares an unreferenced external KTX2 image: ${uri}`);
  }
  return json;
}

// Meshopt decode runs on the decoder's own blob-URL WASM worker pool rather than the present
// thread: decode is the dominant synchronous stage inside an authored admission job, so every
// meshopt buffer decoded on the glass thread is a frame hitch while a model arrives. The vendored
// pool is CSP-legal (worker-src allows blob:), uses transferable buffers both directions, and
// GLTFLoader already prefers decodeGltfBufferAsync, which falls back to the main thread whenever
// the pool is empty — so a failed spawn (or a Worker-less host such as node --test) keeps the
// old behaviour with no caller changes.
// The glbPrepass workers decode render packages' meshopt streams themselves, so this pool only
// serves the fallback and source-GLB paths. Its workers are spawned by the first such decode, not
// at start: a session that never takes those paths holds none of them.
let meshoptWorkerPoolStarted = false;
export function startMeshoptWorkerPool(MeshoptDecoder, options = {}) {
  if (meshoptWorkerPoolStarted) return;
  try {
    if (typeof Worker !== 'function' || typeof Blob !== 'function'
        || !MeshoptDecoder || typeof MeshoptDecoder.useWorkers !== 'function') return;
    const cores = (typeof navigator !== 'undefined' && Number.isFinite(navigator.hardwareConcurrency))
      ? navigator.hardwareConcurrency : 4;
    // The KTX2 transcoder already owns a worker pool; keep this lane capped so decode bursts
    // cannot evict the present thread's neighbours on small hosts.
    const width = Math.max(1, Math.min(4, cores - 1));
    let spawned = false;
    // Called at the top of the first async decode: the decoder reads its pool size at call time.
    const spawnWorkersOnce = () => {
      if (spawned) return;
      spawned = true;
      try {
        MeshoptDecoder.useWorkers(width);
      } catch (error) {
        dedupWarn('renderPackageLoader:meshopt-worker-decode', '[renderPackageLoader] meshopt worker decode unavailable; decoding on the present thread', error);
      }
    };
    // The per-decoder cap alone still lets a meshopt burst plus a KTX2 burst oversubscribe
    // cores; route worker decodes through the shared cross-decoder budget (FIFO, so the
    // decoder's own least-pending dispatch order is unchanged). decodeGltfBufferAsync is the
    // pool's only intake — the sync decoders and the no-worker fallback stay main-thread.
    const decodeGltfBufferAsync = MeshoptDecoder.decodeGltfBufferAsync;
    if (typeof decodeGltfBufferAsync === 'function' && decodeGltfBufferAsync.spacefaceDecodeBudgetGated !== true) {
      const gated = async function gatedMeshoptDecodeGltfBufferAsync(count, size, source, mode, filter) {
        spawnWorkersOnce();
        const admission = createAsyncAdmission({ label: 'meshopt-decode', ...options.admissionTimers });
        let release = null;
        try {
          release = await sharedDecodeTaskBudget().acquire({
            decodeClass: activeDecodeClass(), signal: admission.signal,
          });
          admission.assertActive();
          return await admission.wait(decodeGltfBufferAsync.call(this, count, size, source, mode, filter));
        } finally {
          release?.();
          admission.finish();
        }
      };
      gated.spacefaceDecodeBudgetGated = true;
      MeshoptDecoder.decodeGltfBufferAsync = gated;
    }
    meshoptWorkerPoolStarted = true;
  } catch (error) {
    dedupWarn('renderPackageLoader:meshopt-worker-decode', '[renderPackageLoader] meshopt worker decode unavailable; decoding on the present thread', error);
  }
}

// GLTFParser clears its dependency cache immediately before beforeRoot.
// Seed the same accessor slots used by mesh, material and node construction.
// No typed-array constructor or byte copy runs here, even for interleaved data.
function installCookedAccessors(parser, attributes, keptPositions) {
  const interleaved = new Map();
  for (const { index, array, itemSize, normalized, stride, offset, keptPosition, bounds } of attributes) {
    let attribute;
    if (stride) {
      let data = interleaved.get(array);
      if (!data) {
        data = new THREE.InterleavedBuffer(array, stride);
        interleaved.set(array, data);
      }
      attribute = new THREE.InterleavedBufferAttribute(data, itemSize, offset, normalized);
      if (keptPosition) keptPositions.set(attribute, { array: keptPosition, bounds });
    } else {
      attribute = new THREE.BufferAttribute(array, itemSize, normalized);
    }
    parser.cache.add(`accessor:${index}`, Promise.resolve(attribute));
  }
}

/**
 * The one GLB decode implementation: GLTFLoader + the shared meshopt worker pool, paced through
 * the shared parse/compile lanes, with cross-package image-source dedupe after parse. Render
 * packages, authored source GLBs and the RUCKUS character models all land here, so meshopt,
 * KTX2, prepass maps and dedupe semantics cannot drift between routes.
 */
export async function decodeGlbBuffer(bytes, options = {}) {
  if (!bytes) throw new Error('decodeGlbBuffer requires GLB bytes.');
  const buffer = bytes instanceof ArrayBuffer
    ? bytes
    : ArrayBuffer.isView(bytes)
      ? bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
      : bytes;
  defaultDecoderModules ||= Promise.all([
    import('three/addons/loaders/GLTFLoader.js'),
    import('three/addons/libs/meshopt_decoder.module.js'),
  ]);
  const [{ GLTFLoader }, { MeshoptDecoder }] = await defaultDecoderModules;
  startMeshoptWorkerPool(MeshoptDecoder);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const predecodedBufferViews = options.predecodedBufferViews || null;
  const preslicedSourceBytes = options.preslicedSourceBytes || null;
  const verifiedResources = options.verifiedExternalKtx2Resources || null;
  const verifiedSourceKeys = options.verifiedExternalKtx2SourceKeys
    || (verifiedResources && verifiedResources.sourceKeys) || null;
  const trace = typeof options.trace === 'function' ? options.trace : null;
  const attributes = options.attributes;
  const keptPositions = attributes?.length ? new WeakMap() : null;
  if (attributes?.length || predecodedBufferViews?.size || preslicedSourceBytes?.size) {
    loader.register((parser) => {
      parser.predecodedBufferViews = predecodedBufferViews;
      parser.preslicedSourceBytes = preslicedSourceBytes;
      return {
        name: 'SpaceFaceGlbPrepass',
        beforeRoot() { if (attributes?.length) installCookedAccessors(parser, attributes, keptPositions); },
      };
    });
  }
  // Stamp this decode's borrower signal on the parser: the embedded KTX2 plugin reads it
  // lazily at texture-load time, so an aborted package generation settles its texture
  // borrowers per-borrower instead of publishing decodes nobody will mount. Direct
  // GLTFLoader parses never pass a request signal and stamp null (borrower never aborts).
  loader.register((parser) => {
    parser.spacefaceDecodeSignal = options.request?.signal || null;
    return { name: 'SpaceFaceDecodeBorrowerSignal' };
  });
  if (verifiedResources && verifiedResources.size) {
    loader.register((parser) => {
      parser.verifiedExternalKtx2Resources = verifiedResources;
      if (verifiedSourceKeys) parser.verifiedExternalKtx2SourceKeys = verifiedSourceKeys;
      return { name: 'SpaceFaceVerifiedExternalKtx2Resources' };
    });
  }
  if (typeof options.configureGltfLoader === 'function') {
    const setup = options.configureGltfLoader(loader);
    if (setup?.then) await setup;
  }
  trace?.('parse:queued');
  const gltf = await scheduleGltfParse(() => {
    trace?.('parse:start');
    return loader.parseAsync(options.cookedJson || buffer, options.baseUrl || '');
  }, options.parseToken || null, options.request?.isLive, options.request?.decodeClass, options.request?.signal);
  if (!gltf) return null;
  if (keptPositions) gltf.keptPositions = keptPositions;
  trace?.('parse:complete');
  // Cross-package image-source dedupe: embedded PNG/JPEG copies collapse onto one THREE.Source
  // per distinct byte payload; embedded KTX2 sources already dedupe inside the texture plugin.
  // Paced through the class lanes so clustered parse replies can't stack the sync walk.
  await scheduleTextureDedupe(gltf, options.request?.decodeClass || activeDecodeClass(), options.parseToken, trace);
  return gltf;
}

function createDefaultGlbDecoder({ fetchImpl, configureGltfLoader, resourceCache, prepasser }) {
  return async (url, metadata, onProgress = null, trace = null, request = {}) => {
    if (typeof fetchImpl !== 'function') throw new Error('Render package loader requires fetch to load render.glb.');
    const live = () => !request.isLive || request.isLive();
    // The decode admission's signal, NOT any single requester's: joinDecode aborts it
    // only when the last live consumer leaves (or the entry is evicted/disposed), so a
    // shared transfer survives its first requester cancelling.
    const signal = request.signal || null;
    if (!live()) return null;
    throwIfAborted(signal);
    // The external KTX2 list is pinned by metadata, not by the GLB, so its reads overlap the
    // GLB transfer and prepass instead of starting a second round trip after them. Same shared
    // resource cache (dedupe, byte cap), same verification; failures are still raised only at
    // the await below, after any GLB error, so the stale-cache retry sees the same error first.
    const resourceFetch = fetchVerifiedRenderResources(fetchImpl, url, metadata, onProgress, resourceCache);
    resourceFetch.catch(() => {});
    trace?.('fetch-verify-glb:start');
    let bytes = await fetchVerifiedRenderBytes(fetchImpl, url, metadata, onProgress, { signal });
    trace?.('fetch-verify-glb:complete');
    if (!live()) return null;
    const json = verifiedRenderJson(bytes, metadata);
    let prepared;
    try {
      // Only freshly fetched, exclusively owned bytes may leave this thread.
      // Restore requests re-read the immutable package under their own lease.
      if (bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength) {
        trace?.('prepass:start');
        prepared = await prepasser.prepass(bytes.buffer, { json, holdBytes: true, keepPositions: !!request.token, ...request });
        trace?.('prepass:complete');
        if (!live()) return null;
        if (!prepared) {
          // Prepass transfer loss re-reads the GLB — unless the decode owner already
          // exited, in which case no recovery fetch starts at all.
          throwIfAborted(signal);
          bytes = await fetchVerifiedRenderBytes(fetchImpl, url, metadata, onProgress, { signal });
          assertRenderResourceBindings(bytes, metadata);
        }
      }
      trace?.('fetch-verify-images:start');
      const verifiedResources = await resourceFetch;
      trace?.('fetch-verify-images:complete');
      if (!live()) return null;
      // Fully externalized packages need no binary parser at all. Mixed or
      // embedded inputs keep the original body for unhandled dependencies.
      const attributes = prepared?.attributes;
      const complete = attributes?.length && attributes.length === json.accessors?.length
        && !json.images?.some(image => image.bufferView !== undefined);
      return await decodeGlbBuffer(prepared?.glb || bytes, {
        baseUrl: resourceBaseUrl(url),
        request,
        parseToken: request.token || metadata,
        cookedJson: complete ? json : null,
        attributes,
        predecodedBufferViews: prepared?.bufferViews,
        preslicedSourceBytes: prepared?.sourceBytes,
        verifiedExternalKtx2Resources: verifiedResources,
        verifiedExternalKtx2SourceKeys: verifiedResources.sourceKeys || null,
        trace,
        configureGltfLoader: typeof configureGltfLoader === 'function'
          ? (loader) => {
            let configurationResources;
            return configureGltfLoader(loader, metadata, {
              baseUrl: url,
              // Configuration hooks get their own writable views only if requested.
              get resources() {
                configurationResources ??= new Map(Array.from(verifiedResources, ([uri, value]) => [uri, value.slice()]));
                return configurationResources;
              },
            });
          }
          : null,
      });
    } finally {
      prepared?.releaseBytes?.();
    }
  };
}

export function collectImmutableResources(root, stats = null, retireShadowCasters = false) {
  const resources = new Set();
  root.traverse((object) => {
    if (retireShadowCasters) object.castShadow = false;
    if (stats) stats.nodes++;
    if (object.geometry) markImmutableResource(object.geometry, resources);
    const materials = Array.isArray(object.material) ? object.material : object.material ? [object.material] : [];
    for (const material of materials) {
      // Materials are commonly shared by many package meshes. Once recorded, their
      // texture graph was already visited and cannot change during this traversal.
      if (!material || resources.has(material)) continue;
      markImmutableResource(material, resources);
      collectTextures(material, resources, new Set());
    }
  });
  return resources;
}

function markImmutableResource(resource, resources) {
  if (!resource || typeof resource !== 'object' || resources.has(resource)) return;
  resource.userData = { ...(resource.userData || {}), spacefaceRenderPackageImmutable: true };
  resources.add(resource);
}

function collectTextures(value, resources, seen) {
  if (!value || typeof value !== 'object' || seen.has(value)) return;
  seen.add(value);
  if (value.isTexture) {
    markImmutableResource(value, resources);
    return;
  }
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return;
  for (const child of Object.values(value)) collectTextures(child, resources, seen);
}

function disposeUnregisteredResources(resources) {
  for (const resource of resources) {
    if (resource && typeof resource.dispose === 'function') {
      try { resource.dispose(); } catch (_) {}
    }
  }
}

export function disposeDecodedResources(decoded, extraResources = null) {
  const template = decoded?.scene || decoded;
  if (!template || typeof template.traverse !== 'function') return;
  const resources = collectImmutableResources(template, null, true);
  if (extraResources) for (const resource of extraResources) resources.add(resource);
  disposeUnregisteredResources(resources);
}

function resolveRenderUrl(uri, baseUrl) {
  const target = String(uri || '');
  const base = String(baseUrl || '');
  if (!base || ABSOLUTE_URL_RE.test(target)) return target;

  if (target.startsWith('//')) {
    if (!ABSOLUTE_URL_RE.test(base)) return target;
    return new URL(target, base).href;
  }

  if (target.startsWith('/')) {
    if (!ABSOLUTE_URL_RE.test(base)) return target;
    return new URL(target, base).href;
  }

  if (ABSOLUTE_URL_RE.test(base)) return new URL(target, base).href;
  if (base.startsWith('//')) {
    const absolute = new URL(target, `https:${base}`);
    return `//${absolute.host}${absolute.pathname}${absolute.search}${absolute.hash}`;
  }

  return resolvePathReference(target, base);
}

function resolvePathReference(target, base) {
  const { path: targetPath, suffix } = splitUrlReference(target);
  const { path: basePath } = splitUrlReference(base);
  if (!targetPath) return `${basePath}${suffix}`;

  const lastSlash = basePath.lastIndexOf('/');
  const baseDirectory = basePath.endsWith('/')
    ? basePath
    : lastSlash >= 0
      ? basePath.slice(0, lastSlash + 1)
      : '';
  const rooted = baseDirectory.startsWith('/');
  const segments = [];
  for (const segment of `${baseDirectory}${targetPath}`.split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      if (segments.length && segments.at(-1) !== '..') segments.pop();
      else if (!rooted) segments.push(segment);
      continue;
    }
    segments.push(segment);
  }

  let path = `${rooted ? '/' : ''}${segments.join('/')}`;
  if (targetPath.endsWith('/') && path && !path.endsWith('/')) path += '/';
  return `${path}${suffix}`;
}

function splitUrlReference(value) {
  const text = String(value || '');
  const queryIndex = text.indexOf('?');
  const hashIndex = text.indexOf('#');
  const suffixIndex = [queryIndex, hashIndex]
    .filter((index) => index >= 0)
    .reduce((first, index) => Math.min(first, index), text.length);
  return {
    path: text.slice(0, suffixIndex),
    suffix: text.slice(suffixIndex),
  };
}

function resourceBaseUrl(url) {
  try {
    return new URL('.', url).href;
  } catch (_) {
    const slash = String(url).lastIndexOf('/');
    return slash >= 0 ? String(url).slice(0, slash + 1) : '';
  }
}
