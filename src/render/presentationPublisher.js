// Applies the bounded simulation publication journal to a disposable PresentationWorld.
// This consumer never acknowledges or discards journal records; PresentationRunner owns that commit.
import {
  createPresentationJournalRecord,
  PRESENTATION_JOURNAL_KINDS,
} from '../core/presentationJournal.js';
import {
  collectJournalPresentationEntities,
  collectJournalPresentationEntitiesChunked,
  resolveWorldPresentationEntity,
} from '../world/presentationSources.js';
import { notePacedFrameSpend, pacedFrameSpend, PACED_FRAME_BUDGET_MS } from './decodeTasks.js';

function aliveEntities(state) {
  return collectJournalPresentationEntities(state);
}

function entityForId(state, entityId) {
  const entity = resolveWorldPresentationEntity(state, entityId);
  // A journal transform or recovery can arrive after its packet has already
  // mounted. Keep that exact facade for the same live occupant. Switching back
  // to the structural copy here would invalidate its bind on every record.
  const actors = state.render?.combatActors;
  if (actors?.active && entity?.occupantGeneration != null) {
    const actor = actors.entities?.get(entityId);
    if (actor && actor.occupantGeneration === entity.occupantGeneration
        && actors.owns(entityId, actor.occupantGeneration)) return actor;
  }
  return entity;
}

/**
 * Create an idempotent journal consumer. A failed or missing range requests an authoritative journal
 * rebuild and immediately reconstructs a one-frame derived mirror from current GameState.
 */
export function createPresentationPublisher(world, state, options = {}) {
  if (!world || typeof world.allocateRecord !== 'function') {
    throw new TypeError('PresentationPublisher requires a PresentationWorld');
  }

  const defaultJournal = options.journal || null;
  const scratch = createPresentationJournalRecord();
  const result = {
    applied: 0,
    start: 0,
    end: 0,
    rebuilt: false,
    // A journal rebuild can change slot membership even if the player survives.
    // The renderer still has to rebind remapped rows in that case.
    remapped: false,
    retainedPlayerPose: false,
    fallback: false,
    // A complete current-state fallback can repair poses without membership
    // churn or a newer tick. Its consumer must still repack that repaired world.
    refreshed: false,
    valid: true,
    error: null,
    spawnedCount: 0,
  };
  const diagnostics = {
    lastAppliedSequence: 0,
    rebuildGeneration: 0,
    consumeCount: 0,
    appliedRecords: 0,
    spawnRecords: 0,
    destroyRecords: 0,
    transformRecords: 0,
    visualRecords: 0,
    idempotentFrames: 0,
    fullRebuilds: 0,
    fallbackRebuilds: 0,
    fallbackReusedFrames: 0,
    rangeFailures: 0,
    applyFailures: 0,
    lastError: null,
  };

  let lastAppliedSequence = 0;
  let rebuildGeneration = 0;
  let lastFallbackLifecycleGeneration = -2;
  let initialized = false;
  // Parked diff-apply: updateFromEntitiesSteps paces a fallback apply across
  // presents — each consume resumes the walk under its wall bound instead of
  // paying the whole atomic pass once. The delta base is captured at mint so
  // appliedDelta counts the apply's whole span, not just the completing slice.
  let pendingApplyIter = null;
  let pendingApplyDeltaBase = 0;
  // Parked journalFullRebuild legs: the world clear paces first (it retires
  // by captured entity-id, so a destroy apply or slot reuse mid-suspension
  // can't kill a resident minted after the walk started), then the retained
  // journal range applies behind it — both bounded per consume instead of
  // two atomic passes inside the rebuild present.
  let pendingClearIter = null;
  let pendingVisit = null;
  // Parked entity collect feeding a fallback apply — a dense live world used
  // to pay the whole inline scan inside the fallback consume. A completion
  // landing on a gate-reuse frame holds here until the next apply.
  let pendingCollectIter = null;
  let pendingCollectOut = null;
  let pendingCollectSample = null;

  function resetResult(start, end) {
    result.applied = 0;
    result.start = start;
    result.end = end;
    result.rebuilt = false;
    result.remapped = false;
    result.retainedPlayerPose = false;
    result.fallback = false;
    result.refreshed = false;
    result.valid = true;
    result.error = null;
    result.spawnedCount = 0;
    return result;
  }

  function requestRebuild(journal, reason) {
    try { journal?.requestRebuild?.(reason); } catch (_) { /* derived channel only */ }
  }

  function fallbackFromState(journal, reason, end, presentationFrame = null, atomic = false) {
    // A stepped rebuild holds needsRebuild across its suspension — re-requesting it
    // here would clearRetained() under the publish the journal still has in flight
    // and doom every attempt that spans presents. Only re-request when no stepped
    // publish is in progress; foreign invalidations still arrive via record writes.
    if (journal.getRebuildInProgress?.() !== true) requestRebuild(journal, reason);
    if (atomic) {
      // A loading walk captured an older set or a prefix. Flight needs one current
      // whole-state sample before its clock can be stamped on a pose pack.
      for (const iter of [pendingCollectIter, pendingApplyIter, pendingClearIter, pendingVisit?.iter]) {
        if (iter && typeof iter.return === 'function') {
          try { iter.return(); } catch (_) { /* the fresh sample replaces it */ }
        }
      }
      pendingCollectIter = pendingApplyIter = pendingClearIter = pendingVisit = null;
      pendingCollectOut = pendingCollectSample = null;
    }
    // The stepped journal rebuild holds needsRebuild across several presents, and
    // the world the fallback mirrors only moves on a completed sim tick or a
    // lifecycle transition (restore/restart). An unchanged-tick present re-packs
    // the existing world instead of clear + re-allocating every slot — identical
    // contents minus the per-frame whole-set drain inside the suspension window.
    const completedTickCount = presentationFrame
      && Number.isSafeInteger(presentationFrame.completedTickCount)
      ? presentationFrame.completedTickCount : 0;
    const lifecycleGeneration = presentationFrame
      && Number.isSafeInteger(presentationFrame.lifecycleGeneration)
      ? presentationFrame.lifecycleGeneration : -1;
    // A parked collect resumes every consume — gate hits that reuse the
    // existing mirror must not strand it (a live walk frozen behind a
    // completed tick-count gate would hold the fallback sample hostage
    // indefinitely). A completion on a reuse frame holds the sample for the
    // next apply present — same staleness envelope as the minted walk.
    if (pendingCollectIter) {
      const collectStart = typeof performance !== 'undefined'
        && typeof performance.now === 'function' ? performance.now() : Date.now();
      let collectStep = null;
      for (;;) {
        // A spent pass parks mid-walk — the private 4 ms clock is no longer
        // the only meter on these drives. Step first: a parked walk must
        // advance >=1 leg per consume even on a wallet an earlier paced lane
        // emptied — a zero-step check here freezes the mirror for as long as
        // the storm lasts while the renderer keeps presenting.
        collectStep = pendingCollectIter.next();
        if (collectStep.done) break;
        if (pacedFrameSpend() >= PACED_FRAME_BUDGET_MS) break;
        if ((typeof performance !== 'undefined' && typeof performance.now === 'function'
          ? performance.now() : Date.now()) - collectStart >= 4) break;
      }
      notePacedFrameSpend((typeof performance !== 'undefined'
        && typeof performance.now === 'function' ? performance.now() : Date.now()) - collectStart);
      if (collectStep && collectStep.done === true) {
        pendingCollectIter = null;
        pendingCollectSample = pendingCollectOut;
        pendingCollectOut = null;
      }
    }
    if (atomic || !initialized || !presentationFrame || completedTickCount > 0
      || lifecycleGeneration !== lastFallbackLifecycleGeneration) {
      // A stepped journal rebuild mid-publish shares its completed collect on the
      // frame — the same live-GameState sample, collected once. While the collect
      // leg is still pacing its accumulating prefix mirrors instead: retained
      // rows refresh and not-yet-collected ids hold their last pose, strictly
      // fresher than the whole-set sync collect it replaces.
      const sharedCollect = !atomic && Array.isArray(presentationFrame?.rebuildCollectedEntities)
        ? presentationFrame.rebuildCollectedEntities
        : null;
      const collectPrefix = sharedCollect || atomic ? null
        : (Array.isArray(presentationFrame?.rebuildCollectPrefix)
          ? presentationFrame.rebuildCollectPrefix : null);
      let sample = atomic ? aliveEntities(state) : sharedCollect || collectPrefix || null;
      if (!sample) {
        // No fresh collect while a completed sample still waits on its apply —
        // a resume-completed walk that immediately mints another would hold the
        // finished sample (and the parked apply behind it) hostage for a whole
        // extra walk every cycle.
        if (!pendingCollectIter && !pendingCollectSample
          && typeof collectJournalPresentationEntitiesChunked === 'function') {
          pendingCollectOut = [];
          pendingCollectIter = collectJournalPresentationEntitiesChunked(state, pendingCollectOut);
        }
        if (pendingCollectIter) {
          const collectStart = typeof performance !== 'undefined'
            && typeof performance.now === 'function' ? performance.now() : Date.now();
          let collectStep = null;
          for (;;) {
            collectStep = pendingCollectIter.next();
            if (collectStep.done) break;
            if (pacedFrameSpend() >= PACED_FRAME_BUDGET_MS) break;
            if ((typeof performance !== 'undefined' && typeof performance.now === 'function'
              ? performance.now() : Date.now()) - collectStart >= 4) break;
          }
          notePacedFrameSpend((typeof performance !== 'undefined'
            && typeof performance.now === 'function' ? performance.now() : Date.now()) - collectStart);
          if (collectStep && collectStep.done === true) {
            pendingCollectIter = null;
            pendingCollectSample = pendingCollectOut;
            pendingCollectOut = null;
          } else {
            // The collect is still pacing: same in-flight semantics as the
            // parked diff-apply below — the world keeps its last mirror this
            // consume rather than paying the atomic scan.
            lastAppliedSequence = Number.isSafeInteger(end) && end >= 0 ? end : lastAppliedSequence;
            diagnostics.lastAppliedSequence = lastAppliedSequence;
            diagnostics.lastError = reason;
            result.fallback = true;
            result.valid = false;
            result.error = reason;
            result.spawnedCount = 0;
            initialized = true;
            return result;
          }
        }
      }
      if (!sample) sample = pendingCollectSample || aliveEntities(state);
      pendingCollectSample = null;
      // Diff-apply while a stepped rebuild is suspended: clear+realloc used to
      // retire every slot and drop every mesh binding on each tick-advanced
      // present. Rows absent from the collect retire, new ids allocate, and
      // retained rows pay only the changed-row dirty marks. A prefix sample
      // suppresses the retire sweep — partial by construction.
      // A diff-apply is NOT a remap — slot identities survive, so the pose
      // epoch holds and the pack's copy/interp paths keep working across the
      // suspension window.
      if (!atomic && typeof world.updateFromEntitiesSteps === 'function') {
        let applyIter = pendingApplyIter;
        if (!applyIter) {
          const worldDiag = world.diagnostics;
          pendingApplyDeltaBase = worldDiag
            ? (worldDiag.allocations | 0) + (worldDiag.retirements | 0) : 0;
          applyIter = world.updateFromEntitiesSteps(sample, null, collectPrefix
            ? {
              retire: false,
              hiddenIds: presentationFrame.rebuildSuppressedDestroyIds || null,
            }
            : undefined);
        }
        const applyStart = typeof performance !== 'undefined' && typeof performance.now === 'function'
          ? performance.now() : Date.now();
        let applyStep = null;
        for (;;) {
          applyStep = applyIter.next();
          if (applyStep.done) break;
          if (pacedFrameSpend() >= PACED_FRAME_BUDGET_MS) break;
          if ((typeof performance !== 'undefined' && typeof performance.now === 'function'
            ? performance.now() : Date.now()) - applyStart >= 4) break;
        }
        notePacedFrameSpend((typeof performance !== 'undefined'
          && typeof performance.now === 'function' ? performance.now() : Date.now()) - applyStart);
        if (applyStep && applyStep.done === true) {
          pendingApplyIter = null;
          const worldDiag = world.diagnostics;
          result.appliedDelta = worldDiag
            ? Math.max(0, (worldDiag.allocations | 0) + (worldDiag.retirements | 0) - pendingApplyDeltaBase)
            : 1;
        } else {
          pendingApplyIter = applyIter;
          // In-flight: no slot-set verdict yet — skip the rebind mint and the
          // same-tick repack this present (tick-advanced presents still repack
          // via the source-tick clause).
          result.appliedDelta = 0;
        }
      } else if (typeof world.updateFromEntities === 'function') {
        // appliedDelta counts slot-level mutations (allocations + retirements)
        // so the consumer can tell a refreshed-rows apply from a real set
        // change — a zero-delta rebuilt feeds no rebind mint or fence repack.
        const worldDiag = world.diagnostics;
        const appliedBefore = worldDiag
          ? (worldDiag.allocations | 0) + (worldDiag.retirements | 0) : 0;
        world.updateFromEntities(sample, null, collectPrefix
          ? {
            retire: false,
            hiddenIds: presentationFrame.rebuildSuppressedDestroyIds || null,
          }
          : undefined);
        result.appliedDelta = worldDiag
          ? Math.max(0, (worldDiag.allocations | 0) + (worldDiag.retirements | 0) - appliedBefore)
          : 1;
      } else {
        world.rebuildFromEntities(sample);
        result.remapped = true;
        result.appliedDelta = 1;
      }
      lastFallbackLifecycleGeneration = lifecycleGeneration;
      diagnostics.fallbackRebuilds++;
      result.rebuilt = true;
      result.refreshed = atomic;
    } else {
      diagnostics.fallbackReusedFrames++;
    }
    lastAppliedSequence = Number.isSafeInteger(end) && end >= 0 ? end : lastAppliedSequence;
    diagnostics.lastAppliedSequence = lastAppliedSequence;
    diagnostics.lastError = reason;
    result.fallback = true;
    result.valid = false;
    result.error = reason;
    result.spawnedCount = 0;
    initialized = true;
    return result;
  }

  function applyRecord(record, rebuiltIds = null) {
    const entity = entityForId(state, record.entityId);
    if ((record.kind === PRESENTATION_JOURNAL_KINDS.SPAWN || record.kind === PRESENTATION_JOURNAL_KINDS.DESTROY)
      && typeof window !== 'undefined' && window.__SF_LIFE_FORENSICS__) {
      const log = window.__SF_LIFE_FORENSICS__;
      log.push([record.kind, record.entityId, record.generation, record.sequence, record.tick, rebuiltIds ? 1 : 0, Math.round(performance.now())]);
      if (log.length > 6000) log.splice(0, 1000);
    }
    switch (record.kind) {
      case PRESENTATION_JOURNAL_KINDS.SPAWN: {
        const firstInRebuild = rebuiltIds && !rebuiltIds.has(record.entityId);
        if (firstInRebuild) {
          world.rebuildRecord(record, entity);
          rebuiltIds.add(record.entityId);
        } else {
          world.allocateRecord(record, entity);
        }
        result.spawnedCount++;
        diagnostics.spawnRecords++;
        break;
      }
      case PRESENTATION_JOURNAL_KINDS.DESTROY:
        if (!world.retire(record.entityId, record.generation)) {
          throw new Error(`destroy identity mismatch for entity ${record.entityId}`);
        }
        diagnostics.destroyRecords++;
        break;
      case PRESENTATION_JOURNAL_KINDS.TRANSFORM:
        world.applyTransform(record, entity);
        diagnostics.transformRecords++;
        break;
      case PRESENTATION_JOURNAL_KINDS.VISUAL:
        world.applyVisual(record, entity);
        diagnostics.visualRecords++;
        break;
      default:
        throw new Error(`unknown presentation journal kind: ${record.kind}`);
    }
  }

  function consume(presentationFrame = null, consumeOptions = null) {
    // A live pose pack and its journal acknowledgement describe one completed
    // publication. Admission pacing may span frames; these mutable poses cannot.
    const atomic = consumeOptions?.atomic === true;
    diagnostics.consumeCount++;
    const journal = presentationFrame && presentationFrame.journal || defaultJournal;
    const directEnd = journal?.getWriteSequence?.() || lastAppliedSequence;
    const frameStart = presentationFrame
      ? presentationFrame.journalStart
      : lastAppliedSequence;
    const frameEnd = presentationFrame
      ? presentationFrame.journalEnd
      : directEnd;
    resetResult(frameStart, frameEnd);

    if (!journal) {
      if (!initialized) {
        world.rebuildFromEntities(aliveEntities(state));
        initialized = true;
        result.rebuilt = true;
        result.remapped = true;
        result.fallback = true;
        diagnostics.fallbackRebuilds++;
      } else {
        diagnostics.idempotentFrames++;
      }
      return result;
    }

    if (journal.needsRebuild?.() === true || presentationFrame && presentationFrame.journalValid === false) {
      return fallbackFromState(journal, 'presentation-journal-invalid', frameEnd, presentationFrame, atomic);
    }

    if (!Number.isSafeInteger(frameStart) || !Number.isSafeInteger(frameEnd)
      || frameStart < 0 || frameEnd < frameStart) {
      diagnostics.rangeFailures++;
      return fallbackFromState(journal, 'presentation-range-invalid', frameEnd, presentationFrame, atomic);
    }

    const fullRebuild = !!(presentationFrame && presentationFrame.journalFullRebuild);
    const nextRebuildGeneration = fullRebuild
      ? presentationFrame.journalRebuildGeneration >>> 0
      : rebuildGeneration;
    let retainedPlayer = null;
    let rebuiltIds = null;
    if (fullRebuild && nextRebuildGeneration !== rebuildGeneration) {
      const player = atomic && consumeOptions.retainPlayerPose === true
        ? entityForId(state, state.playerId) : null;
      if (frameEnd > frameStart && player && world.canRetainOccupant?.(player)) {
        retainedPlayer = world.handleForEntityId(player.id);
        rebuiltIds = new Set();
        pendingClearIter = null;
      } else {
        pendingClearIter = typeof world.clearSteps === 'function'
          ? world.clearSteps() : null;
        if (!pendingClearIter) world.clear();
      }
      // A clear supersedes any parked diff-apply or apply-range — resuming
      // either would re-alloc the stale feed's rows into the fresh world.
      if (pendingApplyIter && typeof pendingApplyIter.return === 'function') {
        try { pendingApplyIter.return(); } catch (_) { /* discard */ }
      }
      pendingApplyIter = null;
      if (pendingVisit && pendingVisit.iter && typeof pendingVisit.iter.return === 'function') {
        try { pendingVisit.iter.return(); } catch (_) { /* discard */ }
      }
      pendingVisit = null;
      lastAppliedSequence = frameStart;
      rebuildGeneration = nextRebuildGeneration;
      diagnostics.rebuildGeneration = rebuildGeneration;
      diagnostics.fullRebuilds++;
      result.rebuilt = true;
      result.remapped = true;
      initialized = true;
    }

    const pendingNow = () => (typeof performance !== 'undefined'
      && typeof performance.now === 'function' ? performance.now() : Date.now());
    if (pendingClearIter) {
      const clearStart = pendingNow();
      let clearStep = null;
      try {
        for (;;) {
          clearStep = pendingClearIter.next();
          if (clearStep.done || (!atomic && pendingNow() - clearStart >= 4)) break;
        }
      } catch (_) {
        pendingClearIter = null;
        return fallbackFromState(journal, 'presentation-clear-failed', frameEnd, presentationFrame, atomic);
      }
      if (clearStep && clearStep.done === true) {
        pendingClearIter = null;
      } else {
        initialized = true;
        return result;
      }
    }
    if (pendingVisit) {
      const visitStart = pendingNow();
      let visitStep = null;
      try {
        for (;;) {
          visitStep = pendingVisit.iter.next();
          if (visitStep.done || (!atomic && pendingNow() - visitStart >= 4)) break;
        }
      } catch (error) {
        pendingVisit = null;
        diagnostics.applyFailures++;
        const message = error && error.message ? error.message : String(error);
        return fallbackFromState(journal, `presentation-apply-failed:${message}`, frameEnd, presentationFrame, atomic);
      }
      const visitDelta = pendingVisit.applied - pendingVisit.reported;
      pendingVisit.reported = pendingVisit.applied;
      result.applied += visitDelta;
      diagnostics.appliedRecords += visitDelta;
      if (visitStep && visitStep.done === true) {
        lastAppliedSequence = pendingVisit.end;
        diagnostics.lastAppliedSequence = lastAppliedSequence;
        diagnostics.lastError = null;
        pendingVisit = null;
      } else {
        lastAppliedSequence = pendingVisit.lastSeq;
        diagnostics.lastAppliedSequence = lastAppliedSequence;
        initialized = true;
        return result;
      }
    }

    if (frameEnd <= lastAppliedSequence) {
      diagnostics.idempotentFrames++;
      return result;
    }

    if (frameStart > lastAppliedSequence) {
      diagnostics.rangeFailures++;
      return fallbackFromState(journal, 'presentation-range-gap', frameEnd, presentationFrame, atomic);
    }

    const start = Math.max(frameStart, lastAppliedSequence);
    result.start = start;
    if (typeof journal.hasRange === 'function' && !journal.hasRange(start, frameEnd)) {
      diagnostics.rangeFailures++;
      return fallbackFromState(journal, 'presentation-range-not-retained', frameEnd, presentationFrame, atomic);
    }

    try {
      if (typeof journal.visitRangeSteps === 'function') {
        let visitApplied = 0;
        let visitLastSeq = lastAppliedSequence;
        pendingVisit = {
          end: frameEnd,
          reported: 0,
          get applied() { return visitApplied; },
          get lastSeq() { return visitLastSeq; },
          iter: journal.visitRangeSteps(start, frameEnd, scratch, (record) => {
            applyRecord(record, rebuiltIds);
            visitApplied++;
            visitLastSeq = record.sequence;
          }),
        };
        const visitStart = pendingNow();
        let visitStep = null;
        for (;;) {
          visitStep = pendingVisit.iter.next();
          if (visitStep.done || (!atomic && pendingNow() - visitStart >= 4)) break;
        }
        result.applied += pendingVisit.applied;
        pendingVisit.reported = pendingVisit.applied;
        diagnostics.appliedRecords += pendingVisit.applied;
        if (visitStep && visitStep.done === true) {
          lastAppliedSequence = frameEnd;
          diagnostics.lastAppliedSequence = lastAppliedSequence;
          diagnostics.lastError = null;
          pendingVisit = null;
        } else {
          lastAppliedSequence = pendingVisit.lastSeq;
          diagnostics.lastAppliedSequence = lastAppliedSequence;
          initialized = true;
          return result;
        }
      } else {
        result.applied = journal.visitRange(start, frameEnd, scratch, (record) => applyRecord(record, rebuiltIds));
        lastAppliedSequence = frameEnd;
        diagnostics.lastAppliedSequence = lastAppliedSequence;
        diagnostics.appliedRecords += result.applied;
        diagnostics.lastError = null;
      }
      if (rebuiltIds) {
        world.retireUnpublishedRecords(rebuiltIds);
        const current = world.handleForEntityId(retainedPlayer.entityId);
        result.retainedPlayerPose = !!current && current.slot === retainedPlayer.slot
          && current.generation === retainedPlayer.generation;
      }
      initialized = true;
      return result;
    } catch (error) {
      diagnostics.applyFailures++;
      const message = error && error.message ? error.message : String(error);
      return fallbackFromState(journal, `presentation-apply-failed:${message}`, frameEnd, presentationFrame, atomic);
    }
  }

  return {
    consume,
    getLastAppliedSequence: () => lastAppliedSequence,
    getRebuildGeneration: () => rebuildGeneration,
    getDiagnostics: () => diagnostics,
  };
}
