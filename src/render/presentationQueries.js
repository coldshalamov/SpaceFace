// Retained visibility queries over PresentationWorld's render-owned spatial grid.
// Results are deterministic by stable entity ID and carry slot-generation snapshots.
import { PRESENTATION_FLAGS, PRESENTATION_DIRTY } from './presentationWorld.js';
import { segmentTouchesView } from './entityViewSyncBand.js';

const INVALID_SLOT = -1;

// Quiet settled retain: when presentationWorld.dirtyCount is 0, layout/maxRadius are
// unchanged, and the cull rectangle + origin + playerId are bit-identical, the visible
// set cannot change — skip spatial collect / sort / exactVisible / hidden diff.
// Soft-GPU fps not claimed. Bench toggle restores always-walk.
//
// Pose-dirty retain: TRANSFORM-only dirties on already-visible roots cannot admit
// newcomers (those are not in the prior visible set). Re-exactVisible the dirty slots;
// hide any that left the cull; skip spatial collect when the retain key still matches.
// BINDING/VISUAL/VISIBILITY dirties and dirties outside the prior visible set fail open.
let PRESENTATION_QUERY_ZERO_DIRTY_RETAIN = true;
let PRESENTATION_QUERY_POSE_DIRTY_RETAIN = true;
export function setPresentationQueryZeroDirtyRetainForBench(enabled) {
  PRESENTATION_QUERY_ZERO_DIRTY_RETAIN = enabled !== false;
  return PRESENTATION_QUERY_ZERO_DIRTY_RETAIN;
}
export function getPresentationQueryZeroDirtyRetainForBench() {
  return PRESENTATION_QUERY_ZERO_DIRTY_RETAIN !== false;
}
export function setPresentationQueryPoseDirtyRetainForBench(enabled) {
  PRESENTATION_QUERY_POSE_DIRTY_RETAIN = enabled !== false;
  return PRESENTATION_QUERY_POSE_DIRTY_RETAIN;
}
export function getPresentationQueryPoseDirtyRetainForBench() {
  return PRESENTATION_QUERY_POSE_DIRTY_RETAIN !== false;
}

function finite(value) {
  return Number.isFinite(value) ? value : 0;
}

/**
 * Query a frame-local cull rectangle without scanning every registered mesh root. Result arrays and
 * diagnostics are retained; consumers must finish reading them before the next query call.
 */
export function createPresentationQueries(world) {
  if (!world || typeof world.collectSpatialBounds !== 'function') {
    throw new TypeError('PresentationQueries requires a PresentationWorld');
  }

  const candidateSlots = [];
  const entryCandidates = [];
  let motionEpoch = -1;
  let sweepAdmitted = false;
  let visibleSlots = [];
  let visibleGenerations = [];
  let nextVisibleSlots = [];
  let nextVisibleGenerations = [];
  const newlyVisibleSlots = [];
  const newlyVisibleGenerations = [];
  const hiddenSlots = [];
  const hiddenGenerations = [];
  let candidateMarks = new Uint32Array(world.capacity);
  let previousMarks = new Uint32Array(world.capacity);
  let previousMarkGenerations = new Uint32Array(world.capacity);
  let currentMarks = new Uint32Array(world.capacity);
  let currentMarkGenerations = new Uint32Array(world.capacity);
  let markEpoch = 0;
  let visibilityEpoch = 0;
  const originScratch = { x: 0, z: 0 };
  const compareEntityId = (left, right) => world.entityIds[left] - world.entityIds[right];

  const result = {
    candidateSlots,
    visibleSlots,
    visibleGenerations,
    newlyVisibleSlots,
    newlyVisibleGenerations,
    hiddenSlots,
    hiddenGenerations,
    candidateCount: 0,
    visibleCount: 0,
    newlyVisibleCount: 0,
    hiddenCount: 0,
    culledCount: 0,
    cameraDeltaX: 0,
    cameraDeltaZ: 0,
  };
  const diagnostics = {
    queries: 0,
    candidates: 0,
    visible: 0,
    newlyVisible: 0,
    hidden: 0,
    culled: 0,
    capacityGrowths: 0,
  };

  function ensureCapacity() {
    if (candidateMarks.length >= world.capacity) return;
    const capacity = world.capacity;
    const nextCandidateMarks = new Uint32Array(capacity);
    const nextPreviousMarks = new Uint32Array(capacity);
    const nextPreviousGenerations = new Uint32Array(capacity);
    const nextCurrentMarks = new Uint32Array(capacity);
    const nextCurrentGenerations = new Uint32Array(capacity);
    nextCandidateMarks.set(candidateMarks);
    nextPreviousMarks.set(previousMarks);
    nextPreviousGenerations.set(previousMarkGenerations);
    nextCurrentMarks.set(currentMarks);
    nextCurrentGenerations.set(currentMarkGenerations);
    candidateMarks = nextCandidateMarks;
    previousMarks = nextPreviousMarks;
    previousMarkGenerations = nextPreviousGenerations;
    currentMarks = nextCurrentMarks;
    currentMarkGenerations = nextCurrentGenerations;
    diagnostics.capacityGrowths++;
  }

  function nextEpoch(kind) {
    if (kind === 'candidate') {
      markEpoch = (markEpoch + 1) >>> 0;
      if (markEpoch === 0) {
        candidateMarks.fill(0);
        markEpoch = 1;
      }
      return markEpoch;
    }
    visibilityEpoch = (visibilityEpoch + 1) >>> 0;
    if (visibilityEpoch === 0) {
      previousMarks.fill(0);
      currentMarks.fill(0);
      visibilityEpoch = 1;
    }
    return visibilityEpoch;
  }

  // exactVisible is a pure function of the slot columns it reads plus the
  // per-call bounds/origin/playerId. Keep only those scalar inputs in the memo:
  // retaining entityRefs here pins retired entity meshes after their world slots
  // are released. A slot queried twice in one window (dirty re-check plus the
  // candidate walk, or back-to-back queries on a quiet tick) pays one entry
  // compare instead of the bounds arithmetic. Entries live on the world
  // (world.visCache), allocated once per slot at capacity growth and cleared
  // on slot reuse; a miss overwrites every field in place, so a fast sweep
  // allocates no new entry objects. The slot generation is part of the key:
  // a generation change (slot reuse, even for the same entity id) can never
  // return the previous occupant's verdict.

  function exactVisible(slot, bounds, origin, playerId, contactIds) {
    const doomedNow = world.doomed ? world.doomed[slot] : 0;
    const aliveNow = world.alive[slot];
    const boundNow = world.meshRefs[slot] ? 1 : 0;
    const entityIdNow = world.entityIds[slot];
    const flagsNow = world.flags[slot];
    const entityNow = world.entityRefs[slot];
    const posNow = entityNow && entityNow.pos;
    // The verdict only consumes the finiteness conjunction — a raw pos value
    // never reaches the result, so the NaN-vs-NaN detail can't poison the key.
    const posBadNow = posNow
      && (!Number.isFinite(posNow.x) || !Number.isFinite(posNow.z)) ? 1 : 0;
    const xNow = world.x[slot];
    const zNow = world.z[slot];
    const radiusNow = world.radii[slot];
    // STREAM-BUILD-1 contact horizon: a solid the player can hit inside one approach
    // window stays in the submit set even when the camera rectangle never contains it.
    // The renderer computes the band (distance, closing speed and visual radius) and
    // passes the exact ids, so this file owns only membership, not the band's shape.
    const contactNow = contactIds && contactIds.has(entityIdNow) ? 1 : 0;
    const generationNow = world.slotGenerations[slot];
    const heldNow = world.visible && world.visible[slot] === 1 ? 1 : 0;
    const visCache = world.visCache;
    const entry = visCache ? visCache[slot] : undefined;
    const moving = motionEpoch > 0 && entry?.motionEpoch === motionEpoch
      && Number.isFinite(entry.motionX) && !(flagsNow & PRESENTATION_FLAGS.NO_INTERPOLATION);
    if (entry && !moving
        && entry.doomed === doomedNow && entry.alive === aliveNow
        && entry.bound === boundNow && entry.entityId === entityIdNow
        && entry.generation === generationNow
        && entry.flags === flagsNow
        && entry.posBad === posBadNow
        && entry.contact === contactNow
        && entry.x === xNow && entry.z === zNow && entry.radius === radiusNow
        && entry.boundsX === bounds.x && entry.boundsZ === bounds.z
        && entry.halfX === bounds.halfX && entry.halfZ === bounds.halfZ
        && entry.originX === origin.x && entry.originZ === origin.z
        && entry.playerId === playerId
        && entry.held === heldNow) {
      return entry.result;
    }
    const result = exactVisibleCompute(slot, bounds, origin, playerId,
      doomedNow, aliveNow, boundNow, entityIdNow, flagsNow,
      posBadNow, xNow, zNow, radiusNow, contactNow, moving ? entry : null);
    if (entry) {
      entry.doomed = doomedNow; entry.alive = aliveNow; entry.bound = boundNow;
      entry.entityId = entityIdNow; entry.generation = generationNow;
      entry.flags = flagsNow; entry.posBad = posBadNow; entry.contact = contactNow;
      entry.x = xNow; entry.z = zNow; entry.radius = radiusNow;
      entry.boundsX = bounds.x; entry.boundsZ = bounds.z;
      entry.halfX = bounds.halfX; entry.halfZ = bounds.halfZ;
      entry.originX = origin.x; entry.originZ = origin.z; entry.playerId = playerId;
      // A one-query traversal is not a stationary visibility verdict.
      entry.held = moving && result ? NaN : heldNow;
      entry.result = result;
    }
    return result;
  }

  function exactVisibleCompute(slot, bounds, origin, playerId,
    doomedNow, aliveNow, boundNow, entityIdNow, flagsNow,
    posBadNow, xNow, zNow, radiusNow, contactNow, motion) {
    // Doomed rows (suppressed mid-collect destroys, feed-skip tombstones) fail
    // before every bypass — player/FORCE_RENDER/NEVER_CULL included — so the
    // slot evicts into hiddenSlots and gets a real mesh hide. The flag lives
    // separate from world.visible (the query's own admission bookkeeping).
    if (doomedNow === 1) return false;
    if (aliveNow !== 1 || !boundNow) return false;
    if (contactNow === 1) return true;
    if (entityIdNow === playerId) return true;
    if ((flagsNow & (PRESENTATION_FLAGS.FORCE_RENDER | PRESENTATION_FLAGS.NEVER_CULL)) !== 0) {
      return true;
    }
    if (posBadNow) return true;
    const localX = xNow - origin.x;
    const localZ = zNow - origin.z;
    // A body already on the glass keeps a pad past the hard rectangle. Ricochet rocks
    // sit on that edge and the unpadded test flipped them hidden/visible every bounce
    // (player-truth popping). Newcomers still use the exact rectangle, so a far body
    // cannot pop into the set by borrowing someone else's pad.
    let halfX = bounds.halfX;
    let halfZ = bounds.halfZ;
    if (world.visible && world.visible[slot] === 1) {
      halfX += Math.max(48, bounds.halfX * 0.18);
      halfZ += Math.max(48, bounds.halfZ * 0.18);
    }
    const dx = localX - bounds.x;
    const dz = localZ - bounds.z;
    if (Math.abs(dx) <= halfX + radiusNow && Math.abs(dz) <= halfZ + radiusNow) return true;
    if (!motion || world.visible[slot]) return false;
    if (!segmentTouchesView(
      motion.motionX - retainCache.originX - retainCache.boundsX,
      motion.motionZ - retainCache.originZ - retainCache.boundsZ,
      dx, dz, halfX + radiusNow, halfZ + radiusNow,
    )) return false;
    sweepAdmitted = true;
    return true;
  }

  const retainCache = {
    primed: false,
    layoutVersion: -1,
    maxRadius: NaN,
    boundCount: -1,
    boundsX: NaN,
    boundsZ: NaN,
    halfX: NaN,
    halfZ: NaN,
    originX: NaN,
    originZ: NaN,
    playerId: null,
    contactSig: null,
    candidateCount: 0,
  };

  // O(ids) rolling signature: the contact set changes membership when the player moves,
  // a body closes into the band or one is retired. The query only needs to know that it
  // changed, not which id moved, so the full candidate walk re-runs exactly on a change.
  function contactSignature(ids) {
    let count = 0;
    let hash = 2166136261;
    for (const id of ids) {
      count++;
      hash = Math.imul(hash ^ (Number(id) | 0), 16777619) >>> 0;
    }
    return count * 4294967296 + hash;
  }

  function query(options = {}) {
    ensureCapacity();
    const bounds = options.bounds || ZERO_BOUNDS;
    const sourceOrigin = options.origin || ZERO_ORIGIN;
    originScratch.x = finite(sourceOrigin.x);
    originScratch.z = finite(sourceOrigin.z);
    const origin = originScratch;
    const playerId = options.playerId;
    const boundsX = finite(bounds.x);
    const boundsZ = finite(bounds.z);
    const halfX = Math.max(0, finite(bounds.halfX));
    const halfZ = Math.max(0, finite(bounds.halfZ));
    const centerX = boundsX + origin.x;
    const centerZ = boundsZ + origin.z;
    const continuous = retainCache.primed && options.discontinuous !== true;
    const oldCenterX = continuous ? retainCache.boundsX + retainCache.originX : centerX;
    const oldCenterZ = continuous ? retainCache.boundsZ + retainCache.originZ : centerZ;
    result.cameraDeltaX = centerX - oldCenterX;
    result.cameraDeltaZ = centerZ - oldCenterZ;
    // Endpoints may both be outside every collected grid cell. Only examine
    // hidden movers and discard segments wholly beyond any one edge before
    // paying for deduplication, sorting or the exact corner clip.
    const expireSweep = sweepAdmitted;
    sweepAdmitted = false;
    const motion = world.takeEntryMotion?.();
    motionEpoch = continuous && motion ? motion.epoch : -1;
    entryCandidates.length = 0;
    if (motionEpoch > 0) {
      for (let i = 0; i < motion.slots.length; i++) {
        const slot = motion.slots[i];
        const entry = world.visCache[slot];
        if (entry.motionEpoch !== motionEpoch || !Number.isFinite(entry.motionX)
          || !world.meshRefs[slot] || (world.flags[slot] & PRESENTATION_FLAGS.NO_INTERPOLATION)) continue;
        const reachX = halfX + world.radii[slot];
        const x = world.x[slot] - centerX;
        if ((x > reachX && entry.motionX - oldCenterX > reachX)
          || (x < -reachX && entry.motionX - oldCenterX < -reachX)) continue;
        const reachZ = halfZ + world.radii[slot];
        const z = world.z[slot] - centerZ;
        if ((z > reachZ && entry.motionZ - oldCenterZ > reachZ)
          || (z < -reachZ && entry.motionZ - oldCenterZ < -reachZ)) continue;
        entryCandidates.push(slot);
      }
    }
    const contactIds = options.contactIds && typeof options.contactIds.has === 'function'
      ? options.contactIds : null;
    // Player-centred contact horizon membership is part of the query's identity: a change
    // must re-run the candidate walk, or a body crossing into the band while the camera
    // and every other row are still would never join the submit set.
    const contactSig = contactIds ? contactSignature(contactIds) : 0;
    const layoutVersion = Number.isFinite(world.layoutVersion) ? world.layoutVersion : -1;
    const maxRadius = Number.isFinite(world.maxRadius) ? world.maxRadius : 0;
    const boundCount = world.boundCount | 0;
    const retainKeyMatches = retainCache.primed && !expireSweep && entryCandidates.length === 0
        && retainCache.layoutVersion === layoutVersion
        && retainCache.maxRadius === maxRadius
        && retainCache.boundCount === boundCount
        && retainCache.boundsX === boundsX
        && retainCache.boundsZ === boundsZ
        && retainCache.halfX === halfX
        && retainCache.halfZ === halfZ
        && retainCache.originX === origin.x
        && retainCache.originZ === origin.z
        && retainCache.playerId === playerId
        && retainCache.contactSig === contactSig;
    const dirtyCountNow = world.dirtyCount | 0;
    if (PRESENTATION_QUERY_ZERO_DIRTY_RETAIN && retainKeyMatches && dirtyCountNow === 0) {
      newlyVisibleSlots.length = 0;
      newlyVisibleGenerations.length = 0;
      hiddenSlots.length = 0;
      hiddenGenerations.length = 0;
      result.visibleSlots = visibleSlots;
      result.visibleGenerations = visibleGenerations;
      result.candidateCount = retainCache.candidateCount;
      result.visibleCount = visibleSlots.length;
      result.newlyVisibleCount = 0;
      result.hiddenCount = 0;
      result.culledCount = Math.max(0, boundCount - visibleSlots.length);
      diagnostics.queries++;
      diagnostics.candidates = result.candidateCount;
      diagnostics.visible = result.visibleCount;
      diagnostics.newlyVisible = 0;
      diagnostics.hidden = 0;
      diagnostics.culled = result.culledCount;
      return result;
    }
    // Pose-dirty retain: TRANSFORM-only dirties on already-visible roots. Newcomers are
    // never in the prior visible set, so they fail open to the full walk below.
    if (PRESENTATION_QUERY_ZERO_DIRTY_RETAIN
        && PRESENTATION_QUERY_POSE_DIRTY_RETAIN
        && retainKeyMatches
        && dirtyCountNow > 0) {
      const dirtySlots = world.dirtySlots;
      const dirtyMasks = world.dirtyMasks;
      const nonTransform = PRESENTATION_DIRTY.ALL & ~PRESENTATION_DIRTY.TRANSFORM;
      let poseOnly = true;
      for (let d = 0; d < dirtyCountNow; d++) {
        const slot = dirtySlots[d];
        if ((dirtyMasks[slot] & nonTransform) !== 0) { poseOnly = false; break; }
      }
      if (poseOnly) {
        // Mark prior visible for O(1) membership of dirty slots.
        const frameEpoch = nextEpoch('visibility');
        for (let index = 0; index < visibleSlots.length; index++) {
          const slot = visibleSlots[index];
          if (slot < 0 || slot >= world.capacity) continue;
          previousMarks[slot] = frameEpoch;
          previousMarkGenerations[slot] = visibleGenerations[index];
        }
        let allPriorVisible = true;
        for (let d = 0; d < dirtyCountNow; d++) {
          const slot = dirtySlots[d];
          if (previousMarks[slot] !== frameEpoch) { allPriorVisible = false; break; }
        }
        if (allPriorVisible) {
          newlyVisibleSlots.length = 0;
          newlyVisibleGenerations.length = 0;
          hiddenSlots.length = 0;
          hiddenGenerations.length = 0;
          let hideCount = 0;
          for (let d = 0; d < dirtyCountNow; d++) {
            const slot = dirtySlots[d];
            if (exactVisible(slot, bounds, origin, playerId, contactIds)) continue;
            const generation = previousMarkGenerations[slot];
            hiddenSlots.push(slot);
            hiddenGenerations.push(generation);
            world.setVisibility(slot, generation, false);
            previousMarks[slot] = 0; // drop from visible compact
            hideCount++;
          }
          if (hideCount > 0) {
            let write = 0;
            for (let index = 0; index < visibleSlots.length; index++) {
              const slot = visibleSlots[index];
              if (previousMarks[slot] !== frameEpoch) continue;
              visibleSlots[write] = slot;
              visibleGenerations[write] = visibleGenerations[index];
              write++;
            }
            visibleSlots.length = write;
            visibleGenerations.length = write;
          }
          result.visibleSlots = visibleSlots;
          result.visibleGenerations = visibleGenerations;
          result.candidateCount = retainCache.candidateCount;
          result.visibleCount = visibleSlots.length;
          result.newlyVisibleCount = 0;
          result.hiddenCount = hiddenSlots.length;
          result.culledCount = Math.max(0, boundCount - visibleSlots.length);
          diagnostics.queries++;
          diagnostics.candidates = result.candidateCount;
          diagnostics.visible = result.visibleCount;
          diagnostics.newlyVisible = 0;
          diagnostics.hidden = result.hiddenCount;
          diagnostics.culled = result.culledCount;
          return result;
        }
      }
    }
    const candidateEpoch = nextEpoch('candidate');
    const frameEpoch = nextEpoch('visibility');
    candidateSlots.length = 0;
    nextVisibleSlots.length = 0;
    nextVisibleGenerations.length = 0;
    newlyVisibleSlots.length = 0;
    newlyVisibleGenerations.length = 0;
    hiddenSlots.length = 0;
    hiddenGenerations.length = 0;

    for (let index = 0; index < visibleSlots.length; index++) {
      const slot = visibleSlots[index];
      if (slot < 0 || slot >= world.capacity) continue;
      previousMarks[slot] = frameEpoch;
      previousMarkGenerations[slot] = visibleGenerations[index];
    }

    const expansion = maxRadius;
    world.collectSpatialBounds(
      centerX - halfX - expansion,
      centerX + halfX + expansion,
      centerZ - halfZ - expansion,
      centerZ + halfZ + expansion,
      candidateSlots,
    );
    world.collectSpecialSlots(candidateSlots);
    for (let i = 0; i < entryCandidates.length; i++) candidateSlots.push(entryCandidates[i]);
    if (contactIds) {
      // The contact band is player-centred and can reach past the camera's submit
      // rectangle. Add those slots explicitly; the dedupe below folds them into the
      // same candidate list, and exactVisible admits each by its passed membership.
      for (const id of contactIds) {
        const slot = world.getSlotForEntityId(id);
        if (slot !== undefined && slot >= 0) candidateSlots.push(slot);
      }
    }
    const playerSlot = Number.isSafeInteger(playerId) ? world.getSlotForEntityId(playerId) : INVALID_SLOT;
    if (playerSlot >= 0) candidateSlots.push(playerSlot);

    let write = 0;
    for (let index = 0; index < candidateSlots.length; index++) {
      const slot = candidateSlots[index];
      if (!Number.isInteger(slot) || slot < 0 || slot >= world.capacity
        || candidateMarks[slot] === candidateEpoch || world.meshRefs[slot] == null) continue;
      candidateMarks[slot] = candidateEpoch;
      candidateSlots[write++] = slot;
    }
    candidateSlots.length = write;
    candidateSlots.sort(compareEntityId);

    for (let index = 0; index < candidateSlots.length; index++) {
      const slot = candidateSlots[index];
      if (!exactVisible(slot, bounds, origin, playerId, contactIds)) continue;
      const generation = world.slotGenerations[slot];
      currentMarks[slot] = frameEpoch;
      currentMarkGenerations[slot] = generation;
      nextVisibleSlots.push(slot);
      nextVisibleGenerations.push(generation);
      if (previousMarks[slot] !== frameEpoch || previousMarkGenerations[slot] !== generation) {
        newlyVisibleSlots.push(slot);
        newlyVisibleGenerations.push(generation);
        world.setVisibility(slot, generation, true);
      }
    }

    for (let index = 0; index < visibleSlots.length; index++) {
      const slot = visibleSlots[index];
      const generation = visibleGenerations[index];
      if (slot < 0 || slot >= world.capacity
        || currentMarks[slot] === frameEpoch && currentMarkGenerations[slot] === generation) continue;
      if (world.alive[slot] !== 1 || world.slotGenerations[slot] !== generation
        || !world.meshRefs[slot]) continue;
      hiddenSlots.push(slot);
      hiddenGenerations.push(generation);
      world.setVisibility(slot, generation, false);
    }

    const oldSlots = visibleSlots;
    const oldGenerations = visibleGenerations;
    visibleSlots = nextVisibleSlots;
    visibleGenerations = nextVisibleGenerations;
    nextVisibleSlots = oldSlots;
    nextVisibleGenerations = oldGenerations;

    result.visibleSlots = visibleSlots;
    result.visibleGenerations = visibleGenerations;
    result.candidateCount = candidateSlots.length;
    result.visibleCount = visibleSlots.length;
    result.newlyVisibleCount = newlyVisibleSlots.length;
    result.hiddenCount = hiddenSlots.length;
    result.culledCount = Math.max(0, boundCount - visibleSlots.length);

    retainCache.primed = true;
    retainCache.layoutVersion = layoutVersion;
    retainCache.maxRadius = maxRadius;
    retainCache.boundCount = boundCount;
    retainCache.boundsX = boundsX;
    retainCache.boundsZ = boundsZ;
    retainCache.halfX = halfX;
    retainCache.halfZ = halfZ;
    retainCache.originX = origin.x;
    retainCache.originZ = origin.z;
    retainCache.playerId = playerId;
    retainCache.contactSig = contactSig;
    retainCache.candidateCount = result.candidateCount;

    diagnostics.queries++;
    diagnostics.candidates = result.candidateCount;
    diagnostics.visible = result.visibleCount;
    diagnostics.newlyVisible = result.newlyVisibleCount;
    diagnostics.hidden = result.hiddenCount;
    diagnostics.culled = result.culledCount;
    return result;
  }

  function reset() {
    retainCache.primed = false;
    sweepAdmitted = false;
    for (let index = 0; index < visibleSlots.length; index++) {
      world.setVisibility(visibleSlots[index], visibleGenerations[index], false);
    }
    visibleSlots.length = 0;
    visibleGenerations.length = 0;
    nextVisibleSlots.length = 0;
    nextVisibleGenerations.length = 0;
    candidateSlots.length = 0;
    newlyVisibleSlots.length = 0;
    newlyVisibleGenerations.length = 0;
    hiddenSlots.length = 0;
    hiddenGenerations.length = 0;
    result.visibleSlots = visibleSlots;
    result.visibleGenerations = visibleGenerations;
    return result;
  }

  return {
    query,
    reset,
    getDiagnostics: () => diagnostics,
  };
}

const ZERO_ORIGIN = Object.freeze({ x: 0, z: 0 });
const ZERO_BOUNDS = Object.freeze({ x: 0, z: 0, halfX: 0, halfZ: 0 });
