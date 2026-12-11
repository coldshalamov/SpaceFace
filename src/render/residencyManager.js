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

import {
  FORCED_FRAME_BUDGET_MS, PACED_FRAME_BUDGET_MS,
  forcedFrameSpend, noteForcedFrameSpend, notePacedFrameSpend, pacedFrameSpend,
} from '../core/pacedSlice.js';

/**
 * What a loader leg may spend of the one frame, by how soon the player needs its result.
 *  - BLOCKING: the veil is up and the player waits; the per-turn allowance is unbounded (each leg
 *    still yields after every file and keeps its own slice cap), but the spend is still debited so
 *    non-veiled lanes see it.
 *  - GLASS: needed inside the first seconds of sight; the forced wallet's allowance.
 *  - RUNWAY: a jump charge, crossing, recovery or mission destination; the paced wallet.
 *  - BACKGROUND: everything else; the paced wallet.
 */
export const DEADLINE_CLASS = Object.freeze({ BLOCKING: 'BLOCKING', GLASS: 'GLASS', RUNWAY: 'RUNWAY', BACKGROUND: 'BACKGROUND' });
const DEADLINE_RANK = Object.freeze({ BACKGROUND: 0, RUNWAY: 1, GLASS: 2, BLOCKING: 3 });

/**
 * The one frame wallet every loader leg reads. The ledger itself is the leaf in core/pacedSlice.js
 * (the event bus and the title read it and may not import render); this decides how much of it each
 * deadline class may spend. The four ledger functions are injectable so a test uses a fake ledger.
 * A lane that gets 0 still does its minimum item, so nothing starves and nothing waits for a frame
 * it cannot get.
 */
export function createFrameWallet({
  paced = pacedFrameSpend, forced = forcedFrameSpend,
  notePaced = notePacedFrameSpend, noteForced = noteForcedFrameSpend,
} = {}) {
  return {
    allowanceMs(deadlineClass) {
      if (deadlineClass === DEADLINE_CLASS.BLOCKING) return Infinity;
      if (deadlineClass === DEADLINE_CLASS.GLASS) return Math.max(0, FORCED_FRAME_BUDGET_MS - forced());
      return Math.max(0, PACED_FRAME_BUDGET_MS - paced());
    },
    spend(ms, deadlineClass) {
      if (deadlineClass === DEADLINE_CLASS.GLASS) noteForced(ms);
      else notePaced(ms);
    },
  };
}

/**
 * Lifecycle of one resource key (a lowercase file ref). Only REQUESTED and DECODED (and FAILED) are
 * written per file key today: GPU_RESIDENT and LINKED are legal states whose writer arrives with the
 * follow-up that merges assetResidency, so no gate may wait for them (a gate on a state nobody
 * writes is a veil freeze).
 */
export const RESOURCE_STATE = Object.freeze({
  REQUESTED: 'REQUESTED', DECODED: 'DECODED', GPU_RESIDENT: 'GPU_RESIDENT', LINKED: 'LINKED', FAILED: 'FAILED',
});
const STATE_RANK = Object.freeze({ REQUESTED: 1, DECODED: 2, GPU_RESIDENT: 3, LINKED: 4 });
const DEFAULT_PLAN_FILE_BYTES = 1.3 * 1024 * 1024;

/**
 * The one table of resource lifecycle states, and the Plans (a key set with a deadline class, made
 * from a manifest level stack, never from a live scan) that ask whether a load is finished.
 *
 * The table owns exactly what nothing else has: the lifecycle state per key and Plan membership.
 * Owners and bytes are read through the injected `registry` port ({ ownerCount, bytes, has }) over
 * assetResidency, never copied, so there is one refcount. A row never carries owners or bytes.
 *
 * R27: `gate` is a read; nothing here releases a key because a Plan was cancelled (a cancelled Plan
 * drops its claims, the keys it finished stay cached and evictable); a FAILED key never holds a
 * gate.
 */
export function createResidencyPlanTable({ registry = null, fileBytesEstimate = DEFAULT_PLAN_FILE_BYTES } = {}) {
  const rows = new Map(); // key -> { state }
  const plans = new Set();
  const keysBySector = new Map(); // sectorId -> Set<key> (what the sector's loads and casts decoded)
  let planMisses = 0;
  const norm = (key) => String(key || '').toLowerCase();
  const rank = (state) => STATE_RANK[state] || 0;

  function stateOf(key) { return rows.get(norm(key))?.state || null; }
  function isResident(key) { return rank(stateOf(key)) >= STATE_RANK.DECODED; }

  function notePlanKey(key, state, { sectorId = null } = {}) {
    const k = norm(key);
    if (!k || !(state in RESOURCE_STATE)) return false;
    const row = rows.get(k);
    if (!row) rows.set(k, { state });
    else if (row.state === RESOURCE_STATE.FAILED) row.state = state; // a retry may start again
    else if (state === RESOURCE_STATE.FAILED) { if (rank(row.state) < STATE_RANK.DECODED) row.state = state; }
    else if (rank(state) > rank(row.state)) row.state = state; // never backward
    if (sectorId && rank(rows.get(k).state) >= STATE_RANK.DECODED) {
      const sid = String(sectorId);
      if (!keysBySector.has(sid)) keysBySector.set(sid, new Set());
      keysBySector.get(sid).add(k);
    }
    return true;
  }

  /** Eviction is the only way a row leaves. */
  function noteEvicted(key) {
    const k = norm(key);
    rows.delete(k);
    for (const set of keysBySector.values()) set.delete(k);
  }

  function createPlan({ id, keys, deadlineClass = DEADLINE_CLASS.BACKGROUND, owner = null, until = RESOURCE_STATE.DECODED, sectorId = null } = {}) {
    const plan = {
      id: String(id || ''),
      keys: Object.freeze([...new Set([...(keys || [])].map(norm).filter(Boolean))]),
      deadlineClass: DEADLINE_RANK[deadlineClass] === undefined ? DEADLINE_CLASS.BACKGROUND : deadlineClass,
      owner,
      until,
      sectorId: sectorId == null ? null : String(sectorId),
      cancelled: false,
    };
    plans.add(plan);
    return plan;
  }

  /** A Plan's class only ever rises while it is live. */
  function promotePlan(plan, deadlineClass) {
    if (!plan || plan.cancelled || DEADLINE_RANK[deadlineClass] === undefined) return plan?.deadlineClass ?? null;
    if (DEADLINE_RANK[deadlineClass] > DEADLINE_RANK[plan.deadlineClass]) plan.deadlineClass = deadlineClass;
    return plan.deadlineClass;
  }

  /** The loader's own step back when the lease that raised a Plan goes while files are still pending. */
  function demotePlan(plan, deadlineClass) {
    if (!plan || plan.cancelled || DEADLINE_RANK[deadlineClass] === undefined) return plan?.deadlineClass ?? null;
    if (DEADLINE_RANK[deadlineClass] < DEADLINE_RANK[plan.deadlineClass]) plan.deadlineClass = deadlineClass;
    return plan.deadlineClass;
  }

  function keyDone(plan, key) {
    const state = stateOf(key);
    return state === RESOURCE_STATE.FAILED || rank(state) >= rank(plan.until);
  }

  /** { open, pending, failed }: a gate only ever blocks a BLOCKING plan, and only for keys the manifest names. */
  function gate(plan) {
    let pending = 0;
    let failed = 0;
    for (const key of plan.keys) {
      const state = stateOf(key);
      if (state === RESOURCE_STATE.FAILED) failed += 1;
      else if (rank(state) < rank(plan.until)) pending += 1;
    }
    return { open: pending === 0 || plan.deadlineClass !== DEADLINE_CLASS.BLOCKING, complete: pending === 0, pending, failed };
  }

  /** A key's planned cost is fixed the first time a Plan prices it, so progress never goes backward. */
  function costOf(plan, key) {
    if (!plan.costs) plan.costs = new Map();
    let cost = plan.costs.get(key);
    if (cost === undefined) {
      const registryBytes = registry && typeof registry.bytes === 'function' && isResident(key) ? Number(registry.bytes(key)) : 0;
      const estimate = typeof fileBytesEstimate === 'function' ? Number(fileBytesEstimate(key)) : fileBytesEstimate;
      cost = Number.isFinite(registryBytes) && registryBytes > 0 ? registryBytes : (Number.isFinite(estimate) && estimate > 0 ? estimate : 1);
      plan.costs.set(key, cost);
    }
    return cost;
  }

  /** Finished cost over planned cost, 0..1: a 40 MB hull moves it more than a lamp. */
  function progress(plan) {
    let total = 0;
    let done = 0;
    for (const key of plan.keys) {
      const cost = costOf(plan, key);
      total += cost;
      if (keyDone(plan, key)) done += cost;
    }
    return total > 0 ? Math.min(1, done / total) : 1;
  }

  /** The Plan drops its claims and nothing else: finished keys stay cached and evictable. */
  function cancelPlan(plan) {
    if (!plan) return false;
    plan.cancelled = true;
    return plans.delete(plan);
  }

  function ownerCount(key) {
    return registry && typeof registry.ownerCount === 'function' ? registry.ownerCount(norm(key)) : 0;
  }

  function snapshot() {
    const byState = {};
    for (const row of rows.values()) byState[row.state] = (byState[row.state] || 0) + 1;
    return {
      rows: rows.size,
      byState,
      planMisses,
      plans: [...plans].map((plan) => ({ id: plan.id, deadlineClass: plan.deadlineClass, progress: progress(plan), ...gate(plan) })),
    };
  }

  return {
    createPlan, promotePlan, demotePlan, cancelPlan, gate, progress, snapshot,
    notePlanKey, noteEvicted, isResident, stateOf, ownerCount,
    has: (key) => rows.has(norm(key)),
    residentCount() { let n = 0; for (const row of rows.values()) if (rank(row.state) >= STATE_RANK.DECODED) n += 1; return n; },
    trackedSectors: () => keysBySector.size,
    sectorResident(sectorId) {
      const set = keysBySector.get(String(sectorId));
      return !!set && set.size > 0;
    },
    noteMiss() { planMisses += 1; return planMisses; },
    get planMisses() { return planMisses; },
  };
}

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
  if (manifestMiss === true || worldStreams === true || managerOwesWork === true) return true;
  const since = Number(sinceLastRunMs);
  return !(since < (Number(heartbeatMs) || LEAN_RESIDENCY_HEARTBEAT_MS));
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
    node.__sfLeanProven = null;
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

function materialTextureRoster(material) {
  if (!material || material.isMaterial !== true) return EMPTY_ROSTER;
  const cached = slotLists.get(material);
  if (cached && cached.version === material.version) return cached;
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
  const roster = { version: material.version, slots, firstSlots };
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
      const materials = Array.isArray(object.material)
        ? object.material
        : (object.material ? [object.material] : []);
      for (const material of materials) {
        if (!material || material.isMeshStandardMaterial !== true) continue;
        if (material.envMap === envMap) continue;
        material.envMap = envMap;
        material.needsUpdate = true;
        count += 1;
      }
    }
    sinceYield += 1;
    if (sinceYield >= every) {
      sinceYield = 0;
      yield;
    }
  }
  return count;
}

function isLiveFirstFlightEffect(object) {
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
  if (name === 'SF_QuarksEmittersRoot' || name === 'SF_QuarksBatchedRenderer') return true;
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
  const roots = [];
  const seen = new Set();
  if (!scene) return roots;
  const visit = (object) => {
    if (!object || seen.has(object)) return;
    seen.add(object);
    if (object.userData && (
      object.userData.spacefaceInstancePool === true
      || object.userData.asteroidInstancePool === true
    )) {
      roots.push(object);
    }
  };
  visit(scene);
  if (typeof scene.traverse === 'function') scene.traverse(visit);
  return roots;
}

/** Chunked twin — same pool-root set via an explicit stack, yielding per slice. */
export function* collectInstancePoolCompileRootsSteps(scene, nodesPerSlice = 256) {
  const roots = [];
  const seen = new Set();
  if (!scene) return roots;
  const every = Math.max(1, Math.floor(Number(nodesPerSlice) || 1));
  const stack = [scene];
  let sinceYield = 0;
  while (stack.length > 0) {
    const object = stack.pop();
    if (object && !seen.has(object)) {
      seen.add(object);
      if (object.userData && (
        object.userData.spacefaceInstancePool === true
        || object.userData.asteroidInstancePool === true
      )) {
        roots.push(object);
      }
    }
    const children = object && object.children;
    if (children) {
      for (let i = children.length - 1; i >= 0; i -= 1) stack.push(children[i]);
    }
    sinceYield += 1;
    if (sinceYield >= every) {
      sinceYield = 0;
      yield;
    }
  }
  return roots;
}

/** Instance-pool roots + every compile subject in ONE scene walk — the cook
 * used to pay two full traverses (pool scan + subject collect) back to back. */
export function collectInstancePoolCompileRootsAndSubjects(scene) {
  const roots = [];
  const subjects = [];
  const seen = new Set();
  if (!scene) return { roots, subjects };
  const visit = (object) => {
    if (!object || seen.has(object)) return;
    seen.add(object);
    if (object.userData && (
      object.userData.spacefaceInstancePool === true
      || object.userData.asteroidInstancePool === true
    )) {
      roots.push(object);
    }
    if (object.isMesh || object.isSkinnedMesh || object.isInstancedMesh
      || object.isPoints || object.isLine || object.isSprite) {
      subjects.push(object);
    }
  };
  visit(scene);
  if (typeof scene.traverse === 'function') scene.traverse(visit);
  return { roots, subjects };
}

/** Chunked twin of collectInstancePoolCompileRootsAndSubjects: an iterative
 * pre-order walk whose node order matches Object3D.traverse exactly (node, then
 * children in order), yielding every `nodesPerSlice` visited nodes so the cook
 * can drive the walk under its own slice clock instead of paying the whole
 * ~21k-node traverse in one atomic block. Returns the same {roots, subjects}. */
export function* collectInstancePoolCompileRootsAndSubjectsSteps(scene, nodesPerSlice = 256) {
  const roots = [];
  const subjects = [];
  const seen = new Set();
  if (!scene) return { roots, subjects };
  const every = Math.max(1, Math.floor(Number(nodesPerSlice) || 1));
  const stack = [scene];
  let sinceYield = 0;
  while (stack.length > 0) {
    const object = stack.pop();
    if (object && !seen.has(object)) {
      seen.add(object);
      if (object.userData && (
        object.userData.spacefaceInstancePool === true
        || object.userData.asteroidInstancePool === true
      )) {
        roots.push(object);
      }
      if (object.isMesh || object.isSkinnedMesh || object.isInstancedMesh
        || object.isPoints || object.isLine || object.isSprite) {
        subjects.push(object);
      }
    }
    const children = object && object.children;
    if (children) {
      for (let i = children.length - 1; i >= 0; i -= 1) stack.push(children[i]);
    }
    sinceYield += 1;
    if (sinceYield >= every) {
      sinceYield = 0;
      yield;
    }
  }
  return { roots, subjects };
}


// Three's public compile() prepares surface programs, not WebGLShadowMap depth/distance
// variants. Admission must run the exact casters through the real shadow pass or the first
// bloomScene draw still links a depth program (~460 ms on Intel/ANGLE without parallel compile).
import { revealSubjectForCompile } from './compilePresentSlice.js';
import { isRetiredRigidOpaqueBatch } from './rigidOpaqueBatch.js';
import {
  assertPackageTextureRefillReady,
  assertPackageGeometryRefillReady,
  detachedGeometryUploadPending,
  detachedTextureUploadPending,
  rehydrateDetachedTextures,
  rehydrateDetachedGeometries,
  retainPackageGeometryCpu,
  retainPresentedTextureLeases,
} from './packageCpuDetach.js';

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
    const pending = textures.filter((texture) => detachedTextureUploadPending(
      texture, renderer.properties));
    if (pending.length > 0) {
      const receipt = await rehydrateDetachedTextures(pending, {
        yieldToMain: typeof options.yieldToMain === 'function' ? options.yieldToMain : undefined,
      });
      if (!isCurrent()) {
        releaseOnce();
        return stale('shadow-depth-context-changed-during-texture-refill');
      }
      assertPackageTextureRefillReady(pending, receipt);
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
function usableShadowSubject(object) {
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
  const ud = mesh.userData || {};
  if (ud.spacefaceNoShadow === true
    || ud.sharedContactShadow === true
    || ud.authoredReadableFallbackLayer === true) return true;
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
    const ud = object.userData || {};
    if (ud.spacefaceNoShadow === true
      || ud.sharedContactShadow === true
      || ud.authoredReadableFallbackLayer === true) return;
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
export function* collectPotentialShadowCastSubjectsSteps(roots, nodeBudget = null, yieldEvery = 512) {
  const list = Array.isArray(roots) ? roots : [roots];
  const casting = [];
  const seen = new Set();
  const every = Math.max(1, Math.floor(Number(yieldEvery) || 1));
  let visited = 0;
  for (const root of list) {
    if (!root) continue;
    const stack = [root];
    while (stack.length > 0) {
      const object = stack.pop();
      if (nodeBudget && (nodeBudget.remaining -= 1) < 0) throw _walkBudgetAbort;
      // Only drawable identities enter seen. Keep their dedupe across overlapping
      // roots and reparenting between slices without querying the set for groups.
      if (object && (object.isMesh === true || object.isSkinnedMesh === true || object.isInstancedMesh === true)
          && !seen.has(object)) {
        seen.add(object);
        if (!('geometry' in object && object.geometry == null)) {
          const ud = object.userData;
          if (!(ud?.spacefaceNoShadow === true
            || ud?.sharedContactShadow === true
            || ud?.authoredReadableFallbackLayer === true)) {
            const material = object.material;
            const canCast = Array.isArray(material) ? material.some(materialCanCastShadow) : materialCanCastShadow(material);
            if (canCast) casting.push(object);
          }
        }
      }
      const children = object && object.children;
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
export function collectUnstagedShadowCasters(renderer, subjects, lightingScene, lightSigOverride = undefined, nodeBudget = null) {
  let casting;
  try {
    casting = collectPotentialShadowCastSubjects(subjects, nodeBudget);
  } catch (error) {
    if (error === _walkBudgetAbort) return UNSTAGED_COLLECT_OVER_COVER;
    throw error;
  }
  if (casting === UNSTAGED_COLLECT_OVER_COVER) return UNSTAGED_COLLECT_OVER_COVER;
  if (casting.length === 0) return [];
  const staged = _stagedDepthSignatures.get(renderer);
  if (!staged || staged.size === 0) return casting;
  const lightSig = typeof lightSigOverride === 'string' ? lightSigOverride : lightCensusSignature(lightingScene);
  const unstaged = [];
  for (const caster of casting) {
    const signatures = casterDepthSignatures(caster, lightSig);
    if (signatures.length === 0) continue;
    if (signatures.some((signature) => !staged.has(signature))) unstaged.push(caster);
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
export function* collectUnstagedShadowCastersBulkSteps(roots, pendingSet, renderer, lightSig, nodeBudget = null, yieldEvery = 512) {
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
  const staged = _stagedDepthSignatures.get(renderer);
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
          const ud = object.userData || {};
          if (!(ud.spacefaceNoShadow === true
            || ud.sharedContactShadow === true
            || ud.authoredReadableFallbackLayer === true)) {
            const materials = Array.isArray(object.material) ? object.material : [object.material];
            if (materials.some(materialCanCastShadow)) {
              let unstagedMesh = false;
              if (!staged || staged.size === 0) {
                unstagedMesh = true;
              } else {
                const signatures = casterDepthSignatures(object, lightSig);
                unstagedMesh = signatures.length > 0
                  && signatures.some((signature) => !staged.has(signature));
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
  let staged = _stagedDepthSignatures.get(renderer);
  if (!staged) {
    staged = new Set();
    _stagedDepthSignatures.set(renderer, staged);
  }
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
  // Session amortization: consecutive drives under an unchanged census share
  // the staging scene + cloned light set + warmed render state — each leg
  // slices its casters instead of re-paying mint + census render + restore per
  // drive. Signature or census-epoch drift closes and re-mints.
  if (heldSession && (heldSession.sig !== markLightSig
      || heldSession.epoch !== shadowCensusEpoch()
      || heldSession.light !== light)) {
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
    heldSession = { session, sig: markLightSig, epoch: shadowCensusEpoch(), light };
    _depthStageSessions.set(renderer, heldSession);
  }
  let sliced;
  if (options.syncDrive === true || typeof heldSession.session.sliceSteps !== 'function') {
    sliced = heldSession.session.slice(casting, { forceEnable });
  } else {
    // Sub-batched slices: each ≤32-caster pass restores live state before the
    // yield, so a suspended drive never holds reparented casters or forced
    // castShadow flags — and a census drift between passes aborts cleanly.
    sliced = yield* heldSession.session.sliceSteps(casting, { forceEnable, stale: censusStale });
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
  return {
    skipped: false,
    subjects: sliced.subjects ?? casting.length,
    programCacheKeys: sliced.programCacheKeys || [],
    programBindingFailures: sliced.programBindingFailures || [],
    // Diagnostic: which named instanced families actually drew in the staged pass — a NOVEL
    // link on a listed name proves the program key drifted, an absent name proves it never drew.
    stagedNames: sliced.stagedNames || [],
    stagedKeys: sliced.stagedKeys || [],
    // Offered casters that actually drew in the staged ortho (null when the
    // draw couldn't be witnessed) — the caller mints drawability evidence.
    drawn: sliced.drawn || null,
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
      casting = casting.filter(usableShadowSubject);
      if (casting.length === 0) return { skipped: false, subjects: 0, drawn: [] };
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
