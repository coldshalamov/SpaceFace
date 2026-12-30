// Body records and atomic replacement of the native world. Both loading routes use the
// same staging and publication sequence. A paced load can yield only before publication.
import { validatePhysicsSavePayload } from '../../save/physicsSaveValidation.js';
import { clearPhysicsBodyNativeFailure } from '../physicsAuthority.js';
import { stableEntityKeyOf, legacyStableEntityKeyOf } from '../stableEntityIdentity.js';
import { occupantGenerationOf } from '../entity.js';
import { globalToFrame } from '../coordinates.js';
import { isAnchoredPhysicalBody } from '../physicalResponse.js';
import { POST_P_DIRTY, POST_V_DIRTY } from '../physicsBodyTable.js';
import { ColumnVec3 } from '../transformTable.js';
import {
  bodyTranslation, bodyLinvel, readBodyInto, PLANAR_STRIDE, PLANAR_TY, PLANAR_VY,
  PLANAR_QX, PLANAR_QY, PLANAR_QZ, PLANAR_QW, PLANAR_WX, PLANAR_WY, PLANAR_WZ,
  setBodyTranslationXYZ, setBodyRotation, setBodyYaw, setBodyLinvelXYZ, setBodyAngvelXYZ, sleepBody, wakeBody,
} from '../rapierBodyIO.js';
import { restoreAttachmentRecords, cloneSpringState, normalizeLocalAnchor } from './attachmentSprings.js';
import { readBodySleep } from './sleepPolicy.js';
import { stampBodySnapshot, boundedYawRate, finite, invalidatePreStepYaw, _vecReadScratch } from './bodyRecord.js';

// The save envelope's physics section: schema 5 is exportBodyRecords(); load rebuilds Rapier from entities.
export const SG02_BODY_RECORDS_SCHEMA_VERSION = 5;

// Keep attachment and 3D pose work off the cold planar capture path.
function exportAttachments(lines, attachments, attachmentOrder, omitted) {
  for (const [id, attachment] of lines) {
    if (omitted && (omitted.has(attachment.ownerId) || omitted.has(attachment.targetId))) continue;
    const key = String(id);
    attachments[key] = {
      attachmentId: key,
      defId: String(attachment.defId || 'unknown'),
      ownerId: String(attachment.ownerId),
      targetId: String(attachment.targetId),
      sourceSocketId: attachment.sourceSocketId ?? null,
      targetSocketId: attachment.targetSocketId ?? null,
      sourceAnchorLocal: normalizeLocalAnchor(attachment.anchorA),
      targetAnchorLocal: normalizeLocalAnchor(attachment.anchorB),
      restLength: finite(attachment.restLength),
      break: saveRecordPlain(attachment.break),
      spring: saveRecordPlain(attachment.spring),
      forceScale: finite(attachment.forceScale, 1),
      reelRevision: Math.max(0, Math.trunc(finite(attachment.reelRevision))),
      springState: cloneSpringState(attachment.springState),
      tick: Math.max(0, Math.trunc(finite(attachment.createdTick))),
    };
    attachmentOrder.push(key);
  }
}

// Floor rescue can change the live pose after the owner's post-step snapshot.
const floorPose = new Float64Array(PLANAR_STRIDE);
function exportFloorPose(body) {
  const p = readBodyInto(body, floorPose);
  return { y: finite(p[PLANAR_TY]), vy: finite(p[PLANAR_VY]),
    q: [finite(p[PLANAR_QX]), finite(p[PLANAR_QY]), finite(p[PLANAR_QZ]), finite(p[PLANAR_QW])],
    w: [finite(p[PLANAR_WX]), finite(p[PLANAR_WY]), finite(p[PLANAR_WZ])] };
}

/**
 * The save envelope's physics section: one small record per body, read from the entity and body
 * tables the owner already keeps (no Rapier snapshot, no attestation). Entity scalars carry
 * position and velocity; this adds what a rebuilt world cannot re-derive: resting sleep, the
 * 3D state of a floor body, body-response scales, tumble material and the contact-episode and
 * throw-provenance clocks. Load rebuilds Rapier from the entities and applies these records
 * (`rebuildWorldFromEntities[Steps]`), so a save never pays for a solver snapshot (R27).
 */
export function exportBodyRecords(owner) {
  if (!owner._bodyPlugins.exportReady(owner)) return null;
  const bodies = {};
  const bodyOrder = new Array(owner.records.size);
  const attachments = {};
  const attachmentOrder = [];
  let omitted;
  // Keep the map's order and keys without allocating an [id, record] pair per body.
  let count = 0, valid = true;
  owner.records.forEach((rec, id) => {
    if (!valid) return;
    if (!rec?.body || !rec.entity || !owner._bodyPlugins.exportRecordReady(owner, rec)) {
      valid = false;
      return;
    }
    const entity = rec.entity, key = String(id);
    // A grabbed light enemy returns as one free pack row. Its temporary hull
    // and joints must not bind to a different body that gets this ID on load.
    if (entity.data?.lightRow) {
      (omitted ??= new Set()).add(id);
      return;
    }
    const pos = entity.pos, vel = entity.vel;
    const row = {
      x: finite(pos?.x), z: finite(pos?.z), vx: finite(vel?.x), vz: finite(vel?.z),
      yaw: finite(entity.rot), wy: finite(entity.angVel),
      sleeping: readBodySleep(rec),
      sleepAllowed: rec._sleepAllowed ?? null,
      sourceLife: occupantGenerationOf(entity),
      entityType: entity.type,
    };
    const stableKey = stableEntityKeyOf(entity);
    if (stableKey) row.stableKey = stableKey;
    if (entity.isPlayer === true) row.isPlayer = true;
    if (rec.bodyResponseMassScale !== 1) row.massScale = rec.bodyResponseMassScale;
    if (rec.bodyResponseInertiaScale !== 1) row.inertiaScale = rec.bodyResponseInertiaScale;
    if (rec._tumbleMaterial === true) row.tumble = true;
    const lastTick = rec._playerContactLastTick ?? null, debt = rec._playerContactCumulativeDeltaV ?? 0;
    const impulseAge = Number.isSafeInteger(rec._impulseStampTick) && rec._impulseStampTick <= owner.tick
      ? owner.tick - rec._impulseStampTick : null;
    // S1: recent-throw provenance survives save/load as an AGE, so a body thrown just
    // before the save still reads thrown for the rest of the provenance window.
    if (lastTick !== null || debt > 0 || impulseAge !== null) {
      row.contactEpisode = { lastTick, cumulativeDeltaV: debt, ...(impulseAge !== null ? { impulseAgeTicks: impulseAge } : {}) };
    }
    if (rec.floorBody === true) row.floor = exportFloorPose(rec.body);
    bodies[key] = row;
    bodyOrder[count++] = key;
  });
  if (!valid) return null;
  bodyOrder.length = count;
  if (owner.attachments.size) exportAttachments(owner.attachments, attachments, attachmentOrder, omitted);
  return {
    schema: SG02_BODY_RECORDS_SCHEMA_VERSION,
    backend: 'rapier-dynamic',
    tick: owner.tick,
    accumulator: finite(owner.accumulator),
    frameOrigin: { x: owner._frameOrigin.x, z: owner._frameOrigin.z },
    frameOriginSeq: owner._frameOriginSeq,
    bodyOrder,
    bodies,
    attachmentOrder,
    attachments,
  };
}

export function rebuildWorldFromEntities(owner, Owner, entities, options) {
  // Immediate rebuild uses the unpaced sync and completes in the first turn.
  return rebuildWorldFromEntitiesSteps(owner, Owner, entities, options, undefined, false).next().value;
}

// A sector rebuild can shift the ids of every prop. These fixed FX are absent
// from the actor lists and can spin, but their world centres never move. Match
// only a unique saved and live centre, and keep the actor remap independent.
function savedDressingRows(restore, entities, { dressingById, liveEntities }) {
  const occupied = new Set(entities.map(e => e?.id));
  const byPosition = new Map();
  for (const row of dressingById.values()) {
    if (!row?.dressingResident || row.type !== 'fx' || row.alive === false || row.isPlayer
      || !Number.isFinite(row.pos?.x) || !Number.isFinite(row.pos?.z)
      || row.collides !== true || row.physicsBody?.dynamic !== false
      || occupied.has(row.id) || liveEntities?.has(row.id)) continue;
    const key = `${row.pos.x},${row.pos.z}`;
    byPosition.set(key, byPosition.has(key) ? null : row);
  }
  const matches = new Map(), claimed = new Map();
  for (const [id, saved] of restore.rows) {
    if (saved.entityType !== 'fx' || saved.isPlayer || saved.floor || saved.vx || saved.vz || saved.wy) continue;
    const row = byPosition.get(`${saved.x},${saved.z}`);
    if (!row || saved.stableKey !== stableEntityKeyOf(row) || saved.sourceLife !== occupantGenerationOf(row)
      || (restore.remap?.has(id) && String(restore.remap.get(id)) !== String(row.id))) continue;
    if (claimed.has(row)) {
      matches.delete(claimed.get(row));
      continue;
    }
    claimed.set(row, id);
    matches.set(id, row);
  }
  return matches;
}

export function* rebuildWorldFromEntitiesSteps(owner, Owner, entities = [], options = {}, yieldEvery = 16, paced = true) {
  owner._bodyPlugins.validateRestore(owner, options);
  const destinationBoundary = retainNativeDestination(owner);
  const bodyRestore = retainBodyRecords(options);
  if (bodyRestore && options.dressingById?.size) {
    bodyRestore.dressing = savedDressingRows(bodyRestore, entities, options);
    if (bodyRestore.dressing.size) entities = [...entities, ...bodyRestore.dressing.values()];
  }
  const originalContracts = new Map();
  for (const entity of entities) if (entity) originalContracts.set(entity, {
    spec: entity.physicsBody, data: entity.data, life: entity.occupantGeneration,
    x: entity.pos?.x, z: entity.pos?.z, restored: false,
  });
  const candidate = new Owner(owner.RAPIER, {
    fixedDt: owner.fixedDt, quantum: owner.quantum, mode: owner.mode,
    captureContactImpacts: owner.captureContactImpacts, publishTelemetry: owner.publishTelemetry,
    frameOrigin: options.frameOrigin || owner._frameOrigin,
    frameOriginSeq: options.frameOriginSeq ?? owner._frameOriginSeq,
  });
  // Keep the step clock monotonic for throw provenance and contact episodes.
  candidate.tick = Math.max(owner.tick, bodyRestore ? bodyRestore.tick : 0);
  // The floor law decides which bodies are 3D floor bodies; the rebuilt world needs it before it mints any.
  const floorLaw = Object.hasOwn(options, 'floorLaw') ? options.floorLaw : owner._floorLaw;
  if (floorLaw) candidate.setFloorLaw(floorLaw);
  let committed = false;
  try {
    // Construction may move coincident spawns. Stage those mirrors too so a later
    // native construction failure cannot mutate entities belonging to the old owner.
    const originals = new Map();
    const staged = orderEntitiesForRestore(entities, bodyRestore).map(entity => {
      if (!entity) return entity;
      const scratch = { ...entity, pos: entity.pos && { ...entity.pos },
        prevPos: entity.prevPos && { ...entity.prevPos }, vel: entity.vel && { ...entity.vel },
        flags: entity.flags && { ...entity.flags } };
      if (Object.hasOwn(entity, 'occupantGeneration')) Object.defineProperty(scratch, 'occupantGeneration', Object.getOwnPropertyDescriptor(entity, 'occupantGeneration'));
      originals.set(scratch, entity);
      return scratch;
    });
    candidate._bodyPlugins.prepareRestore(candidate, originals);
    if (paced) {
      yield 'native-rebuild-staged';
      yield* candidate.syncFromEntitiesSteps(staged, yieldEvery);
    } else {
      candidate.syncFromEntities(staged);
    }
    if (candidate._pendingNativeRebuilds.size) throw new Error('scalar_body_reconstruction_failed');
    if (paced) yield 'native-rebuild-mirrored';
    // Saved poses replace any temporary spawn separation. Keep both the pose and the
    // wake-up from attaching a tow on the scratch entities until publication succeeds.
    const impactBodies = restoreBodyRecords(candidate, bodyRestore, originals, originalContracts, entities);
    restoreAttachmentRecords(candidate, bodyRestore);
    const mirrors = [];
    function stage(target, key, value) {
      if (!Object.is(target[key], value)) mirrors.push({ entity: target, key, value });
    }
    for (const rec of candidate.records.values()) {
      const scratch = rec.entity, entity = originals.get(scratch);
      const source = originalContracts.get(entity);
      // A paced load can lose a row's claim at the final yield. Publish only an
      // accepted pose or the displacement introduced during native construction.
      if (source.restored || (source.life === entity.occupantGeneration
        && (scratch.pos?.x !== source.x || scratch.pos?.z !== source.z))) {
        for (const property of ['pos', 'prevPos']) {
          if (!entity[property] || !scratch[property]) continue;
          stage(entity[property], 'x', scratch[property].x);
          stage(entity[property], 'z', scratch[property].z);
        }
      }
      if (source.restored) {
        if (entity.vel && scratch.vel) {
          stage(entity.vel, 'x', scratch.vel.x);
          stage(entity.vel, 'z', scratch.vel.z);
        }
        stage(entity, 'rot', scratch.rot);
        stage(entity, 'angVel', scratch.angVel);
      } else if (source.restoredRot) {
        // Fixed scenery: only the saved yaw mirrors back (its velocity mirror is
        // not meaningful, and the full restored staging assumes a dynamic vel).
        stage(entity, 'rot', scratch.rot);
      }
      if (rec._lines?.size) stage(entity, 'physicsIslandId', scratch.physicsIslandId);
      rec.entity = entity;
      candidate._bodyPlugins.rebind(rec, entity);
    }
    for (const line of candidate.attachments.values()) {
      line.ownerEntity = line.owner.entity;
      line.targetEntity = line.target.entity;
    }
    owner._commitNativeOwner(candidate, mirrors, { destinationBoundary, originalContracts, ...candidate._bodyPlugins.transferOptions(options) });
    committed = true;
    if (impactBodies && options.restoredImpactContacts) {
      for (const [aId, bId, speed] of bodyRestore.impactContacts) {
        const a = impactBodies.get(aId), b = impactBodies.get(bId);
        if (a && b && a !== b) options.restoredImpactContacts.push([a, b, speed]);
      }
    }
  } finally {
    // A generator abandoned mid-drive (iterator.return on a parked drive)
    // runs finally but never catch — the scratch RAPIER world + its
    // colliders would leak without the committed flag.
    if (!committed) candidate.dispose();
  }
}

// Apply the saved body records to the freshly built bodies. Contact budgets, throw provenance,
// resting sleep, body-response scales, tumble material and a floor body's 3D state are gameplay
// facts a scalar rebuild cannot re-derive. A record applies only to the body it describes: the
// same explicit remap or same-life check and the same live entity contract. A body the save
// does not describe simply keeps its scalar rebuild.
function restoreBodyRecords(owner, restore, originals, originalContracts, entities) {
  if (!restore || !restore.current()) return;
  const { rows, remap } = restore;
  const impactBodies = restore.impactContacts.length ? new Map() : null;
  if (Number.isFinite(restore.accumulator) && restore.accumulator >= 0) owner.accumulator = restore.accumulator;
  const byId = new Map();
  for (const rec of owner.records.values()) byId.set(String(rec.entity.id), rec);
  const stableEntities = new Map();
  for (const entity of entities) {
    const key = stableEntityKeyOf(entity);
    if (!key) continue;
    if (stableEntities.has(key)) stableEntities.set(key, null);
    else stableEntities.set(key, entity);
  }
  // One membership set for the whole row loop; Set identity matches includes identity.
  const entitySet = new Set(entities);
  const rejoined = restore.dressing?.size ? new Set(restore.dressing.values()) : null;
  for (const [savedId, saved] of rows) {
    const remapped = remap ? remap.get(savedId) : null;
    const dressing = restore.dressing?.get(savedId);
    let id = dressing?.id ?? remapped;
    if (id == null && saved.stableKey) id = stableEntities.get(saved.stableKey)?.id ?? null;
    if (id == null) id = savedId;
    if (id == null) continue;
    const rec = byId.get(String(id));
    const entity = originals.get(rec?.entity), original = originalContracts.get(entity);
    // A coincident numeric id from a different saved row cannot overwrite this prop.
    if (dressing ? entity !== dressing : rejoined?.has(entity)) continue;
    if (!entity || entity.alive === false
      || !original || !entitySet.has(entity) || original.life !== entity.occupantGeneration
      || original.spec !== entity.physicsBody || original.data !== entity.data) continue;
    // Identity proofs apply to fixed bodies too: type must match, a stable key must
    // match (or the remap-gated legacy key), and dynamic rows must additionally
    // carry the saved occupant generation. Fixed rows may legitimately carry no
    // sourceLife (dormant dressing), so theirs is only checked when present.
    // A row from before the shard key split names a shard by its parent boulder's key; the
    // explicit remap already proved which body it is, so that old key still matches it.
    if ((saved.entityType && entity.type !== saved.entityType)
      || (saved.stableKey && stableEntityKeyOf(entity) !== saved.stableKey
        && !(remapped != null && legacyStableEntityKeyOf(entity) === saved.stableKey))) continue;
    if (!remap && Number.isSafeInteger(saved.sourceLife) && saved.sourceLife > 0
      && occupantGenerationOf(entity) !== saved.sourceLife) continue;
    if (!remap && rec.spec.dynamic
      && (!Number.isSafeInteger(saved.sourceLife) || saved.sourceLife <= 0)) continue;
    // Only join episodes through proven identities. A partially populated remap
    // can leave a recycled numeric slot with no connection to the old occupant.
    if (impactBodies && (remapped != null || dressing
      || (saved.stableKey && stableEntities.get(saved.stableKey) === entity)
      || (saved.sourceLife > 0 && saved.sourceLife === occupantGenerationOf(entity)))) {
      impactBodies.set(savedId, rec);
    }
    if (!rec.spec.dynamic) {
      // Fixed scenery keeps its authored pose on a scalar rebuild, but a body whose
      // yaw the live world rotated (doors, gates, fixtures) saved its true pose in
      // the row: re-apply translation and yaw so the restored world matches it.
      const floorBody0 = rec.floorBody === true, f0 = saved.floor;
      const staged0 = rec.entity;
      // An anchored body's offset belongs to its recoil row, already applied above; without one it
      // stands at rest, however far a knock had pushed it when the game was saved.
      // A body with its own saved entity row stands where that row put it, or where its owner has
      // moved it since (an old wreck site that was relocated): this older copy never drags it back.
      const ownRow = entity.flags?.persistent === true;
      const at = ownRow || isAnchoredPhysicalBody(entity) ? { x: staged0.pos.x, z: staged0.pos.z } : saved;
      const yaw0 = ownRow ? staged0.rot : saved.yaw;
      // Already standing where it was saved: leave the pose its own builder gave it, to the last bit.
      if (!floorBody0 && staged0.pos.x === at.x && staged0.pos.z === at.z && staged0.rot === yaw0) continue;
      const local0 = globalToFrame(at, owner._frameOrigin, {});
      staged0.pos.x = at.x; staged0.pos.z = at.z;
      if (staged0.prevPos && typeof staged0.prevPos === 'object') {
        staged0.prevPos.x = at.x; staged0.prevPos.z = at.z;
      }
      staged0.rot = yaw0;
      original.restoredRot = true;
      setBodyTranslationXYZ(rec.body, local0.x,
        floorBody0 ? f0?.y ?? finite(bodyTranslation(rec.body, _vecReadScratch).y) : 0, local0.z);
      if (!floorBody0) setBodyYaw(rec.body, yaw0);
      if (f0 && floorBody0) {
        setBodyRotation(rec.body, { x: f0.q[0], y: f0.q[1], z: f0.q[2], w: f0.q[3] }, false);
        setBodyAngvelXYZ(rec.body, f0.w[0], f0.w[1], f0.w[2], false);
      }
      invalidatePreStepYaw(rec);
      owner._setBodyPose(rec, local0.x, local0.z);
      owner._bodyTable.setKinematics(owner._ensureRow(rec), local0.x, local0.z, 0, 0, yaw0, 0);
      stampBodySnapshot(rec, entity.id, at.x, at.z, yaw0, 0, 0, 0);
      continue;
    }
    const episode = saved.contactEpisode;
    // S1: recent-throw provenance survives rebuild for ANY body (thrown rocks and hulls are
    // not players) — restored behind the owner's own clock, which a reload of an
    // earlier save leaves ahead of the world tick, and never as a refreshed window.
    if (Number.isSafeInteger(episode?.impulseAgeTicks) && episode.impulseAgeTicks >= 0) {
      rec._impulseStampTick = owner.tick - episode.impulseAgeTicks;
    }
    // Normalization checked all six scalars, including on legacy rows. A regenerated rock
    // starts at its authored pose, so the saved pose and momentum must replace it together.
    const local = globalToFrame(saved, owner._frameOrigin, {});
    const wy = boundedYawRate(saved.wy);
    const staged = rec.entity;
    const yawChanged = staged.rot !== saved.yaw;
    original.restored = true;
    staged.pos.x = saved.x;
    staged.pos.z = saved.z;
    if (staged.prevPos && typeof staged.prevPos === 'object') {
      staged.prevPos.x = saved.x;
      staged.prevPos.z = saved.z;
    }
    // A parked dressing row has a pose and no velocity of its own; its body still takes the saved one.
    if (staged.vel) { staged.vel.x = saved.vx; staged.vel.z = saved.vz; }
    staged.rot = saved.yaw;
    staged.angVel = saved.wy;
    const floorBody = rec.floorBody === true, f = saved.floor;
    const y = floorBody ? f?.y ?? finite(bodyTranslation(rec.body, _vecReadScratch).y) : 0;
    const vy = floorBody ? f?.vy ?? finite(bodyLinvel(rec.body, _vecReadScratch).y) : 0;
    setBodyTranslationXYZ(rec.body, local.x, y, local.z);
    // The planar descriptor already used staged.rot. Rapier's setter normalizes
    // its f32 quaternion again, shifting even an untouched quarter turn by one ULP.
    if (!floorBody && yawChanged) setBodyYaw(rec.body, saved.yaw);
    invalidatePreStepYaw(rec);
    setBodyLinvelXYZ(rec.body, saved.vx, vy, saved.vz);
    if (!floorBody) setBodyAngvelXYZ(rec.body, 0, -wy, 0);
    owner._setBodyPose(rec, local.x, local.z);
    owner._markPostDirty(rec, POST_P_DIRTY | POST_V_DIRTY);
    owner._bodyTable.setKinematics(owner._ensureRow(rec), local.x, local.z, saved.vx, saved.vz, saved.yaw, wy);
    stampBodySnapshot(rec, entity.id, saved.x, saved.z, saved.yaw, saved.vx, saved.vz, wy);
    if (saved.massScale !== 1 || saved.inertiaScale !== 1) {
      owner.contactResponse.applyBodyResponse(rec, { massScale: saved.massScale, inertiaScale: saved.inertiaScale });
    }
    if (saved.tumble === true) owner.contactResponse.syncTumbleMaterial(rec, true);
    if (f && floorBody) {
      setBodyRotation(rec.body, { x: f.q[0], y: f.q[1], z: f.q[2], w: f.q[3] }, false);
      setBodyAngvelXYZ(rec.body, f.w[0], f.w[1], f.w[2], false);
    }
    // Align the rebuilt body's sleep state with the saved world. A body minted
    // asleep at spawn but awake at save must wake (slow bodies froze after
    // Continue); a body asleep at save must sleep even though its snapshot
    // velocity mirror is the stale pre-sleep value Rapier itself zeroed —
    // otherwise the first step applies a full penetration correction to a
    // resting contact straight play never resolves.
    if (saved.sleepAllowed != null) rec._sleepAllowed = saved.sleepAllowed;
    if (typeof rec.body.isSleeping === 'function') {
      if (saved.sleeping === true && saved.sleepAllowed !== false
        && (rec.floorBody === true || rec._createdCanSleep === true)
        && !rec.body.isSleeping()) sleepBody(rec.body);
      // Legacy (schema 3/4) rows have no sleeping field: never wake on their default.
      else if (saved.sleeping !== true && !saved.legacy && rec.body.isSleeping()) wakeBody(rec.body);
    }
    if (entity.isPlayer !== true || saved.isPlayer !== true) continue;
    // A stale episode is still honest provenance: older envelopes serialized the world tick
    // as 0, so a real saved lastTick reads as "from the future" here, and an episode older
    // than the bridge window simply resets its give budget at the next live contact (the
    // consumer already compares tickNow - lastTick against PLAYER_CONTACT_EVENT_BRIDGE_TICKS).
    // Dropping either case loses the throw/contact history the save contract preserves.
    if (!episode || !Number.isSafeInteger(episode.lastTick) || episode.lastTick < 0
      || !Number.isFinite(episode.cumulativeDeltaV) || episode.cumulativeDeltaV < 0) continue;
    rec._playerContactLastTick = episode.lastTick;
    rec._playerContactCumulativeDeltaV = episode.cumulativeDeltaV;
  }
  return impactBodies;
}

export function commitNativeOwner(owner, candidate, mirrors = [], options = {}) {
  const destinationBoundary = options.destinationBoundary || retainNativeDestination(owner);
  if (!destinationBoundary()) throw new Error('native_owner_superseded');
  const transfer = candidate._bodyPlugins.prepareTransfer(candidate, owner, options.originalContracts, options);
  mirrors.push(...transfer.mirrors);
  const previousWorld = owner.world, previousQueue = owner._eventQueue;
  const previousFailures = owner._pendingNativeRebuilds;
  // Native staging must not publish a partial set of sleeping mirrors either. Game entities
  // use ordinary data properties; refuse accessor/read-only destinations before writing any.
  for (const mirror of mirrors) {
    const descriptor = Object.getOwnPropertyDescriptor(mirror.entity, mirror.key);
    let writable = false;
    if (descriptor) {
      if ('value' in descriptor) {
        writable = descriptor.writable === true;
        mirror.rollbackValue = descriptor.value;
      } else if (typeof descriptor.set === 'function') {
        // ColumnVec3 transform slots are accessor-backed table views. They are writable through
        // the setter even though they have no data descriptor's `writable` flag; capture the
        // current value so publication rollback has the same atomic contract as a data field.
        writable = true;
        mirror.rollbackValue = mirror.entity[mirror.key];
        mirror.customSetter = !ColumnVec3.ownsAxisSetter(mirror.entity, mirror.key, descriptor.set);
      }
    } else {
      writable = Object.isExtensible(mirror.entity);
    }
    if (!writable) throw new Error('entity_mirror_not_writable');
    mirror.descriptor = descriptor;
  }
  // Every owner slot is constructor-owned, configurable data. Check before publication so
  // the following replacement cannot fail midway on an externally sealed/read-only owner.
  if (!Object.isExtensible(owner)) throw new Error('native_owner_not_extensible');
  for (const descriptor of Object.values(Object.getOwnPropertyDescriptors(owner))) {
    if (!descriptor.configurable) throw new Error('native_owner_slot_not_configurable');
  }
  if (!destinationBoundary() || !transfer.current()) throw new Error('native_owner_superseded');
  let written = 0;
  try {
    for (const mirror of mirrors) {
      // A store, not a reconfigure. defineProperty on an existing data field deprecates the
      // shared entity map, and the next property read migrates every body to dictionary mode.
      written++;
      mirror.entity[mirror.key] = mirror.value;
      // Every write checks for a successor world. Only a custom setter can re-enter
      // the game here. Validate the entire destination around the batch and after
      // each such callback, not after every coordinate of every body.
      if (owner.world !== previousWorld || (mirror.customSetter && !destinationBoundary())) {
        throw new Error('native_owner_superseded');
      }
    }
    transfer.validatePublication(destinationBoundary);
    if (!Object.isExtensible(owner) || Object.values(Object.getOwnPropertyDescriptors(owner)).some(d => !d.configurable)) throw new Error('native_owner_slot_not_configurable');
  } catch (error) {
    for (let index = written - 1; destinationBoundary() && index >= 0; index--) {
      const mirror = mirrors[index];
      if (mirror.customSetter && Object.is(mirror.entity[mirror.key], mirror.rollbackValue)) continue;
      if (mirror.descriptor) mirror.entity[mirror.key] = mirror.rollbackValue;
      else delete mirror.entity[mirror.key];
    }
    throw error;
  }
  const descriptors = Object.getOwnPropertyDescriptors(candidate);
  // Keep the passes bound to the live owner when adopting the staged world and its rows.
  descriptors.contactResponse.value = owner.contactResponse;
  descriptors.floorPhysics.value = owner.floorPhysics;
  // The filter callback closes over the owner that constructed the staged candidate;
  // rebind it so thrown-contact receipts stamp the live owner's current tick after Continue.
  descriptors._contactHooks.value = { filterContactPair: (a, b) => owner._filterThrownContact(a, b) };
  for (const key of Object.keys(owner)) if (!(key in descriptors)) delete owner[key];
  Object.defineProperties(owner, descriptors);
  // Publication succeeded and cannot be undone here. Attempt the transfer commit, the
  // failure-receipt clearing and the previous-handle freeing in full, then let the first
  // post-publication error escape; a throw midway must neither skip the clearing nor
  // retain the superseded world handles.
  let publicationError = null;
  try { transfer.commit(); } catch (error) { publicationError = error; }
  for (const pending of previousFailures.values()) {
    try { clearPhysicsBodyNativeFailure(pending.entity, owner, pending.failureReceipt); }
    catch (error) { publicationError ??= error; }
  }
  // Publication succeeded. Cleanup is best-effort and MUST NOT escape into the staging
  // catch, which would otherwise free the world now installed on the live owner.
  for (const cleanup of [
    () => previousQueue?.free(),
    () => previousWorld?.free(),
  ]) {
    try { cleanup(); }
    catch (_) { owner._diagnostics.nativeCleanupFailed = true; }
  }
  if (publicationError) throw publicationError;
}

// Cold owner replacement retains its destination before any callback-capable native staging.
function retainNativeDestination(owner) {
  const slots = ['world', '_eventQueue', 'records', '_colliderOwners', 'dynamicRecords', 'attachments', '_suspendedAttachments'];
  const refs = slots.map(key => [key, owner[key]]);
  const maps = refs.filter(([, value]) => value instanceof Map).map(([key, value]) => [key, [...value]]);
  const sets = refs.filter(([, value]) => value instanceof Set).map(([key, value]) => [key, [...value]]);
  const colliderEntries = [...owner._colliderOwners.values()].map(entry => ({ entry, rec: entry.rec, collider: entry.collider }));
  const records = [...owner.records.values()].map(rec => ({ rec, entity: rec.entity, body: rec.body, spec: rec.spec,
    collider: rec.collider, colliders: rec.colliders, members: [...rec.colliders] }));
  return () => colliderEntries.every(r => r.entry.rec === r.rec && r.entry.collider === r.collider)
    && records.every(r => r.rec.entity === r.entity && r.rec.body === r.body && r.rec.spec === r.spec
      && r.rec.collider === r.collider && r.rec.colliders === r.colliders && r.colliders.length === r.members.length
      && r.members.every((c, i) => r.colliders[i] === c))
    && refs.every(([key, value]) => owner[key] === value)
    && maps.every(([key, entries]) => owner[key].size === entries.length && entries.every(([id, value]) => owner[key].get(id) === value))
    && sets.every(([key, entries]) => owner[key].size === entries.length && entries.every(value => owner[key].has(value)));
}

/**
 * Read any `data.physics` payload into ordered maps of detached rows and attachments. The maps
 * preserve the envelope's explicit order. Schema 5 is the current export. Schema 3/4 are the
 * retired solver-snapshot envelopes: their per-body fields are read directly and the snapshot bytes
 * and attestation tables are never decoded. Null, `{ anchoredRecoil }` and unknown shapes return
 * null (the world is then rebuilt from entity scalars alone). Rows are fresh plain copies, so a
 * later mutation of the payload cannot change a retained claim.
 */
export function normalizePhysicsSavePayload(payload) {
  if (!payload || typeof payload !== 'object' || !validatePhysicsSavePayload(payload).ok) return null;
  const schema = payload.schema;
  if ((schema !== 3 && schema !== 4 && schema !== 5) || payload.backend !== 'rapier-dynamic'
    || !Array.isArray(payload.bodyOrder) || !payload.bodies || typeof payload.bodies !== 'object') return null;
  const nat = v => Number.isSafeInteger(v) && v >= 0;
  const positiveOr1 = v => (Number.isFinite(v) && v > 0 ? v : 1);
  const rows = new Map();
  for (const id of payload.bodyOrder) {
    if (typeof id !== 'string' || !Object.hasOwn(payload.bodies, id) || rows.has(id)) continue;
    const r = payload.bodies[id];
    if (!r || typeof r !== 'object') continue;
    let row;
    if (schema === 5) {
      row = { x: r.x, z: r.z, vx: r.vx, vz: r.vz, yaw: r.yaw, wy: r.wy, sleeping: r.sleeping === true,
        sleepAllowed: typeof r.sleepAllowed === 'boolean' ? r.sleepAllowed : null,
        sourceLife: nat(r.sourceLife) ? r.sourceLife : null, isPlayer: r.isPlayer === true,
        entityType: typeof r.entityType === 'string' ? r.entityType : null,
        stableKey: typeof r.stableKey === 'string' ? r.stableKey : null,
        massScale: positiveOr1(r.massScale), inertiaScale: positiveOr1(r.inertiaScale), tumble: r.tumble === true,
        contactEpisode: null, floor: null, legacy: false };
    } else {
      const s = r.state;
      if (!s || typeof s !== 'object' || !['x', 'z', 'vx', 'vz', 'yaw', 'wy'].every(k => Number.isFinite(s[k]))) continue;
      row = { x: s.x, z: s.z, vx: s.vx, vz: s.vz, yaw: s.yaw, wy: s.wy, sleeping: false,
        sleepAllowed: typeof r.sleepAllowed === 'boolean' ? r.sleepAllowed : null,
        sourceLife: nat(r.sourceLife) ? r.sourceLife : null, isPlayer: r.identity?.isPlayer === true,
        massScale: positiveOr1(r.bodyResponseMassScale), inertiaScale: positiveOr1(r.bodyResponseInertiaScale),
        tumble: r.tumbleMaterial === true, contactEpisode: null, floor: null, legacy: true };
    }
    const c = r.contactEpisode;
    if (c && typeof c === 'object' && (c.lastTick === null || nat(c.lastTick))
      && Number.isFinite(c.cumulativeDeltaV) && c.cumulativeDeltaV >= 0) {
      row.contactEpisode = { lastTick: c.lastTick, cumulativeDeltaV: c.cumulativeDeltaV };
      if (nat(c.impulseAgeTicks)) row.contactEpisode.impulseAgeTicks = c.impulseAgeTicks;
    }
    const f = schema === 5 ? r.floor : null;
    if (f && Array.isArray(f.q) && f.q.length === 4 && Array.isArray(f.w) && f.w.length === 3
      && Number.isFinite(f.y) && Number.isFinite(f.vy)) row.floor = { y: f.y, vy: f.vy, q: [...f.q], w: [...f.w] };
    rows.set(id, row);
  }
  const attachments = new Map();
  if (schema === 5 && payload.attachmentOrder) {
    // Validation already proved the order, identities and fields. Detach nested spring
    // state before paced construction yields. createAttachment owns normalization.
    for (const id of payload.attachmentOrder) {
      attachments.set(id, saveRecordPlain(payload.attachments[id]));
    }
  }
  return { tick: nat(payload.tick) ? payload.tick : 0,
    accumulator: Number.isFinite(payload.accumulator) && payload.accumulator >= 0 ? payload.accumulator : 0,
    // Older scalar saves start with no known contact episodes.
    impactContacts: schema === 5 && payload.impactContacts ? payload.impactContacts.map(row => row.slice()) : [],
    rows, attachments };
}

// Capture the save owner's mapping before paced construction can yield. Semantic aliases do
// not claim bodies; duplicate body claims, a changed map, or a changed restore clock refuse
// only this optional metadata transfer. The scalar world remains an honest reconstruction.
function retainBodyRecords(options) {
  const source = options.bodyRecords;
  const normalized = normalizePhysicsSavePayload(source);
  const tick = options.bodyRecordsTick, sourceMap = options.entityIdRemap;
  if (!normalized || !Number.isSafeInteger(tick) || tick < 0
    || (sourceMap != null && !(sourceMap instanceof Map))) return null;
  const remap = sourceMap == null ? null : new Map(sourceMap), targets = new Set();
  if (remap) for (const [id, target] of remap) {
    if (typeof id !== 'string' || target == null) return null;
    if (!normalized.rows.has(id)) continue;
    if (targets.has(String(target))) return null;
    targets.add(String(target));
  }
  function current() {
    if (options.bodyRecords !== source || options.bodyRecordsTick !== tick || options.entityIdRemap !== sourceMap) return false;
    if (remap) {
      if (sourceMap.size !== remap.size) return false;
      for (const [id, target] of remap) if (sourceMap.get(id) !== target) return false;
    }
    return typeof options.bodyRecordsCurrent !== 'function' || options.bodyRecordsCurrent();
  }
  return { ...normalized, remap, tick, current };
}

function saveRecordPlain(value) {
  if (Array.isArray(value)) return value.map(saveRecordPlain);
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value)) {
      if (typeof value[key] === 'function' || value[key] === undefined) continue;
      out[key] = saveRecordPlain(value[key]);
    }
    return out;
  }
  return typeof value === 'number' && !Number.isFinite(value) ? null : value;
}

// Bodies the save described are minted first, in the saved order (so solver iteration order
// matches the saved world); anything new keeps its place after them.
function orderEntitiesForRestore(entities, restore) {
  if (!restore?.rows.size) return entities;
  const rank = new Map(), stableRank = new Map();
  let position = 0;
  for (const [savedId, row] of restore.rows) {
    const dressing = restore.dressing?.get(savedId);
    const id = dressing?.id ?? restore.remap?.get(savedId) ?? savedId;
    const r = position++;
    if (id != null && (dressing || !rank.has(String(id)))) rank.set(String(id), r);
    if (row && row.stableKey && !stableRank.has(row.stableKey)) stableRank.set(row.stableKey, r);
  }
  if (!rank.size) return entities;
  const saved = [], rest = [];
  for (const entity of entities) {
    let r = entity ? rank.get(String(entity.id)) : undefined;
    if (r === undefined && stableRank.size) r = stableRank.get(stableEntityKeyOf(entity));
    if (r === undefined) rest.push(entity); else saved.push([r, entity]);
  }
  saved.sort((a, b) => a[0] - b[0]);
  return [...saved.map(pair => pair[1]), ...rest];
}
