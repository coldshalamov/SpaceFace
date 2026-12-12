// The frame record: what "now" is for this drawn frame, written once by the renderer and read by
// every presenter (uf.unified-frame, build step R2-1).
//
// The renderer opens the record the moment the snapshot fence has chosen the frame's moment
// (beginFrameRecord) and seals it once the camera has been solved on that same alpha
// (sealFrameRecord). In between, `presented(id, out)` answers "where is this body drawn" through
// this module's one reader (representative actors, Line roots, fence rows, the render table), so a
// circle, a camera or a gun that reads it sits exactly under the hull the player sees.
//
// Shape of state.render.frameRecord (one object, mutated in place, never reallocated):
//   frame        monotonically increasing drawn-frame counter
//   alpha        the ONE interpolation alpha of the frame (fence alpha, else the loop alpha);
//                the camera follow and every hull pose use this value
//   sequence     snapshot fence sequence the alpha belongs to (-1 without a fence)
//   presentedTimeS  the fence's presented sim time (NaN without a fence)
//   worldDt      the world step this frame advanced (0 while the world is held)
//   wallDt       the unscaled present step
//   cameraSolved true after the camera followed on `alpha` this frame
//   camX, camZ   the camera position that solve produced (frame-local units)
//   presented(id, out) -> out | null   {x, z, rot} drawn position of a live body, or null

import { getLatestSnapshotFence } from './snapshotFence.js';
import { createRenderTableReader, getActiveRenderTable, RENDER_ROW, RENDER_ROW_STRIDE } from '../core/renderTable.js';
import { getActivePoseFeed } from '../core/simPoseTable.js';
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
  if (rec.epoch !== _frameEpoch || rec.life !== entity.occupantGeneration) {
    rec.epoch = _frameEpoch;
    rec.life = entity.occupantGeneration;
    const pose = resolveFencePose(fence, entity.id, slotHint);
    rec.valid = pose !== null;
    if (pose) { rec.x = pose.x; rec.y = pose.y; rec.z = pose.z; rec.rot = pose.rot; }
  }
  return rec.valid ? rec : null;
}


// ---- the render table at the presented moment ---------------------------------------------------
// The RTB2 render table (core/renderTable.js) is the one table of body poses. This reads it at the
// frame record's presented time: the bracketing slots, alpha clamped to [0,1], a hold on the newest
// slot, never an extrapolation, never a lerp across an epoch change or a generation change.
const _tableBracket = {};
const _tablePoseScratch = { x: 0, z: 0, rot: 0 };
const TABLE_TELEPORT_WU_PER_TICK = 40;

function lerpAngle(a, b, t) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  else if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

/**
 * Pose of body `id` (life `generation`, 0/absent = any) at `timeS` from a render table reader.
 * Writes {x, z, rot} into `out` and returns it, or returns null when the table holds no row for
 * that life. `bracketScratch` is caller-owned reusable storage.
 */
export function presentedFromTable(reader, timeS, id, generation, out, bracketScratch = _tableBracket) {
  if (!reader || !Number.isFinite(timeS)) return null;
  return poseFromPair(reader, reader.bracket(timeS, bracketScratch), id, generation, out);
}

function poseFromPair(reader, br, id, occupant, out) {
  const slotB = br.slotB;
  if (!slotB) return null;
  // The journal generation can be reminted on a recovery. It is *not*
  // the life token held by a mesh, the facade or a tether endpoint.
  const rowB = reader.rowOf(slotB, id);
  if (rowB < 0) return null;
  const rb = slotB.rows;
  const ob = rowB * RENDER_ROW_STRIDE;
  const life = rb[ob + RENDER_ROW.OCCUPANT];
  if (occupant > 0 && occupant !== life) return null;
  const bx = rb[ob + RENDER_ROW.X];
  const bz = rb[ob + RENDER_ROW.Z];
  const brot = rb[ob + RENDER_ROW.ROT];
  const slotA = br.slotA;
  const t = Number.isFinite(br.alpha) ? Math.max(0, Math.min(1, br.alpha)) : 1;
  const rowA = t < 1 && slotA && slotA !== slotB && slotA.epoch === slotB.epoch
    && slotA.lifecycleGeneration === slotB.lifecycleGeneration
    ? reader.rowOf(slotA, id, life > 0 ? 0 : rb[ob + RENDER_ROW.GENERATION]) : -1;
  if (rowA >= 0 && slotA.rows[rowA * RENDER_ROW_STRIDE + RENDER_ROW.OCCUPANT] === life) {
    const ra = slotA.rows;
    const oa = rowA * RENDER_ROW_STRIDE;
    const ax = ra[oa + RENDER_ROW.X];
    const az = ra[oa + RENDER_ROW.Z];
    const dx = bx - ax, dz = bz - az;
    const limit = TABLE_TELEPORT_WU_PER_TICK * Math.max(1, (br.spanS || 0) * 60);
    if (dx * dx + dz * dz <= limit * limit) {
      out.x = ax + (bx - ax) * t;
      out.z = az + (bz - az) * t;
      out.rot = lerpAngle(ra[oa + RENDER_ROW.ROT], brot, t);
      return out;
    }
  }
  out.x = bx;
  out.z = bz;
  out.rot = brot;
  return out;
}

let _tableReader = null;
let _tableReaderFor = null;
function tableReader() {
  const table = getActiveRenderTable();
  if (!table) return null;
  if (_tableReaderFor !== table) {
    _tableReaderFor = table;
    try { _tableReader = createRenderTableReader(table); } catch { _tableReader = null; }
  }
  return _tableReader;
}

function readTablePose(state, entity, out) {
  const rec = state && state.render && state.render.frameRecord;
  if (!rec?.reader || !Number.isSafeInteger(entity?.id)) return null;
  return poseFromPair(rec.reader, rec.pair, entity.id, entity.occupantGeneration, out);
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
export function readPresentedXZ(entity, alpha, out, slotHint = -1, state = null) {
  const frame = state?.render?.frameRecord;
  if (frame?.transferring) {
    out.x = entity?.pos?.x || 0;
    out.z = entity?.pos?.z || 0;
    return out;
  }
  const represented = representativeAnchorPose(state, entity);
  if (Number.isFinite(represented?.pos?.x) && Number.isFinite(represented?.pos?.z)) {
    out.x = represented.pos.x;
    out.z = represented.pos.z;
    return out;
  }
  const root = posedStructuralLineRoot(state, entity);
  if (root) {
    const origin = frame?.origin ?? readFrameOrigin(state, out);
    out.x = origin.x + root.position.x;
    out.z = origin.z + root.position.z;
    return out;
  }
  // A rock's drawn pose is the render table's (the instanced rock pool is fed from it).
  if (entity && entity.type === 'asteroid' && readTablePose(state, entity, _tablePoseScratch)) {
    out.x = _tablePoseScratch.x;
    out.z = _tablePoseScratch.z;
    return out;
  }
  const presented = fencePresentedPose(entity, slotHint);
  if (presented) {
    out.x = presented.x;
    out.z = presented.z;
    return out;
  }
  if (readTablePose(state, entity, _tablePoseScratch)) {
    out.x = _tablePoseScratch.x;
    out.z = _tablePoseScratch.z;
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
export function readPresentedRot(entity, alpha, slotHint = -1, state = null) {
  if (state?.render?.frameRecord?.transferring) return entity?.rot || 0;
  const represented = representativeAnchorPose(state, entity);
  if (represented) return represented.rot || 0;
  const meshYaw = posedStructuralLineRoot(state, entity)?.rotation?.y;
  if (Number.isFinite(meshYaw)) return -meshYaw;
  if (entity && entity.type === 'asteroid' && readTablePose(state, entity, _tablePoseScratch)) return _tablePoseScratch.rot;
  const presented = fencePresentedPose(entity, slotHint);
  if (presented) return presented.rot;
  if (readTablePose(state, entity, _tablePoseScratch)) return _tablePoseScratch.rot;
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

function readPresented(rec, id, out) {
  const state = rec._state;
  const entity = state && state.entities && state.entities.get(id);
  if (!entity || entity.alive === false) return null;
  if (entity.type === 'asteroid' && readTablePose(state, entity, out)) return out;
  readPresentedXZ(entity, rec.alpha, out, -1, state);
  out.rot = readPresentedRot(entity, rec.alpha, -1, state);
  return out;
}

/** The record for this state's renderer; created once, reused every frame. */
export function frameRecordOf(state) {
  const render = state && state.render;
  if (!render) return null;
  let rec = render.frameRecord;
  if (!rec) {
    rec = {
      frame: 0, alpha: 1, sequence: -1, presentedTimeS: NaN, worldDt: 0, wallDt: 0,
      cameraSolved: false, camX: 0, camZ: 0, _state: state,
      presented: null, origin: { x: 0, z: 0 }, reader: null, pair: {},
    };
    rec.presented = (id, out) => readPresented(rec, id, out);
    render.frameRecord = rec;
  }
  rec._state = state;
  return rec;
}

/** Call site 1: the fence has chosen this frame's moment and its alpha. */
export function beginFrameRecord(state, alpha, fence, worldDt, wallDt) {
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
  rec.alpha = !rec.transferring && Number.isFinite(alpha) ? Math.max(0, Math.min(1, alpha)) : 1;
  rec.sequence = fence && Number.isFinite(fence.sequence) ? fence.sequence : -1;
  rec.presentedTimeS = fence && Number.isFinite(fence.presentedTimeS) ? fence.presentedTimeS : NaN;
  const feed = getActivePoseFeed();
  const accepted = feed?.active && feed.tableReader ? feed.snapshot : null;
  rec.reader = !rec.transferring && Number.isFinite(rec.presentedTimeS)
    ? (feed ? (accepted ? feed.tableReader : null) : tableReader()) : null;
  if (rec.reader) rec.reader.bracket(rec.presentedTimeS, rec.pair, accepted);
  else rec.pair.slotA = rec.pair.slotB = null;
  rec.worldDt = Number.isFinite(worldDt) ? worldDt : 0;
  rec.wallDt = Number.isFinite(wallDt) ? wallDt : 0;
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
