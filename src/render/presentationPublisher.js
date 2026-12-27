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

const pendingNow = () => globalThis.performance?.now?.() ?? Date.now();

// Advance even on a spent frame, but never start a second slice of the
// same walk. A parked collector and apply take turns owning the sample.
function advanceFallback(iter) {
  const start = pendingNow();
  let step;
  do {
    step = iter.next();
  } while (!step.done && pacedFrameSpend() < PACED_FRAME_BUDGET_MS && pendingNow() - start < 4);
  notePacedFrameSpend(pendingNow() - start);
  return step;
}

function discardWalk(iter) {
  try { iter?.return?.(); } catch (_) { /* superseded by a new publication */ }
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
 * rebuild and refreshes from GameState, in bounded steps during loading or atomically in flight.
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
  // Recovery during loading can span presents. A collector that completes
  // on an unchanged tick holds its rows until the next refresh. Once the
  // apply starts it owns those rows until it completes or is superseded.
  let pendingCollectIter = null;
  let pendingCollectSample = null;
  let pendingApplyIter = null;
  let pendingClearIter = null;
  let pendingVisit = null;

  function discardPending() {
    discardWalk(pendingCollectIter);
    discardWalk(pendingApplyIter);
    discardWalk(pendingClearIter);
    discardWalk(pendingVisit?.iter);
    pendingCollectIter = pendingCollectSample = pendingApplyIter = pendingClearIter = pendingVisit = null;
  }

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
    // Flight must replace any loading prefix with one complete, current sample.
    if (atomic) discardPending();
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
    const refresh = atomic || !initialized || !presentationFrame || completedTickCount > 0
      || lifecycleGeneration !== lastFallbackLifecycleGeneration;
    // Prefer the journal's own complete sample, then its accumulating prefix.
    // Neither can replace the rows of an apply already in progress.
    let sample = null;
    let prefix = false;
    if (refresh && !pendingApplyIter) {
      if (atomic) {
        sample = collectJournalPresentationEntities(state);
      } else if (Array.isArray(presentationFrame?.rebuildCollectedEntities)) {
        sample = presentationFrame.rebuildCollectedEntities;
      } else if (Array.isArray(presentationFrame?.rebuildCollectPrefix)) {
        sample = presentationFrame.rebuildCollectPrefix;
        prefix = true;
      }
      if (sample) {
        discardWalk(pendingCollectIter);
        pendingCollectIter = pendingCollectSample = null;
      } else if (!pendingCollectIter && !pendingCollectSample) {
        pendingCollectIter = collectJournalPresentationEntitiesChunked(state, [], 32);
      }
    }
    // Resume a private collect even on unchanged ticks so it cannot stall.
    if (pendingCollectIter) {
      const step = advanceFallback(pendingCollectIter);
      if (step.done) {
        pendingCollectSample = step.value;
        pendingCollectIter = null;
      }
    }

    if (!refresh) {
      diagnostics.fallbackReusedFrames++;
    } else if (!pendingCollectIter) {
      if (!pendingApplyIter) {
        sample ??= pendingCollectSample;
        pendingCollectSample = null;
        // Rows outside a partial sample keep their poses. Only confirmed
        // destroys are suppressed until the full set can retire missing ids.
        const updateOptions = prefix ? {
          retire: false,
          hiddenIds: presentationFrame.rebuildSuppressedDestroyIds || null,
        } : undefined;
        if (!atomic && typeof world.updateFromEntitiesSteps === 'function') {
          pendingApplyIter = world.updateFromEntitiesSteps(sample, null, updateOptions);
        } else if (typeof world.updateFromEntities === 'function') {
          world.updateFromEntities(sample, null, updateOptions);
        } else {
          world.rebuildFromEntities(sample);
          result.remapped = true;
        }
      }
      if (pendingApplyIter && advanceFallback(pendingApplyIter).done) pendingApplyIter = null;
      lastFallbackLifecycleGeneration = lifecycleGeneration;
      diagnostics.fallbackRebuilds++;
      result.rebuilt = true;
      result.refreshed = atomic;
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

  function applyRecord(record, rebuiltIds = null, poseOwned = false) {
    const entity = record.kind === PRESENTATION_JOURNAL_KINDS.DESTROY
      ? null : entityForId(state, record.entityId);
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
          world.rebuildRecord(record, entity, poseOwned);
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
        world.applyTransform(record, entity, poseOwned);
        diagnostics.transformRecords++;
        break;
      case PRESENTATION_JOURNAL_KINDS.VISUAL:
        world.applyVisual(record, entity, poseOwned);
        diagnostics.visualRecords++;
        break;
      default:
        throw new Error(`unknown presentation journal kind: ${record.kind}`);
    }
  }

  // The reader may yield only during loading. Use one cursor for both
  // the initial slice and later presents, reporting just this slice's work.
  function applyPaced(record) {
    applyRecord(record, pendingVisit.rebuiltIds, pendingVisit.poseOwned);
    pendingVisit.last = record.sequence;
    result.applied++;
    diagnostics.appliedRecords++;
  }

  function drainVisit(atomic) {
    const start = atomic ? 0 : pendingNow();
    const visit = pendingVisit;
    do {
      if (visit.iter.next().done) {
        pendingVisit = null;
        diagnostics.lastError = null;
        break;
      }
    } while (atomic || pendingNow() - start < 4);
    diagnostics.lastAppliedSequence = lastAppliedSequence = pendingVisit ? visit.last : visit.end;
    initialized = true;
    return !pendingVisit;
  }

  function consume(presentationFrame = null, consumeOptions = null) {
    // A live pose pack and its journal acknowledgement describe one completed
    // publication. Admission pacing may span frames; these mutable poses cannot.
    const atomic = consumeOptions?.atomic === true;
    const poseOwned = consumeOptions?.tableOwnsPose === true;
    diagnostics.consumeCount++;
    const journal = presentationFrame && presentationFrame.journal || defaultJournal;
    const frameStart = presentationFrame
      ? presentationFrame.journalStart
      : lastAppliedSequence;
    const frameEnd = presentationFrame
      ? presentationFrame.journalEnd
      : journal?.getWriteSequence?.() || lastAppliedSequence;
    resetResult(frameStart, frameEnd);

    if (!journal) {
      if (!initialized) {
        world.rebuildFromEntities(collectJournalPresentationEntities(state));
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
      // Discard stale private samples as well as partially applied rows.
      discardPending();
      const player = atomic && consumeOptions.retainPlayerPose === true
        ? entityForId(state, state.playerId) : null;
      if (frameEnd > frameStart && player && world.canRetainOccupant?.(player)) {
        retainedPlayer = world.handleForEntityId(player.id);
        rebuiltIds = new Set();
      } else {
        pendingClearIter = typeof world.clearSteps === 'function'
          ? world.clearSteps() : null;
        if (!pendingClearIter) world.clear();
      }
      lastAppliedSequence = frameStart;
      rebuildGeneration = nextRebuildGeneration;
      diagnostics.rebuildGeneration = rebuildGeneration;
      diagnostics.fullRebuilds++;
      result.rebuilt = true;
      result.remapped = true;
      initialized = true;
    }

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
      try {
        if (!drainVisit(atomic)) return result;
      } catch (error) {
        pendingVisit = null;
        diagnostics.applyFailures++;
        return fallbackFromState(journal, `presentation-apply-failed:${error?.message || error}`, frameEnd, presentationFrame, atomic);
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
      // Live flight requires a complete picture. Take the journal's synchronous
      // single-packet path without a generator, segment copy or per-visit closure.
      if (typeof journal.visitRangeSteps === 'function'
          && (!journal.visitRange || (!atomic && frameEnd - start >= 256))) {
        pendingVisit = { end: frameEnd, last: start, rebuiltIds, poseOwned,
          iter: journal.visitRangeSteps(start, frameEnd, scratch, applyPaced) };
        if (!drainVisit(atomic)) return result;
      } else {
        const applied = journal.visitRange(start, frameEnd, scratch,
          record => applyRecord(record, rebuiltIds, poseOwned));
        result.applied += applied;
        diagnostics.appliedRecords += applied;
        diagnostics.lastAppliedSequence = lastAppliedSequence = frameEnd;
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
      pendingVisit = null;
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
