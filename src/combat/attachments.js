import { orchardAttachmentRefusal } from '../world/anvilOrchardTowAssist.js';
import { entityLocalPointToWorld, socketLocalPosition, socketWorldPosition, worldPointToEntityLocal } from './geometry.js';
import { ensureCombatant, entityKey, noteAttachmentRosterChanged } from './runtime.js';
import { appendCombatTrace } from './trace.js';
import { occupantGenerationOf } from '../core/entity.js';
import {
  LINE_ENVELOPE, createMasslineRuntime, stepLineEnvelope, stepMassline, scaleMasslineDefForClass, lineClassReachScale,
} from '../core/constraints/masslineController.js';
import { INPUT_WINDOWS } from '../data/inputWindows.js';
import { bodyMassT } from '../data/lineProgression.js';
import { SIM_DT } from '../core/clock.js';
import { activePilotRecord } from '../data/pilotTree.js';
import { effectivePilotRank } from '../data/pilotAdventure.js';
import {
  SWARM_RANK_LONG_REEL_ID, SWARM_RANK_LONG_REEL_PER_RANK,
} from '../data/swarmRanks.js';
import { queuePhysicsImpulse } from '../core/physicsAuthority.js';
import { trainingWheelsHold } from '../onboarding/trainingWheels.js';
import { finite } from '../core/math.js';

const STANDARD_TETHER_STRENGTH_REVISION = 2;
const STANDARD_TETHER_PAYOUT_REVISION = 1;
const BROKEN_ATTACHMENT_HISTORY_LIMIT = 128;
const PREVIOUS_STANDARD_TETHER_BREAK = Object.freeze({
  maxTension: 1_050_000,
  maxImpulse: 19_000,
  maxYank: 15_000,
});
// PQ-029 Tractor head. This remains a rope: the SG-02 owner applies only one-sided radial tension.
// The head changes that tension profile to an overdamped, finite-force tow so it settles a payload
// without becoming a position/velocity controller. Standard lines retain the catalog spring.
const TRACTOR_TETHER_SPRING = Object.freeze({
  K: 110,
  zeta: 1.35,
  captureS: 0.45,
  maxForce: 4_200,
});
// PQ-029 Elastic Whip head. Higher stiffness and low damping turn extension the pilot physically
// earns into a lively return stroke. There is no release impulse or control writer here: SG-02
// still applies only equal/opposite radial rope tension, and cutting simply preserves real velocity.
const ELASTIC_WHIP_TETHER_SPRING = Object.freeze({
  K: 260,
  zeta: 0.28,
  captureS: 0.20,
});
// PQ-029 Frame Coupler head. SG-02 interprets this snapshotted mode as a bounded momentum
// exchange while the line is taut. It never seeks a position, assigns velocity, or steers a body.
const FRAME_COUPLER_TETHER_SPRING = Object.freeze({
  mode: 'frame_coupler',
  K: 640,
  zeta: 1.05,
  velocityGain: 8,
  captureS: 0.35,
  maxForce: 24_000,
});
const SPECIALIZED_TETHER_HEADS = Object.freeze({
  tractor: Object.freeze({ spring: TRACTOR_TETHER_SPRING }),
  elastic_whip: Object.freeze({ spring: ELASTIC_WHIP_TETHER_SPRING }),
  frame_coupler: Object.freeze({ spring: FRAME_COUPLER_TETHER_SPRING }),
  // PQ-030 Monofilament Sweep changes only the consequence of a taut line crossing a hostile.
  // Its empty override deliberately snapshots the ordinary rope spring unchanged.
  monofilament_sweep: Object.freeze({ spring: Object.freeze({}) }),
  // PQ-030 Transverse Snare diverts the press into a remote line transaction. The empty override
  // keeps a defensive/legacy ordinary latch physically ordinary if it reaches this policy path.
  transverse_snare: Object.freeze({ spring: Object.freeze({}) }),
  // PQ-031 Twin Bridle is created from a dedicated world-to-world definition. A defensive ordinary
  // latch remains the ordinary player rope and cannot smuggle the ship in as a third endpoint.
  twin_bridle: Object.freeze({ spring: Object.freeze({}) }),
});

// One fail-closed bound for every tether rating lane — live spool/reel multipliers and the
// persisted-policy rebase below share it so they cannot drift. An unbounded multiplier moves
// the joint hundreds of WU in one tick (teleport + solver destabilization); authored ratings
// max-fold at 1.8x, so only corrupt data ever reaches the cap.
const TETHER_RATING_MULT_MIN = 1;
const TETHER_RATING_MULT_MAX = 6;

function clampTetherRatingMult(raw) {
  return typeof raw === 'number' && Number.isFinite(raw) && raw > 0
    ? Math.max(TETHER_RATING_MULT_MIN, Math.min(TETHER_RATING_MULT_MAX, raw))
    : TETHER_RATING_MULT_MIN;
}

function standardTetherSpoolMultiplier(owner) {
  const raw = owner && owner.data && owner.data.derived && owner.data.derived.tetherSpoolMult;
  // A01-05 Long Reel: the run ledger's own spool grant folds in beside the fitted
  // rating — the shared [1,6] clamp still bounds the product.
  const runGrant = owner && owner.data && owner.data.swarmMods && owner.data.swarmMods.tetherLenMult;
  return clampTetherRatingMult(
    (Number.isFinite(raw) && raw > 0 ? raw : 1) * (Number.isFinite(runGrant) && runGrant > 0 ? runGrant : 1));
}

// Trophy-head break ceiling (ships.js derives it from a fitted module's loadCapacityMult). Only the
// two lines a Massline head throws read it; a malformed or absent value is exactly 1, and the
// multiplier is clamped to the same fail-closed band as every other tether rating lane.
// RW-01 winch brace (build_map §30.1): latched to a massive anchor with the reel run taut, the
// Massline is a stance, not a reach. The along-line component of a weapon's recoil impulse is
// routed into line load instead of hull velocity — the momentum transfers to the anchor, the
// load rides the same ordered warning/lease/snap channel as any other overload, and the brace
// can always snap. Authored against the emergent mass driver (slug momentum 9 × 340 = 3060 per
// shot): loadPerImpulse 12 puts one shot at ~36.7k load, so a sustained volley crosses the 75%
// near-break warning around the sixth shot and the snap ceiling shortly after, while the decay
// returns a released line to cold in a few seconds. The envelope is brace-specific on purpose:
// the ordinary tether_standard break rating stays near-unbreakable, and brace load only exists
// while a pilot deliberately fires through a taut line, so the fail-closed automatic-break
// policy for ordinary piloting mistakes is untouched.
const WINCH_BRACE = Object.freeze({
  // A line within 2 WU of its rest length is taut enough to brace.
  slackWu: 2,
  loadPerImpulse: 12,
  decayPerTick: 0.99423,
  nearBreakRatio: 0.75,
  snapLoad: 260_000,
});
export { WINCH_BRACE };

function isWinchBraceAnchor(entity) {
  if (!entity || entity.alive === false || !entity.pos) return false;
  const anchorType = entity.type === 'asteroid' || entity.type === 'station'
    || entity.data?.masslineAnchor === true;
  if (!anchorType) return false;
  const mass = Number(entity.physicsBody && entity.physicsBody.mass) || Number(entity.mass) || 0;
  return mass >= 1800;
}

// The sampled line takes precedence. A fresh latch can precede its first sample,
// and a restored line can precede both the sample and any attach receipt.
export function playerTetherLink(state, attachedId) {
  const byId = state.combat?.attachments?.byId;
  const playerId = state.playerId;
  if (!byId || playerId == null) return null;
  const tether = state.player?.tether;
  const sampled = tether?.active && byId[tether.attachmentId];
  if (isActiveAttachment(sampled) && sampled.ownerId === playerId) return sampled;

  const sockets = state.combat.entities?.[playerId]?.sockets;
  if (attachedId != null && isPlayerLine(byId[attachedId], playerId, sockets)) return byId[attachedId];
  for (const id in byId) {
    if (isPlayerLine(byId[id], playerId, sockets)) return byId[id];
  }
  return null;
}

function isPlayerLine(link, playerId, sockets) {
  if (!isActiveAttachment(link) || link.ownerId !== playerId) return false;
  // Clamps and snares can also be owned by the pilot. Legacy rows may lack sockets.
  const tags = sockets?.[link.sourceSocketId]?.tags;
  return !tags || tags.includes('tether_spool') || tags.includes('massline');
}

/** Resolve the winch brace for a hull about to take a recoil impulse: its live tether_standard
 *  running taut to a massive anchor (rock, station frame, or Mass Seed). Returns the
 *  attachment, the anchor, and the unit line axis (hull -> anchor); null when not braced. */
export function resolveWinchBrace(state, hullId) {
  const map = state && state.combat && state.combat.attachments && state.combat.attachments.byId;
  if (!map) return null;
  const hull = state.entities && state.entities.get ? state.entities.get(hullId) : null;
  if (!hull || !hull.pos || hull.alive === false) return null;
  // Same first-match order as Object.values(map) (integer-like keys first, then insertion),
  // without allocating the values array on every recoil/tick query.
  for (const id in map) {
    const attachment = map[id];
    if (attachment.state !== 'active' || attachment.defId !== 'tether_standard') continue;
    const anchorId = attachment.ownerId === hullId
      ? attachment.targetId
      : attachment.targetId === hullId ? attachment.ownerId : null;
    if (anchorId == null) continue;
    const anchor = state.entities.get(anchorId);
    if (!isWinchBraceAnchor(anchor)) continue;
    const dx = anchor.pos.x - hull.pos.x;
    const dz = anchor.pos.z - hull.pos.z;
    const distance = Math.hypot(dx, dz);
    if (!(distance > 1e-6) || distance < attachment.restLength - WINCH_BRACE.slackWu) continue;
    return { attachment, anchor, axisX: dx / distance, axisZ: dz / distance };
  }
  return null;
}

/** Split a recoil impulse against a resolved brace: the along-line component becomes line load
 *  plus a real impulse on the anchor; the perpendicular remainder still shoves the hull. */
export function routeRecoilThroughWinchBrace(state, hullId, impulse) {
  const brace = resolveWinchBrace(state, hullId);
  if (!brace) return null;
  const jx = Number.isFinite(impulse && impulse.x) ? impulse.x : 0;
  const jz = Number.isFinite(impulse && impulse.z) ? impulse.z : 0;
  const along = jx * brace.axisX + jz * brace.axisZ;
  const routedX = along * brace.axisX;
  const routedZ = along * brace.axisZ;
  if (along !== 0) {
    addStoredLineLoad(brace.attachment, Math.abs(along) * WINCH_BRACE.loadPerImpulse);
    queuePhysicsImpulse(brace.anchor, { x: routedX, z: routedZ },
      { tag: 'winch_brace_transfer', tick: state.tick, externalEffect: true });
  }
  return { brace, appliedX: jx - routedX, appliedZ: jz - routedZ, routedX, routedZ };
}

// Stored load is the deliberate reaction load a line carries on top of its measured tension: a
// braced recoil, a blade cut. It is graded on the same envelope as tension (WINCH_BRACE.snapLoad
// is its rating), can part any line after the warning, and bleeds at decayPerTick.
function addStoredLineLoad(attachment, load) {
  if (!attachment || !(load > 0)) return finite(attachment && attachment.braceLoadN);
  attachment.braceLoadN = Math.min(WINCH_BRACE.snapLoad * 2, finite(attachment.braceLoadN) + load);
  return attachment.braceLoadN;
}

const HEAD_LOAD_CAPACITY_DEF_IDS = Object.freeze(['tether_standard', 'attachment_twin_bridle']);
export function headLoadCapacityMultiplier(def, owner) {
  if (!def || !HEAD_LOAD_CAPACITY_DEF_IDS.includes(def.id)) return 1;
  const raw = owner && owner.data && owner.data.derived && owner.data.derived.masslineLoadCapacityMult;
  return clampTetherRatingMult(raw);
}
// Rope length is planar (XZ only), while drawing keeps the anchor height.
function anchorDistance(sourceWorld, targetWorld) {
  return Math.hypot(targetWorld.x - sourceWorld.x, targetWorld.z - sourceWorld.z);
}

function baseTetherMaxLength(def) {
  return Number.isFinite(def && def.maxLength) && def.maxLength > 0 ? def.maxLength : null;
}

/**
 * PT-FIX-C item 2 — the line's reach scale, the ONE number every reach reader shares: the policy
 * maxLength stamped on the attachment (and through it the Rapier joint's rest-length clamp) and
 * tetherGameplay's acquisition/latch/pair checks multiply the same number, so a 500 WU latch
 * stops being clamped back to 390 by the physics contract. Player-only: the pilot record is the
 * player's own, and an NPC owner never matches it.
 * Swarm's ranked Long Reel adds 25% per rank; Adventure's fitted Long Reel ranks count the same
 * (curve-27 moved the +50% node onto fitted rank 2), and a legacy rigger_long_reel node kept by a
 * save that predates the move still reads its +50% until the v30 migration lands it.
 */
export function tetherReachScale(state, owner) {
  if (!state || !owner || owner.id !== state.playerId) return 1;
  const pilot = activePilotRecord(state);
  return 1 + effectivePilotRank(pilot, SWARM_RANK_LONG_REEL_ID) * SWARM_RANK_LONG_REEL_PER_RANK;
}

export function effectiveTetherMaxLength(def, owner, state = null) {
  const base = baseTetherMaxLength(def);
  if (!(base > 0) || !def) return base;
  if (def.id === 'tether_standard') {
    const reach = owner && owner.id === state?.playerId ? lineClassReachScale(state?.lineProgression?.classIndex) : 1;
    // Bound the combined rating exactly as Continue does, before publishing any preview.
    return base * clampTetherRatingMult(standardTetherSpoolMultiplier(owner) * tetherReachScale(state, owner) * reach);
  }
  // The twin bridle is the pilot's second rope (rigger_second_line): it reaches as far as the
  // pilot's reel does, so the pair admission check and the joint never disagree either.
  if (def.id === 'attachment_twin_bridle') return base * tetherReachScale(state, owner);
  return base;
}

// Aim grace belongs to the catch, never to the paid-out length of the joint.
// The scorer, candidate collection and the submitted picture measure the same surface.
export function latchReachAllowance(target, maxLength) {
  return Math.max(0, finite(target?.radius)) + maxLength * INPUT_WINDOWS.rangeMarginFrac;
}

export function withinLatchReach(from, to, target, maxLength) {
  return !!from && !!to && maxLength > 0
    && Math.hypot(to.x - from.x, to.z - from.z) <= maxLength + latchReachAllowance(target, maxLength);
}

/** Resolve player spool strength from immutable attachment data. Ratings are max-folded by ships;
 *  this layer scales only the standard tether's break policy and never mutates the catalog. */
export function effectiveTetherBreak(def, owner) {
  const base = def && def.break ? def.break : null;
  if (!base) return null;
  // TOY CHEST T13 - an ace's trophy head holds heavier loads: the SAME break law (tension, impulse
  // and yank legs against one envelope), a higher ceiling. It touches only the two lines a Massline
  // head throws, never release impulse, spring or any stock-head number.
  const capacity = headLoadCapacityMultiplier(def, owner);
  if (!def || def.id !== 'tether_standard') {
    return capacity === 1 ? { ...base } : scaleBreakEnvelope(base, capacity);
  }
  return scaleBreakEnvelope(base, standardTetherSpoolMultiplier(owner) * capacity);
}

function scaleBreakEnvelope(base, mult) {
  return {
    ...base,
    maxTension: Number.isFinite(base.maxTension) ? base.maxTension * mult : base.maxTension,
    maxImpulse: Number.isFinite(base.maxImpulse) ? base.maxImpulse * mult : base.maxImpulse,
    maxYank: Number.isFinite(base.maxYank) ? base.maxYank * mult : base.maxYank,
  };
}

/** Resolve every player-facing tether capability from immutable catalog data. Strength, payout,
 * and reel rate are independent max-folded ratings; active attachments snapshot this policy at
 * creation so a refit cannot silently rewrite an already-deployed line. */
export function effectiveTetherPolicy(def, owner, state = null) {
  const baseReelRate = Number.isFinite(def && def.reelRate) ? def.reelRate : 0;
  if (!def || def.id !== 'tether_standard') {
    const maxLength = effectiveTetherMaxLength(def, owner, state);
    return {
      break: effectiveTetherBreak(def, owner),
      reelRate: baseReelRate,
      ...(maxLength == null ? {} : { maxLength }),
    };
  }
  const rawReel = owner && owner.data && owner.data.derived && owner.data.derived.tetherReelRateMult;
  // Fail-closed symmetric with the spool cap above (1..6): an unbounded reel multiplier lets a
  // stacked/load-derived mult move the joint hundreds of WU in one tick, which reads as a teleport
  // and destabilizes the solver. Ships max-fold reel at 1.8x today; the cap binds only corrupt data.
  const reelMult = clampTetherRatingMult(rawReel);
  const policy = {
    break: effectiveTetherBreak(def, owner),
    reelRate: baseReelRate * reelMult,
    maxLength: effectiveTetherMaxLength(def, owner, state),
    strengthRevision: STANDARD_TETHER_STRENGTH_REVISION,
    payoutRevision: STANDARD_TETHER_PAYOUT_REVISION,
  };
  const headId = owner && owner.data && owner.data.derived && owner.data.derived.masslineHeadId;
  if (!Object.hasOwn(SPECIALIZED_TETHER_HEADS, headId)) return policy;
  const head = SPECIALIZED_TETHER_HEADS[headId];
  return {
    ...policy,
    headId,
    spring: {
      ...((def && def.spring) || {}),
      ...head.spring,
    },
  };
}

/** Preserve a deployed line's snapshotted spool rating across Continue while rebasing saves made
 * before the normal-play durability contract. This prevents an old 1.05M policy from surviving in
 * a save as misleading strain telemetry, without letting a mid-deployment refit change its rating. */
export function rebasePersistedTetherPolicy(def, policy) {
  if (!def || def.id !== 'tether_standard' || !policy || typeof policy !== 'object') return policy;
  let rebased = policy;
  if (!(Number(policy.strengthRevision) >= STANDARD_TETHER_STRENGTH_REVISION)) {
    const savedBreak = policy.break && typeof policy.break === 'object' ? policy.break : {};
    const ratios = [
      Number(savedBreak.maxTension) / PREVIOUS_STANDARD_TETHER_BREAK.maxTension,
      Number(savedBreak.maxImpulse) / PREVIOUS_STANDARD_TETHER_BREAK.maxImpulse,
      Number(savedBreak.maxYank) / PREVIOUS_STANDARD_TETHER_BREAK.maxYank,
    ].filter((value) => Number.isFinite(value) && value > 0);
    const savedRating = clampTetherRatingMult(ratios.length ? Math.max(...ratios) : 1);
    rebased = {
      ...rebased,
      break: {
        ...(def.break || {}),
        ...savedBreak,
        maxTension: Number(def.break && def.break.maxTension) * savedRating,
        maxImpulse: Number(def.break && def.break.maxImpulse) * savedRating,
        maxYank: Number(def.break && def.break.maxYank) * savedRating,
      },
      strengthRevision: STANDARD_TETHER_STRENGTH_REVISION,
    };
  }

  const baseMaxLength = baseTetherMaxLength(def);
  if (baseMaxLength > 0) {
    const savedMaxLength = rebased.maxLength;
    const maximumSupportedLength = baseMaxLength * TETHER_RATING_MULT_MAX;
    const validSavedLength = typeof savedMaxLength === 'number'
      && Number.isFinite(savedMaxLength)
      && savedMaxLength >= baseMaxLength
      && savedMaxLength <= maximumSupportedLength;
    const normalizedMaxLength = validSavedLength ? savedMaxLength : baseMaxLength;
    if (savedMaxLength !== normalizedMaxLength
        || rebased.payoutRevision !== STANDARD_TETHER_PAYOUT_REVISION) {
      rebased = {
        ...rebased,
        maxLength: normalizedMaxLength,
        payoutRevision: STANDARD_TETHER_PAYOUT_REVISION,
      };
    }
  }
  // The reel-rate snapshot has the same persisted hole payout had: a save written before the
  // multiplier clamp (a48a898fc) carries an unbounded rate that survives Continue forever — and
  // no revision bump marks it, so the implied multiplier re-derives unconditionally through the
  // same fail-closed bound. In-envelope snapshots pass through bitwise, keeping the rebase an
  // identity no-op for current saves; malformed or out-of-envelope rates fold to base..cap.
  const baseReelRate = Number.isFinite(def.reelRate) && def.reelRate > 0 ? def.reelRate : null;
  if (baseReelRate != null) {
    const impliedMult = Number(rebased.reelRate) / baseReelRate;
    const withinEnvelope = Number.isFinite(impliedMult)
      && impliedMult >= TETHER_RATING_MULT_MIN
      && impliedMult <= TETHER_RATING_MULT_MAX;
    if (!withinEnvelope) {
      rebased = {
        ...rebased,
        reelRate: baseReelRate * clampTetherRatingMult(impliedMult),
      };
    }
  }
  return rebased;
}

/** A fitted head's snapshotted spring takes precedence over the base Line. The pilot's own line bucks. */
export function liveSpringOptions(def, policy, owner) {
  const spring = policy?.headId && policy.spring && typeof policy.spring === 'object'
    ? policy.spring : (owner?.isPlayer === true && def?.pilotSpring) || def?.spring;
  return { ...spring, canonicalizeReplay: false };
}

/** Automatic load breakage is fail-closed for every controller-backed Massline. Ordinary ships,
 * asteroids, payloads, and structures cannot turn a piloting mistake into a severed line. Both the
 * definition and a future station/singularity-scale endpoint must opt in explicitly; manual pilot
 * cut and subsystem-owned severing remain separate attachment-service paths. */
export function automaticMasslineBreakAllowed(def, owner, target) {
  if (entitySuppressesMasslineAutoBreak(owner) || entitySuppressesMasslineAutoBreak(target)) return false;
  const massline = def && def.massline;
  if (!massline || massline.enabled !== true) return true;
  if (massline.automaticBreakPolicy === 'extreme_load_only') {
    return entityEnablesExtremeMasslineBreak(owner) || entityEnablesExtremeMasslineBreak(target);
  }
  // A Massline definition must name an explicit supported failure policy. Omission is never
  // permission to restore the old load-induced snap behavior.
  return false;
}

// Builds the winch def that masslineController.stepMassline consumes. The rated tension comes from
// the attachment's live break policy (authored in combatDefs, widened by a fitted spool or trophy
// head) and is scaled by the pilot's Line Class; the reel policy comes from DEFAULT_MASSLINE_DEF.
// Heavy targets stall the winch through mass-ratio physics. The same rated tension is the one load
// envelope the line is graded on (lineEnvelopeFor), so the winch stall and the break agree.
const masslineDefs = new WeakMap();
function masslineDefFor(attachment, def, tetherPolicy, breakPolicy, lineClass) {
  const brk = breakPolicy || (def && def.break) || {};
  const reelRate = Number.isFinite(tetherPolicy && tetherPolicy.reelRate)
    ? tetherPolicy.reelRate
    : (Number.isFinite(def && def.reelRate) ? def.reelRate : null);
  const maxLength = Number.isFinite(tetherPolicy && tetherPolicy.maxLength)
    ? tetherPolicy.maxLength
    : (Number.isFinite(def && def.maxLength) ? def.maxLength : null);
  // Watch the effective values, including in-place policy edits and the
  // pilot's current Line Class. A saved/rebound attachment gets a fresh key.
  const minLength = Number.isFinite(def && def.minLength) ? def.minLength : undefined;
  const maxTension = Number.isFinite(brk.maxTension) ? brk.maxTension : 140;
  const cached = masslineDefs.get(attachment);
  if (cached && cached.lineClass === lineClass && cached.minLength === minLength
    && cached.maxLength === maxLength && cached.reelRate === reelRate
    && cached.maxTension === maxTension) return cached.value;
  const value = scaleMasslineDefForClass({
    minLength,
    maxLength: maxLength == null ? undefined : maxLength,
    reelInSpeed: reelRate == null ? undefined : reelRate,
    reelOutSpeed: reelRate == null ? undefined : reelRate,
    maxTension,
  }, lineClass, maxLength);
  masslineDefs.set(attachment, { lineClass, minLength, maxLength, reelRate, maxTension, value });
  return value;
}

// The envelope's authored timing. A winch line (massline block) may sit above its rating for its
// authored overloadGraceS (default LINE_ENVELOPE.winchGraceS) before it parts; a plain rope parts
// the first tick it is over once the warning has shown. catastrophicRatio is authored the same way.
function lineEnvelopeTiming(def) {
  const massline = def && def.massline && def.massline.enabled === true ? def.massline : null;
  const authoredGrace = massline ? Number(massline.overloadGraceS) : NaN;
  const graceS = massline
    ? (Number.isFinite(authoredGrace) && authoredGrace > 0 ? authoredGrace : LINE_ENVELOPE.winchGraceS)
    : 0;
  const authoredCat = massline ? Number(massline.catastrophicRatio) : NaN;
  return {
    graceTicks: Math.ceil(graceS / SIM_DT - 1e-6),
    catastrophicRatio: Number.isFinite(authoredCat) && authoredCat > 1 ? authoredCat : LINE_ENVELOPE.catastrophicRatio,
  };
}

// Read-only endpoint probes use the same stable order as listForEntity.
// A legacy attachment port may only implement the list operation.
export function findActiveAttachment(service, entity, accept, arg) {
  if (!entity || !service) return null;
  if (service.findActiveForEntity) return service.findActiveForEntity(entity, accept, arg);
  const rows = service.listForEntity?.(entity.id);
  if (rows) for (const row of rows) {
    if (isActiveAttachment(row) && (!accept || accept(row, entity, arg))) return row;
  }
  return null;
}

export function createAttachmentService(context) {
  const { state, catalog, helpers, bus } = context;

  // Physics uses the current roster. Keep broken lines available for history
  // reads without visiting them in each reconcile and telemetry pass.
  let orderedCache = EMPTY_ATTACHMENTS;
  let activeCache = EMPTY_ATTACHMENTS;
  let orderedFor = null;
  let orderedMap = null;
  let orderedRevision = -1;

  function orderedAttachments(activeOnly = false) {
    const container = state.combat && state.combat.attachments;
    const map = container && container.byId;
    if (!map || typeof map !== 'object') return EMPTY_ATTACHMENTS;
    const revision = container.revision;
    if (context.simLane === 'worker' || !Number.isSafeInteger(revision)) {
      // The presentation facade merges combat rows in place. Its worker's
      // revision can repeat across a restore, so read the mirrored map live.
      if (!hasAttachmentKeys(map)) return EMPTY_ATTACHMENTS;
      const rows = Object.values(map);
      return sortAttachments(activeOnly ? rows.filter(isActiveAttachment) : rows);
    }
    if (orderedFor !== container || orderedMap !== map || orderedRevision !== revision) {
      orderedCache = sortAttachments(Object.values(map));
      activeCache = orderedCache.filter(isActiveAttachment);
      orderedFor = container;
      orderedMap = map;
      orderedRevision = revision;
    }
    return activeOnly ? activeCache : orderedCache;
  }

  // Share the solved sample with the load envelope and tether presentation.
  const tickTelemetry = new Map();
  let telemetryTick = -1;

  function get(attachmentId) {
    return state.combat.attachments.byId[String(attachmentId)] || null;
  }

  function breakPolicy(attachmentId) {
    const attachment = get(attachmentId);
    if (!attachment) return null;
    const def = catalog.attachments.get(attachment.defId);
    if (!def) return null;
    return policyForAttachment(def, entity(attachment.ownerId), attachment).break;
  }

  function reelPolicy(attachmentId) {
    const attachment = get(attachmentId);
    if (!attachment) return null;
    const def = catalog.attachments.get(attachment.defId);
    if (!def) return null;
    return policyForAttachment(def, entity(attachment.ownerId), attachment);
  }

  // Read-only save validation uses the same effective inputs as reconstruction. Policy
  // rebasing may replace tetherPolicy, so resolve against a scratch semantic record.
  function physicsContract(attachmentId) {
    const attachment = get(attachmentId);
    if (!attachment || attachment.state !== 'active') return null;
    const def = catalog.attachments.get(attachment.defId);
    const owner = entity(attachment.ownerId), target = entity(attachment.targetId);
    if (!def || !owner || owner.alive === false || !target || target.alive === false
      || owner === target || occupantMismatch(owner, attachment.ownerGeneration)
      || occupantMismatch(target, attachment.targetGeneration)) return null;
    const sourceAnchor = validLocalPoint(attachment.sourceAnchorLocal);
    const targetAnchor = validLocalPoint(attachment.targetAnchorLocal);
    if (!sourceAnchor || !targetAnchor) return null;
    const sourceWorld = entityLocalPointToWorld(owner, sourceAnchor);
    const targetWorld = entityLocalPointToWorld(target, targetAnchor);
    const scratch = { ...attachment, tetherPolicy: cloneSerializableRecord(attachment.tetherPolicy) };
    return physicsPolicy(scratch, def, owner, target,
      anchorDistance(sourceWorld, targetWorld));
  }

  function create(spec) {
    const def = catalog.attachments.get(spec && spec.defId);
    const owner = entity(spec && spec.ownerId);
    const target = entity(spec && spec.targetId);
    const controllerId = spec && spec.controllerId != null ? spec.controllerId : null;
    const controller = controllerId == null ? null : entity(controllerId);
    const physics = combatPhysics();
    if (!def) return fail('unknown_attachment_def');
    if (!owner || !owner.alive) return fail('owner_missing');
    if (!target || !target.alive || target.id === owner.id) return fail('target_missing');
    if (controllerId != null && (!controller || controller.alive === false)) return fail('controller_missing');
    if (!physics || typeof physics.createAttachment !== 'function') return fail('physics_port_unavailable');

    const orchardRefusal = orchardAttachmentRefusal(state, owner, target, spec);
    if (orchardRefusal) return fail(orchardRefusal);
    const ownerRuntime = ensureCombatant(state, owner, catalog);
    const targetRuntime = ensureCombatant(state, target, catalog);
    const sourceSocket = selectSocket(ownerRuntime, def.sourceSocketTags, spec.sourceSocketId, owner.id);
    const targetSocket = selectSocket(targetRuntime, def.targetSocketTags, spec.targetSocketId, target.id);
    if (!sourceSocket) return fail('source_socket_unavailable');
    if (!targetSocket) return fail('target_socket_unavailable');

    if (def.limits && Number.isInteger(def.limits.maxPerOwner)) {
      // Early-exit count: the verdict only needs "at cap", and an unlimited def pays no scan.
      const cap = def.limits.maxPerOwner;
      let activeOwned = 0;
      for (const attachment of orderedAttachments(true)) {
        if (attachment.ownerId === owner.id && attachment.defId === def.id && ++activeOwned >= cap) break;
      }
      if (activeOwned >= cap) return fail('owner_attachment_limit');
    }

    const id = `att_${String(state.combat.attachments.nextId++).padStart(6, '0')}`;
    const requestedSourceWorld = validWorldPoint(spec && spec.sourceWorld);
    const requestedTargetWorld = validWorldPoint(spec && spec.targetWorld);
    const sourceWorld = requestedSourceWorld || socketWorldPosition(owner, sourceSocket);
    const targetWorld = requestedTargetWorld || socketWorldPosition(target, targetSocket);
    const restLength = anchorDistance(sourceWorld, targetWorld);
    const attachment = {
      id,
      defId: def.id,
      ownerId: owner.id,
      targetId: target.id,
      ...(controller ? { controllerId: controller.id } : {}),
      ...(typeof (spec && spec.controlMode) === 'string' ? { controlMode: spec.controlMode } : {}),
      // Occupant-generation stamps pin each endpoint to the body that held the id at create
      // time. Entity ids recycle through freeIds, so a bare numeric id can name a replacement
      // one tick later; these tokens are what let the orphan sweep and deferred destruction
      // receipts distinguish "the endpoint is gone" from "the id moved to a new occupant".
      // Null means the body was never stamped (fixture-authored) — treated as unprovable, so
      // pre-fixtures and legacy records keep their existing id-only behavior.
      ownerGeneration: occupantGenerationOf(owner),
      targetGeneration: occupantGenerationOf(target),
      controllerGeneration: controller ? occupantGenerationOf(controller) : null,
      sourceSocketId: sourceSocket.id,
      targetSocketId: targetSocket.id,
      sourceAnchorLocal: requestedSourceWorld
        ? worldPointToEntityLocal(owner, sourceWorld)
        : socketLocalPosition(owner, sourceSocket),
      targetAnchorLocal: requestedTargetWorld
        ? worldPointToEntityLocal(target, targetWorld)
        : socketLocalPosition(target, targetSocket),
      physicsHandle: null,
      state: 'active',
      createdTick: state.tick,
      brokenTick: null,
      breakReason: null,
      restLength,
      lastTension: 0,
      lastImpulse: 0,
      braceLoadN: 0,
      nearBreakWarned: false,
      actionInstanceId: spec.actionInstanceId || null,
      tetherPolicy: effectiveTetherPolicy(def, controller || owner, state),
    };
    // A body grabbed out of the light swarm was born this tick: the joint has to admit it itself.
    const physicsResult = createPhysicsAttachment(attachment, def, target.data?.lightRow ? target : null);
    if (!physicsResult.ok) return fail(physicsResult.reason, physicsResult.error);
    attachment.physicsHandle = serializableHandle(physicsResult.physicsHandle);
    state.combat.attachments.byId[id] = attachment;
    noteAttachmentRosterChanged(state.combat.attachments);
    appendCombatTrace(state.combat, state.tick, 'attachment.created', {
      actorId: owner.id,
      ...(controller ? { controllerId: controller.id } : {}),
      ...(typeof (spec && spec.controlMode) === 'string' ? { controlMode: spec.controlMode } : {}),
      targetId: target.id,
      attachmentId: id,
      attachmentDefId: def.id,
      sourceSocketId: sourceSocket.id,
      targetSocketId: targetSocket.id,
      restLength,
      cueId: def.cues && def.cues.created,
    });
    if (bus) bus.emit('tether:attached', {
      actorId: owner.id,
      ownerGeneration: attachment.ownerGeneration,
      ...(controller ? { controllerId: controller.id } : {}),
      ...(typeof (spec && spec.controlMode) === 'string' ? { controlMode: spec.controlMode } : {}),
      targetId: target.id,
      targetGeneration: attachment.targetGeneration,
      sourceX: sourceWorld.x,
      sourceZ: sourceWorld.z,
      targetX: targetWorld.x,
      targetZ: targetWorld.z,
      attachmentId: id,
      attachmentDefId: def.id,
      sourceSocketId: sourceSocket.id,
      targetSocketId: targetSocket.id,
      restLength,
      cueId: def.cues && def.cues.created,
    });
    return { ok: true, attachment };
  }

  function reel(attachmentId, restLengthDelta, minRestLength = 0) {
    const attachment = get(attachmentId);
    const physics = combatPhysics();
    if (!attachment || attachment.state !== 'active') return fail('attachment_missing');
    if (!physics || typeof physics.setAttachmentReel !== 'function') return fail('physics_port_unavailable');
    const policy = reelPolicy(attachmentId);
    const next = Math.min(policy?.maxLength ?? Infinity,
      Math.max(Math.max(0, Number(minRestLength) || 0), attachment.restLength + (Number(restLengthDelta) || 0)));
    const nextReelRevision = Math.max(0, Math.trunc(Number(attachment.reelRevision) || 0)) + 1;
    try {
      const accepted = physics.setAttachmentReel({
        attachmentId: attachment.id,
        physicsHandle: attachment.physicsHandle,
        restLength: next,
        previousRestLength: attachment.restLength,
        reelRevision: nextReelRevision,
        springState: attachment.physicsSpringState,
        tick: state.tick,
      });
      if (accepted === false) return fail('physics_reel_rejected');
      const acceptedRestLength = accepted && typeof accepted === 'object' && Number.isFinite(accepted.restLength)
        ? accepted.restLength
        : next;
      const before = attachment.restLength;
      attachment.restLength = acceptedRestLength;
      attachment.reelRevision = nextReelRevision;
      attachment.lastReelTick = state.tick;
      if (attachment.masslineRuntime) {
        attachment.masslineRuntime.restLength = acceptedRestLength;
        attachment.masslineRuntime.targetLength = acceptedRestLength;
        attachment.masslineRuntime.reelVelocity = 0;
      }
      appendCombatTrace(state.combat, state.tick, 'attachment.reel', {
        actorId: attachment.ownerId,
        targetId: attachment.targetId,
        attachmentId: attachment.id,
        before,
        after: acceptedRestLength,
      });
      if (bus) bus.emit('tether:reel', {
        actorId: attachment.ownerId,
        targetId: attachment.targetId,
        attachmentId: attachment.id,
        before,
        after: acceptedRestLength,
      });
      return { ok: true, attachment };
    } catch (error) {
      return fail('physics_reel_failed', error);
    }
  }

  function cut(attachmentId, actorId, reason = 'cut') {
    const attachment = get(attachmentId);
    if (!attachment || attachment.state !== 'active') return fail('attachment_missing');
    if (actorId != null && !actorControlsAttachment(attachment, actorId)) return fail('not_attachment_owner');
    return breakAttachment(attachment, reason, actorId);
  }

  function breakAttachment(attachmentOrId, reason = 'break', actorId = null, telemetry = null) {
    const attachment = typeof attachmentOrId === 'string' ? get(attachmentOrId) : attachmentOrId;
    const physics = combatPhysics();
    if (!attachment || attachment.state !== 'active') return fail('attachment_missing');
    // OPENING-1b training wheels: the first loose rock holds its line against strain until the first throw.
    if (trainingWheelsHold(state, state.entities && state.entities.get(attachment.targetId), reason)) return fail('training_wheels');
    if (physics && typeof physics.cutAttachment === 'function') {
      try {
        physics.cutAttachment({
          attachmentId: attachment.id,
          physicsHandle: attachment.physicsHandle,
          reason,
          tick: state.tick,
        });
      } catch (error) {
        // Do NOT leave the record 'active' when the physics cut throws (typically a stale body
        // after the target despawned). An active record with an ungovernable joint is the
        // immortal-ghost-tether bug: reconcilePhysics resurrects the joint every tick, the
        // owner-limit then blocks all future latches, and no input can ever cut it. Mark broken,
        // trace the failure, and let reconcile/liveness sweeps skip broken records.
        appendCombatTrace(state.combat, state.tick, 'attachment.physicsCutFailed', {
          actorId: actorId == null ? attachment.ownerId : actorId,
          attachmentId: attachment.id,
          reason,
          error: error && error.message ? String(error.message) : 'unknown',
        });
      }
    } else if (reason !== 'physics_break') {
      return fail('physics_port_unavailable');
    }
    attachment.state = 'broken';
    noteAttachmentRosterChanged(state.combat.attachments);
    attachment.brokenTick = state.tick;
    attachment.breakReason = reason;
    if (telemetry) {
      attachment.lastTension = finite(telemetry.tension);
      attachment.lastImpulse = finite(telemetry.impulse);
      attachment.lastYank = Math.abs(finite(telemetry.yank));
    }
    const def = catalog.attachments.get(attachment.defId);
    appendCombatTrace(state.combat, state.tick, 'attachment.broken', {
      actorId: actorId == null ? attachment.ownerId : actorId,
      targetId: attachment.targetId,
      attachmentId: attachment.id,
      attachmentDefId: attachment.defId,
      reason,
      tension: attachment.lastTension,
      impulse: attachment.lastImpulse,
      cueId: def && def.cues && def.cues.broken,
    });
    if (bus) bus.emit('tether:broken', {
      actorId: actorId == null ? attachment.ownerId : actorId,
      ownerId: attachment.ownerId != null ? attachment.ownerId : null,
      controllerId: attachment.controllerId != null ? attachment.controllerId : null,
      targetId: attachment.targetId,
      ownerGeneration: attachment.ownerGeneration,
      targetGeneration: attachment.targetGeneration,
      attachmentId: attachment.id,
      reason,
      tension: attachment.lastTension,
      impulse: attachment.lastImpulse,
      cueId: def && def.cues && def.cues.broken,
    });
    const roster = state.combat.attachments;
    if (pruneBrokenAttachmentHistory(roster.byId)) noteAttachmentRosterChanged(roster);
    return { ok: true, attachment };
  }

  function breakOwnedBy(ownerId, reason = 'owner_disabled') {
    const broken = [];
    for (const attachment of orderedAttachments(true)) {
      if (attachment.state !== 'active'
          || (attachment.ownerId !== ownerId && attachment.controllerId !== ownerId)) continue;
      const result = breakAttachment(attachment, reason, ownerId);
      if (result.ok) broken.push(attachment.id);
    }
    return broken;
  }

  // Liveness sweep: an attachment whose owner or target no longer exists (despawned pickup,
  // mined-out asteroid, killed ship) must break — never persist as an invisible anchor. Runs
  // before physics reconcile so a dead-ended joint is cut instead of resurrected.
  function breakOrphans() {
    let broken = 0;
    for (const attachment of orderedAttachments(true)) {
      if (!attachment || attachment.state !== 'active') continue;
      const owner = entity(attachment.ownerId);
      const target = entity(attachment.targetId);
      const controller = attachment.controllerId == null ? null : entity(attachment.controllerId);
      // Orphaned = the entity is GONE (despawned) or explicitly dead (alive === false). An entity
      // without an `alive` field (harness stubs, minimal records) is NOT an orphan — only a
      // positive death signal or a missing record may break a line. A recorded generation that
      // no longer matches the live occupant is the same kind of loss: the id was recycled and
      // the body this record binds is gone even though a replacement sits in the map.
      const ownerLost = !owner || owner.alive === false || occupantMismatch(owner, attachment.ownerGeneration);
      const targetLost = !target || target.alive === false || occupantMismatch(target, attachment.targetGeneration);
      const controllerLost = attachment.controllerId != null
        && (!controller || controller.alive === false || occupantMismatch(controller, attachment.controllerGeneration));
      if (!ownerLost && !targetLost && !controllerLost) continue;
      // Owner death is an endpoint loss, not a target loss — keep the reason inside the
      // recognized endpoint vocabulary so cues/labels stay honest about which side died.
      const reason = ownerLost ? 'endpoint_lost' : (targetLost ? 'target_lost' : 'controller_lost');
      const result = breakAttachment(attachment, reason, attachment.controllerId ?? attachment.ownerId);
      if (result.ok) broken++;
    }
    return broken;
  }

  function reconcilePhysics(beforeSolve = false) {
    if (orderedAttachments(true).length === 0) {
      tickTelemetry.clear();
      return { recreated: 0, pending: 0 };
    }
    const physics = combatPhysics();
    if (!physics || typeof physics.createAttachment !== 'function' || typeof physics.getAttachmentTelemetry !== 'function') {
      return { recreated: 0, pending: 0 };
    }
    breakOrphans();
    tickTelemetry.clear();
    telemetryTick = state.tick;
    let recreated = 0;
    let pending = 0;
    // Only player lines have readers between reconciliation and the solve.
    // NPC lines still need a live joint now, but sample their load after it
    // has actually changed. Older ports retain the telemetry lookup.
    const probe = beforeSolve === true && typeof physics.hasAttachment === 'function';
    const pilot = state.playerId;
    for (const attachment of orderedAttachments(true)) {
      if (!attachment || attachment.state !== 'active') continue;
      let telemetry = null;
      try {
        if (probe && attachment.ownerId !== pilot && attachment.targetId !== pilot
          && attachment.controllerId !== pilot && physics.hasAttachment(attachment.id)) continue;
        telemetry = physics.getAttachmentTelemetry({
          attachmentId: attachment.id,
          physicsHandle: attachment.physicsHandle,
          tick: state.tick,
        });
      } catch (_) {
        telemetry = null;
      }
      // Only live reads are shared: a null probe means reconcile may recreate the joint, queried fresh later.
      // A load rebuilds the native joint by itself, so a live line with no handle gets its own back here.
      if (telemetry) { tickTelemetry.set(attachment.id, telemetry); attachment.physicsHandle ||= { id: attachment.id }; }
      if (telemetry) continue;
      const def = catalog.attachments.get(attachment.defId);
      if (!def) { pending++; continue; }
      const result = createPhysicsAttachment(attachment, def);
      if (!result.ok) {
        // endpoint_stale is terminal, not retryable: the id still maps to a live occupant but
        // it is a different body than this record binds. Break it now — next tick's orphan
        // sweep would catch it anyway, but leaving it active for a tick lets reconcile and
        // telemetry treat the replacement as the line's endpoint in the meantime.
        if (result.reason === 'endpoint_stale') {
          breakAttachment(attachment, 'endpoint_lost', attachment.controllerId ?? attachment.ownerId);
          continue;
        }
        pending++;
        continue;
      }
      attachment.physicsHandle = serializableHandle(result.physicsHandle);
      recreated++;
      appendCombatTrace(state.combat, state.tick, 'attachment.physicsReconciled', {
        actorId: attachment.ownerId,
        targetId: attachment.targetId,
        attachmentId: attachment.id,
        attachmentDefId: attachment.defId,
      });
    }
    return { recreated, pending };
  }

  function transfer(attachmentId, fromOwnerId, toOwnerId) {
    const attachment = get(attachmentId);
    const def = attachment && catalog.attachments.get(attachment.defId);
    if (!attachment || attachment.state !== 'active') return fail('attachment_missing');
    if (attachment.ownerId !== fromOwnerId) return fail('not_attachment_owner');
    if (!def || !def.ownership || !def.ownership.transferable) return fail('ownership_not_transferable');
    const nextOwner = entity(toOwnerId);
    if (!nextOwner || nextOwner.alive === false) return fail('new_owner_missing');
    const orchardRefusal = orchardAttachmentRefusal(state,entity(attachment.ownerId),entity(attachment.targetId),{})
      || orchardAttachmentRefusal(state,nextOwner,entity(attachment.targetId),{});
    if (orchardRefusal) return fail(orchardRefusal);
    const nextRuntime = ensureCombatant(state, nextOwner, catalog);
    const nextSocket = selectSocket(nextRuntime, def.sourceSocketTags, null, nextOwner.id, attachment.id);
    if (!nextSocket) return fail('source_socket_unavailable');
    const physics = combatPhysics();
    if (!physics || typeof physics.cutAttachment !== 'function' || typeof physics.createAttachment !== 'function') {
      return fail('physics_port_unavailable');
    }
    const previous = {
      ownerId: attachment.ownerId,
      ownerGeneration: attachment.ownerGeneration,
      sourceSocketId: attachment.sourceSocketId,
      sourceAnchorLocal: attachment.sourceAnchorLocal && { ...attachment.sourceAnchorLocal },
    };
    try {
      const released = physics.cutAttachment({
        attachmentId: attachment.id,
        physicsHandle: attachment.physicsHandle,
        reason: 'owner_transfer',
        tick: state.tick,
      });
      if (released === false) return fail('physics_transfer_cut_rejected');
    } catch (error) {
      return fail('physics_transfer_cut_failed', error);
    }
    attachment.ownerId = toOwnerId;
    attachment.ownerGeneration = occupantGenerationOf(nextOwner);
    attachment.sourceSocketId = nextSocket.id;
    attachment.sourceAnchorLocal = socketLocalPosition(nextOwner, nextSocket);
    attachment.physicsHandle = null;
    const rebound = createPhysicsAttachment(attachment, def);
    if (!rebound.ok) {
      attachment.ownerId = previous.ownerId;
      attachment.ownerGeneration = previous.ownerGeneration;
      attachment.sourceSocketId = previous.sourceSocketId;
      attachment.sourceAnchorLocal = previous.sourceAnchorLocal;
      const rollback = createPhysicsAttachment(attachment, def);
      if (!rollback.ok) {
        attachment.physicsHandle = null;
        breakAttachment(attachment, 'physics_transfer_rollback_failed', previous.ownerId);
        return fail('physics_transfer_rollback_failed', rollback.error || rebound.error);
      }
      attachment.physicsHandle = serializableHandle(rollback.physicsHandle);
      return fail('physics_transfer_rebind_failed', rebound.error);
    }
    attachment.physicsHandle = serializableHandle(rebound.physicsHandle);
    noteAttachmentRosterChanged(state.combat.attachments);
    appendCombatTrace(state.combat, state.tick, 'attachment.ownerTransferred', {
      actorId: fromOwnerId,
      targetId: toOwnerId,
      attachmentId,
    });
    return { ok: true, attachment };
  }

  /** Atomically retopologize an existing line through the same SG-02 attachment authority.
   *
   * This is the transaction primitive used by player-commanded remote Massline heads. It changes
   * only the two constraint endpoints and immutable deployment metadata. It never writes a body
   * pose, velocity, thrust, facing, or reel command. Both replacement endpoints and their sockets
   * are revalidated before the old joint is released; a rejected replacement recreates the exact
   * prior joint or fails closed as a broken attachment if even that rollback is unavailable. */
  function rebind(attachmentId, actorId, spec = {}) {
    const attachment = get(attachmentId);
    if (!attachment || attachment.state !== 'active') return fail('attachment_missing');
    if (actorId != null && !actorControlsAttachment(attachment, actorId)) return fail('not_attachment_owner');

    const nextDef = catalog.attachments.get(spec.defId || attachment.defId);
    const nextOwner = entity(spec.ownerId == null ? attachment.ownerId : spec.ownerId);
    const nextTarget = entity(spec.targetId == null ? attachment.targetId : spec.targetId);
    const nextControllerId = Object.prototype.hasOwnProperty.call(spec, 'controllerId')
      ? spec.controllerId
      : attachment.controllerId;
    const nextController = nextControllerId == null ? null : entity(nextControllerId);
    const physics = combatPhysics();
    if (!nextDef) return fail('unknown_attachment_def');
    if (!nextOwner || nextOwner.alive === false) return fail('owner_missing');
    if (!nextTarget || nextTarget.alive === false || nextTarget.id === nextOwner.id) return fail('target_missing');
    if (nextControllerId != null && (!nextController || nextController.alive === false)) return fail('controller_missing');
    if (!physics || typeof physics.cutAttachment !== 'function' || typeof physics.createAttachment !== 'function') {
      return fail('physics_port_unavailable');
    }

    const orchardRefusal = orchardAttachmentRefusal(state,entity(attachment.ownerId),entity(attachment.targetId),{})
      || orchardAttachmentRefusal(state,nextOwner,nextTarget,spec);
    if (orchardRefusal) return fail(orchardRefusal);
    const ownerRuntime = ensureCombatant(state, nextOwner, catalog);
    const targetRuntime = ensureCombatant(state, nextTarget, catalog);
    const sourceSocket = selectSocket(
      ownerRuntime,
      nextDef.sourceSocketTags,
      spec.sourceSocketId || null,
      nextOwner.id,
      attachment.id,
    );
    const targetSocket = selectSocket(
      targetRuntime,
      nextDef.targetSocketTags,
      spec.targetSocketId || null,
      nextTarget.id,
      attachment.id,
    );
    if (!sourceSocket) return fail('source_socket_unavailable');
    if (!targetSocket) return fail('target_socket_unavailable');

    if (nextDef.limits && Number.isInteger(nextDef.limits.maxPerOwner)) {
      // Early-exit count, self excluded exactly as the base filter excluded it.
      const cap = nextDef.limits.maxPerOwner;
      let activeOwned = 0;
      for (const candidate of orderedAttachments(true)) {
        if (candidate.id !== attachment.id
          && candidate.ownerId === nextOwner.id
          && candidate.defId === nextDef.id && ++activeOwned >= cap) break;
      }
      if (activeOwned >= cap) return fail('owner_attachment_limit');
    }

    const sourceWorld = validWorldPoint(spec.sourceWorld) || socketWorldPosition(nextOwner, sourceSocket);
    const targetAnchorLocal = validLocalPoint(spec.targetAnchorLocal);
    const targetWorld = validWorldPoint(spec.targetWorld) || (targetAnchorLocal
      ? entityLocalPointToWorld(nextTarget, targetAnchorLocal)
      : socketWorldPosition(nextTarget, targetSocket));
    const previous = attachmentRebindSnapshot(attachment);
    try {
      const released = physics.cutAttachment({
        attachmentId: attachment.id,
        physicsHandle: attachment.physicsHandle,
        reason: 'endpoint_rebind',
        tick: state.tick,
      });
      if (released === false) return fail('physics_rebind_cut_rejected');
    } catch (error) {
      return fail('physics_rebind_cut_failed', error);
    }

    attachment.defId = nextDef.id;
    attachment.ownerId = nextOwner.id;
    attachment.targetId = nextTarget.id;
    attachment.ownerGeneration = occupantGenerationOf(nextOwner);
    attachment.targetGeneration = occupantGenerationOf(nextTarget);
    attachment.controllerGeneration = nextController ? occupantGenerationOf(nextController) : null;
    if (nextController) attachment.controllerId = nextController.id;
    else delete attachment.controllerId;
    if (typeof spec.controlMode === 'string') attachment.controlMode = spec.controlMode;
    attachment.sourceSocketId = sourceSocket.id;
    attachment.targetSocketId = targetSocket.id;
    attachment.sourceAnchorLocal = validWorldPoint(spec.sourceWorld)
      ? worldPointToEntityLocal(nextOwner, sourceWorld)
      : socketLocalPosition(nextOwner, sourceSocket);
    attachment.targetAnchorLocal = validWorldPoint(spec.targetWorld)
      ? worldPointToEntityLocal(nextTarget, targetWorld)
      : targetAnchorLocal || socketLocalPosition(nextTarget, targetSocket);
    attachment.restLength = Number.isFinite(spec.restLength) && spec.restLength >= 0
      ? spec.restLength : anchorDistance(sourceWorld, targetWorld);
    attachment.physicsHandle = null;
    const carrySocket = spec.carrySocket === true && nextDef.id === previous.defId
      && nextOwner.id === previous.ownerId && nextTarget.type === 'wreck';
    if (!carrySocket) {
      attachment.reelRevision = 0;
      attachment.lastReelTick = null;
      attachment.masslineRuntime = null;
    }
    attachment.lastTension = 0;
    attachment.lastImpulse = 0;
    attachment.lastYank = 0;
    attachment.braceLoadN = 0;
    attachment.nearBreakWarned = false;
    attachment.breakWarningUntilTick = null;
    attachment.overloadTicks = 0;
    attachment.loadRatio = 0;
    attachment.physicsSpringState = null;
    attachment.masslineTelemetry = null;
    if (nextDef.id !== previous.defId || nextOwner.id !== previous.ownerId
        || (nextController?.id ?? null) !== previous.controllerId) {
      attachment.tetherPolicy = effectiveTetherPolicy(
        nextDef,
        nextController || nextOwner,
        state,
      );
    }

    const rebound = createPhysicsAttachment(attachment, nextDef, nextTarget);
    if (!rebound.ok) {
      restoreAttachmentRebindSnapshot(attachment, previous);
      const previousDef = catalog.attachments.get(previous.defId);
      const rollback = previousDef ? createPhysicsAttachment(attachment, previousDef) : null;
      if (!rollback || !rollback.ok) {
        attachment.physicsHandle = null;
        breakAttachment(attachment, 'physics_rebind_rollback_failed', actorId);
        return fail('physics_rebind_rollback_failed', (rollback && rollback.error) || rebound.error);
      }
      attachment.physicsHandle = serializableHandle(rollback.physicsHandle);
      return fail('physics_rebind_rejected', rebound.error);
    }

    attachment.physicsHandle = serializableHandle(rebound.physicsHandle);
    tickTelemetry.delete(attachment.id); // any same-tick sample belongs to the old target's mass
    noteAttachmentRosterChanged(state.combat.attachments);
    appendCombatTrace(state.combat, state.tick, 'attachment.rebound', {
      actorId: actorId == null ? attachment.controllerId ?? attachment.ownerId : actorId,
      attachmentId: attachment.id,
      attachmentDefId: attachment.defId,
      previousOwnerId: previous.ownerId,
      previousTargetId: previous.targetId,
      ownerId: attachment.ownerId,
      targetId: attachment.targetId,
      controllerId: attachment.controllerId,
      controlMode: attachment.controlMode,
      restLength: attachment.restLength,
    });
    if (bus) bus.emit('tether:rebound', {
      ...(carrySocket ? { socketCarried: true } : {}),
      actorId: actorId == null ? attachment.controllerId ?? attachment.ownerId : actorId,
      attachmentId: attachment.id,
      attachmentDefId: attachment.defId,
      previousOwnerId: previous.ownerId,
      previousTargetId: previous.targetId,
      ownerId: attachment.ownerId,
      targetId: attachment.targetId,
      controllerId: attachment.controllerId,
      controlMode: attachment.controlMode,
      restLength: attachment.restLength,
    });
    return { ok: true, attachment };
  }

  // One solved sample for the load envelope, the cable and the release sound.
  // Rebinding invalidates it. No telemetry escapes into the save.
  function solvedTelemetry(attachmentId) {
    return telemetryTick === state.tick ? tickTelemetry.get(attachmentId) : null;
  }

  function updateTelemetryAndBreak() {
    const active = orderedAttachments(true);
    if (active.length === 0) return;
    const physics = combatPhysics();
    if (!physics || typeof physics.getAttachmentTelemetry !== 'function') return;
    for (const attachment of active) {
      if (attachment.state !== 'active') continue;
      const def = catalog.attachments.get(attachment.defId);
      if (!def) continue;
      const owner = entity(attachment.ownerId);
      const target = entity(attachment.targetId);
      const breakPolicy = policyForAttachment(def, owner, attachment).break;
      let telemetry = solvedTelemetry(attachment.id);
      if (!telemetry) {
        try {
          telemetry = physics.getAttachmentTelemetry({ attachmentId: attachment.id, physicsHandle: attachment.physicsHandle, tick: state.tick });
        } catch (_) {
          continue;
        }
        if (!telemetry) continue;
        if (telemetryTick !== state.tick) {
          tickTelemetry.clear();
          telemetryTick = state.tick;
        }
        tickTelemetry.set(attachment.id, telemetry);
      }
      attachment.lastTension = finite(telemetry.tension);
      attachment.lastImpulse = finite(telemetry.impulse);
      attachment.lastYank = Math.abs(finite(telemetry.yank));
      attachment.physicsSpringState = telemetry.springState && typeof telemetry.springState === 'object'
        ? { ...telemetry.springState }
        : null;
      const grace = Math.max(0, Number(breakPolicy && breakPolicy.graceTicks) || 0);

      const pastCreationGrace = state.tick - attachment.createdTick >= grace;
      // Ordinary endpoints are manual-only: their tension is read, never failed. The contest,
      // brace and rescue modes and explicit extreme endpoints opt their tension into failure.
      const automaticBreak = attachment.controlMode === 'bounty_contest'
        || attachment.controlMode === 'wingman_brace'
        || attachment.controlMode === 'squad_rescue'
        || automaticMasslineBreakAllowed(def, owner, target);

      // The winch (Massline defs only): one step per fixed tick, applying its rest-length command to
      // the joint. Rapier still owns momentum exchange (mass-ratio-driven swing/reel); the winch never
      // cuts. Its rated tension — break policy (fitted spool/trophy head) x the player's Line Class —
      // is the rating the envelope below grades the line by, so the stall and the break agree.
      let ratedTension = Number(breakPolicy && breakPolicy.maxTension);
      if (def.massline && def.massline.enabled) {
        const activePolicy = policyForAttachment(def, owner, attachment);
        // OVH-07: the player's own Line scales its rope budget with Line Class (Class I is
        // bit-identical to the authored envelope). NPC lines never scale.
        const lineClassIndex = attachment.ownerId === state.playerId
          ? (state.lineProgression && state.lineProgression.classIndex) || 1 : 1;
        const masslineDef = masslineDefFor(attachment, def, activePolicy, breakPolicy, lineClassIndex);
        ratedTension = masslineDef.maxTension;
        if (pastCreationGrace) stepWinch(attachment, masslineDef, telemetry, owner, target, physics);
      }

      // The one load envelope: measured tension and stored reaction load (a braced recoil, a blade
      // cut) graded against the line's rating. It sings at 75 %, holds a 15-tick warning before any
      // break, and parts only above its rating for longer than its authored grace (or past the
      // catastrophic ratio). This is the only place a line fails under load.
      const timing = lineEnvelopeTiming(def);
      const envelope = stepLineEnvelope(attachment, {
        tick: state.tick,
        tension: attachment.lastTension,
        ratedTension,
        tensionCanBreak: automaticBreak && pastCreationGrace,
        storedLoad: finite(attachment.braceLoadN),
        storedRating: WINCH_BRACE.snapLoad,
        graceTicks: timing.graceTicks,
        catastrophicRatio: timing.catastrophicRatio,
      });
      attachment.loadRatio = envelope.loadRatio;
      attachment.overloadTicks = envelope.overloadTicks;
      attachment.nearBreakWarned = envelope.nearBreakWarned;
      attachment.breakWarningUntilTick = envelope.breakWarningUntilTick;
      if (envelope.warn && bus) {
        bus.emit('tether:nearBreak', {
          actorId: attachment.ownerId,
          targetId: attachment.targetId,
          attachmentId: attachment.id,
          attachmentDefId: attachment.defId,
          tension: attachment.lastTension,
          impulse: attachment.lastImpulse,
          yank: attachment.lastYank,
          ratio: envelope.failRatio,
          warningUntilTick: attachment.breakWarningUntilTick,
          ...(envelope.storedDominant ? { brace: true, braceLoad: attachment.braceLoadN } : {}),
        });
      }
      if (envelope.cut) {
        // One public reason for every load failure. A break is never a release: it carries no
        // throw credit (combat/statuses.js keys thrown releases on the deliberate 'tether_cut').
        breakAttachment(attachment, 'threshold', attachment.ownerId, telemetry);
        continue;
      }
      // Stored load bleeds once the tick's verdict is in.
      if (attachment.braceLoadN > 0) {
        attachment.braceLoadN *= WINCH_BRACE.decayPerTick;
        if (attachment.braceLoadN < 1) attachment.braceLoadN = 0;
      }
    }
  }

  // Massline winch: one controller step, then the joint follows the commanded rest length only on a
  // meaningful change (>= 2 units). Rebuilding a Rapier rope joint every tick resets solver contact
  // state and destabilizes the tether; the winch is a slow actuator, so a coarse threshold is
  // physically appropriate.
  function stepWinch(attachment, masslineDef, telemetry, owner, target, physics) {
    if (!attachment.masslineRuntime) {
      // Seed the winch from the ACTUAL attachment rest length, not the def's defaultLength, so a
      // neutral (no-reel) command holds the engagement distance rather than drifting the ships
      // toward an arbitrary 70-unit separation.
      const runtime = createMasslineRuntime(masslineDef);
      const seed = attachment.restLength > 0 ? attachment.restLength : runtime.restLength;
      runtime.restLength = seed;
      runtime.targetLength = seed;
      attachment.masslineRuntime = runtime;
    }
    const ml = stepMassline({
      dt: SIM_DT,
      def: masslineDef,
      runtime: attachment.masslineRuntime,
      telemetry: {
        attachmentId: attachment.id,
        restLength: telemetry.restLength,
        distance: telemetry.distance,
        tension: telemetry.tension,
      },
      command: { reel: 0 },
      ownerBody: owner && { mass: bodyMassT(owner) },
      targetBody: target && { mass: bodyMassT(target) },
    });
    attachment.masslineRuntime = ml.runtime;
    attachment.masslineTelemetry = ml.telemetry;
    if (ml.action.restLength > 0 && Math.abs(ml.action.restLength - attachment.restLength) >= 2.0) {
      try {
        if (physics.setAttachmentReel) {
          const accepted = physics.setAttachmentReel({
            attachmentId: attachment.id,
            physicsHandle: attachment.physicsHandle,
            restLength: ml.action.restLength,
            previousRestLength: attachment.restLength,
            tick: state.tick,
          });
          attachment.restLength = accepted && typeof accepted === 'object' && Number.isFinite(accepted.restLength)
            ? accepted.restLength
            : ml.action.restLength;
        }
      } catch (_) { /* joint update is best-effort; the next tick retries */ }
    }
  }

  // A deliberate reaction load on a live line, as a fraction of the stored-load rating (a blade
  // cut). It joins the line's one envelope; the next updateTelemetryAndBreak grades it. Returns the
  // line's stored-load ratio after the add.
  function addStoredLoad(attachmentOrId, fraction) {
    const attachment = typeof attachmentOrId === 'string' ? get(attachmentOrId) : attachmentOrId;
    if (!attachment || attachment.state !== 'active') return 0;
    const load = Math.max(0, finite(fraction)) * WINCH_BRACE.snapLoad;
    return addStoredLineLoad(attachment, load) / WINCH_BRACE.snapLoad;
  }

  function findActiveForEntity(entity, accept, arg) {
    const id = entity.id;
    for (const row of orderedAttachments(true)) {
      if ((row.ownerId === id || row.targetId === id) && isActiveAttachment(row)
          && (!accept || accept(row, entity, arg))) return row;
    }
    return null;
  }

  function listForEntity(entityId, activeOnly = true) {
    return orderedAttachments(activeOnly)
      .filter((attachment) => attachment.ownerId === entityId || attachment.targetId === entityId);
  }

  function listControlledBy(controllerId, activeOnly = true) {
    return orderedAttachments(activeOnly)
      .filter((attachment) => attachment.controllerId === controllerId);
  }

  return Object.freeze({ get, breakPolicy, reelPolicy, physicsContract, create, reel, cut, breakAttachment, breakOwnedBy, breakOrphans, reconcilePhysics, transfer, rebind, solvedTelemetry, updateTelemetryAndBreak, addStoredLoad, listForEntity, findActiveForEntity, listControlledBy, targetSocketBlocker });

  function combatPhysics() {
    return helpers && helpers.combatPhysics;
  }

  function createPhysicsAttachment(attachment, def, targetToAdmit = null) {
    const physics = combatPhysics();
    if (!physics || typeof physics.createAttachment !== 'function') return { ok: false, reason: 'physics_port_unavailable' };
    const owner = entity(attachment.ownerId);
    const target = entity(attachment.targetId);
    if (!owner || !owner.alive) return { ok: false, reason: 'owner_missing' };
    if (!target || !target.alive || target.id === owner.id) return { ok: false, reason: 'target_missing' };
    // A recorded generation that no longer matches the live occupant means the endpoint id was
    // recycled: the body this record binds is gone and a different occupant owns the number.
    // Recreating physics for it would weld the line onto the replacement — fail closed so
    // reconcilePhysics breaks the record instead of resurrecting it on the wrong body.
    if (occupantMismatch(owner, attachment.ownerGeneration)
        || occupantMismatch(target, attachment.targetGeneration)) {
      return { ok: false, reason: 'endpoint_stale' };
    }
    const ownerRuntime = ensureCombatant(state, owner, catalog);
    const targetRuntime = ensureCombatant(state, target, catalog);
    const sourceSocket = selectSocket(ownerRuntime, def.sourceSocketTags, attachment.sourceSocketId, owner.id, attachment.id);
    const targetSocket = selectSocket(targetRuntime, def.targetSocketTags, attachment.targetSocketId, target.id, attachment.id);
    if (!sourceSocket) return { ok: false, reason: 'source_socket_unavailable' };
    if (!targetSocket) return { ok: false, reason: 'target_socket_unavailable' };
    const sourceAnchorLocal = validLocalPoint(attachment.sourceAnchorLocal) || socketLocalPosition(owner, sourceSocket);
    const targetAnchorLocal = validLocalPoint(attachment.targetAnchorLocal) || socketLocalPosition(target, targetSocket);
    const sourceWorld = entityLocalPointToWorld(owner, sourceAnchorLocal);
    const targetWorld = entityLocalPointToWorld(target, targetAnchorLocal);
    const fallbackRestLength = anchorDistance(sourceWorld, targetWorld);
    const policy = physicsPolicy(attachment, def, owner, target, fallbackRestLength);
    try {
      const physicsHandle = physics.createAttachment({
        attachmentId: attachment.id,
        defId: def.id,
        ownerId: owner.id,
        targetId: target.id,
        sourceSocketId: sourceSocket.id,
        targetSocketId: targetSocket.id,
        sourceAnchorLocal,
        targetAnchorLocal,
        sourceWorld,
        targetWorld,
        ...policy,
        tick: state.tick,
      }, targetToAdmit);
      if (physicsHandle === false || physicsHandle == null) return { ok: false, reason: 'physics_create_rejected' };
      attachment.sourceSocketId = sourceSocket.id;
      attachment.targetSocketId = targetSocket.id;
      attachment.sourceAnchorLocal = sourceAnchorLocal;
      attachment.targetAnchorLocal = targetAnchorLocal;
      attachment.restLength = policy.restLength;
      return { ok: true, physicsHandle };
    } catch (error) {
      return { ok: false, reason: 'physics_create_failed', error };
    }
  }

  function physicsPolicy(attachment, def, owner, target, fallbackRestLength) {
    const requestedRestLength = Number.isFinite(attachment.restLength) && attachment.restLength >= 0
      ? attachment.restLength : fallbackRestLength;
    const tetherPolicy = policyForAttachment(def, owner, attachment);
    const minLength = Number.isFinite(def && def.minLength) && def.minLength > 0 ? def.minLength : 0;
    const policyMaxLength = tetherPolicy && typeof tetherPolicy.maxLength === 'number'
      && Number.isFinite(tetherPolicy.maxLength) && tetherPolicy.maxLength > 0
      ? tetherPolicy.maxLength : baseTetherMaxLength(def);
    const maxLength = policyMaxLength == null ? Infinity : Math.max(minLength, policyMaxLength);
    return {
      restLength: Math.min(maxLength, Math.max(minLength, requestedRestLength)),
      break: tetherPolicy.break || {},
      spring: liveSpringOptions(def, tetherPolicy, owner),
      forceScale: masslineForceScale(attachment),
      reelRevision: attachment.reelRevision,
      springState: attachment.physicsSpringState,
    };
  }

  function selectSocket(runtime, requiredTags, explicitId, entityId, ignoreAttachmentId = null) {
    const sockets = runtime && runtime.sockets ? sortAttachments(Object.values(runtime.sockets)) : [];
    const required = new Set(requiredTags || []);
    // Candidates in the base order (sorted socket ids): explicit id, then any required tag.
    const candidates = [];
    const candidateMax = new Map();
    for (const socket of sockets) {
      if (explicitId && socket.id !== explicitId) continue;
      if (![...required].some((tag) => socket.tags.includes(tag))) continue;
      candidates.push(socket);
      if (!candidateMax.has(socket.id)) candidateMax.set(socket.id, socket.maxAttachments);
    }
    if (candidates.length === 0) return null;
    // One pass over the revision-cached active roster (the worker lane reads the mirrored map
    // live inside orderedAttachments) counts every candidate socket at once, where the base
    // filtered the whole byId map per socket. Counts only matter against each socket's cap, so
    // the pass stops once every candidate is saturated; the first unsaturated candidate in
    // sorted order wins, exactly as the base per-socket scan returned it. An attachment bound
    // to this entity on both ends counts once per socket, as the base boolean filter counted it.
    const used = new Map();
    let unsaturated = candidates.length;
    const bump = (socketId) => {
      if (socketId == null || !candidateMax.has(socketId)) return;
      const n = (used.get(socketId) || 0) + 1;
      used.set(socketId, n);
      if (n === candidateMax.get(socketId)) unsaturated--;
    };
    for (const attachment of orderedAttachments(true)) {
      if (!attachment || attachment.id === ignoreAttachmentId) continue;
      const ownerSide = attachment.ownerId === entityId;
      if (ownerSide) bump(attachment.sourceSocketId);
      if (attachment.targetId === entityId
        && !(ownerSide && attachment.targetSocketId === attachment.sourceSocketId)) {
        bump(attachment.targetSocketId);
      }
      if (unsaturated === 0) break;
    }
    for (const socket of candidates) {
      if ((used.get(socket.id) || 0) < socket.maxAttachments) return socket;
    }
    return null;
  }

  /** THROW-01: the reason a latch of `defId` onto `targetId` would be refused for want of a free target socket, else null. The aim tag asks this so it never offers a latch the press would deny. */
  function targetSocketBlocker(defId, targetId) {
    const def = catalog.attachments.get(defId);
    const target = entity(targetId);
    if (!def || !target || !target.alive) return null;
    const runtime = ensureCombatant(state, target, catalog);
    return selectSocket(runtime, def.targetSocketTags, null, target.id) ? null : 'target_socket_unavailable';
  }

  function entity(id) {
    return state.entities && state.entities.get ? state.entities.get(id) || null : null;
  }

  function masslineForceScale(attachment) {
    const ownerScale = entityMasslineForceScale(entity(attachment && attachment.ownerId));
    const targetScale = entityMasslineForceScale(entity(attachment && attachment.targetId));
    return Math.min(ownerScale, targetScale);
  }

  function policyForAttachment(def, owner, attachment = null) {
    if (attachment && attachment.tetherPolicy && typeof attachment.tetherPolicy === 'object') {
      const rebased = rebasePersistedTetherPolicy(def, attachment.tetherPolicy);
      if (rebased !== attachment.tetherPolicy) attachment.tetherPolicy = rebased;
      return rebased;
    }
    const policy = effectiveTetherPolicy(def, owner, state);
    if (attachment) attachment.tetherPolicy = policy;
    return policy;
  }

  function fail(reason, error = null) {
    appendCombatTrace(state.combat, state.tick, 'attachment.rejected', {
      reason,
      error: error && error.message ? String(error.message) : null,
    });
    return { ok: false, reason };
  }
}

export function otherAttachmentEndpoint(attachment, actorId) {
  if (!attachment) return null;
  if (attachment.ownerId === actorId) return attachment.targetId;
  if (attachment.targetId === actorId) return attachment.ownerId;
  return null;
}

function actorControlsAttachment(attachment, actorId) {
  return !!attachment && (attachment.ownerId === actorId || attachment.controllerId === actorId);
}

function attachmentRebindSnapshot(attachment) {
  return {
    __hadControllerId: Object.prototype.hasOwnProperty.call(attachment, 'controllerId'),
    __hadControlMode: Object.prototype.hasOwnProperty.call(attachment, 'controlMode'),
    defId: attachment.defId,
    ownerId: attachment.ownerId,
    targetId: attachment.targetId,
    ownerGeneration: attachment.ownerGeneration ?? null,
    targetGeneration: attachment.targetGeneration ?? null,
    controllerGeneration: attachment.controllerGeneration ?? null,
    controllerId: attachment.controllerId ?? null,
    controlMode: attachment.controlMode || null,
    sourceSocketId: attachment.sourceSocketId,
    targetSocketId: attachment.targetSocketId,
    sourceAnchorLocal: attachment.sourceAnchorLocal && { ...attachment.sourceAnchorLocal },
    targetAnchorLocal: attachment.targetAnchorLocal && { ...attachment.targetAnchorLocal },
    physicsHandle: attachment.physicsHandle,
    restLength: attachment.restLength,
    reelRevision: attachment.reelRevision,
    lastReelTick: attachment.lastReelTick,
    lastTension: attachment.lastTension,
    lastImpulse: attachment.lastImpulse,
    lastYank: attachment.lastYank,
    nearBreakWarned: attachment.nearBreakWarned,
    breakWarningUntilTick: attachment.breakWarningUntilTick,
    overloadTicks: attachment.overloadTicks,
    loadRatio: attachment.loadRatio,
    physicsSpringState: attachment.physicsSpringState && { ...attachment.physicsSpringState },
    masslineRuntime: cloneSerializableRecord(attachment.masslineRuntime),
    masslineTelemetry: cloneSerializableRecord(attachment.masslineTelemetry),
    tetherPolicy: cloneSerializableRecord(attachment.tetherPolicy),
  };
}

function restoreAttachmentRebindSnapshot(attachment, snapshot) {
  for (const key of Object.keys(snapshot)) {
    if (key.startsWith('__had')) continue;
    attachment[key] = snapshot[key];
  }
  if (!snapshot.__hadControllerId) delete attachment.controllerId;
  if (!snapshot.__hadControlMode) delete attachment.controlMode;
  attachment.physicsHandle = null;
}

function cloneSerializableRecord(value) {
  if (value == null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(cloneSerializableRecord);
  const out = {};
  for (const [key, item] of Object.entries(value)) out[key] = cloneSerializableRecord(item);
  return out;
}

function serializableHandle(handle) {
  if (handle == null) return null;
  if (typeof handle === 'string' || typeof handle === 'number' || typeof handle === 'boolean') return handle;
  if (typeof handle === 'object' && (typeof handle.id === 'string' || typeof handle.id === 'number')) return { id: handle.id };
  return { external: true };
}

const EMPTY_ATTACHMENTS = Object.freeze([]);

/** Own enumerable key probe — O(1) empty, avoids Object.keys alloc on the quiet path. */
function hasAttachmentKeys(map) {
  if (!map || typeof map !== 'object') return false;
  for (const _ in map) return true;
  return false;
}

function sortAttachments(rows, broken = false) {
  if (rows.length < 2) return rows;
  // Live handles are already strings. Legacy numeric sockets also sort lexically.
  let keys;
  for (const row of rows) {
    if (typeof row.id !== 'string') (keys ||= new Map()).set(row.id, String(row.id));
  }
  return rows.sort((a, b) => {
    if (broken) {
      const aTick = Number.isInteger(a.brokenTick) ? a.brokenTick : -1;
      const bTick = Number.isInteger(b.brokenTick) ? b.brokenTick : -1;
      if (aTick !== bTick) return aTick - bTick;
    }
    return compareText(keys?.get(a.id) ?? a.id, keys?.get(b.id) ?? b.id);
  });
}

function isActiveAttachment(attachment) {
  return attachment?.state === 'active';
}

function pruneBrokenAttachmentHistory(byId) {
  const broken = Object.values(byId || {}).filter((attachment) => attachment && attachment.state === 'broken');
  if (broken.length <= BROKEN_ATTACHMENT_HISTORY_LIMIT) return false;
  sortAttachments(broken, true);
  const remove = broken.length - BROKEN_ATTACHMENT_HISTORY_LIMIT;
  for (let i = 0; i < remove; i++) delete byId[broken[i].id];
  return true;
}

/**
 * A recorded occupant generation proves which body an id named when the record was written.
 * Mismatch = the id was recycled and a different occupant holds it now — the record is stale.
 * A null recording (fixture-authored endpoints, legacy records) cannot prove identity, so it
 * never mismatches: unprovable stays unprovable rather than guessing either way.
 */
function occupantMismatch(entity, recordedGeneration) {
  return recordedGeneration != null && occupantGenerationOf(entity) !== recordedGeneration;
}

/**
 * Does this record bind `generation` of `entityId`? Kernel-side destruction receipts are
 * deferred and ids recycle, so when the id already belongs to a replacement occupant this is
 * the check that separates the dead body's lines (break them) from the replacement's (keep).
 * Returns false when either side cannot prove identity — never claim a binding on a guess.
 */
export function attachmentBindsOccupant(attachment, entityId, generation) {
  if (!attachment || generation == null) return false;
  return (attachment.ownerId === entityId && attachment.ownerGeneration === generation)
    || (attachment.targetId === entityId && attachment.targetGeneration === generation)
    || (attachment.controllerId === entityId && attachment.controllerGeneration === generation);
}

function entitySuppressesMasslineAutoBreak(value) {
  const data = value && value.data;
  return !!data && (data.masslineAutoBreak === false || data.masslineBreakPolicy === 'manual_cut_only');
}

function entityEnablesExtremeMasslineBreak(value) {
  const data = value && value.data;
  return !!data && (data.masslineExtremeLoad === true || data.masslineBreakPolicy === 'extreme_overload');
}

function entityMasslineForceScale(value) {
  const data = value && value.data;
  const scale = data && Number(data.masslineForceScale);
  if (!Number.isFinite(scale)) return 1;
  return scale < 0 ? 0 : scale > 4 ? 4 : scale;
}

function validWorldPoint(value) {
  if (!value || !Number.isFinite(value.x) || !Number.isFinite(value.z)) return null;
  return { x: value.x, y: Number.isFinite(value.y) ? value.y : 0, z: value.z };
}

function validLocalPoint(value) {
  if (!value || !Number.isFinite(value.x) || !Number.isFinite(value.z)) return null;
  return { x: value.x, z: value.z };
}

function compareText(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}
