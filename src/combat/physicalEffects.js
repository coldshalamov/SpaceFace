// Shared force recipient discovery and arcade response. Rapier still owns motion.
import { hasStepSpatialQuery, queryStepCandidates, STEP_MASK } from '../core/spatialQuery.js';
import { occupantGenerationOf } from '../core/entity.js';
import { resolvePhysicsBodySpec, queuePhysicsImpulse, prepareExternalPhysicsImpulse } from '../core/physicsAuthority.js';
import { environmentResponse, isEnvironmentalBody, isAnchoredPhysicalBody, isPhysicalMissionBody, PHYSICAL_REFERENCE_MASS } from '../core/physicalResponse.js';
import { queryAsteroidField, getAsteroidFieldRock, promoteAsteroidFieldRock,
  asteroidFieldCollisionRadiusBound, physicalBodyCollisionRadius } from '../world/asteroidField.js';
import { routeRecoilThroughWinchBrace } from './attachments.js';
import { hasBlockingPanels, blastOccluded } from './pylonShieldQuery.js';
import { numberOr } from '../core/math.js';
import { grabbableRowsNear, lightGrabOf } from '../core/battle/lightGrab.js';
import { foundryLift, liftContact } from '../systems/foundryGateCover.js';

// Recoil provenances whose along-line component a taut winch brace (build_map §30.1 RW-01)
// converts into line load instead of hull velocity. Every other impulse kind is untouched.
const WINCH_BRACE_RECOIL_TAGS = new Set(['mass_driver_recoil', 'weapon_recoil']);

export { environmentResponse, isEnvironmentalBody } from '../core/physicalResponse.js';
const RUNTIMES = new WeakMap();
export const PROMOTIONS_PER_TICK = 12;
function runtime(state) {
  let rt = RUNTIMES.get(state);
  if (!rt) { rt = { tick: -1, promoted: 0, blasts: [], lastDrain: -1 }; RUNTIMES.set(state, rt); }
  const tick = state.tick || 0;
  if (rt.tick !== tick) { rt.tick = tick; rt.promoted = 0; }
  return rt;
}
function eligible(entity, includeAnchored = true) {
  if (!entity || entity.alive === false || !entity.pos || entity.physicsBody === false || (entity.type === 'fx' && !isPhysicalMissionBody(entity))) return false;
  if (entity.type === 'planet') return false;
  if (isAnchoredPhysicalBody(entity)) return includeAnchored;
  const spec = resolvePhysicsBodySpec(entity);
  return !!spec?.dynamic;
}
function distance2(e, center) { return (e.pos.x - center.x) ** 2 + (e.pos.z - center.z) ** 2; }
function compareIds(a, b) {
  if (Number.isFinite(a) && Number.isFinite(b)) return a - b;
  const sa = String(a);
  const sb = String(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}
function ordered(a, b, center) { return distance2(a, center) - distance2(b, center) || compareIds(a.id, b.id); }
function promote(state, record, helpers, rt) {
  const existing = state.entities?.get(record.id);
  if (existing?.alive !== false && existing) return existing;
  if (rt.promoted >= PROMOTIONS_PER_TICK) return null;
  const body = promoteAsteroidFieldRock(state, record.id, helpers, 'physical-effect');
  if (body) rt.promoted++;
  return body;
}

// The step grid includes live shots and loose cargo. Dormant rocks still
// belong to the compact field. Keep scratch private across nested queries.
const LOOSE_TYPES = new Set(['pickup', 'wreck', 'payload', 'mine']);
const SHARED_GATHER = { out: [], live: [], records: [], seen: new Set() };
let gatherDepth = 0;

function acquireGather() {
  if (gatherDepth++ === 0) return SHARED_GATHER;
  return { out: [], live: [], records: [], seen: new Set() };
}
function releaseGather(scratch) {
  if (--gatherDepth <= 0 && scratch === SHARED_GATHER) {
    scratch.out.length = 0;
    scratch.live.length = 0;
    scratch.records.length = 0;
    scratch.seen.clear();
  }
}

// Scripted fauna only receive an effect on explicit admission, while
// loose cargo and combat bodies can be sensors.
function physicalRecipient(e, options) {
  return e.collides || e.type === 'ship' || e.type === 'drone' || e.type === 'projectile'
    || LOOSE_TYPES.has(e.type) || e.data?.majorDebris
    || (e.type === 'fauna' && typeof options.alsoEligible === 'function' && options.alsoEligible(e));
}

function admitCandidate(e, cx, cz, radius, options, seen, out) {
  if (!e || e.alive === false || !e.pos || e.id === options.excludeId || seen.has(e.id)) return;
  const reach = radius + (options.collisionRadii === true
    ? physicalBodyCollisionRadius(e) : Math.max(0, numberOr(e.radius)));
  const dx = e.pos.x - cx;
  const dz = e.pos.z - cz;
  if (dx * dx + dz * dz > reach * reach) return;
  if (options.contains && !options.contains(e)) return;
  seen.add(e.id);
  out.push(e);
}

function gatherPhysicalCandidates(state, center, radius, options) {
  const scratch = acquireGather();
  const { out, records, seen } = scratch;
  const cx = center.x;
  const cz = center.z;
  const fieldRadius = options.collisionRadii === true ? radius + asteroidFieldCollisionRadiusBound(state) : radius;
  try {
    // Fields supply a specialized query. A beam lends the disc it already
    // gathered for hulls and optics. Neither path needs another live query.
    const spatial = !options.queryLive && hasStepSpatialQuery(state);
    let live = scratch.live;
    if (options.queryLive) {
      options.queryLive(state, center, radius, live);
    } else if (options.liveCandidates) {
      live = options.liveCandidates;
    } else if (spatial) {
      const footprint = options.collisionRadii === true ? STEP_MASK.COLLISION_FOOTPRINT : STEP_MASK.FOOTPRINT;
      queryStepCandidates(state, center, radius, live, STEP_MASK.ENTITIES | footprint);
    } else {
      live = state.entityList?.length ? state.entityList : state.entities?.values?.() || live;
    }
    queryAsteroidField(state, center, fieldRadius, records);
    for (const body of live) {
      if (spatial && !physicalRecipient(body, options)) continue;
      admitCandidate(body, cx, cz, radius, options, seen, out);
    }
    for (let i = 0; i < records.length; i++) admitCandidate(records[i], cx, cz, radius, options, seen, out);
    // Light enemies only for a caller that says how many it may lift (telekinesis).
    if (options.lightRows > 0) {
      const ask = { limit: options.lightRows, accept: (row) => !options.contains || options.contains(row) };
      // The page has no table: its preview reads the drawn rows by the same rule.
      grabbableRowsNear(state, center, radius, out, ask);
    }
    if (options.sort !== false) out.sort((a, b) => ordered(a, b, center));
  } catch (err) {
    releaseGather(scratch);
    throw err;
  }
  return scratch;
}

export function queryPhysicalBodies(state, center, radius, helpers, out = [], options = {}) {
  out.length = 0;
  if (!state || !center || !(radius > 0)) return out;
  // readOnly (the row-493 held-key preview): no promotion, no promotion-budget clock, and the
  // eligibility test reads a shallow copy. Resolving a body spec fills in `physicsBody` on the
  // object it is handed, and a dormant field rock that gains one changes what other readers see
  // (masslineObstacleRadius takes the body radius over the collider rule), so a presentation
  // query must never hand it the record itself.
  const readOnly = options.readOnly === true;
  const rt = readOnly ? null : runtime(state);
  const scratch = gatherPhysicalCandidates(state, center, radius, options);
  try {
    const candidates = scratch.out;
    for (let i = 0; i < candidates.length; i++) {
      const candidate = candidates[i];
      // Visibility/contact queries can choose a recipient before paying the shared promotion
      // budget. Compact bodies remain real blockers even when no physics slot is available.
      const body = state.entities?.get(candidate.id)
        || (readOnly || options.promote === false ? candidate
          : candidate.lightRow ? lightGrabOf(state)?.take(candidate.id) : promote(state, candidate, helpers, rt));
      if (!eligible(readOnly ? { ...body } : body, options.includeAnchored !== false)
        && !(typeof options.alsoEligible === 'function' && options.alsoEligible(body))) continue;
      out.push(body);
    }
  } finally {
    releaseGather(scratch);
  }
  return out;
}

export function resolvePhysicalImpulse(entity, impulse, options = {}) {
  const spec = resolvePhysicsBodySpec(entity);
  let scale = 1;
  if (isAnchoredPhysicalBody(entity) && options.scaleEnvironment !== false) scale = spec.mass / PHYSICAL_REFERENCE_MASS * 0.08;
  else if (options.scaleEnvironment !== false && isEnvironmentalBody(entity)) {
    scale = spec.mass / PHYSICAL_REFERENCE_MASS * environmentResponse(entity);
  }
  const reference = Number(options.referenceImpulse);
  const length = Math.hypot(numberOr(impulse?.x), numberOr(impulse?.z));
  if (Number.isFinite(reference) && reference >= 0 && length > 0 && isEnvironmentalBody(entity)) scale *= reference / length;
  return { x: numberOr(impulse?.x) * scale, y: 0, z: numberOr(impulse?.z) * scale };
}

export function deliverPhysicalImpulseDetailed(state, entity, impulse, evidence = null, options = {}) {
  if (!eligible(entity) || entity.flags?.docked || (entity.id === state?.playerId && state?.ui?.docked)) {
    return { accepted: false, impulse: { x: 0, y: 0, z: 0 }, deltaV: 0 };
  }
  let deliveredImpulse = impulse;
  const recoilTag = String(evidence?.tag ?? evidence?.provenance?.tag ?? '');
  if (WINCH_BRACE_RECOIL_TAGS.has(recoilTag)) {
    const braced = routeRecoilThroughWinchBrace(state, entity.id, impulse);
    if (braced) deliveredImpulse = { x: braced.appliedX, z: braced.appliedZ };
  }
  const resolved = resolvePhysicalImpulse(entity, deliveredImpulse, options);
  const meta = { ...evidence, tick: evidence?.tick ?? state?.tick ?? 0, externalEffect: true,
    continuous: options.continuous === true, dt: options.dt ?? 1 / 60,
    isPlayerTarget: entity.id === state?.playerId || entity.isPlayer === true };
  if (!meta.provenance && (meta.actorId != null || meta.weaponId || meta.tag)) {
    meta.provenance = { actorId: meta.actorId ?? null, weaponId: meta.weaponId ?? null, tag: meta.tag || meta.kind || 'physical_effect', tick: meta.tick };
  }
  const prepared = prepareExternalPhysicsImpulse(entity, resolved, meta);
  if (!prepared || Math.hypot(prepared.x, prepared.z) === 0) {
    return { accepted: false, impulse: { x: 0, y: 0, z: 0 }, deltaV: 0 };
  }
  const deliveryEvidence = { ...meta, externalProtected: true };
  let accepted;
  if (options.port?.applyImpulse && !isAnchoredPhysicalBody(entity)) {
    accepted = options.port.applyImpulse({ entityId: entity.id, impulse: prepared,
      ...deliveryEvidence, point: evidence?.point ?? null, provenance: meta.provenance,
      maxTorque: evidence?.maxTorque });
  } else accepted = queuePhysicsImpulse(entity, prepared, deliveryEvidence);
  const mass = resolvePhysicsBodySpec(entity).mass;
  return { accepted: accepted !== false, impulse: prepared, deltaV: Math.hypot(prepared.x, prepared.z) / mass };
}

// Continuous fields already supply planar momentum. The queue debits the player's
// budget once and writes the admitted vector directly into the field's receipt.
const CONTINUOUS_META = {
  kind: undefined, tick: 0, provenance: undefined, motionIntent: undefined,
  externalEffect: true, continuous: true, dt: 1 / 60, isPlayerTarget: false,
};
export function deliverContinuousImpulseInto(state, entity, impulse, evidence, dt, out) {
  out.accepted = false; out.x = 0; out.y = 0; out.z = 0;
  if (!eligible(entity) || entity.flags?.docked || (entity.id === state?.playerId && state?.ui?.docked)) return out;
  let deliveredImpulse = impulse;
  const tagCandidate = evidence ? (evidence.tag ?? evidence.provenance?.tag) : undefined;
  if (tagCandidate !== undefined && WINCH_BRACE_RECOIL_TAGS.has(String(tagCandidate))) {
    const braced = routeRecoilThroughWinchBrace(state, entity.id, impulse);
    if (braced) deliveredImpulse = { x: braced.appliedX, z: braced.appliedZ };
  }
  const meta = CONTINUOUS_META;
  const tick = evidence?.tick ?? state?.tick ?? 0;
  meta.kind = evidence?.kind;
  meta.tick = tick;
  meta.motionIntent = evidence?.motionIntent;
  meta.dt = dt ?? 1 / 60;
  meta.isPlayerTarget = entity.id === state?.playerId || entity.isPlayer === true;
  let provenance = evidence?.provenance;
  if (!provenance && (evidence?.actorId != null || evidence?.weaponId || evidence?.tag)) {
    provenance = { actorId: evidence.actorId ?? null, weaponId: evidence.weaponId ?? null,
      tag: evidence.tag || evidence.kind || 'physical_effect', tick };
  }
  meta.provenance = provenance;
  out.x = numberOr(deliveredImpulse?.x);
  out.z = numberOr(deliveredImpulse?.z);
  out.accepted = queuePhysicsImpulse(entity, out, meta, out);
  meta.provenance = undefined;
  return out;
}

export function deliverPhysicalImpulse(state, entity, impulse, evidence = null, options = {}) {
  return deliverPhysicalImpulseDetailed(state, entity, impulse, evidence, options).accepted;
}

export function deliverPhysicalAcceleration(state, entity, acceleration, dt, evidence = null, options = {}) {
  const spec = resolvePhysicsBodySpec(entity);
  if (!spec || !(dt > 0)) return false;
  const coupling = isAnchoredPhysicalBody(entity) ? 0.08
    : options.coupleEnvironment !== false && isEnvironmentalBody(entity) ? environmentResponse(entity) : 1;
  const scale = spec.mass * dt * coupling;
  return deliverPhysicalImpulse(state, entity, { x: numberOr(acceleration?.x ?? acceleration?.ax) * scale,
    z: numberOr(acceleration?.z ?? acceleration?.az) * scale }, evidence,
  { scaleEnvironment: false, continuous: true, dt, ...options });
}

// Light enemies are not entities, so the walk below never finds them. Every blast reaches them through here.
// A bomb or impulse charge ignores sides on ships, so it does on rows. `sparesRows` is a dart's blast, which spares its own side.
const PACK_BLAST_KINDS = new Set(['bomb_blast', 'impulse_charge']);
const PACK_MASS = 10;
const PACK_MAX_SHOVE = 90;
function strikePack({ center, radius, payload, helpers, statuses, sparesRows, rowDv, minShare, fullRadius, daisyGen }) {
  if (!payload || sparesRows) return;
  const request = { pos: center, radius, edge: 0, cause: 'explosive', ownerId: payload.sourceId, statuses, fullRadius,
    tangent: numberOr(payload.tangentRatio), damage: numberOr(payload.damage),
    // Only cap an impulse estimated from the pack's proxy mass. Card
    // effects specify the same velocity change for each hull directly.
    dv: rowDv == null ? Math.min(PACK_MAX_SHOVE, numberOr(payload.baseImpulse) / PACK_MASS) : numberOr(rowDv) };
  if (minShare > 0) request.minShare = minShare;
  if (daisyGen) request.daisyGen = daisyGen;
  if (PACK_BLAST_KINDS.has(payload.kind)) helpers?.pack?.blast(request);
  else helpers?.pack?.strike(request);
}

// Snapshot the recipients at detonation, not their positions on a later tick. Delayed
// compact bodies receive the same blast once, even after the source has disappeared.
export function schedulePhysicalBlast(state, request) {
  if (!state || !request?.center || !(request.radius > 0) || typeof request.onBody !== 'function') return false;
  const center = { x: request.center.x, z: request.center.z };
  const scratch = gatherPhysicalCandidates(state, center, request.radius, request);
  let ids;
  try {
    const candidates = scratch.out;
    // Resolve the leaf at detonation. A delayed delivery cannot sneak
    // through an opening made after the shockwave struck the steel.
    const lift = foundryLift(state);
    ids = new Array(candidates.length);
    let count = 0;
    for (const body of candidates) {
      if (lift && liftContact(lift, request.center, body.pos)) continue;
      ids[count++] = body.id;
    }
    ids.length = count;
  } finally {
    releaseGather(scratch);
  }
  const job = { ...request, center, pending: ids, delivered: new Set() };
  // Linked shield pylons (packet 06): remember the source's side now - a delayed drain may outlive it.
  const pylonSourceId = request.payload ? request.payload.sourceId : null;
  if (pylonSourceId != null) {
    const src = state.entities && state.entities.get(pylonSourceId);
    // Explicit null preserves unprovable original provenance; never bind a delayed shot to
    // a new occupant merely because the numeric source id was reused before detonation.
    job.sourceLife = Object.prototype.hasOwnProperty.call(request.payload, 'sourceLife')
      ? request.payload.sourceLife : occupantGenerationOf(src);
    job.sourceTeam = Object.prototype.hasOwnProperty.call(request.payload, 'sourceTeam')
      ? request.payload.sourceTeam : src?.team ?? null;
  }
  strikePack(request);
  const rt = runtime(state);
  rt.blasts.push(job);
  drainBlast(state, rt, job, request.helpers);
  if (!job.pending.length) rt.blasts.splice(rt.blasts.indexOf(job), 1);
  return true;
}

function drainBlast(state, rt, job, helpers) {
  const remaining = [];
  for (const id of job.pending) {
    if (job.delivered.has(id)) continue;
    let body = state.entities?.get(id);
    if (!body || body.alive === false) {
      body = null;
      const rec = getAsteroidFieldRock(state, id);
      if (rec) {
        if (rec.liveEntityId != null) {
          const live = state.entities?.get(rec.liveEntityId);
          if (live && live.alive !== false) body = live;
        }
        if (!body) body = promote(state, rec, helpers, rt);
      }
      if (!body) {
        if (rec) remaining.push(id);
        continue;
      }
    }
    // alsoEligible: caller-admitted bodies that fail the physics eligibility (kinematic
    // fauna are blast-damage targets even though no impulse may move them).
    if (!eligible(body, job.includeAnchored !== false)
      && !(typeof job.alsoEligible === 'function' && job.alsoEligible(body))
      // A shield pylon endpoint is a fixed, destructible body (packet 06): a blast can hurt it.
      && !(body.alive !== false && body.data && body.data.shieldPylonEndpoint === true)) continue;
    job.delivered.add(id);
    // Linked shield pylons (packet 06): a blast whose straight path to this body crosses a panel that
    // blocks its (attributed) source never reaches it. An explosion centred ON a wall, a pair's own
    // endpoints, and a blast with no attributed source are not occluded (see pylonShieldQuery).
    if (hasBlockingPanels(state) && job.payload && job.payload.sourceId != null
      && blastOccluded(state, job, job.center, body, job.payload.sourceId,
        Number(job.payload.damage) || 0, Number(job.payload.baseImpulse) || 0)) continue;
    job.onBody(body);
  }
  job.pending = remaining;
}

export function tickPhysicalEffects(state, dt, helpers) {
  if (!state) return;
  const rt = runtime(state);
  if (rt.lastDrain === rt.tick) return;
  rt.lastDrain = rt.tick;
  // The spread snapshot insulates the drain loop from schedulePhysicalBlast splicing or
  // appending rt.blasts inside an onBody callback; it is skipped only when the list is
  // already empty, the common case, so an idle tick allocates nothing here.
  if (rt.blasts.length) {
    for (const job of [...rt.blasts]) drainBlast(state, rt, job, job.helpers || helpers);
  }
  // In-place compaction with filter's exact predicate and relative order: rt.blasts is
  // private to this runtime (every writer re-reads it through runtime(state)), so keeping
  // the one retained array instead of allocating its replacement each tick changes nothing
  // a caller can observe.
  let write = 0;
  for (let read = 0; read < rt.blasts.length; read++) {
    const job = rt.blasts[read];
    if (job.pending.length) rt.blasts[write++] = job;
  }
  rt.blasts.length = write;
}

export function clearPhysicalEffects(state) { RUNTIMES.delete(state); }
