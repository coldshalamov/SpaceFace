// Reusable render-only entity classification frame.
//
// The renderer attaches one record per live mesh at bind and detaches it at release, keyed by
// (run, entity ID, presentationOccupantGeneration). Records and category memberships are retained
// across frames; classify patches them in place only when their observable state changes. No
// simulation state or Three.js objects are owned here.

import { occluderDuckCandidate } from './cameraOccluders.js';

const CATEGORY_ARRAYS = {
  inView: 'records',
  contactShadow: 'contactShadows',
  shipAuxiliary: 'shipAux',
  authored: 'authored',
  asteroidInstance: 'asteroids',
  occluderCandidate: 'occluderCandidates',
};
const CATEGORY_FLAGS = Object.keys(CATEGORY_ARRAYS);

function entityGeneration(entity, mesh) {
  const generation = entity && entity.occupantGeneration;
  if (generation !== undefined) return generation;
  const meshGeneration = mesh && mesh.userData && mesh.userData.presentationOccupantGeneration;
  return meshGeneration === undefined ? null : meshGeneration;
}

function asteroidEligible(entity, mesh) {
  return !!(entity && entity.type === 'asteroid' && mesh && mesh.userData && mesh.userData.asteroidInstanceBody);
}

function authoredEligible(userData) {
  return userData.authoredAssetState != null
    || userData.authoredRenderContract != null
    || userData.renderContract != null
    || typeof userData.requestAuthoredUpgrade === 'function';
}

// Shadow eligibility is a property of the body, independent of colour-pass visibility.
function contactShadowEligible(entity, userData) {
  return entity._noShadow !== true
    && (((entity.type === 'ship' || entity.type === 'station') && userData.hasContactShadow === true)
      || userData.freeAttitude === true);
}

export function createRenderEntityFrame() {
  return {
    frameId: 0,
    traversals: 0,
    entitiesVisited: 0,
    byId: new Map(),
    // byId owns all bound lives. Only the current view feeds the colour and crowd passes.
    records: [],
    _nextOrder: 1,
    _dirtyRecords: [],
    _asteroidChanges: [],
    contactShadows: [],
    shipAux: [],
    authored: [],
    asteroids: [],
    occluderCandidates: [],
    // Retained authored-owner feed for the scene instance pools. Visibility transitions
    // enter/leave authoredChanges/authoredRemovals; damaged owners stay in authoredAnimated
    // until their signal settles or they leave the authored set. The sync consumes the two
    // pending sets, so a frame that skips the sync does not lose its transitions.
    authoredChanges: new Set(),
    authoredRemovals: new Set(),
    authoredAnimated: new Set(),
  };
}

// Most births append in order. Re-entry and release use the same ordering without
// a linear search for every ship when a camera cut changes the whole view.
function setMembership(frame, record, flag, next) {
  if (record[flag] === next) return;
  record[flag] = next;
  const list = frame[CATEGORY_ARRAYS[flag]];
  if (next && (!list.length || list[list.length - 1].order < record.order)) {
    list.push(record);
    return;
  }
  let lo = 0, hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (list[mid].order < record.order) lo = mid + 1;
    else hi = mid;
  }
  if (next) list.splice(lo, 0, record);
  else list.splice(lo, 1);
}

// Only transitions touch the animation set. The closure after classify can
// change the signal again before the draw, so both writers use this path.
function observeOwnerSignal(frame, record, data, entered = false) {
  const damage = data.damageState, rim = data.powerPlowRim;
  const changed = record.observedDamageState !== damage || record.observedPlowRim !== rim;
  if (!entered && !changed) return false;
  record.observedDamageState = damage;
  record.observedPlowRim = rim;
  if (record.authored) {
    if (damage === 'damaged' || damage === 'critical') frame.authoredAnimated.add(record);
    else frame.authoredAnimated.delete(record);
  }
  return changed;
}

function leaveAuthored(frame, record) {
  frame.authoredRemovals.add(record.mesh);
  frame.authoredChanges.delete(record);
  frame.authoredAnimated.delete(record);
}

function clearMemberships(frame, record) {
  if (record.authored) leaveAuthored(frame, record);
  for (const flag of CATEGORY_FLAGS) setMembership(frame, record, flag, false);
}

/**
 * Attach the retained record for one mesh life. Re-attaching the same life and root is a no-op.
 * A new generation or run under the same entity ID replaces the old record before any classify,
 * so the next occupant cannot inherit its predecessor's memberships or dirty flags.
 */
export function attachRenderEntity(frame, entity, mesh, run = null) {
  if (!frame || !entity || !mesh || entity.id == null) return null;
  const generation = entityGeneration(entity, mesh);
  const existing = frame.byId.get(entity.id);
  if (existing) {
    if (existing.run === run && existing.mesh === mesh && existing.generation === generation) {
      existing.entity = entity;
      return existing;
    }
    detachRenderEntity(frame, entity.id);
  }

  const record = createRecord(entity.id);
  record.order = frame._nextOrder++;
  record.run = run;
  record.generation = generation;
  record.attached = true;
  record.entity = entity;
  record.mesh = mesh;
  frame.byId.set(entity.id, record);
  // Shadow-casting membership is independent of the colour pass; an offscreen asteroid stays
  // eligible for the pool's shadow-frustum submission from the moment it binds.
  setMembership(frame, record, 'asteroidInstance', entity.alive !== false && asteroidEligible(entity, mesh));
  return record;
}

/** Detach a mesh life at release. A stale unbind whose root no longer owns the id is ignored. */
export function detachRenderEntity(frame, entityId, mesh = null) {
  if (!frame || entityId == null) return false;
  const record = frame.byId.get(entityId);
  if (!record) return false;
  if (mesh && record.mesh !== mesh) return false;
  clearMemberships(frame, record);
  record.attached = false;
  record.visible = false;
  record.viewCulled = true;
  frame.byId.delete(entityId);
  return true;
}

/** Shift retained frame-local cached poses with a floating-origin rebase. */
export function rebaseRenderEntityFrame(frame, dx, dz) {
  if (!frame || (!dx && !dz)) return frame;
  for (const record of frame.byId.values()) {
    if (!record.initialized) continue;
    record.x += dx;
    record.z += dz;
    // Pooled chunks hold frame-local instance matrices. A rebase moves every live owner
    // mesh and cached record pose together, so the record is not transform-dirty; the
    // retained feed carries the relayout explicitly.
    if (record.authored) frame.authoredChanges.add(record);
  }
  return frame;
}

/**
 * Rebuild view-dependent state from retained lives after a reset, cut or missed structural change.
 * Records themselves survive; category lists are repopulated in stable attach order as the next
 * classify pass observes visibility and camera membership.
 */
export function rebuildRenderEntityFrame(frame) {
  if (!frame) return frame;
  for (const record of frame.byId.values()) {
    if (record.authored && record.mesh) frame.authoredRemovals.add(record.mesh);
  }
  frame.authoredChanges.clear();
  frame.authoredAnimated.clear();
  for (const name of CATEGORY_FLAGS) frame[CATEGORY_ARRAYS[name]].length = 0;
  frame._dirtyRecords.length = 0;
  frame._asteroidChanges.length = 0;
  frame.entitiesVisited = 0;
  for (const record of frame.byId.values()) {
    for (const flag of CATEGORY_FLAGS) record[flag] = false;
    record.visible = false;
    record.viewCulled = true;
    record.initialized = false;
    record.transformDirty = false;
    record.visibilityDirty = false;
    record.detailDirty = false;
    record.renderDirty = false;
    record.seenFrame = 0;
    record._dirtyQueued = false;
    if (record.entity.alive !== false && asteroidEligible(record.entity, record.mesh)) {
      record.asteroidInstance = true;
      frame.asteroids.push(record);
    }
  }
  return frame;
}

/**
 * Align the retained lives with the renderer's mesh map (structural event: reset, cut or missed
 * release) and rebuild the view-facing memberships.
 */
export function reconcileRenderEntityFrame(frame, meshes, options = {}) {
  if (!frame || !meshes) return frame;
  const run = options.run ?? null;
  for (const [id, record] of frame.byId) {
    if (meshes.get(id) !== record.mesh) detachRenderEntity(frame, id);
  }
  for (const [id, mesh] of meshes) {
    const entity = options.resolveEntity?.(id, mesh) ?? frame.byId.get(id)?.entity;
    if (entity) attachRenderEntity(frame, entity, mesh, run);
  }
  return rebuildRenderEntityFrame(frame);
}

export function beginRenderEntityFrame(frame) {
  if (!frame) return null;
  frame.frameId = (frame.frameId + 1) >>> 0 || 1;
  frame.traversals = 0;
  frame.entitiesVisited = 0;
  for (const record of frame._dirtyRecords) {
    record.transformDirty = false;
    record.visibilityDirty = false;
    record.detailDirty = false;
    record.renderDirty = false;
    record._dirtyQueued = false;
  }
  frame._dirtyRecords.length = 0;
  return frame;
}

export function classifyRenderEntity(frame, entity, mesh, options = false) {
  if (!frame || !entity || !mesh || entity.id == null) return null;
  const viewCulled = typeof options === 'boolean' ? options : !!options?.viewCulled;
  let record = frame.byId.get(entity.id);
  if (!record || record.mesh !== mesh || record.generation !== entityGeneration(entity, mesh)) {
    record = attachRenderEntity(frame, entity, mesh, record?.run);
  }
  record.entity = entity;
  record.contactOnly = typeof options === 'object' && options?.contactOnly === true;
  if (entity.alive === false) {
    clearMemberships(frame, record);
    record.visible = false;
    record.viewCulled = true;
    record.initialized = false;
    return null;
  }

  const position = mesh.position || ZERO_VECTOR;
  const rotation = mesh.rotation || ZERO_VECTOR;
  const scale = mesh.scale || UNIT_VECTOR;
  const visible = mesh.visible !== false;
  const userData = mesh.userData || EMPTY_OBJECT;
  const lodLevel = userData.lod && userData.lod.level || null;
  const transformDirty = !record.initialized
    || record.x !== position.x || record.y !== position.y || record.z !== position.z
    || record.rx !== rotation.x || record.ry !== rotation.y || record.rz !== rotation.z
    || record.sx !== scale.x || record.sy !== scale.y || record.sz !== scale.z;
  const visibilityDirty = !record.initialized
    || record.visible !== visible
    || record.viewCulled !== viewCulled;
  const detailDirty = !record.initialized || record.lodLevel !== lodLevel;
  const renderDirty = transformDirty || visibilityDirty || detailDirty;

  record.seenFrame = frame.frameId;
  if (transformDirty) {
    record.x = position.x; record.y = position.y; record.z = position.z;
    record.rx = rotation.x; record.ry = rotation.y; record.rz = rotation.z;
    record.sx = scale.x; record.sy = scale.y; record.sz = scale.z;
  }
  if (visibilityDirty) {
    record.viewCulled = viewCulled;
    record.visible = visible;
    setMembership(frame, record, 'inView', !viewCulled);
  }
  if (detailDirty) record.lodLevel = lodLevel;
  // beginRenderEntityFrame already cleared the previous frame's changes.
  // A second classification in this frame still replaces its first result.
  if (renderDirty || record.renderDirty) {
    record.transformDirty = transformDirty;
    record.visibilityDirty = visibilityDirty;
    record.detailDirty = detailDirty;
    record.renderDirty = renderDirty;
    record.initialized = true;
    if (!record._dirtyQueued) {
      record._dirtyQueued = true;
      frame._dirtyRecords.push(record);
    }
  }

  // Async mounts, owner handoffs and flags can change on an otherwise
  // stationary mesh. Keep the common comparisons on named properties and
  // touch the ordered membership lists only on actual transitions.
  const live = visible && !viewCulled;
  const shadow = contactShadowEligible(entity, userData);
  const auxiliary = live && entity.type === 'ship';
  const asteroid = asteroidEligible(entity, mesh);
  const occluder = live && occluderDuckCandidate(entity);
  const authored = live && authoredEligible(userData);
  const entered = authored && !record.authored;
  if (record.contactShadow !== shadow) setMembership(frame, record, 'contactShadow', shadow);
  if (record.shipAuxiliary !== auxiliary) setMembership(frame, record, 'shipAuxiliary', auxiliary);
  if (record.asteroidInstance !== asteroid) setMembership(frame, record, 'asteroidInstance', asteroid);
  if (record.occluderCandidate !== occluder) setMembership(frame, record, 'occluderCandidate', occluder);
  if (record.authored !== authored) {
    setMembership(frame, record, 'authored', authored);
    if (!authored) leaveAuthored(frame, record);
  }
  const signalChanged = observeOwnerSignal(frame, record, userData, entered);
  if (authored && (entered || renderDirty || signalChanged)) frame.authoredChanges.add(record);

  frame.entitiesVisited++;
  return record;
}

/**
 * Capture an authored owner's damage/rim signal after the renderer's per-frame damage
 * closure ran. The closure writes userData after classify, so without this observation
 * the owned pooled instances would lag a damage transition by one frame.
 */
export function noteRenderEntityOwnerSignal(frame, entityId, mesh) {
  if (!frame || entityId == null || !mesh) return false;
  const record = frame.byId.get(entityId);
  if (!record || record.mesh !== mesh) return false;
  if (!observeOwnerSignal(frame, record, mesh.userData || EMPTY_OBJECT)) return false;
  if (record.authored) frame.authoredChanges.add(record);
  return true;
}

// The instance pool retains its own roster. Feed it only changes when
// sparse, in the same order as the shadow-caster list so newly visible
// rocks take identical picking slots. A cut or reordered visit uses that
// list directly instead of sorting or copying a second dense array.
export function asteroidChanges(frame) {
  const changes = frame._asteroidChanges;
  const dirty = frame._dirtyRecords;
  if (!dirty) return frame.asteroids;
  changes.length = 0;
  if (dirty.length >= frame.asteroids.length) return frame.asteroids;
  let previous = 0;
  for (let i = 0; i < dirty.length; i++) {
    const record = dirty[i];
    if (!record.asteroidInstance) continue;
    if (record.order < previous) return frame.asteroids;
    changes.push(record);
    previous = record.order;
  }
  return changes;
}

export function endRenderEntityFrame(frame) {
  if (!frame) return null;
  frame.traversals++;
  return frame;
}

function createRecord(id) {
  return {
    id,
    inView: false,
    run: null,
    generation: null,
    attached: false,
    order: 0,
    entity: null,
    mesh: null,
    seenFrame: 0,
    initialized: false,
    visible: false,
    viewCulled: true,
    contactOnly: false,
    transformDirty: false,
    visibilityDirty: false,
    detailDirty: false,
    renderDirty: false,
    _dirtyQueued: false,
    lodLevel: null,
    contactShadow: false,
    shipAuxiliary: false,
    authored: false,
    asteroidInstance: false,
    occluderCandidate: false,
    observedDamageState: null,
    observedPlowRim: null,
    x: 0, y: 0, z: 0,
    rx: 0, ry: 0, rz: 0,
    sx: 1, sy: 1, sz: 1,
  };
}

const EMPTY_OBJECT = Object.freeze({});
const ZERO_VECTOR = Object.freeze({ x: 0, y: 0, z: 0 });
const UNIT_VECTOR = Object.freeze({ x: 1, y: 1, z: 1 });
