// Present an entity's anchor at the moment the drawn hull shows, not at the live sim tick.
//
// The renderer draws every hull from the snapshot fence's PRESENTED bracket (E1 playout:
// newest − adaptive delay, 33–100 ms). Any presentation that anchors to the RAW entity.pos
// instead — tether cable endpoints, trail nozzles without an authored socket, mining beams,
// status VFX — sits ahead of the hull by that entire reserve, so the cable visibly detaches
// and the VFX hits a target the hull has not reached yet. The fence's presentedPose is the
// fallback pose service for both the mesh and its anchors. Packet-owned hulls
// use the representative actor already sampled by the renderer.
//
// Fallback (no fence, or the entity is not in the presented pack): blend the entity's
// prevPos→pos span with the render alpha. That was the pre-playout contract and is still the
// correct answer when there is no presented sample to read.

import { getLatestSnapshotFence } from './snapshotFence.js';
import { representativeActorForId } from './representativeCombatActors.js';
import { readFrameOrigin } from './frameCoordinates.js';

// Same continuity cap as camera.js's resolvePlayerAnchorLocal fallback.
const MAX_CONTINUITY_SPAN_WU = 400;

// Reused scratch for the fence read (one anchor at a time; never retained).
const _fencePoseScratch = { x: 0, y: 0, z: 0, rot: 0, valid: false };

// One presented-pose cache per drawn frame. Inside an open anchor frame every reader of the same
// id (field-flow neighbourhoods, tethers, status matter, beams) shares one fence resolve instead of
// each paying the bracket lookup again. The fence pose only changes between frames, so the cache is
// opened at the start of a frame's effect update and closed after it; outside an open frame every
// read goes straight to the fence exactly as before. Records are retained per id (no per-frame
// allocation once an id has been seen) and pruned when they go unread for a long time.
const POSE_CACHE_PRUNE_AT = 2048;
const POSE_CACHE_STALE_FRAMES = 600;
const _poseCache = new Map();
let _frameOpen = false;
let _frameEpoch = 0;
let _frameFence = null;
const _pruneVisit = (rec, id) => {
  if (rec.epoch < _frameEpoch - POSE_CACHE_STALE_FRAMES) _poseCache.delete(id);
};

/** Open the shared presented-pose cache for one drawn frame's effect update. */
export function beginPresentedAnchorFrame() {
  _frameEpoch++;
  _frameOpen = true;
  _frameFence = getLatestSnapshotFence();
  if (_poseCache.size > POSE_CACHE_PRUNE_AT) _poseCache.forEach(_pruneVisit);
}

/** Close the frame cache; later reads resolve against the fence directly again. */
export function endPresentedAnchorFrame() {
  _frameOpen = false;
  _frameFence = null;
}

/** Current open anchor-frame epoch, or 0 while no frame is open. Lets readers key their own per-frame caches. */
export function presentedAnchorFrameEpoch() {
  return _frameOpen ? _frameEpoch : 0;
}

function resolveFencePose(fence, entityId, slotHint) {
  const pose = fence.presentedPose(entityId, _fencePoseScratch, slotHint);
  return pose && pose.valid === true ? pose : null;
}

function fencePresentedPose(entity, slotHint = -1) {
  if (!entity || entity.packetLineEndpoint || !Number.isSafeInteger(entity.id)) return null;
  const fence = getLatestSnapshotFence();
  if (!fence || typeof fence.presentedPose !== 'function') return null;
  if (!_frameOpen || fence !== _frameFence) return resolveFencePose(fence, entity.id, slotHint);
  let rec = _poseCache.get(entity.id);
  if (rec === undefined) {
    rec = { epoch: 0, valid: false, x: 0, y: 0, z: 0, rot: 0 };
    _poseCache.set(entity.id, rec);
  }
  if (rec.epoch !== _frameEpoch) {
    rec.epoch = _frameEpoch;
    const pose = resolveFencePose(fence, entity.id, slotHint);
    rec.valid = pose !== null;
    if (pose) { rec.x = pose.x; rec.y = pose.y; rec.z = pose.z; rec.rot = pose.rot; }
  }
  return rec.valid ? rec : null;
}

function representativeAnchorPose(state, entity) {
  const generation = entity?.occupantGeneration;
  if (!Number.isSafeInteger(generation) || generation <= 0) return null;
  const actor = representativeActorForId(state, entity.id);
  if (actor?.occupantGeneration !== generation
    || (entity.worldEpoch != null && entity.worldEpoch !== actor.worldEpoch)) return null;
  return actor;
}

function posedStructuralLineRoot(state, endpoint) {
  // Window prepare has posed and culled its structural roots before the VFX anchor frame.
  // The attachment packet has no pose history of its own for these endpoints.
  if (!_frameOpen || !endpoint?.packetLineEndpoint) return null;
  const generation = endpoint.occupantGeneration;
  if (!Number.isSafeInteger(generation) || generation <= 0) return null;
  const body = state?.entities?.get(endpoint.id);
  if (body?.alive !== true || body.occupantGeneration !== generation) return null;
  const root = body.mesh;
  const data = root?.userData;
  return root?.visible === true && root.parent && root.parent === state.render?.scene
    && data?.presentationEntityId === endpoint.id && data.presentationOccupantGeneration === generation
    && data.sfPoseWriteSeq > 0 && Number.isFinite(root.position?.x) && Number.isFinite(root.position?.z)
    ? root : null;
}

/**
 * The entity's anchor at the drawn moment. Prefer a same-life representative actor or
 * bound Line root, then the legacy fence or newest-tick prevPos→pos blend. out must be
 * caller-owned ({x, z}); it is always written so a call
 * can never read a stale scratch.
 *
 * `slotHint` (optional) is the entity's presentation-world slot. Passing it resolves the
 * bracket rows through the pack's slot table instead of the entityId column; callers that do
 * not know the slot still get a per-pack probe cache in the fence, never a per-call scan.
 */
export function presentedAnchorXZ(entity, alpha, out, slotHint = -1, state = null) {
  const represented = representativeAnchorPose(state, entity);
  if (Number.isFinite(represented?.pos?.x) && Number.isFinite(represented?.pos?.z)) {
    out.x = represented.pos.x;
    out.z = represented.pos.z;
    return out;
  }
  const root = posedStructuralLineRoot(state, entity);
  if (root) {
    readFrameOrigin(state, out);
    out.x += root.position.x;
    out.z += root.position.z;
    return out;
  }
  const presented = fencePresentedPose(entity, slotHint);
  if (presented) {
    out.x = presented.x;
    out.z = presented.z;
    return out;
  }
  const pos = entity && entity.pos;
  const x = Number.isFinite(pos && pos.x) ? pos.x : 0;
  const z = Number.isFinite(pos && pos.z) ? pos.z : 0;
  out.x = x;
  out.z = z;
  if (!Number.isFinite(alpha) || alpha >= 1) return out;
  const prev = entity && entity.prevPos;
  if (!prev || !Number.isFinite(prev.x) || !Number.isFinite(prev.z)) return out;
  const dx = x - prev.x;
  const dz = z - prev.z;
  if (dx * dx + dz * dz > MAX_CONTINUITY_SPAN_WU * MAX_CONTINUITY_SPAN_WU) return out;
  out.x = prev.x + dx * alpha;
  out.z = prev.z + dz * alpha;
  return out;
}

/**
 * The entity's heading at the drawn moment. The fence's presented heading is the one the
 * hull actually drew; the prevRot→rot shortest-path blend is the no-fence fallback.
 */
export function presentedAnchorRot(entity, alpha, slotHint = -1, state = null) {
  const represented = representativeAnchorPose(state, entity);
  if (represented) return represented.rot || 0;
  const meshYaw = posedStructuralLineRoot(state, entity)?.rotation?.y;
  if (Number.isFinite(meshYaw)) return -meshYaw;
  const presented = fencePresentedPose(entity, slotHint);
  if (presented) return presented.rot;
  const rot = entity && Number.isFinite(entity.rot) ? entity.rot : 0;
  if (!Number.isFinite(alpha) || alpha >= 1) return rot;
  const prevRot = entity && Number.isFinite(entity.prevRot) ? entity.prevRot : rot;
  const rawDelta = rot - prevRot;
  // A spawn-frame sentinel or a respawned identity is a discontinuity, not a spin: no physical
  // per-tick rotation approaches this magnitude, and wrapping it would blend through garbage.
  if (!Number.isFinite(rawDelta) || Math.abs(rawDelta) > 100) return rot;
  // Physics headings can accumulate several turns before another owner normalizes them.
  // Reduce the full delta first; a single ±2π adjustment is not enough in that case.
  let delta = rawDelta % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  else if (delta < -Math.PI) delta += Math.PI * 2;
  return prevRot + delta * alpha;
}
