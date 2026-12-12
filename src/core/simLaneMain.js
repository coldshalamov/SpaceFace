// S1 Phase-B stage 8 — main-thread twin of the whole-sim worker lane.
//
// When the ?simLane=worker diagnostic opt-in flips the runtime, this module owns the sim half of
// PresentationRunner's contract: the completedTick ring, the input-snapshot
// queue, the accumulator arithmetic and the journal consumption path keep the
// SAME shapes createSimulationRunner maintains — the worker is a transport,
// not a second runner.
//
// Ownership split under the flip:
//   worker realm : every authoritative system (production manifest
//                  authoritativeSystemIds), the sim bus listeners they carry,
//                  the presentation journal, RNG and world tables.
//   main realm   : presentation (renderer/publisher), UI systems, the DOM
//                  surface, settings persistence, and the mirrored state
//                  facade this file maintains for main-side sim reads.
//
// Fail-closed rule (mirrors stepSimulation): a directive error or a stall
// quarantines the runner — subsequent advances throw "SimulationRunner is
// closed" exactly like a step throw does, so presentationRunner's existing
// failure surface is the whole error path.

import { COMBAT_DRAW_PACKET_SCHEMA } from '../runtime/combatDrawPacket.js';
import { createCommittedCombatFrameReceiver, createCommittedCombatFrameView } from '../runtime/committedCombatFrame.js';
import STORAGE_KEYS from '../save/storageKeys.json' with { type: 'json' };
import { SAVE_POINTER_PREFIX, parsePointer, publishAutosavePointer } from '../save/saveBlobStore.js';
import { sha256Hex } from '../runtime/runtimeFingerprint.js';
import { noteHitchTelemetryEvent } from './hitchTelemetry.js';
import {
  COMMITTED_IMPACT_CUE_EVENTS,
  combatCueRidesLeadClock,
  createRequiredCombatOutcomeConsumer,
  reliableImpactCuePayload,
  presentedCombatCuePayload,
} from '../runtime/requiredCombatOutcomes.js';
import {
  createReadModel,
  applySpawnInfos,
  applyCeresWorkfleetActuation,
  revokeCeresCradleReceipts,
  applyWeaponVfxProjectiles,
  applyDestroyIds,
  applyAuxUpserts,
  applyAuxRemovals,
  applyDomainPathUpdate,
  applyEntityVitals,
  applyFacadePose,
  applyFacadeHotFields,
  canonicalClone,
  configureDomainMirroring,
  createDomainMirroringProfile,
  DOMAIN_MIRROR_KEYS,
} from '../sim/runtime/simReadModel.js';
import {
  createSimCommandRing,
  pushLaneCommand,
} from '../sim/runtime/simCommandChannel.js';
import { createInputCommandSnapshotQueue } from './inputCommandSnapshot.js';
import { readLocalTimeEffectsSnapshot, applyRemoteTimeEffectsSnapshot, setTimeEffectsGeneration, easedPacingScale } from './timeEffects.js';
import { createSimLaneJournal } from './simLaneJournal.js';
import { createGameplayFactReader } from './simGameplayFactChannel.js';
import {
  createPoseTableReader,
  setActivePoseFeed,
  POSE_ROW_STRIDE,
  applyPosePlayerScalars,
} from './simPoseTable.js';
import { clearWorldHoldPlate, prepareWorldHoldPicture, worldHoldPlateVisible,
  worldHoldPlateWillClearOnSubmit } from '../render/focusPausePlate.js';
const WORLD_HOLD_PLATE_MS = 200;
import { flattenEventPayload, resolveEventEntityRef } from '../sim/runtime/simEventBridge.js';
import { MAIN_TO_SIM_BUS_EVENTS, KNOWN_UNFORWARDED_BUS_EVENTS } from './mainToSimEventSurface.js';
import {
  buildSimInitParts, buildSimInitPayload, collectSimInitStorageKeys, createBrowserChannel,
  getSimWorkerChannel, simInitTransferList,
} from '../runtime/simWorkerChannel.js';
import { getLatestSnapshotFence } from '../render/snapshotFence.js';
import { createLaneTouchSurface } from '../systems/mobile/laneTouchSurface.js';
import { sampleGamepadFrame } from '../systems/gamepad.js';
import { createPointerRay, pointerSensitivity } from './pointerRay.js';
import { getPromptDevice, getGamepadCaptureHandler } from '../ui/bindings.js';
import { applySharedPlayerStoreCapability, isSharedPlayerStoreKey } from '../save/sharedPlayerStore.js';
import { RACING_RECORD_STORAGE_KEY } from '../systems/racingSteer.js';
import { RACING_GHOST_STORAGE_KEY } from '../systems/racingGhosts.js';
import { PRESENTATION_JOURNAL_KINDS } from './presentationJournal.js';
import {
  createRenderTableReader, getActiveRenderTable, setActiveRenderTable, RENDER_ROW,
} from './renderTable.js';
import { SimEventRingConsumer } from './simEventRing.js';
import { LEAN_DURABLE_KIND } from './simGameplayFactChannel.js';
import { createLeanTransport } from './leanTransport.js';
import { registerActivityPresentationMirror } from './worldActivityManager.js';
import { applyAsteroidFieldPresentationDelta } from '../world/asteroidField.js';
import {
  installSimCommandSink,
  uninstallSimCommandSink,
  laneNotifySpawnAcks,
  laneDomEvent,
  laneUiFold,
  laneViewport,
  laneBusEmit,
  laneCameraFramePayload,
  clearLanePendingTarget,
} from './simLaneCommands.js';
import { bindFlightPointerSurface, modalInputActive, captureDisplayedLineIdentity, flightKeyDownDescriptor, flightKeyUpDescriptor, flightMouseDownDescriptor, flightMouseUpDescriptor, flightPointerDescriptor, isTouchPointer } from './inputCapture.js';
import {
  advanceFixedTimestep,
  LOOP_FIXED_DT,
  MAX_CATCHUP_STEPS,
  frameSimStepCap,
} from './simulationRunner.js';
import { wallNowMs as nowMs } from './wallNow.js';

const SIM_LANE = Object.freeze({ MAIN: 'main', WORKER: 'worker' });

/** The turret housing faces the projectile's accepted direction without rotating its collider. */
export function applyKineticTurretShotPresentation(entities, shot) {
  if (shot?.fortifyDeviceId !== 'kinetic_turret' || !Number.isSafeInteger(shot.ownerGeneration)
    || shot.ownerGeneration <= 0 || !Number.isFinite(shot.dir)) return;
  const turret = entities.get(shot.ownerId);
  const mark = turret?.data?.swarmFortify;
  if (turret?.alive === false || turret?.occupantGeneration !== shot.ownerGeneration
    || mark?.deviceId !== 'kinetic_turret') return;
  mark.aimHeading = shot.dir;
  mark.operational = true;
  if (Number.isSafeInteger(shot.ammoRemaining) && shot.ammoRemaining >= 0) mark.ammo = shot.ammoRemaining;
}

// A tick directive has this much responsive main-thread time to come back. Timers and worker
// messages use different task sources: yielding one timer turn does not prove that WebKit had
// a chance to dispatch a queued reply after a cold-start GL/DOM task.
const LANE_STALL_MS = 5000;
const LANE_WATCHDOG_SAMPLE_MS = 100;
const LANE_HEARTBEAT_SAMPLE_MS = 500;
const LANE_HEARTBEAT_MISS_MS = 3000;
// close() waits this long for the worker's 'bye' reply — the last carrier of
// drainStorageOps() durable writes — before terminating the channel anyway.
// terminate() on a real Worker discards its queued outbound messages, so the
// reply must land first; the bound keeps teardown from hanging on a dead one.
const SHUTDOWN_BYE_GRACE_MS = 400;
// The directive-driven lane has one outstanding reply, while worker-local clock
// replies can outpace rAF presentation. The physical ring stays bounded and a
// single coalesced metadata tail absorbs that presentation-only backlog.
const LANE_COMPLETED_TICK_CAPACITY = 8;

// Sim-bus events that legitimately originate main-side and must replay in the
// worker realm — the census-generated set lives in mainToSimEventSurface.js
// (regenerate via `node scripts/lib/eventSurfaceCensus.mjs --forward-set`). The
// worker's own emits are never bridged back — that is the echo-prevention
// invariant (worker→main replay runs under suppression).

// Racing files and reads these browser-local records from the simulation owner.
function collectLaneRacingStorage() {
  const out = {};
  try {
    const storage = globalThis.localStorage;
    for (const key of [RACING_RECORD_STORAGE_KEY, RACING_GHOST_STORAGE_KEY]) {
      const value = storage?.getItem(key);
      if (typeof value === 'string') out[key] = value;
    }
  } catch (_) { /* browser storage can be unavailable */ }
  return out;
}

// Save/load replaces the worker storage snapshot. Stage the racing keys along
// with the save keyspace so a later circuit can still see its previous best.
function collectLaneSaveStorage(relayFallback = null, authoritativeFallback = null) {
  const out = collectLaneRacingStorage();
  try {
    if (typeof localStorage !== 'undefined') {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (typeof key === 'string' && key.startsWith('sf.')) {
          const v = localStorage.getItem(key);
          if (typeof v === 'string') out[key] = v;
        }
      }
    }
  } catch (_) { /* storage enumeration unavailable — ship the empty map */ }
  // Explicit supplemental bytes come from the save owner's validated shared-store cache.
  // Accept only keys from its durable store allowlist and only strings. They are fresher than
  // a prior worker relay that failed local storage, so clear that per-key relay entry.
  const suppliedKeys = new Set();
  if (authoritativeFallback && typeof authoritativeFallback === 'object') {
    for (const [key, value] of Object.entries(authoritativeFallback)) {
      if (isSharedPlayerStoreKey(key) && typeof value === 'string') {
        out[key] = value;
        suppliedKeys.add(key);
        relayFallback?.delete(key);
      }
    }
  }
  if (relayFallback && typeof relayFallback.entries === 'function') {
    for (const [key, entry] of relayFallback) {
      if (!isSharedPlayerStoreKey(key)) continue;
      if (suppliedKeys.has(key)) continue;
      let current = null;
      let currentKnown = false;
      try {
        if (typeof localStorage !== 'undefined') {
          current = localStorage.getItem(key);
          currentKnown = true;
        }
      } catch (_) { /* retain the relay copy if local state cannot be observed */ }
      if (entry && typeof entry === 'object' && entry.baselineKnown === true
        && currentKnown && current !== entry.baseline) {
        relayFallback.delete(key);
        continue;
      }
      if (entry && typeof entry === 'object' && entry.value === null) delete out[key];
      else if (entry && typeof entry === 'object' && typeof entry.value === 'string') out[key] = entry.value;
    }
  }
  return out;
}

const AUTO_SAVE_KEY = `${STORAGE_KEYS.savePrefix}auto`;
const AUTO_RECOVERY_KEY = `${STORAGE_KEYS.recoveryPrefix}auto`;

// Worker save writes ride on the next reply. Keep the relay per-operation so one malformed or
// quota-blocked write cannot suppress later operations, and keep clear scoped to SpaceFace keys.
export function applyLaneSaveStorageOps(ops, relayFallback = null, failedWrites = null, onCheck = null) {
  if (!Array.isArray(ops) || !ops.length) return;
  let storage;
  try { storage = globalThis.localStorage; } catch { storage = null; }
  const retainFailedWrite = (key, value) => {
    if (!relayFallback || !isSharedPlayerStoreKey(key)) return;
    let baseline = null;
    let baselineKnown = false;
    try {
      if (storage) {
        baseline = storage.getItem(key);
        baselineKnown = true;
      }
    } catch (_) { /* unknown baseline keeps the retained value conservative */ }
    relayFallback.set(key, { value, baseline, baselineKnown });
  };
  for (const op of ops) {
    if (!op) continue;
    // The worker's save receipt measures worker time. Time the actual localStorage work
    // on this thread and attribute only operations identified with the autosave slot.
    const autosave = op.op === 'publishPointer' || (op.op === 'set' && (op.key === AUTO_SAVE_KEY
      || op.key === AUTO_RECOVERY_KEY || op.key === STORAGE_KEYS.olderAutosaveKey))
      || (op.op === 'check' && op.value && Object.hasOwn(op.value, AUTO_SAVE_KEY));
    const started = autosave ? nowMs() : 0;
    try {
      if (op.op === 'publishPointer' && Number.isSafeInteger(op.key)) {
        const result = publishAutosavePointer(storage, op.value || {});
        if (result.ok) {
          failedWrites?.delete(AUTO_SAVE_KEY);
          relayFallback?.delete(AUTO_SAVE_KEY);
        }
        onCheck?.(op.key, result);
      } else if (op.op === 'retire' && Array.isArray(op.value)) {
        for (const patch of op.value) {
          for (const [key, rejected] of Object.entries(patch || {})) {
            const retained = relayFallback?.get(key);
            if (retained && retained.value === rejected) relayFallback.delete(key);
          }
        }
      } else if (op.op === 'check' && Number.isSafeInteger(op.key) && op.value && typeof op.value === 'object') {
        const snapshot = {};
        let ok = !!storage;
        let quota = false;
        const quotaKeys = [];
        for (const [key, expected] of Object.entries(op.value)) {
          if (!isSharedPlayerStoreKey(key) || (expected !== null && typeof expected !== 'string')) { ok = false; continue; }
          const actual = storage ? storage.getItem(key) : null;
          snapshot[key] = actual;
          const slot = key.startsWith(STORAGE_KEYS.savePrefix) ? key.slice(STORAGE_KEYS.savePrefix.length) : null;
          const pointerRaw = slot && typeof expected === 'string'
            ? storage?.getItem(SAVE_POINTER_PREFIX + slot) : null;
          const pointer = pointerRaw != null ? parsePointer(pointerRaw) : null;
          const matches = pointerRaw != null
            ? !!pointer && pointer.slot === slot && pointer.sha256 === sha256Hex(expected)
              && pointer.bytes === new TextEncoder().encode(expected).byteLength
            : actual === expected;
          if (!matches) {
            ok = false;
            if (failedWrites?.get(key) === 'QuotaExceededError') { quota = true; quotaKeys.push(key); }
          }
        }
        onCheck?.(op.key, { ok, quota, quotaKeys, snapshot });
        for (const key of Object.keys(op.value)) failedWrites?.delete(key);
      } else if (op.op === 'set' && typeof op.key === 'string' && typeof op.value === 'string') {
        if (!storage) throw new Error('main storage unavailable');
        // Do not publish a new slot index over an older primary after a quota failure.
        // The worker's commit check will see the unchanged index and retry or fail closed.
        if (op.key === STORAGE_KEYS.indexKey && failedWrites
            && [...failedWrites].some(([key, reason]) => key.startsWith(STORAGE_KEYS.savePrefix)
              && key !== STORAGE_KEYS.indexKey && reason === 'QuotaExceededError')) {
          retainFailedWrite(op.key, op.value);
          continue;
        }
        storage.setItem(op.key, op.value);
        // A successful synchronous fallback replaces pointer authority only
        // after the host can read its replacement. Quota failures keep the pointer.
        if (op.key === AUTO_SAVE_KEY && storage.getItem(SAVE_POINTER_PREFIX + 'auto') != null
            && storage.getItem(op.key) === op.value) {
          storage.removeItem(SAVE_POINTER_PREFIX + 'auto');
        }
        failedWrites?.delete(op.key);
        if (isSharedPlayerStoreKey(op.key)) relayFallback?.delete(op.key);
      } else if (op.op === 'remove' && typeof op.key === 'string') {
        if (!storage) throw new Error('main storage unavailable');
        storage.removeItem(op.key);
        failedWrites?.delete(op.key);
        if (isSharedPlayerStoreKey(op.key)) relayFallback?.delete(op.key);
      } else if (op.op === 'clear') {
        const doomed = [];
        if (relayFallback) relayFallback.clear();
        if (storage) {
          for (let i = 0; i < storage.length; i++) {
            const key = storage.key(i);
            if (key && key.startsWith('sf.')) doomed.push(key);
          }
        }
        for (const key of doomed) {
          try {
            storage.removeItem(key);
            if (isSharedPlayerStoreKey(key)) relayFallback?.delete(key);
          } catch {
            retainFailedWrite(key, null);
          }
        }
      }
    } catch (error) {
      if (op?.op === 'check' || op?.op === 'publishPointer') onCheck?.(op.key, { ok: false, quota: false, snapshot: {} });
      if (typeof op?.key === 'string') failedWrites?.set(op.key, error?.name || 'storage-error');
      // A worker save can exceed this browser's localStorage quota even though its durable
      // shared-store write succeeded. Keep the exact allowlisted bytes for the next worker read.
      if (op?.op === 'set' && isSharedPlayerStoreKey(op.key) && typeof op.value === 'string') {
        retainFailedWrite(op.key, op.value);
      } else if (op?.op === 'remove' && isSharedPlayerStoreKey(op.key)) {
        retainFailedWrite(op.key, null);
      }
    } finally {
      if (autosave) noteHitchTelemetryEvent('autosaveMain', { durationMs: nowMs() - started });
    }
  }
}

/**
 * Resolve the sim-lane runtime flags once at boot.
 *   (default)        — the worker lane IS the runtime: the whole authoritative
 *                      60 Hz sim runs in a DedicatedWorker and presentation
 *                      consumes its journal. Flipped on the measured A/B —
 *                      the worker lane wins both instrumented routes on the
 *                      owner hardware (Crucible wave-15 p50 130 vs 158 ms,
 *                      Adventure p50 80 vs 240 ms contended).
 *   ?simLane=worker  — explicit worker lane (same as the default).
 *                      localStorage 'sf.simLane'='worker' selects it where the
 *                      canonical root forbids query strings (release-soak;
 *                      Electron preload maps SPACEFACE_SIM_LANE onto it and
 *                      clears the key on a normal launch, so the default
 *                      decides there).
 *   ?simLane=main    — explicit main lane: the in-process escape hatch. The
 *                      same selection works through localStorage
 *                      'sf.simLane'='main' and Electron SPACEFACE_SIM_LANE=main
 *                      where the canonical root forbids query strings.
 *   ?simSab=1        — opt into the SAB journal lane; ?simSab=0 opts out.
 *                      On the worker lane an absent flag auto-arms wherever
 *                      the realm can host it (crossOriginIsolated + SAB —
 *                      the dev server already sends COOP/COEP). An explicit
 *                      request that cannot be honored keeps the warn-and-
 *                      fallback transfer channel; the quiet default just
 *                      declines to the same fallback.
 *                    — E1 stall-injection harness: a repeating cycle of worker-side
 *                      stalls (ms, blocking the worker event loop like a heavy step)
 *                      applied per local-clock tick. Diagnostic only; absent = none.
 *   localStorage sf.domainProfile or the diagnostic Electron environment
 *   SPACEFACE_DOMAIN_PROFILE may select the history-bearing commodity profile.
 * Returns { lane, sab, domainProfile, warnings[] }.
 */
// Changed-notifications whose payload is the full newest value for one ship: within one reply only
// the last copy per ship carries information.
const COALESCED_SHIP_EVENTS = new Set(['ship:statsChanged', 'ship:cargoCapChanged', 'ship:slotsChanged']);
const _coalesceSeen = new Set();
const _coalesceSkip = new Set();
export function coalescedEventSkips(events) {
  _coalesceSeen.clear();
  _coalesceSkip.clear();
  for (let i = events.length - 1; i >= 0; i--) {
    const ev = events[i];
    if (!ev || !COALESCED_SHIP_EVENTS.has(ev.t)) continue;
    const id = ev.p && (ev.p.shipId ?? ev.p.id);
    if (id == null) continue;
    const key = ev.t + '|' + id;
    if (_coalesceSeen.has(key)) _coalesceSkip.add(i);
    else _coalesceSeen.add(key);
  }
  return _coalesceSkip.size ? _coalesceSkip : null;
}

export function resolveSimLaneFlags(search) {
  let params = null;
  try {
    const raw = typeof search === 'string'
      ? search
      : (typeof location !== 'undefined' ? location.search : '');
    params = new URLSearchParams(raw || '');
  } catch (_) { params = null; }
  // Measured default: the worker lane is the runtime — the A/B showed the
  // sim-offloaded lane winning on both the Crucible stress route (wave-15
  // p50 130 ms vs 158 ms main) and the Adventure route (p50 80 ms vs 240 ms
  // on a contended host). The in-process main lane stays as the explicit
  // escape hatch: ?simLane=main, localStorage 'sf.simLane'='main', or
  // Electron SPACEFACE_SIM_LANE=main all select it. An unrecognized value
  // warns and still takes the worker default. The query param wins when
  // both are present.
  let requested = params && params.get('simLane');
  if (requested == null && typeof localStorage !== 'undefined') {
    try { requested = localStorage.getItem('sf.simLane'); } catch (_) { /* storage gated */ }
  }
  const warnings = [];
  let lane;
  if (requested === SIM_LANE.MAIN) lane = SIM_LANE.MAIN;
  else {
    if (requested && requested !== SIM_LANE.WORKER) {
      warnings.push(`unrecognized simLane='${requested}' — worker lane serves by default`);
    }
    lane = SIM_LANE.WORKER;
  }
  const sabParam = params && params.get('simSab');
  const sabExplicit = sabParam === '1' || sabParam === 'true';
  const sabOptedOut = sabParam === '0' || sabParam === 'false';
  const sabCapable = typeof globalThis !== 'undefined' && globalThis.crossOriginIsolated === true
    && typeof SharedArrayBuffer === 'function';
  // The worker lane auto-arms the SAB journal wherever the realm can host it;
  // ?simSab=0 keeps the transfer channel, unrecognized values decline to it.
  const sab = !sabOptedOut && sabCapable
    && (sabExplicit || (sabParam == null && lane === SIM_LANE.WORKER));
  if (sabExplicit && !sabCapable) {
    warnings.push('simSab=1 requested but crossOriginIsolated/SharedArrayBuffer unavailable — transfer channel');
  }
  let requestedDomainProfile = params && params.get('domainProfile');  if (requestedDomainProfile == null && typeof localStorage !== 'undefined') {
    try { requestedDomainProfile = localStorage.getItem('sf.domainProfile'); } catch (_) { /* storage gated */ }
  }
  requestedDomainProfile = typeof requestedDomainProfile === 'string'
    ? requestedDomainProfile.trim() : '';
  let domainProfile = null;
  if (requestedDomainProfile === 'station' || requestedDomainProfile === 'commodity') {
    domainProfile = requestedDomainProfile;
  } else if (requestedDomainProfile) {
    warnings.push(`unrecognized domainProfile='${requestedDomainProfile}' — station profile serves by default`);
  }
  const extendedFlightTiming = (typeof __SPACEFACE_DEV__ === 'undefined' || __SPACEFACE_DEV__)
    && params?.get('flightCadence') === '120';
  return {
    lane, sab, domainProfile, domainProfileRequested: requestedDomainProfile || null,
    warnings,
    ...(extendedFlightTiming ? { extendedFlightTiming: true } : {}),
  };
}

export function sampleLaneCameraFrame(state, aspect) {
  return laneCameraFramePayload(state?.camera, aspect);
}

export function createFlightPictureWatchdog() {
  let requiredSince = null;
  // `scale` is the world's time scale: a committed picture is one sim tick, and a world slowed to a
  // crawl (the telekinesis window, a hit-stop) makes ticks that many times rarer, so a picture that is
  // old in wall time is still current in world time. The plate is for a real stall, never for slow time.
  return (now, required, packetAt, legacyAt, scale = 1) => {
    if (!required) {
      requiredSince = null;
      return false;
    }
    requiredSince ??= now;
    const sourceAt = packetAt ?? legacyAt ?? requiredSince;
    const slow = Number.isFinite(scale) && scale > 0 ? Math.min(1, Math.max(0.05, scale)) : 1;
    return now - Math.max(requiredSince, sourceAt) > WORLD_HOLD_PLATE_MS / slow;
  };
}

export function currentWindowFlightPicture(observation, admission, lifecycle, retiredEpoch) {
  return observation != null && observation.admissionGeneration === admission
    && observation.lifecycleGeneration === lifecycle
    && observation.epoch > retiredEpoch && observation.gameplayCommit > 0 ? observation : null;
}

function heartbeatClockKind() {
  return (typeof performance !== 'undefined' && performance && typeof performance.now === 'function'
    && Number.isFinite(performance.timeOrigin)) ? 'performance' : 'date';
}

function wallNowMs() {
  return heartbeatClockKind() === 'performance'
    ? performance.timeOrigin + performance.now() : Date.now();
}

function viewportSize(out = {}) {
  const w = (typeof window !== 'undefined' && window && Number.isFinite(window.innerWidth))
    ? window.innerWidth : 0;
  const h = (typeof window !== 'undefined' && window && Number.isFinite(window.innerHeight))
    ? window.innerHeight : 0;
  out.w = w; out.h = h;
  return out;
}

// The worker's completed PERF-02 window is a flat scalar row. Bound every field
// the same way the scalar diagnostics are bounded so a malformed window can
// never wedge the diagnostics mirror.
function laneBoundedPerfWindow(window) {
  if (!window || typeof window !== 'object' || Array.isArray(window)) return null;
  const out = {};
  for (const key of Object.keys(window)) {
    const value = window[key];
    out[key] = Number.isFinite(value)
      ? Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, value)) : null;
  }
  for (const key of ['completeStepSamples', 'completeStepOverBudget', 'unpublishedSteps',
    'keepaliveSamples', 'timingSampleLimit']) {
    if (out[key] != null) out[key] = Math.min(4096, Math.trunc(out[key]));
  }
  if (out.timingWindowTruncated != null) out.timingWindowTruncated = out.timingWindowTruncated > 0 ? 1 : 0;
  return out;
}

/**
 * Install the whole-sim worker lane. Returns null on the main lane (nothing
 * else changes — production keeps its in-process sim).
 * Otherwise returns { runner, journal, lane, readyPromise, close } where
 * runner is a createSimulationRunner-compatible object for
 * deps.simulationRunner and journal is the transport journal to hand to
 * deps.presentationJournal.
 */
// One sim lane per session, one owner (the 21:55 design call): the first live creation
// wins and every later caller for the same state object — title warm, a handoff, a fast
// Play press re-entering boot — receives that same runtime instead of constructing a
// second Worker. close() clears the slot, so a true teardown (session end, context loss)
// lets the next request build a fresh lane. Keyed on the state object so independent
// test fixtures keep constructing independent lanes.
let liveLaneRuntime = null;

export function createSimLaneRuntime({
  state,
  registry,
  bus,
  flags,
  onInputCommandSnapshot,
  channel: injectedChannel,
  channelFactory,
  helpers,
  clockMode,
}) {
  if (liveLaneRuntime && liveLaneRuntime.state === state && !liveLaneRuntime.closed) {
    return liveLaneRuntime.runtime;
  }
  const resolved = flags || resolveSimLaneFlags();
  if (!resolved || resolved.lane !== SIM_LANE.WORKER) return null;
  const laneSaveRelayFallback = new Map();
  const laneSaveStorageFailures = new Map();
  const acknowledgeLaneSaveStorage = (token, result) => {
    const ack = enqueueDescriptor({ kind: 'rpc', id: nextToken(), op: 'saveStorageAck', args: { token, result } });
    ack?.catch?.(() => {});
  };
  // Browser production gets an autonomous worker clock. Injected channels are
  // directive-driven on purpose: the node/manual fixtures must retain their
  // explicit tick order and never acquire a second wall clock.
  const workerClockMode = 'worker-local';
  const heartbeatStampClock = null;
  for (const w of resolved.warnings) console.warn(`[simLane] ${w}`);
  console.info('[simLane] worker lane active — the sim realm runs the whole authoritative step');

  // Worker channel first: the frame-zero channel main.js spawned and handed
  // over wins (no second spawn here); tests keep injecting channelFactory;
  // a direct caller reuses simWorkerChannel's live singleton before falling
  // back to its browser channel. A host without Worker support (or a
  // construction-time throw) degrades to the in-process sim while state is
  // still untouched — boot-time main fallback for the explicit diagnostic lane.
  let channel;
  try {
    channel = injectedChannel
      ?? (typeof channelFactory === 'function' ? channelFactory() : null)
      ?? getSimWorkerChannel()
      ?? createBrowserChannel();
  } catch (error) {
    console.warn(`[simLane] worker construction failed — in-process sim serves: ${(error && error.message) || error}`);
    return null;
  }

  // Init parts (tables, arena, pose port) are allocated by simWorkerChannel
  // at spawn on the production route and adopted here; a channel without a
  // frame-zero init (injected test channels, a lane-built browser channel)
  // gets the same parts from the same builder, never a second allocator.
  const channelInitParts = channel.simInitParts ?? null;
  const initParts = channelInitParts ?? buildSimInitParts({
    sab: resolved.sab === true,
    extendedFlightTiming: resolved.extendedFlightTiming === true,
    withPoseChannel: typeof channelFactory !== 'function',
  });

  const readModel = createReadModel();
  // This is a diagnostic-only profile selected before the first diff. The
  // same object is installed in this facade realm and sent on init so the
  // worker's differ cannot drift to a different path shape.
  const domainMirroring = createDomainMirroringProfile(resolved.domainProfile || 'station');
  configureDomainMirroring(domainMirroring);

  // ---- sim-owned state binding -------------------------------------------------
  // state.entities becomes the mirrored Map (insertion-ordered = spawn order,
  // matching live entityList ordering); entityList keeps the same array object,
  // refilled from the map each reply so aliased references keep working.
  const laneEntityList = state.entityList;
  const laneWeaponVfxProjectiles = [];
  let combatDrawEnabled = false;
  let combatFrameView = null;
  let combatFrameReceiver = null;
  let combatDrawView = null;
  let combatActorView = null;
  let combatActors = null;
  let combatLineView = null;
  let combatLine = null;
  let combatBeamView = null;
  let combatBeams = null;
  let requiredOutcomes = null;
  let lastOutcomeAck = null;
  let combatDrawAdmissionGeneration = 0;
  let combatDrawRetiredEpoch = 0;
  let combatDrawObservation = null;
  const drawAdmissionGeneration = () => state.render?.admissionRunGeneration ?? 0;
  const currentDrawAdmission = () => drawAdmissionGeneration() === combatDrawAdmissionGeneration;
  const currentContinue = () => {
    const restore = state.render?.continueAdmission;
    return restore?.admission === drawAdmissionGeneration() ? restore : null;
  };
  function readyContinuePicture() {
    const restore = currentContinue();
    return workerClockRequested === true && restore?.uncoveredFrame > 0 && restore.started !== true
      && state.mode === 'flight' && state.render.loadSession?.veil?.holdsSim !== true
      ? restore.picture : undefined;
  }
  function matchesContinuePicture(packet, staged) {
    return packet != null && staged != null && packet.epoch === staged.epoch && packet.sequence === staged.packetSequence
      && packet.coverageTick === staged.tick && packet.playerId === staged.playerId
      && packet.gameplayCommit === 0 && packet.physicsCommit === 0;
  }
  function matchContinuePicture() {
    const restore = currentContinue();
    const staged = restore?.receipt;
    if (!staged || restore.started) return null;
    const matched = rosterFromTable
      ? renderTableReader.matchesRestore(poseFeed.snapshot, staged)
      : matchesContinuePicture(combatDrawObservation, staged);
    if (!matched) return null;
    restore.picture = staged;
    return staged;
  }
  function receiveContinuePicture(msg) {
    const restore = currentContinue();
    if (!restore || msg.admission !== restore.admission || msg.epoch <= combatDrawRetiredEpoch) return;
    restore.receipt = msg;
    matchContinuePicture();
  }
  state.weaponVfxProjectiles = laneWeaponVfxProjectiles;
  state.entities = readModel.entities;
  registerActivityPresentationMirror(state.entities);
  // Split reconcile (frame engineer, 2026-11-28): state.entityList refills strictly
  // on roster change (spawn/despawn bump rosterVersion) and stays a stable array
  // between roster edits; the VFX list rebuilds off readModel.weaponVfxVersion
  // (membership + alive flips) and the roster version its projectile-typed rows
  // ride on. The length checks guard against an outside writer touching the
  // shared array or map.
  let splitRoster = -1;
  let splitEntityCount = -1;
  let splitListLength = -1;
  let splitVfxVersion = -1;
  let splitVfxRoster = -1;
  let splitVfxLength = -1;
  function reconcileEntities() {
    if (readModel.rosterVersion !== splitRoster
      || readModel.entities.size !== splitEntityCount
      || laneEntityList.length !== splitListLength) {
      laneEntityList.length = 0;
      for (const row of readModel.entities.values()) laneEntityList.push(row);
      splitRoster = readModel.rosterVersion;
      splitEntityCount = readModel.entities.size;
      splitListLength = laneEntityList.length;
    }
    if (combatDrawEnabled) return;
    if (readModel.weaponVfxVersion !== splitVfxVersion
      || readModel.rosterVersion !== splitVfxRoster
      || laneWeaponVfxProjectiles.length !== splitVfxLength) {
      laneWeaponVfxProjectiles.length = 0;
      for (const row of readModel.entities.values()) {
        if (row && row.type === 'projectile') laneWeaponVfxProjectiles.push(row);
      }
      for (const row of readModel.weaponVfxProjectiles.values()) {
        if (row && row.alive !== false) laneWeaponVfxProjectiles.push(row);
      }
      splitVfxVersion = readModel.weaponVfxVersion;
      splitVfxRoster = readModel.rosterVersion;
      splitVfxLength = laneWeaponVfxProjectiles.length;
    }
  }

  // Event payloads cross the wire deep-flattened — live entities collapse to
  // { entityRef: <id> } tokens or an entityId field (simEventBridge adapters).
  // Rehydrate them to the mirrored row before emit: a listener mutating the
  // clone (mesh bind, decode kick, flag write) would otherwise touch an object
  // nothing else sees. Unresolvable refs stay as shipped.
  function isEntityRef(v) {
    return !!v && typeof v === 'object' && Number.isFinite(v.entityRef);
  }
  function remapEventPayload(p) {
    if (isEntityRef(p)) return resolveEventEntityRef(p, readModel.entities);
    if (!p || typeof p !== 'object') {
      return p;
    }
    if (p.entity === undefined && Number.isFinite(p.entityId)) {
      const row = readModel.entities.get(p.entityId);
      if (row) p.entity = resolveEventEntityRef({ entityRef: p.entityId,
        occupantGeneration: p.occupantGeneration }, readModel.entities);
    }
    for (const k of Object.keys(p)) {
      const v = p[k];
      if (isEntityRef(v)) p[k] = resolveEventEntityRef(v, readModel.entities);
      else if (Array.isArray(v)) {
        for (let i = 0; i < v.length; i++) {
          if (isEntityRef(v[i])) v[i] = resolveEventEntityRef(v[i], readModel.entities);
        }
      }
    }
    return p;
  }

  // Domain roots whose landed mirror should also emit the facade-bus signal the
  // UI renders on. A sim-side emit replays in the reply the event shipped on;
  // the domain data it announces can trail by the differ's leaf cadence (the
  // missions root signs on the 60-pass cold tier), so a render keyed on the
  // replay alone can run before the rows exist. Re-emitting on mirror land
  // closes that gap — these types are not on the forwarded surface, so nothing
  // echoes back to the worker.
  const DOMAIN_MIRROR_EMITS = Object.freeze({
    missions: 'mission:updated',
  });
  // Domain mirrors write straight into state roots — whole-root keys install the
  // root container once, then deep-assign in place; leaf-path keys graft onto
  // the live root object so main-owned siblings are untouched.
  const domainTouched = new Set();
  const domainHolder = new Map();
  function applyDomainUpdate(u, replyGeneration) {
    if (!u || !Array.isArray(u.segs) || u.segs.length === 0) return;
    // Top-level leaf keys ship as one dotted segment (['ui.docked'],
    // ['world.currentSectorId']): graft them as the nested path they name so
    // state.ui.docked/state.world.currentSectorId consumers see the value.
    // Expanded-container updates already carry real per-segment paths.
    const segs = u.segs.length === 1 && u.segs[0].indexOf('.') !== -1
      ? u.segs[0].split('.') : u.segs;
    const root = segs[0];
    // A paced reply can resume after a graphics transition. Retained clock
    // replies can also contain input rows from several generations.
    if (root === 'input' && (u.inputGeneration ?? replyGeneration) !== lifecycleGeneration) return;
    if (combatDrawEnabled && root === 'masslineAcquisition') return;
    const appliedKey = segs.length === 1 ? root : segs.join('.');
    domainAppliedKeys[appliedKey] = (domainAppliedKeys[appliedKey] || 0) + 1;
    domainHolder.clear();
    domainHolder.set(root, state[root]);
    // `touched` guards repeated visits within one source graph. Each wire update
    // is a separate merge, so stale entries would make the next nested snapshot
    // replace its already-mirrored root instead of mutating it in place.
    domainTouched.clear();
    if (segs === u.segs) applyDomainPathUpdate(domainHolder, u, domainTouched);
    else applyDomainPathUpdate(domainHolder, { ...u, segs }, domainTouched);
    state[root] = domainHolder.get(root);
  }
  function applyDomainUpdates(updates, replyGeneration) {
    if (!Array.isArray(updates) || !updates.length) return;
    for (const key of DOMAIN_MIRROR_KEYS) {
      if (key.indexOf('.') === -1 && state[key] === undefined) state[key] = {};
    }
    let touchedEmits = null;
    let dockRelease = false;
    for (const u of updates) {
      // The UI's committed undock is a main-side transition, but the
      // authoritative ui.docked fold lands here later.  ScreenManager already
      // popped the station before that mirror reply, so remember the edge and
      // wake its aggregate pause owner after the authoritative value arrives.
      // Do this only for a true -> false edge and an empty local screen stack:
      // a nested modal remains a real pause owner and must not receive a resume
      // edge merely because the dock latch changed.
      const useg = u?.segs;
      const wasDocked = Array.isArray(useg)
        && (useg.length === 1 ? useg[0] === 'ui.docked' : useg.length === 2 && useg[0] === 'ui' && useg[1] === 'docked')
        && state.ui?.docked === true;
      applyDomainUpdate(u, replyGeneration);
      if (wasDocked && state.ui?.docked !== true
        && !(Array.isArray(state.ui?.screenStack) && state.ui.screenStack.length > 0)) {
        dockRelease = true;
      }
      const root = u && Array.isArray(u.segs) && u.segs.length
        ? String(u.segs[0]).split('.')[0] : null;
      if (root && DOMAIN_MIRROR_EMITS[root]) {
        (touchedEmits || (touchedEmits = new Set())).add(DOMAIN_MIRROR_EMITS[root]);
      }
    }
    if (touchedEmits && bus && typeof bus.emit === 'function') {
      for (const type of touchedEmits) {
        try { bus.emit(type, { missionId: null, stationId: null }); }
        catch (_) { /* listener faults stay caller-owned */ }
      }
    }
    if (dockRelease && bus && typeof bus.emit === 'function') {
      // sim:resume is a main-only signal (the event surface deliberately does
      // not forward it to the worker).  It lets screenManager reconcile its
      // UI-owned timeEffects source without inventing a second dock event or
      // replaying the station transition.
      try { bus.emit('sim:resume', { source: 'sim-lane-domain-mirror' }); }
      catch (_) { /* listener faults stay caller-owned */ }
    }
  }

  // ---- lean transport (Track A, step A4; leanTransport.js) --------------------------
  // The render table is created in both modes: the worker writes it after every fixed step and
  // the renderer can read it (setActiveRenderTable). The event ring is created only when the lean
  // path is asked for (SF_RENDER_PATH=lean, or the track default once it flips). Main switches to
  // the lean reader only when the worker's `ready` says its lean publication is on: a worker (or a
  // test channel) that answers without it keeps the legacy reply + ACK protocol, unchanged.
  const renderTableDescriptor = workerClockMode === 'worker-local' ? initParts.renderTableDescriptor : null;
  // A plain-buffer table is invisible to a worker realm (it would be copied, not shared).
  const renderTableForWorker = renderTableDescriptor?.shared === true ? renderTableDescriptor : null;
  if (renderTableDescriptor) setActiveRenderTable(renderTableDescriptor);
  const leanRequested = workerClockMode === 'worker-local';
  const leanRingBuffer = leanRequested ? initParts.leanRingBuffer : null;
  const leanRingShared = leanRequested ? initParts.leanRingShared === true : false;
  let leanActive = false;
  let lean = null;
  let leanReady = null;
  let leanDrainTimer = null;
  let leanFrameDrainAtMs = -Infinity;
  let leanCompletedSequence = 0;
  let leanTableEpoch = null;
  const leanSpawnScratch = [null];

  // ---- transport journal ---------------------------------------------------------
  const journal = createSimLaneJournal();
  // Lean sends no acknowledgements: the worker trims its own journal.
  // A presentation-side rebuild request maps onto the worker's own rebuild —
  // locally minted records would produce sequences the worker never shipped.
  journal.onRebuildRequest(() => {
    enqueueDescriptor({ kind: 'rpc', id: nextToken(), op: 'journalRebuild', args: {} });
  });

  function applyReplyJournalRebuild(msg) {
    const { journalStart: start, journalEnd: end, pack } = msg;
    if (pack?.start !== start || pack?.end !== end) return 0;
    return journal.applyRebuildPack({ start, end, pack }) ? journal.getRebuildGeneration() : 0;
  }

  // Journal records also feed the facade's pose/removal fields so main-side
  // entity reads (state.entities.get(id).pos etc.) answer like live rows.
  const recordScratch = {};
  // A full rebuild is a replacement history: its SPAWN records are the
  // authoritative entity set even when the range contains no DESTROY for rows
  // omitted from that replacement.
  function retireMissingFullRebuildEntities(start, end, applied) {
    if (!applied || !Number.isSafeInteger(start) || !Number.isSafeInteger(end)
      || end <= start || !journal.hasRange(start, end)) return false;
    const ids = new Set();
    const visited = journal.visitRange(start, end, recordScratch, (record) => {
      if (record.kind === PRESENTATION_JOURNAL_KINDS.SPAWN
        && Number.isSafeInteger(record.entityId)) ids.add(record.entityId);
    });
    // A malformed or partially installed range cannot establish replacement
    // authority. Keep the existing facade rather than pruning from a bad pack.
    if (visited !== end - start) return false;
    const retiredIds = [];
    for (const id of readModel.entities.keys()) {
      if (!ids.has(id)) retiredIds.push(id);
    }
    if (retiredIds.length) destroyLaneEntities(retiredIds);
    return true;
  }
  function foldPackIntoReadModel(start, end, hasSpawnInfos = false) {
    // Spawn infos are already installed. A delayed reply can span multiple lives of one
    // numeric id; older destroys/poses must not retire or move its newest occupant.
    const finalLives = hasSpawnInfos ? new Map() : null;
    if (finalLives) {
      journal.visitRange(start, end, recordScratch, (rec) => {
        if (rec.kind === PRESENTATION_JOURNAL_KINDS.SPAWN
          || rec.kind === PRESENTATION_JOURNAL_KINDS.DESTROY) {
          finalLives.set(rec.entityId, { generation: rec.generation,
            alive: rec.kind === PRESENTATION_JOURNAL_KINDS.SPAWN });
        }
      });
      for (const [id, life] of finalLives) if (!life.alive) destroyLaneEntities([id]);
    }
    const entityMap = readModel.entities;
    const TRANSFORM = PRESENTATION_JOURNAL_KINDS.TRANSFORM;
    journal.visitRange(start, end, recordScratch, (rec) => {
      if (rec.kind === TRANSFORM) {
        if (finalLives) {
          const life = finalLives.get(rec.entityId);
          if (life && !(life.alive && life.generation === rec.generation)) return;
        }
        // The known row skips the readModel lookup indirection and
        // the per-record argument validation (rec is the journal scratch).
        const row = entityMap.get(rec.entityId);
        if (!row) return;
        foldLaneFacadePose(rec, row);
      } else if (!finalLives && rec.kind === PRESENTATION_JOURNAL_KINDS.DESTROY) {
        destroyLaneEntities([rec.entityId]);
      }
    });
  }

  // ---- stepped mirror apply (frame engineer, 2026-11-28) --------------------------
  // The mirror half of a reply used to land atomically before its events: pack,
  // spawnInfos (deep canonicalClone per spawn), full-rebuild retire scans, the fold
  // passes, vitals, aux and domains all ran in one task, so a mass-spawn or rebuild
  // reply was a multi-frame stall exactly when combat is heaviest. The same
  // suspend/resume plumbing the event slice uses now covers the mirror: every stage
  // below mutates complete rows only (a mid-phase park can never show a half-written
  // row), the phase still finishes before this reply's first event replays, and no
  // later reply can apply while this one is parked.
  const MIRROR_STEP_BUDGET_MS = 4;
  const MIRROR_SPAWN_QUANTUM = 24;    // spawnInfos per slice (canonicalClone-heavy)
  const MIRROR_RECORD_WINDOW = 768;   // journal records per fold/retire slice
  const MIRROR_SCAN_QUANTUM = 512;    // entity-map keys per full-rebuild retire scan
  const MIRROR_DESTROY_QUANTUM = 256; // retired/dead rows per slice
  const MIRROR_VITAL_QUANTUM = 48;    // entityVitals pairs per slice
  const MIRROR_AUX_QUANTUM = 256;     // aux upserts/removals per slice
  const MIRROR_DOMAIN_QUANTUM = 8;    // domain updates per slice (each a deep merge)
  const MIRROR_STAGE = Object.freeze({
    head: 0, spawns: 1, retireJournal: 2, retireScan: 3, retireDestroy: 4,
    foldLives: 5, foldApply: 6, vfx: 7, vitals: 8,
    auxScan: 9, auxUp: 10, auxRem: 11, auxDelta: 12, domains: 13, tail: 14, done: 15,
  });
  // Drives the mirror stage machine one quantum at a time; returns true once every
  // stage has run. Journal scans slice by sequence window (each visitRange call is
  // atomic and re-reads the segment list) rather than a suspended iterator, so ack
  // eviction between slices can never strand a mid-range walk. Ordering contract:
  // the phase completes before the reply's events replay — this only decides WHERE
  // that completion lands on the wall clock.
  
  // ---- worker channel -------------------------------------------------------------
  const tokenCounter = { value: 0 };
  const pending = new Map();            // seq -> { kind, resolve, reject }
  const pendingRpcs = new Map();        // rpc id -> { resolve, reject }
  let stallWatchdogTimer = null;
  let shutdownByeTimer = null;          // bounded wait for the 'bye' reply before terminate()
  let channelTerminated = false;
  // Worker-local clock commands are not stored in `inFlight`: their replies
  // are unsolicited clockTick messages rather than seq-keyed tickDone
  // replies. Keep a separate identity so a delayed confirmation for an old
  // command cannot close or invalidate its replacement.
  let workerClockCommandFlight = null;
  let workerClockLatestCommandFlight = null;
  const combatDrawSpares = new Map();     // spare shared combat packets the worker handed over
  let laneClosed = false;
  let laneClosedComplete = false;
  let laneError = null;
  let laneErrorSite = null;
  let ready = false;
  let replyCount = 0;
  let workerLastReplyWork = null;
  let workerSystemProfile = null;
  let postedDirectives = 0;
  let postedSteps = 0;
  let droppedEnvelopes = 0;
  let suppressedEchoes = 0;
  const domainAppliedKeys = Object.create(null);

  function nextToken() { return `l${++tokenCounter.value}`; }

  // ---- shared pose table (src/core/simPoseTable.js) ------------------------------------------
  // Poses and the player's HUD vitals never travel through the reliable reply/ACK pipe: the
  // worker writes them latest-wins after every step, and every presented frame reads them here
  // once, refreshes the facade rows, and hands the same coherent copy to the renderer.
  const poseShared = workerClockMode === 'worker-local' ? initParts.poseTable : null;
  const gameplayFactShared = workerClockMode === 'worker-local' ? initParts.gameplayFactChannel : null;
  const gameplayFactReader = gameplayFactShared ? createGameplayFactReader(gameplayFactShared) : null;
  // The independent port carries outcomes on both transports and draw packets
  // when shared memory is unavailable. Compatibility replies use another lane.
  const poseChannel = workerClockMode === 'worker-local' ? initParts.poseChannel : null;
  let nextCombatPictureToken = 0;
  let stagedCombatPicture = null;

  function closeCombatPictureSource(source = stagedCombatPicture) {
    if (!source || stagedCombatPicture !== source) return;
    stagedCombatPicture = null;
    source.port.close();
    try { channel.post({ kind: 'detachCombatPicture', token: source.token }); }
    catch (_) { /* The authority may already have terminated. */ }
  }

  function openCombatPictureSource() {
    const admissionGeneration = drawAdmissionGeneration();
    if (laneClosed || !ready || !combatDrawEnabled || workerClockMode !== 'worker-local'
        || state.mode !== 'flight' || !currentDrawAdmission() || admissionGeneration < 1
        || typeof MessageChannel !== 'function') return null;
    syncCombatDrawAdmission();
    closeCombatPictureSource();
    const { port1, port2 } = new MessageChannel();
    const source = {
      port: port1, token: ++nextCombatPictureToken, admissionGeneration, lifecycleGeneration,
      get detached() { return stagedCombatPicture !== source; },
      close: () => closeCombatPictureSource(source),
    };
    try {
      channel.post({ kind: 'attachCombatPicture', port: port2, token: source.token,
        admissionGeneration, lifecycleGeneration }, [port2]);
    } catch (_) {
      port1.close();
      port2.close();
      return null;
    }
    stagedCombatPicture = source;
    return source;
  }
  const poseReader = createPoseTableReader();
  const flightActionReceiptLimit = 128;
  const flightActionReceipts = [];
  let flightActionSequence = 0;
  let presentedActionSequence = 0;
  const actionPictureSeq = new Float64Array(flightActionReceiptLimit);
  const actionPictureTick = new Float64Array(flightActionReceiptLimit);
  const actionPictureAt = new Float64Array(flightActionReceiptLimit);
  let invalidFlightActionBatches = 0;
  let requiredOutcomeAdmissionRefusals = 0;
  let requiredGameplayFactsReceived = 0;
  let earlyKillFactsEmitted = 0;
  let earlyKillFactDuplicates = 0;
  if (poseShared) poseReader.bindShared(poseShared);
  if (poseChannel) {
    poseChannel.port1.onmessage = ({ data }) => {
      if (data?.kind === 'poseTable') receivePoseTransfer(data);
      if (data?.kind === 'combatDrawPacket') receiveCombatDrawTransfer(data);
      if (data?.kind === 'requiredCombatOutcomes') receiveRequiredCombatOutcomes(data);
      if (data?.kind === 'requiredGameplayFact') receiveRequiredGameplayFact(data);
      if (data?.kind === 'flightActionReceipts') receiveFlightActionReceipts(data);
      if (data?.kind === 'continuePictureStaged') receiveContinuePicture(data);
    };
  }
  const poseFeed = { active: false, snapshot: null, advanced: false, frame: 0, displayTimeS: NaN };
  let displayClock = null;
  function completedSteps() {
    return rosterFromTable ? renderTableReader.completedSteps()
      : Math.max(poseFeed.snapshot?.steps || 0, workerClockLastDiagnostics?.steps || 0);
  }
  // The façade only needs the pose table laid over it when the table moved or something else
  // wrote the same rows since (a reply, a journal fold, a spawn, a lifecycle flip). A frame with
  // none of those (a 144 Hz display between ticks, the telekinesis freeze) does no pose work.
  let poseFacadePending = true;
  let poseTransferArrivals = 0;
  let poseFeedFrames = 0;
  let poseFeedLastAdvanceAtMs = -1;
  let poseFacadeRows = 0;
  let poseProjectionDeferred = false;
  let combatActorProjectionPending = false;
  let poseGenerationMismatchFrames = 0;
  let poseGenerationMismatchLiveFrames = 0;
  let posePeekWrites = -1;
  let posePeekChangedAtMs = -1;

  function receiveFlightActionReceipts(msg) {
    const records = msg.records;
    if (laneClosed || !Array.isArray(records) || records.length === 0 || records.length > flightActionReceiptLimit) return;
    if (!records.every((record, index) => record?.sequence === flightActionSequence + index + 1
        && (record.status === 'applied' || record.status === 'rejected')
        && Number.isSafeInteger(record.context) && Number.isSafeInteger(record.tick))) {
      invalidFlightActionBatches++;
      return;
    }
    flightActionSequence = records.at(-1).sequence;
    flightActionReceipts.push(...records);
    if (flightActionReceipts.length > flightActionReceiptLimit) {
      flightActionReceipts.splice(0, flightActionReceipts.length - flightActionReceiptLimit);
    }
    // The shared draw packet may reach the window before the matching receipt message.
    for (const record of records) {
      const slot = record.sequence % flightActionReceiptLimit;
      if (actionPictureSeq[slot] !== record.sequence) continue;
      notePresentedAction(record, actionPictureTick[slot], actionPictureAt[slot]);
      actionPictureSeq[slot] = 0;
    }
  }

  function notePresentedAction(record, tick, submittedAtMs) {
    if (record.status === 'applied' && record.tick <= tick && Number.isFinite(record.capturedAt)) {
      state.hitchRecorder?.noteInputToPhoton(submittedAtMs - record.capturedAt);
    }
  }

  function noteFlightPictureInputs(receipt) {
    const end = receipt.resolvedInputSequence;
    if (!Number.isSafeInteger(end) || end <= presentedActionSequence) return;
    const first = Math.max(presentedActionSequence + 1, end - flightActionReceiptLimit + 1);
    const firstReceived = flightActionSequence - flightActionReceipts.length + 1;
    for (let seq = first; seq <= end; seq++) {
      const record = flightActionReceipts[seq - firstReceived];
      if (record) notePresentedAction(record, receipt.coverageTick, receipt.submittedAtMs);
      else if (seq > flightActionSequence) {
        const slot = seq % flightActionReceiptLimit;
        actionPictureSeq[slot] = seq;
        actionPictureTick[slot] = receipt.coverageTick;
        actionPictureAt[slot] = receipt.submittedAtMs;
      }
    }
    presentedActionSequence = end;
  }

  function receivePoseTransfer(msg) {
    if (laneClosed) return;
    poseReader.acceptTransfer(msg.buffer);
    poseTransferArrivals++;
    // Credit applies only to this replaceable table. The worker keeps stepping
    // and retains just the newest pending table while delivery is delayed.
    if (Number.isSafeInteger(msg.sequence)) {
      const ack = { kind: 'poseTableAck', sequence: msg.sequence };
      if (poseChannel) poseChannel.port1.postMessage(ack);
      else channel.post(ack);
    }
  }

  function receiveCombatDrawTransfer(msg) {
    if (laneClosed || !combatDrawEnabled) return;
    syncCombatDrawAdmission();
    const credit = combatFrameReceiver.acceptTransfer(msg);
    if (!credit) return;
    const ack = { ...credit, kind: 'combatDrawCredit' };
    if (poseChannel) poseChannel.port1.postMessage(ack, [ack.buffer]);
    else channel.post(ack, [ack.buffer]);
  }

  // entity:killed is a normal gameplay fact as well as a committed visual cue. The fast outcome
  // lane and the reliable FIFO both carry it; whichever arrives first claims this bounded key so
  // kill feed, XP and mission listeners run once at the earliest lane instead of once late plus once early.
  const earlyKillFactKeys = new Map();
  // Entity ids are RECYCLED (core/entity.js allocateEntityId), so a victim id alone can die many
  // times in one lifecycle. Both copies of one kill carry the same payload stamped at emit time by
  // the lane (occupantGeneration and simTime, laneSimulationService receipt), so key on those —
  // never on the lane's own tick/60 or the envelope time, which disagree after frozen steps.
  function killFactKey(payload) {
    if (!payload || typeof payload !== 'object') return null;
    const victim = payload.id ?? payload.targetId ?? payload.entityId ?? payload.entity?.id ?? null;
    if (victim == null) return null;
    const emitted = Number.isFinite(payload.simTime) ? payload.simTime.toFixed(4) : null;
    // Without an emit stamp there is no safe identity: never suppress such a kill.
    if (emitted == null && payload.occupantGeneration == null) return null;
    return [lifecycleGeneration, victim, payload.occupantGeneration ?? '', emitted ?? ''].join('|');
  }
  function claimKillFact(payload) {
    const key = killFactKey(payload);
    if (!key) return true;
    if (earlyKillFactKeys.has(key)) return false;
    earlyKillFactKeys.set(key, true);
    if (earlyKillFactKeys.size > 512) earlyKillFactKeys.delete(earlyKillFactKeys.keys().next().value);
    return true;
  }

  function emitEarlyKillFact(record) {
    if ((record?.factKind || record?.kind) !== 'entity:killed') return;
    const decoded = record.nativeImpact ? record.payload : remapEventPayload(record.payload);
    if (!claimKillFact(decoded)) {
      earlyKillFactDuplicates++;
      return;
    }
    const previousMode = state.mode;
    const world = state.world;
    const previousEnter = world?.enterSerial;
    if (record.mode) state.mode = record.mode;
    if (world && Number.isSafeInteger(record.enterSerial)) world.enterSerial = record.enterSerial;
    try {
      earlyKillFactsEmitted++;
      const factPayload = {
        ...decoded,
        reliableGameplayFact: true,
        earlyGameplayFact: true,
      };
      if (typeof bus.emitGameplayFact === 'function') bus.emitGameplayFact('entity:killed', factPayload);
      else bus.emit('entity:killed', factPayload);
    } finally {
      state.mode = previousMode;
      if (world) world.enterSerial = previousEnter;
    }
  }

  function dispatchRequiredCombatOutcome(outcome, coverage) {
    const render = state.render;
    const recovery = render?.contextRecovery;
    if (outcome.admissionGeneration !== drawAdmissionGeneration()
      || (outcome.world != null && outcome.world !== state.world?.currentSectorId)
        || recovery?.pending === true) {
      return false;
    }
    if (render?.renderer?.getContext?.()?.isContextLost?.() === true
        || (recovery?.generation > 0 && render.presentedContextGeneration !== recovery.generation)) return false;
    const type = outcome.kind;
    const decoded = outcome.nativeImpact ? outcome.payload : remapEventPayload(outcome.payload);
    if (COMMITTED_IMPACT_CUE_EVENTS.has(type)) {
      const prepared = presentedCombatCuePayload(type, decoded, render?.combatActors, outcome.tick);
      // A target that already left the presented roster must not gain a stale hit
      // flash. Dropping here still acknowledges the outcome: the picture is complete.
      if (prepared == null) return true;
      const committedPayload = {
        ...prepared,
        presentationCommitted: true,
        presentationCoverageTick: coverage.coverageTick,
        presentationEpoch: coverage.epoch,
        presentationTick: coverage.presentedTick,
      };
      bus.emitCommittedPresentation(type, committedPayload);
      return true;
    }
    const payload = type === 'tether:attached' || type === 'combat:fire' || type === 'combat:beamStop'
      ? { ...decoded, presentationCommitted: true, presentationEpoch: coverage.epoch }
      : type === 'ai:telegraph' || type === 'ai:doctrinePhase'
        ? { ...decoded, presentationCoverageTick: coverage.coverageTick, presentationEpoch: coverage.epoch }
        : decoded;
    const previousMode = state.mode;
    const world = state.world;
    const previousEnter = world?.enterSerial;
    const suppressed = suppressedForwardTypes.get(type) | 0;
    if (outcome.mode) state.mode = outcome.mode;
    if (world && Number.isSafeInteger(outcome.enterSerial)) world.enterSerial = outcome.enterSerial;
    suppressedForwardTypes.set(type, suppressed + 1);
    try { bus.emit(type, payload); }
    finally {
      suppressedForwardTypes.set(type, suppressed);
      state.mode = previousMode;
      if (world) world.enterSerial = previousEnter;
    }
  }

  function acknowledgeRequiredOutcomes(repeat = false) {
    const credit = requiredOutcomes?.acknowledgement();
    if (!credit || (!repeat && lastOutcomeAck?.epoch === credit.epoch && lastOutcomeAck.sequence === credit.sequence)) return;
    const message = { kind: 'requiredOutcomeAck', ...credit };
    if (poseChannel) poseChannel.port1.postMessage(message);
    else channel.post(message);
    lastOutcomeAck = credit;
  }

  function receiveRequiredGameplayFact(message) {
    if (laneClosed || message?.factKind !== 'entity:killed') return;
    syncCombatDrawAdmission();
    if (!Number.isSafeInteger(message.lifecycleGeneration) || message.lifecycleGeneration !== lifecycleGeneration
        || message.epoch <= combatDrawRetiredEpoch) {
      requiredOutcomeAdmissionRefusals++;
      return;
    }
    requiredGameplayFactsReceived++;
    emitEarlyKillFact(message);
  }

  function receiveRequiredCombatOutcomes(message) {
    if (laneClosed || !requiredOutcomes) return;
    syncCombatDrawAdmission();
    if (message.epoch <= combatDrawRetiredEpoch || message.admissionGeneration !== drawAdmissionGeneration()) {
      requiredOutcomeAdmissionRefusals++;
      return;
    }
    if (requiredOutcomes.accept(message)) acknowledgeRequiredOutcomes(true);
  }

  // Bolts, beams and the tether line come from the render table: the newest slot is the poses'
  // own tick, written in the same window, so the rope, the beam and the bolt are drawn from the
  // same moment as the ships they join. The floor keeps a world that was closed (New Game,
  // Continue) from feeding its last slots into the next one.
  const renderTableReader = renderTableForWorker ? createRenderTableReader(renderTableForWorker) : null;
  const renderTableOut = {};
  let rosterFromTable = false;
  // On only when the worker really writes the table (ready says renderTable:true); else the packet feeds.
  let renderTableFed = false;
  let renderTableFloor = { epoch: 0, publish: -1 };
  function renderTableFloorNow() {
    const slot = renderTableReader?.latest(renderTableOut).slot;
    return slot?.valid ? { epoch: slot.epoch, publish: slot.publish } : { epoch: 0, publish: -1 };
  }
  function feedRenderTable(held) {
    if (!renderTableFed || !renderTableReader || !combatFrameView) return;
    const slot = rosterFromTable ? poseFeed.snapshot : renderTableReader.latest(renderTableOut).slot;
    // Continue can have published its only slot before the window changed
    // admission. Only the exact sealed publication can pass that floor.
    if (!slot?.valid || (!held && (slot.epoch < renderTableFloor.epoch
        || (slot.epoch === renderTableFloor.epoch && slot.publish <= renderTableFloor.publish)))) return;
    const worldEpoch = held?.epoch ?? combatActorView.epoch;
    combatFrameView.projectiles.applyTable(slot, worldEpoch);
    combatFrameView.beams.applyTable(slot);
    combatFrameView.line.applyTable(slot, worldEpoch);
  }

  function syncCombatDrawAdmission() {
    if (!combatDrawEnabled || currentDrawAdmission()) return;
    poseFacadePending = true;
    closeCombatPictureSource();
    // New Game, Again and Continue stage their first scene while their clock is held.
    // The previous epoch cannot mask the new world's prepared births in that window.
    combatDrawAdmissionGeneration = drawAdmissionGeneration();
    combatDrawRetiredEpoch = Math.max(combatDrawRetiredEpoch, combatDrawObservation?.epoch ?? 0);
    if (combatDrawRetiredEpoch > 0) requiredOutcomes.reset(combatDrawRetiredEpoch + 1);
    combatFrameReceiver.retire(combatDrawRetiredEpoch);
    combatDrawObservation = null;
    combatFrameView.clear();
    renderTableFloor = renderTableFloorNow();
    dirtyActorPoseIds.clear();
    dirtyActorAngleIds.clear();
    newerLegacyPoseIds.clear();
    retainedLegacyActorPoses.clear();
    legacyFacadePoses = new WeakMap();
    newestUncoveredLegacyTick = -1;
    state.masslineAcquisition = null;
  }
  // Coast state for the table feed. The pack stream glides through worker silence via the
  // snapshot fence; the pose table is latest-wins, so without this a stalled write froze
  // every table-fed body dead while the fence-fed picture kept gliding (owner bug
  // 2026-11-21: drawn ship poses 1.4 s stale in the no-freeze gate). Same glide law as the
  // fence: velocity decays with the shared tau, so silence reads as bodies easing to a
  // glide — never a hard stop — and fresh writes (age under one interval) apply untouched.
  const flightPictureStale = createFlightPictureWatchdog();
  function resetFlightPictureHold() {
    flightPictureStale(0, false);
    clearWorldHoldPlate();
  }
  function peekPoseWrites() {
    if (rosterFromTable) return renderTableReader.peekPublish();
    if (poseShared) return poseReader.peekWrites();
    return poseTransferArrivals;
  }
  const dirtyActorPoseIds = new Set();
  const dirtyActorAngleIds = new Set();
  const newerLegacyPoseIds = new Set();
  // The table can omit a life as soon as its worker packet is published, before
  // transfer credit delivers that picture here. Keep the last usable exact
  // compatibility pose until the accepted draw covers it.
  const retainedLegacyActorPoses = new Map();
  let legacyFacadePoses = new WeakMap();
  let newestUncoveredLegacyTick = -1;

  function actorPoseForId(id) {
    return combatActorView.byId.get(id) ?? combatActorView.handbackPoses.get(id);
  }

  function actorPoseForFacade(row) {
    if (!combatActorView?.active || !row?.pos || row.alive === false) return null;
    const actor = actorPoseForId(row.id);
    return actor && actor.occupantGeneration === row.occupantGeneration ? actor : null;
  }

  function foldLaneFacadePose(record, row) {
    poseFacadePending = true;
    applyFacadePose(readModel, record.entityId, record, row);
    noteFacadePoseChanged(row);
  }

  const structuralPlayerReceipts = new WeakMap();

  function applyLaneSpawnInfos(infos, currentState, worldGeneration, admissionGeneration) {
    poseFacadePending = true;
    applySpawnInfos(readModel, infos, currentState, worldGeneration,
      combatDrawEnabled ? (row, info) => {
        noteFacadePoseChanged(row);
        if (row.isPlayer === true && row.alive !== false && currentState === state
            && worldGeneration === lifecycleGeneration && admissionGeneration === drawAdmissionGeneration()
            && info.occupantGeneration === row.occupantGeneration && info.data != null
            && Number.isSafeInteger(info.visualRevision) && info.visualRevision >= 0) {
          structuralPlayerReceipts.set(row, { revision: info.visualRevision, lifecycle: worldGeneration,
            admission: admissionGeneration, generation: row.occupantGeneration, data: row.data });
        }
      } : null);
  }

  function coversStructuralHandback(row, visualRevision) {
    const receipt = structuralPlayerReceipts.get(row);
    return currentDrawAdmission() && readModel.entities.get(row.id) === row && receipt?.revision >= visualRevision
      && receipt.lifecycle === lifecycleGeneration && receipt.admission === combatDrawAdmissionGeneration
      && receipt.generation === row.occupantGeneration && receipt.data === row.data;
  }

  function destroyLaneEntities(ids) {
    applyDestroyIds(readModel, ids, state);
    if (retainedLegacyActorPoses.size) {
      for (const id of ids) retainedLegacyActorPoses.delete(id);
    }
  }

  function applyLaneEntityVitals(vitals, currentState, worldGeneration) {
    applyEntityVitals(readModel, vitals, currentState, worldGeneration,
      combatDrawEnabled ? noteFacadePoseChanged : null);
  }

  function noteFacadePoseChanged(row) {
    if (row.alive === false) legacyFacadePoses.delete(row);
    const retained = retainedLegacyActorPoses.size ? retainedLegacyActorPoses.get(row.id) : null;
    if (retained && (row.alive === false || row.occupantGeneration !== retained.occupantGeneration)) {
      retainedLegacyActorPoses.delete(row.id);
    }
    if (actorPoseForFacade(row)) dirtyActorPoseIds.add(row.id);
  }

  function noteFacadeAnglesChanged(row) {
    if (currentDrawAdmission() && actorPoseForFacade(row)) dirtyActorAngleIds.add(row.id);
  }

  function retireLegacyActorPoses() {
    for (const [id, pose] of retainedLegacyActorPoses) {
      const actor = actorPoseForId(id);
      if (!actor || actor.occupantGeneration !== pose.occupantGeneration || actor.birthTick !== pose.birthTick
        || actor.worldEpoch !== pose.epoch || combatActorView.coverageTick >= pose.tick) {
        retainedLegacyActorPoses.delete(id);
      }
    }
  }

  function rememberLegacyFacadePose(row, actor, tick, vx, vz) {
    let pose = legacyFacadePoses.get(row);
    if (!pose) {
      pose = { latestPos: {}, vel: {} };
      legacyFacadePoses.set(row, pose);
    }
    pose.occupantGeneration = row.occupantGeneration;
    pose.birthTick = actor?.birthTick ?? null;
    pose.epoch = combatActorView.epoch;
    pose.tick = tick;
    pose.latestPos.x = row.pos.x;
    pose.latestPos.y = row.pos.y;
    pose.latestPos.z = row.pos.z;
    pose.latestRot = row.rot;
    pose.latestBank = row.bank;
    pose.latestPitch = row.pitch;
    pose.vel.x = vx;
    pose.vel.z = vz;
    pose.angVel = row.angVel;
    if (actor) {
      retainedLegacyActorPoses.set(actor.id, pose);
      newerLegacyPoseIds.add(actor.id);
    } else if (tick > newestUncoveredLegacyTick) {
      newestUncoveredLegacyTick = tick;
    }
  }

  function adoptLegacyFacadePose(row, actor) {
    const pose = legacyFacadePoses.get(row);
    if (!pose || pose.occupantGeneration !== actor.occupantGeneration
      || (pose.epoch !== 0 && pose.epoch !== actor.worldEpoch)
      || (pose.birthTick !== null && pose.birthTick !== actor.birthTick)
      || pose.tick < actor.birthTick || pose.tick <= combatActorView.coverageTick) return null;
    pose.epoch = actor.worldEpoch;
    pose.birthTick = actor.birthTick;
    retainedLegacyActorPoses.set(actor.id, pose);
    return pose;
  }

  function applyPoseFeedToFacade(snap) {
    const rows = snap.rows;
    const entities = readModel.entities;
    let touched = 0;
    for (let i = 0, o = 0; i < snap.count; i++, o += (snap.stride ?? POSE_ROW_STRIDE)) {
      const row = entities.get(rows[o]);
      if (!row || row.alive === false || !row.pos) continue;
      const occupant = rows[o + 2];
      if (occupant > 0 && Number.isSafeInteger(row.occupantGeneration) && row.occupantGeneration !== occupant) continue;
      const life = rosterFromTable && leanActive && lean.lifeOf(row.id);
      if (life && life.gen !== rows[o + RENDER_ROW.GENERATION]) continue;
      const actor = actorPoseForFacade(row);
      if (actor) {
        const retained = retainedLegacyActorPoses.get(row.id);
        if (occupant !== actor.occupantGeneration || combatActorView.coverageTick >= snap.tick
          || (retained && retained.tick > snap.tick)) continue;
      }
      // One pass over the presented lives. The compact transfer has the same pose
      // prefix but no hull fractions or throttle after it.
      applyFacadeHotFields(row, rows[o + 3], rows[o + 4], rows[o + 5], rows[o + 6],
        rows[o + 7], rows[o + 8], rows[o + 9], rows[o + 10], rows[o + 11],
        rosterFromTable ? rows[o + RENDER_ROW.HULL] : undefined,
        rosterFromTable ? rows[o + RENDER_ROW.SHIELD] : undefined,
        rosterFromTable ? rows[o + RENDER_ROW.THROTTLE] : undefined);
      // A first combat packet can be in flight before this exact legacy row
      // arrives. Record it even before the packet establishes actor ownership.
      if (combatDrawEnabled && occupant > 0 && row.occupantGeneration === occupant) {
        rememberLegacyFacadePose(row, actor, snap.tick, rows[o + 9], rows[o + 10]);
      }
      touched++;
    }
    const player = snap.playerId > 0 ? entities.get(snap.playerId) : null;
    applyPosePlayerScalars(snap, player);
    poseFacadeRows = touched;
  }
  function writeCombatActorFacadePose(row, pose) {
    const { x, y, z } = pose.latestPos;
    if (!row.prevPos) row.prevPos = { x: row.pos.x, y: row.pos.y, z: row.pos.z };
    if (row.pos.x !== x || row.pos.y !== y || row.pos.z !== z) {
      row.prevPos.x = row.pos.x; row.prevPos.y = row.pos.y; row.prevPos.z = row.pos.z;
      row.pos.x = x; row.pos.y = y; row.pos.z = z;
    }
    if (row.rot !== pose.latestRot) { row.prevRot = row.rot; row.rot = pose.latestRot; }
    restoreActorFacadeAngles(row, pose);
    if (row.vel) {
      row.vel.x = pose.vel.x;
      if (pose.vel.y !== undefined) row.vel.y = pose.vel.y;
      row.vel.z = pose.vel.z;
    }
    row.angVel = pose.angVel;
  }

  function publishCombatActorFacadePoses(accepted, skipFreshLegacy) {
    if (!accepted && !dirtyActorPoseIds.size && !dirtyActorAngleIds.size) return 0;
    let touched = 0;
    if (accepted) {
      const holdingLegacy = retainedLegacyActorPoses.size > 0;
      const mayAdoptLegacy = newestUncoveredLegacyTick > combatActorView.coverageTick;
      for (const actor of combatActorView.poseEntities) {
        if (skipFreshLegacy && newerLegacyPoseIds.has(actor.id)) continue;
        const legacy = holdingLegacy ? retainedLegacyActorPoses.get(actor.id) : null;
        if (legacy && !dirtyActorPoseIds.has(actor.id) && !dirtyActorAngleIds.has(actor.id)) continue;
        const row = readModel.entities.get(actor.id);
        if (!row?.pos || row.alive === false || row.occupantGeneration !== actor.occupantGeneration) continue;
        if (!legacy || dirtyActorPoseIds.has(actor.id)) {
          const prior = !legacy && mayAdoptLegacy ? adoptLegacyFacadePose(row, actor) : null;
          writeCombatActorFacadePose(row, legacy ?? prior ?? actor);
        } else {
          restoreActorFacadeAngles(row, legacy);
        }
        touched++;
      }
    } else {
      for (const id of dirtyActorPoseIds) {
        if (skipFreshLegacy && newerLegacyPoseIds.has(id)) continue;
        const row = readModel.entities.get(id);
        const actor = actorPoseForFacade(row);
        if (!actor) continue;
        writeCombatActorFacadePose(row, retainedLegacyActorPoses.get(id) ?? actor);
        touched++;
      }
      // The ship pitch presenter may decorate the shared façade after this
      // boundary. Restore only the angles it changed for the next callback.
      for (const id of dirtyActorAngleIds) {
        if (dirtyActorPoseIds.has(id) || (skipFreshLegacy && newerLegacyPoseIds.has(id))) continue;
        const row = readModel.entities.get(id);
        const actor = actorPoseForFacade(row);
        if (!actor) continue;
        restoreActorFacadeAngles(row, retainedLegacyActorPoses.get(id) ?? actor);
        touched++;
      }
    }
    dirtyActorPoseIds.clear();
    dirtyActorAngleIds.clear();
    return touched;
  }

  function restoreActorFacadeAngles(row, pose) {
    row.bank = pose.latestBank;
    row.pitch = pose.latestPitch;
  }
  // Weapon-VFX projectiles are not journaled bodies, so the pose table does not carry them; they
  // arrive by reply. Between replies (or while replies lag) each one flies on from its last reply
  // state along its own velocity at the table's sim time, instead of hanging mid-air.
  const projectileBases = new Map();
  function stampProjectileBases(simTime) {
    const t = Number.isFinite(simTime) ? simTime : 0;
    for (const [id, row] of readModel.weaponVfxProjectiles) {
      let b = projectileBases.get(id);
      if (!b) projectileBases.set(id, b = { x: 0, y: 0, z: 0, t: 0 });
      b.x = row.pos.x; b.y = row.pos.y; b.z = row.pos.z; b.t = t;
    }
    for (const id of projectileBases.keys()) if (!readModel.weaponVfxProjectiles.has(id)) projectileBases.delete(id);
  }
  function flyProjectilesTo(simTime) {
    if (!readModel.weaponVfxProjectiles.size || !Number.isFinite(simTime)) return;
    for (const [id, row] of readModel.weaponVfxProjectiles) {
      const b = projectileBases.get(id);
      if (!b || row.alive === false) continue;
      const age = Math.min(0.5, Math.max(0, simTime - b.t));
      row.prevPos.x = row.pos.x; row.prevPos.z = row.pos.z;
      row.pos.x = b.x + row.vel.x * age;
      row.pos.z = b.z + row.vel.z * age;
    }
  }
  function outcomeCoverageWithPresentedClock(coverage) {
    if (!coverage || !combatFrameView) return coverage;
    if (Number.isFinite(coverage.presentedTimeS)) {
      // A worker-owned picture reports the sim moment it drew. Name it as a committed tick from
      // this lane's sample history: the tick counter also runs through frozen steps.
      const presentedTick = combatFrameView.projectiles.tickAt(coverage.presentedTimeS);
      return presentedTick >= 0 ? { ...coverage, presentedTick } : coverage;
    }
    return combatFrameView.outcomeCoverage(coverage);
  }

  // One presentation clock for the fight. The renderer has just sampled its snapshot fence for
  // this frame: ships are drawn at the fence's presented time and the player's ship at its lead
  // time. Bolts, combat actors and impact cues take those same two clocks here, before the VFX
  // update reads them, so a bolt leaves the gun that is drawn and its flash lands with it.
  function presentCombatOnDrawnClock(fence = getLatestSnapshotFence()) {
    if (!combatFrameView || !fence || state.mode !== 'flight') return;
    if (!combatFrameView.presentOnClock(fence.presentedTimeS, fence.leadTimeS)) return;
    if (combatDrawObservation && requiredOutcomes && state.render?.contextRecovery?.pending !== true
        && requiredOutcomes.cover(outcomeCoverageWithPresentedClock(combatDrawObservation))) {
      acknowledgeRequiredOutcomes();
    }
  }

  function projectPoseFeed(now) {
    poseProjectionDeferred = false;
    if (combatFrameView && !combatFrameView.presentOnClock(poseFeed.displayTimeS)) {
      const displayTime = globalThis.performance?.timeOrigin + now;
      combatFrameView.present(displayTime, state.mode === 'flight' ? state.timeScale : 0, true);
    }
    if (combatDrawObservation && state.render?.contextRecovery?.pending !== true) {
      if (requiredOutcomes.cover(outcomeCoverageWithPresentedClock(combatDrawObservation))) acknowledgeRequiredOutcomes();
    }
    poseFacadeRows = 0;
    // Older workers can supply the render groups separately from their pose stream.
    if (leanActive && !rosterFromTable) poseFacadeRows += lean.copyTableToFacade(leanFacadeRowOwnedElsewhere);
    if (poseFeed.active) {
      // The same table laid over an untouched façade is a no-op: skip it (and keep the
      // fresh-legacy set the last real pass built, which the actor pass below still reads).
      if (poseFacadePending || combatActorProjectionPending) {
        poseFacadePending = false;
        newerLegacyPoseIds.clear();
        applyPoseFeedToFacade(poseFeed.snapshot);
      }
      if (!combatDrawEnabled) flyProjectilesTo(poseFeed.snapshot.simTime);
    } else {
      newerLegacyPoseIds.clear();
      poseFacadePending = true;
    }
    poseFacadeRows += publishCombatActorFacadePoses(combatActorProjectionPending, true);
    combatActorProjectionPending = false;
  }

  function readPoseFeed(deferPoseProjection = false, beforeProjection = null) {
    if (gameplayFactReader) {
      for (const fact of gameplayFactReader.read()) receiveRequiredGameplayFact(fact);
    }
    poseFeed.advanced = false;
    if (laneClosed || !ready) {
      poseFeed.active = false;
      poseFacadePending = true;
      poseProjectionDeferred = false;
      combatActorProjectionPending = false;
      resetFlightPictureHold();
      beforeProjection?.(false);
      setActivePoseFeed(poseFeed);
      return;
    }
    const now = nowMs();
    const { snapshot, advanced } = (rosterFromTable ? renderTableReader : poseReader).read(now);
    poseFeed.snapshot = snapshot;
    poseFeed.frame++;
    poseFeed.advanced = advanced;
    syncCombatDrawAdmission();
    const held = rosterFromTable && currentContinue()?.receipt ? matchContinuePicture() : null;
    const wasActive = poseFeed.active;
    poseFeed.active = snapshot.valid === true && (snapshot.lifecycleGeneration === lifecycleGeneration || !!held);
    if (advanced || poseFeed.active !== wasActive) poseFacadePending = true;
    const combatDraw = combatFrameReceiver?.read();
    // A packet can outlive its lifecycle between transport receipt and projection. Continue's
    // sealed restore sample is held by the worker until this window paints it and sends readiness.
    const acceptedCombatDraw = combatDraw && combatDraw.epoch > combatDrawRetiredEpoch
      && (combatDraw.lifecycleGeneration === lifecycleGeneration
        || matchesContinuePicture(combatDraw, currentContinue()?.receipt))
      && combatFrameView.applyAccepted(combatDraw, combatDrawAdmissionGeneration);
    if (poseFeed.active) feedRenderTable(held);
    if (acceptedCombatDraw) {
      combatActorProjectionPending = true;
      if (retainedLegacyActorPoses.size) retireLegacyActorPoses();
      state.masslineAcquisition = combatFrameView.acquisition;
      combatDrawObservation = combatFrameView.observation;
      if (!rosterFromTable) matchContinuePicture();
      const restore = currentContinue();
      if (restore?.picture?.epoch === combatDraw.epoch && combatDraw.gameplayCommit > 0) restore.started = true;
    }
    // Audit B1: a generation mismatch (main bumped its lifecycle, the worker has not stepped with
    // it yet) puts this frame back on the journal path. Count it so it can never hide.
    if (snapshot.valid === true && !poseFeed.active) {
      poseGenerationMismatchFrames++;
      if (state && state.mode === 'flight' && Number(state.timeScale) > 0) poseGenerationMismatchLiveFrames++;
    }
    if (poseFeed.active) {
      poseFeedFrames++;
      if (advanced) poseFeedLastAdvanceAtMs = now;
      // The table carries the worker's applied-command watermark, so a lagging reply stream
      // cannot make the command watchdog declare a live worker dead.
      if (snapshot.appliedCommandSequence > workerClockLastAppliedCommandSequence) {
        releaseWorkerClockCommand(snapshot.appliedCommandSequence);
      }
    }
    const screenOpen = !!state.ui?.screenStack?.length;
    const recovery = state.render?.contextRecovery;
    const stagedRestore = held || (currentContinue()?.picture?.epoch === combatDrawObservation?.epoch
      && combatDrawObservation?.gameplayCommit === 0);
    const wantsPicture = workerClockRequested === true && state.mode === 'flight' && Number(state.timeScale) > 0
      && !screenOpen && state.ui?.docked !== true && !stagedRestore
      && recovery?.simPaused !== true && recovery?.pending !== true;
    let hasLivePacket = false;
    let hasFreshPacket = false;
    if (wantsPicture) {
      const timeOrigin = globalThis.performance?.timeOrigin;
      const picture = currentWindowFlightPicture(combatDrawObservation, drawAdmissionGeneration(),
        lifecycleGeneration, combatDrawRetiredEpoch);
      const actor = combatActorView?.byId.get(picture?.playerId);
      const packetAt = actor?.isPlayer === true && combatActorView.owns(actor.id, actor.occupantGeneration)
        && picture && combatActorView.epoch === picture.epoch && Number.isFinite(timeOrigin)
        ? picture.timeOrigin + picture.monotonicMs - timeOrigin : null;
      // Use the table accepted for this frame whenever the committed picture has not yet
      // established a live player actor. A picture can be valid before its player recipe/row
      // arrives during authored-visual staging; treating that incomplete picture as a freshness
      // source leaves the hold plate up forever while the worker is publishing fresh poses.
      // Rejected transfers and unsampled shared writes still do not refresh the picture.
      const legacyAt = poseFeed.active && !Number.isFinite(packetAt) ? snapshot.advancedAtMs : null;
      hasLivePacket = Number.isFinite(packetAt);
      hasFreshPacket = hasLivePacket && now - packetAt <= WORLD_HOLD_PLATE_MS;
      prepareWorldHoldPicture(flightPictureStale(now, true, packetAt, legacyAt, Number(state.timeScale)));
    } else {
      resetFlightPictureHold();
    }
    beforeProjection?.(hasFreshPacket);
    // Input and receipt freshness advance on every callback. Interpolating and
    // writing the compatibility pose view belongs to the actual picture.
    poseProjectionDeferred = deferPoseProjection && hasLivePacket && !worldHoldPlateVisible()
      && state.mode === 'flight' && state.timeScale > 0 && !state.ui?.screenStack?.length
      && state.ui?.docked !== true && state.render?.contextRecovery?.pending !== true;
    if (poseProjectionDeferred) poseFacadeRows = 0;
    else projectPoseFeed(now);
    setActivePoseFeed(poseFeed);
  }

  if (typeof window !== 'undefined' && (typeof __SPACEFACE_DEV__ === 'undefined' || __SPACEFACE_DEV__)) {
    window.__SF_LANE_FLIGHT_TIMING__ = (startMs, endMs) => {
      if (laneClosed || !ready || !Number.isFinite(startMs) || !Number.isFinite(endMs)) return null;
      const seq = nextToken();
      return new Promise((resolve) => {
        const timer = setTimeout(() => { pending.delete(seq); resolve(null); }, 5000);
        const complete = message => { clearTimeout(timer); resolve(message?.timing ?? null); };
        pending.set(seq, { kind: 'flightTiming', resolve: complete, reject: complete });
        try {
          channel.post({ kind: 'laneFlightTiming', seq, fromEpochMs: performance.timeOrigin + startMs,
            toEpochMs: performance.timeOrigin + endMs });
        } catch {
          pending.delete(seq);
          complete(null);
        }
      });
    };
  }

  function failLane(message, site) {
    if (laneClosed) return;
    laneError = String(message).slice(0, 240);
    laneErrorSite = site || null;
    close();
    // No admission gate may wait on a dead lane: the veil turns this into gate rejections
    // and shows the load-error screen with the reason instead of hanging (design call 21:55).
    try { bus?.emit?.('sim:laneFailed', { error: laneError, site: laneErrorSite }); } catch (_) { /* the lane dies either way */ }
  }
  function assertLaneOpen() {
    if (laneClosed) {
      const why = laneError ? ` — ${laneError}` : '';
      throw new Error(`SimulationRunner is closed${why}`);
    }
  }

  channel.onMessage((msg) => { onChannelMessage(msg); });
  if (typeof channel.onError === 'function') {
    channel.onError((error) => {
      failLane(`sim worker error: ${(error && error.message) || error || 'unknown'}`);
    });
  }

  function onChannelMessage(msg, releasingHeldReply = false) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.kind === 'boot') return;
    if (channelTerminated) return;
    if (laneClosed) {
      if (laneError || msg.kind === 'error') return;
      if (msg.kind === 'bye') {
        if (pending.get(msg.seq)?.kind !== 'shutdown') return;
        pending.delete(msg.seq);
        terminateChannel(msg);
      } else {
        applyClosingStorage(msg);
      }
      return;
    }
    if (msg.kind === 'poseTable') {
      receivePoseTransfer(msg);
      return;
    }
    if (msg.kind === 'combatDrawSpare') {
      // Setup traffic: a spare shared packet held here so a later epoch can be announced by id
      // through the reply ring the frame drains.
      if (Number.isSafeInteger(msg.id) && msg.descriptor) {
        combatDrawSpares.set(msg.id, msg.descriptor);
        try { channel.post({ kind: 'combatDrawSpareAck', id: msg.id }); } catch (_) { /* worker gone */ }
      }
      return;
    }
    if (msg.kind === 'combatDrawShared') {
      let envelope = msg;
      if (Number.isSafeInteger(msg.spareId)) {
        const descriptor = combatDrawSpares.get(msg.spareId);
        combatDrawSpares.delete(msg.spareId);
        if (!descriptor) return;
        envelope = { ...msg, descriptor };
      }
      syncCombatDrawAdmission();
      combatFrameReceiver?.bindShared(envelope);
      return;
    }
    if (msg.kind === 'combatDrawPacket') {
      receiveCombatDrawTransfer(msg);
      return;
    }
    if (msg.kind === 'requiredCombatOutcomes') {
      receiveRequiredCombatOutcomes(msg);
      return;
    }
    if (msg.kind === 'requiredGameplayFact') {
      receiveRequiredGameplayFact(msg);
      return;
    }
    if (msg.kind === 'flightActionReceipts') {
      receiveFlightActionReceipts(msg);
      return;
    }
    if (msg.kind === 'continuePictureStaged') {
      receiveContinuePicture(msg);
      return;
    }
    if (msg.kind === LEAN_DURABLE_KIND) {
      receiveLeanDurable(msg);
      return;
    }
    if (msg.kind === 'laneHeartbeatSample') {
      if (livenessHeartbeat && msg.motionSampleId === livenessHeartbeat.id) {
        livenessHeartbeat = null;
        return;
      }
      if (openFreeze?.motionSampleId === msg.motionSampleId) {
        const { kind, ...sample } = msg;
        openFreeze.workerLive = { ...sample, receivedAtMs: nowMs() };
        // The direct heartbeat sample is deliberately outside the delayed pose/reply stream. A
        // matching lifecycle fence plus the worker's cumulative applied-command watermark is
        // enough to release that command's watchdog even when its clock reply is still stale;
        // never trust a sample from another lifecycle to clear a live command flight.
        if (msg.lifecycleGeneration === lifecycleGeneration
            && Number.isSafeInteger(msg.appliedCommandSequence)) {
          workerClockLastAppliedCommandSequence = Math.max(workerClockLastAppliedCommandSequence,
            msg.appliedCommandSequence);
          releaseWorkerClockCommand(msg.appliedCommandSequence);
        }
      }
      return;
    }
    if (msg.kind === 'error') {
      const tracked = pending.get(msg.seq);
      if (tracked) { pending.delete(msg.seq); tracked.reject?.(new Error(msg.message || 'worker error')); }
      failLane(`sim worker directive failed: ${msg.message || 'unknown'}`, msg.stack || null);
      return;
    }
    const tracked = pending.get(msg.seq);
    if (!tracked) return;
    pending.delete(msg.seq);
    try {
      if (msg.kind === 'ready') {
        // The worker's boot rehearsal receipt (how long, how many steps), for the lane probes.
        if (msg.bootRehearsal && typeof window !== 'undefined') window.__SF_BOOT_REHEARSAL__ = msg.bootRehearsal;
        rosterFromTable = renderTableReader !== null && msg.leanTransport?.renderRoster === true;
        combatDrawEnabled = msg.combatDrawPackets === COMBAT_DRAW_PACKET_SCHEMA;
        if (combatDrawEnabled) {
          combatDrawAdmissionGeneration = drawAdmissionGeneration();
          combatFrameView = createCommittedCombatFrameView();
          renderTableFed = renderTableReader !== null && msg.leanTransport?.renderTable === true;
          combatFrameView.setTableFed(renderTableFed);
          combatFrameReceiver = createCommittedCombatFrameReceiver(combatFrameView, drawAdmissionGeneration);
          combatDrawView = combatFrameView.projectiles;
          combatActorView = combatFrameView.actors;
          combatBeamView = combatFrameView.beams;
          combatLineView = combatFrameView.line;
          combatActors = {
            entities: combatActorView.byId,
            get epoch() { return combatActorView.epoch; },
            get coverageTick() { return combatActorView.coverageTick; },
            get handbackPoses() { return combatActorView.handbackPoses; },
            get active() { return currentDrawAdmission() && combatActorView.active; },
            owns: combatActorView.owns,
            handedBack: combatActorView.handedBack,
            removedAt: combatActorView.removedAt,
            coversStructuralHandback,
            noteFacadeAnglesChanged,
          };
          state.render.combatActors = combatActors;
          combatBeams = {
            beams: combatBeamView.beams,
            get active() { return currentDrawAdmission() && combatBeamView.sequence > 0; },
            get epoch() { return combatBeamView.epoch; },
            get sequence() { return combatBeamView.sequence; },
            get tick() { return combatBeamView.tick; },
          };
          state.render.combatBeams = combatBeams;
          requiredOutcomes = createRequiredCombatOutcomeConsumer({
            dispatch: dispatchRequiredCombatOutcome,
            ridesLeadClock: (record) => combatCueRidesLeadClock(record.kind, record.payload,
              combatDrawObservation?.playerId ?? state.playerId),
            onAccept: (record) => {
              combatFrameView.noteOutcome(record);
              emitEarlyKillFact(record);
            },
          });
          combatLine = {
            get managed() { return currentDrawAdmission() && combatLineView.managed; },
            get tether() { return currentDrawAdmission() ? combatLineView.tether : null; },
            get acquisition() { return currentDrawAdmission() ? state.masslineAcquisition : null; },
          };
          state.render.combatLine = combatLine;
          state.weaponVfxProjectiles = combatDrawView.entities;
        }
        applyInitReply(msg);
        if (leanRequested && msg.leanTransport?.enabled !== true) {
          // The worker-local lane publishes only through the lean table: a worker that answers
          // ready without it would step and publish nothing. Fail loud, not frozen.
          const lt = msg.leanTransport;
          failLane(`sim worker lean transport unavailable: ${lt?.initError || lt?.tableError || (lt ? 'not enabled' : 'ready carried no lean block')}`, 'ready');
          tracked.reject?.(new Error('sim worker lean transport unavailable'));
          return;
        }
        if (leanRequested) startLeanTransport(msg);
        else leanReady = msg.leanTransport ?? null;
        ready = true;
        tracked.resolve?.(msg);
        // The clock-start cascade the retired pump scheduler carried in worker-local
        // mode: the first control post plus the zero-step flush of anything queued
        // before readiness.
        if (workerClockMode === 'worker-local' && workerClockRequested) {
          postWorkerClockControl();
          flushDirectives();
        }
        if ((typeof __SPACEFACE_DEV__ === 'undefined' || __SPACEFACE_DEV__)) scheduleFreezeSample();
      } else if (msg.kind === 'done') {
          try {
          applyLaneSaveStorageOps(msg.storageOps, laneSaveRelayFallback,
            laneSaveStorageFailures, acknowledgeLaneSaveStorage);
        } catch (_) { /* a durable-relay fault must not hold teardown */ }
        tracked.resolve?.(msg);
      } else {
        tracked.resolve?.(msg);
      }
    } catch (error) {
      tracked.reject?.(error);
      failLane(`sim worker reply apply failed: ${(error && error.message) || error}`,
        error && error.stack ? String(error.stack) : null);
      return;
    }
    flushDirectives();
  }

  

  // NO-FREEZE step 3: reliable replies apply in arrival order under a per-frame budget. One reply
  // always applies per frame (progress is guaranteed); beyond REPLY_APPLY_BUDGET_MS the rest wait
  // for the next frame instead of blocking it. ACKs follow what was actually applied. When behind,
  // ambient impact sparks older than REPLY_COSMETIC_STALE_MS are dropped (never gameplay events).
  const REPLY_COSMETIC_STALE_MS = 250;
  let appliedSimulationTimeEffects = null;
  // Event-granular budget (frame engineer, 2026-11-22). One reply's events used to replay as one
  // block however long its listeners took (100-228 ms seen at run start). In live flight the
  // replay now stops once REPLY_APPLY_BUDGET_MS is spent and the rest of that reply's events run
  // on the following frames, in order, before any later reply is applied.
  // A parked reply can hold a spawn or despawn off the mirror; with replies now pulled by the frame
  // this is the remaining delay before a body appears or leaves, so it finishes whole sooner.
  
  // The mirror phase gets its own (smaller) budget so it can suspend mid-phase even for
  // replies whose event list must replay atomically — lifecycle events keep their ordering
  // contract because the mirror still completes before the first event replays.
  
  
  // Purely cosmetic fire-and-forget cues — VFX sparks, one-shot sounds and screen
  // shakes with no sim-visible state and no lifecycle meaning. Once a reply is stale
  // these are worse replayed late than dropped; presentation:caption stays kept —
  // it carries story/faction text the player reads, not a flash.
  const REPLY_STALE_COSMETIC_EVENTS = new Set([
    'audio:cue',
    'presentation:vfxCue',
    'presentation:cue',
    'camera:shake',
  ]);
  // Latest-wins dedupe for a stale reply: per-entity "something changed — re-read
  // it" notifications whose newest copy supersedes every earlier one for the same
  // entity. Only non-lifecycle refresh types are listed, and an event whose entity
  // resolves to the player's own ship is never deduped — player-targeting and
  // lifecycle payloads always replay.
  const REPLY_SUPERSEDED_COSMETIC_EVENTS = new Set([
    'ship:appearanceChanged',
    'ship:livingHullChanged',
    'ship:massChanged',
    'ship:statsChanged',
    'ship:cargoCapChanged',
    'ship:slotsChanged',
  ]);
  
  // The indices of `events` that are stale cosmetics: one rule for the legacy reply (above) and
  // the lean ring drain (leanTransport.js, measured against the newest render-table sim time).
  // Null when nothing is stale.
  function staleCosmeticDrops(events, authoritativeSim, replyStale) {
    const staleEvent = (ev) => {
      if (!ev) return false;
      if (Number.isFinite(ev.s) && authoritativeSim != null) {
        return Math.max(0, authoritativeSim - ev.s) * 1000 >= REPLY_COSMETIC_STALE_MS;
      }
      return replyStale;
    };
    let anyStale = false;
    for (const ev of events) {
      if (staleEvent(ev)) { anyStale = true; break; }
    }
    if (!anyStale) return null;
    // Backward scan: the LAST copy of each (type, entity) key is the freshest;
    // every earlier copy is superseded and never needs dispatch. Keys resolve the
    // entity from shipId/id/entityId; a payload that names the player or carries
    // player-directed fields stays out of the key set entirely.
    let superseded = null;
    const playerId = state && state.playerId;
    const seen = new Set();
    for (let i = events.length - 1; i >= 0; i--) {
      const ev = events[i];
      if (!ev || !REPLY_SUPERSEDED_COSMETIC_EVENTS.has(ev.t) || !staleEvent(ev)) continue;
      const p = ev.p;
      if (p && (p.playerInvolved === true || p.playerId != null)) continue;
      const id = p && (p.shipId ?? p.id ?? p.entityId);
      if (id == null || (playerId != null && id === playerId)) continue;
      const key = ev.t + '|' + id + '|' + (ev.shipAppearanceGeneration ?? '');
      if (seen.has(key)) (superseded || (superseded = new Set())).add(i);
      else seen.add(key);
    }
    let drops = null;
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (!ev || !staleEvent(ev)) continue;
      const keep = superseded && superseded.has(i) ? false
        : ev.t === 'physics:impact' ? ev.p?.playerInvolved === true
          : !REPLY_STALE_COSMETIC_EVENTS.has(ev.t);
      if (!keep) (drops || (drops = new Set())).add(i);
    }
    return drops;
  }
  
  // Replies apply from the frame (frame engineer, 2026-11-22). The referee's most common long
  // frame was the frame callback followed, in the same frame, by a worker message task applying a
  // reply; and under load timers go unserved for seconds while frames and messages take every
  // turn. So in live flight, while frame boundaries keep arriving, the frame boundary is the only
  // place a reply is applied (one budget, at least one reply a frame); the message task enqueues
  // and the timer is only the fallback for when frames stop.
  const REPLY_FRAME_OWNS_WITHIN_MS = 350;
  const REPLY_FRAME_FALLBACK_MS = 120;
  let animationFrameAtMs = -Infinity;
  let replyFramePumpAtMs = -Infinity;
  let replyDeferredToFrame = 0;
  function frameOwnsReplyApply() {
    if (laneClosed || !ready || !state || state.mode !== 'flight') return false;
    // Only a real animation-frame loop owns the queue (presentationRunner stamps each callback): a
    // headless run or a test that calls advance() by hand still applies a reply as it arrives.
    if (nowMs() - animationFrameAtMs > REPLY_FRAME_OWNS_WITHIN_MS) return false;
    // A queue this deep means the frames are not keeping up at all: let any task help.
    return true;
  }
  
  // Called at every frame boundary: stamps the frame pump and serves the lane's wall-clock
  // sampler from the frame, because its timer can starve for seconds in a busy fight.
  let freezeSampledAtMs = -Infinity;
  function serviceFrameBoundary() {
    const now = nowMs();
    replyFramePumpAtMs = now;
    // Pull every reply the worker has published into the shared ring before anything reads
    // the mirror. This runs inside the animation-frame callback, so delivery never depends
    // on the task queue. The budgeted drain that follows applies them, and the frame's own
    // directive flush sends the one cumulative ACK.
    if (ready && !laneClosed && now - freezeSampledAtMs >= FREEZE_SAMPLE_MS) {
      freezeSampledAtMs = now;
      try { freezeSample(); } catch (_) { /* recorder only */ }
    }
  }


  function releaseWorkerClockCommand(appliedCommandSequence) {
    const flight = workerClockCommandFlight;
    if (!flight || !Number.isSafeInteger(appliedCommandSequence)
      || appliedCommandSequence < flight.commandSequence) return false;
    if (stallWatchdogTimer !== null) {
      clearTimeout(stallWatchdogTimer);
      stallWatchdogTimer = null;
    }
    // An older ACK releases only the watched fence. Keep a newer live batch's
    // original sent-time budget instead of declaring all controls complete.
    const latest = workerClockLatestCommandFlight;
    if (latest && appliedCommandSequence < latest.commandSequence) {
      workerClockCommandFlight = latest;
      watchFlight(latest);
      return false;
    }
    workerClockCommandFlight = null;
    workerClockLatestCommandFlight = null;
    workerClockCommandInFlight = false;
    workerClockCommandInFlightSequence = 0;
    return true;
  }

  // ---- SAB envelope reply pump (arena layout v2) ----------------------------------
  // The worker parks on the cmd ring post-arm; its tickDone replies arrive as
  // READY cells on the reply ring. The pump drains them into the same
  // onChannelMessage path postMessage uses (seq-keyed pending resolution,
  // releaseFlight, flushDirectives) and re-arms a non-blocking
  // Atomics.waitAsync so replies land without waiting for the next frame's
  // consume call. Where waitAsync is missing the pump degrades to the
  // per-frame drain inside consumeLatestCompletedTick.
  
  
  function postLaneDirective(msg) {
    channel.post(msg);
  }

  function postWorkerClockControl() {
    if (laneClosed || !ready || workerClockMode !== 'worker-local') return;
    const continueAdmissionReady = readyContinuePicture();
    displayClock?.reset(completedSteps());
    poseFeed.displayTimeS = NaN;
    lastHeartbeatFrameAt = null;
    postLaneDirective({
      kind: 'clockControl',
      targetTick: displayClock?.targetTick,
      seq: nextToken(),
      active: workerClockRequested === true,
      generation: workerClockGeneration,
      lifecycleGeneration,
      admissionGeneration: drawAdmissionGeneration(),
      continueAdmissionReady,
      timeScale: Number.isFinite(state.timeScale) ? state.timeScale : 0,
      timeEffectsSnapshot: readLocalTimeEffectsSnapshot(state),
    });
  }

  

  // ---- envelope queue (descriptor → wire via the shared ring) --------------------
  const envelopeRing = createSimCommandRing();
  const cursorScreen = { x: null, y: null, has: false };
  if (state.render) state.render.flightPointer = cursorScreen;
  let tetherPointerOnCanvas = false;
  const cursorRay = createPointerRay((ndc, out) => helpers.raycastToPlane(ndc, out));
  const cursorViewport = { w: 0, h: 0 };
  let cursorProjectionPending = false;
  let blurReleasePending = false;
  let lastGamepadFrame = null, lastGamepadPrompt = null, lastGamepadGeneration = -1;
  let lastCursorX = null, lastCursorZ = null, lastCursorGeneration = -1;
  let lastTetherX = null, lastTetherZ = null;
  let lastCameraFrame = null, lastCameraGeneration = -1;
  // The sink's return value is what the caller receives — for rpc descriptors
  // that is a promise resolved/rejected off the wire ack (laneRpc callers
  // like startNewGame await it), for everything else the ring's push result.
  let domSurface = null;
  const uninstallSink = installSimCommandSink((d) => enqueueDescriptor(d));
  function enqueueDescriptor(d) {
    if (laneClosed || !d) return null;
    const pointer = d.kind === 'domEvent' ? d.d : null;
    if (pointer?.type === 'blur' || pointer?.type === 'tetherPointerLeave') tetherPointerOnCanvas = false;
    if (pointer?.type === 'blur') cursorScreen.has = false;
    if (workerClockMode === 'worker-local' && combatDrawEnabled && d.kind === 'busEmit' && d.emit === 'game:load') {
      const admission = helpers?.reserveWorkerContinueTransition?.();
      if (Number.isSafeInteger(admission)) {
        state.render.continueAdmission = { admission, receipt: null, picture: null, submittedFrame: 0, uncoveredFrame: 0 };
        d = { ...d, payload: { ...d.payload, continueAdmission: admission } };
      }
    }
    if (state.render?.contextRecovery?.simPaused === true && d.kind === 'domEvent'
        && d.d?.type !== 'resize' && d.d?.type !== 'blur') return null;
    if (d.kind === 'domEvent' && (d.d?.type === 'touchFrame' || d.d?.type === 'touchThrow')) {
      const origin = globalThis.performance?.timeOrigin;
      d = { ...d, d: { ...d.d, tetherAttachment: captureDisplayedLineIdentity(state),
        capturedAt: Number.isFinite(origin) ? origin + nowMs() : null } };
    }
    if (workerClockMode === 'worker-local' && d.kind === 'domEvent') {
      // Preserve the boundary request if a prior worker command is still in
      // flight; the reply flush will project this batch before shipping it.
      cursorProjectionPending = true;
    }
    if (pointer && ['mousemove', 'pointermove', 'mousedown'].includes(pointer.type)) rememberPointerPosition(pointer);
    if (d.kind === 'rpc') {
      let resolveRpc;
      let rejectRpc;
      const rpcPromise = new Promise((resolve, reject) => {
        resolveRpc = resolve;
        rejectRpc = reject;
      });
      // Keep the promise itself so teardown can observe cancellation without
      // changing the rejection delivered to callers awaiting its result.
      pendingRpcs.set(d.id, {
        resolve: resolveRpc,
        reject: rejectRpc,
        promise: rpcPromise,
      });
      pushLaneCommand(envelopeRing, d);
      flushDirectives();
      return rpcPromise;
    }
    if (workerClockMode === 'worker-local' && d.kind === 'domEvent') {
      // NO-FREEZE step 4: input is state, not a queue. Pointer motion is latest-wins (movement
      // deltas summed) and rides the next presented frame's one batch; a key auto-repeat joins
      // that batch too. Neither mints a transport post, a raycast or a camera envelope by itself.
      const type = d.d?.type;
      if (type === 'mousemove' || type === 'pointermove') {
        coalescePointerMove(d);
        scheduleDomEventFlush(true);
        return true;
      }
      // Any other DOM event is an ordered edge: the pending pointer state lands first.
      flushPendingPointerMoves();
      if (d.d?.repeat === true) {
        const repeatQueued = pushLaneCommand(envelopeRing, d);
        scheduleDomEventFlush(true);
        return repeatQueued;
      }
    }
    const queued = pushLaneCommand(envelopeRing, d);
    if (pointer?.type === 'blur') {
      if (workerClockMode === 'worker-local') blurReleasePending = true;
      // A native focus pause may never dispatch DOM blur to the touch view. Clear the
      // source, then put its neutral frame directly after blur to re-arm fresh contacts.
      const frame = domSurface?.releaseHeldControls?.();
      if (frame) pushLaneCommand(envelopeRing, { kind: 'domEvent', d: { type: 'touchFrame', frame } });
    }
    if (workerClockMode === 'worker-local') {
      // Input/UI batches are a valid projection boundary. RPC-only batches
      // deliberately stay projection-free and preserve the command FIFO.
      // High-rate DOM streams flush on a short coalescing window — the paired
      // mousemove/pointermove listeners and drag-resizes otherwise mint one
      // transport post per raw event. Discrete user actions (keys, buttons,
      // blur) stay zero-latency and drag queued stream rows along.
      if (d.kind === 'domEvent' && DOM_COALESCED_TYPES.has(d.d?.type)) scheduleDomEventFlush();
      else flushDirectives({ projectCursor: d.kind === 'domEvent' });
    }
    // Input/UI descriptors should not wait for the next render callback while the worker owns
    // the clock. A single disposable zero-delay wake preserves FIFO order and coalesces pointer
    // motion without creating one timer per DOM event.
    if (queued != null && pointer?.tetherPreview?.submittedPicture === true) {
      registry?.get?.('masslineHud')?.acknowledgeLinePress?.(pointer);
    }
    return queued;
  }

  // ---- input boundary -------------------------------------------------------------
  const snapshotObserver = typeof onInputCommandSnapshot === 'function' ? onInputCommandSnapshot : null;
  const inputSnapshots = snapshotObserver ? createInputCommandSnapshotQueue(LANE_COMPLETED_TICK_CAPACITY) : null;
  let nextInputSequence = 0;
  let lastShippedTick = Number.isSafeInteger(state.tick) ? state.tick : 0;
  let boundaryCaptureCount = 0;
  let boundaryErrorCount = 0;
  let snapshotObserverErrors = 0;

  // ---- completedTick ring ------------------------------------------------------------
  const completedTicks = new Array(LANE_COMPLETED_TICK_CAPACITY);
  let completedRead = 0;
  let completedWrite = 0;
  let completedCount = 0;
  // rAF is allowed to stop presenting while the worker-local clock keeps the
  // authoritative sim moving. Keep the physical ring bounded, but retain a
  // single metadata tail once the ring is full. Journal packs/events are
  // already applied in reply order; this tail only coalesces the presentation
  // fence that tells the renderer which latest range is ready.
  let completedOverflow = null;
  let completedTickCoalescingEvents = 0;
  let completedTickCoalescedCount = 0;
  let completedFullRebuildsCoalesced = 0;
  let consumedTickCount = 0;
  let skippedPresentationTicks = 0;
  let lifecycleGeneration = 0;
  let ceresActuationTick = -1;
  // Public worker read snapshots are epoch-bound. A facade can reject an older receipt
  // during restore/new-game without mutating any mirrored authority state on main.
  if (helpers) helpers.workerReadGeneration = () => laneClosed ? -1 : lifecycleGeneration;

  // ---- reply application ------------------------------------------------------------------
  function applyLaneAuxDelta(msg) {
    const upserts = Array.isArray(msg.auxUpserts) ? msg.auxUpserts : [];
    const removals = Array.isArray(msg.auxRemovals) ? msg.auxRemovals : [];
    if (!upserts.length && !removals.length) return;
    const field = state.world?.asteroidField;
    if (state.mode === 'flight' && field && msg.lifecycleGeneration === lifecycleGeneration) {
      for (const info of msg.spawnInfos || []) {
        if (info.promotedFieldRock !== true || !Number.isSafeInteger(info.occupantGeneration)) continue;
        const dormant = field.byId.get(info.entityId);
        if (!dormant || dormant.alive === false) continue;
        const live = readModel.entities.get(info.entityId);
        if (live?.alive !== true || live.occupantGeneration !== info.occupantGeneration) continue;
        const root = state.render?.meshes?.get(info.entityId);
        if (root && dormant.mesh === root) {
          state.render?.rememberFieldPromotionPose?.(root, info.entityId, info.occupantGeneration, lifecycleGeneration);
        }
      }
    }
    applyAuxUpserts(readModel, upserts);
    applyAuxRemovals(readModel, removals);
    applyAsteroidFieldPresentationDelta(state, upserts, removals);
  }

  function applyInitReply(msg) {
    applyLaneSaveStorageOps(msg.storageOps, laneSaveRelayFallback, laneSaveStorageFailures, acknowledgeLaneSaveStorage);
    if (msg.initRebuild && msg.initRebuild.pack) {
      const applied = journal.applyRebuildPack(msg.initRebuild);
      retireMissingFullRebuildEntities(msg.initRebuild.start, msg.initRebuild.end, applied);
      if (Array.isArray(msg.initRebuild.spawnInfos)) {
        applyLaneSpawnInfos(msg.initRebuild.spawnInfos, msg.lifecycleGeneration === lifecycleGeneration ? state : null,
          msg.lifecycleGeneration, msg.admissionGeneration);
      }
    }
    if (Array.isArray(msg.spawnInfos)) applyLaneSpawnInfos(msg.spawnInfos,
      msg.lifecycleGeneration === lifecycleGeneration ? state : null, msg.lifecycleGeneration, msg.admissionGeneration);
    if (msg.initRebuild?.pack) foldPackIntoReadModel(msg.initRebuild.start, msg.initRebuild.end, true);
    if (Array.isArray(msg.weaponVfxProjectiles)) {
      applyWeaponVfxProjectiles(readModel, msg.weaponVfxProjectiles);
      stampProjectileBases(msg.simTime);
    }
    applyLaneAuxDelta(msg);
    applyDomainUpdates(msg.domainUpdates, msg.lifecycleGeneration);
    applyReplyTimeEffects(msg);
    reconcileEntities();
    const vp = viewportSize();
    if (vp.w && vp.h) laneViewport(vp.w, vp.h);

    // Init produced a full rebuild range but no stepped tick; presentation
    // only merges journal windows off consumed completedTicks, so mint one
    // here — the init reply IS the first completed journal production.
    if (msg.initRebuild && Number.isSafeInteger(msg.initRebuild.end)
      && msg.initRebuild.end > msg.initRebuild.start) {
      pushCompletedTick({
        sequence: 0,
        tick: Number.isSafeInteger(msg.stateTick) ? msg.stateTick : 0,
        simTime: Number.isFinite(msg.simTime) ? msg.simTime : 0,
        stateDigestMarker: 0,
        inputSequence: 0,
        inputCommandSeq: 0,
        inputWallMs: 0,
        lifecycleGeneration,
        journalStart: msg.initRebuild.start,
        journalEnd: msg.initRebuild.end,
        fullRebuild: true,
        rebuildGeneration: journal.getRebuildGeneration(),
      });
    }
  }

  // A reply whose event replay may pause between events and continue on a later frame: every
  // event was emitted in live flight and none is a lifecycle boundary whose listeners expect the
  // whole reply in one task.
  const REPLY_SLICE_WHOLE_EVENT = /^(sector:|save:|game:|mode:|run:|settings:|world:|session:)/;
  function replyEventsSliceable(events) {
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (!ev || typeof ev.t !== 'string') continue;
      if ((typeof ev.m === 'string' && ev.m !== 'flight') || REPLY_SLICE_WHOLE_EVENT.test(ev.t)) return false;
    }
    return true;
  }

  const REPLY_COMPATIBILITY_BARRIER = /^(entity|sector|save|game|mode|run|settings|world|session|dock|mission|scenario|ui|sim|swarm):/;
  const REPLY_COMPATIBILITY_DOMAIN_BARRIER = /^(mode|playerId|ruleset|world|ui|save|settings|missions|dockingPresentation)(\.|$)|^run\.(kind|ruleset|arenaId|phase|wave|retireToken)(\.|$)/;

  function applyReplyTimeEffects(msg) {
    const snapshot = msg.timeEffectsSnapshot;
    if (snapshot && applyRemoteTimeEffectsSnapshot(state, 'simulation', snapshot)) {
      appliedSimulationTimeEffects = snapshot;
    }
  }

  
  
  function applyLaneInputPublishes(inputPublishes, inputPublishCount) {
    boundaryCaptureCount += inputPublishCount ?? inputPublishes?.length ?? 0;
    if (inputSnapshots && Array.isArray(inputPublishes)) {
      for (const pub of inputPublishes) {
        const slotSeq = ++nextInputSequence;
        inputSnapshots.publish(slotSeq, pub.actualTick, lifecycleGeneration, pub.input);
        const observerError = inputSnapshots.consume(slotSeq, snapshotObserver);
        if (observerError) snapshotObserverErrors++;
      }
    }
  }

  // The worker's clock diagnostics, bounded (legacy replies and lean durable messages).
  function noteWorkerClockDiagnostics(d) {
    const bounded = (value, max = 0xffffffff) => Number.isFinite(value)
      ? Math.max(0, Math.min(max, value)) : null;
    workerClockLastDiagnostics = {
      active: d.active === true,
      scale: bounded(d.scale, 4),
      accumulator: bounded(d.accumulator, 1),
      timerPending: d.timerPending === true,
      timerFires: bounded(d.timerFires),
      directiveTicks: bounded(d.directiveTicks),
      steps: bounded(d.steps),
      shedSteps: bounded(d.shedSteps),
      budgetDeferredSteps: bounded(d.budgetDeferredSteps),
      detailDirectives: bounded(d.detailDirectives),
      detailForcedByCommands: bounded(d.detailForcedByCommands),
      detailSkippedHandOnly: bounded(d.detailSkippedHandOnly),
      heartbeatAgeMs: bounded(d.heartbeatAgeMs),
      heartbeatProductionGapMs: bounded(d.heartbeatProductionGapMs, Number.MAX_SAFE_INTEGER),
      heartbeatProcessingLagMs: bounded(d.heartbeatProcessingLagMs, Number.MAX_SAFE_INTEGER),
      heartbeatSilences: bounded(d.heartbeatSilences),
      heartbeatSilenceMs: bounded(d.heartbeatSilenceMs, Number.MAX_SAFE_INTEGER),
      owedTicks: bounded(d.owedTicks, Number.MAX_SAFE_INTEGER),
      wakeLateP99Ms: bounded(d.wakeLateP99Ms),
      continueAdmission: d.continueAdmission ? {
        status: typeof d.continueAdmission.status === 'string' ? d.continueAdmission.status.slice(0, 64) : null,
        source: d.continueAdmission.source,
        admission: bounded(d.continueAdmission.admission),
        requestedAdmission: bounded(d.continueAdmission.requestedAdmission),
        lifecycleGeneration: bounded(d.continueAdmission.lifecycleGeneration),
        mode: d.continueAdmission.mode,
        tick: bounded(d.continueAdmission.tick),
        playerId: d.continueAdmission.playerId,
        playerGeneration: bounded(d.continueAdmission.playerGeneration),
        sectorId: d.continueAdmission.sectorId,
        enterSerial: bounded(d.continueAdmission.enterSerial),
        clockActive: d.continueAdmission.clockActive === true,
        clockScale: bounded(d.continueAdmission.clockScale, 4),
        effectiveScale: bounded(d.continueAdmission.effectiveScale, 4),
        pauseSources: Array.isArray(d.continueAdmission.pauseSources) ? d.continueAdmission.pauseSources.slice(0, 8) : [],
      } : workerClockLastDiagnostics?.continueAdmission ?? null,
      perfWindow: laneBoundedPerfWindow(d.perfWindow),
      flightStep: d.flightStep ? {
        service: bounded(d.flightStep.service),
        gameplay: bounded(d.flightStep.gameplay),
        physics: bounded(d.flightStep.physics),
        publication: bounded(d.flightStep.publication),
        blockedPhysics: bounded(d.flightStep.blockedPhysics),
        missingPhysics: bounded(d.flightStep.missingPhysics),
        publicationFailures: bounded(d.flightStep.publicationFailures),
        publicationError: typeof d.flightStep.publicationError === 'string' ? d.flightStep.publicationError.slice(0, 240) : null,
        simStepP99Ms: bounded(d.flightStep.simStepP99Ms),
      } : workerClockLastDiagnostics?.flightStep ?? null,
      requiredOutcomes: d.requiredOutcomes ? {
        epoch: bounded(d.requiredOutcomes.epoch),
        sequence: bounded(d.requiredOutcomes.sequence),
        posted: bounded(d.requiredOutcomes.posted),
        acknowledged: bounded(d.requiredOutcomes.acknowledged),
        retained: bounded(d.requiredOutcomes.retained, 256),
        overflow: bounded(d.requiredOutcomes.overflow),
        postFailures: bounded(d.requiredOutcomes.postFailures),
      } : workerClockLastDiagnostics?.requiredOutcomes ?? null,
      commands: bounded(d.commands),
      pendingCommands: bounded(d.pendingCommands, 4096),
      appliedCommandSequence: bounded(d.appliedCommandSequence),
      awaitingAck: d.awaitingAck === true,
      unacked: bounded(d.unacked, 64),
      backpressured: d.backpressured === true,
      retainedRows: bounded(d.retainedRows),
      retainedVitals: bounded(d.retainedVitals),
      retainedDomainUpdates: bounded(d.retainedDomainUpdates),
      backpressureEpisodes: bounded(d.backpressureEpisodes),
      backpressureMs: bounded(d.backpressureMs, Number.MAX_SAFE_INTEGER),
      shedEvents: bounded(d.shedEvents),
      shedInputPublishes: bounded(d.shedInputPublishes),
      shedCommands: bounded(d.shedCommands),
      rejectedContextInputs: bounded(d.rejectedContextInputs),
      staleAckRecoveries: bounded(d.staleAckRecoveries),
      stallApplications: bounded(d.stallApplications),
      stallTotalMs: bounded(d.stallTotalMs, Number.MAX_SAFE_INTEGER),
    };
  }

  // One worker bus event onto the main bus: the legacy reply replay and the lean ring drain
  // (leanTransport.js) both go through here, so the routing is one rule: kill-fact claim ->
  // emitGameplayFact, presentation-only impacts -> emitPresentationOnly, settings replace, player
  // store capability, sector ids, kinetic turret shot presentation, occupant generation check.
  function replayLaneEvent(ev) {
    if (ev?.shipAppearanceGeneration !== undefined) {
      // The mirror has applied the reply's births already, so this slot may
      // now belong to a different ship than the one that emitted the refresh.
      const generation = state.entities?.get(ev.p?.id)?.occupantGeneration;
      if (Number.isSafeInteger(generation) && generation > 0
          && generation !== ev.shipAppearanceGeneration) return;
    }
    if (ev && typeof ev.t === 'string') {
      const eventStartedAtMs = nowMs();
      try {
        let p = ev.t === 'physics:impact' && ev.nativeImpact === true
          ? ev.p : remapEventPayload(ev.p);
        // Gameplay-only when the worker captured its frame-timed picture copy. An
        // uncaptured receipt paints from this reliable copy: late beats never.
        p = reliableImpactCuePayload(ev, p);
        if (ev.t === 'save:store-synced') {
          // Main-owned achievement mirrors must honor the worker's definitive boot probe
          // before synchronous store-synced listeners can schedule another mirror.
          applySharedPlayerStoreCapability(p?.storeCapability);
        }
        if (ev.t === 'sector:enter' && p && typeof p === 'object') {
          // The bridge ships a lite {id,name,seed} shell; renderer sector
          // visuals need the full sector — resolve it from the world
          // mirror (world.sectors is a mirrored leaf).
          const sid = String(p.sectorId || (p.sector && p.sector.id) || '');
          const full = sid && state.world && state.world.sectors
            ? state.world.sectors[sid] : null;
          if (full && typeof full === 'object') p.sector = full;
        } else if (ev.t === 'settings:restored' && p && typeof p === 'object') {
          // Save restore replaced state.settings inside the worker
          // wholesale; the mirror is main-owned so the restore must be
          // grafted back here for the facade to answer correctly.
          if (p.settings && typeof p.settings === 'object') {
            state.settings = canonicalClone(p.settings);
          }
        }
        // The worker stamps each envelope with the sim's mode/enterSerial
        // at capture (emit) time. Replay sees the reply's END state
        // otherwise: a batch applying domain updates first would hand a
        // mid-batch emit the wrong mode — e.g. a boot sector:enter
        // minted under 'loading' replaying under 'flight', which mints
        // the heavy post-jump cook instead of the opening skip. Shim the
        // emit-time values for the synchronous dispatch window.
        const emitMode = typeof ev.m === 'string' ? ev.m : null;
        const emitSerial = Number.isSafeInteger(ev.es) ? ev.es : null;
        const prevMode = state.mode;
        const world = state.world;
        const prevSerial = world ? world.enterSerial : undefined;
        const stampMode = emitMode != null;
        const stampSerial = emitSerial != null && world;
        if (stampMode && prevMode !== emitMode) state.mode = emitMode;
        if (stampSerial && prevSerial !== emitSerial) world.enterSerial = emitSerial;
        // Type-scoped echo suppression (the worker-side suppressedEmitTypes
        // twin): while THIS type replays, its re-emit is the echo and must
        // not cross back — a different forwarded type raised inside the
        // same listener (dock:committed → ui:buy cascades) still ships.
        const previousSuppression = suppressedForwardTypes.get(ev.t) | 0;
        suppressedForwardTypes.set(ev.t, previousSuppression + 1);
        try {
          if (ev.t === 'combat:fire') applyKineticTurretShotPresentation(readModel.entities, p);
          if (ev.t === 'physics:impact' && ev.presentationOnly === true) bus.emitPresentationOnly(ev.t, p);
          else if (ev.t !== 'entity:killed') bus.emit(ev.t, p);
          else if (claimKillFact(p)) {
            if (ev.pictureCaptured === true && typeof bus.emitGameplayFact === 'function') {
              bus.emitGameplayFact(ev.t, p);
            } else bus.emit(ev.t, p);
          } else if (ev.pictureCaptured !== true && typeof bus.emitPresentationOnly === 'function') {
            // The early fact already ran XP/feed/score; this copy still owes the explosion.
            bus.emitPresentationOnly(ev.t, p);
          }
        } finally {
          suppressedForwardTypes.set(ev.t, previousSuppression);
          if (stampMode && state.mode !== prevMode) state.mode = prevMode;
          if (stampSerial && world.enterSerial !== prevSerial) world.enterSerial = prevSerial;
        }
      } catch (_) { boundaryErrorCount++; }
      const eventMs = Math.max(0, nowMs() - eventStartedAtMs);
      if (eventMs >= WORKER_SLOW_EVENT_MS) {
        if (workerSlowEvents.length >= 16) workerSlowEvents.shift();
        workerSlowEvents.push({ t: ev.t, ms: eventMs, atMs: nowMs(), wallMs: Date.now() });
      }
    }
  }

  // ---- lean transport reader (A4) ------------------------------------------------------
  // The same lane functions applyTickReply drives, as hooks for leanTransport.js (which drains the
  // worker's ring in order and calls them record by record, in the legacy apply order).
  function createLeanLaneHooks() {
    const spawnWindowApi = () => bus && typeof bus.beginSpawnedBatchWindow === 'function'
      && typeof bus.endSpawnedBatchWindow === 'function';
    let windowOpen = false;
    return {
      lifecycleGeneration: () => lifecycleGeneration,
      applyOpen(d) {
        // Save bytes before anything else of the turn (legacy: before mirrors and events).
        applyLaneSaveStorageOps(d.storageOps, laneSaveRelayFallback, laneSaveStorageFailures, acknowledgeLaneSaveStorage);
        applyLaneInputPublishes(d.inputPublishes, d.inputPublishCount);
      },
      applySpawnInfo(info, lg, ag) {
        leanSpawnScratch[0] = info;
        try {
          applyLaneSpawnInfos(leanSpawnScratch, lg === lifecycleGeneration ? state : null, lg, ag);
        } finally {
          leanSpawnScratch[0] = null;
        }
      },
      destroyEntities: destroyLaneEntities,
      retireMissingFullRebuild(start, end) { retireMissingFullRebuildEntities(start, end, true); },
      applyWeaponVfx(rows, simTime) {
        if (!Array.isArray(rows)) return;
        applyWeaponVfxProjectiles(readModel, rows);
        stampProjectileBases(simTime);
      },
      applyVitals(rows, lg) {
        applyLaneEntityVitals(rows, lg === lifecycleGeneration ? state : null, lg);
      },
      applyPre(d, spawnInfos) {
        if (!d) return;
        const lg = d.lifecycleGeneration;
        applyLaneAuxDelta({ auxUpserts: d.auxUpserts, auxRemovals: d.auxRemovals, spawnInfos, lifecycleGeneration: lg });
        applyDomainUpdates(d.domainUpdates, lg);
        applyReplyTimeEffects(d);
      },
      reconcile: reconcileEntities,
      coalescedSkips(events) {
        // The coalesce set is shared scratch: a turn sliced across frames keeps its own copy.
        const skip = coalescedEventSkips(events);
        return skip ? new Set(skip) : null;
      },
      // Cosmetic cues already a quarter second old against the newest table tick (the legacy
      // reply shed, same rule): dropped rather than replayed late. Never gameplay events.
      staleCosmeticSkips(events, newestSimTime) {
        return Number.isFinite(newestSimTime) ? staleCosmeticDrops(events, newestSimTime, false) : null;
      },
      noteEvents(events) {
        // Lane-applied ring: debug telemetry only (as the legacy reply apply keeps it).
        if (typeof window !== 'undefined'
          && ((typeof __SPACEFACE_DEV__ === 'undefined' || __SPACEFACE_DEV__) || window.__SF_DEBUG_LANE__ === true)) {
          const log = window.__SF_LANE_APPLIED || (window.__SF_LANE_APPLIED = []);
          for (const ev of events) { if (ev && typeof ev.t === 'string') log.push(ev.t); }
          if (log.length > 96) log.splice(0, log.length - 96);
        }
      },
      beginEvents() {
        if (windowOpen || !spawnWindowApi()) return;
        bus.beginSpawnedBatchWindow();
        windowOpen = true;
      },
      endEvents() {
        if (!windowOpen) return;
        windowOpen = false;
        bus.endSpawnedBatchWindow();
      },
      replayEvent(ev) {
        if (bus && typeof bus.emit === 'function') replayLaneEvent(ev);
      },
      applyPost: applyLeanPost,
      closeTurn({ lifecycleGeneration: lg, tick, vitals, durable }) {
        const stateTick = Number.isSafeInteger(durable?.stateTick) ? durable.stateTick : tick;
        if (vitals.length && lg === lifecycleGeneration && Number.isFinite(stateTick) && stateTick >= ceresActuationTick) {
          applyCeresWorkfleetActuation(readModel, vitals, state, lg);
          ceresActuationTick = stateTick;
        }
      },
      pushCompletedTick(fields) {
        pushCompletedTick({
          sequence: ++leanCompletedSequence,
          tick: Number.isFinite(fields.tick) ? fields.tick : (Number.isSafeInteger(state.tick) ? state.tick : lastShippedTick),
          simTime: Number.isFinite(fields.simTime) ? fields.simTime : state.simTime,
          stateDigestMarker: 0,
          inputSequence: 0,
          inputCommandSeq: 0,
          inputWallMs: 0,
          lifecycleGeneration,
          journalStart: fields.journalStart,
          journalEnd: fields.journalEnd,
          fullRebuild: fields.fullRebuild === true,
          rebuildGeneration: fields.rebuildGeneration || 0,
          fullRebuildStart: fields.fullRebuildStart,
        });
      },
    };
  }

  // The 'post' items of one turn, in the legacy order: acks, the clock, the worker's diagnostics,
  // then the applied-command watermark (it releases the command flight) and the directive flush.
  let observedPaceShedEpisodes = 0;
  function applyLeanPost(d) {
    if (!d) return;
    if (Array.isArray(d.rpcAcks) && d.rpcAcks.length) {
      for (const ack of d.rpcAcks) {
        const tracked = ack && pendingRpcs.get(ack.id);
        if (!tracked) continue;
        pendingRpcs.delete(ack.id);
        if (ack.ok === false) {
          const error = new Error(ack.reason || `lane rpc ${ack.op || ''} failed`);
          if (typeof ack.code === 'string') error.code = ack.code;
          if (typeof ack.stage === 'string') error.stage = ack.stage;
          tracked.reject(error);
        } else tracked.resolve(ack);
      }
    }
    if (Array.isArray(d.spawnAcks) && d.spawnAcks.length) laneNotifySpawnAcks(d.spawnAcks);
    // The table moves the clock every frame; a turn's own end only moves it forward (or starts a
    // new lifecycle's count).
    if (Number.isSafeInteger(d.stateTick) && d.lifecycleGeneration === lifecycleGeneration
      && !(Number.isSafeInteger(state.tick) && d.stateTick < state.tick)) {
      state.tick = d.stateTick;
      if (Number.isFinite(d.simTime)) state.simTime = d.simTime;
    }
    if (Number.isSafeInteger(d.stateTick)) lastShippedTick = d.stateTick;
    if (Number.isFinite(d.clockAccumulator)) state.accumulator = Math.max(0, d.clockAccumulator);
    if (d.clockDiagnostics && typeof d.clockDiagnostics === 'object') {
      const episodes = d.clockDiagnostics.shedEpisodes;
      if (Number.isSafeInteger(episodes) && episodes > observedPaceShedEpisodes) {
        state.paceShedSequence = (state.paceShedSequence || 0) + 1;
      }
      if (Number.isSafeInteger(episodes)) observedPaceShedEpisodes = episodes;
      noteWorkerClockDiagnostics(d.clockDiagnostics);
    }
    if (d.systemProfile && typeof d.systemProfile === 'object') workerSystemProfile = d.systemProfile;
    if (d.work && typeof d.work === 'object') {
      const w = d.work;
      const cost = (value) => Number.isFinite(value) && value >= 0 ? value : null;
      const stallTotalMs = d.clockDiagnostics && Number.isFinite(d.clockDiagnostics.stallTotalMs)
        ? d.clockDiagnostics.stallTotalMs : null;
      const previousStallTotalMs = workerLastReplyWork && Number.isFinite(workerLastReplyWork.stallTotalMs)
        ? workerLastReplyWork.stallTotalMs : 0;
      workerLastReplyWork = {
        workMs: cost(w.workMs), drainMs: cost(w.drainMs), stepsMs: cost(w.stepsMs), tailMs: cost(w.tailMs),
        packMs: cost(w.packMs), domainDiffMs: cost(w.domainDiffMs), boundaryMs: cost(w.boundaryMs),
        stallMs: stallTotalMs == null ? null : Math.max(0, stallTotalMs - previousStallTotalMs),
        stallTotalMs,
        journalRecords: Number.isSafeInteger(w.journalRecords) ? w.journalRecords : 0,
        stepsExecuted: Number.isSafeInteger(w.stepsExecuted) ? w.stepsExecuted : null,
        stepsRequested: Number.isSafeInteger(w.stepsRequested) ? w.stepsRequested : null,
        entityVitals: Number.isSafeInteger(w.entityVitals) ? w.entityVitals : 0,
        domainUpdates: Array.isArray(d.domainUpdates) ? d.domainUpdates.length : 0,
        domainShipBytes: cost(w.domainShipBytes),
        events: Number.isSafeInteger(w.events) ? w.events : 0,
      };
    }
    replyCount++;
    lastAppliedAtMs = nowMs();
    const appliedCommandSequence = Number.isSafeInteger(d.clockDiagnostics?.appliedCommandSequence)
      ? d.clockDiagnostics.appliedCommandSequence
      : (Number.isSafeInteger(d.commandSequence) ? d.commandSequence : 0);
    if (appliedCommandSequence > workerClockLastAppliedCommandSequence) {
      workerClockLastAppliedCommandSequence = appliedCommandSequence;
    }
    releaseWorkerClockCommand(appliedCommandSequence);
    flushDirectives();
  }

  function startLeanTransport(readyMsg) {
    const ringBuffer = readyMsg.leanTransport.ringMode === 'ring' && leanRingShared ? leanRingBuffer : null;
    const tableReader = readyMsg.leanTransport.renderTable === true ? renderTableReader : null;
    lean = createLeanTransport({
      consumer: new SimEventRingConsumer(ringBuffer),
      tableReader,
      journal,
      entities: readModel.entities,
      lane: createLeanLaneHooks(),
      now: nowMs,
    });
    // The init rebuild (applied above through the legacy init path) is what the journal presents.
    const rebuild = readyMsg.initRebuild;
    if (rebuild && Number.isSafeInteger(rebuild.start) && Number.isSafeInteger(rebuild.end)) {
      lean.adoptJournalRange(rebuild.start, rebuild.end);
    }
    leanActive = true;
    // No ACK ever leaves this lane now.
    armLeanDrainTimer(16);
  }

  // Rows the committed combat packet draws keep their own facade writer.
  function leanFacadeRowOwnedElsewhere(row) {
    return actorPoseForFacade(row) !== null;
  }

  function receiveLeanDurable(msg) {
    if (!leanActive || !lean) return;
    lean.receiveDurable(msg);
    // The worker applied these commands: a lagging drain must not let the watchdog call it dead
    // (the pose table's watermark does the same for the legacy path).
    const applied = Number.isSafeInteger(msg.clockDiagnostics?.appliedCommandSequence)
      ? msg.clockDiagnostics.appliedCommandSequence
      : (Number.isSafeInteger(msg.commandSequence) ? msg.commandSequence : 0);
    if (applied > 0) releaseWorkerClockCommand(applied);
    if (frameOwnsReplyApply()) {
      replyDeferredToFrame++;
      armLeanDrainTimer(REPLY_FRAME_FALLBACK_MS);
      return;
    }
    drainLeanTransport(false);
  }

  // Live flight with frames arriving drains inside the small frame budget; anywhere else (loading,
  // menus, a headless run, a hidden tab) everything available applies now, as legacy did.
  function leanBudgetMs() {
    if (!state || state.mode !== 'flight' || nowMs() - replyFramePumpAtMs > 500) return Infinity;
    return lean.frameBudgetMs();
  }

  function drainLeanTransport(frameBoundary) {
    if (!leanActive || !lean || laneClosed) return;
    if (frameBoundary) leanFrameDrainAtMs = nowMs();
    // Wire-health surface for the cutover acceptance probes: the lean consumer's own
    // distributions, published once per presented frame at most (cheap object reuse in the
    // consumer's diagnostics; the probe reads it, the game never does).
    if (lean && frameBoundary) {
      try { globalThis.__sfLeanWire = lean.diagnostics().wireHealth || null; } catch (_) { /* probe surface only */ }
    }
    const applyStarted = frameBoundary ? nowMs() : 0;
    try {
      const slot = lean.readTable();
      if (slot) noteLeanTableClock(slot);
      lean.drain(leanBudgetMs());
    } catch (error) {
      failLane(`sim worker lean apply failed: ${(error && error.message) || error}`,
        error && error.stack ? String(error.stack) : null);
      return;
    } finally {
      if (frameBoundary) workerApplyMs = nowMs() - applyStarted;
    }
    if (lean.hasPendingWork()) armLeanDrainTimer(frameOwnsReplyApply() ? REPLY_FRAME_FALLBACK_MS : 16);
    // A frame keeps one slow fallback armed for when frames stop (a ring-only turn carries no
    // message to wake main).
    else if (frameBoundary) armLeanDrainTimer(REPLY_FRAME_FALLBACK_MS);
  }

  // The newest table tick moves the facade clock every frame (a turn without a durable message has
  // no other carrier for it). A new table epoch is a new run: its count starts again.
  function noteLeanTableClock(slot) {
    const restarted = leanTableEpoch !== null && slot.epoch !== leanTableEpoch;
    leanTableEpoch = slot.epoch;
    if (restarted || !Number.isSafeInteger(state.tick) || slot.tick > state.tick) {
      state.tick = slot.tick;
      if (Number.isFinite(slot.simTime)) state.simTime = slot.simTime;
    }
  }

  // Fallback when no frame is drawing: frames drain while they arrive; otherwise this timer stands
  // in for the frame (records with no durable message carry no other wake-up). While frames keep
  // draining and nothing waits, it lapses: the next frame arms it again.
  function armLeanDrainTimer(delayMs = 16) {
    if (leanDrainTimer !== null || laneClosed || !leanActive) return;
    const armedAtMs = nowMs();
    leanDrainTimer = setTimeout(() => {
      leanDrainTimer = null;
      if (laneClosed || !leanActive) return;
      const framesDraining = leanFrameDrainAtMs >= armedAtMs;
      if (!framesDraining && !frameOwnsReplyApply()) {
        drainLeanTransport(false);
      }
      if (framesDraining && !lean.hasPendingWork()) return;
      armLeanDrainTimer(frameOwnsReplyApply() || framesDraining ? REPLY_FRAME_FALLBACK_MS : 16);
    }, delayMs);
    if (typeof leanDrainTimer?.unref === 'function') leanDrainTimer.unref();
  }

  // Returns null when the reply is fully applied, or a parked record when the reply ran out
  // of budget: the caller resumes it with applyTickReply(msg, parked, budgets) before any
  // later reply is touched, so events stay in order and still see exactly their own reply's rows.
  // Two park points exist: mid-mirror (runMirrorPhase, mirrorBudgetMs > 0) and mid-events
  // (sliceBudgetMs > 0). A mirror-parked record carries .mirror and index 0 — its resume
  // finishes the mirror before any event replays.
  
  function completedRecordCount(record) {
    return Number.isSafeInteger(record?.coalescedCount) && record.coalescedCount > 0
      ? record.coalescedCount : 1;
  }

  function completedFullCount(record) {
    return Number.isSafeInteger(record?.fullRebuildCount) && record.fullRebuildCount > 0
      ? record.fullRebuildCount : (record?.fullRebuild === true ? 1 : 0);
  }

  function normalizeCompletedTick(fields) {
    const record = { ...(fields || {}) };
    const full = record.fullRebuild === true;
    const journalStart = Number.isSafeInteger(record.journalStart) ? record.journalStart : 0;
    record.coalescedCount = completedRecordCount(record);
    record.fullRebuildCount = completedFullCount(record);
    record.fullRebuildStart = full
      ? (Number.isSafeInteger(record.fullRebuildStart) ? record.fullRebuildStart : journalStart)
      : null;
    return record;
  }

  function mergeCompletedTickMetadata(target, incoming) {
    const targetCount = completedRecordCount(target);
    const incomingCount = completedRecordCount(incoming);
    const targetFull = target?.fullRebuild === true;
    const incomingFull = incoming?.fullRebuild === true;
    const targetFullStart = Number.isSafeInteger(target?.fullRebuildStart)
      ? target.fullRebuildStart : null;
    const incomingFullStart = Number.isSafeInteger(incoming?.fullRebuildStart)
      ? incoming.fullRebuildStart : null;
    const targetStart = Number.isSafeInteger(target?.journalStart) ? target.journalStart : 0;
    const incomingStart = Number.isSafeInteger(incoming?.journalStart) ? incoming.journalStart : targetStart;
    const targetEnd = Number.isSafeInteger(target?.journalEnd) ? target.journalEnd : targetStart;
    const incomingEnd = Number.isSafeInteger(incoming?.journalEnd) ? incoming.journalEnd : incomingStart;
    const full = targetFull || incomingFull;
    const fullStart = incomingFull
      ? (incomingFullStart ?? incomingStart)
      : targetFullStart;
    const fullCount = completedFullCount(target) + completedFullCount(incoming);
    const rebuildGeneration = Math.max(
      Number.isSafeInteger(target?.rebuildGeneration) ? target.rebuildGeneration : 0,
      Number.isSafeInteger(incoming?.rebuildGeneration) ? incoming.rebuildGeneration : 0,
    );

    // The incoming record is the latest snapshot for all scalar/input fields.
    Object.assign(target, incoming);
    target.coalescedCount = targetCount + incomingCount;
    target.fullRebuildCount = fullCount;
    target.fullRebuild = full;
    target.fullRebuildStart = full ? fullStart : null;
    target.rebuildGeneration = rebuildGeneration;
    target.journalStart = full
      ? (Number.isSafeInteger(fullStart) ? fullStart : Math.min(targetStart, incomingStart))
      : Math.min(targetStart, incomingStart);
    target.journalEnd = Math.max(targetEnd, incomingEnd);
  }

  function pushCompletedTick(fields) {
    const record = normalizeCompletedTick(fields);
    if (completedCount >= LANE_COMPLETED_TICK_CAPACITY) {
      if (!completedOverflow) completedOverflow = record;
      else mergeCompletedTickMetadata(completedOverflow, record);
      completedTickCoalescingEvents++;
      completedTickCoalescedCount += completedRecordCount(record);
      completedFullRebuildsCoalesced += completedFullCount(record);
      return;
    }
    completedTicks[completedWrite] = record;
    completedWrite = (completedWrite + 1) % LANE_COMPLETED_TICK_CAPACITY;
    completedCount++;
  }

  // ---- directive posting ---------------------------------------------------------------------
  const advanceResult = { steps: 0, shedBacklog: false, shedSteps: 0, accumulator: 0,
    compatibilityReplyDeferred: false };
  let pendingSteps = 0;
  let queuedShedSteps = 0;
  // Main requests a bounded number of fixed steps. Replies and draw admission
  // can be late without queuing a wall-clock backlog of unseen combat.
  let workerClockRequested = false;
  // Freeze episode recorder. The ship only freezes while presentation keeps
  // animating when applied worker state stops arriving while the clock should
  // be advancing. Sampling the applied watermark on a wall-clock interval —
  // independent of the frame loop and the reply handler — names the culprit
  // at the moment it happens: awaitingAck with no in-flight work = the worker
  // retaining against the reply/ACK protocol; an aged in-flight command or
  // directive = the worker busy inside it (save/RPC); neither = the worker
  // inside a long authoritative tick (physics/heavy step), which the next
  // reply's workMs then prices. A large applyMs on the closing reply = the
  // main-side apply itself was the stall.
  const FREEZE_GAP_MS = 350;
  const FREEZE_SAMPLE_MS = 250;
  const FREEZE_EPISODE_LIMIT = 24;
  // DOM events each used to ship their own clockCommand post — and each post
  // pays a gamepad sample, cursor raycast, camera payload, and postMessage.
  // OS key repeats run ~30 Hz per held key, so holding thrust + turn + pointer
  // motion saturated the main thread and starved reply application. Batches
  // now coalesce onto a short window: the first event still posts immediately
  // (edge latency preserved) and the trailing burst ships once per window.
  const DOM_EVENT_FLUSH_MIN_MS = 8;
  // Worker-local: held/pointer state ships with the presented frame; without frames, at this cadence.
  const DOM_STATE_FALLBACK_MS = 50;
  const DOM_COALESCED_TYPES = new Set(['mousemove', 'pointermove', 'resize', 'touchFrame']);
  // Held-key repeats only matter to the worker as a kbm-liveness stamp (a quiet
  // pad must not steal the helm mid-hold). One repeat per heartbeat window keeps
  // the stamp fresh without paying full transport cost at OS repeat rate.
  const DOM_REPEAT_HEARTBEAT_MS = 150;
  let domEventFlushTimer = null;
  let lastDomEventFlushAtMs = -Infinity;
  const freezeEpisodes = [];
  const replyLagEpisodes = [];
  let coveredHoldSamples = 0;
  let openReplyLag = null;
  if ((typeof __SPACEFACE_DEV__ === 'undefined' || __SPACEFACE_DEV__) && typeof window !== 'undefined') window.__SF_FREEZE_LOG__ = freezeEpisodes;
  let motionSampleId = 0;
  let livenessSampleId = 0;
  let livenessHeartbeat = null;
  let nextLivenessSampleAt = -Infinity;
  let lastHeartbeatFrameAt = null;
  // -1 is "no reply applied yet": 0 is a valid early timestamp (page boot, or a
  // mocked clock) and must not read as "never applied".
  let lastAppliedAtMs = -1;
  let workerApplyMs = 0;
  let workerApplyMaxMs = 0;
  let workerApplyOver100 = 0;
  // MEASURE-SPLIT-1 fix 9: capture every apply over 10 ms (not just the 100 ms
  // cliff) so the probe can name its event type/listener instead of hunting the
  // tail blind. `workerApplyOver100` keeps its >100 ms meaning for existing
  // diagnostics; the ring below is the evidence. Measurement only: the ring is
  // diagnostic state, never sim state.
  const WORKER_SLOW_APPLY_CAPTURE_MS = 10;
  const WORKER_SLOW_APPLY_RING_N = 64;
  // The last reply is usually a healthy one; keep the cost block of the worst apply and a small
  // ring of every >10 ms apply so a rare stall can be attributed after the fact.
  let workerApplyMaxWork = null;
  const workerSlowApplies = [];
  // Event replay is a synchronous bus dispatch: one expensive listener blocks the presented
  // frame. Name the event that actually paid it rather than blaming the whole reply.
  const WORKER_SLOW_EVENT_MS = 8;
  const workerSlowEvents = [];
  let openFreeze = null;
  let freezeSampler = null;
  let workerClockGeneration = 0;
  let workerClockCommandSequence = 0;
  let workerClockCommandInFlight = false;
  let workerClockCommandInFlightSequence = 0;
  let pendingAckEnd = 0;
  journal.onAck((end) => { if (!leanActive) pendingAckEnd = Math.max(pendingAckEnd, end); });
  let workerClockLastAppliedCommandSequence = 0;
  let compatibilityBarrierCommandSequence = 0;
  let workerClockLastCommandScale = null;
  let workerClockLastDiagnostics = null;

  function capPendingSteps(stepCap) {
    const shed = Math.max(0, pendingSteps - stepCap);
    pendingSteps -= shed;
    queuedShedSteps += shed;
    return shed;
  }


  
  function isCurrentFlight(flight) {
    if (!flight) return false;
    return flight.kind === 'clockCommand' && workerClockCommandFlight === flight;
  }

  function watchFlight(flight, delayMs = LANE_WATCHDOG_SAMPLE_MS, confirm = false) {
    const dueMs = nowMs() + delayMs;
    const timer = setTimeout(() => {
      // A stale confirmation can run after an ACK has already admitted a new
      // command. Only the timer that is still current may clear the shared
      // handle; otherwise teardown would lose the replacement's watchdog.
      if (stallWatchdogTimer === timer) stallWatchdogTimer = null;
      if (laneClosed || !isCurrentFlight(flight)) return;
      const observedMs = nowMs();
      // A delayed watchdog callback documents unavailable dispatch time. Neither it nor a
      // worker message can run during that interval; do not charge it to worker silence.
      flight.mainThreadDelayedMs += Math.max(0, observedMs - dueMs);
      const latest = flight.kind === 'clockCommand' ? workerClockLatestCommandFlight : null;
      if (latest && latest !== flight) {
        latest.mainThreadDelayedMs += Math.max(0, observedMs - Math.max(dueMs, latest.sentMs));
      }
      if (laneClosed || !isCurrentFlight(flight)) return;
      const responsiveMs = observedMs - flight.sentMs - flight.mainThreadDelayedMs;
      const remainingMs = LANE_STALL_MS - responsiveMs;
      if (remainingMs <= 0) {
        if (confirm) {
          const kind = flight.kind === 'clockCommand' ? 'clock command' : 'tick directive';
          const sequence = flight.kind === 'clockCommand'
            ? `commandSequence ${flight.commandSequence}, seq ${flight.seq}`
            : `seq ${flight.seq}`;
          failLane(`sim worker ${kind} stalled >${LANE_STALL_MS}ms (${sequence})`);
        } else {
          watchFlight(flight, 0, true);
        }
      } else {
        watchFlight(flight, Math.min(LANE_WATCHDOG_SAMPLE_MS, remainingMs));
      }
    }, delayMs);
    stallWatchdogTimer = timer;
  }

  function appendGamepadFrame(commands) {
    if (state.render?.contextRecovery?.simPaused === true) return;
    // The reducer retains this physical sample and advances held controls on sim
    // ticks; unchanged rAF samples are not a heartbeat or a new command.
    const frame = sampleGamepadFrame(!!getGamepadCaptureHandler() || state.ui?.cargoPanelOpen === true);
    const promptDevice = getPromptDevice();
    if (lastGamepadGeneration === lifecycleGeneration && lastGamepadPrompt === promptDevice
        && sameGamepadFrame(lastGamepadFrame, frame)) return;
    // A sample whose buttons changed is a press: the worker builds the read-model detail for it at
    // once (wholeSimBrowserWorker localCommandsNeedDetail), as it does for a key press.
    const edge = gamepadButtonsChanged(lastGamepadGeneration === lifecycleGeneration ? lastGamepadFrame : null, frame);
    pushLaneCommand(envelopeRing, {
      kind: 'domEvent',
      d: {
        type: 'gamepadFrame',
        frame,
        promptDevice,
        tetherAttachment: captureDisplayedLineIdentity(state),
        ...(edge ? { edge: true } : null),
      },
    });
    commands.push(...envelopeRing.drain());
    lastGamepadFrame = frame; lastGamepadPrompt = promptDevice;
    lastGamepadGeneration = lifecycleGeneration;
  }

  function gamepadButtonsChanged(a, b) {
    if (!a || !b || a.pads.length !== b.pads.length) return true;
    for (let i = 0; i < a.pads.length; i++) {
      const left = a.pads[i], right = b.pads[i];
      if (!left || !right) { if (left !== right) return true; continue; }
      if (left.connected !== right.connected || left.buttons.length !== right.buttons.length) return true;
      for (let j = 0; j < left.buttons.length; j++) {
        if (left.buttons[j].pressed !== right.buttons[j].pressed) return true;
      }
    }
    return false;
  }

  const PAD_COMPARE_DEADZONE = 0.12;
  function padAxisQuantized(v) {
    const x = Number(v) || 0;
    return Math.abs(x) < PAD_COMPARE_DEADZONE ? 0 : Math.round(x * 256) / 256;
  }
  function sameGamepadFrame(a, b) {
    if (!a || a.captureMode !== b.captureMode || a.pads.length !== b.pads.length) return false;
    for (let i = 0; i < a.pads.length; i++) {
      const left = a.pads[i], right = b.pads[i];
      if (!left || !right) { if (left !== right) return false; else continue; }
      if (left.id !== right.id || left.index !== right.index || left.mapping !== right.mapping
          || left.connected !== right.connected || left.axes.length !== right.axes.length
          || left.buttons.length !== right.buttons.length) return false;
      // Axis noise inside the stick deadzone is not a change (lane audit C2): a drifting or
      // phantom pad would otherwise post a command every frame.
      for (let j = 0; j < left.axes.length; j++) {
        if (padAxisQuantized(left.axes[j]) !== padAxisQuantized(right.axes[j])) return false;
      }
      for (let j = 0; j < left.buttons.length; j++) {
        if (left.buttons[j].pressed !== right.buttons[j].pressed
            || left.buttons[j].value !== right.buttons[j].value) return false;
      }
    }
    return true;
  }

  // The worker's visibility projector (tableChaseFraming → helpers.worldToScreen)
  // must answer the DISPLAYED camera, not the stale commanded record: a scrolled
  // zoom never crosses the lane otherwise (camera:zoom is presentation-only), and
  // mid-acceleration the eased distance lags the instantaneous speed-zoom. Ship
  // the live envelope camera.js stamps onto state.camera each follow() — every
  // field degrades independently, so a pre-camera state still transports
  // harmlessly (the projector falls back to its settled derivation). Round 4:
  // the envelope now also carries the displayed pose (eye, orientation, view
  // kind, displayed fov/near/far) and the frame origin those locals belong to,
  // so a floating-origin hop and the racing stern rig both project honestly.
  function sampleCameraFrame() {
    const size = viewportSize();
    const aspect = size.w > 0 && size.h > 0 ? size.w / size.h : null;
    return sampleLaneCameraFrame(state, aspect);
  }

  function cameraFrameChanged(frame) {
    if (!frame) return false;
    if (lastCameraGeneration !== lifecycleGeneration || !lastCameraFrame) return true;
    for (const key in frame) if (frame[key] !== lastCameraFrame[key]) return true;
    return false;
  }

  function appendCameraFrame(commands, frame = sampleCameraFrame()) {
    if (!frame) return;
    pushLaneCommand(envelopeRing, {
      kind: 'camera',
      p: frame,
    });
    commands.push(...envelopeRing.drain());
    lastCameraFrame = frame; lastCameraGeneration = lifecycleGeneration;
  }

  function raycastCursor(sx = cursorScreen.x, sy = cursorScreen.y, physical = false) {
    // Camera/galactic-origin geometry belongs to presentation. The worker has
    // no renderer raycast helper: recompute at every presentation/input boundary,
    // even when the cursor has not moved, and ship changed world coordinates.
    if (!helpers || typeof helpers.raycastToPlane !== 'function') return;
    const size = viewportSize(cursorViewport);
    return cursorRay.screenToGround(sx, sy, size.w, size.h, state, physical);
  }

  // The right button's press point, as a screen point. A telekinesis box is the rectangle the player
  // draws on screen, but the camera moves under a held drag (the entry zoom kiss, the chase follow), so
  // the press corner is projected again at release with the camera as drawn then.
  const rightPress = { x: null, y: null };
  function stampRightPressWorld(d) {
    if (rightPress.x == null || state.mode !== 'flight') return;
    const hit = raycastCursor(rightPress.x, rightPress.y);
    if (hit && Number.isFinite(hit.x) && Number.isFinite(hit.z)) d.pressWorld = { x: hit.x, z: hit.z };
  }

  function rememberPointerPosition(pointer) {
    if (!Number.isFinite(pointer.clientX) || !Number.isFinite(pointer.clientY)) return;
    if (typeof pointer.overFlightCanvas === 'boolean') tetherPointerOnCanvas = pointer.overFlightCanvas;
    cursorScreen.x = pointer.clientX;
    cursorScreen.y = pointer.clientY;
    cursorScreen.has = true;
  }

  function captureCursorAim() {
    if (state.mode !== 'flight' || state.render?.contextRecovery?.simPaused === true) return null;
    const hit = raycastCursor();
    return hit && Number.isFinite(hit.x) && Number.isFinite(hit.z)
      ? { x: hit.x, z: hit.z, active: true, screenX: cursorScreen.x, screenY: cursorScreen.y }
      : null;
  }

  function captureTetherPointer(projected) {
    if (state.mode !== 'flight' || state.input?.autoFire || state.render?.contextRecovery?.simPaused
      || !tetherPointerOnCanvas) return { active: false };
    const hit = projected === undefined ? raycastCursor(undefined, undefined, true) : projected;
    return Number.isFinite(hit?.x) && Number.isFinite(hit?.z)
      ? { x: hit.x, z: hit.z, active: true, screenX: cursorScreen.x, screenY: cursorScreen.y }
      : { active: false };
  }

  function appendCursorProjection(commands, force = false) {
    const mouse = state.settings?.controls?.mouse;
    const sharedRay = !mouse?.invertY && pointerSensitivity(mouse) === 1;
    // Keep the last renderer ray on the existing gun projection. The Line can reuse
    // that ray when the pilot has no sensitivity or invert transform.
    const rawLine = sharedRay ? null : captureTetherPointer();
    const hit = raycastCursor();
    const x = Number.isFinite(hit?.x) ? hit.x : null;
    const z = Number.isFinite(hit?.z) ? hit.z : null;
    const tetherPointer = rawLine || captureTetherPointer(hit ?? null);
    const tetherX = tetherPointer.x ?? null;
    const tetherZ = tetherPointer.z ?? null;
    if (x == null && z == null && tetherX == null && tetherZ == null && lastTetherX == null && lastTetherZ == null) return;
    if (!force && lastCursorGeneration === lifecycleGeneration && lastCursorX === x && lastCursorZ === z
      && lastTetherX === tetherX && lastTetherZ === tetherZ) return;
    pushLaneCommand(envelopeRing, { kind: 'domEvent', d: { type: 'cursorProjection', x, z, tetherPointer } });
    commands.push(...envelopeRing.drain());
    lastTetherX = tetherX; lastTetherZ = tetherZ;
    lastCursorX = x; lastCursorZ = z; lastCursorGeneration = lifecycleGeneration;
  }

  function freezeSnapshot() {
    const d = workerClockLastDiagnostics;
    return {
      awaitingAck: d ? d.awaitingAck === true : null,
      backpressured: d ? d.backpressured === true : null,
      retainedRows: d && Number.isSafeInteger(d.retainedRows) ? d.retainedRows : null,
      shedEvents: d && Number.isSafeInteger(d.shedEvents) ? d.shedEvents : null,
      staleAckRecoveries: d && Number.isSafeInteger(d.staleAckRecoveries) ? d.staleAckRecoveries : null,
      workerSteps: d && Number.isSafeInteger(d.steps) ? d.steps : null,
      timerPending: d ? d.timerPending === true : null,
      commandInFlight: workerClockCommandInFlight,
      commandInFlightWallMs: workerClockCommandFlight
        ? Math.max(0, nowMs() - workerClockCommandFlight.sentMs) : null,
      commandInFlightOps: workerClockCommandFlight && Array.isArray(workerClockCommandFlight.ops)
        ? workerClockCommandFlight.ops.slice() : null,
      pendingSteps,
      lastApplyMs: workerApplyMs,
      maxApplyMs: workerApplyMaxMs,
      appliesOver100ms: workerApplyOver100,
      lastReplyWork: workerLastReplyWork ? { ...workerLastReplyWork } : null,
    };
  }

  function freezeSample() {
    if (laneClosed || !ready) return;
    const advancing = workerClockRequested === true
      && state && state.mode === 'flight'
      && Number.isFinite(state.timeScale) && state.timeScale > 0;
    const now = nowMs();
    const replyGapMs = lastAppliedAtMs >= 0 ? Math.max(0, now - lastAppliedAtMs) : 0;
    // NO-FREEZE: with the shared pose table the picture's freshness is the table's, not the
    // reply stream's. A lagging reply stream is recorded separately (replyLagEpisodes).
    let gapMs = replyGapMs;
    if (poseFeedFrames > 0) {
      const writes = peekPoseWrites();
      if (writes !== posePeekWrites || posePeekChangedAtMs < 0) { posePeekWrites = writes; posePeekChangedAtMs = now; }
      gapMs = Math.max(0, now - posePeekChangedAtMs);
      if (advancing && replyGapMs > FREEZE_GAP_MS) {
        if (!openReplyLag) {
          openReplyLag = { openedAtMs: now, gapAtOpenMs: replyGapMs, snapshot: freezeSnapshot() };
          replyLagEpisodes.push(openReplyLag);
          if (replyLagEpisodes.length > FREEZE_EPISODE_LIMIT) replyLagEpisodes.shift();
        }
      } else if (openReplyLag) {
        openReplyLag.durationMs = Math.max(0, now - openReplyLag.openedAtMs);
        openReplyLag = null;
      }
    }
    // A stop the hold plate already covers is a visible state (ruling), not a frozen world; it is
    // still counted for diagnosis.
    if (advancing && gapMs > FREEZE_GAP_MS && worldHoldPlateVisible()) coveredHoldSamples++;
    if (advancing && gapMs > FREEZE_GAP_MS && !worldHoldPlateVisible()) {
      if (!openFreeze) {
        openFreeze = { openedAtMs: nowMs(), gapAtOpenMs: gapMs, snapshot: freezeSnapshot() };
        if (workerClockMode === 'worker-local') {
          openFreeze.motionSampleId = ++motionSampleId;
        }
        freezeEpisodes.push(openFreeze);
        if (freezeEpisodes.length > FREEZE_EPISODE_LIMIT) {
          freezeEpisodes.splice(0, freezeEpisodes.length - FREEZE_EPISODE_LIMIT);
        }
        if ((typeof __SPACEFACE_DEV__ === 'undefined' || __SPACEFACE_DEV__) && typeof console !== 'undefined' && console.warn) {
          console.warn('[simLane] freeze episode opened', JSON.stringify(openFreeze.snapshot));
        }
      }
    } else if (openFreeze) {
      openFreeze.durationMs = Math.max(0, nowMs() - openFreeze.openedAtMs);
      openFreeze.closingSnapshot = freezeSnapshot();
      openFreeze = null;
    }
  }

  function scheduleFreezeSample() {
    if (freezeSampler !== null || laneClosed) return;
    freezeSampler = setTimeout(() => {
      freezeSampler = null;
      const now = nowMs();
      if (now - freezeSampledAtMs >= FREEZE_SAMPLE_MS * 0.5) {
        freezeSampledAtMs = now;
        freezeSample();
      }
      scheduleFreezeSample();
    }, FREEZE_SAMPLE_MS);
  }

  
  function flushWorkerClockDirectives({ projectCursor = false, frame = false } = {}) {
    if (laneClosed || !ready || workerClockMode !== 'worker-local') return;
    if (frame) {
      lastFrameFlushAtMs = nowMs();
      flushPendingPointerMoves();
      // A frame's samples survive an in-flight command: the next flush that can post takes them.
      frameSamplePending = true;
    }
    if (projectCursor) cursorProjectionPending = true;
    // A timer tick can publish just before a main command reaches the worker's
    // serialized chain. Its reply has commandSequence 0 (or an older command
    // sequence) but still needs an ACK; withholding that ACK while the command
    // is in flight deadlocks the worker's coalesced reply and leaves every later
    // RPC buffered. ACKs are safe to send alone; commands remain FIFO below.
    // The advancing worker can accept ordered controls before main receives an
    // older reply. Otherwise a render task can strand a readiness/key-release
    // event while its simulation deadline passes. The focus hold can already have paused
    // the main clock before its blur arrives. Flight's complete release still ships ordered
    // with its pause snapshot, without waiting for a previous presentation acknowledgement.
    const advancingFlight = workerClockRequested && state.mode === 'flight' && state.timeScale > 0;
    const releasingFlight = blurReleasePending && state.mode === 'flight';
    if (workerClockCommandInFlight && !advancingFlight && !releasingFlight) {
      return;
    }
    const commands = envelopeRing.drain();
    blurReleasePending = false;
    // A clock reply is an acknowledgement boundary, not an input/presentation
    // boundary. Projecting the cursor here turns a real raycast helper into a
    // synthetic cursorProjection command on every reply, which schedules the
    // next reply indefinitely. Reproject only at rAF or input boundaries.
    const samplePresentation = projectCursor || cursorProjectionPending;
    if (samplePresentation) {
      // A real DOM input boundary must refresh the worker's projection even
      // when an earlier lifecycle/input reset retained identical coordinates.
      const hasDomInput = commands.some(command => command.t === 'dom');
      // A gamepad is polled once per presented frame; an input edge between frames does not
      // re-sample it (unchanged samples never ship anyway).
      if (frameSamplePending) appendGamepadFrame(commands);
      appendCursorProjection(commands, hasDomInput);
      cursorProjectionPending = false;
    }
    // The displayed camera is sampled once per presented frame, never per input edge.
    const cameraFrame = frameSamplePending ? sampleCameraFrame() : null;
    if (samplePresentation) frameSamplePending = false;
    const hasCameraChange = cameraFrameChanged(cameraFrame);
    const restore = currentContinue();
    const continueAdmissionReady = nowMs() >= (restore?.nextAcknowledgementAt ?? 0) ? readyContinuePicture() : undefined;
    if (commands.length === 0 && pendingSteps <= 0 && !hasCameraChange && !continueAdmissionReady) return;

    // Same displayed-camera transport as the main-clock flush: only real
    // command batches carry it — a bare clock ack never forces one into being.
    // Unchanged frames are pure overhead (envelope build + worker apply + a
    // commandAck row per post): the per-frame presentation flush picks the
    // changed camera up within a frame anyway.
    if (hasCameraChange) appendCameraFrame(commands, cameraFrame || sampleCameraFrame());
    const commandSequence = ++workerClockCommandSequence;
    if (commands.some(command => ['mode', 'settings', 'nav', 'rpc', 'spawn', 'remove', 'promote', 'ui'].includes(command.t)
      || (command.t === 'bus' && REPLY_COMPATIBILITY_BARRIER.test(command.p?.emit)))) {
      compatibilityBarrierCommandSequence = commandSequence;
    }
    const msg = {
      kind: 'clockCommand',
      seq: nextToken(),
      commandSequence,
      commands,
      steps: Math.max(0, pendingSteps),
      generation: lifecycleGeneration,
      lifecycleGeneration,
      admissionGeneration: drawAdmissionGeneration(),
      continueAdmissionReady,
      timeScale: Number.isFinite(state.timeScale) ? state.timeScale : 0,
      timeEffectsSnapshot: readLocalTimeEffectsSnapshot(state),
    };
    if (continueAdmissionReady) {
      restore.nextAcknowledgementAt = nowMs() + 250;
      restore.acknowledgements = (restore.acknowledgements ?? 0) + 1;
    }
    postedSteps += Math.max(0, pendingSteps);
    pendingSteps = 0;
    workerClockCommandInFlight = true;
    workerClockCommandInFlightSequence = commandSequence;
    workerClockLastCommandScale = msg.timeScale;
    const commandFlight = {
      kind: 'clockCommand',
      seq: msg.seq,
      commandSequence,
      sentMs: nowMs(),
      mainThreadDelayedMs: 0,
      ops: Array.isArray(msg.commands)
        ? msg.commands.slice(0, 12).map((command) => command?.t || '?') : [],
    };
    workerClockLatestCommandFlight = commandFlight;
    postedDirectives++;
    // Local-clock commands are RPC-like transport boundaries even though the
    // worker reply is unsolicited. Watch them with the same responsive-dispatch
    // budget as directive-driven tick replies.
    // New input must not renew a dead worker's timer. Keep the watched fence
    // until genuine cumulative ACK progress permits its budget to hand off.
    if (!workerClockCommandFlight) {
      workerClockCommandFlight = commandFlight;
      watchFlight(commandFlight);
    }
    postLaneDirective(msg);
  }

  // Latest-wins pointer state (step 4). One row per pointer event type survives to the batch.
  const pendingPointerMoves = new Map();
  let pendingPointerSinceMs = -1;
  function coalescePointerMove(desc) {
    const type = desc.d.type;
    const prior = pendingPointerMoves.get(type);
    if (prior) {
      const next = { ...desc, d: { ...desc.d } };
      next.d.movementX = (Number(prior.d.movementX) || 0) + (Number(desc.d.movementX) || 0);
      next.d.movementY = (Number(prior.d.movementY) || 0) + (Number(desc.d.movementY) || 0);
      pendingPointerMoves.set(type, next);
    } else {
      pendingPointerMoves.set(type, desc);
      if (pendingPointerSinceMs < 0) pendingPointerSinceMs = nowMs();
    }
    coalescedPointerEvents++;
  }
  function flushPendingPointerMoves() {
    if (!pendingPointerMoves.size) return;
    for (const desc of pendingPointerMoves.values()) pushLaneCommand(envelopeRing, desc);
    pendingPointerMoves.clear();
    pendingPointerSinceMs = -1;
  }
  let coalescedPointerEvents = 0;
  let frameSamplePending = false;
  let lastFrameFlushAtMs = -Infinity;

  function scheduleDomEventFlush(heldState = false) {
    if (laneClosed || !ready) return;
    if (heldState && workerClockMode === 'worker-local') {
      // The presented frame flushes held state. This timer is only the fallback for a page that
      // is not presenting (menus with no rAF): it never fires a second batch inside a frame.
      if (domEventFlushTimer !== null) return;
      domEventFlushTimer = setTimeout(() => {
        domEventFlushTimer = null;
        if (laneClosed) return;
        if (nowMs() - lastFrameFlushAtMs < DOM_STATE_FALLBACK_MS) return;
        flushPendingPointerMoves();
        lastDomEventFlushAtMs = nowMs();
        flushDirectives({ projectCursor: true });
      }, DOM_STATE_FALLBACK_MS);
      return;
    }
    const now = nowMs();
    const delay = DOM_EVENT_FLUSH_MIN_MS - (now - lastDomEventFlushAtMs);
    if (delay <= 0) {
      lastDomEventFlushAtMs = now;
      flushDirectives({ projectCursor: true });
      return;
    }
    if (domEventFlushTimer !== null) return;
    domEventFlushTimer = setTimeout(() => {
      domEventFlushTimer = null;
      if (laneClosed) return;
      lastDomEventFlushAtMs = nowMs();
      flushDirectives({ projectCursor: true });
    }, delay);
  }

  function flushDirectives(options = {}) {
    if (laneClosed || !ready) return;
    flushWorkerClockDirectives(options);
  }

  


  
  
  // ---- DOM surface -------------------------------------------------------------------------
  function installLaneDomSurface(st) {
    if (typeof window === 'undefined' || !window || typeof window.addEventListener !== 'function') {
      return { dispose() {} };
    }
    let canvas = (typeof document !== 'undefined')
      ? document.getElementById('gl-canvas') : null;
    const bindings = [];
    const listen = (target, type, fn, options) => {
      if (!target || typeof target.addEventListener !== 'function') return;
      target.addEventListener(type, fn, options);
      bindings.push({ target, type, fn, options });
    };

    listen(window, 'resize', () => {
      laneDomEvent({ type: 'resize' });
      laneViewport(viewportSize().w, viewportSize().h);
    });
    let lastKeyRepeatShipAtMs = -Infinity;
    listen(window, 'keydown', (e) => {
      const repeat = e.repeat === true;
      if (repeat) {
        // Held-key repeats only carry the kbm-liveness stamp worker-side; a
        // heartbeat keeps it fresh without posting at OS repeat rate.
        const now = nowMs();
        if (now - lastKeyRepeatShipAtMs < DOM_REPEAT_HEARTBEAT_MS) return;
        lastKeyRepeatShipAtMs = now;
      }
      const desc = flightKeyDownDescriptor(st, e, captureTetherPointer);
      if (repeat && desc && typeof desc === 'object') desc.repeat = true;
      laneDomEvent(desc);
    });
    listen(window, 'keyup', (e) => {
      laneDomEvent(flightKeyUpDescriptor(e));
    }, { capture: true });
    listen(window, 'blur', () => laneDomEvent({ type: 'blur' }));

    const pointerDescriptor = (e) => flightPointerDescriptor(e, canvas, st);
    const handlePointerMove = (e) => {
      if (!isTouchPointer(e)) laneDomEvent(pointerDescriptor(e));
    };
    listen(window, 'mousemove', handlePointerMove, { capture: true });
    listen(window, 'pointermove', handlePointerMove, { capture: true });
    const disposePointerSurface = bindFlightPointerSurface({
      bus,
      canvas,
      windowTarget: window,
      onMouseDown: (e, currentCanvas) => {
        // The press carries the floor point under the pointer AT the press: seat the pointer first, since
        // coalesced moves are only applied once a frame.
        const pointer = pointerDescriptor(e);
        rememberPointerPosition(pointer);
        if (e.button === 2) { rightPress.x = cursorScreen.x; rightPress.y = cursorScreen.y; }
        laneDomEvent(flightMouseDownDescriptor(e, currentCanvas, pointer, st, captureCursorAim));
      },
      onPointerLeave: () => laneDomEvent({ type: 'tetherPointerLeave' }),
      onMouseCancel: () => {
        cursorScreen.has = false;
        rightPress.x = rightPress.y = null;
        laneDomEvent({ type: 'tetherPointerLeave', cancelMouse: true });
      },
      onCanvasChanged: (replacement) => {
        canvas = replacement;
        laneDomEvent({ type: 'tetherPointerLeave' });
      },
      suppressContextMenu: true,
    });
    listen(window, 'mouseup', (e) => {
      if (isTouchPointer(e)) return;
      rememberPointerPosition(pointerDescriptor(e));
      const up = flightMouseUpDescriptor(e, captureCursorAim);
      if (e.button === 2) { stampRightPressWorld(up); rightPress.x = null; rightPress.y = null; }
      laneDomEvent(up);
    }, { capture: true });
    listen(window, 'pointercancel', (e) => {
      if (!isTouchPointer(e)) laneDomEvent({ type: 'blur' });
    });
    const pointerLockTarget = typeof document !== 'undefined' ? document : null;
    listen(pointerLockTarget, 'pointerlockchange', () => {
      if (!pointerLockTarget || !pointerLockTarget.pointerLockElement) {
        laneDomEvent({ type: 'blur' });
      }
    });
    listen(pointerLockTarget, 'visibilitychange', () => {
      if (pointerLockTarget?.visibilityState === 'hidden') laneDomEvent({ type: 'blur' });
    });

    // The mobile touch deck is DOM — it runs here and ships resolved gesture
    // frames as touchFrame descriptors to the worker's input reducer.
    const laneTouch = createLaneTouchSurface({ state: st, bus, helpers });

    return {
      releaseHeldControls: () => laneTouch.releaseHeldControls?.(),
      dispose() {
        disposePointerSurface();
        try { laneTouch.dispose(); } catch (_) {}
        for (const { target, type, fn, options } of bindings) {
          try { target.removeEventListener(type, fn, options); } catch (_) { /* host teardown */ }
        }
        bindings.length = 0;
      },
    };
  }
  domSurface = installLaneDomSurface(state);

  // ---- ui fold sampling ------------------------------------------------------------------------
  let lastModalActive = null;
  let lastScreenStackLen = -1;
  let lastSectorShellAdmission = false;
  function sampleLaneUiFold() {
    const stack = state.ui && Array.isArray(state.ui.screenStack) ? state.ui.screenStack.length : 0;
    const modal = modalInputActive();
    const sectorShellAdmission = state.render?.loadSession?.holds?.sectorShellAdmission === true;
    if (modal === lastModalActive && stack === lastScreenStackLen
      && sectorShellAdmission === lastSectorShellAdmission) return;
    lastModalActive = modal;
    lastScreenStackLen = stack;
    lastSectorShellAdmission = sectorShellAdmission;
    laneUiFold({ modalActive: modal, screenStackLen: stack, sectorShellAdmission });
  }

  // ---- main→worker bus forward -------------------------------------------------------------------
  // Echo suppression is type-scoped — the same shape the worker applies to
  // replayed main→worker emits (simWorkerHost suppressedEmitTypes). While a
  // replayed worker emit of type T dispatches to main listeners, only a
  // re-emit of T inside that window is the echo; a different forwarded type
  // raised by a replay listener is a genuine cascaded intent and still ships.
  const suppressedForwardTypes = new Map();
  // Census coverage check: emits whose type is in NEITHER the forward set nor
  // the generated KNOWN_UNFORWARDED set die at the boundary unrecorded —
  // counted per type so a missed census entry surfaces in getDiagnostics()
  // (and trips the LANE-FWD gate's unforwardedEmitCount === 0 assertion)
  // instead of vanishing silently. Main-only emits ride KNOWN_UNFORWARDED and
  // stay uncounted.
  let unforwardedEmitCount = 0;
  const unforwardedEmitTypes = new Map();
  const busForward = installBusForward(bus);
  function installBusForward(b) {
    if (!b || typeof b.emit !== 'function') return null;
    const origEmit = b.emit.bind(b);
    const origQueue = typeof b.queue === 'function' ? b.queue.bind(b) : null;
    // Shared forward gate for emit AND queue: eventBus.queue() defers through
    // an internal deferred[] pool drained by flush()→emitAll — the wrapped
    // b.emit is never re-entered, so without this wrap a queued emission of a
    // forwarded type silently never reached the worker (stage-9 finding).
    // Queued emits forward at queue time: the worker applies the envelope on
    // its next directive drain while the local deferred slot still delivers to
    // main subscribers on this realm's flush cadence.
    const maybeForward = (type, payload) => {
      if (typeof type !== 'string') return;
      if ((suppressedForwardTypes.get(type) | 0) > 0) { suppressedEchoes++; return; }
      if (MAIN_TO_SIM_BUS_EVENTS.has(type)) {
        try {
          let wirePayload = payload;
          if (type === 'game:load' || type === 'game:save') {
            // Stage the browser's save and local racing data in the worker.
            const authoritativeFallback = payload && payload.__laneStorageFallback;
            wirePayload = Object.assign({}, payload);
            delete wirePayload.__laneStorageFallback;
            wirePayload.__laneStorage = collectLaneSaveStorage(laneSaveRelayFallback,
              authoritativeFallback);
          }
          // Same projection the worker→main bridge applies: live sim objects
          // flatten to { entityRef } tokens and unflattenable members reject
          // the whole emit (counted, never shipped malformed).
          const flat = flattenEventPayload(wirePayload);
          if (typeof flat === 'symbol') {
            droppedEnvelopes++;
          } else {
            laneBusEmit(type, flat);
          }
        } catch (_) { droppedEnvelopes++; }
      } else if (!KNOWN_UNFORWARDED_BUS_EVENTS.has(type)) {
        unforwardedEmitCount++;
        if (unforwardedEmitTypes.size < 256) {
          unforwardedEmitTypes.set(type, (unforwardedEmitTypes.get(type) || 0) + 1);
        }
      }
    };
    b.emit = (type, payload) => {
      // Forward BEFORE dispatch: a listener that emits a nested forwarded type inside this
      // emit would otherwise ship the child to the worker ahead of its parent — inverted
      // causality on the bus's own ordering. Snapshotting at the emit boundary also keeps
      // the wire payload free of any mutation a listener makes to the shared object.
      maybeForward(type, payload);
      return origEmit(type, payload);
    };
    if (origQueue) {
      b.queue = (type, payload) => {
        maybeForward(type, payload);
        return origQueue(type, payload);
      };
    }
    return {
      restore() {
        b.emit = origEmit;
        if (origQueue) b.queue = origQueue;
      },
    };
  }

  // ---- runner -------------------------------------------------------------------------------
  const runner = {
    fixedDt: LOOP_FIXED_DT,
    maxSteps: MAX_CATCHUP_STEPS,
    clockOwner: workerClockMode,
    advance(frameDt, timeScale = state.timeScale, perCallStepCap = MAX_CATCHUP_STEPS) {
      assertLaneOpen();
      advanceResult.compatibilityReplyDeferred = false;
      const requestedStepCap = Number.isFinite(perCallStepCap)
        ? Math.floor(perCallStepCap)
        : MAX_CATCHUP_STEPS;
      const effectiveStepCap = Math.max(1, Math.min(MAX_CATCHUP_STEPS, requestedStepCap));
      state.simCatchupIndex = 0;
      // Identical arithmetic to the in-process advance — the step callback
      // counts into pendingSteps instead of stepping inline.
      advanceFixedTimestep(
        state.accumulator,
        frameDt,
        timeScale,
        () => { pendingSteps++; state.simCatchupIndex = (state.simCatchupIndex | 0) + 1; },
        advanceResult,
        LOOP_FIXED_DT,
        effectiveStepCap,
      );
      // While a directive is in flight, multiple presentation frames can owe the next
      // batch. Apply the same catch-up ceiling to that combined debt: replaying all of
      // it makes each reply slower and the next batch larger. Only whole overdue ticks
      // are shed; command order and the accumulator's fractional phase remain intact.
      const queuedOverflow = capPendingSteps(effectiveStepCap);
      if (queuedOverflow > 0) {
        advanceResult.shedBacklog = true;
        advanceResult.shedSteps += queuedOverflow;
        advanceResult.steps = Math.max(0, advanceResult.steps - queuedOverflow);
      }
      advanceResult.stepCap = effectiveStepCap;
      advanceResult.catchupPresentationSkips = Math.max(0, (advanceResult.steps | 0) - 1);
      state.accumulator = advanceResult.accumulator;
      serviceFrameBoundary();
      drainLeanTransport(true);
      sampleLaneUiFold();
      flushDirectives({ projectCursor: workerClockMode === 'worker-local', frame: true });
      readPoseFeed();
      return advanceResult;
    },
    /** presentationRunner: one call per animation-frame callback, presented or not. */
    noteAnimationFrame() { animationFrameAtMs = nowMs(); },
    heartbeat(frameAt = nowMs()) {
      if (workerClockMode !== 'worker-local' || laneClosed || !ready) return;
      const frameGap = lastHeartbeatFrameAt === null ? 0 : frameAt - lastHeartbeatFrameAt;
      lastHeartbeatFrameAt = frameAt;
      if (livenessHeartbeat) {
        // A sleeping tab or a stalled main thread could not receive the echo. Only
        // charge the worker for time in which presentation has been servicing replies.
        livenessHeartbeat.waitMs += Math.max(0, Math.min(frameGap, LANE_WATCHDOG_SAMPLE_MS));
        if (livenessHeartbeat.waitMs >= LANE_HEARTBEAT_MISS_MS) {
          failLane(`sim worker heartbeat missed for ${LANE_HEARTBEAT_MISS_MS}ms`, 'heartbeat');
          return;
        }
      }
      const episode = openFreeze;
      const sampleId = episode && !episode.sampleRequested ? episode.motionSampleId : null;
      // The worker already echoes these out of band. Negative ids are liveness
      // samples and positive ids still belong to the freeze recorder.
      const sampleLiveness = sampleId === null && !livenessHeartbeat && frameAt >= nextLivenessSampleAt;
      if (sampleLiveness) {
        livenessHeartbeat = { id: --livenessSampleId, waitMs: 0 };
        nextLivenessSampleAt = frameAt + LANE_HEARTBEAT_SAMPLE_MS;
      }
      const beat = {
        kind: 'laneHeartbeat',
        sentAtMs: heartbeatStampClock
          ? heartbeatStampClock.timeOriginMs + heartbeatStampClock.nowMs()
          : wallNowMs(),
        clockKind: heartbeatStampClock ? 'performance' : heartbeatClockKind(),
      };
      if (workerClockRequested && displayClock) {
        // Publish demand after this frame's control flush. The worker must not
        // spend it until the matching input sequence is on its directive chain.
        const hz = Math.min(Number(state.render?.displayHz) || 60, Number(state.render?.frameCap) || Infinity);
        const scale = state.timeScale > 0 ? easedPacingScale(state) : 0;
        const target = displayClock.advance(frameGap / 1000, scale, completedSteps(), hz);
        poseFeed.displayTimeS = poseFeed.active && state.mode === 'flight' && scale > 0
          ? displayClock.timeOf(poseFeed.snapshot) : NaN;
        if (rosterFromTable) renderTableReader.requestSteps(target, workerClockCommandSequence, workerClockGeneration);
        if (!rosterFromTable || typeof Atomics.waitAsync !== 'function') {
          beat.targetTick = target;
          beat.generation = workerClockGeneration;
          beat.commandSequence = workerClockCommandSequence;
        }
      }
      if (sampleId != null) beat.motionSampleId = sampleId;
      else if (sampleLiveness) beat.motionSampleId = livenessHeartbeat.id;
      try {
        channel.post(beat);
        if (sampleId != null) episode.sampleRequested = true;
      } catch (error) {
        if (sampleLiveness) failLane(`sim worker heartbeat could not be sent: ${error?.message || error}`, 'heartbeat');
      }
    },
    stepOnce() {
      assertLaneOpen();
      pendingSteps++;
      flushDirectives({ projectCursor: workerClockMode === 'worker-local' });
      return true;
    },
    prepareWithoutAdvance({ deferPoseProjection = false, deferCoveredReplyPlayback = false } = {}) {
      assertLaneOpen();
      advanceResult.compatibilityReplyDeferred = false;
      advanceResult.steps = 0;
      advanceResult.shedBacklog = false;
      advanceResult.shedSteps = 0;
      advanceResult.accumulator = Number.isFinite(state.accumulator)
        ? Math.max(0, state.accumulator) : 0;
      const controlsFirst = workerClockMode === 'worker-local' && workerClockRequested
        && state.mode === 'flight' && state.timeScale > 0;
      if (controlsFirst) {
        // Poll the gamepad and publish the current controls before decoding or
        // replaying a batch of read-model work. Projection uses the last drawn view.
        sampleLaneUiFold();
        flushDirectives({ projectCursor: true, frame: true });
      }
      serviceFrameBoundary();
      const applyInline = () => {
        drainLeanTransport(true);
        sampleLaneUiFold();
        if (controlsFirst) flushDirectives();
        else flushDirectives({ projectCursor: workerClockMode === 'worker-local', frame: true });
      };
      applyInline();
      readPoseFeed(deferPoseProjection);
      return advanceResult;
    },
    finishDeferredCompatibilityFrame() {
      // The compatibility defer machinery went with the reply queue: nothing ever defers.
    },
    readPictureForPresentation() {
      if (laneClosed || !ready || !currentDrawAdmission()) return null;
      if (poseProjectionDeferred) projectPoseFeed(nowMs());
      if (state.mode !== 'flight' || !(state.timeScale > 0)
          || (worldHoldPlateVisible() && !worldHoldPlateWillClearOnSubmit())
          || state.render?.contextRecovery?.pending === true) return null;
      return currentWindowFlightPicture(combatDrawObservation, drawAdmissionGeneration(),
        lifecycleGeneration, combatDrawRetiredEpoch);
    },
    presentPendingWindowProjectiles() {
      combatFrameView?.presentPendingProjectiles();
    },
    presentCombatOnDrawnClock() {
      if (laneClosed || !ready || !currentDrawAdmission()) return;
      presentCombatOnDrawnClock();
    },
    onPictureSubmitted(receipt) {
      if (laneClosed || !ready || !currentDrawAdmission() || !receipt) return;
      noteFlightPictureInputs(receipt);
      if (requiredOutcomes?.cover(outcomeCoverageWithPresentedClock(receipt))) acknowledgeRequiredOutcomes();
    },
    interpolationAlpha() {
      assertLaneOpen();
      const accumulator = Number.isFinite(state.accumulator) ? state.accumulator : 0;
      const alpha = accumulator / LOOP_FIXED_DT;
      return alpha < 0 ? 0 : (alpha > 1 ? 1 : alpha);
    },
    consumeLatestCompletedTick(out) {
      assertLaneOpen();
      if (!out || typeof out !== 'object') {
        throw new TypeError('consumeLatestCompletedTick requires a caller-owned output object');
      }
      let physicalConsumed = 0;
      let representedConsumed = 0;
      let earliestJournalStart = 0;
      let latestFullRebuildStart = null;
      let fullRebuild = false;
      let rebuildGeneration = 0;
      let fullRebuildCount = 0;
      // An unpaced SAB reply can arrive after prepareWithoutAdvance. Repair
      // only its dirty covered rows before presentation consumes them.
      const absorb = (rec) => {
        const represented = completedRecordCount(rec);
        const full = rec.fullRebuild === true;
        if (physicalConsumed === 0) earliestJournalStart = rec.journalStart;
        out.sequence = rec.sequence;
        out.tick = rec.tick;
        out.simTime = rec.simTime;
        out.stateDigestMarker = rec.stateDigestMarker;
        out.inputSequence = rec.inputSequence;
        out.inputCommandSeq = rec.inputCommandSeq;
        out.inputWallMs = rec.inputWallMs;
        out.lifecycleGeneration = rec.lifecycleGeneration;
        out.journalStart = rec.journalStart;
        out.journalEnd = rec.journalEnd;
        if (full) {
          fullRebuild = true;
          latestFullRebuildStart = Number.isSafeInteger(rec.fullRebuildStart)
            ? rec.fullRebuildStart : rec.journalStart;
        }
        rebuildGeneration = Math.max(
          rebuildGeneration,
          Number.isSafeInteger(rec.rebuildGeneration) ? rec.rebuildGeneration : 0,
        );
        fullRebuildCount += completedFullCount(rec);
        representedConsumed += represented;
        physicalConsumed++;
      };
      while (completedCount > 0) {
        const rec = completedTicks[completedRead];
        absorb(rec);
        completedRead = (completedRead + 1) % LANE_COMPLETED_TICK_CAPACITY;
        completedCount--;
      }
      if (completedOverflow) {
        absorb(completedOverflow);
        completedOverflow = null;
      }
      if (representedConsumed > 0) {
        // A rebuild supersedes every older range still waiting in the ring. Do
        // not hand presentation a pre-rebuild start that the worker already
        // discarded; the full boundary is the only valid beginning.
        out.journalStart = fullRebuild
          ? (Number.isSafeInteger(latestFullRebuildStart)
            ? latestFullRebuildStart : earliestJournalStart)
          : earliestJournalStart;
        out.fullRebuild = fullRebuild;
        out.rebuildGeneration = rebuildGeneration;
        out.coalescedCount = representedConsumed;
        out.fullRebuildCount = fullRebuildCount;
        out.fullRebuildStart = fullRebuild
          ? (Number.isSafeInteger(latestFullRebuildStart) ? latestFullRebuildStart : out.journalStart)
          : null;
      }
      if (representedConsumed > 1) skippedPresentationTicks += representedConsumed - 1;
      consumedTickCount += representedConsumed;
      return representedConsumed;
    },
    alignJournalCursor(sequence) {
      assertLaneOpen();
      if (!Number.isSafeInteger(sequence) || sequence < 0) {
        throw new RangeError(`SimulationRunner journal cursor is invalid (${sequence})`);
      }
      if (completedCount > 0 || completedOverflow) {
        throw new Error('SimulationRunner cannot align the journal cursor with pending completed ticks');
      }
      // The real cursor lives in the worker; only bounds-check on this side.
      return sequence;
    },
    setLifecycleGeneration(value, { discardFlightInput = false } = {}) {
      const nextGeneration = Number.isSafeInteger(value) && value >= 0 ? value : lifecycleGeneration;
      if (nextGeneration !== lifecycleGeneration) {
        poseFacadePending = true;
        closeCombatPictureSource();
        newerLegacyPoseIds.clear();
        retainedLegacyActorPoses.clear();
        legacyFacadePoses = new WeakMap();
        newestUncoveredLegacyTick = -1;
        if (discardFlightInput) {
          envelopeRing.discardFlightInput();
          blurReleasePending = false;
          pendingPointerMoves.clear();
          cursorProjectionPending = false;
          cursorScreen.x = cursorScreen.y = null;
          cursorScreen.has = false;
          tetherPointerOnCanvas = false;
          const input = state.input;
          if (input) {
            input.moveX = input.moveZ = input.turnIntent = 0;
            input.fire = input.boost = input.brake = false;
            input.fireGroup = null;
            if (input.pointerScreen) input.pointerScreen.active = false;
          }
        }
        revokeCeresCradleReceipts(readModel, state);
        clearLanePendingTarget(state);
        ceresActuationTick = -1;
      }
      lifecycleGeneration = nextGeneration;
      setTimeEffectsGeneration(state, lifecycleGeneration);
    },
    setClockActive(active, reason, clock = null) {
      displayClock = clock;
      if (laneClosed) return false;
      if (workerClockMode === 'worker-local') {
        workerClockRequested = active === true;
        if (!workerClockRequested) resetFlightPictureHold();
        workerClockGeneration++;
        if (ready) {
          postWorkerClockControl();
          flushDirectives();
        }
        return workerClockRequested;
      }
      return false;
    },
    getLifecycleGeneration: () => lifecycleGeneration,
    openCombatPictureSource,
    getPendingCompletedTickCount: () => completedCount
      + (completedOverflow ? completedRecordCount(completedOverflow) : 0),
    isClosed: () => laneClosed,
    close,
    // E10 frame truth: a per-presented-frame sampler that fills caller-owned scratch instead
    // of allocating the full getDiagnostics() shape (which builds nested maps per call).
    getFrameTruthSample(out = {}) {
      const sample = out && typeof out === 'object' ? out : {};
      const work = workerLastReplyWork || null;
      sample.workerWorkMs = work ? work.workMs : null;
      sample.workerStepsMs = work ? work.stepsMs : null;
      sample.workerPackMs = work ? work.packMs : null;
      sample.applyMs = workerApplyMs;
      sample.simStepP99Ms = workerClockLastDiagnostics?.flightStep?.simStepP99Ms ?? null;
      sample.wakeLateP99Ms = workerClockLastDiagnostics?.wakeLateP99Ms ?? null;
      // MEASURE-SPLIT-1 fix 9: per-reply apply split (fold / reconcile / event
      // replay). Scalars into caller-owned scratch: zero allocation. The slow
      // ring itself rides getDiagnostics().workerSlowApplies (already exported).
      sample.applyFoldMs = work && Number.isFinite(work.applyFoldMs) ? work.applyFoldMs : null;
      sample.applyReconcileMs = work && Number.isFinite(work.applyReconcileMs) ? work.applyReconcileMs : null;
      sample.applyEventsMs = work && Number.isFinite(work.applyEventsMs) ? work.applyEventsMs : null;
      sample.stallMs = work ? work.stallMs : null;
      sample.replyAgeMs = lastAppliedAtMs >= 0 ? Math.max(0, nowMs() - lastAppliedAtMs) : null;
      return sample;
    },
    getDiagnostics() {
      const combatWireStats = combatFrameReceiver?.getStats();
      const posePlayer = (() => {
        const snap = poseFeed.snapshot;
        if (!snap || !snap.rows || !Number.isSafeInteger(snap.playerId)) return null;
        for (let i = 0, o = 0; i < snap.count; i++, o += (snap.stride ?? POSE_ROW_STRIDE)) {
          if (snap.rows[o] !== snap.playerId) continue;
          return {
            x: snap.rows[o + 3], z: snap.rows[o + 5],
            vx: snap.rows[o + 9], vz: snap.rows[o + 10],
            speed: Math.hypot(snap.rows[o + 9], snap.rows[o + 10]),
            occupantGeneration: snap.rows[o + 2],
          };
        }
        return null;
      })();
      return {
        closed: laneClosed,
        closeComplete: laneClosedComplete,
        lane: 'worker',
        clockOwner: workerClockMode,
        workerClockMode,
        workerClockRequested,
        workerClockGeneration,
        workerClockCommandInFlight,
        workerClockCommandSequence,
        workerClockLastAppliedCommandSequence,
        workerClockLastCommandScale,
        workerClockLastDiagnostics,
        workerClockLive: openFreeze?.workerLive ?? null,
        workerClockCommandWallMs: workerClockCommandFlight
          ? Math.max(0, nowMs() - workerClockCommandFlight.sentMs) : null,
        workerClockCommandMainThreadDelayedMs: workerClockCommandFlight
          ? workerClockCommandFlight.mainThreadDelayedMs : null,
        workerClockCommandResponsiveMs: workerClockCommandFlight
          ? Math.max(0, nowMs() - workerClockCommandFlight.sentMs
            - workerClockCommandFlight.mainThreadDelayedMs) : null,
        domainProfile: resolved.domainProfile || 'station',
        domainProfileRequested: resolved.domainProfileRequested,
        laneReady: ready,
        replyCount,
        workerLastReplyWork,
        workerSystemProfile,
        workerApplyMs,
        workerApplyMaxMs,
        workerApplyOver100,
        workerApplyMaxWork,
        workerSlowApplies: workerSlowApplies.slice(),
        workerSlowEvents: workerSlowEvents.slice(),
        freezeActive: openFreeze != null,
        freezeEpisodes,
        replyLagEpisodes,
        coveredHoldSamples,
        flightActions: { sequence: flightActionSequence, invalidBatches: invalidFlightActionBatches,
          receipts: flightActionReceipts.slice() },
        combatDrawPackets: combatWireStats ? {
          ...combatWireStats,
          epoch: combatDrawObservation?.epoch ?? null,
          tick: combatDrawObservation?.coverageTick ?? null,
          rows: combatDrawView.entities.length,
          actors: combatActorView.byId.size,
          attachment: combatLineView.tether?.attachmentId ?? null,
          resolvedInputSequence: combatDrawObservation?.resolvedInputSequence ?? null,
          outcomeSequence: combatDrawObservation?.outcomeSequence ?? null,
          requiredOutcomes: requiredOutcomes?.getStats() ?? null,
          requiredOutcomeAdmissionRefusals,
          requiredGameplayFactsReceived,
          earlyKillFactsEmitted,
          earlyKillFactDuplicates,
          gameplayFactRing: gameplayFactReader?.stats() ?? null,
          ageMs: combatDrawObservation && Number.isFinite(globalThis.performance?.timeOrigin)
            ? globalThis.performance.timeOrigin + nowMs() - combatDrawObservation.timeOrigin - combatDrawObservation.monotonicMs
            : null,
        } : null,
        poseTable: {
          mode: poseShared || rosterFromTable ? 'shared' : 'transfer',
          active: poseFeed.active,
          frames: poseFeedFrames,
          rows: poseFeed.snapshot ? poseFeed.snapshot.count : 0,
          facadeRows: poseFacadeRows,
          tick: poseFeed.snapshot ? poseFeed.snapshot.tick : null,
          simTime: poseFeed.snapshot ? poseFeed.snapshot.simTime : null,
          // The worker's own clock at that write (its performance.now): world speed measured on the
          // worker, independent of when the main thread looks.
          workerWallMs: poseFeed.snapshot ? poseFeed.snapshot.wallMs : null,
          playerPose: posePlayer,
          ageMs: poseFeedLastAdvanceAtMs >= 0 ? Math.max(0, nowMs() - poseFeedLastAdvanceAtMs) : null,
          transferArrivals: poseTransferArrivals,
          generationMismatchFrames: poseGenerationMismatchFrames,
          generationMismatchLiveFrames: poseGenerationMismatchLiveFrames,
          truncatedWrites: poseFeed.snapshot ? poseFeed.snapshot.truncated || 0 : 0,
          workerReplySequence: poseFeed.snapshot ? poseFeed.snapshot.replySequence : null,
          workerUnacked: poseFeed.snapshot ? poseFeed.snapshot.unacked : null,
          workerRetained: poseFeed.snapshot ? poseFeed.snapshot.retained : null,
          writeErrors: poseFeed.snapshot ? poseFeed.snapshot.writeErrors || 0 : 0,
          reader: (rosterFromTable ? renderTableReader : poseReader).getStats(),
        },
        coalescedPointerEvents,
        gamepadIds: (() => {
          try {
            const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
            return [...pads].filter(Boolean).map((g) => g.id);
          } catch (_) { return null; }
        })(),
        lean: {
          requested: leanRequested,
          active: leanActive,
          ringShared: leanRingShared,
          renderTable: renderTableDescriptor ? (renderTableForWorker ? 'shared' : 'local') : null,
          ready: leanActive ? null : leanReady,
          transport: lean ? lean.diagnostics() : null,
        },
        msSinceLastAppliedReply: lastAppliedAtMs >= 0
          ? Math.max(0, nowMs() - lastAppliedAtMs) : null,
        postedDirectives,
        postedSteps,
        pendingSteps,
        queuedShedSteps,
        pendingRpcs: pendingRpcs.size,
        boundaryCaptureCount,
        boundaryErrorCount,
        snapshotObserverErrors,
        droppedEnvelopes,
        suppressedEchoes,
        domainAppliedKeys,
        unforwardedEmitCount,
        unforwardedEmitTypes: Object.fromEntries(unforwardedEmitTypes),
        skippedPresentationTicks,
        consumedTickCount,
        completedTicksPending: completedCount
          + (completedOverflow ? completedRecordCount(completedOverflow) : 0),
        completedTickSlotsPending: completedCount,
        completedTickCoalescingEvents,
        completedTickCoalescedCount,
        completedFullRebuildsCoalesced,
        journal: journal.getDiagnostics(),
        readModelEntities: readModel.entities.size,
        error: laneError,
        errorSite: laneErrorSite,
        // PresentationRunner consumes the same close-cause contract as the
        // in-process SimulationRunner. Preserve the transport names above
        // and expose aliases for the shared simulation-recovery surface.
        closeCauseMessage: laneError,
        closeCauseSite: laneErrorSite,
      };
    },
  };

  // ---- init directive --------------------------------------------------------------
  // Production route: simWorkerChannel built the payload (tables, arena,
  // storage keys, settings snapshot, census bytes, the 47-A contract) and
  // posted init right after prepare at spawn, while the title was up. The
  // lane adopts that init — same seq, same parts — and only waits for its
  // ready; Launch then waits on the run itself (newGameBoot), not on init.
  // A channel with no frame-zero init (injected test channels, a lane-built
  // browser channel) builds the identical payload here from the adopted-or-
  // built parts, with the census falling back to the worker's own download:
  // the main thread's census copy is the render side's, never forwarded.
  const adoptedInitSeq = channelInitParts && channel.simInitParts === initParts
    && typeof channel.simInitSeq === 'string' ? channel.simInitSeq : null;
  const initSeq = adoptedInitSeq ?? nextToken();
  const readyPromise = new Promise((resolve, reject) => {
    pending.set(initSeq, { kind: 'init', resolve, reject });
  });
  if (!adoptedInitSeq) {
    // Seed the worker's boot reconciliation from the browser's durable storage.
    const { initialSharedStoreKeys, initialRacingStorage } = collectSimInitStorageKeys({
      racingKeys: [RACING_RECORD_STORAGE_KEY, RACING_GHOST_STORAGE_KEY],
    });
    const initPayload = buildSimInitPayload({
      parts: initParts,
      seq: initSeq,
      generation: lifecycleGeneration,
      admissionGeneration: drawAdmissionGeneration(),
      clockMode: workerClockMode,
      // The worker compiles its combat paths in a throwaway fight before the real game (behind boot).
      bootRehearsal: workerClockMode === 'worker-local',
      timeScale: Number.isFinite(state.timeScale) ? state.timeScale : 0,
      timeEffectsSnapshot: readLocalTimeEffectsSnapshot(state),
      seed: (state.meta && Number.isSafeInteger(state.meta.seed) ? state.meta.seed : 1) >>> 0,
      settings: state.settings || {},
      initialSharedStoreKeys,
      initialRacingStorage,
      domainMirroring,
      shipInputSnapshots: snapshotObserver !== null,
      viewport: viewportSize(),
      // The worker realm has no filesystem — the scenario contract the main lane
      // already parsed rides the directive (host falls back to realm fs only when
      // this is absent, which is the node-adapter path).
      scenarioContract: helpers && helpers.scenarioContract ? canonicalClone(helpers.scenarioContract) : null,
      scenarioContractPath: helpers && helpers.scenarioContractPath ? helpers.scenarioContractPath : null,
      scenarioContractHash: helpers && helpers.scenarioContractHash ? helpers.scenarioContractHash : null,
      // The worker loads complete measurements in its own realm from the same immutable release.
      modelTruthCensusUrl: helpers?.modelTruthCensusUrl || null,
      modelTruthCensusBytes: null,
      sab: resolved.sab,
    });
    const initTransfer = simInitTransferList(initPayload, initParts);
    if (initTransfer.length) channel.post(initPayload, initTransfer);
    else channel.post(initPayload);
  }
  if (initParts.sabArena) {
    journal.attachSabArena(initParts.sabArena);
  }

  function applyClosingStorage(msg) {
    try {
      applyLaneSaveStorageOps(msg.storageOps, laneSaveRelayFallback, laneSaveStorageFailures);
    } catch (_) { /* a durable-relay fault must not hold teardown */ }
  }

  // The out-of-band bye only owns writes that never made it into a reply.
  // The final SAB drain owns the earlier published writes, even on a fault.
  function terminateChannel(bye = null) {
    if (channelTerminated) return;
    channelTerminated = true;
    if (shutdownByeTimer !== null) {
      clearTimeout(shutdownByeTimer);
      shutdownByeTimer = null;
    }
    if (!laneError) {
      if (bye) applyClosingStorage(bye);
    }
    try { if (typeof channel.terminate === 'function') channel.terminate(); } catch (_) {}
    laneClosedComplete = true;
  }

  function close() {
    if (liveLaneRuntime && liveLaneRuntime.state === state) liveLaneRuntime.closed = true;
    if (laneClosed) return false;
    const closingForLaneFailure = laneError !== null;
    if (workerClockMode === 'worker-local') {
      workerClockRequested = false;
      workerClockGeneration++;
      if (ready && !closingForLaneFailure) {
        try { postWorkerClockControl(); } catch (_) { /* dead channel */ }
      }
    }
    laneClosed = true;
    clearLanePendingTarget(state);
    if (stallWatchdogTimer !== null) {
      clearTimeout(stallWatchdogTimer);
      stallWatchdogTimer = null;
    }
    if (freezeSampler !== null) {
      clearTimeout(freezeSampler);
      freezeSampler = null;
    }
    // Lean: save writes of durable messages the ring drain has not reached yet, in order.
    if (leanDrainTimer !== null) {
      clearTimeout(leanDrainTimer);
      leanDrainTimer = null;
    }
    if (lean) {
      const leanStorage = lean.takeUnappliedStorage();
      if (leanStorage.length) applyClosingStorage({ storageOps: leanStorage });
    }
    if (renderTableDescriptor && getActiveRenderTable() === renderTableDescriptor) setActiveRenderTable(null);
    poseFeed.active = false;
    closeCombatPictureSource();
    poseChannel?.port1.close();
    setActivePoseFeed(null);
    combatFrameView?.clear();
    if (state.render?.combatActors === combatActors) delete state.render.combatActors;
    if (state.render?.combatLine === combatLine) delete state.render.combatLine;
    if (state.render?.combatBeams === combatBeams) delete state.render.combatBeams;
    try { resetFlightPictureHold(); } catch (_) { /* teardown */ }
    if (domEventFlushTimer !== null) {
      clearTimeout(domEventFlushTimer);
      domEventFlushTimer = null;
    }
    workerClockCommandFlight = null;
    workerClockLatestCommandFlight = null;
    workerClockCommandInFlight = false;
    workerClockCommandInFlightSequence = 0;
    try { uninstallSink(); } catch (_) {}
    try { if (busForward && typeof busForward.restore === 'function') busForward.restore(); } catch (_) {}
    try { domSurface.dispose(); } catch (_) {}
    try { journal.close(); } catch (_) {}

    // Directive entries (init, tick) carry optional resolvers — the boot
    // readyPromise hangs forever when a module-eval failure kills the worker
    // before its first reply, because onerror carries no seq. Reject them the
    // same way pendingRpcs are so a dead lane settles every waiter.
    for (const [, tracked] of pending) {
      try { tracked.reject?.(new Error(laneError || 'sim lane closed')); } catch (_) {}
    }
    pending.clear();
    for (const [, tracked] of pendingRpcs) {
      // The lane reports a fault once through its existing failure callback.
      // Awaiting callers still reject with the cause. Ignored work must not
      // produce additional page-level errors during authority teardown.
      tracked.promise.catch(() => {});
      try { tracked.reject(new Error(laneError || 'sim lane closed')); } catch (_) {}
    }
    pendingRpcs.clear();
    if (closingForLaneFailure) {
      // Already delivered queues above may contain committed storage. A fault
      // invalidates any later reply, so a broken authority gets no bye grace.
      terminateChannel();
      return true;
    }
    // Track the shutdown receipt, which carries the worker's last retained
    // storage writes, then wait a bounded window before terminating anyway:
    // terminate() on a real Worker channel would discard that queued reply.
    const shutdownSeq = nextToken();
    pending.set(shutdownSeq, { kind: 'shutdown' });
    try { postLaneDirective({ kind: 'shutdown', seq: shutdownSeq }); }
    catch (_) { /* dead channel — no bye is coming */ terminateChannel(); return true; }
    if (channelTerminated) return true;
    shutdownByeTimer = setTimeout(terminateChannel, SHUTDOWN_BYE_GRACE_MS);
    // Node-hosted verification lanes must not hold the process open for the
    // grace window; the browser's numeric timer handle has no unref.
    if (typeof shutdownByeTimer === 'object' && typeof shutdownByeTimer.unref === 'function') {
      shutdownByeTimer.unref();
    }
    return true;
  }

  const ownedRuntime = {
    runner,
    journal,
    lane: SIM_LANE.WORKER,
    readyPromise,
    close,
    getDiagnostics: runner.getDiagnostics,
  };
  liveLaneRuntime = { state, runtime: ownedRuntime, closed: false };
  return ownedRuntime;
}

