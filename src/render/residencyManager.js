// One residency manager for every drawable.
//
// The renderer had three ready-verdicts that disagreed: the bloom draw guard asked
// "is the program linked?" only while its scene scan was armed; the startup residency
// pass asked "is the buffer uploaded?" only for the subjects it was handed at boot; and
// the submit gate read flags the other two wrote at different times. A drawable created
// after the boot pass (VFX, tether, prop, a quality-tier swap) therefore drew first and
// uploaded or linked first, inside the presented frame — the 100-300 ms admission brick.
//
// This module owns the one question: may this drawable be submitted *now*, with its
// geometry resident on the GPU and its program linked? It answers with a per-drawable
// proof so a settled drawable costs a property read, and it turns "upload this" into a
// budgeted queue instead of an inline surprise.
//
// Lifecycle per drawable: requested -> loading -> uploading (budgeted) -> compiled ->
// visible. Nothing is submitted before its own data exists.
//
// Rules encoded here (no per-call allocation, no fades, no raised budgets):
//  - a geometry with the residency stamp draws immediately (proof hit);
//  - an unstamped geometry under the inline budget uploads in the draw that needs it and
//    is stamped afterwards, so a hit flash never waits a frame;
//  - anything larger is held: the root is hidden and queued, and the off-screen residency
//    pass (startupGpuResidency, the same path the warm roots use mid-flight) stamps it;
//  - a held root is never re-shown before its stamp lands;
//  - every non-progress path retries or releases. An upload error retries with backoff, a
//    full queue spills to `heldUnqueued` and is re-admitted when space frees, and a request
//    that outlives its TTL is retried once before failing open. A held drawable never stays
//    invisible with nothing queued.

import { createFrameWallet, DEADLINE_CLASS } from './residency/planTable.js';
import { noteLoadTimerExpired } from '../core/loadSession.js';

/** Geometry bytes small enough to upload inside one drawn frame without a brick. */
export const RESIDENCY_INLINE_UPLOAD_BYTES = 256 * 1024;
/** Total inline upload bytes one presented frame may perform. */
export const RESIDENCY_FRAME_UPLOAD_BYTES = 768 * 1024;
/** A body closing on the glass inside this window is admission-urgent. */
export const RESIDENCY_LOOKAHEAD_S = 2;
/** userData flag: this root is held invisible until its geometry is resident. */
export const RESIDENCY_HELD = 'sfResidencyHeld';
/** userData flag: byte-census cache for one geometry. */
const GEOMETRY_BYTES = 'sfResidencyBytes';
const DELAY_SAMPLES = 256;
/** A request older than this gets one TTL retry before the hold deadline releases it. */
const RESIDENCY_REQUEST_TTL_MS = 500;
/** Bound the queue: a pathological producer cannot grow it without limit. */
const RESIDENCY_MAX_PENDING = 64;
/** Upload attempts per root before the hold fails open instead of hiding it forever. */
const RESIDENCY_UPLOAD_ATTEMPTS = 3;
/** Failed-upload backoff: 120 ms, 240 ms, ... capped at 1 s. */
const RESIDENCY_RETRY_BASE_MS = 120;
const RESIDENCY_RETRY_MAX_MS = 1000;
/** One TTL expiry may refresh an attached request; the next expiry fails open. */
const RESIDENCY_REQUEST_RETRIES = 1;
/** A held drawable is released this long after its FIRST hold (never renewed). */
const RESIDENCY_HOLD_DEADLINE_MS = 600;
const HOLD_LEDGER_ROWS = 48;
/** Bounded named episodes of a presented drawable refused (the VANISH-1 ledger). */
const PRESENTED_EPISODE_ROWS = 96;
/** One outstanding drain batch, selected for at most this long / this many roots. */
const RESIDENCY_DRAIN_BUDGET_MS = 10;
const RESIDENCY_DRAIN_MAX_ROOTS = 16;
/** A backlog larger than this drains at the burst cadence and a derived root count. */
const RESIDENCY_DRAIN_BURST_PENDING = 16;
const RESIDENCY_DRAIN_BASE_MS = 32;
const RESIDENCY_DRAIN_BURST_MS = 16;
const RESIDENCY_DRAIN_MAX_ROOTS_HARD = 32;
/** A driver promise this old is abandoned so one hang cannot pin the whole queue. */
const RESIDENCY_DRAIN_INFLIGHT_WATCHDOG_MS = 30000;
/** Bounded resident-hold census per presented frame / drain pass. */
const RESIDENCY_RESIDENT_SWEEP_PER_FRAME = 4;
const RESIDENCY_RESIDENT_SWEEP_PER_DRAIN = 16;

/**
 * Context generation of every geometry residency stamp. A WebGL context loss increments it:
 * stamps written against the dead context keep their flag for diagnostics but no longer satisfy
 * `admitGeometry`/`hasUnresidentGeometry`, including geometry parked off-scene that the restore
 * pass never re-uploads. The driver and a real draw stamp the live generation.
 */
let residencyContextGeneration = 0;

export function currentResidencyContextGeneration() {
  return residencyContextGeneration;
}

export function invalidateResidencyContextGeneration() {
  residencyContextGeneration += 1;
  return residencyContextGeneration;
}

/** Whether this geometry's buffers belong to the CURRENT GL context. */
export function geometryGpuResident(geometry) {
  const data = geometry && geometry.userData;
  if (!data || data.spacefaceGpuResident !== true) return false;
  const stamped = data.sfGpuResidentGeneration;
  // Legacy stamps (pre-generation) are only trusted before the first context loss.
  if (!Number.isFinite(stamped)) return residencyContextGeneration === 0;
  return stamped === residencyContextGeneration;
}

/**
 * A GPU receipt for one geometry in the CURRENT residency context generation. After a context
 * loss the generation moves, so a receipt minted before it can never satisfy
 * `gpuReceiptIsCurrent` again (LOAD-16 stale-receipt rejection).
 */
export function gpuReceiptForGeometry(geometry) {
  return {
    contextEpoch: residencyContextGeneration,
    resident: geometryGpuResident(geometry),
  };
}

export function gpuReceiptIsCurrent(receipt) {
  return !!receipt && receipt.contextEpoch === residencyContextGeneration;
}

/** Record a real upload/draw proof on the current context generation. */
export function stampGeometryGpuResident(geometry) {
  if (!geometry) return false;
  const data = geometry.userData || (geometry.userData = {});
  data.spacefaceGpuResident = true;
  data.sfGpuResidentGeneration = residencyContextGeneration;
  return true;
}

function instanceCapacity(object) {
  const matrix = object && object.instanceMatrix;
  return Math.max(0, Number(matrix && matrix.count) || 0);
}

/**
 * Per-instance proof: the instance buffer bytes that reached this context, keyed by its capacity
 * and attribute version. Count growth WITHIN proven capacity needs no upload; a new/replaced
 * instance buffer does. `__sfInstanceResidentCount` stays as the legacy alias for the proven
 * capacity (not the live draw count — comparing live counts held every spawning pool).
 */
export function stampInstanceResidency(object) {
  if (!object || object.isInstancedMesh !== true) return false;
  const capacity = instanceCapacity(object);
  const version = Number(object.instanceMatrix && object.instanceMatrix.version) || 0;
  object.__sfInstanceResidentCount = capacity;
  object.__sfInstanceResidentCapacity = capacity;
  object.__sfInstanceResidentVersion = version;
  // The proof is a fact about one GL buffer: the attribute it covers, in this context.
  object.__sfInstanceResidentAttribute = object.instanceMatrix || null;
  object.__sfInstanceColorAttribute = object.instanceColor || null;
  object.__sfInstanceColorVersion = object.instanceColor?.version || 0;
  object.__sfInstanceResidentGeneration = residencyContextGeneration;
  if (object.__sfInstanceResidentDisposeHook !== true && typeof object.addEventListener === 'function') {
    object.__sfInstanceResidentDisposeHook = true;
    // InstancedMesh.dispose() deletes the instance buffer without replacing the attribute.
    object.addEventListener('dispose', clearInstanceResidency);
  }
  return true;
}

function clearInstanceResidency(event) {
  const object = event && event.target ? event.target : event;
  if (!object) return;
  object.__sfInstanceResidentCount = 0;
  object.__sfInstanceResidentCapacity = 0;
  object.__sfInstanceResidentVersion = 0;
  object.__sfInstanceResidentAttribute = null;
  object.__sfInstanceColorAttribute = null;
  object.__sfInstanceColorVersion = 0;
}

/**
 * Why an instanced drawable's instance buffer would upload inside this draw, or null when the
 * proven capacity covers the draw. Version growth on an already-presented pool is a content
 * update (the owner rewrote matrices), not an admission miss; holding those was the 188-blink
 * failure. Capacity growth is always unready.
 */
export function instanceResidencyReason(object) {
  if (!object || object.isInstancedMesh !== true || !object.instanceMatrix) return null;
  const capacity = instanceCapacity(object);
  const version = Number(object.instanceMatrix.version) || 0;
  let provenCapacity = Number(object.__sfInstanceResidentCapacity);
  const provenVersion = Number(object.__sfInstanceResidentVersion);
  // A replaced attribute or a restored context has no buffer behind the old proof.
  const provenAttribute = object.__sfInstanceResidentAttribute;
  const provenGeneration = object.__sfInstanceResidentGeneration;
  if ((provenAttribute != null && provenAttribute !== object.instanceMatrix)
      || (provenGeneration != null && provenGeneration !== residencyContextGeneration)) provenCapacity = 0;
  if (!Number.isFinite(provenCapacity)) return capacity > 0 ? 'instanced-capacity' : null;
  if (capacity > provenCapacity) return 'instanced-capacity';
  if (Number.isFinite(provenVersion) && version > provenVersion
      && object.__sfPresentedOnce !== true) return 'instanced-version';
  return null;
}

/**
 * Root protection is a subtree latch: the player, forceRender and neverCull roots are exempt from
 * residency hiding. They admit inline/fail-open instead, because a protected body may never be
 * blanked by a measurement lane. Pooled reuse clears the latch at bind/cancel.
 */
/**
 * Why a PRESENTED draw of this instanced drawable must wait, or null. Only a buffer the GPU
 * does not hold at this capacity waits. A matrix rewrite inside proven capacity is a
 * bufferSubData of live content: every pool pays it every frame, and holding it hid whole
 * pools in a hold -> proof -> rewrite -> hold loop until the 600 ms fail-open (42k refusals
 * in one Swarm round). The off-screen census keeps the stricter `instanceResidencyReason`.
 */
export function instanceDrawHoldReason(object) {
  const reason = instanceResidencyReason(object);
  return reason === 'instanced-version' ? null : reason;
}

export function isResidencyProtected(object) {
  for (let node = object; node; node = node.parent) {
    if (node.__sfResidencyProtected === true) return true;
    if (node.userData && node.userData.sfResidencyProtected === true) return true;
  }
  return false;
}

const REFUSAL_REASON_KEY = {
  'geometry-not-resident': 'geometry',
  'instanced-growth': 'instanced',
  'instanced-capacity': 'instanced',
  'instanced-version': 'instancedVersion',
  'program-not-linked': 'compile',
  'presented-detach': 'detach',
  'submit-pending': 'submit',
  'submit-pipelines-pending': 'submitPipelines',
  'submit-geometry-pending': 'submitGeometry',
  'submit-authored-pending': 'submitAuthored',
};

function attributeByteLength(attribute) {
  const array = attribute && (attribute.array || (attribute.data && attribute.data.array));
  return Number(array && array.byteLength) || 0;
}

/**
 * Conservative upload size of one geometry: every attribute buffer plus the index.
 * Cached on the geometry (the census is O(attributes), not O(vertices)).
 */
export function residencyGeometryBytes(geometry) {
  if (!geometry) return 0;
  const data = geometry.userData || (geometry.userData = {});
  const cached = data[GEOMETRY_BYTES];
  if (Number.isFinite(cached) && cached >= 0) return cached;
  let bytes = 0;
  try {
    const attributes = geometry.attributes || {};
    for (const key in attributes) bytes += attributeByteLength(attributes[key]);
    bytes += attributeByteLength(geometry.index);
  } catch (_) {
    bytes = 0;
  }
  data[GEOMETRY_BYTES] = bytes;
  return bytes;
}

function nowMs() {
  return (typeof performance !== 'undefined' && typeof performance.now === 'function')
    ? performance.now()
    : Date.now();
}

/**
 * C2: the lean residency service's heartbeat in idle Swarm flight (ms). The distance poll it
 * carries admits bodies RESIDENCY_LOOKAHEAD_S (2 s) before they reach the glass; half a second
 * keeps 1.5 s of that runway for the build, compile and upload.
 */
export const LEAN_RESIDENCY_HEARTBEAT_MS = 500;

/**
 * LEAN PASSES C2: does the renderer's residency-service frame task have work this frame?
 *
 * Under lean, Swarm flight draws only what was built and compiled behind the loading shell (the
 * run's flight stock and the launch roster warm, recorded on contentManifest's proof ledger), so
 * the service's 10 Hz self-healing poll finds nothing in steady flight. It runs only when
 *   - lean is off, or the world is not in presented flight (loading, menus, docked): today;
 *   - the service owes frame-exact or sliced work (urgency >= 1: a queued mesh build, a corpse to
 *     dispose, a seam or first-flight hold, a reconcile, poll or cache sweep in flight). Spawns
 *     and despawns never wait on this predicate;
 *   - a body missed the load proof and the service has not run for it yet (contentManifest
 *     ledger.missPending(); the renderer calls ledger.consumeMisses() when the service runs, so a
 *     miss raised inside its own mesh-build drain wakes the next run instead of being cleared
 *     unread);
 *   - the world streams neighbours that announce no spawn event (every mode but Swarm: the poll is
 *     how a neighbour-sector body flown toward is found, so it keeps running there);
 *   - the residency manager itself still owes uploads (managerOwesWork);
 *   - the heartbeat is due (sinceLastRunMs >= heartbeatMs): the idle body still runs twice a
 *     second, so its catch-all lanes (the distance poll, cache-lease decay, the census) keep
 *     working at a fifth of today's rate instead of starving; the renderer also counts a camera
 *     move or zoom that would trigger the poll's early run as owed work.
 * Otherwise the run is skipped. Pure: the renderer passes every input.
 *
 * @param {object} input
 * @param {boolean} input.lean            leanPassesEnabled()
 * @param {boolean} input.flying          presented flight (first playable frame reached)
 * @param {number}  input.urgency         renderer._residencyServiceUrgency(): 0 idle, 1 sliced, 2 exact
 * @param {boolean} [input.manifestMiss]  contentManifest ledger.missPending()
 * @param {boolean} [input.worldStreams]  the world streams spawn-less neighbours (not Swarm)
 * @param {boolean} [input.managerOwesWork] residencyManager.serviceOwed()
 * @param {number}  [input.sinceLastRunMs] wall ms since the service body last ran (Infinity: never)
 * @param {number}  [input.heartbeatMs]   heartbeat period (LEAN_RESIDENCY_HEARTBEAT_MS)
 */
export function leanResidencyServiceDue({
  lean = false, flying = false, urgency = 0, manifestMiss = false, worldStreams = false, managerOwesWork = false,
  sinceLastRunMs = Infinity, heartbeatMs = LEAN_RESIDENCY_HEARTBEAT_MS,
} = {}) {
  if (lean !== true || flying !== true) return true;
  if ((Number(urgency) || 0) >= 1) return true;
  if (manifestMiss === true || managerOwesWork === true) return true;
  const period = Number(heartbeatMs) || LEAN_RESIDENCY_HEARTBEAT_MS;
  return !(Number(sinceLastRunMs) < (worldStreams ? Math.min(period, 250) : period));
}

/**
 * @param {object} options
 * @param {(roots: object[]) => any} [options.requestRoots] off-screen upload driver
 *        (renderer wires prepareStartupGeometryResidency). Called with a small batch.
 * @param {(message: string, error?: any) => void} [options.onError]
 * @param {(root: object) => void} [options.onRequest]
 * @param {(root: object) => boolean} [options.hasUnresidentGeometry]
 * @param {() => number} [options.now] test clock (defaults to performance.now)
 */
export function createResidencyManager(options = {}) {
  const requestRoots = typeof options.requestRoots === 'function' ? options.requestRoots : null;
  const requestTextures = typeof options.requestTextures === 'function' ? options.requestTextures : null;
  const onTextureRequest = typeof options.onTextureRequest === 'function' ? options.onTextureRequest : null;
  // Proof that a texture's pixels are on THIS renderer. `prepareStartupGpuResidency` stamps its
  // own uploads; a canonical texture-bank handle detached on another context is proven by the
  // same stamp, not by its (released) CPU mipmaps.
  const isTextureResident = typeof options.isTextureResident === 'function' ? options.isTextureResident : null;
  const onError = typeof options.onError === 'function' ? options.onError : null;
  const onRequest = typeof options.onRequest === 'function' ? options.onRequest : null;
  const hasUnresident = typeof options.hasUnresidentGeometry === 'function'
    ? options.hasUnresidentGeometry
    : null;
  const clock = typeof options.now === 'function' ? options.now : nowMs;
  const wallet = options.wallet || createFrameWallet();
  /** The shared table of resource states and Plans (the renderer creates it once); its snapshot rides this one. */
  const planTable = options.planTable || null;
  /**
   * VANISH-1 before/after: report mode reproduces the pre-fix rule (a presented drawable is
   * held while its new variant uploads) while still naming every episode. The default (false)
   * is the shipped rule: a presented body is never hidden again.
   */
  let presentedHoldReport = options.presentedHoldReport === true;

  /** Roots waiting for an off-screen upload. */
  const pendingRoots = [];
  /** Dedupe: roots already waiting or in flight. */
  const pendingSet = new Set();
  /** Roots currently handed to the upload driver, keyed by their exact batch generation. */
  const inFlight = new Map();
  /** Held roots that could not enter the queue because it was full. */
  const heldUnqueued = new Set();
  /** Every currently held root, and its sweep order (swap-remove on release). */
  const heldRoots = new Set();
  const heldOrder = [];
  let heldSweepCursor = 0;
  /** Ring of first-held -> resident delays, ms. */
  const delaySamples = new Float32Array(DELAY_SAMPLES);
  let disposed = false;
  let drainInFlight = false;
  let drainStartedAt = 0;
  let drainBatchToken = null;
  let urgentDrainInFlight = false;
  let urgentDrainStartedAt = 0;
  let urgentDrainBatchToken = null;

  const counters = {
    frames: 0,
    draws: 0,
    admittedResident: 0,
    admittedInline: 0,
    /** Protected roots admitted inline/fail-open instead of being hidden. */
    admittedProtectedInline: 0,
    /** Attempts to hold a protected root that were refused. */
    protectedHoldRefusals: 0,
    heldDraws: 0,
    /**
     * Drawables hidden after they had already been presented: the blink class. The shipped rule
     * never hides a presented body (must be 0); report mode reproduces the pre-fix count.
     */
    visibleUnready: 0,
    /** A presented drawable found unready again and admitted instead of being hidden (never blink). */
    presentedUnreadyAdmits: 0,
    /** A direct hold request on a presented drawable: refused so the body keeps drawing. */
    presentedHoldRefusals: 0,
    /** Drawables held before their first presentation: pre-admission working as intended. */
    preAdmittedHolds: 0,
    uploadRequests: 0,
    uploadRuns: 0,
    uploadFailures: 0,
    uploadMsTotal: 0,
    uploadMsMax: 0,
    heldRoots: 0,
    releasedRoots: 0,
    /** Draw-point admission refusals (honest: sees every bypass, unlike heldDraws). */
    refusedDraws: 0,
    /** Raw refusals of a drawable (or descendant) that had already been presented. */
    presentedRefusedDraws: 0,
    /**
     * Deduped presentation refusals: one per drawable until it is presented again. This is the
     * blink-class verdict; raw per-frame refusals are `refusedDraws`/`presentedRefusedDraws`.
     */
    visibleUnreadyDraws: 0,
    /** Holds released by the bounded retry policy so a body cannot stay invisible. */
    failOpenReleases: 0,
    /** Draws admitted through the one-shot fail-open bypass. */
    admittedFailOpen: 0,
    /** Refusals named by their actual path so 900 counter reads cannot hide a compile detach. */
    refusedByReason: {
      geometry: 0,
      instanced: 0,
      instancedVersion: 0,
      compile: 0,
      detach: 0,
      submit: 0,
      other: 0,
    },
    /** Holds caused by a grown/replaced instance buffer. */
    instancedGrowthHolds: 0,
    /**
     * TEXTURE-LATE-1: presented color draws whose material referenced a map that was not
     * draw-ready (no image / still decoding / still transcoding / not uploaded). The `drawn`
     * counters are the owner's "gold, then the textures blip in" frames — the gate line.
     * `textureUnreadyBodies` counts distinct drawables drawn that way, `textureUnreadyFrames`
     * counts frames with any. `textureRefused*` counts the draws the guard kept back instead.
     */
    textureUnreadyDraws: 0,
    textureUnreadyBodies: 0,
    textureUnreadyFrames: 0,
    textureRefusedDraws: 0,
    textureRefusedBodies: 0,
    textureUploadRequests: 0,
    textureUploads: 0,
    /** Maps queued proactively at asset-parse time (the lane that runs ahead of admission). */
    texturePreuploads: 0,
    /** A refused texture draw that reached its fail-open deadline: the map never arrived. */
    textureFailOpen: 0,
    /** Worst presented frame: distinct drawables drawn with an unready map, and the longest run. */
    textureUnreadyWorstPerFrame: 0,
    textureUnreadyWorstFrames: 0,
    /** Capacity growth that reached a presented draw unproven. This is a reserve-sizing defect:
     * the draw fails open rather than blanking a visible hull while the defect is counted. */
    instancedCapacityDefects: 0,
    /** Presented instance draws that rewrote already-proven matrices (content, not admission). */
    instanceVersionUploads: 0,
    /** Ambient queued roots promoted to the urgent chain before their drain turn. */
    urgentUpgrades: 0,
    /** Requests that reached the TTL; every one retries or releases, never strands. */
    expiredRequests: 0,
    expiredRetries: 0,
    uploadRetries: 0,
    /** C2: residency-service frames the lean path skipped (nothing owed, no manifest miss). */
    leanServiceSkips: 0,
    delaySamples: 0,
    delayP50Ms: 0,
    delayP95Ms: 0,
    delayMaxMs: 0,
  };
  /** Bounded ledger: holder name x reason -> how many holds and how each ended. */
  const holdLedger = new Map();
  function ledgerRow(root, reason) {
    const name = String((root && root.name) || (root && root.parent && root.parent.name) || (root && root.type) || '?')
      .replace(/_?[0-9]+$/, '').slice(0, 48);
    const key = `${name}|${reason || '?'}`;
    let row = holdLedger.get(key);
    if (!row) {
      if (holdLedger.size >= HOLD_LEDGER_ROWS) return null;
      row = { holder: name, reason: reason || '?', instanced: !!(root && root.isInstancedMesh), holds: 0, released: 0, failOpen: 0, maxMs: 0 };
      holdLedger.set(key, row);
    }
    return row;
  }
  // VANISH-1: every presented-refusal / held-again episode is named by entity, drawable,
  // material, geometry and duration. The owner reported an attacked ship vanishing "when it
  // uses some kind of vfx"; a counter alone cannot say which drawable went away or why.
  const presentedEpisodes = [];
  const openEpisodeByObject = new WeakMap();
  const episodeCulprits = new Map();
  function entityIdentity(object) {
    let id = null; let kind = null;
    for (let node = object; node; node = node.parent) {
      const data = node.userData;
      if (!data) continue;
      if (id == null && data.presentationEntityId != null) id = data.presentationEntityId;
      if (kind == null && data.presentationEntityType != null) kind = data.presentationEntityType;
      if (id == null && data.entityId != null) id = data.entityId;
      if (kind == null && data.entityType != null) kind = data.entityType;
      if (id != null && kind != null) break;
    }
    return { id, kind };
  }
  function drawableName(object) {
    const raw = (object && (object.name || object.type)) || '?';
    return String(raw).replace(/_?[0-9]+$/, '').slice(0, 64);
  }
  function materialName(object) {
    const material = object && object.material;
    const first = Array.isArray(material) ? material[0] : material;
    const raw = (first && (first.name || first.type)) || (Array.isArray(material) && material.length > 1 ? `${material.length} materials` : '?');
    return String(raw || '?').slice(0, 64);
  }
  function geometryId(geometry) {
    if (!geometry) return null;
    return String(geometry.uuid || geometry.id || '?').slice(0, 40);
  }
  function episodeCulpritRow(record) {
    const key = `${record.kind || '?'}|${record.drawable}|${record.reason}|${record.addedAfterPresentation ? 'new' : 'self'}`;
    let row = episodeCulprits.get(key);
    if (!row) {
      if (episodeCulprits.size >= HOLD_LEDGER_ROWS) return null;
      row = { kind: record.kind || '?', drawable: record.drawable, reason: record.reason,
        addedAfterPresentation: record.addedAfterPresentation, episodes: 0, closed: 0,
        refusals: 0, framesTotal: 0, maxFrames: 0, hiddenEpisodes: 0 };
      episodeCulprits.set(key, row);
    }
    return row;
  }
  function notePresentedEpisode(object, rawReason, geometry, held) {
    if (disposed || !object) return null;
    if (!wasEverPresented(object)) return null;
    const key = REFUSAL_REASON_KEY[rawReason] || String(rawReason || 'other');
    let record = object.__sfEpisodeOpen === true ? openEpisodeByObject.get(object) : null;
    if (record) {
      record.refusals += 1;
      record.lastFrame = counters.frames;
      if (held === true) record.held = true;
      const row = episodeCulprits.get(`${record.kind || '?'}|${record.drawable}|${record.reason}|${record.addedAfterPresentation ? 'new' : 'self'}`);
      if (row) {
        row.refusals += 1;
        if (held === true && record.hiddenEpisodesCounted !== true) {
          record.hiddenEpisodesCounted = true;
          row.hiddenEpisodes += 1;
        }
      }
      return record;
    }
    const identity = entityIdentity(object);
    record = {
      entityId: identity.id,
      kind: identity.kind,
      drawable: drawableName(object),
      reason: key,
      rawReason: String(rawReason || ''),
      material: materialName(object),
      geometryId: geometryId(geometry || (object && object.geometry)),
      addedAfterPresentation: object.__sfPresentedOnce !== true,
      held: held === true,
      refusals: 1,
      openedFrame: counters.frames,
      lastFrame: counters.frames,
      frames: 0,
      ended: 'open',
      hiddenEpisodesCounted: held === true,
    };
    openEpisodeByObject.set(object, record);
    object.__sfEpisodeOpen = true;
    presentedEpisodes.push(record);
    if (presentedEpisodes.length > PRESENTED_EPISODE_ROWS) {
      const at = presentedEpisodes.findIndex((row) => row.ended !== 'open');
      presentedEpisodes.splice(at >= 0 ? at : 0, 1);
    }
    const row = episodeCulpritRow(record);
    if (row) {
      row.episodes += 1;
      row.refusals += 1;
      if (held === true) row.hiddenEpisodes += 1;
    }
    return record;
  }
  function closePresentedEpisode(object, ended) {
    if (!object || object.__sfEpisodeOpen !== true) return false;
    const record = openEpisodeByObject.get(object);
    if (!record) { object.__sfEpisodeOpen = false; return false; }
    openEpisodeByObject.delete(object);
    object.__sfEpisodeOpen = false;
    record.ended = ended || 'drawn';
    record.frames = Math.max(0, counters.frames - record.openedFrame);
    const row = episodeCulprits.get(`${record.kind || '?'}|${record.drawable}|${record.reason}|${record.addedAfterPresentation ? 'new' : 'self'}`);
    if (row) {
      row.closed += 1;
      row.framesTotal += record.frames;
      if (record.frames > row.maxFrames) row.maxFrames = record.frames;
    }
    return true;
  }
  let delayWrite = 0;
  let frameStartedAt = 0;
  let frameUploadBytes = 0;
  let lastDrainAt = -Infinity;

  function recordDelay(ms) {
    if (!(ms >= 0 && ms < 60000)) return;
    delaySamples[delayWrite] = ms;
    delayWrite = (delayWrite + 1) % DELAY_SAMPLES;
    if (counters.delaySamples < DELAY_SAMPLES) counters.delaySamples += 1;
    if (ms > counters.delayMaxMs) counters.delayMaxMs = ms;
  }

  function refreshDelayPercentiles() {
    const n = counters.delaySamples;
    if (n === 0) {
      counters.delayP50Ms = 0;
      counters.delayP95Ms = 0;
      return;
    }
    const sorted = Array.prototype.slice.call(delaySamples, 0, n).sort((a, b) => a - b);
    counters.delayP50Ms = Math.round(sorted[Math.min(n - 1, Math.ceil(n * 0.5) - 1)] * 10) / 10;
    counters.delayP95Ms = Math.round(sorted[Math.min(n - 1, Math.ceil(n * 0.95) - 1)] * 10) / 10;
    counters.delayMaxMs = Math.round(sorted[n - 1] * 10) / 10;
  }

  /** Start a presented frame: reset the per-frame inline upload wallet. */
  function beginFrame(atMs = clock(), textureCensusActive = true) {
    if (disposed) return;
    counters.frames += 1;
    frameStartedAt = atMs;
    frameUploadBytes = 0;
    // TEXTURE-LATE-1: close the previous presented frame's texture census before this one
    // starts. A frame with no fault breaks the run of frames that carried one. The census is
    // armed only for flight frames: menus and the loading shell are not the reference picture
    // the gate scores (the presented draw still refuses unready maps there).
    if (!textureFrameMarked) textureFrameRun = 0;
    textureFrameMarked = false;
    textureFrameBodies.clear();
    textureFrameCensusActive = textureCensusActive === true;
    // Cheap liveness passes: a hold past its deadline, or one whose census turned
    // resident, is released before this frame submits anything.
    expireHoldDeadlines(atMs);
    sweepResidentHolds(RESIDENCY_RESIDENT_SWEEP_PER_FRAME);
  }

  /**
   * May this drawable be submitted? Called once per draw from the presented draw guard.
   * Returns true when the geometry is resident (proof), or when its first upload is small
   * enough to pay inside this frame's wallet. Returns false when it must wait.
   */
  function admitGeometry(object, geometry) {
    if (!geometry || !object) return true;
    if (disposed) return true;
    counters.draws += 1;
    // No off-screen driver configured (test/bare owners): fail open to the pre-E6 inline
    // path rather than refuse a draw the manager cannot ever resolve.
    if (!requestRoots) {
      object.__sfResidencyPendingGeometry = geometry;
      counters.admittedFailOpen += 1;
      return true;
    }
    // Bounded fail-open: the retry policy released this hold because its needs could not be
    // met; let its next draw upload inline rather than hold it invisible again.
    if (object.__sfResidencyFailOpen === true) {
      object.__sfResidencyFailOpen = false;
      if (object.userData) object.userData.sfResidencyFailOpen = false;
      object.__sfResidencyPendingGeometry = geometry;
      counters.admittedFailOpen += 1;
      return true;
    }
    // BatchedMesh owns its own draw list and residency; never second-guess it here.
    if (object.isBatchedMesh === true) return true;
    if (geometryGpuResident(geometry)) {
      // Three uploads instanceMatrix at bind. A capacity that grew beyond the proven upload
      // is unready even when the shared vertex geometry is stamped. Protected roots skip the
      // hold: a protected body is never blanked by the measurement lane. Most resident draws
      // have no pending instance upload, so only walk their ancestors when a hold is possible.
      const instanceReason = instanceDrawHoldReason(object);
      if (instanceReason && !isResidencyProtected(object)) {
        // VANISH-1: an instance buffer that grew under a body already on screen must not
        // blank that body. Admit it and let this draw upload the buffer (the same one-shot
        // admission the capacity-defect path already uses); a never-presented pool keeps the
        // off-screen hold and arrives whole.
        if (instanceReason === 'instanced-capacity'
            || (object.__sfPresentedOnce === true && presentedHoldReport !== true)) {
          if (instanceReason === 'instanced-capacity') counters.instancedCapacityDefects += 1;
          else counters.presentedUnreadyAdmits += 1;
          notePresentedEpisode(object, instanceReason, geometry, false);
          object.__sfResidencyPendingGeometry = geometry;
          counters.admittedFailOpen += 1;
          return true;
        }
        object.__sfResidencyRefusalReason = instanceReason;
        counters.instancedGrowthHolds += 1;
        counters.heldDraws += 1;
        holdRoot(rootOf(object), instanceReason, geometry, true);
        return false;
      }
      counters.admittedResident += 1;
      raiseHeldRoot(object);
      return true;
    }
    // The player, forceRender and neverCull roots are never hidden by this lane. They upload
    // inline/fail-open instead, and a stale hold (from before the latch was known) is cleared.
    if (isResidencyProtected(object)) {
      // Admit inline rather than hide: protected roots must never be blanked by residency.
      if (isHeld(object)) releaseRoot(object);
      object.__sfResidencyPendingGeometry = geometry;
      counters.admittedProtectedInline += 1;
      return true;
    }
    const bytes = residencyGeometryBytes(geometry);
    // Admitted, not yet spent: the wallet is charged by noteDrawn after the draw actually
    // uploads. A draw refused later in the guard therefore cannot starve ready effects.
    if (bytes <= RESIDENCY_INLINE_UPLOAD_BYTES
        && frameUploadBytes + bytes <= RESIDENCY_FRAME_UPLOAD_BYTES) {
      counters.admittedInline += 1;
      // The draw that follows uploads the buffers; noteDrawn stamps the proof.
      object.__sfResidencyPendingGeometry = geometry;
      return true;
    }
    // VANISH-1: a drawable that has itself been on screen is never hidden again because a
    // variant it needs is not resident. It keeps drawing and uploads this draw; the episode
    // is named (and the gate scores it) so the warm path is fixed at the cause.
    if (object.__sfPresentedOnce === true && presentedHoldReport !== true) {
      counters.presentedUnreadyAdmits += 1;
      notePresentedEpisode(object, 'geometry-not-resident', geometry, false);
      object.__sfResidencyPendingGeometry = geometry;
      return true;
    }
    counters.heldDraws += 1;
    object.__sfResidencyRefusalReason = 'geometry-not-resident';
    holdRoot(rootOf(object), 'over-budget', geometry);
    return false;
  }

  /** Mark this drawable and its ancestors below the scene shared by unrelated bodies. */
  function markPresented(object) {
    for (let node = object; node; node = node.parent) {
      if (node.__sfPresentedOnce === true || node.isScene === true) break;
      node.__sfPresentedOnce = true;
    }
  }

  /** After a successful draw: the buffers are on the GPU, so record the proof. */
  function noteDrawn(object, geometry, material = null) {
    if (disposed || !object || !geometry) return false;
    // A depth/distance draw uploads only the attributes that material binds; proving
    // residency there would let the colour pass upload the rest inside the frame.
    const type = material && material.type;
    if (type && /Depth|Distance/.test(String(type))) return false;
    if (object.__sfResidencyFailOpen === true) object.__sfResidencyFailOpen = false;
    if (object.userData) object.userData.sfResidencyFailOpen = false;
    const pending = object.__sfResidencyPendingGeometry;
    if (pending === geometry) {
      object.__sfResidencyPendingGeometry = null;
      // Charge the inline wallet only for the draw that actually happened.
      frameUploadBytes += residencyGeometryBytes(geometry);
    }
    // A new presentation ends the current refusal episode: a later refusal is a new blink.
    markPresented(object);
    if (object.__sfRefusedFrame === counters.frames) object.__sfRefusedFrame = -1;
    closePresentedEpisode(object, 'drawn');
    if (object.__sfPresentedRefusalCounted === true) object.__sfPresentedRefusalCounted = false;
    if (object.userData && object.userData.sfResidencyVisibleUnreadyCounted === true) {
      object.userData.sfResidencyVisibleUnreadyCounted = false;
    }
    if (object.isInstancedMesh === true) {
      const version = Number(object.instanceMatrix && object.instanceMatrix.version) || 0;
      const proven = Number(object.__sfInstanceResidentVersion);
      if (Number.isFinite(proven) && version > proven) counters.instanceVersionUploads += 1;
      stampInstanceResidency(object);
    }
    if (geometryGpuResident(geometry)) return false;
    // Only a geometry this manager allowed inline may be stamped by its own draw; a
    // draw that reached the guard through an exempt route still uploaded, so the stamp
    // remains honest either way.
    stampGeometryGpuResident(geometry);
    return true;
  }

  /**
   * Honest draw-point counter for a refused presentation. `presented` is derived from the drawable
   * itself (`__sfPresentedOnce`, including an ancestor) — never a caller constant. Raw refusals are
   * counted per draw and per path; `visibleUnreadyDraws`/`presentedRefusedEntities` are deduped per
   * drawable until it is presented again.
   */
  function noteRefusedDraw(object, reason = 'geometry-not-resident') {
    if (disposed || !object) return false;
    object.__sfRefusedFrame = counters.frames;
    object.__sfResidencyRefusalReason = reason;
    counters.refusedDraws += 1;
    const key = REFUSAL_REASON_KEY[reason] || 'other';
    counters.refusedByReason[key] = (counters.refusedByReason[key] || 0) + 1;
    if (key === 'submitPipelines' || key === 'submitGeometry' || key === 'submitAuthored') {
      counters.refusedByReason.submit = (counters.refusedByReason.submit || 0) + 1;
    }
    if (wasEverPresented(object)) {
      counters.presentedRefusedDraws += 1;
      notePresentedEpisode(object, reason, object.geometry, false);
      if (object.__sfPresentedRefusalCounted !== true) {
        object.__sfPresentedRefusalCounted = true;
        counters.visibleUnreadyDraws += 1;
      }
    }
    // The draw was refused after its inline grant but before it uploaded: refund the
    // admission so the frame wallet is not spent on a draw that never happened.
    if (object.__sfResidencyPendingGeometry) {
      object.__sfResidencyPendingGeometry = null;
      if (counters.admittedInline > 0) counters.admittedInline -= 1;
    }
    return true;
  }

  // TEXTURE-LATE-1: a material map that cannot be sampled yet is the same refusal class as a
  // geometry miss, with one difference — the pixels may simply not exist on this machine yet.
  // Uploads run on two lanes off the presented frame:
  //   * proactive: the moment a decoded asset's materials exist, its maps join a drip queue and
  //     a few upload per tick. By the time the body asks for admission its pixels are already on
  //     the GPU, so the draw-ready check only confirms (a shipped streamer's order of work);
  //   * on demand: a presented draw that still finds a cold map queues that exact texture now.
  // The draw refuses until the proof lands and fails open after its own deadline, so a map that
  // never decodes cannot keep a body invisible.
  const textureDrawnBodies = new WeakSet();
  const textureRefusedBodies = new WeakSet();
  const textureFaultRows = new Map();
  // The texture version whose upload was queued or proven. A `needsUpdate` bump (a replacement
  // map, a context restore) makes the entry stale and the texture queueable again; a proven,
  // unchanged upload is never re-queued.
  const textureQueuedVersion = new WeakMap();
  // A texture whose pixels never arrived must not be re-attempted every frame (three warns per
  // call); retries back off to roughly twice a second until the map decodes or the draw fails open.
  const textureUploadRetry = new WeakMap();
  const TEXTURE_UPLOAD_RETRY_MS = 400;
  let textureFrameMarked = false;
  const textureFrameBodies = new Set();
  let textureFrameRun = 0;
  let textureFrameCensusActive = true;
  let textureRequestBatch = [];
  let textureRequestScheduled = false;
  let texturePreupload = [];
  let texturePreuploadInFlight = false;

  function forgetTextureUpload(texture) {
    if (texture && textureQueuedVersion.get(texture) === texture.version) {
      textureQueuedVersion.delete(texture);
    }
    if (texture) {
      textureUploadRetry.set(texture, { version: texture.version, at: clock() + TEXTURE_UPLOAD_RETRY_MS });
    }
  }

  function texturePixelsExist(texture) {
    if (!texture) return false;
    if (texture.isCompressedTexture === true) {
      return Array.isArray(texture.mipmaps) && texture.mipmaps.length > 0;
    }
    return !!texture.image && texture.image.complete !== false;
  }

  function textureUploadQueueable(texture) {
    if (!texture || texture.isTexture !== true) return false;
    if (textureQueuedVersion.get(texture) === texture.version) return false;
    if (isTextureResident && isTextureResident(texture)) return false;
    const retry = textureUploadRetry.get(texture);
    return !(retry && retry.version === texture.version && retry.at > clock());
  }

  /** Whether a finished pass actually put this texture on the GPU. */
  function textureUploadProven(texture) {
    if (isTextureResident) {
      try { return isTextureResident(texture) === true; } catch (_) { return false; }
    }
    return texturePixelsExist(texture);
  }

  function noteTextureUploaded(batch) {
    counters.textureUploads += batch.length;
    for (let i = 0; i < batch.length; i++) {
      const texture = batch[i];
      // A pass over a map whose pixels never arrived is not a proof: the next fault (or a
      // preupload of the same asset) retries after the backoff instead of being deduped away.
      if (textureUploadProven(texture)) {
        textureQueuedVersion.set(texture, texture.version);
        textureUploadRetry.delete(texture);
      } else {
        forgetTextureUpload(texture);
      }
    }
  }

  function noteTextureUploadFailed(batch) {
    // A failed pass must be retryable: the guard's next fault re-queues the same version.
    for (let i = 0; i < batch.length; i++) forgetTextureUpload(batch[i]);
  }

  /** Queue exact textures for one off-frame upload pass (batched: one pass per frame burst). */
  function queueTextureUpload(texture) {
    if (!requestTextures || !texture || texture.isTexture !== true) return false;
    // A refused draw outranks the drip: move its map to the front of the urgent batch even if
    // the proactive lane already queued it, so a body on the glass never waits behind a warm.
    const preuploadIndex = texturePreupload.indexOf(texture);
    if (preuploadIndex >= 0) texturePreupload.splice(preuploadIndex, 1);
    if (preuploadIndex < 0 && !textureUploadQueueable(texture)) return false;
    textureQueuedVersion.set(texture, texture.version);
    textureRequestBatch.push(texture);
    counters.textureUploadRequests += 1;
    if (textureRequestScheduled) return true;
    textureRequestScheduled = true;
    Promise.resolve().then(() => {
      textureRequestScheduled = false;
      const batch = textureRequestBatch;
      textureRequestBatch = [];
      if (!batch.length) return undefined;
      return Promise.resolve(requestTextures(batch, { urgent: true }))
        .then(() => noteTextureUploaded(batch), () => noteTextureUploadFailed(batch))
        .finally(() => {
          // The drip paused while an urgent pass owned the lane; hand it its next tick.
          if (texturePreupload.length > 0 && typeof onTextureRequest === 'function') {
            try { onTextureRequest(); } catch (_) { /* next tick retries */ }
          }
        });
    });
    return true;
  }

  /**
   * Proactive lane: enqueue decoded render-package/source-GLB maps before any body asks for
   * them. Time-sliced by the renderer (`drainTexturePreuploads`); duplicates and textures whose
   * current version is already queued or proven are dropped.
   */
  function preuploadTextures(textures) {
    if (disposed || !requestTextures || !Array.isArray(textures)) return 0;
    let added = 0;
    for (let i = 0; i < textures.length; i++) {
      const texture = textures[i];
      if (!texture || texture.isTexture !== true) continue;
      if (!textureUploadQueueable(texture)) continue;
      textureQueuedVersion.set(texture, texture.version);
      texturePreupload.push(texture);
      added += 1;
    }
    if (added > 0) {
      counters.texturePreuploads += added;
      if (!texturePreuploadInFlight && typeof onTextureRequest === 'function') {
        try { onTextureRequest(); } catch (_) { /* a scheduler error must not lose the queue */ }
      }
    }
    return added;
  }

  /**
   * Upload one small batch from the proactive queue. Returns true when a pass was started (the
   * caller schedules the next tick; the pass itself spans a presented frame).
   */
  function drainTexturePreuploads(maxTextures = 2) {
    if (disposed || !requestTextures || texturePreuploadInFlight) return false;
    const max = Math.max(1, Math.floor(Number(maxTextures)) || 1);
    // A texture the guard also refused meanwhile waits on the immediate lane instead.
    if (textureRequestBatch.length > 0) return false;
    const batch = [];
    while (texturePreupload.length > 0 && batch.length < max) {
      const texture = texturePreupload.shift();
      if (!texture || textureQueuedVersion.get(texture) !== texture.version) continue;
      batch.push(texture);
    }
    if (!batch.length) return false;
    texturePreuploadInFlight = true;
    Promise.resolve(requestTextures(batch, { urgent: false }))
      .then(() => noteTextureUploaded(batch), () => noteTextureUploadFailed(batch))
      .finally(() => {
        texturePreuploadInFlight = false;
        if (texturePreupload.length > 0 && typeof onTextureRequest === 'function') {
          try { onTextureRequest(); } catch (_) { /* next tick retries */ }
        }
      });
    return true;
  }

  function hasTexturePreuploads() {
    return texturePreupload.length > 0 || texturePreuploadInFlight;
  }

  /**
   * C2: whether this manager still owes the frame anything: queued or in-flight uploads, a held
   * drawable waiting on its stamp, or texture preuploads. The lean residency service runs its
   * frame task only while this (or a manifest miss) is true; see leanResidencyServiceDue.
   */
  function serviceOwed() {
    if (disposed) return false;
    return hasOutstandingWork() || heldRoots.size > 0 || hasTexturePreuploads();
  }

  /** C2: count a residency-service frame the lean path skipped (census only). */
  function noteLeanServiceSkip() {
    counters.leanServiceSkips += 1;
  }

  function noteTextureFault(object, material, fault, options = {}) {
    if (disposed || !fault) return false;
    const requestUpload = options.request !== false;
    const drawn = options.drawn === true;
    // The upload lane is asked for a refused draw even outside the flight census: the title
    // and menus must not draw an untextured body either, and the queue work is identical.
    const texture = fault.texture;
    if (requestUpload) queueTextureUpload(texture);
    if (!textureFrameCensusActive) return true;
    if (drawn) {
      counters.textureUnreadyDraws += 1;
      if (object && !textureDrawnBodies.has(object)) {
        textureDrawnBodies.add(object);
        counters.textureUnreadyBodies += 1;
      }
      if (!textureFrameMarked) {
        textureFrameMarked = true;
        counters.textureUnreadyFrames += 1;
        textureFrameRun += 1;
        if (textureFrameRun > counters.textureUnreadyWorstFrames) {
          counters.textureUnreadyWorstFrames = textureFrameRun;
        }
      }
      if (object && !textureFrameBodies.has(object)) {
        textureFrameBodies.add(object);
        if (textureFrameBodies.size > counters.textureUnreadyWorstPerFrame) {
          counters.textureUnreadyWorstPerFrame = textureFrameBodies.size;
        }
      }
    } else {
      counters.textureRefusedDraws += 1;
      if (object && !textureRefusedBodies.has(object)) {
        textureRefusedBodies.add(object);
        counters.textureRefusedBodies += 1;
      }
    }
    if (textureFaultRows.size < 32) {
      let root = object;
      while (root && root.parent) root = root.parent;
      const rootName = String((root && root.name) || (object && object.name) || '?').slice(0, 48);
      const materialName = String((material && (material.name || material.type)) || '?').slice(0, 48);
      const key = `${rootName}|${materialName}|${fault.slot}|${fault.reason}`;
      const row = textureFaultRows.get(key) || { root: rootName, material: materialName, slot: fault.slot, reason: fault.reason, drawn: 0, refused: 0 };
      if (drawn) row.drawn += 1; else row.refused += 1;
      textureFaultRows.set(key, row);
    }
    return true;
  }

  function noteTextureFailOpen() {
    counters.textureFailOpen += 1;
  }

  function rootOf(object) {
    // Drawable granularity, deliberately: a single unresident leaf (a late-mounted part, a
    // tether, a prop) must not blank the whole hull that carries it. The drawable itself is
    // what is held, and it is what the upload driver is handed.
    return object || null;
  }

  /** Whether this drawable or an ancestor below the shared scene has been presented. */
  function wasEverPresented(object) {
    for (let node = object; node && node.isScene !== true; node = node.parent) {
      if (node.__sfPresentedOnce === true) return true;
    }
    return false;
  }

  function trackHold(root) {
    if (heldRoots.has(root)) return;
    heldRoots.add(root);
    heldOrder.push(root);
  }

  function untrackHold(root) {
    if (!heldRoots.delete(root)) return;
    const index = heldOrder.indexOf(root);
    if (index >= 0) {
      heldOrder[index] = heldOrder[heldOrder.length - 1];
      heldOrder.pop();
      if (heldSweepCursor >= heldOrder.length) heldSweepCursor = 0;
    }
  }

  /** Bounded liveness backstop: release a hold older than its last-refusal deadline. */
  function expireHoldDeadlines(now) {
    if (heldRoots.size === 0) return 0;
    let expired = 0;
    for (const root of heldRoots) {
      if (!isHeld(root)) continue;
      const deadline = Number(root.userData && root.userData.sfResidencyHoldDeadline);
      if (Number.isFinite(deadline) && now >= deadline && failOpenRoot(root)) expired += 1;
    }
    return expired;
  }

  /**
   * Release a hold the moment its subtree reports resident instead of waiting for the
   * queue turn that would prove it. Bounded per pass: the census walks subtrees.
   */
  function sweepResidentHolds(limit) {
    if (!hasUnresident || heldOrder.length === 0) return 0;
    let checked = 0;
    let released = 0;
    while (checked < limit && heldOrder.length > 0) {
      if (heldSweepCursor >= heldOrder.length) heldSweepCursor = 0;
      const root = heldOrder[heldSweepCursor];
      checked += 1;
      if (!isHeld(root)) {
        untrackHold(root);
        continue;
      }
      let pending = true;
      try { pending = hasUnresident(root) === true; } catch (_) { pending = true; }
      if (!pending) {
        releaseRoot(root);
        released += 1;
        continue;
      }
      heldSweepCursor = (heldSweepCursor + 1) % heldOrder.length;
    }
    return released;
  }

  /** Hold one drawable invisible until its geometry is resident, and queue the upload. */
  function holdRoot(root, reason = 'geometry', geometry = null, urgent = false) {
    if (disposed || !root || !root.userData) return false;
    // A protected root (player/forceRender/neverCull) is never hidden by this lane. A stale
    // hold from before the latch was known is cleared; the next draw admits it inline.
    if (isResidencyProtected(root)) {
      counters.protectedHoldRefusals += 1;
      if (isHeld(root)) releaseRoot(root);
      return false;
    }
    // VANISH-1: a body that has itself been presented is never hidden again because
    // something new on it is not ready. Only its unready child (a drawable with no
    // presentation of its own) is held; the parent keeps drawing.
    if (root.__sfPresentedOnce === true && presentedHoldReport !== true) {
      counters.presentedHoldRefusals += 1;
      if (isHeld(root)) releaseRoot(root);
      notePresentedEpisode(root, reason, geometry, false);
      root.userData.sfResidencyFailOpen = true;
      root.__sfResidencyFailOpen = true;
      return false;
    }
    const data = root.userData;
    const wasPresented = wasEverPresented(root);
    if (data[RESIDENCY_HELD] === true) {
      // Already held: the hold is the state, but a dropped request (upload error, full
      // queue, TTL expiry) must not strand it invisible. The next refused draw re-queues.
      // The deadline is stamped ONCE at the first hold and never renewed: renewal let a
      // redrawn protected/on-glass root ride the watchdog until the driver finished.
      requestUpload(root, reason, urgent || wasPresented || reason === 'over-budget');
      return false;
    }
    data[RESIDENCY_HELD] = true;
    data.sfResidencyHeldAt = clock();
    data.sfResidencyHoldDeadline = data.sfResidencyHeldAt + RESIDENCY_HOLD_DEADLINE_MS;
    data.sfResidencyHeldReason = reason;
    data.sfResidencyGeometry = geometry || root.geometry || null;
    data.sfResidencyUploadAttempts = 0;
    data.sfResidencyExpiredRetries = 0;
    data.sfResidencyRetryAt = 0;
    data.sfResidencyFailOpen = false;
    root.__sfResidencyFailOpen = false;
    trackHold(root);
    // Fail closed: a drawable without resident geometry is not submitted at all. The
    // prior visibility is remembered so the release restores the authored state instead
    // of forcing a hidden child on screen.
    data.sfResidencyPriorVisible = root.visible !== false;
    if (wasPresented) {
      // The ancestor is on screen and this drawable is new under it: hold only the new
      // child (the body keeps drawing). Named as a presentation-refusal episode, never as
      // a body that blinked out of a picture it was already part of.
      notePresentedEpisode(root, reason, geometry, true);
      if (presentedHoldReport === true && data.sfResidencyVisibleUnreadyCounted !== true) {
        // Report mode only: the pre-fix rule blanked a drawable whose ancestor had drawn
        // (including a late child, which the old counter also called a blink).
        data.sfResidencyVisibleUnreadyCounted = true;
        counters.visibleUnready += 1;
      }
    } else {
      // Held before its first presentation — the residency lane got there first.
      counters.preAdmittedHolds += 1;
    }
    root.visible = false;
    counters.heldRoots += 1;
    const ledger = ledgerRow(root, reason);
    if (ledger) ledger.holds += 1;
    // On-glass drawables and deadline-urgent binds are urgent; a bind-time hold of a body
    // that has not been shown and is not approaching is not.
    requestUpload(root, reason, urgent || wasPresented || reason === 'over-budget');
    return true;
  }

  /** The stamp landed: release the hold and record how long the body waited. */
  function releaseRoot(root) {
    if (!root || !root.userData) return false;
    heldUnqueued.delete(root);
    pendingSet.delete(root);
    const pendingIndex = pendingRoots.indexOf(root);
    if (pendingIndex >= 0) pendingRoots.splice(pendingIndex, 1);
    untrackHold(root);
    const data = root.userData;
    if (data[RESIDENCY_HELD] !== true) return false;
    data[RESIDENCY_HELD] = false;
    data.sfResidencyHoldDeadline = 0;
    const heldAt = Number(data.sfResidencyHeldAt);
    if (Number.isFinite(heldAt)) recordDelay(clock() - heldAt);
    const ledger = ledgerRow(root, data.sfResidencyHeldReason);
    if (ledger) {
      if (data.sfResidencyFailOpen === true) ledger.failOpen += 1; else ledger.released += 1;
      const waited = Number.isFinite(heldAt) && heldAt > 0 ? clock() - heldAt : 0;
      if (waited > ledger.maxMs) ledger.maxMs = Math.round(waited);
    }
    data.sfResidencyHeldAt = 0;
    data.sfResidencyHeldReason = null;
    root.visible = data.sfResidencyPriorVisible !== false;
    data.sfResidencyPriorVisible = null;
    counters.releasedRoots += 1;
    return true;
  }

  /** The entire bound mesh is leaving, including independently held child drawables. */
  function cancelRoot(root) {
    if (!root || disposed) return false;
    const held = isHeld(root);
    if (typeof root.traverse === 'function') root.traverse(cancelBindingNode);
    else cancelBindingNode(root);
    return held;
  }

  function cancelBindingNode(node) {
    // A previous upload may still complete, but its old token no longer owns this drawable.
    inFlight.delete(node);
    if (pendingSet.has(node) || heldUnqueued.has(node) || heldRoots.has(node) || isHeld(node)) {
      releaseRoot(node);
    }
    const data = node.userData;
    if (data) {
      data.sfResidencyRequestedAt = 0;
      data.sfResidencyRetryAt = 0;
      data.sfResidencyUnqueuedAt = 0;
      data.sfResidencyUrgent = false;
      data.sfResidencyGeometry = null;
      data.sfResidencyFailOpen = false;
      data.sfResidencyVisibleUnreadyCounted = false;
      data.sfResidencyProtected = false;
    }
    // The next binding cannot borrow old draw approval or material fallback. The geometry
    // and instance-buffer proofs stay: those GPU resources can outlive this logical owner.
    node.__sfPresentedOnce = false;
    node.__sfPresentedMaterial = null;
    node.__sfPresentedMaterialGeometry = null;
    node.__sfPresentedGroupMaterials = null;
    node.__sfResidencyFailOpen = false;
    node.__sfResidencyPendingGeometry = null;
    node.__sfResidencyRefusalReason = null;
    node.__sfPresentedRefusalCounted = false;
    node.__sfResidencyProtected = false;
    // A lean draw proof (leanDrawProof.js) covers the old binding's presented bookkeeping too;
    // the next binding proves itself again.
    clearLeanProof(node);
    closePresentedEpisode(node, 'cancel');
  }

  /** A resident drawable that was held on its own is released on its first admitted draw. */
  function raiseHeldRoot(object) {
    // Only a hold placed on this exact drawable is cleared here. An ancestor (bind-time root)
    // hold must wait for the whole subtree: releasing it on one leaf's proof would show the
    // hull with its other leaves still missing.
    if (object && object.userData && object.userData[RESIDENCY_HELD] === true) {
      releaseRoot(object);
    }
  }

  function requestUpload(root, reason = 'geometry', urgent = false) {
    if (disposed || !root) return false;
    const data = root.userData || (root.userData = {});
    // Urgency is a property of the root, not of the request that happened to create it.
    // An ambient hold that comes onto the glass must upgrade before the dedupe return.
    const upgrade = urgent === true && data.sfResidencyUrgent !== true;
    if (urgent === true) data.sfResidencyUrgent = true;
    else if (data.sfResidencyUrgent === undefined) data.sfResidencyUrgent = false;
    if (pendingSet.has(root) || inFlight.has(root)) {
      if (upgrade && pendingSet.has(root) && !inFlight.has(root)) {
        const index = pendingRoots.indexOf(root);
        if (index > 0) {
          pendingRoots.splice(index, 1);
          pendingRoots.unshift(root);
        }
        counters.urgentUpgrades += 1;
      }
      return false;
    }
    if (pendingRoots.length >= RESIDENCY_MAX_PENDING) {
      // The queue is the safety net, not the state: keep the hold and remember it so the
      // next drain with free space re-admits it. Never drop the only path to visibility.
      if (!heldUnqueued.has(root)) {
        heldUnqueued.add(root);
        data.sfResidencyUnqueuedAt = clock();
      }
      if (onRequest) {
        try { onRequest(root); } catch (_) { /* scheduling is best-effort */ }
      }
      return false;
    }
    data.sfResidencyRequestedAt = clock();
    data.sfResidencyReason = reason;
    data.sfResidencyRetryAt = 0;
    pendingSet.add(root);
    // A drawable the camera is already trying to draw jumps the queue: its absence is on
    // screen, unlike the runway/backlog roots that were requested while still off-glass.
    if (data.sfResidencyUrgent === true) pendingRoots.unshift(root);
    else pendingRoots.push(root);
    counters.uploadRequests += 1;
    if (onRequest) {
      try { onRequest(root); } catch (_) { /* scheduling is best-effort */ }
    }
    return true;
  }

  function isHeld(root) {
    return !!(root && root.userData && root.userData[RESIDENCY_HELD] === true);
  }

  function pendingCount() {
    // In-flight roots released by the bounded deadline (or unbound) are upload work, not a
    // held drawable: they must not report as pending visibility.
    let count = pendingRoots.length + heldUnqueued.size;
    for (const root of inFlight.keys()) {
      if (isHeld(root)) count += 1;
    }
    return count;
  }

  /** In-flight uploads that no longer hold a drawable (a released/given-up request). */
  function ghostedInFlightCount() {
    let count = 0;
    for (const root of inFlight.keys()) if (!isHeld(root)) count += 1;
    return count;
  }

  /**
   * Whether the manager still owes upload work even if no drawable is held (a ghosted in-flight
   * promise waiting for the watchdog). The renderer drain timer must keep running until this is
   * false, or the watchdog is unreachable and a ghost pins the queue after the last hold.
   */
  function hasOutstandingWork() {
    return pendingRoots.length > 0 || heldUnqueued.size > 0 || inFlight.size > 0;
  }

  /** Whether the root still has unuploaded geometry (nil driver treats every hold as pending). */
  function stillPending(root) {
    if (!root) return false;
    // The manager only queues roots it holds. An external release (unbind, dispose,
    // fail-open) ends the request even if the geometry is still unstamped.
    if (!isHeld(root)) return false;
    if (hasUnresident) {
      try { return hasUnresident(root) === true; } catch (_) { return true; }
    }
    if (instanceDrawHoldReason(root)) return true;
    const geometry = (root.userData && root.userData.sfResidencyGeometry) || root.geometry;
    if (geometry) return !geometryGpuResident(geometry);
    return isHeld(root);
  }

  /**
   * Release a hold because the bounded retry policy ran out. The one-shot bypass lets the
   * next presented draw upload inline, so releasing does not immediately re-hold the body.
   */
  function failOpenRoot(root) {
    if (!root || !root.userData) return false;
    root.userData.sfResidencyFailOpen = true;
    root.__sfResidencyFailOpen = true;
    counters.failOpenReleases += 1;
    releaseRoot(root);
    return true;
  }

  function retryDelayMs(attempts) {
    return Math.min(RESIDENCY_RETRY_MAX_MS, RESIDENCY_RETRY_BASE_MS * (2 ** Math.max(0, attempts - 1)));
  }

  function settleRoot(root, startedAt, error, batchToken) {
    if (inFlight.get(root) !== batchToken) return;
    inFlight.delete(root);
    counters.uploadRuns += 1;
    const spent = clock() - startedAt;
    counters.uploadMsTotal += spent;
    if (spent > counters.uploadMsMax) counters.uploadMsMax = spent;
    if (error) {
      counters.uploadFailures += 1;
      if (onError) {
        try { onError('residency upload failed', error); } catch (_) { /* reported once */ }
      }
      pendingSet.delete(root);
      if (!root || !root.userData) return;
      // The stamp may have landed through another lane before the driver rejected; release
      // instead of retrying a drawable that no longer needs the hold.
      if (!stillPending(root)) {
        releaseRoot(root);
        return;
      }
      const data = root.userData;
      const attempts = (Number(data.sfResidencyUploadAttempts) || 0) + 1;
      data.sfResidencyUploadAttempts = attempts;
      if (!isHeld(root) || attempts >= RESIDENCY_UPLOAD_ATTEMPTS || disposed) {
        // A failed upload must not hide the body forever: fail open after the bounded window.
        failOpenRoot(root);
        return;
      }
      const at = clock();
      data.sfResidencyRetryAt = at + retryDelayMs(attempts);
      data.sfResidencyRequestedAt = at;
      counters.uploadRetries += 1;
      pendingSet.add(root);
      if (data.sfResidencyUrgent === true) pendingRoots.unshift(root);
      else pendingRoots.push(root);
      return;
    }
    if (root && root.isInstancedMesh === true) {
      // The batch uploaded this object's instance attributes: pin the proof before the
      // growth latch is consulted again. Capacity (not live count) is what the buffer covers.
      stampInstanceResidency(root);
    }
    if (stillPending(root)) {
      // The driver prepared a batch, but this root still holds unuploaded geometry
      // (a late child mount). Put it back on the queue; it is not visible yet.
      if (pendingSet.has(root) && !pendingRoots.includes(root)) {
        const data = root.userData || (root.userData = {});
        data.sfResidencyRequestedAt = clock();
        data.sfResidencyRetryAt = 0;
        data.sfResidencyUploadAttempts = 0;
        if (data.sfResidencyUrgent === true) pendingRoots.unshift(root);
        else pendingRoots.push(root);
      }
      return;
    }
    pendingSet.delete(root);
    releaseRoot(root);
  }

  /** Drop resident/released requests and apply the TTL retry-or-release policy. */
  function prunePending(now) {
    // Head cleanup stays a single census read per drain: a root that became resident
    // through another lane (live geometry admission) is dropped before batching.
    while (pendingRoots.length > 0 && !stillPending(pendingRoots[0])) {
      const head = pendingRoots.shift();
      pendingSet.delete(head);
      releaseRoot(head);
    }
    // TTL is a timestamp read per row; only an expired row pays the subtree census.
    for (let i = 0; i < pendingRoots.length;) {
      const root = pendingRoots[i];
      const requestedAt = Number(root && root.userData && root.userData.sfResidencyRequestedAt);
      if (!(Number.isFinite(requestedAt) && (now - requestedAt) > RESIDENCY_REQUEST_TTL_MS)) {
        i += 1;
        continue;
      }
      counters.expiredRequests += 1;
      if (!stillPending(root)) {
        pendingRoots.splice(i, 1);
        releaseRoot(root);
        continue;
      }
      const data = root.userData || (root.userData = {});
      // Detached or no longer held: nothing to wait for, so release (a no-op for a root
      // that another lane already admitted).
      if (!isHeld(root) || !root.parent) {
        pendingRoots.splice(i, 1);
        releaseRoot(root);
        continue;
      }
      const retries = Number(data.sfResidencyExpiredRetries) || 0;
      if (retries >= RESIDENCY_REQUEST_RETRIES) {
        // The request outlived its retry window while still attached and held: fail open.
        pendingRoots.splice(i, 1);
        failOpenRoot(root);
        continue;
      }
      data.sfResidencyExpiredRetries = retries + 1;
      data.sfResidencyRequestedAt = now;
      data.sfResidencyRetryAt = 0;
      counters.expiredRetries += 1;
      i += 1;
    }
  }

  /** Re-admit held roots that spilled off the capped queue once space is free. */
  function admitHeldUnqueued() {
    if (heldUnqueued.size === 0) return 0;
    const now = clock();
    let admitted = 0;
    for (const root of Array.from(heldUnqueued)) {
      if (pendingRoots.length >= RESIDENCY_MAX_PENDING) break;
      heldUnqueued.delete(root);
      if (!root || !root.userData) continue;
      if (pendingSet.has(root) || inFlight.has(root)) continue;
      if (!isHeld(root)) { releaseRoot(root); continue; }
      const data = root.userData;
      const unqueuedAt = Number(data.sfResidencyUnqueuedAt);
      if (!root.parent) {
        // Detached while it waited: no draw can need it. A later remount re-holds it.
        releaseRoot(root);
        continue;
      }
      if (Number.isFinite(unqueuedAt) && (now - unqueuedAt) > RESIDENCY_REQUEST_TTL_MS) {
        counters.expiredRequests += 1;
        failOpenRoot(root);
        continue;
      }
      data.sfResidencyRequestedAt = now;
      data.sfResidencyRetryAt = 0;
      pendingSet.add(root);
      if (data.sfResidencyUrgent === true) pendingRoots.unshift(root);
      else pendingRoots.push(root);
      counters.uploadRequests += 1;
      admitted += 1;
    }
    return admitted;
  }

  /** Take the first pending root that is due (not waiting out an upload backoff). */
  function takeDuePendingRoot(now) {
    for (let i = 0; i < pendingRoots.length; i++) {
      const root = pendingRoots[i];
      const retryAt = Number(root && root.userData && root.userData.sfResidencyRetryAt);
      if (Number.isFinite(retryAt) && retryAt > now) continue;
      pendingRoots.splice(i, 1);
      return root;
    }
    return null;
  }

  /** Whether any due-or-backing-off pending root is on the urgent chain. */
  function hasUrgentPending() {
    for (let i = 0; i < pendingRoots.length; i++) {
      const root = pendingRoots[i];
      if (root && root.userData && root.userData.sfResidencyUrgent === true) return true;
    }
    return false;
  }

  /**
   * Roots one drain must take to prove every hold inside its 2 s deadline. The old fixed
   * 8 roots / 200 ms = 40 roots/s could not serve a 150-body burst; the count now derives from
   * the queue depth and the cadence the deadline forces.
   */
  function drainSelectionLimit(maxRoots, pending) {
    if (maxRoots > 0) return maxRoots | 0;
    if (pending <= RESIDENCY_DRAIN_MAX_ROOTS) return RESIDENCY_DRAIN_MAX_ROOTS;
    const cadence = pending > RESIDENCY_DRAIN_BURST_PENDING
      ? RESIDENCY_DRAIN_BURST_MS : RESIDENCY_DRAIN_BASE_MS;
    const drainsLeft = Math.max(1, Math.floor(RESIDENCY_HOLD_DEADLINE_MS / cadence) - 1);
    return Math.min(RESIDENCY_DRAIN_MAX_ROOTS_HARD,
      Math.max(RESIDENCY_DRAIN_MAX_ROOTS, Math.ceil(pending / drainsLeft)));
  }

  /**
   * The queue is a safety net at 5 Hz, but a backlog or a hold nearing its non-renewable
   * deadline must drain at 10 Hz. Slowing to 5 Hz at the tail of a burst would push the last
   * bodies past the same 2 s deadline that shaped the burst cadence.
   */
  function drainCadence(now, pending) {
    if (pending > RESIDENCY_DRAIN_BURST_PENDING) return RESIDENCY_DRAIN_BURST_MS;
    let soonest = Infinity;
    for (const root of heldRoots) {
      if (!isHeld(root)) continue;
      const deadline = Number(root.userData && root.userData.sfResidencyHoldDeadline);
      if (Number.isFinite(deadline) && deadline < soonest) soonest = deadline;
    }
    if (Number.isFinite(soonest)
        && (soonest - now) <= (RESIDENCY_HOLD_DEADLINE_MS / 2)) return RESIDENCY_DRAIN_BURST_MS;
    return RESIDENCY_DRAIN_BASE_MS;
  }

  /**
   * Delay before the renderer should call the next drain. A backlog or a hold near its fixed
   * deadline asks for 100 ms; the ordinary queue keeps the 200 ms safety-net cadence. Without
   * this the drain's 10 Hz burst cadence could never be reached: the renderer timer is the only
   * caller.
   */
  function nextDrainDelayMs() {
    return drainCadence(clock(), pendingCount());
  }

  function abandonHungDrain(batchToken) {
    // One hung driver promise must not pin the queue or hold bodies forever. The hold
    // deadline already frees the roots; drop only that batch's in-flight membership.
    for (const [root, token] of inFlight) {
      if (token !== batchToken) continue;
      inFlight.delete(root);
      if (isHeld(root)) failOpenRoot(root);
      else releaseRoot(root);
    }
  }

  /**
   * Drain the upload queue through the off-screen residency driver. Called from a bounded
   * background task, never inside a presented frame. One ambient batch and one urgent batch may
   * be in flight together (the driver serializes the actual GL submission); selection is
   * time-budgeted and sized from the queue depth so a burst meets the hold deadline.
   */
  function drainUploads(maxRoots = 0) {
    if (disposed || !requestRoots) return 0;
    const now = clock();
    const pending = pendingCount();
    // A backlog drains at the burst cadence; a hold nearing its fixed deadline also does.
    const cadence = drainCadence(now, pending);
    if (now - lastDrainAt < cadence) return 0;
    if (drainInFlight && (now - drainStartedAt) >= RESIDENCY_DRAIN_INFLIGHT_WATCHDOG_MS) {
      abandonHungDrain(drainBatchToken);
      drainInFlight = false;
      drainBatchToken = null;
    }
    if (urgentDrainInFlight
        && (now - urgentDrainStartedAt) >= RESIDENCY_DRAIN_INFLIGHT_WATCHDOG_MS) {
      abandonHungDrain(urgentDrainBatchToken);
      urgentDrainInFlight = false;
      urgentDrainBatchToken = null;
    }
    expireHoldDeadlines(now);
    sweepResidentHolds(RESIDENCY_RESIDENT_SWEEP_PER_DRAIN);
    prunePending(now);
    admitHeldUnqueued();
    lastDrainAt = now;
    if (pendingRoots.length === 0) return 0;
    // Urgent work owns a separate in-flight slot: an ambient batch that is already uploading
    // must not make an on-glass body wait for its settle.
    const desiredUrgent = hasUrgentPending();
    const singleFlight = maxRoots > 0;
    if (desiredUrgent ? urgentDrainInFlight : drainInFlight) return 0;
    if (singleFlight && (drainInFlight || urgentDrainInFlight)) return 0;
    const batch = [];
    const batchToken = {};
    const limit = drainSelectionLimit(maxRoots, pending);
    const selectStartedAt = clock();
    let batchUrgent = null;
    for (let i = 0; i < limit; i++) {
      if (i > 0 && (clock() - selectStartedAt) >= RESIDENCY_DRAIN_BUDGET_MS) break;
      // One wallet: after the first root, a frame whose class allowance is spent stops selecting.
      if (i > 0 && wallet.allowanceMs(desiredUrgent ? DEADLINE_CLASS.GLASS : DEADLINE_CLASS.RUNWAY) <= 0) break;
      const root = takeDuePendingRoot(now);
      if (!root) break;
      const urgent = !!(root.userData && root.userData.sfResidencyUrgent === true);
      if (batchUrgent === null) batchUrgent = urgent;
      if (urgent !== batchUrgent || urgent !== desiredUrgent) {
        // Never mix the chains: put it back and let the matching slot take it.
        pendingRoots.unshift(root);
        break;
      }
      if (!stillPending(root)) {
        pendingSet.delete(root);
        releaseRoot(root);
        continue;
      }
      inFlight.set(root, batchToken);
      batch.push(root);
    }
    if (batch.length === 0) return 0;
    const startedAt = clock();
    const urgentBatch = batchUrgent === true;
    if (urgentBatch) {
      urgentDrainInFlight = true;
      urgentDrainStartedAt = startedAt;
      urgentDrainBatchToken = batchToken;
    } else {
      drainInFlight = true;
      drainStartedAt = startedAt;
      drainBatchToken = batchToken;
    }
    const settleBatch = (error) => {
      for (const root of batch) settleRoot(root, startedAt, error, batchToken);
      if (urgentBatch && urgentDrainBatchToken === batchToken) {
        urgentDrainInFlight = false;
        urgentDrainBatchToken = null;
      } else if (!urgentBatch && drainBatchToken === batchToken) {
        drainInFlight = false;
        drainBatchToken = null;
      }
      admitHeldUnqueued();
    };
    let result;
    try {
      result = requestRoots(batch, urgentBatch);
    } catch (error) {
      settleBatch(error);
      return batch.length;
    }
    if (result && typeof result.then === 'function') {
      result.then(() => settleBatch(null), (error) => settleBatch(error));
    } else {
      settleBatch(null);
    }
    return batch.length;
  }

  /**
   * Release every hold and forget every queue entry. The manager is inert afterwards:
   * presented draws fail open and no counter moves, so a timer callback left in a dead
   * renderer generation cannot keep it alive or change its published verdicts.
   */
  function dispose() {
    if (disposed) return false;
    disposed = true;
    for (const root of Array.from(pendingRoots)) releaseRoot(root);
    pendingRoots.length = 0;
    pendingSet.clear();
    for (const root of inFlight.keys()) releaseRoot(root);
    inFlight.clear();
    for (const root of Array.from(heldUnqueued)) releaseRoot(root);
    heldUnqueued.clear();
    for (const root of Array.from(heldRoots)) releaseRoot(root);
    heldRoots.clear();
    heldOrder.length = 0;
    heldSweepCursor = 0;
    drainInFlight = false;
    urgentDrainInFlight = false;
    drainBatchToken = null;
    urgentDrainBatchToken = null;
    refreshDelayPercentiles();
    return true;
  }

  function snapshot() {
    if (!disposed) refreshDelayPercentiles();
    return {
      frames: counters.frames,
      draws: counters.draws,
      leanServiceSkips: counters.leanServiceSkips,
      admittedResident: counters.admittedResident,
      admittedInline: counters.admittedInline,
      admittedProtectedInline: counters.admittedProtectedInline,
      protectedHoldRefusals: counters.protectedHoldRefusals,
      heldDraws: counters.heldDraws,
      visibleUnready: counters.visibleUnready,
      presentedUnreadyAdmits: counters.presentedUnreadyAdmits,
      presentedHoldRefusals: counters.presentedHoldRefusals,
      presentedHoldReport,
      resourcePlans: planTable ? planTable.snapshot() : null,
      planMisses: planTable ? planTable.planMisses : 0,
      /**
       * VANISH-1: every presented-refusal episode with entity, drawable, material, geometry,
       * reason and frame duration. `presentedRefusalByCulprit` aggregates them as
       * culprit -> episodes -> mean/max frames for the probe's table.
       */
      presentedRefusalEpisodes: presentedEpisodes.map((episode) => ({
        ...episode,
        frames: episode.ended === 'open'
          ? Math.max(0, counters.frames - episode.openedFrame)
          : episode.frames,
      })),
      presentedRefusalByCulprit: [...episodeCulprits.values()].map((row) => ({
        ...row,
        meanFrames: row.closed > 0 ? Math.round((row.framesTotal / row.closed) * 10) / 10 : null,
        openEpisodes: (() => {
          let open = 0;
          for (const episode of presentedEpisodes) {
            if (episode.ended !== 'open') continue;
            const key = `${episode.kind || '?'}|${episode.drawable}|${episode.reason}|${episode.addedAfterPresentation ? 'new' : 'self'}`;
            if (episodeCulprits.get(key) === row) open += 1;
          }
          return open;
        })(),
      })).sort((a, b) => b.episodes - a.episodes).slice(0, 16),
      preAdmittedHolds: counters.preAdmittedHolds,
      refusedDraws: counters.refusedDraws,
      presentedRefusedDraws: counters.presentedRefusedDraws,
      visibleUnreadyDraws: counters.visibleUnreadyDraws,
      /** Deduped presentation refusals; explicit name for the unit the gate measures. */
      presentedRefusedEntities: counters.visibleUnreadyDraws,
      refusedByReason: { ...counters.refusedByReason },
      /** Worst holders first: which drawables waited, why, and whether proof or fail-open ended it. */
      holdsByHolder: [...holdLedger.values()].sort((a, b) => b.holds - a.holds).slice(0, 16).map((row) => ({ ...row })),
      instancedGrowthHolds: counters.instancedGrowthHolds,
      instancedCapacityDefects: counters.instancedCapacityDefects,
      instanceVersionUploads: counters.instanceVersionUploads,
      urgentUpgrades: counters.urgentUpgrades,
      failOpenReleases: counters.failOpenReleases,
      /** Explicit alias for the liveness verdict named in the E6 review. */
      residencyFailOpen: counters.failOpenReleases,
      admittedFailOpen: counters.admittedFailOpen,
      expiredRequests: counters.expiredRequests,
      expiredRetries: counters.expiredRetries,
      uploadRetries: counters.uploadRetries,
      uploadRequests: counters.uploadRequests,
      uploadRuns: counters.uploadRuns,
      uploadFailures: counters.uploadFailures,
      uploadMsTotal: Math.round(counters.uploadMsTotal * 10) / 10,
      uploadMsMax: Math.round(counters.uploadMsMax * 10) / 10,
      textureUnreadyDraws: counters.textureUnreadyDraws,
      textureUnreadyBodies: counters.textureUnreadyBodies,
      textureUnreadyFrames: counters.textureUnreadyFrames,
      textureUnreadyWorstPerFrame: counters.textureUnreadyWorstPerFrame,
      textureUnreadyWorstFrames: counters.textureUnreadyWorstFrames,
      textureRefusedDraws: counters.textureRefusedDraws,
      textureRefusedBodies: counters.textureRefusedBodies,
      textureUploadRequests: counters.textureUploadRequests,
      textureUploads: counters.textureUploads,
      texturePreuploads: counters.texturePreuploads,
      texturePreuploadPending: texturePreupload.length,
      textureFailOpen: counters.textureFailOpen,
      textureFaults: [...textureFaultRows.values()]
        .sort((a, b) => (b.drawn + b.refused) - (a.drawn + a.refused)).slice(0, 16),
      heldRoots: counters.heldRoots,
      releasedRoots: counters.releasedRoots,
      pending: pendingCount(),
      queued: pendingRoots.length,
      inFlight: inFlight.size,
      ghostedInFlight: ghostedInFlightCount(),
      heldUnqueued: heldUnqueued.size,
      disposed,
      firstResidentDelaySamples: counters.delaySamples,
      firstResidentDelayP50Ms: counters.delayP50Ms,
      firstResidentDelayP95Ms: counters.delayP95Ms,
      firstResidentDelayMaxMs: counters.delayMaxMs,
      frameStartedAt,
    };
  }

  return {
    beginFrame,
    admitGeometry,
    noteDrawn,
    noteRefusedDraw,
    refusedThisFrame: object => object.__sfRefusedFrame === counters.frames,
    noteTextureFault,
    noteTextureFailOpen,
    preuploadTextures,
    drainTexturePreuploads,
    hasTexturePreuploads,
    serviceOwed,
    noteLeanServiceSkip,
    holdRoot,
    releaseRoot,
    cancelRoot,
    requestUpload,
    isHeld,
    pendingCount,
    hasOutstandingWork,
    nextDrainDelayMs,
    drainUploads,
    dispose,
    snapshot,
    /** VANISH-1 report mode: reproduce the pre-fix hide while naming every episode. */
    setPresentedHoldReport(on) {
      presentedHoldReport = on === true;
      return presentedHoldReport;
    },
    counters,
  };
}

// Draw-ready textures: is every map this material samples decoded and on the GPU?
//
// The owner's report (2026-11-30 ~20:15): "some objects being a sort of reflective gold and
// then blip in the textures onto it." A material whose map exists but whose pixels are not
// there yet draws as its raw color factor; on a metal/PBR factor that reads as gold. Nothing
// in the gate measured it, so the residency lane that already gates geometry and programs
// gained the same verdict for maps.
//
// Three's own upload gate is the contract this mirrors (WebGLTextures.setTexture2D /
// uploadTexture):
//   * a compressed texture uploads from its mip chain (image is only a {width,height} stub);
//   * a plain texture needs a source image that is not still decoding;
//   * a texture with version 0 is never uploaded at all;
//   * the GPU copy is proven by the per-renderer properties record: __webglTexture exists and
//     __version matches the texture's version (the same proof startupGpuResidency stamps).
//
// Render-target, depth, video and external textures are excluded: they are not uploads three
// performs through this path, and gating them would hide effects that are already correct.

/** Slots three samples through the ordinary PBR/unlit material path. */
export const TEXTURE_DRAW_SLOTS = Object.freeze([
  'map', 'normalMap', 'bumpMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap',
  'alphaMap', 'clearcoatMap', 'clearcoatNormalMap', 'clearcoatRoughnessMap',
  'sheenColorMap', 'sheenRoughnessMap', 'specularMap', 'specularColorMap',
  'specularIntensityMap', 'transmissionMap', 'thicknessMap', 'lightMap', 'displacementMap',
]);

function excluded(texture) {
  // A DataTexture's pixels are typed-array bytes already in memory: there is no image element to
  // decode and no transcode stage, so it can never be the "gold flash" this guard exists for.
  // Dynamic data textures (the player thruster ribbons' path/centre tables) bump their version
  // every update, so a drawn copy can only be proven inside the very draw — the stored
  // `__version` is stale by construction and the guard refused those correct ribbons on every
  // frame of an Adventure capture (2352 refusals) before failing open.
  return texture.isRenderTargetTexture === true || texture.isDepthTexture === true
    || texture.isVideoTexture === true || texture.isExternalTexture === true
    || texture.isFramebufferTexture === true || texture.isDataArrayTexture === true
    || texture.isCompressedArrayTexture === true || texture.isDataTexture === true
    || texture.isData3DTexture === true
    // A canvas texture is drawn by the app (a holo plate, a generated decal) and re-versions
    // whenever its canvas is painted. Its first draw uploads it in the same frame with content
    // the app just produced; gating it would hide a live readout and re-refuse every repaint.
    || texture.isCanvasTexture === true;
}

/**
 * Why this texture cannot be sampled on the next presented draw, or null when it can.
 * 'no-image' / 'decoding' / 'transcoding' are pixels that do not exist yet; 'not-uploaded'
 * means the pixels exist but this renderer has no GPU copy (three would upload them inside
 * the draw — an on-glass upload the gate counts as lateness).
 */
export function textureReadinessFault(texture, renderer) {
  if (!texture || texture.isTexture !== true) return null;
  if (excluded(texture)) return null;
  // A proven GPU copy is the answer before the CPU mirror is consulted: package textures
  // deliberately drop their mipmaps/source.data after upload, and three then binds the live
  // WebGLTexture without reading bytes. Treating that resident state as "transcoding" would
  // refuse every already-drawn hull in the fleet.
  if (texture.version > 0) {
    let record = null;
    try {
      record = renderer && renderer.properties && typeof renderer.properties.get === 'function'
        ? renderer.properties.get(texture) : null;
    } catch (_) { record = null; }
    if (record && record.__webglTexture && record.__version === texture.version) return null;
  }
  if (texture.isCompressedTexture === true) {
    const mipmaps = texture.mipmaps;
    if (!Array.isArray(mipmaps) || mipmaps.length === 0) return 'transcoding';
  } else {
    const image = texture.image;
    if (!image) return 'no-image';
    if (image.complete === false) return 'decoding';
  }
  return 'not-uploaded';
}

/**
 * First unready map on one material, as { slot, texture, reason }, or null when every map the
 * material samples is ready. `map` is checked first so a missing base color is named as such.
 *
 * The slot list is minted once per material version: the engine bumps needsUpdate whenever it
 * changes a map (that is also what its program cache key requires), so the identity of the
 * sampled slots cannot change without a new list.
 */
export function materialTextureFault(material, renderer) {
  const slots = materialTextureRoster(material).firstSlots;
  for (let i = 0; i < slots.length; i++) {
    const entry = slots[i];
    const reason = textureReadinessFault(entry.texture, renderer);
    if (reason) return { slot: entry.slot, texture: entry.texture, reason };
  }
  return null;
}

const slotLists = new WeakMap();
const EMPTY_SLOTS = Object.freeze([]);
const EMPTY_ROSTER = Object.freeze({ slots: EMPTY_SLOTS, firstSlots: EMPTY_SLOTS });

/** The non-null { slot, texture } samples of one material, cached by its version. */
export function materialTextureSlots(material) {
  return materialTextureRoster(material).slots;
}

// A refit can exchange a populated sampler without changing the shader layout.
function sampledSlotsCurrent(material, slots) {
  for (const { slot, texture } of slots) {
    const live = slot.startsWith('uniform:') ? material.uniforms?.[slot.slice(8)]?.value : material[slot];
    if (live !== texture) return false;
  }
  return true;
}

function materialTextureRoster(material) {
  if (!material || material.isMaterial !== true) return EMPTY_ROSTER;
  const cached = slotLists.get(material);
  if (cached && cached.version === material.version && cached.map === material.map
      && cached.uniforms === material.uniforms && cached.sheet === material.uniforms?.uSheet?.value
      && cached.uniformMap === material.uniforms?.uMap?.value && sampledSlotsCurrent(material, cached.slots)) return cached;
  const slots = [];
  for (let i = 0; i < TEXTURE_DRAW_SLOTS.length; i++) {
    const slot = TEXTURE_DRAW_SLOTS[i];
    const texture = material[slot];
    if (texture && texture.isTexture === true) slots.push({ slot, texture });
  }
  const uniforms = material.uniforms;
  if (uniforms && typeof uniforms === 'object') {
    for (const key in uniforms) {
      const value = uniforms[key] && uniforms[key].value;
      if (value && value.isTexture === true) slots.push({ slot: `uniform:${key}`, texture: value });
    }
  }
  // GPU readiness belongs to the texture. Keep the first slot for diagnostics when a
  // packed ORM texture (or a shader uniform alias) supplies several slots on this material.
  let firstSlots = slots;
  if (slots.length > 1) {
    const seen = new Set();
    const unique = slots.filter(({ texture }) => {
      if (seen.has(texture)) return false;
      seen.add(texture);
      return true;
    });
    if (unique.length !== slots.length) firstSlots = unique;
  }
  const roster = { version: material.version, map: material.map, uniforms, slots, firstSlots,
    sheet: uniforms?.uSheet?.value, uniformMap: uniforms?.uMap?.value };
  slotLists.set(material, roster);
  return roster;
}

/** Every texture one material samples (slots + uniforms), appended to `out` without duplicates. */
export function collectMaterialTextures(material, out) {
  const slots = materialTextureRoster(material).firstSlots;
  for (let i = 0; i < slots.length; i++) {
    const texture = slots[i].texture;
    if (!out.includes(texture)) out.push(texture);
  }
  return out;
}

/**
 * First unready map anywhere under one scene subtree, as
 * { object, material, slot, texture, reason }, or null when every drawable's maps are ready.
 * Used by the authored commit: the stock look stays on screen until the authored body can be
 * sampled with its real pixels. Walks iteratively like Object3D.traverse (no recursion).
 */
export function rootTextureFault(root, renderer) {
  if (!root) return null;
  const stack = [root];
  while (stack.length > 0) {
    const node = stack.pop();
    const materials = node && node.material
      ? (Array.isArray(node.material) ? node.material : [node.material])
      : null;
    if (materials) {
      for (let i = 0; i < materials.length; i++) {
        const fault = materialTextureFault(materials[i], renderer);
        if (fault) return { object: node, material: materials[i], ...fault };
      }
    }
    const children = node && node.children;
    if (children) for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
  }
  return null;
}

/**
 * Cache key for a material's ready verdict. A material's maps only change through
 * needsUpdate (version bump) or a new context; either invalidates the proof.
 */
export function textureProofKey(material) {
  return `${material.version | 0}:${currentResidencyContextGeneration()}`;
}

/** Serialize late geometry uploads between presents. Loading owns its initial
 * set; rocks and payloads created afterwards need a route out of pending too.
 *
 * The ambient lane drains one root per present — that keeps GPU uploads off the
 * draw path — and its pick is a deadline choice: a hull about to cross the
 * glass must not wait behind a background prop that arrived first. `priorityOf`
 * re-grades the waiting set on every pick (lower wins, sequence breaks ties) so
 * the order reflects where entities are NOW, not when they were noticed.
 *
 * `isUrgent` marks the harder deadline: a pending root already on the live
 * glass. Those drain on a second lane so an ambient entry's program-link wait
 * cannot hold them hostage; each urgent pick pulls every pending urgent root
 * into one pass — per-root deadline compiles (floated) plus one merged
 * un-sliced residency pass — so the whole burst resolves inside a couple of
 * turns. */
const EMPTY_PENDING_LIST = Object.freeze([]);

// One reused stats result per queue instance: stats() is called every frame
// by the render diagnostics block, so it must not allocate in steady state.
const newStatsResult = () => ({
  queued: 0, draining: false, drainingAmbient: false, drainingUrgent: false,
  urgentQueued: 0, admitted: 0, skipped: 0, urgentBatches: 0, lastBatchMs: NaN,
  enqueuedTotal: 0, dedupedTotal: 0,
  pendingIds: EMPTY_PENDING_LIST, pendingTypes: EMPTY_PENDING_LIST,
  drainStage: 'idle',
});

// On-glass roots are invisible until residency lands; a larger chunk halves the yields a burst pays.
const URGENT_PREPARE_CHUNK = 16;

export function createLiveGeometryAdmissionQueue({ compile, prepare, prepareBatch, yieldToMain, isActive, isUrgent, onReady, onError, priorityOf, priorityContext }) {
  const pending = [];
  // Stats memo: the pending ids/types arrays are queue-membership data, so a
  // per-frame stats() call can serve the last build until the queue mutates.
  // pendingSeq bumps on every push/splice; the urgent count still scans live
  // (isUrgent is dynamic and must stay exact) but allocates nothing.
  let pendingSeq = 0;
  let statsPendingSeq = -1;
  const statsPendingIds = [];
  const statsPendingTypes = [];
  const admissions = new WeakMap();
  // A thrown compile/upload used to stay latched in `admissions` forever — the
  // pending root could never re-enter the queue and stayed invisible. Retry a
  // few times (one attempt per drain, so a hard failure costs a few frames, not
  // a per-frame storm), then latch as before for genuinely broken uploads.
  const retryCounts = new WeakMap();
  const MAX_ADMISSION_RETRIES = 4;
  // Past the retry budget the latch used to hold the root invisible forever — a
  // transient GL failure (context pressure, a dropped upload) became a permanent
  // hole. Keep deduping but reopen one retry every cooldown window instead: a
  // broken upload costs a single slow-cadence attempt, not a per-frame loop and
  // not an invisible-forever mesh.
  const retryCooldownUntil = new WeakMap();
  const RETRY_COOLDOWN_MS = 4000;
  const nowMsRetry = () => (
    typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now());
  // Two drain lanes: the ambient lane keeps its compile-before-show contract
  // (a real program link can take seconds, and off-glass roots can wait for it),
  // but that wait must not hold the queue while on-glass roots sit invisible —
  // the urgent lane batches and drains them independently. GPU work still
  // serializes at the resource level (compile tail, residency chains), so the
  // split changes ordering, not pacing.
  let drainingAmbient = false;
  let drainingUrgent = false;
  let sequence = 0;
  let admittedCount = 0;
  let skippedCount = 0;
  let urgentBatches = 0;
  let lastBatchMs = NaN;
  let enqueuedTotal = 0;
  let dedupedTotal = 0;
  let drainStage = 'idle';
  const statsResult = newStatsResult();

  const entryPriority = (entry, context) => {
    if (typeof priorityOf !== 'function') return 0;
    let value;
    try {
      value = Number(priorityOf(entry.entity, entry.root, context));
    } catch (_) {
      return 0;
    }
    return Number.isFinite(value) ? value : 0;
  };

  const entryUrgent = (entry) => {
    if (typeof isUrgent !== 'function') return false;
    try {
      return isUrgent(entry.entity, entry.root) === true;
    } catch (_) {
      return false;
    }
  };
  const entryNotUrgent = (entry) => !entryUrgent(entry);

  const pickNextWhere = (predicate) => {
    // The scan re-grades every waiting entry on each pick; the priority context
    // (the renderer's admission env — player, camera, glass extents) is
    // pick-stable, so derive it once at the first eligible live entry. An empty
    // scan (including a lane with no matching roots) needs no environment.
    let context;
    let hasContext = false;
    let best = null;
    let bestPriority = Infinity;
    let bestSequence = Infinity;
    for (let index = 0; index < pending.length;) {
      const entry = pending[index];
      // An entry that went inactive while queued (owner despawned, the run left
      // flight) can never complete — settle it exactly like runEntry's inactive
      // bail so its waiter resolves and the dedupe latch releases instead of
      // carrying a dead root through every pick.
      if (typeof entry.active === 'function') {
        let stillActive = true;
        try { stillActive = !!entry.active(); } catch (_) { stillActive = true; }
        if (!stillActive) {
          pendingSeq++;
          pending.splice(index, 1);
          admissions.delete(entry.root);
          skippedCount++;
          entry.resolve(false);
          continue;
        }
      }
      if (predicate(entry)) {
        if (!hasContext) {
          hasContext = true;
          if (typeof priorityContext === 'function') {
            try { context = priorityContext(); } catch (_) { context = undefined; }
          }
        }
        const priority = entryPriority(entry, context);
        if (priority < bestPriority
            || (priority === bestPriority && entry.sequence < bestSequence)) {
          best = entry;
          bestPriority = priority;
          bestSequence = entry.sequence;
        }
      }
      index++;
    }
    if (!best) return null;
    pendingSeq++;
    pending.splice(pending.indexOf(best), 1);
    return best;
  };

  const runEntry = async (entry) => {
    const active = entry.active;
    drainStage = `yield:${entry.entity && entry.entity.id}`;
    await yieldToMain();
    if (!active()) return false;
    drainStage = `compile:${entry.entity && entry.entity.id}`;
    // Off-glass roots wait out the program link before showing — that is the
    // hitch contract. But the link can take seconds: if the root crosses onto
    // the glass mid-wait, invisibility becomes the worse defect, so the poll
    // bails to residency within a yield (~one present) of going on-glass and
    // the link floats on without gating the latch. A dead entry bails too —
    // it must not hold the lane hostage for a link nobody needs.
    let compileSettled = false;
    let compileError = null;
    // `finished` marks entry exit so a compile rejection that lands later is
    // still reported exactly once; the awaited path reports through the retry
    // catch instead, so the handler must not also report it.
    let finished = false;
    let compileReported = false;
    const reportCompileError = (error) => {
      if (compileReported) return;
      compileReported = true;
      try { onError(error, entry.entity); } catch (_) { /* log-only path */ }
    };
    // A camera move during the initial yield can put this root on the glass.
    // Pass the live verdict explicitly: dormant rocks have no live entity row
    // for the compile port's own deadline check.
    const compilePromise = Promise.resolve().then(() =>
      compile(entry.root, entryUrgent(entry) ? { urgent: true } : undefined));
    compilePromise.then(() => { compileSettled = true; }, (error) => {
      compileSettled = true;
      compileError = error;
      if (finished) reportCompileError(error);
    });
    try {
      while (!compileSettled && !entryUrgent(entry) && active()) await yieldToMain();
      if (!active()) return false;
      drainStage = `prepare:${entry.entity && entry.entity.id}`;
      const result = await prepare(entry.root, {
        isActive: active,
        unSliced: !compileSettled || entryUrgent(entry),
      });
      if (!active() || result?.skipped === true) return false;
      // A root that drifted on-glass during the residency pass stops waiting
      // for the link here too — urgency is re-derived, not latched, so an entry
      // that came back off-glass returns to the compile-before-show contract.
      while (!compileSettled && !entryUrgent(entry) && active()) await yieldToMain();
      if (!active()) return false;
      if (compileError) {
        if (entryUrgent(entry)) {
          // On the glass, the latch still clears at residency — the link error
          // is logged once; a throw would retry a visible root for nothing.
          reportCompileError(compileError);
        } else {
          throw compileError;
        }
      }
      onReady(entry.entity, entry.root);
      return true;
    } finally {
      finished = true;
    }
  };

  // One deadline pass for the whole on-glass set. The pending latch covers
  // geometry residency — an un-uploaded buffer would pay its upload inside the
  // presented frame — so residency is what the deadline waits on. Program links
  // are driver-bound work that can take seconds: compiles still run (one
  // deadline admission per root, floated on the shared tail) but never gate the
  // latch. Per-root calls matter: a merged compile would detach every root into
  // a staging group and hold each pipelinesPending latch for the SLOWEST link
  // in the batch. With separate calls a root whose program is already linked
  // clears its mark in the same turn, and only a genuinely new program waits on
  // its own link — it must, since drawing an unlinked program blocks the
  // presented frame instead.
  const runUrgentBatch = async (collectBatch) => {
    const done = new Set();
    drainStage = 'batch-yield:1';
    await yieldToMain();
    // Sweep after the yield so roots that arrived during the wait ride the
    // same pass — otherwise every latecomer pays a full extra batch cycle.
    const batch = collectBatch();
    const live = batch.filter((entry) => entry.active());
    if (live.length === 0) return { entries: batch, ready: done };
    const startedAt = typeof performance !== 'undefined' && performance && typeof performance.now === 'function'
      ? performance.now()
      : Date.now();
    drainStage = `batch-compile:${live.length}`;
    // The compiles float: failures are reported per-root (Promise.all would
    // blame the first rejection on the whole burst), and residency below does
    // not wait on any link.
    for (const entry of live) {
      if (!entry.active()) continue;
      // The queue has already classified this entry as urgent. Preserve that
      // classification at the renderer boundary; dropping it here sends the
      // root through the explicit ambient lane and can leave an on-glass body
      // behind the whole compile cohort while its residency is already ready.
      void Promise.resolve().then(() => compile(entry.root, { urgent: true })).catch((error) => {
        try { onError(error, entry.entity); } catch (_) { /* log-only path */ }
      });
    }
    if (typeof prepareBatch === 'function') {
      // Merged residency, sliced ~16 roots a pass: a large on-glass burst no
      // longer pays one count-unbounded prepare inside a single task. Each
      // chunk's onReady still clears its own latch at its own residency.
      for (let i = 0; i < live.length; i += URGENT_PREPARE_CHUNK) {
        const chunk = live.slice(i, i + URGENT_PREPARE_CHUNK);
        drainStage = `batch-prepare:${Math.min(i + URGENT_PREPARE_CHUNK, live.length)}/${live.length}`;
        const result = await prepareBatch(
          chunk.map((entry) => entry.root),
          {
            isActive: () => live.some((entry) => entry.active()),
            unSliced: true,
          },
        );
        for (const entry of chunk) {
          if (!entry.active() || result?.skipped === true) continue;
          onReady(entry.entity, entry.root);
          entry.readied = true;
          done.add(entry);
        }
        if (i + URGENT_PREPARE_CHUNK < live.length) await yieldToMain();
      }
    } else {
      for (const entry of live) {
        if (!entry.active()) continue;
        drainStage = `batch-prepare:${entry.entity && entry.entity.id}`;
        const result = await prepare(entry.root, { isActive: entry.active, unSliced: true });
        if (!entry.active() || result?.skipped === true) continue;
        onReady(entry.entity, entry.root);
        entry.readied = true;
        done.add(entry);
      }
    }
    const endedAt = typeof performance !== 'undefined' && performance && typeof performance.now === 'function'
      ? performance.now()
      : Date.now();
    lastBatchMs = endedAt - startedAt;
    return { entries: batch, ready: done };
  };

  const settleBatch = (batch, done) => {
    for (const item of batch) {
      const ready = done.has(item);
      if (!ready) { admissions.delete(item.root); skippedCount++; }
      else admittedCount++;
      item.resolve(ready);
    }
  };
  const failBatch = (batch, error) => {
    for (const item of batch) {
      if (item.readied === true) {
        // Already admitted before the failure — resolve honestly and leave the
        // latch in place; the error belongs to a later sibling's work.
        item.resolve(true);
        continue;
      }
      // A failed admission must not stay deduped while it is still
      // pending — release it so the next frame can re-enqueue, up to
      // the retry budget; past that, keep the latch.
      const retries = (retryCounts.get(item.root) || 0) + 1;
      retryCounts.set(item.root, retries);
      if (retries < MAX_ADMISSION_RETRIES) {
        admissions.delete(item.root);
      } else {
        retryCooldownUntil.set(item.root, nowMsRetry() + RETRY_COOLDOWN_MS);
      }
      // Resolve BEFORE the reporting calls: a throwing isActive/onError must
      // never strand the rest of the batch un-resolved and still deduped.
      item.resolve(false);
      try {
        if (item.active()) onError(error, item.entity);
      } catch (_) { /* log-only path */ }
    }
  };

  const drainUrgentLane = async () => {
    if (drainingUrgent) return;
    drainingUrgent = true;
    try {
      for (;;) {
        const first = pickNextWhere(entryUrgent);
        if (!first) break;
        // Every other pending urgent root rides the same deadline pass — the
        // sweep runs after the batch's yield inside runUrgentBatch so roots
        // that arrived during the wait are collected too.
        let batch = [first];
        const collectBatch = () => {
          for (let index = 0; index < pending.length;) {
            if (entryUrgent(pending[index])) {
              pendingSeq++;
              batch.push(pending.splice(index, 1)[0]);
            } else index++;
          }
          return batch;
        };
        try {
          urgentBatches++;
          const result = await runUrgentBatch(collectBatch);
          settleBatch(result.entries, result.ready);
        } catch (error) {
          failBatch(batch, error);
        }
      }
      if (!drainingAmbient) drainStage = 'idle';
    } finally {
      drainingUrgent = false;
      // An urgent root enqueued during the exit window (between the last pick
      // and this flag clearing) saw the lane busy and only queued — re-check
      // so it is not stranded until the next enqueue call.
      if (pending.some(entryUrgent)) void drainUrgentLane();
    }
  };

  const drainAmbientLane = async () => {
    if (drainingAmbient) return;
    drainingAmbient = true;
    try {
      for (;;) {
        const entry = pickNextWhere(entryNotUrgent);
        if (!entry) break;
        try {
          const ready = await runEntry(entry);
          // A pause or opening admission hold may interrupt the drain; the next
          // live frame re-enqueues the still-pending root. Genuine upload errors
          // stay in the map: retrying a failed upload every frame is a loop, not
          // a recovery.
          if (!ready) { admissions.delete(entry.root); skippedCount++; }
          else admittedCount++;
          entry.resolve(ready);
        } catch (error) {
          const retries = (retryCounts.get(entry.root) || 0) + 1;
          retryCounts.set(entry.root, retries);
          if (retries < MAX_ADMISSION_RETRIES) {
            admissions.delete(entry.root);
          } else {
            retryCooldownUntil.set(entry.root, nowMsRetry() + RETRY_COOLDOWN_MS);
          }
          entry.resolve(false);
          try {
            if (entry.active()) onError(error, entry.entity);
          } catch (_) { /* log-only path */ }
        }
      }
      if (!drainingUrgent) drainStage = 'idle';
    } finally {
      drainingAmbient = false;
      if (pending.some(entryNotUrgent)) void drainAmbientLane();
    }
  };

  const drain = () => {
    if (pending.length === 0) return;
    if (!drainingUrgent) void drainUrgentLane();
    if (!drainingAmbient) void drainAmbientLane();
  };

  return {
    enqueue(entity, root) {
      if (admissions.has(root)) {
        // Past-budget latch: reopen once the cooldown expires so a transient
        // upload failure heals instead of leaving the mesh invisible forever.
        const cooldown = retryCooldownUntil.get(root);
        if (cooldown != null && nowMsRetry() >= cooldown) {
          retryCooldownUntil.delete(root);
          admissions.delete(root);
        } else {
          dedupedTotal++;
          // A deduped entry may be stranded in `pending` if it arrived while its
          // lane was exiting — keep driving the drain on re-offers.
          drain();
          return admissions.get(root);
        }
      }
      enqueuedTotal++;
      let resolve;
      const completion = new Promise((res) => { resolve = res; });
      pendingSeq++;
      pending.push({
        entity,
        root,
        sequence: ++sequence,
        active: () => isActive(entity, root),
        resolve,
      });
      admissions.set(root, completion);
      drain();
      return completion;
    },
    debugRoot(root) {
      if (!root) return { exists: false };
      return {
        exists: true,
        inPending: pending.some((entry) => entry.root === root),
        hasAdmission: admissions.has(root),
        retries: retryCounts.get(root) || 0,
        draining: drainingAmbient || drainingUrgent,
        drainStage,
      };
    },
    stats() {
      // Called from the per-frame diagnostics block: one reused result object
      // (the consumer reads fields synchronously) and the pending lists only
      // exist while the queue holds entries — the empty steady state is
      // alloc-free.
      statsResult.queued = pending.length;
      statsResult.draining = drainingAmbient || drainingUrgent;
      statsResult.drainingAmbient = drainingAmbient;
      statsResult.drainingUrgent = drainingUrgent;
      statsResult.urgentQueued = 0;
      statsResult.admitted = admittedCount;
      statsResult.skipped = skippedCount;
      statsResult.urgentBatches = urgentBatches;
      statsResult.lastBatchMs = lastBatchMs;
      statsResult.enqueuedTotal = enqueuedTotal;
      statsResult.dedupedTotal = dedupedTotal;
      statsResult.pendingIds = EMPTY_PENDING_LIST;
      statsResult.pendingTypes = EMPTY_PENDING_LIST;
      statsResult.drainStage = drainStage;
      if (pending.length > 0) {
        for (const entry of pending) {
          if (entryUrgent(entry)) statsResult.urgentQueued++;
        }
        if (statsPendingSeq !== pendingSeq) {
          statsPendingSeq = pendingSeq;
          statsPendingIds.length = 0;
          statsPendingTypes.length = 0;
          for (const entry of pending) {
            if (statsPendingIds.length >= 24) break;
            statsPendingIds.push(entry.entity && entry.entity.id);
            statsPendingTypes.push((entry.entity && entry.entity.type) || '?');
          }
        }
        statsResult.pendingIds = statsPendingIds;
        statsResult.pendingTypes = statsPendingTypes;
      }
      return statsResult;
    },
  };
}

/**
 * LOAD-16 speculative lane: future waves, optional dressing and unrelated sectors queue here,
 * bounded, and never gate the arrival requirement. `enqueue(owner, item, process)` runs
 * `process(item)` on `drain()`; a full queue retains the rejected entry for a later drain
 * (counted, never silently dropped into the required path). `releaseOwner(owner)` drops only
 * that owner's pending items, so a
 * cancelled session releases its own interest without touching shared work or other sessions.
 */
export const SPECULATIVE_QUEUE_LIMIT = 64;
// I1: retained overflow is bounded too — sustained rejection discards the
// OLDEST retained entries (counted in `dropped`), never grows without limit.
export const SPECULATIVE_RETAINED_LIMIT = 256;

export function createSpeculativeQueue({ limit = SPECULATIVE_QUEUE_LIMIT } = {}) {
  const cap = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : SPECULATIVE_QUEUE_LIMIT;
  const pending = [];
  // I1: a full queue RETAINS its rejected entries here; the drain retries them
  // as slots free. Nothing speculative is silently dropped — `deferred` counts
  // the rejections and `retained` the entries still held.
  const retained = [];
  let processed = 0;
  let failed = 0;
  let deferred = 0;
  let dropped = 0;
  let draining = null;

  const snapshot = () => ({
    queued: pending.length + retained.length,
    draining: draining !== null,
    processed,
    failed,
    deferred,
    retained: retained.length,
    dropped,
    limit: cap,
  });

  function enqueue(owner, item, process) {
    if (typeof process !== 'function') {
      deferred += 1;
      return false;
    }
    const entry = { owner, item, process, discarded: false };
    if (pending.length >= cap) {
      if (retained.length >= SPECULATIVE_RETAINED_LIMIT) {
        retained.shift().discarded = true;
        dropped += 1;
      }
      retained.push(entry);
      deferred += 1;
      return false;
    }
    pending.push(entry);
    return true;
  }

  function releaseOwner(owner) {
    let removed = 0;
    for (const list of [pending, retained]) {
      for (let index = list.length - 1; index >= 0; index--) {
        if (list[index].owner === owner) {
          list[index].discarded = true;
          list.splice(index, 1);
          removed += 1;
        }
      }
    }
    return removed;
  }

  function pendingFor(owner) {
    let count = 0;
    for (const entry of pending) if (entry.owner === owner) count += 1;
    for (const entry of retained) if (entry.owner === owner) count += 1;
    return count;
  }

  function drain() {
    if (draining) return draining;
    draining = (async () => {
      // One entry at a time, never a whole extracted batch: `releaseOwner` can
      // still drop every queued entry mid-drain. Only the entry currently
      // being processed runs to completion.
      for (;;) {
        if (!pending.length && retained.length) pending.push(retained.shift());
        if (!pending.length) break;
        const entry = pending.shift();
        if (retained.length && pending.length < cap) pending.push(retained.shift());
        if (entry.discarded) continue;
        try {
          await entry.process(entry.item);
          processed += 1;
        } catch (_) {
          failed += 1;
        }
      }
    })().finally(() => { draining = null; });
    return draining;
  }

  return { enqueue, drain, releaseOwner, pendingFor, snapshot };
}

// Sector precompile predicts a population. Anything admitted outside that prediction reaches
// its first draw uncompiled unless admission compiles it. Opening owns a finite leaf set;
// remaining live entity roots are compiled after that set, still behind the loading shell.

function isDrawable(object) {
  return !!(object && (
    object.isMesh === true
    || object.isSkinnedMesh === true
    || object.isInstancedMesh === true
    || object.isPoints === true
    || object.isLine === true
    || object.isSprite === true
  ));
}

/**
 * Scene drawables that the opening leaf set never compiled. Hidden drawables are included:
 * LOD buckets and zero-count pools sit at visible === false until approach/activation, and their
 * first reveal used to be the first draw that linked their program.
 */
// The rescan calls the collectors below several times per iteration with the same
// openingSubjects array — memoize the membership Set per array instead of minting
// an identical one on every call.
const _openingSetMemo = new WeakMap();
function openingSetFor(openingSubjects) {
  if (!Array.isArray(openingSubjects)) return new Set();
  let set = _openingSetMemo.get(openingSubjects);
  if (!set) {
    set = new Set(openingSubjects.filter(Boolean));
    _openingSetMemo.set(openingSubjects, set);
  }
  return set;
}

export function collectUncompiledSceneDrawables(scene, openingSubjects = []) {
  const opening = openingSetFor(openingSubjects);
  const late = [];
  if (!scene || typeof scene.traverse !== 'function') return late;
  scene.traverse((object) => {
    if (!isDrawable(object) || opening.has(object)) return;
    late.push(object);
  });
  return late;
}

/** Chunked twin — same pre-order walk via an explicit stack, yielding per slice. */
export function* collectUncompiledSceneDrawablesSteps(scene, openingSubjects = [], nodesPerSlice = 256) {
  const opening = openingSetFor(openingSubjects);
  const late = [];
  if (!scene || typeof scene.traverse !== 'function') return late;
  const every = Math.max(1, Math.floor(Number(nodesPerSlice) || 1));
  const stack = [scene];
  let sinceYield = 0;
  while (stack.length > 0) {
    const object = stack.pop();
    const children = object && object.children;
    if (children) {
      for (let i = children.length - 1; i >= 0; i -= 1) stack.push(children[i]);
    }
    if (object && isDrawable(object) && !opening.has(object)) late.push(object);
    sinceYield += 1;
    if (sinceYield >= every) {
      sinceYield = 0;
      yield;
    }
  }
  return late;
}

export function collectLateAdmittedCompileRoots(meshes, openingSubjects = []) {
  const opening = openingSetFor(openingSubjects);
  const late = [];
  if (!meshes || typeof meshes.values !== 'function') return late;
  for (const root of meshes.values()) {
    if (!root) continue;
    let hasDrawable = false;
    let hasUncompiled = false;
    const visit = (object) => {
      if (!isDrawable(object)) return;
      hasDrawable = true;
      if (!opening.has(object)) hasUncompiled = true;
    };
    visit(root);
    if (typeof root.traverse === 'function') root.traverse(visit);
    if (hasDrawable && hasUncompiled) late.push(root);
  }
  return late;
}

/** Chunked twin — same verdict set; per-root subtree walks run on explicit
 * stacks and yield per slice so a cook paces the O(meshes×subtree) collect. */
export function* collectLateAdmittedCompileRootsSteps(meshes, openingSubjects = [], nodesPerSlice = 256) {
  const opening = openingSetFor(openingSubjects);
  const late = [];
  if (!meshes || typeof meshes.values !== 'function') return late;
  const every = Math.max(1, Math.floor(Number(nodesPerSlice) || 1));
  let sinceYield = 0;
  for (const root of meshes.values()) {
    if (!root) continue;
    let hasDrawable = false;
    let hasUncompiled = false;
    const stack = [root];
    while (stack.length > 0) {
      const object = stack.pop();
      const children = object && object.children;
      if (children) {
        for (let i = children.length - 1; i >= 0; i -= 1) stack.push(children[i]);
      }
      if (object && isDrawable(object)) {
        hasDrawable = true;
        if (!opening.has(object)) hasUncompiled = true;
      }
      sinceYield += 1;
      if (sinceYield >= every) {
        sinceYield = 0;
        yield;
      }
    }
    if (hasDrawable && hasUncompiled) late.push(root);
  }
  return late;
}

/** Stamp the live PMREM onto standard materials so compile and first bloom share the env key. */
export function bindEnvironmentToStandardMaterials(root, envMap) {
  const it = bindEnvironmentToStandardMaterialsSteps(root, envMap);
  let step = it.next();
  while (!step.done) step = it.next();
  return step.value;
}

export function bindOpeningEnvironment(draw, envMap) {
  if (!envMap) return 0;
  let count = 0;
  for (const material of materialList(draw)) {
    if (material.isMeshStandardMaterial !== true || material.envMap === envMap) continue;
    material.envMap = envMap;
    material.needsUpdate = true;
    count++;
  }
  return count;
}

/** Chunked twin of bindEnvironmentToStandardMaterials: iterative pre-order walk
 * with the same node order as Object3D.traverse, yielding every `nodesPerSlice`
 * visited nodes so a cook can drive the stamp walk on its own slice clock. */
export function* bindEnvironmentToStandardMaterialsSteps(root, envMap, nodesPerSlice = 256) {
  if (!root || !envMap) return 0;
  let count = 0;
  const visited = new Set();
  const every = Math.max(1, Math.floor(Number(nodesPerSlice) || 1));
  const stack = [root];
  let sinceYield = 0;
  while (stack.length > 0) {
    const object = stack.pop();
    const children = object && object.children;
    if (children) {
      for (let i = children.length - 1; i >= 0; i -= 1) stack.push(children[i]);
    }
    if (object && !visited.has(object)) {
      visited.add(object);
      count += bindOpeningEnvironment(object, envMap);
    }
    sinceYield += 1;
    if (sinceYield >= every) {
      sinceYield = 0;
      yield;
    }
  }
  return count;
}

export function isLiveFirstFlightEffect(object) {
  const name = String(object && object.name || '');
  const data = (object && object.userData) || {};
  if (data.precompileStaging === true) return false;
  if (data.continuousPlume === true) return true;
  if (name === 'sf-liquid-plasma-root') return true;
  // Tether/Massline and held-power overlays are built hidden at init; their programs first linked on
  // the first TETHER / POWER key press mid-flight. Same meshes, so program keys match by construction.
  if (name === 'sf-tether-core' || name === 'sf-tether-halo' || name === 'sf-tether-ferrules'
    || name === 'sf-massline-swing-trace' || name === 'sf-massline-latch-rim'
    || name === 'sf-massline-chain-readout' || name === 'sf-power-preview-root') return true;
  if (name === 'sf-retro-volume-root' || name.startsWith('sf-retro-volume')) return true;
  // PlayerRetroJets (the bow retro pair) roots as `sf-retro-jets-root`. The name test above missed it,
  // so its two ShaderMaterial programs first linked mid-flight (swarm GPU brick, 2026-09-13).
  if (name === 'sf-retro-jets-root') return true;
  if (name === 'SF_RibbonTrail') return true;
  // Hull scar/scorch marks: the layer is created lazily on the first wound event, so its
  // LineBasicMaterial otherwise linked inside the first presented frame it drew (+0.6 s).
  if (name === 'sf-cause-marks') return true;
  // The comet streak sprite lives on the background group from build time but is hidden and
  // outside the opening leaf census; its SpriteMaterial linked at first reveal (+19 s).
  if (name === 'L6_comet') return true;
  // Rigid-opaque batch chunks attach straight to the scene (no instance-pool userData flag) —
  // their USE_BATCHING material variant otherwise links on the first chunk's flight draw.
  if (data.spacefaceRigidOpaqueBatch === true) return true;
  if (name === 'Evidence_Spindle_47A') return true;
  if (name.startsWith('plume-system:')) return true;
  if (name.startsWith('rcs-system:')) return true;
  // Count-0 combat pools are excluded from the opening leaf census, then first-draw
  // inside bloom and brick Intel. These are the live pools, not SF_Precompile_* copies.
  if (name === 'SF_VFX_ParticleShardStreaks') return true;
  if (name === 'SF_TrailStreakInstances') return true;
  if (name === 'ShipNavLight_Pool' || name === 'ShipShieldBubble_Pool') return true;
  if (data.shipAuxPool === 'navLight' || data.shipAuxPool === 'shieldBubble') return true;
  if (name.startsWith('SF_VFX_') && name.endsWith('_sprite_instances')) return true;
  if (name === 'SF_WeaponEnergyBolts' || name === 'SF_WeaponDischargeSurfaces' || name === 'SF_WeaponRibbons'
    || name === 'SF_WeaponDistortion' || name === 'SF_WeaponHullScorch' || name === 'SF_WeaponLightPool'
    || name === 'SF_WellDistortion') return true;
  if (name === 'sf-persistent-combat-beams'
    || name === 'sf-combat-beam-core-pool'
    || name === 'sf-combat-beam-sheath-pool') return true;
  if (name === 'SF_ArcadeStructuralFx' || name === 'SF_ArcadeBladePool'
    || name === 'SF_ArcadeBrokenArcPool' || name === 'SF_ArcadePhysicalShardPool') return true;
  if (name === 'SF_SnarlBraidedCables') return true;
  // Tether/action first-use bricks (freeze-hunt 2026-11-07): the massline energy ribbon and the
  // SF_ActionAnswers swept-surface batch are created at effects init but hidden/empty until the
  // player first tethers or triggers an action. Their energy/action shaders were therefore never
  // in the first-flight cook, and the first visible draw linked 12-15 programs inside bloomScene
  // (241 ms, 485 ms bricks on Intel/ANGLE). Warm them with the other live pools.
  if (name === 'SF_ActionAnswers' || name === 'sf-energy-massline') return true;
  // The rest of the tether vocabulary: swing trace, latch rim and chain readout are hidden at
  // init and reveal on the first latch/whip. Warm them with the same cohort so tethering cannot
  // link a program inside a presented frame.
  if (name === 'sf-massline-swing-trace' || name === 'sf-massline-latch-rim'
    || name === 'sf-massline-chain-readout') return true;
  // Field device strand (pips, chevrons, banks, vanes, ribs, berms, knots, domes): instanced meshes built
  // once at effects init at count 0. A Crucible arena's fields light them in the first half second of
  // flight, where the pip program still linked on first draw (swarm probe, 2026-09-13).
  if (name.startsWith('SF_Field') && name.endsWith('Instances')) return true;
  return false;
}

/** Live first-flight exhaust, combat pools, and 47-A props. Dummy staging copies are not this set. */
export function collectFirstFlightEffectRoots(scene) {
  const roots = [];
  const seen = new Set();
  if (!scene || typeof scene.traverse !== 'function') return roots;
  scene.traverse((object) => {
    if (!object || seen.has(object) || !isLiveFirstFlightEffect(object)) return;
    seen.add(object);
    roots.push(object);
  });
  return roots;
}

// Stepped twin: explicit-stack pre-order DFS identical to scene.traverse (children
// pushed reversed so pops run in document order). Drivers pace a scene-wide pass
// instead of paying it inside one leg.
export function* collectFirstFlightEffectRootsSteps(scene, options = {}) {
  const roots = [];
  const seen = new Set();
  if (!scene || typeof scene.traverse !== 'function') return roots;
  const stride = Number.isFinite(options.yieldStride) && options.yieldStride > 0
    ? Math.floor(options.yieldStride)
    : 1024;
  const stack = [scene];
  let visited = 0;
  while (stack.length > 0) {
    const object = stack.pop();
    if ((++visited % stride) === 0) yield;
    if (!object || seen.has(object)) continue;
    if (isLiveFirstFlightEffect(object)) {
      seen.add(object);
      roots.push(object);
    }
    const children = object.children;
    if (Array.isArray(children)) {
      for (let i = children.length - 1; i >= 0; i -= 1) stack.push(children[i]);
    }
  }
  return roots;
}

function isLayerDrawable(object) {
  return !!(object && object.geometry && (
    object.isMesh === true
    || object.isSkinnedMesh === true
    || object.isInstancedMesh === true
    || object.isPoints === true
    || object.isLine === true
    || object.isSprite === true
  ));
}

/** Every first-flight effect drawable, including count-0 and drawRange-0 layers. */
export function collectFirstFlightLayerDrawables(roots) {
  const drawables = [];
  const seen = new Set();
  const visit = (object) => {
    if (!isLayerDrawable(object) || seen.has(object)) return;
    seen.add(object);
    drawables.push(object);
  };
  for (const root of Array.isArray(roots) ? roots : [roots]) {
    if (!root) continue;
    if (typeof root.traverse === 'function') root.traverse(visit);
    else visit(root);
  }
  return drawables;
}

/** Chunked twin — same drawable set via explicit stacks, yielding per slice
 * so a wide layer cohort does not mint inside one atomic traverse chain. */
export function* collectFirstFlightLayerDrawablesSteps(roots, nodesPerSlice = 256) {
  const drawables = [];
  const seen = new Set();
  const every = Math.max(1, Math.floor(Number(nodesPerSlice) || 1));
  let sinceYield = 0;
  for (const root of Array.isArray(roots) ? roots : [roots]) {
    if (!root) continue;
    const stack = [root];
    while (stack.length > 0) {
      const object = stack.pop();
      if (isLayerDrawable(object) && !seen.has(object)) {
        seen.add(object);
        drawables.push(object);
      }
      const children = object && object.children;
      if (Array.isArray(children)) {
        for (let i = children.length - 1; i >= 0; i -= 1) stack.push(children[i]);
      }
      if (++sinceYield >= every) {
        sinceYield = 0;
        yield;
      }
    }
  }
  return drawables;
}

/** Instance-pool chunks live on the scene, not the entity mesh map. Include count=0 pending ones. */
export function collectInstancePoolCompileRoots(scene) {
  return collectPoolCensus(scene, false).roots;
}

export function collectInstancePoolCompileRootsAndSubjects(scene) {
  return collectPoolCensus(scene, true);
}

export function* collectInstancePoolCompileRootsSteps(scene, nodesPerSlice = 256) {
  return (yield* walkPoolCensus(scene, nodesPerSlice, false)).roots;
}

export function* collectInstancePoolCompileRootsAndSubjectsSteps(scene, nodesPerSlice = 256) {
  return yield* walkPoolCensus(scene, nodesPerSlice, true);
}

function poolVisitor(includeSubjects) {
  const roots = [];
  const subjects = includeSubjects ? [] : null;
  const seen = new Set();
  function visit(object) {
    if (!object || seen.has(object)) return false;
    seen.add(object);
    const data = object.userData;
    if (data?.spacefaceInstancePool === true || data?.asteroidInstancePool === true) roots.push(object);
    if (subjects && isDrawable(object)) subjects.push(object);
    return true;
  }
  return { visit, result: { roots, subjects } };
}

// Keep the synchronous recovery path usable on traverse-only hosts.
function collectPoolCensus(scene, includeSubjects) {
  const { visit, result } = poolVisitor(includeSubjects);
  visit(scene);
  scene?.traverse?.(visit);
  return result;
}

function* walkPoolCensus(scene, nodesPerSlice, includeSubjects) {
  const { visit, result } = poolVisitor(includeSubjects);
  const every = Math.max(1, Math.floor(Number(nodesPerSlice) || 1));
  const stack = [scene];
  let count = 0;
  while (stack.length) {
    const object = stack.pop();
    if (!visit(object)) continue;
    const children = object.children;
    if (children) {
      for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
    }
    if (++count >= every) {
      count = 0;
      yield;
    }
  }
  return result;
}

// Three's public compile() prepares surface programs, not WebGLShadowMap depth/distance
// variants. Admission must run the exact casters through the real shadow pass or the first
// bloomScene draw still links a depth program (~460 ms on Intel/ANGLE without parallel compile).
import { revealSubjectForCompile } from './compilePresentSlice.js';
import { isRetiredRigidOpaqueBatch } from './rigidOpaqueBatch.js';
import { createCookQueuePaceDebt, COOK_PACE_MAX_UNITS as PACE_MAX_UNITS } from './gpuQueuePace.js';
import {
  assertPackageGeometryRefillReady,
  detachedGeometryUploadPending,
  preparePackageGeometryForBinding,
  rehydrateDetachedGeometries,
  retainPackageGeometryCpu,
  retainPresentedTextureLeases,
} from './packageCpuDetach.js';
import {
  assertBankTextureRefillReady,
  bankTextureUploadPending,
  refillBankTextures,
} from './textureBank.js';

/**
 * Prepare package payloads used by a paced shadow admission. The staged draw can
 * yield between caster slices, so another owner must not detach textures or geometry
 * between the preflight and their eventual bind.
 */
export async function prepareShadowDepthTextureLease(options = {}) {
  const renderer = options.renderer;
  const textures = Array.isArray(options.textures) ? options.textures : [];
  const geometries = Array.isArray(options.geometries) ? options.geometries : [];
  const state = options.state;
  const contextRecovery = state && state.render && state.render.contextRecovery;
  const startingGeneration = Number.isFinite(options.expectedGeneration)
    ? options.expectedGeneration
    : Number.isFinite(contextRecovery && contextRecovery.generation)
      ? contextRecovery.generation : null;
  const isCurrent = () => {
    try {
      if (typeof options.isActive === 'function' && options.isActive() !== true) return false;
      const gl = renderer && typeof renderer.getContext === 'function' ? renderer.getContext() : null;
      if (gl && typeof gl.isContextLost === 'function' && gl.isContextLost()) return false;
      if (startingGeneration !== null) {
        const currentGeneration = state && state.render && state.render.contextRecovery
          && state.render.contextRecovery.generation;
        if (currentGeneration !== startingGeneration) return false;
      }
      return true;
    } catch (_) {
      return false;
    }
  };
  const stale = (reason) => ({ ready: false, reason, release() {} });
  if (!renderer || !isCurrent()) return stale('shadow-depth-context-inactive');
  const release = retainPresentedTextureLeases(textures);
  const releaseGeometry = retainPackageGeometryCpu(geometries);
  let released = false;
  const releaseOnce = () => {
    if (released) return;
    released = true;
    release();
    releaseGeometry();
  };
  try {
    const pendingGeometries = geometries.filter(geometry => detachedGeometryUploadPending(geometry, renderer));
    if (pendingGeometries.length) {
      const receipt = await rehydrateDetachedGeometries(pendingGeometries, {
        yieldToMain: typeof options.yieldToMain === 'function' ? options.yieldToMain : undefined,
      });
      if (!isCurrent()) {
        releaseOnce();
        return stale('shadow-depth-context-changed-during-geometry-refill');
      }
      assertPackageGeometryRefillReady(pendingGeometries, receipt);
    }
    const pending = textures.filter((texture) => bankTextureUploadPending(
      texture, renderer.properties));
    if (pending.length > 0) {
      const receipt = await refillBankTextures(pending, {
        yieldToMain: typeof options.yieldToMain === 'function' ? options.yieldToMain : undefined,
      });
      if (!isCurrent()) {
        releaseOnce();
        return stale('shadow-depth-context-changed-during-texture-refill');
      }
      assertBankTextureRefillReady(pending, receipt);
    }
    if (!isCurrent()) {
      releaseOnce();
      return stale('shadow-depth-context-changed-before-drive');
    }
  } catch (error) {
    releaseOnce();
    if (!isCurrent()) return stale('shadow-depth-context-changed-during-texture-refill');
    throw error;
  }
  return {
    ready: true,
    isCurrent,
    release: releaseOnce,
  };
}

// Scratch color target for staged depth admission: the real renderer.render needs somewhere
// valid to present the trivial staging scene; 8x8 keeps the color pass near-free while the
// shadow pass writes its own light.shadow.map. Lazily created once per context lifetime.
let _admissionScratchTarget = null;
function admissionScratchTarget(THREE) {
  if (!_admissionScratchTarget && THREE && typeof THREE.WebGLRenderTarget === 'function') {
    _admissionScratchTarget = new THREE.WebGLRenderTarget(8, 8, { depthBuffer: false });
    _admissionScratchTarget.name = 'SF_AdmissionShadowDepthScratch';
  }
  return _admissionScratchTarget;
}

// The depth admission exists to link caster depth variants, but renderer.render() also runs a
// color pass over the staged roots — against a bare rig (one shadowed key light, no env, no fog).
// That pass used to link an extra COLOR program per staged material under the wrong key, which did
// two kinds of damage: the wasted link cost a program slot each time, and the junk variant left
// materialProperties.currentProgram non-null, so bloom's unready-drawable guard saw a "ready"
// program and let the first presented draw link the real (env'd) variant inside bloomScene
// (~394 ms on the min-spec Intel iGPU — the ae_bell soak brick). A Scene overrideMaterial makes the
// color pass draw every caster with one shared basic material: WebGLShadowMap still reads
// object.material for the real depth variants, while no subject color program is evaluated.
let _admissionOverrideMaterial = null;
function admissionOverrideMaterial(THREE) {
  if (!_admissionOverrideMaterial && THREE && typeof THREE.MeshBasicMaterial === 'function') {
    _admissionOverrideMaterial = new THREE.MeshBasicMaterial();
    _admissionOverrideMaterial.name = 'SF_AdmissionShadowDepthOverride';
  }
  return _admissionOverrideMaterial;
}

const _admissionKeyLights = new WeakMap();

function copyTransformFields(dst, src) {
  if (!dst || !src) return;
  for (const key of ['position', 'quaternion', 'scale']) {
    const value = src[key];
    if (!value) continue;
    if (dst[key] && typeof dst[key].copy === 'function') dst[key].copy(value);
    else dst[key] = value;
  }
}

const ADMISSION_SHADOW_CAMERA_KEYS = ['left', 'right', 'top', 'bottom', 'near', 'far', 'zoom', 'fov', 'aspect'];

function syncAdmissionTransform(staged, source) {
  if (typeof source.getWorldPosition === 'function'
      && typeof source.getWorldQuaternion === 'function'
      && typeof source.getWorldScale === 'function'
      && staged.position && staged.quaternion && staged.scale) {
    source.getWorldPosition(staged.position);
    source.getWorldQuaternion(staged.quaternion);
    source.getWorldScale(staged.scale);
    return;
  }
  copyTransformFields(staged, source);
}

function syncAdmissionShadow(cloneShadow, sourceShadow) {
  if (!cloneShadow || !sourceShadow) return;
  if (typeof cloneShadow.copy === 'function') {
    cloneShadow.copy(sourceShadow);
    // SpotLightShadow.copy in the vendored r184 copies focus but not aspect.
    if (typeof sourceShadow.aspect === 'number') cloneShadow.aspect = sourceShadow.aspect;
    if (cloneShadow.camera && typeof cloneShadow.camera.updateProjectionMatrix === 'function') {
      cloneShadow.camera.updateProjectionMatrix();
    }
    return;
  }
  for (const key of ['bias', 'normalBias', 'radius', 'blurSamples', 'intensity', 'focus', 'aspect']) {
    if (typeof sourceShadow[key] === 'number') cloneShadow[key] = sourceShadow[key];
  }
  if (sourceShadow.mapSize && cloneShadow.mapSize) {
    if (typeof cloneShadow.mapSize.copy === 'function') cloneShadow.mapSize.copy(sourceShadow.mapSize);
    else cloneShadow.mapSize = sourceShadow.mapSize;
  }
  const camera = cloneShadow.camera;
  const sourceCamera = sourceShadow.camera;
  if (camera && sourceCamera) {
    for (const key of ADMISSION_SHADOW_CAMERA_KEYS) {
      if (typeof sourceCamera[key] === 'number') camera[key] = sourceCamera[key];
    }
    if (typeof camera.updateProjectionMatrix === 'function') camera.updateProjectionMatrix();
  }
}

function admissionKeyLight(renderer, source, THREE) {
  if (!renderer || !source) return null;
  const LightType = source.isSpotLight ? THREE.SpotLight
    : source.isPointLight ? THREE.PointLight : THREE.DirectionalLight;
  if (typeof LightType !== 'function') return null;
  let perRenderer = _admissionKeyLights.get(renderer);
  if (!perRenderer) {
    perRenderer = new Map();
    _admissionKeyLights.set(renderer, perRenderer);
  }
  let staged = perRenderer.get(source);
  if (!staged) {
    // Local NOCTURNE shadows can be active while the solar key is unshadowed. A directional
    // stand-in would compile under the wrong numDirLightShadows/numSpotLightShadows census.
    staged = new LightType();
    staged.name = 'SF_AdmissionShadowDepthKey';
    perRenderer.set(source, staged);
  }
  if (staged.color && source.color && typeof staged.color.copy === 'function') staged.color.copy(source.color);
  else if (source.color !== undefined) staged.color = source.color;
  if (typeof source.intensity === 'number') staged.intensity = source.intensity;
  for (const key of ['distance', 'angle', 'penumbra', 'decay']) {
    if (typeof source[key] === 'number') staged[key] = source[key];
  }
  if (typeof source.visible === 'boolean') staged.visible = source.visible;
  syncAdmissionTransform(staged, source);
  staged.castShadow = true;
  syncAdmissionShadow(staged.shadow, source.shadow);
  if (staged.target && source.target) syncAdmissionTransform(staged.target, source.target);
  return staged;
}

// A stepped shadow admission keeps caster references while yielding between
// sub-batches. Entity teardown can dispose a BatchedMesh during that gap; the
// object may still be in the captured array even though Three.js has nulled
// its backing textures. Its next bounds/shadow query calls getMatrixAt() and
// dereferences the disposed texture's image. Retire only that unusable batch;
// ordinary detached/hidden casters remain eligible for staging.
function usableBatchSubject(object) {
  if (!object || object.isBatchedMesh !== true) return !!object;
  return !!(object.geometry && object._matricesTexture?.image?.data
    && object._indirectTexture?.image?.data);
}

const SHADOW_DEPTH_TEXTURE_SLOTS = ['map', 'alphaMap', 'displacementMap'];
const SHADOW_DEPTH_DIAG_LIMIT = 8;

function boundedIdentity(value, limit = 120) {
  if (typeof value !== 'string' || !value) return null;
  return value.length > limit ? value.slice(0, limit) : value;
}

function invalidCompressedSamplerRows(renderer, material, drawn) {
  const rows = [];
  const seen = new Set();
  const candidates = [
    { role: 'depth-material', material },
    { role: 'caster-material', material: drawn && drawn.material },
  ];
  for (const candidate of candidates) {
    const materials = Array.isArray(candidate.material) ? candidate.material : [candidate.material];
    for (let materialIndex = 0; materialIndex < materials.length; materialIndex += 1) {
      const current = materials[materialIndex];
      if (!current) continue;
      for (const slot of SHADOW_DEPTH_TEXTURE_SLOTS) {
        const texture = current[slot];
        if (!texture || texture.isCompressedTexture !== true || seen.has(texture)) continue;
        const mipmaps = Array.isArray(texture.mipmaps) ? texture.mipmaps : null;
        const first = mipmaps && mipmaps[0];
        if (first && Number.isFinite(Number(first.width)) && Number(first.width) > 0
            && Number.isFinite(Number(first.height)) && Number(first.height) > 0) continue;
        seen.add(texture);
        const userData = texture.userData || {};
        const detach = userData.spacefaceCpuDetach;
        let rendererSourceVersion = null;
        try {
          const source = texture.source;
          const props = source && renderer.properties && typeof renderer.properties.get === 'function'
            ? renderer.properties.get(source) : null;
          if (Number.isFinite(props && props.__version)) rendererSourceVersion = props.__version;
        } catch (_) { /* diagnostics must not replace the draw's original failure */ }
        rows.push({
          role: candidate.role,
          materialIndex,
          sampler: slot,
          texture: {
            uuid: boundedIdentity(texture.uuid),
            name: boundedIdentity(texture.name),
            type: boundedIdentity(texture.type),
            sourceKey: boundedIdentity(userData.spacefaceSharedImageSourceKey
              || userData.spacefaceSourceKey),
            sourceUuid: boundedIdentity(texture.source && texture.source.uuid),
            asset: (() => {
              const asset = userData.spacefaceAsset;
              if (!asset || typeof asset !== 'object') return null;
              return {
                assetId: boundedIdentity(asset.assetId),
                slot: boundedIdentity(asset.slot),
                contractVersion: Number.isFinite(asset.contractVersion) ? asset.contractVersion : null,
              };
            })(),
            cpuDetach: detach && typeof detach === 'object' ? {
              manifestId: boundedIdentity(detach.manifestId),
              contentHash: boundedIdentity(detach.contentHash),
              ordinal: Number.isFinite(detach.ordinal) ? detach.ordinal : null,
            } : null,
            compressed: true,
            mipCount: mipmaps ? mipmaps.length : -1,
            firstMip: first ? {
              width: Number.isFinite(Number(first.width)) ? Number(first.width) : null,
              height: Number.isFinite(Number(first.height)) ? Number(first.height) : null,
            } : null,
            textureVersion: Number.isFinite(texture.version) ? texture.version : null,
            sourceVersion: Number.isFinite(texture.source && texture.source.version)
              ? texture.source.version : null,
            rendererSourceVersion,
          },
        });
        if (rows.length >= SHADOW_DEPTH_DIAG_LIMIT) return rows;
      }
    }
  }
  return rows;
}

function preserveShadowDrawFailure(error, renderer, material, drawn) {
  if (!error || (typeof error !== 'object' && typeof error !== 'function')) return;
  try {
    const samplers = invalidCompressedSamplerRows(renderer, material, drawn);
    if (samplers.length === 0) return;
    const detail = {
      caster: drawn ? {
        uuid: boundedIdentity(drawn.uuid),
        name: boundedIdentity(drawn.name),
        type: boundedIdentity(drawn.type),
      } : null,
      samplers,
    };
    error.shadowDepthAdmission = detail;
    // laneWarn reports the original Error stack. Append the bounded primitive
    // record there so the existing warning preserves the failing draw identity.
    if (typeof error.stack === 'string' && !error.stack.includes('[shadow-depth-texture]')) {
      error.stack += `\n[shadow-depth-texture] ${JSON.stringify(detail)}`;
    }
  } catch (_) { /* the original GPU draw error remains authoritative */ }
}

export function disposeAdmissionShadowResources(renderer, options = {}) {
  // The staged certificates describe programs linked through the retired session's
  // private shadow rig; disposing that rig voids them (the next drive re-stages).
  if (renderer) _stagedDepthSignatures.delete(renderer);
  const held = _depthStageSessions.get(renderer);
  if (held) {
    held.session.close();
    _depthStageSessions.delete(renderer);
  }
  const disposeGpu = options.disposeGpu !== false;
  const perRenderer = renderer ? _admissionKeyLights.get(renderer) : null;
  if (perRenderer) {
    for (const staged of perRenderer.values()) {
      const shadow = staged && staged.shadow;
      if (shadow) {
        if (disposeGpu && typeof shadow.dispose === 'function') shadow.dispose();
        shadow.map = null;
        shadow.mapPass = null;
      }
    }
    perRenderer.clear();
  }
  if (renderer) _admissionKeyLights.delete(renderer);
  if (_admissionScratchTarget) {
    if (disposeGpu && typeof _admissionScratchTarget.dispose === 'function') _admissionScratchTarget.dispose();
    _admissionScratchTarget = null;
  }
  if (_admissionOverrideMaterial) {
    if (disposeGpu && typeof _admissionOverrideMaterial.dispose === 'function') _admissionOverrideMaterial.dispose();
    _admissionOverrideMaterial = null;
  }
}

export function collectShadowCastSubjects(roots) {
  const list = Array.isArray(roots) ? roots : [roots];
  const casting = [];
  const seen = new Set();
  const visit = (object) => {
    if (!object || seen.has(object)) return;
    const drawable = object.isMesh === true
      || object.isSkinnedMesh === true
      || object.isInstancedMesh === true;
    if (drawable && object.castShadow === true) {
      seen.add(object);
      casting.push(object);
    }
  };
  for (const root of list) {
    if (!root) continue;
    visit(root);
    if (typeof root.traverse === 'function') root.traverse(visit);
  }
  return casting;
}

// The live shadow policy (shadowCasterPolicy.js) flips castShadow on for EVERY opaque mesh whose
// root moves inside the ±300 key-light ortho — including props built with castShadow off, like
// beacons. A mesh that only gains the flag in flight links its depth variant mid-round unless the
// admission staged it. Collect the same set the policy can promote: every drawable with at least
// one opaque, depth-writing material, minus the explicit never-cast markers.
function materialCanCastShadow(material) {
  if (!material) return true; // stubs/no-material meshes: assume castable so tests still collect them
  if (material.visible === false) return false; // the shadow pass skips invisible materials — no depth program ever links
  if (material.transparent === true) return false;
  if (material.depthWrite === false) return false;
  if (material.opacity != null && material.opacity < 1) return false;
  return true;
}

function shadowCastExcluded(ud) {
  return ud?.spacefaceNoShadow === true || ud?.spacefaceShadowBatched === true
    || ud?.sharedContactShadow === true || ud?.authoredReadableFallbackLayer === true;
}

/**
 * Can a withheld member still mint (or regain) a current depth mark under the
 * given root? A member that is detached without an unbind — its ancestor walk
 * never reaches the withheld root — or structurally signature-incapable (not
 * a drawable kind, a never-cast userData marker, or no castable material: the
 * same verdicts collectPotentialShadowCastSubjects applies) can never mint
 * one, so a withheld-set member prune drops it rather than letting a corpse
 * veto a rescue/restore for the whole root. A live-but-unmarked member is NOT
 * dead — it must still veto. A member that regains capability re-joins
 * through the next subtree collect's union-add.
 */
export function withheldDepthCasterProvablyDead(mesh, root) {
  if (!mesh) return true;
  const drawable = mesh.isMesh === true
    || mesh.isSkinnedMesh === true
    || mesh.isInstancedMesh === true;
  if (!drawable) return true;
  // Same verdict collectPotentialShadowCastSubjects applies: a stub with no
  // geometry can never draw — and the collect can never re-offer it — so a
  // live reading vetoes the rescue forever (geometryPending rebuild-bridge
  // parks, GL dispose drains clearing mesh.geometry).
  if ('geometry' in mesh && mesh.geometry == null) return true;
  if (shadowCastExcluded(mesh.userData)) return true;
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  if (!materials.some(materialCanCastShadow)) return true;
  for (let p = mesh; p; p = p.parent) {
    if (p === root) return false;
    // An invisible intermediate ancestor masks this member out of every pass
    // the depth stage renders — it can never draw and never mint a mark, so
    // letting it veto pins the whole root withheld forever (authoredLod layer
    // flips, pool shelves). A re-shown ancestor re-joins through the union-add
    // like any re-attach. The root's own visibility is deliberately not
    // consulted: an invisible root renders no shadows at all, and its members
    // keep honest coverage for the re-show.
    if (p.visible === false) return true;
  }
  return true;
}

// Exported for the settings OFF→ON path: a flag-only whole-scene enumeration
// that skips the signature-string mints + staged-set probes
// collectUnstagedShadowCasters pays per caster — the arm's per-slice recollect
// re-derives the genuinely-unstaged set anyway.
export function collectPotentialShadowCastSubjects(roots, nodeBudget = null) {
  const list = Array.isArray(roots) ? roots : [roots];
  const casting = [];
  const seen = new Set();
  const visit = (object) => {
    // Traverse cost, not caster count: one fat packaged subtree could pay an
    // unbounded walk inside the presented frame, so callers pass a shared
    // {remaining} budget the walk debits per visited node.
    if (nodeBudget && (nodeBudget.remaining -= 1) < 0) throw _walkBudgetAbort;
    if (!object || seen.has(object)) return;
    const drawable = object.isMesh === true
      || object.isSkinnedMesh === true
      || object.isInstancedMesh === true;
    if (!drawable) return;
    seen.add(object);
    // Geometry-less stubs can never draw — revealSubjectForCompile hides them, the pass
    // skips them, and marking them would only pin an unstaged entry that re-collects
    // under every later delta. A mesh that gains geometry later collects then.
    if ('geometry' in object && object.geometry == null) return;
    if (shadowCastExcluded(object.userData)) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    if (!materials.some(materialCanCastShadow)) return;
    casting.push(object);
  };
  for (const root of list) {
    if (!root) continue;
    visit(root);
    if (typeof root.traverse === 'function') root.traverse(visit);
  }
  return casting;
}

// Stepped twin of the visit() predicate above: an explicit-stack DFS in the same
// pre-order traverse() order (children pushed reversed so the leftmost pops
// next), identical drawable/geometry/userData/material verdicts and nodeBudget
// debit — the boot cook's depth ceremony drives this instead of paying one
// atomic subtree census per pass.
export function* collectPotentialShadowCastSubjectsSteps(roots, nodeBudget = null, yieldEvery = 512, leavesOnly = false) {
  const list = Array.isArray(roots) ? roots : [roots];
  const casting = [];
  const seen = new Set();
  const every = Math.max(1, Math.floor(Number(yieldEvery) || 1));
  let visited = 0;
  const coverage = listedRootCoverage(list);
  for (const root of list) {
    if (!root) continue;
    if (coverage && coverage.covered.has(root)) continue;
    const stack = [root];
    while (stack.length > 0) {
      const object = stack.pop();
      if (coverage && coverage.listed.has(object)) coverage.covered.add(object);
      if (nodeBudget && (nodeBudget.remaining -= 1) < 0) throw _walkBudgetAbort;
      // Only drawable identities enter seen. Keep their dedupe across overlapping
      // roots and reparenting between slices without querying the set for groups.
      if (object && (object.isMesh === true || object.isSkinnedMesh === true || object.isInstancedMesh === true)
          && !seen.has(object)) {
        seen.add(object);
        if (!('geometry' in object && object.geometry == null)) {
          if (!shadowCastExcluded(object.userData)) {
            const material = object.material;
            const canCast = Array.isArray(material) ? material.some(materialCanCastShadow) : materialCanCastShadow(material);
            if (canCast) casting.push(object);
          }
        }
      }
      const children = !leavesOnly && object && object.children;
      if (children) {
        for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
      }
      if (++visited % every === 0) yield;
    }
  }
  return casting;
}

// Depth-variant readiness: signatures of casters this ceremony already staged, per
// renderer. A caster whose signature is recorded already links the exact depth program
// the stage would mint (same material params + object kind, same light census + fog
// terms baked into three's program key), so join-trickle rescans and successive
// admission legs can skip re-paying the whole-scene staging for the same set. A light
// census change mints a different signature and re-stages rather than trusting a stale
// read; a material-less stub records nothing (there is no program to link).
const _stagedDepthSignatures = new WeakMap();
// A staged signature proves a depth program linked on the CURRENT context. A loss bumps
// the residency generation (invalidateResidencyContextGeneration), which retires every
// entry minted against the dead context — the restore drive must re-stage, never trust
// a pre-loss certificate. Reads lazily demote a stale-generation entry to empty.
function stagedDepthSignaturesFor(renderer, create = false) {
  if (!renderer) return null;
  const generation = currentResidencyContextGeneration();
  let entry = _stagedDepthSignatures.get(renderer);
  if (entry && entry.generation !== generation) {
    _stagedDepthSignatures.delete(renderer);
    entry = null;
  }
  if (!entry && create) {
    entry = { generation, signatures: new Set() };
    _stagedDepthSignatures.set(renderer, entry);
  }
  return entry ? entry.signatures : null;
}
// Re-signs accumulate dead strings for the renderer's lifetime otherwise — the
// set has only ever had .add called on it. FIFO-evict the oldest entry once the
// map hits the cap; an evicted-but-live signature just re-stages once.
const STAGED_DEPTH_SIGNATURE_CAP = 65536;

function stagedDepthSignatureAdd(staged, signature) {
  if (staged.size >= STAGED_DEPTH_SIGNATURE_CAP) {
    staged.delete(staged.values().next().value);
  }
  staged.add(signature);
}

// Arm-collect verdicts: the shadow-depth arm's signature collects
// (collectUnstagedShadowCasters / ...BulkSteps) mint each caster's signatures to
// prove it unstaged, then hand that exact set to a compile drive whose
// already-staged filter re-minted the identical signatures to re-prove the same
// verdict — two discriminant passes per caster per arm for zero slice saving.
// A collect that minted-and-found-unstaged stamps a verdict here (light census +
// context generation); the drive filter consumes it as proven-unstaged under the
// same census/generation and includes the caster without a second mint. The
// verdict can only ever include (over-stage one redundant slice), never drop a
// caster a fresh mint would have kept, so a verdict surviving a material
// mutation or an intervening staging costs work, never a cold link — and the
// slice's post-draw marking still mints live signatures, so no certificate ever
// issues from the carried verdict. Cook/opening legs whose casters never passed
// an arm collect carry no verdict and keep the mint+skip filter untouched.
const _collectDepthVerdicts = new WeakMap();
function noteCollectDepthVerdict(caster, lightSig) {
  _collectDepthVerdicts.set(caster, {
    lightSig,
    generation: currentResidencyContextGeneration(),
  });
}
function consumeCollectDepthVerdict(caster, lightSig) {
  const verdict = _collectDepthVerdicts.get(caster);
  if (!verdict) return false;
  // Consume on consult: a stale-aborted drive retry re-mints live signatures
  // instead of trusting a verdict whose window already closed.
  _collectDepthVerdicts.delete(caster);
  return verdict.lightSig === lightSig
    && verdict.generation === currentResidencyContextGeneration();
}

// Per-mesh staged certificate, written at mark time next to the signature entries.
// The presented-frame policy collect reads this tuple instead of re-minting signature
// strings — it carries the identical discriminant set (material uuids + interned
// variant bits, object kind, morph census, custom depth material, layer mask, light
// census) so a mismatch is exactly a re-minted signature: the collect proves
// staged-vs-unstaged with zero per-caster allocs.
const DEPTH_MARK_KEY = 'sfDepthMark';

function cameraLayersMask(camera) {
  return camera && camera.layers && Number.isFinite(camera.layers.mask)
    ? camera.layers.mask : null;
}

function writeDepthMark(caster, lightSig, camera = null) {
  const kind = caster.isSkinnedMesh === true ? 'sk'
    : (caster.isInstancedMesh === true ? 'in' : 'me');
  const geometry = caster.geometry || null;
  const materials = Array.isArray(caster.material) ? caster.material : [caster.material];
  const mats = [];
  for (const material of materials) {
    if (!material || !material.uuid || material.visible === false) continue;
    mats.push(material.uuid, casterDepthVariant(material));
  }
  if (!caster.userData) caster.userData = {};
  caster.userData[DEPTH_MARK_KEY] = {
    // Context generation the signature entries were added under: a mark minted
    // against a dead context must never satisfy a later context's drive (the
    // staged-signature set demotes by generation; the mark carries its own).
    g: currentResidencyContextGeneration(),
    l: lightSig,
    ma: geometry && geometry.morphAttributes ? geometry.morphAttributes : null,
    mn: geometry && geometry.morphAttributes ? Object.keys(geometry.morphAttributes).length : 0,
    c: caster.customDepthMaterial || null,
    ly: caster.layers && Number.isFinite(caster.layers.mask) ? caster.layers.mask : 1,
    // The staged pass draws through this camera — an undrawn layerMiss mark is
    // only valid while the render camera's mask is unchanged; a camera-side
    // mask flip would otherwise leave a never-linked caster certified staged.
    cl: cameraLayersMask(camera),
    k: kind,
    a: mats,
  };
}

/**
 * The mesh's depth-staged certificate still describes its live discriminant set: every
 * field mismatch is a re-minted signature, i.e. genuinely unstaged. Mirrors
 * casterDepthSignatures' inputs — a material mutation (in-place or swap), morph
 * census change, custom depth material swap, layer mask flip, or a light-census
 * drift all re-collect the caster. uuid strings compare by value; variant strings are
 * interned per material so a repeat lookup is a reference hit. Geometry identity is
 * deliberately absent: the depth program key bakes no geometry term, so an in-place
 * swap that keeps the morph census re-links nothing — the ma/mn terms cover the
 * program-relevant change.
 */
export function casterDepthMarkCurrent(caster, lightSig, camera = null) {
  const mark = caster && caster.userData ? caster.userData[DEPTH_MARK_KEY] : null;
  if (!mark || mark.l !== lightSig) return false;
  const geometry = caster.geometry || null;
  if (mark.ma !== (geometry && geometry.morphAttributes ? geometry.morphAttributes : null)) return false;
  if (mark.c !== (caster.customDepthMaterial || null)) return false;
  const layerMask = caster.layers && Number.isFinite(caster.layers.mask) ? caster.layers.mask : 1;
  if (mark.ly !== layerMask) return false;
  if (mark.cl !== cameraLayersMask(camera)) return false;
  const kind = caster.isSkinnedMesh === true ? 'sk'
    : (caster.isInstancedMesh === true ? 'in' : 'me');
  if (mark.k !== kind) return false;
  const morphCount = mark.ma ? Object.keys(mark.ma).length : 0;
  if (mark.mn !== morphCount) return false;
  const materials = Array.isArray(caster.material) ? caster.material : [caster.material];
  let i = 0;
  for (const material of materials) {
    if (!material || !material.uuid || material.visible === false) continue;
    if (i + 1 >= mark.a.length
        || mark.a[i] !== material.uuid
        || mark.a[i + 1] !== casterDepthVariant(material)) return false;
    i += 2;
  }
  return i === mark.a.length;
}

/**
 * Same certificate check without the light-signature clause: a mark minted mid-drive
 * under an intermediate census — the arm pinned one sig, the drive's retry minted
 * under a second, the live memo already serves a third — is unwitnessed by either
 * verdict sig but still proves the caster staged. The discriminant fields re-prove
 * the live state, so a mark internally current under its OWN sig keeps the verdict
 * sound when no minted witness names its census.
 */
export function casterDepthMarkAnyCurrent(caster, camera = null) {
  const mark = caster && caster.userData ? caster.userData[DEPTH_MARK_KEY] : null;
  if (!mark) return false;
  return casterDepthMarkCurrent(caster, mark.l, camera);
}

/**
 * Generation-gated mark read for the signature collects and the compile filter:
 * the mark is the settled entry's membership proof, so a current mark settles
 * the caster with no signature mint and no staged-set probe. The generation
 * term is load-bearing — the staged set demotes wholesale on context loss, but
 * marks live on casters: after a partial re-stage under the new context, a
 * not-yet-restaged caster still carries a field-current pre-loss mark, and
 * only the generation mismatch keeps it honestly unstaged. Callers keep the
 * mint+probe path for every miss, so proof states never widen past the marks
 * the staged pass actually wrote.
 */
function casterDepthMarkSettled(caster, lightSig, camera = null) {
  const mark = caster && caster.userData ? caster.userData[DEPTH_MARK_KEY] : null;
  if (!mark || mark.g !== currentResidencyContextGeneration()) return false;
  return casterDepthMarkCurrent(caster, lightSig, camera);
}

/**
 * Flag-collect twin of collectUnstagedShadowCasters for the presented-frame policy
 * sync: same unstaged set (signature-capable casters with no current mark) without
 * paying signature mints + staged-Set probes per caster. The arm re-collects with the
 * full signature path at its own deadline — this is only the withhold decision.
 */
// Returned by collectUnstagedShadowCastersFlag when the shared node budget ran
// out mid-walk: the caller over-covers (whole-subtree withhold) instead of
// trusting a partial unstaged set — the arm's collect re-derives for real.
export const UNSTAGED_COLLECT_OVER_COVER = 'sfUnstagedCollectOverCover';
// The sentinel is a string minted where callers expect an array — a `length>0`
// or spread-style read would misinterpret it, so the only sound test is this
// identity predicate.
export function isUnstagedCollectOverCover(value) {
  return value === UNSTAGED_COLLECT_OVER_COVER;
}
const _walkBudgetAbort = new Error('sf-shadow-collect-node-budget');

export function collectUnstagedShadowCastersFlag(roots, lightSig, nodeBudget = null, camera = null) {
  let casting;
  try {
    casting = collectPotentialShadowCastSubjects(roots, nodeBudget);
  } catch (error) {
    if (error === _walkBudgetAbort) return UNSTAGED_COLLECT_OVER_COVER;
    throw error;
  }
  if (casting === UNSTAGED_COLLECT_OVER_COVER || casting.length === 0) return casting;
  const unstaged = [];
  for (const caster of casting) {
    // A caster that cannot mint a signature (no material uuid, or every material
    // invisible) also cannot draw — identical to the signatures.length===0 skip in
    // the signature collect.
    const materials = Array.isArray(caster.material) ? caster.material : [caster.material];
    let capable = false;
    for (const material of materials) {
      if (material && material.uuid && material.visible !== false) { capable = true; break; }
    }
    if (!capable) continue;
    if (!casterDepthMarkCurrent(caster, lightSig, camera)) unstaged.push(caster);
  }
  return unstaged;
}

export function lightCensusSignature(lightingScene) {
  if (!lightingScene || typeof lightingScene.traverse !== 'function') return 'l0|f0';
  // Key what the program key actually bakes: the RENDERED light set's per-type
  // counts (plus castShadow and layers mask per light), and fog kind. A light
  // under an invisible subtree never reaches projectObject — counting it would
  // re-mint the session for no real key drift; a same-count type swap (dir→point)
  // changes real keys while a bare l<n> count stays still — cold links in
  // presented frames. Sorted so traverse order can't mint spurious sigs.
  const counts = new Map();
  lightingScene.traverse((object) => {
    if (!object || object.isLight !== true) return;
    for (let node = object; node; node = node.parent) {
      if (node.visible === false) return;
    }
    const layersMask = object.layers && Number.isFinite(object.layers.mask)
      ? object.layers.mask : 1;
    const key = `${object.type || 'Light'}:${layersMask}:${object.castShadow === true ? 1 : 0}`;
    counts.set(key, (counts.get(key) || 0) + 1);
  });
  const parts = [...counts.entries()].map(([k, n]) => `${k}x${n}`).sort();
  const fog = lightingScene.fog;
  const fogKey = fog ? (fog.isFogExp2 === true ? 'fx' : 'fs') : 'f0';
  return `${fogKey}|${parts.join('|')}`;
}

// Stepped twin of lightCensusSignature: explicit-stack DFS emitting an
// identical signature — the count map is order-insensitive (sorted at mint), so
// any traversal order yields the same string. Ancestor visibility rides the
// stack entries (a light under an invisible subtree doesn't reach
// projectObject, same as the sync ancestor walk). The epoch-memoized reader
// drives this across presented beats instead of paying the atomic scene
// traverse inside whichever leg asked first.
export function* lightCensusSignatureSteps(lightingScene, yieldEvery = 512) {
  const counts = new Map();
  const every = Math.max(1, Math.floor(Number(yieldEvery) || 1));
  let visited = 0;
  const stack = [[lightingScene, true]];
  while (stack.length > 0) {
    const entry = stack.pop();
    const object = entry && entry[0];
    const ancestorVisible = entry[1];
    if (!object) continue;
    const nodeVisible = ancestorVisible && object.visible !== false;
    if (object.isLight === true && nodeVisible) {
      const layersMask = object.layers && Number.isFinite(object.layers.mask)
        ? object.layers.mask : 1;
      const key = `${object.type || 'Light'}:${layersMask}:${object.castShadow === true ? 1 : 0}`;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    const children = object.children;
    if (children) {
      for (let i = children.length - 1; i >= 0; i -= 1) stack.push([children[i], nodeVisible]);
    }
    if (++visited % every === 0) yield;
  }
  const parts = [...counts.entries()].map(([k, n]) => `${k}x${n}`).sort();
  const fog = lightingScene && lightingScene.fog;
  const fogKey = fog ? (fog.isFogExp2 === true ? 'fx' : 'fs') : 'f0';
  return `${fogKey}|${parts.join('|')}`;
}

// Seq-memoized census readers (renderer._shadowCensusForFrame) fold this into
// their validity: any mid-seq mutation of the rendered light set — precompile
// stand-in mounts/removals, a torn-down subtree that carried a light — bumps it
// once so a same-seq memo can't serve the pre-mutation signature.
let shadowCensusMutationEpoch = 0;
export function noteShadowCensusLightMutation() {
  shadowCensusMutationEpoch += 1;
}
export function shadowCensusEpoch() {
  return shadowCensusMutationEpoch;
}

// The variant substring's inputs are ~9 primitive reads — intern it per material
// so repeat collects on the same casters don't re-alloc the discriminant string
// every slice. A mutation that changes any input re-mints under the new bits.
const _depthVariantCache = new WeakMap();
function casterDepthVariant(material) {
  const bits = [
    material.alphaTest > 0 ? 1 : 0,
    material.alphaTest > 0 && material.map ? 1 : 0,
    material.alphaTest > 0 && material.alphaMap ? 1 : 0,
    material.displacementMap && material.displacementScale !== 0 ? 1 : 0,
    material.alphaToCoverage === true ? 1 : 0,
    material.clipShadows === true ? 1 : 0,
    material.side == null ? 0 : material.side,
    material.shadowSide == null ? 0 : material.shadowSide,
    material.alphaHash === true ? 1 : 0,
    material.vertexColors === true ? 1 : 0,
  ];
  const cached = _depthVariantCache.get(material);
  if (cached && cached.bits.length === bits.length
      && cached.bits.every((bit, i) => bit === bits[i])) return cached.variant;
  const variant = `a${bits[0]}`
    + `m${bits[1]}`
    + `x${bits[2]}`
    + `d${bits[3]}`
    + `c${bits[4]}`
    + `p${bits[5]}`
    + `s${bits[6]}`
    + `h${bits[7]}`
    + `z${bits[8]}`
    + `v${bits[9]}`;
  _depthVariantCache.set(material, { bits, variant });
  return variant;
}

function casterDepthSignatures(caster, lightSig) {
  const kind = caster.isSkinnedMesh === true ? 'sk'
    : (caster.isInstancedMesh === true ? 'in' : 'me');
  const geometry = caster.geometry;
  const morph = geometry && geometry.morphAttributes && Object.keys(geometry.morphAttributes).length > 0
    ? 'm1' : 'm0';
  const custom = caster.customDepthMaterial && caster.customDepthMaterial.uuid
    ? `|cdm:${caster.customDepthMaterial.uuid}` : '';
  const materials = Array.isArray(caster.material) ? caster.material : [caster.material];
  const layerMask = caster.layers && Number.isFinite(caster.layers.mask) ? caster.layers.mask : 1;
  const signatures = [];
  for (const material of materials) {
    if (!material || !material.uuid) continue;
    // Invisible materials mint no depth program — no signature either, so a later
    // visibility flip produces a fresh unstaged signature instead of inheriting a mark.
    if (material.visible === false) continue;
    // Variant discriminants mirror getDepthMaterial's clone rules: a post-stage
    // mutation that swaps which depth program links (alphaTest gating map/alphaMap,
    // displacement, alphaToCoverage, clipShadows, side/shadowSide winding) re-keys the
    // signature so the caster re-stages instead of linking cold in a presented frame.
    const variant = casterDepthVariant(material);
    signatures.push(`${material.uuid}|${kind}|${morph}${custom}|ly:${layerMask}|${variant}|${lightSig}`);
  }
  return signatures;
}

/**
 * Casters under `subjects` whose depth variant was never staged under the live light
 * census. The caller pays the staging ceremony only when this returns non-empty; a
 * pass whose casters are all recorded skips it outright. Material identity is keyed by
 * uuid, so a mesh re-minted with a different material (attach job, skin swap) reports
 * unstaged again — a false 'ready' is the in-round depth-link brick, never trusted.
 */
export function collectUnstagedShadowCasters(renderer, subjects, lightingScene, lightSigOverride = undefined, nodeBudget = null, camera = null) {
  let casting;
  try {
    casting = collectPotentialShadowCastSubjects(subjects, nodeBudget);
  } catch (error) {
    if (error === _walkBudgetAbort) return UNSTAGED_COLLECT_OVER_COVER;
    throw error;
  }
  if (casting === UNSTAGED_COLLECT_OVER_COVER) return UNSTAGED_COLLECT_OVER_COVER;
  if (casting.length === 0) return [];
  const staged = stagedDepthSignaturesFor(renderer);
  if (!staged || staged.size === 0) return casting;
  const lightSig = typeof lightSigOverride === 'string' ? lightSigOverride : lightCensusSignature(lightingScene);
  const unstaged = [];
  for (const caster of casting) {
    // Settled membership first: a generation-current mark proves this exact
    // discriminant set staged, so the mint + staged-set probe below is spent
    // only on casters with no current certificate (new, mutated, or restaging
    // after a context loss). A miss falls through to the identical mint path.
    if (casterDepthMarkSettled(caster, lightSig, camera)) continue;
    const signatures = casterDepthSignatures(caster, lightSig);
    if (signatures.length === 0) continue;
    if (signatures.some((signature) => !staged.has(signature))) {
      noteCollectDepthVerdict(caster, lightSig);
      unstaged.push(caster);
    }
  }
  return unstaged;
}

/**
 * Bulk twin of collectUnstagedShadowCasters: `roots` bounds scene membership, while
 * one stepped DFS visits only the reachable pending forest. Nested pending roots
 * share a walk; unrelated scene branches never spend the collection budget.
 * Subject verdicts and the staged-signature compare mirror the per-root variant
 * exactly: a caster incapable of minting signatures is skipped (identical to the
 * signatures.length===0 path), and an empty staged set unstages every castable
 * (the early-return shape). `pendingSet` membership rides an ancestor climb per
 * caster — a mesh nested inside two pending roots attributes to both, matching the
 * union of two per-root collects.
 *
 * Budget exhaustion is a partial result, not an abort: `completedRoots` only names
 * roots whose 'exit' marker popped (their whole subtree walked), so the caller
 * trusts a completed root's set wholesale and runs the ordinary collect for any
 * root the walk never finished — no torn-subtree reads.
 */
export function* collectUnstagedShadowCastersBulkSteps(roots, pendingSet, renderer, lightSig, nodeBudget = null, yieldEvery = 512, camera = null) {
  const list = Array.isArray(roots) ? roots : [roots];
  const boundaries = new Set(list);
  const reachable = new Set();
  for (const root of pendingSet) {
    for (let ancestor = root; ancestor; ancestor = ancestor.parent) {
      if (boundaries.has(ancestor)) {
        reachable.add(root);
        break;
      }
    }
  }
  const forest = [];
  for (const root of reachable) {
    let covered = false;
    for (let ancestor = root.parent; ancestor; ancestor = ancestor.parent) {
      if (reachable.has(ancestor)) {
        covered = true;
        break;
      }
    }
    if (!covered) forest.push(root);
  }
  const seen = new Set();
  const unstagedByRoot = new Map();
  const completedRoots = new Set();
  const staged = stagedDepthSignaturesFor(renderer);
  const every = Math.max(1, Math.floor(Number(yieldEvery) || 1));
  let visited = 0;
  const stack = [];
  for (let i = forest.length - 1; i >= 0; i -= 1) {
    stack.push([forest[i], 'enter']);
  }
  while (stack.length > 0) {
    const entry = stack.pop();
    const object = entry[0];
    if (entry[1] === 'exit') {
      if (pendingSet.has(object)) completedRoots.add(object);
      continue;
    }
    if (object) {
      if (pendingSet.has(object)) stack.push([object, 'exit']);
      const drawable = object.isMesh === true
        || object.isSkinnedMesh === true
        || object.isInstancedMesh === true;
      if (drawable && !seen.has(object)) {
        seen.add(object);
        // Identical verdict chain to collectPotentialShadowCastSubjectsSteps.
        if (!('geometry' in object && object.geometry == null)) {
          if (!shadowCastExcluded(object.userData)) {
            const materials = Array.isArray(object.material) ? object.material : [object.material];
            if (materials.some(materialCanCastShadow)) {
              let unstagedMesh = false;
              if (!staged || staged.size === 0) {
                unstagedMesh = true;
              } else if (casterDepthMarkSettled(object, lightSig, camera)) {
                // Settled membership (see collectUnstagedShadowCasters): the
                // generation-current mark proves staged; skip the mint+probe.
                unstagedMesh = false;
              } else {
                const signatures = casterDepthSignatures(object, lightSig);
                unstagedMesh = signatures.length > 0
                  && signatures.some((signature) => !staged.has(signature));
                if (unstagedMesh) noteCollectDepthVerdict(object, lightSig);
              }
              if (unstagedMesh) {
                // The climb visits every pending ancestor — a mesh inside nested pending
                // roots joins each root's set, the same union two per-root collects mint.
                for (let p = object; p; p = p.parent) {
                  if (pendingSet.has(p)) {
                    let set = unstagedByRoot.get(p);
                    if (!set) unstagedByRoot.set(p, (set = []));
                    set.push(object);
                  }
                }
              }
            }
          }
        }
      }
      const children = object.children;
      if (children) {
        for (let i = children.length - 1; i >= 0; i -= 1) stack.push([children[i], 'enter']);
      }
    }
    if (nodeBudget && (nodeBudget.remaining -= 1) < 0) {
      return { unstagedByRoot, completedRoots, partial: true };
    }
    if (++visited % every === 0) yield;
  }
  return { unstagedByRoot, completedRoots, partial: false };
}

function markCastersDepthStaged(renderer, casting, lightingScene, drawnDepthObjects = null, camera = null, lightSigOverride = undefined) {
  if (!renderer || !casting || casting.length === 0) return;
  const staged = stagedDepthSignaturesFor(renderer, true);
  const lightSig = typeof lightSigOverride === 'string' ? lightSigOverride : lightCensusSignature(lightingScene);
  for (const caster of casting) {
    // Only signatures whose depth draw the pass actually observed: marking a caster
    // that never drew would certify readiness never proved — when its material mutates
    // into a drawable state its variant would link inside a presented frame. The one
    // undrawn class the signature can express is a layer-set mismatch vs the stage
    // camera (the pass tests object.layers against the live camera's layers): that
    // attempted state is marked under its mask term and a layer flip re-keys it.
    // Anything else undrawn stays unmarked — under-marking only re-runs the cheap rescan.
    if (drawnDepthObjects && !drawnDepthObjects.has(caster)) {
      const layerMiss = camera && camera.layers && caster.layers
        && !caster.layers.test(camera.layers);
      if (!layerMiss) continue;
    }
    for (const signature of casterDepthSignatures(caster, lightSig)) {
      stagedDepthSignatureAdd(staged, signature);
    }
    writeDepthMark(caster, lightSig, camera);
  }
}

/**
 * Order a staging slice by current depth-binding identity (the caster's live
 * signature set, generation included): casters that will bind the same depth
 * program consecutively pay one bind in the staged render instead of
 * alternating programs per caster. Stable within a group and groups keep
 * first-appearance order, so homes, marks and receipts are unchanged — only
 * draw order inside the private pass moves. Computed fresh per slice from
 * live discriminants, never cached across drives or a context loss: a
 * generation flip mid-drive re-mints under the new context on the retry.
 * Casters that mint no signature share the empty group, exactly as the
 * filter treats them.
 */
function groupCastersByBindingIdentity(casting, lightSig) {
  if (!Array.isArray(casting) || casting.length < 2) return casting;
  const generation = currentResidencyContextGeneration();
  const groups = new Map();
  for (const caster of casting) {
    const key = `${generation}|${casterDepthSignatures(caster, lightSig || '').join('\n')}`;
    let group = groups.get(key);
    if (!group) groups.set(key, (group = []));
    group.push(caster);
  }
  if (groups.size < 2) return casting;
  const grouped = [];
  for (const group of groups.values()) grouped.push(...group);
  return grouped;
}

export function compileShadowDepthPipelines(options = {}) {
  // syncDrive: a synchronous caller gains nothing from sub-batched slices — run
  // one atomic reparent→render→restore pass like before (yields unwind inline).
  const iterator = compileShadowDepthPipelinesSteps({ ...options, syncDrive: true });
  let step = iterator.next();
  while (!step.done) step = iterator.next();
  return step.value;
}

// lightSig-keyed staging sessions: consecutive drives under an unchanged
// census share one staging scene + cloned light set + warmed render state
// instead of re-paying mint/census-render/restore per leg. WeakMap-keyed on
// renderer so a dead renderer releases the session with it; entries close on
// signature or census-epoch drift.
const _depthStageSessions = new WeakMap();

// The arm closes the held session once its drain empties; the next arm remints
// under the live census rather than staging under a stale light set.
export function closeShadowDepthStagingSession(renderer) {
  const held = _depthStageSessions.get(renderer);
  if (!held) return;
  _depthStageSessions.delete(renderer);
  try { held.session.close(); } catch (_) { /* best effort */ }
}

// Stepped twin: the caster census, the staged-lights census and the mark
// signature census (one fused whole-scene walk) yield per 512 visited nodes,
// so async drives pace the ceremony under their slice clocks. Everything from
// the reparent captures to the finally restore stays inside one synchronous
// window — a suspended generator must never leave live lights parked in
// staging or castShadow flags forced on the live scene.
export function* compileShadowDepthPipelinesSteps(options = {}) {
  const renderer = options.renderer;
  const light = options.light;
  const camera = options.camera;
  const subjects = options.subjects;
  const captureObjectHome = options.captureObjectHome;
  const restoreObjectHome = options.restoreObjectHome;
  const shadowMap = renderer && renderer.shadowMap;
  const forceEnable = options.forceEnable === true;
  if (!shadowMap || !light) {
    return { skipped: true, reason: 'shadow depth compiler unavailable', subjects: 0, aborted: true };
  }
  const previousEnabled = shadowMap.enabled;
  const previousCastShadow = light.castShadow;
  if (!forceEnable && (previousEnabled !== true || previousCastShadow !== true)) {
    return { skipped: true, reason: 'directional shadows inactive', subjects: 0, aborted: true };
  }
  // The caster census walks every subject's subtree — run it only after the cheap
  // flag checks above have ruled the pass out entirely. A driver minting retries
  // can hoist the light-independent collect to drive entry via precollectedCasting
  // so drift retries re-pay only the light census + session mint.
  const casting = options.precollectedCasting
    || (yield* collectPotentialShadowCastSubjectsSteps(subjects));
  // Zero casters means zero depth programs to link — the staging ceremony (whole-scene
  // light traverse, reparenting, census render) is net-zero work then, even under
  // forceEnable whose enabled flag restores in finally anyway.
  if (casting.length === 0) {
    return { skipped: true, reason: 'no shadow-casting subjects', subjects: 0, aborted: true };
  }
  // lightSigEpoch stamps the census epoch the caller's signature was minted under. A
  // light mutation landing inside any yield window below leaves stagedLights and the
  // claimed signature describing different scenes — the driver aborts and re-mints
  // rather than mark casters under a census the staged set doesn't satisfy.
  const lightSigEpoch = Number.isFinite(options.lightSigEpoch) ? options.lightSigEpoch : null;
  const censusStale = () => lightSigEpoch !== null && shadowCensusEpoch() !== lightSigEpoch;
  if (censusStale()) {
    return { skipped: true, reason: 'light-census-drifted-mid-pass', subjects: 0, stale: true, aborted: true };
  }
  // three bakes the rendered scene's light counts (numDirLights/numPointLights/…) and fog flags
  // into EVERY program key — including depth variants. The live scene runs 3 directional + 8
  // pooled point lights under FogExp2; a staging scene holding only the key light produces keys
  // no live draw can ever hit (the +21s LivingHull/StaticGroup/pool NOVELs). Stage the real
  // scene's full light set + fog so the linked keys are identical to live.
  const lightingScene = options.lightingScene || null;
  const lightSigOverride = typeof options.lightSigOverride === 'string' ? options.lightSigOverride : null;
  const stagedLights = [];
  // A live session under a caller-minted signature already carries the cloned
  // light set + warmed render state — the whole-scene census below only feeds
  // a fresh mint, so a reusable session skips the traverse entirely. The minted
  // key light is part of the session key: a drive for a different light under
  // an identical signature would otherwise stage the wrong key light.
  let heldSession = _depthStageSessions.get(renderer);
  const reusableSession = !!(heldSession && lightSigOverride !== null
    && heldSession.sig === lightSigOverride && heldSession.epoch === shadowCensusEpoch()
    && heldSession.light === light);
  // One stepped walk mints the staged-light set and — when no lightSigOverride
  // was supplied — the rendered-set signature terms the mark takes. It replaces
  // the two whole-scene traverses the sync caller paid (stagedLights +
  // lightCensusSignature) with one census of identical verdicts.
  const sigCounts = lightSigOverride === null ? new Map() : null;
  if (!reusableSession && lightingScene && typeof lightingScene.traverse === 'function') {
    const stack = [lightingScene];
    let censusVisited = 0;
    while (stack.length > 0) {
      const object = stack.pop();
      if (object && object.isLight === true) {
        if (object !== light) stagedLights.push(object);
        if (sigCounts) {
          let rendered = true;
          for (let node = object; node; node = node.parent) {
            if (node.visible === false) { rendered = false; break; }
          }
          if (rendered) {
            const layersMask = object.layers && Number.isFinite(object.layers.mask)
              ? object.layers.mask : 1;
            const key = `${object.type || 'Light'}:${layersMask}:${object.castShadow === true ? 1 : 0}`;
            sigCounts.set(key, (sigCounts.get(key) || 0) + 1);
          }
        }
      }
      const children = object && object.children;
      if (children) {
        for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
      }
      if (++censusVisited % 512 === 0) {
        yield;
        if (censusStale()) {
          return { skipped: true, reason: 'light-census-drifted-mid-pass', subjects: 0, stale: true, aborted: true };
        }
      }
    }
  }
  // Query-side unstaged checks read the light census off the LIVE scene. The mark must
  // take the same census here — before the reparent loop strips every non-key light into
  // staging — or staged.has() can never hit and every later pass re-runs the ceremony.
  const markLightSig = lightSigOverride !== null ? lightSigOverride
    : (lightingScene
      ? (typeof lightingScene.traverse === 'function'
        ? `${lightingScene.fog ? (lightingScene.fog.isFogExp2 === true ? 'fx' : 'fs') : 'f0'}|${
          [...sigCounts.entries()].map(([k, n]) => `${k}x${n}`).sort().join('|')}`
        : 'l0|f0')
      // lightCensusSignature(null) mints 'l0|f0' — a null-scene mark that minted ''
      // would miss every staged entry at query time and churn withholds forever.
      : 'l0|f0');
  if (typeof renderer.render !== 'function' || !camera
      || typeof captureObjectHome !== 'function' || typeof restoreObjectHome !== 'function') {
    return { skipped: true, reason: 'shadow depth compiler unavailable', subjects: 0, aborted: true };
  }

  const THREE = options.THREE;
  if (!THREE || typeof THREE.Scene !== 'function') {
    return { skipped: true, reason: 'THREE.Scene unavailable for depth staging', subjects: 0, aborted: true };
  }
  // Last bail before the atomic slice — reparent/render/mark inside
  // session.slice() is yield-free, so a drift detected here is the final
  // chance to stay uncommitted. A stale abort also retires any held session:
  // its census is the same drifted one.
  if (censusStale()) {
    if (heldSession) {
      heldSession.session.close();
      _depthStageSessions.delete(renderer);
      heldSession = null;
    }
    return { skipped: true, reason: 'light-census-drifted-mid-pass', subjects: 0, stale: true, aborted: true };
  }
  // Stage only genuinely missing depth variants. A caster whose every signature is
  // already recorded under this census linked its depth program on an earlier drive
  // (the opening runs this ceremony per leg — cook, exact submission, post-settle
  // sweep — over substantially the same set); re-rendering it into the private map
  // proves nothing new. Signatures mint from the caster's live discriminant set, so a
  // material/kind/morph/layer change re-keys and re-stages; the staged set is
  // generation-stamped, so a context loss re-stages everything. Casters that mint no
  // signature keep today's slice path untouched. The session's accumulated evidence
  // rides along so a fully-staged drive still reports the keys it linked earlier
  // under this same census — receipts read them as captured-work evidence.
  let stageCasting = casting;
  let filteredStaged = 0;
  const stagedSignatures = stagedDepthSignaturesFor(renderer);
  if (stagedSignatures && stagedSignatures.size) {
    stageCasting = [];
    for (const caster of casting) {
      // Arm provenance: the arm's collect already minted this caster's signatures
      // under this census+generation and proved it unstaged — consuming that
      // verdict includes the caster with no second mint (see
      // noteCollectDepthVerdict). Casters with no verdict (cook/opening legs)
      // pay the live mint+skip filter below exactly as before.
      if (consumeCollectDepthVerdict(caster, markLightSig)) {
        stageCasting.push(caster);
        continue;
      }
      // Settled membership before the mint: a generation-current mark under
      // this census proves the caster's live discriminant set already linked
      // its depth program — count it filtered without re-minting signatures
      // to re-prove the same verdict every leg over the same fleet. Any miss
      // (new, mutated, pre-loss mark) pays the identical mint+skip below.
      if (casterDepthMarkSettled(caster, markLightSig, camera)) {
        filteredStaged += 1;
        continue;
      }
      const signatures = casterDepthSignatures(caster, markLightSig);
      if (signatures.length > 0 && signatures.every((signature) => stagedSignatures.has(signature))) {
        filteredStaged += 1;
        continue;
      }
      stageCasting.push(caster);
    }
  }
  // Evidence is valid under the same signature + light + context generation (the
  // epoch also bumps on position-only light moves, which mint no new program keys).
  const sessionEvidence = (heldSession && heldSession.evidence
    && heldSession.sig === markLightSig && heldSession.light === light
    && heldSession.generation === currentResidencyContextGeneration())
    ? heldSession.evidence : null;
  if (filteredStaged && stageCasting.length === 0) {
    return {
      skipped: false,
      subjects: 0,
      programCacheKeys: sessionEvidence ? [...sessionEvidence.keys].sort() : [],
      programBindingFailures: [],
      stagedNames: sessionEvidence ? [...sessionEvidence.names] : [],
      stagedKeys: sessionEvidence ? [...sessionEvidence.stagedKeys] : [],
      // Nothing drew this drive, so no draw was witnessed: null keeps consumers
      // from minting undrawn verdicts off an empty drawn set.
      drawn: null,
    };
  }
  // Session amortization: consecutive drives under an unchanged census share
  // the staging scene + cloned light set + warmed render state — each leg
  // slices its casters instead of re-paying mint + census render + restore per
  // drive. Signature or census-epoch drift closes and re-mints.
  if (heldSession && (heldSession.sig !== markLightSig
      || heldSession.epoch !== shadowCensusEpoch()
      || heldSession.light !== light
      || heldSession.generation !== currentResidencyContextGeneration())) {
    heldSession.session.close();
    _depthStageSessions.delete(renderer);
    heldSession = null;
  }
  if (!heldSession) {
    const session = createShadowDepthStagingSession({
      renderer,
      light,
      camera,
      lightingScene,
      THREE,
      captureObjectHome,
      restoreObjectHome,
      stagingName: options.stagingName,
      lightSig: markLightSig,
      stagedLights,
      collectDiagnostics: options.collectDiagnostics === true,
    });
    if (!session) {
      return { skipped: true, reason: 'shadow depth staging unavailable', subjects: 0, aborted: true };
    }
    heldSession = {
      session, sig: markLightSig, epoch: shadowCensusEpoch(), light,
      generation: currentResidencyContextGeneration(),
      evidence: { keys: new Set(), names: new Set(), stagedKeys: new Set() },
    };
    _depthStageSessions.set(renderer, heldSession);
  }
  let sliced;
  if (options.syncDrive === true || typeof heldSession.session.sliceSteps !== 'function') {
    sliced = heldSession.session.slice(stageCasting, { forceEnable });
  } else {
    // Sub-batched slices: each ≤32-caster pass restores live state before the
    // yield, so a suspended drive never holds reparented casters or forced
    // castShadow flags — and a census drift between passes aborts cleanly.
    sliced = yield* heldSession.session.sliceSteps(stageCasting, { forceEnable, stale: censusStale });
  }
  if (sliced.skipped === true) {
    return {
      skipped: true,
      reason: sliced.reason || 'shadow depth staging slice skipped',
      subjects: 0,
      ...(sliced.stale === true ? { stale: true } : {}),
      ...(sliced.aborted === true ? { aborted: true } : {}),
    };
  }
  // Accumulate this drive's evidence on the session: a later drive that finds every
  // caster already staged reports these same keys instead of an empty receipt.
  if (!heldSession.evidence) {
    heldSession.evidence = { keys: new Set(), names: new Set(), stagedKeys: new Set() };
  }
  for (const key of sliced.programCacheKeys || []) heldSession.evidence.keys.add(key);
  for (const name of sliced.stagedNames || []) heldSession.evidence.names.add(name);
  for (const key of sliced.stagedKeys || []) heldSession.evidence.stagedKeys.add(key);
  return {
    skipped: false,
    subjects: sliced.subjects ?? stageCasting.length,
    programCacheKeys: [...heldSession.evidence.keys].sort(),
    programBindingFailures: sliced.programBindingFailures || [],
    // Diagnostic: which named instanced families actually drew in the staged pass — a NOVEL
    // link on a listed name proves the program key drifted, an absent name proves it never drew.
    stagedNames: sliced.stagedNames || [],
    stagedKeys: sliced.stagedKeys || [],
    // Offered casters that actually drew in the staged ortho (null when the
    // draw couldn't be witnessed) — the caller mints drawability evidence.
    // When this drive filtered already-staged casters out of the slice, their
    // draws were not witnessed here — null (unwitnessed) rather than a partial
    // drawn set that would brand staged casters undrawn.
    drawn: filteredStaged ? null : (sliced.drawn || null),
  };
}

export function armAdmissionShadows(options = {}) {
  const renderer = options.renderer;
  const light = options.light;
  const shadowMap = renderer && renderer.shadowMap;
  if (!shadowMap || !light || options.enabled !== true) return () => {};
  const previousEnabled = shadowMap.enabled;
  const previousCastShadow = light.castShadow;
  const previousNeedsUpdate = light.shadow ? light.shadow.needsUpdate : undefined;
  shadowMap.enabled = true;
  light.castShadow = true;
  return () => {
    shadowMap.enabled = previousEnabled;
    light.castShadow = previousCastShadow;
    if (light.shadow && previousNeedsUpdate !== undefined) light.shadow.needsUpdate = previousNeedsUpdate;
  };
}

/**
 * A burst-scoped depth-staging session: consecutive promote arms share ONE staging
 * scene + census render instead of re-paying the reparent/warm/restore ceremony per
 * arm. The live scene's lights are CLONED into staging (arms hold it across
 * presents — borrowed lights would blank live lighting); program keys bake type
 * counts + fog, not identity, so clone proxies key identically to live draws.
 * Invalidate on a light-census-signature change or shadow disable; always close()
 * when the drain empties.
 */
export function createShadowDepthStagingSession(options = {}) {
  const renderer = options.renderer;
  const light = options.light;
  const camera = options.camera;
  const lightingScene = options.lightingScene || null;
  const THREE = options.THREE;
  const captureObjectHome = options.captureObjectHome;
  const restoreObjectHome = options.restoreObjectHome;
  if (!renderer || !camera || !THREE || typeof THREE.Scene !== 'function'
      || typeof renderer.render !== 'function'
      || typeof captureObjectHome !== 'function' || typeof restoreObjectHome !== 'function'
      || (lightingScene ? typeof lightingScene.traverse !== 'function'
        : !Array.isArray(options.stagedLights))) {
    return null;
  }
  const shadowMap = renderer.shadowMap;
  const stagedKeyLight = admissionKeyLight(renderer, light, THREE);
  if (!stagedKeyLight) return null;
  const stagedLights = [];
  // A caller that already walked the light census (the stepped drive's own
  // yieldable traverse) hands its set in — the mint then never re-walks the
  // scene.
  if (Array.isArray(options.stagedLights)) {
    for (const sceneLight of options.stagedLights) {
      if (sceneLight && sceneLight.isLight === true && sceneLight !== light) stagedLights.push(sceneLight);
    }
  } else {
    lightingScene.traverse((object) => {
      if (object && object.isLight === true && object !== light) stagedLights.push(object);
    });
  }
  const staging = new THREE.Scene();
  staging.name = options.stagingName || 'SF_ShadowDepthStagingSession';
  const colorOverride = admissionOverrideMaterial(THREE);
  if (colorOverride) staging.overrideMaterial = colorOverride;
  if (lightingScene && lightingScene.fog) staging.fog = lightingScene.fog;
  const restoreVisibility = revealSubjectForCompile(staging);
  staging.add(stagedKeyLight);
  if (stagedKeyLight.target && stagedKeyLight.target.isObject3D === true) {
    staging.add(stagedKeyLight.target);
  }
  for (const sceneLight of stagedLights) {
    const clone = typeof sceneLight.clone === 'function' ? sceneLight.clone() : null;
    if (!clone) continue;
    // The other lights contribute their structural census, not additional depth passes. Their
    // cloned maps must neither consume the live owner's pending request nor allocate a fresh
    // map for every staging session. Keep castShadow stable for the exact shader key.
    if (clone.shadow) {
      clone.shadow.autoUpdate = false;
      clone.shadow.needsUpdate = false;
    }
    if (sceneLight.target && sceneLight.target.isObject3D === true && clone.target) {
      // clone() aliases the source target — give the clone its own so the live
      // target object never leaves the scene across presents.
      const targetClone = new THREE.Object3D();
      targetClone.position.copy(sceneLight.target.position);
      clone.target = targetClone;
      staging.add(targetClone);
    }
    staging.add(clone);
  }
  const previousTarget = typeof renderer.getRenderTarget === 'function' ? renderer.getRenderTarget() : null;
  const scratch = admissionScratchTarget(THREE);
  if (scratch && typeof renderer.setRenderTarget === 'function') renderer.setRenderTarget(scratch);
  // Draw-capture is installed only inside slice() — a session held across
  // drives must never tax live draws with the binding hook. The name/key sets
  // are diagnostics-only: without collectDiagnostics a session just counts
  // draws (and keeps the programCacheKeys contract callers read).
  const collectDiagnostics = options.collectDiagnostics === true;
  const drawnNames = collectDiagnostics ? new Set() : null;
  const drawnKeys = collectDiagnostics ? new Set() : null;
  const programCacheKeys = new Set();
  // Draw uuids, not live Object3D refs — a held session must not pin a staged
  // caster's JS tree for its whole lifetime when only the count is ever read.
  const drawnDepthObjects = collectDiagnostics ? new Set() : null;
  let drawnDepthCount = 0;
  let renderedMaterials = 0;
  let missingProgramBindings = 0;
  try {
    staging.updateMatrixWorld(true);
    // Same census trick as the single-shot compile: WebGLShadowMap runs before
    // setupLights(), so a never-rendered staging scene bakes empty light counts into
    // depth program keys. One lights-only render populates this scene's persistent
    // render state for the whole session.
    const censusRenderEnabled = shadowMap.enabled;
    shadowMap.enabled = false;
    renderer.render(staging, camera);
    shadowMap.enabled = censusRenderEnabled;
    // The main render path re-binds its own target each presented frame; the
    // session re-binds scratch inside every slice instead of holding it.
    if (typeof renderer.setRenderTarget === 'function') renderer.setRenderTarget(previousTarget || null);
  } catch (error) {
    restoreVisibility();
    if (typeof staging.clear === 'function') staging.clear();
    if (typeof renderer.setRenderTarget === 'function') renderer.setRenderTarget(previousTarget || null);
    // The staged draw's failure propagates like the single-shot compile's — a
    // caller must see the render fault, not a silent deferral.
    throw error;
  }
  let closed = false;
  /** Stage one root slice: reparent casters, render, mark observed draws, restore. */
  const runSlice = (casting, sliceOpts = null) => {
      if (closed) {
        return { skipped: true, reason: 'session-closed-mid-drive', subjects: 0, aborted: true };
      }
      if (!Array.isArray(casting) || casting.length === 0) {
        return { skipped: false, subjects: 0 };
      }
      // The casting list can outlive a prior yield. BatchedMesh.dispose() nulls
      // the data textures while its Object3D can remain referenced by that
      // snapshot, so revalidate immediately before reparenting/rendering.
      casting = casting.filter(usableBatchSubject);
      if (casting.length === 0) return { skipped: false, subjects: 0, drawn: [] };
      // Batch by current binding identity inside the slice: same-program
      // casters draw consecutively (one bind per identity in this pass).
      casting = groupCastersByBindingIdentity(casting, options.lightSig);
      // Without forceEnable the render runs under the live shadowMap.enabled —
      // disabled draws nothing, so zero marks land: the drive must not turn an
      // un-run leg into an undrawable verdict.
      if ((!sliceOpts || sliceOpts.forceEnable !== true)
          && (!shadowMap || shadowMap.enabled !== true)) {
        return { skipped: true, reason: 'shadow-map-disabled', subjects: 0, aborted: true };
      }
      const homes = casting.map((root) => captureObjectHome(root));
      const restoreCasters = casting.map((root) => revealSubjectForCompile(root));
      const castShadowRestore = [];
      for (const object of casting) {
        if (object.castShadow !== true) {
          castShadowRestore.push(object);
          object.castShadow = true;
        }
      }
      const sliceDrawn = new Set();
      const sliceNames = new Set();
      const sliceKeys = new Set();
      const slicePrograms = new Set();
      let sliceRendered = 0;
      let sliceMissing = 0;
      const originalRenderBufferDirect = typeof renderer.renderBufferDirect === 'function'
        ? renderer.renderBufferDirect
        : null;
      if (originalRenderBufferDirect) {
        renderer.renderBufferDirect = function captureShadowProgramBinding(...args) {
          const drawn = args[4];
          const material = args[3];
          let result;
          try {
            result = originalRenderBufferDirect.apply(this, args);
          } catch (error) {
            preserveShadowDrawFailure(error, renderer, material, drawn);
            throw error;
          }
          renderedMaterials += 1;
          sliceRendered += 1;
          const depthDraw = args[1] == null;
          if (depthDraw && drawn) {
            sliceDrawn.add(drawn);
            drawnDepthCount += 1;
            if (drawnDepthObjects) drawnDepthObjects.add(drawn.uuid);
            if (typeof drawn.name === 'string' && drawn.name) {
              if (drawnNames) drawnNames.add(drawn.name);
              sliceNames.add(drawn.name);
            }
          }
          let program = null;
          try {
            program = renderer.properties && typeof renderer.properties.get === 'function'
              ? renderer.properties.get(material)?.currentProgram
              : null;
          } catch (_) { /* The real shadow draw succeeded; report its missing binding fail-closed. */ }
          const key = program && (program.cacheKey || (program.id != null ? `id:${program.id}` : ''));
          if (key) {
            programCacheKeys.add(String(key));
            slicePrograms.add(String(key));
            if (depthDraw && drawn && drawnKeys && /CommonRockInstances|LivingHull|Wreck_Batch/.test(drawn.name || '')) {
              const source = drawn.material;
              const k = `${drawn.name}|key:${String(key)}|side:${source && source.side}|shadowSide:${source && source.shadowSide}|map:${!!(source && source.map)}|depthType:${material && material.type}`;
              drawnKeys.add(k);
              sliceKeys.add(k);
            }
          } else {
            missingProgramBindings += 1;
            sliceMissing += 1;
          }
          return result;
        };
      }
      const previousNeedsUpdate = shadowMap.needsUpdate;
      const previousEnabled = shadowMap.enabled;
      const slicePrevTarget = typeof renderer.getRenderTarget === 'function'
        ? renderer.getRenderTarget() : null;
      if (scratch && typeof renderer.setRenderTarget === 'function') renderer.setRenderTarget(scratch);
      try {
        if (sliceOpts && sliceOpts.forceEnable === true) shadowMap.enabled = true;
        // Re-seat the staged key light per slice: the live rig re-poses per
        // quantized follow cell and the ortho extent re-derives per sector, so a
        // session minted arms ago would otherwise render under a frozen ortho —
        // casters inside the live shadow volume but outside the stale one could
        // never mark. Same clone, ~10 field copies + one projection rebuild.
        admissionKeyLight(renderer, light, THREE);
        for (const root of casting) staging.add(root);
        if (staging.userData) staging.userData.sfShadowCastSubset = new Set(casting);
        staging.updateMatrixWorld(true);
        shadowMap.needsUpdate = true;
        if (stagedKeyLight.shadow) stagedKeyLight.shadow.needsUpdate = true;
        renderer.render(staging, camera);
        markCastersDepthStaged(renderer, casting, lightingScene, sliceDrawn, camera, options.lightSig);
        const failures = [];
        if (casting.length > 0 && !originalRenderBufferDirect) {
          failures.push(`shadow-depth:${casting.length}:render-buffer-direct-unavailable`);
        } else if (sliceMissing > 0) {
          failures.push(`shadow-depth:${sliceMissing}/${sliceRendered}:unprepared-program-binding`);
        }
        return {
          skipped: false,
          subjects: casting.length,
          programCacheKeys: [...slicePrograms].sort(),
          programBindingFailures: failures,
          stagedNames: [...sliceNames]
            .filter((name) => /CommonRockInstances|LivingHull|InstancePool|Wreck_Batch/.test(name)),
          stagedKeys: [...sliceKeys],
          // The casters that actually drew in the staged ortho — an offered
          // subject absent from this set can never mint a mark under this
          // census. null when the draw couldn't be witnessed (no
          // renderBufferDirect to intercept) so consumers mint no evidence.
          drawn: originalRenderBufferDirect ? [...sliceDrawn] : null,
        };
      } finally {
        if (originalRenderBufferDirect) renderer.renderBufferDirect = originalRenderBufferDirect;
        shadowMap.enabled = previousEnabled;
        shadowMap.needsUpdate = previousNeedsUpdate;
        if (typeof renderer.setRenderTarget === 'function') renderer.setRenderTarget(slicePrevTarget || null);
        for (const root of casting) {
          if (root && root.parent === staging) staging.remove(root);
        }
        for (const object of castShadowRestore) object.castShadow = false;
        for (const restore of restoreCasters) restore();
        for (const home of homes) {
          // A canonical owner can retire the batch during the render callback. Its old home
          // is no longer valid; restoring it would reattach a mesh whose data textures are gone.
          if (!isRetiredRigidOpaqueBatch(home?.object)) restoreObjectHome(home);
        }
      }
  };
  return {
    get lightSig() { return options.lightSig || ''; },
    slice: runSlice,
    /**
     * Stepped twin of slice(): ≤32 casters per sub-pass, each running the full
     * reparent→render→mark→restore cycle before the yield — a suspended drive
     * never holds reparented casters or forced castShadow flags across the gap,
     * and a census drift between passes aborts instead of staging under a
     * light set that no longer exists.
     */
    *sliceSteps(casting, sliceOpts = null) {
      // A closed session can't land marks — `aborted` keeps the driver from
      // rendering the undrawable verdict on a leg that never ran.
      if (closed) {
        return { skipped: true, reason: 'session-closed-mid-drive', subjects: 0, aborted: true };
      }
      if (!Array.isArray(casting) || casting.length === 0) {
        return { skipped: false, subjects: 0 };
      }
      // Group the whole pending set by binding identity before chunking, so
      // one identity's casters ride together across sub-passes instead of
      // paying a fresh bind per slice; runSlice re-groups its chunk (a
      // stable no-op on the already-grouped order) for the sync path.
      casting = groupCastersByBindingIdentity(casting, options.lightSig);
      const keys = new Set();
      const names = new Set();
      const sKeys = new Set();
      const failures = [];
      const drawnUnion = new Set();
      // Evidence availability is all-or-nothing across sub-batches: a batch
      // that couldn't witness draws would brand its casters undrawn in a
      // partial union.
      let drawnWitnessed = true;
      let subjects = 0;
      for (let i = 0; i < casting.length; i += 32) {
        if (sliceOpts && typeof sliceOpts.stale === 'function' && sliceOpts.stale()) {
          return { skipped: true, reason: 'light-census-drifted-mid-slice', subjects: 0, stale: true };
        }
        const r = runSlice(casting.slice(i, i + 32), sliceOpts);
        if (!r || r.skipped === true) return r || { skipped: true, subjects: 0 };
        subjects += r.subjects || 0;
        for (const k of r.programCacheKeys || []) keys.add(k);
        for (const n of r.stagedNames || []) names.add(n);
        for (const k of r.stagedKeys || []) sKeys.add(k);
        if (Array.isArray(r.drawn)) for (const d of r.drawn) drawnUnion.add(d);
        else drawnWitnessed = false;
        if (Array.isArray(r.programBindingFailures)) failures.push(...r.programBindingFailures);
        if (i + 32 < casting.length) yield;
      }
      return {
        skipped: false,
        subjects,
        programCacheKeys: [...keys].sort(),
        programBindingFailures: failures,
        stagedNames: [...names],
        stagedKeys: [...sKeys],
        drawn: drawnWitnessed ? [...drawnUnion] : null,
      };
    },
    close() {
      if (closed) return;
      closed = true;
      restoreVisibility();
      if (typeof staging.clear === 'function') staging.clear();
      if (typeof renderer.setRenderTarget === 'function') renderer.setRenderTarget(previousTarget || null);
      return {
        subjects: drawnDepthObjects ? drawnDepthObjects.size : drawnDepthCount,
        programCacheKeys: [...programCacheKeys].sort(),
        programBindingFailures: missingProgramBindings > 0
          ? [`shadow-depth-session:${missingProgramBindings}/${renderedMaterials}:unprepared-program-binding`]
          : [],
        stagedNames: drawnNames ? [...drawnNames]
          .filter((name) => /CommonRockInstances|LivingHull|InstancePool|Wreck_Batch/.test(name)) : [],
        stagedKeys: drawnKeys ? [...drawnKeys] : [],
      };
    },
  };
}


// Ref-counted ownership for decoded authored GPU resources.
//
// This is presentation-only state. It never reads or mutates simulation authority: callers attach
// renderer/scene boundary owners and sector labels solely so decoded Three.js resources can be
// reclaimed without lowering visual quality or racing an in-flight GLB decode.

import {
  createResourceGovernor,
  GOVERNOR_PINNED_ROLES,
  GOVERNOR_RESIDENCY_BYTE_CEILING,
  residencyEvictionCeiling,
  governorEntryBlockReasons,
  isGovernorEntryEvictable,
  isGovernorOwnerEvictable,
  memoryUnitList,
  numericBytes,
} from './resourceGovernor.js';
export { residencyEvictionCeiling };
import * as THREE from 'three';
import { unpinTextureBankSector } from './textureBank.js';

const PROTECTED_RESOURCE = Symbol('spaceface.protectedGpuResource');
const registriesByRenderer = new WeakMap();
const renderTargetAttachmentIdentities = new WeakMap();
const DEFAULT_EVENT_HISTORY = 256;
const MAX_EVENT_HISTORY = 512;
// Hard cap on entries whose only owner is the decoded-package cache lease.
// Peak static Adventure sector VRAM is 47.4 MB (~75 MB including active traffic/enemies), so
// 256 MiB holds 3–5 full sectors warm across adjacent jumps without soft-cache eviction thrashing.
// Active-sector assets are also explicitly pinned by sectorPinnedIds while the player stays inside
// the sector.
const DEFAULT_PACKAGE_CACHE_ONLY_MAX_BYTES = 256 * 1024 * 1024;
const VISIBILITY_OFF_GLASS_PRESENTS = 8;
// A turn back toward a recently seen body must not have to rebuild its GPU data.
export const FLIGHT_KEEP_SECONDS = 4;

export function protectSharedGpuResource(resource) {
  if (!resource || typeof resource !== 'object') return resource;
  if (resource[PROTECTED_RESOURCE]) return resource;
  const originalDispose = typeof resource.dispose === 'function' ? resource.dispose : null;
  Object.defineProperty(resource, PROTECTED_RESOURCE, {
    configurable: true,
    value: {
      originalDispose,
      finalized: false,
      abandoned: false,
    },
  });
  resource.userData = { ...(resource.userData || {}), spacefaceSharedAsset: true };
  if (originalDispose) resource.dispose = protectedDispose;
  return resource;
}

function protectedDispose() {}

export function createAssetResidencyRegistry(options = {}) {
  // The renderer is optional because the registry is also used by decoder/unit-test adapters.
  // When present it is the authority for Three's per-target MSAA path; a target's requested
  // `samples` value alone is not enough to know whether a resolve allocation exists.
  const accountingRenderer = options.renderer || null;
  const now = typeof options.now === 'function'
    ? options.now
    : () => (globalThis.performance && typeof globalThis.performance.now === 'function'
      ? globalThis.performance.now()
      : Date.now());
  const maxEvents = Math.min(MAX_EVENT_HISTORY, Math.max(32, Number(options.maxEvents) || DEFAULT_EVENT_HISTORY));
  const assets = new Map();
  const resources = new Map();
  const memoryUnits = new Map();
  // Running byte ledgers — every mutation site funnels through
  // registerAsset/evictIfUnowned/finalizeResource, so the scalars the governor
  // consults (gpuResidentBytes, cpuPackageBytes, unaccountedResources) stay
  // O(1) instead of re-walking their backing maps inside every budget census.
  let gpuResidentBytesTotal = 0;
  let cpuPackageBytesTotal = 0;
  let unaccountedResourceCount = 0;
  const owners = new Map();
  const releasedObjectOwners = new WeakSet();
  const releasedPrimitiveOwners = new Set();
  const pendingRequests = new Set();
  const events = [];
  // Live-maintained active-request key set — every `active` transition funnels
  // through beginRequest/cancel/finishRequest, so the set is maintained
  // incrementally with a per-key refcount (concurrent dup-key requests stay
  // correct) instead of a version-memoized re-mint: a K-pending owner teardown
  // used to re-mint O(P) per cancel, O(K × P) per drain.
  const activePendingRefcounts = new Map();
  const activePendingKeys = new Set();
  // Enforce-plan memo (W125 F2): every input to the budget census is funnelled —
  // asset register/evict, owner-membership index/unindex, and the pending-request
  // set (which also re-keys governorBlockedMembers). When none moved since the
  // last plan and the byte ledgers are identical, the receipt is re-servable
  // verbatim; an evicting call always mutates through a funnel, so a memoized
  // plan can never skip live evictions.
  let residencyMutationSeq = 0;
  let pendingRequestSeq = 0;
  let enforcePlanMemo = null;
  function notePendingRequestActivated(key) {
    const count = (activePendingRefcounts.get(key) || 0) + 1;
    activePendingRefcounts.set(key, count);
    if (count === 1) {
      activePendingKeys.add(key);
      pendingRequestSeq += 1;
      // Going active disqualifies the entry from the soft-budget candidate
      // classes — re-key once per 0->1 transition, same for 1->0 below.
      const entry = assets.get(String(key));
      if (entry) { rekeySoftBudgetClass(entry); rekeyGovernorBlocked(entry); }
    }
  }
  function notePendingRequestDeactivated(key) {
    const count = activePendingRefcounts.get(key);
    if (!count) return;
    if (count <= 1) {
      activePendingRefcounts.delete(key);
      activePendingKeys.delete(key);
      pendingRequestSeq += 1;
      const entry = assets.get(String(key));
      if (entry) { rekeySoftBudgetClass(entry); rekeyGovernorBlocked(entry); }
    } else {
      activePendingRefcounts.set(key, count - 1);
    }
  }
  function deactivateRequest(request) {
    if (request && request.active) {
      request.active = false;
      notePendingRequestDeactivated(request.key);
    }
  }
  function activePendingKeySet() {
    return activePendingKeys;
  }
  // Evictions run inside an active enforce have their demand already served —
  // arming softBudgetPending there just books a redundant next-drain census.
  // Scope: only the release() call itself is wrapped, never held across yields.
  let softBudgetArmSuppressed = 0;
  // Warm-handoff coverage ledger: the live warm owner's asset keys still lacking
  // a non-warm owner, maintained per-mutation so each decode-commit retain
  // consults O(1) instead of re-walking O(warmAssets x owners).
  let warmCoverage = null;
  let eventSequence = 0;
  let assetGeneration = 0;
  let contextGeneration = 0;
  let contextLost = false;
  let currentSectorId = null;
  let warmSectorId = null;
  let warmOwner = null;
  // Rotation sequencing: deferred mints queue behind earlier residency drains, so the
  // live pointer can lag the newest requested target. Call-time decisions consult the
  // newest REQUESTED target; each rotate mints a seq stamp and a queued iterator only
  // repoints the live pointer while it is still the newest APPLIED rotation.
  let hasPendingRotate = false;
  let pendingSectorTarget = null;
  let latestRotateSeq = 0;
  let appliedRotateSeq = 0;
  const effectiveCurrentSectorId = () => (hasPendingRotate ? pendingSectorTarget : currentSectorId);
  // Iterate two member sets as one sequence without minting a concat array per pass.
  function* iterTwoSets(a, b) {
    for (const entry of a) yield entry;
    for (const entry of b) yield entry;
  }
  // Eviction corridor: current sector then predicted legs in approach order, fed by
  // the sector loader lease table. Soft candidates whose owners carry no corridor sector
  // are the least valuable residency — under byte pressure they should die before a
  // warm a nearer leg still needs, regardless of registration (LRU) order.
  let evictionCorridorKey = '';
  let evictionCorridorRanks = null;
  let disposedResources = 0;
  let abandonedResources = 0;
  let evictedAssets = 0;
  let cacheSweepCount = 0;
  // Warm-mint coverage-gap ledger (W125): retains minted without metadata.sectorId
  // never reach sectorOwnerIndex, so an asset pinned only by scopeless owners is
  // invisible to the sector-exit warm mint and can evict+re-cross under pressure.
  // Counted at retain() by role, split by whether the entry still carries
  // sector-scoped owners (covered anyway) or is the entry's only owner (the gap).
  const sectorlessOwnerRetains = { total: 0, onSectorIndexedEntries: 0, soleOwnerUnindexed: 0, byRole: new Map() };
  let diagnosticsEpoch = 0;
  let canonicalDiagnosticsCache = null;
  let canonicalDiagnosticsEpoch = -1;
  // An omitted cap keeps the 64 MiB package-cache default. An explicit null is not
  // "uncapped" — it resolves to the governor residency ceiling so eviction cannot run unbounded.
  const packageCacheOnlyMaxBytes = options.maxPackageCacheOnlyBytes === null
    ? GOVERNOR_RESIDENCY_BYTE_CEILING
    : (Number.isFinite(Number(options.maxPackageCacheOnlyBytes))
      ? Math.max(0, Number(options.maxPackageCacheOnlyBytes))
      : DEFAULT_PACKAGE_CACHE_ONLY_MAX_BYTES);
  const softResidentMaxBytes = options.maxSoftResidentBytes === null
    ? GOVERNOR_RESIDENCY_BYTE_CEILING
    : (Number.isFinite(Number(options.maxSoftResidentBytes))
      ? Math.max(0, Number(options.maxSoftResidentBytes))
      : DEFAULT_PACKAGE_CACHE_ONLY_MAX_BYTES);
  const visibilityHolds = new Map();
  let visibilityPresent = 0;
  let visibilityTime = 0;
  // Write counter bumped on every SEMANTIC visibilityHolds mutation (row
  // create, offGlass change, held flip) — never on idempotent present
  // restamps. The noteOwnerVisibility memo keys on it, so a write landing
  // between two same-present consults invalidates the stale verdict.
  let visibilityWriteSeq = 0;
  const ownerVisibilityMemo = new Map();
  // Whether this present's advance pass already ran. Staleness is virtual
  // (row.offGlass + elapsed un-noted presents); the current present counts
  // toward it only once its advance has run — consults before the advance
  // see the same count the old eager tail-walk had materialized, consults
  // after see one more.
  let visibilityAdvancedThisPresent = false;
  // >0 while a sweep/budget pass is already walking the registry; release paths inside it must not
  // re-enter the inline cap or every per-owner release would rescan the whole asset table.
  let packageCacheBudgetDepth = 0;
  const governor = createResourceGovernor({
    maxCpuBytes: options.maxCpuBytes,
    maxGpuBytes: options.maxGpuBytes,
  });

  function emit(type, detail = {}) {
    const event = Object.freeze({ sequence: ++eventSequence, type, atMs: now(), ...detail });
    events.push(event);
    if (events.length > maxEvents) events.splice(0, events.length - maxEvents);
    // Every state mutation that can change a diagnostics snapshot ends in an emit, so this
    // counter is the cache epoch for canonicalDiagnostics below.
    diagnosticsEpoch++;
    if (typeof options.onEvent === 'function') options.onEvent(event);
    return event;
  }

  function ownerState(owner, create = true) {
    if (owner == null) return null;
    if (isOwnerReleased(owner)) return null;
    let state = owners.get(owner);
    if (!state && create) {
      state = { owner, assets: new Set(), requests: new Set(), released: false, removalOff: null, assetsVersion: 0 };
      owners.set(owner, state);
      if (owner && typeof owner.addEventListener === 'function') {
        const onRemoved = () => releaseOwner(owner, 'boundary-removed');
        owner.addEventListener('removed', onRemoved);
        state.removalOff = () => {
          try { owner.removeEventListener('removed', onRemoved); } catch (_) {}
        };
      }
    }
    return state;
  }

  function isOwnerReleased(owner) {
    if (owner == null) return false;
    return (typeof owner === 'object' || typeof owner === 'function')
      ? releasedObjectOwners.has(owner)
      : releasedPrimitiveOwners.has(owner);
  }

  function markOwnerReleased(owner) {
    if (owner == null) return;
    if (typeof owner === 'object' || typeof owner === 'function') releasedObjectOwners.add(owner);
    else releasedPrimitiveOwners.add(owner);
  }

  // Admission intent revives an owner: authored boundaries re-admit after a readmission marker
  // (stall abort, owner-inactive keep) and a permanently-released mark would kill every request
  // the fresh epoch mints. The old state was already torn down by cleanupOwnerState on release,
  // so revival is just letting the next ownerState() rebuild it fresh.
  function reviveOwner(owner) {
    if (owner == null) return;
    if (typeof owner === 'object' || typeof owner === 'function') releasedObjectOwners.delete(owner);
    else releasedPrimitiveOwners.delete(owner);
    const state = owners.get(owner);
    if (state) state.released = false;
  }

  function registerAsset(key, gpuResources, registration = {}) {
    const exactKey = String(key || '');
    if (!exactKey) throw new Error('Asset residency registration requires a stable key.');
    const list = [...new Set((gpuResources || []).filter(Boolean))];
    const prior = assets.get(exactKey);
    if (prior && prior.state === 'resident') {
      const sameGeneration = prior.resources.size === list.length
        && list.every((resource) => [...prior.resources].some((entry) => entry.resource === resource));
      if (sameGeneration) return prior.handle;
      throw new Error(`Asset residency key ${exactKey} already has a live generation.`);
    }

    const entry = {
      key: exactKey,
      generation: ++assetGeneration,
      state: 'resident',
      resources: new Set(),
      owners: new Map(),
      onEvict: typeof registration.onEvict === 'function' ? registration.onEvict : null,
      registeredAtMs: now(),
      lastReleaseAtMs: now(),
      // Demand recency for the warm-class eviction order: a file re-decoding after
      // an eviction cycle must not sort next-evictable just because its previous
      // lease released most recently — claim time outranks release time there.
      lastWarmClaimAtMs: now(),
      // Encoded package bytes are a CPU/cache concern. They are deliberately kept separate from
      // GPU residency: a compressed .glb on disk is not a valid estimate for decoded buffers or
      // driver texture allocations.
      cpuPackageBytes: normalizeNonNegativeBytes(registration.cpuPackageBytes),
      metadata: { ...(registration.metadata || {}) },
      handle: null,
      // Maintained per owner-set mutation by noteOwnerMembership* — the soft
      // budget's per-entry class checks consult O(1) counters instead of
      // re-scanning the owner set inside every census row.
      softOwnerCount: 0,
      rpcOwnerCount: 0,
      // Soft-budget class ledger: 0 = not a candidate, 1 = package-cache-only,
      // 2 = soft-only non-strict. Re-keyed per owner/state/pending mutation so
      // the enforce caps consult O(1) totals instead of an O(assets) walk.
      softBudgetClass: 0,
      softBudgetBytes: 0,
      // Governor row memo: bumped on every owner-membership mutation so a
      // cached governorEntry row stays exact between enforce calls.
      ownersVersion: 0,
      governorRowMemo: null,
      // Diagnostics row memo on the same version — the sync seam publishes
      // re-mint the row set only for entries whose owner set actually moved.
      diagRowMemo: null,
      // Live count of sector-scoped owners (sum of row.total across every
      // sectorOwnerIndex map this entry sits in). 0 = invisible to the
      // sector-exit warm mint regardless of how many live owners pin it.
      sectorOwnerRefs: 0,
    };
    const accountingOptions = {
      renderer: registration.renderer || accountingRenderer,
      renderTargetMultisampleLayout: registration.renderTargetMultisampleLayout
        ?? registration.renderTargetLayout
        ?? registration.gpuAccounting?.renderTargetMultisampleLayout
        ?? registration.metadata?.renderTargetMultisampleLayout,
      renderTargetSampleCount: registration.renderTargetSampleCount
        ?? registration.gpuAccounting?.renderTargetSampleCount
        ?? registration.metadata?.renderTargetSampleCount,
    };
    for (const resource of list) {
      protectSharedGpuResource(resource);
      let resourceEntry = resources.get(resource);
      if (!resourceEntry) {
        const accounting = resourceMemoryAccounting(resource, accountingOptions);
        const units = accounting.units;
        resourceEntry = {
          resource,
          assets: new Set(),
          memoryUnits: new Set(),
          bytes: 0,
          accounting: accounting.known ? 'known' : 'unknown',
          unaccounted: !accounting.known,
          state: 'resident',
        };
        for (const unit of units) {
          let memory = memoryUnits.get(unit.identity);
          if (!memory) {
            memory = { identity: unit.identity, bytes: unit.bytes, resources: new Set() };
            memoryUnits.set(unit.identity, memory);
            gpuResidentBytesTotal += memory.bytes;
          }
          memory.resources.add(resourceEntry);
          resourceEntry.memoryUnits.add(memory);
          resourceEntry.bytes += memory.bytes;
        }
        resources.set(resource, resourceEntry);
        if (resourceEntry.unaccounted) unaccountedResourceCount += 1;
      }
      resourceEntry.assets.add(entry);
      entry.resources.add(resourceEntry);
    }
    entry.handle = Object.freeze({ key: exactKey, generation: entry.generation });
    assets.set(exactKey, entry);
    residencyMutationSeq += 1;
    rekeyGovernorBlocked(entry);
    cpuPackageBytesTotal += entry.cpuPackageBytes;
    emit('asset-registered', {
      key: exactKey,
      generation: entry.generation,
      resourceCount: entry.resources.size,
      bytes: assetResidentBytes(entry),
      gpuResidentBytes: assetResidentBytes(entry),
      cpuPackageBytes: entry.cpuPackageBytes,
      unaccountedResources: assetUnaccountedResources(entry),
    });
    return entry.handle;
  }

  function retain(key, owner, metadata = {}) {
    const entry = assets.get(String(key || ''));
    if (!entry || entry.state !== 'resident' || owner == null) return false;
    const state = ownerState(owner);
    if (!state || state.released) return false;
    const existingMetadata = entry.owners.get(owner);
    if (existingMetadata) {
      // A warm-decode lease upgraded by a later boundary-scoped serve: observed demand outranks
      // untouched speculation in the soft-eviction sort, and merging in place keeps the shared
      // decode/package-cache lease honest without a release/re-retain bounce between sweeps.
      if (existingMetadata.decodeWarm === true && metadata.decodeServed === true) {
        existingMetadata.decodeWarm = false;
        existingMetadata.decodeServed = true;
        // In-place owner-metadata mutation — bump the row version like the
        // funnel does so a memoized governorEntry can't serve the stale clone.
        entry.ownersVersion += 1;
        // A boundary-scoped serve claiming a warm lease is a fresh demand signal.
        entry.lastWarmClaimAtMs = now();
      } else if (metadata.decodeWarm === true || metadata.softLease === true) {
        // A warm re-post on an already-held entry is still a fresh demand signal:
        // the soft-eviction sort reads lastWarmClaimAtMs, so an un-refreshed armed
        // cohort keeps its first-post stamp and deterministically evicts first on
        // every pressure wave. Re-pin it — the W130 "re-post re-pins" intent.
        entry.lastWarmClaimAtMs = now();
      }
      // A second warm arm claiming the same row under a different sector unions
      // its sector into the claim — corridor rank + the sector index must see the
      // newest consumer's sector, or the entry evicts first under pressure while
      // its real consumer sector sits in-corridor (late re-decode pop).
      // The union members classify by THIS retain's demand class — a warm arm
      // re-posting onto a shared non-arm row must mint a lapse-able claim over
      // the same post, not an immortal one keyed to the row's mint-time role.
      const postArmClass = claimArmClass(metadata);
      // Provenance contract: every live caller posts fresh literals, so no stamped
      // sectorClaimAts/sectorLiveClaims ever arrive through metadata and the merge
      // applies THIS posting's class to every unioned sid. If a caller ever forwards
      // pre-stamped member maps, mirror the seed path's per-sid provenance here.
      if (metadata.sectorId != null) unionOwnerSector(entry, existingMetadata, metadata.sectorId, postArmClass);
      if (metadata.sectorIds instanceof Set) {
        for (const sid of metadata.sectorIds) unionOwnerSector(entry, existingMetadata, sid, postArmClass);
      }
      return false;
    }
    const ownerMetadata = { ...metadata };
    {
      // Seed the sector union from both inputs — a request-metadata carrying a
      // pre-unioned sectorIds set must not drop its scalar's sector either.
      const seed = new Set(ownerSectorIds(ownerMetadata));
      if (ownerMetadata.sectorId != null) seed.add(String(ownerMetadata.sectorId));
      if (seed.size) {
        ownerMetadata.sectorIds = seed;
        // Carry the request's own claims: warm stamps propagate clamped to the
        // horizon (a request pending past the window must not mint members born
        // lapsed), live claims carry as live, and unstamped members classify by
        // this row's role through sectorClaimStamp.
        const priorAts = ownerMetadata.sectorClaimAts instanceof Map ? ownerMetadata.sectorClaimAts : null;
        const priorLive = ownerMetadata.sectorLiveClaims instanceof Set ? ownerMetadata.sectorLiveClaims : null;
        ownerMetadata.sectorClaimAts = new Map(priorAts || []);
        ownerMetadata.sectorLiveClaims = new Set(priorLive || []);
        const nowMs = now();
        const horizon = nowMs - SECTOR_CLAIM_STALE_MS;
        for (const sid of seed) {
          if (ownerMetadata.sectorLiveClaims.has(sid)) {
            ownerMetadata.sectorClaimAts.delete(sid);
            continue;
          }
          const priorAt = priorAts && priorAts.has(sid) ? priorAts.get(sid) : null;
          if (priorAt != null) {
            if (priorAt < horizon) ownerMetadata.sectorClaimAts.set(sid, horizon);
          } else {
            sectorClaimStamp(ownerMetadata, sid, nowMs);
          }
        }
      }
      else delete ownerMetadata.sectorIds;
      if (ownerMetadata.sectorId == null && seed.size) {
        ownerMetadata.sectorId = seed.values().next().value;
      }
    }
    if (ownerMetadata.presentationTier) {
      ownerMetadata.presentationTier = String(ownerMetadata.presentationTier);
    }
    if (!ownerMetadata.role) {
      const tier = ownerMetadata.presentationTier;
      if (tier === 'R0_GLASS') ownerMetadata.role = 'glass';
      else if (tier === 'R1_RUNWAY') ownerMetadata.role = 'runway';
      else if (tier === 'R2_METADATA' || tier === 'R3_UNLOADED') ownerMetadata.role = 'evictable';
    }
    entry.owners.set(owner, ownerMetadata);
    noteOwnerMembershipIndexed(entry, ownerMetadata);
    if (ownerMetadata.sectorId == null) {
      sectorlessOwnerRetains.total += 1;
      if (entry.sectorOwnerRefs > 0) sectorlessOwnerRetains.onSectorIndexedEntries += 1;
      else if (entry.owners.size === 1) sectorlessOwnerRetains.soleOwnerUnindexed += 1;
      const roleKey = String(ownerMetadata.role || '(none)');
      sectorlessOwnerRetains.byRole.set(roleKey, (sectorlessOwnerRetains.byRole.get(roleKey) || 0) + 1);
    }
    entry.lastWarmClaimAtMs = now();
    state.assets.add(entry);
    state.assetsVersion += 1;
    noteWarmCoverageEntryMutation(entry);
    emit('asset-retained', {
      key: entry.key,
      generation: entry.generation,
      refCount: entry.owners.size,
      role: ownerMetadata.role || null,
      presentationTier: ownerMetadata.presentationTier || null,
      sectorId: ownerMetadata.sectorId || null,
    });
    // Save restore destroys every render boundary synchronously and rebuilds the same sector a few
    // frames later. prepareSectorExit() places one temporary hold over that gap. Retire the hold
    // only when every warmed asset has a replacement live owner, so no decode generation is
    // evicted/reloaded between F9 teardown and visual rehydration.
    handoffWarmOwnerWhenCovered(owner);
    // Soft-lease admissions (package cache, decode cache, runtime-cache session pins) grow the
    // bounded soft set — a cache-warming decode that never takes a live owner is exactly how
    // soft residency grows without any release. Bound it at admission, not just at departure.
    // Same demand-flag contract release() runs: K retains in one commit
    // continuation must not pay K x O(assets x owners) census inline — mark
    // demand on a big world and let the paced sweep enforce.
    if (isSoftResidencyOwner(ownerMetadata)) {
      if (assets.size < SOFT_BUDGET_INLINE_MAX) enforceSoftResidencyBudgets();
      else softBudgetPending = true;
    }
    return true;
  }

  // Warm re-post consult for the latch-free arms: an entry this owner already holds
  // needs no request mint — refresh the soft-claim stamp in place so the idle sort
  // keeps the armed cohort young, then let the shared task cache serve the blueprint.
  // An in-flight request under the same owner carries the decode demand already —
  // a sibling mint per poll is pure ledger churn (the task cache dedupes the decode
  // itself), so the consult covers it too. The consult is sector-aware: the shared
  // session owner can carry demand for several sectors on one row, so a re-post
  // under a different sectorId unions it into the claim (resident) or into the
  // pending request's metadata (in-flight → commit→retain unions on settle) —
  // otherwise the first poster's stale sector ranks the entry outside the
  // corridor and pressure evicts the file its real consumer sector still needs.
  function reclaimWarm(key, owner, sectorId = null) {
    if (owner == null) return false;
    const exactKey = String(key || '');
    const entry = assets.get(exactKey);
    if (entry && entry.state === 'resident') {
      const existingMetadata = entry.owners.get(owner);
      if (existingMetadata) {
        // The reclaim consult is definitionally arm-side regardless of the row's
        // mint-time role — a shared runtime-cache row must not mint an immortal
        // claim for a retracted arm.
        unionOwnerSector(entry, existingMetadata, sectorId, true);
        entry.lastWarmClaimAtMs = now();
        return true;
      }
      // Resident under a different owner — this owner's row can still be pending:
      // fall through to the in-flight scan so a matching request unions the
      // sector instead of the caller minting a sibling request.
    }
    const state = owners.get(owner);
    if (!state || state.released) return false;
    for (const request of state.requests) {
      if (request.key === exactKey && request.active) {
        if (sectorId != null) {
          const meta = request.metadata || (request.metadata = {});
          if (!(meta.sectorIds instanceof Set)) {
            meta.sectorIds = new Set(meta.sectorId != null ? [String(meta.sectorId)] : []);
          }
          meta.sectorIds.add(String(sectorId));
          // The consult posts arm demand into whatever request is racing it — the
          // claim must lapse with the arm even when the request itself is not
          // warm-role (it propagates through priorAts at commit).
          sectorClaimStamp(meta, String(sectorId), now(), true);
        }
        // Re-stamp the entry's warm-claim where one exists — its post-settle idle sort
        // keeps the armed cohort young even while the decode is still landing.
        if (entry) entry.lastWarmClaimAtMs = now();
        return true;
      }
    }
    return false;
  }

  // One O(entry.owners) probe — used by the incremental coverage ledger.
  function warmEntryCovered(entry, owner) {
    for (const candidate of entry.owners.keys()) {
      if (candidate !== owner) return true;
    }
    return false;
  }

  // Full warm-coverage census: mints the uncovered-key set once per warm owner,
  // then noteWarmCoverageEntryMutation keeps it exact per owners-set mutation.
  // O(1) afterwards — the per-retain consult no longer re-walks the warm set.
  function warmCoverageComplete(owner, state) {
    if (!warmCoverage || warmCoverage.owner !== owner) {
      const uncovered = new Set();
      for (const entry of state.assets) {
        if (!warmEntryCovered(entry, owner)) uncovered.add(entry.key);
      }
      warmCoverage = { owner, uncovered };
    }
    return warmCoverage.uncovered.size === 0;
  }

  function noteWarmCoverageEntryMutation(entry) {
    const coverage = warmCoverage;
    if (!coverage || !entry) return;
    const owner = coverage.owner;
    if (owner !== warmOwner) { warmCoverage = null; return; }
    const state = owners.get(owner);
    if (!state || !state.assets.has(entry)) { coverage.uncovered.delete(entry.key); return; }
    if (warmEntryCovered(entry, owner)) coverage.uncovered.delete(entry.key);
    else coverage.uncovered.add(entry.key);
  }

  function handoffWarmOwnerWhenCovered(candidateOwner) {
    const owner = warmOwner;
    if (!owner || candidateOwner === owner) return false;
    const state = owners.get(owner);
    if (!state || state.released || state.assets.size === 0) return false;
    if (!warmCoverageComplete(owner, state)) return false;
    releaseOwner(owner, 'warm-sector-handed-off');
    warmOwner = null;
    warmSectorId = null;
    emit('warm-sector-handed-off', { currentSectorId });
    return true;
  }

  function beginRequest(key, owner, metadata = {}) {
    const exactKey = String(key || '');
    const state = ownerState(owner);
    const request = {
      key: exactKey,
      owner,
      metadata: { ...metadata },
      active: !!state && !state.released,
      startedAtMs: now(),
      shouldDecode() { return request.active && !!state && !state.released; },
      commit() {
        const active = request.shouldDecode();
        finishRequest(request, active ? 'completed' : 'cancelled-after-decode');
        const entry = assets.get(exactKey);
        const heldMetadata = entry ? entry.owners.get(owner) : null;
        let retained;
        if (active && entry && heldMetadata) {
          // Owner already holds the entry: retain() early-returns, but this request's
          // sector claims must still union in — a second concurrent same-owner request
          // carrying different sectorIds loses its only live-claim delivery otherwise.
          // Mirror of retain's merge-path union, classified by this request's posting.
          const postArmClass = claimArmClass(request.metadata);
          if (request.metadata.sectorId != null) {
            unionOwnerSector(entry, heldMetadata, request.metadata.sectorId, postArmClass);
          }
          if (request.metadata.sectorIds instanceof Set) {
            for (const sid of request.metadata.sectorIds) {
              unionOwnerSector(entry, heldMetadata, sid, postArmClass);
            }
          }
          retained = true;
        } else {
          retained = active && entry && entry.owners.has(owner)
            ? true
            : (active ? retain(exactKey, owner, request.metadata) : false);
        }
        if (!retained) evictIfUnowned(assets.get(exactKey), active ? 'unclaimed-decode' : 'cancelled-decode');
        return retained;
      },
      cancel(reason = 'cancelled-before-decode') {
        deactivateRequest(request);
        finishRequest(request, reason);
        evictIfUnowned(assets.get(exactKey), reason);
      },
    };
    pendingRequests.add(request);
    if (request.active) notePendingRequestActivated(exactKey);
    if (state) state.requests.add(request);
    emit('request-begun', { key: exactKey, role: metadata.role || null });
    return request;
  }

  function finishRequest(request, status) {
    if (!pendingRequests.has(request)) return;
    deactivateRequest(request);
    pendingRequests.delete(request);
    const state = owners.get(request.owner);
    if (state) {
      state.requests.delete(request);
      cleanupOwnerState(state);
    }
    emit('request-finished', {
      key: request.key,
      status,
      durationMs: Math.max(0, now() - request.startedAtMs),
    });
  }

  function releaseOwner(owner, reason = 'released', deferBudgets = false) {
    const state = owners.get(owner);
    markOwnerReleased(owner);
    if (!state) return 0;
    state.released = true;
    for (const request of [...state.requests]) request.cancel(reason);
    let released = 0;
    for (const entry of [...state.assets]) {
      const releasedMetadata = entry.owners.get(owner);
      if (!entry.owners.delete(owner)) continue;
      noteOwnerMembershipUnindexed(entry, releasedMetadata);
      state.assets.delete(entry);
      state.assetsVersion += 1;
      noteWarmCoverageEntryMutation(entry);
      entry.lastReleaseAtMs = now();
      released++;
      emit('asset-released', {
        key: entry.key,
        generation: entry.generation,
        refCount: entry.owners.size,
        reason,
      });
      evictIfUnowned(entry, reason);
    }
    cleanupOwnerState(state);
    // The census+sort is unconditional here otherwise: a mass boundary
    // teardown drives this through the `boundary-removed` listener once per
    // detach — K x O(assets) synchronously. Big worlds arm the paced flag
    // instead (the sweep's release-detached drains clear and enforce it).
    if (released > 0 && !deferBudgets) {
      if (assets.size < SOFT_BUDGET_INLINE_MAX) enforceSoftResidencyBudgets();
      // Suppressed inside an active evict loop: the demand is already being served.
      else if (softBudgetArmSuppressed === 0) softBudgetPending = true;
    }
    return released;
  }

  // Scene-boundary owners only self-release when their own 'removed' listener fires — an
  // interior detach (a wrapper above the boundary was removed) or a retention that landed
  // while the boundary was already parked never dispatches it, so the registry would pin the
  // dead tree forever. The renderer periodically hands back owners that are detached and
  // claimed by no live binding; parked-but-claimed boundaries (docked player hull, staged
  // admissions) are the caller's claim check to preserve.
  function releaseDetachedBoundaryOwners(options = {}) {
    const isDetached = typeof options.isDetached === 'function'
      ? options.isDetached
      : (owner) => owner && owner.parent == null;
    const isClaimed = typeof options.isClaimed === 'function' ? options.isClaimed : null;
    const reason = options.reason || 'detached-boundary-owner';
    const released = [];
    for (const [owner, state] of [...owners.entries()]) {
      if (state.released || !owner || owner.isObject3D !== true) continue;
      if (!isDetached(owner)) continue;
      if (isClaimed && isClaimed(owner)) continue;
      releaseOwner(owner, reason, true);
      released.push(owner);
    }
    if (released.length || softBudgetPending) {
      softBudgetPending = false;
      enforceSoftResidencyBudgets();
    }
    return Object.freeze(released);
  }

  // Stepped twin: yields per owner examined so the renderer's sweeps can drive
  // the O(owners x ancestor-walk + claim probes) census across their slice
  // clock. The live owners map is iterated directly — releaseOwner only deletes
  // the current entry (safe mid-iteration) and a late-joining owner gets probed
  // fresh, the conservative direction. Row order and verdicts identical.
  function* releaseDetachedBoundaryOwnersSteps(options = {}, batchOwners = 64) {
    const isDetached = typeof options.isDetached === 'function'
      ? options.isDetached
      : (owner) => owner && owner.parent == null;
    const isClaimed = typeof options.isClaimed === 'function' ? options.isClaimed : null;
    // A stepped claim probe lets the caller's own multi-source fallback ride the
    // release leg's slice clock — it runs only when the sync probe misses.
    const isClaimedSteps = typeof options.isClaimedSteps === 'function'
      ? options.isClaimedSteps : null;
    const reason = options.reason || 'detached-boundary-owner';
    const released = [];
    let visited = 0;
    for (const [owner, state] of owners.entries()) {
      if (++visited % batchOwners === 0) yield;
      if (state.released || !owner || owner.isObject3D !== true) continue;
      if (!isDetached(owner)) continue;
      if (isClaimed && isClaimed(owner)) continue;
      if (isClaimedSteps && (yield* isClaimedSteps(owner))) continue;
      // Budget enforce rides once per sweep instead of per release: releases
      // are monotonic, so a mass-detach wave pays one O(assets) census rather
      // than owners x assets inside the batch.
      releaseOwner(owner, reason, true);
      released.push(owner);
    }
    if (released.length || softBudgetPending) {
      softBudgetPending = false;
      yield* enforceSoftResidencyBudgetsSteps();
    }
    return Object.freeze(released);
  }

  function handoffOwnerWhenCovered(owner, reason = 'owner-handed-off') {
    const state = owners.get(owner);
    if (!state || state.released || state.assets.size === 0) return false;
    for (const entry of state.assets) {
      let covered = false;
      for (const candidate of entry.owners.keys()) {
        if (candidate !== owner) { covered = true; break; }
      }
      if (!covered) return false;
    }
    releaseOwner(owner, reason);
    return true;
  }

  function release(key, owner, reason = 'released') {
    const entry = assets.get(String(key || ''));
    const state = owners.get(owner);
    const releasedMetadata = entry && entry.owners.get(owner);
    if (!entry || !state || !entry.owners.delete(owner)) return false;
    noteOwnerMembershipUnindexed(entry, releasedMetadata);
    state.assets.delete(entry);
    state.assetsVersion += 1;
    noteWarmCoverageEntryMutation(entry);
    entry.lastReleaseAtMs = now();
    emit('asset-released', {
      key: entry.key,
      generation: entry.generation,
      refCount: entry.owners.size,
      reason,
    });
    evictIfUnowned(entry, reason);
    cleanupOwnerState(state);
    // K releases in one drain used to pay K x O(assets) census+sort inline —
    // mark demand and let the paced residency service run the stepped
    // enforcement. Small worlds keep the inline path (the census is free).
    if (assets.size < SOFT_BUDGET_INLINE_MAX) enforceSoftResidencyBudgets();
    else if (softBudgetArmSuppressed === 0) softBudgetPending = true;
    return true;
  }

  function cleanupOwnerState(state) {
    if (!state || state.assets.size || state.requests.size) return;
    if (state.removalOff) state.removalOff();
    ownerVisibilityMemo.delete(state.owner);
    owners.delete(state.owner);
  }

  function hasActiveRequestForEntry(entry) {
    return !!entry && activePendingKeySet().has(entry.key);
  }

  // Owner-membership index. Every owner-set mutation funnels through
  // retain/release/releaseOwner, so two indexes stay exact per-mutation:
  // (a) sectorId -> Map<entry, {total, nonPlayer}> — the boundary seams
  //     (prepareSectorExit, rotateSector) iterate O(assets in that sector)
  //     instead of a full O(assets x owners) census inline inside the emit;
  //     `nonPlayer` counts owners whose metadata.role is not 'player',
  //     preserving the player-role filter the seam scans apply.
  // (b) per-entry soft-class counters — isSoftOnlyEntry/isPackageCacheOnlyEntry
  //     turn O(1) consults instead of an O(owners) scan inside every census row.
  const sectorOwnerIndex = new Map();

  // One owner row can carry warm demand for several sectors — the shared session
  // owner serves every ownerless warm, so arm A (sector X) and arm B (sector Y)
  // both claim the same row. `metadata.sectorIds` is the union; `sectorId` stays
  // the first-claimed scalar for back-compat emit/diagnostic reads. Sector-scoped
  // consumers (index, corridor rank, ledger re-derive) read the union.
  function ownerSectorIds(metadata) {
    if (!metadata) return [];
    if (metadata.sectorIds instanceof Set) return [...metadata.sectorIds];
    return metadata.sectorId != null ? [String(metadata.sectorId)] : [];
  }

  // Members not re-claimed within this lapse their claim — a member still armed
  // by a live consumer refreshes its stamp every re-post, so only claims that
  // outlived their arming context age out.
  const SECTOR_CLAIM_STALE_MS = 120000;
  // Same-sid re-posts sweep their lapsed members at most this often — the
  // re-post cadence (~0.25s for armed rows) is far hotter than member churn.
  const SECTOR_CLAIM_PRUNE_INTERVAL_MS = 30000;

  // Warm-purpose claim roles (mirror of assetLoader's WARM_PURPOSE_RESIDENCY_ROLE,
  // duplicated to keep this module a leaf): an arm-side POST mints a lapse-able
  // claim — the re-post cadence is the proof of life. Any other post is live
  // demand (a mounted boundary, a session/decode-cache pin, the player): it
  // stamps once at admission and never re-posts, so its claims cannot lapse
  // while the row lives. The class is a property of the posting, not the stored
  // row — an arm post landing on a shared non-arm row (the session/decode-cache
  // owners) still mints a lapse-able claim, and a live post on an arm-minted row
  // still mints an immortal one.
  const SECTOR_ARM_CLAIM_ROLE = /warm|runway|prewarm|armory|predicted/i;

  // decodeWarm marks a warm-purpose retain on a non-arm-role row (the decode-cache
  // owner's boundary-scoped serves carry it): those posts are arm demand too.
  function claimArmClass(postMeta) {
    return SECTOR_ARM_CLAIM_ROLE.test(String(postMeta && postMeta.role || ''))
      || (postMeta && postMeta.decodeWarm === true);
  }

  function sectorClaimStamp(metadata, sid, nowMs, armClass) {
    if (armClass == null) armClass = claimArmClass(metadata);
    if (armClass) {
      // Liveness dominance: a live claim already implies every arm's demand on this
      // member — an arm post must never revoke it. A re-approach prewarm (or any
      // arm-class post landing on a live-served sector) would otherwise demote the
      // immortal claim to a lapse-able ats stamp, and the entry loses its corridor
      // rank and exit-warm carry 120s after the arm ends.
      if (metadata.sectorLiveClaims instanceof Set && metadata.sectorLiveClaims.has(sid)) return;
      let ats = metadata.sectorClaimAts;
      if (!(ats instanceof Map)) ats = metadata.sectorClaimAts = new Map();
      ats.set(sid, nowMs);
      if (metadata.sectorLiveClaims instanceof Set) metadata.sectorLiveClaims.delete(sid);
    } else {
      let live = metadata.sectorLiveClaims;
      if (!(live instanceof Set)) live = metadata.sectorLiveClaims = new Set();
      live.add(sid);
      if (metadata.sectorClaimAts instanceof Map) metadata.sectorClaimAts.delete(sid);
    }
  }
  function sectorClaimStampIfMissing(metadata, sid) {
    if (metadata.sectorLiveClaims instanceof Set && metadata.sectorLiveClaims.has(sid)) return;
    const ats = metadata.sectorClaimAts;
    if (ats instanceof Map && ats.has(sid)) return;
    sectorClaimStamp(metadata, sid, now());
  }
  // A live claim (posted by a non-arm row) stays fresh while its owner row lives;
  // a missing stamp stays live (pre-stamp rows and any path that mints membership
  // without one keep the pre-P2 behavior of counting as claimed); a warm stamp
  // lapses past the horizon.
  function sectorClaimFresh(metadata, sid, nowMs) {
    if (metadata.sectorLiveClaims instanceof Set && metadata.sectorLiveClaims.has(sid)) return true;
    const ats = metadata.sectorClaimAts;
    if (!(ats instanceof Map)) return true;
    const at = ats.get(sid);
    return at == null || nowMs - at <= SECTOR_CLAIM_STALE_MS;
  }

  function pruneLapsedSectorClaims(entry, metadata, keepSid, nowMs) {
    if (!(metadata.sectorIds instanceof Set)) return;
    for (const old of [...metadata.sectorIds]) {
      if (old === keepSid) continue;
      if (sectorClaimFresh(metadata, old, nowMs)) continue;
      metadata.sectorIds.delete(old);
      if (metadata.sectorClaimAts instanceof Map) metadata.sectorClaimAts.delete(old);
      if (metadata.sectorLiveClaims instanceof Set) metadata.sectorLiveClaims.delete(old);
      // The first-claimed scalar is a back-compat read; a dead member it names
      // would seed born-live at the next mint — re-point it to a survivor.
      if (String(metadata.sectorId) === old) {
        metadata.sectorId = metadata.sectorIds.size ? metadata.sectorIds.values().next().value : null;
      }
      unindexOwnerSectorRow(entry, metadata, old);
      // Membership changed outside the normal index path — bump both versions or
      // the diagnostics row and governor-blocked memo keep serving the dead union.
      entry.ownersVersion += 1;
      residencyMutationSeq += 1;
    }
  }

  function unindexOwnerSectorRow(entry, metadata, sid) {
    const sectorMap = sectorOwnerIndex.get(sid);
    if (!sectorMap) return;
    const row = sectorMap.get(entry);
    if (!row) return;
    row.total -= 1;
    entry.sectorOwnerRefs -= 1;
    if (metadata.role !== 'player') row.nonPlayer -= 1;
    if (row.total <= 0) {
      sectorMap.delete(entry);
      if (sectorMap.size === 0) sectorOwnerIndex.delete(sid);
    }
  }

  // Union a sector into an owner row's claim and index just that delta — the
  // soft/role counters are per-owner and must not double-count, so the sector
  // block alone runs here. New-member adds opportunistically prune lapsed
  // members (with their index rows) so the union tracks live demand instead of
  // accumulating every sector the owner was ever armed from.
  function unionOwnerSector(entry, metadata, sectorId, armClass) {
    if (sectorId == null) return;
    const sid = String(sectorId);
    const nowMs = now();
    if (!(metadata.sectorIds instanceof Set)) {
      metadata.sectorIds = new Set(metadata.sectorId != null ? [String(metadata.sectorId)] : []);
    }
    if (metadata.sectorIds.has(sid)) {
      sectorClaimStamp(metadata, sid, nowMs, armClass);
      // Same-sid re-posts dominate the poll loop — sweep lapsed members here too
      // (amortized) or a live re-post keeps a dead remainder indexed forever.
      const lastPruneAt = typeof metadata.lastSectorClaimPruneAt === 'number'
        ? metadata.lastSectorClaimPruneAt : 0;
      if (nowMs - lastPruneAt >= SECTOR_CLAIM_PRUNE_INTERVAL_MS) {
        metadata.lastSectorClaimPruneAt = nowMs;
        pruneLapsedSectorClaims(entry, metadata, sid, nowMs);
      }
      return;
    }
    metadata.lastSectorClaimPruneAt = nowMs;
    pruneLapsedSectorClaims(entry, metadata, sid, nowMs);
    metadata.sectorIds.add(sid);
    sectorClaimStamp(metadata, sid, nowMs, armClass);
    if (metadata.sectorId == null) metadata.sectorId = sid;
    entry.ownersVersion += 1;
    residencyMutationSeq += 1;
    let sectorMap = sectorOwnerIndex.get(sid);
    if (!sectorMap) {
      sectorMap = new Map();
      sectorOwnerIndex.set(sid, sectorMap);
    }
    let row = sectorMap.get(entry);
    if (!row) {
      row = { total: 0, nonPlayer: 0 };
      sectorMap.set(entry, row);
    }
    row.total += 1;
    entry.sectorOwnerRefs += 1;
    if (metadata.role !== 'player') row.nonPlayer += 1;
  }

  function noteOwnerMembershipIndexed(entry, metadata) {
    if (!metadata) return;
    const role = String(metadata.role || '').trim().toLowerCase();
    // One increment per owner — a softLease flag stacked on a soft role still
    // counts once, or the all-soft equality check below would never hold.
    if (metadata.softLease === true
        || role === 'render-package-cache' || role === 'decode-cache' || role === 'runtime-cache') {
      entry.softOwnerCount += 1;
    }
    if (role === 'render-package-cache') entry.rpcOwnerCount += 1;
    entry.ownersVersion += 1;
    residencyMutationSeq += 1;
    for (const sid of ownerSectorIds(metadata)) {
      sectorClaimStampIfMissing(metadata, sid);
      let sectorMap = sectorOwnerIndex.get(sid);
      if (!sectorMap) {
        sectorMap = new Map();
        sectorOwnerIndex.set(sid, sectorMap);
      }
      let row = sectorMap.get(entry);
      if (!row) {
        row = { total: 0, nonPlayer: 0 };
        sectorMap.set(entry, row);
      }
      row.total += 1;
      entry.sectorOwnerRefs += 1;
      if (metadata.role !== 'player') row.nonPlayer += 1;
    }
    rekeySoftBudgetClass(entry);
    rekeyGovernorBlocked(entry);
  }
  function noteOwnerMembershipUnindexed(entry, metadata) {
    if (!metadata) return;
    const role = String(metadata.role || '').trim().toLowerCase();
    if (metadata.softLease === true
        || role === 'render-package-cache' || role === 'decode-cache' || role === 'runtime-cache') {
      entry.softOwnerCount -= 1;
    }
    if (role === 'render-package-cache') entry.rpcOwnerCount -= 1;
    entry.ownersVersion += 1;
    residencyMutationSeq += 1;
    for (const sid of ownerSectorIds(metadata)) {
      unindexOwnerSectorRow(entry, metadata, sid);
    }
    rekeySoftBudgetClass(entry);
    rekeyGovernorBlocked(entry);
  }

  // Cache-lease roles: owners that exist only to keep a decoded blueprint/package reusable while
  // no live boundary needs it. `render-package-cache` covers decoded packages; `decode-cache` is
  // the same lease for source-route GLB blueprints (assetLoader's decodeCacheOwner).
  function isRenderPackageCacheOwner(metadata) {
    const role = String(metadata && metadata.role || '').trim().toLowerCase();
    return role === 'render-package-cache' || role === 'decode-cache';
  }

  // `runtime-cache` is the session fallback owner for decodes with no boundary scope (stage props,
  // previews, preloads). It is still a soft lease: it stays out of the idle pass so a disposed
  // stage keeps its decode warm across an undock-to-redock gap, but under byte pressure its
  // oldest-idle entries release like any cache owner — the loader re-decodes on next touch.
  function isSoftResidencyOwner(metadata) {
    if (metadata && metadata.softLease === true) return true;
    return isRenderPackageCacheOwner(metadata)
      || String(metadata && metadata.role || '').trim().toLowerCase() === 'runtime-cache';
  }

  // Strict package-cache-only: every owner is the loader's decoded-package cache lease. This is
  // exactly the residual the traversal budget measures; decode-cache/runtime-cache mixes are the
  // second soft tier below.
  function isPackageCacheOnlyEntry(entry) {
    if (!entry || entry.state !== 'resident' || entry.owners.size === 0) return false;
    return entry.rpcOwnerCount === entry.owners.size;
  }

  // Warm-purpose decode leases speculate on a spawn that has not arrived yet — they read as
  // oldest-idle in the LRU sort and get reclaimed first, which is the pop they exist to prevent.
  // They still count against the byte cap; they just lose it last.
  function hasWarmDecodeLease(entry) {
    for (const metadata of entry.owners.values()) {
      if (metadata && metadata.decodeWarm === true) return true;
    }
    return false;
  }

  // A served lease marks a body a live boundary actually admitted — observed demand. Its
  // cache-only residue earns the same idle-sweep immunity as warm speculation, and under byte
  // pressure it outranks warm: a body that was drawn once is the stronger return-visit signal.
  function hasServedDecodeLease(entry) {
    for (const metadata of entry.owners.values()) {
      if (metadata && metadata.decodeServed === true) return true;
    }
    return false;
  }

  function softEvictionLeaseWeight(entry) {
    if (hasServedDecodeLease(entry)) return 2;
    if (hasWarmDecodeLease(entry)) return 1;
    return 0;
  }

  function setEvictionCorridor(sectorIds) {
    const ids = Array.isArray(sectorIds) ? sectorIds : [];
    let key = '';
    const ranks = new Map();
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      if (id == null || id === '') continue;
      const sid = String(id);
      if (ranks.has(sid)) continue;
      key += (key ? '|' : '') + sid;
      ranks.set(sid, ids.length - i);
    }
    if (key === evictionCorridorKey) return false;
    evictionCorridorKey = key;
    evictionCorridorRanks = ranks.size ? ranks : null;
    return true;
  }

  // Best corridor rank across an entry's owners; -1 = outside the corridor (evicts
  // first within its lease-weight class), 0 = no corridor armed (identical to the
  // pre-corridor ordering).
  function entryCorridorRank(entry) {
    if (!evictionCorridorRanks) return 0;
    let best = -1;
    const nowMs = now();
    for (const metadata of entry.owners.values()) {
      for (const sectorId of ownerSectorIds(metadata)) {
        if (!sectorClaimFresh(metadata, sectorId, nowMs)) continue;
        const rank = evictionCorridorRanks.get(String(sectorId));
        if (rank != null && rank > best) best = rank;
      }
    }
    return best;
  }

  function sortSoftEvictionCandidates(candidates) {
    candidates.sort((a, b) => (
      (a.lastVisibleAtMs ?? -1) - (b.lastVisibleAtMs ?? -1)
        || softEvictionLeaseWeight(a) - softEvictionLeaseWeight(b)
        || entryCorridorRank(a) - entryCorridorRank(b)
        // Within the warm lease class (weight 1) release recency anti-correlates
        // with demand — an interleaved approach wave's file keeps being the
        // newest release, so newest-first evicts the one file being re-decoded
        // while the genuinely stale cohort never drains. Demand recency is the
        // honest order: oldest last-claimed evicts first; every other class keeps
        // the oldest-idle LRU.
        || (softEvictionLeaseWeight(a) === 1
          ? a.lastWarmClaimAtMs - b.lastWarmClaimAtMs
          : a.lastReleaseAtMs - b.lastReleaseAtMs)
    ));
  }

  // Fully soft: every owner is a cache-lease role (package cache, decode cache, or the scopeless
  // runtime-cache session pin). A live presentation owner of any kind disqualifies the entry.
  function isSoftOnlyEntry(entry) {
    if (!entry || entry.state !== 'resident' || entry.owners.size === 0) return false;
    return entry.softOwnerCount === entry.owners.size;
  }

  // The enforce loop's row predicate as a class id. The byte contribution is
  // stamped once per classing and stays exact: an entry's memory units attach
  // at register (before it can hold owners) and never change while it lives.
  function classifySoftBudgetEntry(entry) {
    if (!entry || entry.state !== 'resident' || entry.owners.size === 0
        || hasActiveRequestForEntry(entry)) return 0;
    if (isPackageCacheOnlyEntry(entry)) return 1;
    if (isSoftOnlyEntry(entry)) return 2;
    return 0;
  }
  function rekeySoftBudgetClass(entry) {
    const prev = entry.softBudgetClass || 0;
    const next = classifySoftBudgetEntry(entry);
    if (next === prev) return;
    if (prev === 1) {
      packageCacheOnlyMembers.delete(entry);
      packageCacheOnlyBytesTotal -= entry.softBudgetBytes;
    } else if (prev === 2) {
      softResidentMembers.delete(entry);
      softResidentBytesTotal -= entry.softBudgetBytes;
    }
    entry.softBudgetClass = next;
    if (next === 0) {
      entry.softBudgetBytes = 0;
      return;
    }
    entry.softBudgetBytes = assetResidentBytes(entry);
    if (next === 1) {
      packageCacheOnlyMembers.add(entry);
      packageCacheOnlyBytesTotal += entry.softBudgetBytes;
    } else {
      softResidentMembers.add(entry);
      softResidentBytesTotal += entry.softBudgetBytes;
    }
  }

  // Demand flag for the amortized release() path — set when the byte census is
  // deferred to the paced service's stepped enforcement; cleared when it runs.
  let softBudgetPending = false;
  // Running byte totals and member sets for the two soft-budget tiers —
  // maintained per-mutation by rekeySoftBudgetClass; the periodic
  // ledger-verify walk re-derives them as drift insurance.
  let packageCacheOnlyBytesTotal = 0;
  let softResidentBytesTotal = 0;
  const packageCacheOnlyMembers = new Set();
  const softResidentMembers = new Set();
  const SOFT_BUDGET_INLINE_MAX = 128;

  // Governor blocked-membership set — entries the enforce census would classify
  // non-evictable (any owner-policy block reason, or an active pending request).
  // The same funnel points that re-key the soft classes re-key membership here,
  // so enforceBudget projects the blocked rows in O(blocked) instead of walking
  // O(assets) — the common under-budget call short-circuits to O(1) when the set
  // is empty. Members are re-qualified at consult (a stale member filters out,
  // never trusted) and the ledger-verify cadence rebuilds the set wholesale as
  // drift insurance, same contract as the soft-class ledgers.
  const governorBlockedMembers = new Set();
  function rekeyGovernorBlocked(entry) {
    if (entry && assets.get(entry.key) === entry
        && (hasActiveRequestForEntry(entry) || !isGovernorEntryEvictable(entry))) {
      governorBlockedMembers.add(entry);
    } else {
      governorBlockedMembers.delete(entry);
    }
  }

  // Inline byte caps on soft residency, enforced at release and soft-retain time: the idle sweep
  // only reclaims entries older than its minAge gate, so a burst of departures or scopeless
  // decodes inside one sweep window would otherwise stack unbounded. Tier A caps strict
  // render-package-cache residency; tier B caps the remaining soft set (runtime-cache session
  // pins, decode-cache leftovers, cache-role mixes). Oldest-idle releases first so hot entries
  // stay warm under the cap; live presentation owners are never candidates.
  function enforceSoftResidencyBudgets() {
    if (packageCacheBudgetDepth > 0) return 0;
    // The class ledgers answer the overage consult in O(1); the candidate
    // arrays mint from the member sets only on a real overage, and the evict
    // loops re-qualify each row so a stale member is filtered, never trusted.
    const strictOver = packageCacheOnlyMaxBytes != null
      && packageCacheOnlyBytesTotal > packageCacheOnlyMaxBytes;
    const softOver = softResidentMaxBytes != null
      && softResidentBytesTotal > softResidentMaxBytes;
    if (!strictOver && !softOver) return 0;
    packageCacheBudgetDepth++;
    try {
      return (strictOver ? evictOldestSoftEntries([...packageCacheOnlyMembers],
          packageCacheOnlyMaxBytes, packageCacheOnlyBytesTotal, isPackageCacheOnlyEntry) : 0)
        + (softOver ? evictOldestSoftEntries([...softResidentMembers],
          softResidentMaxBytes, softResidentBytesTotal,
          (entry) => isSoftOnlyEntry(entry) && !isPackageCacheOnlyEntry(entry)) : 0);
    } finally {
      packageCacheBudgetDepth--;
    }
  }

  // Recompute-and-compare guard for the running ledgers: drift used to stay
  // silent because nothing ever re-derived the scalars from their backing
  // maps. The cheap totals recompute rides inside the enforce sweep's asset
  // walk (O(1) per row); the owner-graph ledgers (soft/rpc counts, sector
  // index) verify every LEDGER_VERIFY_EVERY_ENFORCES sweeps. Drift emits a
  // 'ledger-drift' event and counts into diagnostics().
  const LEDGER_VERIFY_EVERY_ENFORCES = 4;
  let ledgerVerifyCountdown = LEDGER_VERIFY_EVERY_ENFORCES;
  let ledgerDriftEvents = 0;
  function noteLedgerDrift(mismatches) {
    if (!mismatches || mismatches.length === 0) return;
    ledgerDriftEvents += 1;
    emit('ledger-drift', { count: mismatches.length, sample: mismatches.slice(0, 4) });
  }
  function ledgerDriftMismatches(re, includeOwnerGraph) {
    const mismatches = [];
    if (re.gpuResidentBytes !== gpuResidentBytesTotal) {
      mismatches.push({ ledger: 'gpuResidentBytes', expected: re.gpuResidentBytes, actual: gpuResidentBytesTotal });
    }
    if (re.cpuPackageBytes !== cpuPackageBytesTotal) {
      mismatches.push({ ledger: 'cpuPackageBytes', expected: re.cpuPackageBytes, actual: cpuPackageBytesTotal });
    }
    if (re.unaccountedResources !== unaccountedResourceCount) {
      mismatches.push({ ledger: 'unaccountedResources', expected: re.unaccountedResources, actual: unaccountedResourceCount });
    }
    for (const key of re.activePendingKeys) {
      if (!activePendingKeys.has(key)) mismatches.push({ ledger: 'activePendingKeys', expected: key, actual: 'absent' });
    }
    for (const key of activePendingKeys) {
      if (!re.activePendingKeys.has(key)) mismatches.push({ ledger: 'activePendingKeys', expected: 'absent', actual: key });
    }
    if (includeOwnerGraph) {
      for (const [entry, soft] of re.softOwnerCounts) {
        if (soft !== entry.softOwnerCount) {
          mismatches.push({ ledger: 'softOwnerCount', key: entry.key, expected: soft, actual: entry.softOwnerCount });
        }
        const rpc = re.rpcOwnerCounts.get(entry) || 0;
        if (rpc !== entry.rpcOwnerCount) {
          mismatches.push({ ledger: 'rpcOwnerCount', key: entry.key, expected: rpc, actual: entry.rpcOwnerCount });
        }
      }
      for (const [sid, sectorMap] of re.sectorIndex) {
        const liveMap = sectorOwnerIndex.get(sid);
        for (const [entry, row] of sectorMap) {
          const liveRow = liveMap && liveMap.get(entry);
          if (!liveRow || liveRow.total !== row.total || liveRow.nonPlayer !== row.nonPlayer) {
            mismatches.push({ ledger: 'sectorOwnerIndex', sectorId: sid, key: entry.key,
              expected: `${row.total}/${row.nonPlayer}`,
              actual: liveRow ? `${liveRow.total}/${liveRow.nonPlayer}` : 'absent' });
          }
        }
      }
      for (const [sid, liveMap] of sectorOwnerIndex) {
        const reMap = re.sectorIndex.get(sid);
        for (const entry of liveMap.keys()) {
          if (!reMap || !reMap.has(entry)) {
            mismatches.push({ ledger: 'sectorOwnerIndex', sectorId: sid, key: entry.key,
              expected: 'absent', actual: 'stale-row' });
          }
        }
      }
      // The soft-budget class ledgers are per-mutation state like the owner
      // counters — the verify walk re-derives them so a missed re-key (set or
      // byte total) surfaces as drift instead of silently under-evicting.
      if (re.packageCacheOnlyBytes != null && re.packageCacheOnlyBytes !== packageCacheOnlyBytesTotal) {
        mismatches.push({ ledger: 'packageCacheOnlyBytes', expected: re.packageCacheOnlyBytes,
          actual: packageCacheOnlyBytesTotal });
      }
      if (re.softResidentBytes != null && re.softResidentBytes !== softResidentBytesTotal) {
        mismatches.push({ ledger: 'softResidentBytes', expected: re.softResidentBytes,
          actual: softResidentBytesTotal });
      }
      if (re.strictMembers != null && re.strictMembers !== packageCacheOnlyMembers.size) {
        mismatches.push({ ledger: 'packageCacheOnlyMembers', expected: re.strictMembers,
          actual: packageCacheOnlyMembers.size });
      }
      if (re.softMembers != null && re.softMembers !== softResidentMembers.size) {
        mismatches.push({ ledger: 'softResidentMembers', expected: re.softMembers,
          actual: softResidentMembers.size });
      }
    }
    return mismatches;
  }
  // Probe-facing twin: a full recompute-and-compare on demand. Tests and
  // diagnostics assert ledger health without paying the owner-graph walk
  // inside hot paths.
  function verifyLedgerConsistency() {
    let gpuResidentBytes = 0;
    for (const memory of memoryUnits.values()) gpuResidentBytes += memory.bytes;
    let cpuPackageBytes = 0;
    const softOwnerCounts = new Map();
    const rpcOwnerCounts = new Map();
    const sectorIndex = new Map();
    let packageCacheOnlyRe = 0;
    let softResidentRe = 0;
    let strictReCount = 0;
    let softReCount = 0;
    for (const entry of assets.values()) {
      cpuPackageBytes += entry.cpuPackageBytes;
      let soft = 0;
      let rpc = 0;
      for (const metadata of entry.owners.values()) {
        const role = String(metadata.role || '').trim().toLowerCase();
        if (metadata.softLease === true
            || role === 'render-package-cache' || role === 'decode-cache' || role === 'runtime-cache') {
          soft += 1;
        }
        if (role === 'render-package-cache') rpc += 1;
        for (const sid of ownerSectorIds(metadata)) {
          let sectorMap = sectorIndex.get(sid);
          if (!sectorMap) {
            sectorMap = new Map();
            sectorIndex.set(sid, sectorMap);
          }
          let row = sectorMap.get(entry);
          if (!row) {
            row = { total: 0, nonPlayer: 0 };
            sectorMap.set(entry, row);
          }
          row.total += 1;
          if (metadata.role !== 'player') row.nonPlayer += 1;
        }
      }
      softOwnerCounts.set(entry, soft);
      rpcOwnerCounts.set(entry, rpc);
      if (entry.state === 'resident' && entry.owners.size > 0 && !hasActiveRequestForEntry(entry)) {
        if (isPackageCacheOnlyEntry(entry)) {
          packageCacheOnlyRe += assetResidentBytes(entry);
          strictReCount += 1;
        } else if (isSoftOnlyEntry(entry)) {
          softResidentRe += assetResidentBytes(entry);
          softReCount += 1;
        }
      }
    }
    let unaccountedResources = 0;
    for (const resourceEntry of resources.values()) {
      if (resourceEntry.unaccounted) unaccountedResources += 1;
    }
    const activeKeys = new Set();
    for (const request of pendingRequests) {
      if (request && request.active && request.key != null) activeKeys.add(request.key);
    }
    const mismatches = ledgerDriftMismatches({
      gpuResidentBytes, cpuPackageBytes, unaccountedResources,
      softOwnerCounts, rpcOwnerCounts, sectorIndex, activePendingKeys: activeKeys,
      packageCacheOnlyBytes: packageCacheOnlyRe, softResidentBytes: softResidentRe,
      strictMembers: strictReCount, softMembers: softReCount,
    }, true);
    let blockedReCount = 0;
    for (const entry of assets.values()) {
      if (hasActiveRequestForEntry(entry) || !isGovernorEntryEvictable(entry)) blockedReCount += 1;
    }
    if (blockedReCount !== governorBlockedMembers.size) {
      mismatches.push({ ledger: 'governorBlockedMembers',
        expected: blockedReCount, actual: governorBlockedMembers.size });
    }
    return Object.freeze({ ok: mismatches.length === 0, mismatches: Object.freeze(mismatches) });
  }

  // Stepped twin: the O(assets) tally yields per entry batch so the release
  // leg's caller clock bounds it like the walk that produced the releases.
  // The eviction leg yields on the same cadence inside the depth guard — it
  // only runs on a real overage.
  function* enforceSoftResidencyBudgetsSteps(batchEntries = 256) {
    if (packageCacheBudgetDepth > 0) return 0;
    const verifyOwnerGraph = --ledgerVerifyCountdown <= 0;
    if (verifyOwnerGraph) ledgerVerifyCountdown = LEDGER_VERIFY_EVERY_ENFORCES;
    // O(1) consult: when neither ledger is over budget and the verify cadence
    // isn't due, the enforce is a no-op without touching the asset table.
    const strictOverLedger = packageCacheOnlyMaxBytes != null
      && packageCacheOnlyBytesTotal > packageCacheOnlyMaxBytes;
    const softOverLedger = softResidentMaxBytes != null
      && softResidentBytesTotal > softResidentMaxBytes;
    if (!strictOverLedger && !softOverLedger && !verifyOwnerGraph) return 0;
    let strictBytes = packageCacheOnlyBytesTotal;
    let softBytes = softResidentBytesTotal;
    const strictCandidates = [...packageCacheOnlyMembers];
    const softCandidates = [...softResidentMembers];
    if (verifyOwnerGraph) {
      // Verify cadence: the O(assets) walk survives here, re-deriving every
      // ledger — including the new class bytes and member counts — and the
      // freshly recomputed candidate lists supplant the member sets this call.
      strictCandidates.length = 0;
      softCandidates.length = 0;
      strictBytes = 0;
      softBytes = 0;
      let visited = 0;
      let cpuPackageRe = 0;
      const softOwnerRe = new Map();
      const rpcOwnerRe = new Map();
      const sectorIndexRe = new Map();
      const blockedRe = new Set();
      for (const entry of assets.values()) {
        if (++visited % batchEntries === 0) yield;
        cpuPackageRe += entry.cpuPackageBytes;
        let soft = 0;
        let rpc = 0;
        for (const metadata of entry.owners.values()) {
          const role = String(metadata.role || '').trim().toLowerCase();
          if (metadata.softLease === true
              || role === 'render-package-cache' || role === 'decode-cache' || role === 'runtime-cache') {
            soft += 1;
          }
          if (role === 'render-package-cache') rpc += 1;
          for (const sid of ownerSectorIds(metadata)) {
            let sectorMap = sectorIndexRe.get(sid);
            if (!sectorMap) {
              sectorMap = new Map();
              sectorIndexRe.set(sid, sectorMap);
            }
            let row = sectorMap.get(entry);
            if (!row) {
              row = { total: 0, nonPlayer: 0 };
              sectorMap.set(entry, row);
            }
            row.total += 1;
            if (metadata.role !== 'player') row.nonPlayer += 1;
          }
        }
        softOwnerRe.set(entry, soft);
        rpcOwnerRe.set(entry, rpc);
        if (hasActiveRequestForEntry(entry) || !isGovernorEntryEvictable(entry)) blockedRe.add(entry);
        if (entry.state !== 'resident' || entry.owners.size === 0 || hasActiveRequestForEntry(entry)) {
          continue;
        }
        if (isPackageCacheOnlyEntry(entry)) {
          strictBytes += assetResidentBytes(entry);
          strictCandidates.push(entry);
        } else if (isSoftOnlyEntry(entry)) {
          softBytes += assetResidentBytes(entry);
          softCandidates.push(entry);
        }
      }
      let gpuResidentRe = 0;
      for (const memory of memoryUnits.values()) gpuResidentRe += memory.bytes;
      let unaccountedRe = 0;
      for (const resourceEntry of resources.values()) {
        if (resourceEntry.unaccounted) unaccountedRe += 1;
      }
      const activeKeysRe = new Set();
      for (const request of pendingRequests) {
        if (request && request.active && request.key != null) activeKeysRe.add(request.key);
      }
      noteLedgerDrift(ledgerDriftMismatches({
        gpuResidentBytes: gpuResidentRe, cpuPackageBytes: cpuPackageRe,
        unaccountedResources: unaccountedRe, softOwnerCounts: softOwnerRe,
        rpcOwnerCounts: rpcOwnerRe, sectorIndex: sectorIndexRe, activePendingKeys: activeKeysRe,
        packageCacheOnlyBytes: strictBytes, softResidentBytes: softBytes,
        strictMembers: strictCandidates.length, softMembers: softCandidates.length,
      }, true));
      // The governor blocked set rebuilds wholesale on the same cadence: a missed
      // re-key surfaces as drift and the recomputed membership supplants the
      // maintained one — same contract the soft candidate lists get above.
      if (blockedRe.size !== governorBlockedMembers.size
          || [...blockedRe].some((member) => !governorBlockedMembers.has(member))
          || [...governorBlockedMembers].some((member) => !blockedRe.has(member))) {
        noteLedgerDrift([{ ledger: 'governorBlockedMembers',
          expected: blockedRe.size, actual: governorBlockedMembers.size }]);
      }
      governorBlockedMembers.clear();
      for (const member of blockedRe) governorBlockedMembers.add(member);
    }
    const strictOver = strictOverLedger || (verifyOwnerGraph
      && packageCacheOnlyMaxBytes != null && strictBytes > packageCacheOnlyMaxBytes);
    const softOver = softOverLedger || (verifyOwnerGraph
      && softResidentMaxBytes != null && softBytes > softResidentMaxBytes);
    if (!strictOver && !softOver) return 0;
    packageCacheBudgetDepth++;
    try {
      const strictEvicted = strictOver ? yield* evictOldestSoftEntriesSteps(strictCandidates,
        packageCacheOnlyMaxBytes, strictBytes, isPackageCacheOnlyEntry) : 0;
      const softEvicted = softOver ? yield* evictOldestSoftEntriesSteps(softCandidates,
        softResidentMaxBytes, softBytes,
        (entry) => isSoftOnlyEntry(entry) && !isPackageCacheOnlyEntry(entry)) : 0;
      return strictEvicted + softEvicted;
    } finally {
      packageCacheBudgetDepth--;
    }
  }

  // Staleness is virtual: a row's off-glass count is row.offGlass plus the
  // presents elapsed since its last note, materialized on consult instead of
  // by a per-present full-table advance. Boundary matches the old eager
  // sweep: a row noted at present P stays held through P+8's tail and drops
  // at P+9's advance, so consult answers are unchanged; only row lifetime in
  // the table defers to the amortized GC below.
  function visibilityRowOffGlass(row) {
    const elapsed = visibilityPresent - row.present - 1
      + (visibilityAdvancedThisPresent ? 1 : 0);
    return row.offGlass + Math.max(0, elapsed);
  }

  function visibilityHeld(entry) {
    if (entry?.lastVisibleAtMs != null && now() - entry.lastVisibleAtMs < FLIGHT_KEEP_SECONDS * 1000) return true;
    const row = entry && visibilityHolds.get(entry.key);
    return !!(row && row.held && visibilityRowOffGlass(row) < VISIBILITY_OFF_GLASS_PRESENTS);
  }

  function visibilityKeysForOwners(ownerList) {
    const keys = [];
    const seen = new Set();
    const list = ownerList || [];
    for (let i = 0; i < list.length; i++) {
      const state = owners.get(list[i]);
      if (!state || state.released) continue;
      for (const entry of state.assets) {
        if (!entry || seen.has(entry.key)) continue;
        seen.add(entry.key);
        keys.push(entry.key);
      }
    }
    return keys;
  }

  const pinnedSectors = new Set();

  function pinSectorResidency(sectorId) {
    if (sectorId == null || sectorId === '') return false;
    const sid = String(sectorId);
    if (pinnedSectors.has(sid)) return false;
    pinnedSectors.add(sid);
    emit('sector-pinned', { sectorId: sid });
    return true;
  }

  function unpinSectorResidency(sectorId) {
    if (sectorId == null || sectorId === '') return false;
    const sid = String(sectorId);
    const removed = pinnedSectors.delete(sid);
    unpinTextureBankSector(sid);
    if (removed) emit('sector-unpinned', { sectorId: sid });
    return removed;
  }

  function pinnedSectorIds() {
    return Object.freeze([...pinnedSectors]);
  }

  function entryPinnedBySector(entry) {
    if (!entry || pinnedSectors.size === 0) return false;
    for (const metadata of entry.owners.values()) {
      for (const sid of ownerSectorIds(metadata)) {
        if (pinnedSectors.has(String(sid))) return true;
      }
    }
    return false;
  }

  function entryHasPinnedRole(entry) {
    if (!entry) return false;
    for (const metadata of entry.owners.values()) {
      const role = String(metadata && metadata.role || '').trim().toLowerCase();
      if (GOVERNOR_PINNED_ROLES.has(role)) return true;
    }
    return false;
  }

  function beginVisibilityPresent() {
    visibilityPresent += 1;
    visibilityTime = now();
    visibilityAdvancedThisPresent = false;
    return visibilityPresent;
  }

  // On-glass pins immediately. Off-glass holds for 8 presents, then the pin drops.
  // The key is the asset registry key the glass owner already retains
  // (`render-package:<hash>` or `url::slot`), never an entity id.
  function noteVisibility(key, visible) {
    if (key == null) return false;
    const id = String(key);
    let row = visibilityHolds.get(id);
    if (!row) {
      row = { held: false, offGlass: 0, present: -1 };
      visibilityHolds.set(id, row);
      visibilityWriteSeq += 1;
    }
    const seenThisPresent = row.present === visibilityPresent;
    if (visible) {
      if (!seenThisPresent || !row.held || row.offGlass !== 0) visibilityWriteSeq += 1;
      row.present = visibilityPresent;
      row.held = true;
      row.offGlass = 0;
    } else if (!seenThisPresent && row.held) {
      // Count every un-noted present elapsed since the last note, including
      // this one — the old eager sweep added one per present; folding the
      // whole gap here keeps the count identical without the sweep.
      row.offGlass += Math.max(1,
        visibilityPresent - row.present + (visibilityAdvancedThisPresent ? 1 : 0));
      row.present = visibilityPresent;
      visibilityWriteSeq += 1;
      if (row.offGlass >= VISIBILITY_OFF_GLASS_PRESENTS) row.held = false;
    }
    return row.held;
  }

  // Pin every asset key this glass owner already retains. Eviction looks up
  // entry.key, so the pin has to be that same key.
  // The visible-row consult runs twice per presented frame per entity with
  // frame-stable inputs — memo the verdict on (present, visible, assets
  // version, holds write seq) so the second consult skips the O(owner's
  // whole retained set) walk. Any semantic mutation to the owner's set or
  // the shared holds table bumps its version and re-proves the next consult.
  function noteOwnerVisibility(owner, visible) {
    if (owner == null) return false;
    const state = owners.get(owner);
    if (!state || state.released || state.assets.size === 0) return false;
    const memo = ownerVisibilityMemo.get(owner);
    if (memo
      && memo.present === visibilityPresent
      && memo.visible === visible
      && memo.assetsVersion === state.assetsVersion
      && memo.writeSeq === visibilityWriteSeq) {
      return memo.held;
    }
    let held = false;
    for (const entry of state.assets) {
      if (visible) entry.lastVisibleAtMs = visibilityTime;
      if (noteVisibility(entry.key, visible)) held = true;
    }
    ownerVisibilityMemo.set(owner, {
      present: visibilityPresent,
      visible,
      assetsVersion: state.assetsVersion,
      writeSeq: visibilityWriteSeq,
      held,
    });
    return held;
  }

  // Pure GC now: consults expire rows lazily via visibilityRowOffGlass, so
  // this pass only frees dead rows. It sweeps a bounded share per present —
  // enough to complete a full pass of the table within the 8-present expiry
  // horizon — instead of iterating every row every presented frame.
  let visibilityGcIter = null;
  function advanceVisibilityHysteresis() {
    visibilityAdvancedThisPresent = true;
    // Rows cross the expiry boundary when this present's virtual increment
    // lands — re-prove any memoized owner verdicts against it.
    visibilityWriteSeq += 1;
    if (visibilityHolds.size === 0) {
      visibilityGcIter = null;
      return;
    }
    const target = Math.max(256, Math.ceil(visibilityHolds.size / VISIBILITY_OFF_GLASS_PRESENTS));
    if (!visibilityGcIter) visibilityGcIter = visibilityHolds.entries();
    for (let swept = 0; swept < target; swept++) {
      const next = visibilityGcIter.next();
      if (next.done) {
        visibilityGcIter = null;
        break;
      }
      const [key, row] = next.value;
      if (!row.held || visibilityRowOffGlass(row) >= VISIBILITY_OFF_GLASS_PRESENTS) {
        visibilityHolds.delete(key);
      }
    }
  }

  function evictOldestSoftEntries(candidates, maxBytes, totalBytes, matches) {
    const ceiling = residencyEvictionCeiling(maxBytes);
    sortSoftEvictionCandidates(candidates);
    let evicted = 0;
    for (const entry of candidates) {
      if (totalBytes <= ceiling) break;
      if (!assets.has(entry.key) || !matches(entry) || hasActiveRequestForEntry(entry)) continue;
      if (visibilityHeld(entry) || entryHasPinnedRole(entry) || entryPinnedBySector(entry)) continue;
      const entryBytes = assetResidentBytes(entry);
      for (const owner of [...entry.owners.keys()]) {
        // This release's byte demand is already inside the enforce that owns this
        // loop — suppressing only the arm (never the inline path, already
        // depth-guarded) stops every evicted row booking a redundant next-drain
        // census. The suppress lives only inside the release() call: a foreign
        // retain/release landing mid-park of the Steps twin still arms normally.
        softBudgetArmSuppressed++;
        try { release(entry.key, owner, 'soft-residency-budget'); }
        finally { softBudgetArmSuppressed--; }
      }
      if (!assets.has(entry.key)) {
        evicted++;
        totalBytes -= entryBytes;
      }
    }
    return evicted;
  }

  // Stepped twin: same eviction order and verdicts — the sort stays atomic (it
  // defines that order); the release/dispose tail yields per visited batch so a
  // genuine overage stops paying every eviction inside one step.
  function* evictOldestSoftEntriesSteps(candidates, maxBytes, totalBytes, matches, batchEntries = 64) {
    const ceiling = residencyEvictionCeiling(maxBytes);
    sortSoftEvictionCandidates(candidates);
    let evicted = 0;
    let visited = 0;
    for (const entry of candidates) {
      if (++visited % batchEntries === 0) yield;
      if (totalBytes <= ceiling) break;
      if (!assets.has(entry.key) || !matches(entry) || hasActiveRequestForEntry(entry)) continue;
      if (visibilityHeld(entry) || entryHasPinnedRole(entry) || entryPinnedBySector(entry)) continue;
      const entryBytes = assetResidentBytes(entry);
      for (const owner of [...entry.owners.keys()]) {
        softBudgetArmSuppressed++;
        try { release(entry.key, owner, 'soft-residency-budget'); }
        finally { softBudgetArmSuppressed--; }
      }
      if (!assets.has(entry.key)) {
        evicted++;
        totalBytes -= entryBytes;
      }
    }
    return evicted;
  }

  /**
   * Release decoded cache owners (render packages and source-route blueprint leases) that no
   * longer have a presentation owner.
   *
   * The package loader keeps one cache owner so content-addressed packages can be reused while a
   * live boundary, warm sector, or preview retains them. That owner is intentionally not part of
   * the ordinary byte-pressure eviction policy: an entry with both a cache owner and a presentation
   * owner is a mixed lifetime and must stay pinned. Once the cache owner is the *only* owner, however,
   * retaining it makes every traversed package permanent even when the total heap is below the global
   * governor budget. This explicit boundary cleanup is the release point for that soft cache lease.
   *
   * `options.minAgeMs` gates in-sector callers: an entry keeps its cache lease until it has been
   * idle at least that long (idle = since registration or its last owner release), so a boundary
   * that pops back inside the residency radius still reuses the warm decode while a package whose
   * content departed for good is reclaimed instead of accumulating for the whole sector.
   *
   * `options.maxCacheOnlyBytes` bounds the soft-held working set: a busy station re-retains hull
   * packages faster than the idle gate can age them out, so without a byte cap every archetype the
   * traffic director ever spawned stays resident for the sector's whole session. When the
   * soft-held total exceeds the budget, the oldest-idle soft-held entries release regardless of
   * idle age — LRU by lastReleaseAtMs keeps hot hulls warm while the cold tail is reclaimed.
   * `runtime-cache` counts as soft for this pass only; mixed live-boundary entries are never
   * candidates.
   */
  function releaseUnreferencedCacheOwners(reason = 'cache-only-residency-cleanup', options = {}) {
    cacheSweepCount++;
    diagnosticsEpoch++;
    packageCacheBudgetDepth++;
    let result;
    try {
      result = releaseUnreferencedCacheOwnersPass(reason, options);
    } finally {
      packageCacheBudgetDepth--;
    }
    // The pass's own release() calls arm the deferred soft-budget flag on big worlds;
    // it used to sit armed until the next 1s prune sweep while the cache lanes that
    // did the releasing never drained it. Depth is already unwound here so the
    // enforce consult actually runs.
    if (softBudgetPending && options.cacheRolesOnly !== true) {
      softBudgetPending = false;
      enforceSoftResidencyBudgets();
    }
    return result;
  }

  // Stepped twin: identical walk, release order, and result shape — the sweep
  // yields per asset batch and inside the budget-evict leg so the 10 s
  // in-sector decay stops paying the whole pass inside one presented frame.
  function* releaseUnreferencedCacheOwnersSteps(reason = 'cache-only-residency-cleanup', options = {}) {
    cacheSweepCount++;
    diagnosticsEpoch++;
    packageCacheBudgetDepth++;
    let result;
    try {
      result = yield* releaseUnreferencedCacheOwnersPassSteps(reason, options);
    } finally {
      packageCacheBudgetDepth--;
    }
    // Same drain as the sync twin: the pass's releases arm softBudgetPending on big
    // worlds; drain it here (paced) so enforcement doesn't wait on the prune sweep.
    if (softBudgetPending && options.cacheRolesOnly !== true) {
      softBudgetPending = false;
      yield* enforceSoftResidencyBudgetsSteps();
    }
    return result;
  }

  function releaseUnreferencedCacheOwnersPass(reason, options) {
    const iterator = releaseUnreferencedCacheOwnersPassSteps(reason, options);
    let step = iterator.next();
    while (!step.done) step = iterator.next();
    return step.value;
  }

  function* releaseUnreferencedCacheOwnersPassSteps(reason, options) {
    const minAgeMs = Number.isFinite(Number(options.minAgeMs)) ? Math.max(0, Number(options.minAgeMs)) : 0;
    const maxCacheOnlyBytes = Number.isFinite(Number(options.maxCacheOnlyBytes))
      ? Math.max(0, Number(options.maxCacheOnlyBytes))
      : null;
    const nowMs = now();
    // Only the GPU byte totals are needed. Building two full diagnostics() tables here (a frozen,
    // sorted row per asset with owner-role sets) was a 445 ms freeze on every jump's sector exit
    // (2026-09-13 profile); the totals are the same sum over memory units diagnostics() reports.
    const bytesBefore = totalGpuResidentBytes();
    const evicted = [];
    let releasedOwners = 0;
    const budgetCandidates = [];
    function eligibleCacheRoles(entry) {
      if (options.cacheRolesOnly !== true) return true;
      if (visibilityHeld(entry) || entryHasPinnedRole(entry) || hasActiveRequestForEntry(entry)) return false;
      for (const { role } of entry.owners.values()) {
        if (role !== 'render-package-cache' && role !== 'decode-cache' && role !== 'runtime-cache') return false;
      }
      return true;
    }

    let visited = 0;
    // The qualifying population is exactly the two class member sets (an entry reaches this
    // pass only as a strict package-cache or soft-only resident) — iterate them directly
    // instead of spreading the whole asset table; per-member re-qualify below handles drift.
    for (const entry of iterTwoSets(packageCacheOnlyMembers, softResidentMembers)) {
      if (++visited % 256 === 0) yield;
      if (assets.get(entry.key) !== entry
          || entry.state !== 'resident' || hasActiveRequestForEntry(entry)) continue;
      if (entryPinnedBySector(entry) || visibilityHeld(entry)) continue;
      if (!eligibleCacheRoles(entry)) continue;
      // The owner-class counters answer both classifications in O(1) — every owner a
      // package-cache owner ⇔ rpcOwnerCount === owners.size; the soft-only budget
      // candidate check is the same fold — so the two per-asset array mints are gone.
      if (!isPackageCacheOnlyEntry(entry)) {
        if (maxCacheOnlyBytes != null && isSoftOnlyEntry(entry)) {
          budgetCandidates.push(entry);
        }
        continue;
      }
      if (minAgeMs > 0 && nowMs - entry.lastReleaseAtMs < minAgeMs) {
        if (maxCacheOnlyBytes != null) budgetCandidates.push(entry);
        continue;
      }
      // A warm-decode lease still claims this entry for an inbound approach: sweeping it at the
      // idle bound makes the residency poll re-decode the same file every ~30s. A served lease
      // is the same claim with observed demand behind it — the return visit re-decodes inside
      // the admission lane and the body pops late. Both stay byte-capped by the
      // maxCacheOnlyBytes budget path below, so nothing grows unbound.
      if (hasWarmDecodeLease(entry) || hasServedDecodeLease(entry)) {
        if (maxCacheOnlyBytes != null) budgetCandidates.push(entry);
        continue;
      }

      for (const owner of [...entry.owners.keys()]) {
        if (release(entry.key, owner, reason)) releasedOwners++;
      }
      if (!assets.has(entry.key)) evicted.push(entry.key);
    }

    if (maxCacheOnlyBytes != null && budgetCandidates.length > 0) {
      let softBytes = 0;
      for (const entry of budgetCandidates) softBytes += assetResidentBytes(entry);
      if (softBytes > maxCacheOnlyBytes) {
        sortSoftEvictionCandidates(budgetCandidates);
        let evictVisited = 0;
        for (const entry of budgetCandidates) {
          if (++evictVisited % 64 === 0) yield;
          if (softBytes <= maxCacheOnlyBytes) break;
          if (entry.state !== 'resident' || !assets.has(entry.key)) continue;
          if (!isSoftOnlyEntry(entry) || !eligibleCacheRoles(entry)) continue;
          if (visibilityHeld(entry) || entryHasPinnedRole(entry) || entryPinnedBySector(entry)) continue;
          const entryBytes = assetResidentBytes(entry);
          for (const owner of [...entry.owners.keys()]) {
            if (release(entry.key, owner, reason)) releasedOwners++;
          }
          if (!assets.has(entry.key)) {
            evicted.push(entry.key);
            softBytes -= entryBytes;
          }
        }
      }
    }

    const bytesAfter = totalGpuResidentBytes();
    return Object.freeze({
      reason,
      evicted: Object.freeze(evicted),
      releasedOwners,
      evictedBytes: Math.max(0, bytesBefore - bytesAfter),
      remainingBytes: bytesAfter,
    });
  }

  /** The gpuResidentBytes total diagnostics() reports, without building its per-asset rows. */
  function totalGpuResidentBytes() {
    return gpuResidentBytesTotal;
  }

  // The budget governor only consumes three scalar totals — building two full
  // diagnostics() tables inside enforceBudget minted ~2xN frozen rows plus
  // their owner-metadata sets and sort exactly at the boundary crossing.
  function budgetTotals() {
    return {
      cpuPackageBytes: cpuPackageBytesTotal,
      gpuResidentBytes: totalGpuResidentBytes(),
      unaccountedResources: unaccountedResourceCount,
    };
  }

  function evictIfUnowned(entry, reason) {
    if (!entry || entry.state !== 'resident' || entry.owners.size > 0) return false;
    if (activePendingKeySet().has(entry.key)) return false;
    entry.state = 'evicted';
    rekeySoftBudgetClass(entry);
    assets.delete(entry.key);
    residencyMutationSeq += 1;
    governorBlockedMembers.delete(entry);
    cpuPackageBytesTotal -= entry.cpuPackageBytes;
    noteWarmCoverageEntryMutation(entry);
    evictedAssets++;
    const evictionAt = now();
    const ageMs = Math.max(0, evictionAt - entry.lastReleaseAtMs);
    if (entry.onEvict) {
      try { entry.onEvict(entry.handle, reason); } catch (_) {}
    }
    for (const resourceEntry of entry.resources) {
      resourceEntry.assets.delete(entry);
      if (resourceEntry.assets.size === 0) finalizeResource(resourceEntry, reason);
    }
    emit('asset-evicted', {
      key: entry.key,
      generation: entry.generation,
      reason,
      ageMs,
      resourceCount: entry.resources.size,
    });
    return true;
  }

  function finalizeResource(entry, reason) {
    if (!entry || entry.state !== 'resident') return;
    entry.state = contextLost ? 'abandoned' : 'disposed';
    resources.delete(entry.resource);
    if (entry.unaccounted) unaccountedResourceCount -= 1;
    for (const memory of entry.memoryUnits || []) {
      memory.resources.delete(entry);
      if (memory.resources.size === 0) {
        memoryUnits.delete(memory.identity);
        gpuResidentBytesTotal -= memory.bytes;
      }
    }
    const protectedState = entry.resource && entry.resource[PROTECTED_RESOURCE];
    if (contextLost) {
      abandonedResources++;
      if (protectedState) {
        protectedState.abandoned = true;
        protectedState.finalized = true;
      }
      emit('resource-abandoned', { reason, bytes: entry.bytes });
      return;
    }
    if (protectedState && !protectedState.finalized) {
      protectedState.finalized = true;
      const original = protectedState.originalDispose;
      if (original) {
        entry.resource.dispose = original;
        try { original.call(entry.resource); } catch (_) {}
        // The original disposer has run at the exact zero-ref boundary. Keep subsequent graph
        // teardown idempotent so a parent traversal cannot dispatch the same Three.js dispose twice.
        entry.resource.dispose = protectedDispose;
      }
    } else if (!protectedState && entry.resource && typeof entry.resource.dispose === 'function') {
      try { entry.resource.dispose(); } catch (_) {}
    }
    disposedResources++;
    emit('resource-disposed', { reason, bytes: entry.bytes });
  }

  function rotateSector(nextSectorId) {
    const exactNext = nextSectorId == null ? null : String(nextSectorId);
    const effectiveCurrent = effectiveCurrentSectorId();
    if (exactNext === effectiveCurrent) return false;
    if (effectiveCurrent != null) unpinSectorResidency(effectiveCurrent);
    // A synchronous rotate applies immediately: consume the pending target and out-seq
    // any queued deferred mints so their end-of-drain repoint cannot regress the pointer.
    const seq = ++latestRotateSeq;
    if (warmOwner && warmSectorId === effectiveCurrent) {
      currentSectorId = exactNext;
      appliedRotateSeq = seq;
      pendingSectorTarget = exactNext;
      hasPendingRotate = true;
      emit('sector-rotated', { currentSectorId, warmSectorId });
      return true;
    }
    if (warmOwner) releaseOwner(warmOwner, 'warm-sector-expired');
    warmOwner = null;
    warmSectorId = null;
    const previousSectorId = effectiveCurrent;
    if (previousSectorId != null) {
      const owner = Object.freeze({ type: 'asset-warm-sector', sectorId: previousSectorId, generation: assetGeneration });
      let retained = 0;
      const previousSectorMap = sectorOwnerIndex.get(previousSectorId);
      if (previousSectorMap) {
        const nowMs = now();
        // Snapshot: the warm retain below indexes its own owner into this same
        // sector map, and Map iterators visit entries added mid-walk.
        for (const [entry, row] of [...previousSectorMap]) {
          if (!exitWarmQualifies(entry, row, previousSectorId, false, nowMs)) continue;
          if (retain(entry.key, owner, {
            role: 'warm-previous-sector',
            sectorId: previousSectorId,
          })) retained++;
        }
      }
      if (retained > 0) {
        warmOwner = owner;
        warmSectorId = previousSectorId;
      }
    }
    currentSectorId = exactNext;
    appliedRotateSeq = seq;
    pendingSectorTarget = exactNext;
    hasPendingRotate = true;
    emit('sector-rotated', { currentSectorId, warmSectorId });
    return true;
  }

  // An exit sweep row qualifies only while at least one owner's claim to the
  // departing sector is still live — a lapsed membership (the arm that posted it
  // moved on) must not carry the entry into the exit-warm cohort.
  function hasLiveSectorClaim(entry, sid, includePlayer, nowMs) {
    for (const metadata of entry.owners.values()) {
      if (!includePlayer && metadata.role === 'player') continue;
      for (const memberSid of ownerSectorIds(metadata)) {
        if (String(memberSid) === sid && sectorClaimFresh(metadata, memberSid, nowMs)) return true;
      }
    }
    return false;
  }

  // Shared qualifying predicate for every exit-warm mint site — the prepares and
  // the rotates must filter identically or the ungated seam re-covers the exact
  // cohort the gated one just excluded.
  function exitWarmQualifies(entry, row, sid, includePlayer, nowMs) {
    if (!includePlayer && (!row || row.nonPlayer <= 0)) return false;
    return hasLiveSectorClaim(entry, sid, includePlayer, nowMs);
  }

  function prepareSectorExit(sectorId = currentSectorId, options = {}) {
    const exactSectorId = sectorId == null ? null : String(sectorId);
    if (exactSectorId == null) return 0;
    if (!options.transferPin) unpinSectorResidency(exactSectorId);
    const includePlayer = options.includePlayer === true;
    const warmRole = includePlayer ? 'save-restore-hold' : 'warm-previous-sector';
    if (warmOwner) releaseOwner(warmOwner, 'warm-sector-expired');
    const owner = Object.freeze({ type: 'asset-warm-sector', sectorId: exactSectorId, generation: assetGeneration });
    let retained = 0;
    const exitSectorMap = sectorOwnerIndex.get(exactSectorId);
    if (exitSectorMap) {
      const nowMs = now();
      // Snapshot as above — the warm retain indexes its own owner into this map.
      for (const [entry, row] of [...exitSectorMap]) {
        if (!exitWarmQualifies(entry, row, exactSectorId, includePlayer, nowMs)) continue;
        if (retain(entry.key, owner, { role: warmRole, sectorId: exactSectorId })) retained++;
      }
    }
    warmOwner = retained > 0 ? owner : null;
    warmSectorId = retained > 0 ? exactSectorId : null;
    // Mint the coverage ledger here while the caller still bounds the seam —
    // otherwise the first live retain after the hold pays the O(warmAssets x
    // owners-per-entry) census inside whatever presented frame it lands in.
    if (warmOwner) warmCoverageComplete(warmOwner, owners.get(warmOwner));
    emit('sector-exit-warmed', { sectorId: exactSectorId, retained });
    return retained;
  }

  // Steps twin of the warm-coverage census: same set, minted under a paced
  // iterator. Aborts early if the hold moved on or a lazy mint beat it.
  function* mintWarmCoverageSteps(owner) {
    const warmState = owners.get(owner);
    if (!warmState || (warmCoverage && warmCoverage.owner === owner)) return;
    const assetList = [...warmState.assets];
    const uncovered = new Set();
    for (let i = 0; i < assetList.length; i++) {
      if (warmOwner !== owner || (warmCoverage && warmCoverage.owner === owner)) return;
      if (!warmEntryCovered(assetList[i], owner)) uncovered.add(assetList[i].key);
      if ((i & 255) === 255) yield;
    }
    if (warmOwner === owner && (!warmCoverage || warmCoverage.owner !== owner)) {
      warmCoverage = { owner, uncovered };
    }
  }

  // Deferred twin: snapshots the qualifying rows eagerly (inside the emit,
  // while owner qualification still reflects the departing sector), then hands
  // back an iterator that paces the previous-warm release, the retain loop and
  // the coverage pre-mint across presented frames. Abandon-safe — a mid-mint
  // return() releases the partially retained warm owner via the finally.
  function prepareSectorExitDeferred(sectorId = currentSectorId, options = {}) {
    const exactSectorId = sectorId == null ? null : String(sectorId);
    if (exactSectorId == null) return null;
    if (!options.transferPin) unpinSectorResidency(exactSectorId);
    const includePlayer = options.includePlayer === true;
    const warmRole = includePlayer ? 'save-restore-hold' : 'warm-previous-sector';
    const exitSectorMap = sectorOwnerIndex.get(exactSectorId);
    const nowMs = now();
    const rows = exitSectorMap
      ? [...exitSectorMap]
        .filter(([entry, row]) => exitWarmQualifies(entry, row, exactSectorId, includePlayer, nowMs))
        .map(([entry]) => entry.key)
      : [];
    const owner = Object.freeze({ type: 'asset-warm-sector', sectorId: exactSectorId, generation: assetGeneration });
    return (function* () {
      if (warmOwner) releaseOwner(warmOwner, 'warm-sector-expired');
      yield;
      let retained = 0;
      let committed = false;
      try {
        for (let i = 0; i < rows.length; i++) {
          if (retain(rows[i], owner, { role: warmRole, sectorId: exactSectorId })) retained++;
          if ((i & 255) === 255) yield;
        }
        committed = true;
      } finally {
        if (!committed && retained > 0) releaseOwner(owner, 'warm-sector-mint-abandoned');
      }
      if (retained > 0) {
        warmOwner = owner;
        warmSectorId = exactSectorId;
        yield* mintWarmCoverageSteps(owner);
      } else {
        warmOwner = null;
        warmSectorId = null;
      }
      emit('sector-exit-warmed', { sectorId: exactSectorId, retained });
      return retained;
    })();
  }

  // Deferred twin of rotateSector: the cheap paths still apply synchronously
  // (returns null when the rotation applied inline — callers should still report
  // rotated=true, and `false` when the sector was already current, mirroring the
  // sync rotate's boolean); a real warm mint snapshots its rows eagerly and
  // returns an iterator that paces the release/retain/coverage work.
  function rotateSectorDeferred(nextSectorId) {
    const exactNext = nextSectorId == null ? null : String(nextSectorId);
    // The pointer lags one rotation while an earlier mint is still queued; the sector
    // this call departs is the newest REQUESTED target, not the stale live one — this
    // also keeps reversal requests (B→A while A→B is queued) from being dropped.
    const effectiveCurrent = effectiveCurrentSectorId();
    if (exactNext === effectiveCurrent) return false;
    if (effectiveCurrent != null) unpinSectorResidency(effectiveCurrent);
    const rotateSeq = ++latestRotateSeq;
    if (warmOwner && warmSectorId === effectiveCurrent) {
      currentSectorId = exactNext;
      appliedRotateSeq = rotateSeq;
      pendingSectorTarget = exactNext;
      hasPendingRotate = true;
      emit('sector-rotated', { currentSectorId, warmSectorId });
      return null;
    }
    pendingSectorTarget = exactNext;
    hasPendingRotate = true;
    const previousSectorId = effectiveCurrent;
    const previousSectorMap = previousSectorId != null ? sectorOwnerIndex.get(previousSectorId) : null;
    const rotateNowMs = now();
    const rows = previousSectorMap
      ? [...previousSectorMap]
        .filter(([entry, row]) => exitWarmQualifies(entry, row, previousSectorId, false, rotateNowMs))
        .map(([entry]) => entry.key)
      : [];
    const owner = previousSectorId != null
      ? Object.freeze({ type: 'asset-warm-sector', sectorId: previousSectorId, generation: assetGeneration })
      : null;
    const mintIterator = (function* () {
      try {
        if (warmOwner) releaseOwner(warmOwner, 'warm-sector-expired');
        yield;
        let retained = 0;
        let committed = false;
        // appliedRotateSeq only advances past this seq via a newer applied rotate
        // or the context repin — either way the queued mint is dead and its retain
        // pass is wasted work. Bail to the marker-clearing finally; the inner
        // committed guard releases any partial mint.
        const superseded = () => appliedRotateSeq >= rotateSeq;
        try {
          for (let i = 0; i < rows.length && !superseded(); i++) {
            if (retain(rows[i], owner, { role: 'warm-previous-sector', sectorId: previousSectorId })) retained++;
            if ((i & 255) === 255) yield;
          }
          committed = !superseded();
        } finally {
          if (!committed && retained > 0) releaseOwner(owner, 'warm-sector-mint-abandoned');
        }
        if (!superseded()) {
          if (retained > 0) {
            warmOwner = owner;
            warmSectorId = previousSectorId;
            yield* mintWarmCoverageSteps(owner);
          } else {
            warmOwner = null;
            warmSectorId = null;
          }
          // A cheap-path or sync rotate that superseded this one already moved the
          // pointer; repoint only while this is still the newest applied rotation.
          if (rotateSeq > appliedRotateSeq) {
            currentSectorId = exactNext;
            appliedRotateSeq = rotateSeq;
          }
          emit('sector-rotated', { currentSectorId, warmSectorId });
        }
        return true;
      } finally {
        // Drain-abandon (.return()) or supersede: drop the stale pending marker so
        // later calls re-derive from the live pointer instead of a dead request.
        if (hasPendingRotate && pendingSectorTarget === exactNext) hasPendingRotate = false;
      }
    })();
    // A queued mint killed before its first .next() never enters the generator,
    // so its finally (and the pending-marker cleanup) never runs. Chain abandon
    // sites call this hook instead: finalize the rotation the requester already
    // observed via effectiveCurrentSectorId() and drop the dead marker.
    mintIterator.onAbandoned = () => {
      if (hasPendingRotate && pendingSectorTarget === exactNext) hasPendingRotate = false;
      if (rotateSeq > appliedRotateSeq) {
        currentSectorId = exactNext;
        appliedRotateSeq = rotateSeq;
      }
    };
    return mintIterator;
  }

  function handleContextLost() {
    if (contextLost) return false;
    contextLost = true;
    emit('context-lost', { contextGeneration });
    return true;
  }

  function handleContextRestored(options = {}) {
    const roster = options && Array.isArray(options.roster) ? options.roster : null;
    const sectorId = options && options.sectorId != null ? String(options.sectorId) : null;
    const repin = () => {
      if (sectorId) {
        currentSectorId = sectorId;
        // The repin is authoritative: consume every queued rotate's seq so a still-
        // draining deferred mint cannot repoint the pointer back across the restore.
        hasPendingRotate = false;
        pendingSectorTarget = null;
        appliedRotateSeq = latestRotateSeq;
      }
      if (!roster) return;
      beginVisibilityPresent();
      for (let i = 0; i < roster.length; i++) noteVisibility(roster[i], true);
    };
    if (!contextLost) {
      repin();
      return false;
    }
    contextLost = false;
    contextGeneration++;
    repin();
    emit('context-restored', { contextGeneration, sectorId });
    return true;
  }

  function disposeAll(reason = 'registry-disposed', disposeResources = true) {
    const wasContextLost = contextLost;
    if (!disposeResources) contextLost = true;
    packageCacheBudgetDepth++;
    try {
      for (const request of [...pendingRequests]) request.cancel(reason);
      for (const owner of [...owners.keys()]) releaseOwner(owner, reason);
      for (const entry of [...assets.values()]) evictIfUnowned(entry, reason);
    } finally {
      packageCacheBudgetDepth--;
    }
    contextLost = wasContextLost;
  }

  // Per-entry diagnostics row memo on ownersVersion + the canonical flag —
  // every field keys off the owner set, refCount/resource/byte totals that are
  // stable while resident, so an unchanged entry serves its frozen row without
  // the O(owners) set/dedup/sort mints inside every seam publish.
  function diagnosticsRow(entry, canonical) {
    const memo = entry.diagRowMemo;
    if (memo && memo.ownersVersion === entry.ownersVersion && memo.canonical === canonical) {
      return memo.row;
    }
    const gpuResidentBytes = assetResidentBytes(entry);
    const unaccountedResources = assetUnaccountedResources(entry);
    const row = {
      key: entry.key,
      refCount: entry.owners.size,
      resourceCount: entry.resources.size,
      // `bytes` remains as the compatibility field consumed by existing diagnostics readers.
      // It is never populated from encoded package size; it aliases authoritative GPU bytes.
      bytes: gpuResidentBytes,
      gpuResidentBytes,
      cpuPackageBytes: entry.cpuPackageBytes,
      unaccountedResources,
      unaccountedBytes: unaccountedResources > 0 ? null : 0,
      gpuAccountingAuthoritative: unaccountedResources === 0,
      roles: Object.freeze([...new Set([...entry.owners.values()].map((metadata) => metadata && metadata.role).filter(Boolean))].sort()),
      presentationTiers: Object.freeze([...new Set([...entry.owners.values()]
        .map((metadata) => metadata && metadata.presentationTier).filter(Boolean))].sort()),
      sectors: Object.freeze([...new Set([...entry.owners.values()].flatMap((metadata) => ownerSectorIds(metadata)))].sort()),
    };
    if (!canonical) row.generation = entry.generation;
    const frozen = Object.freeze(row);
    entry.diagRowMemo = { ownersVersion: entry.ownersVersion, canonical, row: frozen };
    return frozen;
  }

  function diagnostics(diagnosticOptions = {}) {
    const canonical = diagnosticOptions.canonical === true;
    const includeEvents = diagnosticOptions.includeEvents !== false && !canonical;
    const ownerRows = diagnosticOptions.includeOwners === true
      ? [...owners.entries()].map(([owner, state]) => {
        let tag = null;
        if (owner && typeof owner === 'object') {
          tag = owner.type || owner.name || null;
          if (!tag && owner.userData && owner.userData.kind) tag = `boundary:${owner.userData.kind}`;
          if (!tag && owner.constructor && owner.constructor.name) tag = owner.constructor.name;
        }
        if (!tag) tag = typeof owner;
        return Object.freeze({
          owner: String(tag),
          // `.type` wins the tag for Object3D owners, so surface `.name` separately — a boundary
          // owner row must name WHICH boundary still pins assets or the row is unactionable.
          ownerName: owner && typeof owner === 'object' && typeof owner.name === 'string'
            ? owner.name
            : null,
          // Render-package owners carry their content hash; surfaces which package a pending
          // decode request belongs to (the row tag alone collapses every package owner to one).
          contentHash: owner && typeof owner === 'object' && typeof owner.contentHash === 'string'
            ? owner.contentHash
            : null,
          released: state.released === true,
          assets: state.assets.size,
          requests: state.requests.size,
          requestKeys: Object.freeze([...state.requests].map((request) => String(request.key || ''))),
          roles: Object.freeze([...new Set([...state.assets]
            .flatMap((entry) => [...entry.owners.values()])
            .map((metadata) => metadata && metadata.role)
            .filter(Boolean))].sort()),
          bytes: [...state.assets].reduce((sum, entry) => sum + assetResidentBytes(entry), 0),
        });
      }).sort((a, b) => b.bytes - a.bytes || a.owner.localeCompare(b.owner))
      : null;
    const assetRows = [...assets.values()].map((entry) => diagnosticsRow(entry, canonical))
      .sort((a, b) => a.key.localeCompare(b.key));
    let gpuResidentBytes = 0;
    for (const unit of memoryUnits.values()) gpuResidentBytes += unit.bytes;
    let cpuPackageBytes = 0;
    for (const entry of assets.values()) cpuPackageBytes += entry.cpuPackageBytes;
    let unaccountedResources = 0;
    for (const entry of resources.values()) if (entry.unaccounted) unaccountedResources++;
    // The class ledgers carry these totals per-mutation — read them instead of
    // re-walking the table (the verify cadence re-derives them as drift checks).
    const packageCacheOnlyBytes = packageCacheOnlyBytesTotal;
    const softResidentBytes = softResidentBytesTotal;
    return Object.freeze({
      schema: 'spaceface.assetResidency.v2',
      residentAssets: assets.size,
      residentResources: resources.size,
      // Keep the legacy name stable for consumers while making the unit explicit.
      residentBytes: gpuResidentBytes,
      gpuResidentBytes,
      cpuPackageBytes,
      unaccountedResources,
      // Unknown allocations are deliberately not guessed. null is the receipt that the bytes
      // cannot be added to the GPU total until a resource-specific accounting adapter exists.
      unaccountedBytes: unaccountedResources > 0 ? null : 0,
      gpuAccountingAuthoritative: unaccountedResources === 0,
      ownerCount: owners.size,
      ...(ownerRows ? { owners: Object.freeze(ownerRows) } : {}),
      pendingRequests: pendingRequests.size,
      disposedResources,
      abandonedResources,
      evictedAssets,
      ledgerDriftEvents,
      cacheSweepCount,
      packageCacheOnlyBytes,
      packageCacheOnlyMaxBytes,
      softResidentBytes,
      softResidentMaxBytes,
      currentSectorId,
      warmSectorId,
      contextLost,
      contextGeneration,
      // W125 coverage-gap incidence: retains without metadata.sectorId, split by
      // whether the entry is warm-mint-visible anyway (sectorOwnerRefs > 0) or
      // invisible (sole owner, unindexed). byRole names the roles minting them.
      sectorlessOwnerRetains: Object.freeze({
        total: sectorlessOwnerRetains.total,
        onSectorIndexedEntries: sectorlessOwnerRetains.onSectorIndexedEntries,
        soleOwnerUnindexed: sectorlessOwnerRetains.soleOwnerUnindexed,
        byRole: Object.freeze([...sectorlessOwnerRetains.byRole.entries()]
          .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
          .slice(0, 8)
          .map(([role, count]) => Object.freeze({ role, count }))),
      }),
      assets: Object.freeze(assetRows),
      eventHistorySize: events.length,
      events: Object.freeze(includeEvents ? events.slice() : []),
    });
  }

  function canonicalDiagnostics() {
    // The canonical snapshot is rebuilt on every seam call (mesh reconcile, residency service,
    // the 0.25 s readiness poll) — an O(assets) frozen-row sort each time. The registry only
    // changes through emit-bearing mutations, so reuse the frozen snapshot until the next one.
    if (canonicalDiagnosticsEpoch !== diagnosticsEpoch) {
      canonicalDiagnosticsCache = diagnostics({ canonical: true, includeEvents: false });
      canonicalDiagnosticsEpoch = diagnosticsEpoch;
    }
    return canonicalDiagnosticsCache;
  }

  function has(key) {
    const entry = assets.get(String(key || ''));
    return !!entry && entry.state === 'resident';
  }

  // Read-only probe for the residency plan table: one refcount and one byte count per file key, read
  // here and never copied into the table.
  function assetFootprint(key) {
    const entry = assets.get(String(key || ''));
    if (!entry || entry.state !== 'resident') return null;
    let bytes = 0;
    for (const row of entry.resources) bytes += Number(row.bytes) || 0;
    return { ownerCount: entry.owners.size, bytes };
  }

  /**
   * The template pin one asset key carries right now: its live generation, and whether a pinned
   * sector claims it (any owner scoped to a sector in `pinnedSectors`). The ready-template cache
   * asks this at eviction time instead of counting entries: a template whose generation still
   * lives and whose sector is pinned is required and must not be evicted to make room, while a
   * template from a dead generation is stale no matter who pinned the old one.
   */
  function templatePin(key) {
    const entry = assets.get(String(key || ''));
    if (!entry || entry.state !== 'resident') return null;
    return Object.freeze({
      key: entry.key, generation: entry.generation, pinned: entryPinnedBySector(entry),
    });
  }

  // Positive knowledge of a non-resident lifecycle (evicted/disposed/abandoned/in-flight).
  // Distinguishes "tracked and gone" from "never registered" — callers that also trust a
  // record's own residency stamp must not treat an absent key as proof of eviction.
  function knownNonResident(key) {
    const entry = assets.get(String(key || ''));
    return !!entry && entry.state !== 'resident';
  }

  function governorEntry(entry, kind = 'gpu', activePendingKeys = null) {
    const activeRequest = activePendingKeys
      ? activePendingKeys.has(entry.key)
      : activePendingKeySet().has(entry.key);
    // Row memo: owner clones, role/tier dedups and the memoryUnits walk all key
    // off the owner set, which mutates only through the membership funnel
    // (ownersVersion). activeRequest is the one volatile field — it is a Set
    // probe per consult, restamped onto the shared row each call. Consumers
    // only read rows or shallow-copy them (selectEvictions), so sharing is safe.
    const memo = entry.governorRowMemo;
    if (memo && memo.ownersVersion === entry.ownersVersion && memo.kind === kind) {
      memo.row.activeRequest = activeRequest;
      return memo.row;
    }
    const ownerRecords = [...entry.owners.values()].map((metadata) => ({ ...(metadata || {}) }));
    const roles = [...new Set(ownerRecords.map((metadata) => metadata.role).filter(Boolean))];
    const presentationTiers = [...new Set(ownerRecords
      .map((metadata) => metadata.presentationTier).filter(Boolean))];
    const memoryUnits = [];
    if (kind === 'gpu') {
      const seenMemoryUnits = new Set();
      for (const resource of entry.resources) {
        for (const unit of resource.memoryUnits || []) {
          if (!unit || seenMemoryUnits.has(unit.identity)) continue;
          seenMemoryUnits.add(unit.identity);
          memoryUnits.push({ identity: unit.identity, bytes: unit.bytes });
        }
      }
    }
    const gpuResidentBytes = assetResidentBytes(entry);
    const row = {
      key: entry.key,
      // `bytes` is retained as the GPU compatibility alias. CPU planning uses the separate
      // package-byte field and never falls through to this value.
      bytes: gpuResidentBytes,
      gpuBytes: gpuResidentBytes,
      cpuBytes: entry.cpuPackageBytes,
      kind,
      roles,
      presentationTiers,
      ownerRecords,
      activeRequest,
      memoryUnits: kind === 'gpu' ? memoryUnits : null,
      // memoryUnitList()'s output for this row, minted once per memo — the enforce census
      // consults it per pass instead of re-deduping/re-validating the same unit walk.
      validatedUnits: kind === 'gpu'
        ? memoryUnits.filter((unit) => unit && unit.identity != null
            && Number.isFinite(Number(unit.bytes)) && Number(unit.bytes) > 0)
        : null,
    };
    entry.governorRowMemo = { ownersVersion: entry.ownersVersion, kind, row };
    return row;
  }

  function blockedBreakdown(entries, reasonsByRow = null) {
    const kind = entries[0]?.kind === 'cpu' ? 'cpu' : 'gpu';
    const unitsByReason = new Map();
    for (const entry of entries) {
      if (isGovernorEntryEvictable(entry)) continue;
      const reasons = (reasonsByRow && reasonsByRow.get(entry)) || governorEntryBlockReasons(entry);
      const fallback = reasons.length > 0 ? reasons : ['protected'];
      for (const reason of fallback) {
        let units = unitsByReason.get(reason);
        if (!units) {
          units = new Map();
          unitsByReason.set(reason, units);
        }
        if (Array.isArray(entry.memoryUnits) && entry.memoryUnits.length > 0) {
          for (const unit of entry.memoryUnits) {
            if (!unit || unit.identity == null) continue;
            units.set(unit.identity, Math.max(units.get(unit.identity) || 0, Number(unit.bytes) || 0));
          }
        } else {
          const bytes = kind === 'cpu' ? Number(entry.cpuBytes) || 0 : Number(entry.gpuBytes) || 0;
          units.set(entry, bytes);
        }
      }
    }
    const byRole = {};
    const byReason = {};
    for (const [reason, units] of unitsByReason) {
      let bytes = 0;
      for (const value of units.values()) bytes += value;
      const role = reason.startsWith('role:') ? reason.slice(5) : reason;
      byRole[role] = (byRole[role] || 0) + bytes;
      byReason[reason] = (byReason[reason] || 0) + bytes;
    }
    return {
      byRole: Object.freeze(byRole),
      byReason: Object.freeze(byReason),
    };
  }

  function enforceBudget(kind = 'gpu') {
    const before = budgetTotals();
    const initialResidentBytes = kind === 'cpu' ? before.cpuPackageBytes : before.gpuResidentBytes;
    // One pending-request snapshot per call keeps each census map O(assets)+O(requests) —
    // the inline per-entry scan was O(assets x requests) and ran twice (before + after
    // entries). The per-candidate re-check below still consults live requests through the
    // default governorEntry path, so a plan can never outrace a decode completing mid-call.
    const governorCapBytes = kind === 'cpu' ? governor.maxCpuBytes : governor.maxGpuBytes;
    // Every census input is funnelled behind the two mutation seqs; identical
    // seqs + byte ledgers + cap reproduce the last receipt verbatim, so a
    // residency poll that changed nothing serves the frozen plan in O(1)
    // instead of re-walking O(blocked). An evicting call mutates through a
    // funnel, so a memoized plan can never skip live evictions.
    const memo = enforcePlanMemo;
    if (memo
      && memo.kind === kind
      && memo.residencyMutationSeq === residencyMutationSeq
      && memo.pendingRequestSeq === pendingRequestSeq
      && memo.cpuPackageBytes === before.cpuPackageBytes
      && memo.gpuResidentBytes === before.gpuResidentBytes
      && memo.unaccountedResources === before.unaccountedResources
      && memo.governorCapBytes === governorCapBytes) {
      return memo.receipt;
    }
    const overBudgetKnown = initialResidentBytes > governorCapBytes;
    const activePendingKeys = activePendingKeySet();
    const entries = [];
    // Blocked rows are collected inside the same census walk — a planned evict
    // can only remove evictable rows, so the blocked set survives to the
    // after-table unchanged; the membership filter below stays for mutations
    // that raced the census itself. Each blocked row's reasons mint on this pass
    // too: the planner consumes them (plus the unit-owner index) as option
    // projections, and the after-table breakdown reuses them — the blocked set
    // is walked once, not three times. Under the cap the plan can only be
    // evict:[], so the entries list and unit-owner index are skipped outright.
    const blockedRows = [];
    const blockedReasons = new Map();
    const unitOwners = overBudgetKnown ? new Map() : null;
    const entryUnitIds = overBudgetKnown ? [] : null;
    let hasMemoryModel = false;
    if (overBudgetKnown) {
      for (const entry of assets.values()) {
        const row = governorEntry(entry, kind, activePendingKeys);
        const index = entries.length;
        entries.push(row);
        if (Array.isArray(row.memoryUnits)) hasMemoryModel = true;
        const units = row.validatedUnits !== undefined ? row.validatedUnits : memoryUnitList(row);
        const effective = units && units.length > 0
          ? units
          : [{ identity: row, bytes: numericBytes(row, kind) }];
        const ids = [];
        for (const unit of effective) {
          if (!unit || unit.bytes <= 0) continue;
          ids.push(unit.identity);
          let record = unitOwners.get(unit.identity);
          if (!record) {
            record = { bytes: unit.bytes, entryIndexes: new Set() };
            unitOwners.set(unit.identity, record);
          } else {
            record.bytes = Math.max(record.bytes, unit.bytes);
          }
          record.entryIndexes.add(index);
        }
        entryUnitIds[index] = ids;
      }
    }
    // Blocked rows mint off the live member set for both paths — per-member re-qualify
    // on this call's pending snapshot keeps the set exact while the per-row policy
    // check drops out of the census entirely (O(blocked), O(1) when the set is empty).
    for (const entry of governorBlockedMembers) {
      if (assets.get(entry.key) !== entry) continue;
      const row = governorEntry(entry, kind, activePendingKeys);
      if (!isGovernorEntryEvictable(row)) {
        blockedRows.push(row);
        blockedReasons.set(row, governorEntryBlockReasons(row));
      }
    }
    const memoryUnitOwners = hasMemoryModel ? unitOwners : null;
    // Under the named ceiling the planner can only return evict:[] — selectEvictions
    // takes its early-out before touching evictions — so the spread/sort/index build
    // is skipped outright; the receipt still carries the same fields, and the blocked
    // breakdown below reports the real composition from `entries` like before.
    const plan = initialResidentBytes <= governorCapBytes
      ? {
        overBudget: false,
        residentBytes: initialResidentBytes,
        initialResidentBytes,
        remainingBytes: initialResidentBytes,
        evictedBytes: 0,
        plannedEvictedBytes: 0,
        budgetBytes: governorCapBytes,
        budgetSatisfied: true,
        protectedShortfallBytes: 0,
        kind,
        blockedBytesByRole: Object.freeze({}),
        blockedBytesByReason: Object.freeze({}),
        evict: Object.freeze([]),
      }
      : governor.plan(entries, kind, { initialResidentBytes, blockedRows, blockedReasons, memoryUnitOwners, entryUnitIds });
    const evicted = [];
    for (const key of plan.evict) {
      const entry = assets.get(String(key || ''));
      if (!entry) continue;
      const candidate = governorEntry(entry, kind);
      // Re-check against live owners and requests. A plan can race a decode completion or a new
      // presentation retain between planning and execution; releasing only a fully evictable
      // candidate keeps the planner/executor contract fail-closed.
      if (!isGovernorEntryEvictable(candidate)) continue;
      let everyOwnerEvictable = true;
      for (const metadata of entry.owners.values()) {
        if (!isGovernorOwnerEvictable(metadata)) {
          everyOwnerEvictable = false;
          break;
        }
      }
      if (!everyOwnerEvictable) continue;
      if (visibilityHeld(entry)) continue;
      for (const owner of [...entry.owners.keys()]) release(entry.key, owner, 'governor-budget');
      evictIfUnowned(entry, 'governor-budget');
      if (!assets.has(String(key))) evicted.push(key);
    }
    // An empty plan.evict means no release() ran — the blocked rows collected in
    // the census are byte-identical to the after-table's. A non-empty evict plan
    // can only remove evictable rows, so the blocked set needs no filter there;
    // the same filter covers mutations that raced the census itself (mid-flight
    // releases in the stepped twin).
    const afterBlockedRows = plan.evict.length === 0
      ? blockedRows
      : blockedRows.filter((row) => assets.has(row.key));
    const after = budgetTotals();
    const beforeBytes = Number(kind === 'cpu' ? before.cpuPackageBytes : before.gpuResidentBytes) || 0;
    const remainingBytes = Number(kind === 'cpu' ? after.cpuPackageBytes : after.gpuResidentBytes) || 0;
    const evictedBytes = Math.max(0, beforeBytes - remainingBytes);
    const blocked = blockedBreakdown(afterBlockedRows, blockedReasons);
    const budgetBytes = Number(plan.budgetBytes);
    const gpuAccountingAuthoritative = kind !== 'gpu' || after.unaccountedResources === 0;
    const indeterminate = !gpuAccountingAuthoritative;
    const budgetSatisfied = indeterminate
      ? false
      : Number.isFinite(budgetBytes) ? remainingBytes <= budgetBytes : true;
    const receipt = Object.freeze({
      ...plan,
      evicted: Object.freeze(evicted),
      evictedBytes,
      remainingBytes,
      // GPU remains the compatibility receipt. `remainingBytes` is the selected budget kind.
      residentBytes: after.gpuResidentBytes,
      gpuResidentBytes: after.gpuResidentBytes,
      cpuPackageBytes: after.cpuPackageBytes,
      budgetSatisfied,
      overBudget: indeterminate ? null : !budgetSatisfied,
      indeterminate,
      gpuAccountingAuthoritative,
      unaccountedResources: after.unaccountedResources,
      protectedShortfallBytes: indeterminate ? null : budgetSatisfied ? 0 : remainingBytes - budgetBytes,
      blockedBytesByRole: blocked.byRole,
      blockedBytesByReason: blocked.byReason,
    });
    enforcePlanMemo = {
      kind,
      residencyMutationSeq,
      pendingRequestSeq,
      cpuPackageBytes: after.cpuPackageBytes,
      gpuResidentBytes: after.gpuResidentBytes,
      unaccountedResources: after.unaccountedResources,
      governorCapBytes,
      receipt,
    };
    return receipt;
  }

  // Stepped twin of enforceBudget: identical plan/evict/receipt semantics with the
  // O(assets) census and the evict loop batched under the caller's slice clock —
  // the sector:exit seam was the last site paying the whole mint inside one emit.
  function* enforceBudgetSteps(kind = 'gpu', batchEntries = 256) {
    const before = budgetTotals();
    const initialResidentBytes = kind === 'cpu' ? before.cpuPackageBytes : before.gpuResidentBytes;
    const governorCapBytes = kind === 'cpu' ? governor.maxCpuBytes : governor.maxGpuBytes;
    // Same memo as the sync twin — the consult runs at first .next(), so a mint
    // held across frames still re-validates the seqs at drive time.
    const memo = enforcePlanMemo;
    if (memo
      && memo.kind === kind
      && memo.residencyMutationSeq === residencyMutationSeq
      && memo.pendingRequestSeq === pendingRequestSeq
      && memo.cpuPackageBytes === before.cpuPackageBytes
      && memo.gpuResidentBytes === before.gpuResidentBytes
      && memo.unaccountedResources === before.unaccountedResources
      && memo.governorCapBytes === governorCapBytes) {
      return memo.receipt;
    }
    const overBudgetKnown = initialResidentBytes > governorCapBytes;
    const activePendingKeys = activePendingKeySet();
    const entries = [];
    const blockedRows = [];
    // Same single-fold census as the sync twin: blocked reasons mint once off the member
    // set and serve both the planner's blocked loop and the after-table breakdown; the
    // entries list and unit-owner index mint only when the ledger is already over the cap
    // (the plan can only be evict:[] otherwise). Yield cadence keeps its
    // O(assets)/batchEntries contract.
    const blockedReasons = new Map();
    const unitOwners = overBudgetKnown ? new Map() : null;
    const entryUnitIds = overBudgetKnown ? [] : null;
    let hasMemoryModel = false;
    let visited = 0;
    if (overBudgetKnown) {
      for (const entry of assets.values()) {
        const row = governorEntry(entry, kind, activePendingKeys);
        const index = entries.length;
        entries.push(row);
        if (Array.isArray(row.memoryUnits)) hasMemoryModel = true;
        const units = row.validatedUnits !== undefined ? row.validatedUnits : memoryUnitList(row);
        const effective = units && units.length > 0
          ? units
          : [{ identity: row, bytes: numericBytes(row, kind) }];
        const ids = [];
        for (const unit of effective) {
          if (!unit || unit.bytes <= 0) continue;
          ids.push(unit.identity);
          let record = unitOwners.get(unit.identity);
          if (!record) {
            record = { bytes: unit.bytes, entryIndexes: new Set() };
            unitOwners.set(unit.identity, record);
          } else {
            record.bytes = Math.max(record.bytes, unit.bytes);
          }
          record.entryIndexes.add(index);
        }
        entryUnitIds[index] = ids;
        if (++visited % batchEntries === 0) yield;
      }
    }
    for (const entry of governorBlockedMembers) {
      if (assets.get(entry.key) !== entry) continue;
      const row = governorEntry(entry, kind, activePendingKeys);
      if (!isGovernorEntryEvictable(row)) {
        blockedRows.push(row);
        blockedReasons.set(row, governorEntryBlockReasons(row));
      }
      if (++visited % batchEntries === 0) yield;
    }
    const memoryUnitOwners = hasMemoryModel ? unitOwners : null;
    const plan = initialResidentBytes <= governorCapBytes
      ? {
        overBudget: false,
        residentBytes: initialResidentBytes,
        initialResidentBytes,
        remainingBytes: initialResidentBytes,
        evictedBytes: 0,
        plannedEvictedBytes: 0,
        budgetBytes: governorCapBytes,
        budgetSatisfied: true,
        protectedShortfallBytes: 0,
        kind,
        blockedBytesByRole: Object.freeze({}),
        blockedBytesByReason: Object.freeze({}),
        evict: Object.freeze([]),
      }
      : governor.plan(entries, kind, { initialResidentBytes, blockedRows, blockedReasons, memoryUnitOwners, entryUnitIds });
    const evicted = [];
    for (const key of plan.evict) {
      if (++visited % batchEntries === 0) yield;
      const entry = assets.get(String(key || ''));
      if (!entry) continue;
      const candidate = governorEntry(entry, kind);
      // Same live re-check as the sync twin — a plan can race a decode completion
      // or a new presentation retain between steps; only fully evictable
      // candidates release.
      if (!isGovernorEntryEvictable(candidate)) continue;
      let everyOwnerEvictable = true;
      for (const metadata of entry.owners.values()) {
        if (!isGovernorOwnerEvictable(metadata)) {
          everyOwnerEvictable = false;
          break;
        }
      }
      if (!everyOwnerEvictable) continue;
      if (visibilityHeld(entry)) continue;
      for (const owner of [...entry.owners.keys()]) release(entry.key, owner, 'governor-budget');
      evictIfUnowned(entry, 'governor-budget');
      if (!assets.has(String(key))) evicted.push(key);
    }
    const afterBlockedRows = plan.evict.length === 0
      ? blockedRows
      : blockedRows.filter((row) => assets.has(row.key));
    const after = budgetTotals();
    const beforeBytes = Number(kind === 'cpu' ? before.cpuPackageBytes : before.gpuResidentBytes) || 0;
    const remainingBytes = Number(kind === 'cpu' ? after.cpuPackageBytes : after.gpuResidentBytes) || 0;
    const evictedBytes = Math.max(0, beforeBytes - remainingBytes);
    const blocked = blockedBreakdown(afterBlockedRows, blockedReasons);
    const budgetBytes = Number(plan.budgetBytes);
    const gpuAccountingAuthoritative = kind !== 'gpu' || after.unaccountedResources === 0;
    const indeterminate = !gpuAccountingAuthoritative;
    const budgetSatisfied = indeterminate
      ? false
      : Number.isFinite(budgetBytes) ? remainingBytes <= budgetBytes : true;
    const receipt = Object.freeze({
      ...plan,
      evicted: Object.freeze(evicted),
      evictedBytes,
      remainingBytes,
      residentBytes: after.gpuResidentBytes,
      gpuResidentBytes: after.gpuResidentBytes,
      cpuPackageBytes: after.cpuPackageBytes,
      budgetSatisfied,
      overBudget: indeterminate ? null : !budgetSatisfied,
      indeterminate,
      gpuAccountingAuthoritative,
      unaccountedResources: after.unaccountedResources,
      protectedShortfallBytes: indeterminate ? null : budgetSatisfied ? 0 : remainingBytes - budgetBytes,
      blockedBytesByRole: blocked.byRole,
      blockedBytesByReason: blocked.byReason,
    });
    enforcePlanMemo = {
      kind,
      residencyMutationSeq,
      pendingRequestSeq,
      cpuPackageBytes: after.cpuPackageBytes,
      gpuResidentBytes: after.gpuResidentBytes,
      unaccountedResources: after.unaccountedResources,
      governorCapBytes,
      receipt,
    };
    return receipt;
  }

  return Object.freeze({
    registerAsset,
    retain,
    reclaimWarm,
    beginRequest,
    release,
    releaseOwner,
    reviveOwner,
    releaseDetachedBoundaryOwners,
    releaseDetachedBoundaryOwnersSteps,
    releaseUnreferencedCacheOwners,
    releaseUnreferencedCacheOwnersSteps,
    verifyLedgerConsistency,
    handoffOwnerWhenCovered,
    isOwnerReleased,
    rotateSector,
    rotateSectorDeferred,
    prepareSectorExit,
    prepareSectorExitDeferred,
    pinSectorResidency,
    unpinSectorResidency,
    pinnedSectorIds,
    templatePin,
    setEvictionCorridor,
    handleContextLost,
    handleContextRestored,
    beginVisibilityPresent,
    noteVisibility,
    noteOwnerVisibility,
    visibilityKeysForOwners,
    advanceVisibilityHysteresis,
    // Cache-held entries (decoded package templates, warm-sector holds) are not reachable from
    // the live scene, so the context-loss detach pass cannot find them there. Hand the registry's
    // tracked resources to that pass directly: without it, a post-restore eviction dispatches the
    // stale pre-loss dispose listener and deletes dead handles through the new context.
    contextLossResources() { return [...resources.keys()]; },
    disposeAll,
    has,
    assetFootprint,
    knownNonResident,
    enforceBudget,
    enforceBudgetSteps,
    cacheOwnershipTotals() {
      return { packageCacheOnlyBytes: packageCacheOnlyBytesTotal, softResidentBytes: softResidentBytesTotal,
        declaredPackageBytes: cpuPackageBytesTotal };
    },
    diagnostics,
    canonicalDiagnostics,
  });
}

export function applySectorExitResidency(residency, sectorId, options = {}) {
  if (!residency) return null;
  // A caller that drives the cleanup iterator itself can also take over the
  // warm mint — it rides as leg 0 of the same paced drive instead of paying
  // its O(sector) release+retain loop inside the exit emit.
  let warmMintIter = null;
  if (options.deferWarmMint === true
    && typeof options.driveCacheCleanup === 'function'
    && typeof residency.prepareSectorExitDeferred === 'function') {
    warmMintIter = residency.prepareSectorExitDeferred(sectorId, options);
  } else if (typeof residency.prepareSectorExit === 'function') {
    residency.prepareSectorExit(sectorId, options);
  }
  const primaryReason = options.cacheCleanupReason || 'sector-exit-cache-only';
  const postDispatchReason = options.cacheCleanupReason
    ? `${options.cacheCleanupReason}:post-dispatch`
    : 'sector-exit-cache-only:post-dispatch';
  let cacheCleanup = null;
  // A caller can take over cleanup driving (e.g. the renderer's paced residency
  // poll) — the sync twin + microtask then never run inside the exit frame.
  if (typeof options.driveCacheCleanup === 'function') {
    options.driveCacheCleanup(primaryReason, postDispatchReason, warmMintIter);
  } else {
    cacheCleanup = typeof residency.releaseUnreferencedCacheOwners === 'function'
      ? residency.releaseUnreferencedCacheOwners(primaryReason)
      : null;
    // World emits sector:exit before the caller releases its preview/instance owner. Queue one
    // post-dispatch pass so that just-departed cache-only packages are reclaimed at the same boundary
    // without making arbitrary owner release tear down a reusable package mid-frame.
    if (typeof residency.releaseUnreferencedCacheOwners === 'function'
      && typeof globalThis.queueMicrotask === 'function') {
      globalThis.queueMicrotask(() => {
        residency.releaseUnreferencedCacheOwners(postDispatchReason);
      });
    }
  }
  // deferBudgetEnforce hands the enforce to the caller's paced drive (the
  // renderer chains it as a leg of the sector-exit cleanup iterator): the census
  // then paces across presented beats instead of minting inside the exit emit.
  // The deferred receipt is inherently async — callers that consume the return
  // receipt synchronously must not pass this flag.
  if (typeof residency.enforceBudget === 'function' && options.deferBudgetEnforce !== true) {
    const receipt = residency.enforceBudget(options.kind || 'gpu');
    if (!cacheCleanup) return receipt;
    return Object.freeze({
      ...receipt,
      cacheCleanup,
      cacheEvicted: cacheCleanup.evicted,
      evicted: Object.freeze([
        ...cacheCleanup.evicted,
        ...(Array.isArray(receipt && receipt.evicted) ? receipt.evicted : []),
      ]),
      evictedBytes: (Number(receipt && receipt.evictedBytes) || 0) + cacheCleanup.evictedBytes,
    });
  }
  return cacheCleanup;
}

export function getAssetResidency(renderer, options = {}) {
  if (!renderer || (typeof renderer !== 'object' && typeof renderer !== 'function')) return null;
  let registry = registriesByRenderer.get(renderer);
  if (!registry) {
    registry = createAssetResidencyRegistry({ ...options, renderer });
    registriesByRenderer.set(renderer, registry);
  }
  return registry;
}

export function disposeAssetResidency(renderer, reason = 'renderer-disposed', disposeResources = true) {
  const registry = renderer && registriesByRenderer.get(renderer);
  if (!registry) return false;
  registry.disposeAll(reason, disposeResources);
  registriesByRenderer.delete(renderer);
  return true;
}

function assetResidentBytes(entry) {
  const units = new Set();
  for (const resource of entry.resources) for (const unit of resource.memoryUnits || []) units.add(unit);
  let bytes = 0;
  for (const unit of units) bytes += unit.bytes;
  return bytes;
}

function normalizeNonNegativeBytes(value) {
  const bytes = Number(value);
  return Number.isFinite(bytes) && bytes >= 0 ? bytes : 0;
}

function isMaterialResource(resource) {
  return !!resource && (
    resource.isMaterial === true
    || (typeof resource.type === 'string' && /material$/i.test(resource.type))
  );
}

function explicitGpuBytes(resource) {
  if (!resource || typeof resource !== 'object') return null;
  for (const field of ['gpuResidentBytes', 'gpuBytes', 'gpuByteSize']) {
    if (Number.isFinite(Number(resource[field])) && Number(resource[field]) >= 0) {
      return Number(resource[field]);
    }
  }
  // byteSize predates the split accounting contract and remains a compatibility escape hatch for
  // non-Three test/runtime adapters. It is intentionally ignored on materials and wrappers: those
  // objects do not allocate a GPU backing store merely because a package has encoded bytes.
  if (!isMaterialResource(resource)
    && Number.isFinite(Number(resource.byteSize))
    && Number(resource.byteSize) >= 0) {
    return Number(resource.byteSize);
  }
  return null;
}

function resourceMemoryAccounting(resource, options = {}) {
  const explicit = explicitGpuBytes(resource);
  if (explicit != null) {
    return { units: explicit > 0 ? [{ identity: resource, bytes: explicit }] : [], known: true };
  }
  if (!resource || typeof resource !== 'object') return { units: [], known: false };

  // A material is a state wrapper. Its shader/program allocation is accounted by renderer
  // program telemetry, not by asset texture/buffer residency. It must never inherit package bytes.
  if (isMaterialResource(resource)) return { units: [], known: true };

  if (resource.isRenderTarget === true) return renderTargetMemoryAccounting(resource, options);
  if (resource.isTexture === true || resource.isRenderTargetTexture === true) {
    return textureMemoryAccounting(resource, new Set(), options);
  }

  const units = new Map();
  const hasBufferShape = resource.isBufferGeometry === true
    || resource.isInstancedBufferGeometry === true
    || resource.isBufferAttribute === true
    || resource.isInterleavedBuffer === true
    || (resource.attributes && typeof resource.attributes === 'object')
    || resource.index != null
    || resource.instanceMatrix != null
    || resource.instanceColor != null
    || resource.morphAttributes != null
    || resource.indirect != null;
  if (hasBufferShape) {
    if (resource.isBufferAttribute === true || resource.isInterleavedBuffer === true) {
      addBufferAttributeUnit(units, resource);
    }
    for (const attribute of Object.values(resource.attributes || {})) addBufferAttributeUnit(units, attribute);
    for (const morphs of Object.values(resource.morphAttributes || {})) {
      for (const attribute of Array.isArray(morphs) ? morphs : [morphs]) addBufferAttributeUnit(units, attribute);
    }
    for (const field of ['index', 'instanceMatrix', 'instanceColor', 'indirect']) {
      addBufferAttributeUnit(units, resource[field]);
    }
    return { units: [...units].map(([identity, bytes]) => ({ identity, bytes })), known: true };
  }

  if (ArrayBuffer.isView(resource) || resource instanceof ArrayBuffer || isSharedArrayBuffer(resource)) {
    // A view keeps its whole allocation alive: overlapping and disjoint subviews of one backing
    // charge that backing's full byteLength once, never one view's span.
    const identity = resource.buffer || resource;
    const bytes = byteLengthOf(identity);
    return bytes > 0 ? { units: [{ identity, bytes }], known: true } : { units: [], known: true };
  }
  // A deliberately unknown render resource is retained for lifetime safety but is not allowed to
  // contribute invented bytes to a budget. Its diagnostic is the explicit unaccounted receipt.
  return { units: [], known: false };
}

function assetUnaccountedResources(entry) {
  let count = 0;
  for (const resource of entry.resources) if (resource.unaccounted) count++;
  return count;
}

function isSharedArrayBuffer(value) {
  return typeof SharedArrayBuffer !== 'undefined' && value instanceof SharedArrayBuffer;
}

function byteLengthOf(value) {
  if (!value) return 0;
  const direct = Number(value.byteLength);
  if (Number.isFinite(direct) && direct > 0) return direct;
  const buffer = value.buffer;
  const backing = Number(buffer && buffer.byteLength);
  return Number.isFinite(backing) && backing > 0 ? backing : 0;
}

function addUnit(units, identity, bytes) {
  if (!identity || !Number.isFinite(Number(bytes)) || Number(bytes) <= 0) return;
  const prior = units.get(identity) || 0;
  units.set(identity, Math.max(prior, Number(bytes)));
}

function addTextureUnit(units, identity, bytes) {
  if (!identity || !Number.isFinite(Number(bytes)) || Number(bytes) <= 0) return;
  units.set(identity, (units.get(identity) || 0) + Number(bytes));
}

function addBufferAttributeUnit(units, attribute) {
  if (!attribute) return;
  // WebGLAttributes caches ordinary BufferAttributes by attribute identity and uploads only the
  // view's range. Two distinct attributes may share one ArrayBuffer without sharing a GPU VBO.
  if (attribute.isInterleavedBufferAttribute === true || attribute.data?.isInterleavedBuffer === true) {
    const interleaved = attribute.data || attribute;
    const array = interleaved.array;
    if (array) addUnit(units, interleaved, byteLengthOf(array));
    return;
  }
  if (attribute.isInterleavedBuffer === true && attribute.array) {
    addUnit(units, attribute, byteLengthOf(attribute.array));
    return;
  }
  if (attribute.array) {
    addUnit(units, attribute, byteLengthOf(attribute.array));
    return;
  }
  if (attribute.buffer) {
    const bytes = byteLengthOf(attribute.buffer)
      || (Number(attribute.count) > 0 && Number(attribute.elementSize) > 0
        ? Number(attribute.count) * Number(attribute.elementSize)
        : 0);
    addUnit(units, attribute.buffer, bytes);
  }
}

const TYPE_BYTES = new Map([
  [THREE.UnsignedByteType, 1],
  [THREE.ByteType, 1],
  [THREE.UnsignedShortType, 2],
  [THREE.ShortType, 2],
  [THREE.UnsignedIntType, 4],
  [THREE.IntType, 4],
  [THREE.HalfFloatType, 2],
  [THREE.FloatType, 4],
  [THREE.UnsignedInt248Type, 4],
]);

// These are packed words, not one scalar per declared RGB channel. Keep them separate from
// TYPE_BYTES so textureFormatInfo does not multiply their four-byte word by three channels.
const PACKED_TYPE_BYTES = new Map([
  [THREE.UnsignedInt5999Type, 4],
  [THREE.UnsignedInt101111Type, 4],
].filter(([type]) => type != null));

const FORMAT_CHANNELS = new Map([
  [THREE.AlphaFormat, 1],
  [THREE.RedFormat, 1],
  [THREE.RGFormat, 2],
  [THREE.RGBFormat, 3],
  [THREE.RGBAFormat, 4],
  [THREE.RedIntegerFormat, 1],
  [THREE.RGIntegerFormat, 2],
  [THREE.RGBIntegerFormat, 3],
  [THREE.RGBAIntegerFormat, 4],
]);

const COMPRESSED_BLOCKS = new Map([
  [THREE.RGB_S3TC_DXT1_Format, [4, 4, 8]],
  [THREE.RGBA_S3TC_DXT1_Format, [4, 4, 8]],
  [THREE.RGBA_S3TC_DXT3_Format, [4, 4, 16]],
  [THREE.RGBA_S3TC_DXT5_Format, [4, 4, 16]],
  [THREE.RGB_ETC1_Format, [4, 4, 8]],
  [THREE.RGB_ETC2_Format, [4, 4, 8]],
  [THREE.RGBA_ETC2_EAC_Format, [4, 4, 16]],
  [THREE.RED_RGTC1_Format, [4, 4, 8]],
  [THREE.RED_GREEN_RGTC2_Format, [4, 4, 16]],
  [THREE.RGB_BPTC_SIGNED_Format, [4, 4, 16]],
  [THREE.RGB_BPTC_UNSIGNED_Format, [4, 4, 16]],
  [THREE.RGBA_BPTC_Format, [4, 4, 16]],
  [THREE.RGBA_PVRTC_4BPPV1_Format, [4, 4, 8]],
  [THREE.RGB_PVRTC_4BPPV1_Format, [4, 4, 8]],
  [THREE.RGBA_PVRTC_2BPPV1_Format, [8, 4, 8]],
  [THREE.RGB_PVRTC_2BPPV1_Format, [8, 4, 8]],
  [THREE.RGBA_ASTC_4x4_Format, [4, 4, 16]],
  [THREE.RGBA_ASTC_5x4_Format, [5, 4, 16]],
  [THREE.RGBA_ASTC_5x5_Format, [5, 5, 16]],
  [THREE.RGBA_ASTC_6x5_Format, [6, 5, 16]],
  [THREE.RGBA_ASTC_6x6_Format, [6, 6, 16]],
  [THREE.RGBA_ASTC_8x5_Format, [8, 5, 16]],
  [THREE.RGBA_ASTC_8x6_Format, [8, 6, 16]],
  [THREE.RGBA_ASTC_8x8_Format, [8, 8, 16]],
  [THREE.RGBA_ASTC_10x5_Format, [10, 5, 16]],
  [THREE.RGBA_ASTC_10x6_Format, [10, 6, 16]],
  [THREE.RGBA_ASTC_10x8_Format, [10, 8, 16]],
  [THREE.RGBA_ASTC_10x10_Format, [10, 10, 16]],
  [THREE.RGBA_ASTC_12x10_Format, [12, 10, 16]],
  [THREE.RGBA_ASTC_12x12_Format, [12, 12, 16]],
].filter(([format]) => format != null));

function textureFormatInfo(texture) {
  const rawFormat = texture && (texture.internalFormat ?? texture.format ?? texture.gpuFormat);
  const text = String(rawFormat == null ? '' : rawFormat).toLowerCase();
  if (/bc1|dxt1|etc1/.test(text)) return { compressed: true, blockWidth: 4, blockHeight: 4, bytesPerBlock: 8 };
  if (/bc[2-7]|dxt[345]|etc2|eac|astc|pvrtc|rgtc/.test(text)) {
    if (/astc/.test(text)) {
      const match = text.match(/(\d+)x(\d+)/);
      return { compressed: true, blockWidth: match ? Number(match[1]) : 4, blockHeight: match ? Number(match[2]) : 4, bytesPerBlock: 16 };
    }
    if (/pvrtc.*2|2bpp/.test(text)) return { compressed: true, blockWidth: 8, blockHeight: 4, bytesPerBlock: 8 };
    return { compressed: true, blockWidth: 4, blockHeight: 4, bytesPerBlock: /bc1|dxt1|etc1/.test(text) ? 8 : 16 };
  }
  const numeric = Number(rawFormat);
  const compressed = COMPRESSED_BLOCKS.get(numeric);
  if (compressed) {
    return { compressed: true, blockWidth: compressed[0], blockHeight: compressed[1], bytesPerBlock: compressed[2] };
  }
  const channels = FORMAT_CHANNELS.get(numeric)
    ?? (typeof rawFormat === 'string' && /rgba/i.test(rawFormat) ? 4
      : typeof rawFormat === 'string' && /rgb/i.test(rawFormat) ? 3
        : typeof rawFormat === 'string' && /(^|[^a-z])rg([^a-z]|$)/i.test(rawFormat) ? 2
          : typeof rawFormat === 'string' && /red|alpha/i.test(rawFormat) ? 1 : null);
  if (numeric === THREE.DepthFormat) {
    const depthType = Number(texture && texture.type);
    return {
      compressed: false,
      bytesPerPixel: depthType === THREE.UnsignedShortType ? 2 : 4,
    };
  }
  if (numeric === THREE.DepthStencilFormat) {
    return {
      compressed: false,
      bytesPerPixel: Number(texture && texture.type) === THREE.FloatType ? 8 : 4,
    };
  }
  const packedBytes = PACKED_TYPE_BYTES.get(Number(texture && texture.type));
  if (packedBytes) return { compressed: false, bytesPerPixel: packedBytes };
  const typeBytes = Number(texture && texture.bytesPerChannel)
    || Number(texture && texture.bytesPerComponent)
    || TYPE_BYTES.get(Number(texture && texture.type))
    || (typeof texture?.type === 'string' && /float/i.test(texture.type) ? 4 : null)
    || (typeof texture?.type === 'string' && /half|short/i.test(texture.type) ? 2 : null)
    || (typeof texture?.type === 'string' ? 1 : null);
  if (channels && typeBytes) return { compressed: false, bytesPerPixel: channels * typeBytes };
  const explicitBytes = Number(texture && texture.bytesPerPixel);
  if (Number.isFinite(explicitBytes) && explicitBytes > 0) return { compressed: false, bytesPerPixel: explicitBytes };
  return null;
}

function textureLayerCount(texture, image) {
  if (Array.isArray(image)) return 1;
  const depth = Number(image && image.depth) || Number(texture && texture.depth) || Number(texture && texture.layers);
  if (texture?.isCubeTexture || texture?.isCubeRenderTarget) return 6;
  return depth > 0 ? Math.max(1, Math.floor(depth)) : 1;
}

function normalizeRenderTargetMultisampleLayout(value) {
  if (value === true) return 'direct';
  if (value === false) return 'resolve';
  if (typeof value !== 'string') return null;
  const token = value.trim().toLowerCase().replace(/[ _]+/g, '-');
  if ([
    'direct',
    'extension',
    'multisampled-texture',
    'multisampled-render-to-texture',
    'render-to-texture',
    'render-to-texture-msaa',
  ].includes(token)) return 'direct';
  if ([
    'resolve',
    'standard',
    'webgl2',
    'multisampled-renderbuffer',
    'renderbuffer',
    'renderbuffer-resolve',
  ].includes(token)) return 'resolve';
  return null;
}

function explicitRenderTargetMultisampleLayout(target, options = {}) {
  const userData = target && target.userData && typeof target.userData === 'object'
    ? target.userData
    : {};
  const residency = userData.spacefaceRenderTargetResidency
    && typeof userData.spacefaceRenderTargetResidency === 'object'
    ? userData.spacefaceRenderTargetResidency
    : {};
  const gpuResidency = userData.gpuResidency
    && typeof userData.gpuResidency === 'object'
    ? userData.gpuResidency
    : {};
  const candidates = [
    [options.renderTargetMultisampleLayout, options.renderTargetMultisampleLayout !== undefined],
    [options.renderTargetLayout, options.renderTargetLayout !== undefined],
    [options.multisampleLayout, options.multisampleLayout !== undefined],
    [residency.multisampleLayout, residency.multisampleLayout !== undefined],
    [residency.layout, residency.layout !== undefined],
    [residency.mode, residency.mode !== undefined],
    [residency.useRenderToTexture, residency.useRenderToTexture !== undefined],
    [gpuResidency.multisampleLayout, gpuResidency.multisampleLayout !== undefined],
    [userData.spacefaceMultisampleLayout, userData.spacefaceMultisampleLayout !== undefined],
    [userData.renderTargetMultisampleLayout, userData.renderTargetMultisampleLayout !== undefined],
    [userData.useRenderToTexture, userData.useRenderToTexture !== undefined],
    [target && target.renderTargetMultisampleLayout, target?.renderTargetMultisampleLayout !== undefined],
    [target && target.multisampleLayout, target?.multisampleLayout !== undefined],
    [target && target.__useRenderToTexture, target?.__useRenderToTexture !== undefined],
  ];
  for (const [value, present] of candidates) {
    if (present) return { present: true, layout: normalizeRenderTargetMultisampleLayout(value) };
  }
  return { present: false, layout: null };
}

function rendererRenderTargetMultisampleLayout(target, options = {}) {
  const renderer = options.renderer;
  if (!renderer || typeof renderer !== 'object') return null;

  // Three stores the final per-target decision here after setupRenderTarget. This takes priority
  // over the extension probe because external framebuffers/depth textures can force the standard
  // resolve path even when WEBGL_multisampled_render_to_texture exists.
  const properties = renderer.properties;
  if (properties && typeof properties.get === 'function' && target) {
    try {
      const renderTargetProperties = properties.get(target);
      if (renderTargetProperties && typeof renderTargetProperties.__useRenderToTexture === 'boolean') {
        return renderTargetProperties.__useRenderToTexture ? 'direct' : 'resolve';
      }
    } catch (_) {
      // A lightweight renderer adapter may expose properties without supporting this target.
    }
  }

  const capabilityLayout = renderer.renderTargetCapabilities?.multisampleLayout
    ?? renderer.capabilities?.renderTargetMultisampleLayout
    ?? renderer.capabilities?.multisampleLayout
    ?? renderer.capabilities?.multisampleRenderToTexture;
  if (capabilityLayout !== undefined) {
    return normalizeRenderTargetMultisampleLayout(capabilityLayout);
  }

  try {
    if (renderer.extensions && typeof renderer.extensions.has === 'function') {
      const hasDirectExtension = renderer.extensions.has('WEBGL_multisampled_render_to_texture');
      if (hasDirectExtension === true) return 'direct';
      if (hasDirectExtension === false && renderer.capabilities?.isWebGL2 === true) return 'resolve';
    }
  } catch (_) {
    // Unknown backend capability is intentionally not converted into a guessed layout.
  }
  return renderer.capabilities?.isWebGL2 === true ? 'resolve' : null;
}

function renderTargetMultisampleLayout(target, options = {}) {
  const explicit = explicitRenderTargetMultisampleLayout(target, options);
  if (explicit.present) return explicit.layout;
  return rendererRenderTargetMultisampleLayout(target, options);
}

function renderTargetSampleCount(target, options = {}) {
  const userData = target && target.userData && typeof target.userData === 'object'
    ? target.userData
    : {};
  const residency = userData.spacefaceRenderTargetResidency
    && typeof userData.spacefaceRenderTargetResidency === 'object'
    ? userData.spacefaceRenderTargetResidency
    : {};
  const requested = Number(
    options.renderTargetSampleCount
      ?? residency.sampleCount
      ?? userData.renderTargetSampleCount
      ?? target?.renderTargetSampleCount
      ?? target?.sampleCount
      ?? target?.samples,
  );
  if (!Number.isFinite(requested) || requested <= 0) return 1;
  const maxSamples = Number(options.renderer?.capabilities?.maxSamples);
  if (Number.isFinite(maxSamples) && maxSamples > 0) {
    return Math.max(1, Math.min(Math.floor(requested), Math.floor(maxSamples)));
  }
  return Math.max(1, Math.floor(requested));
}

function textureSampleCount(texture, options = {}) {
  const targetSamples = Number(texture && texture.renderTarget && texture.renderTarget.samples);
  const ownSamples = Number(texture && texture.samples);
  return Math.max(1, Number.isFinite(targetSamples) && targetSamples > 0 ? targetSamples : 1,
    Number.isFinite(ownSamples) && ownSamples > 0 ? ownSamples : 1);
}

function mipDimensions(texture, mip, baseImage) {
  const width = Number(mip && (mip.width ?? mip.image?.width)) || Number(baseImage && baseImage.width) || Number(texture && texture.width);
  const height = Number(mip && (mip.height ?? mip.image?.height)) || Number(baseImage && baseImage.height) || Number(texture && texture.height);
  return { width: Math.max(0, Math.floor(width)), height: Math.max(0, Math.floor(height)) };
}

function levelBytes(width, height, formatInfo) {
  if (!formatInfo || width <= 0 || height <= 0) return 0;
  if (formatInfo.compressed) {
    return Math.ceil(width / formatInfo.blockWidth)
      * Math.ceil(height / formatInfo.blockHeight)
      * formatInfo.bytesPerBlock;
  }
  return width * height * formatInfo.bytesPerPixel;
}

function generatedMipBytes(width, height, formatInfo) {
  let total = 0;
  let currentWidth = width;
  let currentHeight = height;
  while (currentWidth > 0 && currentHeight > 0) {
    total += levelBytes(currentWidth, currentHeight, formatInfo);
    if (currentWidth === 1 && currentHeight === 1) break;
    currentWidth = Math.max(1, Math.floor(currentWidth / 2));
    currentHeight = Math.max(1, Math.floor(currentHeight / 2));
  }
  return total;
}

function payloadBytes(payload) {
  if (!payload) return 0;
  if (ArrayBuffer.isView(payload) || payload instanceof ArrayBuffer || isSharedArrayBuffer(payload)) {
    return byteLengthOf(payload);
  }
  return byteLengthOf(payload.data) || byteLengthOf(payload.image);
}

function payloadIdentity(payload, fallback) {
  // GPU texture storage is one upload per payload view, not per CPU backing: distinct mip/image
  // views that happen to share one ArrayBuffer are distinct uploads.
  if (payload && payload.data && (ArrayBuffer.isView(payload.data) || payload.data instanceof ArrayBuffer)) {
    return payload.data;
  }
  if (ArrayBuffer.isView(payload) || payload instanceof ArrayBuffer) return payload;
  return payload || fallback;
}

function renderTargetAttachmentIdentity(target, kind, index = 0) {
  if (!target || typeof target !== 'object') return { target, kind, index };
  let identities = renderTargetAttachmentIdentities.get(target);
  if (!identities) {
    identities = new Map();
    renderTargetAttachmentIdentities.set(target, identities);
  }
  const key = `${kind}:${index}`;
  let identity = identities.get(key);
  if (!identity) {
    identity = { target, kind, index };
    identities.set(key, identity);
  }
  return identity;
}

function textureBytesFromUnits(units) {
  let bytes = 0;
  for (const value of units.values()) bytes += Number(value) || 0;
  return bytes;
}

function finalizeTextureAccounting(texture, units, known, options = {}) {
  const baseBytes = textureBytesFromUnits(units);
  if (baseBytes <= 0) return { units: [], known };
  const result = [{ identity: texture, bytes: baseBytes }];
  const target = texture && texture.renderTarget;
  const targetSamples = target && target.isRenderTarget === true
    ? renderTargetSampleCount(target, options)
    : 1;
  const includeTargetMultisample = options.includeTargetMultisample !== false;
  if (target && target.isRenderTarget === true && targetSamples > 1) {
    const layout = renderTargetMultisampleLayout(target, options);
    if (!layout) return { units: [], known: false };
    if (layout === 'direct') return { units: result, known };
  }
  if (includeTargetMultisample && target && target.isRenderTarget === true && targetSamples > 1) {
    const index = Array.isArray(target.textures) ? target.textures.indexOf(texture) : 0;
    result.push({
      identity: renderTargetAttachmentIdentity(target, 'color-msaa', Math.max(0, index)),
      bytes: baseBytes * targetSamples,
    });
  }
  return { units: result, known };
}

function textureMemoryAccounting(texture, seen = new Set(), options = {}) {
  if (seen.has(texture)) return { units: [], known: true };
  seen.add(texture);
  const units = new Map();
  const image = texture.image ?? texture.source?.data;
  const formatInfo = textureFormatInfo(texture);
  const layers = textureLayerCount(texture, image);
  const target = texture && texture.renderTarget;
  const targetSamples = target && target.isRenderTarget === true
    ? renderTargetSampleCount(target, options)
    : 1;
  const targetLayout = target && target.isRenderTarget === true && targetSamples > 1
    ? renderTargetMultisampleLayout(target, options)
    : null;
  const samples = options.sampleCount != null
    ? Math.max(1, Number(options.sampleCount) || 1)
    : target && target.isRenderTarget === true && targetSamples > 1
      ? targetLayout === 'direct' ? targetSamples : 1
      : textureSampleCount(texture);
  let known = !!formatInfo;
  if (target && target.isRenderTarget === true && targetSamples > 1 && !targetLayout) known = false;
  if (texture.generateMipmaps === true && !formatInfo && (!Array.isArray(texture.mipmaps) || texture.mipmaps.length === 0)) {
    // The base payload may be known while the driver-generated lower levels are not.
    known = false;
  }

  // CompressedCubeTexture stores one CompressedTexture per face. Recurse so each face's exact
  // payload is counted, while a shared payload view still dedupes by identity.
  if (Array.isArray(image)) {
    known = image.length > 0;
    for (const face of image) {
      if (face && face.isTexture === true) {
        const nested = textureMemoryAccounting(face, seen, options);
        known = known && nested.known;
        for (const unit of nested.units) addTextureUnit(units, unit.identity, unit.bytes * samples);
      } else {
        const faceBytes = imageBytes(texture, face, formatInfo, 1);
        known = known && faceBytes.known;
        let bytes = faceBytes.bytes;
        if (texture.generateMipmaps === true && !formatInfo?.compressed) {
          const dimensions = mipDimensions(texture, null, face);
          const generated = generatedMipBytes(dimensions.width, dimensions.height, formatInfo);
          if (generated > 0) bytes = generated;
        }
        if (bytes > 0) addTextureUnit(units, faceBytes.identity || face, bytes * samples);
      }
    }
    return finalizeTextureAccounting(texture, units, known, options);
  }

  const mipmaps = Array.isArray(texture.mipmaps) ? texture.mipmaps : [];
  if (mipmaps.length > 0) {
    for (const mip of mipmaps) {
      const raw = payloadBytes(mip && (mip.data ?? mip.image ?? mip));
      const dimensions = mipDimensions(texture, mip, image);
      if (raw > 0) {
        // A compressed payload's byteLength is authoritative even when a driver-specific format
        // enum is unavailable to this layer.
        known = true;
        const singleLayer = levelBytes(dimensions.width, dimensions.height, formatInfo);
        const layerMultiplier = layers > 1 && singleLayer > 0 && raw < singleLayer * layers ? layers : 1;
        addTextureUnit(units, payloadIdentity(mip, texture), raw * layerMultiplier * samples);
      } else {
        const bytes = levelBytes(dimensions.width, dimensions.height, formatInfo);
        if (bytes > 0) addTextureUnit(units, mip || texture, bytes * layers * samples);
        else known = false;
      }
    }
  } else {
    const base = imageBytes(texture, image, formatInfo, layers);
    known = base.known;
    if (base.bytes > 0) addTextureUnit(units, base.identity || image || texture, base.bytes * samples);
    if (texture.generateMipmaps === true && base.bytes > 0 && !formatInfo?.compressed) {
      const dimensions = mipDimensions(texture, null, image);
      const total = generatedMipBytes(dimensions.width, dimensions.height, formatInfo);
      const baseLevel = levelBytes(dimensions.width, dimensions.height, formatInfo) * layers;
      if (total > baseLevel) addTextureUnit(units, texture, (total - baseLevel) * samples);
    }
  }

  return finalizeTextureAccounting(texture, units, known, options);
}

function imageBytes(texture, image, formatInfo, layers = 1) {
  if (!image || typeof image !== 'object') return { bytes: 0, known: false, identity: null };
  const data = image.data;
  const raw = byteLengthOf(data);
  const dimensions = mipDimensions(texture, null, image);
  if (raw > 0) {
    const oneLayer = levelBytes(dimensions.width, dimensions.height, formatInfo);
    const payload = layers > 1 && oneLayer > 0 && raw < oneLayer * layers ? raw * layers : raw;
    return { bytes: payload, known: true, identity: data };
  }
  const bytes = levelBytes(dimensions.width, dimensions.height, formatInfo);
  return { bytes: bytes * layers, known: bytes > 0, identity: image };
}

function renderTargetMemoryAccounting(target, options = {}) {
  const units = new Map();
  let known = true;
  const attachments = Array.isArray(target.textures)
    ? target.textures
    : target.texture ? [target.texture] : [];
  if (attachments.length === 0 && target.colorBuffer !== false) known = false;
  const samples = renderTargetSampleCount(target, options);
  const layout = samples > 1 ? renderTargetMultisampleLayout(target, options) : 'single-sample';
  if (samples > 1 && !layout) {
    // A requested MSAA target with no backend decision is not safe to budget. Three may have a
    // direct multisampled texture or a renderbuffer plus resolve texture; returning neither layout
    // as fact keeps the diagnostic honest and makes the governor fail closed.
    return { units: [], known: false };
  }
  for (let index = 0; index < attachments.length; index++) {
    const texture = attachments[index];
    const sampleCount = layout === 'direct' ? samples : 1;
    const accounting = textureMemoryAccounting(texture, new Set(), {
      ...options,
      sampleCount,
      renderTargetMultisampleLayout: layout === 'single-sample' ? undefined : layout,
      includeTargetMultisample: false,
    });
    known = known && accounting.known;
    let colorBytes = 0;
    for (const unit of accounting.units) {
      addUnit(units, unit.identity, unit.bytes);
      colorBytes += unit.bytes;
    }
    if (layout === 'resolve' && colorBytes > 0) {
      addUnit(
        units,
        renderTargetAttachmentIdentity(target, 'color-msaa', index),
        colorBytes * samples,
      );
    }
  }
  if (target.depthTexture) {
    const sampleCount = layout === 'direct' ? samples : 1;
    const depth = textureMemoryAccounting(target.depthTexture, new Set(), {
      ...options,
      sampleCount,
      renderTargetMultisampleLayout: layout === 'single-sample' ? undefined : layout,
      includeTargetMultisample: false,
    });
    known = known && depth.known;
    let depthBytes = 0;
    for (const unit of depth.units) {
      addUnit(units, unit.identity, unit.bytes);
      depthBytes += unit.bytes;
    }
    if (layout === 'resolve' && depthBytes > 0) {
      addUnit(units, renderTargetAttachmentIdentity(target, 'depth-msaa'), depthBytes * samples);
    }
  } else if (target.depthBuffer === true || target.stencilBuffer === true) {
    // Three's implicit depth/stencil renderbuffer format is deterministic from these options:
    // DEPTH24 (4 bytes) or DEPTH24_STENCIL8 (4 bytes) per pixel, with a second MSAA attachment
    // when samples are enabled. Cube targets allocate one depth attachment per face.
    const width = Math.max(0, Number(target.width) || 0);
    const height = Math.max(0, Number(target.height) || 0);
    const faces = target.isWebGLCubeRenderTarget === true ? 6 : 1;
    const bytesPerPixel = target.stencilBuffer === true
      ? 4
      : Number(target.depthType) === THREE.UnsignedShortType ? 2 : 4;
    const depthBytes = width * height * faces * bytesPerPixel;
    if (depthBytes > 0) {
      if (layout === 'direct') {
        addUnit(units, renderTargetAttachmentIdentity(target, 'depth-msaa'), depthBytes * samples);
      } else {
        addUnit(units, renderTargetAttachmentIdentity(target, 'depth-resolve'), depthBytes);
      }
      if (layout === 'resolve') {
        addUnit(units, renderTargetAttachmentIdentity(target, 'depth-msaa'), depthBytes * samples);
      }
    } else {
      known = false;
    }
  }
  const explicit = explicitGpuBytes(target);
  if (explicit != null && units.size === 0) return { units: explicit > 0 ? [{ identity: target, bytes: explicit }] : [], known: true };
  return { units: [...units].map(([identity, bytes]) => ({ identity, bytes })), known };
}

export function estimateGpuResourceBytes(resource, options = {}) {
  const accounting = resourceMemoryAccounting(resource, options);
  let bytes = 0;
  for (const unit of accounting.units) bytes += unit.bytes;
  return Object.freeze({
    gpuResidentBytes: bytes,
    unaccounted: !accounting.known,
    units: Object.freeze(accounting.units.map((unit) => Object.freeze({ bytes: unit.bytes }))),
  });
}

// Count allocations at Three's source/sampler cache, not at the material or
// package. Aliases share a slot until the last reference is released. A new
// WebGL context gets its own ledger with the same fixed preset.
export function flightTextureBudgetFactory(gpu, preset, reclaim) {
  if (gpu?.tier !== 'integrated' && gpu?.tier !== 'software') return null;
  const limit = (preset === 'high' ? 1024 : preset === 'low' ? 384 : 640) * 1024 * 1024;
  return () => {
    const charges = new WeakMap();
    let used = 0;
    let peak = 0;
    function reserve(slot, resource, layout) {
      const previous = charges.get(slot) || 0;
      const options = layout ? { renderTargetMultisampleLayout: layout } : {};
      const accounting = resourceMemoryAccounting(resource, options);
      let bytes = 0;
      for (const unit of accounting.units) bytes += unit.bytes;
      if (!accounting.known || !bytes) {
        // Conservative bound for unrecognised image formats, including mips.
        const image = resource.image || resource;
        const face = Array.isArray(image) ? image[0]?.image || image[0] : image;
        const faces = Array.isArray(image) ? image.length : 1;
        const pixels = (face?.width || 1) * (face?.height || 1) * (face?.depth || 1) * faces;
        bytes = Math.max(bytes, pixels * (resource.generateMipmaps ? 32 : 16));
      }
      const delta = bytes - previous;
      if (used + delta > limit) reclaim?.();
      if (used + delta > limit) {
        const error = new Error('GPU texture allocation exceeds the selected graphics preset');
        error.code = 'SF_TEXTURE_BUDGET';
        error.bytes = { used, requested: delta, limit };
        throw error;
      }
      charges.set(slot, bytes);
      used += delta;
      peak = Math.max(peak, used);
    }
    function release(slot) {
      used -= charges.get(slot) || 0;
      charges.delete(slot);
    }
    return { reserve, release, get used() { return used; }, get peak() { return peak; }, limit };
  };
}



// Finite opening GPU admission.
//
// The first-picture census used to collapse many live materials onto a handful of family
// `customProgramCacheKey` strings, then compile those leaves without a real draw. Without a real
// draw, link and bufferData still happen in the first bloomScene. This module admits unique
// materials and geometries against the live target, yielding between units so neither cost lands
// in one presented scene pass.
//
// Do not read the older "on Intel/ANGLE without KHR_parallel_shader_compile" framing as this
// baseline's condition: measured 2026-08-28, that extension IS present on the project's
// Intel/ANGLE D3D11 target. It is exactly why one-unit-at-a-time admission was expensive —
// `renderer.compile()` returns in microseconds because it only STARTS the link, so waiting per
// unit serialized 25.8 s of driver work the GPU would have overlapped. Pass
// `beginReadinessBatch` to pool that wait. See design/perf/OPENING-COMPILE-BATCH-2026-08-28.md.

import { Group } from 'three';
import { compileSubjectsAcrossPresents } from './compilePresentSlice.js';
import {


  orientationHoldHidesDrawable,
  presentedCompressedUploadUnsafe,


  restorePresentedCompressedMips,

} from './packageCpuDetach.js';
import { beginBootWork } from '../core/bootWork.js';
import { dedupWarn } from '../core/warnDedup.js';
import {
  captureOpeningResourceIdentitySets,
  captureOpeningSubmissionValidationState,
} from './openingSubmissionPlan.js';
import { openingCompileIssueKey, openingPreparedLeafKey } from './runtime/openingAdmissionPlanning.js';
import { residencyDevice } from './contextResourceLifecycle.js';
import { captureFittedLife } from './appearanceAdmissionReceipt.js';
/**
 * A touch can require fresh GPU uploads after its package's CPU mirrors were released.
 * Refill only the pending mirrors. Texture decode may refill the same package's geometry,
 * so consult geometry residency after the texture phase.
 */
async function reattachDetachedAdmissionResources(subjects, renderer, yieldToMain, isActive) {
  if (!renderer) return;
  const collect = async (it) => {
    for (;;) {
      if (isActive && isActive() !== true) return null;
      const step = it.next();
      if (step.done) return step.value;
      if (yieldToMain) await yieldToMain();
    }
  };
  const resources = await collect(collectStartupAdmissionResourcesSteps(subjects, {
    includeTextures: typeof renderer.properties?.get === 'function',
  }));
  if (!resources || (isActive && isActive() !== true)) return;
  let geometries = resources.geometries;
  const properties = renderer.properties;
  if (typeof properties?.get === 'function') {
    const pending = resources.textures.filter(texture => bankTextureUploadPending(texture, properties));
    if (pending.length > 0) {
      try {
        const receipt = await refillBankTextures(pending, { yieldToMain });
        if (receipt?.errors?.length) {
          dedupWarn('gpu-admission.reattach-errors', '[render] admission texture reattach errors', JSON.stringify(receipt.errors));
        }
      } catch (error) {
        dedupWarn('gpu-admission.reattach', '[render] admission texture reattach failed', error);
      }
      // Package decode may yield long enough for the live owner to replace a drawable.
      geometries = await collect(collectStartupGeometriesSteps(subjects));
      if (!geometries || (isActive && isActive() !== true)) return;
    }
  }
  const pending = geometries.filter(geometry => detachedGeometryUploadPending(geometry, renderer));
  if (pending.length === 0) return;
  try {
    // Hold the restored CPU bytes under a lease for the whole refill so a concurrent
    // residency pass cannot retire the replacement source before this touch binds it.
    return await preparePackageGeometryForBinding(pending, { yieldToMain });
  } catch (error) {
    dedupWarn('gpu-admission.reattach-geo', '[render] admission geometry reattach failed', error);
  }
}

function openingIsDrawable(object) {
  return !!(object && (
    object.isMesh === true
    || object.isSkinnedMesh === true
    || object.isInstancedMesh === true
    || object.isPoints === true
    || object.isLine === true
    || object.isSprite === true
  ));
}

export function materialList(object) {
  return Array.isArray(object && object.material)
    ? object.material.filter(Boolean)
    : object && object.material ? [object.material] : [];
}

function programIdentity(program) {
  if (!program) return '';
  return String(program.cacheKey || program.name || (program.id != null ? `id:${program.id}` : ''));
}

function rendererProgramKeys(renderer) {
  const programs = renderer && renderer.info && renderer.info.programs;
  return new Set(Array.isArray(programs) ? programs.map(programIdentity).filter(Boolean) : []);
}

function materialProgramKeys(renderer, material) {
  if (!renderer || !material || !renderer.properties
      || typeof renderer.properties.get !== 'function') return new Set();
  let properties = null;
  try { properties = renderer.properties.get(material); } catch (_) { return new Set(); }
  const keys = new Set();
  const programs = properties && properties.programs;
  if (programs && typeof programs.keys === 'function') {
    for (const key of programs.keys()) if (key != null && String(key)) keys.add(String(key));
  }
  const current = properties && properties.currentProgram;
  const currentKey = programIdentity(current);
  if (currentKey) keys.add(currentKey);
  return keys;
}

function geometryDisposeListenerCount(geometry) {
  const listeners = geometry && geometry._listeners && geometry._listeners.dispose;
  if (Array.isArray(listeners)) return listeners.length;
  return listeners && Number.isFinite(listeners.size) ? listeners.size : 0;
}

function admissionRoot(object, scene) {
  let root = object || null;
  while (root && root.parent && root.parent !== scene) root = root.parent;
  return root || object || null;
}

function objectLabel(object) {
  return String(object && (object.name || object.type || object.uuid) || 'unnamed-object');
}

function materialLabel(material) {
  return String(material && (material.name || material.type || material.uuid) || 'no-material');
}

function combineResourceIdentities(values) {
  const result = {};
  for (const key of ['geometryBufferIds', 'blockingTextureIds', 'shadowResourceIds']) {
    result[key] = Object.freeze([...new Set(values.flatMap((value) => value && value[key] || []))].sort());
  }
  return Object.freeze(result);
}

// One synchronous submission only. Preserve any guard/instrumentation already installed and
// restore it even when the render throws. Three returns undefined for both a successful draw
// and a guard refusal, so only an increased renderer.info.render.calls proves submission.
export function beginOpeningFirstDrawObservation(renderer, {
  plan = null, receipt = null, preSubmitValidation = null, submissionScene = plan?.scene,
} = {}) {
  const scene = plan && plan.scene;
  const before = captureOpeningSubmissionValidationState(null, renderer,
    preSubmitValidation && preSubmitValidation.currentResources);
  const previous = renderer && renderer.renderBufferDirect;
  // A settled bloom guard normally rearms by finding its exact raw inner draw. The
  // observation temporarily occupies that slot, so keep the guard in its delegate.
  const draw = renderer?.__sfUnreadyDrawGuardWrapped === true
    && previous === renderer.__sfUnreadyDrawGuardInner
    && typeof renderer.__sfUnreadyDrawGuardFn === 'function'
    ? renderer.__sfUnreadyDrawGuardFn : previous;
  const records = [];
  let active = true;
  let finished = null;
  let complete = typeof previous === 'function'
    && Number.isFinite(renderer && renderer.info && renderer.info.render && renderer.info.render.calls);
  // Three may install this listener in projectObject(), before renderBufferDirect runs.
  // Sample the settled scene once before submission. Program and resource IDs come from
  // the pre-submit validation snapshot and submitted draws.
  const geometryCensus = { objects: new Map() };
  try {
    submissionScene?.traverse?.((object) => {
      if (!openingIsDrawable(object)) return;
      const geometry = object.geometry || null;
      geometryCensus.objects.set(object, { geometry, geometryDisposeListeners: geometryDisposeListenerCount(geometry) });
    });
  } catch (_) { complete = false; }
  const wrapper = function openingFirstDrawObserver(camera, drawScene, geometry, material, object, group) {
    const callsBefore = renderer.info && renderer.info.render && renderer.info.render.calls;
    let result;
    try { result = draw.call(this, camera, drawScene, geometry, material, object, group); }
    catch (error) { close(); throw error; }
    const callsAfter = renderer.info && renderer.info.render && renderer.info.render.calls;
    if (!Number.isFinite(callsBefore) || !Number.isFinite(callsAfter)) complete = false;
    if (!(callsAfter > callsBefore)) return result;
    if (scene) {
      let ancestor = object;
      while (ancestor && ancestor !== scene) ancestor = ancestor.parent;
      if (ancestor !== scene) return result;
    }
    try {
      const resources = captureOpeningResourceIdentitySets([{
        geometry, material, castShadow: object && object.castShadow,
        customDepthMaterial: object && object.customDepthMaterial,
        customDistanceMaterial: object && object.customDistanceMaterial,
      }], plan && plan.route || {});
      records.push(Object.freeze({
        object,
        root: objectLabel(admissionRoot(object, scene)),
        objectName: objectLabel(object),
        materialName: materialLabel(material),
        materialType: String(material && material.type || 'Material'),
        geometryId: resources.geometryBufferIds[0] || null,
        geometryDisposeListeners: geometryDisposeListenerCount(geometry),
        programKeys: Object.freeze([...materialProgramKeys(renderer, material)]),
        resourceIdentitySets: resources,
      }));
    } catch (_) {
      // Diagnostic capture cannot turn a successfully submitted draw into an application throw.
      // An incomplete observation still refuses to certify the first-draw receipt.
      complete = false;
    }
    return result;
  };
  if (typeof previous === 'function') renderer.renderBufferDirect = wrapper;
  const close = () => {
    if (!active) return;
    active = false;
    if (renderer && renderer.renderBufferDirect === wrapper) renderer.renderBufferDirect = previous;
  };
  return {
    before,
    geometryCensus,
    cancel: close,
    finish() {
      if (finished) return finished;
      close();
      const explicitTextures = scene ? [scene.background, scene.environment]
        .filter((texture) => texture && texture.isTexture === true) : [];
      const resources = combineResourceIdentities([
        before.currentResources,
        ...records.map((record) => record.resourceIdentitySets),
        captureOpeningResourceIdentitySets([], {}, explicitTextures),
      ]);
      finished = Object.freeze({
        ...captureOpeningSubmissionValidationState(receipt, renderer, resources),
        before,
        complete,
        draws: Object.freeze(records.slice()),
      });
      return finished;
    },
  };
}

export function openingProgramFamilyKey(key) {
  const value = String(key || 'unknown').trim();
  if (!value) return 'unknown';
  if (value === 'physical' || value.startsWith('physical,STANDARD')) return 'physical,STANDARD';
  const comma = value.indexOf(',');
  return comma >= 0 ? value.slice(0, comma) : value;
}

/**
 * Capture the one-frame identity baseline used to attribute a renderer.info count delta back to
 * production objects. Three does not expose WebGLGeometries, so the geometry marker observes the
 * dispose listener installed by WebGLGeometries.get() on first admission. Resource IDs are frozen
 * during this existing walk, so a later mutation of a retained Object3D cannot rewrite the census.
 */
export function captureOpeningAdmissionIdentity(renderer, scene, plan = null) {
  const planned = new Set(Array.isArray(plan && plan.compileSubjects)
    ? plan.compileSubjects.filter(Boolean) : []);
  const objects = new Map();
  if (scene && typeof scene.traverse === 'function') {
    scene.traverse((object) => {
      if (!openingIsDrawable(object)) return;
      const materials = new Map();
      for (const material of materialList(object)) {
        materials.set(material, materialProgramKeys(renderer, material));
      }
      objects.set(object, {
        geometry: object.geometry || null,
        geometryDisposeListeners: geometryDisposeListenerCount(object.geometry),
        materials,
        planned: planned.has(object),
        resourceIdentitySets: captureOpeningResourceIdentitySets([object], plan && plan.route || {}),
      });
    });
  }
  return {
    programKeys: rendererProgramKeys(renderer),
    objects,
    resourceIdentitySets: combineResourceIdentities([...objects.values()].map((value) => value.resourceIdentitySets)),
  };
}

// Stepped twin: same census, iterative document-order DFS with a yield per batch of
// visited nodes so the driver can spread the baseline across refused first-draw
// frames and drain only the remainder inside the presented one.
export function* captureOpeningAdmissionIdentitySteps(renderer, scene, plan = null) {
  const planned = new Set(Array.isArray(plan && plan.compileSubjects)
    ? plan.compileSubjects.filter(Boolean) : []);
  const objects = new Map();
  if (scene) {
    const stack = [scene];
    let visited = 0;
    while (stack.length) {
      const object = stack.pop();
      if (object && openingIsDrawable(object)) {
        const materials = new Map();
        for (const material of materialList(object)) {
          materials.set(material, materialProgramKeys(renderer, material));
        }
        objects.set(object, {
          geometry: object.geometry || null,
          geometryDisposeListeners: geometryDisposeListenerCount(object.geometry),
          materials,
          planned: planned.has(object),
          resourceIdentitySets: captureOpeningResourceIdentitySets([object], plan && plan.route || {}),
        });
      }
      const children = object && object.children;
      if (children && children.length) {
        for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
      }
      if (++visited % 512 === 0) yield;
    }
  }
  return {
    programKeys: rendererProgramKeys(renderer),
    objects,
    resourceIdentitySets: combineResourceIdentities([...objects.values()].map((value) => value.resourceIdentitySets)),
  };
}

function exemptionFor(row, exemptions) {
  for (const exemption of exemptions || []) {
    const reason = String(exemption && exemption.reason || '').trim();
    if (!reason) continue;
    if (exemption.root != null && String(exemption.root) !== row.root) continue;
    if (exemption.object != null && String(exemption.object) !== row.object) continue;
    if (exemption.material != null && String(exemption.material) !== row.material) continue;
    if (exemption.programFamilyKey != null
        && !row.programFamilyKeys.includes(String(exemption.programFamilyKey))) continue;
    return reason;
  }
  return null;
}

/** Name every scene-owned object/material that acquired geometry or a new program on first draw. */
export function describeOpeningAdmissionIdentityDelta(
  before, renderer, scene, plan = null, options = {},
) {
  const baseline = before || { programKeys: new Set(), objects: new Map() };
  const afterProgramKeys = rendererProgramKeys(renderer);
  const newProgramKeys = [...afterProgramKeys]
    .filter((key) => !baseline.programKeys.has(key))
    .sort();
  const newProgramSet = new Set(newProgramKeys);
  const newProgramFamilyKeys = [...new Set(newProgramKeys.map(openingProgramFamilyKey))].sort();
  const planned = new Set(Array.isArray(plan && plan.compileSubjects)
    ? plan.compileSubjects.filter(Boolean) : []);
  const lateAdmissions = [];
  const attributedProgramKeys = new Set();

  if (scene && typeof scene.traverse === 'function') {
    scene.traverse((object) => {
      if (!openingIsDrawable(object)) return;
      const prior = baseline.objects.get(object);
      const geometryAdmitted = !!object.geometry && (
        !prior
        || prior.geometry !== object.geometry
        || geometryDisposeListenerCount(object.geometry) > prior.geometryDisposeListeners
      );
      const materials = materialList(object);
      const rows = materials.length > 0 ? materials : [null];
      for (const material of rows) {
        const priorKeys = prior && prior.materials.get(material) || new Set();
        const programKeys = [...materialProgramKeys(renderer, material)]
          .filter((key) => newProgramSet.has(key) && !priorKeys.has(key))
          .sort();
        if (!geometryAdmitted && programKeys.length === 0) continue;
        for (const key of programKeys) attributedProgramKeys.add(key);
        const root = admissionRoot(object, scene);
        const row = {
          root: objectLabel(root),
          object: objectLabel(object),
          material: materialLabel(material),
          materialType: String(material && material.type || 'Material'),
          geometryAdmitted,
          programFamilyKeys: [...new Set(programKeys.map(openingProgramFamilyKey))].sort(),
          programKeys,
          planned: planned.has(object) || !!(prior && prior.planned),
          exempted: false,
          exemptionReason: null,
        };
        const reason = exemptionFor(row, options.exemptions);
        if (reason) {
          row.exempted = true;
          row.exemptionReason = reason;
        }
        lateAdmissions.push(row);
      }
    });
  }

  lateAdmissions.sort((a, b) => (
    a.root.localeCompare(b.root)
    || a.object.localeCompare(b.object)
    || a.material.localeCompare(b.material)
  ));
  const unattributedProgramKeys = newProgramKeys
    .filter((key) => !attributedProgramKeys.has(key));
  const unattributedProgramFamilyKeys = [...new Set(
    unattributedProgramKeys.map(openingProgramFamilyKey),
  )].sort();
  const exemptedProgramFamilyKeys = [];
  const unexplainedProgramFamilies = [];
  for (const family of unattributedProgramFamilyKeys) {
    const exemption = exemptionFor({
      root: '', object: '', material: '', programFamilyKeys: [family],
    }, options.exemptions);
    if (exemption) exemptedProgramFamilyKeys.push({ family, reason: exemption });
    else unexplainedProgramFamilies.push(family);
  }
  return {
    newProgramKeys,
    newProgramFamilyKeys,
    lateAdmissions,
    unattributedProgramKeys,
    unattributedProgramFamilyKeys: unexplainedProgramFamilies,
    exemptedProgramFamilyKeys,
    unexplained: lateAdmissions.some((row) => row.exempted !== true)
      || unexplainedProgramFamilies.length > 0,
  };
}

// Stepped twin of describeOpeningAdmissionIdentityDelta — the deferred diagnostics
// drive it in ≤4ms timer-gap slices so the O(scene)+per-material pass never lands
// whole inside one early-flight frame. Every output row/set is sorted or filtered
// before returning, so the explicit-stack visit order produces identical output.
export function* describeOpeningAdmissionIdentityDeltaSteps(
  before, renderer, scene, plan = null, options = {},
) {
  if (options.observation) {
    return yield* describeObservedOpeningAdmissionDeltaSteps(before, options.observation, plan, options);
  }
  const baseline = before || { programKeys: new Set(), objects: new Map() };
  const afterProgramKeys = rendererProgramKeys(renderer);
  const newProgramKeys = [...afterProgramKeys]
    .filter((key) => !baseline.programKeys.has(key))
    .sort();
  const newProgramSet = new Set(newProgramKeys);
  const newProgramFamilyKeys = [...new Set(newProgramKeys.map(openingProgramFamilyKey))].sort();
  const planned = new Set(Array.isArray(plan && plan.compileSubjects)
    ? plan.compileSubjects.filter(Boolean) : []);
  const lateAdmissions = [];
  const attributedProgramKeys = new Set();

  if (scene && typeof scene.traverse === 'function') {
    const stack = [scene];
    let visited = 0;
    while (stack.length > 0) {
      const object = stack.pop();
      if ((++visited % 512) === 0) yield;
      const children = object.children;
      if (Array.isArray(children)) {
        for (let i = children.length - 1; i >= 0; i -= 1) stack.push(children[i]);
      }
      if (!openingIsDrawable(object)) continue;
      const prior = baseline.objects.get(object);
      const geometryAdmitted = !!object.geometry && (
        !prior
        || prior.geometry !== object.geometry
        || geometryDisposeListenerCount(object.geometry) > prior.geometryDisposeListeners
      );
      const materials = materialList(object);
      const rows = materials.length > 0 ? materials : [null];
      for (const material of rows) {
        const priorKeys = prior && prior.materials.get(material) || new Set();
        const programKeys = [...materialProgramKeys(renderer, material)]
          .filter((key) => newProgramSet.has(key) && !priorKeys.has(key))
          .sort();
        if (!geometryAdmitted && programKeys.length === 0) continue;
        for (const key of programKeys) attributedProgramKeys.add(key);
        const root = admissionRoot(object, scene);
        const row = {
          root: objectLabel(root),
          object: objectLabel(object),
          material: materialLabel(material),
          materialType: String(material && material.type || 'Material'),
          geometryAdmitted,
          programFamilyKeys: [...new Set(programKeys.map(openingProgramFamilyKey))].sort(),
          programKeys,
          planned: planned.has(object) || !!(prior && prior.planned),
          exempted: false,
          exemptionReason: null,
        };
        const reason = exemptionFor(row, options.exemptions);
        if (reason) {
          row.exempted = true;
          row.exemptionReason = reason;
        }
        lateAdmissions.push(row);
      }
    }
  }

  lateAdmissions.sort((a, b) => (
    a.root.localeCompare(b.root)
    || a.object.localeCompare(b.object)
    || a.material.localeCompare(b.material)
  ));
  const unattributedProgramKeys = newProgramKeys
    .filter((key) => !attributedProgramKeys.has(key));
  const unattributedProgramFamilyKeys = [...new Set(
    unattributedProgramKeys.map(openingProgramFamilyKey),
  )].sort();
  const exemptedProgramFamilyKeys = [];
  const unexplainedProgramFamilies = [];
  for (const family of unattributedProgramFamilyKeys) {
    const exemption = exemptionFor({
      root: '', object: '', material: '', programFamilyKeys: [family],
    }, options.exemptions);
    if (exemption) exemptedProgramFamilyKeys.push({ family, reason: exemption });
    else unexplainedProgramFamilies.push(family);
  }
  return {
    newProgramKeys,
    newProgramFamilyKeys,
    lateAdmissions,
    unattributedProgramKeys,
    unattributedProgramFamilyKeys: unexplainedProgramFamilies,
    exemptedProgramFamilyKeys,
    unexplained: lateAdmissions.some((row) => row.exempted !== true)
      || unexplainedProgramFamilies.length > 0,
  };
}

function* describeObservedOpeningAdmissionDeltaSteps(before, observation, plan, options) {
  const newProgramKeys = observation.programKeys
    .filter((key) => !observation.before.programKeys.includes(key)).sort();
  const newProgramSet = new Set(newProgramKeys);
  const knownGeometry = new Set(observation.before.currentResources.geometryBufferIds);
  const planned = new Set(plan && plan.compileSubjects || []);
  const attributed = new Set();
  const lateAdmissions = [];
  const seen = new Set();
  let visited = 0;
  for (const draw of observation.draws) {
    if (++visited % 128 === 0) yield;
    const prior = before && before.objects && before.objects.get(draw.object);
    const geometryAdmitted = !!draw.geometryId && (!knownGeometry.has(draw.geometryId)
      || (prior && draw.geometryDisposeListeners > prior.geometryDisposeListeners));
    const programKeys = draw.programKeys.filter((key) => newProgramSet.has(key)).sort();
    if (!geometryAdmitted && programKeys.length === 0) continue;
    const row = {
      root: draw.root, object: draw.objectName, material: draw.materialName,
      materialType: draw.materialType, geometryAdmitted,
      programFamilyKeys: [...new Set(programKeys.map(openingProgramFamilyKey))].sort(),
      programKeys, planned: planned.has(draw.object) || !!(prior && prior.planned),
      exempted: false, exemptionReason: null,
    };
    const identity = JSON.stringify(row);
    if (seen.has(identity)) continue;
    seen.add(identity);
    for (const key of programKeys) attributed.add(key);
    const reason = exemptionFor(row, options.exemptions);
    if (reason) { row.exempted = true; row.exemptionReason = reason; }
    lateAdmissions.push(row);
  }
  lateAdmissions.sort((a, b) => a.root.localeCompare(b.root)
    || a.object.localeCompare(b.object) || a.material.localeCompare(b.material));
  const unattributedProgramKeys = newProgramKeys.filter((key) => !attributed.has(key));
  const exemptedProgramFamilyKeys = [];
  const unexplainedProgramFamilies = [];
  for (const family of [...new Set(unattributedProgramKeys.map(openingProgramFamilyKey))].sort()) {
    const exemption = exemptionFor({ root: '', object: '', material: '', programFamilyKeys: [family] }, options.exemptions);
    if (exemption) exemptedProgramFamilyKeys.push({ family, reason: exemption });
    else unexplainedProgramFamilies.push(family);
  }
  return {
    newProgramKeys,
    newProgramFamilyKeys: [...new Set(newProgramKeys.map(openingProgramFamilyKey))].sort(),
    lateAdmissions, unattributedProgramKeys,
    unattributedProgramFamilyKeys: unexplainedProgramFamilies,
    exemptedProgramFamilyKeys,
    unexplained: lateAdmissions.some((row) => !row.exempted) || unexplainedProgramFamilies.length > 0,
  };
}

export function materialHasCompiledProgram(material, getProperties, object = null, target = null) {
  if (!material || typeof getProperties !== 'function') return false;
  try {
    const rec = getProperties(material);
    if (!rec || !rec.currentProgram) return false;
    if (typeof rec.instancing === 'boolean') {
      if (rec.__version !== undefined && rec.__version !== material.version) return false;
      if (object) {
        const wantInst = object.isInstancedMesh === true;
        const wantColor = wantInst && object.instanceColor !== null;
        const wantMorph = wantInst && object.morphTexture !== null;
        if (rec.instancing !== wantInst
            || rec.instancingColor !== wantColor
            || rec.instancingMorph !== wantMorph) {
          return false;
        }
      }
      if (target && target.linearTarget === true) {
        if (typeof rec.outputColorSpace === 'string' && rec.outputColorSpace !== 'srgb-linear') return false;
        if (Number.isFinite(Number(rec.toneMapping)) && Number(rec.toneMapping) !== 0) return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

function isOpeningColorBatchLeaf(subject) {
  return subject?.isMesh === true && subject.isObject3D === true && subject.isLight !== true
    && subject.children.length === 0 && subject.geometry != null && subject.material != null
    && subject.userData?.authoredReadableFallbackLayer !== true;
}

// A cold link must drain in isolation. Reuse one exact-target draw for the
// contiguous ready leaves before it, preserving the first-picture ordering.
export function readyOpeningTouchGroup(subjects, start, before, programAtTouch, limit = PACE_MAX_UNITS) {
  if (before.status !== 'ready' || !isOpeningColorBatchLeaf(subjects[start])) return null;
  const stop = Math.min(subjects.length, start + Math.min(limit, PACE_MAX_UNITS));
  let programs;
  for (let i = start + 1; i < stop && isOpeningColorBatchLeaf(subjects[i]); i++) {
    const next = programAtTouch(subjects[i]);
    if (next.status !== 'ready') break;
    (programs ||= [before.program]).push(next.program);
  }
  return programs ? { leaves: subjects.slice(start, start + programs.length), programs } : null;
}

function colorBatchLeafNeedsReveal(subject) {
  return subject.visible !== true || subject.isInstancedMesh === true
    || subject.isSkinnedMesh === true || subject.isBatchedMesh === true
    || subject.geometry.isInstancedBufferGeometry === true
    || !(subject.geometry.drawRange?.count > 0);
}

/** A synchronous WebGL color compile can share its lighting walk across leaves that contain no lights. */
export function openingColorCompileUnit(subjects, start, limit = 12) {
  const first = subjects[start];
  let end = start + 1;
  let reveal = true;
  if (isOpeningColorBatchLeaf(first)) {
    reveal = colorBatchLeafNeedsReveal(first);
    const stop = Math.min(subjects.length, start + limit);
    while (end < stop && isOpeningColorBatchLeaf(subjects[end])) {
      reveal ||= colorBatchLeafNeedsReveal(subjects[end]);
      end += 1;
    }
  }
  if (end === start + 1) return { subject: first, end, reveal: true };

  // WebGLRenderer.compile reads the exact meshes through these walks. This is a compile-only
  // view, so the live children keep their parents, transforms, visibility and resource owners.
  const batch = new Group();
  batch.name = 'SF_OpeningColorCompileBatch';
  batch.traverse = batch.traverseVisible = (visit) => {
    visit(batch);
    for (let i = start; i < end; i += 1) visit(subjects[i]);
  };
  return { subject: batch, end, reveal };
}

const seenMaterialVariantsBySet = new WeakMap();

function admissionDrawVariantBit(object) {
  if (!object || typeof object !== 'object') return 1;
  if (object.isInstancedMesh === true) {
    const ic = object.instanceColor != null ? 1 : 0;
    const im = object.morphTexture != null ? 2 : 0;
    return 1 << (1 + ic + im);
  }
  if (object.isSkinnedMesh === true) return 1 << 5;
  if (object.isBatchedMesh === true) return object._colorsTexture != null ? (1 << 7) : (1 << 6);
  return 1;
}

// One accumulator across every yield. Draw variants share a material mask,
// while per-object uploads keep their own slots, even across slice boundaries.
export async function collectAdmissionUnitsPaced(subjects, pace, {
  size = 1024, isStale, skipForSlice, liveSceneOnly, skipReadyMaterial,
} = {}) {
  const stride = Number.isInteger(size) && size > 0 ? size : 1024;
  const window = {
    seenMaterials: new Set(), seenGeometries: new Set(),
    programSubjects: [], geometrySubjects: [], liveSceneOnly, skipReadyMaterial,
  };
  let units;
  for (let i = 0; i < subjects.length; i += stride) {
    if (isStale?.()) return null;
    window.start = i;
    window.end = i + stride;
    window.skipLeaf = skipForSlice?.();
    units = uniqueAdmissionUnits(subjects, window);
    await pace();
  }
  if (isStale?.()) return null;
  return units ?? uniqueAdmissionUnits([], window);
}

export function uniqueAdmissionUnits(subjects, options = {}) {
  const programSubjects = options.programSubjects ?? [];
  const geometrySubjects = options.geometrySubjects ?? [];
  // Callers driving the unit construction in slices pass their own dedupe sets —
  // the sets carry the cross-chunk seen state, so chunked accumulation produces
  // the same dedupe as one monolithic call.
  const seenMaterials = options.seenMaterials instanceof Set ? options.seenMaterials : new Set();
  let seenVariants = seenMaterialVariantsBySet.get(seenMaterials);
  if (!seenVariants) {
    seenVariants = new Map();
    seenMaterialVariantsBySet.set(seenMaterials, seenVariants);
  }
  const seenGeometries = options.seenGeometries instanceof Set ? options.seenGeometries : new Set();
  const skipReady = typeof options.skipReadyMaterial === 'function'
    ? options.skipReadyMaterial
    : null;
  const list = Array.isArray(subjects) ? subjects : [subjects];
  // Sliced drivers pass a window instead of a sliced copy — one fresh array
  // per chunk per pace tick was pure allocation churn mid-cook.
  const listStart = Number.isInteger(options.start) ? Math.max(0, options.start) : 0;
  const listEnd = Number.isInteger(options.end) ? Math.min(list.length, options.end) : list.length;
  for (let listIndex = listStart; listIndex < listEnd; listIndex++) {
    const object = list[listIndex];
    if (!object || options.skipLeaf?.(object)) continue;
    // A temporary batching twin owns its own compile and is disposed when
    // that promise settles. A later scene census must never borrow its
    // material or geometry as the representative for a persistent body.
    if (options.liveSceneOnly && object.userData?.spacefaceRigidOpaqueBatchSpecimen === true) continue;
    const variantBit = admissionDrawVariantBit(object);
    let addedProgram = false;
    for (const material of materialList(object)) {
      // Dedupe per (material, draw-variant) so Mesh + InstancedMesh + colored-InstancedMesh
      // sharing one Material each retain a compile subject while duplicates still collapse.
      const prevMask = seenVariants.get(material) || 0;
      if ((prevMask & variantBit) !== 0) continue;
      seenVariants.set(material, prevMask | variantBit);
      seenMaterials.add(material);
      if (skipReady && skipReady(material, object)) continue;
      if (!addedProgram) {
        programSubjects.push(object);
        addedProgram = true;
      }
    }
    // Temporary shader twins borrow geometry, and retire before their first draw.
    if (object.userData?.programSpecimenOnly === true) continue;
    // Instance, batch and skeleton buffers belong to the draw object.
    // Sharing a base geometry never admits another object's upload.
    const resource = object.isInstancedMesh || object.isBatchedMesh || object.isSkinnedMesh ? object : object.geometry;
    if (object.geometry && !seenGeometries.has(resource)) {
      seenGeometries.add(resource);
      geometrySubjects.push(object);
    }
  }
  return {
    programSubjects,
    geometrySubjects,
    materialCount: seenMaterials.size,
    geometryCount: seenGeometries.size,
  };
}

/**
 * Reusable drawable-hide session for a batched touch loop. The scene's drawable
 * enumeration is O(scene) — mint it once per cook and share `drawables` across
 * the cook's legs. `keep` is per-CALL state (withOnlySubjectsDrawable mints it
 * per batch); session objects carry no keep set at all — re-drawing every prior
 * batch's subjects in
 * each later absorbed pass. Under-hiding is safe by contract — a drawable the
 * session under-covers just draws inside the absorbed touch pass (which exists
 * to absorb links), never inside a presented frame; stale entries for detached
 * nodes hide+restore harmlessly.
 */
export function drawableHideSession(scene) {
  const drawables = [];
  if (scene && typeof scene.traverse === 'function') {
    scene.traverse((object) => {
      if (openingIsDrawable(object)) drawables.push(object);
    });
  }
  return { scene, drawables };
}

// Stepped twin of the session mint: the O(scene) enumeration yields at stride
// boundaries so a lazy mid-cook mint paces across presents instead of landing
// atomic inside the admit leg. Reversed-children push reproduces traverse's
// pre-order exactly (drawables order is cosmetic — the hide pass only reads
// membership).
export function* drawableHideSessionSteps(scene, sliceEvery = 4096) {
  const drawables = [];
  if (scene) {
    const stack = [scene];
    let visited = 0;
    while (stack.length > 0) {
      const object = stack.pop();
      if (openingIsDrawable(object)) drawables.push(object);
      const children = object.children || [];
      for (let i = children.length - 1; i >= 0; i -= 1) stack.push(children[i]);
      if ((++visited % sliceEvery) === 0) yield;
    }
  }
  return { scene, drawables };
}

function keepForExactTargetSubjects(subjects) {
  // `keep` scopes to THIS call's subjects: whileRevealedGroup now holds reveals
  // across suspension, so a session-accumulated keep re-draws every prior
  // batch's subjects inside each later absorbed pass (≈N²/48 subject-draws per
  // cook). Prior-batch members are hidden by the scan below — their programs
  // already linked in their own batch — and restore in `finally`.
  const keep = new Set();
  // A drawable ancestor must stay un-hidden: render() skips a hidden object's whole subtree, so
  // hiding one would make the subject's "draw" a silent no-op and leave its program cold. The
  // same holds for descendants — a Group subject whose mesh children are hidden draws nothing.
  for (const subject of (Array.isArray(subjects) ? subjects : [subjects])) {
    if (!subject || keep.has(subject)) continue;
    keep.add(subject);
    for (let p = subject.parent; p && !keep.has(p); p = p.parent) keep.add(p);
    if (typeof subject.traverse === 'function') subject.traverse((node) => keep.add(node));
  }
  return keep;
}

export function withOnlySubjectsDrawable(scene, subjects, fn, session) {
  const keep = keepForExactTargetSubjects(subjects);
  const saved = [];
  if (session) {
    for (const object of session.drawables) {
      if (object.visible === false || keep.has(object)) continue;
      saved.push(object);
      object.visible = false;
    }
  } else if (scene && typeof scene.traverse === 'function') {
    // An already hidden branch cannot draw; leave its visibility untouched.
    const traverse = typeof scene.traverseVisible === 'function' ? scene.traverseVisible : scene.traverse;
    traverse.call(scene, (object) => {
      if (object.visible === false || !openingIsDrawable(object) || keep.has(object)) return;
      saved.push(object);
      object.visible = false;
    });
  }
  try {
    return fn();
  } finally {
    // Only visible objects were hidden, so restore is `visible = true`. Bare references, not
    // {object, visible} records: this runs per touch over every drawable (~90 MB per cook).
    for (let i = 0; i < saved.length; i += 1) saved[i].visible = true;
  }
}

function exactTargetColorMaterial(object, group) {
  const material = Array.isArray(object.material) ? object.material[group?.materialIndex] : object.material;
  return material && material.visible !== false && material.colorWrite !== false ? material : null;
}

function hasLinkedBatchingUniforms(program) {
  // A successful native draw has already populated Three's uniform reflection.
  const uniforms = program?.getUniforms?.()?.map;
  return !!(uniforms?.batchingTexture && uniforms.batchingIdTexture
    && program.diagnostics?.runnable !== false);
}

function hasExactTargetDrawRange(object, group) {
  const geometry = object.geometry;
  if (object.isBatchedMesh === true) return object._multiDrawCount > 0;
  if (object.isInstancedMesh === true && object.count <= 0) return false;
  if (object.isInstancedMesh !== true && geometry.isInstancedBufferGeometry === true
      && geometry.instanceCount <= 0) return false;
  const range = geometry.drawRange;
  const start = range?.start ?? 0;
  const end = start + (range?.count ?? Infinity);
  const elements = geometry.index?.count ?? geometry.attributes?.position?.count ?? Infinity;
  const groupStart = group?.start ?? 0;
  const drawStart = Math.max(0, start, groupStart);
  const drawEnd = Math.min(elements, end, groupStart + (group?.count ?? Infinity));
  return Number.isFinite(drawEnd) && drawEnd > drawStart;
}

/**
 * Draw one already-compiled subject to the exact HDR/screen target so ANGLE links the program
 * and uploads its buffers. Other drawables stay in the graph for lights but are hidden so this
 * is not a whole-scene discovery pass.
 *
 * `subject` may also be an array: every listed subject draws in ONE render. Each subject still
 * gets exactly the draw it would get alone (same program, same buffers, same target, same
 * lights); only the whole-scene hide/restore walk and the render call's fixed cost are shared.
 */
export function touchSubjectOnExactTarget(renderer, renderTarget, subject, camera, lightingScene, options = {}) {
  const subjects = (Array.isArray(subject) ? subject : [subject]).filter(Boolean);
  const assertSubjectActive = (item) => {
    if (!isRetiredRigidOpaqueBatch(item)) return;
    const error = new Error('Exact-target admission owner became inactive');
    error.name = 'AbortError';
    error.code = 'SF_EXACT_TARGET_OWNER_INACTIVE';
    throw error;
  };
  for (const item of subjects) assertSubjectActive(item);
  if (!renderer || typeof renderer.render !== 'function' || subjects.length === 0 || !lightingScene) {
    return { skipped: true, reason: 'touch unavailable' };
  }
  const previousTarget = typeof renderer.getRenderTarget === 'function'
    ? renderer.getRenderTarget()
    : null;
  const previousCubeFace = renderer.getActiveCubeFace?.();
  const previousMipmapLevel = renderer.getActiveMipmapLevel?.();
  const previousAutoClear = renderer.autoClear;
  // The render below draws the lighting scene's graph — a subject outside it (a detached authored
  // root mid-prepare, or one parented into a foreign staging group) contributes nothing, so its
  // "touched" program still links inside the first presented pass. Park each foreign subject in
  // the lighting scene for the draw and restore its real parentage afterwards.
  //
  // Invariant: the parked subject must not carry a residency-owner identity — reparenting fires
  // Object3D 'removed' events, and owner roots treat that as boundary removal (asset residency
  // release). Every caller passes content roots/leaves, never an owner boundary.
  const parked = [];
  const cullable = new Set();
  // D102: a keep-member drawable whose geometry is gone (torn down, or never
  // committed while its admission was queued) still reaches Three's
  // WebGLGeometries.get — projectObject runs WebGLObjects.update (which reads
  // geometry.id) before it ever tests material.visible, so hiding the node via
  // its MATERIAL cannot prevent the throw; only object.visible === false makes
  // the traversal skip it. Hiding the node is therefore mandatory — but hiding
  // its subtree is not, since a null-geometry node can sit on the subject's own
  // ancestor chain or inside its subtree, and every keep member must stay
  // drawable for the touch to admit anything. Each such node's children are
  // moved to the nearest visible in-scene ancestor (or the scene itself for a
  // detached keep root) through direct children-array edits — no add()/remove(),
  // so no 'removed'/'added' events fire and residency owners see no boundary
  // churn — the node itself is hidden for the draw, and all of it is restored
  // in finally. Sim state, materials, and geometry are untouched.
  const geometryless = [];
  {
    const seen = new Set();
    const mark = (node, subject) => {
      if (!node || seen.has(node)) return;
      seen.add(node);
      // The compile reveal hides an explicitly selected subject with missing
      // geometry before it calls touch. Keep that subject in the receipt.
      if (!openingIsDrawable(node) || (node.visible === false && !subjects.includes(node))) return;
      const geometry = node.geometry;
      if (geometry != null && geometry.id != null) return;
      geometryless.push({
        node,
        subject: objectLabel(subject),
        object: objectLabel(node),
        reason: 'null-geometry',
      });
    };
    for (const item of subjects) {
      if (typeof item.traverse === 'function') item.traverse((node) => mark(node, item));
      else mark(item, item);
      for (let p = item && item.parent; p; p = p.parent) mark(p, item);
    }
  }
  const geometrylessNodes = new Set(geometryless.map((row) => row.node));
  const isUnderScene = (node) => {
    for (let p = node; p; p = p.parent) if (p === lightingScene) return true;
    return false;
  };
  const cameraSelects = (node, eye) => !eye?.layers || node.layers?.test(eye.layers);
  const inCameraLayers = (node) => cameraSelects(node, camera)
    && (camera?.isArrayCamera !== true || camera.cameras.some(eye => cameraSelects(node, eye)));
  const selectsColor = (node) => !node.userData?.authoredReadableFallbackLayer && inCameraLayers(node)
    && materialList(node).some(material => material.visible !== false && material.colorWrite !== false)
    && (node.isInstancedMesh !== true || node.count > 0)
    && (node.isBatchedMesh !== true || !node._instanceInfo?.every(instance => !instance.active || !instance.visible));
  const missingRequiredGeometry = geometryless.some(({ node }) => {
    if (!selectsColor(node)) return false;
    // A structural holder can carry valid drawables through the splice below.
    let hasDrawableChild = false;
    for (const childRoot of node.children || []) {
      childRoot.traverseVisible?.(child => {
        if (openingIsDrawable(child) && child.geometry?.id != null && selectsColor(child)) {
          hasDrawableChild = true;
        }
      });
      if (hasDrawableChild) return false;
    }
    const attached = isUnderScene(node);
    let selected = false;
    for (let current = node; current; current = current.parent) {
      if (current.visible === false && !(current === node && subjects.includes(node))) return false;
      if (subjects.includes(current)) {
        if (!attached) return true; // This authored subject will be parked into the scene.
        selected = true;
      }
      if (current === lightingScene) break;
    }
    return selected;
  });
  // The nearest ancestor that projectObject can still reach. Ancestors of keep
  // members are keep members too, so a visible in-scene ancestor is never hidden
  // by the keep pass below; a fully detached keep chain roots at the scene.
  const spliceHostFor = (node) => {
    for (let p = node.parent; p; p = p.parent) {
      if (p.visible !== false && isUnderScene(p)) return p;
    }
    return lightingScene;
  };
  const depthOf = (node) => {
    let depth = 0;
    for (let p = node && node.parent; p; p = p.parent) depth += 1;
    return depth;
  };
  const leavesBySubject = new Map();
  const selectedLeaves = new Set();
  for (const item of subjects) {
    const leaves = [];
    const collect = (node) => {
      if (!openingIsDrawable(node) || geometrylessNodes.has(node) || node.geometry == null || node.visible === false) return;
      leaves.push(node);
      selectedLeaves.add(node);
    };
    if (typeof item.traverse === 'function') item.traverse(collect);
    else collect(item);
    if (leaves.length) leavesBySubject.set(item, leaves);
  }
  const drawableSubjects = [...leavesBySubject.keys()];
  const childSplices = [];
  const hiddenForTouch = new Map();
  const unsafeForTouch = new Set();
  const observed = new Map();
  const priorDraw = renderer.renderBufferDirect;
  const observing = typeof priorDraw === 'function' && typeof renderer.getRenderTarget === 'function'
    && Number.isFinite(renderer.info?.render?.calls);
  // Legacy render adapters do not expose native draw submission. Keep their warm-pass
  // result separate from native proof. The game's WebGL renderer always requires proof.
  const compatibilityOnly = !observing && renderer.isWebGLRenderer !== true && typeof priorDraw !== 'function';
  const exactTarget = renderTarget || null;
  const requiredPrograms = options.requiredExactPrograms;
  if (requiredPrograms && (!observing || priorDraw.spacefaceSelectsPresentedProgram !== true
      || requiredPrograms.target !== exactTarget || requiredPrograms.scene !== lightingScene)) {
    return { skipped: true, incomplete: true, reason: 'exact-program-mismatch' };
  }
  const capturePrograms = options.captureExactPrograms === true || !!requiredPrograms;
  const programLeaves = capturePrograms ? new Map() : null;
  const warmupScissor = options.scissorForWarmup === true && !options.normalOverrideMaterial
    && exactTarget?.isWebGLRenderTarget === true && exactTarget.samples === 0
    && exactTarget.scissor?.isVector4 === true
    && exactTarget.viewport?.isVector4 === true && exactTarget.viewport.z >= 1 && exactTarget.viewport.w >= 1
    && (!exactTarget.scissorTest || exactTarget.scissor.equals(exactTarget.viewport))
    ? exactTarget.scissor : null;
  const previousWarmupScissorTest = exactTarget?.scissorTest;
  let previousWarmupScissor = null;
  const onExactTarget = () => renderer.getRenderTarget() === exactTarget
    && (typeof renderer.getActiveCubeFace !== 'function' || renderer.getActiveCubeFace() === 0)
    && (typeof renderer.getActiveMipmapLevel !== 'function' || renderer.getActiveMipmapLevel() === 0);
  const isExactCamera = (drawCamera) => drawCamera === camera
    || (camera?.isArrayCamera === true && camera.cameras.includes(drawCamera));
  const override = options.normalOverrideMaterial;
  const matchesPass = (drawScene) => drawScene === lightingScene && (override
    ? drawScene.overrideMaterial === override && renderer.__sfGraphNormalPass === true
    : !drawScene.overrideMaterial && renderer.__sfGraphNormalPass !== true);
  const expectedMaterial = (object, group) => {
    const color = exactTargetColorMaterial(object, group);
    if (!override || !color) return color;
    return override.visible !== false && override.colorWrite !== false ? override : null;
  };
  let currentSelectedDraw = false;
  let selectedProgram;
  let programMismatch = false;
  let failedResource;
  const observeDraw = function (drawCamera, drawScene, geometry, material, object, group, ...args) {
    const previousSelectedDraw = currentSelectedDraw;
    const previousProgram = selectedProgram;
    selectedProgram = null;
    currentSelectedDraw = selectedLeaves.has(object) && geometry === object.geometry
      && hasExactTargetDrawRange(object, group)
      && (drawScene == null || drawScene === lightingScene);
    const exact = currentSelectedDraw && matchesPass(drawScene) && isExactCamera(drawCamera)
      && onExactTarget() && material != null && material === expectedMaterial(object, group);
    const before = exact ? renderer.info.render.calls : null;
    try {
      if (requiredPrograms) {
        // Only the exact color pass may consume this proof. Three consults the
        // callback after selecting the real binding and before allocating a program.
        if (!exact) return false;
        const expected = requiredPrograms.leaves.get(object.uuid)?.get(group ?? null);
        const upstream = args[0];
        args[0] = (program, properties, abandoned) => {
          if (abandoned || !program?.program || expected?.program !== program
              || expected.handle !== program.program || expected.material !== material
              || expected.geometry !== geometry || expected.input !== openingPreparedLeafKey(object)
              || !geometryGpuResident(geometry) || materialTextureFault(material, renderer)
              || !renderer.info.programs?.includes(program)
              || renderer.__sfExactProgramInvalid?.(program) || program.isReady?.() !== true
              || (upstream && !upstream(program, properties, abandoned))) {
            programMismatch = true;
            return false;
          }
          selectedProgram = program;
          return true;
        };
      }
      const result = priorDraw.call(this, drawCamera, drawScene, geometry, material, object, group, ...args);
      if (exact && result !== false && renderer.info.render.calls > before && onExactTarget()
          && (!requiredPrograms || selectedProgram)
          && (!options.requireBatching || (matchesPass(drawScene) && object.isBatchedMesh === true
            && hasLinkedBatchingUniforms(selectedProgram)))) {
        // Three can increment the draw counter with an unlinked shader or an
        // unuploaded map. Verify the *selected* variant here, once behind the
        // loading boundary; hidden siblings and unused maps cost no pass.
        const program = selectedProgram ?? renderer.properties?.get?.(material)?.currentProgram;
        const fault = renderer.properties?.get && materialTextureFault(material, renderer);
        if (program?.diagnostics?.runnable === false || fault) {
          failedResource ??= fault
            ? `${materialLabel(material)}.${fault.slot}: ${fault.reason}`
            : `shader link failed: ${program.name || materialLabel(material)}`;
          return result;
        }
        let groups = observed.get(object);
        if (!groups) observed.set(object, groups = new Map());
        const draw = { geometry, material };
        if (capturePrograms && selectedProgram?.program) {
          draw.program = selectedProgram;
          draw.handle = selectedProgram.program;
          draw.input = openingPreparedLeafKey(object);
        }
        groups.set(group ?? null, draw);
      }
      return result;
    } finally {
      selectedProgram = previousProgram;
      currentSelectedDraw = previousSelectedDraw;
    }
  };
  const pendingPrograms = new Set();
  let invalidProgram = false;
  let releaseUploadLeases = () => {};
  try {
    // Shallowest-first so a nested null-geometry node is re-seated before its own
    // children are moved; the finally below restores deepest-first.
    const orderedGeometryless = geometryless.slice()
      .sort((a, b) => depthOf(a.node) - depthOf(b.node));
    for (const row of orderedGeometryless) {
      const node = row.node;
      const host = spliceHostFor(node);
      const children = Array.isArray(node.children) ? node.children.slice() : [];
      const splice = { node, host: null, children };
      if (children.length > 0 && host && Array.isArray(host.children)) {
        splice.host = host;
        // Seat the children where the node itself sat so sibling order is
        // otherwise preserved; the keep pass decides their visibility by node.
        const at = host === node.parent ? host.children.indexOf(node) : -1;
        for (const child of children) {
          node._noteLightingOrLodChild?.(child, -1);
          child.parent = host;
          host._noteLightingOrLodChild?.(child, 1);
        }
        node.children.length = 0;
        if (at >= 0) host.children.splice(at, 0, ...children);
        else host.children.push(...children);
      }
      childSplices.push(splice);
      hiddenForTouch.set(node, node.visible);
      node.visible = false;
    }
    for (const item of subjects) {
      assertSubjectActive(item);
      if (item === lightingScene) continue;
      let underScene = false;
      for (let node = item; node; node = node.parent) {
        if (node === lightingScene) { underScene = true; break; }
      }
      if (underScene || typeof lightingScene.add !== 'function') continue;
      // Record the foreign parent's child index too — partsLibrary resolves objects through
      // index-based paths (objectPathFromRoot), so appending on restore would corrupt them.
      parked.push({
        item,
        parent: item.parent,
        index: item.parent && Array.isArray(item.parent.children)
          ? item.parent.children.indexOf(item)
          : -1,
      });
      lightingScene.add(item);
    }
    // The touch's only job is to make the subject's draw issue — a subject outside the camera
    // frustum (a parked detached root at its pre-commit local pose) would be culled and stay cold.
    for (const item of subjects) {
      if (typeof item.traverse === 'function') {
        item.traverse((node) => {
          if (node.frustumCulled === true) cullable.add(node);
        });
      }
      for (let node = item.parent; node; node = node.parent) {
        if (node.frustumCulled === true) cullable.add(node);
      }
    }
    for (const node of cullable) node.frustumCulled = false;
    renderer.autoClear = false;
    if (warmupScissor && drawableSubjects.length > 0) {
      previousWarmupScissor = warmupScissor.clone();
      const { x, y, z: width, w: height } = exactTarget.viewport;
      // Keep the real target, projection and viewport. Warming binds programs and uploads via
      // native draw calls, while the same 1x1 footprint as geometry residency limits color work.
      warmupScissor.set(Math.floor(x + (width - 1) / 2), Math.floor(y + (height - 1) / 2), 1, 1);
      exactTarget.scissorTest = true;
    }
    if (typeof renderer.setRenderTarget === 'function') renderer.setRenderTarget(exactTarget);
    if (drawableSubjects.length > 0) {
      // The native traversal follows the selected leaves and their live ancestors. A cached
      // drawable census is only the fallback for renderers that need a visibility pass.
      const nativeDrawableFilter = renderer.canFilterExactTargetDrawables?.(lightingScene, camera) === true;
      const draw = () => {
        for (const item of drawableSubjects) {
          if (typeof item.updateMatrixWorld === 'function') item.updateMatrixWorld(true);
          // The bloom frame hides these for the aspect-flip hold. This touch is a
          // second draw that reveals the subject on purpose, and three uploads
          // attributes before any draw guard can refuse. Hide the released meshes
          // for this draw too so it cannot create a zero-length buffer.
          if (typeof item.traverse === 'function') {
            item.traverse((node) => {
              if (!node || node.visible === false) return;
              // Sibling atlases still hold the chain the residency pass cleared
              // on this user. Restore before the draw so texStorage sees levels.
              restorePresentedCompressedMips(node.material);
              // projectObject uploads attributes before the draw guard. Skip a released
              // mirror only if this renderer would have to upload it again. The cohort
              // leaves ledger-proved GPU copies detached, so use those for the exact draw.
              // A captured parent can outlive its batch. Three dereferences the
              // indirect texture in onBeforeRender, before renderBufferDirect can
              // guard it. Never issue that draw or give a dead leaf a receipt.
              const hide = !usableBatchSubject(node)
                || orientationHoldHidesDrawable(renderer, node)
                || detachedGeometryUploadPending(node.geometry, renderer)
                || presentedCompressedUploadUnsafe(renderer, node.material);
              if (!hide) return;
              if (!hiddenForTouch.has(node)) hiddenForTouch.set(node, true);
              unsafeForTouch.add(node);
              node.visible = false;
            });
          }
        }
        // Keep refilled chains alive for this bind. A residency release in the
        // same turn would empty them again before texStorage reads mipmaps[0].
        releaseUploadLeases = retainPresentedTextureLeases(collectStartupTextures(drawableSubjects));
        for (const item of subjects) assertSubjectActive(item);
        // The exact draw can select a variant absent from the completed compile cohort.
        // Capture Three's selected wrapper without queueing a recursive admission.
        const previousDepth = renderer.__sfUnreadyDrawGuardDepth;
        const previousDefer = renderer.__sfDeferSelectedProgram;
        const previousExact = renderer.__sfExactTargetTouch;
        const hadDepth = Object.hasOwn(renderer, '__sfUnreadyDrawGuardDepth');
        const hadDefer = Object.hasOwn(renderer, '__sfDeferSelectedProgram');
        const hadExact = Object.hasOwn(renderer, '__sfExactTargetTouch');
        renderer.__sfExactTargetTouch = true;
        renderer.__sfUnreadyDrawGuardDepth = (previousDepth || 0) + 1;
        renderer.__sfDeferSelectedProgram = (program, object) => {
          const relevant = observing ? currentSelectedDraw : selectedLeaves.has(object);
          if (relevant) selectedProgram = program;
          let ready = !!program && (!Object.hasOwn(program, 'program') || !!program.program);
          if (ready && typeof renderer.__sfExactProgramInvalid === 'function'
              && renderer.__sfExactProgramInvalid(program)) {
            if (relevant) invalidProgram = true;
            ready = false;
          }
          if (ready && typeof program.isReady === 'function') {
            try { ready = program.isReady() === true; } catch (_) { ready = false; }
          }
          if (!ready) {
            if (relevant) pendingPrograms.add(program);
            return true;
          }
          return false;
        };
        if (observing) renderer.renderBufferDirect = observeDraw;
        const instanceCullable = [];
        try {
          // BatchedMesh culls its instances separately from the scene's mesh cull.
          // Rebuild its list for this draw even if the last live view cached zero draws.
          for (const leaf of selectedLeaves) {
            if (leaf.isBatchedMesh !== true || leaf.perObjectFrustumCulled !== true) continue;
            instanceCullable.push(leaf);
            leaf.perObjectFrustumCulled = false;
            leaf._visibilityChanged = true;
          }
          if (nativeDrawableFilter) {
            // The keep set has every selected drawable's ancestors. An unrelated branch
            // only needs to be visited when it can supply a light or an LOD update.
            renderer.renderExactTargetDrawables(lightingScene, camera,
              keepForExactTargetSubjects(drawableSubjects), true);
          } else {
            renderer.render(lightingScene, camera);
          }
        }
        finally {
          for (const leaf of instanceCullable) {
            leaf.perObjectFrustumCulled = true;
            leaf._visibilityChanged = true;
          }
          if (renderer.renderBufferDirect === observeDraw) renderer.renderBufferDirect = priorDraw;
          if (hadDepth) renderer.__sfUnreadyDrawGuardDepth = previousDepth; else delete renderer.__sfUnreadyDrawGuardDepth;
          if (hadDefer) renderer.__sfDeferSelectedProgram = previousDefer; else delete renderer.__sfDeferSelectedProgram;
          if (hadExact) renderer.__sfExactTargetTouch = previousExact; else delete renderer.__sfExactTargetTouch;
        }
      };
      if (nativeDrawableFilter) draw();
      else withOnlySubjectsDrawable(lightingScene, drawableSubjects, draw, options.drawableSession);
    }
    const contextLost = invalidProgram || renderer.getContext?.()?.isContextLost?.() === true;
    const leafResults = new Map();
    const drawnLeafIds = [];
    for (const leaf of selectedLeaves) {
      if (leaf.geometry == null || !isUnderScene(leaf)) continue;
      let reachable = true;
      let unsafe = false;
      for (let node = leaf; node; node = node.parent) {
        // An admission safety hold must be reported as missing proof. Authored hidden
        // branches and LOD levels that projection leaves hidden have no selected draw.
        if (node.visible === false) {
          if (!unsafeForTouch.has(node)) { reachable = false; break; }
          unsafe = true;
        }
        if (node === lightingScene) break;
      }
      if (!reachable || !inCameraLayers(leaf)) continue;
      const groups = (Array.isArray(leaf.material) ? leaf.geometry.groups : [null])
        .filter((group) => expectedMaterial(leaf, group) && hasExactTargetDrawRange(leaf, group));
      if (groups.length === 0) continue;
      const proved = !contextLost && groups.every((group) => {
        const draw = observed.get(leaf)?.get(group);
        return draw?.geometry === leaf.geometry && draw.material === expectedMaterial(leaf, group);
      });
      if (proved) {
        drawnLeafIds.push(leaf.uuid);
        if (programLeaves) programLeaves.set(leaf.uuid, observed.get(leaf));
      }
      leafResults.set(leaf, proved || (!contextLost && compatibilityOnly && !unsafe));
    }
    const drawn = [];
    const undrawn = [];
    const excluded = [];
    for (const item of subjects) {
      const leaves = (leavesBySubject.get(item) || []).filter((leaf) => leafResults.has(leaf));
      if (leaves.length === 0) excluded.push(objectLabel(item));
      else if (leaves.every((leaf) => leafResults.get(leaf))) drawn.push(objectLabel(item));
      else undrawn.push(objectLabel(item));
    }
    const allExcluded = excluded.length === subjects.length;
    const incomplete = contextLost || !!failedResource || programMismatch || pendingPrograms.size > 0 || undrawn.length > 0 || missingRequiredGeometry;
    if (!incomplete && !override && !allExcluded && capturePrograms) {
      for (const [leaf, groups] of observed) {
        if (!leafResults.get(leaf)) continue;
        for (const [group, draw] of groups) {
          if (draw.program?.program === draw.handle && draw.handle) {
            publishDrawBinding(renderer, leaf, draw.geometry, draw.material, lightingScene, group, draw.program, exactTarget);
          }
        }
      }
    }
    let reason;
    if (invalidProgram) reason = 'invalid-program';
    else if (contextLost) reason = 'context-lost';
    else if (failedResource) reason = failedResource;
    else if (programMismatch) reason = 'exact-program-mismatch';
    else if (pendingPrograms.size > 0) reason = 'pending-exact-program';
    else if (missingRequiredGeometry) reason = 'null-geometry';
    else if (undrawn.length > 0) reason = override ? 'exact-normal-draw-missing' : 'exact-color-draw-missing';
    else if (allExcluded) reason = geometryless.length && !drawableSubjects.length ? 'null-geometry' : 'no-selected-color-draw';
    return {
      skipped: allExcluded || incomplete,
      excluded: allExcluded && !incomplete,
      incomplete,
      contextLost,
      nativeDrawObserved: drawnLeafIds.length > 0,
      pendingPrograms: [...pendingPrograms],
      subjects: subjects.length,
      drawn: drawn.length,
      drawnSubjects: drawn,
      drawnLeafIds,
      ...(programLeaves ? { exactPrograms: { target: exactTarget, scene: lightingScene, leaves: programLeaves },
        reusedExactPrograms: !!requiredPrograms && !incomplete && !allExcluded } : {}),
      excludedSubjects: excluded,
      undrawnSubjects: undrawn,
      skippedSubjects: geometryless.length,
      skippedNullGeometry: geometryless.map(({ node, ...row }) => row),
      reason,
    };
  } finally {
    releaseUploadLeases();
    for (const node of cullable) node.frustumCulled = true;
    // Last-in-first-out: a list holding both an ancestor and its descendant parks them in
    // order, so unwinding in reverse keeps each reparent consistent with the one before it.
    for (let i = parked.length - 1; i >= 0; i--) {
      const { item, parent, index } = parked[i];
      // Retirement during the draw invalidates this saved home. The canonical batch owner has
      // already restored the authored sources and removed the disposed mesh from its parent.
      if (isRetiredRigidOpaqueBatch(item)) continue;
      if (parent && typeof parent.add === 'function') {
        parent.add(item);
        if (index >= 0 && index < parent.children.length - 1) {
          const currentIndex = parent.children.indexOf(item);
          if (currentIndex >= 0) {
            parent.children.splice(currentIndex, 1);
            parent.children.splice(index, 0, item);
          }
        }
      } else if (typeof lightingScene.remove === 'function') {
        lightingScene.remove(item);
      }
    }
    // Splice restore runs after the parked restore (a parked subject could itself be a
    // spliced child — the park returns it to the recorded host first). Deepest-first,
    // the inverse of the shallow-first seating above, and only for children still under
    // the recorded host: a child re-parented by something else during the draw keeps
    // its new parent instead of being forced back.
    for (let i = childSplices.length - 1; i >= 0; i--) {
      const { node, host, children } = childSplices[i];
      if (!host || !Array.isArray(host.children) || !Array.isArray(node.children)) continue;
      for (const child of children) {
        if (child.parent !== host) continue;
        const at = host.children.indexOf(child);
        if (at >= 0) {
          host.children.splice(at, 1);
          host._noteLightingOrLodChild?.(child, -1);
        }
        child.parent = node;
      }
      for (const child of children) {
        if (child.parent === node && !node.children.includes(child)) {
          node.children.push(child);
          node._noteLightingOrLodChild?.(child, 1);
        }
      }
    }
    for (const [node, wasVisible] of hiddenForTouch) {
      try { node.visible = wasVisible; } catch (_) { /* teardown race: node already disposed */ }
    }
    if (previousWarmupScissor) {
      warmupScissor.copy(previousWarmupScissor);
      exactTarget.scissorTest = previousWarmupScissorTest;
    }
    renderer.autoClear = previousAutoClear;
    if (typeof renderer.setRenderTarget === 'function') {
      renderer.setRenderTarget(previousTarget || null, previousCubeFace, previousMipmapLevel);
    }
  }
}

function exactTouchFailed(receipt) {
  return receipt?.contextLost === true || receipt?.incomplete === true
    || (receipt?.skipped === true && receipt.excluded !== true);
}

// Retry only the wrappers actually selected by Three at the exact-target draw. Waiting is
// outside the serial GPU reservation, so the owner never queues behind its own admission.
export async function retryPendingExactTouch(touch, { renderer, isActive, timeoutMs = 20000 } = {}) {
  const now = () => globalThis.performance?.now?.() ?? Date.now();
  const deadline = now() + Math.max(0, timeoutMs);
  const canvas = renderer?.domElement;
  let lost = false;
  const onLost = () => { lost = true; };
  canvas?.addEventListener?.('webglcontextlost', onLost);
  // One record per give-up: the stage that waited, its budget, and the wrappers still unlinking.
  const timedOut = (pending) => {
    noteLoadTimerExpired('exact-touch', pending, timeoutMs);
    return { skipped: true, incomplete: true, readinessTimedOut: true, reason: 'pending-exact-program' };
  };
  try {
    let attempted = false;
    for (;;) {
      if (lost || renderer?.getContext?.()?.isContextLost?.()) return { skipped: true, contextLost: true, reason: 'context-lost' };
      if (isActive && !isActive()) return { skipped: true, cancelled: true, reason: 'owner-inactive' };
      if (attempted && now() >= deadline) return timedOut('touch');
      attempted = true;
      const receipt = await touch();
      if (lost || renderer?.getContext?.()?.isContextLost?.()) return { skipped: true, contextLost: true, reason: 'context-lost' };
      if (receipt?.reason !== 'pending-exact-program') return receipt;
      const pending = receipt.pendingPrograms || [];
      for (;;) {
        if (lost || renderer?.getContext?.()?.isContextLost?.()) return { skipped: true, contextLost: true, reason: 'context-lost' };
        if (isActive && !isActive()) return { skipped: true, cancelled: true, reason: 'owner-inactive' };
        let allReady = pending.length > 0;
        for (const program of pending) {
          if (!program || (Object.hasOwn(program, 'program') && !program.program)
              || (typeof renderer?.__sfExactProgramInvalid === 'function' && renderer.__sfExactProgramInvalid(program))
              || typeof program.isReady !== 'function') return { skipped: true, contextLost: true, reason: 'invalid-program' };
          let ready;
          try { ready = program.isReady(); } catch (_) { ready = null; }
          if (ready == null) return { skipped: true, contextLost: true, reason: 'invalid-program' };
          if (ready !== true) allReady = false;
        }
        if (allReady) break;
        if (now() >= deadline) return timedOut(pending.length);
        await new Promise(resolve => setTimeout(resolve, 10));
      }
    }
  } finally { canvas?.removeEventListener?.('webglcontextlost', onLost); }
}

const READY_PROGRAM_ISSUE = Object.freeze({
  status: 'fulfilled',
  value: Object.freeze({ skipped: true, reason: 'programs-ready' }),
});
const HIDDEN_POOL_TOUCH = Object.freeze({ skipped: true, excluded: true, reason: 'hidden-ancestor' });
const COVERED_PROGRAM_ISSUE = Object.freeze({
  status: 'fulfilled',
  value: Object.freeze({ skipped: true, reason: 'program-signature-covered' }),
});

export async function admitOpeningUnitsAcrossSlices(options = {}) {
  const units = options.units || uniqueAdmissionUnits(options.subjects || []);
  const compileOne = typeof options.compileOne === 'function' ? options.compileOne : null;
  const touchOne = typeof options.touchOne === 'function' ? options.touchOne : null;
  const yieldToMain = typeof options.yieldToMain === 'function' ? options.yieldToMain : null;
  // Required opening drains opt into a fail-closed result. The ordinary late-repair callers keep
  // their historical best-effort behavior; only the caller that owns a required opening seal sets
  // this flag. `isActive` is passed to the shared renderer admission queue so a superseded owner
  // cannot submit a late compile or touch after its handoff.
  const strict = options.strict === true;
  const isActive = typeof options.isActive === 'function' ? options.isActive : null;
  const now = typeof options.now === 'function'
    ? options.now
    : () => (typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now() : Date.now());
  const started = now();
  const deadlineMs = Number.isFinite(options.deadlineMs) ? options.deadlineMs : 0;
  const overBudget = () => deadlineMs > 0 && (now() - started) > deadlineMs;
  const seen = new Set();
  const ordered = [];
  for (const subject of [...(units.programSubjects || []), ...(units.geometrySubjects || [])]) {
    if (!subject || seen.has(subject)) continue;
    seen.add(subject);
    ordered.push(subject);
  }
  // An empty unit set has nothing to compile or touch — skip the batch-open/drain/
  // allSettled/close ceremony entirely rather than paying it per call.
  if (ordered.length === 0) {
    return {
      skipped: true,
      subjects: 0,
      materials: Number(units.materialCount) || 0,
      geometries: Number(units.geometryCount) || 0,
      results: [],
    };
  }
  // Counted sub-work for the loading shell: each unit's compile resolution and each first-draw
  // touch is one counted item, so the bar and its detail line keep moving through the issue,
  // link-drain and touch legs instead of parking at a stage ceiling for the whole admission.
  // Presentation-only — failures and truncation simply leave the counter short.
  const workOwner = options.renderer || null;
  const programWork = workOwner ? beginBootWork(workOwner, 'programs', ordered.length) : null;
  const firstDrawWork = workOwner ? beginBootWork(workOwner, 'first-draws', ordered.length) : null;
  let programsDone = 0;
  let firstDrawsDone = 0;
  const countCompiled = (promise, count = 1) => (programWork
    ? Promise.resolve(promise).then((value) => {
      programsDone += count;
      programWork.update(programsDone);
      return value;
    })
    : promise);
  const countTouched = (count) => {
    firstDrawsDone = Math.max(firstDrawsDone, count);
    firstDrawWork?.update(firstDrawsDone);
  };
  // Without a readiness batch this stays exactly as it was: compile a unit, touch it, yield, next.
  // With one, the shape changes to issue-all / drain-once / touch-all. That matters because
  // `renderer.compile()` under KHR_parallel_shader_compile costs microseconds and only STARTS the
  // driver link — so admitting units one at a time serializes waits the driver would gladly
  // overlap. Touches must still follow the drain: a draw against an unlinked program pays the same
  // stall this is removing. Same units, same programs, same picture; only the waiting is pooled.
  const beginBatch = typeof options.beginReadinessBatch === 'function'
    ? options.beginReadinessBatch
    : null;
  if (!beginBatch) {
    // Compile+touch interleave per unit, so the detach census runs before the first draw.
    const lease = await reattachDetachedAdmissionResources(ordered, options.renderer, yieldToMain, isActive);
    let results;
    try {
      results = await compileSubjectsAcrossPresents(
        ordered,
        async (subject) => {
          const compiled = await countCompiled(compileOne ? compileOne(subject) : null);
          if (compiled?.contextLost || compiled?.readinessTimedOut || compiled?.incomplete) {
            if (strict) {
              const error = new Error('opening GPU admission incomplete: readiness did not settle');
              if (compiled.readinessTimedOut && !compiled.contextLost) error.code = 'SF_PIPELINE_READINESS_TIMEOUT';
              throw error;
            }
            return { compiled, touched: null };
          }
          const touched = touchOne ? await retryPendingExactTouch(() => touchOne(subject), {
            renderer: options.renderer, isActive,
            timeoutMs: deadlineMs > 0 ? Math.max(0, deadlineMs - (now() - started)) : 20000,
          }) : null;
          if (strict && exactTouchFailed(touched)) {
            const error = new Error(`opening GPU admission touch skipped: ${touched.reason || 'unknown reason'}`);
            if (touched.readinessTimedOut && !touched.contextLost && !touched.cancelled) error.code = 'SF_PIPELINE_READINESS_TIMEOUT';
            throw error;
          }
          if (touchOne) countTouched(firstDrawsDone + 1);
          return { compiled, touched };
        },
        yieldToMain,
        { budgetMs: 0 },
      );
    } finally {
      lease?.release();
    }
    return {
      skipped: ordered.length === 0,
      incomplete: results.some(({ compiled, touched }) => compiled?.contextLost || compiled?.readinessTimedOut
        || compiled?.incomplete || exactTouchFailed(touched)),
      subjects: ordered.length,
      materials: Number(units.materialCount) || (units.programSubjects || []).length,
      geometries: Number(units.geometryCount) || (units.geometrySubjects || []).length,
      results,
    };
  }

  const batch = beginBatch();
  // Serial-route queue pacing (see gpuQueuePace.js). On a driver with
  // KHR_parallel_shader_compile this is null and the loop is unchanged; without it, nothing
  // else drains the command buffer until the next forced finish, so the whole cohort's GL cost
  // would serialize inside one compositor readback and starve the page's task queue for tens of
  // seconds (headless SwiftShader, CI run 36486329212). Pacing after each unit keeps the
  // backlog ~one unit deep — the same work happens, spread over task-queue slots.
  const paceQueue = batch && typeof batch.paceQueue === 'function' ? batch.paceQueue : null;
  // Pacing after a direct GL call does not exclude another producer that submitted during the
  // pacer's yield. PR383 exposes the same-renderer reservation on the readiness batch; use it
  // before invoking compile/touch. The paceQueue.submit fallback keeps this function compatible
  // with older batches while their owner is still rolling out the batch.submit surface.
  const batchSubmit = batch && typeof batch.submit === 'function'
    ? batch.submit.bind(batch)
    : null;
  const paceSubmit = !batchSubmit && paceQueue && typeof paceQueue.submit === 'function'
    ? paceQueue.submit
    : null;
  const submitSerial = batchSubmit || paceSubmit;
  // A real parallel compiler can bind more leaves in one lighting walk.
  // Serial queues keep the smaller drain bound even if the caller asks for more.
  const compileBatchSize = !submitSerial && !paceQueue && Number.isInteger(options.compileBatchSize)
    ? Math.max(1, Math.min(24, options.compileBatchSize)) : PACE_MAX_UNITS;
  const groupable = options.requireVisibleParents === true ? (leaf) => {
    if (!isOpeningColorBatchLeaf(leaf)) return false;
    for (let node = leaf.parent; node; node = node.parent) {
      if (node.visible === false) return false;
    }
    return true;
  } : isOpeningColorBatchLeaf;
  // Only the known serial pacer's reservation guarantees a yielded task and GL drain.
  // A custom batch.submit may not pace at all, so keep its caller-owned yield.
  const touchAlreadyPaced = Boolean(paceSubmit
    || (batchSubmit && paceQueue && batch.submit === paceQueue.submit));
  const submitAdmission = {
    ...(isActive ? { isActive } : {}),
    ...(options.urgent === true ? { urgent: true } : {}),
  };
  // A serial reservation must not wait on this batch's own KHR readiness drain. Callers pass the
  // second argument through to compilePipelinesContextSafe/_compilePostRoute; closures that do
  // not consume it remain API-compatible and retain their prior behavior on the KHR path.
  const compileOptions = submitSerial || isActive
    ? {
      ...(submitSerial ? { skipSharedBatch: true } : {}),
      ...(isActive ? { isActive } : {}),
    }
    : undefined;
  const debt = createCookQueuePaceDebt();
  const issueSettled = [];
  const pendingIssues = [];
  let issuesDone = null;
  let drained = null;
  // Where the step's wall time went. A cook that reads "110 s" in the ledger is unreadable
  // without knowing whether it was issuing, waiting on the driver, or touching.
  let issueMs = 0;
  let drainMs = 0;
  let touchMs = 0;
  // `issueKeyFor` is a producer-side program signature (material manifest + object/geometry
  // features). Units dedupe by material OBJECT, so thousands of palette-cloned subjects share
  // one signature: only the first needs its compile issued — the linked program is keyed by
  // signature, not material identity. A covered subject still owes its touch (its own geometry
  // buffers and material uniforms upload on that draw), and a signature miss degrades to the
  // same blocking link an unissued subject already pays inside a batched touch — never worse.
  const issueKeyFor = typeof options.issueKeyFor === 'function' ? options.issueKeyFor : null;
  const seenIssueKeys = issueKeyFor ? new Set() : null;
  let issueDedupeSkips = 0;
  const prepareSubject = !strict && typeof options.prepareSubject === 'function' ? options.prepareSubject : null;
  const prepareLeaf = !strict && typeof options.prepareLeaf === 'function' ? options.prepareLeaf : null;
  let readyLeaves = 0;
  let reportedIssueDedupeSkips = 0;
  const reportCoveredPrograms = () => {
    const skipped = issueDedupeSkips + readyLeaves;
    if (!programWork || reportedIssueDedupeSkips === skipped) return;
    const covered = skipped - reportedIssueDedupeSkips;
    reportedIssueDedupeSkips = skipped;
    queueMicrotask(() => {
      programsDone += covered;
      programWork.update(programsDone);
    });
  };
  try {
    // Start every compile without awaiting link completion. Compiles that join this batch
    // settle only after drain(), so waiting for their promises here would deadlock.
    const issueStarted = now();
    for (let index = 0; index < ordered.length; index++) {
      if (overBudget()) break;
      // Only the loading colour pass can share its lighting walk. The first
      // physical draw below still visits every original geometry, in order.
      const grouped = typeof options.compileLeaves === 'function' && groupable(ordered[index]);
      const leaves = grouped ? [] : null;
      const firstSlot = issueSettled.length;
      const first = ordered[index];
      let count = 0;
      do {
        const subject = ordered[index];
        let issueKey = null;
        if (issueKeyFor) {
          try { issueKey = issueKeyFor(subject); } catch (_) { issueKey = null; }
        }
        if (issueKey && seenIssueKeys.has(issueKey)) {
          issueSettled.push(COVERED_PROGRAM_ISSUE);
          issueDedupeSkips += 1;
        } else {
          if (issueKey) seenIssueKeys.add(issueKey);
          // Only cold leaves spend a compile slot. A ready leaf still owns its first draw.
          if (prepareSubject ? !prepareSubject(subject) : grouped && prepareLeaf && !prepareLeaf(subject)) {
            readyLeaves++;
            issueSettled.push(READY_PROGRAM_ISSUE);
          } else {
            count++;
            issueSettled.push(null);
            leaves?.push(subject);
          }
        }
        if (!grouped || count >= compileBatchSize || index - firstSlot >= 63
            || !groupable(ordered[index + 1])) break;
        index += 1;
      } while (true);
      if (!count) continue;
      reportCoveredPrograms();
      const unitStarted = now();
      const submit = () => grouped ? options.compileLeaves(leaves, compileOptions)
        : (compileOne ? compileOne(first, compileOptions) : null);
      const issuedCompile = countCompiled(submitSerial ? submitSerial(submit, submitAdmission) : submit(), count);
      const endSlot = issueSettled.length;
      const settle = result => {
        for (let i = firstSlot; i < endSlot; i++) {
          if (issueSettled[i] === null) issueSettled[i] = result;
        }
      };
      pendingIssues.push(Promise.resolve(issuedCompile).then(
        value => settle({ status: 'fulfilled', value }),
        reason => settle({ status: 'rejected', reason }),
      ));
      if (!submitSerial && paceQueue) {
        debt.note(now() - unitStarted);
        for (let i = 1; i < count; i++) debt.note(0);
      }
      // Pace before the scheduled yield: the pacer drains everything queued so far behind a
      // task-queue slot, so the drain stays bounded instead of piling up the whole cohort.
      // Each pace waits a presented frame (~60-100 ms on SwiftShader while the shell paints), so
      // pacing every unit made the opening drain frame-bound (≈12 s for ~10% link time). Pace
      // once a few units or a frame's worth of issue time has queued; the backlog stays a handful
      // of units deep, never the cohort.
      // The shared submit reservation already drains its callback; only older batches use this pacer.
      if (!submitSerial && paceQueue && (debt.due()
        || index === ordered.length - 1)) {
        await paceQueue();
        debt.clear();
      }
      if (yieldToMain && index < ordered.length - 1) await yieldToMain();
    }
    reportCoveredPrograms();
    // The last leaf has no inter-unit yield. Let an already-complete environment stamp's
    // continuation issue its link before the batch closes to joiners.
    if (!submitSerial) await Promise.resolve();
    issueMs = now() - issueStarted;
    const drainStarted = now();
    const fence = batch.drain(
      deadlineMs > 0 ? { timeoutMs: Math.max(0, deadlineMs - (now() - started)) } : undefined,
    );
    // Only the parallel colour producer returns the target synchronously. Join both
    // owners before drawing or closing the batch, even if an upload loses its context.
    if (pendingIssues.length && !submitSerial && !paceQueue && options.whileLinking && !strict) {
      const [links, upload] = await Promise.allSettled([fence, Promise.resolve().then(options.whileLinking)]);
      if (links.status === 'rejected') throw links.reason;
      if (upload.status === 'rejected') throw upload.reason;
      drained = links.value;
    } else {
      drained = await fence;
    }
    // One rejected compile must not discard the cohort's touches — every issued unit that skips
    // its draw still links inside the first presented scene pass. Settle each and keep going.
    issuesDone = Promise.all(pendingIssues);
    await issuesDone;
    if (strict) {
      if (issueSettled.length < ordered.length) {
        throw new Error(`opening GPU admission incomplete: issued ${issueSettled.length}/${ordered.length}`);
      }
      if (!drained || drained.contextLost === true || drained.incomplete === true
        || Number(drained.programs) > 0) {
        const remaining = Number(drained?.programs) || 0;
        const reason = drained?.reason || (drained?.contextLost ? 'context-lost'
          : remaining > 0 ? 'pending-programs' : 'incomplete');
        throw new Error(`opening GPU admission incomplete: readiness drain did not settle (${reason}, ${remaining} pending, ${issueSettled.length} issued)`);
      }
      const rejected = issueSettled.find((entry) => entry && entry.status === 'rejected');
      if (rejected) throw rejected.reason || new Error('opening GPU admission compile rejected');
      const failed = issueSettled.find((entry) => {
        if (!entry || entry.status !== 'fulfilled' || !entry.value) return false;
        if (entry.value.contextLost === true || entry.value.readinessTimedOut === true) return true;
        return entry.value.skipped === true && entry.value.reason !== 'program-signature-covered';
      });
      if (failed) {
        throw new Error(`opening GPU admission skipped: ${failed.value.reason || 'unknown reason'}`);
      }
    }
    drainMs = now() - drainStarted;
  } finally {
    batch.close();
    // Settling only RESOLVES each suspended compile; the `finally` that restores its captured
    // render target runs a microtask later, and those captures nest into one another. Wait for
    // every one of them to unwind, then put the renderer back where the batch found it.
    await (issuesDone || Promise.all(pendingIssues));
    if (typeof batch.restoreEntryTarget === 'function') batch.restoreEntryTarget();
  }
  // A timed-out batch releases its local waiters, not the driver's pending programs. Do not
  // force a draw against them; a later admission can recompile and wait for the same wrappers.
  const incomplete = !drained || drained.contextLost === true || drained.incomplete === true
    || Number(drained.programs) > 0
    || issueSettled.some((entry) => entry.status === 'fulfilled'
      && (entry.value?.contextLost === true || entry.value?.readinessTimedOut === true));
  if (incomplete) {
    return {
      batched: true, incomplete: true, contextLost: drained?.contextLost === true,
      skipped: false, subjects: ordered.length, issued: issueSettled.length, issueDedupeSkips,
      touched: 0, materials: Number(units.materialCount) || (units.programSubjects || []).length,
      geometries: Number(units.geometryCount) || (units.geometrySubjects || []).length,
      timing: { issueMs: Math.round(issueMs), drainMs: Math.round(drainMs), reattachMs: 0, touchMs: 0 },
      results: [],
    };
  }
  // Touches run next: restore any cpu-detached payloads a forced upload would read empty before
  // the first draw binds them. Issue order above stays exactly as it was.
  const reattachStarted = now();
  const results = [];
  const touchMany = typeof options.touchMany === 'function' ? options.touchMany : null;
  const touchBatchSize = Math.max(1, Math.floor(Number(options.touchBatchSize) || 1));
  // The hidden roster needs programs and buffers, but cannot draw into the scene.
  // Keep original receipt indices and never let strict first-picture callers omit a draw.
  const compact = !strict && touchMany && touchBatchSize > 1 && typeof options.touchEligible === 'function';
  const drawSlots = compact ? [] : null;
  const draws = compact ? [] : issueSettled.length === ordered.length ? ordered : ordered.slice(0, issueSettled.length);
  if (compact) {
    for (let i = 0; i < issueSettled.length; i++) {
      if (options.touchEligible(ordered[i])) {
        drawSlots.push(i);
        draws.push(ordered[i]);
      } else {
        results[i] = { compiled: issueSettled[i]?.value ?? null, touched: HIDDEN_POOL_TOUCH, touchError: null };
      }
    }
  }
  const touchLease = await reattachDetachedAdmissionResources(draws, options.renderer, yieldToMain, isActive);
  debt.clear();
  const touchStarted = now();
  // Optional grouped touch: `touchMany(subjects)` draws a whole group in one render. Same subjects
  // in the same order, each drawn exactly as touchOne would draw it; what is shared is the
  // whole-scene hide/restore walk and the render call, which were most of a touch's cost.
  const touchFailures = [];
  const reportTouchResult = (touched, label) => {
    if (strict && exactTouchFailed(touched)) {
      const error = new Error(
        `opening GPU admission ${label} skipped: ${touched.reason || 'unknown reason'}`,
      );
      if (touched.readinessTimedOut && !touched.contextLost && !touched.cancelled) error.code = 'SF_PIPELINE_READINESS_TIMEOUT';
      touchFailures.push(error);
    }
  };
  // The deadline gates ISSUE, not touch: a compiled-but-never-drawn unit still pays its final
  // link/bufferData inside the first presented scene pass, which is the brick this admission
  // exists to remove. Every issued subject is drawn even over budget; subjects that were never
  // issued stay budget-gated, since their touch would pay a full blocking link under the shell.
  try {
    if (touchMany && touchBatchSize > 1) {
      const programAtTouch = typeof options.programAtTouch === 'function' ? options.programAtTouch : null;
      for (let index = 0; index < draws.length;) {
        // Never draw an unissued leaf. The first-picture pass also isolates
        // cold leaves so a blocking link never holds up an entire group.
        const ready = programAtTouch && readyOpeningTouchGroup(draws, index, programAtTouch(draws[index]), programAtTouch, touchBatchSize);
        const group = ready?.leaves || draws.slice(index, index + (programAtTouch ? 1 : touchBatchSize));
        // A throwing touch reports per-row and keeps the rest of the cohort drawing — every
        // skipped issued subject would otherwise link inside the first presented scene pass.
        let touched = null;
        let touchError = null;
        try {
          const touch = () => ready ? touchMany(group, ready.programs) : touchMany(group);
          touched = await retryPendingExactTouch(() => submitSerial
            ? submitSerial(touch, submitAdmission) : touch(), {
            renderer: options.renderer, isActive,
            timeoutMs: deadlineMs > 0 ? Math.max(0, deadlineMs - (now() - started)) : 20000,
          });
          reportTouchResult(touched, `touch group ${index}`);
        } catch (error) {
          touchError = error;
          if (strict) touchFailures.push(error);
        }
        for (let offset = 0; offset < group.length; offset++) {
          const slot = compact ? drawSlots[index + offset] : index + offset;
          results[slot] = { compiled: issueSettled[slot]?.value ?? null, touched, touchError };
        }
        index += group.length;
        countTouched(index);
        if (!submitSerial && paceQueue) await paceQueue();
        if (!touchAlreadyPaced && yieldToMain && index < draws.length) await yieldToMain();
      }
      if (compact) countTouched(issueSettled.length);
    } else {
      for (let index = 0; index < ordered.length; index++) {
        if (overBudget() && index >= issueSettled.length) break;
        let touched = null;
        let touchError = null;
        const touchUnitStarted = now();
        try {
          const touch = () => (touchOne ? touchOne(ordered[index]) : null);
          touched = await retryPendingExactTouch(() => submitSerial
            ? submitSerial(touch, submitAdmission) : touch(), {
            renderer: options.renderer, isActive,
            timeoutMs: deadlineMs > 0 ? Math.max(0, deadlineMs - (now() - started)) : 20000,
          });
          reportTouchResult(touched, `touch ${index}`);
        } catch (error) {
          touchError = error;
          if (strict) touchFailures.push(error);
        }
        results.push({
          compiled: issueSettled[index]?.value ?? null,
          touched,
          touchError,
        });
        countTouched(results.length);
        if (!submitSerial && paceQueue) debt.note(now() - touchUnitStarted);
        // Same bounded-backlog pacing as the issue loop (see PACE_BUDGET_MS).
        if (!submitSerial && paceQueue && (debt.due()
          || index === ordered.length - 1)) {
          await paceQueue();
          debt.clear();
        }
        if (!touchAlreadyPaced && yieldToMain && index < ordered.length - 1) await yieldToMain();
      }
    }
  } finally {
    touchLease?.release();
  }
  touchMs = now() - touchStarted;
  if (strict && touchFailures.length > 0) throw touchFailures[0];
  return {
    batched: true,
    incomplete: issueSettled.length < ordered.length || results.length < issueSettled.length
      || issueSettled.some((entry) => entry.status === 'rejected')
      || results.some((result) => result.touchError || exactTouchFailed(result.touched)),
    contextLost: drained ? drained.contextLost === true : false,
    skipped: ordered.length === 0,
    subjects: ordered.length,
    issued: issueSettled.length,
    issueDedupeSkips,
    touched: compact ? draws.length : results.length,
    materials: Number(units.materialCount) || (units.programSubjects || []).length,
    geometries: Number(units.geometryCount) || (units.geometrySubjects || []).length,
    timing: {
      issueMs: Math.round(issueMs),
      drainMs: Math.round(drainMs),
      reattachMs: Math.round(touchStarted - reattachStarted),
      touchMs: Math.round(touchMs),
    },
    results,
  };
}


import { noteHitchTelemetryEvent } from '../core/hitchTelemetry.js';
import { makeGpuQueuePacer, makeGpuQueueSubmitter, submitFlightUpload } from './gpuQueuePace.js';
import { postTaskAtBackgroundPriorityBounded } from './compilePresentSlice.js';
import {
  detachPackageGeometry,
  refillPresentedCompressedUploads,
  noteGeometryGpuResident,
} from './packageCpuDetach.js';
import {
  bankTextureDetachCovers,
  detachBankStaticImageTextureIfResident,
  detachBankTexture,
  isBankTextureDetached,
  releaseSharedBankImageSource,
} from './textureBank.js';
import { pacedBootShellYield } from '../core/bootShellPacing.js';
import { clearLeanProof, leanResourcesCurrent, publishDrawBinding } from './leanDrawProof.js';
import { wallNowMs as clockNow } from '../core/wallNow.js';

const STARTUP_GEOMETRY_BATCH_DRAWABLES = 4;
const STARTUP_GEOMETRY_BATCH_BYTES = 8 * 1024 * 1024;

// One 1x1 scratch target per renderer, shared by every geometry-residency admission for the
// context's lifetime. A fresh WebGLRenderTarget per admission used to orphan its texture and
// framebuffer whenever the admission was abandoned mid-yield — a soak's repeated dock/load cycles
// measured the residue directly. Shadow-depth admission already caches its scratch target the same
// way; the GL objects die with the context and re-upload on restore through the normal path.
const residencyScratchTargets = new WeakMap();

function residencyScratchTargetFor(renderer) {
  let target = residencyScratchTargets.get(renderer);
  if (!target) {
    target = new THREE.WebGLRenderTarget(1, 1, {
      depthBuffer: false,
      stencilBuffer: false,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
    });
    target.texture.generateMipmaps = false;
    target.texture.name = 'SF_StartupGeometryResidencyTarget';
    residencyScratchTargets.set(renderer, target);
  }
  return target;
}

// One residency material per renderer for the context's lifetime. The material is stateless
// (no uniforms, no per-render mutation), but a fresh RawShaderMaterial per call mints new
// shader IDs — so every in-flight admission paid a novel program link and an immediate
// release, the +21 s link/upload churn cluster in the crucible probe. Sharing it means the
// first cook links the program once and every later census reuses the cached program.
const residencyMaterials = new WeakMap();

function residencyMaterialFor(renderer) {
  let material = residencyMaterials.get(renderer);
  if (!material) {
    material = createResidencyMaterial();
    residencyMaterials.set(renderer, material);
  }
  return material;
}

// The scratch pass binds shared render-target state, so admissions cannot interleave: a second
// caller that captured the scratch target as its "previous" target would restore the renderer to a
// 1x1 buffer instead of the canvas. Serializing the batch loops per renderer keeps every capture/
// restore honest while each admission's texture uploads still overlap freely.
const residencyBatchChains = new WeakMap();

// The deadline lane keeps its own chain: an on-glass pending root cannot queue
// behind ambient residency passes (a sector cook may hold seconds of uploads).
// Each batch self-contains capture/render/restore inside one synchronous turn,
// so the two chains interleave safely at batch boundaries.
const residencyUrgentBatchChains = new WeakMap();

// Texture residency stamps, per renderer. renderer.initTexture() bottoms out in
// setTexture2D/uploadTexture, which uploads only while texture.version moved — a repeat
// call against an unchanged texture is a properties lookup plus a bind/unbind pair after
// a full yield slot. Repeat residency passes (material variant rebuilds sharing decoded
// packages, the pre-first-picture scene walk, live-sector pool seals) re-pay that for
// every already-resident map, so a stamp recorded after a successful upload skips the
// whole slice. texture.needsUpdate bumps texture.version, so any real re-upload request
// invalidates the stamp; weak texture keys keep the stamp off userData (a texture.clone()
// cannot inherit a stale stamp). The context and Three property store identify the
// renderer's current set of GL objects.
const textureUploadVersions = new WeakMap();

function currentTextureUploadVersions(renderer, gl = renderer?.getContext?.(), properties = renderer?.properties) {
  const stamp = textureUploadVersions.get(renderer);
  if (!stamp) return null;
  if (stamp.gl !== gl || stamp.properties !== properties || gl?.isContextLost?.() === true) {
    textureUploadVersions.delete(renderer);
    return null;
  }
  return stamp.versions;
}

/**
 * F3 residency predicate: whether this renderer holds a live upload stamp for `texture` — the
 * same `uploadVersions.get(texture) === texture.version` contract the loop enforces at :836.
 * releaseSharedBankImageSource consults it per dedupe user before freeing the canonical payload.
 */
export function textureGpuResident(texture, renderer) {
  const map = currentTextureUploadVersions(renderer);
  if (!map || map.get(texture) !== texture.version) return false;
  if (!isBankTextureDetached(texture)) return true;
  const properties = renderer && renderer.properties;
  if (!properties || typeof properties.get !== 'function') return true;
  const current = properties.get(texture);
  return !!current && current.__version === texture.version && !!current.__webglTexture;
}

function enqueueGeometryResidencyBatches(renderer, work, options = {}) {
  const chains = options.urgent === true ? residencyUrgentBatchChains : residencyBatchChains;
  const prior = chains.get(renderer) || Promise.resolve();
  const run = prior.then(work, work);
  chains.set(renderer, run.catch(() => null));
  return run;
}

function materialTextures(material, textures, seenMaterials) {
  if (!material || typeof material !== 'object') return;
  // Cloned ship parts and pooled VFX share materials. Census each material once per pass:
  // walking every mesh otherwise repeats its full property/uniform scan, even though the
  // texture set already deduplicates the result. Keep this local so later passes see edits.
  if (seenMaterials.has(material)) return;
  seenMaterials.add(material);
  // Keep the own-enumerable census used by Object.values without allocating its
  // value array for every material in each admission/restore pass.
  for (const key in material) {
    if (!Object.prototype.hasOwnProperty.call(material, key)) continue;
    const value = material[key];
    if (value && value.isTexture) textures.add(value);
  }
  const uniforms = material.uniforms;
  if (!uniforms || typeof uniforms !== 'object') return;
  for (const key in uniforms) {
    if (!Object.prototype.hasOwnProperty.call(uniforms, key)) continue;
    const uniform = uniforms[key];
    const value = uniform && uniform.value;
    if (value && value.isTexture) textures.add(value);
  }
}

/**
 * LEAN PASSES C2: true when `object` carries a C1 draw proof (leanDrawProof.proveDrawable) that
 * still describes it on `renderer`: same geometry, still GPU-resident on the live context, every
 * current material proven at its current version, no proven texture re-versioned, and no proven
 * resource disposed since. Disposal of unrelated resources leaves this object valid. Such an
 * object's maps were sampleable and its buffers resident when proven, so a residency prepare has
 * nothing to upload for it and skips its material scan. Anything else (no proof, a swapped look,
 * quality-tier geometries the proof never covered) is scanned as today. The draw guard still
 * checks every draw, so a skip can never put an unready texture on screen unguarded.
 */
export function leanResidencyProofCurrent(object, renderer) {
  const proof = object && object.__sfLeanProven;
  if (!proof || !renderer || proof.renderer !== renderer) return false;
  if (proof.geometry !== object.geometry || proof.context !== currentResidencyContextGeneration()) return false;
  const tiers = object.userData && object.userData.spacefaceQualityTierGeometries;
  if (Array.isArray(tiers) && tiers.length > 0) return false;
  if (object.isBatchedMesh !== true && !geometryGpuResident(object.geometry)) return false;
  const entries = Array.isArray(proof.entries) ? proof.entries : null;
  if (!entries) return false;
  const material = object.material;
  const count = Array.isArray(material) ? material.length : 1;
  for (let m = 0; m < count; m++) {
    const current = Array.isArray(material) ? material[m] : material;
    if (!current) continue;
    let entry = null;
    for (let i = 0; i < entries.length; i++) {
      if (entries[i] && entries[i].material === current) { entry = entries[i]; break; }
    }
    if (!entry || entry.version !== current.version || entry.map !== current.map
        || entry.sheet !== current.uniforms?.uSheet?.value || entry.uniformMap !== current.uniforms?.uMap?.value
        || !sampledSlotsCurrent(current, entry.slots)) return false;
    const textures = Array.isArray(entry.textures) ? entry.textures : [];
    for (let i = 0; i < textures.length; i += 2) {
      if (!textures[i] || textures[i].version !== textures[i + 1]) return false;
    }
  }
  return leanResourcesCurrent(proof);
}

function subjectRoots(subjects) {
  return Array.isArray(subjects) ? subjects : [subjects];
}

// The cook's ordinary subject list overlaps: [scene, ...rootsAlreadyInScene] (flight cook upload,
// program table and shadow warm, the survival depth sweep's [scene, livingHull]). Every census
// here dedupes its results, so a second walk of a listed root that an earlier walk already
// passed through adds no texture, drawable or caster, only node visits and the frame-paced
// yields they trigger. A root is skipped only after this walk has actually visited it: no
// ancestry is assumed, so a detached, reparented or not-yet-reached root still gets its own walk,
// and the first-visit order of every result is unchanged.
function listedRootCoverage(roots) {
  if (!Array.isArray(roots) || roots.length < 2) return null;
  const listed = new Set();
  for (const root of roots) {
    if (root && root.isTexture !== true && typeof root.traverse === 'function') listed.add(root);
  }
  return listed.size > 1 ? { listed, covered: new Set() } : null;
}

/**
 * Live resources owned by the exact first-picture plan. The plan separates drawable leaves
 * (required now) from declared pool resources (allowed to grow from 0→N during first flight).
 * Keeping this scope explicit avoids turning the final picture seal into an unrelated whole-scene
 * census; late authored roots and later-use pools retain their own admission owners.
 */
export function collectOpeningResidencySubjects(plan) {
  if (!plan || typeof plan !== 'object') return [];
  const subjects = new Set();
  for (const field of ['residencySubjects', 'pooledResourceSubjects', 'textureRefs']) {
    const values = plan[field];
    if (!Array.isArray(values)) continue;
    for (const value of values) {
      if (value && (value.isObject3D === true || value.isTexture === true)) subjects.add(value);
    }
  }
  return [...subjects];
}

export function collectStartupTextures(subjects) {
  const textures = new Set();
  const seenMaterials = new Set();
  const roots = subjectRoots(subjects);
  const coverage = listedRootCoverage(roots);
  for (const root of roots) {
    if (root && root.isTexture === true) {
      textures.add(root);
      continue;
    }
    if (!root || typeof root.traverse !== 'function') continue;
    if (coverage && coverage.covered.has(root)) continue;
    root.traverse((object) => {
      if (coverage && coverage.listed.has(object)) coverage.covered.add(object);
      const material = object.material;
      if (Array.isArray(material)) {
        for (let i = 0; i < material.length; i++) {
          materialTextures(material[i], textures, seenMaterials);
        }
      } else {
        materialTextures(material, textures, seenMaterials);
      }
    });
  }
  return [...textures];
}

/**
 * Stepped twin — identical traversal (explicit stack, same pre-order as
 * traverse) and identical texture-set contents; yields every `sliceEvery`
 * visited objects so an async admission driver paces a cohort's collect
 * instead of paying the whole traverse inside one task.
 */
export function* collectStartupTexturesSteps(subjects, sliceEvery = 256, leavesOnly = false) {
  const resources = yield* collectStartupResourcesSteps(subjects, sliceEvery, true, false, null, leavesOnly);
  return resources.textures;
}

/** The exact opening touch needs both CPU mirror sets, but no geometry draw facades. */
export function* collectStartupAdmissionResourcesSteps(subjects, { includeTextures = true } = {}, sliceEvery = 256) {
  return yield* collectStartupResourcesSteps(subjects, sliceEvery, includeTextures, true);
}

function* collectStartupResourcesSteps(subjects, sliceEvery, includeTextures, includeGeometries, skipTextures = null, leavesOnly = false) {
  const textures = includeTextures ? new Set() : null;
  const seenMaterials = includeTextures ? new Set() : null;
  const geometries = includeGeometries ? new Set() : null;
  const seenDrawables = includeGeometries ? new Set() : null;
  const geometryOptions = {};
  const collectGeometry = includeGeometries ? (object) => {
    if (!drawableHasWork(object, geometryOptions) || seenDrawables.has(object)) return;
    seenDrawables.add(object);
    geometries.add(object.geometry);
    const tiers = object.userData?.spacefaceQualityTierGeometries;
    if (Array.isArray(tiers)) for (const geometry of tiers) if (geometry) geometries.add(geometry);
  } : null;
  const every = Math.max(1, Math.floor(Number(sliceEvery) || 1));
  let visited = 0;
  // Row-count yields alone under-pace: a fat stride of material-heavy nodes
  // can still overrun — same wall-clock disjunct as the census family.
  let strideAt = clockNow();
  const roots = subjectRoots(subjects);
  const coverage = listedRootCoverage(roots);
  for (const root of roots) {
    if (root && root.isTexture === true) {
      textures?.add(root);
      continue;
    }
    if (!root) continue;
    if (typeof root.traverse !== 'function') {
      collectGeometry?.(root);
      continue;
    }
    if (coverage && coverage.covered.has(root)) continue;
    const stack = [root];
    while (stack.length > 0) {
      const object = stack.pop();
      if (!object) continue;
      if (coverage && coverage.listed.has(object)) coverage.covered.add(object);
      if ((++visited % every) === 0 || clockNow() - strideAt >= 2) {
        yield;
        // Reset AFTER the yield: the driver awaits a present (a whole frame) before resuming, and a stride
        // clock stamped before that wait reads as >= 2 ms over on the very next node, so every node after the
        // first stride yielded too (680 frame-long waits for no work in the 2026-10-13 warm launch).
        strideAt = clockNow();
      }
      if (textures && !(skipTextures && object.material && skipTextures(object))) {
        const material = object.material;
        if (Array.isArray(material)) {
          for (let i = 0; i < material.length; i++) {
            materialTextures(material[i], textures, seenMaterials);
          }
        } else {
          materialTextures(material, textures, seenMaterials);
        }
      }
      collectGeometry?.(object);
      const children = !leavesOnly && object.children;
      if (children) for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
    }
  }
  return {
    textures: textures ? [...textures] : [],
    geometries: geometries ? [...geometries] : [],
  };
}

function drawableHasWork(object, options = {}) {
  if (!object || !object.geometry) return false;
  if (!(object.isMesh || object.isPoints || object.isLine || object.isSprite)) return false;
  // A hidden replacement owes no draw. A visible first-picture fallback
  // still needs its own buffers while the authored body is loading.
  if (object.userData?.authoredReadableFallbackLayer === true
      && (!options.gpuPass || object.visible === false)) return false;
  // includeEmpty admits count-0 pools and not-yet-ranged buffers: the upload is what matters,
  // and an empty submission still uploads the backing buffers so a later 0->N growth does not
  // first-land inside a presented frame.
  if (options.includeEmpty === true) return true;
  if (object.isInstancedMesh && Number.isFinite(Number(object.count)) && Number(object.count) <= 0) {
    return false;
  }
  const drawRange = object.geometry.drawRange;
  if (drawRange && Number.isFinite(Number(drawRange.count)) && Number(drawRange.count) <= 0) {
    return false;
  }
  return true;
}

/** Exact drawable objects whose vertex/index/instance buffers can reach a later submission. */
export function collectStartupGeometryDrawables(subjects, options = {}) {
  const drawables = [];
  const seen = new Set();
  const roots = subjectRoots(subjects);
  const coverage = listedRootCoverage(roots);
  for (const root of roots) {
    if (!root) continue;
    if (coverage && coverage.covered.has(root)) continue;
    const visit = (object) => {
      if (coverage && coverage.listed.has(object)) coverage.covered.add(object);
      if (!drawableHasWork(object, options) || seen.has(object)) return;
      seen.add(object);
      drawables.push(object);
      // Quality-tier systems (continuous plume, RCS impulse) carry alternate geometries and swap
      // mesh.geometry on a live frame; an unstamped tier uploads inside the presented pass.
      const tiers = object.userData && object.userData.spacefaceQualityTierGeometries;
      if (Array.isArray(tiers)) {
        for (const tierGeo of tiers) {
          if (!tierGeo || tierGeo === object.geometry) continue;
          const facade = Object.create(object);
          facade.geometry = tierGeo;
          drawables.push(facade);
        }
      }
    };
    if (typeof root.traverse === 'function') root.traverse(visit);
    else visit(root);
  }
  return drawables;
}

/**
 * Stepped twin — identical drawable set via an explicit stack (same pre-order as traverse),
 * yielding every `sliceEvery` visited objects so an async residency leg paces the cohort
 * collect instead of paying the whole traverse inside one task.
 */
export function* collectStartupGeometryDrawablesSteps(subjects, options = {}, sliceEvery = 256) {
  const drawables = [];
  const seen = new Set();
  const every = Math.max(1, Math.floor(Number(sliceEvery) || 1));
  let visited = 0;
  let strideAt = clockNow();
  const visit = (object) => {
    if (!drawableHasWork(object, options) || seen.has(object)) return;
    seen.add(object);
    drawables.push(object);
    const tiers = object.userData && object.userData.spacefaceQualityTierGeometries;
    if (Array.isArray(tiers)) {
      for (const tierGeo of tiers) {
        if (!tierGeo || tierGeo === object.geometry) continue;
        const facade = Object.create(object);
        facade.geometry = tierGeo;
        drawables.push(facade);
      }
    }
  };
  const roots = subjectRoots(subjects);
  const coverage = listedRootCoverage(roots);
  for (const root of roots) {
    if (!root) continue;
    if (typeof root.traverse !== 'function') {
      visit(root);
      continue;
    }
    if (coverage && coverage.covered.has(root)) continue;
    const stack = [root];
    while (stack.length > 0) {
      const object = stack.pop();
      if (!object) continue;
      if (coverage && coverage.listed.has(object)) coverage.covered.add(object);
      if ((++visited % every) === 0 || clockNow() - strideAt >= 2) {
        yield;
        // Reset AFTER the yield: the driver awaits a present (a whole frame) before resuming, and a stride
        // clock stamped before that wait reads as >= 2 ms over on the very next node, so every node after the
        // first stride yielded too (680 frame-long waits for no work in the 2026-10-13 warm launch).
        strideAt = clockNow();
      }
      visit(object);
      const children = !options.leavesOnly && object.children;
      if (children) for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
    }
  }
  return drawables;
}

/**
 * Unique drawable geometries under the subjects — the pending-gate census for cpu-detached
 * package geometry. Quality-tier alternates ride the drawable collector's facade objects, so
 * their geometries land in the same set.
 */
export function collectStartupGeometries(subjects, options = {}) {
  const geometries = new Set();
  for (const drawable of collectStartupGeometryDrawables(subjects, options)) {
    if (drawable && drawable.geometry) geometries.add(drawable.geometry);
  }
  return [...geometries];
}

/** Stepped twin of collectStartupGeometries — same set, paced collect. */
export function* collectStartupGeometriesSteps(subjects, options = {}, sliceEvery = 256) {
  const it = collectStartupGeometryDrawablesSteps(subjects, options, sliceEvery);
  let drawables;
  for (;;) {
    const step = it.next();
    if (step.done) { drawables = step.value; break; }
    yield;
  }
  const geometries = new Set();
  for (const drawable of drawables) {
    if (drawable && drawable.geometry) geometries.add(drawable.geometry);
  }
  return [...geometries];
}

/**
 * Instanced drawables whose backing geometry never passed a residency prepare. Scene-level
 * instance pools (authored package pools, asteroid batches) have no per-subject admission
 * owner: the only stamp they ever get comes from a whole-scene seal, so a cook that skips or
 * bounds that seal leaves them to upload inside the first presented pass. Collecting just the
 * unstamped instanced set gives the bounded post-cook seal its exact work list.
 */
export function collectUnresidentInstancedDrawables(subjects) {
  const drawables = [];
  for (const root of subjectRoots(subjects)) {
    if (!root) continue;
    const visit = (object) => {
      if (!object || object.isInstancedMesh !== true || !object.geometry) return;
      // A capacity-0 pool has no instance bytes to upload; the driver's proxy is deliberately
      // not uploadable. Treat it as resident so it is not re-listed forever (growth is covered
      // by the manager's capacity proof when the pool activates).
      if (geometryGpuResident(object.geometry)) {
        // Stamped = proven upload: instanced pools share package leaf geometry and never run a
        // per-subject residency, so retry the mirror release here (idempotent until it lands).
        detachPackageGeometry(object.geometry);
        return;
      }
      if (!(Number(object.instanceMatrix && object.instanceMatrix.count) > 0)) return;
      drawables.push(object);
    };
    if (typeof root.traverse === 'function') root.traverse(visit);
    else visit(root);
  }
  return drawables;
}

/** Stepped twin — same unstamped-instanced set via an explicit stack, yielding per slice. */
export function* collectUnresidentInstancedDrawablesSteps(subjects, sliceEvery = 256) {
  const drawables = [];
  const every = Math.max(1, Math.floor(Number(sliceEvery) || 1));
  let visited = 0;
  let strideAt = clockNow();
  const visit = (object) => {
    if (!object || object.isInstancedMesh !== true || !object.geometry) return;
    if (geometryGpuResident(object.geometry)) {
      detachPackageGeometry(object.geometry);
      return;
    }
    if (!(Number(object.instanceMatrix && object.instanceMatrix.count) > 0)) return;
    drawables.push(object);
  };
  for (const root of subjectRoots(subjects)) {
    if (!root) continue;
    if (typeof root.traverse !== 'function') {
      visit(root);
      continue;
    }
    const stack = [root];
    while (stack.length > 0) {
      const object = stack.pop();
      if (!object) continue;
      if ((++visited % every) === 0 || clockNow() - strideAt >= 2) {
        yield;
        // Reset AFTER the yield: the driver awaits a present (a whole frame) before resuming, and a stride
        // clock stamped before that wait reads as >= 2 ms over on the very next node, so every node after the
        // first stride yielded too (680 frame-long waits for no work in the 2026-10-13 warm launch).
        strideAt = clockNow();
      }
      visit(object);
      const children = object.children;
      if (children) for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
    }
  }
  return drawables;
}

/**
 * Whether any drawable under root holds geometry the residency lane has never uploaded.
 * Shared cached geometries carry the stamp from their first admission, so live-built
 * meshes that reuse them stay instantly drawable; only meshes that would pay a real
 * upload inside the presented pass report unready.
 */
export function hasUnresidentGeometry(root, { allowPendingInstanceUpdates = false } = {}) {
  if (!root) return false;
  const options = { includeEmpty: true };
  const unresident = (object) => {
    // Match the admission census: hidden authored fallback geometry is never
    // uploaded, while alternate quality geometries can become live on any frame.
    if (!drawableHasWork(object, options)) return false;
    // A capacity-0 InstancedMesh has no instance bytes for the driver proxy to upload
    // (`uploadable:false`); counting it unready made fail-open the only exit. Growth is
    // covered by the manager's capacity proof when the pool activates.
    if (object.isInstancedMesh === true
        && !(Number(object.instanceMatrix && object.instanceMatrix.count) > 0)) return false;
    // A capacity/version the instance proof has never covered still uploads at bind even
    // when the shared vertex geometry is stamped.
    const instanceReason = instanceResidencyReason(object);
    // A detached package pool prepares capacity before activation writes its first live pose.
    // Its provisional matrices can change while the upload queue settles.
    if (instanceReason && !(allowPendingInstanceUpdates && instanceReason === 'instanced-version'
        && object.parent == null && object.count === 0
        && object.userData?.spacefacePackageAdmissionPending === true)) return true;
    if (!geometryGpuResident(object.geometry)) return true;
    const tiers = object.userData?.spacefaceQualityTierGeometries;
    return Array.isArray(tiers) && tiers.some((geometry) => geometry
      && !geometryGpuResident(geometry));
  };
  if (typeof root.traverse !== 'function') return unresident(root);
  // traverse() cannot early-exit, so a live consult visited every descendant
  // before answering. Explicit-stack DFS stops at the first unresident
  // geometry — an all-resident subtree still walks in full.
  const stack = [root];
  while (stack.length > 0) {
    const object = stack.pop();
    if (!object) continue;
    if (unresident(object)) return true;
    const children = object.children;
    if (children) for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
  }
  return false;
}

function startupAttributeByteLength(attribute) {
  const array = attribute && (attribute.array || attribute.data && attribute.data.array);
  return Number(array && array.byteLength) || 0;
}

function geometryByteLength(geometry) {
  if (!geometry) return 0;
  let bytes = startupAttributeByteLength(geometry.index);
  for (const attribute of Object.values(geometry.attributes || {})) {
    bytes += startupAttributeByteLength(attribute);
  }
  for (const attributes of Object.values(geometry.morphAttributes || {})) {
    for (const attribute of attributes || []) bytes += startupAttributeByteLength(attribute);
  }
  return bytes;
}

function* createGeometryWorkItemsSteps(drawables, options = {}) {
  const work = [];
  const seenGeometries = new Set();
  const ignoreStamps = options.ignoreResidentStamps === true;
  let visited = 0;
  for (const object of drawables) {
    if ((++visited % 1024) === 0) yield;
    const geometry = object.geometry;
    const firstGeometryUse = !seenGeometries.has(geometry);
    if (firstGeometryUse) seenGeometries.add(geometry);
    const bufferNeeded = firstGeometryUse && (ignoreStamps || !geometryGpuResident(geometry)
      || options.gpuPass?.hasGeometry(geometry) === false);
    const instancesNeeded = object.isInstancedMesh && (ignoreStamps || instanceResidencyReason(object)
      || options.gpuPass?.hasInstances(object) === false
      || object.__sfInstanceColorAttribute !== (object.instanceColor || null)
      || object.__sfInstanceColorVersion !== (object.instanceColor?.version || 0));
    if (!bufferNeeded && !instancesNeeded) {
      if (firstGeometryUse) detachPackageGeometry(geometry);
      continue;
    }
    let estimatedBytes = bufferNeeded ? geometryByteLength(geometry) : 0;
    if (instancesNeeded) {
      estimatedBytes += startupAttributeByteLength(object.instanceMatrix);
      estimatedBytes += startupAttributeByteLength(object.instanceColor);
    }
    work.push({ object, geometry, estimatedBytes, bufferNeeded, instancesNeeded: !!instancesNeeded });
  }
  return { work, uniqueGeometries: seenGeometries.size };
}

function* partitionGeometryWorkSteps(work, options = {}) {
  // One unsliced admission can fill a shared vertex/index pair. Keep the
  // existing byte ceiling and the smaller yield interval for paced work.
  const maxDrawables = Math.max(1, Number(options.geometryBatchDrawables)
    || (options.unSliced ? 64 : STARTUP_GEOMETRY_BATCH_DRAWABLES));
  const maxBytes = Math.max(1, Number(options.geometryBatchBytes)
    || STARTUP_GEOMETRY_BATCH_BYTES);
  const batches = [];
  let current = [];
  let bytes = 0;
  let visited = 0;
  for (const item of work) {
    if ((++visited % 1024) === 0) yield;
    if (current.length > 0
        && (current.length >= maxDrawables || bytes + item.estimatedBytes > maxBytes)) {
      batches.push({ work: current, estimatedBytes: bytes });
      current = [];
      bytes = 0;
    }
    current.push(item);
    bytes += item.estimatedBytes;
  }
  if (current.length > 0) batches.push({ work: current, estimatedBytes: bytes });
  return batches;
}

function residencyProgramLinked(renderer, material) {
  try {
    const properties = renderer && renderer.properties && typeof renderer.properties.get === 'function'
      ? renderer.properties.get(material) : null;
    const programs = properties && properties.programs;
    return !!(material && material.isRawShaderMaterial === true && programs
      && typeof programs.size === 'number' && programs.size > 0 && properties.currentProgram);
  } catch {
    return false;
  }
}

function residencyProgramReady(renderer, material, programWrapperDead) {
  if (!residencyProgramLinked(renderer, material)) return false;
  try {
    const gl = renderer.getContext();
    const program = renderer.properties.get(material).currentProgram;
    return !!gl && gl.isContextLost?.() !== true
      && !programWrapperDead(gl, program)
      && typeof program.isReady === 'function' && program.isReady() === true;
  } catch {
    return false;
  }
}

function createResidencyMaterial() {
  // WebGLObjects.update() uploads every BufferGeometry attribute before renderBufferDirect() binds
  // the program. The shader stays tiny and clips every vertex outside the 1x1 target.
  return new THREE.RawShaderMaterial({
    name: 'SF_StartupGeometryResidency',
    vertexShader: `
      precision highp float;
      void main() {
        gl_PointSize = 1.0;
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      void main() { gl_FragColor = vec4(0.0); }
    `,
    depthTest: false,
    depthWrite: false,
    colorWrite: false,
    toneMapped: false,
  });
}

function createResidencyProxy(source, material, geometry = source.geometry) {
  let proxy;
  let cleanup = null;
  if (source.isInstancedMesh) {
    // Point the proxy at the production instance buffers. Restore its owned buffers before dispose
    // so releasing the proxy cannot release production GPU state.
    proxy = new THREE.InstancedMesh(geometry, material, 1);
    const ownedMatrix = proxy.instanceMatrix;
    const ownedColor = proxy.instanceColor;
    proxy.instanceMatrix = source.instanceMatrix;
    proxy.instanceColor = source.instanceColor;
    // Three skips count-0 InstancedMeshes before attribute upload. A scratch
    // proxy may submit one existing-capacity instance without changing the live pool.
    const capacity = Math.max(0, Number(source.instanceMatrix?.count) || 0);
    proxy.count = capacity > 0 ? Math.max(1, Number(source.count) || 0) : 0;
    cleanup = () => {
      proxy.instanceMatrix = ownedMatrix;
      proxy.instanceColor = ownedColor;
      proxy.dispose();
    };
  } else if (source.isPoints) {
    proxy = new THREE.Points(geometry, material);
  } else if (source.isLineSegments) {
    proxy = new THREE.LineSegments(geometry, material);
  } else if (source.isLineLoop) {
    proxy = new THREE.LineLoop(geometry, material);
  } else if (source.isLine) {
    proxy = new THREE.Line(geometry, material);
  } else {
    proxy = new THREE.Mesh(geometry, material);
  }
  proxy.name = `SF_ResidencyProxy:${source.name || source.type || source.id || 'drawable'}`;
  proxy.frustumCulled = false;
  proxy.matrixAutoUpdate = false;
  proxy.matrix.identity();
  proxy.matrixWorld.identity();
  return { proxy, cleanup, uploadable: !proxy.isInstancedMesh || proxy.count > 0 };
}

function renderResidencyBuffers(renderer, scene, camera, geometries) {
  const restoredRanges = [];
  try {
    for (const geometry of geometries) {
      const range = geometry.drawRange;
      if (!geometry.index || !range) continue;
      const count = Math.min(range.start + range.count, geometry.index.count) - Math.max(range.start, 0);
      if (Number.isFinite(count) && count >= 0) continue;
      // Three uploads attributes while projecting the proxy, but it binds the index after its
      // draw-range check. A zero-element span still binds the exact index without drawing more.
      restoredRanges.push({ range, start: range.start, count: range.count });
      range.start = 0;
      range.count = 0;
    }
    renderer.render(scene, camera);
  } finally {
    for (const { range, start, count } of restoredRanges) {
      range.start = start;
      range.count = count;
    }
  }
}

function rendererMemoryGeometries(renderer) {
  const value = renderer && renderer.info && renderer.info.memory
    && renderer.info.memory.geometries;
  return Number.isFinite(Number(value)) ? Number(value) : null;
}

function reportBlockingSlice(observer, slice) {
  if (!observer) return;
  try { observer(slice); } catch {
    // Diagnostic observers never own admission semantics.
  }
}

function captureRendererState(renderer) {
  const state = {
    target: typeof renderer.getRenderTarget === 'function' ? renderer.getRenderTarget() : null,
    viewport: null,
    scissor: null,
    scissorTest: null,
    autoClear: renderer.autoClear,
    xrEnabled: renderer.xr && typeof renderer.xr.enabled === 'boolean'
      ? renderer.xr.enabled : null,
    shadowAutoUpdate: renderer.shadowMap && typeof renderer.shadowMap.autoUpdate === 'boolean'
      ? renderer.shadowMap.autoUpdate : null,
    shadowNeedsUpdate: renderer.shadowMap && typeof renderer.shadowMap.needsUpdate === 'boolean'
      ? renderer.shadowMap.needsUpdate : null,
  };
  if (typeof renderer.getViewport === 'function') {
    state.viewport = renderer.getViewport(new THREE.Vector4()).clone();
  }
  if (typeof renderer.getScissor === 'function') {
    state.scissor = renderer.getScissor(new THREE.Vector4()).clone();
  }
  if (typeof renderer.getScissorTest === 'function') {
    state.scissorTest = renderer.getScissorTest();
  }
  return state;
}

function applyResidencyRendererState(renderer, target) {
  renderer.setRenderTarget(target);
  if (typeof renderer.setViewport === 'function') renderer.setViewport(0, 0, 1, 1);
  if (typeof renderer.setScissor === 'function') renderer.setScissor(0, 0, 1, 1);
  if (typeof renderer.setScissorTest === 'function') renderer.setScissorTest(true);
  renderer.autoClear = false;
  if (renderer.xr && typeof renderer.xr.enabled === 'boolean') renderer.xr.enabled = false;
  if (renderer.shadowMap) {
    if (typeof renderer.shadowMap.autoUpdate === 'boolean') renderer.shadowMap.autoUpdate = false;
    if (typeof renderer.shadowMap.needsUpdate === 'boolean') renderer.shadowMap.needsUpdate = false;
  }
}

function restoreRendererState(renderer, state) {
  renderer.setRenderTarget(state.target || null);
  if (state.viewport && typeof renderer.setViewport === 'function') renderer.setViewport(state.viewport);
  if (state.scissor && typeof renderer.setScissor === 'function') renderer.setScissor(state.scissor);
  if (state.scissorTest !== null && typeof renderer.setScissorTest === 'function') {
    renderer.setScissorTest(state.scissorTest);
  }
  renderer.autoClear = state.autoClear;
  if (state.xrEnabled !== null && renderer.xr) renderer.xr.enabled = state.xrEnabled;
  if (renderer.shadowMap) {
    if (state.shadowAutoUpdate !== null) renderer.shadowMap.autoUpdate = state.shadowAutoUpdate;
    if (state.shadowNeedsUpdate !== null) renderer.shadowMap.needsUpdate = state.shadowNeedsUpdate;
  }
}

// Optional cook-ledger timing. Submission time includes its synchronous work; syncMs is
// reported separately so callers can distinguish that work from queue/drain waiting.
async function timeResidencySubmission(timing, now, submit) {
  if (!timing) return submit();
  const started = now();
  timing.submissions += 1;
  try { return await submit(); }
  finally { timing.submissionMs += now() - started; }
}

/**
 * Upload exact vertex/index/instance buffers through Three's public render path.
 *
 * compileAsync() prepares programs only. WebGLObjects.update(), reached by render(), owns geometry
 * registration and buffer upload. This isolated clipped pass admits late Continue roots without
 * attaching them to the visible scene or changing their production materials.
 */
export async function prepareStartupGeometryResidency(renderer, subjects, options = {}) {
  const gpuPass = options.gpuPass ?? captureGpuResidencyPass(renderer);
  if (gpuPass && !options.gpuPass) options = { ...options, gpuPass };
  const collectYield = typeof options.yieldToMain === 'function'
    ? options.yieldToMain
    : yieldToBrowser;
  const assertActive = () => {
    if (options.isActive?.() === false || gpuPass?.current() === false) {
      throw new Error('Residency program admission was superseded');
    }
  };
  const yieldWhileActive = async () => {
    await collectYield();
    assertActive();
  };
  assertActive();
  async function collect(steps) {
    for (;;) {
      const step = steps.next();
      if (step.done) return step.value;
      await yieldWhileActive();
    }
  }
  const drawables = await collect(collectStartupGeometryDrawablesSteps(subjects, options));
  options.onGeometryCensus?.(drawables);
  await yieldWhileActive();
  const { work, uniqueGeometries } = await collect(createGeometryWorkItemsSteps(drawables, options));
  if (!renderer || typeof renderer.render !== 'function'
      || typeof renderer.setRenderTarget !== 'function'
      || typeof renderer.getRenderTarget !== 'function') {
    return {
      skipped: true,
      reason: 'render-target render unavailable',
      drawables: drawables.length,
      geometries: uniqueGeometries,
      batches: [],
    };
  }
  if (work.length === 0) {
    return {
      skipped: true,
      reason: 'no drawable geometry',
      drawables: drawables.length,
      geometries: uniqueGeometries,
      batches: [],
    };
  }

  const yieldToMain = yieldWhileActive;
  const onBlockingSlice = typeof options.onBlockingSlice === 'function'
    ? options.onBlockingSlice
    : null;
  const now = typeof options.now === 'function' ? options.now : clockNow;
  // Serial-route queue pacing: null where KHR_parallel_shader_compile exists. Each 1x1 upload
  // pass queues GL work; without a per-batch drain the whole census piles into the command
  // buffer and drains inside one forced compositor finish (headless SwiftShader starved the
  // page's task queue for ~25 s this way — CI run 36486329212).
  const paceQueue = typeof options.paceQueue === 'function'
    ? options.paceQueue
    : makeGpuQueuePacer(renderer, { scheduleTask: postTaskAtBackgroundPriorityBounded });
  const submitSerial = makeGpuQueueSubmitter(renderer, {
    scheduleTask: postTaskAtBackgroundPriorityBounded, paceQueue,
  });
  await yieldToMain();
  const batches = await collect(partitionGeometryWorkSteps(work, options));
  const geometryProgress = beginBootWork(renderer, 'geometry', batches.length);
  const direct = typeof renderer.initGeometryBuffers === 'function';
  const material = direct ? null : residencyMaterialFor(renderer);
  const target = direct ? null : residencyScratchTargetFor(renderer);
  const camera = direct ? null : new THREE.PerspectiveCamera(50, 1, 0.01, 10);
  camera?.layers.enableAll();
  camera?.updateMatrixWorld(true);
  const results = [];
  let interrupted = null;
  const geometriesBefore = rendererMemoryGeometries(renderer);

  try {
    const counters = options.counters || null;
    await enqueueGeometryResidencyBatches(renderer, async () => {
      const compiler = !direct && typeof renderer.compileAsync === 'function' ? await import('./pipelineReadiness.js') : null;
      for (let index = 0; index < batches.length; index++) {
        const batch = batches[index];
        if (!submitSerial && paceQueue) await paceQueue();
        await yieldToMain();
        const scene = direct ? null : new THREE.Scene();
        const proxyEntries = [];
        if (scene) {
          scene.name = `SF_StartupGeometryResidencyBatch:${index + 1}`;
          for (const { object, geometry } of batch.work) {
            const entry = createResidencyProxy(object, material, geometry);
            proxyEntries.push(entry);
            scene.add(entry.proxy);
          }
        }
        let releaseCpu = null;
        let uploadSucceeded = false;
        try {
          // The residency material is a RawShaderMaterial, whose program cache key is only its
          // shader source and defines (no instancing/points/line/morph parameters), so every proxy
          // in every batch shares one program. Once that program is linked on this renderer the
          // compile unit is a pure serial-route round trip (a presented-frame wait + gl.finish per
          // batch on SwiftShader); skip it. A miss is still safe: the draw links synchronously.
          // KHR cache presence alone is not readiness: an urgent batch can overlap a pending
          // ordinary link. Reuse only a live wrapper that actually reports ready, with bloom's
          // context-generation guard so a lost/restored context cannot inherit the old proof.
          const programReady = compiler && (submitSerial
            ? residencyProgramLinked(renderer, material)
            : residencyProgramReady(renderer, material, compiler.programWrapperDead));
          if (compiler && !programReady) {
            const { compilePipelinesContextSafe } = compiler;
            const compile = () => {
              if (typeof options.beforeSubmit === 'function') options.beforeSubmit();
              assertActive();
              const compileState = captureRendererState(renderer);
              try {
                applyResidencyRendererState(renderer, target);
                // A reserved unit must never join a surrounding cook batch: its owner may
                // itself be waiting for this reservation before it can drain that batch.
                return compilePipelinesContextSafe(renderer, scene, camera, scene, { skipSharedBatch: true });
              } finally {
                // Presented draws may run while the driver links this private variant.
                restoreRendererState(renderer, compileState);
              }
            };
            // Compile and draw are separate serial units. Release the compiled prefix before
            // yielding and queueing the draw, so sibling uploads cannot pile onto either unit.
            const ready = await timeResidencySubmission(options.cookTiming, now, () => submitSerial
              ? submitSerial(compile, { urgent: options.urgent === true })
              : compile());
            if (ready?.skipped && ready?.contextLost) { interrupted = ready; break; }
            if (ready?.contextLost || ready?.readinessTimedOut
                || (typeof options.isActive === 'function' && !options.isActive())) {
              throw new Error('Residency program was not ready');
            }
            await yieldToMain();
            if ((typeof options.isActive === 'function' && !options.isActive())
                || renderer.getContext?.()?.isContextLost?.() === true) {
              throw new Error('Residency program admission was superseded');
            }
          }
          // The work list can contain shared package geometry detached by another context
          // while this batch waited. Hold its CPU bytes through this renderer's actual upload.
          const batchGeometries = direct
            ? batch.work.filter(item => item.bufferNeeded).map(item => item.geometry)
            : [...new Set(batch.work.map(item => item.geometry))];
          releaseCpu = retainPackageGeometryCpu(batchGeometries);
          const pending = batchGeometries.filter(geometry => detachedGeometryUploadPending(geometry, renderer));
          if (pending.length) {
            const refill = await rehydrateDetachedGeometries(pending, { yieldToMain });
            assertPackageGeometryRefillReady(pending, refill);
          }
          const upload = () => {
            if (typeof options.beforeSubmit === 'function') options.beforeSubmit();
            assertActive();
            const state = direct ? null : captureRendererState(renderer);
            const started = now();
            let success = false;
            // Upload events inherit the caller's admission label; swap in the batch's source names so
            // the probe can say WHICH meshes still reach first-bind inside a live round.
            const priorSubject = counters ? counters.admissionSubject : null;
            if (counters) {
              counters.admissionSubject = `res:${batch.work
                .map((item) => item.object && (item.object.name || item.object.type) || 'mesh')
                .slice(0, 10)
                .join(',')}`;
            }
            try {
              if (direct) {
                renderer.initGeometryBuffers(batchGeometries, batch.work.filter(item => item.instancesNeeded));
                if (renderer.getContext?.()?.isContextLost?.()) throw new Error('Geometry upload lost its context');
              } else {
                applyResidencyRendererState(renderer, target);
                if (typeof renderer.invalidateGeometryUpload === 'function') {
                  for (const geometry of batchGeometries) renderer.invalidateGeometryUpload(geometry);
                }
                renderResidencyBuffers(renderer, scene, camera, batchGeometries);
              }
              assertActive();
              success = true;
              uploadSucceeded = true;
            } finally {
              if (counters) counters.admissionSubject = priorSubject;
              const durationMs = now() - started;
              if (options.cookTiming) options.cookTiming.syncMs += durationMs;
              if (state) restoreRendererState(renderer, state);
              const receipt = {
                kind: 'gpuGeometryResidency',
                durationMs,
                index,
                count: batches.length,
                drawables: batch.work.length,
                geometries: new Set(batch.work.map((item) => item.geometry)).size,
                estimatedBytes: batch.estimatedBytes,
                success,
              };
              if (success) {
                for (let i = 0; i < batch.work.length; i++) {
                  const item = batch.work[i];
                  const object = item.object;
                  // Stamp the uploaded capacity even when the live pool is dormant.
                  if (!direct && !proxyEntries[i].uploadable) continue;
                  if (item.instancesNeeded || !direct && object?.isInstancedMesh) {
                    stampInstanceResidency(object);
                    options.gpuPass?.noteInstances(object);
                  }
                  if (direct && !item.bufferNeeded) continue;
                  const geometry = item.geometry;
                  if (geometry) {
                    // Record the upload on this context before giving up the CPU lease.
                    stampGeometryGpuResident(geometry);
                    options.gpuPass?.noteGeometry(geometry);
                    noteGeometryGpuResident(geometry, renderer);
                  }
                }
                results.push(receipt);
              }
              reportBlockingSlice(onBlockingSlice, receipt);
              geometryProgress.update(index + 1, success);
            }
          };
          if (submitSerial) {
            const outcome = await timeResidencySubmission(options.cookTiming, now,
              () => submitSerial(upload, { urgent: options.urgent === true }));
            if (outcome && outcome.contextLost) { interrupted = outcome; break; }
          } else if (renderer.userData?.spacefaceHiddenLinkWindow?.() === false) {
            await submitFlightUpload(renderer, upload, batch.estimatedBytes);
          } else upload();
        } finally {
          if (releaseCpu) releaseCpu();
          if (uploadSucceeded) {
            for (let i = 0; i < batch.work.length; i++) {
              // An instance-only submission never uploaded the vertex data.
              // A package refill may have replaced it while this batch waited.
              const item = batch.work[i];
              if (direct ? item.bufferNeeded : proxyEntries[i].uploadable) detachPackageGeometry(item.geometry, renderer);
            }
          }
          for (const entry of proxyEntries) {
            scene.remove(entry.proxy);
            if (entry.cleanup) entry.cleanup();
          }
        }
      }
    }, { urgent: options.urgent === true });
  } finally {
    // The material is renderer-scoped and shared — disposing it here would release the linked
    // program and force every later admission to relink it. It dies with the GL context.
  }

  if (interrupted) return { ...interrupted, batches: results };
  const geometriesAfter = rendererMemoryGeometries(renderer);
  return {
    skipped: false,
    mode: direct ? 'buffer-upload' : 'bounded-1x1-render',
    drawables: drawables.length,
    geometryWorkItems: work.length,
    geometries: uniqueGeometries,
    estimatedBytes: work.reduce((sum, item) => sum + item.estimatedBytes, 0),
    geometriesBefore,
    geometriesAfter,
    newGeometries: geometriesBefore !== null && geometriesAfter !== null
      ? geometriesAfter - geometriesBefore : null,
    batches: results,
  };
}

// Rough upload size of one texture, for the optional batch byte cap below. Mip chains and
// compressed payloads count their own bytes; a plain image counts width*height*4 (+1/3 when it
// will generate mipmaps). Unknown sizes count 0, so they only ever share a batch by count.
export function estimateTextureUploadBytes(texture) {
  try {
    const mipmaps = texture && Array.isArray(texture.mipmaps) ? texture.mipmaps : null;
    if (mipmaps && mipmaps.length) {
      let bytes = 0;
      for (const mip of mipmaps) {
        const data = mip && mip.data;
        if (data && typeof data.byteLength === 'number') bytes += data.byteLength;
        else if (mip && mip.width && mip.height) bytes += mip.width * mip.height * 4;
      }
      return bytes;
    }
    const data = texture && (texture.image || (texture.source && texture.source.data));
    if (data && data.data && typeof data.data.byteLength === 'number') return data.data.byteLength;
    const width = Number(data && data.width) || 0;
    const height = Number(data && data.height) || 0;
    const depth = Number(data && data.depth) || 1;
    const base = width * height * depth * 4;
    return texture && texture.generateMipmaps === true ? Math.ceil(base * 4 / 3) : base;
  } catch {
    return 0;
  }
}

// Capture once, before either lane yields. A pass can bind many live draws and
// compile-only specimens. Only the upload census ever supplies buffer proof.
export function captureGpuResidencyPass(renderer, target, pass = 'color') {
  const device = residencyDevice(renderer);
  if (!device) return null;
  const { gpu, options } = device;
  const { state, getTarget, resolveEntity } = options;
  const preset = state.settings?.video?.qualityPreset;
  const sceneTarget = getTarget();
  if (target === undefined) target = sceneTarget;
  const passKey = JSON.stringify([device.rendererGeneration, preset, pass,
    target?.texture?.uuid ?? target?.uuid ?? (target == null ? 'screen' : String(target)),
    target?.samples, target?.texture?.format, target?.texture?.type, target?.texture?.colorSpace,
    renderer.toneMapping, renderer.shadowMap?.type, options.shadows?.()]);
  const current = () => device.current() && state.settings?.video?.qualityPreset === preset
    && getTarget() === sceneTarget;
  const contentOf = geometry => geometry.userData?.spacefaceCpuDetach?.contentHash ?? geometry.uuid;
  const hasGeometry = geometry => gpu.hasBuffer(geometry, contentOf(geometry));
  const hasInstances = draw => gpu.hasBuffer(draw, draw.instanceMatrix);
  function entry(draw) {
    const geometry = draw?.geometry;
    const materials = materialList(draw);
    if (!geometry || !materials.length) return null;
    const content = contentOf(geometry);
    const layout = openingCompileIssueKey(draw);
    const ids = materials.map(material => material.id ?? material.uuid).join(',');
    // An unkeyable shader must never borrow another draw's link.
    const key = `${passKey}|${content}|${ids}|${layout ?? draw.uuid}`;
    const row = gpu.layout(geometry, materials[0], key);
    const buffer = draw.isInstancedMesh || draw.isBatchedMesh || draw.isSkinnedMesh ? draw : geometry;
    return { row, buffer };
  }
  function hasBuffers(draw) {
    if (!hasGeometry(draw.geometry) || !geometryGpuResident(draw.geometry) || instanceResidencyReason(draw)
        || (draw.isInstancedMesh && !hasInstances(draw))) return false;
    for (const material of materialList(draw)) if (materialTextureFault(material, renderer)) return false;
    return true;
  }
  function ready(draw, layout = entry(draw)) {
    return !!layout && current() && gpu.ready(layout) && hasBuffers(draw);
  }
  function uploaded(draw) {
    const layout = entry(draw);
    return !!layout && current() && layout.row.uploads.has(layout.buffer) && hasBuffers(draw);
  }
  function attached(draw) {
    const layout = entry(draw);
    return ready(draw, layout)
      && gpu.attached(layout, draw, openingPreparedLeafKey(draw, options.context?.()));
  }
  function attach(draw, life, missing) {
    const layout = entry(draw);
    if (!ready(draw, layout)) {
      if (missing && layout && current() && life.current(draw)) missing.push(draw);
      return false;
    }
    return gpu.attach(layout, draw, life, openingPreparedLeafKey(draw, options.context?.()));
  }
  function attachSubject(root, life, touch, missing, openingDraws) {
    if (missing) missing.length = 0;
    if (!touch?.drawnLeafIds?.length || touch.skipped || touch.contextLost || touch.incomplete
        || !current() || !life.current()) return false;
    const drawn = new Set(touch.drawnLeafIds);
    const accept = draw => {
      if (drawn.has(draw.uuid) && attach(draw, life, missing)) drawn.delete(draw.uuid);
    };
    if (openingDraws) openingDraws.forEach(accept);
    else root.traverse(accept);
    // A missing owner or removed draw invalidates the receipt. Only live leaves
    // with incomplete layout/buffer proof can be prepared for a fresh draw.
    if (missing && drawn.size !== missing.length) missing.length = 0;
    return drawn.size === 0;
  }
  return {
    // Rows are keyed by this pass. An upload noted under another key never proves this pass.
    key: passKey,
    current, entry, ready, uploaded, attached, attach, attachSubject, hasGeometry, hasInstances,
    noteGeometry(geometry) { if (current()) gpu.noteBuffer(geometry, contentOf(geometry)); },
    noteInstances(draw) { if (current()) gpu.noteBuffer(draw, draw.instanceMatrix); },
    life: (root, actor) => captureFittedLife(state, root, resolveEntity, actor),
    linked: layout => !!layout?.row.linked && gpu.live,
    noteLinked(layout) { if (layout && current()) gpu.noteLinked(layout); },
    noteUploaded(draw) {
      const layout = entry(draw);
      if (layout && current() && hasBuffers(draw)) gpu.noteUploaded(layout);
    },
  };
}

export async function prepareStartupGpuResidency(renderer, subjects, options = {}) {
  if (!renderer || typeof renderer.initTexture !== 'function') {
    return { skipped: true, reason: 'initTexture unavailable', textures: 0 };
  }
  const gpuPass = options.includeGeometry === false ? null
    : options.gpuPass ?? captureGpuResidencyPass(renderer);
  const adoptCurrent = options.adoptCurrentTextureUploads === true;
  // Three recreates its property store on context restore, even when getContext()
  // returns the same WebGL context object.
  const contextProperties = renderer.properties;
  const gl = renderer.getContext?.();
  const contextCurrent = () => (
    renderer.getContext?.() === gl && renderer.properties === contextProperties
    && (adoptCurrent ? gl?.isContextLost?.() === false : gl?.isContextLost?.() !== true)
  );
  const current = () => options.isActive?.() !== false && gpuPass?.current() !== false && contextCurrent();
  const assertCurrent = () => {
    if (!current()) {
      const phase = options.ignoreResidentStamps === true ? 'restore' : 'opening';
      throw new Error(`Texture residency ${phase} was superseded`);
    }
  };
  assertCurrent();
  const yieldToMain = typeof options.yieldToMain === 'function'
    ? options.yieldToMain
    : yieldToBrowser;
  const onBlockingSlice = typeof options.onBlockingSlice === 'function'
    ? options.onBlockingSlice
    : null;
  const now = typeof options.now === 'function' ? options.now : clockNow;
  // Same serial-route pacing as the geometry census: every initTexture queues a GL upload, and
  // without a per-texture drain the queue drains inside one forced finish downstream.
  const paceQueue = typeof options.paceQueue === 'function'
    ? options.paceQueue
    : makeGpuQueuePacer(renderer, { scheduleTask: postTaskAtBackgroundPriorityBounded });
  const submitSerial = makeGpuQueueSubmitter(renderer, {
    scheduleTask: postTaskAtBackgroundPriorityBounded, paceQueue,
  });
  let textures;
  // C2: opt-in. The in-flight admission prepare (renderer.js, lean presented flight only) passes
  // skipLeanProven so a re-admission skips the material scan of objects whose C1 draw proof is
  // still current. Loading-phase prepares never pass it: everything behind the veil is scanned as
  // today. Never for a context restore (its stamps are gone) or an opening adoption
  // (adoptCurrentTextureUploads: the opening's lease, stamp and detach pass must see every texture
  // of its exact plan), even when asked.
  const skipLeanProven = options.skipLeanProven === true
    && options.ignoreResidentStamps !== true && !adoptCurrent;
  let leanProvenSkipped = 0;
  const skipProvenTextures = skipLeanProven
    ? (object) => {
      if (!leanResidencyProofCurrent(object, renderer)) return false;
      leanProvenSkipped += 1;
      return true;
    }
    : null;
  if (skipProvenTextures) {
    const collectIt = collectStartupResourcesSteps(subjects, 256, true, false, skipProvenTextures);
    for (;;) {
      const collectStep = collectIt.next();
      if (collectStep.done) { textures = collectStep.value.textures; break; }
      await yieldToMain();
      assertCurrent();
    }
  } else if (typeof collectStartupTexturesSteps === 'function') {
    const collectIt = collectStartupTexturesSteps(subjects, 256, options.leavesOnly);
    for (;;) {
      const collectStep = collectIt.next();
      if (collectStep.done) { textures = collectStep.value; break; }
      await yieldToMain();
      assertCurrent();
    }
  } else {
    textures = collectStartupTextures(subjects);
  }
  for (const texture of Array.isArray(options.textures) ? options.textures : []) {
    if (texture && texture.isTexture === true && !textures.includes(texture)) textures.push(texture);
  }
  // This pass yields before queued uploads execute. Keep each selected CPU payload alive
  // until the texture phase finishes, including while other residency owners run between slices.
  const releaseTextureLeases = retainPresentedTextureLeases(textures);
  const releaseTexturePhase = () => {
    releaseTextureLeases();
    if (!current()) return;
    // Detachment attempted while our lease was held is deferred until this phase ends.
    // Other upload owners retain their own leases and the existing shared-source guards.
    for (const texture of textures) {
      if (!textureGpuResident(texture, renderer)) continue;
      const flipbook = texture.userData?.spacefaceFlipbook === true;
      if (flipbook) {
        // Dormant sheets can finish startup without a draw to register their static reload owner.
        const upload = contextProperties?.get?.(texture);
        if (!upload?.__webglTexture || upload.__version !== texture.version) continue;
      }
      if (!detachBankTexture(texture, renderer) && flipbook) detachBankStaticImageTextureIfResident(renderer, texture);
      releaseSharedBankImageSource(texture, (user) => textureGpuResident(user, renderer), bankTextureDetachCovers);
    }
  };
  try {
  // Clones retain a copied package mark but are not canonical manifest entries. Rehydrating
  // that manifest alone leaves their own mip arrays empty; refill the exact upload subjects too.
  await refillPresentedCompressedUploads(textures, renderer);
  assertCurrent();
  // Restore explicitly discards old stamps. Opening adoption keeps unrelated current stamps,
  // while the selected textures still need exact proof from Three's live upload cache.
  if (options.ignoreResidentStamps === true) textureUploadVersions.delete(renderer);
  let uploadVersions = currentTextureUploadVersions(renderer, gl, contextProperties);
  if (!uploadVersions) {
    uploadVersions = new WeakMap();
    textureUploadVersions.set(renderer, { gl, properties: contextProperties, versions: uploadVersions });
  }
  const resident = (texture) => {
    if (typeof texture.version !== 'number' || texture.isVideoTexture === true
        || texture.isExternalTexture === true) return false;
    if (!adoptCurrent) return textureGpuResident(texture, renderer);
    const record = contextProperties?.get?.(texture);
    if (!record?.__webglTexture || record.__version !== texture.version) {
      uploadVersions.delete(texture);
      return false;
    }
    uploadVersions.set(texture, texture.version);
    return true;
  };
  const uploads = [];
  let residentTextures = 0;
  const count = textures.length;
  const textureProgress = beginBootWork(renderer, 'textures', count);
  const deadlineMs = Number(options.deadlineMs);
  const hasDeadline = Number.isFinite(deadlineMs) && deadlineMs >= 0;
  const startedAt = now();
  let hitDeadline = false;
  let scanStrideAt = startedAt;
  // Optional upload batching (serial-link route behind the loading shell only; callers pass
  // these). By default every upload is its own serial unit, so on SwiftShader each texture pays a
  // yield plus a presented-frame wait + gl.finish; the 131 opening textures made cook.buffers
  // mostly idle main thread. A batch shares one yield and one serial unit, capped by count and
  // bytes. Count 1 (the default) is exactly the per-texture path.
  const textureBatchCount = Math.max(1, Math.floor(Number(options.textureBatchCount)) || 1);
  const textureBatchBytes = Number(options.textureBatchBytes) > 0 ? Number(options.textureBatchBytes) : Infinity;
  let pendingUploads = [];
  let pendingBytes = 0;
  const flushUploads = async () => {
    if (!pendingUploads.length) return null;
    const batch = pendingUploads;
    pendingUploads = [];
    pendingBytes = 0;
    const runBatch = () => {
      for (const upload of batch) {
        upload();
        if (hitDeadline) break;
      }
    };
    if (submitSerial) {
      // Sibling roots share package maps. If the preceding serial owner has
      // finished this whole batch, skip its duplicate frame wait + GL drain.
      // Recheck at queue entry, never while the sibling might still fail.
      const needsSubmission = () => {
        assertCurrent();
        if (hasDeadline && now() - startedAt >= deadlineMs) {
          hitDeadline = true;
          return false;
        }
        for (const upload of batch) if (!resident(upload.texture)) return true;
        runBatch(); // preserves owner guards, progress and per-root receipts
        return false;
      };
      const outcome = await timeResidencySubmission(options.cookTiming, now,
        () => submitSerial(runBatch, { urgent: options.urgent === true, isActive: needsSubmission }));
      if (outcome && outcome.contextLost) return outcome;
    } else if (renderer.userData?.spacefaceHiddenLinkWindow?.() === false) {
      // A loading batch may reach this point after reveal. Respect the
      // live device budget for each map, including this transition.
      for (const upload of batch) {
        await submitFlightUpload(renderer, upload, estimateTextureUploadBytes(upload.texture));
        if (hitDeadline) break;
      }
    } else {
      runBatch();
      if (paceQueue) await timeResidencySubmission(options.cookTiming, now, () => paceQueue());
    }
    return null;
  };
  for (let index = 0; index < count; index++) {
    assertCurrent();
    if (hasDeadline && now() - startedAt >= deadlineMs) {
      hitDeadline = true;
      break;
    }
    const texture = textures[index];
    // Video/external textures bypass three's version gate inside the upload path
    // (updateVideoTexture runs on every call; ExternalTexture refreshes __webglTexture),
    // so they always have live work and never take the residency stamp path.
    if (resident(texture)) {
      // A stamped package texture may still carry its CPU mirror: detach is deferred while
      // dedupe siblings share its payload records, so retry the release — once this texture is
      // the entry's last live user the bytes can actually leave. F3 also attempts the shared
      // release: canonical source.data leaves once EVERY live user is stamped on this renderer.
      detachBankTexture(texture, renderer);
      releaseSharedBankImageSource(texture, (user) => textureGpuResident(user, renderer), bankTextureDetachCovers);
      residentTextures += 1;
      textureProgress.update(index + 1);
      // Resident rows skip the upload path's yield — a mostly-resident
      // re-verify (recook/F9/context restore) would otherwise run the whole
      // O(N) scan atomically: detach + DOM progress write per row.
      if ((index & 255) === 255 || now() - scanStrideAt >= 2) {
        await yieldToMain();
        // Stamp AFTER the wait: the wait is a whole frame, so a stamp before it leaves the next row 16 ms over
        // the 2 ms stride and every resident row after the first yields its own frame.
        scanStrideAt = now();
      }
      continue;
    }
    if (isBankTextureDetached(texture)) {
      // A released mirror is only resident in the context that proved its upload. A fresh
      // context or invalidated version must refill the canonical package before submission.
      const receipt = await refillBankTextures([texture], { yieldToMain });
      assertBankTextureRefillReady([texture], receipt);
    }
    if (!pendingUploads.length) {
      await yieldToMain();
      if (hasDeadline && now() - startedAt >= deadlineMs) {
        hitDeadline = true;
        break;
      }
    }
    const upload = () => {
      if (typeof options.beforeSubmit === 'function') options.beforeSubmit();
      assertCurrent();
      if (hasDeadline && now() - startedAt >= deadlineMs) {
        hitDeadline = true;
        return;
      }
      // A sibling root can finish this shared texture while this unit waits for its turn.
      if (resident(texture)) {
        residentTextures += 1;
        textureProgress.update(index + 1);
        return;
      }
      const started = now();
      let success = false;
      try {
        renderer.initTexture(texture);
        assertCurrent();
        // initTexture may silently return while the image is still decoding.
        // Never release static pixels or publish a mandatory map on that basis.
        if (adoptCurrent && texture.version > 0 && !excluded(texture) && !resident(texture)) {
          throw new Error('Texture upload missing on current context: '
            + (texture.name || texture.uuid) + ' (' + textureReadinessFault(texture, renderer) + ')');
        }
        success = true;
      } finally {
        const durationMs = now() - started;
        if (options.cookTiming) options.cookTiming.syncMs += durationMs;
        const name = texture.name || texture.source?.data?.name || 'unnamed';
        const width = Number(texture.image?.width) || Number(texture.source?.data?.width) || 0;
        const height = Number(texture.image?.height) || Number(texture.source?.data?.height) || 0;
        if (success) {
          uploads.push({ name, width, height, durationMs });
          uploadVersions.set(texture, texture.version);
          // The GPU copy is proven: release the decoded CPU mirror (mipmaps/source.data) for
          // marked render-package textures. Context restore rehydrates them on demand. The same
          // stamp may complete a dedupe entry's all-resident set — attempt the shared release.
          detachBankTexture(texture, renderer);
          releaseSharedBankImageSource(texture, (user) => textureGpuResident(user, renderer), bankTextureDetachCovers);
        }
        if (!success || durationMs >= 4) {
          noteHitchTelemetryEvent('gpuTextureUpload', {
            name,
            width,
            height,
            durationMs,
            success,
          });
        }
        reportBlockingSlice(onBlockingSlice, {
          kind: 'gpuResidencyUpload',
          durationMs,
          name,
          width,
          height,
          index,
          count,
          success,
        });
        textureProgress.update(index + 1, success);
      }
    };
    upload.texture = texture;
    pendingUploads.push(upload);
    if (textureBatchBytes !== Infinity) pendingBytes += estimateTextureUploadBytes(texture);
    if (pendingUploads.length >= textureBatchCount || pendingBytes >= textureBatchBytes || index === count - 1) {
      const outcome = await flushUploads();
      if (outcome) return { ...outcome, textures: uploads.length, uploads, residentTextures };
    }
    if (hitDeadline) break;
  }
  // A batch still open when the scan ended on resident rows (or hit the deadline) runs now;
  // each upload re-checks the deadline and the residency stamp itself.
  {
    const outcome = await flushUploads();
    if (outcome) return { ...outcome, textures: uploads.length, uploads, residentTextures };
  }
  assertCurrent();
  // All queued texture submissions have settled. Geometry uses texture-free proxies, so
  // completed texture mirrors need not overlap its census, compile and buffer uploads.
  releaseTexturePhase();
  let geometryResidency, uploadDraws;
  if (hitDeadline) {
    geometryResidency = { skipped: true, reason: 'loading-deadline' };
  } else if (options.includeGeometry === false) {
    geometryResidency = { skipped: true, reason: 'geometry residency owned by exact opening admission' };
  } else {
    geometryResidency = await prepareStartupGeometryResidency(renderer, subjects, {
      ...options,
      isActive: current,
      gpuPass,
      onGeometryCensus: gpuPass ? draws => { uploadDraws = draws; } : undefined,
      yieldToMain,
      onBlockingSlice,
      paceQueue,
      now,
    });
  }
  await yieldToMain();
  assertCurrent();
  if (hitDeadline) {
    // Soft-GPU opening cook must still freeze a receipt after a bounded upload slice.
    // Mark partial, but do not skip — callers that treat skipped as "abandon cook" would
    // re-open the identity/plan hole we just closed.
    return {
      skipped: false,
      reason: 'loading-deadline-partial',
      textures: uploads.length,
      uploads,
      residentTextures,
      geometryResidency,
      partial: true,
    };
  }
  if (uploadDraws && !geometryResidency?.partial && !geometryResidency?.contextLost
      && (!geometryResidency?.skipped || geometryResidency.reason === 'no drawable geometry')) {
    for (let i = 0; i < uploadDraws.length; i++) {
      if (i && !(i % 128)) { await yieldToMain(); assertCurrent(); }
      gpuPass.noteUploaded(uploadDraws[i]);
    }
  }
  return {
    skipped: false,
    textures: textures.length,
    uploads,
    residentTextures,
    geometryResidency,
    ...(skipLeanProven ? { leanProvenSkipped } : {}),
  };
  } finally {
    // Keep exceptional exits and any payloads refilled during geometry under the original
    // final cleanup. Releasing this phase's lease again is idempotent.
    releaseTexturePhase();
  }
}

export function yieldToBrowser() {
  // Boot-shell pacing: while the intro visualizer is the picture, the cook's yields hand
  // compositor frames back before the next slice (see bootShellPacing.js). After boot the
  // wrapper is a pass-through to the plain task-queue yield below.
  return pacedBootShellYield(() => {
    if (globalThis.scheduler && typeof globalThis.scheduler.yield === 'function') {
      return globalThis.scheduler.yield();
    }
    return new Promise((resolve) => setTimeout(resolve, 0));
  });
}

/**
 * Resume from a macrotask after rAF so GPU work cannot run inside the protected display
 * callback. The resume must also land after that frame's present: a timer-priority task races
 * the compositor beat, so the default dispatches at background priority like
 * armCallbackAfterPresent — bounded, so a saturated main thread cannot starve the admission
 * chain while it waits for an idle slot that never opens.
 *
 * options.boundMs tightens the unstick arm when a caller wants degraded cadence to keep
 * draining: racing present-vs-bound means a healthy cadence always resumes post-present
 * (identical behavior), while below ~1/boundMs fps each slice stops waiting a whole
 * present for its slot. The default 48 stays the starved-rAF unstick it was written as.
 */
export function yieldToNextPresent(options = {}) {
  return new Promise((resolve) => {
    const requestFrame = typeof options.requestFrame === 'function'
      ? options.requestFrame
      : (typeof globalThis.requestAnimationFrame === 'function'
        ? globalThis.requestAnimationFrame.bind(globalThis)
        : null);
    const scheduleTask = typeof options.scheduleTask === 'function'
      ? options.scheduleTask
      : postTaskAtBackgroundPriorityBounded;
    if (requestFrame) {
      let fired = false;
      const fire = () => {
        if (fired) return;
        fired = true;
        scheduleTask(resolve);
      };
      requestFrame(fire);
      // An occluded or minimized headed window can starve rAF indefinitely; a parked admission
      // would hold its GPU work (and any scratch state) forever. Same unstick window
      // armCallbackAfterPresent documents for headless/background stalls.
      const boundMs = Number.isFinite(Number(options.boundMs))
        ? Math.max(0, Number(options.boundMs))
        : 48;
      setTimeout(fire, boundMs);
      return;
    }
    scheduleTask(resolve);
  });
}

function programCacheKeyOf(program) {
  if (!program) return '';
  return String(program.cacheKey || program.name || '');
}

/** Program cache keys Three has already acquired on this renderer, in list order. */
export function rendererProgramCacheKeys(renderer) {
  const programs = renderer && renderer.info && renderer.info.programs;
  if (!Array.isArray(programs)) return [];
  const keys = [];
  const seen = new Set();
  for (const program of programs) {
    const key = programCacheKeyOf(program);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    keys.push(key);
  }
  return keys;
}

/**
 * Keys acquired between two snapshots. This is the program count a presented
 * frame linked: Three appends to info.programs as it compiles.
 */
export function worksPresentedFrameLinkedKeys(beforeKeys, afterKeys) {
  const before = beforeKeys instanceof Set ? beforeKeys : new Set(beforeKeys || []);
  const linked = [];
  const seen = new Set();
  for (const key of afterKeys || []) {
    const value = String(key || '');
    if (!value || before.has(value) || seen.has(value)) continue;
    seen.add(value);
    linked.push(value);
  }
  linked.sort((left, right) => (left < right ? -1 : left > right ? 1 : 0));
  return linked;
}

function absorbProgramKeys(target, keys) {
  for (const key of keys || []) {
    const value = String(key || '');
    if (value) target.add(value);
  }
}

function boundMaterialProgramKey(renderer, material) {
  if (!renderer || !material || !renderer.properties
      || typeof renderer.properties.get !== 'function') return '';
  try {
    const props = renderer.properties.get(material);
    return programCacheKeyOf(props && props.currentProgram);
  } catch (_) {
    return '';
  }
}

function captureWorksObjectHome(object) {
  const parent = object && object.parent ? object.parent : null;
  return {
    object,
    parent,
    index: parent && Array.isArray(parent.children) ? parent.children.indexOf(object) : -1,
  };
}

function restoreWorksObjectHome(home) {
  const object = home && home.object;
  if (!object) return;
  const parent = home.parent;
  object.matrixWorldNeedsUpdate = true;
  if (!parent) {
    if (object.parent && typeof object.parent.remove === 'function') object.parent.remove(object);
    return;
  }
  if (object.parent !== parent && typeof parent.add === 'function') parent.add(object);
  const children = parent.children;
  if (!Array.isArray(children)) return;
  const current = children.indexOf(object);
  const index = home.index;
  if (current < 0 || index < 0 || current === index) return;
  children.splice(current, 1);
  children.splice(Math.min(index, children.length), 0, object);
}

/**
 * Link the programs the first presented Asteroid Works picture used to compile
 * inside the draw. This context is not the flight renderer, so the flight
 * opening warm never reaches it: bloom's post materials, the scene color
 * cohort, and the shadow-depth variants public compile() does not build.
 * The returned keys are the ones a later presented frame must not link again.
 */
export async function warmWorksOpeningPrograms(options = {}) {
  const renderer = options.renderer || null;
  const yieldToMain = typeof options.yieldToMain === 'function'
    ? options.yieldToMain
    : yieldToBrowser;
  // Leave the display callback before any link. The presented frame that asked
  // for this warm returns without drawing.
  await yieldToMain();
  const keys = new Set();
  const notes = [];
  const bloom = options.bloom || null;

  if (bloom && typeof bloom.prepareResources === 'function') {
    const before = rendererProgramCacheKeys(renderer);
    let prepared = null;
    try {
      prepared = await bloom.prepareResources(yieldToMain);
    } catch (_) {
      prepared = { skipped: true, reason: 'post-prepare-failed' };
    }
    if (!prepared || prepared.skipped === true) {
      notes.push(String((prepared && prepared.reason) || 'post-skipped'));
    }
    absorbProgramKeys(keys, worksPresentedFrameLinkedKeys(before, rendererProgramCacheKeys(renderer)));
    if (typeof bloom.openingProgramMaterials === 'function') {
      const materials = bloom.openingProgramMaterials() || [];
      for (const material of materials) {
        const key = boundMaterialProgramKey(renderer, material);
        if (key) keys.add(key);
      }
    }
  } else {
    notes.push('no-bloom');
  }

  if (typeof options.compileScene === 'function') {
    const before = rendererProgramCacheKeys(renderer);
    try {
      await options.compileScene();
    } catch (_) {
      notes.push('scene-compile-failed');
    }
    absorbProgramKeys(keys, worksPresentedFrameLinkedKeys(before, rendererProgramCacheKeys(renderer)));
  }

  let depth = null;
  const scene = options.scene || null;
  const camera = options.camera || null;
  const light = options.light || null;
  if (renderer && scene && camera && light) {
    let shadowLease = null;
    try {
      const collect = async (iterator) => {
        for (;;) {
          const step = iterator.next();
          if (step.done) return step.value;
          await yieldToMain();
        }
      };
      const textures = await collect(collectStartupTexturesSteps(scene));
      const geometries = await collect(collectStartupGeometriesSteps(scene, { includeEmpty: true }));
      shadowLease = await prepareShadowDepthTextureLease({ renderer,
        textures, geometries,
        state: options.state, isActive: options.isActive, yieldToMain });
      if (!shadowLease.ready) throw new Error(shadowLease.reason || 'shadow-depth-residency-unavailable');
      depth = compileShadowDepthPipelines({
        renderer,
        light,
        camera,
        subjects: [scene],
        lightingScene: scene,
        forceEnable: true,
        THREE: options.THREE || THREE,
        captureObjectHome: options.captureObjectHome || captureWorksObjectHome,
        restoreObjectHome: options.restoreObjectHome || restoreWorksObjectHome,
        stagingName: 'SF_WorksOpeningShadowDepth',
      });
    } catch (_) {
      depth = { skipped: true, reason: 'depth-compile-failed', programCacheKeys: [] };
    } finally {
      shadowLease?.release();
    }
    if (depth && Array.isArray(depth.programCacheKeys)) absorbProgramKeys(keys, depth.programCacheKeys);
    if (!depth || depth.skipped === true) {
      const reason = depth && depth.reason ? String(depth.reason) : 'depth-skipped';
      if (reason !== 'no shadow-casting subjects') notes.push(reason);
    }
  } else {
    notes.push('no-depth-rig');
    depth = { skipped: true, reason: 'no-depth-rig' };
  }

  return {
    keys: Object.freeze([...keys].sort((left, right) => (left < right ? -1 : left > right ? 1 : 0))),
    depthSkipped: !depth || depth.skipped === true,
    depthReason: depth && depth.reason ? String(depth.reason) : '',
    notes: Object.freeze(notes),
  };
}

function warmedKeySet(keys) {
  const warmed = new Set();
  absorbProgramKeys(warmed, keys);
  return warmed;
}

/**
 * One opening per works context. The first bloom.render waits until the warm
 * owns its program keys. A context loss drops the linked programs with the
 * GL context, so reset() arms the warm again.
 */
export function createWorksOpeningGate() {
  let generation = 0;
  let warmed = null;
  let pending = null;
  return {
    ready() { return warmed != null; },
    reset() {
      generation += 1;
      warmed = null;
      pending = null;
    },
    settle(keys) {
      warmed = warmedKeySet(keys);
      pending = Promise.resolve(warmed);
      return warmed;
    },
    ensure(startWarm) {
      if (warmed) return Promise.resolve(warmed);
      if (pending) return pending;
      const gen = generation;
      pending = Promise.resolve()
        .then(() => (typeof startWarm === 'function' ? startWarm() : { keys: [] }))
        .then((receipt) => {
          if (gen !== generation) return warmed;
          warmed = warmedKeySet(receipt && receipt.keys);
          return warmed;
        })
        .catch((error) => {
          if (gen === generation) pending = null;
          throw error;
        });
      return pending;
    },
    frameLinkedKeys(observedKeys) {
      if (!warmed) return worksPresentedFrameLinkedKeys([], observedKeys);
      return worksPresentedFrameLinkedKeys(warmed, observedKeys);
    },
  };
}

/**
 * Present one works frame. While the opening warm is unfinished the frame
 * does not draw, so it cannot link the cohort inside the picture.
 */
export function runWorksPresentedFrame(gate, draw) {
  if (!gate || typeof gate.ready !== 'function' || gate.ready() !== true) {
    return { drew: false, linkedKeys: [] };
  }
  const observed = typeof draw === 'function' ? draw() : [];
  const linkedKeys = typeof gate.frameLinkedKeys === 'function'
    ? gate.frameLinkedKeys(observed)
    : worksPresentedFrameLinkedKeys([], observed);
  return { drew: true, linkedKeys };
}


import { MANIFEST_PASS_OFFSCREEN, manifestCoversBody, manifestEntryIdsForBody, manifestProofLedger, manifestStrict } from './contentManifest.js';

/**
 * The lean in-flight admission decision for one body. Returns
 *   { owed: false, reason: 'proven' }      lean, and every program/buffer of the body's family
 *                                          was proven at load on this context: no compile
 *                                          slice, no residency work, draw it;
 *   { owed: true, reason: 'legacy' }       lean is off: today's path, nothing recorded;
 *   { owed: true, reason: 'no-family' }    the body's type has no manifest family (rocks in
 *                                          their own lane, beacons, ...): today's path;
 *   { owed: true, reason: 'unmanifested' } the manifest never named it: a miss (strict throws);
 *   { owed: true, reason: 'unproven' }     named, but its load warm did not prove it: a miss.
 * A miss runs today's guarded admission for that one body and wakes the residency service.
 *
 * `pass` is the program variant the flight world draws: the off-screen (linear, HDR graph)
 * variant by default, since the presented world renders through bloom's render targets. A family
 * proven only for the screen variant (the title-dwell warm compiles into the null target) is NOT
 * proven for flight. Pass MANIFEST_PASS_SCREEN when the post route draws straight to the screen.
 * `context` must be the token the feeders wrote under (precompile.manifestProofContextFor).
 */
export function leanFlightAdmission(entity, {
  lean = false, ledger = manifestProofLedger(), pass = MANIFEST_PASS_OFFSCREEN, context,
} = {}) {
  if (lean !== true) return { owed: true, reason: 'legacy' };
  const ids = manifestEntryIdsForBody(entity);
  if (ids.length === 0) return { owed: true, reason: 'no-family' };
  // The most specific named entry decides (an enemy's own hull, never a traffic hull that happens
  // to share its ship id: the silhouette makes a different program family).
  let named = null;
  for (const id of ids) {
    if (ledger.names(id)) { named = id; break; }
  }
  if (named !== null && ledger.isProven(named, context === undefined ? { pass } : { pass, context })) {
    return { owed: false, reason: 'proven', entryId: named };
  }
  if (named === null) {
    // Not in THIS run's manifest. The same coverage noteUnmanifestedFamily uses decides whether it
    // is a true gap (no manifest anywhere names it) or a family another mode names that this run
    // never proved.
    if (!manifestCoversBody(entity)) {
      if (manifestStrict()) {
        throw new Error(`[contentManifest] body family "${ids[0]}" is not in the content manifest (strict)`);
      }
      ledger.noteMiss(ids[0], 'unmanifested');
      return { owed: true, reason: 'unmanifested', entryId: ids[0] };
    }
    ledger.noteMiss(ids[0], 'unproven');
    return { owed: true, reason: 'unproven', entryId: ids[0] };
  }
  ledger.noteMiss(named, 'unproven');
  return { owed: true, reason: 'unproven', entryId: named };
}


/** Own the live sector-entry materialization while using the renderer's scene services. */
export function createSectorEnterMaterializer({
  FIRST_FLIGHT_ROCK_COOK_CAP,
  PACED_FRAME_BUDGET_MS,
  RUNTIME_MESH_BUILD_BUDGET,
  armSectorArrivalPublishRelease,
  asteroidFirstFlightCookKey,
  beginOpeningCookLedger,
  bindEnvironmentToStandardMaterials,
  bindEnvironmentToStandardMaterialsSteps,
  captureLiveSectorCookStale,
  clearEntityMeshReference,
  closeCookStepsIter,
  collectFirstFlightCookEntities,
  collectFirstFlightCookEntitiesSteps,
  collectMeshPresentationEntities,
  collectMeshPresentationEntitiesChunked,
  collectUnresidentInstancedDrawables,
  collectUnresidentInstancedDrawablesSteps,
  createSlicedYield,
  disposeObjectSteps,
  drainDeferredEnterMaterializers,
  enqueueMissingMeshBuilds,
  enqueueMissingMeshBuildsSteps,
  entityWithinPlayerRadiusScan,
  firstFlightRockCookRadiusWu,
  formatOpeningCookLedger,
  freezeOpeningGraphPublication,
  getLoadSession,
  holdAuthoredUpgradeQueueForFirstFlight,
  isEntityRenderRelevant,
  laneCommandSink,
  laneWarn,
  makeHoldExemptScanContext,
  noteLaneFault,
  notePacedFrameSpend,
  noteShadowMeshRemoved,
  pacedFrameSpend,
  postTaskAtBackgroundPriorityBounded,
  prepareStartupGpuResidency,
  promoteAsteroidFieldRock,
  queryAsteroidFieldNearestSteps,
  recordAuthoredAdmissionBlockingSlice,
  recordOpeningCookStep,
  releaseAsteroidInstancesForEntity,
  renderer,
  rendererGenerationIsActive,
  resolveWorldPresentationEntity,
  resumeAuthoredUpgradeQueueForLoadingHulls,
  runCookSyncTwin,
  scene,
  state,
  stormWarn,
  warmNearbyLedgerRows,
  warmNearbyLedgerRowsSteps,
  yieldToBrowser,
}) {
  return async (sector, enterEpoch, cookOwner) => {
      if (!rendererGenerationIsActive() || this.state !== state) {
        return { skipped: true, reason: 'sector-superseded' };
      }
      // A queued emit's evicted tail can deliver this listener's call inside a newer enter's
      // live window (pendingSlicedEmits cap force-drains the stale emit whole). The stale
      // sector object fails currentSectorId immediately; a same-sector restore only differs
      // by enterSerial — the payload's enterEpoch carries the emit's own serial, so a
      // mismatched one must bail BEFORE minting: minting would supersede the live cook and
      // this call's finally would strip the latch the live cook owns.
      const cookSectorId = String(sector && sector.id || '');
      if ((!!cookSectorId && !!state.world && !!state.world.currentSectorId
          && state.world.currentSectorId !== cookSectorId)
        || (enterEpoch != null && !!state.world
          && state.world.enterSerial !== enterEpoch)) {
        return { skipped: true, reason: 'stale-enter-superseded' };
      }
      if (state.mode !== 'flight' && state.mode !== 'paused') {
        drainDeferredEnterMaterializers(state, sector);
        return { skipped: true, reason: 'not-flight' };
      }
      if (getLoadSession(state).holds.sectorShellAdmission !== true) {
        drainDeferredEnterMaterializers(state, sector);
        return { skipped: true, reason: 'no-sector-shell' };
      }
      const yieldLiveSectorGpu = async () => {
        await new Promise((resolve) => {
          const raf = globalThis.requestAnimationFrame;
          let fired = false;
          const finish = () => {
            if (fired) return;
            fired = true;
            try {
              const gl = renderer.getContext && renderer.getContext();
              if (gl && typeof gl.flush === 'function') gl.flush();
            } catch { /* context may already be lost */ }
            // Resolving inline would resume the next leg inside this rAF/timer
            // task — post-present at background priority, bounded, like
            // composeYield's fire() (a presented frame's timer arm must not
            // land the whole next leg mid-frame).
            postTaskAtBackgroundPriorityBounded(resolve);
          };
          if (typeof raf === 'function') {
            raf(finish);
            // A starved rAF — occluded or minimized window — must not park the
            // cook until the outer budget trips; same unstick the resume lane
            // uses in armCallbackAfterPresent.
            setTimeout(finish, 48);
          } else setTimeout(finish, 16);
        });
        await yieldToBrowser();
        const gl = renderer.getContext && renderer.getContext();
        if (gl && typeof gl.isContextLost === 'function' && gl.isContextLost()) {
          throw new Error('webgl-context-lost-during-live-sector-cook');
        }
        // Same drain-ride as the opening cook — the departed-sector sweep's
        // providerYield seams inherit it through the shared yield helper.
        // Unfreeze rides too: the depart sweep's hide wave + the new sector's
        // bound restores queue re-show rows the whole cook long.
        this._drainHiddenFreezeQueue?.();
        this._drainHiddenUnfreezeQueue?.();
        this._drainFoundryEnvPending?.();
      };
      state.render.liveSectorGpuAdmission = true;
      // A second sector:enter inside a yield gap makes this cook stale: it captured S1 while
      // the world moved to S2 — the stale census's provider calls then run cleanup/mint under
      // the wrong sector (traffic._cookProvider's dedupe fails on the sector OBJECT, so its
      // _cleanup wipes S2's roster and re-mints S1 hulls into live space stamped with S2's
      // epoch). Generations plus a currentSectorId re-check at every yield bail the stale
      // cook; the newest invocation owns the shared queues, flags, and its own finally tail.
      this._liveSectorCookGeneration = (this._liveSectorCookGeneration || 0) + 1;
      const touchCensusGeneration = this._liveSectorCookGeneration;
      if (cookOwner) cookOwner.generation = this._liveSectorCookGeneration;
      const cookStale = captureLiveSectorCookStale();
      const cookSuperseded = { skipped: true, reason: 'sector-superseded', sectorId: cookSectorId || null };
      let jumpLedger = null;
      try {
        jumpLedger = beginOpeningCookLedger(state.render, 'jump');
        // Minted-stale cooks exist: a second sliced enter force-drains the first emit's
        // deferred tail after currentSectorId already flipped, so this cook can start
        // out superseded — check before the prefix pays it (pure boolean, no yield).
        if (cookStale()) return cookSuperseded;
        if (!scene.environment) this._bakeEnv({ force: true });
        if (scene.environment) {
          const jumpEnvBindYield = createSlicedYield(yieldLiveSectorGpu, {
            shouldYield: () => state.mode === 'flight' && pacedFrameSpend() >= PACED_FRAME_BUDGET_MS,
            debit: notePacedFrameSpend, debitGate: () => state.mode === 'flight',
          });
          const jumpEnvBindIter = bindEnvironmentToStandardMaterialsSteps(scene, scene.environment);
          for (;;) {
            let envStep;
            try {
              envStep = jumpEnvBindIter.next();
            } catch (driveError) {
              closeCookStepsIter(jumpEnvBindIter);
              noteLaneFault(typeof state !== 'undefined' ? state : this?.state, 'envBindSteps');
              laneWarn(typeof state !== 'undefined' ? state : this?.state, 'envBindSteps', '[render] env-bind steps drive failed; running the sync twin', driveError);
              runCookSyncTwin('env-bind', () =>
                bindEnvironmentToStandardMaterials(scene, scene.environment));
              break;
            }
            if (envStep.done) break;
            if (cookStale()) return cookSuperseded;
            await jumpEnvBindYield(false);
          }
        }
        const player = state.entities && typeof state.entities.get === 'function'
          ? state.entities.get(state.playerId)
          : null;
        if (player && player.pos && !laneCommandSink()) {
          const px = Number(player.pos.x) || 0;
          const pz = Number(player.pos.z) || 0;
          const rockCookRadius = firstFlightRockCookRadiusWu(state);
          // Ring-ascending emit instead of collect-all + O(H log H) sort (F9
          // parity): the promote consumes the stream directly so a dense field
          // no longer pays a whole in-radius collect + unsuspendable sort.
          const rockHits = [];
          const rockEmit = queryAsteroidFieldNearestSteps(state, player.pos, rockHits,
            1024, rockCookRadius);
          const seenRockKeys = new Set();
          let rockCursor = 0;
          let rockDone = false;
          let rockPromotesSinceYield = 0;
          while (!rockDone && seenRockKeys.size < FIRST_FLIGHT_ROCK_COOK_CAP) {
            try {
              if (rockEmit.next().done) rockDone = true;
            } catch (driveError) {
              // A throwing emit abandons its tail — the collected prefix is a
              // legal partial promotion set (unpromoted rocks stay instanced).
              closeCookStepsIter(rockEmit);
              stormWarn('rock-emit-drive-failed-promoting-the-collected-p', '[render] rock emit drive failed; promoting the collected prefix', driveError);
              rockDone = true;
            }
            for (; rockCursor < rockHits.length
                && seenRockKeys.size < FIRST_FLIGHT_ROCK_COOK_CAP; rockCursor += 1) {
              const rec = rockHits[rockCursor];
              const dx = rec.pos.x - px;
              const dz = rec.pos.z - pz;
              const reach = rockCookRadius + (Number(rec.radius) || 0);
              if (dx * dx + dz * dz > reach * reach) continue;
              const key = asteroidFirstFlightCookKey(rec);
              if (seenRockKeys.has(key)) continue;
              const promoted = promoteAsteroidFieldRock(state, rec.id, this._simHelpers, 'first-flight-cook');
              if (!promoted) continue;
              seenRockKeys.add(key);
              // A promote fans a synchronous entity:spawned emit to ~24 listeners —
              // pace the burst or the cook's slice clock parks for the whole tail.
              if ((++rockPromotesSinceYield % 4) === 0) {
                if (cookStale()) return cookSuperseded;
                await yieldLiveSectorGpu();
              }
            }
            if (rockDone) break;
            if (cookStale()) return cookSuperseded;
            await yieldLiveSectorGpu();
          }
        }
        // Deterministic population arm: systems that materialize bodies on sector:enter
        // (the vesper ensemble, wingmen, aftermath markers, missions, uniqueWrecks, traffic,
        // intervention, factionPresence, heistFacilities, asteroidSites, salvage, automation)
        // register here so their spawn lands inside this census rather than on listener
        // registration order or the emit slice boundary. A NON-provider enter materializer
        // is only covered when its listener registers before 'render' in
        // PRODUCTION_INIT_ORDER — render's own handler sits in the drained tail past the
        // SECTOR_ENTER_LISTENER_BUDGET slice, so anything registered later (or spawned past
        // the drain window) mounts post-census. Route new enter-time materializers through
        // sectorCookProviders instead of relying on that ordering.
        const cookProviders = this._simHelpers && this._simHelpers.sectorCookProviders;
        // Deferral FIFO (core/sectorEnterDefer.js): cook-covered materializers'
        // sector:enter listeners enqueue here instead of running their body
        // synchronously inside the emit, so the spawn cohort drains under this
        // census's slice clock. FIFO position = listener order = the exact spawn
        // order the inline emit produced. Entries whose epoch no longer matches
        // the world's serial belong to a superseded enter — drop them; that
        // enter's own emit re-enqueued a fresh cohort (the emit for THIS enter
        // minted the matching set). The provider pass after them re-runs covered
        // systems as cheap dedupe-skips, preserving provider-only order.
        if (cookStale()) return cookSuperseded;
        const deferredEnterWork = state.render
          && Array.isArray(state.render.deferredEnterMaterializers)
          ? state.render.deferredEnterMaterializers.splice(0)
          : null;
        const liveEnterEpoch = state.world && state.world.enterSerial != null
          ? state.world.enterSerial : null;
        const deferredProviders = Array.isArray(deferredEnterWork) && deferredEnterWork.length
          ? deferredEnterWork
              .filter((entry) => {
                const live = entry && typeof entry.provider === 'function'
                  && (entry.epoch == null || liveEnterEpoch == null || entry.epoch === liveEnterEpoch);
                // The splice never resumes a suspended iterator — live or dead,
                // the provider re-runs fresh. Close any held iterator so a
                // half-consumed generator can't leak or double-commit progress.
                try { if (entry && entry.iterator && typeof entry.iterator.return === 'function') entry.iterator.return(); }
                catch (returnError) {
                  try {
                    recordOpeningCookStep(state.render, 'jump.deferredEnterSplice', providerNow(),
                      'return-failed', { reason: String(returnError && returnError.message || returnError) });
                  } catch { /* ledger bookkeeping only */ }
                }
                return live;
              })
              .map((entry) => entry.provider)
          : null;
        // Each deferred entry carries the emit's own clock (core/sectorEnterDefer.js):
        // pin it on state.render._deferredEnterClock while that provider drives so
        // durable schedulers stamp the same dueAt the emit path would have.
        const deferredProviderClock = Array.isArray(deferredEnterWork)
          ? new Map(deferredEnterWork
              .filter((entry) => entry && typeof entry.provider === 'function'
                && (entry.epoch == null || liveEnterEpoch == null || entry.epoch === liveEnterEpoch))
              .map((entry) => [entry.provider, entry.clock != null ? entry.clock : null]))
          : null;
        const deferredProviderTick = Array.isArray(deferredEnterWork)
          ? new Map(deferredEnterWork
              .filter((entry) => entry && typeof entry.provider === 'function'
                && (entry.epoch == null || liveEnterEpoch == null || entry.epoch === liveEnterEpoch))
              .map((entry) => [entry.provider, entry.tick != null ? entry.tick : null]))
          : null;
        // A deferred system drains EXACTLY ONCE via its FIFO entry — its registered
        // provider twin must not re-run: the cooked-side dedupe arms on the EMIT stamps
        // (e.g. traffic's `_emittedSector`), which the deferred path never mints, so a
        // second `_viaCook` call would wipe and remint the whole cohort mid-census.
        const deferredProviderSet = deferredProviders ? new Set(deferredProviders) : null;
        const registeredOnly = (Array.isArray(cookProviders) ? cookProviders.slice() : [])
          .filter((provider) => !deferredProviderSet || !deferredProviderSet.has(provider));
        const censusProviders = deferredProviders
          ? deferredProviders.concat(registeredOnly)
          : (registeredOnly.length ? registeredOnly : null);
        // Bound the synchronous provider/teardown runs: materializing the whole
        // destination cohort (and sweeping the departed one's meshes) in one task
        // freezes the transition's own rAF-driven presentation. Hoisted above the
        // census block — the departing-sector teardown phase rides the same clock.
        const providerNow = () => (typeof performance !== 'undefined'
          && typeof performance.now === 'function' ? performance.now() : Date.now());
        let providerSliceStart = providerNow();
        // The debit gate captures the mode the slice opened under — a mid-slice
        // mode flip must not forfeit the slice's posted spend.
        let providerSliceModeArmed = state.mode === 'flight';
        // This cook runs while real flight frames present, so its slices ride the
        // shared wallet too: yield early when a sibling lane already spent the
        // frame, and post the slice's own spend on the way out.
        const providerSliceDue = () => providerNow() - providerSliceStart >= 8
          || (state.mode === 'flight' && pacedFrameSpend() >= PACED_FRAME_BUDGET_MS);
        const providerYield = async () => {
          if (providerSliceModeArmed) notePacedFrameSpend(providerNow() - providerSliceStart);
          await yieldLiveSectorGpu();
          providerSliceStart = providerNow();
          providerSliceModeArmed = state.mode === 'flight';
          if (cookStale()) return cookSuperseded;
          return null;
        };
        if (Array.isArray(censusProviders)) {
          // Iterate a snapshot: a provider whose body synchronously tears a sibling system
          // down splices the live registry and would skip the sliding element. Each provider is
          // isolated like a bus listener — a throw skips only its own cook pass (its cohort was
          // already minted at emit) instead of aborting the whole remaining census.
          for (const provider of censusProviders) {
            if (cookStale()) return cookSuperseded;
            const deferredEnterClock = deferredProviderClock
              ? deferredProviderClock.get(provider) : null;
            const deferredEnterTick = deferredProviderTick
              ? deferredProviderTick.get(provider) : null;

            const providerRender = state.render;
            const prevDeferredEnterClock = providerRender._deferredEnterClock;
            const prevDeferredEnterTick = providerRender._deferredEnterTick;
            const pinDeferredEnter = () => {
              if (deferredEnterClock != null) providerRender._deferredEnterClock = deferredEnterClock;
              if (deferredEnterTick != null) providerRender._deferredEnterTick = deferredEnterTick;
            };
            const unpinDeferredEnter = () => {
              providerRender._deferredEnterClock = prevDeferredEnterClock;
              providerRender._deferredEnterTick = prevDeferredEnterTick;
            };
            let iterator = null;
            let iteratorDone = false;
            let yieldedSuperseded = null;
            try {
              pinDeferredEnter();
              iterator = provider(sector);
              // Chunked providers return an iterator the census drives serially to completion
              // before the next provider starts (cross-provider adoption order holds), yielding
              // between atomic items on the same slice clock. The pin only covers synchronous
              // provider code — each awaited yield restores it so a yielded frame can't leak
              // the entry's emit clock to live-path callers of the pin helpers.
              if (iterator && typeof iterator.next === 'function') {
                for (;;) {
                  // Staleness is consulted per atomic item too: a continuous membership
                  // flip mid-drive must not mint into a sector the cook no longer owns.

                  if (cookStale()) break;
                  const step = iterator.next();
                  if (step.done) { iteratorDone = true; break; }
                  if (providerSliceDue()) {
                    unpinDeferredEnter();
                    let superseded = null;
                    try { superseded = await providerYield(); } finally { pinDeferredEnter(); }
                    if (superseded) { yieldedSuperseded = superseded; break; }
                  }
                }
              }
            } catch (providerError) {
              if (cookStale()) return cookSuperseded;
              try {
                recordOpeningCookStep(state.render, 'jump.sectorCookProvider', providerSliceStart,
                  'failed', { reason: String(providerError && providerError.message || providerError) });
              } catch { /* ledger bookkeeping only */ }
              if (cookStale()) return cookSuperseded;
              continue;
            } finally {

              // Close a truncated provider while its emit clock is still pinned —
              // a provider finally doing durable-clock work inside return() must see
              // the entry's own clock, not the restored outer one. A throwing
              // return() rides here instead of inside the provider try so it can't
              // be recorded as a provider failure or swallow the supersession (after
              // the last provider there is no loop-head recheck).
              if (iterator && !iteratorDone && typeof iterator.return === 'function') {
                try {
                  iterator.return();
                } catch (returnError) {
                  try {
                    recordOpeningCookStep(state.render, 'jump.sectorCookProvider', providerSliceStart,
                      'return-failed', { reason: String(returnError && returnError.message || returnError) });
                  } catch { /* ledger bookkeeping only */ }
                }
              }
              // Restore the previous pin — a suspended outer driver (another drain,
              // a superseded cook's own provider window) may still be holding one.
              // Restore lands on the captured render object, not a replacement
              // that may have been installed while this provider was suspended.
              providerRender._deferredEnterClock = prevDeferredEnterClock;
              providerRender._deferredEnterTick = prevDeferredEnterTick;
            }
            if (cookStale() || yieldedSuperseded) {
              return yieldedSuperseded || cookSuperseded;
            }
            if (providerSliceDue()) {
              const superseded = await providerYield();
              if (superseded) return superseded;
            }
          }
        }
        // The entity collect and teardown ride the SAME clock as the provider drive — a
        // fresh clock would let the last provider slice + collect + the first teardown
        // slice run ~16ms+ contiguous between GPU yields.
        if (providerSliceDue()) {
          const superseded = await providerYield();
          if (superseded) return superseded;
        }
        const firstFlightEntitiesIter = typeof collectFirstFlightCookEntitiesSteps === 'function'
          ? collectFirstFlightCookEntitiesSteps(state) : null;
        let firstFlightEntities = null;
        if (firstFlightEntitiesIter) {
          for (;;) {
            if (cookStale()) {
              if (typeof firstFlightEntitiesIter.return === 'function') { try { firstFlightEntitiesIter.return(); } catch { /* cleanup-only */ } }
              return cookSuperseded;
            }
            let censusStep;
            try {
              censusStep = firstFlightEntitiesIter.next();
            } catch (driveError) {
              closeCookStepsIter(firstFlightEntitiesIter);
              noteLaneFault(typeof state !== 'undefined' ? state : this?.state, 'firstFlightCensus');
              laneWarn(typeof state !== 'undefined' ? state : this?.state, 'firstFlightCensus', '[render] first-flight census drive failed; running the sync twin', driveError);
              firstFlightEntities = runCookSyncTwin('first-flight census',
                () => collectFirstFlightCookEntities(state), []);
              break;
            }
            if (censusStep.done) { firstFlightEntities = censusStep.value; break; }
            if (providerSliceDue()) {
              const superseded = await providerYield();
              if (superseded) return superseded;
            }
          }
        } else {
          firstFlightEntities = collectFirstFlightCookEntities(state);
        }
        // Same widening the opening census applies (PQ-210.02): the ledger mount paths —
        // dressing-resident rows and far-resident actors — produce visible bodies on arrival
        // that have no member in the entityList collect. Under the shell latch they aren't
        // render-relevant, so without this union they can't enqueue, drain, or build until
        // the latch releases + a residency poll + a sliced drain (~1.75 s of late mount
        // behind the veil). The collected presentation set through the ordinary relevance
        // policy with the shell gates bypassed answers the same question the post-release
        // reconcile does — the spatial-key-memoized grid walk the poll already pays.
        {
          const cookSeen = new Set();
          for (const entity of firstFlightEntities) {
            if (entity && entity.id != null) cookSeen.add(entity.id);
          }
          // The collect seam (journal walk + ledger scratch loops + this union walk) ran
          // ~5-12 ms atomic between GPU yields — visible inside the transition. Drive the
          // chunked twin on the provider slice clock, and keep the array LOCAL: a
          // suspended walk's out buffer spans beats, so sharing it with another
          // walk's collect would silently drop rows either side writes.
          const presentation = [];
          // The refill's corridor walk segments on the provider slice clock;
          // each memo key still commits only when its walk completes.
          if (typeof warmNearbyLedgerRowsSteps === 'function') {
            const warmIterator = warmNearbyLedgerRowsSteps(state);
            for (;;) {
              if (cookStale()) {
                if (typeof warmIterator.return === 'function') { try { warmIterator.return(); } catch { /* cleanup-only */ } }
                return cookSuperseded;
              }
              let warmStep;
              try {
                warmStep = warmIterator.next();
              } catch (driveError) {
                closeCookStepsIter(warmIterator);
                noteLaneFault(typeof state !== 'undefined' ? state : this?.state, 'warmLedgerRefill');
                laneWarn(typeof state !== 'undefined' ? state : this?.state, 'warmLedgerRefill', '[render] warm ledger refill drive failed; running the sync twin', driveError);
                runCookSyncTwin('warm ledger refill', () => warmNearbyLedgerRows(state));
                break;
              }
              if (warmStep.done) break;
              if (providerSliceDue()) {
                const superseded = await providerYield();
                if (superseded) {
                  if (typeof warmIterator.return === 'function') { try { warmIterator.return(); } catch { /* cleanup-only */ } }
                  return superseded;
                }
              }
            }
          } else {
            warmNearbyLedgerRows(state);
          }
          const jumpWidenScan = makeHoldExemptScanContext(state);
          {
            const collectIterator = collectMeshPresentationEntitiesChunked(state, presentation);
            let collectDone = false;
            try {
            for (;;) {
              if (cookStale()) {

                if (typeof collectIterator.return === 'function') { try { collectIterator.return(); } catch { /* cleanup-only */ } }
                return cookSuperseded;
              }
              let step;
              try {
                step = collectIterator.next();
              } catch (driveError) {
                collectDone = true;
                noteLaneFault(typeof state !== 'undefined' ? state : this?.state, 'presentationCollect');
                laneWarn(typeof state !== 'undefined' ? state : this?.state, 'presentationCollect', '[render] presentation collect drive failed; running the sync twin', driveError);
                runCookSyncTwin('presentation collect',
                  () => collectMeshPresentationEntities(state, presentation));
                break;
              }
              if (step.done) { collectDone = true; break; }
              if (providerSliceDue()) {
                const superseded = await providerYield();
                if (superseded) {

                  if (typeof collectIterator.return === 'function') { try { collectIterator.return(); } catch { /* cleanup-only */ } }
                  return superseded;
                }
              }
            }
            } finally {
              if (!collectDone && typeof collectIterator.return === 'function') {
                try { collectIterator.return(); } catch { /* preserve the original failure */ }
              }
            }
          }
          for (const entity of presentation) {
            if (!entity || entity.id == null || cookSeen.has(entity.id)) continue;
            // Field-rock records keep their own deliberate coverage (variant-key cook cap
            // + proximity promote + the prewarmed instanced pool); widening them here
            // would build standalone meshes the pool contract never expects.
            if (entity.type === 'asteroid') continue;
            if (!isEntityRenderRelevant(entity, state, null, { bypassShellGates: true, scan: jumpWidenScan })
                && !entityWithinPlayerRadiusScan(entity, state, jumpWidenScan.prefetchRadius, jumpWidenScan)) continue;
            cookSeen.add(entity.id);
            firstFlightEntities.push(entity);
            if (providerSliceDue()) {
              const superseded = await providerYield();
              if (superseded) return superseded;
            }
          }
          presentation.length = 0;
          // Publish the census we just built, including any retained tow,
          // before releasing the old scene. A delayed cook must stamp nothing.
          if (cookStale()) return cookSuperseded;
          getLoadSession(state).bindSectorRoster(state, cookSeen, firstFlightEntities);
        }
        // Departing a dense sector sweeps hundreds of mounted meshes through GL dispose —
        // the same brick class the build drain below slices, so it rides the same clock.
        this._meshReleaseBatchBegin?.();
        try {
          for (const [id, mesh] of this._meshes) {
            const entity = resolveWorldPresentationEntity(state, id);
            if (entity && isEntityRenderRelevant(entity, state)) continue;
            this._unbindPresentationMesh(id, mesh, true);
            releaseAsteroidInstancesForEntity(this._asteroidInstancePool, id);
            this.scene.remove(mesh);
            // Row bookkeeping before the first teardown yield — same race as
            // the leftover sweep: a suspended corpse must not stay addressable
            // for a double despawn push or an id-reissue delete.
            this._meshes.delete(id);
            this._meshesVersion += 1;
            clearEntityMeshReference(entity, mesh);
            const departMeasure = { receivers: 0 };
            const departDispose = disposeObjectSteps(mesh, departMeasure, this.state);
            let departTorn = false;
            for (;;) {
              let departDone = false;
              try {
                departDone = departDispose.next().done === true;
              } catch (error) {
                // Per-corpse catch (despawn-lane contract): flag the torn subtree
                // for remount re-arm, settle the tally via dirty recount (null),
                // and keep the depart sweep alive for the corpses behind it.
                stormWarn('depart-dispose-iterator-step-failed', '[render] depart dispose iterator step failed', error);
                if (mesh && mesh.userData) mesh.userData.sfDespawnPartialTeardown = true;
                departTorn = true;
                departDone = true;
              }
              if (departDone) break;
              if (providerSliceDue()) {
                const superseded = await providerYield();
                if (superseded) return superseded;
              }
            }
            noteShadowMeshRemoved(this, mesh, departTorn ? null : departMeasure.receivers);
            if (providerSliceDue()) {
              const superseded = await providerYield();
              if (superseded) return superseded;
            }
          }
        } finally {
          this._meshReleaseBatchEnd?.();
        }
        const providerEnqueueIter = enqueueMissingMeshBuildsSteps(
          firstFlightEntities,
          this._meshes,
          this._meshBuildQueuedIds,
          this._meshBuildQueue,
        );
        for (;;) {
          let enqueueStep;
          try {
            enqueueStep = providerEnqueueIter.next();
          } catch (driveError) {
            closeCookStepsIter(providerEnqueueIter);
            noteLaneFault(typeof state !== 'undefined' ? state : this?.state, 'meshBuildEnqueue');
            laneWarn(typeof state !== 'undefined' ? state : this?.state, 'meshBuildEnqueue', '[render] mesh-build enqueue drive failed; running the sync twin', driveError);
            runCookSyncTwin('mesh-build enqueue', () => enqueueMissingMeshBuilds(
              firstFlightEntities,
              this._meshes,
              this._meshBuildQueuedIds,
              this._meshBuildQueue,
            ));
            break;
          }
          if (enqueueStep.done) break;
          if (providerSliceDue()) {
            const superseded = await providerYield();
            if (superseded) return superseded;
          }
        }
        const jumpBuildsStarted = typeof performance !== 'undefined' && typeof performance.now === 'function'
          ? performance.now() : Date.now();
        // The whole destination cohort's procedural builds used to drain unbounded inside this
        // same task — the last un-sliced brick on the enter path, visible as a hard freeze of the
        // jump-transition visuals. Bounded slices + a frame yield between them keep the transition
        // presenting; same builds, same order. A refused late-present start is the only
        // zero-progress outcome (every call the gate admits consumes ≥1 head), and the gate's
        // own skip counter force-starts after HEAVY_ADMISSION_EVENTUAL_SKIP refusals — so the
        // loop terminates on bounded slices alone and an unbounded tail drain never runs inside
        // the veil (the veil still lifts on pipelinePrecompile, so the first live frame is
        // identical either way).
        let jumpBuilt = 0;
        while (this._meshBuildQueueHead < this._meshBuildQueue.length) {
          // Ride the provider slice clock like the legs above: a sibling-spent
          // frame yields before this pass's drain, not after it.
          if (providerSliceDue()) {
            const superseded = await providerYield();
            if (superseded) return superseded;
          }
          jumpBuilt += this._drainMeshBuildQueue(RUNTIME_MESH_BUILD_BUDGET) || 0;
          if (this._meshBuildQueueHead >= this._meshBuildQueue.length) break;
          await yieldLiveSectorGpu();
          if (cookStale()) return cookSuperseded;
        }
        recordOpeningCookStep(state.render, 'jump.meshBuilds', jumpBuildsStarted, 'resolved', {
          built: jumpBuilt,
          firstFlightEntities: firstFlightEntities.length,
        });
        // The arrival's files: the loader's prefetch started at the charge and the tunnel joined it;
        // the GPU legs below need the destination's hulls decoded, so wait for the load to settle
        // (decoded or counted failed, never a timer). The veil is the only thing that waits.
        if (cookOwner && cookOwner.loadReady) {
          try { await cookOwner.loadReady; } catch (_) { /* a failed load keeps the procedural boundary */ }
          if (cookStale()) return cookSuperseded;
        }
        // Helios leftover FX (entity:fx:77/81) is still compiling when the Ceres
        // jump shell starts. Flushing that queue then 1x1ing firstFlightRoots
        // TDR'd Intel in prepareStartupGpuResidency (headed sector-entry run70).
        resumeAuthoredUpgradeQueueForLoadingHulls(scene);
        const cook = await state.render.cookLiveSceneGpu({
          present: true,
          skipBuffers: true,
          holdLeftoverFx: true,
          yieldToMain: yieldLiveSectorGpu,
        });
        if (cookStale()) return cookSuperseded;
        // The fenced touch draw ran: the loader's readiness for this arrival epoch.
        if (cookOwner && cookOwner.sectorId && this._sectorArchetypeBank) {
          this._sectorArchetypeBank.noteTouchDraw(cookOwner.sectorId, cookOwner.enterEpoch);
        }
        await this._admitAdventureFlightStock(() => !cookStale() && getLoadSession(state).holds.sectorShellAdmission === true,
          yieldLiveSectorGpu, 'jump');
        if (cookStale()) return cookSuperseded;
        // cook.buffers stays skipped for the run70 TDR, but scene-level instance pools have no
        // per-subject admission owner: chunks published during this window would otherwise first
        // upload inside a presented post-jump bloomScene — the same brick class the opening
        // census exists to prevent. Seal only what is still unstamped: a bounded, yielded sweep
        // over instanced drawables, a fraction of the full-scene buffer pass.
        const poolSealStarted = typeof performance !== 'undefined' && typeof performance.now === 'function'
          ? performance.now() : Date.now();
        let poolSeal = null;
        try {
          let unresidentPools;
          if (typeof collectUnresidentInstancedDrawablesSteps === 'function') {
            const poolIt = collectUnresidentInstancedDrawablesSteps(scene);
            // Census checkpoints share a frame while there is CPU budget left.
            // The upload below still yields on the actual GPU admission clock.
            const pacePoolCensus = createSlicedYield(yieldLiveSectorGpu, {
              shouldYield: () => pacedFrameSpend() >= PACED_FRAME_BUDGET_MS,
              debit: notePacedFrameSpend,
              debitGate: () => state.mode === 'flight',
            });
            for (;;) {
              const poolStep = poolIt.next();
              if (poolStep.done) { unresidentPools = poolStep.value; break; }
              await pacePoolCensus();
              if (cookStale()) return cookSuperseded;
            }
          } else {
            unresidentPools = collectUnresidentInstancedDrawables(scene);
          }
          poolSeal = unresidentPools.length > 0
            ? await prepareStartupGpuResidency(renderer, unresidentPools, {
              yieldToMain: yieldLiveSectorGpu,
              includeEmpty: true,
              onBlockingSlice: recordAuthoredAdmissionBlockingSlice,
            })
            : { skipped: true, reason: 'no-unresident-instances' };
        } catch (error) {
          poolSeal = { skipped: true, reason: String(error && error.message || error) };
        }
        if (cookStale()) return cookSuperseded;
        recordOpeningCookStep(state.render, 'jump.instancePoolSeal', poolSealStarted,
          poolSeal && poolSeal.skipped === true ? 'skipped' : 'resolved', {
            reason: poolSeal && poolSeal.reason,
          });
        const leftover = { skipped: true, reason: 'jump-hold-leftover-fx' };
        return {
          skipped: false,
          liveScene: true,
          sectorId: sector && sector.id || null,
          cook,
          leftover,
        };
      } finally {
        if (this._touchDrawableCensus?.generation === touchCensusGeneration) this._touchDrawableCensus = null;
        // Entry replacement can supersede this cook without minting another generation.
        if (!cookStale()) {
        state.render.liveSectorGpuAdmission = false;
        getLoadSession(state).roster.liveSectorFirstFlightIds = null;
        holdAuthoredUpgradeQueueForFirstFlight(scene, { loading: state.mode === 'loading' });
        freezeOpeningGraphPublication(this);
        try { console.info(formatOpeningCookLedger(jumpLedger)); } catch { /* diagnostics only */ }
        // A jump stays in flight, so it explicitly re-arms the publication release.
        armSectorArrivalPublishRelease(this);
        }
      }
    };
}

export function createExactSubjectSubmitter(renderer, {
  ownerInactiveTouchError, revealSubjectWithAncestors, touchExactTargetSubject, admissionPaceYield, paceQueue,
}) {
  return (subject, isActive = null, urgent = false, menuSliced = false, programOptions) => {
    const serial = makeGpuQueueSubmitter(renderer, { scheduleTask: postTaskAtBackgroundPriorityBounded, paceQueue });
    const submit = () => {
      if (isRetiredRigidOpaqueBatch(subject)
        || (typeof isActive === 'function' && !isActive(subject))) throw ownerInactiveTouchError();
      // The pacer may wait behind another producer. Reveal only inside its synchronous
      // reservation: overlapping root/descendant jobs must never capture each other's
      // temporary visibility/count/range and restore that warm state into live flight.
      const restore = revealSubjectWithAncestors(subject);
      try { return touchExactTargetSubject(subject, programOptions); }
      finally { restore(); }
    };
    const submitOffFrame = () => serial
      ? serial(submit, { urgent: urgent === true, isActive: () => !isActive || isActive(subject) })
      : renderer.userData?.spacefaceHiddenLinkWindow?.() === false
        ? submitFlightUpload(renderer, submit)
        : Promise.resolve().then(submit);
    const pending = retryPendingExactTouch(
      () => menuSliced ? admissionPaceYield().then(submitOffFrame) : submitOffFrame(),
      { renderer, isActive: () => !isRetiredRigidOpaqueBatch(subject) && (!isActive || isActive(subject)) },
    );
    return Promise.resolve(pending).then((result) => {
      // The serial queue can reject a stale owner before running submit. Convert its tagged
      // skip into the same cancellation used by the exact callback so awaited admission owners
      // never mistake an inactive target for a successful exact draw.
      if (isRetiredRigidOpaqueBatch(subject)
        || (result && result.skipped === true && result.reason === 'owner-inactive')) {
        throw ownerInactiveTouchError();
      }
      return result;
    });
  };
}
