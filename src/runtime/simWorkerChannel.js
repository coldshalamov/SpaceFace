// One page host owns the early worker, its adopted lane and any replacement.
import { runtimeAssetUrl, freshWorkerUrl, runtimeWorkerUrl } from '../core/runtimeWorkerUrls.js';
import { compilePhysicsAsset, PHYSICS_ASSETS, PHYSICS_BUILD } from '../core/physicsModules.js';
import { writeBootMark } from '../core/loadSession.js';
import { stageRunProjection } from '../sim/runtime/simReadModel.js';
import { createRenderTable } from '../core/renderTable.js';
import { createSimEventRingBuffer } from '../core/simEventRing.js';

// Pre-boot queue room for prepare + init + a shutdown that races boot.
export const SIM_WORKER_PRE_BOOT_QUEUE_CAP = 3;

// Resolve against the page's release, never a worker or split chunk directory.
// Each URL and digest owns one compile promise across title, Retry and later runs.
export async function compilePhysicsModules({
  production = typeof __SPACEFACE_PRODUCTION__ !== 'undefined' && __SPACEFACE_PRODUCTION__ === true,
  moduleUrl = import.meta.url, documentBase, releaseBase,
} = {}) {
  const compile = asset => compilePhysicsAsset(asset, runtimeAssetUrl(
    production ? asset.destination : asset.source, moduleUrl, { production, documentBase, releaseBase },
  ));
  const [rapier, crowd] = await Promise.all([compile(PHYSICS_ASSETS.rapier), compile(PHYSICS_ASSETS.crowd)]);
  return { build: PHYSICS_BUILD, rapier, crowd };
}

// ---- init at title (fh2 …07) --------------------------------------------------------
// The whole init payload is built here at spawn, while the title is still up:
// the shared tables and progress word are plain allocations, the player profile,
// racing records, census and 47-A contract load in parallel. None of it needs the game graph
// (registry, systems, renderer) — every import above is a leaf allocation
// module both realms already load. createSimLaneRuntime adopts these parts
// (channel.simInitParts) instead of allocating them at bootBody time, and a
// lane built on a channel without a frame-zero init (injected test channels)
// asks this module to build the same parts and payload on the lane path.
// Settings ride a snapshot taken at spawn; an edit after init reaches the
// worker through the existing title-edit replay (titleEntry) and the lane's
// settings:changed forward, so there is no second settings path.

/**
 * Allocate the shared tables, event ring, progress word and pose port init ships.
 * Fixtures call this with the production defaults (or explicit table/ring
 * capacities for a deterministic small case); only the production channel
 * asks for the separate picture/liveness port, so a fixture never mints one.
 */
export function buildSimInitParts({
  sab = false, extendedFlightTiming = false, withPoseChannel = false,
  renderTableCapacity, eventRingCapacity,
} = {}) {
  // A private copy cannot cross the worker boundary. On hosted pages the
  // compact transfer and durable message paths need neither table nor ring.
  const canShare = typeof SharedArrayBuffer === 'function' && globalThis.crossOriginIsolated !== false;
  const renderTableDescriptor = canShare ? createRenderTable({ capacity: renderTableCapacity }) : null;
  const leanRingBuffer = canShare
    ? createSimEventRingBuffer({ shared: true, capacity: eventRingCapacity }) : null;
  const progressWord = sab && canShare
    ? new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT)) : null;
  const poseChannel = withPoseChannel === true && typeof MessageChannel === 'function'
    ? new MessageChannel() : null;
  return {
    renderTableDescriptor,
    leanRingBuffer,
    leanRingShared: canShare && leanRingBuffer instanceof SharedArrayBuffer,
    // Render-table/lean diagnostics on the lane read these back off the parts.
    progressWord,
    poseChannel,
    extendedFlightTiming: extendedFlightTiming === true,
  };
}

function cloneInitSettings(settings) {
  if (!settings || typeof settings !== 'object') return {};
  try { return structuredClone(settings); }
  catch (_) {
    try { return JSON.parse(JSON.stringify(settings)); }
    catch (_) { return { ...settings }; }
  }
}

function simInitSystemProfile() {
  try {
    return typeof globalThis !== 'undefined' && globalThis.location
      ? (new URLSearchParams(globalThis.location.search).get('simProfile') === '1'
        || ((typeof __SPACEFACE_DEV__ === 'undefined' || __SPACEFACE_DEV__) && typeof localStorage !== 'undefined' && localStorage.getItem('sf.simProfile') === '1'))
      : false;
  } catch (_) { return false; }
}

function simInitDiagnostics() {
  try { return typeof __SPACEFACE_DEV__ === 'undefined' || !!__SPACEFACE_DEV__; }
  catch (_) { return true; }
}

/**
 * Assemble the one init payload from allocated parts plus the spawn-time
 * fields. The field set mirrors the payload simLaneMain used to build at
 * bootBody time; `sab` (the resolved SAB flag, possibly undefined on test
 * lanes) only picks the combat-draw transport label.
 */
export function buildSimInitPayload({
  parts, seq, generation = 0, admissionGeneration = 0,
  profile = 'production', clockMode = 'worker-local', door = null,
  timeScale = 0, timeEffectsSnapshot = null, seed = 1, settings = {},
  initialRacingStorage = {},
  domainMirroring = null, viewport = null, shipInputSnapshots = false,
  scenarioContract = null, scenarioContractPath = null, scenarioContractHash = null,
  census = null,
  sab = false, systemProfile = null,
} = {}) {
  return {
    kind: 'init',
    seq,
    generation,
    admissionGeneration,
    ...(door == null ? {} : { door }),
    profile,
    clockMode,
    timeScale: Number.isFinite(timeScale) ? timeScale : 0,
    timeEffectsSnapshot: timeEffectsSnapshot ?? null,
    seed: (Number(seed) >>> 0) || 1,
    settings: cloneInitSettings(settings),
    initialRacingStorage,
    domainMirroring: domainMirroring ?? null,
    bridgeAll: true,
    shipInputSnapshots: shipInputSnapshots === true,
    tacticalAI: true,
    viewport: viewport ?? {
      w: (typeof window !== 'undefined' && window && Number.isFinite(window.innerWidth)) ? window.innerWidth : 0,
      h: (typeof window !== 'undefined' && window && Number.isFinite(window.innerHeight)) ? window.innerHeight : 0,
    },
    scenarioContract: scenarioContract ?? null,
    scenarioContractPath: scenarioContractPath ?? null,
    scenarioContractHash: scenarioContractHash ?? null,
    modelTruthCensusBytes: census?.bytes ?? null,
    modelTruthCensusDigest: census?.digest ?? null,
    progressWord: parts?.progressWord ?? null,
    ...(parts?.renderTableDescriptor ? { renderTable: parts.renderTableDescriptor } : {}),
    ...(clockMode === 'worker-local'
      ? { eventRing: parts?.leanRingShared ? parts.leanRingBuffer : { spillOnly: true } } : {}),
    combatDrawTransport: clockMode === 'worker-local'
      ? (parts?.renderTableDescriptor && sab !== false ? 'shared' : 'transfer') : null,
    ...(parts?.poseChannel ? { posePort: parts.poseChannel.port2 } : {}),
    ...(parts?.extendedFlightTiming === true ? { extendedFlightTiming: true } : {}),
    systemProfile: systemProfile ?? simInitSystemProfile(),
    simDiagnostics: simInitDiagnostics(),
  };
}

/** Only ports transfer ownership. The census remains shared across worker lifetimes. */
export function simInitTransferList(parts) {
  return parts?.poseChannel ? [parts.poseChannel.port2] : [];
}

/**
 * Render-table expansion handshake (main side). The worker holds its accepted
 * frame on essential overflow and asks, single-flight, for a larger PRIVATE
 * candidate descriptor sized to its saved occupancy + cooked maxima. This
 * coordinator owns that one pending generation:
 *  - `request` validates the tag (incarnation + attemptId) and a fresh
 *    generation, allocates the candidate BEFORE activation (shared mode: the
 *    descriptor; transfer mode: `allocate` returns null and the worker builds
 *    its own private table from the receipt's sizes), and answers a tagged
 *    ready receipt — or a tagged failure receipt when allocation throws, in
 *    which case the former frame stays active and untouched.
 *  - `acceptCandidate` / `activate` / `fail` accept ONLY the pending
 *    generation with the current tag. A receipt from a wrong incarnation,
 *    attempt, or generation is stale: counted and refused, pending intact.
 * Exactly one candidate exists at a time; there is no queue.
 */
export function createRenderTableExpansionCoordinator({ tag, allocate }) {
  let pending = null;
  let lastGeneration = -1;
  const stats = { requests: 0, duplicates: 0, superseded: 0, staleReceipts: 0, failures: 0, activations: 0 };
  const currentTag = () => {
    try { return tag() ?? {}; } catch { return {}; }
  };
  const matches = (msg) => {
    const t = currentTag();
    return !!msg && msg.incarnation === t.incarnation && msg.attemptId === t.attemptId;
  };
  const receipt = (kind, generation, extra = {}) => {
    const t = currentTag();
    return { kind, generation, incarnation: t.incarnation, attemptId: t.attemptId, ...extra };
  };
  const sizesOf = (msg) => {
    const need = msg?.needed ?? {};
    const positive = (value, fallback) => Number.isSafeInteger(value) && value > 0 ? value : fallback;
    return {
      rows: positive(need.rows, 1), beams: positive(need.beams, 1),
      tether: positive(need.tether, 1), projectiles: positive(need.projectiles, 1),
    };
  };
  return {
    request(msg) {
      if (!matches(msg) || !Number.isSafeInteger(msg.generation) || msg.generation < 0
        || msg.generation <= lastGeneration) {
        stats.staleReceipts++;
        return null;
      }
      if (pending) {
        // A strictly newer generation proves the worker already resolved the old
        // pending generation on its side (its terminal receipt was lost): the
        // orphaned pending entry is superseded, never a wedge. Same-or-older
        // generations stay duplicate refusals, and every receipt still validates
        // the exact pending generation.
        if (msg.generation > pending.generation) { stats.superseded++; pending = null; }
        else { stats.duplicates++; return null; }
      }
      lastGeneration = msg.generation;
      stats.requests++;
      const needed = sizesOf(msg);
      let descriptor = null;
      try {
        descriptor = allocate(needed) ?? null;
      } catch (error) {
        stats.failures++;
        return receipt('renderTableExpansionFailed', msg.generation,
          { needed, error: String(error?.message || error) });
      }
      pending = { generation: msg.generation, needed, descriptor, acked: false };
      return receipt('renderTableExpansionReady', msg.generation, {
        needed, ...(descriptor?.buffer ? { descriptor } : {}),
      });
    },
    acceptCandidate(msg) {
      if (!pending || !matches(msg) || msg.generation !== pending.generation) {
        stats.staleReceipts++;
        return false;
      }
      pending.acked = true;
      return true;
    },
    activate(msg) {
      if (!pending || !matches(msg) || msg.generation !== pending.generation) {
        stats.staleReceipts++;
        return false;
      }
      pending = null;
      stats.activations++;
      return true;
    },
    fail(msg) {
      if (!pending || !matches(msg) || msg.generation !== pending.generation) {
        stats.staleReceipts++;
        return false;
      }
      pending = null;
      stats.failures++;
      return true;
    },
    pending() {
      return pending
        ? { generation: pending.generation, needed: { ...pending.needed }, acked: pending.acked, descriptor: pending.descriptor }
        : null;
    },
    stats() {
      return {
        ...stats, pendingGeneration: pending?.generation ?? -1, acked: pending?.acked ?? false,
      };
    },
  };
}

// A channel owns all resources for one Worker, including the gap before the
// lane subscribes. Worker-local reply ids may repeat. The event target and
// this record, never the id alone, determine which lane can consume a reply.
let nextIncarnation = 0;
const SHUTDOWN_BYE_GRACE_MS = 400;

class WorkerChannel {
  incarnation = ++nextIncarnation;
  pending = new Map();
  pendingRpcs = new Map();
  postedRpcs = new Map();
  timers = new Set();
  cleanup = [];
  messages = new Set();
  errors = new Set();
  preBoot = [];
  closed = false;
  terminated = false;
  booted = false;
  earlyMessage = null;
  earlyError = null;
  // Stamped by SimWorkerHost at attempt claim (LIFE-34); null only on a
  // standalone channel, which falls back to the init sequence in post().
  attemptId = null;
  playerAttempt = null;
  playerCommitted = false;

  constructor({ WorkerImpl = globalThis.Worker, url, adapter, saveHost, physicsModules } = {}) {
    this.saveHost = saveHost;
    this.adapter = adapter;
    try {
      if (adapter) {
        this.booted = true;
        this.simInitParts = adapter.simInitParts;
        this.simInitSeq = adapter.simInitSeq;
        this.unsubscribeMessage = adapter.onMessage(msg => this.receive(msg));
        this.unsubscribeError = adapter.onError?.(error => this.fail(error));
      } else {
        const worker = this.raw = new WorkerImpl(freshWorkerUrl(url ?? runtimeWorkerUrl('simLane', import.meta.url)), { type: 'module' });
        // Start while the worker graph evaluates. Node hosts use the same files locally.
        const code = physicsModules ?? (import.meta.url.startsWith('file:') ? null : compilePhysicsModules());
        if (code) {
          this.loadingPhysics = true;
          code.then(modules => {
            if (this.terminated || this.closed) return;
            this.physicsModules = modules;
            this.loadingPhysics = false;
            if (this.pendingBoot) this.receive(this.pendingBoot);
          }).catch(error => this.fail(error));
        }
        worker.onmessage = event => this.receive(event.data);
        worker.onerror = event => {
          if (this.errors.size) event?.preventDefault?.();
          this.fail(event?.error || event?.message || 'worker error');
        };
        worker.onmessageerror = event => this.fail(new Error(
          `worker message deserialization failed: ${event?.type || 'messageerror'}`));
      }
    } catch (error) {
      this.terminate();
      throw error;
    }
  }

  attachPlayerAttempt(player) {
    if (!player) return null;
    if (this.playerAttempt && this.playerAttempt !== player) {
      try { this.playerAttempt.cancel?.(); } catch { /* detached */ }
    }
    this.playerAttempt = player;
    this.playerCommitted = false;
    return player;
  }

  // The lane commits the profile attempt when its worker's init is ready. Queued
  // startup effects publish once; a discarded attempt cancels and drops them.
  commitPlayerAttempt() {
    if (!this.playerAttempt) return false;
    if (this.playerCommitted) return true;
    this.playerCommitted = this.playerAttempt.commit?.() !== false;
    return this.playerCommitted;
  }

  cancelPlayerAttempt(reason = 'worker-retired') {
    const attempt = this.playerAttempt;
    this.playerAttempt = null;
    this.playerCommitted = false;
    if (!attempt) return false;
    try { return attempt.cancel?.(reason) !== false; } catch { return false; }
  }

  connectSaveWriter(onFailure) {
    const link = this.saveHost.connect({ kind: 'campaigns' }, () => {
      if (!this.closed) onFailure();
    });
    this.cleanup.push(link.close);
    return link;
  }

  saveWriterFailed() {
    if (this.closed || this.terminated) return;
    try { this.post({ kind: 'saveWriterFailed' }); } catch { /* reconnect below owns recovery */ }
    this.reconnectSaveWriter().catch(() => {});
  }

  async reconnectSaveWriter(attempt = 1) {
    let link;
    try {
      // The old worker may have handed bytes to a still-running disk commit.
      await this.saveHost.drain();
      if (this.closed) return;
      let attached = false;
      link = this.connectSaveWriter(() => {
        if (attached) this.saveWriterFailed();
      });
      // Construction can succeed and the module can still fail to load.
      // Wait for its control FIFO before handing the simulation this port.
      await this.saveHost.drain();
      if (this.closed) return;
      if (!link.connected) throw new Error('Save writer failed during startup');
      this.post({ kind: 'savePort', savePort: link.port }, [link.port]);
      attached = true;
    } catch (error) {
      try { link?.close(); } catch { /* the retry below owns recovery */ }
      if (this.closed) return;
      if (attempt < 3) {
        this.schedule(() => { this.reconnectSaveWriter(attempt + 1).catch(() => {}); }, 100 * attempt);
        return;
      }
      console.warn('[simLane] save writer unavailable', error);
      try { this.post({ kind: 'savePort', savePort: null }); } catch { /* channel is gone */ }
    }
  }

  post(msg, transfer = []) {
    if (this.terminated) throw new Error('sim worker channel is terminated');
    // A released channel takes no ordinary traffic. The one control that may
    // still cross is shutdown answering a live, already-booted lane; an
    // unreleased channel keeps the bounded pre-boot queue, shutdown included.
    if (this.closed && !(this.booted && msg?.kind === 'shutdown')) {
      throw new Error('sim worker channel is closed');
    }
    // The channel owns the identity for title init, immediate init and Retry.
    if (msg.kind === 'init') {
      // The init request identifies this attempt even for the prewarmed title
      // lane. Its sequence may be reused by a different incarnation.
      // A duplicate init is rejected by the worker. Until then it must not
      // change which native replies this channel will accept.
      this.attemptId ??= msg.attemptId ?? msg.seq;
      this.initRequestSeq ??= msg.seq;
      this.censusDigest ??= msg.modelTruthCensusDigest;
      msg = { ...msg, attemptId: this.attemptId, incarnation: this.incarnation, writeOwner: this.writeOwner };
    }
    if (this.adapter) return this.adapter.post(msg, transfer);
    if (this.booted) {
      // Compiled modules are cloned alongside the shared census.
      if (msg.kind === 'init' && this.physicsModules) msg = { ...msg, physicsModules: this.physicsModules };
      // Attach at the single handoff shared by speculative init and Retry.
      // A failed save worker must not prevent the simulation from starting.
      if (msg.kind === 'init' && this.saveHost && !this.closed) {
        try {
          const link = this.connectSaveWriter(() => this.saveWriterFailed());
          msg = { ...msg, savePort: link.port };
          transfer = [...transfer, link.port];
        } catch (error) {
          console.warn('[simLane] save writer unavailable', error);
        }
        const connectPlayer = this.saveHost.connectAttempt ?? this.saveHost.connectPlayer;
        const player = connectPlayer?.call(this.saveHost);
        if (player) {
          this.attachPlayerAttempt(player);
          // Post only the cloneable port and snapshot; the commit/cancel handles stay on the page.
          msg = { ...msg, playerProfile: { port: player.port, rows: player.rows } };
          transfer = [...transfer, player.port];
        }
      }
      return this.raw.postMessage(msg, transfer);
    }
    if (this.preBoot.length >= SIM_WORKER_PRE_BOOT_QUEUE_CAP) throw new Error('sim worker pre-boot message queue is full');
    this.preBoot.push({ msg, transfer });
  }

  acceptsNative(receipt) {
    return receipt.incarnation === this.incarnation && receipt.attemptId === this.attemptId;
  }

  receive(msg) {
    if (this.terminated) return;
    if ((msg?.incarnation != null || msg?.attemptId != null) && !this.acceptsNative(msg)) return;
    if (msg?.nativeReceipt && !this.acceptsNative(msg.nativeReceipt)) return;
    if (msg?.rpcAcks?.length) {
      for (const ack of msg.rpcAcks) {
        if (ack.nativeReceipt && !this.acceptsNative(ack.nativeReceipt)) return;
      }
    }
    if (this.closed) {
      // A retired booted lane still answers its matching bye. A late boot
      // must never dispatch the startup queue it was retired behind.
      if (msg?.kind === 'bye' && msg.seq === this.shutdownSeq) this.terminate();
      return;
    }
    if (msg?.kind === 'boot' && !this.booted) {
      if (this.loadingPhysics) {
        this.pendingBoot = msg;
        return;
      }
      this.pendingBoot = null;
      if (this.physicsModules && msg.physicsBuild !== this.physicsModules.build) {
        this.fail(new Error('Incompatible simulation worker physics build'));
        return;
      }
      this.booted = true;
      try {
        for (const item of this.preBoot.splice(0)) this.post(item.msg, item.transfer);
      } catch (error) { this.fail(error); }
    }
    if (msg?.kind === 'ready') {
      if (this.readyReceived || (this.initRequestSeq != null && msg.seq !== this.initRequestSeq)) return;
      this.readyReceived = true;
    }
    if (msg?.kind === 'ready' && this.censusDigest != null && msg.modelTruthCensusDigest !== this.censusDigest) {
      this.fail(new Error('Simulation worker did not acknowledge the model truth census digest'));
      return;
    }
    if (msg?.kind === 'prepared') writeBootMark('sf:boot:worker-evaluated');
    if (!this.messages.size) {
      // A fatal startup reply takes precedence over a previously buffered ready.
      if (msg?.kind === 'error' && this.earlyMessage?.kind !== 'error') this.earlyMessage = msg;
      if (msg?.kind === 'ready' && msg.seq === this.simInitSeq) this.earlyMessage ??= msg;
      return;
    }
    for (const handler of this.messages) handler(msg);
  }

  fail(error) {
    if (this.terminated) return;
    if (this.closed) { this.terminate(); return; }
    if (!this.errors.size) this.earlyError ??= error;
    // One throwing subscriber must not strand the rest: each handler owns its
    // own lane close, and a missed notification is a hung pending forever.
    for (const handler of this.errors) {
      try { handler(error); } catch { /* remaining subscribers still fire */ }
    }
  }

  subscribe(handlers, handler, buffered) {
    handlers.add(handler);
    // Construction must finish before a failure can tear down its own lane.
    if (buffered != null) queueMicrotask(() => {
      if (!this.closed && handlers.has(handler)) handler(buffered);
    });
    return () => handlers.delete(handler);
  }

  onMessage(handler) {
    const early = this.earlyError == null ? this.earlyMessage : null;
    this.earlyMessage = null;
    return this.subscribe(this.messages, handler, early);
  }

  onError(handler) {
    const early = this.earlyError;
    this.earlyError = null;
    return this.subscribe(this.errors, handler, early);
  }

  simInitReadyResult() {
    return this.earlyMessage?.kind === 'ready' ? this.earlyMessage : null;
  }

  schedule(fn, delay) {
    const timer = setTimeout(() => {
      if (this.timers.delete(timer) && !this.closed) fn();
    }, delay);
    this.timers.add(timer);
    return timer;
  }

  cancel(timer) {
    if (this.timers.delete(timer)) clearTimeout(timer);
  }

  release(reason) {
    if (this.closed) return;
    this.closed = true;
    this.cancelPlayerAttempt(reason || 'channel-released');
    try { this.detachBridge?.(); } catch { /* release every remaining binding */ }
    this.detachBridge = null;
    this.earlyMessage = this.earlyError = null;
    this.preBoot.length = 0;
    this.pendingBoot = null;
    this.messages.clear();
    this.errors.clear();
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    clearTimeout(this.byeTimer);
    for (const map of [this.pending, this.pendingRpcs]) {
      // Snapshot and clear before settling: a reject that re-enters close
      // cannot strand or double-settle the rest, and one throwing reject
      // must not abort the remaining closes.
      const waiters = [...map.values()];
      map.clear();
      for (const waiter of waiters) {
        try {
          // Fire-and-forget callers must not create extra unhandled page errors.
          waiter.promise?.catch(() => {});
          waiter.reject?.(new Error(reason || 'sim lane closed'));
        } catch { /* settle every remaining waiter */ }
      }
    }
    this.postedRpcs.clear();
    const ports = this.simInitParts?.poseChannel;
    for (const port of [ports?.port1, ports?.port2]) {
      if (!port) continue;
      try { port.onmessage = null; port.close(); } catch { /* transferred */ }
    }
    for (const dispose of this.cleanup.splice(0).reverse()) {
      try { dispose?.(); } catch { /* release every remaining binding */ }
    }
  }

  shutdown(seq, failure) {
    this.release(failure);
    if (failure || this.terminated) { this.terminate(); return; }
    if (!this.booted) {
      // The worker never received init, so there is no bye to wait for:
      // retire it now instead of queueing shutdown behind prepare and init.
      this.terminate();
      return;
    }
    if (this.shutdownSeq != null) return;
    this.shutdownSeq = seq;
    clearTimeout(this.byeTimer);
    this.byeTimer = setTimeout(() => this.terminate(), SHUTDOWN_BYE_GRACE_MS);
    this.byeTimer.unref?.();
    try { this.post({ kind: 'shutdown', seq }); }
    catch { this.terminate(); }
  }

  terminate() {
    if (this.terminated) return;
    this.terminated = true;
    this.cancelPlayerAttempt('worker-terminated');
    if (!this.closed) {
      // Direct termination of an adopted channel also settles its lane. A
      // throwing handler must not abort the release that settles pendings.
      for (const handler of this.errors) {
        try { handler(new Error('sim worker channel is terminated')); }
        catch { /* release below still settles every pending */ }
      }
      this.release();
    }
    try { this.unsubscribeMessage?.(); } catch {}
    try { this.unsubscribeError?.(); } catch {}
    clearTimeout(this.byeTimer);
    this.preBoot.length = 0;
    this.pendingBoot = null;
    if (this.raw) {
      this.raw.onmessage = null;
      this.raw.onerror = null;
      this.raw.onmessageerror = null;
    }
    try { (this.raw ?? this.adapter)?.terminate?.(); } catch { /* already gone */ }
  }
}

export function createBrowserChannel(options) {
  return new WorkerChannel(options);
}

// Build method forwarders once. Even a callback taken out of the facade (the
// quit hook, input sink or a debug tool) resolves its target at call time.
function forwardMethods(read) {
  const facade = {};
  for (const key of Object.keys(read())) {
    if (typeof read()[key] === 'function') facade[key] = (...args) => read()[key](...args);
    else Object.defineProperty(facade, key, { enumerable: true, get: () => read()[key] });
  }
  return facade;
}

export class SimWorkerHost {
  #saveHost;
  constructor(saveHost) { this.#saveHost = saveHost; }
  #channel = null;
  #lane = null;
  #facade = null;
  // LIFE-34: one pending attempt slot shared by title prewarm, Retry and
  // loads. The slot holds at most one unadopted candidate channel; together
  // with the single live channel that bounds live incarnations to two (A
  // plus standby B) with no separate cap. Attempt ids are monotonic for the
  // host's lifetime and distinct from incarnation (per channel), input
  // generation and successful run generation: a superseded candidate's
  // receipts can never validate against its successor even on a reused seq.
  #nextAttemptId = 0;
  // One shared owner, including across a writer reconnect. A stale release
  // never clears a successor's lease. The page requires COI for workers.
  #writeOwner = typeof SharedArrayBuffer === 'function'
    ? new BigInt64Array(new SharedArrayBuffer(BigInt64Array.BYTES_PER_ELEMENT)) : null;
  #pendingAttempt = null;
  // Presentation may already be running when the player retries a slow
  // startup. Its last requests still apply even if the lane never got ready.
  clockActive = false;
  lifecycleGeneration = 0;

  get current() { return this.#channel?.terminated ? null : this.#channel; }

  get pendingAttempt() {
    const pending = this.#pendingAttempt;
    if (!pending || pending.channel.terminated || pending.channel.closed) return null;
    return Object.freeze({
      attemptId: pending.attemptId, kind: pending.kind, incarnation: pending.channel.incarnation,
    });
  }

  get attemptId() {
    return this.#channel?.attemptId ?? this.#pendingAttempt?.attemptId ?? null;
  }

  #claimAttempt(channel, kind) {
    const attemptId = ++this.#nextAttemptId;
    channel.attemptId = attemptId;
    channel.writeOwner = this.#writeOwner;
    if (this.#writeOwner) channel.cleanup.push(() => {
      Atomics.compareExchange(this.#writeOwner, 0, BigInt(attemptId), 0n);
    });
    this.#pendingAttempt = { attemptId, kind: String(kind || 'load'), channel };
    return attemptId;
  }

  // Supersession releases the old candidate before the next attempt exists.
  #releasePendingAttempt() {
    const pending = this.#pendingAttempt;
    if (!pending) return;
    this.#pendingAttempt = null;
    try { pending.channel.terminate(); } catch { /* release below owns recovery */ }
  }

  #openChannel(options, kind) {
    const adapter = options.channel ?? options.channelFactory?.();
    const channel = adapter instanceof WorkerChannel
      ? adapter : createBrowserChannel({ ...options, adapter, saveHost: this.#saveHost });
    this.#claimAttempt(channel, kind);
    return channel;
  }

  // Stage the next candidate without disturbing a live lane: prewarm, Retry
  // and load attempts all enter through this one slot. A live world (A) is
  // never terminated here; only an unadopted candidate (B) is superseded.
  stageCandidate(options = {}, kind = 'prewarm') {
    this.#releasePendingAttempt();
    let channel;
    try {
      channel = this.#openChannel(options, kind);
      if (this.current) channel.projection = stageRunProjection();
      channel.post({ kind: 'prepare' });
      if (options.initFields) startTitleInit(channel, options);
      return channel;
    } catch (error) {
      if (this.#pendingAttempt?.channel === channel) this.#pendingAttempt = null;
      try { channel?.terminate(); } catch { /* rejected allocation owns no slot */ }
      throw error;
    }
  }

  #published = null;
  get publishedSession() { return this.#published; }

  // The facade changes reader and journal together with the channel.
  bindRun(guard, token, { channel = this.current, kind, source, state, bus,
    readWorld, candidate = null }) {
    const pending = this.#pendingAttempt;
    if (!channel || (candidate && !this.#writeOwner) || (candidate ? pending?.channel !== channel : channel !== this.current)) return false;
    const { incarnation, attemptId } = channel;
    const projection = candidate ? channel.projection : null;
    if (candidate && (!projection || candidate.lane.incarnation !== incarnation)) return false;
    const current = () => !channel.closed && !channel.terminated
      && channel.incarnation === incarnation && channel.attemptId === attemptId
      && (this.current === channel || (!!candidate && this.#pendingAttempt === pending));
    let admitted;
    const generation = token.generation;
    const bound = guard.bindAttempt(token, {
      current,
      abort: () => {
        if (!candidate || this.#pendingAttempt !== pending) return;
        this.#releasePendingAttempt();
      },
      ready: () => {
        const world = readWorld();
        const lane = candidate?.lane ?? this.#lane;
        if (!channel.readyReceived || !world?.roster || !current() || !channel.acceptsNative(world.roster)
            || lane?.runner.runPrefixReady(world.roster) !== true) return false;
        const { playerId, playerGeneration, sectorId } = world.roster;
        const pilot = (projection?.model.entities ?? state.entities).get(playerId);
        if (!pilot || pilot.alive === false || pilot.id !== playerId
            || !Number.isSafeInteger(playerGeneration) || pilot.occupantGeneration !== playerGeneration
            || !sectorId || !world.session?.preparedForRun(generation, sectorId, state.contextRestoreSeq)) return false;
        if (lane.runner.isClosed()) return false;
        const domains = projection?.model.domains;
        if (domains ? domains.get('playerId') !== playerId || domains.get('world')?.currentSectorId !== sectorId
          : state.playerId !== playerId || state.world?.currentSectorId !== sectorId) return false;
        if (kind === 'new-game' && world.roster.launchGeneration !== generation && !world.preparedRetry) return false;
        if (kind === 'continue' && ((source !== 'latest' && source !== world.slot) || !world.loaded || world.loaded.slot !== world.slot
            || world.loaded.continueAdmission !== generation || !channel.acceptsNative(world.loaded)
            || world.roster.admission !== generation || !channel.acceptsNative(world.roster)
            || world.roster.tick !== world.tick)) return false;
        admitted = world;
        return true;
      },
      publish: () => {
        const previous = this.#lane;
        let oldSession;
        if (candidate) {
          if (channel.playerAttempt && !channel.commitPlayerAttempt()) throw new Error('Candidate profile was retired');
          this.#pendingAttempt = null;
          this.#channel = channel;
          this.#lane = candidate.lane;
          projection.install(state);
          channel.projection = null;
          if (state.render) {
            state.render.admissionRunGeneration = generation;
            oldSession = admitted.session.installPrepared(candidate.renderer, state);
          }
          if (this.#writeOwner) Atomics.store(this.#writeOwner, 0, BigInt(attemptId));
        }
        this.#published = Object.freeze({ kind, attempt: attemptId, attemptId, incarnation,
          generation, source: admitted.slot ?? source });
        if (candidate) {
          try { previous?.close(); } catch { /* retired lane has no authority */ }
          oldSession?.abort('worker-replaced');
        }
        if (guard.isCurrent(token)) bus.emit('session:started', this.#published);
        if (admitted.loaded && guard.isCurrent(token)) bus.emit('save:loaded', admitted.loaded);
      },
    });
    if (bound && candidate) {
      const previous = this.#lane;
      previous?.runner.freezeForCandidate();
      channel.cleanup.push(() => {
        if (this.#lane === previous) previous?.runner.resumeFromCandidate();
      });
    }
    return bound;
  }

  // Title preparation and lane construction use the same channel. A tool
  // supplying its own transport keeps its immediate-init contract. Repeated
  // prewarm calls join the pending attempt instead of minting a second one.
  start(options = {}) {
    if (this.current && !this.current.closed) return this.current;
    if (this.pendingAttempt) return this.#pendingAttempt.channel;
    this.dispose();
    return this.stageCandidate(options, 'prewarm');
  }

  adopt(options, build) {
    if (this.current?.closed) this.dispose();
    if (this.current && this.#lane && !this.#lane.runner.isClosed()) return this.#facade;
    if (this.#lane?.runner.isClosed()) this.dispose();
    if (!this.current) {
      const pending = this.pendingAttempt ? this.#pendingAttempt : null;
      try {
        this.#channel = pending ? pending.channel : this.#openChannel(options, 'load');
      } catch (error) {
        console.warn(`[simLane] worker construction failed: ${error?.message || error}`);
        return null;
      }
      // Promotion consumes the pending slot: the candidate becomes the one
      // live channel and the slot is free for the next attempt.
      if (this.#pendingAttempt?.channel === this.#channel) this.#pendingAttempt = null;
    }
    const channel = this.current;
    try {
      if (this.#writeOwner) Atomics.store(this.#writeOwner, 0, BigInt(channel.attemptId));
      this.#lane = build(options, channel, this);
      if (!this.#facade) {
        const runner = forwardMethods(() => this.#lane.runner);
        const journal = forwardMethods(() => this.#lane.journal);
        const host = this;
        this.#facade = {
          runner, journal, lane: 'worker', close: runner.close, getDiagnostics: runner.getDiagnostics,
          get incarnation() { return host.#lane.incarnation; },
          get attemptId() { return host.attemptId; },
          get pendingAttempt() { return host.pendingAttempt; },
          get readyPromise() { return host.#lane.readyPromise; },
        };
      }
      return this.#facade;
    } catch (error) {
      channel.terminate();
      throw error;
    }
  }

  send = descriptor => this.current?.enqueue?.(descriptor) ?? null;

  dispose() {
    this.#releasePendingAttempt();
    this.#lane?.close();
    this.#channel?.terminate();
    this.#channel = null;
    this.#published = null;
  }
}

function startTitleInit(channel, { initFields, censusPromise, contractPromise }) {
  const parts = channel.simInitParts = buildSimInitParts({
    sab: initFields.sab === true,
    extendedFlightTiming: initFields.extendedFlightTiming === true,
    withPoseChannel: initFields.withPoseChannel !== false,
  });
  const initSeq = channel.simInitSeq = 'sim-init-title';
  Promise.allSettled([contractPromise, censusPromise, initFields.initialRacingStorage, channel.saveHost?.playerReady]).then(([contractSettled, censusSettled, racing]) => {
    if (channel.closed) return;
    const contract = contractSettled.status === 'fulfilled' ? contractSettled.value : null;
    if (censusSettled.status === 'rejected') throw censusSettled.reason;
    const { sab: _sab, extendedFlightTiming: _eft, withPoseChannel: _wpc, ...initFieldValues } = initFields;
    const payload = buildSimInitPayload({
      parts,
      seq: initSeq,
      ...initFieldValues,
      initialRacingStorage: racing.value ?? {},
      scenarioContract: contract?.document ?? initFields.scenarioContract ?? null,
      scenarioContractPath: contract?.path ?? initFields.scenarioContractPath ?? null,
      scenarioContractHash: contract?.sha256 ?? initFields.scenarioContractHash ?? null,
      census: censusSettled.value,
      sab: initFields.sab,
    });
    channel.post(payload, simInitTransferList(parts));
  }).catch(error => {
    if (!channel.closed) channel.fail(error);
  });
}
