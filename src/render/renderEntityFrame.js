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
  if (flag === 'authored') {
    if (next) {
      frame.authoredChanges.add(record);
    } else {
      if (record.mesh) frame.authoredRemovals.add(record.mesh);
      frame.authoredChanges.delete(record);
      frame.authoredAnimated.delete(record);
    }
  }
}

function updateAuthoredAnimated(frame, record) {
  const damage = record.observedDamageState;
  const animated = record.authored === true && record._signalObserved === true
    && (damage === 'damaged' || damage === 'critical');
  if (animated) frame.authoredAnimated.add(record);
  else frame.authoredAnimated.delete(record);
}

function clearMemberships(frame, record) {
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
  if (entity.alive === false) {
    clearMemberships(frame, record);
    frame.authoredChanges.delete(record);
    frame.authoredAnimated.delete(record);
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
  const damageState = userData.damageState;
  const plowRim = userData.powerPlowRim;
  const signalObserved = record._signalObserved === true;
  const signalChanged = signalObserved
    && (record.observedDamageState !== damageState || record.observedPlowRim !== plowRim);
  if (!signalObserved || signalChanged) {
    record._signalObserved = true;
    record.observedDamageState = damageState;
    record.observedPlowRim = plowRim;
  }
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
  record.viewCulled = viewCulled;
  record.visible = visible;
  record.transformDirty = transformDirty;
  record.visibilityDirty = visibilityDirty;
  record.detailDirty = detailDirty;
  record.renderDirty = renderDirty;
  record.lodLevel = lodLevel;
  record.x = position.x; record.y = position.y; record.z = position.z;
  record.rx = rotation.x; record.ry = rotation.y; record.rz = rotation.z;
  record.sx = scale.x; record.sy = scale.y; record.sz = scale.z;
  record.initialized = true;
  if (renderDirty && !record._dirtyQueued) {
    record._dirtyQueued = true;
    frame._dirtyRecords.push(record);
  }
  setMembership(frame, record, 'inView', !viewCulled);

  setMembership(frame, record, 'contactShadow', contactShadowEligible(entity, userData));
  setMembership(frame, record, 'shipAuxiliary', visible && !viewCulled && entity.type === 'ship');
  setMembership(frame, record, 'authored', visible && !viewCulled && authoredEligible(userData));
  setMembership(frame, record, 'asteroidInstance', asteroidEligible(entity, mesh));
  setMembership(frame, record, 'occluderCandidate',
    visible && !viewCulled && occluderDuckCandidate(entity));
  if (record.authored && (renderDirty || signalChanged)) frame.authoredChanges.add(record);
  updateAuthoredAnimated(frame, record);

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
  const userData = mesh.userData || EMPTY_OBJECT;
  const damageState = userData.damageState;
  const plowRim = userData.powerPlowRim;
  const hadSignal = record._signalObserved === true;
  let changed = false;
  if (record.observedDamageState !== damageState || record.observedPlowRim !== plowRim) {
    changed = hadSignal;
    record._signalObserved = true;
    record.observedDamageState = damageState;
    record.observedPlowRim = plowRim;
  }
  if (record.authored) {
    if (changed) frame.authoredChanges.add(record);
    updateAuthoredAnimated(frame, record);
  } else {
    frame.authoredAnimated.delete(record);
  }
  return changed;
}

/**
 * Project this frame's classified records into a dense presentation snapshot.
 *
 * This is the seam between the existing per-entity classification and the batched path: the frame
 * has already visited every entity and cached its pose, so the projection is a linear pass over
 * `frame.records` rather than a second traversal of `state.entityList`. Nothing here reads sim state
 * or touches a Three.js object — it copies numbers the frame already holds.
 *
 * Rotations are stored as Euler XYZ in the record and as a quaternion in the snapshot, so the
 * conversion happens here, written inline so no Quaternion or Euler is allocated per entity per
 * frame. Allocating one would hand back the cost the dense snapshot exists to remove.
 *
 * `archetypeOf` maps a record to the batch it belongs in; entities sharing geometry and material
 * share an archetype, which is what lets the batcher collapse them into one draw.
 */
export function projectRenderEntityFrame(frame, snapshot, archetypeOf, visibleFlag = 1) {
  if (!frame || !snapshot) return 0;
  const records = frame.records;
  snapshot.beginFrame(records.length);
  for (let i = 0; i < records.length; i++) {
    const record = records[i];
    // Euler XYZ -> quaternion. Culled entities still occupy a slot so indices stay stable across
    // frames; visibility is carried in the flag, which is what the batcher filters on.
    const hx = record.rx * 0.5, hy = record.ry * 0.5, hz = record.rz * 0.5;
    const cx = Math.cos(hx), sx = Math.sin(hx);
    const cy = Math.cos(hy), sy = Math.sin(hy);
    const cz = Math.cos(hz), sz = Math.sin(hz);
    const qx = sx * cy * cz + cx * sy * sz;
    const qy = cx * sy * cz - sx * cy * sz;
    const qz = cx * cy * sz + sx * sy * cz;
    const qw = cx * cy * cz - sx * sy * sz;
    const visible = record.visible && !record.viewCulled;
    snapshot.write(
      record.id >>> 0,
      archetypeOf ? archetypeOf(record) >>> 0 : 0,
      record.x, record.y, record.z,
      qx, qy, qz, qw,
      record.sx, record.sy, record.sz,
      visible ? visibleFlag : 0,
    );
  }
  return records.length;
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
    _signalObserved: false,
    x: 0, y: 0, z: 0,
    rx: 0, ry: 0, rz: 0,
    sx: 1, sy: 1, sz: 1,
  };
}

const EMPTY_OBJECT = Object.freeze({});
const ZERO_VECTOR = Object.freeze({ x: 0, y: 0, z: 0 });
const UNIT_VECTOR = Object.freeze({ x: 1, y: 1, z: 1 });
