// One page host owns the early worker, its adopted lane and any replacement.
import { runtimeAssetUrl, freshWorkerUrl, runtimeWorkerUrl } from '../core/runtimeWorkerUrls.js';
import { compilePhysicsAsset, PHYSICS_ASSETS, PHYSICS_BUILD } from '../core/physicsModules.js';
import { writeBootMark } from '../core/loadSession.js';
import { stageRunProjection } from '../sim/runtime/simFacade.js';
import { createRenderTable } from '../core/renderTable.js';
import { createSimEventRingBuffer } from '../core/simEventRing.js';
import { sanitizeErrorText } from '../core/errorText.js';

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
  const [rapier, battle] = await Promise.all([compile(PHYSICS_ASSETS.rapier), compile(PHYSICS_ASSETS.battle)]);
  return { build: PHYSICS_BUILD, rapier, battle };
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
 * Allocate the shared tables, event ring, progress word and side port init ships.
 * Fixtures call this with the production defaults (or explicit table/ring
 * capacities for a deterministic small case); only the production channel
 * asks for the separate picture/liveness port, so a fixture never mints one.
 */
export function buildSimInitParts({
  sab = false, extendedFlightTiming = false, withPoseChannel = false,
  renderTableCapacity, eventRingCapacity,
} = {}) {
  const renderTableDescriptor = createRenderTable({ capacity: renderTableCapacity });
  const leanRingBuffer = createSimEventRingBuffer({ capacity: eventRingCapacity });
  const progressWord = sab
    ? new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT)) : null;
  const poseChannel = withPoseChannel === true && typeof MessageChannel === 'function'
    ? new MessageChannel() : null;
  return {
    renderTableDescriptor,
    leanRingBuffer,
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
 * fields.
 */
export function buildSimInitPayload({
  parts, seq, generation = 0, admissionGeneration = 0,
  profile = 'production', clockMode = 'worker-local', door = null,
  timeScale = 0, timeEffectsSnapshot = null, seed = 1, settings = {},
  initialRacingStorage = {},
  domainMirroring = null, viewport = null, shipInputSnapshots = false,
  scenarioContract = null, scenarioContractPath = null, scenarioContractHash = null,
  census = null,
  systemProfile = null,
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
    ...(clockMode === 'worker-local' ? { eventRing: parts?.leanRingBuffer } : {}),
    // The flight worker writes committed combat frames into the render table.
    combatDrawTransport: clockMode === 'worker-local',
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
 *    generation, allocates the candidate's descriptor BEFORE activation, and
 *    answers a tagged ready receipt — or a tagged failure receipt when
 *    allocation throws, in which case the former frame stays active and
 *    untouched.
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
  #saveWriter = null;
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
          // A worker's error object never crosses to the page: the file and line are all that does.
          const where = event?.filename
            ? ` (${sanitizeErrorText(event.filename)}:${event.lineno}:${event.colno})` : '';
          this.fail(event?.error || (event?.message || 'worker error') + where);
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
      if (this.closed || this.#saveWriter !== link) return;
      this.#saveWriter = null;
      onFailure();
    });
    // A flight may survive many writer crashes. Keep only its live port,
    // or each old close callback pins the retired client until title.
    this.#saveWriter = link;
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
      if (this.#saveWriter === link) this.#saveWriter = null;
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

  // The title may visit both setups. Spend at most one speculative import,
  // and never use a pre-boot queue slot needed by init or shutdown.
  prefetchDoor(door) {
    if (!this.booted || this.closed || this.terminated || this.adapter || this.prefetchedDoor
        || this.initRequestSeq != null || this.simInitSeq != null || this.readyReceived
        || (door !== 'swarm' && door !== 'flight')) return false;
    try {
      this.post({ kind: 'prefetchDoor', door });
      this.prefetchedDoor = door;
      return true;
    } catch { return false; } // The actual launch still owns startup and failure reporting.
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
    if (msg?.kind === 'prepared') {
      this.moduleReady = true;
      writeBootMark('sf:boot:worker-evaluated');
    }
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
    try { this.#saveWriter?.close(); } catch { /* release every remaining binding */ }
    this.#saveWriter = null;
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
    // A retired channel can outlive its worker through a rejected launch or a
    // cached handle. Do not keep the shared simulation tables or host alive.
    this.simInitParts = this.physicsModules = null;
    this.unsubscribeMessage = this.unsubscribeError = null;
    this.adapter = this.saveHost = null;
    this.byeTimer = undefined;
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
  // LIFE-35B: the privately built candidate lane for the pending channel
  // (buildLane against a shadow state + staged projection), and — once the
  // press promotes it to current so the ordinary finalize fence
  // (workerContinueTransition.take) can see it — the pointers it returns to
  // on abort/rollback. Both clear at publish or candidate release. A live
  // generation plus this candidate is still the two-incarnation bound.
  #candidateLane = null;
  #candidateReturn = null;
  // Presentation may already be running when the player retries a slow
  // startup. Its last requests still apply even if the lane never got ready.
  clockActive = false;
  lifecycleGeneration = 0;

  get current() { return this.#channel?.terminated ? null : this.#channel; }

  // A failed channel stays the owner's last worker until disposal or replacement.
  ownsChannel(channel) { return this.#channel === channel; }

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
    if (this.#candidateLane?.channel === pending.channel) {
      // A promoted candidate returns the facade to the live generation
      // before its lane closes, so the candidate cleanup resumes A.
      const ret = this.#candidateReturn;
      if (ret && ret.channel !== pending.channel && this.#channel === pending.channel) {
        this.#channel = ret.channel;
        this.#lane = ret.lane;
      }
      this.#candidateReturn = null;
      try { this.#candidateLane.lane?.close?.(); } catch { /* retired lane has no authority */ }
      this.#candidateLane = null;
    }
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
      channel.post({ kind: 'prepare', ...(options.door ? { door: options.door } : {}) });
      return channel;
    } catch (error) {
      if (this.#pendingAttempt?.channel === channel) this.#pendingAttempt = null;
      try { channel?.terminate(); } catch { /* rejected allocation owns no slot */ }
      throw error;
    }
  }

  // LIFE-35B production construction: stage the pending candidate channel
  // and build its lane PRIVATELY (buildLane against a shadow state fed by the
  // staged projection) so the live mirror, lease and frame callbacks stay on
  // the current generation. channelOptions mints the channel exactly as
  // stageCandidate does; laneOptions builds the lane. Returns the stored
  // {channel, lane, renderer} candidate, or throws with nothing staged.
  stageCandidateLane(channelOptions = {}, laneOptions = {}, build, kind = 'continue') {
    const channel = this.stageCandidate(channelOptions, kind);
    channel.projection ??= stageRunProjection();
    channel.candidateStaged = true;
    let lane;
    try {
      lane = build(laneOptions, channel, this);
    } catch (error) {
      channel.candidateStaged = false;
      if (this.#pendingAttempt?.channel === channel) this.#releasePendingAttempt();
      throw error;
    }
    const candidate = { channel, lane, renderer: lane?.candidateOwner ?? null };
    this.#candidateLane = candidate;
    return candidate;
  }

  // Make the staged candidate the host's current channel/lane WITHOUT
  // installing its mirror, lease or generation: the ordinary press fence
  // (main's reserve + workerContinueTransition.take) keys on host.current,
  // and bindRun's candidate publish remains the frame-boundary install.
  // The previous pointers are kept for abort/rollback. Returns false when
  // there is no staged candidate or no live generation to return to.
  promoteStagedCandidate() {
    const pending = this.#pendingAttempt;
    const candidate = this.#candidateLane;
    if (!pending || !candidate || candidate.channel !== pending.channel
        || !this.current || this.current === pending.channel) return false;
    this.#candidateReturn = { channel: this.#channel, lane: this.#lane };
    this.#channel = pending.channel;
    this.#lane = candidate.lane;
    return true;
  }

  // Abandon a staged (promoted or not) candidate: restore the live
  // generation's pointers, close + terminate the candidate, and resume the
  // frozen live lane through the candidate channel's cleanup. Mirrors the
  // bindRun abort semantics for attempts that never bound.
  abortStagedCandidate() {
    const candidate = this.#candidateLane;
    if (!candidate) return false;
    const ret = this.#candidateReturn;
    if (ret && this.#channel === candidate.channel) {
      this.#channel = ret.channel;
      this.#lane = ret.lane;
    }
    this.#candidateReturn = null;
    this.#candidateLane = null;
    try { candidate.lane?.close?.(); } catch { /* retired lane has no authority */ }
    if (this.#pendingAttempt?.channel === candidate.channel) this.#releasePendingAttempt();
    else { try { candidate.channel.terminate(); } catch { /* already gone */ } }
    return true;
  }

  #published = null;
  get publishedSession() { return this.#published; }

  // The clause that last refused a bound attempt's hand-over (see bindRun's
  // ready()), kept for that attempt's generation so its failure can name it.
  #launchRefusal = null;
  launchRefusal(token) {
    const refusal = this.#launchRefusal;
    return refusal && token && refusal.generation === token.generation ? refusal : null;
  }

  // The facade changes reader and journal together with the channel.
  bindRun(guard, token, { channel = this.current, kind, source, state, bus,
    readWorld, candidate = null }) {
    // LIFE-35B: the ordinary press (main's reserve) binds without a candidate
    // argument, but the lane already promoted the privately built candidate
    // to current at press time. Upgrade that bind to the candidate lane so
    // publish installs it at the frame boundary instead of reusing A.
    if (!candidate && kind === 'continue' && this.#candidateLane && this.#candidateReturn
        && channel && channel === this.current && this.#candidateLane.channel === channel) {
      candidate = { lane: this.#candidateLane.lane, renderer: this.#candidateLane.renderer };
    }
    const pending = this.#pendingAttempt;
    if (!channel || (candidate && !this.#writeOwner) || (candidate ? pending?.channel !== channel : channel !== this.current)) return false;
    const { incarnation, attemptId } = channel;
    const projection = candidate ? channel.projection : null;
    if (candidate && (!projection || candidate.lane.incarnation !== incarnation)) return false;
    const current = () => !channel.closed && !channel.terminated
      && channel.incarnation === incarnation && channel.attemptId === attemptId
      && (this.current === channel || (!!candidate && this.#pendingAttempt === pending));
    let admitted;
    let frozenLane = null;
    const generation = token.generation;
    const bound = guard.bindAttempt(token, {
      current,
      abort: () => {
        if (!candidate) return;
        // Promoted candidate: return the facade to the live generation
        // first, so closing B resumes A through B's cleanup registration.
        const ret = this.#candidateReturn;
        if (ret && ret.channel !== channel && this.#channel === channel) {
          this.#channel = ret.channel;
          this.#lane = ret.lane;
        }
        if (this.#candidateLane?.channel === channel) {
          this.#candidateReturn = null;
          this.#candidateLane = null;
        }
        // Finalize-boundary mirror already installed: put A's mirror back
        // from the lane's capture before B closes.
        const earlyUndo = candidate.lane?.stagedInstallCapture?.();
        if (earlyUndo) { try { projection.restore(state, earlyUndo); } catch { /* best effort */ } }
        const earlyScalars = candidate.lane?.stagedScalarCapture?.();
        if (earlyScalars) {
          for (const { key, had, value } of earlyScalars) {
            try { if (had) state[key] = value; else delete state[key]; } catch { /* best effort */ }
          }
        }
        try { candidate.lane?.close?.(); } catch { /* retired lane has no authority */ }
        if (this.#pendingAttempt === pending) this.#releasePendingAttempt();
        else { try { channel.terminate(); } catch { /* already gone */ } }
      },
      ready: () => {
        // Every refusal records its clause for this generation (launchRefusal);
        // the verdict itself is unchanged.
        const refuse = (clause, detail = null) => {
          this.#launchRefusal = Object.freeze({ generation, kind, clause, detail });
          return false;
        };
        const world = readWorld();
        const lane = candidate?.lane ?? this.#lane;
        if (!channel.readyReceived) return refuse('worker-not-ready');
        if (!world?.roster) return refuse('roster-missing');
        if (!current()) return refuse('attempt-retired');
        if (!channel.acceptsNative(world.roster)) return refuse('roster-foreign');
        if (lane?.runner.runPrefixReady(world.roster) !== true) return refuse('run-prefix');
        const { playerId, playerGeneration, sectorId } = world.roster;
        const pilot = (projection?.model.entities ?? state.entities).get(playerId);
        if (!pilot || pilot.alive === false || pilot.id !== playerId
            || !Number.isSafeInteger(playerGeneration) || pilot.occupantGeneration !== playerGeneration
            || !sectorId) {
          return refuse('pilot', { playerId, playerGeneration, sectorId: sectorId ?? null, present: !!pilot,
            alive: !!pilot && pilot.alive !== false, occupantGeneration: pilot?.occupantGeneration ?? null });
        }
        const session = world.session;
        if (!session?.preparedForRun(generation, sectorId, state.contextRestoreSeq)) {
          return refuse('picture', typeof session?.preparedForRunRefusal === 'function'
            ? session.preparedForRunRefusal(generation, sectorId, state.contextRestoreSeq)
            : { reason: 'session-missing' });
        }
        if (lane.runner.isClosed()) return refuse('runner-closed');
        const domains = projection?.model.domains;
        if (domains ? domains.get('playerId') !== playerId || domains.get('world')?.currentSectorId !== sectorId
          : state.playerId !== playerId || state.world?.currentSectorId !== sectorId) return refuse('world-mismatch');
        if (kind === 'new-game' && world.roster.launchGeneration !== generation && !world.preparedRetry) {
          return refuse('launch-generation', { launchGeneration: world.roster.launchGeneration ?? null });
        }
        if (kind === 'continue' && ((source !== 'latest' && source !== world.slot) || !world.loaded || world.loaded.slot !== world.slot
            || world.loaded.continueAdmission !== generation || !channel.acceptsNative(world.loaded)
            || world.roster.admission !== generation || !channel.acceptsNative(world.roster)
            || world.roster.tick !== world.tick)) return refuse('continue-receipt');
        this.#launchRefusal = null;
        admitted = world;
        return true;
      },
      // LIFE-35B atomic publish (review IMPORTANT-1): everything that can
      // throw while installing B runs inside a snapshot window. The commit
      // point is the #published freeze: before it, any throw restores the
      // pre-commit generation coherently — channel/lane pointers, pending
      // slot, mirror slots (projection capture), admission generation,
      // session pointers, scalar copies from lane activation, and the write
      // lease — then closes + terminates the candidate (its cleanup resumes
      // the frozen previous lane) and rethrows. The guard token is already
      // burned by commit() at that point, so the attempt is dead and the
      // player retries with a fresh press; session:started has not emitted.
      // After the commit point the previous lane retires first and emits
      // follow: a bus listener that throws there propagates with B fully
      // installed (coherent), never half-installed.
      publish: () => {
        if (!candidate) {
          this.#published = Object.freeze({ kind, attempt: attemptId, attemptId, incarnation,
            generation, source: admitted.slot ?? source });
          if (guard.isCurrent(token)) bus.emit('session:started', this.#published);
          if (admitted.loaded && guard.isCurrent(token)) bus.emit('save:loaded', admitted.loaded);
          return;
        }
        const ret = this.#candidateReturn?.channel !== channel ? this.#candidateReturn : null;
        const prevChannel = ret?.channel ?? this.#channel;
        const previous = ret?.lane ?? this.#lane;
        const prevPending = this.#pendingAttempt;
        const prevPublished = this.#published;
        const prevLease = this.#writeOwner ? Atomics.load(this.#writeOwner, 0) : null;
        const render = state.render;
        const prevAdmissionGeneration = render?.admissionRunGeneration;
        const prevRenderSessionHad = !!render && Object.hasOwn(render, 'loadSession');
        const prevRenderSession = render?.loadSession;
        const owner = candidate.renderer;
        const prevOwnerSession = owner ? owner._loadSession : undefined;
        const prevScalars = candidate.lane?.stagedScalarCapture?.()
          ?? ['settings', 'tick', 'simTime'].map(key => ({
            key, had: Object.hasOwn(state, key), value: state[key],
          }));
        // A lane that installed its mirror at the finalize boundary captured
        // A before that install; reuse that capture. Otherwise snapshot now.
        const undo = candidate.lane?.stagedInstallCapture?.() ?? projection.capture(state);
        let oldSession;
        try {
          // BLOCKING-1 (35B review): the profile-commit refusal is a designed
          // throw INSIDE this window — with promotion live, escaping before
          // it would wedge the press route on B with A frozen.
          if (channel.playerAttempt && !channel.commitPlayerAttempt()) throw new Error('Candidate profile was retired');
          this.#pendingAttempt = null;
          this.#channel = channel;
          this.#lane = candidate.lane;
          projection.install(state);
          channel.projection = null;
          if (render) {
            render.admissionRunGeneration = generation;
            oldSession = admitted.session.installPrepared(owner, state);
          }
          candidate.lane?.activateLiveState?.();
          if (this.#writeOwner) Atomics.store(this.#writeOwner, 0, BigInt(attemptId));
          this.#published = Object.freeze({ kind, attempt: attemptId, attemptId, incarnation,
            generation, source: admitted.slot ?? source });
        } catch (error) {
          this.#channel = prevChannel;
          this.#lane = previous;
          this.#published = prevPublished;
          this.#pendingAttempt = prevPending;
          if (this.#writeOwner && prevLease !== null) Atomics.store(this.#writeOwner, 0, prevLease);
          try { projection.restore(state, undo); } catch { /* restore continues below */ }
          for (const { key, had, value } of prevScalars) {
            try { if (had) state[key] = value; else delete state[key]; } catch { /* best effort */ }
          }
          if (render) {
            try { render.admissionRunGeneration = prevAdmissionGeneration; } catch { /* best effort */ }
            try {
              if (prevRenderSessionHad) {
                Object.defineProperty(render, 'loadSession', {
                  value: prevRenderSession, writable: true, configurable: true, enumerable: false,
                });
              } else delete render.loadSession;
            } catch { /* best effort */ }
          }
          if (owner) {
            try {
              if (prevOwnerSession === undefined) delete owner._loadSession;
              else owner._loadSession = prevOwnerSession;
            } catch { /* best effort */ }
          }
          // The attempt is dead (the guard token is burned): close B, then
          // release its slot — terminating B runs the cleanup that resumes
          // the restored frozen previous lane.
          this.#candidateReturn = null;
          this.#candidateLane = null;
          try { candidate.lane?.close?.(); } catch { /* retired lane has no authority */ }
          if (this.#pendingAttempt?.channel === channel) this.#releasePendingAttempt();
          else { try { channel.terminate(); } catch { /* already gone */ } }
          throw error;
        }
        // The cleanup lives as long as the new channel. Drop its reference
        // to the old lane and the rollback snapshot at the commit point.
        frozenLane = null;
        candidate.lane?.releaseStagedCaptures?.();
        try { previous?.close(); } catch { /* retired lane has no authority */ }
        if (oldSession && oldSession !== admitted.session) {
          try { oldSession.abort('worker-replaced'); } catch { /* retired session hooks cannot fail a committed publish */ }
        }
        this.#candidateReturn = null;
        this.#candidateLane = null;
        if (guard.isCurrent(token)) bus.emit('session:started', this.#published);
        if (admitted.loaded && guard.isCurrent(token)) bus.emit('save:loaded', admitted.loaded);
      },
    });
    if (bound && candidate) {
      frozenLane = this.#candidateReturn?.lane ?? this.#lane;
      frozenLane?.runner.freezeForCandidate();
      channel.cleanup.push(() => {
        if (frozenLane && this.#lane === frozenLane) frozenLane.runner.resumeFromCandidate();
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
    // start() already retired the closed lane before staging its replacement.
    // A second dispose here would discard the prepared Retry channel.
    if (this.#lane?.runner.isClosed() && !this.pendingAttempt) this.dispose();
    if (!this.current) {
      const pending = this.pendingAttempt ? this.#pendingAttempt : null;
      try {
        this.#channel = pending ? pending.channel : this.#openChannel(options, 'load');
        if (!pending && options.deferInit) this.#channel.post({ kind: 'prepare' });
      } catch (error) {
        console.warn(`[simLane] worker construction failed: ${error?.message || error}`);
        return null;
      }
      // Promotion consumes the pending slot: the candidate becomes the one
      // live channel and the slot is free for the next attempt.
      if (this.#pendingAttempt?.channel === this.#channel) this.#pendingAttempt = null;
      // LIFE-35B: adopting a staged candidate AS the live lane (Retry after
      // failure, no generation to protect) builds it as an ordinary live
      // lane — staged routing would never install without a bindRun publish.
      const adopted = this.#channel;
      if (adopted?.candidateStaged) {
        adopted.candidateStaged = false;
        adopted.projection = null;
        if (this.#candidateLane?.channel === adopted) this.#candidateLane = null;
        this.#candidateReturn = null;
      }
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
    // LIFE-35B: a promoted candidate returns to a live generation that
    // dispose must also retire — it is no longer reachable via #channel.
    const ret = this.#candidateReturn;
    if (ret && ret.channel !== this.#channel) {
      try { ret.lane?.close?.(); } catch { /* retired lane has no authority */ }
      try { ret.channel?.terminate(); } catch { /* already gone */ }
    }
    this.#candidateReturn = null;
    this.#candidateLane = null;
    this.#channel = null;
    this.#published = null;
  }
}

// The page supplies entropy lazily. A restore will replace this bootstrap
// stream with the saved one before the first step.
export function resolveWorkerIntent(state, options, door, entropy, load = false) {
  const recorded = load ? options?.seed ?? Date.parse(options?.savedAt)
    : options?.crucibleSetup?.seed ?? options?.seed;
  const seed = (Number(recorded) >>> 0) || (entropy() >>> 0) || 1;
  return { door, seed, settings: state.settings };
}

// Explicit pre-adoption intent for hosts that already know the run.
export function acceptWorkerIntent(channel, { initFields, censusPromise, contractPromise }) {
  if (channel.simInitSeq != null || channel.initRequestSeq != null) return;
  initFields = { ...initFields, settings: structuredClone(initFields.settings ?? {}) };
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
    });
    channel.post(payload, simInitTransferList(parts));
  }).catch(error => {
    if (!channel.closed) channel.fail(error);
  });
}
