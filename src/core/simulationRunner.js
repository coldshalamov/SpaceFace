// Main-thread simulation owner. Keeps the authoritative fixed-step policy separate from presentation
// scheduling so a later transport change does not need to rediscover tick, backlog, or ordering rules.
import { createInputCommandSnapshotQueue } from './inputCommandSnapshot.js';
import { registerLaneRpcHandler } from './simLaneCommands.js';
import { shouldSkipFullTickSystems } from './presentationFreeze.js';
import { createPlayerTruthImpulseObserver } from '../testing/playerTruth/impulseObserver.js';
import { createLocalCombatPublication } from '../runtime/localCombatPublication.js';

export const LOOP_FIXED_DT = 1 / 60;
export const MAX_CATCHUP_STEPS = 4;
// A SLOW FRAME RATE IS NOT A HITCH. Four catch-up steps cover every callback down to 15 fps at
// full realtime (and ~10–12 fps with one shed tick): a 30 fps frame owes two ticks and gets two.
// Capping those frames (the old one-step cap after a late present, two after any frame over
// 33 ms, or treating every soft-GPU ~83 ms callback as a hitch) did not make the picture arrive
// sooner — drawing is the cost on those machines, not the sim — it ran the whole game at
// 40–65 % speed exactly where it was already struggling.
//
// A hitch is a callback that arrives more than HITCH_FRAME_TICKS late (GC, a long task, a blocked
// present): the picture was frozen and the pilot could not steer. Replaying all of that time
// would teleport the ship through whatever was ahead of it, so a hitch resumes the world two
// ticks on and the rest of the debt is shed. Threshold stays above MAX_CATCHUP_STEPS so every
// frame the catch-up ceiling can fully serve is classified as a slow frame, never a hitch.
// 6.5 ticks (~108 ms) keeps soft-GPU sustained ~12 fps (and down through ~10 fps) on the slow
// path; a true spike (120 ms+ in continuity / crucible) still sheds.
export const HITCH_FRAME_TICKS = 6.5;
export const HITCH_CATCHUP_STEPS = 2;

/** True when this callback's frame delta is a hitch rather than a slow-but-steady frame rate. */
export function isHitchFrame(frameDt, fixedDt = LOOP_FIXED_DT) {
  const dt = Number.isFinite(fixedDt) && fixedDt > 0 ? fixedDt : LOOP_FIXED_DT;
  return Number.isFinite(frameDt) && frameDt > dt * HITCH_FRAME_TICKS;
}

/**
 * Step cap for this callback's simulation advance.
 * Steady frames keep the full catch-up ceiling (real-time down to 15 fps); a hitch sheds to two.
 */
export function frameSimStepCap({
  frameDt = 0,
  fixedDt = LOOP_FIXED_DT,
  maxSteps = MAX_CATCHUP_STEPS,
} = {}) {
  const configured = Math.max(1, Math.floor(Number.isFinite(maxSteps) ? maxSteps : MAX_CATCHUP_STEPS));
  return isHitchFrame(frameDt, fixedDt) ? Math.min(configured, HITCH_CATCHUP_STEPS) : configured;
}

const DEFAULT_COMPLETED_TICK_CAPACITY = 8;

export function advanceFixedTimestep(
  accumulator,
  frameDt,
  timeScale,
  step,
  out = null,
  dt = LOOP_FIXED_DT,
  maxSteps = MAX_CATCHUP_STEPS,
) {
  const result = out || { steps: 0, shedBacklog: false, shedSteps: 0, accumulator: 0 };
  result.steps = 0;
  result.shedBacklog = false;
  result.shedSteps = 0;
  result.accumulator = Number.isFinite(accumulator) ? Math.max(0, accumulator) : 0;

  const scale = Number.isFinite(timeScale) ? timeScale : 0;
  const frameSeconds = Number.isFinite(frameDt) ? Math.max(0, frameDt) : 0;
  const fixedDt = Number.isFinite(dt) && dt > 0 ? dt : LOOP_FIXED_DT;
  // Hard cap stays at MAX_CATCHUP_STEPS (4): enough for ~15–30 fps presentation catch-up, not
  // an unbounded spiral. Whole-step debt beyond the cap is shed while keeping sub-step remainder
  // so the next frame can resume at the correct 60 Hz phase without wall-clock/RNG dependence.
  const stepCap = Math.max(1, Math.floor(Number.isFinite(maxSteps) ? maxSteps : MAX_CATCHUP_STEPS));
  if (!(scale > 0)) return result;

  result.accumulator += frameSeconds * scale;
  while (result.accumulator >= fixedDt && result.steps < stepCap) {
    if (step(fixedDt) === false) break;
    result.accumulator -= fixedDt;
    result.steps++;
  }

  if (result.accumulator >= fixedDt) {
    // Drop overdue whole ticks but retain the sub-tick phase. Resetting all the way to zero creates
    // an avoidable long interval before the next sim step after a hitch. Accounting is explicit:
    // shedSteps = floor(acc/dt) whole fixed ticks discarded; remainder stays for interpolation.
    const wholeLeft = Math.floor(result.accumulator / fixedDt);
    const remainder = result.accumulator - wholeLeft * fixedDt;
    result.shedSteps = wholeLeft;
    result.accumulator = remainder < 1e-12 || fixedDt - remainder < 1e-12 ? 0 : remainder;
    result.shedBacklog = true;
  }
  return result;
}

function createCompletedTickRecord() {
  return {
    sequence: 0,
    tick: 0,
    simTime: 0,
    stateDigestMarker: 0,
    inputSequence: 0,
    inputCommandSeq: 0,
    inputWallMs: 0,
    lifecycleGeneration: 0,
    journalStart: 0,
    journalEnd: 0,
    // A physical slot normally represents one fixed step.  When presentation
    // is temporarily stalled, the bounded tail below represents several
    // completed steps and keeps the count/range explicit for the consumer.
    coalescedCount: 1,
    fullRebuild: false,
    fullRebuildCount: 0,
    fullRebuildStart: null,
    rebuildGeneration: 0,
  };
}

function copyCompletedTick(target, source) {
  target.sequence = source.sequence;
  target.tick = source.tick;
  target.simTime = source.simTime;
  target.stateDigestMarker = source.stateDigestMarker;
  target.inputSequence = source.inputSequence;
  target.inputCommandSeq = source.inputCommandSeq;
  target.inputWallMs = source.inputWallMs;
  target.lifecycleGeneration = source.lifecycleGeneration;
  target.journalStart = source.journalStart;
  target.journalEnd = source.journalEnd;
  // Keep the long-standing output shape for the ordinary one-tick case.  The
  // optional fields are present only when a bounded tail or rebuild metadata
  // makes them meaningful; delete them when a caller reuses its scratch object
  // for a plain completion.
  if (Number.isSafeInteger(source.coalescedCount) && source.coalescedCount > 1) {
    target.coalescedCount = source.coalescedCount;
  } else {
    delete target.coalescedCount;
  }
  if (source.fullRebuild === true || (Number.isSafeInteger(source.fullRebuildCount)
      && source.fullRebuildCount > 0)) {
    target.fullRebuild = source.fullRebuild === true
      || (Number.isSafeInteger(source.fullRebuildCount) && source.fullRebuildCount > 0);
    target.fullRebuildCount = Number.isSafeInteger(source.fullRebuildCount)
      ? source.fullRebuildCount : 1;
    target.fullRebuildStart = Number.isSafeInteger(source.fullRebuildStart)
      ? source.fullRebuildStart : target.journalStart;
    target.rebuildGeneration = Number.isSafeInteger(source.rebuildGeneration)
      ? source.rebuildGeneration : 0;
  } else {
    delete target.fullRebuild;
    delete target.fullRebuildCount;
    delete target.fullRebuildStart;
    delete target.rebuildGeneration;
  }
  return target;
}

function completedRecordCount(record) {
  return Number.isSafeInteger(record?.coalescedCount) && record.coalescedCount > 0
    ? record.coalescedCount : 1;
}

function completedFullCount(record) {
  return Number.isSafeInteger(record?.fullRebuildCount) && record.fullRebuildCount > 0
    ? record.fullRebuildCount : (record?.fullRebuild === true ? 1 : 0);
}

/**
 * Own the fixed-step accumulator and publish a bounded physical queue plus one
 * coalesced metadata tail of completed ticks. The registry remains the sole
 * owner of system/event order; this runner only invokes registry.step.
 */
export function createSimulationRunner(state, registry, deps = {}) {
  if (!state || typeof state !== 'object') throw new TypeError('SimulationRunner requires state');
  if (!registry || typeof registry.step !== 'function') {
    throw new TypeError('SimulationRunner requires registry.step');
  }

  const fixedDt = Number.isFinite(deps.fixedDt) && deps.fixedDt > 0
    ? deps.fixedDt
    : LOOP_FIXED_DT;
  const maxSteps = Math.max(1, Math.floor(Number.isFinite(deps.maxSteps)
    ? deps.maxSteps
    : MAX_CATCHUP_STEPS));
  const localPhysics = registry.ctx?.simLane === 'main' && registry.runtimeManifest?.profileId === 'production'
    ? registry.get?.('physics') : null;
  const localCombat = typeof localPhysics?.hasCompletedAuthoritativeStep === 'function'
    ? createLocalCombatPublication(state, localPhysics, deps.bus ?? registry.ctx.bus, fixedDt) : null;
  const localInput = localCombat ? registry.get('input') : null;
  const localActionReceipts = [];
  let localBlockedPhysics = 0;
  const completedTickCapacity = Math.max(
    maxSteps,
    Math.floor(Number.isFinite(deps.completedTickCapacity)
      ? deps.completedTickCapacity
      : DEFAULT_COMPLETED_TICK_CAPACITY),
  );
  let presentationJournal = deps.presentationJournal || null;
  const inputCommandSnapshotCapacity = Math.max(
    maxSteps,
    Math.floor(Number.isFinite(deps.inputCommandSnapshotCapacity)
      ? deps.inputCommandSnapshotCapacity
      : completedTickCapacity),
  );
  let inputCommandSnapshots = deps.inputCommandSnapshots
    || createInputCommandSnapshotQueue(inputCommandSnapshotCapacity);
  if (typeof inputCommandSnapshots.reserve !== 'function'
    || typeof inputCommandSnapshots.capture !== 'function'
    || typeof inputCommandSnapshots.consume !== 'function'
    || typeof inputCommandSnapshots.cancel !== 'function') {
    throw new TypeError('SimulationRunner requires a bounded InputCommandSnapshot queue');
  }
  const onInputCommandSnapshot = typeof deps.onInputCommandSnapshot === 'function'
    ? deps.onInputCommandSnapshot
    : null;
  const completedTicks = Array.from(
    { length: completedTickCapacity },
    () => createCompletedTickRecord(),
  );
  const advanceResult = { steps: 0, shedBacklog: false, shedSteps: 0, accumulator: 0 };
  let completedRead = 0;
  let completedWrite = 0;
  let completedCount = 0;
  // A stalled presenter must not quarantine the authoritative simulation merely
  // because its fixed-step metadata ring is full.  Keep one bounded tail that
  // represents all additional completions until the next presentation drain.
  let completedOverflow = null;
  let completedTickCoalescingEvents = 0;
  let completedTickCoalescedCount = 0;
  let completedFullRebuildsCoalesced = 0;
  let completedSequence = 0;
  let inputSequence = 0;
  // P7: wall-clock stamp of the newest player input command the current tick consumed, copied
  // verbatim from the input boundary onto the completed tick so presentation can name the first
  // frame that reflects it. Telemetry only — never read by gameplay.
  let pendingInputCommandSeq = 0;
  let pendingInputWallMs = 0;
  let lifecycleGeneration = 0;
  let overflowCount = 0;
  let consumedTickCount = 0;
  let skippedPresentationTicks = 0;
  let inputBoundaryCaptureCount = 0;
  let inputBoundaryErrorCount = 0;
  let inputSnapshotCancelCount = 0;
  let inputObserverErrorCount = 0;
  let lastInputObserverError = null;
  let committedJournalSequence = 0;
  let journalCursorAlignmentCount = 0;
  let recoveryCappedAdvanceCount = 0;
  let lastAdvanceStepCap = maxSteps;
  let closed = false;
  let closeComplete = false;
  let closeCount = 0;
  let closeAttemptCount = 0;
  let closeFailureCount = 0;
  let completedTicksPendingAtClose = 0;
  let completedTicksDiscardedOnClose = 0;
  let inputPendingAtClose = 0;
  let inputResidualPending = 0;
  let inputSnapshotsCancelledOnClose = 0;
  let inputCancellationFailureCount = 0;
  let closedInputCommandSnapshotDiagnostics = null;
  // The step throw that triggered quarantine. Every later frame can only report
  // "SimulationRunner is closed", so the original error must be retained here.
  let closeCauseMessage = null;
  // The stack's first frames name the throwing system — a bare "x is not defined" does not.
  let closeCauseSite = null;

  function assertOpen() {
    if (closed) throw new Error('SimulationRunner is closed');
  }

  const inputTickBoundary = {
    sequence: 0,
    targetTick: 0,
    publishedSequence: 0,
    publishInputCommand(input, actualTick, activityStamp) {
      assertOpen();
      if (this.publishedSequence !== 0) {
        inputBoundaryErrorCount++;
        throw new Error(`InputCommandSnapshot ${this.sequence} published more than once`);
      }
      // seq mirrors the deterministic device-arbitration sequence (_activitySeq), which
      // save/load already restores. wallMs arrives out-of-band from the input system —
      // wall-clock fields may never live inside state.input (serialized + hashed).
      pendingInputCommandSeq = Number.isSafeInteger(input && input._activitySeq)
        ? input._activitySeq : 0;
      pendingInputWallMs = Number.isFinite(activityStamp && activityStamp.wallMs)
        ? activityStamp.wallMs : 0;
      inputCommandSnapshots.capture(this.sequence, input, actualTick);
      this.publishedSequence = this.sequence;
      inputBoundaryCaptureCount++;
    },
  };

  function journalSequence() {
    return presentationJournal && typeof presentationJournal.getWriteSequence === 'function'
      ? presentationJournal.getWriteSequence()
      : 0;
  }

  function initialJournalCursor() {
    if (presentationJournal
      && typeof presentationJournal.getPendingCount === 'function'
      && typeof presentationJournal.getOldestSequence === 'function'
      && presentationJournal.getPendingCount() > 0) {
      const oldestSequence = presentationJournal.getOldestSequence();
      if (Number.isSafeInteger(oldestSequence) && oldestSequence > 0) return oldestSequence - 1;
    }
    return journalSequence();
  }

  committedJournalSequence = initialJournalCursor();

  function reserveCompletedTick() {
    if (completedCount >= completedTickCapacity) return null;
    return completedTicks[completedWrite];
  }

  function writeCompletedTickFields(
    target,
    sequence,
    tick,
    simTime,
    inputSequenceValue,
    inputCommandSeq,
    inputWallMs,
    lifecycleGenerationValue,
    journalStart,
    journalEnd,
    fullRebuild = false,
    fullRebuildCount = 0,
    fullRebuildStart = null,
    rebuildGeneration = 0,
  ) {
    target.sequence = sequence;
    target.tick = tick;
    target.simTime = simTime;
    // This is a cheap boundary marker, not an acceptance digest. PQ-034 remains the hash authority.
    target.stateDigestMarker = tick;
    target.inputSequence = inputSequenceValue;
    target.inputCommandSeq = inputCommandSeq;
    target.inputWallMs = inputWallMs;
    target.lifecycleGeneration = lifecycleGenerationValue;
    target.journalStart = journalStart;
    target.journalEnd = journalEnd;
    target.coalescedCount = 1;
    target.fullRebuild = fullRebuild === true || fullRebuildCount > 0;
    target.fullRebuildCount = fullRebuildCount;
    target.fullRebuildStart = target.fullRebuild
      ? (Number.isSafeInteger(fullRebuildStart) ? fullRebuildStart : journalStart)
      : null;
    target.rebuildGeneration = rebuildGeneration;
  }

  // The normal reserved-slot path writes directly into its preallocated
  // record. This helper is reached only after that ring is full, so pressure
  // traffic can retain a single bounded metadata tail without adding one
  // object allocation per fixed tick.
  function mergeCompletedTickValues(
    target,
    sequence,
    tick,
    simTime,
    inputSequenceValue,
    inputCommandSeq,
    inputWallMs,
    lifecycleGenerationValue,
    journalStart,
    journalEnd,
    fullRebuild = false,
    fullRebuildCount = 0,
    fullRebuildStart = null,
    rebuildGeneration = 0,
  ) {
    const targetCount = completedRecordCount(target);
    const targetFull = target.fullRebuild === true || completedFullCount(target) > 0;
    const incomingFull = fullRebuild === true || fullRebuildCount > 0;
    const targetFullStart = Number.isSafeInteger(target.fullRebuildStart)
      ? target.fullRebuildStart : null;
    const incomingFullStart = Number.isSafeInteger(fullRebuildStart)
      ? fullRebuildStart : null;
    const targetStart = Number.isSafeInteger(target.journalStart) ? target.journalStart : 0;
    const incomingStart = Number.isSafeInteger(journalStart) ? journalStart : targetStart;
    const targetEnd = Number.isSafeInteger(target.journalEnd) ? target.journalEnd : targetStart;
    const incomingEnd = Number.isSafeInteger(journalEnd) ? journalEnd : incomingStart;
    const full = targetFull || incomingFull;
    const fullStart = incomingFull
      ? (incomingFullStart ?? incomingStart)
      : targetFullStart;
    const fullCount = completedFullCount(target) + fullRebuildCount;

    // Incoming is the newest completed state for every scalar/input field.
    target.sequence = sequence;
    target.tick = tick;
    target.simTime = simTime;
    target.stateDigestMarker = tick;
    target.inputSequence = inputSequenceValue;
    target.inputCommandSeq = inputCommandSeq;
    target.inputWallMs = inputWallMs;
    target.lifecycleGeneration = lifecycleGenerationValue;
    target.coalescedCount = targetCount + 1;
    target.fullRebuildCount = fullCount;
    target.fullRebuild = full;
    target.fullRebuildStart = full
      ? (Number.isSafeInteger(fullStart) ? fullStart : Math.min(targetStart, incomingStart))
      : null;
    target.rebuildGeneration = Math.max(
      Number.isSafeInteger(target.rebuildGeneration) ? target.rebuildGeneration : 0,
      Number.isSafeInteger(rebuildGeneration) ? rebuildGeneration : 0,
    );
    // A rebuild supersedes older journal rows still represented by this tail.
    target.journalStart = full
      ? (Number.isSafeInteger(fullStart) ? fullStart : Math.min(targetStart, incomingStart))
      : Math.min(targetStart, incomingStart);
    target.journalEnd = Math.max(targetEnd, incomingEnd);
  }

  function publishCompletedTick(slot, nextInputSequence, journalStart, journalEnd) {
    completedSequence++;
    inputSequence = nextInputSequence;
    const tick = Number.isSafeInteger(state.tick) ? state.tick : 0;
    const simTime = Number.isFinite(state.simTime) ? state.simTime : 0;
    if (!slot) {
      // Registry work and its journal writes have already committed.  The
      // overflow path stores metadata only; presentation will consume the
      // journal rows by this retained range and render the newest scalar state.
      if (!completedOverflow) {
        completedOverflow = createCompletedTickRecord();
        writeCompletedTickFields(
          completedOverflow,
          completedSequence,
          tick,
          simTime,
          inputSequence,
          pendingInputCommandSeq,
          pendingInputWallMs,
          lifecycleGeneration,
          journalStart,
          journalEnd,
        );
      } else {
        mergeCompletedTickValues(
          completedOverflow,
          completedSequence,
          tick,
          simTime,
          inputSequence,
          pendingInputCommandSeq,
          pendingInputWallMs,
          lifecycleGeneration,
          journalStart,
          journalEnd,
        );
      }
      completedTickCoalescingEvents++;
      completedTickCoalescedCount++;
      overflowCount = completedTickCoalescingEvents;
      committedJournalSequence = journalEnd;
      return;
    }
    writeCompletedTickFields(
      slot,
      completedSequence,
      tick,
      simTime,
      inputSequence,
      pendingInputCommandSeq,
      pendingInputWallMs,
      lifecycleGeneration,
      journalStart,
      journalEnd,
    );
    completedWrite = (completedWrite + 1) % completedTickCapacity;
    completedCount++;
    committedJournalSequence = journalEnd;
  }

  function stepSimulation(dt) {
    assertOpen();
    if (localCombat?.continueAdmissionHeld()) return false;
    if (localCombat && !shouldSkipFullTickSystems(state) && !localPhysics.canStepAuthoritativeWorld(state)) {
      localBlockedPhysics++;
      return false;
    }
    const commandSnapshots = inputCommandSnapshots;
    // Reserve the input publication before advancing authoritative state.  A
    // full completion ring is handled by the bounded metadata tail in
    // publishCompletedTick; the authoritative tick must continue advancing so
    // a blocked presenter cannot close the game.
    const slot = reserveCompletedTick();
    const nextInputSequence = inputSequence + 1;
    const currentTick = Number.isSafeInteger(state.tick) && state.tick >= 0
      ? state.tick
      : completedSequence;
    const targetTick = currentTick + 1;
    commandSnapshots.reserve(nextInputSequence, targetTick, lifecycleGeneration);
    inputTickBoundary.sequence = nextInputSequence;
    inputTickBoundary.targetTick = targetTick;
    inputTickBoundary.publishedSequence = 0;
    // The cursor advances only when a completed tick commits. Records published between fixed ticks
    // therefore belong to the next completion instead of disappearing behind a tick-start sample.
    const journalStart = committedJournalSequence;

    localCombat?.beginStep();
    try {
      const stepKind = registry.step(dt, inputTickBoundary);
      if (stepKind === 'gameplay' && localCombat && !localPhysics.hasCompletedAuthoritativeStep(state, state.tick)) {
        throw new Error(`Native physics did not complete gameplay step ${state.tick}`);
      }
      state.simCatchupIndex = (state.simCatchupIndex | 0) + 1;
      assertOpen();
      if (inputTickBoundary.publishedSequence !== nextInputSequence) {
        inputBoundaryErrorCount++;
        throw new Error(`InputCommandSnapshot ${nextInputSequence} was not published`);
      }
      const observerError = commandSnapshots.consume(
        nextInputSequence,
        onInputCommandSnapshot,
      );
      assertOpen();
      inputSequence = nextInputSequence;
      publishCompletedTick(slot, nextInputSequence, journalStart, journalSequence());
      if (stepKind === 'gameplay' && localCombat) {
        localCombat.publish(localInput?.commitFlightActions?.(state.tick) ?? 0);
      }
      const actionReceipts = localInput?.takeFlightActionReceipts?.();
      if (actionReceipts) {
        localActionReceipts.push(...actionReceipts);
        if (localActionReceipts.length > 128) localActionReceipts.splice(0, localActionReceipts.length - 128);
      }
      if (observerError) {
        inputObserverErrorCount++;
        lastInputObserverError = observerError instanceof Error
          ? observerError.message
          : String(observerError);
      }
    } catch (error) {
      if (commandSnapshots.cancel(nextInputSequence)) inputSnapshotCancelCount++;
      // registry.step may have mutated authoritative state before throwing. The accumulator is
      // intentionally not committed on this path, so close the runner before rethrowing to make
      // that uncommitted phase permanently non-retryable. The original error remains the caller's
      // diagnostic; close() retains the existing queue/cancellation diagnostics.
      if (!closed) {
        registry.get?.('save')?.quarantineAuthority?.();
        closeCauseMessage = error && typeof error.message === 'string'
          ? error.message.slice(0, 240)
          : String(error).slice(0, 240);
        const stackLines = error && typeof error.stack === 'string'
          ? error.stack.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('at '))
          : null;
        closeCauseSite = stackLines && stackLines.length
          ? stackLines.slice(0, 4).join(' | ').slice(0, 480)
          : null;
        try {
          close();
        } catch (_) {
          // close() quarantines the runner before reporting residual cleanup work. Preserve the
          // authoritative failure above; getDiagnostics() retains the close failure counters.
        }
      }
      throw error;
    } finally {
      localCombat?.endStep();
    }
  }

  function prepareWithoutAdvance() {
    assertOpen();
    advanceResult.steps = 0;
    advanceResult.shedBacklog = false;
    advanceResult.shedSteps = 0;
    advanceResult.accumulator = Number.isFinite(state.accumulator)
      ? Math.max(0, state.accumulator)
      : 0;
    return advanceResult;
  }

  function close() {
    if (closeComplete) return false;
    closeAttemptCount++;
    if (!closed) {
      closed = true;
      unregisterImpulseObserver();
      localCombat?.close();
      impulseObserver.dispose();
      closeCount++;
      const pendingLogical = completedCount
        + (completedOverflow ? completedRecordCount(completedOverflow) : 0);
      completedTicksPendingAtClose = pendingLogical;
      completedTicksDiscardedOnClose += pendingLogical;
      completedRead = 0;
      completedWrite = 0;
      completedCount = 0;
      completedOverflow = null;
      completedTicks.length = 0;
      const initialPending = inputCommandSnapshots?.getPendingCount?.();
      const initialDiagnostics = inputCommandSnapshots?.getDiagnostics?.() || null;
      inputPendingAtClose = Number.isFinite(initialPending)
        ? Math.max(0, Math.floor(initialPending))
        : Math.max(0, Math.floor(Number(initialDiagnostics?.pending) || 0));
      presentationJournal = null;
      inputTickBoundary.sequence = 0;
      inputTickBoundary.targetTick = 0;
      inputTickBoundary.publishedSequence = 0;
    }

    const commandSnapshots = inputCommandSnapshots;
    const before = commandSnapshots?.getDiagnostics?.() || null;
    const currentPending = commandSnapshots?.getPendingCount?.();
    let remaining = Number.isFinite(currentPending)
      ? Math.max(0, Math.floor(currentPending))
      : Math.max(0, Math.floor(Number(before?.pending) || 0));
    let attempts = 0;
    const attemptCap = Math.max(1, Number(commandSnapshots?.capacity) || inputCommandSnapshotCapacity);
    while (remaining > 0 && attempts < attemptCap) {
      const snapshotDiagnostics = commandSnapshots?.getDiagnostics?.() || null;
      const sequence = snapshotDiagnostics?.lastReservedSequence;
      if (!Number.isSafeInteger(sequence)
        || typeof commandSnapshots?.cancel !== 'function'
        || commandSnapshots.cancel(sequence) !== true) {
        inputCancellationFailureCount++;
        break;
      }
      inputSnapshotsCancelledOnClose++;
      attempts++;
      const nextPending = commandSnapshots?.getPendingCount?.();
      remaining = Number.isFinite(nextPending)
        ? Math.max(0, Math.floor(nextPending))
        : Math.max(0, remaining - 1);
    }
    const after = commandSnapshots?.getDiagnostics?.() || before || {};
    const reportedRemaining = commandSnapshots?.getPendingCount?.();
    const diagnosticRemaining = Number(after?.pending);
    inputResidualPending = Number.isFinite(reportedRemaining)
      ? Math.max(0, Math.floor(reportedRemaining))
      : (Number.isFinite(diagnosticRemaining)
        ? Math.max(0, Math.floor(diagnosticRemaining))
        : remaining);
    if (inputResidualPending > 0) {
      closeFailureCount++;
      throw new Error(
        `SimulationRunner close left ${inputResidualPending} input snapshot pending`,
      );
    }
    closedInputCommandSnapshotDiagnostics = {
      ...after,
      closed: true,
      pendingAtClose: inputPendingAtClose,
      pending: 0,
    };
    inputCommandSnapshots = null;
    closeComplete = true;
    return true;
  }

  const impulseObserver = createPlayerTruthImpulseObserver({ getState: () => state, getBus: () => deps.bus,
    getFields: () => registry.get?.('fields') || null });
  const unregisterImpulseObserver = registerLaneRpcHandler('playerTruthImpulseObserver', impulseObserver.rpc);
  return {
    fixedDt,
    maxSteps,
    // Raise the owed time to exactly one tick (never more): the fallback twin of the worker clock's
    // FixedStepClock.pullNextTick, used when a telekinesis edge arrives at almost-freeze pacing.
    pullNextTick() {
      if (!(state.accumulator + 1e-12 < fixedDt)) return 0;
      const added = fixedDt - Math.max(0, Number.isFinite(state.accumulator) ? state.accumulator : 0);
      state.accumulator = fixedDt;
      return added;
    },
    advance(frameDt, timeScale = state.timeScale, perCallStepCap = maxSteps) {
      assertOpen();
      const requestedStepCap = Number.isFinite(perCallStepCap)
        ? Math.floor(perCallStepCap)
        : maxSteps;
      const effectiveStepCap = Math.max(1, Math.min(maxSteps, requestedStepCap));
      lastAdvanceStepCap = effectiveStepCap;
      if (effectiveStepCap < maxSteps) recoveryCappedAdvanceCount++;
      state.simCatchupIndex = 0;
      const continueHeld = localCombat?.continueAdmissionHeld();
      advanceFixedTimestep(
        continueHeld ? 0 : state.accumulator,
        continueHeld ? 0 : frameDt,
        timeScale,
        stepSimulation,
        advanceResult,
        fixedDt,
        effectiveStepCap,
      );
      advanceResult.stepCap = effectiveStepCap;
      advanceResult.catchupPresentationSkips = Math.max(0, (advanceResult.steps | 0) - 1);
      state.accumulator = advanceResult.accumulator;
      return advanceResult;
    },
    // Lab Step is the only caller of stepOnce(). Replay and advance() never invoke it, so
    // check:sim / check:sim:v3 hashes cannot move.
    stepOnce() {
      assertOpen();
      return stepSimulation(fixedDt) !== false;
    },
    prepareWithoutAdvance,
    interpolationAlpha() {
      assertOpen();
      const accumulator = Number.isFinite(state.accumulator) ? state.accumulator : 0;
      const alpha = accumulator / fixedDt;
      return alpha < 0 ? 0 : (alpha > 1 ? 1 : alpha);
    },
    presentCombatOnDrawnClock() {
      localCombat?.presentOnDrawnClock();
    },
    consumeLatestCompletedTick(out) {
      assertOpen();
      if (!out || typeof out !== 'object') {
        throw new TypeError('consumeLatestCompletedTick requires a caller-owned output object');
      }
      localCombat?.refreshBeforeDraw();
      let consumed = 0;
      let physicalConsumed = 0;
      let earliestJournalStart = 0;
      let fullRebuild = false;
      let fullRebuildStart = null;
      let fullRebuildCount = 0;
      let rebuildGeneration = 0;
      const absorb = (completedTick) => {
        const represented = completedRecordCount(completedTick);
        const isFull = completedTick.fullRebuild === true || completedFullCount(completedTick) > 0;
        if (physicalConsumed === 0) earliestJournalStart = completedTick.journalStart;
        copyCompletedTick(out, completedTick);
        if (isFull) {
          fullRebuild = true;
          fullRebuildStart = Number.isSafeInteger(completedTick.fullRebuildStart)
            ? completedTick.fullRebuildStart : completedTick.journalStart;
        }
        fullRebuildCount += completedFullCount(completedTick);
        rebuildGeneration = Math.max(
          rebuildGeneration,
          Number.isSafeInteger(completedTick.rebuildGeneration)
            ? completedTick.rebuildGeneration : 0,
        );
        consumed += represented;
        physicalConsumed++;
      };
      while (completedCount > 0) {
        const completedTick = completedTicks[completedRead];
        absorb(completedTick);
        completedRead = (completedRead + 1) % completedTickCapacity;
        completedCount--;
      }
      if (completedOverflow) {
        absorb(completedOverflow);
        completedOverflow = null;
      }
      if (consumed > 0) {
        // A rebuild supersedes all older rows still represented by the ring.
        // Start the presentation range at that boundary so it never asks the
        // journal for discarded pre-rebuild records.
        out.journalStart = fullRebuild
          ? (Number.isSafeInteger(fullRebuildStart) ? fullRebuildStart : earliestJournalStart)
          : earliestJournalStart;
        if (consumed > 1) out.coalescedCount = consumed;
        else delete out.coalescedCount;
        if (fullRebuild) {
          out.fullRebuild = true;
          out.fullRebuildCount = fullRebuildCount;
          out.fullRebuildStart = Number.isSafeInteger(fullRebuildStart)
            ? fullRebuildStart : out.journalStart;
          out.rebuildGeneration = rebuildGeneration;
        } else {
          delete out.fullRebuild;
          delete out.fullRebuildCount;
          delete out.fullRebuildStart;
          delete out.rebuildGeneration;
        }
      }
      if (consumed > 1) skippedPresentationTicks += consumed - 1;
      consumedTickCount += consumed;
      return consumed;
    },
    alignJournalCursor(sequence) {
      assertOpen();
      if (!Number.isSafeInteger(sequence) || sequence < 0 || sequence > journalSequence()) {
        throw new RangeError(`SimulationRunner journal cursor is invalid (${sequence})`);
      }
      if (completedCount > 0 || completedOverflow) {
        throw new Error('SimulationRunner cannot align the journal cursor with pending completed ticks');
      }
      committedJournalSequence = sequence;
      journalCursorAlignmentCount++;
      return committedJournalSequence;
    },
    setLifecycleGeneration(value) {
      assertOpen();
      if (Number.isSafeInteger(value) && value >= 0 && value !== lifecycleGeneration) {
        lifecycleGeneration = value;
        localInput?.setFlightActionContext?.(value);
      }
    },
    close,
    isClosed: () => closed,
    getLifecycleGeneration: () => lifecycleGeneration,
    getPendingCompletedTickCount: () => completedCount
      + (completedOverflow ? completedRecordCount(completedOverflow) : 0),
    getDiagnostics() {
      return {
        closed,
        localBlockedPhysics,
        flightActionReceipts: localActionReceipts.slice(),
        closeComplete,
        closeCount,
        closeAttemptCount,
        closeFailureCount,
        closeCauseMessage,
        closeCauseSite,
        combatDrawPackets: localCombat?.diagnostics() ?? null,
        completedTicksPendingAtClose,
        completedTicksDiscardedOnClose,
        inputPendingAtClose,
        inputResidualPending,
        inputSnapshotsCancelledOnClose,
        inputCancellationFailureCount,
        fixedDt,
        maxSteps,
        completedTickCapacity,
        completedSequence,
        inputSequence,
        inputCommandSnapshotCapacity: inputCommandSnapshots?.capacity
          || inputCommandSnapshotCapacity,
        inputBoundaryCaptureCount,
        inputBoundaryErrorCount,
        inputSnapshotCancelCount,
        inputObserverErrorCount,
        lastInputObserverError,
        inputCommandSnapshots: inputCommandSnapshots?.getDiagnostics?.()
          || closedInputCommandSnapshotDiagnostics,
        pendingCompletedTicks: completedCount
          + (completedOverflow ? completedRecordCount(completedOverflow) : 0),
        completedTickSlotsPending: completedCount,
        completedTickOverflowPending: completedOverflow
          ? completedRecordCount(completedOverflow) : 0,
        completedTickCoalescingEvents,
        completedTickCoalescedCount,
        completedFullRebuildsCoalesced,
        retainedCompletedTickCapacity: completedTicks.length,
        consumedTickCount,
        skippedPresentationTicks,
        overflowCount,
        lifecycleGeneration,
        committedJournalSequence,
        journalCursorAlignmentCount,
        recoveryCappedAdvanceCount,
        lastAdvanceStepCap,
      };
    },
  };
}
