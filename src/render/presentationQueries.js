// Retained visibility queries over PresentationWorld's render-owned spatial grid.
// Results are deterministic by stable entity ID and carry slot-generation snapshots.
import { PRESENTATION_FLAGS, PRESENTATION_DIRTY, cellInCoverage } from './presentationWorld.js';
import { segmentTouchesView } from './entityViewSyncBand.js';

const INVALID_SLOT = -1;

// Keep the contact survey in presentation slots all the way through this
// query and submit pass. 1 = inside, -1 = outside, 0 = not surveyed.
// The ID facade is for callers inspecting the frame, never for the slot walk.
export function createContactSlots(world) {
  return {
    world,
    slots: [],
    ids: [],
    marks: new Int8Array(world.capacity),
    clear() {
      this.slots.length = this.ids.length = 0;
      if (this.marks.length < world.capacity) this.marks = new Int8Array(world.capacity);
      else this.marks.fill(0);
    },
    has(id) { return this.marks[world.getSlotForEntityId(id)] === 1; },
  };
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
  const collected = [];
  const retainedContacts = [];
  const entryCandidates = [];
  let motionEpoch = -1;
  let sweepAdmitted = false;
  const coverage = { dirty: true };
  const visibleSlots = [];
  const visibleGenerations = [];
  const newlyVisibleSlots = [];
  const newlyVisibleGenerations = [];
  const hiddenSlots = [];
  const hiddenGenerations = [];
  // One generation per admitted slot. Marks are +epoch for candidates,
  // -epoch for accepted candidates. A new generation cannot inherit a seat.
  let visibleLives = new Uint32Array(world.capacity);
  let marks = new Int32Array(world.capacity);
  let epoch = 0;
  const originScratch = { x: 0, z: 0 };
  let paddedHalfX, paddedHalfZ;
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
    if (marks.length >= world.capacity) return;
    const lives = new Uint32Array(world.capacity);
    lives.set(visibleLives);
    visibleLives = lives;
    marks = new Int32Array(world.capacity);
    epoch = 0;
    diagnostics.capacityGrowths++;
  }

  function exactVisible(slot, bounds, origin, playerId, contactMarks) {
    // Tombstones take priority over every bypass, including the player.
    if (world.doomed?.[slot] || world.alive[slot] !== 1 || !world.meshRefs[slot]) return false;
    const id = world.entityIds[slot];
    const flags = world.flags[slot];
    if (id === playerId || (flags & (PRESENTATION_FLAGS.FORCE_RENDER | PRESENTATION_FLAGS.NEVER_CULL))
        || contactMarks?.[slot] === 1) return true;
    const pos = world.entityRefs[slot]?.pos;
    if (pos && (!Number.isFinite(pos.x) || !Number.isFinite(pos.z))) return true;
    const radius = world.radii[slot];
    // A body already on the glass keeps a pad past the hard rectangle. Ricochet rocks
    // sit on that edge and the unpadded test flipped them hidden/visible every bounce
    // (player-truth popping). Newcomers still use the exact rectangle, so a far body
    // cannot pop into the set by borrowing someone else's pad.
    const held = world.visible[slot] === 1;
    const halfX = held ? paddedHalfX : bounds.halfX;
    const halfZ = held ? paddedHalfZ : bounds.halfZ;
    const dx = world.x[slot] - origin.x - bounds.x;
    const dz = world.z[slot] - origin.z - bounds.z;
    if (Math.abs(dx) <= halfX + radius && Math.abs(dz) <= halfZ + radius) return true;
    if (world.visible[slot] || motionEpoch <= 0 || world.entryMotionEpoch[slot] !== motionEpoch
        || !Number.isFinite(world.entryMotionX[slot]) || (flags & PRESENTATION_FLAGS.NO_INTERPOLATION)) return false;
    if (!segmentTouchesView(
      world.entryMotionX[slot] - retainCache.originX - retainCache.boundsX,
      world.entryMotionZ[slot] - retainCache.originZ - retainCache.boundsZ,
      dx, dz, halfX + radius, halfZ + radius,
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
  };

  // External callers can pass a Set of IDs. Only that path needs a lookup.
  let fromIds = null;
  function contactSurvey(ids) {
    if (!ids || typeof ids.has !== 'function') return null;
    if (ids.world === world && ids.marks) return ids;
    const survey = fromIds ||= createContactSlots(world);
    survey.clear();
    for (const id of ids) {
      const slot = world.getSlotForEntityId(id);
      if (slot < 0) continue;
      survey.ids.push(id);
      survey.slots.push(slot);
      survey.marks[slot] = 1;
    }
    return survey;
  }

  function refreshContacts(contacts) {
    // A grid relink can reorder the same contacts. Compare membership,
    // keeping the collision survey's own draw order intact.
    const count = contacts?.slots.length || 0;
    let changed = count !== retainedContacts.length;
    for (let i = 0; i < retainedContacts.length; i++) {
      const slot = retainedContacts[i];
      if (contacts?.marks[slot] === 1) continue;
      changed = true;
      // An off-grid departure can remove a candidate entirely.
      if (!cellInCoverage(coverage, world.cellX?.[slot], world.cellZ?.[slot])) coverage.dirty = true;
    }
    if (!changed) return true;
    retainedContacts.length = count;
    for (let i = 0; i < count; i++) {
      const slot = retainedContacts[i] = contacts.slots[i];
      // Either sign of the last epoch means this contact already has
      // a candidate slot. Its visibility still needs an exact test.
      if (!epoch || Math.abs(marks[slot]) !== epoch) coverage.dirty = true;
    }
    return false;
  }

  function hide(slot, generation) {
    visibleLives[slot] = 0;
    if (world.alive[slot] !== 1 || world.slotGenerations[slot] !== generation || !world.meshRefs[slot]) return;
    hiddenSlots.push(slot);
    hiddenGenerations.push(generation);
    world.setVisibility(slot, generation, false);
  }

  function publish(boundCount) {
    result.candidateCount = candidateSlots.length;
    result.visibleCount = visibleSlots.length;
    result.newlyVisibleCount = newlyVisibleSlots.length;
    result.hiddenCount = hiddenSlots.length;
    result.culledCount = Math.max(0, boundCount - visibleSlots.length);
    diagnostics.queries++;
    diagnostics.candidates = result.candidateCount;
    diagnostics.visible = result.visibleCount;
    diagnostics.newlyVisible = result.newlyVisibleCount;
    diagnostics.hidden = result.hiddenCount;
    diagnostics.culled = result.culledCount;
    return result;
  }

  function orderCandidates(playerId, layoutVersion) {
    world.collectSpecialSlots(collected);
    for (let i = 0; i < entryCandidates.length; i++) collected.push(entryCandidates[i]);
    for (let i = 0; i < retainedContacts.length; i++) collected.push(retainedContacts[i]);
    const playerSlot = Number.isSafeInteger(playerId) ? world.getSlotForEntityId(playerId) : INVALID_SLOT;
    if (playerSlot >= 0) collected.push(playerSlot);

    // Panning across the same grid cells changes the rectangle verdicts,
    // not the stable ID order. Exact membership plus an unchanged layout
    // lets the sweep reuse that order even if a grid chain was relinked.
    let same = epoch > 1 && retainCache.primed && retainCache.layoutVersion === layoutVersion;
    let count = 0;
    for (let i = 0; i < collected.length; i++) {
      const slot = collected[i];
      if (!Number.isInteger(slot) || slot < 0 || slot >= world.capacity
          || marks[slot] === epoch || world.meshRefs[slot] == null) continue;
      if (Math.abs(marks[slot]) !== epoch - 1) same = false;
      marks[slot] = epoch;
      collected[count++] = slot;
    }
    if (!same || candidateSlots.length !== count) {
      candidateSlots.length = count;
      for (let i = 0; i < count; i++) candidateSlots[i] = collected[i];
      candidateSlots.sort(compareEntityId);
    }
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
    paddedHalfX = bounds.halfX + Math.max(48, bounds.halfX * 0.18);
    paddedHalfZ = bounds.halfZ + Math.max(48, bounds.halfZ * 0.18);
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
        const oldX = world.entryMotionX[slot], oldZ = world.entryMotionZ[slot];
        if (world.entryMotionEpoch[slot] !== motionEpoch || !Number.isFinite(oldX)
          || !world.meshRefs[slot] || (world.flags[slot] & PRESENTATION_FLAGS.NO_INTERPOLATION)) continue;
        const reachX = halfX + world.radii[slot];
        const x = world.x[slot] - centerX;
        if ((x > reachX && oldX - oldCenterX > reachX)
          || (x < -reachX && oldX - oldCenterX < -reachX)) continue;
        const reachZ = halfZ + world.radii[slot];
        const z = world.z[slot] - centerZ;
        if ((z > reachZ && oldZ - oldCenterZ > reachZ)
          || (z < -reachZ && oldZ - oldCenterZ < -reachZ)) continue;
        entryCandidates.push(slot);
      }
    }
    const contacts = contactSurvey(options.contactIds);
    const contactMarks = contacts?.marks;
    newlyVisibleSlots.length = 0;
    newlyVisibleGenerations.length = 0;
    hiddenSlots.length = 0;
    hiddenGenerations.length = 0;
    const layoutVersion = Number.isFinite(world.layoutVersion) ? world.layoutVersion : -1;
    const maxRadius = Number.isFinite(world.maxRadius) ? world.maxRadius : 0;
    const boundCount = world.boundCount | 0;
    const samePlayer = retainCache.primed && retainCache.playerId === playerId;
    const retainKeyMatches = refreshContacts(contacts) && samePlayer && !expireSweep && entryCandidates.length === 0
        && retainCache.layoutVersion === layoutVersion
        && retainCache.maxRadius === maxRadius
        && retainCache.boundCount === boundCount
        && retainCache.boundsX === boundsX
        && retainCache.boundsZ === boundsZ
        && retainCache.halfX === halfX
        && retainCache.halfZ === halfZ
        && retainCache.originX === origin.x
        && retainCache.originZ === origin.z;

    if (retainKeyMatches) {
      // No layout change and only motion inside the previous view: test
      // just the moving bodies. Compact the list only when one actually left.
      const count = world.dirtyCount | 0;
      const nonTransform = PRESENTATION_DIRTY.ALL & ~PRESENTATION_DIRTY.TRANSFORM;
      let retained = true;
      for (let i = 0; i < count; i++) {
        const slot = world.dirtySlots[i];
        if ((world.dirtyMasks[slot] & nonTransform) || visibleLives[slot] !== world.slotGenerations[slot]) {
          retained = false;
          break;
        }
      }
      if (retained) {
        for (let i = 0; i < count; i++) {
          const slot = world.dirtySlots[i];
          if (!exactVisible(slot, bounds, origin, playerId, contactMarks)) hide(slot, visibleLives[slot]);
        }
        if (hiddenSlots.length) {
          let write = 0;
          for (let i = 0; i < visibleSlots.length; i++) {
            const slot = visibleSlots[i];
            if (!visibleLives[slot]) continue;
            visibleSlots[write] = slot;
            visibleGenerations[write++] = visibleGenerations[i];
          }
          visibleSlots.length = visibleGenerations.length = write;
        }
        return publish(boundCount);
      }
    }

    if (epoch === 0x7fffffff) {
      marks.fill(0);
      epoch = 0;
    }
    epoch++;
    collected.length = 0;
    // Retain only the broad phase. Crossing a cell edge or changing which
    // roots are bound/special requires a new collection. A swept entry is
    // valid for one frame only and must never seed a reusable list.
    if (!samePlayer || entryCandidates.length) coverage.dirty = true;
    if (world.collectSpatialBounds(
      centerX - halfX - maxRadius, centerX + halfX + maxRadius,
      centerZ - halfZ - maxRadius, centerZ + halfZ + maxRadius,
      collected, entryCandidates.length ? null : coverage,
    ) !== null) orderCandidates(playerId, layoutVersion);

    let visibleCount = 0;
    for (let i = 0; i < candidateSlots.length; i++) {
      const slot = candidateSlots[i];
      if (!exactVisible(slot, bounds, origin, playerId, contactMarks)) {
        marks[slot] = epoch;
        continue;
      }
      const generation = world.slotGenerations[slot];
      marks[slot] = -epoch;
      visibleCount++;
      if (visibleLives[slot] !== generation) {
        visibleLives[slot] = generation;
        newlyVisibleSlots.push(slot);
        newlyVisibleGenerations.push(generation);
        world.setVisibility(slot, generation, true);
      }
    }

    // Stable ID order and a generation check for each admission prove
    // that equal counts with no new life mean the same visible sequence.
    // Only rebuild it on a transition, after reporting departures in order.
    if (newlyVisibleSlots.length || visibleCount !== visibleSlots.length) {
      for (let i = 0; i < visibleSlots.length; i++) {
        const slot = visibleSlots[i];
        if (marks[slot] !== -epoch) hide(slot, visibleGenerations[i]);
      }
      visibleSlots.length = visibleGenerations.length = 0;
      for (let i = 0; i < candidateSlots.length; i++) {
        const slot = candidateSlots[i];
        if (marks[slot] !== -epoch) continue;
        visibleSlots.push(slot);
        visibleGenerations.push(visibleLives[slot]);
      }
    }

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
    return publish(boundCount);
  }

  function reset() {
    retainCache.primed = false;
    retainedContacts.length = 0;
    visibleLives.fill(0);
    sweepAdmitted = false;
    for (let index = 0; index < visibleSlots.length; index++) {
      world.setVisibility(visibleSlots[index], visibleGenerations[index], false);
    }
    visibleSlots.length = 0;
    visibleGenerations.length = 0;
    candidateSlots.length = 0;
    newlyVisibleSlots.length = 0;
    newlyVisibleGenerations.length = 0;
    hiddenSlots.length = 0;
    hiddenGenerations.length = 0;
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
