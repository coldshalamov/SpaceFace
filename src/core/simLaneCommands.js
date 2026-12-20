// S1 Phase-B stage 5 — lane-indirection for the former synchronous main→sim write surface.
//
// Every census `state.*` write routes through a lane writer here. Two modes:
//   - No sink installed (today's SIM_LANE=main): the writer calls the SAME shared applier
//     the worker drain uses → byte-identical direct mutation, unchanged semantics.
//   - Sink installed (whole-sim worker mode): the writer emits a command descriptor only.
//     Local state is untouched; the value lands when the worker drains the envelope and the
//     mirror brings it back. sink(descriptor) is installed by the host transport, which owns
//     correlation (rpc promises, spawn acks).
//
// The command ring (src/sim/runtime/simCommandChannel.js) imports the shared appliers + the
// settings allowlist from here — one source of truth for "which writes are legal".

import { bindSelection } from '../combat/targetIdentity.js';
import { occupantGenerationOf } from './entity.js';
import { simCommandSink as _sink } from './simLaneSharedCommands.js';
import { stableEntityKey } from '../data/interactionDescriptorCatalog.js';
import { describeComponent } from '../systems/interactionDescriptors.js';

export {
  applyLaneSetting, installSimCommandSink, laneCameraFramePayload, laneCommandSink,
  laneSetMode, laneTimeEffectsSnapshot, laneWriteSetting, LANE_SETTINGS_WRITERS, uninstallSimCommandSink,
} from './simLaneSharedCommands.js';

let _tokenSeq = 0;
const pendingTargetWrites = new WeakMap();

// A quiet refresh must not replace an explicit choice while the worker's
// already-ordered input fold is still on its way back to this facade.
export function laneTargetWritePending(state) {
  const pending = state && pendingTargetWrites.get(state);
  if (!pending) return false;
  if (pending.id != null) {
    const entity = state.entities?.get?.(pending.id);
    if (!entity || entity.alive === false || occupantGenerationOf(entity) !== pending.life) {
      pendingTargetWrites.delete(state); return false;
    }
  }
  if (state.player?.targetId === pending.id) { pendingTargetWrites.delete(state); return false; }
  return true;
}
export function clearLanePendingTarget(state) {
  if (state) pendingTargetWrites.delete(state);
}

export function nextLaneToken(prefix) {
  return `${prefix || 'lane'}:${(++_tokenSeq).toString(36)}:${Date.now().toString(36)}`;
}

// ---------------------------------------------------------------------------
// Fold — allowlisted state paths carried on the next INPUT envelope's p.writes
// and applied on the worker immediately after applyInput, in wire order. Writers
// take (state, value) — the same mutation the direct site performed, verbatim.
// ---------------------------------------------------------------------------
export const LANE_INPUT_FOLD_WRITERS = {
  // bindSelection records WHICH occupant of that number the player picked (runtime memory, never
  // state), so a recycled id cannot inherit the bracket and a deliberate re-pick re-binds.
  'player.targetId': (state, v) => {
    if (state.player) {
      let id = v == null ? null : v;
      // Worker-target writes name the selected occupant as well as the id.
      // A recycled numeric slot cannot inherit a choice made for its predecessor.
      if (v && typeof v === 'object' && Object.hasOwn(v, 'targetId')) {
        id = v.targetId;
        const target = state.entities?.get?.(id);
        if (!target || target.alive === false || occupantGenerationOf(target) !== v.occupantGeneration) return;
      }
      if (state.ui?.componentSelection && state.ui.componentSelection.targetId !== id) state.ui.componentSelection = null;
      state.player.targetId = id;
      bindSelection(state);
    }
  },
  'input.targetAssistDisabled': (state, v) => { if (state.input) state.input.targetAssistDisabled = !!v; },
  'input.autoAim': (state, v) => { if (state.input) state.input.autoAim = v; },
  'input.autoFire': (state, v) => { if (state.input) state.input.autoFire = v; },
  'input.pursuitSlot': (state, v) => { if (state.input) state.input.pursuitSlot = v; },
  'input.blocked': (state, v) => { if (state.input) state.input.blocked = v; },
  'input.autopark': (state, v) => { if (state.input) state.input.autopark = v; },
  // undefined over the wire deletes the key — call sites use `delete inp.worldObjectTargetId`.
  'input.worldObjectTargetId': (state, v) => {
    if (!state.input) return;
    if (v === undefined) delete state.input.worldObjectTargetId;
    else state.input.worldObjectTargetId = v;
  },
  'ui.objectSelection': (state, v) => { if (!state.ui) state.ui = {}; state.ui.objectSelection = v; },
  'ui.componentSelection': (state, v) => {
    if (!state.ui) state.ui = {};
    if (v == null) { state.ui.componentSelection = null; return; }
    const target = state.entities?.get?.(v.targetId);
    if (!target || target.alive === false || state.player?.targetId !== target.id
      || v.stableKey !== stableEntityKey(target)
      || v.occupantGeneration !== occupantGenerationOf(target)
      || typeof v.componentId !== 'string') return;
    const component = describeComponent(state, target, v.componentId);
    if (!component) return;
    state.ui.componentSelection = { targetId: target.id, stableKey: stableEntityKey(target),
      occupantGeneration: occupantGenerationOf(target), componentId: component.componentId,
      kind: component.kind, verb: component.verb };
  },
  'ui.docked': (state, v) => { if (!state.ui) state.ui = {}; state.ui.docked = !!v; },
  'ui.dockedStationId': (state, v) => { if (!state.ui) state.ui = {}; state.ui.dockedStationId = (v == null ? null : v); },
};

export function applyLaneInputWrites(state, writes) {
  if (!Array.isArray(writes) || writes.length === 0) return 0;
  let applied = 0;
  for (const w of writes) {
    if (!w || typeof w !== 'object') continue;
    const fn = LANE_INPUT_FOLD_WRITERS[w.path];
    if (!fn) continue;
    fn(state, w.value);
    applied += 1;
  }
  return applied;
}

/** Replace `state.<path> = v` at call sites. Always safe to call. */
export function laneInputWrite(state, path, value) {
  if (path === 'player.targetId' && state?.ui?.componentSelection
    && state.ui.componentSelection.targetId !== (value == null ? null : value)) {
    state.ui.componentSelection = null;
  }
  if (_sink) {
    let wireValue = value;
    if (path === 'player.targetId' && state) {
      const id = value == null ? null : value;
      const target = id == null ? null : state.entities?.get?.(id);
      const life = occupantGenerationOf(target);
      pendingTargetWrites.set(state, { id, life });
      if (target && life != null) wireValue = { targetId: id, occupantGeneration: life };
    }
    // Explicit free aim must disable the local quiet refresh immediately, while
    // the same value is still folded into the authoritative worker in order.
    if (path === 'input.targetAssistDisabled' && state?.input) state.input.targetAssistDisabled = !!value;
    _sink({ kind: 'inputFold', path, value: wireValue }); return true;
  }
  const fn = LANE_INPUT_FOLD_WRITERS[path];
  if (!fn || !state) return false;
  fn(state, value);
  return true;
}

// Component choice is UI-owned and responsive on main. The same bounded scalar
// intent is folded in FIFO order with target changes on the authoritative lane.
export function laneSetComponentSelection(state, target, component) {
  if (!state) return false;
  if (!state.ui) state.ui = {};
  const value = target && component ? { targetId: target.id, stableKey: stableEntityKey(target),
    occupantGeneration: occupantGenerationOf(target), componentId: component.componentId,
    kind: component.kind, verb: component.verb } : null;
  state.ui.componentSelection = value;
  return laneInputWrite(state, 'ui.componentSelection', value);
}

// A selected numeric id can be recycled after a command was accepted. Keep the
// simulation consumer bound to the selected occupant and current component.
export function reconcileLaneComponentSelection(state) {
  const selection = state?.ui?.componentSelection;
  if (!selection) return;
  const entity = state.entities?.get?.(selection.targetId);
  if (!entity || entity.alive === false || state.player?.targetId !== entity.id
    || selection.occupantGeneration !== occupantGenerationOf(entity)
    || selection.stableKey !== stableEntityKey(entity)
    || !describeComponent(state, entity, selection.componentId)) state.ui.componentSelection = null;
}

// ---------------------------------------------------------------------------
// state.mode — the worker applies the write AND emits mode:changed on its own bus
// so sim-side consumers react; main-side UX emits stay local at the call sites.
// ---------------------------------------------------------------------------
export function applyLaneMode(state, bus, mode, replaySerial, successorGeneration) {
  if (!state || typeof mode !== 'string' || mode.length === 0) return false;
  state.mode = mode;
  if (bus && typeof bus.emit === 'function') bus.emit('mode:changed', { mode, ...(replaySerial != null && { replaySerial }),
    ...(successorGeneration != null && { successorGeneration }) });
  return true;
}

// ---------------------------------------------------------------------------
// state.nav.waypoint — set/clear. Sim-authored follow-ups (nav:waypoint et al.) stay
// main-side at the call site; the worker apply is state truth only.
// ---------------------------------------------------------------------------
export function applyLaneNav(state, p) {
  if (!state || !p || typeof p !== 'object') return false;
  if (!state.nav || typeof state.nav !== 'object') state.nav = {};
  if (p.clear === true) { state.nav.waypoint = null; return true; }
  if (p.waypoint !== undefined) { state.nav.waypoint = p.waypoint; return true; }
  return false;
}
export function laneSetNavWaypoint(state, waypoint) {
  if (_sink) { _sink({ kind: 'nav', waypoint }); return true; }
  return applyLaneNav(state, { waypoint });
}
export function laneClearNavWaypoint(state) {
  if (_sink) { _sink({ kind: 'nav', clear: true }); return true; }
  return applyLaneNav(state, { clear: true });
}

// Wall-clock keepalive — registry.keepalive(0, frameDt) is sim-owned under the
// lane, so the worker's registry must receive the frame dt explicitly. The
// worker runs keepalive(0, wallDt): yard repair and friends tick while the
// world is frozen.
export function laneKeepalive(wallDt) {
  if (!_sink) return false;
  _sink({ kind: 'keepalive', wallDt: Number.isFinite(wallDt) ? wallDt : 0 });
  return true;
}

// ---------------------------------------------------------------------------
// spawn / remove / promote — sink-only emits. Without a sink the call site keeps
// its existing direct helpers.* call (return value null/false → fall through).
// ---------------------------------------------------------------------------
export function laneSpawnEntity(spec, meta) {
  if (!_sink) return null;
  const token = nextLaneToken('spawn');
  _sink({ kind: 'spawn', token, spec, meta: meta || null });
  return token;
}
export function laneRemoveEntity(id, opts) {
  if (!_sink) return null;
  const token = nextLaneToken('remove');
  _sink({ kind: 'remove', token, id, opts: opts || null });
  return token;
}
export function lanePromote(p) {
  if (!_sink || !p || p.id == null) return false;
  _sink({ kind: 'promote', id: p.id, source: p.source || 'actor', reason: p.reason || '' });
  return true;
}

// ---------------------------------------------------------------------------
// rpc — correlated request/response. Sink returns the pending Promise (the host
// transport resolves it from the tick reply's rpcAcks). Without a sink a locally
// registered handler runs (SIM_LANE=main keeps its own sim).
// ---------------------------------------------------------------------------
// Diagnostics share the RPC contract on both transports. Normal play never
// loads the collector, and the player bundle does not carry it: the import sits
// in a dev-only branch the retail build folds away. A deferred import cannot
// attach to an already closed host.
export function createLaneImpulseObserver(access) {
  let observer, closed = false;
  return {
    async rpc(args) {
      if (!observer) {
        if (typeof __SPACEFACE_DEV__ === 'undefined' || __SPACEFACE_DEV__) {
          const { createPlayerTruthImpulseObserver } = await import('../testing/playerTruth/impulseObserver.js');
          if (closed) throw new Error('Simulation host closed');
          observer ||= createPlayerTruthImpulseObserver(access);
        } else {
          throw new Error('Player-truth diagnostics exist only in dev builds');
        }
      }
      return observer.rpc(args);
    },
    dispose() {
      closed = true;
      observer?.dispose();
      observer = null;
    },
  };
}

const _rpcHandlers = new Map();
export function registerLaneRpcHandler(op, fn) {
  _rpcHandlers.set(op, fn);
  return () => { if (_rpcHandlers.get(op) === fn) _rpcHandlers.delete(op); };
}
export function laneRpc(op, args) {
  if (_sink) return _sink({ kind: 'rpc', id: nextLaneToken('rpc'), op, args: args || {} });
  const fn = _rpcHandlers.get(op);
  if (!fn) return Promise.resolve({ ok: false, error: `no lane rpc handler for ${op}` });
  try {
    return Promise.resolve(fn(args || {})).then((result) => ({ ok: true, result }));
  } catch (e) {
    return Promise.resolve({ ok: false, error: String((e && e.message) || e) });
  }
}

// ---------------------------------------------------------------------------
// spawn-ack fanout: call sites that need the spawned id register a one-shot cb.
// The host transport calls laneNotifySpawnAcks(tickReply.spawnAcks) each reply.
// ---------------------------------------------------------------------------
const _spawnAckCbs = new Map();
export function onLaneSpawnAck(token, cb) {
  if (typeof cb === 'function') _spawnAckCbs.set(token, cb);
}
export function laneNotifySpawnAcks(acks) {
  if (!Array.isArray(acks) || _spawnAckCbs.size === 0) return;
  for (const a of acks) {
    if (!a || !_spawnAckCbs.has(a.token)) continue;
    const cb = _spawnAckCbs.get(a.token);
    _spawnAckCbs.delete(a.token);
    try { cb(a.id, a.ok !== false, a.error); } catch (e) { /* listener errors are caller bugs */ }
  }
}

// ---------------------------------------------------------------------------
// Stage-8 lane emits — DOM event descriptors, the ui fold, and the viewport
// size. Sink-only: on the main lane these are no-ops (the sim lives locally and
// already reads the real DOM). Emitters return true when shipped.
// ---------------------------------------------------------------------------
export function laneDomEvent(d) {
  if (!_sink || !d || typeof d !== 'object') return false;
  _sink({ kind: 'domEvent', d });
  return true;
}

export function laneUiFold(p) {
  if (!_sink || !p || typeof p !== 'object') return false;
  _sink({ kind: 'uiFold', p });
  return true;
}

export function laneViewport(w, h) {
  if (!_sink) return false;
  _sink({ kind: 'viewport', w, h });
  return true;
}

export function applyLaneCameraFrame(state, p) {
  if (!state || !p || typeof p !== 'object') return false;
  const cam = state.camera || (state.camera = {});
  let wrote = false;
  if (Number.isFinite(p.zoom)) { cam.zoom = p.zoom; wrote = true; }
  if (Number.isFinite(p.displayedZoom)) { cam.displayedZoom = p.displayedZoom; wrote = true; }
  if (Number.isFinite(p.speedZoomFactor)) { cam.speedZoomFactor = p.speedZoomFactor; wrote = true; }
  if (Number.isFinite(p.focusX)) { cam.focusX = p.focusX; wrote = true; }
  if (Number.isFinite(p.focusZ)) { cam.focusZ = p.focusZ; wrote = true; }
  if (Number.isFinite(p.tilt)) { cam.tilt = p.tilt; wrote = true; }
  if (Number.isFinite(p.aspect) && p.aspect > 0) { cam.aspect = p.aspect; wrote = true; }
  if (Number.isFinite(p.frameOriginX)) { cam.frameOriginX = p.frameOriginX; wrote = true; }
  if (Number.isFinite(p.frameOriginZ)) { cam.frameOriginZ = p.frameOriginZ; wrote = true; }
  if (typeof p.viewKind === 'string' && p.viewKind.length > 0) { cam.viewKind = p.viewKind; wrote = true; }
  if (Number.isFinite(p.viewMix)) { cam.viewMix = p.viewMix; wrote = true; }
  if (Number.isFinite(p.eyeX)) { cam.eyeX = p.eyeX; wrote = true; }
  if (Number.isFinite(p.eyeY)) { cam.eyeY = p.eyeY; wrote = true; }
  if (Number.isFinite(p.eyeZ)) { cam.eyeZ = p.eyeZ; wrote = true; }
  if (Number.isFinite(p.quatX)) { cam.quatX = p.quatX; wrote = true; }
  if (Number.isFinite(p.quatY)) { cam.quatY = p.quatY; wrote = true; }
  if (Number.isFinite(p.quatZ)) { cam.quatZ = p.quatZ; wrote = true; }
  if (Number.isFinite(p.quatW)) { cam.quatW = p.quatW; wrote = true; }
  if (Number.isFinite(p.displayFov) && p.displayFov > 0) { cam.displayFov = p.displayFov; wrote = true; }
  if (Number.isFinite(p.displayNear) && p.displayNear > 0) { cam.displayNear = p.displayNear; wrote = true; }
  if (Number.isFinite(p.displayFar) && p.displayFar > 0) { cam.displayFar = p.displayFar; wrote = true; }
  // The residency query needs one displayed focus and its own origin. Partial
  // legacy updates above cannot assemble or relabel a frame from another sector.
  if (state.run?.kind === 'adventure' && typeof p.sectorId === 'string' && p.sectorId
    && p.sectorId === state.world?.currentSectorId && Number.isSafeInteger(p.enterSerial)
    && p.enterSerial === state.world.enterSerial && Number.isSafeInteger(p.playerId) && p.playerId === state.playerId
    && Number.isSafeInteger(p.playerGeneration) && p.playerGeneration > 0
    && state.entities?.get(p.playerId)?.occupantGeneration === p.playerGeneration
    && Number.isFinite(p.focusX) && Number.isFinite(p.focusZ)
    && Number.isFinite(p.frameOriginX) && Number.isFinite(p.frameOriginZ)) {
    const { focusX, focusZ, frameOriginX, frameOriginZ, zoom, liveZoom, composedZoom, tilt, aspect, fov,
      playerId, playerGeneration, sectorId, enterSerial } = p;
    cam.fieldRunwayFrame = { focusX, focusZ, frameOriginX, frameOriginZ, zoom, liveZoom, composedZoom, tilt, aspect, fov,
      playerId, playerGeneration, sectorId, enterSerial };
  }
  return wrote;
}

// Generic sim-bus event replay (main → worker): the sim's listener set inside
// the worker hears it exactly like a local emit. Emitter-side callers wrap
// their own emit with a forward-suppression latch so drained worker→main
// events never echo back.
export function laneBusEmit(type, payload) {
  if (!_sink || typeof type !== 'string' || type.length === 0) return false;
  _sink({ kind: 'busEmit', emit: type, payload });
  return true;
}
