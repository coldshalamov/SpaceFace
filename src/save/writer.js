// Save writing, paced write chain and autosave, moved out of saveSystem.js (STRUCT-SPLIT-SAVE-WRITER).
// Zero behaviour change: bodies are the host methods verbatim with this. -> save.;
// saveSystem.js keeps one-line delegates for every moved method.
import { AUTO_SLOTS, isTimerAutosave, slotAddress } from './saveSlots.js';
import { acknowledgeSaveSnapshotBoundary } from './saveDirtyJournal.js';
import { beginFocusLossSaveWrite, endFocusLossSaveWrite } from '../core/focusLossHold.js';
import { isHostileToPlayer } from '../systems/scannerReadModel.js';
import { wallNowMs as nowMs } from '../core/wallNow.js';
import { slotCardFromEnvelopeData } from './slotCard.js';

export const AUTOSAVE_SLOT = 'auto';
export const AUTOSAVE_DEBOUNCE_MS = 10000; // ≤1 autosave write per 10s (§4.5)
const AUTOSAVE_CALM_RADIUS_WU = 1000;
const AUTOSAVE_CALM_RETRY_MS = 1000;
const AUTOSAVE_TARGET_SLICE_MS = 8;
const AUTOSAVE_HARD_SLICE_MS = 12;
const SAVE_WORKER_TIMEOUT_MS = 4000;
// Match the desktop shell's quit deadline (electron/main.cjs). Never start
// another durability cycle after the shell has handed control back.
export const EXIT_SAVE_DEADLINE_MS = 30_000;

// Named separately from end-to-end elapsed measurement so every synchronous autosave phase uses one
// consistent high-resolution clock. This is deliberately wall/block time: browsers expose no
// portable per-thread CPU clock, and Windows' Node CPU clocks advance in ~15 ms quanta (which can
// report either 0 ms or a full tick for sub-millisecond work). A synchronous task occupies the frame
// for its full wall interval; asynchronous worker round-trip time is measured separately with nowMs().
export function workNowMs() {
  return nowMs();
}

function roundSaveMs(value) {
  return Number.isFinite(value) ? Math.round(value * 1000) / 1000 : 0;
}
export function writeWriteOwner(save, slot) {
    return { slot, slotEpoch: save.slotEpoch(slot), runEpoch: save._runEpoch,
      restoreSequence: save._restoreSequence };
  }

export function writeCancelStepWrites(save) {
    if (save._stepWrites) for (const request of save._stepWrites) request.resolve(false);
    save._stepWrites = null;
  }

export function writeSave(save, slot = 'quick', options = {}) {
    if (save._campaignSaveSuppressed() || !save._hasPlayerEntity() || save._restoring || save._saveJumpInProgress()) return false;
    save._lastSaveDurability = save.saveAsync(slot, options);
    return true;
  }

export function writeSaveAsync(save, slot, options = {}, batch = null) {
    if (save._campaignSaveSuppressed()) return Promise.resolve(false);
    slot ||= 'quick';
    save._campaignId ??= crypto.randomUUID();
    try {
      const target = slotAddress(slot, save._campaignId);
      if (target.campaignId !== save._campaignId || (AUTO_SLOTS.includes(target.slot) && target.slot !== 'auto'))
        throw new Error('Wrong campaign');
      slot = target.slot;
    } catch {
      save.bus.emit('save:error', { slot, reason: 'invalid_slot' });
      return Promise.resolve(false);
    }
    const reason = options.reason || (slot === AUTOSAVE_SLOT ? 'autosave' : 'manual');
    const autosave = !!options.autosave || slot === AUTOSAVE_SLOT;
    const started = nowMs();
    if (save._refuseSaveBoundary({ slot, reason, autosave, started })) return Promise.resolve(false);
    if (!autosave && save._autosavePending) save._autosavePending = null;
    if (!save._hasPlayerEntity()) {
      const timing = save._saveTiming({ slot, reason, autosave, started, ok: false, failure: 'no_player' });
      save._recordSaveTiming(timing);
      save._emitSaveTimingError(timing);
      return Promise.resolve(false);
    }
    if (save._saveStepOpen) {
      const writes = save._stepWrites ??= [];
      const receipt = Promise.withResolvers();
      writes.push({ ...save._writeOwner(slot), options, ...receipt });
      return receipt.promise;
    }

    const state = save.state;
    const prior = reason === 'exit_to_menu' || (batch && batch.lastSlot && batch.lastSlot !== slot)
      ? save._activePacedSave?.promise : null;
    if (batch) batch.lastSlot = slot;
    const job = { ...save._writeOwner(slot), reason, autosave, started, superseded: false, prior };
    if (!prior && save._activePacedSave) {
      save._activePacedSave.superseded = true;
      save._releaseCapture(save._activePacedSave);
    }
    save._activePacedSave = job;
    if (autosave) save._cancelActiveAutosave('superseded');
    save.bus.emit('save:started', { slot, reason, autosave });
    if (save._activePacedSave !== job || save.state !== state || job.runEpoch !== save._runEpoch
        || job.restoreSequence !== save._restoreSequence) {
      if (save._activePacedSave === job) save._activePacedSave = null;
      return Promise.resolve(false);
    }
    save._noteWritePending(slot, reason, autosave);
    job.pendingWrite = state.save?.pendingWrite;
    beginFocusLossSaveWrite(state);
    const chain = save._runPacedSaveChain(job, options, batch);
    // Exposed so callers/tests that need the write's settlement can await it —
    // the emit-driven routes deliberately ignore it (the receipts carry the outcome).
    job.promise = chain;
    return chain;
  }

export async function writeRunPacedSaveChain(save, job, options, batch) {
    const { slot, reason, autosave, started } = job;
    // The serialized realm is captured once — init()/run teardowns rebind save.state
    // and save.bus, and the chain must keep reading the state it snapshotted.
    const state = save.state;
    let holdsFocusLoss = true;
    const samples = [];
    const serializerTimings = [];
    const abortReason = () => {
      if (save.state !== state || job.runEpoch !== save._runEpoch
          || job.restoreSequence !== save._restoreSequence) return 'stale';
      if (job.superseded || !save._writeOwnerCurrent(job)) return 'superseded';
      if (save._restoring) return 'restoring';
      return null;
    };
    const fail = (failure, write = null, extra = {}) => {
      // A stale-epoch abort owes no receipt: the realm that heard save:started is
      // already torn down — the new session must not inherit a save:error it never made.
      if (failure === 'stale') {
        if (job.pendingWrite && state.save?.pendingWrite === job.pendingWrite) {
          state.save.pendingWrite = null;
        }
        return false;
      }
      const timing = save._saveTiming({
        slot, reason, autosave, started, ok: false, failure,
        blockingSamples: samples.length ? samples : null,
        serializerTimings,
        ...extra,
      });
      save._publishSaveResult(slot, null, write || { ok: false, reason: failure }, timing);
      // The superseding job already re-emitted save:started/_noteWritePending — the
      // aborted chain's terminal receipt must not leave the durable pending row cleared.
      if (failure === 'superseded' && save._activePacedSave && save._activePacedSave !== job) {
        const active = save._activePacedSave;
        save._noteWritePending(active.slot, active.reason, active.autosave);
      }
      return false;
    };
    try {
      const initialFailure = abortReason();
      if (initialFailure) return fail(initialFailure);
      if (save._saveJumpInProgress()) return fail('jump_in_progress');
      const captureStarted = workNowMs();
      try {
        job.liveQuickCapture = { serializerTimings };
        save._captureSnapshot(job, options, {}, batch);
      } catch (err) {
        const rr = abortReason();
        if (rr) return fail(rr);
        save._reportCaptureFailure(err, slot);
        console.error('[save] serialize failed', err);
        return fail(err.code === 'invalid_capture_plan' ? err.code : 'serialize_failed');
      } finally {
        job.liveQuickCapture = null;
        endFocusLossSaveWrite(state);
        holdsFocusLoss = false;
      }
      const serializeMs = workNowMs() - captureStarted;
      const physicsMs = serializerTimings.reduce((total, sample) => total + sample.ms, 0);
      serializerTimings.push({ key: 'otherSaveReaders', ms: Math.max(0, serializeMs - physicsMs) });
      samples.push({ phase: 'serialize', ms: serializeMs });
      if (job.prior && !(await job.prior)) return fail('pending-save-failed');
      const t = nowMs();
      // A queued write can outlive its original journal boundary. Reuse
      // sealed bytes if still current. Only an exit has no later autosave
      // that could carry changes arriving during the write itself.
      const exiting = reason === 'exit_to_menu';
      let retryWorker = exiting;
      let write;
      for (;;) {
        if (save._saveClient?.reconnecting) await save._saveClient.reconnecting;
        const before = abortReason();
        if (before) return fail(before);
        if (exiting && nowMs() - started >= EXIT_SAVE_DEADLINE_MS) return fail('exit-save-timeout');
        try {
          const refreshStarted = workNowMs();
          if (save._captureStale(job.capture)) {
            // A new snapshot needs a legal save boundary of its own.
            if (save._saveJumpInProgress()) return fail('jump_in_progress');
            if (!save._hasPlayerEntity()) return fail('no_player');
            save._refreshCapture(job, options, batch, serializerTimings, state);
            samples.push({ phase: 'serialize', ms: workNowMs() - refreshStarted });
            const stale = abortReason();
            if (stale) return fail(stale);
          }
        } catch (err) {
          const stale = abortReason();
          if (stale) return fail(stale);
          save._reportCaptureFailure(err, slot);
          return fail(err.code === 'invalid_capture_plan' ? err.code : 'serialize_failed');
        }
        const capture = job.capture;
        write = await save._writeSnapshot(capture.descriptor, capture.data, capture.options);
        const after = abortReason();
        if (after) return fail(after);
        if (retryWorker && write.reason === 'save_worker_failed') {
          retryWorker = false;
          continue;
        }
        if (!exiting || !write.ok || !save._captureStale(capture)) break;
      }
      const { descriptor, snapshotBoundary } = job.capture;
      const timing = save._saveTiming({ slot, reason, autosave, started, serializeMs,
        writeMs: nowMs() - t, workerRoundtripMs: nowMs() - t, bytes: write.bytes,
        ok: write.ok, failure: write.reason, blockingSamples: samples, serializerTimings });
      if (!save._publishSaveResult(slot, descriptor, write, timing)) return false;
      acknowledgeSaveSnapshotBoundary(save._dirtyJournal, snapshotBoundary);
      return true;
    } finally {
      save._releaseCapture(job);
      if (holdsFocusLoss) endFocusLossSaveWrite(state);
      if (save._activePacedSave === job) save._activePacedSave = null;
    }
  }

export async function writeCampaignRequest(save, payload) {
    if (!save._saveClient) {
      const store = save.helpers?.saveFileStore;
      if (!store) throw new Error('Campaign storage unavailable');
      return save._directCampaignIo(store, payload);
    }
    return new Promise((resolve, reject) => {
      if (!save._requestSaveWorker('file', payload, response => resolve(response.result), reject,
        { timeoutMs: 30000 })) reject(new Error('save_worker_failed'));
    });
  }

export async function writeSnapshot(save, descriptor, data, options = {}) {
    if (save._campaignSaveSuppressed()) return { ok: false, reason: 'temporary_session' };
    save._campaignId ??= crypto.randomUUID();
    try {
      const card = slotCardFromEnvelopeData(descriptor.slot, { ...descriptor, data });
      const { label, thumbnail, timer } = options;
      return await save._campaignRequest({ op: 'write', campaignId: save._campaignId,
        slot: descriptor.slot, descriptor, data, card, options: { label, thumbnail, timer } });
    } catch (error) {
      const reason = error.message === 'save_worker_failed' || error.message === 'save_locks_unavailable' ? error.message
        : error.message === 'Newer save schema' ? 'newer_version'
        : /quota/i.test(error.message) ? 'quota' : error.message === 'superseded' ? 'superseded' : 'write_failed';
      return { ok: false, reason };
    }
  }

export function writeSaveTiming(save, { slot, reason, autosave, started, serializeMs = 0, writeMs = 0, stringifyMs = 0, storageMs = 0, indexMs = 0, backupMs = 0, readbackMs = 0, verifyMs = 0, workerSetupMs = 0, workerDispatchMs = 0, workerRoundtripMs = 0, captureStartedAtMs = null, captureEndedAtMs = null, bytes = 0, ok = true, failure = null, blockingSlicesMs = null, blockingSamples = null, serializerTimings = null, slowSerializer = null }) {
    const elapsedMs = roundSaveMs(nowMs() - started);
    const samples = Array.isArray(blockingSamples)
      ? blockingSamples.map((entry) => ({
        phase: String(entry && entry.phase || 'unattributed'),
        ms: Number(entry && entry.ms),
      })).filter((entry) => Number.isFinite(entry.ms) && entry.ms >= 0)
      : (Array.isArray(blockingSlicesMs)
        ? blockingSlicesMs.map((ms) => ({ phase: 'unattributed', ms: Number(ms) }))
        : [{ phase: 'elapsed', ms: elapsedMs }]);
    const slices = samples.map(({ ms }) => ms);
    const totalBlockingMs = slices.reduce((sum, value) => sum + value, 0);
    const maxBlockingSliceMs = slices.length ? Math.max(...slices) : 0;
    const maxBlockingSample = samples.reduce((best, entry) => (
      !best || entry.ms > best.ms ? entry : best
    ), null);
    const measuredSerializers = Array.isArray(serializerTimings)
      ? serializerTimings.filter((entry) => entry && Number.isFinite(Number(entry.ms))) : [];
    const maxSerializer = measuredSerializers.reduce((best, entry) => (
      !best || Number(entry.ms) > Number(best.ms) ? entry : best
    ), null);
    const observedTargetMet = maxBlockingSliceMs <= AUTOSAVE_TARGET_SLICE_MS;
    const observedHardLimitMet = maxBlockingSliceMs <= AUTOSAVE_HARD_SLICE_MS;
    return {
      slot,
      reason: ok ? reason : (failure || reason),
      trigger: reason,
      autosave: !!autosave,
      ok: !!ok,
      failure,
      // Elapsed includes safe idle/task gaps; CPU and max slice expose actual main-thread cost.
      elapsedMs,
      // Backward-compatible field name. This is the sum of synchronous wall/block observations,
      // not OS CPU accounting (high-resolution sync wall clock). Worker round-trip gaps are never included.
      totalCpuMs: totalBlockingMs,
      totalBlockingMs,
      maxBlockingSliceMs,
      maxBlockingPhase: maxBlockingSample ? maxBlockingSample.phase : 'none',
      observedTargetMet,
      observedHardLimitMet,
      blockingSamples: samples.map(({ phase, ms }) => ({ phase, ms })),
      maxSerializerMs: maxSerializer ? Number(maxSerializer.ms) : 0,
      slowSerializer: slowSerializer
        || (maxSerializer && Number(maxSerializer.ms) > AUTOSAVE_HARD_SLICE_MS
          ? maxSerializer.key : null),
      serializerTimings: measuredSerializers.map((entry) => ({
        key: String(entry.key), ms: Number(entry.ms),
      })),
      serializeMs: roundSaveMs(serializeMs),
      writeMs: roundSaveMs(writeMs),
      stringifyMs: roundSaveMs(stringifyMs),
      storageMs: roundSaveMs(storageMs),
      indexMs: roundSaveMs(indexMs),
      backupMs: roundSaveMs(backupMs),
      readbackMs: roundSaveMs(readbackMs),
      verifyMs: roundSaveMs(verifyMs),
      workerSetupMs: roundSaveMs(workerSetupMs),
      workerDispatchMs: roundSaveMs(workerDispatchMs),
      workerRoundtripMs: roundSaveMs(workerRoundtripMs),
      captureStartedAtMs: Number.isFinite(Number(captureStartedAtMs))
        ? roundSaveMs(Number(captureStartedAtMs)) : null,
      captureEndedAtMs: Number.isFinite(Number(captureEndedAtMs))
        ? roundSaveMs(Number(captureEndedAtMs)) : null,
      bytes: Math.max(0, bytes | 0),
    };
  }

export function writePushAutosaveSlice(save, owner, phase, ms) {
    const value = Number(ms);
    if (!owner || !Number.isFinite(value) || value < 0) return;
    const slices = Array.isArray(owner.blockingSlices) ? owner.blockingSlices : owner.slices;
    if (Array.isArray(slices)) slices.push(value);
    if (!Array.isArray(owner.blockingSamples)) owner.blockingSamples = [];
    owner.blockingSamples.push({ phase, ms: value });
  }

export function writePublishSaveResult(save, slot, envelope, write, timing) {
    save._recordSaveTiming(timing);
    if (!write?.ok) {
      timing.hadPrevious = !!write?.hadPrevious;
      save._emitSaveTimingError(timing);
      return false;
    }
    save._erasedPlayer = null;
    save._currentFile = write.slot;
    save.state.save.currentSlot = slot;
    save.state.meta.lastSavedAt = envelope.savedAt;
    save._noteWriteOutcome(slot, timing);
    if (write.backupSavedAt) save.bus.emit('save:backup', {
      slot, source: 'previous_generation', savedAt: write.backupSavedAt,
    });
    save.bus.emit('save:completed', { ...timing, savedAt: envelope.savedAt,
      campaignId: save._campaignId, fileSlot: write.slot });
    return true;
  }

export function writeRecordSaveTiming(save, timing) {
    const perf = save.state && save.state.perfRuntime;
    if (perf && typeof perf.recordSave === 'function') perf.recordSave(timing);
  }

export function writeSaveJumpInProgress(save) {
    const jump = save.state?.jump;
    // World serializes a confirmed Ashfall ending as its committed return, including the fare.
    return (jump?.state === 'CHARGING' || jump?.state === 'JUMPING')
      && !(jump._unfiled === true && jump._unfiledConfirmed === true);
  }

export function writeRefuseSaveBoundary(save, { slot, reason, autosave, started }, { pending = false } = {}) {
    const failure = save._restoring ? 'restoring' : save._saveJumpInProgress() ? 'jump_in_progress' : null;
    if (!failure) return false;
    const timing = save._saveTiming({ slot, reason, autosave, started, ok: false, failure });
    save._recordSaveTiming(timing);
    save._emitSaveTimingError(timing, { clearPending: pending || failure !== 'jump_in_progress' });
    return true;
  }

export function writeNoteWritePending(save, slot, trigger, autosave) {
    const bag = save.state && save.state.save;
    if (!bag || typeof bag !== 'object') return;
    bag.pendingWrite = {
      slot: slot || 'quick',
      trigger: trigger || null,
      autosave: !!autosave,
      at: nowMs(),
      simTime: Number.isFinite(save.state.simTime) ? save.state.simTime : null,
    };
  }

export function writeNoteWriteOutcome(save, slot, timing, { clearPending = true } = {}) {
    const bag = save.state && save.state.save;
    if (!bag || typeof bag !== 'object' || !timing) return;
    // A superseded write is a recorded cancellation, not an outcome: the receipt belongs to a
    // dead writer and must neither clear the live writer's pending marker nor stamp a failure.
    if (timing.failure === 'superseded') return;
    if (timing.autosave) save._failedAutosavePlaytimeS = timing.ok ? null : save.state.meta?.playtimeS;
    if (clearPending && bag.pendingWrite && bag.pendingWrite.slot === slot) bag.pendingWrite = null;
    const at = nowMs();
    const simTime = Number.isFinite(save.state.simTime) ? save.state.simTime : null;
    if (timing.ok) {
      bag.lastWriteOk = {
        slot,
        trigger: timing.trigger || null,
        autosave: timing.autosave === true,
        bytes: Number.isFinite(timing.bytes) ? timing.bytes : 0,
        at,
        simTime,
      };
      bag.lastWriteFailure = null;
      bag.consecutiveWriteFailures = 0;
      return;
    }
    bag.lastWriteFailure = {
      slot,
      trigger: timing.trigger || null,
      reason: timing.failure || 'save_failed',
      autosave: timing.autosave === true,
      at,
      simTime,
    };
    bag.consecutiveWriteFailures = (Number.isSafeInteger(bag.consecutiveWriteFailures)
      ? bag.consecutiveWriteFailures : 0) + 1;
  }

export function writeEmitSaveTimingError(save, timing, options) {
    save._noteWriteOutcome(timing && timing.slot, timing, options);
    if (timing?.failure === 'newer_version') {
      if (save._newerWriteNotices.has(timing.slot)) return;
      save._newerWriteNotices.add(timing.slot);
    }
    if (save.bus && typeof save.bus.emit === 'function') save.bus.emit('save:error', timing);
  }

export function writeRequestExitAutosave(save, options = {}) {
    if (save._campaignAutosaveSuppressed()) return false;
    if (save._restoring) return false;
    const state = save.state;
    if (!state) return false;
    if (save._playerDead) return false;
    const jump = state.jump;
    if (jump && (jump.state === 'CHARGING' || jump.state === 'JUMPING')) return false;
    // Already at the menu with nothing to write (a second exit request in the same click).
    if (state.mode === 'menu') return false;

    // A queued autosave is strictly older than the state we are about to write, so drop it
    // instead of paying for a second full write a few frames later. Its already-scheduled
    // callback carries the stale token and becomes a no-op, same as the manual-save supersede.
    if (save._autosavePending) save._autosavePending = null;

    return options.paced === true
      ? save.saveAsync(AUTOSAVE_SLOT, { reason: 'exit_to_menu' })
      : save.save(AUTOSAVE_SLOT, { reason: 'exit_to_menu' });
  }

export function writeRequestAutosave(save, _reason, options = {}) {
    if (save._campaignAutosaveSuppressed()) return false;
    const state = save.state;
    if (save._restoring) return false;
    if (state.mode !== 'flight') return false;
    if (save._playerDead) return false; // death/respawn pending (combat signals via events)
    const pending = save._autosavePending;
    if (pending || save._autosaveInFlight) {
      // A forced checkpoint (undock/jump/respawn) must not be swallowed by a non-forced job waiting
      // for a calm second: promote the pending job in place. Object identity is what the flush
      // chain checks, so the promoted job rides the already-scheduled hop. Force never skips the
      // calm gate; it only skips the debounce and wins this promotion.
      if (pending && !pending.force && options.force && !save._autosaveInFlight) {
        pending.force = true;
        // A timer joining a milestone must not turn it into a timer save.
        if (_reason && !isTimerAutosave(_reason)) pending.reason = _reason;
        return true;
      }
      return false;
    }
    const now = nowMs();
    if (!options.force && now - save._lastAutosaveAt < AUTOSAVE_DEBOUNCE_MS) return false;
    const job = {
      ...save._writeOwner(AUTOSAVE_SLOT),
      reason: _reason || 'autosave',
      force: !!options.force,
      requestedAt: now,
      requestedSimTime: Number.isFinite(state.simTime) ? state.simTime : 0,
    };
    save._autosavePending = job;
    try {
      if (save._saveStepOpen) job.atStepEnd = true;
      else save._scheduleAutosaveWork(() => save._flushAutosave(job));
      return true;
    } catch (err) {
      save._autosavePending = null;
      const timing = save._saveTiming({
        slot: AUTOSAVE_SLOT,
        reason: job.reason,
        autosave: true,
        started: job.requestedAt,
        ok: false,
        failure: 'schedule_failed',
      });
      save._recordSaveTiming(timing);
      save._emitSaveTimingError(timing);
      return false;
    }
  }

export function writeRequestOpeningAutosave(save) {
    if (save._openingAutosaveRequested) return false;
    if (!save.requestAutosave('opening', { force: true })) return false;
    save._openingAutosaveRequested = true;
    return true;
  }

export function writeScheduleAutosaveWork(save, callback, retry = false, delayMs = undefined) {
    return setTimeout(callback, Number.isFinite(delayMs) ? delayMs : (retry ? 120 : 0));
  }

export function writeAutosaveCalm(save) {
    const state = save.state;
    if (!state) return { ok: true, why: null };
    const phase = state.dockingCorridor && state.dockingCorridor.phase;
    if (phase === 'corridor' || phase === 'capture') return { ok: false, why: 'mid_dock' };
    const ob = state.onboarding;
    if (ob && ob.raid && ob.raid.active && !ob.finished) return { ok: false, why: 'raid' };
    if (!save._hasPlayerEntity() || !state.entities || typeof state.entities.values !== 'function') {
      return { ok: true, why: null };
    }
    const player = state.entities.get(state.playerId);
    const pos = player && player.pos;
    if (!pos) return { ok: true, why: null };
    const px = pos.x;
    const pz = pos.z;
    const limit = AUTOSAVE_CALM_RADIUS_WU * AUTOSAVE_CALM_RADIUS_WU;
    const playerId = state.playerId;
    for (const e of state.entities.values()) {
      if (!e || e.id === playerId || e.alive === false || !e.pos) continue;
      if (e.type !== 'ship' && e.type !== 'drone') continue;
      const dx = e.pos.x - px;
      const dz = e.pos.z - pz;
      if (dx * dx + dz * dz > limit) continue;
      if (isHostileToPlayer(e, player.team, state)) return { ok: false, why: 'hostile' };
    }
    return { ok: true, why: null };
  }

export function writeFlushAutosave(save, job) {
    if (!job || save._autosavePending !== job || save._autosaveInFlight) return false;
    if (save._saveStepOpen) {
      job.atStepEnd = true;
      return true;
    }
    if (!save._writeOwnerCurrent(job) || save._campaignAutosaveSuppressed()) {
      if (save._autosavePending === job) save._autosavePending = null;
      return false;
    }
    const state = save.state;
    const jumpBusy = state.jump && (state.jump.state === 'CHARGING' || state.jump.state === 'JUMPING');
    if (save._restoring || save._playerDead || jumpBusy || state.mode === 'paused') {
      save._scheduleAutosaveWork(() => save._flushAutosave(job), true);
      return false;
    }
    if (state.mode !== 'flight') {
      save._autosavePending = null;
      return false;
    }

    // Calm gate: every automatic autosave (forced ones too) waits for a calm second.
    if (!save._autosaveCalm().ok) {
      save._scheduleAutosaveWork(() => save._flushAutosave(job), true, AUTOSAVE_CALM_RETRY_MS);
      return false;
    }

    save._autosavePending = null;
    save._autosaveInFlight = true;
    save._activeAutosaveJob = job;
    job.generation = ++save._autosaveGeneration;
    save.bus.emit('save:started', { slot: AUTOSAVE_SLOT, reason: job.reason, autosave: true });
    if (!save._autosaveJobCurrent(job)) return false;
    save._noteWritePending(AUTOSAVE_SLOT, job.reason, true);
    if (!save._hasPlayerEntity()) {
      const timing = save._saveTiming({
        slot: AUTOSAVE_SLOT, reason: job.reason, autosave: true, started: job.requestedAt,
        ok: false, failure: 'no_player', blockingSlicesMs: [0],
      });
      save._autosaveInFlight = false;
      save._activeAutosaveJob = null;
      return save._publishSaveResult(AUTOSAVE_SLOT, null, { ok: false }, timing);
    }


    const capture = {
      blockingSamples: [], serializerTimings: [], captureStartedAtMs: workNowMs(),
    };
    try {
      save._captureSnapshot(job, {}, capture);
    } catch (error) {
      save._reportCaptureFailure(error, AUTOSAVE_SLOT);
      return save._failAutosave(job, error.code === 'invalid_capture_plan' ? error.code : 'serialize_failed',
        capture, workNowMs() - capture.captureStartedAtMs);
    }
    capture.captureEndedAtMs = workNowMs();
    capture.serializeMs = capture.captureEndedAtMs - capture.captureStartedAtMs;
    save._pushAutosaveSlice(capture, 'capture', capture.serializeMs);
    // Only detached data crosses this hop, even when the writer is reconnecting.
    try {
      save._scheduleAutosaveWork(() => save._startAutosaveEncoding(job));
    } catch {
      return save._failAutosave(job, 'schedule_failed', capture);
    }
    return true;
  }

export async function writeStartAutosaveEncoding(save, job) {
    if (!save._autosaveJobCurrent(job)) return false;
    try {
      if (save._saveClient?.reconnecting) await save._saveClient.reconnecting;
    } catch {
      return save._autosaveJobCurrent(job) && save._failAutosave(job, 'save_worker_failed', job.capture);
    }
    if (!save._autosaveJobCurrent(job)) return false;
    const capture = job.capture;
    const { descriptor, data } = capture;
    const started = nowMs();
    const pending = save._writeSnapshot(descriptor, data, { timer: isTimerAutosave(job.reason) });
    capture.workerDispatchMs = nowMs() - started;
    save._pushAutosaveSlice(capture, 'snapshot_dispatch', capture.workerDispatchMs);
    const write = await pending;
    if (!save._autosaveJobCurrent(job)) return false;
    const elapsed = nowMs() - started;
    const timing = save._saveTiming({ ...capture, slot: AUTOSAVE_SLOT, reason: job.reason,
      autosave: true, started: job.requestedAt, writeMs: elapsed, workerRoundtripMs: elapsed,
      bytes: write.bytes, ok: write.ok, failure: write.reason });
    save._autosaveInFlight = false;
    save._activeAutosaveJob = null;
    save._releaseCapture(job);
    if (!save._publishSaveResult(AUTOSAVE_SLOT, descriptor, write, timing)) return false;
    acknowledgeSaveSnapshotBoundary(save._dirtyJournal, capture.snapshotBoundary);
    save.state.save.lastAutosaveAt = save._lastAutosaveAt = nowMs();
    save._lastAutosavePlaytime = descriptor.playtimeS;
    return true;
  }

export function writeBeginRunEpoch(save, _reason = 'run') {
    save._loggedTemporarySave = false;
    if (save.state && save.state.save) save.state.save.lastRecovery = null;
    save._cancelCeresEntityReferenceRestore();
    save._cancelCeresAttachmentRestore();
    save._cancelActiveAutosave('superseded');
    save._failedAutosavePlaytimeS = null;
    if (save._activePacedSave) save._activePacedSave.superseded = true;
    const current = Number.isSafeInteger(save._runEpoch) ? save._runEpoch : 0;
    save._runEpoch = current + 1;
    save._autosaveGeneration = (Number.isSafeInteger(save._autosaveGeneration)
      ? save._autosaveGeneration : 0) + 1;
    save._openingAutosaveRequested = false;
    save._autosavePending = null;
    if (save._dirtyJournal) {
      if (typeof save._dirtyJournal.reset === 'function') save._dirtyJournal.reset();
      else if (typeof save._dirtyJournal.clear === 'function') save._dirtyJournal.clear();
    }
    save._cancelSaveRequests();
    return save._runEpoch;
  }

export function writeBeginRestoreSequence(save) {
    save._cancelCeresEntityReferenceRestore();
    save._cancelCeresAttachmentRestore();
    save._cancelActiveAutosave('superseded');
    save._failedAutosavePlaytimeS = null;
    save._openingAutosaveRequested = false;
    const previous = Number.isSafeInteger(save._restoreSequence) ? save._restoreSequence : 0;
    save._restoreSequence = previous + 1;
    save._cancelSaveRequests();
    return save._restoreSequence;
  }

export function writeCancelActiveAutosave(save, reason = 'superseded') {
    const job = save._activeAutosaveJob || save._autosavePending;
    save._autosavePending = null;
    if (!job) return false;
    if (save._autosaveInFlight || save._activeAutosaveJob === job) {
      return save._failAutosave(job, reason, job.capture || null);
    }
    const timing = save._saveTiming({
      slot: AUTOSAVE_SLOT,
      reason: job.reason,
      autosave: true,
      started: job.requestedAt,
      ok: false,
      failure: reason,
      blockingSlicesMs: [0],
    });
    save._recordSaveTiming(timing);
    save._emitSaveTimingError(timing);
    return false;
  }

export function writeAutosaveJobCurrent(save, job) {
    return !!(job && !job.superseded && save._autosaveInFlight
      && job.generation === save._autosaveGeneration
      && job.runEpoch === save._runEpoch);
  }

export function writeOpenSaveRequest(save) {
    const request = save._saveClient?.openRequest(++save._saveWorkerRequestId);
    if (!request) return null;
    save._activeSaveRequests.add(request);
    return request;
  }

export function writeReleaseSaveRequest(save, request) {
    save._activeSaveRequests.delete(request);
    request.close();
  }

export function writeCancelSaveRequests(save) {
    save._abortCaptures();
    for (const request of [...save._activeSaveRequests || []]) request.supersede();
  }

export function writeRequestSaveWorker(save, type, payload, onResult, onFailure, options = {}) {
    const worker = save._openSaveRequest();
    if (!worker) return false;
    const id = save._saveWorkerRequestId;
    const roundtripStartedAtMs = nowMs();
    let settled = false;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      save._releaseSaveRequest(worker);
      if (typeof options.onRoundtrip === 'function') {
        try { options.onRoundtrip(Math.max(0, nowMs() - roundtripStartedAtMs)); } catch (error) {}
      }
      callback(value);
    };
    const timeout = setTimeout(() => finish(onFailure, new Error('save_worker_timeout')),
      Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : SAVE_WORKER_TIMEOUT_MS);
    worker.supersede = () => finish(onFailure, new Error('superseded'));
    worker.onmessage = (event) => {
      const message = event && event.data;
      if (!message || message.id !== id || message.type === 'error') {
        finish(onFailure, new Error(message && message.reason || 'save_worker_failed'));
        return;
      }
      finish(onResult, message);
    };
    worker.onerror = () => finish(onFailure, new Error('save_worker_failed'));
    try { worker.postMessage({ id, type, payload }); }
    catch (error) { finish(onFailure, error); }
    return true;
  }

export function writeFailAutosave(save, job, failure, capture, finalSliceMs = 0) {
    const timing = save._saveTiming({
      slot: AUTOSAVE_SLOT,
      reason: job.reason,
      autosave: true,
      started: job.requestedAt,
      serializeMs: capture && capture.serializeMs || 0,
      ok: false,
      failure,
      blockingSlicesMs: [...(capture && capture.blockingSlices || []), finalSliceMs],
      blockingSamples: [
        ...(capture && capture.blockingSamples || []),
        { phase: failure || 'autosave_failure', ms: finalSliceMs },
      ],
      serializerTimings: capture && capture.serializerTimings,
      slowSerializer: capture && capture.slowSerializer,
      workerSetupMs: capture && capture.workerSetupMs,
      workerDispatchMs: capture && capture.workerDispatchMs,
      workerRoundtripMs: capture && capture.workerRoundtripMs,
      captureStartedAtMs: capture && capture.captureStartedAtMs,
      captureEndedAtMs: capture && capture.captureEndedAtMs,
    });
    save._autosaveInFlight = false;
    if (save._activeAutosaveJob === job) save._activeAutosaveJob = null;
    if (job) save._releaseCapture(job);
    return save._publishSaveResult(AUTOSAVE_SLOT, null, { ok: false, reason: failure }, timing);
  }

export function writePublishRecovery(save, receipt) {
    // The save screen is mounted lazily. Keep the last accepted load's receipt
    // on transient save state so title Continue can explain its repair later.
    if (save.state && save.state.save) save.state.save.lastRecovery = { ...receipt };
    save.bus.emit('save:recovered', receipt);
  }
