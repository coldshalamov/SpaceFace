// Required visual outcomes are ordered independently of replaceable draw samples.
// The caller captures an owned event snapshot and supplies only accepted commit
// watermarks. The same batch and credit work beside either draw transport.
import { isRequiredWeaponOutcome } from './requiredWeaponOutcomes.js';
import { canRepresentCombatBeam } from './combatBeamFrames.js';
import { HERO_BEAT_EVENT } from '../systems/heroBeat.js';

const validInteger = (value, min = 0) => Number.isSafeInteger(value) && value >= min;

// Damage, projectile-contact and kill receipts carry gameplay facts on the reliable
// lane as well. The committed copy below is only their frame-timed picture: hit flash,
// sparks, hull flash, contact audio and the kill burst.
export const COMMITTED_IMPACT_CUE_EVENTS = new Set(['projectile:hit', 'combat:damage', 'entity:killed']);

/**
 * Worker side. An impact receipt always keeps its reliable copy (credits, XP, contracts). When its
 * frame-timed picture copy was captured, stamp the reliable copy so the main thread paints it once,
 * from the picture lane. When capture failed (the outcome ring is full, the draw lane is off, the
 * receipt is not a required one) the reliable copy stays unstamped and paints as it always did:
 * a late cue beats a lost one, and kill cleanup and music release still run.
 * Returns true only when the reliable copy should be withheld entirely.
 */
export function stampCapturedImpactCue(event, captured) {
  if (!COMMITTED_IMPACT_CUE_EVENTS.has(event?.t)) return captured === true;
  if (captured === true) event.pictureCaptured = true;
  return false;
}

/** Main side: only a reliable copy whose picture copy exists is gameplay-only. */
export function reliableImpactCuePayload(event, payload) {
  return COMMITTED_IMPACT_CUE_EVENTS.has(event?.t) && event.pictureCaptured === true
    && payload && typeof payload === 'object' ? { ...payload, reliableGameplayFact: true } : payload;
}

function copyVector(value) {
  return value && typeof value === 'object' ? { ...value } : value;
}

// The swept segment, bolt and target are immutable at their producer. Only
// the effective packet, hit point and delivered impulse can still be edited.
function copyDamagePacket(packet) {
  const copy = { ...packet, channels: { ...packet.channels } };
  if (packet.statuses) copy.statuses = packet.statuses.map(status => ({ ...status }));
  if (packet.flags) copy.flags = { ...packet.flags };
  if (packet.source) copy.source = { ...packet.source };
  if (packet.impulse) copy.impulse = copyVector(packet.impulse);
  const hit = packet.hit;
  if (hit) copy.hit = {
    ...hit, pos: copyVector(hit.pos), approach: copyVector(hit.approach), normal: copyVector(hit.normal),
  };
  return copy;
}

/**
 * Freeze the volatile parts of a combat contact receipt and remember where the
 * contact sat relative to the victim at the sim tick. Damage uses one pooled
 * top-level record; its nested packet/result objects are fresh per hit. Kill
 * presentation records are immutable and intentionally retain their identity
 * for render-side receipt bookkeeping.
 */
export function snapshotCombatImpactCue(state, kind, payload, projected = null) {
  if (!payload || typeof payload !== 'object') return payload;
  // The worker bridge already copied every enumerable field, including the
  // packet and all coordinates. Local listeners still need their own copy.
  const snapshot = projected ?? {
    ...payload,
    pos: copyVector(payload.pos),
    approach: copyVector(payload.approach),
    normal: copyVector(payload.normal),
    projectileVelocity: copyVector(payload.projectileVelocity),
    targetVelocity: copyVector(payload.targetVelocity),
  };
  const entryPoseExit = (payload.exitPoint ?? payload.receipt?.exitPoint)?.entryPoseExit;
  if (entryPoseExit) snapshot.entryPoseExit = entryPoseExit;
  if (!projected && kind === 'projectile:hit') {
    if (payload.impulse) snapshot.impulse = copyVector(payload.impulse);
    if (payload.damagePacket) snapshot.damagePacket = copyDamagePacket(payload.damagePacket);
    if (payload.packet) snapshot.packet = copyDamagePacket(payload.packet);
  }
  const targetId = payload.targetId ?? payload.id ?? payload.entityId ?? payload.victimId ?? null;
  const target = typeof targetId === 'number' ? state?.entities?.get?.(targetId) : null;
  const generation = payload.targetGeneration ?? payload.occupantGeneration ?? target?.occupantGeneration ?? null;
  if (targetId != null) {
    snapshot.cueTargetId = targetId;
    snapshot.cueTargetGeneration = generation;
  }
  if (target?.pos && Number.isFinite(target.pos.x) && Number.isFinite(target.pos.z)) {
    snapshot.cueTargetX = target.pos.x;
    if (Number.isFinite(target.pos.y) && kind !== 'entity:killed') snapshot.cueTargetY = target.pos.y;
    snapshot.cueTargetZ = target.pos.z;
    snapshot.cueTargetRot = Number.isFinite(target.rot) ? target.rot : 0;
    snapshot.cueTargetRadius = Number.isFinite(target.radius) ? target.radius : null;
    if (snapshot.pos && Number.isFinite(snapshot.pos.x) && Number.isFinite(snapshot.pos.z)) {
      snapshot.cueOffsetX = snapshot.pos.x - target.pos.x;
      snapshot.cueOffsetZ = snapshot.pos.z - target.pos.z;
    }
  }
  return snapshot;
}

function cueTargetId(payload) {
  return payload?.cueTargetId ?? payload?.targetId ?? payload?.id ?? payload?.entityId ?? payload?.victimId ?? null;
}

/**
 * Resolve a due impact cue against the pose the player can see this frame.
 * A represented victim contributes its already-interpolated centre and rotation;
 * the captured contact offset rotates with the hull. A victim known to have left
 * the presented roster suppresses only stale hit/damage paint — the kill cue is
 * itself the death picture and must remain drawable.
 */
export function presentedCombatCuePayload(kind, payload, actors, tick = null) {
  if (!COMMITTED_IMPACT_CUE_EVENTS.has(kind) || !payload || kind === 'entity:killed') return payload;
  const id = cueTargetId(payload);
  if (id == null) return payload;
  const generation = payload.cueTargetGeneration ?? payload.targetGeneration ?? payload.occupantGeneration ?? null;
  // The view names its roster `byId`; the lane's render-facing wrapper names the same map `entities`.
  const actor = (actors?.byId ?? actors?.entities)?.get?.(id) ?? null;
  if (actor) {
    if (validInteger(generation, 1) && actor.occupantGeneration !== generation) return null;
    if (actor.pos && Number.isFinite(actor.pos.x) && Number.isFinite(actor.pos.z)
        && Number.isFinite(payload.cueOffsetX) && Number.isFinite(payload.cueOffsetZ)) {
      const rot = (Number.isFinite(actor.rot) ? actor.rot : 0) - (Number.isFinite(payload.cueTargetRot) ? payload.cueTargetRot : 0);
      const cos = Math.cos(rot);
      const sin = Math.sin(rot);
      const ox = payload.cueOffsetX * cos - payload.cueOffsetZ * sin;
      const oz = payload.cueOffsetX * sin + payload.cueOffsetZ * cos;
      // The impact and the far side move with the same hull. Legacy cues
      // without a captured centre retain any measured world height.
      const hasY = Number.isFinite(actor.pos.y);
      const dy = hasY && Number.isFinite(payload.cueTargetY) ? actor.pos.y - payload.cueTargetY : 0;
      const pos = { ...(payload.pos || {}), x: actor.pos.x + ox, z: actor.pos.z + oz };
      const hitY = pos.y ?? payload.receipt?.point?.y;
      if (Number.isFinite(hitY)) pos.y = hitY + dy;
      else if (hasY && actor.pos.y !== 0) pos.y = actor.pos.y;
      // Measure both offsets at entry. Older cues have only the live exit.
      const exit = payload.exitPoint ?? payload.receipt?.exitPoint;
      let projected = null;
      if (Number.isFinite(exit?.x) && Number.isFinite(exit?.z)) {
        const entry = payload.entryPoseExit ?? exit.entryPoseExit;
        const far = Number.isFinite(entry?.x) && Number.isFinite(entry?.z) ? entry : exit;
        const dx = far.x - payload.cueTargetX, dz = far.z - payload.cueTargetZ;
        const exitPoint = { x: actor.pos.x + dx * cos - dz * sin, z: actor.pos.z + dx * sin + dz * cos };
        const farY = far.y ?? exit.y;
        if (Number.isFinite(farY)) exitPoint.y = farY + dy;
        projected = { exitPoint };
        if (payload.receipt?.exitPoint) projected.receipt = { ...payload.receipt, exitPoint };
      }
      const presented = {
        ...payload,
        ...projected,
        pos,
        presentedTargetX: actor.pos.x,
        presentedTargetZ: actor.pos.z,
        presentedTargetRot: Number.isFinite(actor.rot) ? actor.rot : null,
        presentedCueTick: tick,
      };
      if (hasY) presented.presentedTargetY = actor.pos.y;
      return presented;
    }
    return payload;
  }
  if (actors?.removedAt?.(id, generation)) return null;
  return payload;
}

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
      ...(Number.isFinite(source.pos?.y) ? { sourceY: receipt.sourceY ?? source.pos.y } : {}),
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
      ...(Number.isFinite(target.pos?.y) ? { targetY: receipt.targetY ?? target.pos.y } : {}),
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
    pos: { x: payload.sourceX, z: payload.sourceZ,
      ...(Number.isFinite(payload.sourceY) ? { y: payload.sourceY } : {}) },
    vel: { x: payload.sourceVx, z: payload.sourceVz },
    rot: payload.sourceRotation, radius: payload.sourceRadius,
    data: { enemyTypeId: payload.sourceEnemyTypeId, combatJob: payload.sourceCombatJob },
  };
}

export function isRequiredCombatOutcome(kind, payload, playerId) {
  if (playerId == null || !payload) return false;
  if (kind === HERO_BEAT_EVENT) return true;
  if (COMMITTED_IMPACT_CUE_EVENTS.has(kind)) {
    if (kind === 'entity:killed') return payload.id != null || payload.targetId != null || payload.entityId != null;
    if (kind === 'combat:damage') {
      return (payload.targetId != null || payload.id != null)
        && (payload.applied > 0 || payload.shieldDamage > 0 || payload.armorDamage > 0
          || payload.hullDamage > 0 || payload.brokeShield === true);
    }
    return payload.targetId != null || payload.id != null;
  }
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

function coalescibleImpact(record) {
  return (record?.kind === 'combat:damage' || record?.kind === 'projectile:hit')
    && cueTargetId(record.payload) != null && record.coalescedInto == null;
}

function sameImpactTarget(a, b) {
  return a.kind === b.kind && cueTargetId(a.payload) === cueTargetId(b.payload)
    && (a.payload.cueTargetGeneration ?? a.payload.targetGeneration ?? null)
      === (b.payload.cueTargetGeneration ?? b.payload.targetGeneration ?? null);
}

function weightedPair(a, b, aWeight, bWeight) {
  return Number.isFinite(a) && Number.isFinite(b)
    ? (a * aWeight + b * bWeight) / (aWeight + bWeight)
    : (Number.isFinite(a) ? a : b);
}

function mergeImpactPayload(base, extra) {
  const target = base.payload;
  const addition = extra.payload;
  const baseCount = validInteger(target.coalescedCount, 1) ? target.coalescedCount : 1;
  const additionCount = validInteger(addition.coalescedCount, 1) ? addition.coalescedCount : 1;
  const total = baseCount + additionCount;
  for (const key of ['amount', 'rawTotal', 'applied', 'shieldDamage', 'armorDamage', 'hullDamage', 'subsystemDamage', 'damage']) {
    if (Number.isFinite(target[key]) || Number.isFinite(addition[key])) {
      target[key] = (Number.isFinite(target[key]) ? target[key] : 0) + (Number.isFinite(addition[key]) ? addition[key] : 0);
    }
  }
  for (const key of ['pos', 'cueOffset']) {
    if (key === 'pos' && target.pos && addition.pos) {
      target.pos = {
        ...(target.pos || {}),
        x: weightedPair(target.pos.x, addition.pos.x, baseCount, additionCount),
        z: weightedPair(target.pos.z, addition.pos.z, baseCount, additionCount),
      };
      if (Number.isFinite(target.pos.y) || Number.isFinite(addition.pos.y)) {
        target.pos.y = weightedPair(target.pos.y ?? target.cueTargetY, addition.pos.y ?? addition.cueTargetY,
          baseCount, additionCount);
      }
    } else if (key === 'cueOffset' && Number.isFinite(target.cueOffsetX) && Number.isFinite(addition.cueOffsetX)) {
      target.cueOffsetX = weightedPair(target.cueOffsetX, addition.cueOffsetX, baseCount, additionCount);
      if (Number.isFinite(target.cueTargetY) && Number.isFinite(addition.cueTargetY)) {
        target.cueTargetY = weightedPair(target.cueTargetY, addition.cueTargetY, baseCount, additionCount);
      }
      target.cueOffsetZ = weightedPair(target.cueOffsetZ, addition.cueOffsetZ, baseCount, additionCount);
    }
  }
  if (target.damagePacket && addition.damagePacket
    && target.damagePacket.channels && addition.damagePacket.channels) {
    const channels = { ...target.damagePacket.channels };
    for (const key of Object.keys(addition.damagePacket.channels)) {
      channels[key] = (Number(channels[key]) || 0) + (Number(addition.damagePacket.channels[key]) || 0);
    }
    target.damagePacket = { ...target.damagePacket, channels };
  }
  target.shieldHit = target.shieldHit === true || addition.shieldHit === true;
  target.armorHit = target.armorHit === true || addition.armorHit === true;
  target.hullHit = target.hullHit === true || addition.hullHit === true;
  target.brokeShield = target.brokeShield === true || addition.brokeShield === true;
  target.coalescedCount = total;
  if (addition.after) target.after = addition.after;
}

function presentedTickFromCoverage(coverage) {
  if (Number.isFinite(coverage?.presentedTick)) return Math.floor(coverage.presentedTick + 1e-6);
  if (Number.isFinite(coverage?.presentedTimeS)) return Math.floor(coverage.presentedTimeS * 60 + 1e-5);
  return coverage?.coverageTick;
}

export function createRequiredCombatOutcomeProducer({ capacity = 256 } = {}) {
  checkedCapacity(capacity);
  let epoch = 0;
  let sequence = 0;
  let acknowledged = 0;
  // Head cursors into the staged/retained arrays. `acknowledged` is the same
  // watermark in sequence space; the heads keep the arrays from being spliced
  // (an O(tail) memmove) on every seal/ack. Entries below a head are dead and
  // are dropped in one compaction once the head reaches the tail, or once a
  // full capacity of dead entries has accumulated, so each entry is shifted
  // O(1) times amortized and physical length stays O(capacity).
  let stagedHead = 0;
  let retainedHead = 0;
  let eligibleMemo = null;
  const staged = [];
  const retained = [];
  const stats = { overflow: 0, invalid: 0, stale: 0, superseded: 0 };

  function compactStaged() {
    if (stagedHead === staged.length) {
      staged.length = 0;
      stagedHead = 0;
    } else if (stagedHead >= capacity) {
      staged.splice(0, stagedHead);
      stagedHead = 0;
    }
  }

  function compactRetained() {
    if (retainedHead === retained.length) {
      retained.length = 0;
      retainedHead = 0;
    } else if (retainedHead >= capacity) {
      retained.splice(0, retainedHead);
      retainedHead = 0;
    }
  }

  function reset(nextEpoch) {
    if (!validInteger(nextEpoch, 1) || nextEpoch < epoch) return false;
    if (nextEpoch === epoch) return true;
    stats.superseded += (staged.length - stagedHead) + (retained.length - retainedHead);
    staged.length = 0;
    retained.length = 0;
    stagedHead = 0;
    retainedHead = 0;
    eligibleMemo = null;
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
    const stagedCount = staged.length - stagedHead;
    if (stagedCount + (retained.length - retainedHead) >= capacity
      || sequence + stagedCount >= Number.MAX_SAFE_INTEGER) {
      stats.overflow++;
      return false;
    }
    staged.push({ ...event });
    eligibleMemo = null;
    return true;
  }

  function eligibleCount(coverage) {
    if (!validCoverage(coverage) || coverage.epoch !== epoch) return 0;
    // sequenceForCoverage() and seal() are routinely both asked about the same
    // coverage in one turn. Re-walking the eligible prefix for the second ask
    // rescans work the first ask just did, so memoize the prefix end for this
    // (epoch, head, coverageTick). capture()/seal() invalidate by moving the
    // head or clearing the memo, and a different coverageTick misses the key.
    if (eligibleMemo && eligibleMemo.epoch === epoch && eligibleMemo.head === stagedHead
      && eligibleMemo.tick === coverage.coverageTick) {
      return eligibleMemo.end - stagedHead;
    }
    let end = stagedHead;
    while (end < staged.length && staged[end].tick <= coverage.coverageTick) end++;
    eligibleMemo = { epoch, head: stagedHead, tick: coverage.coverageTick, end };
    return end - stagedHead;
  }

  function seal(coverage) {
    const count = eligibleCount(coverage);
    for (let index = 0; index < count; index++) {
      // capture() already made the one private shallow copy of the caller's
      // envelope. Stamp that copy as it moves staged -> retained; never stamp
      // the caller's event, and leave nested payloads (e.g. a beam endpoint
      // vector retained until commit) exactly as shared as they were.
      const record = staged[stagedHead + index];
      record.sequence = ++sequence;
      record.gameplayCommit = coverage.gameplayCommit;
      retained.push(record);
    }
    if (count) {
      stagedHead += count;
      eligibleMemo = null;
      compactStaged();
    }
    return count;
  }

  function pending(after = acknowledged) {
    // Sealed records have consecutive sequence numbers. A fresh send needs
    // only the unposted suffix; a credit retry includes the full live range.
    const start = retainedHead + Math.max(0, after - acknowledged);
    return retained.length > start ? { epoch, records: retained.slice(start) } : null;
  }

  function ack(credit) {
    if (credit?.epoch !== epoch || !validInteger(credit.sequence) || credit.sequence > sequence) {
      stats.stale++;
      return false;
    }
    if (credit.sequence > acknowledged) {
      // Advance the head only: `sequence - acknowledged` was the logical
      // retained count, so the head lands exactly on the still-pending suffix.
      // A rejected/stale credit never reaches here, and a repeated credit is
      // a no-op, exactly as the splice version behaved.
      retainedHead += credit.sequence - acknowledged;
      acknowledged = credit.sequence;
      compactRetained();
    }
    return true;
  }

  return {
    reset, capture, seal, pending, ack,
    sequenceForCoverage: (coverage) => sequence + eligibleCount(coverage),
    getStats: () => ({
      ...stats, epoch, sequence, acknowledged,
      staged: staged.length - stagedHead, retained: retained.length - retainedHead,
    }),
  };
}

/**
 * True for a cue that belongs to the player's own ship and shots. Those are drawn on the lead
 * clock (where the player's ship is), so their cues are released by it: the muzzle flash with the
 * bolt leaving the gun, the hit flash the frame that bolt arrives. A kill rides it too: the dead
 * body leaves the scene with the newest commit, not on the delayed pose clock, and the burst
 * must not trail the body it replaces.
 */
export function combatCueRidesLeadClock(kind, payload, playerId) {
  if (kind === 'entity:killed' || kind === HERO_BEAT_EVENT) return true;
  if (playerId == null || !payload) return false;
  if (kind === 'combat:fire' || kind === 'combat:beamStop' || kind === 'projectile:hit') {
    return payload.ownerId === playerId;
  }
  if (kind === 'combat:damage') return payload.attackerId === playerId;
  return kind.startsWith('tether:') || kind.startsWith('massline:');
}

/**
 * `ridesLeadClock(record)` chooses the clock that releases a record: the lead tick (the player's
 * own ship) or the presented tick (everyone else). `onAccept(record)` sees each record once, when
 * it arrives and before it is due.
 */
export function createRequiredCombatOutcomeConsumer({ capacity = 256, dispatch, ridesLeadClock = null, onAccept = null } = {}) {
  checkedCapacity(capacity);
  if (typeof dispatch !== 'function') throw new TypeError('Required outcome dispatch must be a function');
  let epoch = 0;
  let sequence = 0;
  // Received contiguous prefix. Dispatch and acknowledgements still follow
  // the presented clock. A retry may fill a gap after a higher sequence arrives.
  let acceptedSeq = 0;
  let coverageTick = -1;
  let gameplayCommit = 0;
  let coveredSequence = 0;
  let presentedTick = -1;
  let leadTick = -1;
  let presentedTimeS = NaN;
  let draining = false;
  const waiting = new Map();
  // Coalescible impacts grouped by cue target, maintained as records arrive
  // and leave instead of rebuilding an index by scanning every waiting record
  // on each drain. Membership here is unfiltered (due/coverage/played are
  // merge-time checks in coalesce()); a record leaves its group at the same
  // points it leaves `waiting`.
  const impactGroups = new Map();
  // First sequence the lead-clock pass has not yet classified. Entries below
  // it were present and lead-skipped (not lead, already played, or already
  // coalesced into an earlier record); all three facts are immutable after
  // accept, so later drains resume here instead of re-walking the prefix.
  // The break record itself (gap / commit / tick / dispatch failure) is
  // re-examined, and the main cursor remains the lower bound.
  let leadScanCursor = 0;
  // Resume point for the doctrine start/end lookahead, keyed to the start
  // record's sequence: entries below `next` were present, eligible, and not
  // the matching end, which cannot change while the start still heads the
  // queue. Cleared by reset and whenever the lookahead completes.
  let doctrineScan = null;
  const stats = { overflow: 0, invalid: 0, stale: 0, superseded: 0, dispatchDeferrals: 0, dispatchFailures: 0 };

  function removeFromImpactGroup(record) {
    const id = cueTargetId(record.payload);
    const group = impactGroups.get(id);
    if (!group) return;
    const at = group.records.indexOf(record);
    if (at >= 0) group.records.splice(at, 1);
    if (!group.records.length) impactGroups.delete(id);
  }

  function reset(nextEpoch) {
    if (!validInteger(nextEpoch, 1) || nextEpoch < epoch) return false;
    if (nextEpoch === epoch) return true;
    stats.superseded += waiting.size;
    waiting.clear();
    impactGroups.clear();
    leadScanCursor = 0;
    doctrineScan = null;
    epoch = nextEpoch;
    sequence = 0;
    acceptedSeq = 0;
    coverageTick = -1;
    gameplayCommit = 0;
    coveredSequence = 0;
    presentedTick = -1;
    leadTick = -1;
    presentedTimeS = NaN;
    return true;
  }

  function drain() {
    if (draining) return;
    draining = true;
    try {
      const releaseTick = Math.min(coverageTick, presentedTick);
      const leadReleaseTick = Math.min(coverageTick, Math.max(presentedTick, leadTick));
      const due = (record) => record.tick <= (record.lead === true ? leadReleaseTick : releaseTick);
      // The impact groups are maintained at accept/delete time (see
      // impactGroups), so coalescing touches only the record's own target
      // group. The due/coverage/commit/played predicates the old per-drain
      // index applied at build time are applied here at merge time instead;
      // clocks do not move inside a drain, so the merged set is identical.
      // Ack semantics are unchanged: merging still happens before dispatch,
      // a declined/throwing dispatch leaves the head unacknowledged, and
      // laters already marked coalescedInto are never merged twice.
      const coalesce = (record) => {
        if (waiting.size < 2 || !coalescibleImpact(record)) return;
        const group = impactGroups.get(cueTargetId(record.payload));
        if (!group || !group.records.length) return;
        // Sort this group only when it is used, and only when an out-of-order
        // arrival was tracked during insertion. Sorting the maintained group
        // in place keeps the same sequence order the rebuilt index sorted to.
        if (group.unordered) {
          group.records.sort((a, b) => a.sequence - b.sequence);
          group.unordered = false;
        }
        for (const later of group.records) {
          if (later.sequence <= record.sequence || later.sequence > record.sequence + capacity
            || later.coalescedInto != null || later.lead !== record.lead || !sameImpactTarget(record, later)
            || later.sequence > coveredSequence || later.played === true
            || later.gameplayCommit > gameplayCommit || !due(later)) continue;
          mergeImpactPayload(record, later);
          later.coalescedInto = record.sequence;
        }
      };
      while (true) {
        const record = waiting.get(sequence + 1);
        if (!record || record.gameplayCommit > gameplayCommit || record.sequence > coveredSequence) break;
        if (record.coalescedInto != null || record.played === true) {
          sequence = record.sequence;
          waiting.delete(sequence);
          removeFromImpactGroup(record);
          continue;
        }
        if (!due(record)) break;
        coalesce(record);
        const dispatchEpoch = epoch;
        const start = record.kind === 'ai:telegraph' && isRequiredDoctrineDangerTell(record.payload, record.payload.targetId);
        let superseded = start && coverageTick > record.payload.tick + record.payload.durationTicks;
        if (start && !superseded) {
          // A packet can cover a whole start/end span before either event reaches
          // the paint. Take the complete advertised prefix before playing a start.
          const lookAhead = coveredSequence === Number.MAX_SAFE_INTEGER
            ? waiting.size + sequence : coveredSequence;
          // Resume an aborted scan for this same start record: the verified
          // prefix below `next` held no matching end and cannot gain one
          // (records are deduplicated by sequence and eligibility only grows
          // with coverage), so only the first gap/ineligible entry onward is
          // re-examined. A completed scan clears the resume point.
          let next = doctrineScan?.forSequence === record.sequence
            ? doctrineScan.next : record.sequence + 1;
          for (; next <= lookAhead; next++) {
            const later = waiting.get(next);
            if (!later || later.tick > coverageTick || later.gameplayCommit > gameplayCommit) {
              if (coveredSequence !== Number.MAX_SAFE_INTEGER) {
                doctrineScan = { forSequence: record.sequence, next };
                return;
              }
              break;
            }
            if (later.kind === 'ai:doctrinePhase' && isDoctrineDangerTellEnd(later.payload, record.payload.targetId)
                && doctrineDangerTellEnds(record.payload, later.payload)) {
              superseded = true;
              break;
            }
          }
          doctrineScan = null;
        }
        try {
          // A scene can temporarily be unable to show a covered outcome during recovery.
          // Keep the record and the rest of its prefix queued until dispatch completes.
          if (!superseded && dispatch(record, { epoch, coverageTick, presentedTick, leadTick, presentedTimeS }) === false) {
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
        removeFromImpactGroup(record);
      }
      // The player's own ship is drawn ahead of everyone else, at the lead clock, and so are the
      // cues of their own shots. Those play when the lead reaches them even while an earlier
      // record still waits for the slower presented clock; their order among themselves holds,
      // and the acknowledged prefix only advances once the earlier records have played too.
      if (leadReleaseTick > releaseTick) {
        const last = Math.min(coveredSequence, sequence + capacity);
        const leadEpoch = epoch;
        // Resume after the last break: sequences below the cursor were
        // present and lead-skipped, facts that cannot change this epoch, so
        // only the break record onward is re-examined. A dispatch that reset
        // the epoch already cleared the cursor in reset(); the epoch guard
        // keeps this pass from overwriting that with a stale position.
        let next = Math.max(sequence + 1, leadScanCursor);
        for (; next <= last; next++) {
          const record = waiting.get(next);
          if (!record || record.gameplayCommit > gameplayCommit || record.tick > leadReleaseTick) break;
          if (record.lead !== true || record.played === true || record.coalescedInto != null) continue;
          coalesce(record);
          const dispatchEpoch = epoch;
          try {
            if (dispatch(record, { epoch, coverageTick, presentedTick, leadTick, presentedTimeS }) === false) {
              stats.dispatchDeferrals++;
              break;
            }
          } catch {
            stats.dispatchFailures++;
            break;
          }
          if (dispatchEpoch !== epoch) break;
          record.played = true;
        }
        if (epoch === leadEpoch) leadScanCursor = next;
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
      if (record.sequence > sequence && !waiting.has(record.sequence)) {
        record.lead = ridesLeadClock ? ridesLeadClock(record) === true : false;
        waiting.set(record.sequence, record);
        if (coalescibleImpact(record)) {
          const id = cueTargetId(record.payload);
          const group = impactGroups.get(id);
          if (!group) impactGroups.set(id, { records: [record], unordered: false });
          else {
            // Retries can fill a sequence gap after a newer batch arrived.
            // Track that during insertion instead of sorting now: appends
            // only, so an inverted arrival is exactly an adjacent inversion
            // against the previously inserted record.
            if (group.records.length && group.records[group.records.length - 1].sequence > record.sequence) {
              group.unordered = true;
            }
            group.records.push(record);
          }
        }
        onAccept?.(record);
      }
    }
    while (waiting.has(acceptedSeq + 1)) acceptedSeq++;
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
    presentedTick = Math.min(coverageTick, presentedTickFromCoverage(coverage));
    leadTick = Number.isFinite(coverage.leadTick)
      ? Math.max(presentedTick, Math.min(coverageTick, Math.floor(coverage.leadTick + 1e-6))) : presentedTick;
    presentedTimeS = Number.isFinite(coverage.presentedTimeS) ? coverage.presentedTimeS : NaN;
    drain();
    return true;
  }

  return {
    reset, accept, cover,
    acknowledgement: () => sequence ? { epoch, sequence } : null,
    acceptedSequence: () => acceptedSeq,
    hasPrefix: (wantedEpoch, required) => wantedEpoch === epoch && required <= acceptedSeq,
    getStats: () => ({ ...stats, epoch, sequence, acceptedSequence: acceptedSeq, waiting: waiting.size }),
  };
}
