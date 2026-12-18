// One spring pass per fixed step. The body owner keeps the live and suspended attachment maps.
import { frameToGlobal } from '../coordinates.js';
import { bodyTranslation, bodyRotation, bodyLinvel, applyBodyImpulse } from '../rapierBodyIO.js';
import { resolvePhysicsBodySpec, consumePhysicsCommand, consumeProjectileContinuation } from '../physicsAuthority.js';
import { stableEntityKeyOf } from '../stableEntityIdentity.js';
import { observeAppliedImpulse, observeConstraint, observeRelease, journalFor } from '../../combat/stuntEvidence.js';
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
  tether_standard: Object.freeze({ K: 140, zeta: 0.95, captureS: 0.35, maxStretchRatio: 1.44, reelSafeStretchRatio: 1.32 }),
  attachment_massline: Object.freeze({ K: 170, zeta: 0.90, captureS: 0.30 }),
});

// Each live line owns one hold at each endpoint. Old replay springs also own
// a separate canonicalization claim from their first reel until they leave.
function legacyReeled(line) {
  return line.reelRevision > 0 && line.spring?.canonicalizeReplay === true;
}

function changeReel(owner, rec, delta) {
  rec._legacyReels = (rec._legacyReels || 0) + delta;
  if (rec._legacyReels) owner._sleepReeled.add(rec);
  else owner._sleepReeled.delete(rec);
}

export function linkAttachment(owner, line) {
  owner.attachments.set(line.id, line);
  for (const rec of [line.owner, line.target]) {
    (rec._lines ??= new Set()).add(line);
    owner._sleepHeld.add(rec);
    if (legacyReeled(line)) changeReel(owner, rec, 1);
    wakeSleepingBody(owner, rec);
  }
}

export function unlinkAttachment(owner, line) {
  owner.attachments.delete(line.id);
  for (const rec of [line.owner, line.target]) {
    rec._lines.delete(line);
    if (!rec._lines.size) owner._sleepHeld.delete(rec);
    if (legacyReeled(line)) changeReel(owner, rec, -1);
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
  const sourceWorld = bodyOwner._globalPointToFrameLocal(input.sourceWorld, bodyTranslation(owner.body));
  const targetWorld = bodyOwner._globalPointToFrameLocal(input.targetWorld, bodyTranslation(target.body));
  const sourceAnchorLocal = normalizeLocalAnchor(input.sourceAnchorLocal);
  const targetAnchorLocal = normalizeLocalAnchor(input.targetAnchorLocal);
  if (owner.floorBody) sourceWorld.y = bodyTranslation(owner.body).y;
  if (target.floorBody) targetWorld.y = bodyTranslation(target.body).y;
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
    anchorA: sourceAnchorLocal || localAnchorFromWorld(owner, sourceWorld),
    anchorB: targetAnchorLocal || localAnchorFromWorld(target, targetWorld),
    restLength,
    break: normalizeBreak(input.break),
    spring: normalizeSpring(input.spring || (input.break && input.break.spring), input.defId, input.break),
    forceScale: clamp(finite(input.forceScale, 1), 0, 4),
    reelRevision: Math.max(0, Math.trunc(finite(input.reelRevision))),
    springState: normalizeSpringState(input.springState),
    springScratch: createSpringScratch(),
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
  if (!attachment.reelRevision && attachment.spring.canonicalizeReplay === true) {
    changeReel(bodyOwner, attachment.owner, 1);
    changeReel(bodyOwner, attachment.target, 1);
  }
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
    // A fling off the line keeps its ballistic arc.
    for (const rec of [attachment.target, attachment.owner]) {
      if (rec.floorBody && !bodyOwner._sleepHeld.has(rec) && !rec.entity.data?.orbitHeld) {
        bodyOwner.floorPhysics.loftFloorBodyOnRelease(rec, input.loftAim || null);
      }
    }
  }
  return true;
}

export function getAttachmentTelemetry(bodyOwner, input = {}) {
  const attachment = findAttachment(bodyOwner, input);
  if (!attachment) return null;
  const { source: sourceLocal, target: targetLocal, distance, nx, nz } = lineGeometry(attachment);
  const ownerVelocity = bodyLinvel(attachment.owner.body);
  const targetVelocity = bodyLinvel(attachment.target.body);
  const relativeVelocityX = targetVelocity.x - ownerVelocity.x;
  const relativeVelocityZ = targetVelocity.z - ownerVelocity.z;
  const relativeSpeed = relativeVelocityX * nx + relativeVelocityZ * nz;
  const stretch = Math.max(0, distance - attachment.restLength);
  const springState = attachment.springState || createSpringState();
  const yank = finite(springState.lastYank || 0, 0);
  const spring = attachment.spring || normalizeSpring(null, attachment.defId, attachment.break);
  const frameCoupler = usesFrameCoupler(spring);
  const damping = frameCoupler ? 0
    : dampingForSpring(spring, reducedMass(attachment.owner, attachment.target));
  const fallbackTension = frameCoupler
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

export function parkRecordAttachments(bodyOwner, rec, preserveSpring = false) {
  if (!rec._lines) return;
  for (const attachment of rec._lines) {
    bodyOwner._suspendedAttachments.set(attachment.id, {
      attachment, withdrawn: new Set([rec.entity]), preserveSpring,
      owner: attachment.ownerEntity, ownerLife: attachment.ownerLife,
      target: attachment.targetEntity, targetLife: attachment.targetLife,
    });
    unlinkAttachment(bodyOwner, attachment);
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
  if (!restore || !restore.current() || !restore.attachments) return;
  const stableEntities = stableEntityMapForRestore(bodyOwner.records);
  for (const savedId of restore.attachmentOrder) {
    const saved = restore.attachments.get(savedId);
    if (!saved) continue;
    const ownerId = resolveRestoredBodyId(saved.ownerId, restore, stableEntities);
    const targetId = resolveRestoredBodyId(saved.targetId, restore, stableEntities);
    if (ownerId == null || targetId == null) continue;
    bodyOwner.createAttachment({
      attachmentId: savedId,
      defId: saved.defId,
      ownerId,
      targetId,
      sourceSocketId: saved.sourceSocketId,
      targetSocketId: saved.targetSocketId,
      sourceAnchorLocal: saved.sourceAnchorLocal,
      targetAnchorLocal: saved.targetAnchorLocal,
      restLength: saved.restLength,
      break: saved.break,
      spring: saved.spring,
      forceScale: saved.forceScale,
      reelRevision: saved.reelRevision,
      springState: saved.springState,
      tick: saved.tick,
    });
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
  for (const attachment of bodyOwner.attachments.values()) {
    const before = journalFor() ? bodyLinvel(attachment.target.body) : null;
    applyAttachmentSpring(bodyOwner, attachment);
    if (before) observeConstraint(attachment, before, bodyLinvel(attachment.target.body), bodyOwner.tick);
  }
  // reelSlip is an edge signal: setAttachmentReel sets it on each tick it actually shortens the
  // line (i.e. the player is still holding G this tick). Clearing it after the spring pass means
  // the +15% reel boost and the relaxed opening-speed guard only apply during ACTIVE reel — if
  // the player releases G, setAttachmentReel is not called next tick, reelSlip stays false, and
  // the line reverts to normal capture/hold behavior with the break-guard re-armed.
  for (const attachment of bodyOwner.attachments.values()) {
    if (attachment.springState) attachment.springState.reelSlip = false;
  }
}

function applyAttachmentSpring(bodyOwner, attachment) {
  const state = attachment.springState || (attachment.springState = createSpringState());
  const scratch = attachment.springScratch || (attachment.springScratch = createSpringScratch());
  const spring = attachment.spring || (attachment.spring = normalizeSpring(null, attachment.defId, attachment.break));
  let restLength = positive(attachment.restLength, 0);
  const { source, target, distance, nx, nz } = lineGeometry(attachment);
  let stretch = Math.max(0, distance - restLength);

  const maxStretchRatio = positive(spring.maxStretchRatio, MAX_STRETCH_RATIO);
  const reelSafeStretchRatio = positive(spring.reelSafeStretchRatio,
    Math.min(REEL_SAFE_STRETCH_RATIO, Math.max(0.05, maxStretchRatio - 0.04)));

  if (state.reelSlip && restLength > 0 && stretch > restLength * maxStretchRatio * REEL_SLIP_RELENGTH_RATIO) {
    // Only pay out line when stretch is right at the break edge (a violently fleeing capital that
    // would otherwise snap). Normal reel-in no longer re-lengthens, so holding G actually hauls.
    restLength = distance / (1 + maxStretchRatio * REEL_SLIP_RELENGTH_RATIO);
    attachment.restLength = restLength;
    stretch = Math.max(0, distance - restLength);
  }

  if (usesFrameCoupler(spring)) {
    applyFrameCoupler(bodyOwner, attachment, state, scratch, {
      source, target, distance, restLength, stretch, maxStretchRatio, nx, nz,
    });
    return;
  }

  state.breakRequested = false;
  state.lastStretch = stretch;
  if (!(stretch > STRETCH_EPSILON)) {
    state.slackS += bodyOwner.fixedDt;
    state.captureT = 0;
    state.captureActive = false;
    state.wasTaut = false;
    state.phase = 'slack';
    state.lastTension = 0;
    state.lastImpulse = 0;
    state.lastRelativeSpeed = 0;
    state.lastYank = 0;
    state.lastSpentEnergy = Math.max(0, finite(state.lastStoredEnergy, 0));
    state.lastStoredEnergy = 0;
    return;
  }

  velocityAtPointInto(scratch.velocityA, attachment.owner, source);
  velocityAtPointInto(scratch.velocityB, attachment.target, target);
  const rvx = scratch.velocityB.x - scratch.velocityA.x;
  const rvz = scratch.velocityB.z - scratch.velocityA.z;
  const relativeSpeed = rvx * nx + rvz * nz;
  const prevRel = finite(state.lastRelativeSpeed, 0);
  const yank = (relativeSpeed - prevRel) / bodyOwner.fixedDt;
  const mu = transportClampAnchorMass(attachment, source, target, nx, nz, scratch);
  const damping = dampingForSpring(spring, mu);

  if (!state.wasTaut && state.slackS >= CAPTURE_SLACK_S) {
    state.captureActive = true;
    state.captureT = 0;
  }
  state.wasTaut = true;
  state.slackS = 0;

  const captureS = positive(spring.captureS, 0);
  const inCapture = state.captureActive && state.captureT < captureS;
  const captureX = inCapture && captureS > 0 ? clamp(state.captureT / captureS, 0, 1) : 1;
  const smooth = smoothstep(captureX);
  // The coupled load: the centripetal force the line must carry to keep the two bodies on their
  // swing, mu * v_t^2 / r, from the tangential part of the relative velocity at the anchors.
  // Stiffness scaled to that load holds the swing inside LOAD_STRETCH_RATIO of the line; below
  // the load where that matters the authored K is the floor, so gentle play and the soft catch
  // are bit-identical to before. Damping follows the effective stiffness so the line stays at
  // its authored damping ratio instead of ringing when it stiffens.
  const tangentialSq = Math.max(0, rvx * rvx + rvz * rvz - relativeSpeed * relativeSpeed);
  const coupledLoad = mu * tangentialSq / Math.max(distance, STRETCH_EPSILON);
  const loadStiffness = coupledLoad
    / Math.max(positive(spring.loadStretchRatio, LOAD_STRETCH_RATIO) * restLength, STRETCH_EPSILON);
  // The explicit spring is only stable while omega * dt stays small: on a short line, or a light
  // pair swung hard, the load-scaled stiffness can ask for an omega the 60 Hz step cannot carry
  // (MEASURED 2026-09-05: Cinder Sluice with the rope kit blew a body's position out of the
  // spatial hash). The cap keeps omega * dt at STABLE_OMEGA_DT; the authored K is never lowered
  // by it, and the B7 swing (a 100 WU line at 1.5x cruise) sits an order of magnitude under it.
  const stabilityMass = scratch.clampStabilityMass;
  const stiffnessCap = stabilityMass * (STABLE_OMEGA_DT / bodyOwner.fixedDt) ** 2;
  const tautK = Math.min(Math.max(spring.K, loadStiffness), Math.max(spring.K, stiffnessCap));
  const tautDamping = tautK > spring.K ? dampingForStiffness(tautK, spring, mu) : damping;
  const k = inCapture ? tautK * smooth * smooth : tautK;
  const c = inCapture ? tautDamping * (0.5 + 0.5 * smooth) : tautDamping;
  state.lastStiffness = k;
  state.lastLoadStiffness = loadStiffness;
  // Active reel hauls harder so a thrusting target can't cancel the pull. GATED to reelSlip
  // (set only on an explicit shorten command from setAttachmentReel) and to the post-capture
  // regime: capture-phase k is left untouched so the soft-catch envelope (massline-feel golden)
  // is preserved. Damping is NOT boosted — only the spring term — so the line pulls harder
  // without becoming twitchy.
  const reelBoost = state.reelSlip && !inCapture ? REEL_BOOST_K_MULT : 1;
  let force = Math.max(0, k * reelBoost * stretch + c * relativeSpeed);
  // Active winch haul: when the player is reeling (reelSlip) and the target is opening distance
  // (positive relativeSpeed = target moving away), add an owner-biased pull beyond the spring so
  // hold-to-reel actually closes gap against a thrusting ship. Without bodyOwner, a fleeing target's
  // thrust cancels the spring pull and the player never gains ground (the "won't reel in" bug).
  // The haul is proportional to the opening relativeSpeed and bounded so it can never dominate
  // the spring's elasticity model — it only offsets the target's escape velocity. Gated to the
  // post-capture regime so the soft-catch envelope is preserved.
  if (state.reelSlip && !inCapture && relativeSpeed > 0) {
    const haul = clamp(c * 0.6 * relativeSpeed, 0, k * stretch * 1.2);
    force += haul;
  }
  // A specialized Tractor remains a physical rope, not a telekinetic position writer. Its
  // snapshotted finite-force rating caps the complete radial spring/damping/haul result. The
  // ordinary standard line normalizes maxForce to Infinity and is bit-identical here.
  const forceScale = clamp(finite(attachment.forceScale, 1), 0, 4);
  // Backward Euler solves v' = v - J/mu, s' = s + dt*v' using the same
  // authored spring/damping. No velocity rewrite or additional damping factor.
  if (scratch.clampHasOffset) {
    force = Math.max(0, (force + k * reelBoost * relativeSpeed * bodyOwner.fixedDt) * forceScale)
      / (1 + c * forceScale * bodyOwner.fixedDt / mu + k * reelBoost * forceScale * bodyOwner.fixedDt * bodyOwner.fixedDt / mu);
  }

  // The scoped implicit result includes forceScale. Cap that final physical force,
  // not its pre-solve numerator. Centered and other constraint laws keep their order.
  force = Math.min(force, spring.maxForce);

  // Crossing the authored stretch edge enters a recoverable overload regime. The previous path
  // zeroed corrective force and fabricated an immediate threshold breach, making recovery nearly
  // impossible once the line crossed its edge. Keep applying the bounded physical spring while
  // publishing normalized overload telemetry; the semantic massline authority then owns the
  // deterministic grace/catastrophic cut policy. Pulling back inside the edge clears this signal.
  //
  // A line BREAKS by its load rating, never by how far it happens to be stretched (PQ-137.07):
  // the break request and the tension the massline authority grades are the physical force
  // against the authored maxTension. The geometric edge stays as telemetry and as the 'overload'
  // phase the HUD shows, so a line at its edge still reads as strained.
  const geometricOverloadRatio = restLength > 0
    ? stretch / Math.max(restLength * maxStretchRatio, STRETCH_EPSILON)
    : 0;
  const tensionRating = finite(attachment.break.maxTension, Infinity);
  const loadRatio = Number.isFinite(tensionRating) && tensionRating > 0 ? force / tensionRating : 0;
  state.breakRequested = loadRatio >= 1
    || (usesElasticWhipSpring(spring) && geometricOverloadRatio >= 1);

  const forceImpulse = force * bodyOwner.fixedDt;
  const impulse = forceImpulse * (scratch.clampHasOffset ? 1 : forceScale);
  if (impulse > 0) {
    applyLineImpulse(attachment, impulse);
    accumulateForce(attachment.owner, scratch.impulseA, bodyOwner.fixedDt);
    accumulateForce(attachment.target, scratch.impulseB, bodyOwner.fixedDt);
  }

  state.lastTension = force;
  state.lastImpulse = forceImpulse;
  state.lastRelativeSpeed = relativeSpeed;
  state.lastYank = yank;
  {
    const prevStored = Math.max(0, finite(state.lastStoredEnergy, 0));
    state.lastStoredEnergy = 0.5 * spring.K * stretch * stretch;
    state.lastSpentEnergy = Math.max(0, prevStored - state.lastStoredEnergy);
  }
  state.lastOverloadRatio = Math.max(geometricOverloadRatio, loadRatio);
  state.phase = geometricOverloadRatio > 1 ? 'overload'
    : inCapture ? 'capture'
    : loadRatio >= 0.75 ? 'overload'
    : 'loaded';
  if (inCapture) {
    state.captureT += bodyOwner.fixedDt;
    if (state.captureT >= captureS) state.captureActive = false;
  }
}

function applyFrameCoupler(bodyOwner, attachment, state, scratch, geometry) {
  const { distance, restLength, stretch, maxStretchRatio, nx, nz } = geometry;
  const spring = attachment.spring;
  state.breakRequested = false;
  state.lastStretch = stretch;

  // A coupler is still unilateral: below the chosen line length it is slack and has no authority.
  // The small edge allowance admits the exact engagement distance on the first fixed tick.
  if (distance + STRETCH_EPSILON < restLength) {
    state.slackS += bodyOwner.fixedDt;
    state.captureT = 0;
    state.captureActive = false;
    state.wasTaut = false;
    state.phase = 'slack';
    state.lastTension = 0;
    state.lastImpulse = 0;
    state.lastRelativeSpeed = 0;
    state.lastFrameErrorSpeed = 0;
    state.lastYank = 0;
    return;
  }

  const velocityA = bodyLinvel(attachment.owner.body);
  const velocityB = bodyLinvel(attachment.target.body);
  const rvx = finite(velocityB.x) - finite(velocityA.x);
  const rvz = finite(velocityB.z) - finite(velocityA.z);
  const relativeSpeed = rvx * nx + rvz * nz;
  const openingSpeed = Math.max(0, relativeSpeed);
  const previousRelativeSpeed = finite(state.lastRelativeSpeed, 0);
  const yank = (relativeSpeed - previousRelativeSpeed) / bodyOwner.fixedDt;

  if (!state.wasTaut && state.slackS >= CAPTURE_SLACK_S) {
    state.captureActive = true;
    state.captureT = 0;
  }
  state.wasTaut = true;
  state.slackS = 0;

  const captureS = positive(spring.captureS, 0);
  const inCapture = state.captureActive && state.captureT < captureS;
  const captureX = inCapture && captureS > 0 ? clamp(state.captureT / captureS, 0, 1) : 1;
  const gain = spring.velocityGain * smoothstep(captureX);
  const mu = reducedMass(attachment.owner, attachment.target);
  // PQ-029.02: the winched rest length is the hitch. A taut coupler is a unilateral
  // damped spring to that length — tension only, still no sideways frame match.
  const restore = positive(spring.K, 0) * stretch;
  const dashpot = 2 * positive(spring.zeta, 0) * Math.sqrt(positive(spring.K, 0) * mu) * relativeSpeed;
  const openingDamper = mu * gain * openingSpeed;
  const force = Math.min(spring.maxForce, Math.max(0, restore + dashpot + openingDamper));
  const forceImpulse = force * bodyOwner.fixedDt;
  const impulse = forceImpulse * clamp(finite(attachment.forceScale, 1), 0, 4);
  if (impulse > 0) {
    // A Frame Coupler changes how a taut rope damps separation; it does not gain a
    // sideways velocity controller. Equal/opposite impulses therefore stay on the line.
    applyLineImpulse(attachment, impulse);
    accumulateForce(attachment.owner, scratch.impulseA, bodyOwner.fixedDt);
    accumulateForce(attachment.target, scratch.impulseB, bodyOwner.fixedDt);
  }

  const geometricOverloadRatio = restLength > 0
    ? stretch / Math.max(restLength * maxStretchRatio, STRETCH_EPSILON)
    : 0;
  const tensionRating = finite(attachment.break.maxTension, Infinity);
  const loadRatio = Number.isFinite(tensionRating) && tensionRating > 0 ? force / tensionRating : 0;
  // Same law as the ordinary rope (PQ-137.07): the hitch breaks by load, not by how far
  // a 200-mass tow happens to be stretched in a turn.
  state.breakRequested = loadRatio >= 1;
  state.lastTension = force;
  state.lastImpulse = forceImpulse;
  state.lastRelativeSpeed = relativeSpeed;
  state.lastFrameErrorSpeed = openingSpeed;
  state.lastYank = yank;
  state.phase = geometricOverloadRatio > 1 ? 'overload'
    : inCapture ? 'capture'
    : 'loaded';
  if (inCapture) {
    state.captureT += bodyOwner.fixedDt;
    if (state.captureT >= captureS) state.captureActive = false;
  }
}

// Remaining ½ k s² is spent as a closing impulse along the line. Magnitude is the stored
// energy, not a separate weapon table. Load-break zeroes the quantity without this dump.
function spendElasticWhipStoredEnergy(attachment) {
  const state = attachment.springState || (attachment.springState = createSpringState());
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

export function localAnchorFromWorld(rec, world) {
  const p = bodyTranslation(rec.body);
  const yaw = yawFromQuat(bodyRotation(rec.body));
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
    // The 47-A replay policy canonicalizes reeled bodies while the spring stays live throughout.
    canonicalizeReplay: value?.canonicalizeReplay === true,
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

function createSpringState() {
  return {
    slackS: CAPTURE_SLACK_S,
    captureT: 0,
    captureActive: false,
    wasTaut: false,
    reelSlip: false,
    phase: 'slack',
    breakRequested: false,
    lastStretch: 0,
    lastRelativeSpeed: 0,
    lastFrameErrorSpeed: 0,
    lastYank: 0,
    lastTension: 0,
    lastImpulse: 0,
    lastStoredEnergy: 0,
    lastSpentEnergy: 0,
  };
}

function normalizeSpringState(value = null) {
  const state = createSpringState();
  if (!value || typeof value !== 'object') return state;
  state.slackS = Math.max(0, finite(value.slackS, state.slackS));
  state.captureT = Math.max(0, finite(value.captureT, state.captureT));
  state.captureActive = !!value.captureActive;
  state.wasTaut = !!value.wasTaut;
  state.reelSlip = !!value.reelSlip;
  state.phase = typeof value.phase === 'string' && value.phase ? value.phase : state.phase;
  state.breakRequested = !!value.breakRequested;
  state.lastStretch = Math.max(0, finite(value.lastStretch));
  state.lastRelativeSpeed = finite(value.lastRelativeSpeed);
  state.lastFrameErrorSpeed = Math.max(0, finite(value.lastFrameErrorSpeed));
  state.lastYank = finite(value.lastYank);
  state.lastTension = Math.max(0, finite(value.lastTension));
  state.lastImpulse = Math.max(0, finite(value.lastImpulse));
  state.lastStoredEnergy = Math.max(0, finite(value.lastStoredEnergy));
  state.lastSpentEnergy = Math.max(0, finite(value.lastSpentEnergy));
  return state;
}

export function cloneSpringState(value = null) {
  const state = normalizeSpringState(value);
  return {
    slackS: state.slackS,
    captureT: state.captureT,
    captureActive: state.captureActive,
    wasTaut: state.wasTaut,
    reelSlip: state.reelSlip,
    phase: state.phase,
    breakRequested: state.breakRequested,
    lastStretch: state.lastStretch,
    lastRelativeSpeed: state.lastRelativeSpeed,
    lastFrameErrorSpeed: state.lastFrameErrorSpeed,
    lastYank: state.lastYank,
    lastTension: state.lastTension,
    lastImpulse: state.lastImpulse,
    lastStoredEnergy: state.lastStoredEnergy,
    lastSpentEnergy: state.lastSpentEnergy,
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
  const state = attachment.springState;
  const activeReel = !!(state && state.reelSlip);
  const scratch = attachment.springScratch || (attachment.springScratch = createSpringScratch());
  const { source, target, distance } = lineGeometry(attachment);
  const dx = target.x - source.x;
  const dz = target.z - source.z;
  const invD = distance > 1e-9 ? 1 / distance : 0;
  velocityAtPointInto(scratch.velocityA, attachment.owner, source);
  velocityAtPointInto(scratch.velocityB, attachment.target, target);
  const openingSpeed = invD > 0
    ? Math.max(0, (scratch.velocityB.x - scratch.velocityA.x) * dx * invD + (scratch.velocityB.z - scratch.velocityA.z) * dz * invD)
    : 0;
  // Active winch: shorten steadily against tension. Only the snap-break edge may veto a shorten —
  // the softer reelSafeStretch guard made haul-in impossible whenever the line was loaded and the
  // target was opening distance (the player "never got closer"). Passive / non-reel paths keep the
  // opening-speed guard so yanks still cannot snap the line through an accidental shorten.
  if (activeReel) {
    const minByBreakEdge = distance / (1 + maxStretchRatio);
    return Math.max(requested, minByBreakEdge);
  }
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
  const p = bodyTranslation(rec.body);
  const yaw = yawFromQuat(bodyRotation(rec.body));
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  out.x = p.x + c * local.x - s * local.z;
  out.y = rec.floorBody ? p.y : 0;
  out.z = p.z + s * local.x + c * local.z;
  return out;
}

function applyAttachmentImpulse(attachment, impulseA, impulseB, source, target) {
  if (attachment && attachment.defId === 'tether_standard') {
    // The standard Massline owns only the radial constraint. Steering, speed policy and release
    // velocity remain with the ordinary flight controller and the player's actual momentum.
    applyCenterImpulse(attachment.owner, impulseA);
    applyCenterImpulse(attachment.target, impulseB);
    return;
  }
  applyImpulseAtPoint(attachment.owner, impulseA, source);
  applyImpulseAtPoint(attachment.target, impulseB, target);
}

function applyCenterImpulse(rec, impulse) {
  if (!rec || !rec.spec || !rec.spec.dynamic || !rec.body) return;
  applyBodyImpulse(rec.body, impulse, true);
}

function applyImpulseAtPoint(rec, impulse, point) {
  if (!rec || !rec.spec || !rec.spec.dynamic || !rec.body) return;
  if (recordTakesOffCentreImpulse(rec) && typeof rec.body.applyImpulseAtPoint === 'function') {
    rec.body.applyImpulseAtPoint(impulse, floorBodyPointAtHeight(rec, point), true);
    return;
  }
  if (!recordTakesOffCentreImpulse(rec)) {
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
