// Runtime authored-asset boundary for SpaceFace ship parts.
//
// This module deliberately owns transport, caching and authoring validation — not composition.
// `partsLibrary.js` consumes immutable part blueprints from here and decides where parts mount.
// The game keeps a synchronous visual-factory contract, so loads are started only after a real
// renderer is available. Required authored entities remain unpublished until their blueprint is
// ready; a temporary procedural body must never impersonate the final ship, station, or place.
import * as THREE from 'three';
import { applyAuthoredMaterialProfile, configureAuthoredMaterialProfiles } from './authoredMaterialProfiles.js';
import { rockTriplanarFamilyForAsset } from './rockTriplanar.js';
import { calibrateWaspTrimEmission } from './waspTrimEmission.js';
import { registerReaverTrim } from './ships/reaverPirate.js';
import { bindDriveIris, registerDriveIris } from './ships/driveIris.js';
import { canonicalizeObjectSurfaceProgramKeys } from './illustratedSurface.js';
import { installAuthoredPackedOrmOnPrimitives } from './packedOrmShader.js';
import { prepareHullLayoutGeometry } from './illustratedHullLayout.js';
import { SHARED_MATERIAL_ROLE, stampSharedMaterialRole } from './sharedMaterialRoles.js';
import {
  disposeAssetResidency,
  getAssetResidency,
} from './residencyManager.js';
import { activeDecodeClass, DECODE_CLASS_RANK, DECODER_IDLE_TRIM_MS, DECODERS_KEPT_WARM, regradeGltfCompile, regradeGltfParse, resolveDecodeTaskBudgetLimit, scheduleGltfCompile, scheduleGltfParse, sharedDecodeTaskBudget, withDeadlineDecodeClass, withVisibleDecodeClass } from './decodeTasks.js';
import { pinTextureBankForSector, textureBankStats } from './textureBank.js';
import { enforceCanonicalMaterialContract } from './canonicalMaterials.js';
import { cloneMaterialPreservingUserData } from './userDataClone.js';
import { createRenderPackageLoader, disposeDecodedResources, startMeshoptWorkerPool } from './renderPackageLoader.js';
import { loadMotionBank } from './motionBank.js';
import { lookupAsset } from './assetIndex.js';
import { scheduleTextureDedupe, imageSourceDedupeStats, imageSourceKeyAsync } from './imageSourceDedupe.js';
import {
  createSourceDetachManifest,
  dropPackageDetachManifest,
} from './packageCpuDetach.js';
import { createAsyncAdmission } from './asyncAdmission.js';
import { preuploadAuthoredTextures } from './textureUploadLane.js';
import { runtimeAssetUrl } from '../core/runtimeAssetUrl.js';
import { SF_DEV } from '../core/devMode.js';
import { wallNowMs as decoderNowMs } from '../core/wallNow.js';
import { freshWorkerUrl } from '../core/runtimeWorkerUrls.js';

/** The boot timeline records the first presented title frame; read-only here (a probe surface). */
function titleFramePresented() {
  const timeline = globalThis.__SF_BOOT_TIMELINE__;
  return !!(timeline && Array.isArray(timeline.marks)
    && timeline.marks.some((row) => row.name === 'title-visible' || row.name === 'title-interactive'));
}

/**
 * Dev-only: flag expensive worker startup during title dwell or later on a presented frame.
 */
function notePresentedFrameDecoderWork(label, startedAt) {
  if (!SF_DEV || !titleFramePresented()) return;
  const durationMs = Math.max(0, decoderNowMs() - startedAt);
  if (durationMs > 8) {
    console.warn(`[assetLoader] ${label} after the title frame: ${durationMs.toFixed(1)} ms`);
  }
}

/**
 * A renderer-shaped capability probe for pre-warming the KTX2 pool before the game's own renderer
 * exists. detectSupport only reads WebGL extensions on the WebGL path, so a scratch context gives
 * the workers the same transcoder config the real renderer will stamp later. The context is lost
 * once it has answered; no drawable state is created or retained.
 */
const KTX2_FORMAT_EXTENSIONS = Object.freeze([
  'WEBGL_compressed_texture_astc', 'WEBGL_compressed_texture_etc1', 'WEBGL_compressed_texture_etc',
  'WEBGL_compressed_texture_s3tc', 'EXT_texture_compression_bptc',
  'WEBGL_compressed_texture_pvrtc', 'WEBKIT_WEBGL_compressed_texture_pvrtc',
]);
function probeKtx2Support() {
  const doc = globalThis.document;
  if (!doc || typeof doc.createElement !== 'function') return null;
  let canvas = null;
  let gl = null;
  try {
    canvas = doc.createElement('canvas');
    gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
  } catch (_) {
    return null;
  }
  if (!gl) return null;
  const getExtension = (name) => {
    try { return gl.getExtension(name); } catch (_) { return null; }
  };
  // Ask before the context is lost. A lost context answers null to every name, and the workers keep
  // the first config they are given, so asking later unpacks every picture to raw RGBA: four times
  // the memory of BC7.
  const found = new Map(KTX2_FORMAT_EXTENSIONS.map((name) => [name, getExtension(name)]));
  const astcProfiles = found.get('WEBGL_compressed_texture_astc')?.getSupportedProfiles?.() ?? [];
  if (found.get('WEBGL_compressed_texture_astc')) {
    found.set('WEBGL_compressed_texture_astc', { getSupportedProfiles: () => astcProfiles });
  }
  const extensions = Object.freeze({
    has(name) { return !!found.get(name); },
    get(name) { return found.get(name) ?? null; },
  });
  try { getExtension('WEBGL_lose_context')?.loseContext?.(); } catch (_) { /* driver keeps it */ }
  return Object.freeze({ isWebGPURenderer: false, extensions });
}

function authoredRequestUrl(url) {
  if (typeof WorkerGlobalScope === 'function' && globalThis instanceof WorkerGlobalScope
      && typeof url === 'string' && /^(assets|vendor)\//.test(url)) {
    return runtimeAssetUrl(url, import.meta.url);
  }
  return url;
}

function fetchAuthoredAsset(url, options) {
  return globalThis.fetch(authoredRequestUrl(url), options);
}

export const ASSET_AUTHORING_CONTRACT = Object.freeze({
  version: 2,
  supportedVersions: Object.freeze([1, 2]),
  coordinates: Object.freeze({ handedness: 'right', forward: '+X', up: '+Y', starboard: '+Z', unit: 'metre' }),
  rootExtras: Object.freeze({
    key: 'spacefaceAsset',
    required: Object.freeze({
      contractVersion: '1 | 2',
      slot: 'hull | cockpit | engine | fin | weapon | greeble | gear | pod | place',
      forward: '+X', up: '+Y', starboard: '+Z', unit: 'metre',
      normalConvention: 'OpenGL',
      ormChannels: 'R=AO,G=Roughness,B=Metallic',
      textureCompression: 'KTX2/BasisU | KTX2/BasisU+mips | PNG-source',
    }),
  }),
  textures: Object.freeze({
    baseColor: 'sRGB',
    normal: 'tangent-space, OpenGL green-up',
    orm: 'AO/Roughness/Metallic packed into R/G/B',
    resolution: 'positive finite dimensions selected per asset and verified in representative play',
    requiredContainer: 'KTX2/BasisU via KHR_texture_basisu; contract v2 release assets include mip chains',
  }),
  tintRoles: Object.freeze(['hull', 'dark', 'accent', 'thruster', 'none']),
  canopy: Object.freeze({
    material: 'MeshPhysicalMaterial',
    transmission: 0.6,
    ior: 1.4,
    clearcoat: 1.0,
    authoredOptics: 'preserve valid glTF physical-material factors, maps, UV transforms, and channels',
    realtimeTransmission: 0,
  }),
  topology: Object.freeze({ edgeTreatment: 'asset-specific; runtime requires valid finite triangle geometry, not one modeling technique' }),
  runtime: Object.freeze({
    gltfLoader: 'three/addons/loaders/GLTFLoader.js',
    ktx2Loader: 'three/addons/loaders/KTX2Loader.js',
    dracoLoader: 'three/addons/loaders/DRACOLoader.js',
    meshoptDecoder: 'three/addons/libs/meshopt_decoder.module.js',
    basisTranscoder: 'vendor/addons/libs/basis/{basis_transcoder.js,basis_transcoder.wasm}',
    dracoDecoder: 'vendor/addons/libs/draco/gltf/{draco_decoder.js,draco_decoder.wasm,draco_wasm_wrapper.js}',
  }),
  nodeNames: Object.freeze({
    sockets: 'SOCKET_*',
    drive: 'HOOK_DRIVE_FAN | HOOK_DRIVE_CORE | HOOK_DRIVE_PLUME',
    damage: 'HOOK_NAV_* | HOOK_SENSOR_* | HOOK_ARMOR_* | HOOK_SECONDARY_*',
    mounts: 'MOUNT_COCKPIT | MOUNT_ENGINE_* | MOUNT_FIN_*',
    lod: 'LOD0_* | LOD1_* | LOD2_*',
  }),
});

export const ASSET_RUNTIME_DECODER_CONTRACT = Object.freeze({
  schema: 'spaceface.sg04AssetRuntimeDecoders.v1',
  gltfLoader: 'vendor/addons/loaders/GLTFLoader.js',
  ktx2Loader: 'vendor/addons/loaders/KTX2Loader.js',
  dracoLoader: 'vendor/addons/loaders/DRACOLoader.js',
  meshoptDecoder: 'vendor/addons/libs/meshopt_decoder.module.js',
  ktx2TranscoderPath: 'vendor/addons/libs/basis/',
  ktx2WorkerPath: 'vendor/addons/libs/basis/basis_transcoder.worker.js',
  dracoDecoderPath: 'vendor/addons/libs/draco/gltf/',
  compressedTextureExtension: 'KHR_texture_basisu',
  meshCompressionExtensions: Object.freeze([
    'KHR_draco_mesh_compression',
    'EXT_meshopt_compression',
    'KHR_meshopt_compression',
  ]),
});

/**
 * The roles an authored asset can be kept resident under. These are the classes the loader itself
 * posts; a caller may pass a more specific warm-purpose role through its request (the residency
 * governor reads 'warm|runway|prewarm|armory|predicted' from it), but every entry point still goes
 * through one retain call and one of these classes.
 */
export const ASSET_RETAIN_ROLE = Object.freeze({
  PREVIEW: 'preview',
  LIVE_BOUNDARY: 'live-boundary',
  RUNTIME_CACHE: 'runtime-cache',
  DECODE_CACHE: 'decode-cache',
  RENDER_PACKAGE_CACHE: 'render-package-cache',
  SECTOR_PREWARM: 'sector-prewarm',
});

const ASSET_RETAIN_ROLE_VALUES = new Set(Object.values(ASSET_RETAIN_ROLE));

/**
 * The one call that keeps an authored asset resident.
 *
 * `residency.retain` is the registry's single refcount path (residencyManager.js); this wrapper is
 * its only authored-asset entry point. Preview leases, the post-decode cache lease and the
 * render-package lease all land here, so owner/sector/demand metadata is shaped in one place and
 * a new retain path cannot quietly grow a different flag set.
 */
export function retainAuthoredAsset(renderer, key, owner, options = {}) {
  if (!renderer || !key || !owner) return false;
  const residency = options.residency || getAssetResidency(renderer);
  if (!residency || typeof residency.retain !== 'function') return false;
  const role = options.role ? String(options.role) : ASSET_RETAIN_ROLE.RUNTIME_CACHE;
  const metadata = {
    role,
    sectorId: options.sectorId == null ? null : String(options.sectorId),
  };
  if (options.softLease === true) metadata.softLease = true;
  if (options.decodeWarm === true) metadata.decodeWarm = true;
  if (options.decodeServed === true) metadata.decodeServed = true;
  return residency.retain(String(key), owner, metadata);
}

/** True when `role` is one of the loader's own retain classes (callers may pass a warm role). */
export function isAssetRetainRole(role) {
  return ASSET_RETAIN_ROLE_VALUES.has(String(role || ''));
}

const warned = new Set();
// Ambient tasks a deadline-or-visible caller joined — their remaining decode posts and their
// compile tail re-grade to the joiner's class, matching the budget.promote + flag window the
// join raises. The map carries the class (not just membership) so a visible joiner's tail
// claims 'visible' rather than capping at 'deadline'.
const joinedAssetTaskClasses = new WeakMap();
// Consumers that join a pending shared decode register a liveness predicate here. The
// compile tail resolves null — skipping genuinely-dead work — only when NO live consumer
// remains: the creator's owner predicate alone cannot see joiners, and without this an
// absorbed or superseded creator nulls the task and every live joiner eats 'decode-failed'
// into the boundary readmission retry arm.
const taskConsumerPredicates = new WeakMap();
// The package commit needs each shared source-URL consumer's exact residency claim, not
// merely aggregate liveness: cache-only bytes can be evicted before a late retain runs.
const packageTaskConsumers = new WeakMap();
const consumerPredicatesFor = (task) => {
  let list = taskConsumerPredicates.get(task);
  if (!list) { list = []; taskConsumerPredicates.set(task, list); }
  return list;
};
// Priority belongs to one in-flight source task, not to the package URL: a retry or another
// renderer can load the same package with a different starting class. Weak keys retire naturally
// with the task without clearing another live generation's priority.
const joinedPackageTaskClasses = new WeakMap();
const WHOLE_SHIP_ACCESSORY_TOKENS = Object.freeze(['antenna', 'decal', 'canopy', 'lens', 'clamp', 'brace', 'identity', 'cockpit']);
// Warm-purpose decode roles (sector prewarm, decode runway, roster warm, predicts): decodes
// that speculate on a spawn that has not arrived yet. Shared by the decode-cache retain below
// and the ownerless-request soft-lease classification.
const WARM_PURPOSE_RESIDENCY_ROLE = /warm|runway|prewarm|armory|predicted/i;
const GLB_MAGIC = 0x46546c67;
const GLB_VERSION = 2;
const GLB_CHUNK_JSON = 0x4e4f534a;
const _inverseRoot = new THREE.Matrix4();
const _relative = new THREE.Matrix4();
const _anchorRelative = new THREE.Matrix4();
const _bounds = new THREE.Box3();
const _boundsSize = new THREE.Vector3();
const _boundsCenter = new THREE.Vector3();
const _transformPosition = new THREE.Vector3();
const _transformQuaternion = new THREE.Quaternion();
const _transformScale = new THREE.Vector3();
const _recomposed = new THREE.Matrix4();

export class AssetContractError extends Error {
  constructor(url, errors, warnings = []) {
    super(`[assetLoader] ${url} violates the authored-part contract:\n- ${errors.join('\n- ')}`);
    this.name = 'AssetContractError';
    this.url = url;
    this.errors = errors;
    this.warnings = warnings;
  }
}

/**
 * Admit one task while the runtime is active. The task is cached before its factory runs so a
 * synchronous retirement owns (and awaits) every task whose admission already succeeded.
 */
export function admitAuthoredAssetTask(runtime, cacheKey, createTask) {
  if (!runtime || runtime.retiring) return null;
  if (!runtime.assets.has(cacheKey)) {
    const admission = createAsyncAdmission({ label: `authored-asset:${cacheKey}`, ...runtime.admissionTimers });
    const task = admission.wait(Promise.resolve().then(() => createTask(admission)));
    runtime.assets.set(cacheKey, task);
    const pendingTasks = runtime.pendingAssetTasks || (runtime.pendingAssetTasks = new Set());
    pendingTasks.add(task);
    task.then(
      (value) => {
        // Synchronous peek surface (peekSettledAuthoredRecords): the settled record rides on the
        // cached task so eviction of runtime.assets retires it automatically.
        task.sfSettledRecord = value || null;
      },
      () => { task.sfSettledRecord = null; },
    );
    task.then(
      (value) => {
        admission.finish();
        pendingTasks.delete(task);
        // A null resolution is the loader's failure contract (loadAuthoredPart catches and
        // resolves null). Keeping that settled task in the cache would poison the URL for the
        // rest of the session — every later request inherits the same miss. Evict on settle so
        // a transient fetch/decode failure retries instead of permanently blanking its owners.
        if (value == null && runtime.assets.get(cacheKey) === task) runtime.assets.delete(cacheKey);
        // A re-admitted task that produced a record supersedes any failure the evicted attempt
        // recorded under this key.
        else if (value != null && runtime.assets.get(cacheKey) === task && runtime.failures) {
          runtime.failures.delete(cacheKey);
        }
      },
      (error) => {
        admission.finish();
        pendingTasks.delete(task);
        if (runtime.assets.get(cacheKey) === task) {
          if (!runtime.retiring && runtime.failures) runtime.failures.set(cacheKey, error);
          runtime.assets.delete(cacheKey);
        }
      },
    );
  }
  return runtime.assets.get(cacheKey);
}

/**
 * Retire one decoder runtime without revoking worker object URLs that in-flight asset tasks own.
 * Cache visibility closes synchronously; decoder disposal happens once after the task snapshot has
 * settled, including rejection paths.
 */
export function retireAuthoredAssetRuntime(runtime) {
  if (!runtime) return Promise.resolve();
  if (runtime.retirementPromise) return runtime.retirementPromise;

  runtime.retiring = true;
  const ownedTasks = runtime.pendingAssetTasks
    ? [...runtime.pendingAssetTasks]
    : [...runtime.assets.values()];
  runtime.assets.clear();
  runtime.failures.clear();
  if (runtime.pendingAssetTasks) runtime.pendingAssetTasks.clear();

  runtime.retirementPromise = Promise.allSettled(ownedTasks)
    .then(() => disposeRuntimeDecoders(runtime), () => disposeRuntimeDecoders(runtime))
    .then(() => undefined, () => undefined);
  return runtime.retirementPromise;
}

/**
 * Renderer-to-runtime ownership. Disposal detaches the renderer synchronously so later callers can
 * acquire a fresh runtime, while repeated disposal keeps the original guarded retirement Promise.
 */
export function createAuthoredAssetRuntimeRegistry(runtimeFactory) {
  const activeByRenderer = new WeakMap();
  const retirementByRenderer = new WeakMap();

  function get(renderer) {
    let runtimePromise = activeByRenderer.get(renderer);
    if (!runtimePromise) {
      retirementByRenderer.delete(renderer);
      runtimePromise = Promise.resolve().then(() => runtimeFactory(renderer));
      activeByRenderer.set(renderer, runtimePromise);
      runtimePromise.catch(() => {
        if (activeByRenderer.get(renderer) === runtimePromise) activeByRenderer.delete(renderer);
      });
    }
    return runtimePromise;
  }

  function peek(renderer) {
    return activeByRenderer.get(renderer) || null;
  }

  function dispose(renderer) {
    const runtimePromise = activeByRenderer.get(renderer);
    if (!runtimePromise) return retirementByRenderer.get(renderer) || Promise.resolve();

    activeByRenderer.delete(renderer);
    const retirementPromise = runtimePromise
      .then((runtime) => retireAuthoredAssetRuntime(runtime))
      .catch(() => undefined);
    retirementByRenderer.set(renderer, retirementPromise);
    return retirementPromise;
  }

  return Object.freeze({ get, peek, dispose });
}

function disposeRuntimeDecoders(runtime) {
  try { runtime.renderPackages?.dispose('authored-runtime-retired'); } catch (_) {}
  const decoders = runtime.disposableDecoders || [];
  runtime.disposableDecoders = [];
  for (const decoder of decoders) {
    try { if (decoder && typeof decoder.dispose === 'function') decoder.dispose(); } catch (_) {}
  }
}

/**
 * Process-wide shared KTX2Loader ownership for authored-asset runtimes.
 *
 * Three.js warns when multiple KTX2Loader instances initialize (each loads the Basis
 * transcoder and allocates a worker pool). Main flight and New Game ship preview each
 * create their own authored-asset runtime; they must share one loader. Reference counting
 * keeps the shared loader alive while any runtime still owns it, so disposing the preview
 * runtime cannot revoke the main runtime's transcoder mid-session.
 *
 * `acquire(renderer)` re-runs `detectSupport(renderer)` so each runtime still stamps
 * support against its own WebGL/WebGPU context before loads proceed.
 *
 * @param {{ createLoader?: () => Promise<{ detectSupport?: Function, dispose?: Function }> }} [options]
 * @returns {{ acquire: Function, release: Function, peek: Function }}
 */
export function createSharedKtx2LoaderOwner(options = {}) {
  const createLoader = typeof options.createLoader === 'function'
    ? options.createLoader
    : createDefaultKtx2Loader;
  let shared = null;

  function ensureEntry() {
    if (!shared) {
      const entry = {
        refs: 0,
        loader: null,
        ready: null,
        prewarmed: null,
      };
      entry.ready = Promise.resolve()
        .then(() => createLoader())
        .then((loader) => {
          entry.loader = loader;
          return loader;
        });
      shared = entry;
    }
    return shared;
  }

  async function acquire(renderer) {
    const entry = ensureEntry();
    entry.refs += 1;
    try {
      const loader = await entry.ready;
      if (renderer && loader && typeof loader.detectSupport === 'function') {
        loader.detectSupport(renderer);
      }
      return loader;
    } catch (error) {
      releaseEntry(entry);
      throw error;
    }
  }

  /**
   * One pre-warm for the boot: create the shared loader, stamp the transcoder capability config
   * from a scratch WebGL probe, wait for the wasm, and hand it to every pool worker. The worker
   * pool is sized once by configureCspSafeKtx2Loader; this only fills the slots it declared.
   */
  async function prewarm() {
    const entry = ensureEntry();
    if (!entry.prewarmed) {
      entry.prewarmed = (async () => {
        const loader = await entry.ready;
        if (!loader) return 0;
        if (!loader.workerConfig && typeof loader.detectSupport === 'function') {
          const support = probeKtx2Support();
          if (!support) return 0;
          loader.detectSupport(support);
        }
        // The CSP-safe init fetches the wasm and installs the worker creator; workers cannot be
        // created before it has resolved.
        if (typeof loader.init === 'function') await loader.init();
        if (shared !== entry) return 0;
        const pool = loader.workerPool;
        if (!pool || typeof pool.prewarmWorkers !== 'function') return 0;
        return pool.prewarmWorkers();
      })().catch((error) => {
        // A speculative failed factory has no acquire/release pair to retire its rejected
        // promise. Let the real decode retry, without invalidating a newer generation.
        if (!entry.loader && shared === entry) shared = null;
        entry.prewarmed = null;
        throw error;
      });
    }
    return entry.prewarmed;
  }

  function release(loader) {
    if (!shared) return;
    // Only the shared generation may be released through this owner. A stale handle from a
    // previous fully-retired generation is ignored so double-release cannot poison a new loader
    // — including while that loader is still being created (shared.loader null): a legitimate
    // holder only ever releases after its acquire resolved, when shared.loader is its loader.
    if (loader != null && loader !== shared.loader) return;
    releaseEntry(shared);
  }

  function releaseEntry(entry) {
    if (!entry || entry.refs <= 0) return;
    entry.refs -= 1;
    if (entry.refs > 0) return;
    if (shared === entry) shared = null;
    // Prefer synchronous dispose once the loader exists so runtime retirement matches the
    // prior disposableDecoders timing. If create is still in flight, dispose after settle.
    if (entry.loader && typeof entry.loader.dispose === 'function') {
      try { entry.loader.dispose(); } catch (_) { /* dispose is best-effort */ }
      return;
    }
    entry.ready.then((loader) => {
      try {
        if (loader && typeof loader.dispose === 'function') loader.dispose();
      } catch (_) { /* dispose is best-effort */ }
    }).catch(() => { /* creation failure: nothing to dispose */ });
  }

  function peek() {
    if (!shared) return null;
    return Object.freeze({
      refCount: shared.refs,
      loader: shared.loader,
    });
  }

  return Object.freeze({ acquire, release, peek, prewarm });
}

async function createDefaultKtx2Loader() {
  const { KTX2Loader } = await import('three/addons/loaders/KTX2Loader.js');
  const ktx2 = new KTX2Loader();
  ktx2.setTranscoderPath(authoredRequestUrl(ASSET_RUNTIME_DECODER_CONTRACT.ktx2TranscoderPath));
  // Runtime setup can run behind the loading films. The first Basis texture starts the
  // shared transcoder request through the loader's parse path.
  return configureCspSafeKtx2Loader(ktx2, {
    workerUrl: authoredRequestUrl(ASSET_RUNTIME_DECODER_CONTRACT.ktx2WorkerPath),
  });
}

/**
 * Three's stock KTX2Loader builds its Basis worker with a blob at runtime. The Basis embind glue
 * requires Function construction, so a strict packaged-page CSP terminates every worker while
 * Three's WorkerPool leaves the corresponding texture promises pending forever. Use a deterministic
 * prebuilt same-origin worker instead; Electron grants unsafe-eval only on that worker response.
 */
export function configureCspSafeKtx2Loader(ktx2, options = {}) {
  if (!ktx2 || !ktx2.workerPool || typeof ktx2.workerPool.setWorkerCreator !== 'function') {
    throw new TypeError('CSP-safe KTX2 setup requires a KTX2Loader worker pool.');
  }
  // KTX2 transcode is the widest stage of a texture-dense package decode — one task per
  // image over the pool, so a 15-texture ship package serializes into ~4 waves on the
  // stock 4-worker pool. The pool width is configured below and filled by the boot pre-warm.
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const WorkerImpl = options.WorkerImpl || globalThis.Worker;
  const MessageEventImpl = options.MessageEventImpl || globalThis.MessageEvent;
  const workerUrl = options.workerUrl || ASSET_RUNTIME_DECODER_CONTRACT.ktx2WorkerPath;
  const transcoderPath = options.transcoderPath || ktx2.transcoderPath
    || ASSET_RUNTIME_DECODER_CONTRACT.ktx2TranscoderPath;
  const wasmUrl = options.wasmUrl || `${transcoderPath}basis_transcoder.wasm`;
  let disposed = false;
  const lifetime = new AbortController();
  // The pool's own width is only a per-decoder cap — a KTX2 burst overlapping a meshopt burst
  // would still field more busy workers than the host has spare cores. Route task intake
  // through the shared cross-decoder budget (FIFO, so the pool's own queue order is unchanged);
  // when KTX2 is the only decoder working it still uses the whole budget. Tasks still queued on
  // the budget when the loader is disposed leave the queue without dispatching. Both queued and
  // in-flight callers reject, even when a terminated worker never answers.
  const decodeBudget = options.decodeBudget || sharedDecodeTaskBudget();
  const pendingPoolTasks = new Set();
  const pool = ktx2.workerPool;
  // Set capacity once. Background prewarm and the first real decode share this pool.
  if (typeof pool.setWorkerLimit === 'function' && pool.spacefaceWorkerLimitSet !== true) {
    const cores = (typeof navigator !== 'undefined' && Number.isFinite(navigator.hardwareConcurrency))
      ? navigator.hardwareConcurrency
      : 4;
    const limitStartedAt = decoderNowMs();
    // Each one keeps its own decoder heap (tens of MB). Eight of them added over 300 MB in three seconds of loading.
    pool.setWorkerLimit(Math.max(2, Math.min(3, cores - 2)));
    pool.spacefaceWorkerLimitSet = true;
    notePresentedFrameDecoderWork('KTX2 pool resize', limitStartedAt);
  }
  // The worker creator is installed by init(); time every spawn through the pool so a lazy
  // first-decode spawn (or one after trimIdleWorkers) is named on a presented frame.
  if (typeof pool.setWorkerCreator === 'function' && pool.spacefaceSpawnInstrumented !== true) {
    const installCreator = pool.setWorkerCreator.bind(pool);
    pool.spacefaceSpawnInstrumented = true;
    pool.setWorkerCreator = (create) => installCreator((...args) => {
      const spawnStartedAt = decoderNowMs();
      const worker = create(...args);
      notePresentedFrameDecoderWork('Basis worker spawn', spawnStartedAt);
      return worker;
    });
  }
  // Each Basis worker keeps a wasm heap as big as the largest picture it ever unpacked. When the
  // load goes quiet the pool returns to DECODERS_KEPT_WARM, never to none.
  const idleTrimMs = Number.isFinite(options.idleTrimMs) ? options.idleTrimMs : DECODER_IDLE_TRIM_MS;
  const setIdleTimer = options.setTimer || setTimeout;
  const clearIdleTimer = options.clearTimer || clearTimeout;
  let idleTrimTimer = null;
  const scheduleIdleTrim = () => {
    if (disposed || idleTrimMs <= 0 || typeof pool.trimIdleWorkers !== 'function') return;
    if (idleTrimTimer !== null) clearIdleTimer(idleTrimTimer);
    idleTrimTimer = setIdleTimer(() => {
      idleTrimTimer = null;
      if (!disposed) pool.trimIdleWorkers(DECODERS_KEPT_WARM);
    }, idleTrimMs);
    idleTrimTimer?.unref?.();
  };
  if (typeof pool.postMessage === 'function' && pool.spacefaceDecodeBudgetGated !== true) {
    const postTask = pool.postMessage.bind(pool);
    pool.spacefaceDecodeBudgetGated = true;
    pool.postMessage = (msg, transfer) => {
      const admission = createAsyncAdmission({
        label: 'ktx2:transcode', signal: lifetime.signal, ...options.admissionTimers,
      });
      const task = { admission, release: null };
      task.settle = () => {
        if (!pendingPoolTasks.delete(task)) return;
        if (task.release) task.release();
        admission.finish();
      };
      pendingPoolTasks.add(task);
      const work = decodeBudget.acquire({
        // No spacefaceDecodeClass read: the field is written nowhere — a pooled post
        // outlives the caller's class scope, so the only legal authority is the live
        // activeDecodeClass() at post time (W138 popin F-1).
        decodeClass: activeDecodeClass(),
        signal: admission.signal,
      }).then((release) => {
        if (admission.signal.aborted) {
          release();
          admission.assertActive();
        }
        task.release = release;
        return postTask(msg, transfer);
      });
      return admission.wait(work).finally(task.settle).finally(scheduleIdleTrim);
    };
  }

  ktx2.workerSourceURL = workerUrl;
  ktx2.transcoderBinary = null;
  ktx2.transcoderPending = null;
  ktx2.init = function initCspSafeKtx2Transcoder() {
    if (disposed) return Promise.reject(new Error('KTX2 loader has been disposed.'));
    if (!this.transcoderPending) {
      const admission = createAsyncAdmission({
        label: 'ktx2:transcoder-init', signal: lifetime.signal, ...options.admissionTimers,
      });
      const work = Promise.resolve().then(async () => {
        if (typeof fetchImpl !== 'function') throw new Error('KTX2 transcoder requires fetch.');
        const response = await fetchImpl(wasmUrl, { cache: 'force-cache', signal: admission.signal });
        if (!response || response.ok !== true) {
          throw new Error(`KTX2 transcoder fetch failed: HTTP ${response && response.status || 0} ${wasmUrl}`);
        }
        const binary = await response.arrayBuffer();
        admission.assertActive();
        if (this.transcoderPending !== task) {
          admission.abort('KTX2 initialization was superseded');
          admission.assertActive();
        }
        this.transcoderBinary = binary;
        this.workerPool.setWorkerCreator(() => {
          if (typeof WorkerImpl !== 'function') throw new Error('KTX2 transcoder requires Web Workers.');
          const worker = new WorkerImpl(freshWorkerUrl(workerUrl));
          const transcoderBinary = this.transcoderBinary.slice(0);
          installWorkerFailureDrain(worker, MessageEventImpl);
          worker.postMessage({ type: 'init', config: this.workerConfig, transcoderBinary }, [transcoderBinary]);
          return worker;
        });
      });
      const task = admission.wait(work);
      this.transcoderPending = task;
      task.then(
        () => admission.finish(),
        () => {
          admission.finish();
          if (this.transcoderPending === task) this.transcoderPending = null;
        },
      );
    }
    return this.transcoderPending;
  };
  ktx2.dispose = function disposeCspSafeKtx2Transcoder() {
    if (disposed) return;
    disposed = true;
    lifetime.abort(new Error('KTX2 loader has been disposed.'));
    // Terminated workers never answer, so settle gated tasks here to return their tokens;
    // without this every task in flight at dispose would leak a budget slot.
    if (idleTrimTimer !== null) { clearIdleTimer(idleTrimTimer); idleTrimTimer = null; }
    for (const task of pendingPoolTasks) task.settle();
    this.workerPool.dispose();
    this.transcoderBinary = null;
    this.transcoderPending = null;
    this.workerSourceURL = '';
  };
  return ktx2;
}

function installWorkerFailureDrain(worker, MessageEventImpl) {
  if (!worker || typeof worker.addEventListener !== 'function'
    || typeof worker.dispatchEvent !== 'function' || typeof MessageEventImpl !== 'function') return;
  worker.addEventListener('error', (event) => {
    if (typeof event.preventDefault === 'function') event.preventDefault();
    const error = event && event.message ? String(event.message) : 'KTX2 worker failed';
    const rejectTask = () => worker.dispatchEvent(new MessageEventImpl('message', {
      data: { type: 'error', error, data: {} },
    }));
    try { worker.terminate(); } catch (_) {}
    // WorkerPool has no error channel. Replace posting before resolving the current task so each
    // queued texture receives the same rejection instead of being transferred to a dead worker.
    worker.postMessage = () => queueMicrotask(rejectTask);
    rejectTask();
  });
}

/** Module-lifetime shared KTX2 owner used by every authored-asset runtime in this process. */
const sharedKtx2LoaderOwner = createSharedKtx2LoaderOwner();

/**
 * Warm the shared Basis workers during title dwell without blocking the first frame. The
 * loader also supports lazy first decode on immediate play or a host without a WebGL probe.
 */
export async function prewarmAuthoredAssetDecoders() {
  try {
    return await sharedKtx2LoaderOwner.prewarm();
  } catch (error) {
    warnOnce('ktx2-prewarm', '[assetLoader] KTX2 decoder pre-warm failed; the first decode will start it', error);
    return 0;
  }
}

/**
 * Soft-failure acquire for the world-texture loaders (deep-sky plates, painted planets,
 * rock families). They hold the reference for the session — the shared pool's transcode
 * work replaces their per-boot image decode — and must never fail a load because the
 * transcoder could not start; callers fall back to the plain TextureLoader path on null.
 */
export function acquireSharedKtx2Loader(renderer) {
  return sharedKtx2LoaderOwner.acquire(renderer).catch(() => null);
}

/** Pair for `acquireSharedKtx2Loader`; callers that hold the loader for object lifetime release on dispose. */
export function releaseSharedKtx2Loader(loader) {
  sharedKtx2LoaderOwner.release(loader);
}

const authoredAssetRuntimeRegistry = createAuthoredAssetRuntimeRegistry(createRuntime);
const authoredAssetPerfCountersByRenderer = new WeakMap();

/**
 * Bind authored-asset instrumentation to the real GameState counter sink that owns this renderer.
 *
 * THREE.WebGLRenderer also exposes a `.state` property, but that object is Three's internal WebGL
 * state cache — it is not SpaceFace GameState. Inferring counter ownership from that similarly named
 * property creates a second disabled perf runtime and replaces `window.__SPACEFACE_PERF__` during
 * New Game asset admission. The renderer system therefore publishes the exact sink once, before any
 * authored runtime can be created, and every asset/package counter reads only this explicit binding.
 */
export function bindAuthoredAssetPerfCounters(renderer, counters) {
  if (!renderer || (typeof renderer !== 'object' && typeof renderer !== 'function')) {
    throw new TypeError('authored-asset perf counters require a renderer owner');
  }
  if (!counters || typeof counters.isEnabled !== 'function') {
    throw new TypeError('authored-asset perf counters require a Tier-1 counter sink');
  }
  const current = authoredAssetPerfCountersByRenderer.get(renderer);
  if (current) {
    if (current !== counters) throw new Error('authored-asset perf counter owner cannot change after binding');
    return current;
  }
  if (authoredAssetRuntimeRegistry.peek(renderer)) {
    throw new Error('authored-asset perf counters must bind before the renderer runtime is created');
  }
  authoredAssetPerfCountersByRenderer.set(renderer, counters);
  return counters;
}

function boundPerfCountersForRenderer(renderer) {
  return renderer ? authoredAssetPerfCountersByRenderer.get(renderer) || null : null;
}

/**
 * Explicit authored-asset lifetime for preview roots and other non-entity render surfaces.
 * The lease is intentionally independent from renderer lifetime: replacing a dock/preview root can
 * release its GLB generation immediately while keeping the renderer and decoder runtime alive.
 */
export function createAuthoredAssetLease(renderer, options = {}) {
  const residency = options.registry || getAssetResidency(renderer);
  const owner = options.owner || Object.freeze({
    type: 'authored-asset-lease',
    id: options.ownerId == null ? null : String(options.ownerId),
  });
  const role = options.role || ASSET_RETAIN_ROLE.PREVIEW;
  const sectorId = options.sectorId == null ? null : String(options.sectorId);
  let active = true;
  const isActive = () => active && !!residency && !residency.isOwnerReleased(owner);
  const loadOptions = Object.freeze({
    residencyOwner: owner,
    residencyRole: role,
    sectorId,
    isResidencyOwnerActive: isActive,
  });
  return Object.freeze({
    owner,
    loadOptions,
    isActive,
    load(url, requestOptions = {}) {
      if (!active) return Promise.resolve(null);
      return loadAuthoredPart(url, {
        admissionVisible: role === ASSET_RETAIN_ROLE.PREVIEW,
        ...requestOptions, renderer, ...loadOptions,
      });
    },
    release(reason = 'authored-asset-lease-released') {
      if (!active) return 0;
      active = false;
      return residency ? residency.releaseOwner(owner, reason) : 0;
    },
  });
}

function authoredConsumerIsActive(options) {
  if (options.signal?.aborted || options.asyncAdmission?.signal?.aborted) return false;
  return typeof options.isResidencyOwnerActive !== 'function' || !!options.isResidencyOwnerActive();
}

function waitForAuthoredConsumer(work, options) {
  if (options.asyncAdmission) return options.asyncAdmission.wait(work);
  const signal = options.signal;
  if (!signal) return work;
  // Observe the shared decode even if this consumer has already departed. Only the consumer's
  // wait rejects: a second boundary may still own and need the cached task.
  const task = Promise.resolve(work);
  task.catch(() => {});
  const reason = () => signal.reason || Object.assign(new Error('Authored asset consumer departed.'), {
    name: 'AbortError',
  });
  if (signal.aborted) return Promise.reject(reason());
  return new Promise((resolve, reject) => {
    const onAbort = () => { signal.removeEventListener('abort', onAbort); reject(reason()); };
    signal.addEventListener('abort', onAbort);
    task.then(
      (value) => { signal.removeEventListener('abort', onAbort); resolve(value); },
      (error) => { signal.removeEventListener('abort', onAbort); reject(error); },
    );
  });
}

/**
 * Load and validate one authored GLB part. Failures resolve to null by contract: the caller's
 * procedural part remains authoritative and no entity may disappear because an asset is absent.
 */
export async function loadAuthoredPart(url, options = {}) {
  const { renderer, slot = null, optional = false } = options;
  if (!renderer || !authoredConsumerIsActive(options)) return null;
  const preuploadTextures = options.decodeOnly !== true;

  let runtime;
  try {
    runtime = await waitForAuthoredConsumer(runtimeFor(renderer), options);
  } catch (error) {
    if (authoredConsumerIsActive(options)) {
      warnOnce('runtime', '[assetLoader] GLTF/KTX2 runtime unavailable; authored parts will use procedural fallbacks', error);
    }
    return null;
  }

  if (runtime.retiring || !authoredConsumerIsActive(options)) return null;

  // Deadline-class decodes (runway/wave-hull/admission-deadline work) mark the whole fetch +
  // worker-decode window so every task this part posts — prepass, meshopt, KTX2 — is served
  // ahead of queued ambient warm inside the shared decode budget. The class travels by depth,
  // not by message, because the worker intakes are shared-loader internals. Computed before the
  // pilot branch: render-package pilots are the dominant decode path and must classify too.
  const deadlineClass = options.admissionDeadline === true
    || options.admissionVisible === true
    // 'sector-prewarm' is the incoming-sector census — its decode window is the charge
    // (or the zero-lead enter frame), a real deadline, not ambient warm. 'sector-prepared*'
    // roles are that same sector's prepared bodies — the exact next-visible set on enter,
    // so they post deadline beside the census charge rather than behind ambient roster
    // warms. 'sector-predicted' and roster prewarms correctly stay ambient: long horizon,
    // no deadline.
    || /runway|deadline|sector-prewarm|sector-prepared/i.test(String(options.residencyRole || ''));
  // admissionVisible is a deadline superset: the spawn is already at the glass, so its worker
  // posts jump ahead of even other deadline waiters via the 'visible' budget class.
  const wrapDecodeClass = options.admissionVisible === true
    ? withVisibleDecodeClass
    : (deadlineClass ? withDeadlineDecodeClass : null);

  const cacheKey = authoredPartCacheKey(url, slot);
  // A deadline caller joining an in-flight ambient task still sits on the player's
  // deadline: its remaining fetch/meshopt/KTX2 posts read activeDecodeClass() at post
  // time, so refcount the join for the rest of the task's settle — the same idiom the
  // serial lane already uses, bounded to the joined task's tail.
  // Only an unsettled join re-grades — a cached task that already resolved has no
  // queued posts left to promote.
  const joinedPendingTask = runtime.pendingAssetTasks
    && runtime.pendingAssetTasks.has(runtime.assets.get(cacheKey))
    ? runtime.assets.get(cacheKey)
    : null;
  const deadlineJoin = deadlineClass && !!joinedPendingTask;

  const renderPackagePilot = lookupAsset(url);
  if (renderPackagePilot) {
    if (deadlineJoin) {
      // Package-path join: the pilot's admitAuthoredAssetTask dedupes the shared task, but
      // its already-queued worker posts froze their budget class at enqueue — flush the
      // ambient tail the same way the GLB lane does. The wrap window the caller raises
      // around the pilot call covers the task's own tail classification, so a join needs
      // only the promote, not a second flag wrap.
      const budget = sharedDecodeTaskBudget();
      const joinClass = options.admissionVisible === true ? 'visible' : 'deadline';
      if (budget && typeof budget.promote === 'function') {
        budget.promote(joinClass);
      }
      // The package tail may already sit queued in a lower lane — same re-grade the GLB
      // lane runs on a join, resolved through the loader's content-hash cache by url.
      // Retain the strongest join class, not the last: a deadline-only joiner landing after
      // a visible joiner must not splice the shared tail back into the deadline lane.
      const prevJoinClass = joinedPackageTaskClasses.get(joinedPendingTask);
      if (!(prevJoinClass && (DECODE_CLASS_RANK[prevJoinClass] || 0) >= (DECODE_CLASS_RANK[joinClass] || 0))
        && runtime.renderPackages && typeof runtime.renderPackages.regradeCompileFor === 'function') {
        joinedPackageTaskClasses.set(joinedPendingTask, joinClass);
        runtime.renderPackages.regradeCompileFor(renderPackagePilot.metadataUrl, joinClass);
      }
    }
    const priority = options.admissionVisible === true ? 'visible' : deadlineClass ? 'deadline' : 'ambient';
    const load = () => loadAuthoredRenderPackagePilot(runtime, renderPackagePilot, url, options, priority);
    return (wrapDecodeClass ? wrapDecodeClass(load) : load()).then((record) => {
      if (record && preuploadTextures) preuploadAuthoredTextures(renderer, record);
      return record;
    });
  }
  try {
    assertSourceRouteAdmitted(url);
  } catch (error) {
    // Fail closed, but on the load contract: a released part with no package resolves null like
    // every other authored failure instead of rejecting. The recorded failure is what
    // getAuthoredAssetDiagnostic and invalidateFailedAuthoredAssets expose — a thrown refusal
    // left both empty, so the boundary died undiagnosed and unreachable by the retry sweep, and
    // a rejecting loadPart abandoned the whole serial plan decode in loadPlanIntoLibrary.
    if (!runtime.retiring) {
      runtime.failures.set(cacheKey, error);
      if (!optional) warnOnce(cacheKey, error.message);
    }
    return null;
  }
  const residency = getAssetResidency(renderer);
  const residencyOwner = options.residencyOwner || runtime.defaultResidencyOwner;
  const residencyOwnerRole = options.residencyOwnerRole || options.residencyRole
    || (options.residencyOwner ? 'live-boundary' : 'runtime-cache');
  // An ownerless warm decode has no boundary lifecycle to release its pin — a non-soft role on
  // the session fallback owner would pin it forever. softLease keeps it in the soft tier and
  // decodeWarm makes it lose byte-pressure eviction last (mirrors the decode-cache retain below).
  const ownerlessWarm = !options.residencyOwner
    && WARM_PURPOSE_RESIDENCY_ROLE.test(String(options.residencyRole || ''));
  const request = residency && residencyOwner
    // A warm re-post on an entry this owner already holds needs no request mint:
    // reclaimWarm refreshes the soft-claim stamp so the idle sort keeps the armed
    // cohort young, and the shared task cache serves the blueprint below.
    && !(ownerlessWarm && typeof residency.reclaimWarm === 'function'
      && residency.reclaimWarm(cacheKey, residencyOwner, options.sectorId || null))
    ? residency.beginRequest(cacheKey, residencyOwner, {
      role: residencyOwnerRole,
      sectorId: options.sectorId || null,
      ...(ownerlessWarm ? { softLease: true, decodeWarm: true } : {}),
    })
    : null;
  if (request && !request.shouldDecode()) {
    request.cancel('owner-departed-before-decode');
    return null;
  }

  const task = admitAuthoredAssetTask(runtime, cacheKey, (admission) => (
    (wrapDecodeClass ? () => wrapDecodeClass(() => loadGltfDocument(url, runtime.gltf, undefined, task, () => {
      // Parse-drain liveness — every consumer is registered before the queued
      // task factory starts, so canceled joiners cannot hide a live creator.
      const consumers = taskConsumerPredicates.get(task);
      return consumers && consumers.length > 0
        ? consumers.some((isLive) => isLive())
        : authoredConsumerIsActive(options);
    }))
      : () => loadGltfDocument(url, runtime.gltf, undefined, task, () => {
      const consumers = taskConsumerPredicates.get(task);
      return consumers && consumers.length > 0
        ? consumers.some((isLive) => isLive())
        : authoredConsumerIsActive(options);
    }))()
      .then((gltf) => {
        if (gltf == null) return null;
        if (admission.signal.aborted) disposeDecodedResources(gltf);
        admission.assertActive();
        // Tier-1 causal count: a full semantic compile of a source GLB into a runtime blueprint.
        const tier1 = tier1CountersForRenderer(renderer);
        if (tier1) tier1.countRuntimeSemanticCompile('source-blueprint-compile', 0);
        // Parse replies resolve in clusters — pace the synchronous compile tail through the
        // class lanes so a burst can't stack N blueprint builds in one microtask drain. The
        // tail claims the caller's class; a deadline join on an ambient task promotes it.
        const compileClass = options.admissionVisible === true
          ? 'visible'
          : (joinedAssetTaskClasses.get(task) || (deadlineClass ? 'deadline' : 'ambient'));
        return scheduleGltfCompile(() => {
          // Owner departed while the tail queued: compile is the expensive stage — skip it
          // and let the settled-null path cancel the request below. Joiners deduped onto
          // this task register their own liveness, so only resolve null when no consumer
          // remains — a live joiner still wants the record.
          const consumers = taskConsumerPredicates.get(task);
          if (consumers && consumers.length > 0 && !consumers.some((isLive) => isLive())) return null;
          return compileBlueprint(url, gltf, slot, {
            cacheKey,
            residency,
            onEvict() {
              runtime.assets.delete(cacheKey);
              runtime.failures.delete(cacheKey);
            },
          });
        }, compileClass, task);
      })
      .catch((error) => {
        if (!runtime.retiring && !admission.signal.aborted && runtime.assets.get(cacheKey) === task) {
          runtime.failures.set(cacheKey, error);
          if (error instanceof AssetContractError) {
            if (!optional) warnOnce(cacheKey, error.message);
          } else if (!optional) {
            warnOnce(cacheKey, `[assetLoader] failed to load ${url}; procedural fallback retained`, error);
          }
        }
        return null;
      })
  ));
  if (!task) {
    if (request) request.cancel('runtime-retired-before-decode');
    return null;
  }
  // The creator and pending joiners must register before the admission factory's
  // microtask can enqueue parsing. Settled cache hits need no liveness predicate;
  // retaining their options closures would grow the task's consumer list forever.
  if (runtime.pendingAssetTasks && runtime.pendingAssetTasks.has(task)) {
    consumerPredicatesFor(task).push(() => authoredConsumerIsActive(options));
  }
  if (deadlineJoin) {
    // Re-grade waiters still queued at ambient: the joined task's already-posted decodes
    // froze their budget class at enqueue and would otherwise sit behind the whole ambient
    // tail while the mount is on the player's deadline. Promote flushes the tail to deadline
    // (FIFO preserved), matching the flag window the wrap raises for its remaining posts.
    const budget = sharedDecodeTaskBudget();
    // Promote to the caller's own class: an admissionVisible joiner's tail must
    // outrank even deadline waiters, not just ambient.
    const joinClass = options.admissionVisible === true ? 'visible' : 'deadline';
    if (budget && typeof budget.promote === 'function') {
      budget.promote(joinClass);
    }
    // Retain the strongest join class, not the last: a deadline-only joiner landing after a
    // visible joiner must not downgrade the shared tail back into the deadline lane.
    const prevJoinClass = joinedAssetTaskClasses.get(task);
    if (!(prevJoinClass && (DECODE_CLASS_RANK[prevJoinClass] || 0) >= (DECODE_CLASS_RANK[joinClass] || 0))) {
      joinedAssetTaskClasses.set(task, joinClass);
      // The tail may already sit queued in a lower lane — a join lands while the task is still
      // pending (unsettled until the compile resolves), so re-grade the queued entry too. A tail
      // not yet enqueued reads this join's class when it schedules.
      regradeGltfCompile(task, joinClass);
      // The parse start one stage earlier lanes by enqueue class too — a
      // joiner's parse queued ambient would still sit behind every ambient
      // warm even after its compile tail re-grades.
      regradeGltfParse(task, joinClass);
    }
    (wrapDecodeClass || withDeadlineDecodeClass)(() => task);
  }
  const blueprint = await waitForAuthoredConsumer(task, options).catch((error) => {
    if (!optional && !runtime.retiring && authoredConsumerIsActive(options)) {
      warnOnce(cacheKey, `[assetLoader] failed to load ${url}; authored admission ended`, error);
    }
    return null;
  });
  if (!blueprint) {
    // The shared task produced no blueprint: either this consumer joined a task that its creator
    // abandoned mid-decode (owner-departed) or the decode genuinely failed. Both resolve to the
    // caller's procedural fallback; a retry is a new request, never recursion inside this one.
    if (request) request.cancel('decode-failed');
    return null;
  }
  if (!authoredConsumerIsActive(options)) {
    if (request) request.cancel('owner-departed-during-decode');
    return null;
  }
  if (request && !request.commit()) return null;
  // TEXTURE-LATE-1: the source GLB is parsed and compiled — its maps' pixels exist. Queue them
  // for upload now, a few per frame, so the body is never the first thing to ask for them.
  if (preuploadTextures) preuploadAuthoredTextures(renderer, blueprint);
  // Only boundary-scoped loads need the soft lease — the default runtime-cache owner already pins
  // non-boundary decodes for the session, and a second lease there would defeat invalidation.
  if (residency && options.residencyOwner) {
    const warm = WARM_PURPOSE_RESIDENCY_ROLE.test(String(options.residencyRole || ''));
    retainAuthoredAsset(renderer, cacheKey, runtime.decodeCacheOwner, {
      role: ASSET_RETAIN_ROLE.DECODE_CACHE,
      sectorId: options.sectorId,
      // Warm-purpose decodes (sector prewarm, decode runway, roster warm) speculate on future
      // use — a never-touched prewarm otherwise reads as the oldest idle entry and is the first
      // casualty of byte pressure, so the spawn it covered still pops cold. Non-warm boundary
      // retains are served bodies: they earn the same sweep immunity and lose the byte-pressure
      // sort last — observed demand outranks speculated demand on return visits.
      decodeWarm: warm,
      decodeServed: !warm,
    });
  }
  return blueprint;
}

export async function preloadAuthoredParts(requests, renderer) {
  const list = requests || [];
  const records = new Array(list.length);
  // Size preload concurrency from the host's decode task budget (floor 4) so closed-cast sector
  // preloads and jump-approach deltas decode in parallel while the shared decode semaphore keeps
  // true worker concurrency bounded underneath.
  const DECODE_PRELOAD_DEPTH = Math.max(
    4,
    resolveDecodeTaskBudgetLimit(typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : 4),
  );
  let cursor = 0;
  const worker = async () => {
    for (;;) {
      const i = cursor;
      cursor += 1;
      if (i >= list.length) return;
      const rawRequest = list[i];
      const request = typeof rawRequest === 'string' ? { url: rawRequest } : rawRequest;
      if (!request || !request.url) continue;
      records[i] = await loadAuthoredPart(request.url, { ...request, renderer });
    }
  };
  await Promise.all(Array.from({ length: DECODE_PRELOAD_DEPTH }, worker));
  return records.filter((record) => record !== undefined);
}

/**
 * Make a sector's spawnable archetypes resident and shader-warm, then swap to it.
 *
 * `rotateSector` alone is a swap, not a prepare-then-swap: it warms the sector being *left* and then
 * switches, which leaves the sector being *entered* to demand-load its archetypes while the player
 * is already flying in it. Every one of those loads is a decode plus a GPU upload plus a first-draw
 * shader compile, arriving exactly when the frame budget is least able to absorb them.
 *
 * So prepare first. Every archetype is retained under an owner scoped to the incoming sector, the
 * result is checked for completeness, shaders are warmed while nothing is being drawn — and only
 * then does the swap happen. Rotating before the set is resident would defeat the whole point, which
 * is why the rotate is the last statement and why an incomplete set throws instead of degrading.
 *
 * `warmShaders` is injected rather than imported so the residency contract does not depend on the
 * precompile pipeline; callers that have a renderer pass `precompile`'s warm entry point.
 */
export async function prepareSectorEntry(renderer, sectorId, requestsOrUrls, options = {}) {
  const exactSectorId = sectorId == null ? null : String(sectorId);
  if (!exactSectorId) throw new Error('prepareSectorEntry requires a sector id');
  const requested = [];
  const seen = new Set();
  for (const rawRequest of requestsOrUrls || []) {
    const request = typeof rawRequest === 'string' ? { url: rawRequest, slot: null } : rawRequest;
    if (!request || !request.url) continue;
    const normalized = Object.freeze({
      ...request,
      url: String(request.url),
      slot: request.slot == null ? null : String(request.slot),
    });
    const key = `${normalized.url}::${normalized.slot || '*'}`;
    if (seen.has(key)) continue;
    seen.add(key);
    requested.push(normalized);
  }
  const owner = options.owner || Object.freeze({ type: 'asset-incoming-sector', sectorId: exactSectorId });
  const residency = options.residency || getAssetResidency(renderer);
  const isEntryActive = typeof options.isEntryActive === 'function' ? options.isEntryActive : () => true;
  const releaseOwner = (reason) => {
    if (residency && typeof residency.releaseOwner === 'function') {
      residency.releaseOwner(owner, reason);
    }
  };

  const cancelled = () => {
    releaseOwner('sector-prewarm-cancelled');
    return Object.freeze({
      schema: 'spaceface.sectorPrepare.v1',
      sectorId: exactSectorId,
      resident: 0,
      rotated: false,
      cancelled: true,
      owner,
    });
  };

  // `loadPart` and `residency` are injectable so the ordering contract can be exercised for real
  // headlessly. A check that re-implemented this body would only prove itself consistent.
  const loadPart = options.loadPart || loadAuthoredPart;
  const records = new Array(requested.length);
  let failureReason = 'sector-prewarm-load-failed';
  try {
    // Size incoming-sector prewarm concurrency from the host decode budget (floor 4) so
    // sector-cast assets finish behind the entry/jump veil instead of spilling into live flight.
    const PREWARM_DECODE_DEPTH = Math.max(
      4,
      resolveDecodeTaskBudgetLimit(typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : 4),
    );
    let cursor = 0;
    let inactive = false;
    const worker = async () => {
      for (;;) {
        if (!isEntryActive()) { inactive = true; return; }
        const i = cursor;
        cursor += 1;
        if (i >= requested.length) return;
        const request = requested[i];
        records[i] = await loadPart(request.url, {
          ...request,
          renderer,
          sectorId: exactSectorId,
          residencyOwner: owner,
          residencyRole: ASSET_RETAIN_ROLE.SECTOR_PREWARM,
          isResidencyOwnerActive: isEntryActive,
        });
      }
    };
    await Promise.all(Array.from({ length: PREWARM_DECODE_DEPTH }, worker));
    if (inactive || !isEntryActive()) return cancelled();

    const missing = requested.filter((_, index) => !records[index]);
    if (missing.length) {
      failureReason = 'sector-prewarm-incomplete';
      throw new AssetContractError(`sector:${exactSectorId}`, [
        `${missing.length} of ${requested.length} spawnable archetypes did not become resident before `
        + `scene publish: ${missing.slice(0, 5).map((request) => request.url).join(', ')}${missing.length > 5 ? '…' : ''}`,
      ]);
    }

    if (typeof options.warmShaders === 'function') {
      failureReason = 'sector-prewarm-shader-warm-failed';
      await options.warmShaders(records.filter(Boolean), exactSectorId);
    }
    if (!isEntryActive()) return cancelled();

    // Pin all canonical textures referenced by this incoming sector's loaded records so active-sector
    // shared KTX2 GPU handles stay resident for the entire stay in this sector.
    const sectorTextures = [];
    for (const record of records) {
      if (!record) continue;
      if (Array.isArray(record.resources)) {
        for (const res of record.resources) if (res && res.isTexture === true) sectorTextures.push(res);
      }
      if (Array.isArray(record.primitives)) {
        for (const prim of record.primitives) {
          const mat = prim && prim.material;
          if (!mat) continue;
          for (const slot of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) {
            if (mat[slot] && mat[slot].isTexture === true) sectorTextures.push(mat[slot]);
          }
        }
      }
    }
    if (sectorTextures.length > 0) pinTextureBankForSector(exactSectorId, sectorTextures);

    // Swap last. Everything above is the "prepare"; this single call is the "then swap".
    // The deferred rotate still snaps currentSectorId and mints the warm-mint plan here, but
    // hands its paced release/retain/coverage legs to the caller's drain (queueWarmMint) instead
    // of paying them atomically inside this presented-frame seam — the same trade the exit
    // path's prepareSectorExitDeferred already made.
    failureReason = 'sector-prewarm-rotate-failed';
    let rotated = false;
    if (residency) {
      if (typeof options.queueWarmMint === 'function' && typeof residency.rotateSectorDeferred === 'function') {
        const mintIter = residency.rotateSectorDeferred(exactSectorId);
        if (mintIter && typeof mintIter.next === 'function') options.queueWarmMint(mintIter);
        rotated = mintIter !== false;
      } else {
        rotated = residency.rotateSector(exactSectorId);
      }
    }
    return Object.freeze({
      schema: 'spaceface.sectorPrepare.v1',
      sectorId: exactSectorId,
      resident: records.length,
      rotated,
      cancelled: false,
      owner,
    });
  } catch (error) {
    releaseOwner(failureReason);
    throw error;
  }
}

export async function getAuthoredAssetDiagnostic(renderer, url, slot = null) {
  if (!renderer) return null;
  try {
    const runtime = await runtimeFor(renderer);
    return runtime.failures.get(`${url}::${slot || '*'}`) || null;
  } catch (error) {
    return error;
  }
}

export async function getAuthoredAssetRuntimeInfo(renderer, { includeFailures = false, includeResources = false } = {}) {
  if (!renderer) return null;
  try {
    const runtime = await runtimeFor(renderer);
    const info = {
      schema: 'spaceface.authoredAssetRuntimeInfo.v1',
      source: runtime.source,
      decoders: { ...runtime.decoders },
      paths: { ...runtime.paths },
    };
    // On-demand diagnostics only: ordinary rendering does not walk the failure ledger.
    if (includeFailures) {
      info.failures = [...runtime.failures].map(([key, error]) => ({
        key,
        message: error?.message || String(error),
        code: error?.code || null,
      }));
      // Successful GLTF parses may still contain a missing texture: the official loader keeps
      // drawing the model after an image failure. Read only settled, currently resident records;
      // pending tasks are never awaited and evicted records cannot linger in this diagnostic.
      info.textureFailures = authoredTextureFailureDiagnostics(runtime);
    }
    if (includeResources) {
      // This snapshot is explicitly requested by diagnostics; nothing is walked per frame.
      // Residency is renderer-local. Shared image-source counters span the entire JS context.
      const packages = runtime.renderPackages.diagnostics();
      const residency = packages.residency;
      info.resources = {
        scope: 'renderer',
        packageCacheEntries: packages.cacheEntries,
        residentAssets: residency.residentAssets,
        residentResources: residency.residentResources,
        gpuResidentBytes: residency.gpuResidentBytes,
        gpuAccountingAuthoritative: residency.gpuAccountingAuthoritative,
        unaccountedResources: residency.unaccountedResources,
        cpuPackageBytes: residency.cpuPackageBytes,
        packageCacheOnlyBytes: residency.packageCacheOnlyBytes,
        softResidentBytes: residency.softResidentBytes,
        pendingRequests: residency.pendingRequests,
      };
      info.sharedImageSources = { scope: 'javascript-context', ...imageSourceDedupeStats() };
      info.textureBank = { scope: 'javascript-context', ...textureBankStats() };
    }
    return info;
  } catch (error) {
    return {
      schema: 'spaceface.authoredAssetRuntimeInfo.v1',
      source: 'unavailable',
      decoders: {
        gltf: false,
        ktx2: false,
        draco: false,
        meshopt: false,
      },
      paths: { ...ASSET_RUNTIME_DECODER_CONTRACT },
      error: error && error.message ? error.message : String(error),
    };
  }
}

/** On-demand list of partial KTX2 failures for the renderer's currently cached blueprints. */
export function authoredTextureFailureDiagnostics(runtime) {
  const failures = [];
  for (const [key, task] of runtime?.assets || []) {
    const rows = task?.sfSettledRecord?.report?.textureFailures;
    if (Array.isArray(rows)) for (const row of rows) failures.push({ key, ...row });
  }
  return failures;
}

export async function invalidateAuthoredAsset(renderer, url = null) {
  const runtimePromise = authoredAssetRuntimeRegistry.peek(renderer);
  if (!runtimePromise) return false;
  try {
    const runtime = await runtimePromise;
    const residency = getAssetResidency(renderer);
    const invalidateKey = (key) => {
      if (residency) {
        residency.release(key, runtime.defaultResidencyOwner, 'asset-cache-invalidated');
        // Explicit invalidation outranks the decode-cache lease: an asset held only by the soft
        // owner must still drop its compiled blueprint here.
        if (runtime.decodeCacheOwner) {
          residency.release(key, runtime.decodeCacheOwner, 'asset-cache-invalidated');
        }
        // A live boundary/preview still owns this exact generation. Keep its Promise canonical so
        // invalidation cannot admit a second decode under the same cache key.
        if (residency.has(key)) return false;
      }
      runtime.assets.delete(key);
      return true;
    };
    if (!url) {
      for (const key of [...runtime.assets.keys()]) invalidateKey(key);
      runtime.failures.clear();
      return true;
    }
    for (const key of [...runtime.assets.keys()]) if (key.startsWith(`${url}::`)) invalidateKey(key);
    for (const key of [...runtime.failures.keys()]) if (key.startsWith(`${url}::`)) runtime.failures.delete(key);
    return true;
  } catch {
    return false;
  }
}

/**
 * Drop unfinished decode tasks for the given urls so a re-admission decodes fresh instead of
 * deduping onto a wedged task that will never settle (the stall-abort path). Settled records
 * stay — a produced blueprint is a valid cache hit, and a second caller deduped on the same
 * task keeps its own Promise either way: only the cache entry is removed. The owner's pending
 * request on each key is released so nothing re-pins the corpse.
 */
export function dropWedgedAuthoredTasks(renderer, urls, owner = null) {
  const runtime = renderer && resolvedRuntimeByRenderer.get(renderer);
  const residency = getAssetResidency(renderer);
  if (!runtime || !Array.isArray(urls) || urls.length === 0) return 0;
  let dropped = 0;
  for (const url of urls) {
    if (typeof url !== 'string' || !url) continue;
    const prefix = `${url}::`;
    for (const key of [...runtime.assets.keys()]) {
      if (!key.startsWith(prefix)) continue;
      const task = runtime.assets.get(key);
      if (task && task.sfSettledRecord != null) continue;
      if (residency && owner) residency.release(key, owner, 'upgrade-stall-abort');
      runtime.assets.delete(key);
      dropped++;
    }
    if (runtime.failures) {
      for (const key of [...runtime.failures.keys()]) {
        if (key.startsWith(prefix)) runtime.failures.delete(key);
      }
    }
  }
  return dropped;
}

export async function invalidateFailedAuthoredAssets(renderer) {
  const runtimePromise = authoredAssetRuntimeRegistry.peek(renderer);
  if (!runtimePromise) return 0;
  try {
    const runtime = await runtimePromise;
    const failedKeys = [...runtime.failures.keys()];
    for (const key of failedKeys) runtime.assets.delete(key);
    runtime.failures.clear();
    return failedKeys.length;
  } catch {
    return 0;
  }
}

export function disposeAuthoredAssetRuntime(renderer) {
  const retirement = authoredAssetRuntimeRegistry.dispose(renderer);
  return Promise.resolve(retirement).finally(() => {
    disposeAssetResidency(renderer, 'authored-runtime-disposed');
  });
}

/**
 * Every authored blueprint this renderer's runtime has already decoded — the sector preload's
 * exact warm set, enumerated without re-deriving the plan or fetching anything new. Map values
 * are admitted task promises, so awaiting them is a cache read (or waits out a decode already in
 * flight), never a network request. PQ-210.00's bounded roster warm instantiates these instead
 * of sweeping the part contract for files the sector cannot draw. Failed decodes resolve null
 * and are skipped.
 */
export async function listDecodedAuthoredParts(renderer, options = {}) {
  const runtimePromise = authoredAssetRuntimeRegistry.peek(renderer);
  if (!runtimePromise) return [];
  let runtime;
  try {
    runtime = await runtimePromise;
  } catch {
    return [];
  }
  if (!runtime || runtime.retiring) return [];
  const out = [];
  const pending = Symbol('pending');
  for (const [cacheKey, task] of runtime.assets) {
    try {
      // settledOnly: a cook-time census must snapshot what is decoded, never wait out a decode
      // still in flight — awaiting the whole queue once measured a 360 s shell hold. Racing
      // each task against an already-resolved sentinel keeps resolved records and skips the
      // pending ones (they land through the live late-admission lane when they finish).
      const record = options.settledOnly === true
        ? await Promise.race([task, Promise.resolve(pending)])
        : await task;
      if (record && record !== pending) out.push({ cacheKey, record });
    } catch { /* a rejected task stays a decode failure, not a warm subject */ }
  }
  return out;
}

const resolvedRuntimeByRenderer = new WeakMap();

function runtimeFor(renderer) {
  const runtimePromise = authoredAssetRuntimeRegistry.get(renderer);
  runtimePromise.then(
    (runtime) => { resolvedRuntimeByRenderer.set(renderer, runtime); },
    () => {},
  );
  return runtimePromise;
}

const EMPTY_RECORDS = Object.freeze([]);

/**
 * Synchronous peek at the renderer's settled decode cache — prewarmed sector hulls land here well
 * before their owners' admissions queue. Used by the GFX-12 admission stand-in resolver; returns
 * only records whose decode task already produced a blueprint.
 */
export function peekSettledAuthoredRecords(renderer) {
  const runtime = renderer && resolvedRuntimeByRenderer.get(renderer);
  if (!runtime || runtime.retiring) return EMPTY_RECORDS;
  const out = [];
  for (const task of runtime.assets.values()) {
    const record = task && task.sfSettledRecord;
    if (record && Array.isArray(record.primitives)) out.push(record);
  }
  return out;
}

export function authoredPartCacheKey(url, slot) {
  return url + '::' + (slot || '*');
}

// A launch looks up its own dependencies in priority order. The runtime cache
// can also hold unrelated sectors, previous runs and menu previews.
export function peekSettledAuthoredEntries(renderer, keys) {
  const runtime = renderer && resolvedRuntimeByRenderer.get(renderer);
  if (!runtime || runtime.retiring) return EMPTY_RECORDS;
  const out = [];
  // Diagnostics can still request the entire cache.
  for (const cacheKey of keys ?? runtime.assets.keys()) {
    const record = runtime.assets.get(cacheKey)?.sfSettledRecord;
    if (record) out.push({ cacheKey, record });
  }
  return out;
}

/** Tier-1 causal counter sink explicitly owned by this renderer, or null when counting is off. */
function tier1CountersForRenderer(renderer) {
  const tier1 = boundPerfCountersForRenderer(renderer);
  return tier1 && tier1.isEnabled() ? tier1 : null;
}

async function createRuntime(renderer) {
  const decoders = { gltf: false, ktx2: false, draco: false, meshopt: false };
  const paths = { ...ASSET_RUNTIME_DECODER_CONTRACT };
  const disposableDecoders = [];
  // One decode implementation. The retail bundle aliases three/addons/loaders/GLTFLoader.js to
  // the vendored copy; a host where that module cannot evaluate is a broken build, not a second
  // parser route. The boundary still resolves procedural fallbacks through loadAuthoredPart.
  const source = 'three/addons/loaders/GLTFLoader.js';
  const mod = await import('three/addons/loaders/GLTFLoader.js');
  const gltf = new mod.GLTFLoader();
  decoders.gltf = true;

  const bindDecoders = await attachRuntimeDecoders(gltf, renderer, decoders, disposableDecoders);

  const residency = getAssetResidency(renderer);
  const renderPackages = createRenderPackageLoader({
    residency,
    counters: boundPerfCountersForRenderer(renderer),
    fetchImpl: fetchAuthoredAsset,
    configureGltfLoader(loader, metadata) {
      bindDecoders(loader);
      registerReaverTrim(loader, metadata);
      registerDriveIris(loader, metadata);
    },
    prepareDecoded(decoded, packageMetadata, renderUrl, plan) {
      const pilot = lookupAsset(packageMetadata.assetId);
      if (!pilot) throw new Error(`Unknown production render package ${packageMetadata.assetId}.`);
      const prepared = prepareRenderPackageBlueprint(pilot, decoded, packageMetadata, { renderer, plan });
      // A package carrying runtime.motionBank attests which bank bytes it was compiled against;
      // fetch + pin them once per package so every later instance binds synchronously.
      const motionRef = packageMetadata.runtime && packageMetadata.runtime.motionBank;
      if (!motionRef) return prepared;
      return loadMotionBank(motionRef, fetchAuthoredAsset)
        .then((motionBank) => Object.freeze({ ...prepared, motionBank }));
    },
  });

  return {
    gltf,
    renderPackages,
    assets: new Map(),
    pendingAssetTasks: new Set(),
    failures: new Map(),
    source,
    decoders,
    paths,
    disposableDecoders,
    retiring: false,
    retirementPromise: null,
    defaultResidencyOwner: Object.freeze({ type: 'authored-runtime-cache' }),
    // Soft lease over compiled source-route blueprints. A boundary owner releasing used to leave
    // the entry unowned, so evictIfUnowned dropped runtime.assets and every rebuild re-fetched and
    // re-decoded the same GLB into fresh texture/geometry objects. The cache owner keeps the decode
    // reusable across boundary churn; role 'decode-cache' stays governor-evictable and is reclaimed
    // by releaseUnreferencedCacheOwners at sector exit, matching the render-package lifecycle.
    decodeCacheOwner: Object.freeze({ type: 'authored-decode-cache' }),
  };
}

/**
 * Prepare the runtime blueprint for one decoded render package.
 *
 * Extracted from the inline `prepareDecoded` closure so the shipping preparation step is reachable
 * from headless harnesses and tests without standing up a renderer. Behaviour is unchanged.
 *
 * `plan` is the loader's flat instance plan for this package (see renderPackageLoader). It is the
 * seam through which package-carried semantics replace source recompilation; while v1 metadata
 * carries no primitives/markers/bounds, this still compiles the blueprint from the decoded graph
 * ONCE per package load, and the Tier-1 counter below is what keeps that visible.
 */
export function prepareRenderPackageBlueprint(pilot, decoded, packageMetadata, options = {}) {
  const renderer = options.renderer || null;
  const tier1 = tier1CountersForRenderer(renderer);
  const table = packageMetadata && packageMetadata.runtime;

  // The shipping route binds the package's precompiled runtime table: no scene traversal, no
  // name-based discovery, no bounds computation. The counter deliberately keeps the same field and
  // changes only its cause and magnitude — a field that simply went to zero would be
  // indistinguishable from a deleted call site, which is exactly how a counter fails toward good news.
  if (table && options.plan) {
    if (tier1) tier1.countRuntimeSemanticCompile('package-runtime-bind', table.primitives.length);
    const bound = bindAuthoredRuntimeTable(pilot.sourceUrl, decoded, pilot.slot, table, options.plan);
    if (bound.assetId !== pilot.runtimeAssetId) {
      throw new Error(
        `Render package ${pilot.assetId} decoded runtime asset ${bound.assetId} instead of ${pilot.runtimeAssetId}.`,
      );
    }
    return bound;
  }

  // Fallback: a package compiled before the runtime table existed. Counted separately so the
  // remaining derivation stays visible rather than blending into the bind path.
  if (tier1) tier1.countRuntimeSemanticCompile('package-blueprint-compile', 0);
  const blueprint = compileBlueprint(pilot.sourceUrl, decoded, pilot.slot);
  if (blueprint.assetId !== pilot.runtimeAssetId) {
    throw new Error(
      `Render package ${pilot.assetId} decoded runtime asset ${blueprint.assetId} instead of ${pilot.runtimeAssetId}.`,
    );
  }
  return blueprint;
}

/**
 * Bind a loaded render package to its prepared blueprint, producing the authored-part record the
 * parts library consumes. Extracted from `loadAuthoredRenderPackagePilot` unchanged.
 */
export function assembleRenderPackageRecord(renderPackage, url, assetLabel = null, options = {}) {
  const blueprint = renderPackage.prepared;
  if (!blueprint || blueprint.url !== url) {
    throw new Error(`Render package ${assetLabel || renderPackage.assetId} has no prepared blueprint for ${url}.`);
  }
  const residency = {};
  Object.defineProperties(residency, {
    key: { value: renderPackage.residencyKey, enumerable: true },
    generation: { value: renderPackage.contentHash, enumerable: true },
    state: {
      enumerable: true,
      get() { return renderPackage.evicted ? 'evicted' : 'resident'; },
    },
  });
  return Object.freeze({
    ...blueprint,
    renderPackage,
    flightStaticV3: options.flightStaticV3 === true,
    residency: Object.freeze(residency),
    report: Object.freeze({
      ...blueprint.report,
      renderPackage: Object.freeze({
        route: 'render-package',
        assetId: renderPackage.assetId,
        contentHash: renderPackage.contentHash,
      }),
    }),
  });
}

// A package outlives the load request, and its stale listener can therefore outlive the creator's
// residency predicate/warm object. Keep this closure at module scope so its context contains only
// the cache owner tuple, rather than sharing `loadAuthoredRenderPackagePilot`'s request scope.
function subscribeExactPackageTaskToStaleness(renderPackage, runtime, cacheKey, task) {
  if (!renderPackage || typeof renderPackage.onStale !== 'function' || runtime.assets.get(cacheKey) !== task) return;
  task.sfUnsubscribePackage = renderPackage.onStale(() => {
    if (runtime.assets.get(cacheKey) === task) runtime.assets.delete(cacheKey);
  });
}

export async function loadAuthoredRenderPackagePilot(runtime, pilot, url, options, priority = activeDecodeClass()) {
  const slot = options.slot || null;
  const optional = options.optional === true;
  const cacheKey = authoredPartCacheKey(url, slot);
  const active = authoredConsumerIsActive(options);
  const previous = runtime.assets.get(cacheKey);
  if (!active && !previous) return null;
  // The renderer looks up a slot by its stable URL. Never let this outer task bypass
  // the package loader's trust anchors when a refit replaces the file in that slot.
  const { hash, metadataUrl, assetId } = pilot;
  const flightStatic = pilot.flightStaticV3 === true;
  const expectedRuntime = flightStatic ? pilot.runtimeHash : null;
  if (previous && (previous.sfPackageHash !== hash || previous.sfPackageRuntime !== expectedRuntime
    || previous.sfFlightStatic !== flightStatic)) {
    if (!active) return null;
    previous.sfSuperseded = true;
    previous.sfUnsubscribePackage?.();
    runtime.assets.delete(cacheKey);
    previous.sfCancelPackage?.();
    // One source task owns one package lease. Existing mounted instances own their own.
    previous.then(record => record?.renderPackage?.release('source-package-replaced'), () => {});
  }
  const packageConsumer = {
    residencyOwner: options.residencyOwner || runtime.defaultResidencyOwner,
    residencyRole: options.residencyRole
      || (options.residencyOwner ? ASSET_RETAIN_ROLE.LIVE_BOUNDARY : ASSET_RETAIN_ROLE.RUNTIME_CACHE),
    residencyOwnerRole: options.residencyOwnerRole || null,
    residencySectorId: options.sectorId || null,
    residencySoftLease: !options.residencyOwner
      && WARM_PURPOSE_RESIDENCY_ROLE.test(String(options.residencyRole || '')),
    isResidencyOwnerActive: () => !task.sfSuperseded && authoredConsumerIsActive(options),
  };
  const task = admitAuthoredAssetTask(runtime, cacheKey, (admission) => {
    if (task.sfSuperseded) return null;
    // The package loader sees one source-URL borrower, even when several worlds
    // share its fetch. Only the final departure can withdraw that borrower.
    task.sfCancelPackage = admission.abort;
    return runtime.renderPackages.load(metadataUrl, {
      // A visible load can overlap hundreds of ambient requests. Only a borrower
      // of this exact model can promote its parse while metadata is in flight.
      getDecodeClass() {
        const joined = joinedPackageTaskClasses.get(task);
        return DECODE_CLASS_RANK[joined] > DECODE_CLASS_RANK[priority] ? joined : priority;
      },
      signal: admission.signal,
      // Byte progress re-arms this task's 120 s admission wall: a slow-but-flowing handset
      // download must not be aborted mid-stream while it is actively arriving (D188).
      onFetchProgress: () => admission.touch(),
      expectedContentHash: hash,
      ...(flightStatic ? { expectedRuntimeHash: expectedRuntime } : {}),
      // Carry the owner at commit, before byte pressure can reclaim the package.
      ...packageConsumer,
      // Source-URL dedupe means later consumers never call renderPackages.load themselves.
      // Keep shared decode liveness separate from this first caller's residency ownership:
      // a live joiner needs the bytes but must not revive the departed creator's retain.
      getSharedDecodeConsumers: () => packageTaskConsumers.get(task) || [],
    }).then((renderPackage) => {
      task.sfCancelPackage = null;
      if (admission.signal.aborted) renderPackage?.release('source-package-cancelled');
      admission.assertActive();
      // This outer cache is keyed by source URL while the loader evicts by content hash, and a
      // key only refreshes when the same URL is requested again — so a fulfilled task kept every
      // released/evicted package generation pinned by its assembled record for the rest of the
      // session (the D24 heap slope: each sector-exit cache sweep orphaned one). Drop the task
      // the moment the package stops being mountable; the next request re-admits through the
      // loader, which reacquires a still-cached entry or decodes a fresh generation. The exact-
      // task guard keeps a stale listener from erasing a newer re-admission task.
      subscribeExactPackageTaskToStaleness(renderPackage, runtime, cacheKey, task);
      // Owner departed mid-load (the tail's inactive-owner settle): a null is classified by
      // the caller's isResidencyOwnerActive predicate — it must not stamp a load failure.
      if (!renderPackage) return null;
      return assembleRenderPackageRecord(renderPackage, url, assetId, { flightStaticV3: flightStatic });
    })
      .catch((error) => {
        if (!runtime.retiring && !admission.signal.aborted && runtime.assets.get(cacheKey) === task) {
          runtime.failures.set(cacheKey, error);
          if (!optional) warnOnce(cacheKey, `[assetLoader] production render package failed for ${url}`, error);
        }
        return null;
      });
  });
  if (!task) return null;
  if (task !== previous) {
    task.sfPackageHash = hash;
    task.sfPackageRuntime = expectedRuntime;
    task.sfFlightStatic = flightStatic;
  }

  if (runtime.pendingAssetTasks && runtime.pendingAssetTasks.has(task)) {
    let consumers = packageTaskConsumers.get(task);
    if (!consumers) {
      consumers = [];
      packageTaskConsumers.set(task, consumers);
      const settled = () => { task.sfCancelPackage = null; packageTaskConsumers.delete(task); };
      task.then(settled, settled);
    }
    consumers.push(packageConsumer);
  }

  // A settled source-task hit bypasses the package loader's commit-time consumer claim.
  // Protect a live boundary's async handoff before a sibling warm hit can soft-evict it.
  // The canonical request ends with this call; speculative owners never gain a hard pin.
  const cachedRecord = task.sfSettledRecord;
  const cachedPackage = cachedRecord && cachedRecord.renderPackage;
  const scopedLive = options.residencyOwner && options.renderer
    && !WARM_PURPOSE_RESIDENCY_ROLE.test(packageConsumer.residencyRole)
    && !/^(runtime-cache|decode-cache|render-package-cache)$/i.test(packageConsumer.residencyRole);
  const handoffResidency = scopedLive && cachedPackage && !cachedPackage.evicted && !cachedPackage.released
    && !runtime.retiring && authoredConsumerIsActive(options) ? getAssetResidency(options.renderer) : null;
  const handoff = handoffResidency && !handoffResidency.isOwnerReleased(options.residencyOwner)
    ? handoffResidency.beginRequest(cachedRecord.residency.key, options.residencyOwner, {
      role: packageConsumer.residencyOwnerRole || packageConsumer.residencyRole,
      sectorId: options.sectorId || null,
    }) : null;
  let claimed = false;
  let delivered = false;
  try {
    const record = await waitForAuthoredConsumer(task, options).catch((error) => {
      if (task.sfCancelPackage && !authoredConsumerIsActive(options)
          && !packageTaskConsumers.get(task)?.some(consumer => consumer.isResidencyOwnerActive())) {
        if (runtime.assets.get(cacheKey) === task) runtime.assets.delete(cacheKey);
        task.sfCancelPackage(error);
      }
      if (!optional && !runtime.retiring && !task.sfSuperseded && authoredConsumerIsActive(options)) {
        warnOnce(cacheKey, `[assetLoader] production render package admission ended for ${url}`, error);
      }
      return null;
    });
    if (!record || runtime.retiring || task.sfSuperseded) return null;
    const stalePackage = record.renderPackage
      && (record.renderPackage.evicted === true || record.renderPackage.released === true);
    if (stalePackage) {
      // Only this exact source task may be retired; a later generation owns its own request.
      // Cache validity belongs to the package, not the observer's lifetime. A departed
      // observer still retires an unmountable record, but must not start or join its retry.
      if (runtime.assets.get(cacheKey) === task) runtime.assets.delete(cacheKey);
    }
    if (!authoredConsumerIsActive(options)) return null;
    if (handoffResidency && handoffResidency.isOwnerReleased(options.residencyOwner)) return null;
    if (handoff && !handoff.shouldDecode()) return null;
    if (stalePackage) {
      if (handoff) handoff.cancel('stale-cache-hit');
      return loadAuthoredRenderPackagePilot(runtime, pilot, url, options, priority);
    }
    if (handoff && record.renderPackage !== cachedPackage) return null;
    const owner = packageConsumer.residencyOwner;
    if (owner) {
      const retainOptions = {
        role: packageConsumer.residencyOwnerRole || packageConsumer.residencyRole,
        sectorId: options.sectorId,
        ...(packageConsumer.residencySoftLease ? { softLease: true, decodeWarm: true } : {}),
      };
      // The package carries its own residency registry; the renderer lane posts through the one
      // authored retain call. Headless runtime fixtures (no renderer) keep the package's guarded
      // facade, which is the same registry call with its released/evicted check.
      claimed = options.renderer
        ? retainAuthoredAsset(options.renderer, record.residency.key, owner, retainOptions)
        : record.renderPackage.retain(owner, retainOptions);
      // Same decode-cache lease the GLB lane takes above: a boundary-scoped serve used
      // to leave a strictly package-cache-only residue — first casualty of the idle sweep and
      // of byte pressure — and the staleness hook then dropped the deduped task, so every
      // same-kind repeat ship paid a whole re-decode. The served lease keeps the blueprint
      // mountable for the next boundary while staying soft (byte-budgeted) itself.
      // Warm-purpose package loads already carry their decodeWarm flag on the package cache
      // lease (the decoded package itself), so a second decode-cache lease only turns the
      // released warm package into an unexplained mixed-soft residue instead of a cache-only one.
      const decodeResidency = getAssetResidency(options.renderer);
      const warmRole = WARM_PURPOSE_RESIDENCY_ROLE.test(String(options.residencyRole || ''));
      if (decodeResidency && options.residencyOwner && !warmRole
          && record.residency && record.residency.key) {
        retainAuthoredAsset(options.renderer, record.residency.key, runtime.decodeCacheOwner, {
          role: ASSET_RETAIN_ROLE.DECODE_CACHE,
          sectorId: options.sectorId,
          decodeWarm: false,
          decodeServed: true,
        });
      }
    }
    if (handoff) {
      if (runtime.retiring || !authoredConsumerIsActive(options) || cachedPackage.evicted || cachedPackage.released
          || !handoff.shouldDecode() || !handoff.commit()) return null;
      if (runtime.retiring || !authoredConsumerIsActive(options) || cachedPackage.evicted || cachedPackage.released) return null;
    }
    delivered = true;
    return record;
  } finally {
    if (handoff) {
      handoff.cancel('cache-consumer-handoff-ended');
      // Roll back only a claim this call added, never another request's prior boundary retain
      // or a replacement generation created after this package was evicted.
      if (claimed && !delivered && !cachedPackage.evicted) {
        handoffResidency.release(cachedRecord.residency.key, options.residencyOwner, 'cache-consumer-cancelled');
      }
    }
  }
}

// A fresh parser owns each package and its verified resource bindings. The
// renderer runtime owns one decoder set until its last pending decode leaves.
async function attachRuntimeDecoders(gltf, renderer, decoders, disposableDecoders) {
  let registerEmbedded = null;
  if (typeof gltf.setKTX2Loader === 'function') {
    try {
      // Shared across runtimes (main + preview). Runtime retirement only releases a ref —
      // it must not dispose() the underlying KTX2Loader while another runtime still holds it.
      const ktx2 = await sharedKtx2LoaderOwner.acquire(renderer);
      try {
        gltf.setKTX2Loader(ktx2);
        disposableDecoders.push({
          dispose() { sharedKtx2LoaderOwner.release(ktx2); },
        });
        decoders.ktx2 = true;
      } catch (attachError) {
        sharedKtx2LoaderOwner.release(ktx2);
        throw attachError;
      }
    } catch (error) {
      warnOnce('ktx2-loader', '[assetLoader] KTX2/BasisU decoder unavailable; release-compressed textures will fail', error);
    }
    // Embedded KTX2 images go straight to the transcoder instead of three's Blob -> object URL -> fetch
    // round trip (src/render/embeddedKtx2Textures.js). GLTFLoader keys plugins by extension name, so this
    // replaces the built-in KHR_texture_basisu handler; images referenced by URI keep the stock path.
    if (decoders.ktx2 === true && typeof gltf.register === 'function') {
      try {
        const { registerEmbeddedKtx2Textures } = await import('./embeddedKtx2Textures.js');
        gltf.register(registerEmbeddedKtx2Textures);
        registerEmbedded = registerEmbeddedKtx2Textures;
      } catch (error) {
        warnOnce('embedded-ktx2', '[assetLoader] embedded KTX2 fast path unavailable; using the stock GLTF texture path', error);
      }
    }
  }

  if (typeof gltf.setDRACOLoader === 'function') {
    try {
      const { DRACOLoader } = await import('three/addons/loaders/DRACOLoader.js');
      const draco = new DRACOLoader();
      draco.setDecoderPath(authoredRequestUrl(ASSET_RUNTIME_DECODER_CONTRACT.dracoDecoderPath));
      gltf.setDRACOLoader(draco);
      disposableDecoders.push(draco);
      decoders.draco = true;
    } catch (error) {
      warnOnce('draco-loader', '[assetLoader] DRACO decoder unavailable; Draco-compressed meshes will fail', error);
    }
  }

  if (typeof gltf.setMeshoptDecoder === 'function') {
    try {
      const { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js');
      startMeshoptWorkerPool(MeshoptDecoder);
      gltf.setMeshoptDecoder(MeshoptDecoder);
      decoders.meshopt = !!MeshoptDecoder;
    } catch (error) {
      warnOnce('meshopt-loader', '[assetLoader] Meshopt decoder unavailable; meshopt-compressed meshes will fail', error);
    }
  }

  // No late module import, capability query, worker pool or lease per GLB.
  const { ktx2Loader, dracoLoader, meshoptDecoder } = gltf;
  return function bindPackageDecoders(loader) {
    if (ktx2Loader) loader.setKTX2Loader(ktx2Loader);
    if (registerEmbedded) loader.register(registerEmbedded);
    if (dracoLoader) loader.setDRACOLoader(dracoLoader);
    if (meshoptDecoder && loader.meshoptDecoder !== meshoptDecoder) loader.setMeshoptDecoder(meshoptDecoder);
  };
}

function compileBlueprint(url, gltf, expectedSlot, residencyRegistration = null) {
  const scene = gltf && gltf.scene;
  if (!scene || !scene.isObject3D) throw new AssetContractError(url, ['GLB has no default scene']);

  const errors = [];
  const warnings = [];
  const metadata = readAssetMetadata(gltf, scene, expectedSlot);
  validateAssetMetadata(metadata, expectedSlot, errors);

  if (gltf.animations && gltf.animations.length) {
    errors.push('baked animation clips are forbidden; expose named HOOK_* nodes and let game state drive motion');
  }

  validateRootTransform(scene, errors);
  scene.updateMatrixWorld(true);
  _inverseRoot.copy(scene.matrixWorld).invert();
  const primitives = [];
  const markers = [];
  scene.traverse((node) => {
    if (node === scene) return;
    const lodRangeIssue = authoredLodMaxMetadataIssue(node.userData);
    if (lodRangeIssue) errors.push(`${label(node)} ${lodRangeIssue}`);
    const tags = collectTags(node, scene, metadata.slot, metadata.legacyPart === true);
    if (tags.tint && !ASSET_AUTHORING_CONTRACT.tintRoles.includes(String(tags.tint).toLowerCase())) {
      errors.push(`${label(node)} declares unknown tint role "${tags.tint}"`);
    }
    if (tags.damageRole && !['navLight', 'sensor', 'armor', 'secondary'].includes(tags.damageRole)) {
      errors.push(`${label(node)} declares unknown damage role "${tags.damageRole}"`);
    }
    if (tags.socketForward && (!Array.isArray(tags.socketForward) || tags.socketForward.length !== 3 ||
      !tags.socketForward.every(Number.isFinite) || Math.hypot(...tags.socketForward) < 1e-6)) {
      errors.push(`${label(node)} socket forward must be a finite non-zero [x,y,z] vector`);
    }
    const normalizedName = String(node.name || '').toUpperCase().replace(/[\s-]+/g, '_');
    if (normalizedName.startsWith('HOOK_') && !tags.drive && !tags.damageRole && metadata.legacyPart !== true) {
      errors.push(`${label(node)} uses an unknown HOOK_* name`);
    }

    _relative.multiplyMatrices(_inverseRoot, node.matrixWorld);
    validateNodeTransform(node, _relative, errors);
    if (node.isLight || node.isCamera) {
      errors.push(`${label(node)} embeds a ${node.isLight ? 'light' : 'camera'}; parts may contain only geometry and contract nodes`);
      return;
    }
    if (node.isLine || node.isPoints) {
      errors.push(`${label(node)} is a ${node.isLine ? 'line' : 'points'} primitive; ship parts must use triangle meshes`);
      return;
    }
    const nonRenderHelper = normalizedName === 'COLLISION_HULL'
      || node.userData?.nonRender === true
      || node.userData?.spaceface?.nonRender === true;
    if (node.isMesh && nonRenderHelper) {
      node.visible = false;
      return;
    }
    if (node.isMesh) {
      if (tags.socket || tags.mount) {
        errors.push(`${label(node)} uses ${tags.socket ? 'SOCKET_*' : 'MOUNT_*'} on renderable geometry; author an empty transform marker instead`);
      }
      if (node.isSkinnedMesh) errors.push(`${label(node)} is skinned; modular ship parts must be rigid`);
      if (node.isInstancedMesh) errors.push(`${label(node)} is pre-instanced; GLTFKit owns runtime instance pools`);
      if (node.morphTargetInfluences && node.morphTargetInfluences.length) errors.push(`${label(node)} uses morph targets; bind game-state hooks instead`);
      if (Array.isArray(node.material)) errors.push(`${label(node)} uses a material array; split it into one primitive per material for deterministic instancing`);
      if (!node.geometry || !node.material || Array.isArray(node.material)) return;

      const canopy = !rockTriplanarFamilyForAsset(metadata.assetId)
        && (tags.canopy || isCanopy(node, metadata.slot, metadata.assetId));
      const material = canopy ? makeCanopyMaterial(node.material) : node.material;
      if (canopy) node.material = material;
      validatePrimitive(node, material, canopy, gltf, metadata, errors, warnings);
      node.geometry = prepareHullLayoutGeometry(node.geometry, _relative, metadata.assetId || fileStem(url));
      const primitiveTags = buildPrimitiveTags(tags, metadata, canopy);
      node.userData = {
        ...(node.userData || {}),
        spacefacePartUrl: url,
        spacefaceTags: primitiveTags,
      };
      primitives.push(Object.freeze({
        key: `${url}#${node.uuid}`,
        name: node.name || `Primitive_${primitives.length}`,
        geometry: node.geometry,
        material,
        matrix: _relative.clone(),
        tags: primitiveTags,
      }));
    } else if (isContractMarker(node, tags)) {
      const markerTags = Object.freeze({
        ...cleanRuntimeTags(tags),
        lod: tags.lod || (metadata.legacyPart === true ? 'lod0' : undefined),
      });
      node.userData = {
        ...(node.userData || {}),
        spacefacePartUrl: url,
        spacefaceTags: markerTags,
      };
      markers.push(Object.freeze({
        name: node.name || `Marker_${markers.length}`,
        matrix: _relative.clone(),
        tags: markerTags,
        userData: Object.freeze({ ...node.userData }),
      }));
    }
  });

  if (!primitives.length) errors.push('part contains no mesh primitives');

  validateHookSurface(expectedSlot || metadata.slot, primitives, markers, errors, { legacyPart: metadata.legacyPart === true });
  if (isWholeShipUrl(url)) validateWholeShipBody(url, primitives, errors);

  _bounds.setFromObject(scene);
  _bounds.getSize(_boundsSize);
  _bounds.getCenter(_boundsCenter);
  if (![..._boundsSize.toArray(), ..._boundsCenter.toArray()].every(Number.isFinite) || _boundsSize.lengthSq() <= 0) {
    errors.push('part bounds are empty or non-finite');
  }

  const maxAxis = Math.max(_boundsSize.x, _boundsSize.y, _boundsSize.z, 1e-6);
  if (_boundsCenter.length() > maxAxis * 0.75) {
    warnings.push('pivot is far outside the visible bounds; mount placement may be surprising');
  }

  if (errors.length) throw new AssetContractError(url, errors, warnings);

  // Blender-authored semantic names are the stable material API. Apply the shared response policy
  // once to cached blueprint materials while preserving all authored maps, UV transforms, and tints.
  const materialProfile = configureAuthoredMaterialProfiles(scene, {
    assetId: metadata.assetId || fileStem(url),
    bounds: { center: _boundsCenter.toArray(), size: _boundsSize.toArray() },
    slot: expectedSlot || metadata.slot || null,
  });
  // Development source assets and legacy packages compile this cached blueprint
  // instead of binding a runtime table. Keep their base-Wasp trim response identical.
  if (metadata.assetId === 'SF_WASP_PRODUCTION_V1') {
    for (const primitive of primitives) calibrateWaspTrimEmission(primitive.material, metadata.assetId);
  }
  installAuthoredPackedOrmOnPrimitives(primitives);
  enforceCanonicalMaterialContract(scene);
  canonicalizeObjectSurfaceProgramKeys(scene);

  const ktx2Textures = new Set();
  for (const primitive of primitives) {
    for (const texture of materialTextures(primitive.material)) {
      if (isKtx2Texture(texture, gltf, metadata)) ktx2Textures.add(texture.uuid);
    }
  }

  const residencyState = {
    key: residencyRegistration && residencyRegistration.cacheKey || `${url}::${expectedSlot || '*'}`,
    generation: null,
    state: 'resident',
  };
  const blueprint = Object.freeze({
    url,
    assetId: metadata.assetId || fileStem(url),
    slot: expectedSlot || metadata.slot || null,
    metadata: Object.freeze({ ...metadata }),
    primitives: Object.freeze(primitives),
    markers: Object.freeze(markers),
    bounds: Object.freeze({
      min: Object.freeze(sceneBoundsArray(_bounds.min)),
      max: Object.freeze(sceneBoundsArray(_bounds.max)),
      size: Object.freeze(sceneBoundsArray(_boundsSize)),
      center: Object.freeze(sceneBoundsArray(_boundsCenter)),
    }),
    report: Object.freeze({
      warnings: Object.freeze(warnings),
      textureFailures: gltfTextureFailures(gltf),
      primitiveCount: primitives.length,
      markerCount: markers.length,
      ktx2TextureCount: ktx2Textures.size,
      materialProfile: Object.freeze({
        materials: materialProfile.materials,
        roles: Object.freeze({ ...materialProfile.roles }),
      }),
    }),
    residency: residencyState,
  });
  const resources = blueprintGpuResources(blueprint);
  // F4: mark authored textures for post-residency CPU-payload detach. Source GLBs carry no
  // content-hash URL, so the manifest keys on the source bytes' sha256 (recorded on the decode
  // by loadGltfDocument); rehydrate re-decodes byte-identical donors through it.
  const sourceDetachRef = gltf && gltf[SOURCE_DETACH_REF];
  let sourceManifest = null;
  if (sourceDetachRef && sourceDetachRef.contentHash && typeof sourceDetachRef.redecode === 'function') {
    sourceManifest = createSourceDetachManifest(url, collectAuthoredDetachTextures(scene), {
      contentHash: sourceDetachRef.contentHash,
      sourceBytesSha256: sourceDetachRef.contentHash,
      assetId: blueprint.assetId,
      redecode: sourceDetachRef.redecode,
      collectResources: (decoded) => collectAuthoredDetachTextures(
        decoded && decoded.scene ? decoded.scene : decoded),
      // N3: the whole subtree may already be an authoredReadableFallbackLayer-stamped stand-in
      // (it never seals) — detach eagerly at mark when it is.
      detachOnMark: scene.userData && scene.userData.authoredReadableFallbackLayer === true,
    });
  }
  if (residencyRegistration && residencyRegistration.residency) {
    const handle = residencyRegistration.residency.registerAsset(residencyState.key, resources, {
      metadata: { url, slot: expectedSlot || metadata.slot || null },
      onEvict(handle, reason) {
        residencyState.state = 'evicted';
        residencyState.reason = reason;
        if (sourceManifest) dropPackageDetachManifest(sourceManifest.contentHash);
        if (typeof residencyRegistration.onEvict === 'function') residencyRegistration.onEvict(handle, reason);
      },
    });
    residencyState.generation = handle.generation;
  }
  return blueprint;
}

/**
 * Serializable runtime table for one authored scene — the render-package v2 payload.
 *
 * WHY THIS EXISTS
 * ---------------
 * `compileBlueprint` fuses two jobs: it *validates* an authored GLB against the asset contract, and
 * it *derives* the runtime semantics (per-node tags, contract markers, canopy classification,
 * root-relative transforms, scene bounds). Validation belongs offline — it is a build-time question
 * about authored source. Derivation is what the shipping loader was still paying for on every
 * package load, and residency's `onEvict` path means an evict-then-reload runs it mid-flight.
 *
 * This function performs the derivation half alone and returns plain JSON. The offline compiler
 * calls it once and writes the result into `render-package.json`; the shipping loader then binds it
 * with `bindAuthoredRuntimeTable` and derives nothing.
 *
 * ORDERING CONTRACT — the whole design rests on this
 * --------------------------------------------------
 * Every entry is addressed by `planIndex`, the node's position in the loader's flat instance plan.
 * `Object3D.traverse()` visits `this` and then each child's subtree in order; the plan's `visit()`
 * pushes the node and then recurses over `children` in order. They are the same depth-first
 * pre-order, so a counter incremented once per visited node IS the plan index — no lookup table and
 * no name matching. Each entry also carries its `name`, which the binder asserts against the plan.
 * That is a checksum, not discovery: it converts a silent mis-binding into a loud failure.
 *
 * Derivation reads only node names, `userData`, the parent chain, slot, and material *names*. It
 * touches no geometry buffers and no textures, which is what lets the offline compiler run this
 * exact code against a graph reconstructed from the GLB's JSON chunk without decoding or
 * transcoding anything.
 */
export const AUTHORED_RUNTIME_TABLE_SCHEMA = 'spaceface.renderPackageRuntime.v1';

/**
 * Released assets that deliberately have no render package, each with the reason it cannot have one.
 *
 * This list is the difference between "excluded" and "forgotten". Coverage is derived from the
 * release manifest, so anything released is packaged; an entry here is an explicit, reviewable
 * exception rather than an asset that silently slipped back onto the source route.
 */
const SOURCE_ROUTE_ALLOWLIST = new Map([
  ['assets/ships/release/parts/fins/fin_crystalline.glb',
    'two nodes share the name fin_crystalline_Material_Accent_Merged; semantic locators resolve by '
    + 'name, so the asset must be re-authored before it can be packaged'],
]);

/**
 * Fail closed: a released part with no package must not quietly fall back to compiling its blueprint
 * from source at load. That fallback is what let package coverage rot unnoticed — the game looked
 * fine while paying full derivation cost on every load.
 *
 * The source route stays reachable for development (set `globalThis.__SF_DEV_SOURCE_ASSETS__`), and
 * for assets outside `release/parts/`, which are tooling and reference files rather than runtime
 * content.
 */
function assertSourceRouteAdmitted(url) {
  const path = String(url || '').split('?')[0].replace(/\\/g, '/');
  if (!path.includes('assets/ships/release/parts/')) return;
  if (globalThis.__SF_DEV_SOURCE_ASSETS__ === true) return;
  const rel = path.replace(/^.*?(assets\/ships\/release\/parts\/)/, '$1');
  if (SOURCE_ROUTE_ALLOWLIST.has(rel)) return;
  throw new AssetContractError(url, [
    'released part has no render package, and the source route is development-only. '
    + 'Run: node scripts/generate-render-package-pilots.mjs && node scripts/build-render-package-pilots.mjs',
  ]);
}

/**
 * Build a runtime blueprint by binding a package's precompiled runtime table to a decoded scene.
 *
 * This is the shipping counterpart to `deriveAuthoredRuntimeTable`. It performs no traversal, no
 * name matching, no transform recomputation and no bounds computation — every entry is an array
 * subscript into the flat instance plan. The declared `name` is asserted against the plan so a stale
 * table fails loudly at load instead of binding the wrong node and shipping a wrong-looking model.
 *
 * Material *construction* remains: canopies become MeshPhysicalMaterial and authored material roles
 * are applied. Both are declared by the table rather than derived from names, but they still allocate.
 * That is deliberate — baking them into the GLB would rewrite every package and every content hash.
 */
export function bindAuthoredRuntimeTable(url, gltf, expectedSlot, table, plan) {
  const scene = gltf && gltf.scene;
  if (!scene || !scene.isObject3D) throw new AssetContractError(url, ['GLB has no default scene']);
  const nodes = plan.entries;
  if (!Array.isArray(nodes)) throw new AssetContractError(url, ['instance plan exposed no entries']);

  const metadata = readAssetMetadata(gltf, scene, expectedSlot);
  const assetId = metadata.assetId || fileStem(url);
  const nodeAt = (entry, kind) => {
    const planEntry = nodes[entry.planIndex];
    if (!planEntry) {
      throw new AssetContractError(url, [`runtime table ${kind} references plan index ${entry.planIndex}, which the decoded scene does not have`]);
    }
    const object = planEntry.source;
    if ((object.name || '') !== entry.name) {
      throw new AssetContractError(url, [`runtime table ${kind} at plan index ${entry.planIndex} expected node "${entry.name}" but the decoded scene has "${object.name || ''}"`]);
    }
    return object;
  };

  for (const index of table.hidden || []) {
    const planEntry = nodes[index];
    if (planEntry) planEntry.source.visible = false;
  }

  // A rock asset's CANOPY-named facet is stone (see isCanopy): a package compiled before that
  // exclusion still declares canopy:true for it, so the declared flag loses to the asset here.
  const rockAsset = !!rockTriplanarFamilyForAsset(assetId);
  const primitives = (table.primitives || []).map((entry) => {
    const node = nodeAt(entry, 'primitive');
    const matrix = new THREE.Matrix4().fromArray(entry.matrix);
    node.geometry = prepareHullLayoutGeometry(node.geometry, matrix, assetId);
    const canopy = entry.canopy && !rockAsset;
    const material = canopy ? makeCanopyMaterial(node.material) : node.material;
    if (canopy) node.material = material;
    const revivedTags = reviveRuntimeTags(entry.tags);
    if (rockAsset) delete revivedTags.canopy;
    const tags = Object.freeze(revivedTags);
    node.userData = { ...(node.userData || {}), spacefacePartUrl: url, spacefaceTags: tags };
    return Object.freeze({
      key: `${url}#${node.uuid}`,
      name: entry.name,
      planIndex: entry.planIndex,
      geometry: node.geometry,
      material,
      matrix,
      tags,
    });
  });

  const markers = (table.markers || []).map((entry) => {
    const node = nodeAt(entry, 'marker');
    const tags = Object.freeze(reviveRuntimeTags(entry.tags));
    node.userData = { ...(node.userData || {}), ...entry.userData, spacefacePartUrl: url, spacefaceTags: tags };
    return Object.freeze({
      name: entry.name,
      planIndex: entry.planIndex,
      matrix: new THREE.Matrix4().fromArray(entry.matrix),
      tags,
      userData: Object.freeze({ ...node.userData }),
    });
  });

  // Declared, not derived: the package already resolved which material carries which authored role,
  // so apply them by plan index. This is what keeps the two `root.traverse()` calls and the
  // name-based role inference inside configureAuthoredMaterialProfiles off the shipping load path.
  const profiledRoles = {};
  const profiled = new Set();
  for (const entry of table.materialProfiles || []) {
    const planEntry = nodes[entry.planIndex];
    if (!planEntry) continue;
    const object = planEntry.source;
    const materials = Array.isArray(object.material) ? object.material : (object.material ? [object.material] : []);
    for (const material of materials) {
      if (!material || profiled.has(material)) continue;
      if (!applyAuthoredMaterialProfile(material, entry.role, {
        assetId, bounds: table.bounds, slot: expectedSlot || metadata.slot || null, allowTextures: entry.allowTextures,
      })) continue;
      calibrateWaspTrimEmission(material, assetId);
      if (entry.role === 'drive') bindDriveIris(material);
      profiled.add(material);
      const effectiveRole = material.userData.spacefaceMaterialRole || entry.role;
      profiledRoles[effectiveRole] = (profiledRoles[effectiveRole] || 0) + 1;
    }
  }
  installAuthoredPackedOrmOnPrimitives(primitives);
  enforceCanonicalMaterialContract(scene);
  canonicalizeObjectSurfaceProgramKeys(scene);
  const materialProfile = { materials: profiled.size, roles: profiledRoles };

  return Object.freeze({
    url,
    assetId,
    slot: expectedSlot || metadata.slot || null,
    metadata: Object.freeze({ ...metadata }),
    primitives: Object.freeze(primitives),
    markers: Object.freeze(markers),
    // The package's runtime table may attest a rigid-motion bank sidecar
    // (runtime.motionBank = {uri, sha256, bytes, rigId}); when present the prepare step fetches
    // and verifies it, then per-instance binding rides these MOTION_* nodes.
    motionBank: table.motionBank ? Object.freeze({ ...table.motionBank }) : null,
    bounds: Object.freeze({
      min: Object.freeze([...table.bounds.min]),
      max: Object.freeze([...table.bounds.max]),
      size: Object.freeze([...table.bounds.size]),
      center: Object.freeze([...table.bounds.center]),
    }),
    report: Object.freeze({
      warnings: Object.freeze([]),
      textureFailures: gltfTextureFailures(gltf),
      primitiveCount: primitives.length,
      markerCount: markers.length,
      ktx2TextureCount: 0,
      materialProfile: Object.freeze({
        materials: materialProfile.materials,
        roles: Object.freeze({ ...materialProfile.roles }),
      }),
    }),
    residency: { key: `${url}::${expectedSlot || '*'}`, generation: null, state: 'resident' },
  });
}

function gltfTextureFailures(gltf) {
  const failures = gltf?.parser?.plugins?.KHR_texture_basisu?.textureFailures;
  return Object.freeze(Array.isArray(failures) ? failures.map((row) => Object.freeze({ ...row })) : []);
}

/** `driveAnchorMatrix` is serialized as a 16-number array; everything else round-trips as-is. */
function reviveRuntimeTags(tags) {
  const out = { ...(tags || {}) };
  if (Array.isArray(out.driveAnchorMatrix) && out.driveAnchorMatrix.length === 16) {
    out.driveAnchorMatrix = new THREE.Matrix4().fromArray(out.driveAnchorMatrix);
  }
  return out;
}

export function deriveAuthoredRuntimeTable(scene, options = {}) {
  if (!scene || !scene.isObject3D) throw new Error('deriveAuthoredRuntimeTable requires a scene root');
  const url = options.url || '';
  const slot = options.slot || null;
  const legacyPart = options.legacyPart === true;

  scene.updateMatrixWorld(true);
  _inverseRoot.copy(scene.matrixWorld).invert();

  const primitives = [];
  const markers = [];
  const hidden = [];
  let planIndex = -1;

  scene.traverse((node) => {
    planIndex++;
    if (node === scene) return;
    const tags = collectTags(node, scene, slot, legacyPart);
    _relative.multiplyMatrices(_inverseRoot, node.matrixWorld);

    // Contract violations are the offline validator's business. Derivation only has to agree with
    // compileBlueprint about which nodes contribute runtime entries, so mirror its skips exactly.
    if (node.isLight || node.isCamera || node.isLine || node.isPoints) return;

    const normalizedName = String(node.name || '').toUpperCase().replace(/[\s-]+/g, '_');
    const nonRenderHelper = normalizedName === 'COLLISION_HULL'
      || node.userData?.nonRender === true
      || node.userData?.spaceface?.nonRender === true;
    if (node.isMesh && nonRenderHelper) {
      hidden.push(planIndex);
      return;
    }

    if (node.isMesh) {
      if (!node.geometry || !node.material || Array.isArray(node.material)) return;
      const canopy = !rockTriplanarFamilyForAsset(options.assetId)
        && !!(tags.canopy || isCanopy(node, slot, options.assetId));
      primitives.push({
        planIndex,
        name: node.name || `Primitive_${primitives.length}`,
        canopy,
        matrix: _relative.toArray(),
        tags: serializeRuntimeTags(buildPrimitiveTags(tags, { legacyPart }, canopy)),
      });
    } else if (isContractMarker(node, tags)) {
      const markerTags = {
        ...cleanRuntimeTags(tags),
        lod: tags.lod || (legacyPart ? 'lod0' : undefined),
      };
      markers.push({
        planIndex,
        name: node.name || `Marker_${markers.length}`,
        matrix: _relative.toArray(),
        tags: serializeRuntimeTags(markerTags),
        userData: serializeRuntimeUserData(node.userData),
      });
    }
  });

  _bounds.setFromObject(scene);
  _bounds.getSize(_boundsSize);
  _bounds.getCenter(_boundsCenter);

  // Resolve authored material roles here so the loader can apply them by declaration. The role
  // itself is inferred from material names, userData and assetId — name-based discovery that has no
  // business running on a shipping load path. Recording it against a plan index turns it into data.
  const roleByMaterial = new Map();
  const materialProfile = configureAuthoredMaterialProfiles(scene, {
    assetId: options.assetId || null,
    record(material, role, allowTextures) { roleByMaterial.set(material, { role, allowTextures }); },
  });
  const materialProfiles = [];
  let profileIndex = -1;
  scene.traverse((node) => {
    profileIndex++;
    const materials = Array.isArray(node.material) ? node.material : (node.material ? [node.material] : []);
    for (const material of materials) {
      const resolved = roleByMaterial.get(material);
      if (!resolved) continue;
      roleByMaterial.delete(material);
      materialProfiles.push({ planIndex: profileIndex, role: resolved.role, allowTextures: resolved.allowTextures });
    }
  });

  return {
    schema: AUTHORED_RUNTIME_TABLE_SCHEMA,
    url,
    slot,
    legacyPart,
    nodeCount: planIndex + 1,
    materialProfiles,
    materialProfileRoles: { ...materialProfile.roles },
    bounds: {
      min: sceneBoundsArray(_bounds.min),
      max: sceneBoundsArray(_bounds.max),
      size: sceneBoundsArray(_boundsSize),
      center: sceneBoundsArray(_boundsCenter),
    },
    primitives,
    markers,
    hidden,
  };
}

/**
 * `driveAnchorMatrix` is the only Matrix4 that survives into runtime tags; everything else is a
 * string, boolean, number or number array. `undefined` values are dropped so the serialized table
 * round-trips through JSON without inventing explicit nulls that would not compare equal.
 */
function serializeRuntimeTags(tags) {
  const out = {};
  for (const [key, value] of Object.entries(tags || {})) {
    if (value === undefined) continue;
    if (key === 'driveAnchorObject') continue;
    out[key] = value && value.isMatrix4 ? value.toArray() : value;
  }
  return out;
}

function serializeRuntimeUserData(userData) {
  const out = {};
  for (const [key, value] of Object.entries(userData || {})) {
    if (key === 'spacefaceTags' || key === 'spacefacePartUrl') continue;
    const copy = cloneRuntimePlainData(value);
    if (copy !== undefined) out[key] = copy;
  }
  return out;
}

function cloneRuntimePlainData(value, ancestors = new Set()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (!value || typeof value !== 'object') return undefined;

  const isArray = Array.isArray(value);
  if (!isArray) {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return undefined;
  }
  if (ancestors.has(value)) return undefined;

  ancestors.add(value);
  const copy = isArray ? [] : {};
  for (const [key, entry] of Object.entries(value)) {
    const cloned = cloneRuntimePlainData(entry, ancestors);
    if (cloned !== undefined) copy[key] = cloned;
  }
  ancestors.delete(value);
  return copy;
}

function validateRootTransform(scene, errors) {
  const eps = 1e-6;
  const identityRotation = Math.abs(scene.quaternion.x) < eps && Math.abs(scene.quaternion.y) < eps &&
    Math.abs(scene.quaternion.z) < eps && Math.abs(scene.quaternion.w - 1) < eps;
  const identityScale = Math.abs(scene.scale.x - 1) < eps && Math.abs(scene.scale.y - 1) < eps &&
    Math.abs(scene.scale.z - 1) < eps;
  if (scene.position.lengthSq() > eps * eps || !identityRotation || !identityScale) {
    errors.push('default scene root transform must be identity; author orientation/scale into child nodes in metres');
  }
}

function readAssetMetadata(gltf, scene, expectedSlot) {
  const sources = [
    scene.userData && scene.userData.spacefaceAsset,
    scene.userData && scene.userData.spaceface,
    gltf.userData && gltf.userData.spacefaceAsset,
    gltf.asset && gltf.asset.extras && (gltf.asset.extras.spacefaceAsset || gltf.asset.extras.spaceface),
    gltf.asset && gltf.asset.extras,
    gltf.parser && gltf.parser.json && gltf.parser.json.asset && gltf.parser.json.asset.extras
      && (gltf.parser.json.asset.extras.spacefaceAsset || gltf.parser.json.asset.extras.spaceface),
    gltf.parser && gltf.parser.json && gltf.parser.json.asset && gltf.parser.json.asset.extras,
  ];
  const raw = { ...(sources.find((v) => v && typeof v === 'object') || {}) };
  return normalizeAssetMetadata(raw, gltf, expectedSlot);
}

function normalizeAssetMetadata(raw, gltf, expectedSlot) {
  const meta = { ...(raw || {}) };
  if (ASSET_AUTHORING_CONTRACT.supportedVersions.includes(meta.contractVersion) && meta.slot) return meta;

  const slot = expectedSlot || meta.slot || slotFromCategory(meta.category);
  if (!slot || !meta.assetId) return meta;
  const forward = meta.forward || meta.forwardAxis;
  const up = meta.up || meta.upAxis;
  const starboard = meta.starboard || meta.starboardAxis;
  const unit = meta.unit || (meta.metresPerUnit === 1 || meta.metersPerUnit === 1 ? 'metre' : null);
  if (forward !== '+X' || up !== '+Y' || starboard !== '+Z' || !(unit === 'metre' || unit === 'meter')) return meta;

  return {
    ...meta,
    contractVersion: ASSET_AUTHORING_CONTRACT.version,
    slot,
    forward,
    up,
    starboard,
    unit,
    normalConvention: meta.normalConvention || 'OpenGL',
    ormChannels: meta.ormChannels || 'R=AO,G=Roughness,B=Metallic',
    textureCompression: meta.textureCompression || inferTextureCompression(gltf),
    legacyPart: true,
  };
}

function slotFromCategory(category) {
  const value = String(category || '').toLowerCase();
  if (value === 'hulls') return 'hull';
  if (value === 'cockpits') return 'cockpit';
  if (value === 'engines') return 'engine';
  if (value === 'fins') return 'fin';
  if (value === 'weapons') return 'weapon';
  if (value === 'greebles') return 'greeble';
  if (value === 'gear') return 'gear';
  if (value === 'pods') return 'pod';
  if (value === 'places') return 'place';
  return null;
}

function inferTextureCompression(gltf) {
  const images = gltf && gltf.parser && gltf.parser.json && gltf.parser.json.images || [];
  if (images.length && images.every((image) => image && image.mimeType === 'image/ktx2')) return 'KTX2/BasisU';
  if (images.length && images.every((image) => image && (!image.mimeType || image.mimeType === 'image/png'))) return 'PNG-source';
  return '';
}

function validateAssetMetadata(meta, expectedSlot, errors) {
  if (!ASSET_AUTHORING_CONTRACT.supportedVersions.includes(meta.contractVersion)) {
    errors.push(`spacefaceAsset.contractVersion must be one of ${ASSET_AUTHORING_CONTRACT.supportedVersions.join(', ')}`);
  }
  if (!meta.assetId || typeof meta.assetId !== 'string') {
    errors.push('spacefaceAsset.assetId must be a stable non-empty string');
  }
  const allowedSlots = ['hull', 'cockpit', 'engine', 'fin', 'weapon', 'greeble', 'gear', 'pod', 'place'];
  if (!allowedSlots.includes(meta.slot)) {
    errors.push(`spacefaceAsset.slot must be one of ${allowedSlots.join(', ')}`);
  } else if (expectedSlot && meta.slot !== expectedSlot) {
    errors.push(`spacefaceAsset.slot must equal requested slot "${expectedSlot}"`);
  }
  if (meta.forward !== '+X' || meta.up !== '+Y' || meta.starboard !== '+Z') {
    errors.push('coordinate extras must declare forward="+X", up="+Y", starboard="+Z"');
  }
  if (!(meta.unit === 'metre' || meta.unit === 'meter' || meta.metresPerUnit === 1 || meta.metersPerUnit === 1)) {
    errors.push('unit extras must declare metres (unit="metre" or metresPerUnit=1)');
  }
  if (String(meta.normalConvention || '').toLowerCase() !== 'opengl') {
    errors.push('spacefaceAsset.normalConvention must be "OpenGL" (green-up)');
  }
  if (normalizeToken(meta.ormChannels) !== 'r=ao,g=roughness,b=metallic') {
    errors.push('spacefaceAsset.ormChannels must be "R=AO,G=Roughness,B=Metallic"');
  }
  const compression = normalizeToken(meta.textureCompression);
  if (compression !== 'ktx2/basisu' && compression !== 'ktx2/basisu+mips' && compression !== 'png-source') {
    errors.push('spacefaceAsset.textureCompression must be "KTX2/BasisU", "KTX2/BasisU+mips", or "PNG-source"');
  }
}

// Program canonicalization fills empty slots *after* source admission. On
// readmission validate the original slots. A neutral texel is neither an
// authored image nor a substitute for a missing required texture.
function authoredMap(texture) {
  return texture?.isSpacefaceNeutralMap === true ? null : texture;
}

function validatePrimitive(node, material, canopy, gltf, metadata, errors, warnings) {
  const prefix = label(node);
  const geometry = node.geometry;
  const legacyPart = metadata && metadata.legacyPart === true;
  const factorOnly = Array.isArray(metadata && metadata.factorOnlyMaterials)
    && metadata.factorOnlyMaterials.includes(material.name);
  if (!geometry.getAttribute('position')) errors.push(`${prefix} has no positions`);
  if (!geometry.getAttribute('normal')) errors.push(`${prefix} has no vertex normals`);
  if (!factorOnly && !geometry.getAttribute('uv')) errors.push(`${prefix} has no UV0 for baseColor/normal maps`);
  if (material.normalMap && !geometry.getAttribute('tangent')) {
    if (legacyPart) warnings.push(`${prefix} has a normal map but no authored tangent attribute`);
    else errors.push(`${prefix} has a normal map but no authored tangent attribute`);
  }

  if (!material.isMeshStandardMaterial && !material.isMeshPhysicalMaterial) {
    errors.push(`${prefix} material must be MeshStandardMaterial or MeshPhysicalMaterial`);
    return;
  }

  const map = authoredMap(material.map);
  const normal = authoredMap(material.normalMap);
  const ao = authoredMap(material.aoMap);
  const rough = authoredMap(material.roughnessMap);
  const metal = authoredMap(material.metalnessMap);
  if (!map && !legacyPart && !factorOnly) errors.push(`${prefix} is missing baseColor map`);
  if (!normal && !legacyPart && !factorOnly) errors.push(`${prefix} is missing tangent-space normal map`);
  if ((!ao || !rough || !metal) && !legacyPart && !factorOnly) errors.push(`${prefix} is missing packed ORM assignments (aoMap + roughnessMap + metalnessMap)`);

  if (map && map.colorSpace !== THREE.SRGBColorSpace) errors.push(`${prefix} baseColor map is not tagged sRGB`);
  if (normal) {
    if (normal.colorSpace === THREE.SRGBColorSpace) errors.push(`${prefix} normal map must be linear/non-color data`);
    if (material.normalMapType !== THREE.TangentSpaceNormalMap) errors.push(`${prefix} normal map is not tangent-space`);
    if (material.normalScale && material.normalScale.y < 0) {
      if (legacyPart) warnings.push(`${prefix} normal map reports DirectX green-down; accepted for legacy generated part`);
      else errors.push(`${prefix} normal map is DirectX green-down; export OpenGL green-up`);
    }
  }
  if (ao && ao.colorSpace === THREE.SRGBColorSpace) errors.push(`${prefix} ORM map must be linear/non-color data`);
  if (ao && rough && metal && !(sameTexture(ao, rough) && sameTexture(rough, metal))) {
    errors.push(`${prefix} AO, roughness and metallic must share one packed ORM texture`);
  } else if (!legacyPart && ao && rough && metal && !samePackedOrmSampling(ao, rough, metal)) {
    errors.push(`${prefix} packed ORM channels must use one texture transform; roughness and metallic must share a UV set`);
  }
  if (ao && !(geometry.getAttribute('uv1') || geometry.getAttribute('uv'))) {
    errors.push(`${prefix} has no UV channel usable by AO`);
  }

  for (const [role, texture] of [['baseColor', map], ['normal', normal], ['ORM', ao]]) {
    if (!texture) continue;
    const size = textureSize(texture);
    if (!size) {
      errors.push(`${prefix} ${role} texture dimensions are not inspectable`);
    } else if (!isAuthoredTextureSizeValid(size, { factorOnly })) {
      errors.push(`${prefix} ${role} texture dimensions must be positive finite values; got ${size.width}x${size.height}`);
    }
    if (!legacyPart && !isSupportedPartTexture(texture, gltf, metadata)) {
      errors.push(`${prefix} ${role} texture does not match declared compression pipeline`);
    }
  }

  if (canopy) {
    if (!material.isMeshPhysicalMaterial) errors.push(`${prefix} canopy did not normalize to MeshPhysicalMaterial`);
    if (!finiteInRange(material.transmission, 0, 1)) errors.push(`${prefix} canopy transmission must be finite in [0,1]`);
    if (!finiteInRange(material.ior, 1, 2.333)) errors.push(`${prefix} canopy ior must be finite in [1,2.333]`);
    if (!finiteInRange(material.clearcoat, 0, 1)) errors.push(`${prefix} canopy clearcoat must be finite in [0,1]`);
    if (!finiteInRange(material.clearcoatRoughness, 0, 1)) errors.push(`${prefix} canopy clearcoat roughness must be finite in [0,1]`);
    if (!Number.isFinite(Number(material.thickness)) || Number(material.thickness) < 0) {
      errors.push(`${prefix} canopy thickness must be finite and non-negative`);
    }
    for (const [role, texture] of [
      ['anisotropy', material.anisotropyMap],
      ['clearcoat', material.clearcoatMap],
      ['clearcoat roughness', material.clearcoatRoughnessMap],
      ['clearcoat normal', material.clearcoatNormalMap],
      ['transmission', material.transmissionMap],
      ['thickness', material.thicknessMap],
    ]) {
      if (texture && texture.colorSpace === THREE.SRGBColorSpace) {
        errors.push(`${prefix} ${role} map must be linear/non-color data`);
      }
    }
  } else if (material.transparent && material.opacity < 1) {
    warnings.push(`${prefix} is alpha-blended; only canopies/plumes should normally require per-ship sorting`);
  }
}

function validateHookSurface(slot, primitives, markers, errors, options = {}) {
  const legacyPart = options.legacyPart === true;
  // Render hooks must resolve to renderable primitives. Empty marker nodes are valid sockets, but an
  // empty HOOK_DRIVE_* marker would leave shipKit with nothing to animate or damage.
  if (!primitives.some((entry) => entry.tags.lod === 'lod0')) {
    errors.push('part mesh primitives expose no LOD0_* node or spaceface.lod="lod0" tag');
  }
  if (slot === 'engine') {
    for (const role of ['fan', 'core', 'plume']) {
      const count = primitives.filter((entry) => entry.tags.drive === role).length;
      if (count !== 1 && !legacyPart) {
        errors.push(`engine mesh must expose exactly one HOOK_DRIVE_${role.toUpperCase()}; found ${count}`);
      }
    }
  }
  if (slot === 'cockpit' && !primitives.some((entry) => entry.tags.canopy)) {
    errors.push('cockpit part contains no CANOPY_/glass mesh for the physical-glass contract');
  }

  const socketNames = new Set();
  const mountKeys = new Set();
  const mountCounts = { cockpit: 0, engine: 0, fin: 0 };
  for (const marker of markers) {
    if (marker.tags.socket) {
      if (socketNames.has(marker.name)) errors.push(`duplicate socket marker "${marker.name}"`);
      socketNames.add(marker.name);
    }
    if (marker.tags.mount) {
      const mountKey = `${marker.tags.mount}:${marker.tags.mountKey || marker.name}`;
      if (mountKeys.has(mountKey)) errors.push(`duplicate assembly mount "${mountKey}"`);
      mountKeys.add(mountKey);
    }
    if (marker.tags.mount && Object.hasOwn(mountCounts, marker.tags.mount)) mountCounts[marker.tags.mount]++;
  }
  const totalMounts = Object.values(mountCounts).reduce((sum, count) => sum + count, 0);
  if (slot !== 'hull' && totalMounts) errors.push('MOUNT_* assembly markers are valid only in hull parts');
  if (slot === 'hull') {
    if (mountCounts.cockpit > 1) errors.push(`hull exposes ${mountCounts.cockpit} cockpit mounts; at most one is allowed`);
    if (mountCounts.engine > 4) errors.push(`hull exposes ${mountCounts.engine} engine mounts; at most four are allowed`);
    if (mountCounts.fin > 4) errors.push(`hull exposes ${mountCounts.fin} fin mounts; at most four are allowed`);
  }
}

function isWholeShipUrl(url) {
  return /\/wholeships\/[^/]+\.glb$/i.test(String(url || ''));
}

export function hasNonEmptyWholeShipHullBody(hullTriangles) {
  return Number.isFinite(hullTriangles) && hullTriangles > 0;
}

// F4: the detach-manifest identity for a source GLB — non-enumerable so texture.userData
// JSON-clones and blueprint freezes never see it. compileBlueprint reads it off the decode.
const SOURCE_DETACH_REF = '__spacefaceSourceDetachRef';

export async function sourceDetachRefFor(url, loader, fetchImpl, bytes = null) {
  if (typeof fetchImpl !== 'function' || !loader || typeof loader.parseAsync !== 'function') return null;
  try {
    let body = bytes;
    if (!body) {
      // The load's own fetch already warmed this URL — force-cache re-reads it for the digest
      // (whole-ship passes its fetched bytes in directly instead of paying a second arrayBuffer).
      const response = await fetchImpl(url, { cache: 'force-cache' });
      if (!response || !response.ok) return null;
      body = new Uint8Array(await response.arrayBuffer());
    }
    const contentHash = await imageSourceKeyAsync(body, body.byteLength, 'model/gltf-binary');
    return {
      contentHash,
      // Lean rehydrate donor path: re-fetch (cache-warm), verify the digest byte-exactly, then
      // parseAsync — no compileBlueprint re-run; we only need the textures' payloads.
      redecode: async (trace) => {
        const fresh = await fetchImpl(url, { cache: 'force-cache' });
        if (!fresh || !fresh.ok) {
          throw new Error(`source GLB rehydrate fetch failed: HTTP ${fresh ? fresh.status : 'no response'}`);
        }
        const freshBytes = new Uint8Array(await fresh.arrayBuffer());
        const freshHash = await imageSourceKeyAsync(freshBytes, freshBytes.byteLength, 'model/gltf-binary');
        if (freshHash !== contentHash) {
          throw new Error('source GLB bytes changed under its recorded digest');
        }
        trace?.('parse:start');
        const decoded = await loader.parseAsync(freshBytes.buffer, assetBasePath(url));
        trace?.('parse:complete');
        return decoded;
      },
    };
  } catch (_) {
    return null;
  }
}

function noteSourceDetachRef(gltf, ref) {
  if (!gltf || !ref) return;
  Object.defineProperty(gltf, SOURCE_DETACH_REF, {
    value: ref, enumerable: false, configurable: true, writable: true,
  });
}

export async function loadGltfDocument(url, loader, fetchImpl = globalThis.fetch, parseToken = null, parseIsLive = null) {
  const requestUrl = authoredRequestUrl(url);
  if (!isWholeShipUrl(url) || typeof fetchImpl !== 'function' || typeof loader?.parseAsync !== 'function') {
    const gltf = await scheduleGltfParse(() => loader.loadAsync(requestUrl), parseToken, parseIsLive);
    // Dead-owner parses settle null — the settled-null path cancels the request
    // downstream exactly like a dead-consumer compile tail.
    if (gltf == null) return null;
    // The dedupe's texture walk + source bookkeeping is synchronous — pace it through the
    // class lanes so a parse-cluster burst can't stack several walks in one microtask drain.
    // Its async digests already yield off-main.
    await scheduleTextureDedupe(gltf, activeDecodeClass(), parseToken);
    noteSourceDetachRef(gltf, await sourceDetachRefFor(requestUrl, loader, fetchImpl));
    return gltf;
  }
  // Electron intentionally keeps a stable localhost origin so saves persist. Revalidate whole-ship
  // bodies on that origin, but parse the same response. Fetching once for validation and again through
  // GLTFLoader transferred the 20+ MiB Kestrel twice on every New Game and Continue transition.
  const response = await fetchImpl(requestUrl, { cache: 'no-cache' });
  if (!response.ok) throw new AssetContractError(url, [`whole-ship GLB fetch failed: HTTP ${response.status}`]);
  const buffer = await response.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const gltf = parseGlbJson(bytes);
  const errors = validateWholeShipJsonDocument(url, gltf);
  if (errors.length) throw new AssetContractError(url, errors);
  const parsed = await scheduleGltfParse(() => loader.parseAsync(buffer, assetBasePath(requestUrl)), parseToken, parseIsLive);
  if (parsed == null) return null;
  await scheduleTextureDedupe(parsed, activeDecodeClass(), parseToken);
  noteSourceDetachRef(parsed, await sourceDetachRefFor(requestUrl, loader, fetchImpl, bytes));
  return parsed;
}

/**
 * Textures of an authored scene in deterministic pre-order — the F4 collector. Identical bytes
 * re-traverse identically, so the ordinal is a stable address across decodes (same doctrine as
 * package manifests' resource ordinal).
 */
function collectAuthoredDetachTextures(root) {
  const textures = [];
  const seen = new Set();
  if (root && typeof root.traverse === 'function') {
    root.traverse((object) => {
      const materials = object && object.material
        ? (Array.isArray(object.material) ? object.material : [object.material])
        : [];
      for (const material of materials) {
        for (const texture of materialTextures(material)) {
          if (seen.has(texture)) continue;
          seen.add(texture);
          textures.push(texture);
        }
      }
    });
  }
  return textures;
}

function assetBasePath(url) {
  const clean = String(url || '').split(/[?#]/, 1)[0];
  const slash = clean.lastIndexOf('/');
  return slash >= 0 ? clean.slice(0, slash + 1) : '';
}

function parseGlbJson(bytes) {
  if (!bytes || bytes.byteLength < 20) throw new Error('whole-ship GLB is too small');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== GLB_MAGIC) throw new Error('whole-ship GLB has bad magic');
  if (view.getUint32(4, true) !== GLB_VERSION) throw new Error('whole-ship GLB has unsupported version');
  let off = 12;
  while (off + 8 <= bytes.byteLength) {
    const len = view.getUint32(off, true);
    const type = view.getUint32(off + 4, true);
    const start = off + 8;
    if (start + len > bytes.byteLength) break;
    if (type === GLB_CHUNK_JSON) {
      const json = new TextDecoder().decode(bytes.subarray(start, start + len)).replace(/\0+$/, '').trim();
      return JSON.parse(json);
    }
    off = start + len;
  }
  throw new Error('whole-ship GLB is missing JSON chunk');
}

function validateWholeShipJsonDocument(url, gltf) {
  const meshByIdx = Object.fromEntries((gltf.meshes || []).map((mesh, index) => [index, mesh]));
  const meshNames = [];
  let hullTris = 0;
  for (const node of gltf.nodes || []) {
    if (node.mesh == null) continue;
    const mesh = meshByIdx[node.mesh] || {};
    meshNames.push(mesh.name || node.name || 'unnamed');
    if (wholeShipJsonMeshLooksLikeBody(gltf, node, mesh)) hullTris += gltfMeshTriangleCount(gltf, mesh);
  }
  if (hasNonEmptyWholeShipHullBody(hullTris)) return [];
  return [`whole-ship hull body missing or empty: hull triangles=${hullTris}; asset=${url}; meshes=${meshNames.join(', ')}`];
}

function wholeShipJsonMeshLooksLikeBody(gltf, node, mesh) {
  const meshName = String(mesh && mesh.name || '').toLowerCase();
  if (WHOLE_SHIP_ACCESSORY_TOKENS.some((part) => meshName.includes(part))) return false;
  const materials = gltf.materials || [];
  const materialNames = [];
  for (const prim of mesh.primitives || []) {
    const mat = materials[prim.material];
    if (mat && mat.name) materialNames.push(mat.name);
  }
  const token = `${node && node.name || ''} ${meshName} ${materialNames.join(' ')}`.toLowerCase();
  if (WHOLE_SHIP_ACCESSORY_TOKENS.some((part) => token.includes(part))) return false;
  return token.includes('hull') || token.includes('main') || token.includes('body') || token.includes('merged_material_hull') || token.includes('material_hull');
}

function gltfMeshTriangleCount(gltf, mesh) {
  let count = 0;
  for (const prim of mesh.primitives || []) {
    if ((prim.mode ?? 4) !== 4) continue;
    const indexed = gltf.accessors && gltf.accessors[prim.indices];
    const positioned = gltf.accessors && gltf.accessors[prim.attributes && prim.attributes.POSITION];
    count += Math.floor(((indexed && indexed.count) || (positioned && positioned.count) || 0) / 3);
  }
  return count;
}

function validateWholeShipBody(url, primitives, errors) {
  let hullTris = 0;
  const meshNames = [];
  for (const primitive of primitives) {
    meshNames.push(primitive.name || 'unnamed');
    if (wholeShipPrimitiveLooksLikeBody(primitive)) {
      hullTris += triangleCount(primitive.geometry);
    }
  }
  if (!hasNonEmptyWholeShipHullBody(hullTris)) {
    errors.push(`whole-ship hull body missing or empty: hull triangles=${hullTris}; asset=${url}; meshes=${meshNames.join(', ')}`);
  }
}

function wholeShipPrimitiveLooksLikeBody(primitive) {
  const tags = primitive && primitive.tags || {};
  if (tags.canopy) return false;
  const material = primitive && primitive.material;
  const geometry = primitive && primitive.geometry;
  const token = `${primitive && primitive.name || ''} ${geometry && geometry.name || ''} ${material && material.name || ''} ${tags.tint || ''}`.toLowerCase();
  if (WHOLE_SHIP_ACCESSORY_TOKENS.some((part) => token.includes(part))) return false;
  return token.includes('hull') || token.includes('main') || token.includes('body') || token.includes('merged_material_hull') || token.includes('material_hull');
}

function triangleCount(geometry) {
  if (!geometry) return 0;
  const index = typeof geometry.getIndex === 'function' ? geometry.getIndex() : geometry.index;
  if (index && Number.isFinite(index.count)) return Math.floor(index.count / 3);
  const position = geometry.getAttribute && geometry.getAttribute('position');
  return position && Number.isFinite(position.count) ? Math.floor(position.count / 3) : 0;
}

function collectTags(node, scene, slot, legacyPart) {
  const chain = [];
  for (let current = node; current && current !== scene; current = current.parent) chain.push(current);
  const tags = {};
  for (let i = chain.length - 1; i >= 0; i--) applyNodeTags(tags, chain[i], slot, legacyPart);

  // Sockets and assembly mounts describe one transform, not a subtree. Keep render-state tags
  // inheritable, but require these marker tags to be declared on the marker node itself.
  const local = {};
  applyNodeTags(local, node, slot, legacyPart);
  for (const key of ['socket', 'socketRole', 'socketForward', 'mount', 'mountKey']) {
    if (Object.hasOwn(local, key)) tags[key] = local[key];
    else delete tags[key];
  }
  return tags;
}

function buildPrimitiveTags(tags, metadata, canopy) {
  const next = {
    ...cleanRuntimeTags(tags),
    lod: tags.lod || (metadata.legacyPart === true ? 'lod0' : undefined),
    canopy,
  };
  const anchor = tags.driveAnchorObject;
  if (next.drive && anchor && anchor.matrixWorld) {
    _anchorRelative.multiplyMatrices(_inverseRoot, anchor.matrixWorld);
    next.driveAnchorMatrix = _anchorRelative.clone();
  }
  return Object.freeze(next);
}

function cleanRuntimeTags(tags) {
  const next = { ...tags };
  delete next.driveAnchorObject;
  return next;
}

/**
 * `sf_lod_max` describes a visibility range, while the runtime selects one exact authored LOD tag
 * per primitive. Guessing max=2 as lod2 would hide the primitive at lod0/lod1, so reject the
 * ambiguous metadata until a real range policy owns it.
 */
export function authoredLodMaxMetadataIssue(userData = {}) {
  const data = userData && typeof userData === 'object' ? userData : {};
  if (!Object.hasOwn(data, 'sf_lod_max')) return null;
  return `declares unsupported sf_lod_max=${JSON.stringify(data.sf_lod_max)}; export an exact LOD0_*/LOD1_*/LOD2_* name or spaceface.lod tag instead`;
}

function applyNodeTags(tags, node, slot, legacyPart) {
  const data = node.userData || {};
  const sf = data.spaceface && typeof data.spaceface === 'object' ? data.spaceface : {};
  const name = String(node.name || '').toUpperCase().replace(/[\s-]+/g, '_');

  const lodMatch = /^LOD([012])(?:_|$)/.exec(name);
  if (lodMatch) tags.lod = `lod${lodMatch[1]}`;
  if (name.startsWith('SOCKET_')) {
    tags.socket = true;
    tags.socketRole = sf.role || data.role || socketRoleFromName(name);
  }
  const mountMatch = /^MOUNT_(COCKPIT|ENGINE|FIN)(?:_|$)/.exec(name);
  if (mountMatch) {
    tags.mount = mountMatch[1].toLowerCase();
    tags.mountKey = name.slice('MOUNT_'.length).toLowerCase();
  }
  if (name.includes('HOOK_DRIVE_FAN')) setDriveTag(tags, 'fan', node);
  if (name.includes('HOOK_DRIVE_CORE')) setDriveTag(tags, 'core', node);
  if (name.includes('HOOK_DRIVE_PLUME')) setDriveTag(tags, 'plume', node);
  if (legacyPart && slot === 'engine') {
    if (name.includes('HOOK_SPIN')) setDriveTag(tags, 'fan', node);
    else if (!tags.drive && name.includes('FAN')) setDriveTag(tags, 'fan', node);
    if (name.includes('HOOK_EMISSIVE')) setDriveTag(tags, 'core', node);
    else if (!tags.drive && (name.includes('ENGINE_CORE') || name.includes('DRIVE_CORE') || /(?:^|_)CORE(?:_|$)/.test(name))) setDriveTag(tags, 'core', node);
    if (!tags.drive && name.includes('PLUME')) setDriveTag(tags, 'plume', node);
  }
  if (name.includes('HOOK_NAV_') || name.includes('HOOK_NAVLIGHT')) tags.damageRole = 'navLight';
  if (name.includes('HOOK_SENSOR_')) tags.damageRole = 'sensor';
  if (name.includes('HOOK_ARMOR_')) tags.damageRole = 'armor';
  if (name.includes('HOOK_SECONDARY_')) tags.damageRole = 'secondary';
  // MOTION_* pivots and their welded children (LOD0_MOTION_<RIG>_...) ride authored rigid-part
  // animation — never static-batch, pool or freeze them.
  if (name.startsWith('MOTION_') || name.includes('_MOTION_')) tags.motionGroup = true;
  if (name.includes('CANOPY') || name.includes('COCKPIT_GLASS') ||
    (legacyPart && slot === 'cockpit' && (name.includes('GLASS') || name.includes('WINDOW')))) tags.canopy = true;
  if (name.includes('DECAL')) tags.decal = true;

  const hook = sf.hook || data.spacefaceHook;
  if (typeof hook === 'string') applyHookString(tags, hook, node);
  if (sf.lod || data.spacefaceLod) tags.lod = normalizeLod(sf.lod || data.spacefaceLod);
  if (sf.tint || data.spacefaceTint) tags.tint = sf.tint || data.spacefaceTint;
  if (sf.damageRole || data.damageRole) tags.damageRole = normalizeDamageRole(sf.damageRole || data.damageRole);
  if (sf.socket === true || data.spacefaceSocket === true) tags.socket = true;
  if (sf.mount || data.spacefaceMount) {
    const mount = String(sf.mount || data.spacefaceMount).toLowerCase();
    if (['cockpit', 'engine', 'fin'].includes(mount)) tags.mount = mount;
    tags.mountKey = String(sf.mountKey || data.spacefaceMountKey || mount).toLowerCase();
  }
  if (sf.role || data.role) tags.socketRole = sf.role || data.role;
  if (Array.isArray(sf.forward || data.forward)) tags.socketForward = [...(sf.forward || data.forward)];
  if (sf.instance === false || data.spacefaceInstance === false) tags.instance = false;
  if (sf.canopy === true) tags.canopy = true;
  if (sf.decal === true) tags.decal = true;
  if (sf.chamfered === true || data.chamfered === true) tags.chamfered = true;
  if (finitePositive(sf.bevelRadiusM || data.bevelRadiusM)) tags.bevelRadiusM = Number(sf.bevelRadiusM || data.bevelRadiusM);
}

function normalizeDamageRole(value) {
  const token = String(value || '').replace(/[._ -]+/g, '').toLowerCase();
  if (token === 'navlight' || token === 'nav') return 'navLight';
  if (token === 'sensor' || token === 'sensorslit') return 'sensor';
  if (token === 'armor' || token === 'armour') return 'armor';
  if (token === 'secondary') return 'secondary';
  return String(value || '');
}

function applyHookString(tags, value, node) {
  const hook = value.toLowerCase();
  if (hook === 'drive.fan') setDriveTag(tags, 'fan', node);
  else if (hook === 'drive.core') setDriveTag(tags, 'core', node);
  else if (hook === 'drive.plume') setDriveTag(tags, 'plume', node);
  else if (hook === 'damage.navlight') tags.damageRole = 'navLight';
  else if (hook === 'damage.sensor') tags.damageRole = 'sensor';
  else if (hook === 'damage.armor') tags.damageRole = 'armor';
  else if (hook === 'damage.secondary') tags.damageRole = 'secondary';
}

export function makeCanopyMaterial(source) {
  const input = source || new THREE.MeshStandardMaterial();
  let physical;
  if (input.isMeshPhysicalMaterial) {
    // GLTFLoader has already decoded every KHR_materials_* extension. Cloning preserves physical
    // factors and texture identities, including texCoord channels and texture transforms.
    physical = cloneMaterialPreservingUserData(input);
  } else {
    // MeshPhysicalMaterial.copy() expects a physical source. Invoke the standard copy path directly
    // for legacy canopies, then restore the physical shader defines. The userData projection keeps
    // a texture parked there from running a canvas PNG encode inside copy().
    physical = cloneMaterialPreservingUserData(input, new THREE.MeshPhysicalMaterial(), THREE.MeshStandardMaterial.prototype.copy);
    physical.defines = { STANDARD: '', PHYSICAL: '' };
  }

  physical.name = input.name || 'Authored_Canopy';
  physical.roughness = finiteOr(input.roughness, 0.12);
  physical.metalness = finiteOr(input.metalness, 0);
  physical.transmission = finiteInRange(input.transmission, 0, 1)
    ? Number(input.transmission)
    : ASSET_AUTHORING_CONTRACT.canopy.transmission;
  physical.ior = finiteInRange(input.ior, 1, 2.333)
    ? Number(input.ior)
    : ASSET_AUTHORING_CONTRACT.canopy.ior;
  physical.clearcoat = finiteInRange(input.clearcoat, 0, 1)
    ? Number(input.clearcoat)
    : ASSET_AUTHORING_CONTRACT.canopy.clearcoat;
  physical.clearcoatRoughness = finiteInRange(input.clearcoatRoughness, 0, 1)
    ? Number(input.clearcoatRoughness)
    : 0.08;
  physical.thickness = Number.isFinite(Number(input.thickness)) && Number(input.thickness) >= 0
    ? Number(input.thickness)
    : 0.08;
  physical.transparent = true;
  physical.opacity = finiteInRange(input.opacity, 0, 1) ? Number(input.opacity) : 1;
  physical.depthWrite = false;
  physical.userData = { ...(input.userData || {}), spacefaceCanopy: true };
  return stampSharedMaterialRole(physical, SHARED_MATERIAL_ROLE.CANOPY);
}

function blueprintGpuResources(blueprint) {
  const resources = new Set();
  for (const primitive of blueprint && blueprint.primitives || []) {
    if (primitive.geometry) resources.add(primitive.geometry);
    if (primitive.material) resources.add(primitive.material);
    for (const texture of materialTextures(primitive.material)) resources.add(texture);
  }
  return [...resources];
}

export function isAuthoredTextureSizeValid(size, { factorOnly: _factorOnly = false } = {}) {
  const width = Number(size?.width);
  const height = Number(size?.height);
  return Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0;
}

function materialTextures(material) {
  const result = [];
  const seen = new Set();
  for (const value of Object.values(material || {})) {
    if (value && value.isTexture && !seen.has(value.uuid)) {
      seen.add(value.uuid);
      result.push(value);
    }
  }
  return result;
}

function textureSize(texture) {
  const image = texture && (texture.image || texture.source && texture.source.data);
  if (image && Number.isFinite(image.width) && Number.isFinite(image.height)) {
    return { width: image.width, height: image.height };
  }
  if (image && image.data && Number.isFinite(image.data.width) && Number.isFinite(image.data.height)) {
    return { width: image.data.width, height: image.data.height };
  }
  if (texture && texture.mipmaps && texture.mipmaps[0]) {
    const mip = texture.mipmaps[0];
    if (Number.isFinite(mip.width) && Number.isFinite(mip.height)) return { width: mip.width, height: mip.height };
  }
  return null;
}


function isKtx2Texture(texture, gltf, metadata) {
  const compression = normalizeToken(metadata && metadata.textureCompression);
  if (!texture || (compression !== 'ktx2/basisu' && compression !== 'ktx2/basisu+mips')) return false;
  const definition = textureDefinition(texture, gltf);
  return !!(definition && definition.extensions && definition.extensions.KHR_texture_basisu);
}

function isPngTexture(texture, gltf, metadata) {
  if (!texture || normalizeToken(metadata && metadata.textureCompression) !== 'png-source') return false;
  const definition = textureDefinition(texture, gltf);
  const parser = gltf && gltf.parser;
  const image = definition && parser && parser.json && parser.json.images && parser.json.images[definition.source];
  return !!(image && (!image.mimeType || image.mimeType === 'image/png'));
}

function isSupportedPartTexture(texture, gltf, metadata) {
  return isKtx2Texture(texture, gltf, metadata) || isPngTexture(texture, gltf, metadata);
}

function textureDefinition(texture, gltf) {
  const parser = gltf && gltf.parser;
  if (!parser || !parser.associations || !parser.json || !parser.json.textures) return false;

  let association = parser.associations.get(texture);
  // GLTFLoader clones textures when a material selects a non-zero texCoord. Older/newer revisions do
  // not all preserve the association on that clone, so recover it only through the identical source.
  // This remains exact per texture definition — it does not accept a GLB merely because some other
  // texture happened to use BasisU.
  if (!association) {
    for (const [candidate, mapping] of parser.associations) {
      if (candidate && candidate.isTexture && sameTexture(candidate, texture)) {
        association = mapping;
        break;
      }
    }
  }
  const textureIndex = association && Number.isInteger(association.textures) ? association.textures : null;
  return textureIndex != null ? parser.json.textures[textureIndex] : null;
}

function normalizeToken(value) {
  return String(value == null ? '' : value).replace(/\s+/g, '').toLowerCase();
}

function sameTexture(a, b) {
  return a === b || (a && b && (
    (a.source && a.source === b.source) ||
    (a.image && a.image === b.image)
  ));
}

function sameTextureSampling(a, b, options = {}) {
  const requireChannel = options.requireChannel !== false;
  if (!sameTexture(a, b)) return false;
  if (requireChannel && (a.channel || 0) !== (b.channel || 0)) return false;
  if (a.flipY !== b.flipY || a.wrapS !== b.wrapS || a.wrapT !== b.wrapT) return false;
  if (a.matrixAutoUpdate) a.updateMatrix();
  if (b.matrixAutoUpdate) b.updateMatrix();
  const ae = a.matrix.elements;
  const be = b.matrix.elements;
  for (let i = 0; i < ae.length; i++) if (Math.abs(ae[i] - be[i]) > 1e-6) return false;
  return true;
}

function setDriveTag(tags, role, node) {
  tags.drive = role;
  tags.driveAnchorObject = node;
}

function samePackedOrmSampling(ao, rough, metal) {
  return sameTextureSampling(ao, rough, { requireChannel: false })
    && sameTextureSampling(rough, metal);
}

export const AUTHORED_TRANSFORM_SKEW_EPSILON = 1e-5;

// Classify one node transform as `scale`, `mirrored`, `shear`, or null (conformant).
//
// Shear is detected by comparing the matrix against its decompose -> recompose round trip. Those
// elements carry the node's scale, so a fixed element epsilon is really an angular tolerance divided
// by that scale. Release quantization folds a dequantization scale into node TRS — the Wreck
// Cathedral's largest draw group lands at ~265x — and at that size float32 quaternion round-off
// alone exceeds a 1e-5 element epsilon on a perfectly orthogonal basis. Scaling the tolerance keeps
// one angular sensitivity at every node size; the historical absolute epsilon remains the floor, so
// no unit-scale node becomes more permissive than before.
export function authoredTransformIssue(matrix) {
  matrix.decompose(_transformPosition, _transformQuaternion, _transformScale);
  const scale = [_transformScale.x, _transformScale.y, _transformScale.z];
  if (!scale.every(Number.isFinite) || scale.some((value) => Math.abs(value) < 1e-6)) return 'scale';
  if (scale.some((value) => value < 0) || matrix.determinant() <= 0) return 'mirrored';
  _recomposed.compose(_transformPosition, _transformQuaternion, _transformScale);
  const tolerance = AUTHORED_TRANSFORM_SKEW_EPSILON * Math.max(1, ...scale.map(Math.abs));
  const a = matrix.elements;
  const b = _recomposed.elements;
  for (let i = 0; i < 16; i++) {
    if (Math.abs(a[i] - b[i]) > tolerance) return 'shear';
  }
  return null;
}

function validateNodeTransform(node, matrix, errors) {
  const issue = authoredTransformIssue(matrix);
  if (issue === 'scale') {
    errors.push(`${label(node)} has a zero or non-finite transform scale`);
  } else if (issue === 'mirrored') {
    errors.push(`${label(node)} uses mirrored/negative scale; apply transforms and export real mirrored topology so instancing preserves winding`);
  } else if (issue === 'shear') {
    errors.push(`${label(node)} contains shear; apply parent transforms before export so hook and mount TRS remain exact`);
  }
}

function isContractMarker(node, tags) {
  return !!(tags.socket || tags.mount || tags.drive || tags.damageRole || tags.motionGroup
    || /^(HOOK|MOUNT|MOTION)_/i.test(node.name || ''));
}

function isCanopy(node, slot, assetId) {
  // A rock asset's CANOPY-named facet is stone, never cockpit glass: helios-rock-b's
  // LOD*_CANOPY chunk is part of the rock body (authoredMaterialProfiles rebuilds it as
  // opaque geology). Judging by node name alone shipped it transparent and icy.
  if (assetId && rockTriplanarFamilyForAsset(assetId)) return false;
  const nodeName = String(node.name || '');
  if (/(canopy|cockpit[_ -]?glass|windscreen)/i.test(nodeName)) return true;
  const materialName = node.material && !Array.isArray(node.material) ? String(node.material.name || '') : '';
  return slot === 'cockpit' && /(?:canopy|glass|windscreen)/i.test(materialName);
}

function socketRoleFromName(name) {
  if (name.includes('WEAPON')) return 'weapon';
  if (name.includes('MINING')) return 'mining';
  if (name.includes('ENGINE')) return 'engine';
  if (name.includes('TRAIL')) return 'vfx';
  if (name.includes('CAMERA')) return 'camera';
  if (name.includes('CARGO')) return 'cargo';
  if (name.includes('UTILITY')) return 'utility';
  return 'attachment';
}

function normalizeLod(value) {
  const match = String(value || '').toLowerCase().match(/[012]/);
  return match ? `lod${match[0]}` : null;
}

function finitePositive(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0;
}

function finiteInRange(value, min, max) {
  const n = Number(value);
  return Number.isFinite(n) && n >= min && n <= max;
}

function finiteOr(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function label(node) {
  return `mesh "${node.name || node.uuid}"`;
}

function fileStem(url) {
  const name = String(url).split('/').pop() || 'authored_part';
  return name.replace(/\.[^.]+$/, '');
}

function sceneBoundsArray(vector) {
  return [vector.x, vector.y, vector.z];
}

function warnOnce(key, message, error) {
  if (warned.has(key)) return;
  warned.add(key);
  if (error) console.warn(message, error);
  else console.warn(message);
}
