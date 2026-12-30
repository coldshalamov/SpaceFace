// One disposable LoadSession per launch / restore / retry / arrival.
//
// Every per-load flag, hold, handle and stamp the renderer and its readiness owners used to scatter
// over `renderer._*` and `state.render.*` lives here, in one object that is created at a loading
// mode change and dropped whole. A session carries one cancellation token (`signal`): aborting it
// runs the registered cleanups (a held graph-publication gate resolves, a roster iterator closes, a
// scheduled first paint is forgotten) and detaches every continuation that captured it.
//
// Pure module: no Three.js, no DOM, no timers. Destination leases belong to the sector bank.

import { wallNowMs } from './wallNow.js';
import { createBootWorkMeter } from './bootWork.js';
import { SF_DEV } from './devMode.js';

// Both the departure roster and the incoming asset lease need the current
// occupants of every line touching the pilot, including a tow from another ship.
export function collectPlayerTowBodies(state, ids, rows) {
  const pilot = state.entities?.get?.(state.playerId);
  const retain = (id, generation) => {
    if (id == null || ids.has(id)) return;
    const body = state.entities?.get?.(id);
    if (!body || body.alive === false || body._noMesh
        || (generation != null && body.occupantGeneration !== generation)) return;
    ids.add(id);
    rows?.push(body);
  };
  if (pilot && pilot.alive !== false) {
    retain(state.playerId);
    const lines = state.combat?.attachments?.byId;
    const tether = state.player?.tether;
    if (tether?.active && (!tether.attachmentId || !lines)) retain(tether.targetId, tether.targetGeneration);
    for (const key in lines) {
      const line = lines[key];
      if (line?.state !== 'active') continue;
      if (line.ownerId === state.playerId && (line.ownerGeneration == null || line.ownerGeneration === pilot.occupantGeneration)) {
        retain(line.targetId, line.targetGeneration);
      } else if (line.targetId === state.playerId && (line.targetGeneration == null || line.targetGeneration === pilot.occupantGeneration)) {
        retain(line.ownerId, line.ownerGeneration);
      }
    }
  }
}

/**
 * Opening stage handles, kept for cancellation and progress (ledger spans) only. The reveal no
 * longer polls these promises: LOAD-16's arrival requirement (below) is the one verdict, fed by
 * actual preparation completions. A handle settling late or early says nothing on its own about
 * whether the required picture is attached, receipted and submitted.
 */
export const OPENING_ADMISSION_HANDLES = Object.freeze([
  'pipelinePrecompile', 'exactPipelineWarmup', 'openingSubmission',
  'authoredGpuAdmission', 'requiredShipMeshes', 'openingGpuResidency', 'postOpeningPipelines',
]);

// ---- Boot stage ledger: every launch names and times the waits a player sits through ----
//
// The load card shows the plain label of the earliest wait still running, and the session log
// carries every span with its kind and milliseconds. Storage is a typed array in flight; a name is
// written only when its stage first appears, and a fixed token array makes a late settlement close
// only the span it began. The User Timing mark name required for each begin/end is the one string
// a step builds; nothing else allocates after the ledger exists.
export const BOOT_STEP_KINDS = Object.freeze(['fetch', 'decode', 'compile', 'compute', 'upload', 'draw']);

export const BOOT_STEP_TABLE = Object.freeze({
  pipelinePrecompile: { kind: 'compile', label: 'Compiling shaders' },
  exactPipelineWarmup: { kind: 'compile', label: 'Compiling shaders' },
  // LOAD-16: the pipeline span's legs are named separately so shader-compile time is never
  // charged with root enumeration, texture upload or shadow warming.
  'root-enumeration': { kind: 'compute', label: 'Finding the scene' },
  'texture-upload': { kind: 'upload', label: 'Loading pictures' },
  'shadow-warm': { kind: 'compile', label: 'Warming the lights' },
  'shader-compile': { kind: 'compile', label: 'Compiling shaders' },
  openingSubmission: { kind: 'compute', label: 'Setting the stage' },
  authoredGpuAdmission: { kind: 'decode', label: 'Loading ships' },
  requiredShipMeshes: { kind: 'decode', label: 'Building ships' },
  'required-meshes': { kind: 'decode', label: 'Building ships' },
  openingGpuResidency: { kind: 'upload', label: 'Loading ships' },
  postOpeningPipelines: { kind: 'compile', label: 'Compiling shaders' },
  plan: { kind: 'compute', label: 'Getting the ship ready' },
  sim: { kind: 'compute', label: 'Getting the ship ready' },
  save: { kind: 'fetch', label: 'Opening your save' },
  bodies: { kind: 'decode', label: 'Loading ships' },
  programs: { kind: 'compile', label: 'Compiling shaders' },
});

const BOOT_LEDGER_CAPACITY = 32;
const BOOT_LEDGER_OPEN = -1;

/** Write one User Timing mark. Direct global call: bootTimeline's helper is inert in player builds. */
export function bootStepMark(name) {
  try { globalThis.performance?.mark?.(`sf:boot:${name}`); } catch (_) { /* no User Timing */ }
}

/**
 * One page-wide stage ledger. `begin`/`end` write a Float64Array slot (start, end, kind) and a
 * User Timing mark; the name string is created only the first time a name appears. Capacity is
 * fixed, so a 33rd distinct stage is dropped rather than growing the page forever.
 */
export function createBootLedger(clock) {
  const values = new Float64Array(BOOT_LEDGER_CAPACITY * 3);
  const tokens = new Float64Array(BOOT_LEDGER_CAPACITY);
  const names = [];
  const slotByName = new Map();
  const listeners = [];
  let count = 0;
  let nextToken = 0;
  const now = typeof clock === 'function' ? clock : wallNowMs;

  function notify() {
    for (let i = 0; i < listeners.length; i++) {
      try { listeners[i](); } catch (_) { /* a listener's own problem */ }
    }
  }

  function begin(name, atMs) {
    const key = String(name);
    let slot = slotByName.get(key);
    if (slot === undefined) {
      if (count >= BOOT_LEDGER_CAPACITY) return 0;
      slot = count++;
      slotByName.set(key, slot);
      names[slot] = key;
      const entry = BOOT_STEP_TABLE[key];
      values[slot * 3 + 2] = entry ? BOOT_STEP_KINDS.indexOf(entry.kind) : -1;
    } else if (values[slot * 3 + 1] === BOOT_LEDGER_OPEN) {
      return tokens[slot]; // already running: one span per name, never a duplicate
    }
    const startMs = Number.isFinite(atMs) ? atMs : now();
    values[slot * 3] = startMs < 0 ? 0 : startMs;
    values[slot * 3 + 1] = BOOT_LEDGER_OPEN;
    tokens[slot] = ++nextToken;
    bootStepMark(`step-${key}-start`);
    notify();
    return tokens[slot];
  }

  function end(name, atMs, ok, token) {
    const slot = slotByName.get(String(name));
    if (slot === undefined) return false;
    if (values[slot * 3 + 1] !== BOOT_LEDGER_OPEN) return false;
    // A settlement from an abandoned launch must not close the next launch's span for this stage.
    if (token !== undefined && tokens[slot] !== token) return false;
    const endMs = Number.isFinite(atMs) ? atMs : now();
    values[slot * 3 + 1] = endMs < 0 ? 0 : endMs;
    // `ok` is part of the call contract for stage owners; the span table reports completed times.
    void ok;
    bootStepMark(`step-${name}-end`);
    notify();
    return true;
  }

  /** The token of the span still open for `name`, or 0 when none is open. */
  function tokenOf(name) {
    const slot = slotByName.get(String(name));
    if (slot === undefined || values[slot * 3 + 1] !== BOOT_LEDGER_OPEN) return 0;
    return tokens[slot];
  }

  function spans() {
    const out = new Array(count);
    for (let i = 0; i < count; i++) {
      const startMs = values[i * 3];
      const endMs = values[i * 3 + 1];
      const kindIndex = values[i * 3 + 2];
      const closed = endMs !== BOOT_LEDGER_OPEN;
      out[i] = {
        name: names[i],
        kind: BOOT_STEP_KINDS[kindIndex] || 'compute',
        startMs,
        endMs: closed ? endMs : null,
        ms: closed ? Math.max(0, endMs - startMs) : null,
      };
    }
    return out;
  }

  function open() {
    const out = [];
    for (let i = 0; i < count; i++) {
      if (values[i * 3 + 1] === BOOT_LEDGER_OPEN) out.push(names[i]);
    }
    return out;
  }

  function label() {
    // The earliest still-open span by start time, not first-ever slot: a stage that reopened on a
    // later launch must not outrank a stage that has actually been running longer.
    let best = -1;
    for (let i = 0; i < count; i++) {
      if (values[i * 3 + 1] !== BOOT_LEDGER_OPEN) continue;
      if (best < 0 || values[i * 3] < values[best * 3]) best = i;
    }
    if (best < 0) return null;
    const entry = BOOT_STEP_TABLE[names[best]];
    return entry ? entry.label : names[best];
  }

  function onChange(fn) {
    if (typeof fn !== 'function') return () => {};
    listeners.push(fn);
    return () => {
      const index = listeners.indexOf(fn);
      if (index >= 0) listeners.splice(index, 1);
    };
  }

  return { begin, end, tokenOf, spans, open, label, onChange };
}

export const bootLedger = createBootLedger(wallNowMs);

// ---- Arrival requirement (LOAD-16): the one cancellable verdict for a first picture ----
//
// One requirement per LoadSession covers the selected arrival, the current fitted roster and the
// immediate hazards (the required cohort plus the exact first-picture leaves), keyed by run
// generation + arrival + context epoch. Membership is frozen from the live arrival recipe at
// creation and expanded once at plan capture, always before the expanded units are enqueued.
// Progress is fed only by ACTUAL preparation completions, weighted by unique unit: a duplicate
// completion counts once, a GPU receipt from another context epoch counts never. Preparation is
// frame-independent: it completes (prepared) without any presented frame. Reveal additionally
// requires the current attachment, matching GPU receipts, and the first submitted frame whose
// key matches this requirement exactly; a stale submission is rejected. A required failure or a
// stall verdicts `retry` with its stage label; the player's Back verdicts `back`. Replacing the
// fit or the GPU context invalidates stale receipts (`invalidateReceipts` / `retry({contextEpoch})`).
// Retry ("Again") reuses completed units whose receipts still match the current epoch.
//
// Presenter surface (stable; the loading presenter consumes this without polling stage handles):
//   createLoadRequirement(session, { generation, arrival, contextEpoch, units, stage })
//   getLoadRequirement(session) / loadRequirementSnapshot(session) / loadRequirementVerdict(session)
//   requirement.snapshot()  -> { kind, verdict, stage, label, completedUnits, requiredUnits,
//                                completedWeight, requiredWeight, ratio, prepared, attached,
//                                receiptsReady, submitted, frozen, failure, cancelled, superseded, key }
//   requirement.verdict()   -> { kind: 'pending'|'ready'|'retry'|'back', stage, label, failure }
//   requirement.progress()  -> { completedUnits, requiredUnits, completedWeight, requiredWeight,
//                                ratio, stage, label }
//   requirement.completeUnit(id, receipt?) / failUnit(id, error, stage?) / fail(stage, error)
//   requirement.noteStall(stage) / setStage(stage) / declareUnits(units) / freeze()
//   requirement.subscribeUnit(id, promise, { accept?, receipt? }?) -> unsubscribe()
//   requirement.reconcileUnits(entries) / markAttached(receipt) / noteGpuReceipt(receipt)
//   requirement.noteSubmittedFrame({ generation, arrival, contextEpoch, frame? }) -> boolean
//   requirement.retry({ contextEpoch?, generation?, arrival? }?) -> reused-unit count
//   requirement.invalidateReceipts(contextEpoch?) -> reverted-unit count / cancel(reason?) -> back
//   requirement.matchesKey(key) / isCurrent() / requirement.subscribe(fn) -> unsubscribe()
//   snapshot().failure is { code, stage, unitId, message }; `code` is null when the failed
//   work carried no code, and the presenter then defaults its pane to FIRST_PICTURE_FAILED.
//   subscribe(fn) pushes every verdict-relevant change (completion, failure, attachment,
//   GPU receipt, submitted frame, retry, invalidation, cancel); fn receives the snapshot.
//   session.beginRequirement(spec) / session.currentRequirement() /
//   session.cancelRequirement(reason) / session.invalidateRequirementReceipts(epoch?)
// Units are { id: string, weight?: number }. Receipts are { contextEpoch } in the same epoch
// domain as the requirement key (the opening owner's contextRestoreSeq).

export const LOAD_REQUIREMENT_VERDICT_KINDS = Object.freeze(['pending', 'ready', 'retry', 'back']);

export function freezeRequiredMembership(groups) {
  const byId = new Map();
  for (const group of groups || []) {
    for (const unit of group || []) {
      if (!unit || unit.id == null) continue;
      const id = String(unit.id);
      if (!id || byId.has(id)) continue;
      const weight = Number(unit.weight);
      byId.set(id, Object.freeze({
        id,
        weight: Number.isFinite(weight) && weight > 0 ? weight : 1,
        // B6: unstamped (manifest) completion is an explicit per-unit
        // declaration — ships only in production — never a silent default.
        unstampedOk: unit.unstampedOk === true,
      }));
    }
  }
  return Object.freeze([...byId.values()]);
}

// Worker echoes must distinguish retries across different requirements.
let nextReplaySerial = 1;
const requirementKeyField = (value) => value ?? null;

export function requirementKeysMatch(a, b) {
  // One normalization everywhere: a field a caller left undefined is the same
  // un-named field creation recorded as null, never a distinct key (B1).
  return !!a && !!b && requirementKeyField(a.generation) === requirementKeyField(b.generation)
    && requirementKeyField(a.arrival) === requirementKeyField(b.arrival)
    && requirementKeyField(a.contextEpoch) === requirementKeyField(b.contextEpoch);
}

function loadStageLabel(stage) {
  if (!stage) return null;
  const entry = BOOT_STEP_TABLE[String(stage)];
  return entry ? entry.label : String(stage);
}

function resolveRequirementSession(session) {
  if (!session || typeof session !== 'object') return null;
  if ('requirement' in session || 'veil' in session || 'picture' in session) return session;
  try { return getLoadSession(session); } catch (_) { return null; }
}

export function getLoadRequirement(session) {
  const owner = resolveRequirementSession(session);
  return owner && owner.requirement ? owner.requirement : null;
}

export function loadRequirementSnapshot(session) {
  const requirement = getLoadRequirement(session);
  return requirement ? requirement.snapshot() : null;
}

export function loadRequirementVerdict(session) {
  const requirement = getLoadRequirement(session);
  return requirement ? requirement.verdict() : null;
}

export function createLoadRequirement(session, spec = {}) {
  // B5: the owning session is rebindable — player Retry's reopened requirement
  // is carried whole across a session replacement on replay (see
  // replaceLoadSession), instead of being cancelled by the old session's abort.
  let owner = resolveRequirementSession(session);
  const key = {
    generation: spec.generation ?? null,
    arrival: spec.arrival ?? null,
    contextEpoch: spec.contextEpoch ?? null,
  };
  const units = new Map();
  for (const unit of freezeRequiredMembership([spec.units])) {
    units.set(unit.id, {
      id: unit.id, weight: unit.weight, unstampedOk: unit.unstampedOk === true,
      state: 'pending', receipt: null, error: null,
    });
  }
  const record = {
    stage: spec.stage ? String(spec.stage) : null,
    frozen: spec.frozen === true,
    attached: false,
    attachedReceipt: null,
    receiptsReady: false,
    receiptsEpoch: null,
    submitted: null,
    failure: null,
    cancelled: null,
    superseded: false,
    reopened: false,
    transfers: 0,
    // B6: which stamped units an invalidation reverted, and at which epoch —
    // reconstruction re-completes exactly these, never everything.
    revertedUnitIds: [],
    invalidatedEpoch: undefined,
    // B5: the replay-specific token minted at each successful reopen. Only
    // a replacement presenting this exact token may carry the requirement.
    replayToken: null,
  };
  const subscriptions = new Set();
  const listeners = new Set();
  // One submission unlocks both lanes. A late provider joins the same attempt,
  // even if the other lane already ran. Tokens also distinguish same-key retries.
  const newRelease = () => ({ token: {}, state: 'unclaimed', lanes: new Map() });
  let release = newRelease();

  function cancelDeferredRelease() {
    if (release.state === 'cancelled') return;
    release.state = 'cancelled';
    for (const lane of release.lanes.values()) {
      try { lane.drop?.(); } catch (_) { /* optional work */ }
    }
    release.lanes.clear();
  }

  function resetRelease() {
    cancelDeferredRelease();
    release = newRelease();
  }

  function flushRelease() {
    const attempt = release;
    if (!attempt.lanes.size || attempt.state === 'cancelled' || attempt.state === 'running') return;
    if (!requirement.isCurrent() || verdictKind() !== 'ready') return;
    for (const lane of attempt.lanes.values()) {
      if (lane.state !== 'armed' || !lane.current()) continue;
      const { run, valid } = lane;
      lane.run = lane.valid = null;
      let accepted = !valid;
      try { if (valid) accepted = valid(); } catch (_) { /* invalid capture */ }
      if (!accepted) {
        lane.state = 'dropped';
        const drop = lane.drop;
        lane.drop = null;
        noteDroppedRelease(lane.name);
        try { drop?.(); } catch (_) { /* optional work */ }
        continue;
      }
      lane.state = 'done';
      try {
        if (attempt.state === 'unclaimed') attempt.state = 'running';
        run();
      } catch (_) { /* optional work cannot fail reveal */ }
    }
    if (attempt.state === 'running') attempt.state = 'done';
    // A drop-only flush stays unclaimed for a fresh draw-time capture.
  }

  function armDeferredRelease(session, capturedKey, name, run, drop, valid) {
    const attempt = release;
    const existing = attempt.lanes.get(name);
    if (!session || session !== owner || !requirement.isCurrent() || record.failure
        || !requirementKeysMatch(key, capturedKey) || attempt.state === 'cancelled'
        || (existing && existing.state !== 'dropped')) return false;
    const expected = { ...key };
    const current = () => attempt === release && attempt.state !== 'cancelled'
      && owner === session && requirement.isCurrent() && requirementKeysMatch(key, expected)
      && !record.failure && !!record.submitted;
    attempt.lanes.set(name, { name, state: 'armed', run, drop, current, valid });
    flushRelease();
    return true;
  }

  const notifyListeners = () => {
    if (record.failure || record.cancelled) cancelDeferredRelease();
    else if (record.submitted) flushRelease();
    if (!listeners.size) return;
    const view = snapshot();
    for (const fn of [...listeners]) {
      try { fn(view); } catch (_) { /* a listener's own problem */ }
    }
  };

  const sessionActive = () => !owner || owner.aborted !== true;
  // Receipt ownership (B6): a stamped receipt must name this requirement's own
  // epoch, and any generation/arrival it names must match this key. An absent
  // receipt field reads as the same un-named null creation recorded.
  const receiptOwned = (receipt) => {
    if (!receipt || typeof receipt !== 'object') return false;
    if (requirementKeyField(receipt.contextEpoch) !== requirementKeyField(key.contextEpoch)) return false;
    if (receipt.generation !== undefined
        && requirementKeyField(receipt.generation) !== requirementKeyField(key.generation)) return false;
    if (receipt.arrival !== undefined
        && requirementKeyField(receipt.arrival) !== requirementKeyField(key.arrival)) return false;
    return true;
  };
  // A stamped receipt must NAME its epoch explicitly (null — or a field
  // present with an un-named value — is a name; an absent field is not). An
  // unstamped completion (no receipt at all) is a manifest completion, never
  // GPU proof.
  const explicitlyStamped = (receipt) => !!receipt && typeof receipt === 'object'
    && 'contextEpoch' in receipt;
  const receiptEpochOk = (receipt) => receipt == null
    || (explicitlyStamped(receipt) && receiptOwned(receipt));
  const allUnitsComplete = () => {
    for (const unit of units.values()) if (unit.state !== 'complete') return false;
    return true;
  };
  const isPreparedNow = () => allUnitsComplete() && record.attached && record.receiptsReady;
  const currentLabel = () => (record.failure
    ? loadStageLabel(record.failure.stage) || loadStageLabel(record.stage)
    : loadStageLabel(record.stage));
  const failureView = () => (record.failure ? {
    code: record.failure.error?.code != null && record.failure.error.code !== ''
      ? String(record.failure.error.code) : null,
    stage: record.failure.stage,
    unitId: record.failure.unitId,
    message: record.failure.error?.message || String(record.failure.error || 'required work failed'),
    bytes: record.failure.error?.bytes ?? null,
  } : null);

  function verdictKind() {
    if (record.cancelled || !sessionActive()) return 'back';
    if (record.failure) return 'retry';
    if (isPreparedNow() && record.submitted && requirementKeysMatch(record.submitted.key, key)) return 'ready';
    return 'pending';
  }

  function snapshot() {
    let completedUnits = 0;
    let completedWeight = 0;
    let requiredWeight = 0;
    for (const unit of units.values()) {
      requiredWeight += unit.weight;
      if (unit.state === 'complete') { completedUnits += 1; completedWeight += unit.weight; }
    }
    const kind = verdictKind();
    return {
      kind,
      verdict: kind,
      deferredRelease: release.state,
      stage: record.failure ? record.failure.stage : record.stage,
      label: currentLabel(),
      completedUnits,
      requiredUnits: units.size,
      completedWeight,
      requiredWeight,
      ratio: requiredWeight > 0 ? completedWeight / requiredWeight : 0,
      prepared: isPreparedNow(),
      attached: record.attached,
      receiptsReady: record.receiptsReady,
      submitted: record.submitted,
      frozen: record.frozen,
      failure: failureView(),
      cancelled: record.cancelled,
      superseded: record.superseded,
      reopened: record.reopened,
      transfers: record.transfers,
      revertedUnits: [...record.revertedUnitIds],
      invalidated: record.invalidatedEpoch !== undefined,
      invalidatedEpoch: record.invalidatedEpoch === undefined ? null : record.invalidatedEpoch,
      ownerSession: owner,
      replayToken: record.replayToken,
      key: { ...key },
    };
  }

  function progress() {
    const view = snapshot();
    return {
      completedUnits: view.completedUnits,
      requiredUnits: view.requiredUnits,
      completedWeight: view.completedWeight,
      requiredWeight: view.requiredWeight,
      ratio: view.ratio,
      stage: view.stage,
      label: view.label,
    };
  }

  function verdict() {
    const view = snapshot();
    return { kind: view.kind, stage: view.stage, label: view.label, failure: view.failure };
  }

  function noteProgress() {
    try {
      const work = owner && owner.veil && owner.veil.work;
      if (work && Number.isFinite(work.sequence)) work.sequence += 1;
    } catch (_) { /* progress metering is best effort */ }
  }

  function completeUnit(id, receipt = null) {
    const unit = id != null ? units.get(String(id)) : null;
    if (!unit || record.cancelled || record.failure) return false;
    if (unit.state === 'complete') return false;
    // B6: an unstamped completion is only valid where the unit declared it
    // (ships). Every other unit's completion must carry its stamped receipt.
    if (receipt == null && unit.unstampedOk !== true) return false;
    if (!receiptEpochOk(receipt)) return false;
    unit.state = 'complete';
    unit.receipt = receipt ? { ...receipt } : null;
    unit.error = null;
    // B6: a normally re-completed unit leaves the recoverable list.
    const revertedIndex = record.revertedUnitIds.indexOf(unit.id);
    if (revertedIndex >= 0) record.revertedUnitIds.splice(revertedIndex, 1);
    noteProgress();
    notifyListeners();
    return true;
  }

  // B2: ship-admission evidence lives on the owning session's picture.
  // A completed ship unit with no evidence in THIS capture is proof-less —
  // by definition it cannot survive a recapture or a Retry transfer.
  function hasShipEvidence(id) {
    try {
      return !!owner?.picture?.shipAdmissions?.has?.(String(id));
    } catch (_) {
      return false;
    }
  }

  function failUnit(id, error, stage) {
    if (record.cancelled || record.failure) return false;
    const unit = id != null ? units.get(String(id)) : null;
    if (unit) { unit.state = 'failed'; unit.error = error || null; }
    record.failure = {
      stage: stage ? String(stage) : record.stage,
      error: error || null,
      unitId: id != null ? String(id) : null,
    };
    noteProgress();
    notifyListeners();
    return true;
  }

  function setStage(stage) {
    if (record.cancelled || record.failure || !stage) return false;
    record.stage = String(stage);
    notifyListeners();
    return true;
  }

  function declareUnits(expanded) {
    if (record.frozen || record.cancelled) return 0;
    let added = 0;
    for (const unit of freezeRequiredMembership([expanded])) {
      if (units.has(unit.id)) continue;
      units.set(unit.id, {
        id: unit.id, weight: unit.weight, unstampedOk: unit.unstampedOk === true,
        state: 'pending', receipt: null, error: null,
      });
      added += 1;
    }
    if (added > 0) notifyListeners();
    return added;
  }

  function freeze() {
    record.frozen = true;
    notifyListeners();
    return units.size;
  }

  // B2: membership is replaceable at a recapture boundary. Units the new
  // capture no longer names leave (pending or completed — a departed leaf
  // must not strand the picture, and its stale completion must not count);
  // newly named units join pending; retained units keep their state, with a
  // failed unit reopened for the new attempt. A changed picture owes fresh
  // attachment/GPU receipts and a fresh submitted frame.
  function recaptureMembership(expanded) {
    if (record.cancelled) return 0;
    const wanted = freezeRequiredMembership([expanded]);
    const wantedIds = new Set(wanted.map((unit) => unit.id));
    let changed = 0;
    for (const id of [...units.keys()]) {
      if (!wantedIds.has(id)) {
        units.delete(id);
        changed += 1;
      }
    }
    for (const unit of wanted) {
      const existing = units.get(unit.id);
      if (!existing) {
        units.set(unit.id, {
          id: unit.id, weight: unit.weight, unstampedOk: unit.unstampedOk === true,
          state: 'pending', receipt: null, error: null,
        });
        changed += 1;
      } else {
        if (existing.weight !== unit.weight) {
          existing.weight = unit.weight;
          changed += 1;
        }
        // Only `retry()` reopens a failed unit against a recorded failure;
        // recapture alone never clears the requirement's failure verdict.
        if (existing.state === 'failed' && !record.failure) {
          existing.state = 'pending';
          existing.error = null;
          changed += 1;
        }
        // B2: a surviving completed ship must still have evidence in this
        // session's capture. No entry (or a fresh evidence map after a
        // transfer) means the completion is proof-less: revert it so the
        // producer re-admits the ship against the new root.
        if (existing.unstampedOk === true && existing.state === 'complete'
          && !hasShipEvidence(existing.id)) {
          existing.state = 'pending';
          existing.receipt = null;
          existing.error = null;
          changed += 1;
        }
      }
    }
    // B6: recoverable IDs for units no longer in the membership are stale.
    if (record.revertedUnitIds.length) {
      record.revertedUnitIds = record.revertedUnitIds.filter((unitId) => units.has(String(unitId)));
    }
    if (changed > 0) {
      record.attached = false;
      record.attachedReceipt = null;
      record.receiptsReady = false;
      record.receiptsEpoch = null;
      record.submitted = null;
      notifyListeners();
    }
    return changed;
  }

  function reconcileUnits(entries) {
    let completed = 0;
    for (const entry of entries || []) {
      if (entry == null) continue;
      const done = typeof entry === 'string'
        ? completeUnit(entry)
        : completeUnit(entry.id, entry.receipt || null);
      if (done) completed += 1;
    }
    return completed;
  }

  function subscribeUnit(id, promise, options = {}) {
    // B3: a caller-supplied originating session must still be the owner —
    // a stale attempt establishing a NEW subscription after a rebind
    // captures the wrong session; refuse it at establishment.
    if (options.originatingSession && options.originatingSession !== owner) {
      return () => {};
    }
    const subscription = { active: true };
    // B3: outstanding work binds to the SUBSCRIBING session. A rebind
    // preserves this subscription object but changes `owner` — a late
    // settlement from the abandoned attempt must neither complete nor
    // fail the requirement in its new home.
    const subscribingOwner = owner;
    subscriptions.add(subscription);
    const settle = (finish) => {
      if (!subscription.active) return;
      subscription.active = false;
      subscriptions.delete(subscription);
      if (record.cancelled) return;
      if (owner !== subscribingOwner) return;
      finish();
    };
    Promise.resolve(promise).then(
      (value) => settle(() => {
        if (typeof options.accept === 'function' && options.accept(value) === false) return;
        const receipt = typeof options.receipt === 'function' ? options.receipt(value) : options.receipt;
        if (!completeUnit(id, receipt || null)) {
          // B6: a unit completed by an earlier attempt re-stamps when this
          // attempt's fresh work actually draws it — fitted life changed
          // between attempts must not keep the old fit's receipt.
          const unit = units.get(String(id));
          if (unit && unit.state === 'complete' && !record.cancelled && !record.failure
              && receiptEpochOk(receipt || null)
              && (receipt != null || unit.unstampedOk === true)) {
            unit.receipt = receipt ? { ...receipt } : null;
            notifyListeners();
          }
        }
      }),
      (error) => settle(() => {
        // B3: a recoverable rejection belongs to the retry owner (the wrapper's
        // automatic second attempt), never to this generic handler. The unit
        // stays pending for that attempt instead of verdicting `retry` here.
        if (typeof options.isRetryable === 'function' && options.isRetryable(error) === true) return;
        failUnit(id, error);
      }),
    );
    return () => {
      // Releasing this session's interest only: the shared work and every other
      // subscriber keep their own claims untouched.
      subscription.active = false;
      subscriptions.delete(subscription);
    };
  }

  function markAttached(receipt = null) {
    if (record.cancelled || record.failure) return false;
    // B6: attachment is GPU proof and must be explicitly receipted for this key.
    if (!explicitlyStamped(receipt) || !receiptOwned(receipt)) return false;
    record.attached = true;
    record.attachedReceipt = { ...receipt };
    record.invalidatedEpoch = undefined;
    notifyListeners();
    return true;
  }

  function noteGpuReceipt(receipt = null) {
    if (record.cancelled || record.failure) return false;
    if (!explicitlyStamped(receipt) || !receiptOwned(receipt)) return false;
    record.receiptsReady = true;
    record.receiptsEpoch = requirementKeyField(receipt.contextEpoch);
    notifyListeners();
    return true;
  }

  function noteSubmittedFrame(receipt = {}) {
    // B6: the submission must IDENTIFY itself. Missing fields are never filled
    // from this requirement — `noteSubmittedFrame({})` satisfies nothing.
    if (!receipt || typeof receipt !== 'object') return false;
    if (receipt.generation === undefined || receipt.arrival === undefined
        || receipt.contextEpoch === undefined) return false;
    const frameKey = {
      generation: requirementKeyField(receipt.generation),
      arrival: requirementKeyField(receipt.arrival),
      contextEpoch: requirementKeyField(receipt.contextEpoch),
    };
    if (!requirementKeysMatch(frameKey, key)) return false;
    if (record.cancelled || record.failure || !sessionActive()) return false;
    if (!record.submitted) {
      record.submitted = { key: { ...key }, frame: receipt.frame ?? null, at: receipt.at ?? null };
      notifyListeners();
    }
    return true;
  }

  const noteReverted = (id) => {
    if (!record.revertedUnitIds.includes(id)) record.revertedUnitIds.push(id);
  };

  function revertedByEpoch(epoch) {
    let reverted = 0;
    for (const unit of units.values()) {
      if (unit.state !== 'complete') continue;
      // An explicitly stamped receipt (null included) from another epoch is
      // stale; an unstamped manifest completion is not epoch evidence at all.
      if (explicitlyStamped(unit.receipt)
          && requirementKeyField(unit.receipt.contextEpoch) !== requirementKeyField(epoch)) {
        unit.state = 'pending';
        unit.receipt = null;
        noteReverted(unit.id);
        reverted += 1;
      }
    }
    if (record.attached && record.attachedReceipt && explicitlyStamped(record.attachedReceipt)
        && requirementKeyField(record.attachedReceipt.contextEpoch) !== requirementKeyField(epoch)) {
      record.attached = false;
      record.attachedReceipt = null;
    }
    if (record.receiptsReady
        && requirementKeyField(record.receiptsEpoch) !== requirementKeyField(epoch)) {
      record.receiptsReady = false;
      record.receiptsEpoch = null;
    }
    if (record.submitted && !requirementKeysMatch(record.submitted.key, key)) record.submitted = null;
    return reverted;
  }

  function invalidateReceipts(contextEpoch) {
    resetRelease();
    if (contextEpoch !== undefined) key.contextEpoch = requirementKeyField(contextEpoch);
    let reverted = revertedByEpoch(key.contextEpoch);
    // B6: invalidation is effective in the SAME epoch too (a replaced fit in the
    // same context): every stamped receipt reverts, and the attachment, GPU
    // receipts and submitted frame clear even when the epoch does not move.
    for (const unit of units.values()) {
      // Explicitly stamped receipts revert on forced invalidation — including
      // null-stamped ones, which production mints whenever the context seq is
      // un-named. Unstamped manifest completions (ships) are not fit evidence.
      if (unit.state === 'complete' && explicitlyStamped(unit.receipt)) {
        unit.state = 'pending';
        unit.receipt = null;
        noteReverted(unit.id);
        reverted += 1;
      }
    }
    record.attached = false;
    record.attachedReceipt = null;
    record.receiptsReady = false;
    record.receiptsEpoch = null;
    record.submitted = null;
    // B6: stamp the invalidation marker — reconstruction republication keys
    // off it, so a merely unprepared requirement can never qualify.
    record.invalidatedEpoch = requirementKeyField(key.contextEpoch);
    notifyListeners();
    return reverted;
  }

  // B6: after an actual context reconstruction rebuilt the GPU set, re-complete
  // exactly the stamped units invalidation reverted — under the live epoch.
  // Never-completed or departed units are not invented here.
  // `ships: true` is for a reconstruction after the opening was presented: its
  // cohort has retired, so no ship producer will run again, and the caller's
  // whole-live-scene rebuild is the only admission left to re-earn them.
  function recompleteRevertedUnits(contextEpoch, { ships = false } = {}) {
    if (record.cancelled || record.failure) return 0;
    const epoch = requirementKeyField(contextEpoch);
    let completed = 0;
    const remaining = [];
    // Iterate a copy: completeUnit removes re-completed ids from the list.
    for (const id of [...record.revertedUnitIds]) {
      const unit = units.get(id);
      if (!unit) continue;
      // B6: during the opening, ships are never re-completed by epoch alone —
      // their admission evidence (occupant + fitted root) is re-earned through
      // the ship producer, not reconstruction. Drop the stale credit instead.
      if (unit.unstampedOk === true && ships !== true) continue;
      if (unit.state === 'complete') continue;
      if (completeUnit(id, { contextEpoch: epoch })) {
        completed += 1;
      } else {
        remaining.push(id);
      }
    }
    record.revertedUnitIds = remaining;
    if (completed > 0) notifyListeners();
    return completed;
  }

  // B5: a carried reopened requirement whose key no longer matches the replay
  // launch ADOPTS the launch key (stamped receipts reverted by epoch as
  // usual) instead of being superseded at the owning wait — and the transfer
  // is consumed: establishment is the one-time scope boundary.
  function adoptKey(nextKey) {
    if (record.cancelled || !nextKey) return false;
    // B5: a generation/arrival change is a different launch identity — prior
    // work does not carry across worlds by epoch alone. Only an epoch-only
    // adoption reuses same-epoch receipts.
    const identityChanged = requirementKeyField(nextKey.generation) !== requirementKeyField(key.generation)
      || requirementKeyField(nextKey.arrival) !== requirementKeyField(key.arrival);
    if (!identityChanged && requirementKeyField(nextKey.contextEpoch) !== key.contextEpoch) resetRelease();
    key.generation = requirementKeyField(nextKey.generation);
    key.arrival = requirementKeyField(nextKey.arrival);
    key.contextEpoch = requirementKeyField(nextKey.contextEpoch);
    if (identityChanged) {
      invalidateReceipts(key.contextEpoch);
    } else {
      revertedByEpoch(key.contextEpoch);
      if (record.submitted && !requirementKeysMatch(record.submitted.key, key)) record.submitted = null;
    }
    // B2/R: every surviving completed ship is revalidated against the new
    // capture evidence. Unstamped completions have no receipt to revert by
    // epoch, so without evidence in the owning session they are proof-less —
    // including ships whose ID merely existed in the previous session.
    for (const unit of units.values()) {
      if (unit.unstampedOk === true && unit.state === 'complete' && !hasShipEvidence(unit.id)) {
        revertUnit(unit.id);
      }
    }
    record.reopened = false;
    notifyListeners();
    return true;
  }

  // B2: admission identity changed under a completed unit (ship occupant or
  // fitted root replaced) — the completion stops counting immediately.
  // B6: this is an ADMISSION REVOCATION, not a context loss. It deliberately
  // does not join `revertedUnitIds`: reconstruction may only re-complete
  // units that a context invalidation reverted, never a ship whose admission
  // was rejected for an invalid binding.
  function revertUnit(id) {
    const unit = id != null ? units.get(String(id)) : null;
    // B6: revocation also revokes any EXISTING recovery credit. A ship that
    // was stamped, invalidated into the recoverable list, and only then
    // rejected for its binding must leave that list even though it is
    // already pending — reconstruction must not re-complete it by epoch.
    const sid = id != null ? String(id) : null;
    if (sid != null && record.revertedUnitIds.includes(sid)) {
      record.revertedUnitIds = record.revertedUnitIds.filter((unitId) => unitId !== sid);
    }
    if (!unit || unit.state !== 'complete' || record.cancelled) return false;
    unit.state = 'pending';
    unit.receipt = null;
    notifyListeners();
    return true;
  }

  function acknowledgeReopen() {
    record.reopened = false;
  }

  function retry(options = {}) {
    if (record.cancelled || !record.failure) return 0;
    resetRelease();
    const previousGeneration = key.generation;
    const previousArrival = key.arrival;
    if (options.generation !== undefined) key.generation = requirementKeyField(options.generation);
    if (options.arrival !== undefined) key.arrival = requirementKeyField(options.arrival);
    if (options.contextEpoch !== undefined) key.contextEpoch = requirementKeyField(options.contextEpoch);
    // B5: when Retry itself changes the launch identity, stamped work from
    // the OLD identity does not survive just because the epoch matches —
    // revert it (without reconstruction credit: this is a new launch, not
    // a context loss) and clear attachment/GPU receipts.
    if (requirementKeyField(key.generation) !== requirementKeyField(previousGeneration)
        || requirementKeyField(key.arrival) !== requirementKeyField(previousArrival)) {
      for (const unit of units.values()) {
        if (unit.state === 'complete' && explicitlyStamped(unit.receipt)) {
          unit.state = 'pending';
          unit.receipt = null;
        }
      }
      record.attached = false;
      record.attachedReceipt = null;
      record.receiptsReady = false;
      record.receiptsEpoch = null;
    }
    // B5: mint this reopen's replay-specific transfer token.
    record.replayToken = Object.freeze({ serial: nextReplaySerial++ });
    let reused = 0;
    for (const unit of units.values()) {
      if (unit.state === 'complete') {
        if (!explicitlyStamped(unit.receipt)
            || requirementKeyField(unit.receipt.contextEpoch) === requirementKeyField(key.contextEpoch)) reused += 1;
        else { unit.state = 'pending'; unit.receipt = null; noteReverted(unit.id); }
      } else if (unit.state === 'failed') {
        unit.state = 'pending';
        unit.error = null;
      }
    }
    revertedByEpoch(key.contextEpoch);
    record.failure = null;
    // B5: each successful reopen grants its one transfer allowance anew —
    // a second Retry after re-establishment transfers again.
    record.transfers = 0;
    // B2/B5: a reopened requirement may recapture its membership on the new
    // attempt (departed units leave, new units join) and is marked so session
    // replacement on replay carries it whole instead of discarding it.
    record.reopened = true;
    record.frozen = false;
    // A new attempt owes a newly submitted frame: the failed attempt's submission (if any)
    // was submitted for the old failure's picture, never for this retry's.
    record.submitted = null;
    notifyListeners();
    return reused;
  }

  function cancel(reason = 'back') {
    if (record.cancelled) return false;
    record.cancelled = String(reason || 'back');
    cancelDeferredRelease();
    // B1: supersession is a SILENT retire, never a player Back. The replacement
    // is published before this runs (below), and no listener hears a `back`
    // verdict from an internal ownership swap. `snapshot().superseded` is how a
    // direct reader tells the two apart.
    record.superseded = record.cancelled === 'superseded';
    for (const subscription of subscriptions) subscription.active = false;
    subscriptions.clear();
    if (record.superseded) listeners.clear();
    else {
      notifyListeners();
      listeners.clear();
    }
    return true;
  }

  function subscribe(fn) {
    if (typeof fn !== 'function') return () => {};
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  }

  const requirement = {
    key,
    snapshot,
    progress,
    verdict,
    completeUnit,
    failUnit,
    fail(stage, error) { return failUnit(null, error, stage); },
    noteStall(stage, error) {
      const stall = error || new Error(`required stage ${String(stage || record.stage || 'load')} stalled`);
      if (!stall.code) stall.code = 'LOAD_STALLED';
      return failUnit(null, stall, stage);
    },
    setStage,
    declareUnits,
    freeze,
    recaptureMembership,
    reconcileUnits,
    subscribeUnit,
    markAttached,
    noteGpuReceipt,
    noteSubmittedFrame,
    armDeferredRelease,
    cancelDeferredRelease,
    deferredAttempt() { return release.token; },
    deferredActive(token) { return token === release.token && release.state !== 'cancelled'; },
    deferredStarted(name) { return release.lanes.get(name)?.state === 'done'; },
    // A jump can supersede even an unsubmitted visit to this sector. Reuse
    // prepared assets, never its deferred providers or their captured serial.
    beginArrivalFrame() {
      if (!requirement.isCurrent() || record.failure || !isPreparedNow()) return false;
      resetRelease();
      record.submitted = null;
      notifyListeners();
      return true;
    },
    invalidateReceipts,
    recompleteRevertedUnits,
    revertUnit,
    adoptKey,
    acknowledgeReopen,
    retry,
    cancel,
    matchesKey(candidate) { return requirementKeysMatch(candidate, key); },
    /** The key of the frame already noted as submitted, or null. O(1): the draw loop reads
     *  it every frame and must not snapshot the whole membership to do so. */
    submittedKey() { return record.submitted ? { ...record.submitted.key } : null; },
    /** Up to `limit` units still owed (`id:state`), for a refusal receipt. Never on a draw path. */
    pendingUnitIds(limit = 8) {
      const ids = [];
      for (const unit of units.values()) {
        if (unit.state === 'complete') continue;
        ids.push(`${unit.id}:${unit.state}`);
        if (ids.length >= limit) break;
      }
      return ids;
    },
    subscribe,
    isCurrent() {
      return sessionActive() && !record.cancelled && (!owner || owner.requirement === requirement);
    },
    // B5: carry this (reopened) requirement whole onto a replacement session
    // during player-Retry replay. The previous owner's abort hook is disarmed
    // by the owner check, its pointer cleared, and the new session's abort
    // hook armed — the requirement and its reused completions survive.
    rebind(nextOwner) {
      if (!nextOwner || typeof nextOwner !== 'object' || record.cancelled) return false;
      // B5: exactly one scoped transfer per reopen — repeated session
      // replacements before establishment cannot re-carry this requirement.
      record.transfers += 1;
      const previous = owner;
      resetRelease();
      if (previous && previous !== nextOwner && previous.requirement === requirement) {
        previous.requirement = null;
      }
      owner = nextOwner;
      nextOwner.requirement = requirement;
      if (typeof nextOwner.onAbort === 'function') {
        const hooked = nextOwner;
        nextOwner.onAbort(() => { if (owner === hooked) cancel('superseded'); });
      }
      return true;
    },
  };

  if (owner && typeof owner === 'object') {
    const prior = owner.requirement;
    // B1: publish the replacement BEFORE retiring its predecessor, so a
    // synchronous listener re-reading the session always finds the new
    // requirement — the old one is discoverable as `back` nowhere.
    owner.requirement = requirement;
    if (typeof owner.onAbort === 'function') {
      const hooked = owner;
      owner.onAbort(() => { if (owner === hooked) cancel('superseded'); });
    }
    if (prior && prior !== requirement && typeof prior.cancel === 'function') prior.cancel('superseded');
    // Join before the producer can synchronously complete or fail its first unit.
    try { owner.veil?.onRequirement?.(); } catch (_) { /* presentation cannot fail publication */ }
  }
  return requirement;
}

// ---- The load report: expired stage timers and dropped deferred releases ----
//
// A launch has no wall-clock ceiling; total load time is unbounded while work moves, and the one
// exit for a launch that can never finish is the load stall watch. Stage timers survive only until
// the job that replaces their stage (LOAD-16, LOAD-17, LOAD-19). Every timer that today lets its
// stage finish without its work reports one row here: { stage, ms, pending }. A row never fails a
// load; it is the receipt that names the stage which was skipped and the work still outstanding.
// Dev builds log it; the test runner turns the throw on to prove a wedged stage is loud.
const LOAD_REPORT_CAPACITY = 64;
const timedOutStages = [];
const droppedReleases = [];
export const loadReport = Object.freeze({
  /** Timed-out load stages, oldest first, capped so a wedged loop cannot grow the page forever. */
  timedOutStages,
  droppedReleases,
});

function noteDroppedRelease(lane) {
  try {
    droppedReleases.push({ lane, reason: 'valid-failed' });
    if (droppedReleases.length > LOAD_REPORT_CAPACITY) droppedReleases.shift();
  } catch (_) { /* metering must never fail reveal, even in timeout loud mode */ }
}

let throwOnLoadTimeout = false;
/** Test-only loud mode: a timed-out stage throws instead of continuing. Never on in a shipped or
 *  dev build (a slow but working load there must not become a crash). */
export function setLoadTimeoutThrows(on) {
  throwOnLoadTimeout = on === true;
  return throwOnLoadTimeout;
}
export function loadTimeoutThrows() { return throwOnLoadTimeout; }

function pendingUnitsText(pending) {
  if (pending == null) return 'no named work';
  if (typeof pending === 'string') return pending;
  // "1 of its work units" reads right at every count, so this boot-closure module needs no plural chooser.
  if (typeof pending === 'number') return `${pending} of its work units`;
  if (Array.isArray(pending)) return `${pending.length} of its work units`;
  try { return JSON.stringify(pending); } catch (_) { return 'unnamed work'; }
}

/**
 * Report one stage timer that expired with its work unfinished. `ms` is the timer's own budget.
 * Returns the recorded row; throws only when a test has turned the loud mode on.
 */
export function noteLoadTimerExpired(stage, pending = null, ms = null) {
  const row = { stage: String(stage || 'load-stage'), ms: Number.isFinite(ms) ? ms : null, pending };
  timedOutStages.push(row);
  if (timedOutStages.length > LOAD_REPORT_CAPACITY) timedOutStages.shift();
  if (throwOnLoadTimeout) {
    const error = new Error(`load stage ${row.stage} timed out with ${pendingUnitsText(pending)} still pending`);
    error.code = 'LOAD_STAGE_TIMED_OUT';
    error.stage = row.stage;
    error.pending = pending;
    throw error;
  }
  if (SF_DEV) {
    try {
      console.warn(`[load] ${row.stage} gave up${row.ms === null ? '' : ` after ${row.ms} ms`} with ${pendingUnitsText(pending)} still pending`);
    } catch (_) { /* a host without console must not fail the load */ }
  }
  return row;
}

// Names the stage-owning jobs write when they finish their own work. This job defines them and
// writes the loading-step spans; each later stage job calls its own mark through writeBootMark.
export const BOOT_MARK_NAMES = Object.freeze([
  'sf:boot:worker-evaluated',
  'sf:boot:sim-init',
  'sf:boot:new-game-boot',
  'sf:boot:content-fetched',
  'sf:boot:content-decoded',
  'sf:boot:programs-compiled',
  'sf:boot:programs-after-load',
]);

const BOOT_MARK_SET = new Set(BOOT_MARK_NAMES);

export function writeBootMark(name, detail) {
  if (!BOOT_MARK_SET.has(name)) return false;
  try {
    const perf = globalThis.performance;
    if (!perf || typeof perf.mark !== 'function') return false;
    perf.mark(name, detail == null ? undefined : { detail });
    return true;
  } catch (_) {
    return false;
  }
}

const watchedOpeningHandles = new WeakMap();
const watchedSessionHandles = new WeakMap();

/** Watch the opening-admission promises once each; safe to call every frame. */
export function watchOpeningHandles(session, ledger = bootLedger) {
  const promises = session && session.promises;
  if (!promises) return;
  // A replaced or retried launch leaves unresolved handles behind. Their spans must end, or the
  // next load's card reads a dead stage as still running (and the log pins the old start time).
  if (session.aborted === true) return;
  let sessionTokens = watchedSessionHandles.get(session);
  for (const key of OPENING_ADMISSION_HANDLES) {
    const handle = promises[key];
    if (!handle || typeof handle.then !== 'function') continue;
    // One watch per (promise, stage) per session: the submission drain is also the exact-pipeline
    // warmup, so one underlying promise carries two stage names. Both rows belong in the table.
    // The watcher is recorded as its stage->token map (numbers only), so the watch table itself
    // never keeps a superseded session alive.
    let watched = watchedOpeningHandles.get(handle);
    if (!watched) { watched = new Map(); watchedOpeningHandles.set(handle, watched); }
    const ownerTokens = watched.get(key);
    if (ownerTokens !== undefined && ownerTokens === watchedSessionHandles.get(session)) continue;
    if (!sessionTokens) {
      sessionTokens = new Map();
      watchedSessionHandles.set(session, sessionTokens);
      if (typeof session.onAbort === 'function') {
        session.onAbort(() => {
          for (const [name, held] of sessionTokens) ledger.end(name, undefined, false, held);
        });
      }
    }
    // A newer handle for a stage that is still running owns the span from its own arrival: close
    // the span the older handle began, then begin a fresh one at the current clock. Without this,
    // begin would hand the new handle the old token (and the old start time), so the older handle
    // settling late would end the newer wait. The transfer is keyed by the stage's open token, not
    // by promise identity: two doors waiting on the same phase with different handles (or a
    // superseded session reusing one shared handle) each own their span, and only the owner's
    // settlement or abort closes it (token guard), while a superseded waiter's late settlement
    // and abort stay no-ops.
    const stage = key === 'requiredShipMeshes' ? 'required-meshes' : key;
    const prior = sessionTokens.get(stage);
    if (prior !== undefined) ledger.end(stage, undefined, false, prior);
    const openToken = ledger.tokenOf(stage);
    if (openToken) ledger.end(stage, undefined, false, openToken);
    const token = ledger.begin(stage);
    if (token === 0) continue; // capacity: no slot exists, so there is nothing to close
    sessionTokens.set(stage, token);
    watched.set(key, sessionTokens);
    // The token makes a late settlement from an abandoned launch a no-op: it can only close the
    // span it began, never a later launch's reopened span for the same stage.
    Promise.resolve(handle).then(
      () => {
        const closed = ledger.end(stage, undefined, true, token);
        if (closed && !session.aborted && session.veil?.work && sessionTokens.get(stage) === token) {
          session.veil.work.sequence++;
        }
      },
      () => { ledger.end(stage, undefined, false, token); },
    );
  }
}

const SESSION_KINDS = Object.freeze(['boot', 'launch', 'restore', 'sector']);

function createPicture() {
  return {
    ready: false, owner: null, phase: null, prepared: false, preparedLeaves: new WeakMap(),
    envFrozen: false, admission: null, admissionCohort: null, plan: null, receipt: null,
    shadowAdmission: null, preSubmitRefusals: 0, diagnosticsDeferred: false,
    hashes: null, hashesVerified: false, globalProgramKeys: null, openingProgramKeys: null,
    resourceIdentitySets: null, firstDrawSubmittedAt: null, firstVisibleGpuCounts: null,
    firstDrawIdentity: null, firstDrawObservation: null, preSubmitValidation: null, validation: null,
    // B2: actual ship-admission evidence for THIS capture (id -> occupant/root).
    shipAdmissions: new Map(),
  };
}

// Fields of `picture` the Swarm Again / F9 recook must NOT carry: the ready flag, its owner and
// its phase are cleared before the recook decision is made, so the new session starts unready
// while the cooked GPU set, the opening receipt and the first-draw stamps stay.
// B2: ship-admission evidence is capture-local — a keep-GPU picture carry
// must never transfer yesterday's occupant evidence to a replacement cast.
const PICTURE_NOT_CARRIED = Object.freeze(['ready', 'owner', 'phase', 'shipAdmissions']);

function createOpening() {
  return {
    loadingAdmission: null, loadingMeshesReady: null, requestMeshes: null, pendingPostOpeningSector: null,
    preSubmitDrain: null, admissionWatch: null, currentActor: null,
    // One rehearsal draw and one receipt recapture for each launch's first picture.
    firstDrawRehearsed: false, extrasRecaptured: false,
  };
}

function createPromises() {
  return {
    pipelinePrecompile: null, exactPipelineWarmup: null, openingSubmission: null,
    postOpeningPipelines: null, authoredGpuAdmission: null,
    requiredShipMeshes: null, openingGpuResidency: null, openingLiveSector: null,
  };
}

function createHolds() {
  return {
    // Legacy diagnostic readers still sample the deadline. It stays null.
    deferMeshStreaming: false, firstFlightDeferred: true, firstFlightDeferredUntil: null,
    firstFlightResidencyUntil: null, graphPublicationGate: null, graphPublicationFrozen: false,
    vfxFrozen: false, waitForGraphPublicationRelease: null, sectorShellAdmission: false,
    sectorShellAdmissionSerial: null,
  };
}

function createPaint() {
  // `tracked`: a renderer owns this session, so the first-draw stamp is real evidence (a title-time
  // session with no renderer yet is not).
  return { firstPlayableFrameAt: null, tracked: false, task: null, scheduled: false, scheduledAtMs: null, rearms: 0 };
}

function createRoster() {
  return { liveSectorFirstFlightIds: null, arrivalIds: null, arrivalIter: null };
}

function createCensus() {
  return { cookLedger: null, requiredPackageAdmission: null };
}

// The loading veil's per-launch record, the hard admission gates the reveal waits on, and the
// no-progress watch that fails a wedged load. Presenter-written stamps start null.
function createVeil() {
  return {
    // The opaque world-load interval ends at the fade, before the sim hold
    // releases. Only the opening submit and the final reveal need the canvas.
    opaque: false, openingSubmitted: false, reveal: null, onRequirement: null,
    holdsSim: false, readinessTerm: null, readiness: null, residentLift: false, drain: null,
    shownAt: null, shownSource: null, shows: null,
    liftAt: null, liftCost: null, hideCost: null, pollCost: null, liftReason: null, stage: null, preroll: null,
    // Hard gates (R27): named work a launch must finish before the veil lifts. Keyed by the gate
    // object itself; `hardGateFailure` is the one fatal failure not yet raised.
    hardGates: new Map(), hardGateFailure: null, hardGateBestEffortFailures: [],
    stallWatch: null, work: createBootWorkMeter(),
  };
}

// What survives the loading-mode swap. The veil is shown at Play, before the mode changes, so its
// shown record, its running stall watch and the title's still-open hand-over gates (registered at
// Play with no run generation) belong to the launch that the new session begins, not to the one it
// replaces. Every other veil field starts fresh.
function carryVeil(prev, next) {
  const from = prev.veil;
  const to = next.veil;
  to.opaque = from.opaque;
  to.shownAt = from.shownAt;
  to.shownSource = from.shownSource;
  to.shows = from.shows;
  to.onRequirement = from.onRequirement;
  from.onRequirement = null;
  to.stallWatch = from.stallWatch;
  from.stallWatch = null;
  for (const [gate, entry] of from.hardGates) {
    if (entry.generation === undefined) to.hardGates.set(gate, entry);
  }
  // B4: a recorded fatal failure is launch evidence, not session-local state —
  // session replacement during replay must not silently drop it. Generation
  // checks at every consumer keep a stale slot from poisoning a new launch.
  if (from.hardGateFailure && !to.hardGateFailure) {
    to.hardGateFailure = from.hardGateFailure;
    from.hardGateFailure = null;
  }
}

let nextSessionId = 1;

/** Native film and progress have their own clock. Keep the world journal for the reveal. */
export function loadOwnsFrame(state) {
  const veil = state?.render?.loadSession?.veil;
  return veil?.opaque === true && !veil.reveal;
}

export class LoadSession {
  constructor({ generation = null, kind = 'boot', keepGpu = false } = {}) {
    this.id = nextSessionId++;
    this.generation = generation;
    this.kind = SESSION_KINDS.includes(kind) ? kind : 'boot';
    this.keepGpu = keepGpu === true;
    this._controller = new AbortController();
    this.signal = this._controller.signal;
    this.aborted = false;
    this.abortReason = null;
    this.disposed = false;
    this._abortHooks = [];
    this.picture = createPicture();
    this.opening = createOpening();
    this.promises = createPromises();
    this.holds = createHolds();
    this.paint = createPaint();
    this.roster = createRoster();
    this.census = createCensus();
    this.veil = createVeil();
    this.requirement = null;
    // The one load report of the page (see noteLoadTimerExpired). Every session exposes it, so a
    // probe reads `getLoadSession(state).report.timedOutStages` and a row raised before a renderer
    // exists is never lost.
    this.report = loadReport;
  }

  /** True while nothing has aborted or replaced this session. */
  isActive() {
    return !this.aborted;
  }

  /** Create and install this session's one arrival requirement (see createLoadRequirement). */
  beginRequirement(spec = {}) {
    return createLoadRequirement(this, spec);
  }

  installPrepared(owner, state) {
    const previous = peekSession(owner) || peekSession(state);
    installSession(owner, state, this);
    return previous === this ? null : previous;
  }

  // Flight entry precedes the first uncovered submission. Require the assets
  // here, leaving the submitted-frame condition to the veil's reveal verdict.
  preparedForRun(generation, arrival, contextEpoch) {
    return this.preparedForRunRefusal(generation, arrival, contextEpoch) === null;
  }

  // Why preparedForRun is false (null when it holds). A refused launch hand-over
  // carries this verdict instead of a bare false, so its failure names the cause.
  preparedForRunRefusal(generation, arrival, contextEpoch) {
    if (this.aborted || this.disposed) {
      return { reason: 'session-retired', abortReason: this.abortReason == null ? null : String(this.abortReason) };
    }
    const requirement = this.requirement;
    if (!requirement) return { reason: 'requirement-missing' };
    if (!requirement.isCurrent()) return { reason: 'requirement-retired' };
    const view = requirement.snapshot();
    if (view.failure) return { reason: 'requirement-failed', failure: view.failure.code || view.failure.message };
    if (view.cancelled) return { reason: 'requirement-cancelled', cancelled: view.cancelled };
    const asked = { generation, arrival, contextEpoch };
    if (!requirementKeysMatch(view.key, asked)) return { reason: 'key-mismatch', key: { ...view.key }, asked };
    if (!view.prepared) {
      return {
        reason: 'unprepared', completed: view.completedUnits, required: view.requiredUnits,
        attached: view.attached, receiptsReady: view.receiptsReady,
        pending: requirement.pendingUnitIds?.() ?? [],
      };
    }
    return null;
  }

  currentRequirement() {
    return this.requirement || null;
  }

  cancelRequirement(reason = 'back') {
    return this.requirement ? this.requirement.cancel(reason) : false;
  }

  invalidateRequirementReceipts(contextEpoch) {
    return this.requirement ? this.requirement.invalidateReceipts(contextEpoch) : 0;
  }

  // Called instead of a presentation. The opening cook already posed the
  // scene. Submit that picture once for the renderer's real paint receipt.
  // A refused draw or a missing restored pilot still owes the submission.
  serviceFrame(state, render, ui = null) {
    if (this.aborted || state.render?.loadSession !== this || !render || render._contextLost) return;
    // Still loading: nothing draws, so hulls built under the cover are handed to their actors here.
    if (state.mode === 'loading') { render.bindCoveredPacketHulls?.(); return; }
    if (state.mode !== 'flight' || !this.veil.holdsSim) return;
    if (this.veil.openingSubmitted && Number.isFinite(this.paint.firstPlayableFrameAt)
        && state.render.contextRecovery?.awaitingWorldSubmit == null) return;
    if (render.submitOpeningPicture?.(this) !== true) return;
    const restore = state.render.continueAdmission;
    if (restore && restore.admission === state.render.admissionRunGeneration && !restore.submittedFrame) return;
    const laid = this.veil.openingSubmitted;
    this.veil.openingSubmitted = true;
    if (laid) return;
    // Lay the instruments out while the cover still hides them and the picture is with the GPU. Their
    // first frame builds and measures the whole HUD; after the reveal it was the first stutter played.
    try { ui?.frame?.(0, state); }
    catch (error) { console.warn('[startup] instruments could not be laid out under the cover', error); }
  }

  // A tow can be outside the camera census but already connected to the pilot
  // on the incoming side. Admit both ends before the departing mesh sweep. Read
  // the small live line table, never the sector's entity list.
  bindSectorRoster(state, ids = new Set(), rows = null) {
    if (this.aborted) return;
    collectPlayerTowBodies(state, ids, rows);
    this.roster.liveSectorFirstFlightIds = ids;
  }

  armSectorAdmission(state, serial) {
    if (this.aborted || (this.holds.sectorShellAdmission && this.holds.sectorShellAdmissionSerial === serial)) return;
    this.holds.sectorShellAdmission = true;
    this.holds.sectorShellAdmissionSerial = serial;
    this.roster.arrivalIds = null;
    this.bindSectorRoster(state);
  }

  /** Run `fn(reason)` once when this session aborts (immediately when it already has). */
  onAbort(fn) {
    if (typeof fn !== 'function') return () => {};
    if (this.aborted) {
      try { fn(this.abortReason); } catch (_) { /* cleanup is best effort */ }
      return () => {};
    }
    this._abortHooks.push(fn);
    return () => {
      const index = this._abortHooks.indexOf(fn);
      if (index >= 0) this._abortHooks.splice(index, 1);
    };
  }

  abort(reason = 'aborted') {
    if (this.aborted) return false;
    this.aborted = true;
    this.disposed = true;
    this.abortReason = reason;
    const hooks = this._abortHooks;
    this._abortHooks = [];
    // Cleanups first (a gate resolves, an iterator closes), then the token cascades to the
    // sector-load children and to every fetch/decode that captured the signal.
    for (const fn of hooks) {
      try { fn(reason); } catch (_) { /* cleanup is best effort */ }
    }
    this._cleanup();
    try { this._controller.abort(reason); } catch (_) { /* already aborted */ }
    return true;
  }

  _cleanup() {
    const holds = this.holds;
    const gate = holds.graphPublicationGate;
    if (gate && typeof gate.resolveRelease === 'function') {
      try { gate.resolveRelease(); } catch (_) { /* best effort */ }
    }
    holds.graphPublicationGate = null;
    holds.waitForGraphPublicationRelease = null;
    const iter = this.roster.arrivalIter;
    if (iter && typeof iter.return === 'function') {
      try { iter.return(); } catch (_) { /* best effort */ }
    }
    this.roster.arrivalIter = null;
    this.roster.arrivalIds = null;
    this.roster.liveSectorFirstFlightIds = null;
    holds.sectorShellAdmission = false;
    holds.sectorShellAdmissionSerial = null;
    const watch = this.veil.stallWatch;
    this.veil.stallWatch = null;
    if (watch && typeof watch.stop === 'function') {
      try { watch.stop(); } catch (_) { /* best effort */ }
    }
    this.opening.requestMeshes = null;
    if (this.requirement && typeof this.requirement.cancel === 'function') {
      try { this.requirement.cancel('superseded'); } catch (_) { /* best effort */ }
    }
    this.requirement = null;
    this.veil.hardGates.clear();
    if (Array.isArray(this.veil.hardGateBestEffortFailures)) this.veil.hardGateBestEffortFailures.length = 0;
    this.veil.opaque = false;
    this.veil.reveal = null;
    this.veil.onRequirement = null;
    this.paint.task = null;
    this.paint.scheduled = false;
    this.paint.scheduledAtMs = null;
    // Release every per-load reference so a superseded session that a late continuation still
    // captures cannot keep its load's promises, picture, registries and veil records alive.
    // Values carried into the next session (the keepGpu picture, the veil shown record and stall
    // watch, the title hand-over gates) were copied by reference before abort, so dropping this
    // session's pointers cannot disturb the live session or the shared work itself.
    const promises = this.promises;
    for (const key of Object.keys(promises)) promises[key] = null;
    const opening = this.opening;
    opening.loadingAdmission = null;
    opening.loadingMeshesReady = null;
    opening.pendingPostOpeningSector = null;
    opening.preSubmitDrain = null;
    opening.admissionWatch = null;
    opening.currentActor = null;
    const picture = this.picture;
    for (const key of Object.keys(picture)) picture[key] = null;
    this.census.cookLedger = null;
    this.census.requiredPackageAdmission = null;
    const veil = this.veil;
    veil.drain = null;
    veil.readinessTerm = null;
    veil.readiness = null;
    veil.preroll = null;
    veil.hardGateFailure = null;
  }
}

export function createLoadSession(options = {}) {
  return new LoadSession(options);
}

/**
 * The live session of a state, a renderer or a render-state object. Reading never allocates once a
 * session exists; the first read of something that has none (a title that touches render state
 * before the renderer starts, a bare render object) adopts a fresh one, so the renderer's own
 * `ensureLoadSession` later finds it and carries its values over.
 */
export function getLoadSession(src) {
  if (!src) return null;
  const own = src._loadSession;
  if (own) return own;
  const render = src.render;
  if (render && typeof render === 'object') return render.loadSession || adoptSession(src, null, render);
  return src.loadSession || adoptSession(src, src.state, null);
}

/** The live session without adopting one (null when there is none yet). */
function peekSession(src) {
  if (!src) return null;
  const own = src._loadSession;
  if (own) return own;
  const render = src.render;
  if (render && typeof render === 'object') return render.loadSession || null;
  return src.loadSession || (src.state && src.state.render && src.state.render.loadSession) || null;
}

function adoptSession(src, state, render) {
  const existing = state && state.render && typeof state.render === 'object' ? state.render.loadSession : null;
  if (existing) { src._loadSession = existing; return existing; }
  const session = createLoadSession();
  if (render) {
    installSession(null, { render }, session);
  } else if (state && state.render && typeof state.render === 'object') {
    installSession(src, state, session);
  } else {
    // A bare render-state object (or a facade owner with no state): the session hangs off it.
    Object.defineProperty(src, 'loadSession', {
      value: session, writable: true, configurable: true, enumerable: false,
    });
  }
  return session;
}

function installSession(owner, state, session) {
  if (owner) {
    owner._loadSession = session;
    session.paint.tracked = true;
  }
  const render = state && state.render;
  if (render) {
    // Non-enumerable: a clone or dump of render state must not walk the whole session.
    Object.defineProperty(render, 'loadSession', {
      value: session, writable: true, configurable: true, enumerable: false,
    });
  }
}

/**
 * Make `owner` and `state.render` agree on one live session, creating the first one when neither has
 * any. Safe to call from every entry point (idempotent). Returns the session.
 */
export function ensureLoadSession(owner, state, options = {}) {
  let session = peekSession(owner) || peekSession(state);
  if (session && !session.disposed
      && (!owner || owner._loadSession === session)
      && (!state || !state.render || state.render.loadSession === session)) return session;
  if (!session || session.disposed) session = createLoadSession(options);
  installSession(owner, state, session);
  return session;
}

/**
 * Drop the previous session whole (abort it, run its cleanups) and install a fresh one. `keepGpu`
 * carries ONLY `picture` across (minus ready/owner/phase) so a same-sector recook does not
 * recompile the cooked set.
 */
export function replaceLoadSession(owner, state, { reason = 'replaced', keepGpu = false, generation = null, kind = 'launch', carryArrival = null, carryToken = null, carryGeneration = null } = {}) {
  const prev = peekSession(owner) || peekSession(state);
  const next = createLoadSession({ generation, kind, keepGpu });
  if (keepGpu === true && prev) {
    for (const key of Object.keys(next.picture)) {
      if (PICTURE_NOT_CARRIED.includes(key)) continue;
      next.picture[key] = prev.picture[key];
    }
  }
  // Pointers swap first so a cleanup that reads the live session sees the new one, then the old
  // session aborts: any late write from a captured continuation lands on the detached object.
  if (prev) carryVeil(prev, next);
  installSession(owner, state, next);
  // B5: a requirement the player reopened with Retry is carried whole onto
  // the replacement session — but ONLY onto the intended replay launch
  // (`mode-loading` replaces the session as replay begins). Any other
  // replacement (drop/restore/new game) must not consume the reopened
  // requirement; it dies with its session. One transfer per reopen; the
  // counter resets on the next successful `retry()`.
  const carriedRequirement = prev && prev.requirement;
  if (carriedRequirement && typeof carriedRequirement.rebind === 'function') {
    const view = typeof carriedRequirement.snapshot === 'function' ? carriedRequirement.snapshot() : null;
    // Retry reopens under the failed launch. Only its exact token can bridge
    // to the successor generation captured on the accepted loading event.
    const tokenMatches = carryToken != null && view?.replayToken != null && carryToken === view.replayToken;
    const generationMatches = generation != null && view?.key?.generation != null
      && (view.key.generation === generation
        || (carryGeneration != null && carryGeneration === generation && tokenMatches));
    const arrivalMatches = carryArrival != null
      && requirementKeyField(view?.key?.arrival) === requirementKeyField(carryArrival);
    if (reason === 'mode-loading' && view && view.reopened === true && !view.cancelled && view.transfers === 0
      && generationMatches && arrivalMatches && tokenMatches) {
      carriedRequirement.rebind(next);
    }
  }
  if (prev) prev.abort(reason);
  return next;
}

/** Teardown: abort the live session and leave a blank one so late readers never see null. */
export function dropLoadSession(owner, state, reason = 'dropped') {
  const prev = peekSession(owner) || peekSession(state);
  const next = createLoadSession({ kind: 'boot' });
  installSession(owner, state, next);
  if (prev) prev.abort(reason);
  return next;
}

const STAGE_KEY = /^(paint|holds|veil|picture|promises|census|opening|roster)\.([A-Za-z]\w*)$/;

/**
 * Stage a unit-test literal onto its session: every key written as `'group.field'` (and the bare
 * `keepGpu`) on `target`, `target.render` or `target.state.render` is written to the live session of
 * `target` and removed from the literal, so one literal can carry both the fake render fields and
 * the per-load state a test needs. Returns `target`. Production code never calls this.
 */
export function stageLoadSession(target) {
  const owners = [target];
  if (target && typeof target === 'object') {
    if (target.render && typeof target.render === 'object') owners.push(target.render);
    if (target.state && target.state.render && typeof target.state.render === 'object') owners.push(target.state.render);
  }
  const session = getLoadSession(target);
  for (const source of owners) {
    for (const key of Object.keys(source)) {
      const hit = STAGE_KEY.exec(key);
      if (hit) session[hit[1]][hit[2]] = source[key];
      else if (key !== 'keepGpu') continue;
      else session.keepGpu = source[key];
      delete source[key];
    }
  }
  return target;
}
