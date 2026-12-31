// The pointer preview and the fixed-tick latch use the same reach, occlusion and target ordering.
import { finite } from '../core/math.js';
export { finite };
import { openingLessonRock } from '../onboarding/openingQuiet.js';
import { lockedBody, lockedKind } from '../combat/aimPoint.js';
import { entityIndexReady } from '../core/entityIndexRead.js';
import { queryTypes } from '../core/entityQuery.js';
import {
  aimAffinity, createAimField, createMasslineRankScratch, MASSIVE_ANCHOR_MIN_MASS,
  rankMasslineIntent,
} from '../combat/masslineTargetScoring.js';
import { effectiveTetherMaxLength, latchReachAllowance, withinLatchReach } from '../combat/attachments.js';
import { occupantGenerationOf } from '../core/entity.js';
import { indexedTypeScan } from '../world/livingWorldViews.js';
import { contextualAttachmentWorlds, towAnchorAtCenterOfMass } from './attachmentWorlds.js';
import { hasStepSpatialQuery, queryNearbyEntities } from '../core/spatialQuery.js';
import {
  collectMasslineObstructionRocks, isMasslineObstructed as isAsteroidMasslineObstructed,
  queryAsteroidField,
} from '../world/asteroidField.js';
import { lightGrabOf } from '../core/battle/lightGrab.js';
import { isHostileToPlayer } from './scannerReadModel.js';
import { resolveEntitySelection } from '../ui/sim/stableSelection.js';
import { isMassSeedTetherEligible } from './massSeed.js';
import { bodyMassT } from '../data/lineProgression.js';
import { THROW_CLASS_MAX_MASS } from '../data/survivalWaves.js';
import { behindShutGate } from './foundryGate.js';
import { entityIsPresented, ledgerAwarePos, resolveWorldPresentationEntity } from '../world/presentationSources.js';

// PQ-031.00: the second latch is the throw, not a lingering setup mode. Keep the A endpoint
// alive for only the authored combat-range throw window; all elapsed time comes from simTime.
export const TWIN_BRIDLE_SETUP_S = 2;

export const CURSOR_LATCH_GRACE_MAX = 128;

// A Swarm body counts as "in the aim" for the throwable-hostile preference at this cursor
// affinity (about two ship-lengths of cursor miss). Below it the cursor is pointing elsewhere.
const SWARM_AIM_FLOOR = 0.25;

const SWARM_PAINT_MARGIN = 0.30;

// Acquisition/snag domains: everything the Line can foul or grab except transient
// dressing and shots, which isAttachable/_snagObstacleEligible refuse anyway unless
// explicitly tetherable (a stamped fx/projectile keeps the exact-candidate route).
export const ACQUIRE_TYPES = Object.freeze([
  'ship', 'drone', 'station', 'asteroid', 'wreck', 'debris', 'payload', 'pickup', 'prop',
  'planet', 'gate', 'container', 'fauna', 'mine', 'vectormine', 'charge', 'bomb', 'massSeed',
  'fieldEmitter', 'masslineSnareAnchor', 'beacon', 'derelict', 'rock',
]);

const TRANSIENT_NON_TETHERABLE_TYPES = new Set(['projectile', 'fx']);

/** The player's own spool is dead. A hull with no spool subsystem is not blocked. */
export function playerTetherSpoolOut(state, player) {
  const book = state && state.combat && state.combat.entities;
  if (!book || !player || player.id == null) return false;
  const runtime = book[String(player.id)];
  const spool = runtime && runtime.subsystems && runtime.subsystems.subsystem_tether_spool;
  return !!(spool && spool.effectiveDisabled === true);
}

export function contextualRemoteAttachmentWorlds(source, target) {
  return {
    sourceWorld: remoteAttachmentWorld(source, target && target.pos),
    targetWorld: remoteAttachmentWorld(target, source && source.pos),
  };
}

function remoteAttachmentWorld(entity, toward) {
  if (!entity || !entity.pos) return { x: 0, y: 0, z: 0 };
  // Moving payloads/craft attach through COM. A hull-offset world-to-world rope would apply yaw
  // torque and become an accidental facing controller; static scenery keeps the visible surface hit.
  if (towAnchorAtCenterOfMass(entity)) {
    return { x: entity.pos.x, y: 0, z: entity.pos.z };
  }
  return surfacePointToward(entity, toward);
}

export function lineTarget(state, id) {
  if (id == null) return null;
  // The sim list also holds spent Swarm wrecks. Distant traffic and dormant
  // rocks live in the same world tables the submitted picture resolves.
  return state.entities?.get?.(id) || resolveWorldPresentationEntity(state, id)
    || lightGrabOf(state)?.record(id) || state.render?.rowBody?.(id) || null;
}

export const LINE_EDGE_PX = 48;

// A real canvas supplies the submitted pick. Aim sticks, world taps and
// headless flights have only a projection of the bodies' physical bounds.
export function pickTetherPointerTarget(candidates, point, player, state, project) {
  if ('pickId' in point) return lineTarget(state, point.pickId);
  const scratch = {};
  const cursor = project?.(point, scratch);
  let screen = Number.isFinite(cursor?.x) && Number.isFinite(cursor?.y) && !cursor.behind;
  let px = screen ? cursor.x : point.x;
  let py = screen ? cursor.y : point.z;
  // Until the worker gets a viewport every point projects to (0, 0).
  // Check for scale there so a real top-left tap still uses the glass.
  if (screen && px === 0 && py === 0) {
    const step = project({ x: point.x + 1, y: point.y, z: point.z }, scratch);
    if (step?.x === 0 && step.y === 0) {
      screen = false;
      px = point.x;
      py = point.z;
    }
  }
  let best = { distance: LINE_EDGE_PX, offset: Infinity, range: Infinity, entity: null };
  for (const candidate of candidates) {
    if (!isAttachable(candidate, player.id, state)) continue;
    const pos = screen ? project(candidate.pos, scratch) : candidate.pos;
    if (!pos || pos.behind) continue;
    const dx = pos.x - px, dy = (screen ? pos.y : pos.z) - py;
    let radius = Math.max(0, finite(candidate.radius));
    if (screen && radius) {
      const edge = project({ x: candidate.pos.x + radius, z: candidate.pos.z }, scratch);
      if (edge && !edge.behind) radius = Math.hypot(edge.x - px - dx, edge.y - py - dy);
    }
    const offset = Math.hypot(dx, dy);
    const distance = Math.max(0, offset - radius);
    if (!Number.isFinite(distance)) continue;
    const range = distance2d(player.pos, candidate.pos);
    if (pointerPrefers(distance, offset, range, candidate, best)) best = { distance, offset, range, entity: candidate };
  }
  return best.entity;
}

/**
 * Whether a body beats the pointer's current pick: nearest surface, then nearest centre, then nearest
 * the ship, then id. Every body the pointer is inside measures 0, so the centre decides: a pod beside
 * a hauler is not the hauler just because the hauler is closer to the ship.
 */
export function pointerPrefers(distance, offset, range, entity, best) {
  return (distance - best.distance || offset - best.offset || range - best.range
    || compareEntityIds(entity, best.entity)) < 0;
}

/**
 * The first F of the game takes the rock the lesson marks, wherever the mouse happens to rest: a
 * passing hauler near the cursor never steals it. A cursor squarely on another body the Rope can take
 * still means that body, and so does a Shift-Tab pick in reach. Null once the lesson is over, or when
 * the rock is out of reach or behind something.
 */
export function lessonRockForPress(host, player, def, state, pointer, pickedId = pointer?.pickId) {
  const rock = openingLessonRock(state);
  if (!rock || !player?.pos) return null;
  const maxLength = effectiveTetherMaxLength(def, player, state);
  const wanted = (body) => body && body !== rock && body.pos
    && !validateAcquisitionTarget(host, player, body, def, state, null, null, 'named', maxLength);
  if (state.player?.targetKind === 'object' && wanted(lockedBody(state))) return null;
  if (pointer?.active === true && Number.isFinite(pointer.x) && Number.isFinite(pointer.z)) {
    const picked = pickedId !== undefined ? lineTarget(state, pickedId)
      : pickTetherPointerTarget(acquireCandidates(state, pointer, maxLength, host._targetScratch ||= []),
        pointer, player, state, host.helpers?.worldToScreen);
    if (picked?.pos && distance2d(pointer, picked.pos) <= Math.max(0, finite(picked.radius)) && wanted(picked)) return null;
  }
  return validateAcquisitionTarget(host, player, rock, def, state, null, null, 'named', maxLength) ? null : rock;
}

export function buildAcquisitionSnapshot(host, player, def, state, intent, admissionSource = null, capturedAim = null) {
  const maxLength = effectiveTetherMaxLength(def, player, state);
  const aimPoint = aimWorldFor(player, state, maxLength);
  const pointer = capturedAim || liveTetherPointer(state);
  const lessonRock = admissionSource ? null : lessonRockForPress(host, player, def, state, pointer);
  if (lessonRock) {
    return pointerAcquisitionSnapshot(host, player, lessonRock, state, { maxLength, intent,
      aim: { x: lessonRock.pos.x, z: lessonRock.pos.z, active: true } });
  }
  const aimSample = pointer || { active: false };
  const pointerActive = !admissionSource && aimSample.active === true
    && Number.isFinite(aimSample.x) && Number.isFinite(aimSample.z);
  if (pointerActive) {
    let pointed;
    if ('pickId' in pointer) {
      // The view already resolved foreground depth and the 48px edge. Never
      // redo that search around the ship, even if the pictured body is gone.
      pointed = lineTarget(state, pointer.pickId);
      if (pointer.pickId != null && (!pointed || (pointer.pickGeneration != null
          && pointer.pickGeneration !== occupantGenerationOf(pointed)))) {
        return { ...emptyAcquisitionSnapshot('target-lost', intent), aim: pointer };
      }
      // A named row is the one that crossed the submitted picture. A bare
      // mesh query can still miss a row that covered the pointer.
      if (!pointed?.lightRow) pointed = lightGrabOf(state)?.under(pointer, pointed) || pointed;
    } else {
      const candidates = acquireCandidates(state, pointer, maxLength, host._targetScratch ||= []);
      appendFieldCandidates(host, state, candidates, pointer, maxLength);
      lightGrabOf(state)?.near(pointer, maxLength, candidates);
      pointed = pickTetherPointerTarget(candidates, pointer, player, state, host.helpers?.worldToScreen);
    }
    if (!pointed && !('pickId' in pointer) && state.player?.targetKind === 'object') pointed = lockedBody(state);
    if (!pointed?.pos) return { ...emptyAcquisitionSnapshot('no-target', intent), aim: pointer };
    const snapshot = pointerAcquisitionSnapshot(host, player, pointed, state, { maxLength, intent, aim: pointer });
    snapshot.denial = validateAcquisitionTarget(host, player, pointed, def, state, null, null, 'named', maxLength);
    return snapshot;
  }
  const cursorActive = !admissionSource && (capturedAim || 'tetherPointer' in (state.input || {}))
    ? pointerActive : acquisitionCursorActive(state);
  const aimField = createAimField(player, {
    active: cursorActive,
    point: aimPoint,
    fromStick: state.input?.aimFromStick === true,
    scale: latchGraceScale(state),
    heading: intent.dir,
  }, host._aimFieldScratch || (host._aimFieldScratch = {}));
  const hostileOf = (entity) => isHostileToPlayer(entity, player.team, state);

  const reach = maxLength + latchReachAllowance(null, maxLength);
  const focus = state.player && state.player.flybyFocus;
  const focusTarget = focus && focus.active && focus.targetId != null && state.entities?.get
    ? state.entities.get(focus.targetId)
    : null;
  const selectedPayloadId = masslineSelectedPayloadTargetId(state);
  const routeId = masslineRouteTargetId(state);
  const queryRadius = Math.max(reach, maxLength + CURSOR_LATCH_GRACE_MAX);
  const candidates = acquireCandidates(state, player.pos, queryRadius, host._targetScratch ||= []);
  const fieldHits = queryAsteroidField(state, player.pos, queryRadius, host._fieldTargetScratch ||= []);
  const exactGather = beginExactCandidateGather(host);
  for (let i = 0; i < fieldHits.length; i++) appendExactCandidateOnce(candidates, fieldHits[i], exactGather);
  appendExactCandidateOnce(candidates, selectedPayloadId != null && state.entities?.get
    ? state.entities.get(selectedPayloadId) : null, exactGather);
  appendExactCandidateOnce(candidates, focusTarget, exactGather);
  appendExactCandidateOnce(candidates, lockedKind(state, lockedBody(state)) === 'object' ? lockedBody(state) : null, exactGather);
  appendExactCandidateOnce(candidates, routeId != null && state.entities?.get ? state.entities.get(routeId) : null, exactGather);
  releaseExactCandidateGather(exactGather);
  lightGrabOf(state)?.near(player.pos, queryRadius, candidates);

  // One obstacle batch for every candidate's prospective segment: the dormant field is walked
  // once per snapshot instead of once per candidate. In Twin Bridle's second press the segments
  // are the remote A→candidate pairs the bridle will actually span.
  const obstacles = collectAcquisitionObstacles(host, state, player, candidates, maxLength, admissionSource);

  const physicallyEligible = host._eligibleScratch || (host._eligibleScratch = []);
  const deniedCandidates = host._deniedScratch || (host._deniedScratch = []);
  const denialById = host._denialById || (host._denialById = new Map());
  const byId = host._byId || (host._byId = new Map());
  const physicallyEligibleIds = host._eligibleIdSet || (host._eligibleIdSet = new Set());
  physicallyEligible.length = 0;
  deniedCandidates.length = 0;
  denialById.clear();
  byId.clear();
  physicallyEligibleIds.clear();
  // A Shift-Tab object is a named request, like a bridle pair or the rover drill: a loose rock sitting in
  // front of it never refuses or swaps it (in a rock pile the pick is usually behind another rock). Range,
  // a station hull and the body's own class still refuse it.
  for (let i = 0; i < candidates.length; i++) {
    const entity = candidates[i];
    if (!isAttachable(entity, player.id, state) || byId.has(entity.id)) continue;
    byId.set(entity.id, entity);
    const denial = validateAcquisitionTarget(host, player, entity, def, state, obstacles, admissionSource,
      acquisitionModeFor(state, entity, admissionSource), maxLength);
    if (!admissionSource && denial === 'out-of-range') continue;
    denialById.set(entity.id, denial);
    if (denial) deniedCandidates.push(entity);
    else {
      physicallyEligible.push(entity);
      physicallyEligibleIds.add(entity.id);
    }
  }
  physicallyEligible.sort(compareEntityIds);
  // The denied list feeds ranking only when nothing is eligible, so its order matters only
  // then (failure receipts rank it). With an eligible pick it stays unsorted and unused.
  if (!physicallyEligible.length) deniedCandidates.sort(compareEntityIds);
  // Without a pointer an in-reach Shift-Tab pick can still report a real
  // obstruction. A scanner lock outside the line's reach has no claim on F.
  if (!admissionSource && state.player && state.player.targetKind === 'object') {
    const selected = lockedBody(state);
    const selectedDenial = selected ? denialById.get(selected.id) : null;
    if (selectedDenial) return emptyAcquisitionSnapshot(selectedDenial, intent);
  }
  // Priority is allowed to choose only inside the physically valid set. Retain invalid records
  // solely when no valid body exists so the receipt can still explain blocked/out-of-range truth.
  let rankingCandidates = physicallyEligible.length ? physicallyEligible : deniedCandidates;
  if (!rankingCandidates.length) return emptyAcquisitionSnapshot('no-target', intent);

  const focusId = focusTarget
    && physicallyEligibleIds.has(focusTarget.id)
    && isAuthorizedFocusTarget(state, player, focusTarget)
    ? focusTarget.id
    : null;
  // The pilot's Shift-Tab object (combat/targetSelect.js) is a command, not a guess: a selected object
  // in reach is what the Line ropes, ahead of the nearest-throwable fallback and the cursor. A Tab-locked
  // hostile is the AIM, not the rope's catch: it is where the throw goes, so it never claims the press
  // (owner 2026-12-07: hold F ropes the selected object, then the nearest; release throws at the lock).
  const lock = lockedBody(state);
  const lockId = lock && physicallyEligibleIds.has(lock.id) && lockedKind(state, lock) === 'object'
    ? lock.id : null;
  const eligibleSelectedPayloadId = physicallyEligibleIds.has(selectedPayloadId) ? selectedPayloadId : null;
  const eligibleRouteId = physicallyEligibleIds.has(routeId) ? routeId : null;

  // The scanner's explicit payload choice leases the fallback. Other context is weighted.
  const forceId = eligibleSelectedPayloadId;
  // The Swarm throw-assist narrows the press to throwable hostiles near the cursor, but never past a
  // Shift-Tab object in reach: the selection decides (owner 2026-12-07), and a narrowed list without
  // the lock would rope the hostile under the cursor instead (lane 1, 12-07: F roped Wasp 352 with
  // rock 331 selected).
  if (cursorActive && physicallyEligible.length > 0 && forceId == null && lockId == null) {
    const aimed = swarmCursorCandidates(host, physicallyEligible, player, state, aimField);
    if (aimed.length) rankingCandidates = aimed;
  }
  let ranked = rankMasslineIntent(player, rankingCandidates, {
    maxRange: maxLength,
    aimField,
    scratch: host._rankScratch,
    turnIntent: intent.turn,
    focusId,
    routeId: eligibleRouteId,
    selectedId: eligibleSelectedPayloadId,
    omitOutOfCone: true,
    isHostile: hostileOf,
    isObstructed: (entity) => denialById.get(entity.id) === 'blocked',
    ownershipOf: (entity) => masslineScoringOwnership(entity, player, state),
    // The ranker and admission share the same surface allowance.
    reachAllowanceOf: (entity) => latchReachAllowance(entity, maxLength),
  });
  // The first lesson of the game is one press of the Line key near a rock, with the mouse wherever
  // it happens to be (issue #1352: zero latches in a minute of trying). When the aim cone holds
  // nothing worth taking, the press falls back to the best throwable body in reach, nearest first.
  // Named admissions (Twin Bridle's second press, the rover's drill) keep their exact request.
  if (!admissionSource && forceId == null && !hasLiveRankedRecord(ranked)) {
    const reachRanked = rankNearestInReach(host, player, physicallyEligible, denialById, intent, maxLength, state, hostileOf);
    if (reachRanked) ranked = reachRanked;
  }
  // The lock outranks everything the pointer did not deliberately paint: if the pick is not a body
  // the cursor sits on, the locked body in reach is the pick (it beats the nearest-throwable fallback).
  let leaseId = forceId;
  if (lockId != null && forceId == null && !admissionSource) {
    const first = ranked.find((record) => record.score > 0);
    const painted = first && first.id !== lockId && first.reasons.context.source === 'cursor-paint'
      && state.player.targetKind !== 'object';
    if (!painted && !(first && first.id === lockId)) {
      const locked = rankMasslineIntent(player, rankingCandidates, {
        maxRange: maxLength,
        aimField,
        scratch: host._rankScratch,
        turnIntent: intent.turn,
        focusId,
        routeId: eligibleRouteId,
        selectedId: lockId,
        omitOutOfCone: true,
        isHostile: hostileOf,
        isObstructed: (entity) => denialById.get(entity.id) === 'blocked',
        ownershipOf: (entity) => masslineScoringOwnership(entity, player, state),
        reachAllowanceOf: (entity) => latchReachAllowance(entity, maxLength),
      });
      if (locked.some((record) => record.id === lockId && record.score > 0)) { ranked = locked; leaseId = lockId; }
    }
  }
  const lead = ranked.find((record) => record.score > 0) || ranked[0];
  const leadContext = lead && lead.reasons && lead.reasons.context;
  const context = {
    id: leadContext ? leadContext.id : 'precision-pick',
    label: leadContext ? leadContext.label : 'PICK',
    source: leadContext ? leadContext.source : 'general-pick',
    forceId: leaseId,
  };
  return { ranked, byId, context, intent, aim: aimSample, maxLength, denial: null };
}

export function pointerAcquisitionSnapshot(host, player, picked, state, { maxLength, intent, aim }) {
  const aimField = createAimField(player, { active: true, point: aim, heading: intent.dir },
    host._aimFieldScratch ||= {});
  const ranked = rankMasslineIntent(player, [picked], {
    maxRange: maxLength, aimField, scratch: host._rankScratch, selectedId: picked.id,
    isHostile: (entity) => isHostileToPlayer(entity, player.team, state),
    ownershipOf: (entity) => masslineScoringOwnership(entity, player, state),
    reachAllowanceOf: (entity) => latchReachAllowance(entity, maxLength),
  });
  const context = ranked[0].reasons.context;
  context.source = 'cursor-paint';
  const byId = host._byId ||= new Map();
  byId.clear();
  byId.set(picked.id, picked);
  return {
    ranked, byId, context: { ...context, forceId: picked.id }, intent, aim,
    maxLength, denial: null, pointerPick: true,
  };
}

function hasLiveRankedRecord(ranked) {
  for (let i = 0; i < ranked.length; i++) if (ranked[i].score > 0) return true;
  return false;
}

/**
 * Reach fallback for a press whose aim cone is empty: every physically eligible body scored with no
 * aim ray at all (so the cone cannot refuse it), then ordered the way a newcomer expects. A body
 * the Line can actually throw (not a station-class mass) comes first, then the nearest surface, then
 * the lowest id. Pure geometry, no clock and no rng, so the pick replays exactly. Returns null when
 * nothing in reach scores, leaving the cone's own refusal reasons in place.
 */
function rankNearestInReach(host, player, eligible, denialById, intent, maxLength, state, hostileOf) {
  if (!eligible.length) return null;
  const field = createAimField(player, { active: false, scale: 1, heading: intent.dir },
    host._reachFieldScratch || (host._reachFieldScratch = {}));
  field.rayDir = null;
  field.heading = null;
  field.shipForward = null;
  const scratch = host._reachRankScratch || (host._reachRankScratch = createMasslineRankScratch());
  const records = rankMasslineIntent(player, eligible, {
    maxRange: maxLength,
    aimField: field,
    scratch,
    isHostile: hostileOf,
    isObstructed: (entity) => denialById.get(entity.id) === 'blocked',
    ownershipOf: (entity) => masslineScoringOwnership(entity, player, state),
    reachAllowanceOf: (entity) => latchReachAllowance(entity, maxLength),
  });
  if (!hasLiveRankedRecord(records)) return null;
  const byId = host._byId;
  const throwable = (record) => {
    const entity = byId && byId.get(record.id);
    const mass = bodyMassT(entity);
    return entity && entity.type !== 'station' && !(mass > MASSIVE_ANCHOR_MIN_MASS) ? 0 : 1;
  };
  const surface = (record) => {
    const entity = byId && byId.get(record.id);
    return Math.max(0, finite(record.reasons.distance) - Math.max(0, finite(entity && entity.radius)));
  };
  records.sort((a, b) => ((b.score > 0) - (a.score > 0))
    || (throwable(a) - throwable(b))
    || (surface(a) - surface(b))
    || compareEntityIds(a, b));
  return records;
}

/**
 * AIM-01 helps a slightly missed throw in Swarm after clear intent has been resolved. Rank local
 * bodies with the normal cursor affinity. If that group includes throwable hostiles, let them win
 * ambiguous paints on nearby scenery. Away from that group, ordinary contextual aim still works.
 */
function swarmCursorCandidates(host, eligible, player, state, aimField) {
  const throwable = host._swarmThrowableScratch || (host._swarmThrowableScratch = []);
  throwable.length = 0;
  const run = state && state.run;
  if (!(run && run.kind === 'survival' && run.ruleset === 'swarm')) return throwable;
  const team = player && player.team;
  const affScratch = host._aimAffScratch || (host._aimAffScratch = {});
  let bestThrowable = 0;
  let bestOther = 0;
  for (let i = 0; i < eligible.length; i++) {
    const entity = eligible[i];
    const aff = aimAffinity(aimField, player, entity, affScratch);
    if (!aff.inCone) continue;
    const aim = aff.cursor;
    if (isThrowableSwarmHostile(entity, team, state)) {
      if (aim >= SWARM_AIM_FLOOR) throwable.push(entity);
      if (aim > bestThrowable) bestThrowable = aim;
    } else if (aim > bestOther) bestOther = aim;
  }
  // A deliberate paint on a room solid, pickup or anchor stands: the preference only fires when the
  // cursor is about as near a throwable hostile as it is to whatever else it covers.
  if (!(throwable.length && bestThrowable >= bestOther - SWARM_PAINT_MARGIN)) {
    throwable.length = 0;
  }
  return throwable;
}

function isThrowableSwarmHostile(entity, team, state) {
  if (!isHostileToPlayer(entity, team, state)) return false;
  if (entity && entity.data && entity.data.physicalClass === 'ammunition') return true;
  const mass = bodyMassT(entity);
  return Number.isFinite(mass) && mass > 0 && mass <= THROW_CLASS_MAX_MASS;
}

function emptyAcquisitionSnapshot(denial, intent) {
  return {
    ranked: [],
    byId: new Map(),
    context: { id: 'precision-pick', label: 'PICK', source: 'none', forceId: null },
    intent,
    aim: null,
    maxLength: 390,
    denial,
  };
}

/**
 * SFQ-B021 — an ineligible class denies with its specific reason, not a generic invalid, so the
 * advertised receipt (and the HUD pill that quotes it) tells the player which class refused them.
 * The class checks mirror isAttachable's gates in the same order; the function is only read after
 * isAttachable has already said no.
 */
export function acquisitionDenialReason(entity, playerId) {
  if (!entity || entity.id === playerId || !entity.alive) return 'target-lost';
  if (entity.physicsBody === false) return 'scripted-body';
  const siteRole = entity.data?.role;
  if (siteRole === 'world_site_component' || siteRole === 'world_site_collision') return 'site-machinery';
  if (entity.data?.masslineTetherable === false || entity.flags?.masslineTetherable === false) return 'not-tetherable';
  // The mirror of isAttachable's gates includes its explicit-flag branch (AL-HF-07): a body the
  // publish-eligibility path admits — the L torpedo — must never be quoted as not-tetherable.
  const explicitlyTetherable = entity.data?.masslineTetherable === true
    || entity.flags?.masslineTetherable === true;
  if (!explicitlyTetherable && TRANSIENT_NON_TETHERABLE_TYPES.has(entity.type)) return 'not-tetherable';
  // A solid the main thread never draws (a Foundry hall wall or machine) is machinery to the pilot, not cargo.
  if (!entityIsPresented(entity)) return 'site-machinery';
  return 'target-lost';
}

// A named request (a bridle pair, the rover drill, the pilot's Shift-Tab object) is never refused or swapped
// by a loose rock sitting on the line; the ranked pick lets a centred rock stand in for the aim.
export function acquisitionModeFor(state, target, admissionSource) {
  if (admissionSource) return 'named';
  if (!target || !state || !state.player || state.player.targetKind !== 'object') return 'ranked';
  const selected = lockedBody(state);
  return selected && selected.id === target.id ? 'named' : 'ranked';
}

export function validateAcquisitionTarget(host, player, target, def, state, obstacles = null, admissionSource = null,
  mode = 'ranked', maxLength = effectiveTetherMaxLength(def, player, state)) {
  if (!isAttachable(target, player && player.id, state)) {
    return acquisitionDenialReason(target, player && player.id);
  }
  if (!withinLatchReach(player.pos, ledgerAwarePos(target, state), target, maxLength)) return 'out-of-range';
  if (behindShutGate(state, target)) return 'blocked';
  // Twin Bridle's second press is admitted on the remote A→candidate pair, the same segment the
  // pair validator and the bridle's own create call use. The controller ship is never an endpoint.
  const endpoints = admissionSource
    ? bridleAcquisitionEndpoints(admissionSource, target)
    : acquisitionAttachmentEndpoints(player, target);
  if (!endpoints) return 'blocked';
  if (masslineObstructed(host, state, admissionSource || player, target, endpoints, obstacles, mode)) return 'blocked';
  return null;
}

/** Endpoint geometry for an ordinary player↔target line, resolved exactly the way the latch's
 * `attachments.create` call resolves it: both ends through contextualAttachmentWorlds, with the
 * acquired surface point as the fallback anchor for the target. */
function acquisitionAttachmentEndpoints(player, target) {
  const acquiredTargetWorld = target && target.pos ? surfacePointToward(target, player && player.pos) : null;
  return contextualAttachmentWorlds(player, target, acquiredTargetWorld);
}

/** Endpoint geometry for the Twin Bridle's SECOND press (A already selected): the remote A→candidate
 * pair the bridle will actually span, exactly as validateTwinBridlePair and the bridle's
 * `attachments.create` call resolve it. The controller ship is never an endpoint, so endpoint A's
 * own body must not be forced onto a clear controller→candidate line. */
function bridleAcquisitionEndpoints(source, target) {
  if (!source || !source.pos || !target || !target.pos) return null;
  return contextualRemoteAttachmentWorlds(source, target);
}

/**
 * Obstruction admission. An injected `helpers.isMasslineObstructed` still wins (it receives the
 * full request, including the physical endpoints, so an external owner can answer with the same
 * geometry the latch will use); with no override the production rock provider answers. Either
 * way a thrown check fails closed.
 */
const masslineReportScratch = { blocker: null, rock: null };
const masslineRequestScratch = {
  state: null, player: null, target: null, sourceWorld: null, targetWorld: null,
  obstacles: null, report: masslineReportScratch, rocks: 'note',
};
let masslineScratchDepth = 0;

export function masslineObstructed(host, state, player, target, endpoints = null, obstacles = null, mode = 'ranked') {
  // Reused request/report scratch (reset per call); a nested call through a
  // host helper takes fresh objects so the outer call keeps its own.
  const nested = masslineScratchDepth > 0;
  const report = nested ? { blocker: null, rock: null } : masslineReportScratch;
  const request = nested ? {
    state, player, target,
    sourceWorld: endpoints && endpoints.sourceWorld ? endpoints.sourceWorld : null,
    targetWorld: endpoints && endpoints.targetWorld ? endpoints.targetWorld : null,
    obstacles: Array.isArray(obstacles) ? obstacles : null,
    report, rocks: 'note',
  } : masslineRequestScratch;
  if (!nested) {
    report.blocker = null;
    report.rock = null;
    request.state = state;
    request.player = player;
    request.target = target;
    request.sourceWorld = endpoints && endpoints.sourceWorld ? endpoints.sourceWorld : null;
    request.targetWorld = endpoints && endpoints.targetWorld ? endpoints.targetWorld : null;
    request.obstacles = Array.isArray(obstacles) ? obstacles : null;
  }
  masslineScratchDepth++;
  try {
    return masslineObstructedInner(host, state, player, target, mode, report, request);
  } finally {
    masslineScratchDepth--;
  }
}

function masslineObstructedInner(host, state, player, target, mode, report, request) {
  const check = host && host.helpers && host.helpers.isMasslineObstructed;
  if (typeof check === 'function') {
    try {
      return check(request) === true;
    } catch (_) {
      return true;
    }
  }
  try {
    // The rope never refuses for loose matter in the way. Only a station hull refuses; a rock
    // sitting dead centre on the line stands in for the aimed target in the ranked set (the sight
    // shows it before the press), and a named target (rover drill, Twin Bridle pair) is never
    // swapped or refused by a rock.
    if (mode === 'named' && !request.obstacles) request.obstacles = indexedTypeScan(state, 'stations');
    if (isAsteroidMasslineObstructed(request) === true) return true;
    if (mode !== 'ranked') return false;
    const rock = report.rock;
    return !!(rock && rock.centred && rock.rock && rock.rock.id !== target.id && isAttachable(rock.rock, player && player.id, state));
  } catch (_) {
    return true;
  }
}

/**
 * One obstacle batch for the reachable attachment segments. Untetherable bodies can still
 * obstruct those segments. The ranking pass handles denials separately. Injected obstruction
 * providers retain the original obstacle batch. The returned scratch is for synchronous use.
 */
export function collectAcquisitionObstacles(host, state, player, candidates, maxLength, admissionSource = null,
  mode = admissionSource ? 'named' : 'ranked') {
  const useReachableBounds = typeof host.helpers?.isMasslineObstructed !== 'function';
  if (useReachableBounds && mode === 'named') return indexedTypeScan(state, 'stations');
  const scratch = host._obstructionScratch || (host._obstructionScratch = []);
  const bounds = host._obstructionBounds || (host._obstructionBounds = { minX: 0, minZ: 0, maxX: 0, maxZ: 0 });
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  let any = false;
  for (let i = 0; i < candidates.length; i++) {
    const entity = candidates[i];
    if (!entity || !entity.pos) continue;
    if (useReachableBounds && (!isAttachable(entity, player.id, state)
      || !withinLatchReach(player.pos, ledgerAwarePos(entity, state), entity, maxLength))) continue;
    const worlds = admissionSource
      ? bridleAcquisitionEndpoints(admissionSource, entity)
      : acquisitionAttachmentEndpoints(player, entity);
    if (!worlds) continue;
    const ax = worlds.sourceWorld && worlds.sourceWorld.x;
    const az = worlds.sourceWorld && worlds.sourceWorld.z;
    const bx = worlds.targetWorld && worlds.targetWorld.x;
    const bz = worlds.targetWorld && worlds.targetWorld.z;
    if (!Number.isFinite(ax) || !Number.isFinite(az) || !Number.isFinite(bx) || !Number.isFinite(bz)) continue;
    if (ax < minX) minX = ax;
    if (bx < minX) minX = bx;
    if (ax > maxX) maxX = ax;
    if (bx > maxX) maxX = bx;
    if (az < minZ) minZ = az;
    if (bz < minZ) minZ = bz;
    if (az > maxZ) maxZ = az;
    if (bz > maxZ) maxZ = bz;
    any = true;
  }
  if (!any) {
    scratch.length = 0;
    return scratch;
  }
  bounds.minX = minX;
  bounds.minZ = minZ;
  bounds.maxX = maxX;
  bounds.maxZ = maxZ;
  return collectMasslineObstructionRocks(state, bounds, scratch);
}

// A GUN SOLUTION IS NOT A CURSOR. The latch ranking forbids weapon-aim coupling BY CONTRACT —
// cursor proximity is opt-in player intent, never reticle state — and the aim axis carries enough
// weight to decide the pick on its own.
//
// The pointer (state.input.aimWorld) is always the physical cursor now: the guns' lead point is
// combat/aimPoint.js's, never written into it, so there is no synthesised aim to exclude here.
// The dedicated device sample cannot inherit a lead point, stick magnetism, or a virtual nose aim.
export function liveTetherPointer(state) {
  const input = state?.input;
  if (!input) return null;
  if ('tetherPointer' in input) return input.tetherPointer;
  if (!acquisitionCursorActive(state) || (input.autoFire && input.autoAim?.targetId != null)) return null;
  return input.aimWorld && { ...input.aimWorld, active: true,
    screenX: input.aimFromStick ? null : input.pointerScreen?.x,
    screenY: input.aimFromStick ? null : input.pointerScreen?.y };
}

export function acquisitionCursorActive(state) {
  const input = state && state.input;
  if (!input) return false;
  // Live input stamps this every tick for pointer, gamepad, and touch aim. An explicit false (or a
  // malformed value) is authoritative; only legacy/direct fixtures without the property fall back
  // to the older pointer bit.
  if (Object.prototype.hasOwnProperty.call(input, 'aimIntentActive')) {
    return input.aimIntentActive === true;
  }
  const pointer = input.pointerScreen;
  return pointer && pointer.active === true;
}

function masslineRouteTargetId(state) {
  const nav = state && state.nav;
  const waypoint = nav && nav.waypoint;
  if (waypoint) {
    if (waypoint.stable) {
      // The stamped bind is the authority for which entity the armed course meant: a durable
      // bind follows the re-materialized body, and a closed stamp means the slot's occupant is
      // not the course target — returning the bare id would inject (and prioritize) an
      // unrelated body into acquisition.
      const entity = resolveEntitySelection(state, waypoint.stable);
      if (entity && entity.alive) return entity.id;
    } else if (waypoint.targetEntityId != null) {
      return waypoint.targetEntityId;
    }
  }
  const autopilot = nav && nav.autopilot;
  if (autopilot) {
    if (autopilot.stable) {
      const entity = resolveEntitySelection(state, autopilot.stable);
      return entity && entity.alive ? entity.id : null;
    }
    return autopilot.targetEntityId != null ? autopilot.targetEntityId : null;
  }
  return null;
}

export function latchedLoadRemaining(entity) {
  const data = entity && entity.data;
  if (!data) return null;
  const pool = data.salvagePool;
  if (pool && typeof pool === 'object') {
    let total = 0;
    let any = false;
    for (const qty of Object.values(pool)) {
      any = true;
      const whole = Math.floor(Number(qty) || 0);
      if (whole > 0) total += whole;
    }
    if (any) return total;
  }
  if (Number.isFinite(data.amount)) return Math.max(0, Math.floor(data.amount));
  return null;
}

function selectedLoadSelectable(entity) {
  if (!entity || entity.alive === false) return false;
  if (entity.data?.role === 'world_site_payload' && entity.data.worldSiteTargetable === true) {
    const left = latchedLoadRemaining(entity);
    return left == null || left > 0;
  }
  if ((entity.type === 'payload' || entity.type === 'pickup') && entity.data?.stableLoadId) {
    const left = latchedLoadRemaining(entity);
    return left == null || left > 0;
  }
  return false;
}

function masslineSelectedPayloadTargetId(state) {
  const selectedId = state && state.player && state.player.targetId;
  const selected = selectedId != null && state.entities?.get ? state.entities.get(selectedId) : null;
  // A released World Site payload is explicitly exposed through the scanner target cycle. Honor
  // that deliberate player selection ahead of an inactive/stale navigation receipt so Tab + Space
  // is a complete public delivery interaction. A partial unload keeps the same stable load
  // selectable; an emptied load is not a target (NXI-017).
  if (selectedLoadSelectable(selected)) return selectedId;
  return null;
}

/**
 * One ID set per candidate gather in buildAcquisitionSnapshot (pointer branch and main
 * branch). The set is owner-local scratch on the host, cleared when the gather begins and
 * released when its appends finish, so no gathered id is retained between gathers. It is
 * seeded lazily from the already-assembled base array on the first non-null supplement —
 * a gather with no additions never walks the base — and seeding only records ids: any
 * duplicates already in the base array stay exactly as they were. Set membership matches
 * === for every id except NaN (numeric and string ids stay distinct, -0/+0 stay equal),
 * which appendExactCandidateOnce handles explicitly.
 */
function beginExactCandidateGather(host) {
  const ids = host._candidateIdSet || (host._candidateIdSet = new Set());
  ids.clear();
  return { ids, seeded: false };
}

export function appendFieldCandidates(host, state, candidates, point, radius) {
  const hits = queryAsteroidField(state, point, radius, host._fieldTargetScratch ||= []);
  if (!hits.length) return;
  const gather = beginExactCandidateGather(host);
  for (const rock of hits) appendExactCandidateOnce(candidates, rock, gather);
  releaseExactCandidateGather(gather);
}

function appendExactCandidateOnce(candidates, entity, gather) {
  if (!entity) return;
  const id = entity.id;
  // NaN never satisfies ===, so the old full scan appended every NaN-id supplement and no
  // NaN id ever blocked another body. Set.has would match NaN (SameValueZero), so NaN
  // bypasses the set entirely: always appended, never recorded as blocking.
  if (id !== id) {
    candidates.push(entity);
    return;
  }
  if (!gather.seeded) {
    gather.seeded = true;
    for (let i = 0; i < candidates.length; i++) {
      const candidate = candidates[i];
      if (candidate && candidate.id === candidate.id) gather.ids.add(candidate.id);
    }
  }
  if (gather.ids.has(id)) return;
  gather.ids.add(id);
  candidates.push(entity);
}

function releaseExactCandidateGather(gather) {
  gather.ids.clear();
  gather.seeded = false;
}

function aimWorldFor(player, state, range) {
  const aim = state.input?.aimWorld;
  if (Number.isFinite(aim?.x) && Number.isFinite(aim?.z)) return { x: aim.x, z: aim.z };
  const angle = Number.isFinite(state.input?.aimAngle) ? state.input.aimAngle : (player.rot || 0);
  return {
    x: player.pos.x + Math.cos(angle) * range,
    z: player.pos.z + Math.sin(angle) * range,
  };
}

// Massline is a physical command, not a catalog verb. New world-object types do not need a
// separate eligibility-list edit before a player can deliberately attach to them.
/** VERB-12 — a wreck made in this swarm round can be roped before the shop. */
export function survivalRoundWreckLatchLegal(entity, state) {
  if (!entity || entity.alive === false || entity.type !== 'wreck' || !entity.pos) return false;
  const data = entity.data || {};
  if (data.runCohort !== 'survival') return false;
  const run = state && state.run;
  if (run && (run.phase === 'shop' || run.phase === 'inactive')) return false;
  const wave = data.runWave;
  const current = run && (run.wave != null ? run.wave : run.waveIndex);
  if (wave != null && current != null && Number(wave) !== Number(current)) return false;
  return Number.isFinite(entity.pos.x) && Number.isFinite(entity.pos.z);
}

export function isAttachable(entity, playerId, state) {
  // A wreck stuck to a haul has no body for the Rope to hold.
  if (entity && entity._haul === 'aboard') return false;
  if (!entity || !entity.pos || entity.id === playerId) return false;
  if (!Number.isFinite(entity.pos.x) || !Number.isFinite(entity.pos.z)) return false;
  // The Line never takes a body the main thread cannot draw: a mesh-less solid (a Foundry hall wall or
  // machine, a setpiece collider) has no presented mirror, so a rope to it grabs nothing the pilot can
  // see (cloud playtest 2026-12-07: F roped hall obstacle 215). The mirror's own predicate decides.
  // The industrial-disaster bodies their own packet ships are drawn too: entityIsPresented knows both routes.
  if (!entityIsPresented(entity)) return false;
  if (survivalRoundWreckLatchLegal(entity, state)) return true;
  if (!entity.alive) return false;
  if (entity.data?.masslineTetherable === false || entity.flags?.masslineTetherable === false) return false;
  const explicitlyTetherable = entity.data?.masslineTetherable === true
    || entity.flags?.masslineTetherable === true;
  if (!explicitlyTetherable && TRANSIENT_NON_TETHERABLE_TYPES.has(entity.type)) return false;
  // NXI-022 — the offer follows the physics. An entity whose pose is authored `physicsBody: false`
  // has no body in the SG-02 index, so the line has nothing to pull on: scripted machine proxies,
  // fauna and closed-form route actors move by their owner's script and are never advertised as
  // throwable cargo. Site machinery keeps that exclusion even when solid — its kinematic body
  // (material 'station', mass 1e9) is terrain whose cycle the site runtime owns, never tow load.
  // Loose payloads released beside it carry dynamic bodies and stay offered (NXB-006).
  if (entity.physicsBody === false) return false;
  const siteRole = entity.data?.role;
  if (siteRole === 'world_site_component' || siteRole === 'world_site_collision') return false;
  // A Mass Seed is ineligible before frame lock (travelling/locking/collapsing): it publishes
  // its own eligibility so a premature latch can never attach to a still-moving deployable.
  if (entity.type === 'massSeed') return isMassSeedTetherEligible(entity);
  return true;
}

/**
 * Runtime ownership resolution for T03 rankMasslineTargets (T04).
 * - own: player-owned deployables / wingman-tagged craft
 * - station: station-class entities (gated protected)
 * - hostile: existing isHostileToPlayer resolution
 * - ally: friendly-team ships/drones (eligible but damped by the scorer)
 * - neutral: everything else (asteroids, wrecks, passive traffic, …)
 */
function resolveMasslineOwnership(entity, player, state) {
  if (!entity) return 'neutral';
  if (entity.type === 'station') return 'station';
  // PQ-011: the player's own Mass Seed is the ONE own-deployable that must stay latch-eligible —
  // anchoring to your seed is the feature's point. It scores as neutral (no own-protection gate,
  // no ally damping); the phase gate in isAttachable still keeps it ineligible before lock.
  if (entity.type === 'massSeed') return 'neutral';

  const playerId = player && player.id;
  const ownerId = entity.ownerId ?? entity.data?.ownerId ?? entity.data?.owner ?? null;
  if (playerId != null && ownerId != null && ownerId === playerId) return 'own';
  if (entity.data?.isWingman === true) return 'own';
  if (entity.data?.echoOfPlayer === true) return 'own';

  if (isHostileToPlayer(entity, player && player.team, state)) return 'hostile';

  if ((entity.type === 'ship' || entity.type === 'drone')
      && player
      && entity.team === player.team
      && entity.id !== playerId) {
    return 'ally';
  }

  return 'neutral';
}

/**
 * Ownership as the SCORER may use it — a ranking signal only, never an eligibility gate.
 *
 * masslineTargetScoring gates 'own' and 'station' to rating 'protected' ("you cannot throw what you
 * are"). That gate is a real part of the pure scorer's contract and stays intact there, but it is
 * not the rule this game runs on: commit 4d00867e made Massline attachment purely physical ("a
 * physical command, not a catalog verb"), and the shipped behaviour is that you CAN deliberately
 * haul your own wingman, anchor to your own deployable, or swing off a station — anchoring to a big
 * immovable body is core play, not an error. Feeding those two values through would silently delete
 * that affordance the moment the scorer went live.
 *
 * So: eligibility stays where it belongs (isAttachable + range + obstruction, resolved by
 * validateAcquisitionTarget), and the scorer sees only the ranking half — an ally is still damped
 * below a comparable hostile, a hostile still gets its bonus.
 */
function masslineScoringOwnership(entity, player, state) {
  const ownership = resolveMasslineOwnership(entity, player, state);
  return ownership === 'own' || ownership === 'station' ? 'neutral' : ownership;
}

const ATTACHABLE_INDEX_BUCKETS = Object.freeze([
  'shipLike', 'stations', 'wrecks', 'asteroids', 'payloads', 'pickups', 'mines', 'charges', 'bombs',
  'damageables',
]);

// The flight grid includes sensor payloads and pickups. Before publication
// gather into our own scratch as named picks and dormant rocks are appended.
export function acquireCandidates(state, center, radius, scratch) {
  if (hasStepSpatialQuery(state)) return queryNearbyEntities(state, center, radius, scratch);
  if (!entityIndexReady(state)) {
    return queryTypes(state, ACQUIRE_TYPES, scratch, Array.isArray(state.entityList) ? 'list' : 'map');
  }
  scratch.length = 0;
  for (const lane of ATTACHABLE_INDEX_BUCKETS) {
    const list = state.entityIndex[lane];
    if (list) for (const entity of list) scratch.push(entity);
  }
  return scratch;
}

export function compareEntityIds(a, b) {
  if (Number.isFinite(a.id) && Number.isFinite(b.id)) return a.id - b.id;
  if (Number.isFinite(a.id)) return -1;
  if (Number.isFinite(b.id)) return 1;
  const aId = String(a.id);
  const bId = String(b.id);
  return aId < bId ? -1 : aId > bId ? 1 : 0;
}

function isAuthorizedFocusTarget(state, player, target) {
  if (!isAttachable(target, player?.id)) return false;
  if (target.type !== 'ship' && target.type !== 'drone') return false;
  const training = target.data?.onboardingTraining === true
    && target.data?.trainingFocusEligible === true;
  return training || isHostileToPlayer(target, player?.team, state);
}

/** Presentation/play scale: Flyby Focus and future assists widen latch without changing physics. */
export function latchGraceScale(state) {
  const focus = state && state.player && state.player.flybyFocus;
  if (focus && focus.active) return Math.max(1, Number(focus.latchScale) || 2.4);
  return 1;
}

export function surfacePointToward(entity, worldPoint) {
  const radius = Math.max(0, finite(entity && entity.radius));
  if (!(radius > 0) || !worldPoint) return { x: entity.pos.x, y: 0, z: entity.pos.z };
  const dx = finite(worldPoint.x, entity.pos.x) - entity.pos.x;
  const dz = finite(worldPoint.z, entity.pos.z) - entity.pos.z;
  const d = Math.hypot(dx, dz);
  if (!(d > 1e-6)) return { x: entity.pos.x, y: 0, z: entity.pos.z };
  const contactRadius = radius * 0.72;
  return {
    x: entity.pos.x + dx / d * contactRadius,
    y: 0,
    z: entity.pos.z + dz / d * contactRadius,
  };
}

export function distance2d(a, b) {
  if (!a || !b) return Number.NaN;
  return Math.hypot(finite(a.x) - finite(b.x), finite(a.z) - finite(b.z));
}
