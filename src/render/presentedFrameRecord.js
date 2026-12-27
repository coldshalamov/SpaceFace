// The frame record: what "now" is for this drawn frame, written once by the renderer and read by
// every presenter (uf.unified-frame, build step R2-1).
//
// The renderer opens the record the moment the snapshot fence has chosen the frame's moment
// (beginFrameRecord) and seals it once the camera has been solved on that same alpha
// (sealFrameRecord). In between, `presented(id, out)` answers "where is this body drawn" through
// this module's one reader (representative actors, Line roots, the accepted display sample), so a
// circle, a camera or a gun that reads it sits exactly under the hull the player sees.
//
// Shape of state.render.frameRecord (one object, mutated in place, never reallocated):
//   frame        monotonically increasing drawn-frame counter
//   display      the accepted pair owns its alpha and time until the next draw
//   sequence     snapshot fence sequence the pair belongs to (-1 without a fence)
//   fallbackAlpha   only for callers without a published pair
//   cameraSolved true after the camera followed on `alpha` this frame
//   camX, camZ   the camera position that solve produced (frame-local units)
//   presented(id, out) -> out | null   {x, z, rot} plus y for 3D outputs, drawn position of a live body, or null

import { getLatestSnapshotFence } from './snapshotFence.js';
import { representativeActorForId } from './representativeCombatActors.js';
import { readFrameOrigin, readFrameOriginSeq } from './frameCoordinates.js';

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
export function beginPresentedFrame() {
  _frameEpoch++;
  _frameOpen = true;
  _frameFence = getLatestSnapshotFence();
  if (_poseCache.size > POSE_CACHE_PRUNE_AT) _poseCache.forEach(_pruneVisit);
}

/** Close the frame cache; later reads resolve against the fence directly again. */
export function endPresentedFrame() {
  _frameOpen = false;
  _frameFence = null;
}

/** Current open anchor-frame epoch, or 0 while no frame is open. Lets readers key their own per-frame caches. */
export function presentedFrameEpoch() {
  return _frameOpen ? _frameEpoch : 0;
}

function resolveFencePose(fence, entity, slotHint) {
  const pose = fence.presentedPose(entity.id, _fencePoseScratch, slotHint, undefined, undefined, entity.occupantGeneration);
  return pose?.valid ? pose : null;
}

function fencePresentedPose(entity, slotHint, state) {
  if (!Number.isSafeInteger(entity?.id)) return null;
  const record = state?.render?.frameRecord;
  // A held attachment keeps its packet pose until a matching frame is
  // selected. A newly-created renderer must not pull it into the next world.
  if (entity.packetLineEndpoint && !record?.frame) return null;
  const fence = record?.frame ? record.display : _frameOpen ? _frameFence : getLatestSnapshotFence();
  if (!fence?.presentedPose) return null;
  if (!_frameOpen || fence !== _frameFence) return resolveFencePose(fence, entity, slotHint);
  let rec = _poseCache.get(entity.id);
  if (rec === undefined) {
    rec = { epoch: 0, valid: false, x: 0, y: 0, z: 0, rot: 0 };
    _poseCache.set(entity.id, rec);
  }
  if (rec.epoch !== _frameEpoch || rec.life !== entity.occupantGeneration) {
    rec.epoch = _frameEpoch;
    rec.life = entity.occupantGeneration;
    const pose = resolveFencePose(fence, entity, slotHint);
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

// Keep one answer for the cable socket, field, HUD and instanced draw.
// Callers always copy the returned values before resolving another body.
function drawnPose(entity, slotHint, state) {
  const frame = state?.render?.frameRecord;
  if (frame?.transferring) return null;
  const actor = representativeAnchorPose(state, entity);
  const out = _fencePoseScratch;
  if (Number.isFinite(actor?.pos?.x) && Number.isFinite(actor?.pos?.z)) {
    out.x = actor.pos.x; out.y = actor.pos.y || 0; out.z = actor.pos.z; out.rot = actor.rot || 0;
    return out;
  }
  // A batched rock can still have a structural mesh from a previous draw.
  // Its instance and its Line must both follow the selected display sample.
  const sample = fencePresentedPose(entity, slotHint, state);
  if (sample || frame?.display) return sample;
  const root = posedStructuralLineRoot(state, entity);
  if (root) {
    const origin = frame?.origin ?? readFrameOrigin(state, out);
    out.x = origin.x + root.position.x;
    out.y = root.position.y || 0;
    out.z = origin.z + root.position.z;
    out.rot = Number.isFinite(root.rotation?.y) ? -root.rotation.y : entity.rot || 0;
    return out;
  }
  return null;
}

function fallbackPosition(entity, alpha, out, includeHeight = false) {
  const pos = entity && entity.pos;
  const x = Number.isFinite(pos && pos.x) ? pos.x : 0;
  const z = Number.isFinite(pos && pos.z) ? pos.z : 0;
  out.x = x;
  out.z = z;
  if (includeHeight) out.y = pos?.y || 0;
  if (!Number.isFinite(alpha) || alpha >= 1) return out;
  const prev = entity && entity.prevPos;
  if (!prev || !Number.isFinite(prev.x) || !Number.isFinite(prev.z)) return out;
  const dx = x - prev.x;
  const dz = z - prev.z;
  if (dx * dx + dz * dz > MAX_CONTINUITY_SPAN_WU * MAX_CONTINUITY_SPAN_WU) return out;
  out.x = prev.x + dx * alpha;
  out.z = prev.z + dz * alpha;
  if (includeHeight && Number.isFinite(prev.y)) out.y = prev.y + (out.y - prev.y) * alpha;
  return out;
}

function fallbackHeading(entity, alpha) {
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

export function readPresentedXZ(entity, alpha, out, slotHint = -1, state = null) {
  const pose = drawnPose(entity, slotHint, state);
  if (!pose) return fallbackPosition(entity, state?.render?.frameRecord?.transferring ? 1 : alpha, out);
  out.x = pose.x;
  out.z = pose.z;
  return out;
}

export function readPresentedRot(entity, alpha, slotHint = -1, state = null) {
  return drawnPose(entity, slotHint, state)?.rot
    ?? fallbackHeading(entity, state?.render?.frameRecord?.transferring ? 1 : alpha);
}

// A cable needs position and heading from one sample. Only bridge a missing
// display row for the same attachment, never a new latch or a world transfer.
export function readPresentedLinePose(entity, alpha, state, out) {
  const frame = state?.render?.frameRecord;
  const pose = drawnPose(entity, -1, state);
  if (pose) {
    out.x = pose.x; out.y = pose.y || 0; out.z = pose.z; out.rot = pose.rot;
    out.misses = 0;
  } else {
    if (frame?.display && !frame.transferring && out.misses < 3) {
      out.misses++;
      return out;
    }
    out.misses = 3;
    const t = frame?.transferring || frame?.display ? 1 : alpha;
    fallbackPosition(entity, t, out, true);
    out.rot = fallbackHeading(entity, t);
  }
  return out;
}

function readPresented(rec, id, out) {
  const state = rec._state;
  const entity = state && state.entities && state.entities.get(id);
  if (!entity || entity.alive === false) return null;
  return readPresentedPose(entity, state, out);
}

/** Read position and heading together for an already resolved body. Include y in out for height. */
export function readPresentedPose(entity, state, out) {
  const height = 'y' in out;
  const pose = drawnPose(entity, -1, state);
  if (pose) {
    out.x = pose.x; out.z = pose.z; out.rot = pose.rot;
    if (height) out.y = pose.y || 0;
  } else {
    const alpha = presentedAlpha(state);
    fallbackPosition(entity, alpha, out, height);
    out.rot = fallbackHeading(entity, alpha);
  }
  return out;
}

// Draw readers must use the pair actually accepted by the pose table. It can
// snap to the newest slot when a selected tick belongs to a departed life.
export function presentedAlpha(state) {
  const rec = state?.render?.frameRecord;
  if (!rec || rec.transferring || state.mode === 'loading') return 1;
  return rec.display?.pair?.alpha ?? rec.fallbackAlpha ?? 1;
}

/** The record for this state's renderer; created once, reused every frame. */
export function frameRecordOf(state) {
  const render = state && state.render;
  if (!render) return null;
  let rec = render.frameRecord;
  if (!rec) {
    rec = {
      frame: 0, fallbackAlpha: 1, sequence: -1,
      cameraSolved: false, camX: 0, camZ: 0, _state: state,
      presented: null, origin: { x: 0, z: 0 }, display: null,
    };
    rec.presented = (id, out) => readPresented(rec, id, out);
    render.frameRecord = rec;
  }
  rec._state = state;
  return rec;
}

/** Call site 1: the fence has chosen this frame's moment and its alpha. */
export function beginFrameRecord(state, alpha, fence) {
  const rec = frameRecordOf(state);
  if (!rec) return null;
  // Window roots live in frame-local coordinates. Pin their transform once for
  // the frame. A floating-origin rebase alone preserves global pose history.
  const world = state.world;
  const crossed = rec.frame > 0 && (rec.sector !== world?.currentSectorId || rec.enterSerial !== world?.enterSerial);
  const epoch = fence?.newestSnapshot?.()?.poseEpoch ?? fence?.sequence;
  // A transfer can finish before the next pack. Ignore the outgoing bracket
  // until the fence changes epochs, or snap once on the no-fence fallback.
  rec.transferring = (crossed || (rec.transferring && epoch != null)) && epoch === rec.poseEpoch;
  if (crossed || !rec.frame || rec.originSeq !== readFrameOriginSeq(state)) {
    rec.originSeq = readFrameOriginSeq(state);
    readFrameOrigin(state, rec.origin);
  }
  rec.sector = world?.currentSectorId;
  rec.enterSerial = world?.enterSerial;
  rec.poseEpoch = epoch;
  rec.frame++;
  rec.fallbackAlpha = !rec.transferring && !fence?.pair && Number.isFinite(alpha)
    ? Math.max(0, Math.min(1, alpha)) : 1;
  rec.sequence = fence && Number.isFinite(fence.sequence) ? fence.sequence : -1;
  rec.display = rec.transferring ? null : fence;
  rec.cameraSolved = false;
  return rec;
}

/** Call site 2: the camera has followed on the record's alpha. */
export function sealFrameRecord(state, cameraObject) {
  const rec = state && state.render && state.render.frameRecord;
  if (!rec) return null;
  const position = cameraObject && cameraObject.position;
  rec.camX = position && Number.isFinite(position.x) ? position.x : 0;
  rec.camZ = position && Number.isFinite(position.z) ? position.z : 0;
  rec.cameraSolved = true;
  return rec;
}
