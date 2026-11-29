// Required visual outcomes are ordered independently of replaceable draw samples.
// The caller captures an owned event snapshot and supplies only accepted commit
// watermarks. The same batch and credit work beside either draw transport.
import { isRequiredWeaponOutcome } from './requiredWeaponOutcomes.js';
import { canRepresentCombatBeam } from './combatBeamFrames.js';

const validInteger = (value, min = 0) => Number.isSafeInteger(value) && value >= min;

export function snapshotDoctrineTell(state, receipt) {
  if (!receipt || typeof receipt !== 'object') return receipt;
  const source = state.entities?.get(receipt.entityId);
  const target = state.entities?.get(receipt.targetId ?? state.playerId);
  const sourceMatches = source && (receipt.sourceGeneration == null
    || receipt.sourceGeneration === source.occupantGeneration);
  const targetMatches = target && (receipt.targetGeneration == null
    || receipt.targetGeneration === target.occupantGeneration);
  return {
    ...receipt,
    sourceGeneration: receipt.sourceGeneration ?? source?.occupantGeneration ?? null,
    targetGeneration: receipt.targetGeneration ?? target?.occupantGeneration ?? null,
    ...(sourceMatches ? {
      sourceX: receipt.sourceX ?? source.pos?.x,
      sourceZ: receipt.sourceZ ?? source.pos?.z,
      sourceRadius: receipt.sourceRadius ?? source.radius,
      ...(receipt.kind === 'detonator_fuse' ? {
        sourceVx: source.vel?.x,
        sourceVz: source.vel?.z,
        sourceRotation: source.rot,
        sourceEnemyTypeId: source.data?.enemyTypeId || source.data?.lootTableId || source.data?.archetypeId,
        sourceCombatJob: source.data?.combatJob,
      } : {}),
    } : {}),
    ...(targetMatches ? {
      targetX: receipt.targetX ?? target.pos?.x,
      targetZ: receipt.targetZ ?? target.pos?.z,
    } : {}),
  };
}

function isExactDoctrineDangerTell(payload, playerId) {
  return playerId != null && payload?.targetId === playerId && payload.doctrineId === 'detonator_run'
    && payload.entityId != null && validInteger(payload.tick)
    && validInteger(payload.sourceGeneration, 1) && validInteger(payload.targetGeneration, 1)
    && Number.isFinite(payload.sourceX) && Number.isFinite(payload.sourceZ)
    && Number.isFinite(payload.targetX) && Number.isFinite(payload.targetZ);
}

export function isRequiredDoctrineDangerTell(payload, playerId) {
  return isExactDoctrineDangerTell(payload, playerId) && payload.kind === 'detonator_fuse'
    && payload.phase === 'fuse_cue' && validInteger(payload.durationTicks, 1);
}

export function isDoctrineDangerTellEnd(payload, playerId) {
  return isExactDoctrineDangerTell(payload, playerId) && payload.phase === 'breakaway';
}

export function doctrineDangerTellEnds(start, end) {
  return start.entityId === end.entityId && start.sourceGeneration === end.sourceGeneration
    && start.targetId === end.targetId && start.targetGeneration === end.targetGeneration
    && start.tick <= end.tick;
}

// The packet view can advance without another event, while compatibility tick
// waits for its held reply. Retain the accepted tick that first released the cue.
export function doctrineTellPresentationTick(state, payload) {
  if (!validInteger(payload?.presentationCoverageTick)) return state?.tick;
  const actors = state?.render?.combatActors;
  return actors?.active && actors.epoch === payload.presentationEpoch && validInteger(actors.coverageTick)
    ? Math.max(payload.presentationCoverageTick, actors.coverageTick)
    : payload.presentationCoverageTick;
}

// Authored start geometry belongs to the event's life, even if the renderer
// has not received that life or the structural slot has already been reused.
export function resolveDoctrineDangerTellSource(state, payload, represented) {
  const exact = (entity) => entity?.alive !== false && entity?.pos
    && entity.occupantGeneration === payload.sourceGeneration;
  if (exact(represented)) return represented;
  const source = state.entities?.get?.(payload.entityId);
  if (exact(source)) return source;
  return {
    id: payload.entityId, occupantGeneration: payload.sourceGeneration,
    pos: { x: payload.sourceX, z: payload.sourceZ },
    vel: { x: payload.sourceVx, z: payload.sourceVz },
    rot: payload.sourceRotation, radius: payload.sourceRadius,
    data: { enemyTypeId: payload.sourceEnemyTypeId, combatJob: payload.sourceCombatJob },
  };
}

export function isRequiredCombatOutcome(kind, payload, playerId) {
  if (playerId == null || !payload) return false;
  if (kind === 'ai:telegraph') return isRequiredDoctrineDangerTell(payload, playerId);
  if (kind === 'ai:doctrinePhase') return isDoctrineDangerTellEnd(payload, playerId);
  if (kind === 'combat:fire' || kind === 'combat:beamStop') {
    return (payload.continuous !== true || canRepresentCombatBeam(payload))
      && isRequiredWeaponOutcome(kind, payload, playerId);
  }
  if (kind === 'tether:attached' || kind === 'tether:broken') {
    return payload.actorId === playerId || payload.ownerId === playerId || payload.controllerId === playerId;
  }
  if (kind === 'massline:throw') return payload.cut?.accepted === true;
  if (kind === 'tether:latched' || kind === 'tether:latchDenied' || kind === 'tether:cut'
      || kind === 'tether:cutDenied' || kind === 'massline:releaseCancelled') {
    return validInteger(payload.lineActionReceipt?.sequence, 1);
  }
  if (kind === 'combat:damage' && payload.origin?.kind === 'massline_whip') {
    return payload.attackerId === playerId && payload.applied > 0
      && validInteger(payload.targetGeneration, 1) && validInteger(payload.impactorGeneration, 1)
      && payload.impactorId != null && payload.impactorId === payload.origin.id;
  }
  // Consequences have passed the authored pair admission and damage owner. A raw
  // contact can carry player provenance while a pile is at rest for many ticks.
  return kind === 'combat:collisionConsequence' && payload.provenance?.actorId === playerId
    && (payload.damageApplied === true || payload.targetKilled === true);
}

function validCoverage(value) {
  return validInteger(value?.epoch, 1) && validInteger(value.coverageTick)
    && validInteger(value.gameplayCommit, 1);
}

function checkedCapacity(capacity) {
  if (!validInteger(capacity, 1)) throw new RangeError('Invalid required outcome capacity');
  return capacity;
}

function validEvent(event) {
  return validInteger(event?.tick) && typeof event.kind === 'string' && event.kind.length > 0
    && event.payload != null;
}

export function createRequiredCombatOutcomeProducer({ capacity = 256 } = {}) {
  checkedCapacity(capacity);
  let epoch = 0;
  let sequence = 0;
  let acknowledged = 0;
  const staged = [];
  const retained = [];
  const stats = { overflow: 0, invalid: 0, stale: 0, superseded: 0 };

  function reset(nextEpoch) {
    if (!validInteger(nextEpoch, 1) || nextEpoch < epoch) return false;
    if (nextEpoch === epoch) return true;
    stats.superseded += staged.length + retained.length;
    staged.length = 0;
    retained.length = 0;
    epoch = nextEpoch;
    sequence = 0;
    acknowledged = 0;
    return true;
  }

  function capture(event) {
    if (!epoch || !validEvent(event)) {
      stats.invalid++;
      return false;
    }
    if (staged.length + retained.length >= capacity || sequence + staged.length >= Number.MAX_SAFE_INTEGER) {
      stats.overflow++;
      return false;
    }
    staged.push({ ...event });
    return true;
  }

  function eligibleCount(coverage) {
    if (!validCoverage(coverage) || coverage.epoch !== epoch) return 0;
    let count = 0;
    while (count < staged.length && staged[count].tick <= coverage.coverageTick) count++;
    return count;
  }

  function seal(coverage) {
    const count = eligibleCount(coverage);
    for (let index = 0; index < count; index++) {
      retained.push({ ...staged[index], sequence: ++sequence, gameplayCommit: coverage.gameplayCommit });
    }
    if (count) staged.splice(0, count);
    return count;
  }

  function pending() {
    return retained.length ? { epoch, records: retained.slice() } : null;
  }

  function ack(credit) {
    if (credit?.epoch !== epoch || !validInteger(credit.sequence) || credit.sequence > sequence) {
      stats.stale++;
      return false;
    }
    if (credit.sequence > acknowledged) {
      retained.splice(0, credit.sequence - acknowledged);
      acknowledged = credit.sequence;
    }
    return true;
  }

  return {
    reset, capture, seal, pending, ack,
    sequenceForCoverage: (coverage) => sequence + eligibleCount(coverage),
    getStats: () => ({ ...stats, epoch, sequence, acknowledged, staged: staged.length, retained: retained.length }),
  };
}

export function createRequiredCombatOutcomeConsumer({ capacity = 256, dispatch } = {}) {
  checkedCapacity(capacity);
  if (typeof dispatch !== 'function') throw new TypeError('Required outcome dispatch must be a function');
  let epoch = 0;
  let sequence = 0;
  let coverageTick = -1;
  let gameplayCommit = 0;
  let coveredSequence = 0;
  let draining = false;
  const waiting = new Map();
  const stats = { overflow: 0, invalid: 0, stale: 0, superseded: 0, dispatchDeferrals: 0, dispatchFailures: 0 };

  function reset(nextEpoch) {
    if (!validInteger(nextEpoch, 1) || nextEpoch < epoch) return false;
    if (nextEpoch === epoch) return true;
    stats.superseded += waiting.size;
    waiting.clear();
    epoch = nextEpoch;
    sequence = 0;
    coverageTick = -1;
    gameplayCommit = 0;
    coveredSequence = 0;
    return true;
  }

  function drain() {
    if (draining) return;
    draining = true;
    try {
      while (true) {
        const record = waiting.get(sequence + 1);
        if (!record || record.tick > coverageTick || record.gameplayCommit > gameplayCommit
          || record.sequence > coveredSequence) break;
        const dispatchEpoch = epoch;
        const start = record.kind === 'ai:telegraph' && isRequiredDoctrineDangerTell(record.payload, record.payload.targetId);
        let superseded = start && coverageTick > record.payload.tick + record.payload.durationTicks;
        if (start && !superseded) {
          // A packet can cover a whole start/end span before either event reaches
          // the paint. Take the complete advertised prefix before playing a start.
          const lookAhead = coveredSequence === Number.MAX_SAFE_INTEGER
            ? waiting.size + sequence : coveredSequence;
          for (let next = record.sequence + 1; next <= lookAhead; next++) {
            const later = waiting.get(next);
            if (!later || later.tick > coverageTick || later.gameplayCommit > gameplayCommit) {
              if (coveredSequence !== Number.MAX_SAFE_INTEGER) return;
              break;
            }
            if (later.kind === 'ai:doctrinePhase' && isDoctrineDangerTellEnd(later.payload, record.payload.targetId)
                && doctrineDangerTellEnds(record.payload, later.payload)) {
              superseded = true;
              break;
            }
          }
        }
        try {
          // A scene can temporarily be unable to show a covered outcome during recovery.
          // Keep the record and the rest of its prefix queued until dispatch completes.
          if (!superseded && dispatch(record, { epoch, coverageTick }) === false) {
            stats.dispatchDeferrals++;
            break;
          }
        } catch {
          stats.dispatchFailures++;
          break;
        }
        if (dispatchEpoch !== epoch) continue;
        sequence = record.sequence;
        waiting.delete(sequence);
      }
    } finally {
      draining = false;
    }
  }

  function accept(batch) {
    if (!validInteger(batch?.epoch, 1) || batch.epoch < epoch) {
      stats.stale++;
      return false;
    }
    if (!Array.isArray(batch.records)) {
      stats.invalid++;
      return false;
    }
    if (batch.records.length > capacity) {
      stats.overflow++;
      return false;
    }
    const newer = batch.epoch > epoch;
    let previous = 0;
    let newRecords = 0;
    for (const record of batch.records) {
      if (!validEvent(record) || !validInteger(record.sequence, previous + 1)
        || !validInteger(record.gameplayCommit, 1)) {
        stats.invalid++;
        return false;
      }
      previous = record.sequence;
      if (newer || (record.sequence > sequence && !waiting.has(record.sequence))) newRecords++;
    }
    if ((newer ? 0 : waiting.size) + newRecords > capacity) {
      stats.overflow++;
      return false;
    }
    if (newer) reset(batch.epoch);
    for (const record of batch.records) {
      if (record.sequence > sequence && !waiting.has(record.sequence)) waiting.set(record.sequence, record);
    }
    drain();
    return true;
  }

  function cover(coverage) {
    if (!validCoverage(coverage) || coverage.epoch < epoch) return false;
    const outcomeSequence = coverage.outcomeSequence ?? Number.MAX_SAFE_INTEGER;
    if (!validInteger(outcomeSequence)) return false;
    if (coverage.epoch > epoch) reset(coverage.epoch);
    if (coverage.coverageTick < coverageTick || coverage.gameplayCommit < gameplayCommit
      || outcomeSequence < coveredSequence) return false;
    coverageTick = coverage.coverageTick;
    gameplayCommit = coverage.gameplayCommit;
    coveredSequence = outcomeSequence;
    drain();
    return true;
  }

  return {
    reset, accept, cover,
    acknowledgement: () => sequence ? { epoch, sequence } : null,
    getStats: () => ({ ...stats, epoch, sequence, waiting: waiting.size }),
  };
}
