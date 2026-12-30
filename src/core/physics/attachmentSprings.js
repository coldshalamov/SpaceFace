// One spring pass per fixed step. The body owner keeps the live and suspended attachment maps.
import { frameToGlobal } from '../coordinates.js';
import { bodyTranslation, bodyRotation, bodyLinvel, applyBodyImpulse } from '../rapierBodyIO.js';
import { resolvePhysicsBodySpec, consumePhysicsCommand, consumeProjectileContinuation } from '../physicsAuthority.js';
import { stableEntityKeyOf } from '../stableEntityIdentity.js';
import { observeAppliedImpulse, constraintJournal, observeConstraint, observeRelease, journalFor } from '../../combat/stuntEvidence.js';
import { PILOT_ROPE_SPRING, WORK_ROPE_SPRING } from '../../data/ropeSpring.js';
import { flyLevelOnRelease } from './floorLaw.js';
import { wakeSleepingBody } from './sleepPolicy.js';
import {
  SG02_DYNAMIC_BODY_OWNER_SCHEMA_VERSION, SG02_DYNAMIC_BODY_OWNER_DT, recordBelongsToPriorLife,
  effectiveMass, velocityAtPointInto, writeEntityVelFromBody, recordTakesOffCentreImpulse, floorBodyPointAtHeight,
  yawFromQuat, zero3, positive, clamp, finite,
} from './bodyRecord.js';

const CAPTURE_SLACK_S = 0.1;
const MAX_STRETCH_RATIO = 0.45;
const REEL_SAFE_STRETCH_RATIO = 0.43;
const STRETCH_EPSILON = 1e-6;
// THE ROPE IS A ROPE (PQ-137.07, FEEL_CONTRACT bar B7; design/VISION.md "swing around a huge
// asteroid and let go flying"). A spring with an authored K stretches in proportion to the load it
// carries, and a hull swinging at 1.5x cruise on a 100 WU line carries mu * v_t^2 / r of it: with
// K = 140 that stretched the line 10 % on the real path (41 % by the audit's arithmetic), and read
// as a bungee. A rope does not care how hard you swing. Its stiffness rises with the coupled load,
// so the line stays within this fraction of its length under whatever swing it is asked to hold,
// and the authored K remains the floor that shapes the gentle regime and the soft catch.
const LOAD_STRETCH_RATIO = 0.05;
// omega * dt bound for the load-scaled stiffness (semi-implicit Euler at 60 Hz is stable below 2;
// half of one keeps the damping impulse under the body's own momentum as well).
const STABLE_OMEGA_DT = 0.5;
// The stiffest line a load of any mass may keep. Above it, a light one takes only what its step can follow.
const SAFE_K = 640;
// The pilot's line gives back little of a catch. For this long after it comes tight, what it pulls beyond what
// holds the swing counts for this share only, so the load is not slung back into the ship. It still stops the two
// opening, and no harder than that, or engine and line would tug against each other several times a second. The
// give fades out at the end, so the stretch still in the line comes back as a pull and not a jerk. Not while the
// winch turns: that closing speed is wanted, and in Swarm the winch takes it off again itself
// (tetherGameplay._settleCatch).
const CATCH_GIVE_S = 0.7;
const CATCH_GIVE_FADE_S = 0.35;
const CATCH_REBOUND_SHARE = 0.1;
// Most yaw one step of line load may add to what it holds, rad/s.
const LOAD_TURN_STEP = 0.45;
// While the pilot actively reels in (holds G / negative reelDelta), the winch hauls harder so a
// thrusting target can't cancel the pull by matching the spring force. This multiplier is GATED to
// active reel only — it does not affect neutral auto-hold or slingshot capture, so the massline-feel
// golden (which issues no reel command) is unaffected. 1.15 = +15% pull while reeling.
const REEL_BOOST_K_MULT = 1.15;
// When actively reeling, the winch must still shorten the line against a fleeing target. The
// opening-speed guard (safeReelRestLength) and the per-step re-lengthening (reelSlip) exist to keep
// the line from snapping under sudden yanks — but applied indiscriminately they make reel-in
// impossible against any thrust (the bug: "I never get closer"). Below, the reelSlip path only
// re-lengthens when stretch is right at the break edge, so a violently fleeing capital can still
// snap the line (the intended escape) but a normal haul no longer pays out.
const REEL_SLIP_RELENGTH_RATIO = 0.95;
// Twin Bridle is the one paired line with an authored tension rating. Keep a small physical
// overshoot window so the attachment service can observe a strict `>` rating breach and cut the
// line, while preventing the spring from injecting an unbounded impulse into either hull.
const TWIN_BRIDLE_DEF_ID = 'attachment_twin_bridle';
const TWIN_BRIDLE_TENSION_OVERSHOOT = 1.05;
// A player cut spends remaining whip PE. Occupational cleanup and load-breaks do not.
const PLAYER_WHIP_RELEASE_REASONS = new Set(['tether_cut', 'cut']);
const SPRING_TUNES = Object.freeze({
  tether_standard: WORK_ROPE_SPRING,
  attachment_massline: Object.freeze({ K: 170, zeta: 0.90, captureS: 0.30 }),
});

export function linkAttachment(owner, line) {
  owner.attachments.set(line.id, line);
  for (const rec of [line.owner, line.target]) {
    (rec._lines ??= new Set()).add(line);
    wakeSleepingBody(owner, rec);
  }
}

export function unlinkAttachment(owner, line) {
  owner.attachments.delete(line.id);
  for (const rec of [line.owner, line.target]) {
    rec._lines.delete(line);
  }
}

export function createAttachment(bodyOwner, input = {}, targetToAdmit = null) {
  if (!bodyOwner._bodyPlugins.custody.mutationReady(bodyOwner)) return false;
  const attachmentId = String(input.attachmentId || '');
  if (!attachmentId || bodyOwner.attachments.has(attachmentId) || bodyOwner._suspendedAttachments.has(attachmentId)) return false;
  const owner = bodyOwner.records.get(input.ownerId);
  if (!owner || owner.entity.physicsBody === false || input.ownerId === input.targetId) return false;
  let target = bodyOwner.records.get(input.targetId);
  if (targetToAdmit && targetToAdmit.id === input.targetId
      && (!target || recordBelongsToPriorLife(target, targetToAdmit))) {
    // A fracture can rebind to a shard born after this tick's ordinary body sync.
    if (targetToAdmit.alive === false || targetToAdmit.physicsBody === false) return false;
    const spec = resolvePhysicsBodySpec(targetToAdmit);
    target = spec?.radius > 0 ? bodyOwner._syncRecord(targetToAdmit, spec, input.targetId, true) : null;
  }
  if (!target || target.entity.physicsBody === false
    || recordBelongsToPriorLife(owner, owner.entity) || recordBelongsToPriorLife(target, target.entity)) return false;
  const springScratch = createSpringScratch();
  const sourcePos = bodyTranslation(owner.body, springScratch.source);
  const targetPos = bodyTranslation(target.body, springScratch.target);
  const sourceWorld = bodyOwner._globalPointToFrameLocal(input.sourceWorld, sourcePos);
  const targetWorld = bodyOwner._globalPointToFrameLocal(input.targetWorld, targetPos);
  const sourceAnchorLocal = normalizeLocalAnchor(input.sourceAnchorLocal);
  const targetAnchorLocal = normalizeLocalAnchor(input.targetAnchorLocal);
  if (owner.floorBody) sourceWorld.y = sourcePos.y;
  if (target.floorBody) targetWorld.y = targetPos.y;
  const restLength = Number.isFinite(input.restLength) && input.restLength >= 0 ? input.restLength : anchorDistance(sourceWorld, targetWorld);
  const attachment = {
    id: attachmentId,
    defId: String(input.defId || 'unknown'),
    ownerId: owner.entity.id,
    targetId: target.entity.id,
    sourceSocketId: input.sourceSocketId == null ? null : String(input.sourceSocketId),
    targetSocketId: input.targetSocketId == null ? null : String(input.targetSocketId),
    owner,
    target,
    ownerEntity:owner.entity, ownerLife:owner.entity.occupantGeneration,
    targetEntity:target.entity, targetLife:target.entity.occupantGeneration,
    anchorA: sourceAnchorLocal || localAnchorFromWorld(owner, sourceWorld, sourcePos),
    anchorB: targetAnchorLocal || localAnchorFromWorld(target, targetWorld, targetPos),
    restLength,
    break: normalizeBreak(input.break),
    spring: normalizeSpring(input.spring || (input.break && input.break.spring)
      || (pilotHoldsRope(input.defId, owner) ? PILOT_ROPE_SPRING : null), input.defId, input.break),
    forceScale: clamp(finite(input.forceScale, 1), 0, 4),
    reelRevision: Math.max(0, Math.trunc(finite(input.reelRevision))),
    springState: cloneSpringState(input.springState),
    springScratch,
    createdTick: Math.max(0, Math.trunc(finite(input.tick))),
  };
  linkAttachment(bodyOwner, attachment);
  return { id: attachment.id, attachmentId: attachment.id, ownerId: attachment.ownerId, targetId: attachment.targetId };
}

export function setAttachmentReel(bodyOwner, input = {}) {
  if (!bodyOwner._bodyPlugins.custody.mutationReady(bodyOwner)) return false;
  const attachment = findAttachment(bodyOwner, input);
  if (!attachment) return false;
  const requested = positive(input.restLength, attachment.restLength);
  if (requested < attachment.restLength && attachment.springState) attachment.springState.reelSlip = true;
  attachment.restLength = safeReelRestLength(attachment, requested, bodyOwner.fixedDt);
  attachment.reelRevision = Math.max(
    Math.max(0, Math.trunc(finite(attachment.reelRevision))) + 1,
    Math.max(0, Math.trunc(finite(input.reelRevision))),
  );
  return { restLength: attachment.restLength };
}

export function cutAttachment(bodyOwner, input = {}) {
  if (!bodyOwner._bodyPlugins.custody.mutationReady(bodyOwner)) return false;
  const parkedId = String(input.attachmentId || input.physicsHandle?.id || input.physicsHandle || '');
  if (bodyOwner._suspendedAttachments.delete(parkedId)) {
    observeRelease(parkedId,input.tick??bodyOwner.tick,input.reason||'cut');
    return true;
  }
  const attachment = findAttachment(bodyOwner, input);
  if (!attachment) return false;
  const reason = typeof input.reason === 'string' && input.reason ? input.reason : 'cut';
  const loadBreak = !!(attachment.springState && attachment.springState.breakRequested);
  if (usesElasticWhipSpring(attachment.spring)) {
    if (!loadBreak && PLAYER_WHIP_RELEASE_REASONS.has(reason)) {
      const evidenceBefore=journalFor()?bodyLinvel(attachment.target.body):null;
      spendElasticWhipStoredEnergy(attachment);
      if(evidenceBefore)observeAppliedImpulse(attachment.target.entity,evidenceBefore,bodyLinvel(attachment.target.body),
        {actorId:attachment.ownerId,weaponId:attachment.defId,attachmentId:attachment.id},input.tick??bodyOwner.tick,'constraint');
    } else if (attachment.springState) {
      attachment.springState.lastStoredEnergy = 0;
    }
  }
  observeRelease(attachment.id, input.tick ?? bodyOwner.tick, loadBreak ? 'break' : reason);
  unlinkAttachment(bodyOwner, attachment);
  if (bodyOwner._floorLaw) {
    for (const rec of [attachment.target, attachment.owner]) {
      if (rec.floorBody && !rec._lines?.size && !rec.entity.data?.orbitHeld) {
        flyLevelOnRelease(rec, bodyOwner.fixedDt);
      }
    }
  }
  return true;
}

export function getAttachmentTelemetry(bodyOwner, input = {}) {
  const attachment = findAttachment(bodyOwner, input);
  if (!attachment) return null;
  const { source: sourceLocal, target: targetLocal, distance, nx, nz, velocityA, velocityB } = lineGeometry(attachment);
  const ownerVelocity = bodyLinvel(attachment.owner.body, velocityA);
  const targetVelocity = bodyLinvel(attachment.target.body, velocityB);
  const relativeVelocityX = targetVelocity.x - ownerVelocity.x;
  const relativeVelocityZ = targetVelocity.z - ownerVelocity.z;
  const relativeSpeed = relativeVelocityX * nx + relativeVelocityZ * nz;
  const stretch = Math.max(0, distance - attachment.restLength);
  const springState = attachment.springState || cloneSpringState();
  const yank = finite(springState.lastYank || 0, 0);
  const spring = attachment.spring || normalizeSpring(null, attachment.defId, attachment.break);
  const frameCoupler = usesFrameCoupler(spring);
  const damping = frameCoupler ? 0
    : dampingForSpring(spring, reducedMass(attachment.owner, attachment.target));
  // An opening velocity takes up slack before it loads a rope. Only estimate
  // damping on a stretched line. Keep a measured catch even if it ended slack.
  const fallbackTension = frameCoupler || stretch <= STRETCH_EPSILON
    ? 0
    : Math.min(spring.maxForce, stretch * spring.K + damping * Math.max(0, relativeSpeed));
  // Coupler state is initialized at creation, so zero is a measured zero (capture ramp, matched
  // frames, or slack), not a missing sample to replace with a hypothetical full-gain force.
  const telemetryTension = frameCoupler
    ? Math.max(0, springState.lastTension)
    : Math.max(0, springState.lastTension || fallbackTension);
  const telemetryImpulse = frameCoupler
    ? Math.max(0, springState.lastImpulse)
    : Math.max(0, springState.lastImpulse || telemetryTension * bodyOwner.fixedDt);
  const source = frameToGlobal(sourceLocal, bodyOwner._frameOrigin);
  const target = frameToGlobal(targetLocal, bodyOwner._frameOrigin);
  source.y = sourceLocal.y;
  target.y = targetLocal.y;
  return Object.freeze({
    schemaVersion: SG02_DYNAMIC_BODY_OWNER_SCHEMA_VERSION,
    attachmentId: attachment.id,
    restLength: attachment.restLength,
    distance,
    stretch,
    relativeSpeed,
    frameErrorSpeed: frameCoupler ? Math.max(0, relativeSpeed) : 0,
    yank,
    tension: telemetryTension,
    impulse: telemetryImpulse,
    phase: springState.phase || 'slack',
    captureT: Math.max(0, finite(springState.captureT)),
    springK: frameCoupler ? 0 : spring.K,
    springDamping: damping,
    // The stiffness the line actually carried this tick (authored K or the load-scaled value,
    // whichever held), the load-scaled value itself, and the worse of the geometric edge and
    // the load rating. B7's instrument reads these; the HUD reads phase.
    stiffness: frameCoupler ? null : Math.max(0, finite(springState.lastStiffness, spring.K)),
    loadStiffness: frameCoupler ? null : Math.max(0, finite(springState.lastLoadStiffness, 0)),
    overloadRatio: frameCoupler ? null : Math.max(0, finite(springState.lastOverloadRatio, 0)),
    storedEnergy: frameCoupler
      ? 0
      : Math.max(0, finite(springState.lastStoredEnergy, 0.5 * spring.K * stretch * stretch)),
    spentEnergy: frameCoupler
      ? 0
      : Math.max(0, finite(springState.lastSpentEnergy, 0)),
    breakRequested: !!springState.breakRequested,
    springState: Object.freeze(cloneSpringState(springState)),
    sourceWorld: Object.freeze(source),
    targetWorld: Object.freeze(target),
    tick: bodyOwner.tick,
  });
}

function suspendLine(owner, line, entity, preserveSpring) {
  owner._suspendedAttachments.set(line.id, {
    attachment: line, withdrawn: new Set([entity]), preserveSpring,
    owner: line.ownerEntity, ownerLife: line.ownerLife,
    target: line.targetEntity, targetLife: line.targetLife,
  });
}

export function parkRecordAttachments(owner, rec, preserveSpring = false) {
  if (!rec._lines) return;
  for (const line of rec._lines) {
    suspendLine(owner, line, rec.entity, preserveSpring);
    unlinkAttachment(owner, line);
  }
}

// A shape revision keeps the line and all earned spring state. A changed
// endpoint life must go through the same suspended-line checks as withdrawal.
export function rebindReplacedLines(owner, lines, previous, next) {
  for (const line of lines) {
    if (line.owner === previous) line.owner = next;
    if (line.target === previous) line.target = next;
    if (line.owner.entity === line.ownerEntity && line.target.entity === line.targetEntity
        && line.ownerEntity.occupantGeneration === line.ownerLife
        && line.targetEntity.occupantGeneration === line.targetLife) {
      try { linkAttachment(owner, line); continue; }
      catch { /* Preserve the lease for the next successful admission. */ }
    }
    suspendLine(owner, line, next.entity, true);
  }
}

export function resumeSuspendedAttachments(bodyOwner, liveIds, staticLiveIds = null) {
  bodyOwner._retryPendingNativeRebuilds(liveIds, staticLiveIds);
  for (const [id, parked] of bodyOwner._suspendedAttachments) {
    if (parked.owner.alive === false || parked.target.alive === false
      || parked.owner.occupantGeneration !== parked.ownerLife || parked.target.occupantGeneration !== parked.targetLife) continue;
    // Commands queued while absent have no physical recipient and must never replay on return.
    if (parked.owner.physicsBody === false) parked.withdrawn.add(parked.owner);
    if (parked.target.physicsBody === false) parked.withdrawn.add(parked.target);
    for (const entity of parked.withdrawn) {
      consumePhysicsCommand(entity);
      consumeProjectileContinuation(entity);
    }
    const owner = bodyOwner.records.get(parked.owner.id), target = bodyOwner.records.get(parked.target.id);
    if (owner?.entity !== parked.owner || target?.entity !== parked.target
      || parked.owner.physicsBody === false || parked.target.physicsBody === false) continue;
    if (parked.resumeOwner!==owner || parked.resumeTarget!==target) {
      parked.resumeOwner=owner;parked.resumeTarget=target;parked.resumeAttempts=0;
    }
    if (parked.resumeAttempts>=4 || parked.resumeSerial===bodyOwner._syncSerial) continue;
    parked.resumeAttempts++;parked.resumeSerial=bodyOwner._syncSerial;
    const old = parked.attachment;
    if (parked.preserveSpring) {
      old.owner=owner;old.target=target;
      linkAttachment(bodyOwner, old);
      bodyOwner._suspendedAttachments.delete(id);
      continue;
    }
    bodyOwner._suspendedAttachments.delete(id);
    let result;
    try {result = bodyOwner.createAttachment({
      attachmentId: id, defId: old.defId, ownerId: parked.owner.id, targetId: parked.target.id,
      sourceSocketId: old.sourceSocketId, targetSocketId: old.targetSocketId,
      sourceAnchorLocal: old.anchorA, targetAnchorLocal: old.anchorB, restLength: old.restLength,
      break: old.break, spring: old.spring, forceScale: old.forceScale,
      reelRevision: old.reelRevision, tick: old.createdTick,
      // Begin a new capture ramp; pre-withdrawal strain/whip energy is not a queued impulse.
      springState: null,
    });} catch {result=false;}
    if (!result) bodyOwner._suspendedAttachments.set(id, parked);
  }
}

export function restoreAttachmentRecords(bodyOwner, restore) {
  if (!restore?.attachments?.size || !restore.current()) return;
  const stableEntities = stableEntityMapForRestore(bodyOwner.records);
  for (const saved of restore.attachments.values()) {
    const ownerId = resolveRestoredBodyId(saved.ownerId, restore, stableEntities);
    const targetId = resolveRestoredBodyId(saved.targetId, restore, stableEntities);
    if (ownerId == null || targetId == null) continue;
    bodyOwner.createAttachment({ ...saved, ownerId, targetId });
  }
}

function stableEntityMapForRestore(records) {
  const out = new Map();
  for (const rec of records.values()) {
    const entity = rec && rec.entity;
    const key = stableEntityKeyOf(entity);
    if (!key) continue;
    if (out.has(key)) out.set(key, null);
    else out.set(key, entity);
  }
  return out;
}

function resolveRestoredBodyId(savedId, restore, stableEntities) {
  const key = String(savedId);
  let id = restore.remap ? restore.remap.get(key) : null;
  const row = restore.rows && restore.rows.get(key);
  // With a save remap, a line endpoint is the body the remap names (the same proof combat
  // restores its line record through) or a durable world record found by its own key. An
  // endpoint the load did not bring back is not restored: falling back to a raw id or a
  // shared key welded a towed rock's line onto a different rock and slung the ship.
  if (restore.remap) {
    if (id == null && row && typeof row.stableKey === 'string' && row.stableKey.startsWith('world:')) {
      id = stableEntities.get(row.stableKey)?.id ?? null;
    }
    if (id == null) return null;
  } else {
    if (id == null && row && row.stableKey) id = stableEntities.get(row.stableKey)?.id ?? null;
    if (id == null) id = key;
  }
  return typeof id === 'string' && /^-?\d+$/.test(id) ? Number(id) : id;
}

function findAttachment(bodyOwner, input = {}) {
  const fromHandle = input.physicsHandle && typeof input.physicsHandle === 'object' ? input.physicsHandle.id : input.physicsHandle;
  const id = String(input.attachmentId || fromHandle || '');
  return id ? bodyOwner.attachments.get(id) || null : null;
}

export function applyAttachmentSprings(bodyOwner) {
  if (!bodyOwner.attachments.size) return;
  for (const attachment of bodyOwner.attachments.values()) {
    const observing = !!constraintJournal(attachment);
    const before = applyAttachmentSpring(bodyOwner, attachment, observing);
    // Slack still resets the streak. Only positive tension needs velocity samples.
    if (observing) observeConstraint(attachment, before, before ? bodyLinvel(attachment.target.body) : null, bodyOwner.tick);
  }
  // Reel boost lasts only for a tick in which the player shortened the line.
  for (const attachment of bodyOwner.attachments.values()) {
    if (attachment.springState) attachment.springState.reelSlip = false;
  }
}

function applyAttachmentSpring(bodyOwner, attachment, observing) {
  const state = attachment.springState || (attachment.springState = cloneSpringState());
  const scratch = attachment.springScratch || (attachment.springScratch = createSpringScratch());
  const spring = attachment.spring || (attachment.spring = normalizeSpring(null, attachment.defId, attachment.break));
  let restLength = positive(attachment.restLength, 0);
  const { source, target, distance, nx, nz } = lineGeometry(attachment);
  let stretch = Math.max(0, distance - restLength);

  const maxStretchRatio = positive(spring.maxStretchRatio, MAX_STRETCH_RATIO);

  if (state.reelSlip && restLength > 0 && stretch > restLength * maxStretchRatio * REEL_SLIP_RELENGTH_RATIO) {
    // Only pay out line when stretch is right at the break edge (a violently fleeing capital that
    // would otherwise snap). Normal reel-in no longer re-lengthens, so holding G actually hauls.
    restLength = distance / (1 + maxStretchRatio * REEL_SLIP_RELENGTH_RATIO);
    attachment.restLength = restLength;
    stretch = Math.max(0, distance - restLength);
  }

  // The hitch can engage exactly at rest length. Other springs need stretch.
  const coupler = usesFrameCoupler(spring);
  state.breakRequested = false;
  state.lastStretch = stretch;
  if (coupler ? distance + STRETCH_EPSILON < restLength : !(stretch > STRETCH_EPSILON)) {
    state.slackS += bodyOwner.fixedDt;
    state.captureT = 0;
    state.captureActive = false;
    state.wasTaut = false;
    state.phase = 'slack';
    state.lastTension = 0;
    state.lastImpulse = 0;
    state.lastRelativeSpeed = 0;
    state.lastYank = 0;
    if (coupler) state.lastFrameErrorSpeed = 0;
    else {
      state.lastSpentEnergy = Math.max(0, finite(state.lastStoredEnergy, 0));
      state.lastStoredEnergy = 0;
    }
    return null;
  }

  let rvx, rvz, before = null;
  if (coupler) {
    // The hitch damps separation of the centers. Reuse the target sample for the journal.
    const velocityA = bodyLinvel(attachment.owner.body, scratch.velocityA);
    before = bodyLinvel(attachment.target.body, observing ? undefined : scratch.velocityB);
    rvx = finite(before.x) - finite(velocityA.x);
    rvz = finite(before.z) - finite(velocityA.z);
  } else {
    velocityAtPointInto(scratch.velocityA, attachment.owner, source);
    velocityAtPointInto(scratch.velocityB, attachment.target, target);
    rvx = scratch.velocityB.x - scratch.velocityA.x;
    rvz = scratch.velocityB.z - scratch.velocityA.z;
  }
  const relativeSpeed = rvx * nx + rvz * nz;
  const yank = (relativeSpeed - finite(state.lastRelativeSpeed, 0)) / bodyOwner.fixedDt;

  if (!state.wasTaut && state.slackS >= CAPTURE_SLACK_S) {
    state.captureActive = true;
    state.captureT = 0;
  }
  state.catchS = state.wasTaut ? Math.max(0, state.catchS - bodyOwner.fixedDt) : CATCH_GIVE_S;
  state.wasTaut = true;
  state.slackS = 0;

  const captureS = positive(spring.captureS, 0);
  const inCapture = state.captureActive && state.captureT < captureS;
  const captureX = inCapture && captureS > 0 ? clamp(state.captureT / captureS, 0, 1) : 1;
  const smooth = smoothstep(captureX);
  const forceScale = clamp(finite(attachment.forceScale, 1), 0, 4);
  let force;
  if (coupler) {
    const mu = reducedMass(attachment.owner, attachment.target);
    const gain = spring.velocityGain * smooth;
    const restore = positive(spring.K, 0) * stretch;
    const dashpot = 2 * positive(spring.zeta, 0) * Math.sqrt(positive(spring.K, 0) * mu) * relativeSpeed;
    const openingDamper = mu * gain * Math.max(0, relativeSpeed);
    force = Math.min(spring.maxForce, Math.max(0, restore + dashpot + openingDamper));
  } else {
    const mu = transportClampAnchorMass(attachment, source, target, nx, nz, scratch);
    // Carry the centripetal load within the permitted stretch. Cap omega * dt
    // for explicit stability on short lines, keeping the authored stiffness floor.
    const tangentialSq = Math.max(0, rvx * rvx + rvz * rvz - relativeSpeed * relativeSpeed);
    const coupledLoad = mu * tangentialSq / Math.max(distance, STRETCH_EPSILON);
    const loadStiffness = coupledLoad
      / Math.max(positive(spring.loadStretchRatio, LOAD_STRETCH_RATIO) * restLength, STRETCH_EPSILON);
    const stiffnessCap = scratch.clampStabilityMass * (STABLE_OMEGA_DT / bodyOwner.fixedDt) ** 2;
    const tautK = Math.min(Math.max(spring.K, loadStiffness), Math.max(Math.min(spring.K, SAFE_K), stiffnessCap));
    const tautDamping = tautK !== spring.K ? dampingForStiffness(tautK, spring, mu) : dampingForSpring(spring, mu);
    const k = inCapture ? tautK * smooth * smooth : tautK;
    const c = inCapture ? tautDamping * (0.5 + 0.5 * smooth) : tautDamping;
    state.lastStiffness = k;
    state.lastLoadStiffness = loadStiffness;
    // After the soft catch, boost the spring and offset a fleeing target's thrust.
    const reeling = state.reelSlip && !inCapture;
    const reelBoost = reeling ? REEL_BOOST_K_MULT : 1;
    force = Math.max(0, k * reelBoost * stretch + c * relativeSpeed);
    if (reeling && relativeSpeed > 0) force += clamp(c * 0.6 * relativeSpeed, 0, k * stretch * 1.2);
    // A line this stiff would hand its load the whole speed of the winch and more, and slam it into the
    // pilot's own hull. The drum slips for a load already due here within a second. It still holds a swing.
    if (spring.K === PILOT_ROPE_SPRING.K) {
      force = Math.min(force, coupledLoad + Math.max(0, mu * (distance + relativeSpeed) / bodyOwner.fixedDt));
      if (state.catchS > 0 && !state.reelSlip && force > coupledLoad) {
        const share = 1 - (1 - CATCH_REBOUND_SHARE) * Math.min(1, state.catchS / CATCH_GIVE_FADE_S);
        const stopOpening = mu * Math.max(0, relativeSpeed) / bodyOwner.fixedDt;
        force = Math.min(force, coupledLoad + (force - coupledLoad) * share + stopOpening);
      }
    }
    // Offset clamps use backward Euler. Their final force already includes forceScale.
    if (scratch.clampHasOffset) {
      force = Math.max(0, (force + k * reelBoost * relativeSpeed * bodyOwner.fixedDt) * forceScale)
        / (1 + c * forceScale * bodyOwner.fixedDt / mu + k * reelBoost * forceScale * bodyOwner.fixedDt * bodyOwner.fixedDt / mu);
    }
    force = Math.min(force, spring.maxForce);
  }

  // Ordinary lines break by load. Geometric overload also cuts elastic whips.
  const geometricOverloadRatio = restLength > 0
    ? stretch / Math.max(restLength * maxStretchRatio, STRETCH_EPSILON)
    : 0;
  const tensionRating = finite(attachment.break.maxTension, Infinity);
  const loadRatio = Number.isFinite(tensionRating) && tensionRating > 0 ? force / tensionRating : 0;
  state.breakRequested = loadRatio >= 1
    || (!coupler && usesElasticWhipSpring(spring) && geometricOverloadRatio >= 1);

  const forceImpulse = force * bodyOwner.fixedDt;
  const impulse = forceImpulse * (!coupler && scratch.clampHasOffset ? 1 : forceScale);
  if (!observing || !(force > 0)) before = null;
  else if (!coupler) before = bodyLinvel(attachment.target.body);
  if (impulse > 0) {
    applyLineImpulse(attachment, impulse);
    accumulateForce(attachment.owner, scratch.impulseA, bodyOwner.fixedDt);
    accumulateForce(attachment.target, scratch.impulseB, bodyOwner.fixedDt);
  }

  state.lastTension = force;
  state.lastImpulse = forceImpulse;
  state.lastRelativeSpeed = relativeSpeed;
  state.lastYank = yank;
  if (coupler) state.lastFrameErrorSpeed = Math.max(0, relativeSpeed);
  else {
    const prevStored = Math.max(0, finite(state.lastStoredEnergy, 0));
    state.lastStoredEnergy = 0.5 * spring.K * stretch * stretch;
    state.lastSpentEnergy = Math.max(0, prevStored - state.lastStoredEnergy);
    state.lastOverloadRatio = Math.max(geometricOverloadRatio, loadRatio);
  }
  state.phase = geometricOverloadRatio > 1 ? 'overload'
    : inCapture ? 'capture'
    : !coupler && loadRatio >= 0.75 ? 'overload'
    : 'loaded';
  if (inCapture) {
    state.captureT += bodyOwner.fixedDt;
    if (state.captureT >= captureS) state.captureActive = false;
  }
  return before;
}

// Remaining ½ k s² is spent as a closing impulse along the line. Magnitude is the stored
// energy, not a separate weapon table. Load-break zeroes the quantity without this dump.
function spendElasticWhipStoredEnergy(attachment) {
  const state = attachment.springState || (attachment.springState = cloneSpringState());
  const energy = Math.max(0, finite(state.lastStoredEnergy, 0));
  if (!(energy > 0)) return 0;
  lineGeometry(attachment);
  const mu = reducedMass(attachment.owner, attachment.target);
  if (!(mu > 0)) {
    state.lastSpentEnergy = energy;
    state.lastStoredEnergy = 0;
    return 0;
  }
  const impulse = mu * Math.sqrt((2 * energy) / mu);
  applyLineImpulse(attachment, impulse);
  writeEntityVelFromBody(attachment.owner);
  writeEntityVelFromBody(attachment.target);
  state.lastSpentEnergy = energy;
  state.lastStoredEnergy = 0;
  return energy;
}

const _anchorRotation = { x: 0, y: 0, z: 0, w: 1 };
export function localAnchorFromWorld(rec, world, p = bodyTranslation(rec.body)) {
  const yaw = yawFromQuat(bodyRotation(rec.body, _anchorRotation));
  const dx = finite(world.x) - p.x;
  const dz = finite(world.z) - p.z;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return { x: c * dx + s * dz, y: 0, z: -s * dx + c * dz };
}

export function normalizeLocalAnchor(value) {
  if (!value || typeof value !== 'object' || !Number.isFinite(value.x) || !Number.isFinite(value.z)) return null;
  return { x: value.x, y: Number.isFinite(value.y) ? value.y : 0, z: value.z };
}

function normalizeBreak(value = {}) {
  return {
    maxTension: positive(value.maxTension, Infinity),
    maxImpulse: positive(value.maxImpulse, Infinity),
    stiffness: positive(value.stiffness, 10),
    damping: positive(value.damping, 0),
  };
}

function normalizeSpring(value = {}, defId = '', breakValue = {}) {
  const tune = SPRING_TUNES[String(defId || '')] || null;
  const maxStretchRatio = positive(value && value.maxStretchRatio, positive(tune && tune.maxStretchRatio, MAX_STRETCH_RATIO));
  const requestedMode = value && value.mode;
  const requestedMaxForce = positive(value && value.maxForce, Infinity);
  const tensionRating = positive(breakValue && breakValue.maxTension, Infinity);
  const maxForce = String(defId || '') === TWIN_BRIDLE_DEF_ID && Number.isFinite(tensionRating)
    ? Math.min(requestedMaxForce, tensionRating * TWIN_BRIDLE_TENSION_OVERSHOOT)
    : requestedMaxForce;
  return {
    // Keep the schema 5 field for older saves. Every live line now uses native motion.
    canonicalizeReplay: false,
    mode: requestedMode === 'frame_coupler' ? 'frame_coupler' : 'spring',
    K: positive(value && value.K, positive(value && value.k, positive(tune && tune.K, positive(breakValue && breakValue.stiffness, 140)))),
    zeta: positive(value && value.zeta, positive(tune && tune.zeta, 0.95)),
    captureS: positive(value && value.captureS, positive(tune && tune.captureS, 0.35)),
    maxForce,
    velocityGain: positive(value && value.velocityGain, 0),
    maxStretchRatio,
    reelSafeStretchRatio: positive(value && value.reelSafeStretchRatio,
      positive(tune && tune.reelSafeStretchRatio, Math.min(REEL_SAFE_STRETCH_RATIO, Math.max(0.05, maxStretchRatio - 0.04)))),
  };
}

function usesFrameCoupler(spring) {
  return spring && spring.mode === 'frame_coupler';
}

function usesElasticWhipSpring(spring) {
  return !!(spring && spring.K >= 240 && spring.K <= 280 && spring.zeta > 0 && spring.zeta < 0.4);
}

// All fields are scalar. A normalized record is already an independent snapshot
// for the live spring, a save, or a frozen telemetry sample.
export function cloneSpringState(value = null) {
  const s = value && typeof value === 'object' ? value : null;
  return {
    slackS: Math.max(0, finite(s?.slackS, CAPTURE_SLACK_S)),
    captureT: Math.max(0, finite(s?.captureT)),
    captureActive: !!s?.captureActive,
    wasTaut: !!s?.wasTaut,
    catchS: Math.max(0, finite(s?.catchS)),
    reelSlip: !!s?.reelSlip,
    phase: typeof s?.phase === 'string' && s.phase ? s.phase : 'slack',
    breakRequested: !!s?.breakRequested,
    lastStretch: Math.max(0, finite(s?.lastStretch)),
    lastRelativeSpeed: finite(s?.lastRelativeSpeed),
    lastFrameErrorSpeed: Math.max(0, finite(s?.lastFrameErrorSpeed)),
    lastYank: finite(s?.lastYank),
    lastTension: Math.max(0, finite(s?.lastTension)),
    lastImpulse: Math.max(0, finite(s?.lastImpulse)),
    lastStoredEnergy: Math.max(0, finite(s?.lastStoredEnergy)),
    lastSpentEnergy: Math.max(0, finite(s?.lastSpentEnergy)),
  };
}

function createSpringScratch() {
  return {
    source: zero3(),
    target: zero3(),
    velocityA: zero3(),
    velocityB: zero3(),
    impulseA: zero3(),
    impulseB: zero3(),
  };
}

function safeReelRestLength(attachment, requested, dt = SG02_DYNAMIC_BODY_OWNER_DT) {
  const current = positive(attachment && attachment.restLength, requested);
  if (!(requested < current)) return requested;
  const spring = attachment.spring || normalizeSpring(null, attachment.defId, attachment.break);
  const maxStretchRatio = positive(spring && spring.maxStretchRatio, MAX_STRETCH_RATIO);
  const reelSafeStretchRatio = positive(spring && spring.reelSafeStretchRatio,
    Math.min(REEL_SAFE_STRETCH_RATIO, Math.max(0.05, maxStretchRatio - 0.04)));
  const scratch = attachment.springScratch || (attachment.springScratch = createSpringScratch());
  const { source, target, distance } = lineGeometry(attachment);
  // Active winch shortening only needs the break edge. Read native socket
  // velocities for the passive opening-speed guard only.
  if (attachment.springState?.reelSlip) return Math.max(requested, distance / (1 + maxStretchRatio));
  const dx = target.x - source.x;
  const dz = target.z - source.z;
  const invD = distance > 1e-9 ? 1 / distance : 0;
  velocityAtPointInto(scratch.velocityA, attachment.owner, source);
  velocityAtPointInto(scratch.velocityB, attachment.target, target);
  const openingSpeed = invD > 0
    ? Math.max(0, (scratch.velocityB.x - scratch.velocityA.x) * dx * invD + (scratch.velocityB.z - scratch.velocityA.z) * dz * invD)
    : 0;
  const spanForGuard = distance + openingSpeed * Math.max(0, finite(dt));
  const minByGuard = spanForGuard / (1 + reelSafeStretchRatio);
  return Math.max(requested, minByGuard);
}

// Radial effective mass for the actual application points. Only the transport clamp
// and explicit off-centre opt-ins apply this law; centered Massline/whip paths remain unchanged.
function transportClampAnchorMass(attachment, source, target, nx, nz, out = null) {
  const linearMass = reducedMass(attachment.owner, attachment.target);
  let directionalInverse = 0, maximumInverse = 0;
  if (attachment.defId === 'attachment_transport_clamp' && linearMass > 0) {
    for (let i = 0; i < 2; i++) {
      const rec = i === 0 ? attachment.owner : attachment.target;
      if (!rec.spec.dynamic || !recordTakesOffCentreImpulse(rec)) continue;
      const at = i === 0 ? source : target, com = rec.body.worldCom();
      const dx = at.x - com.x, dz = at.z - com.z;
      const inverseInertia = rec.body.effectiveWorldInvInertia().m22;
      const lever = dx * nz - dz * nx;
      directionalInverse += lever * lever * inverseInertia;
      // The short line can rotate during one step. Bound omega using the maximum
      // angular Jacobian over planar directions, not only its initial direction.
      maximumInverse += (dx * dx + dz * dz) * inverseInertia;
    }
  }
  if (out) {
    out.clampHasOffset = maximumInverse > 0;
    out.clampStabilityMass = maximumInverse > 0 ? 1 / (1 / linearMass + maximumInverse) : linearMass;
  }
  return directionalInverse > 0 ? 1 / (1 / linearMass + directionalInverse) : linearMass;
}

function reducedMass(a, b) {
  const ma = effectiveMass(a);
  const mb = effectiveMass(b);
  if (!Number.isFinite(ma) && !Number.isFinite(mb)) return 0;
  if (!Number.isFinite(ma)) return positive(mb, 0);
  if (!Number.isFinite(mb)) return positive(ma, 0);
  const sum = ma + mb;
  return sum > 0 ? (ma * mb) / sum : 0;
}

function dampingForSpring(spring, mu) {
  return dampingForStiffness(positive(spring && spring.K, 1), spring, mu);
}

/** Critical-ratio damping for an arbitrary stiffness: the authored zeta, whatever the line's K is now. */
function dampingForStiffness(k, spring, mu) {
  return mu > 0 ? 2 * positive(spring && spring.zeta, 0.95) * Math.sqrt(positive(k, 1) * mu) : 0;
}

function anchorDistance(a, b) {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

// Keep the 3D sockets for drawing and torque. Only the planar chord loads
// the spring, so a crane drop cannot pay out line or yank the pilot.
function lineGeometry(attachment) {
  const scratch = attachment.springScratch;
  const a = worldAnchorInto(scratch.source, attachment.owner, attachment.anchorA);
  const b = worldAnchorInto(scratch.target, attachment.target, attachment.anchorB);
  const d = scratch.distance = anchorDistance(a, b);
  scratch.nx = d > 1e-9 ? (b.x - a.x) / d : 1;
  scratch.nz = d > 1e-9 ? (b.z - a.z) / d : 0;
  return scratch;
}

function applyLineImpulse(attachment, impulse) {
  const { impulseA: a, impulseB: b, nx, nz, source, target } = attachment.springScratch;
  a.x = nx * impulse;
  a.y = 0;
  a.z = nz * impulse;
  b.x = -a.x;
  b.y = -a.y;
  b.z = -a.z;
  applyAttachmentImpulse(attachment, a, b, source, target);
}

function worldAnchorInto(out, rec, local) {
  bodyTranslation(rec.body, out);
  if (!rec.floorBody) out.y = 0;
  // A centered socket needs no rotation. Keep the full expression on
  // the axes so a signed zero follows the same arithmetic as before.
  if (local.x === 0 && local.z === 0 && out.x !== 0 && out.z !== 0) return out;
  const yaw = yawFromQuat(bodyRotation(rec.body, _anchorRotation));
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  out.x = out.x + c * local.x - s * local.z;
  out.z = out.z + s * local.x + c * local.z;
  return out;
}

function applyAttachmentImpulse(attachment, impulseA, impulseB, source, target) {
  // fh2-main-event-anvil: the Anvil is the best anchor in the game — a pilot Rope
  // on the anvil-stamped capital treats it as a fixed endpoint, so the line moves
  // only the pilot (a light ship swings round the hull; no tow can drag it).
  const fixedTarget = !!attachment && pilotHoldsRope(attachment.defId, attachment.owner)
    && attachment.target?.entity?.data?.swarmBossTrick === 'the_anvil';
  if (attachment && attachment.defId === 'tether_standard') {
    // The pilot's end pulls through the centre, so the line never takes the helm. The load is held
    // where it was grabbed: a yank off its centre turns it, and it swings grip-first behind the ship.
    // A crew's line only carries: their lifts are set down to a fraction of a degree.
    applyCenterImpulse(attachment.owner, impulseA);
    if (!fixedTarget) {
      applyCenterImpulse(attachment.target, impulseB);
      turnLoadToLine(attachment, impulseB, target);
    }
    return;
  }
  applyImpulseAtPoint(attachment.owner, impulseA, source);
  if (!fixedTarget) applyImpulseAtPoint(attachment.target, impulseB, target);
}

function pilotHoldsRope(defId, owner) {
  return defId === 'tether_standard' && owner?.entity?.isPlayer === true;
}

const _loadTurn = { x: 0, y: 0, z: 0 };
// A stiff line on a short lever can ask for more turn in one step than the step can follow. Keep
// each step's share small and bleed a little of the swing, so a load wags and then trails the line.
function turnLoadToLine(attachment, impulse, point) {
  const rec = attachment.target;
  if (!rec?.spec?.dynamic || !rec.body || !recordTakesOffCentreImpulse(rec)) return;
  const inverse = rec.body.effectiveWorldInvInertia().m22;
  if (!(inverse > 0)) return;
  const com = rec.body.worldCom();
  const dx = point.x - com.x, dz = point.z - com.z;
  const pull = Math.hypot(impulse.x, impulse.z), arm = Math.hypot(dx, dz);
  if (!(pull > 0) || !(arm > 1e-3)) return;
  // Planar yaw is positive from +X toward +Z, the negative of the right-handed Y torque.
  const kick = (dz * impulse.x - dx * impulse.z) * inverse;
  const spin = finite(rec.body.angvel().y);
  const bleed = Math.min(0.08, pull * arm * inverse * 0.35) * spin;
  _loadTurn.y = (clamp(kick, -LOAD_TURN_STEP, LOAD_TURN_STEP) - bleed) / inverse;
  rec.body.applyTorqueImpulse(_loadTurn, true);
}

function applyCenterImpulse(rec, impulse) {
  if (!rec || !rec.spec || !rec.spec.dynamic || !rec.body) return;
  applyBodyImpulse(rec.body, impulse, true);
}

function applyImpulseAtPoint(rec, impulse, point) {
  if (!rec || !rec.spec || !rec.spec.dynamic || !rec.body) return;
  const offCentre = recordTakesOffCentreImpulse(rec);
  if (offCentre && typeof rec.body.applyImpulseAtPoint === 'function') {
    // lineGeometry already anchored the socket at this body's current height.
    applyBodyImpulse(rec.body, impulse, true, floorBodyPointAtHeight(rec, point, point.y));
    return;
  }
  if (!offCentre) {
    rec._playerOffCentreImpulsesCentred = (rec._playerOffCentreImpulsesCentred || 0) + 1;
  }
  applyBodyImpulse(rec.body, impulse, true);
}

function accumulateForce(rec, impulse, dt) {
  if (!rec || !rec.spec || !rec.spec.dynamic || !(dt > 0)) return;
  const invDt = 1 / dt;
  rec._forceTotalsDirty = true;
  rec.appliedForce.x += impulse.x * invDt;
  rec.appliedForce.y += impulse.y * invDt;
  rec.appliedForce.z += impulse.z * invDt;
}

function smoothstep(value) {
  const x = clamp(value, 0, 1);
  return x * x * (3 - 2 * x);
}
