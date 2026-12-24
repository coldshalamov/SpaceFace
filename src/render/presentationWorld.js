// Dense, disposable render-side mirror of authoritative GameState entities.
// Simulation never reads this object. Journal publication and renderer bindings are the only writers.

import { projectileSkipsVisualFactoryMesh } from './weapons/recipes.js';
import { POSE_OMITTED_STRIDE, POSE_ROW, POSE_ROW_STRIDE } from '../core/simPoseTable.js';

export const PRESENTATION_DIRTY = Object.freeze({
  NONE: 0,
  TRANSFORM: 1 << 0,
  VISUAL: 1 << 1,
  BINDING: 1 << 2,
  VISIBILITY: 1 << 3,
  ALL: (1 << 4) - 1,
});

export const PRESENTATION_FLAGS = Object.freeze({
  NONE: 0,
  NO_INTERPOLATION: 1 << 0,
  FORCE_RENDER: 1 << 1,
  NEVER_CULL: 1 << 2,
  PLAYER: 1 << 3,
  LEDGER: 1 << 4,
  // FLOOR-GRAVITY-1: the row's quaternion is a full attitude (a free body), not a yaw.
  FREE_ATTITUDE: 1 << 5,
});

const DEFAULT_CAPACITY = 256;
const DEFAULT_CELL_SIZE = 512;
const INVALID_INDEX = -1;
// Cell coordinates get their own sentinel: -1 is a legitimate cell (positions in [-cellSize, 0)),
// so reusing INVALID_INDEX made removeFromGrid skip real unlinks and corrupt the cell chains.
const INVALID_CELL = -0x80000000;
// Clamp keeps the stored Int32 value identical to the Map key for any finite coordinate, and
// keeps every real cell index distinct from INVALID_CELL.
const MIN_CELL_INDEX = -0x7fffffff;
const MAX_CELL_INDEX = 0x7fffffff;

function clampCellIndex(value) {
  if (value > MAX_CELL_INDEX) return MAX_CELL_INDEX;
  if (value < MIN_CELL_INDEX) return MIN_CELL_INDEX;
  return value;
}
const EMPTY_OBJECT = Object.freeze({});
// Cleared shape of a retained visibility-cache entry: NaN never === a live key
// field, so a cleared entry can never satisfy exactVisible's hit test.
const VIS_CACHE_CLEARED = Object.freeze({
  doomed: NaN, alive: NaN, bound: NaN, entityId: NaN, generation: NaN,
  flags: NaN, posBad: NaN, contact: NaN,
  x: NaN, z: NaN, radius: NaN,
  boundsX: NaN, boundsZ: NaN, halfX: NaN, halfZ: NaN,
  originX: NaN, originZ: NaN, playerId: NaN, held: NaN,
  turning: false, motionEpoch: -1, motionX: NaN, motionZ: NaN,
  result: false,
});

// Quiet syncEntityViews → refreshVisibleEntity: when the entity ref and all pose /
// metadata scalars already match the slot, skip re-assigns and dirty bookkeeping.
// Bench-only toggle restores the always-write path for A/B microbench.
let PRESENTATION_WORLD_UNCHANGED_REFRESH_SKIP = true;
export function setPresentationWorldUnchangedRefreshSkipForBench(enabled) {
  PRESENTATION_WORLD_UNCHANGED_REFRESH_SKIP = enabled !== false;
  return PRESENTATION_WORLD_UNCHANGED_REFRESH_SKIP;
}
export function getPresentationWorldUnchangedRefreshSkipForBench() {
  return PRESENTATION_WORLD_UNCHANGED_REFRESH_SKIP !== false;
}

function finite(value) {
  return Number.isFinite(value) ? value : 0;
}

function nextGeneration(value) {
  const next = (value + 1) >>> 0;
  return next === 0 ? 1 : next;
}

function presentationFlags(entity) {
  const flags = entity && entity.flags || EMPTY_OBJECT;
  let value = PRESENTATION_FLAGS.NONE;
  if (flags.noInterp) value |= PRESENTATION_FLAGS.NO_INTERPOLATION;
  if (flags.forceRender) value |= PRESENTATION_FLAGS.FORCE_RENDER;
  if (flags.neverCull) value |= PRESENTATION_FLAGS.NEVER_CULL;
  if (entity && entity.isPlayer === true) value |= PRESENTATION_FLAGS.PLAYER;
  if (entity && (entity.farResident === true || entity.fieldResident === true)) {
    value |= PRESENTATION_FLAGS.LEDGER;
  }
  return value;
}

function sourceEntityId(source) {
  return source && Number.isSafeInteger(source.entityId) && source.entityId > 0
    ? source.entityId
    : source && Number.isSafeInteger(source.id) && source.id > 0
      ? source.id
      : 0;
}

function sourceGeneration(source) {
  return source && Number.isSafeInteger(source.generation) && source.generation >= 0
    ? source.generation >>> 0
    : 0;
}

function sourceRevision(source) {
  return source && Number.isSafeInteger(source.revision) && source.revision >= 0
    ? source.revision >>> 0
    : 0;
}

function growTyped(source, Type, capacity, fill = null) {
  const target = new Type(capacity);
  target.set(source);
  if (fill !== null && capacity > source.length) target.fill(fill, source.length);
  return target;
}

function growRefs(source, capacity) {
  const target = new Array(capacity);
  for (let index = 0; index < source.length; index++) target[index] = source[index];
  return target;
}

/**
 * Create dense presentation storage with generation-safe handles and a render-owned spatial grid.
 * Handles are `{ slot, generation, entityId, sourceGeneration }` and remain valid only while both
 * slot generation and stable entity identity still match.
 */
export function createPresentationWorld(options = {}) {
  const initialCapacity = Math.max(
    16,
    Math.floor(Number.isFinite(options.capacity) ? options.capacity : DEFAULT_CAPACITY),
  );
  const cellSize = Math.max(
    32,
    Number.isFinite(options.cellSize) ? options.cellSize : DEFAULT_CELL_SIZE,
  );

  const byId = new Map();
  const gridColumns = new Map();
  const typeCodesByName = new Map([['', 0]]);
  const typeNames = [''];
  const diagnostics = {
    capacity: 0,
    active: 0,
    bound: 0,
    free: 0,
    highWater: 0,
    allocations: 0,
    retirements: 0,
    rebuilds: 0,
    growths: 0,
    staleHandleRejects: 0,
    duplicateIdRejects: 0,
    spatialMoves: 0,
    chainGuardTrips: 0,
    maxRadiusRecomputes: 0,
    maxRadius: 0,
    cellSize,
  };

  let nextSlot = 0;
  let activeCount = 0;
  let boundCount = 0;
  let freeCount = 0;
  let specialCount = 0;
  let maxRadius = 0;
  // Deferred recompute: a retire burst that kills the max-holder repeatedly used to
  // pay one O(activeCount) rescan per retire; the flag collapses a burst into one
  // scan at the next read. Stale reads between mark and read only over-estimate
  // (the marked max is an upper bound), so queries stay conservative in the gap.
  let maxRadiusDirty = false;
  let asteroidDirty = true;
  let disposed = false;
  // O(1) count of slots with any PRESENTATION_DIRTY bit. The zero-dirty query
  // retain (presentationQueries) uses this to skip the cull walk on quiet ticks
  // without scanning masks.
  // dirtySlots is a dense parallel list (length == dirtyCount) so pose-dirty
  // retain walks only dirty rows instead of scanning every active slot's mask.
  let dirtyCount = 0;
  let dirtySlots = new Uint32Array(0);
  let dirtyPositions = new Int32Array(0);
  // Monotonic stamp the diff-apply uses to mark rows seen this call — replaces
  // a per-call Set alloc on the journal-fallback hot path.
  let updateSeq = 0;

  const world = {
    capacity: 0,
    alive: new Uint8Array(0),
    visible: new Uint8Array(0),
    slotGenerations: new Uint32Array(0),
    sourceGenerations: new Uint32Array(0),
    spawnSequences: new Float64Array(0),
    nextOccupantGeneration: 1,
    occupantGenerations: new Float64Array(0),
    revisions: new Uint32Array(0),
    visualRevisions: new Uint32Array(0),
    // Per-slot seen stamps for updateFromEntities' dedupe — slot-indexed so a
    // whole-call Set alloc is never needed. Zero-initialized; updateSeq starts
    // at 1 and wraps by re-zeroing.
    lastSeenSeq: new Uint32Array(0),
    entityIds: new Float64Array(0),
    typeCodes: new Uint16Array(0),
    flags: new Uint8Array(0),
    dirtyMasks: new Uint8Array(0),
    // Doomed rows (suppressed mid-collect destroys, feed-skip tombstones) fail
    // exactVisible before every bypass, so the slot leaves the visible set and
    // lands in hiddenSlots → a real mesh hide + dirty consume — instead of
    // drawing at its last pose for the whole suspension window while its
    // unconsumed VISIBILITY mark defeats both retain paths. `world.visible` is
    // deliberately NOT this bit: it is the query's own admission bookkeeping.
    doomed: new Uint8Array(0),
    // The published allocation watermark rejects slots reused after a frame
    // was selected, including a new occupant with the very same entity ID.
    allocatedAt: new Float64Array(0),
    poseOffsets: new Int32Array(0),
    radii: new Float64Array(0),
    prevX: new Float64Array(0),
    prevY: new Float64Array(0),
    prevZ: new Float64Array(0),
    x: new Float64Array(0),
    y: new Float64Array(0),
    z: new Float64Array(0),
    prevRot: new Float64Array(0),
    prevBank: new Float64Array(0),
    prevPitch: new Float64Array(0),
    rot: new Float64Array(0),
    bank: new Float64Array(0),
    pitch: new Float64Array(0),
    // FLOOR-GRAVITY-1: a free body's attitude quaternion (x, y, z, w per slot; all zero = planar).
    attitude: new Float64Array(0),
    activeSlots: new Uint32Array(0),
    activePositions: new Int32Array(0),
    freeSlots: new Uint32Array(0),
    specialSlots: new Uint32Array(0),
    specialPositions: new Int32Array(0),
    cellX: new Int32Array(0),
    cellZ: new Int32Array(0),
    cellPrev: new Int32Array(0),
    cellNext: new Int32Array(0),
    entityRefs: [],
    boundEntityRefs: [],
    meshRefs: [],
    // A slot is owed exactly one check when its owner changes. It leaves on
    // bind, retirement or consumption, even across a suspended publication.
    pendingMeshBindings: new Set(),
    // Retained exactVisible memo entries, one per slot (verdict fields are
    // written by presentationQueries). Allocated with capacity below and
    // cleared in place on retire/alloc, so sweeps never mint entry objects.
    visCache: [],
    diagnostics,
    cellSize,
    get activeCount() { return activeCount; },
    get boundCount() { return boundCount; },
    get freeCount() { return freeCount; },
    get maxRadius() {
      if (maxRadiusDirty) recomputeMaxRadius();
      return maxRadius;
    },
    get disposed() { return disposed; },
  };

  function ensureAlive() {
    if (disposed) throw new Error('PresentationWorld has been disposed');
  }

  function ensureCapacity(required) {
    if (required <= world.capacity) return;
    let capacity = world.capacity || initialCapacity;
    while (capacity < required) capacity *= 2;

    world.alive = growTyped(world.alive, Uint8Array, capacity);
    world.visible = growTyped(world.visible, Uint8Array, capacity);
    world.slotGenerations = growTyped(world.slotGenerations, Uint32Array, capacity);
    world.sourceGenerations = growTyped(world.sourceGenerations, Uint32Array, capacity);
    world.spawnSequences = growTyped(world.spawnSequences, Float64Array, capacity);
    world.occupantGenerations = growTyped(world.occupantGenerations, Float64Array, capacity);
    world.revisions = growTyped(world.revisions, Uint32Array, capacity);
    world.visualRevisions = growTyped(world.visualRevisions, Uint32Array, capacity);
    world.lastSeenSeq = growTyped(world.lastSeenSeq, Uint32Array, capacity);
    world.entityIds = growTyped(world.entityIds, Float64Array, capacity);
    world.typeCodes = growTyped(world.typeCodes, Uint16Array, capacity);
    world.flags = growTyped(world.flags, Uint8Array, capacity);
    world.dirtyMasks = growTyped(world.dirtyMasks, Uint8Array, capacity);
    world.doomed = growTyped(world.doomed, Uint8Array, capacity);
    world.allocatedAt = growTyped(world.allocatedAt, Float64Array, capacity);
    world.poseOffsets = growTyped(world.poseOffsets, Int32Array, capacity);
    dirtyPositions = growTyped(dirtyPositions, Int32Array, capacity, INVALID_INDEX);
    world.radii = growTyped(world.radii, Float64Array, capacity);
    world.prevX = growTyped(world.prevX, Float64Array, capacity);
    world.prevY = growTyped(world.prevY, Float64Array, capacity);
    world.prevZ = growTyped(world.prevZ, Float64Array, capacity);
    world.x = growTyped(world.x, Float64Array, capacity);
    world.y = growTyped(world.y, Float64Array, capacity);
    world.z = growTyped(world.z, Float64Array, capacity);
    world.prevRot = growTyped(world.prevRot, Float64Array, capacity);
    world.prevBank = growTyped(world.prevBank, Float64Array, capacity);
    world.prevPitch = growTyped(world.prevPitch, Float64Array, capacity);
    world.rot = growTyped(world.rot, Float64Array, capacity);
    world.bank = growTyped(world.bank, Float64Array, capacity);
    world.pitch = growTyped(world.pitch, Float64Array, capacity);
    world.attitude = growTyped(world.attitude, Float64Array, capacity * 4);
    world.activeSlots = growTyped(world.activeSlots, Uint32Array, capacity);
    world.activePositions = growTyped(world.activePositions, Int32Array, capacity, INVALID_INDEX);
    world.freeSlots = growTyped(world.freeSlots, Uint32Array, capacity);
    world.specialSlots = growTyped(world.specialSlots, Uint32Array, capacity);
    world.specialPositions = growTyped(world.specialPositions, Int32Array, capacity, INVALID_INDEX);
    world.cellX = growTyped(world.cellX, Int32Array, capacity, INVALID_CELL);
    world.cellZ = growTyped(world.cellZ, Int32Array, capacity, INVALID_CELL);
    world.cellPrev = growTyped(world.cellPrev, Int32Array, capacity, INVALID_INDEX);
    world.cellNext = growTyped(world.cellNext, Int32Array, capacity, INVALID_INDEX);
    world.entityRefs = growRefs(world.entityRefs, capacity);
    world.boundEntityRefs = growRefs(world.boundEntityRefs, capacity);
    world.meshRefs = growRefs(world.meshRefs, capacity);
    const previousVisCacheLength = world.visCache.length;
    world.visCache = growRefs(world.visCache, capacity);
    for (let index = previousVisCacheLength; index < capacity; index++) {
      if (!world.visCache[index]) world.visCache[index] = { ...VIS_CACHE_CLEARED };
    }
    world.capacity = capacity;
    diagnostics.capacity = capacity;
    diagnostics.growths++;
  }

  function clearVisCacheEntry(slot) {
    const entry = world.visCache[slot];
    if (entry) Object.assign(entry, VIS_CACHE_CLEARED);
  }

  // Journal and shared-pose writes can span several sim steps per query.
  // Capture the first old pose once, only for hidden, bound movers. Keep
  // this sparse list independent of dirty masks cleared during mesh sync.
  let pendingMotion = { epoch: 1, slots: [] };
  let lastMotion = { epoch: 0, slots: [] };
  function takeEntryMotion() {
    const batch = pendingMotion;
    pendingMotion = lastMotion;
    lastMotion = batch;
    pendingMotion.epoch = batch.epoch + 1;
    pendingMotion.slots.length = 0;
    return batch;
  }

  function cancelEntryMotion(slot) {
    const entry = world.visCache[slot];
    entry.motionEpoch = pendingMotion.epoch;
    entry.motionX = entry.motionZ = NaN;
  }

  function typeCode(name) {
    const normalized = typeof name === 'string' ? name : '';
    const existing = typeCodesByName.get(normalized);
    if (existing !== undefined) return existing;
    const code = typeNames.length;
    if (code > 0xffff) throw new Error('PresentationWorld type table exhausted');
    typeCodesByName.set(normalized, code);
    typeNames.push(normalized);
    return code;
  }

  function addActive(slot) {
    world.activePositions[slot] = activeCount;
    world.activeSlots[activeCount++] = slot;
    diagnostics.active = activeCount;
    diagnostics.highWater = Math.max(diagnostics.highWater, activeCount);
  }

  function removeActive(slot) {
    const position = world.activePositions[slot];
    if (position < 0 || position >= activeCount) return;
    const lastPosition = activeCount - 1;
    const lastSlot = world.activeSlots[lastPosition];
    world.activeSlots[position] = lastSlot;
    world.activePositions[lastSlot] = position;
    world.activePositions[slot] = INVALID_INDEX;
    activeCount = lastPosition;
    diagnostics.active = activeCount;
  }

  function recomputeMaxRadius() {
    let nextMaxRadius = 0;
    for (let index = 0; index < activeCount; index++) {
      nextMaxRadius = Math.max(nextMaxRadius, world.radii[world.activeSlots[index]]);
    }
    maxRadius = nextMaxRadius;
    maxRadiusDirty = false;
    diagnostics.maxRadius = maxRadius;
    diagnostics.maxRadiusRecomputes++;
  }

  function isSpecial(flags) {
    return (flags & (PRESENTATION_FLAGS.FORCE_RENDER | PRESENTATION_FLAGS.NEVER_CULL)) !== 0;
  }

  function setSpecialMembership(slot, enabled) {
    const position = world.specialPositions[slot];
    if (enabled) {
      if (position >= 0) return;
      world.specialPositions[slot] = specialCount;
      world.specialSlots[specialCount++] = slot;
      return;
    }
    if (position < 0 || position >= specialCount) return;
    const lastPosition = specialCount - 1;
    const lastSlot = world.specialSlots[lastPosition];
    world.specialSlots[position] = lastSlot;
    world.specialPositions[lastSlot] = position;
    world.specialPositions[slot] = INVALID_INDEX;
    specialCount = lastPosition;
  }

  function removeFromGrid(slot) {
    const cx = world.cellX[slot];
    const cz = world.cellZ[slot];
    if (cx === INVALID_CELL || cz === INVALID_CELL) return;
    const column = gridColumns.get(cx);
    const previous = world.cellPrev[slot];
    const next = world.cellNext[slot];
    if (previous >= 0) world.cellNext[previous] = next;
    else if (column) {
      if (next >= 0) column.set(cz, next);
      else column.delete(cz);
    }
    if (next >= 0) world.cellPrev[next] = previous;
    if (column && column.size === 0) gridColumns.delete(cx);
    world.cellX[slot] = INVALID_CELL;
    world.cellZ[slot] = INVALID_CELL;
    world.cellPrev[slot] = INVALID_INDEX;
    world.cellNext[slot] = INVALID_INDEX;
  }

  function insertIntoGrid(slot) {
    const cx = clampCellIndex(Math.floor(world.x[slot] / cellSize));
    const cz = clampCellIndex(Math.floor(world.z[slot] / cellSize));
    if (world.cellX[slot] === cx && world.cellZ[slot] === cz) return;
    removeFromGrid(slot);
    let column = gridColumns.get(cx);
    if (!column) {
      column = new Map();
      gridColumns.set(cx, column);
    }
    const head = column.get(cz);
    world.cellX[slot] = cx;
    world.cellZ[slot] = cz;
    world.cellPrev[slot] = INVALID_INDEX;
    world.cellNext[slot] = head === undefined ? INVALID_INDEX : head;
    if (head !== undefined) world.cellPrev[head] = slot;
    column.set(cz, slot);
    diagnostics.spatialMoves++;
  }

  function writePoseScalars(
    slot,
    nextX,
    nextY,
    nextZ,
    nextPrevX,
    nextPrevY,
    nextPrevZ,
    nextRot,
    nextBank,
    nextPitch,
    nextPrevRot,
    nextPrevBank,
    nextPrevPitch,
  ) {
    const changed = world.x[slot] !== nextX || world.y[slot] !== nextY || world.z[slot] !== nextZ
      || world.prevX[slot] !== nextPrevX || world.prevY[slot] !== nextPrevY
      || world.prevZ[slot] !== nextPrevZ || world.rot[slot] !== nextRot
      || world.bank[slot] !== nextBank || world.pitch[slot] !== nextPitch
      || world.prevRot[slot] !== nextPrevRot || world.prevBank[slot] !== nextPrevBank
      || world.prevPitch[slot] !== nextPrevPitch;
    // The benchmark toggle can force writes even when the pose matches.
    if (PRESENTATION_WORLD_UNCHANGED_REFRESH_SKIP && !changed) return false;
    const gridChanged = world.x[slot] !== nextX || world.z[slot] !== nextZ;
    if (gridChanged && world.meshRefs[slot] && !world.visible[slot]) {
      const entry = world.visCache[slot];
      if (entry.motionEpoch !== pendingMotion.epoch) {
        entry.motionEpoch = pendingMotion.epoch;
        entry.motionX = world.x[slot];
        entry.motionZ = world.z[slot];
        pendingMotion.slots.push(slot);
      }
    }
    world.prevX[slot] = nextPrevX;
    world.prevY[slot] = nextPrevY;
    world.prevZ[slot] = nextPrevZ;
    world.x[slot] = nextX;
    world.y[slot] = nextY;
    world.z[slot] = nextZ;
    world.prevRot[slot] = nextPrevRot;
    world.prevBank[slot] = nextPrevBank;
    world.prevPitch[slot] = nextPrevPitch;
    world.rot[slot] = nextRot;
    world.bank[slot] = nextBank;
    world.pitch[slot] = nextPitch;
    if (gridChanged && world.alive[slot]) insertIntoGrid(slot);
    return true;
  }

  function writePoseValues(slot, source) {
    // A source that names its attitude (an entity-built record) writes it; journal transforms
    // leave it to the pose table, which re-asserts every free body's attitude each frame.
    let attitudeChanged = false;
    if (source && source.quat !== undefined) {
      const q = source.quat;
      attitudeChanged = q ? writeAttitude(slot, finite(q.x), finite(q.y), finite(q.z), finite(q.w))
        : writeAttitude(slot, 0, 0, 0, 0);
    }
    const nextX = finite(source && source.x);
    const nextY = finite(source && source.y);
    const nextZ = finite(source && source.z);
    const nextPrevX = Number.isFinite(source && source.prevX) ? source.prevX : nextX;
    const nextPrevY = Number.isFinite(source && source.prevY) ? source.prevY : nextY;
    const nextPrevZ = Number.isFinite(source && source.prevZ) ? source.prevZ : nextZ;
    const nextRot = finite(source && source.rot);
    const nextBank = finite(source && source.bank);
    const nextPitch = finite(source && source.pitch);
    const nextPrevRot = Number.isFinite(source && source.prevRot) ? source.prevRot : nextRot;
    const nextPrevBank = Number.isFinite(source && source.prevBank) ? source.prevBank : nextBank;
    const nextPrevPitch = Number.isFinite(source && source.prevPitch) ? source.prevPitch : nextPitch;
    return writePoseScalars(
      slot,
      nextX,
      nextY,
      nextZ,
      nextPrevX,
      nextPrevY,
      nextPrevZ,
      nextRot,
      nextBank,
      nextPitch,
      nextPrevRot,
      nextPrevBank,
      nextPrevPitch,
    ) || attitudeChanged;
  }

  // A free body's attitude. Returns true when it changed (the packed row and the transform dirty).
  function writeAttitude(slot, qx, qy, qz, qw) {
    const a = world.attitude;
    const o = slot * 4;
    qx = finite(qx); qy = finite(qy); qz = finite(qz); qw = finite(qw);
    if (a[o] === qx && a[o + 1] === qy && a[o + 2] === qz && a[o + 3] === qw) return false;
    a[o] = qx; a[o + 1] = qy; a[o + 2] = qz; a[o + 3] = qw;
    return true;
  }

  function writeEntityAttitude(slot, entity) {
    const q = entity && entity.quat;
    return q ? writeAttitude(slot, finite(q.x), finite(q.y), finite(q.z), finite(q.w))
      : writeAttitude(slot, 0, 0, 0, 0);
  }

  function writeEntityPose(slot, entity) {
    const attitudeChanged = writeEntityAttitude(slot, entity);
    const value = entity && typeof entity === 'object' ? entity : EMPTY_OBJECT;
    const pos = value.pos && typeof value.pos === 'object' ? value.pos : EMPTY_OBJECT;
    const prevPos = value.prevPos && typeof value.prevPos === 'object' ? value.prevPos : pos;
    const nextX = finite(pos.x);
    const nextY = finite(pos.y);
    const nextZ = finite(pos.z);
    const nextPrevX = Number.isFinite(prevPos.x) ? prevPos.x : nextX;
    const nextPrevY = Number.isFinite(prevPos.y) ? prevPos.y : nextY;
    const nextPrevZ = Number.isFinite(prevPos.z) ? prevPos.z : nextZ;
    const nextRot = finite(value.rot);
    const nextBank = finite(value.bank);
    const nextPitch = finite(value.pitch);
    return writePoseScalars(
      slot,
      nextX,
      nextY,
      nextZ,
      nextPrevX,
      nextPrevY,
      nextPrevZ,
      nextRot,
      nextBank,
      nextPitch,
      Number.isFinite(value.prevRot) ? value.prevRot : nextRot,
      Number.isFinite(value.prevBank) ? value.prevBank : nextBank,
      Number.isFinite(value.prevPitch) ? value.prevPitch : nextPitch,
    ) || attitudeChanged;
  }

  function refreshMetadata(slot, entity, visualRadius = null, poseUnchanged = false) {
    if (!entity || typeof entity !== 'object') return false;
    let changed = false;
    const previous = world.entityRefs[slot];
    if (previous !== entity) {
      if (world.meshRefs[slot] && world.boundEntityRefs[slot] !== entity) world.pendingMeshBindings.add(slot);
      // A dormant rock can hand its bound slot directly to the promoted body.
      // Use that body's life on subsequent pose packets, just as a new slot would.
      if (previous?.fieldResident === true && entity.type === 'asteroid' && entity.id === world.entityIds[slot]
          && !world.occupantGenerations[slot] && entity.occupantGeneration > 0) {
        world.occupantGenerations[slot] = entity.occupantGeneration;
        world.nextOccupantGeneration = Math.max(world.nextOccupantGeneration, entity.occupantGeneration + 1);
      }
      world.entityRefs[slot] = entity;
    }
    const nextType = typeCode(entity.type);
    if (world.typeCodes[slot] !== nextType) {
      if (typeNames[world.typeCodes[slot]] === 'asteroid' || typeNames[nextType] === 'asteroid') {
        asteroidDirty = true;
      }
      world.typeCodes[slot] = nextType;
      changed = true;
    }
    const nextFlags = presentationFlags(entity);
    // Preserve pending offscreen motion when this refresh would change nothing.
    if (poseUnchanged && previous === entity && !changed && world.flags[slot] === nextFlags
        && (!Number.isFinite(visualRadius) || world.radii[slot] === Math.max(0, visualRadius))) return false;
    if (nextFlags & PRESENTATION_FLAGS.NO_INTERPOLATION) cancelEntryMotion(slot);
    if (world.flags[slot] !== nextFlags) {
      world.flags[slot] = nextFlags;
      setSpecialMembership(slot, isSpecial(nextFlags));
      changed = true;
    }
    // Only a caller that minted a cull radius may write radii — the apply/record
    // paths pass none, and stomping the bind-stamped visual radius back to
    // entity.radius leaves culled rows under-testing exactVisible (edge pop-in)
    // and churns a VISUAL mark on every apply.
    if (Number.isFinite(visualRadius)) {
      const nextRadius = Math.max(0, visualRadius);
      const previousRadius = world.radii[slot];
      if (previousRadius !== nextRadius) {
        world.radii[slot] = nextRadius;
        if (nextRadius >= maxRadius) {
          maxRadius = nextRadius;
          maxRadiusDirty = false;
          diagnostics.maxRadius = maxRadius;
        } else if (previousRadius === maxRadius) {
          maxRadiusDirty = true;
        }
        changed = true;
      }
    }
    if (changed) markDirtyBits(slot, PRESENTATION_DIRTY.VISUAL);
    return changed;
  }

  function ensureDirtySlotsCapacity(needed) {
    if (needed <= dirtySlots.length) return;
    let cap = dirtySlots.length || 16;
    while (cap < needed) cap <<= 1;
    dirtySlots = growTyped(dirtySlots, Uint32Array, cap);
  }

  function noteDirtySlot(slot) {
    ensureDirtySlotsCapacity(dirtyCount + 1);
    dirtyPositions[slot] = dirtyCount;
    dirtySlots[dirtyCount++] = slot;
  }

  function noteCleanSlot(slot) {
    const position = dirtyPositions[slot];
    if (position < 0 || position >= dirtyCount) {
      dirtyPositions[slot] = INVALID_INDEX;
      return;
    }
    const last = dirtyCount - 1;
    const lastSlot = dirtySlots[last];
    dirtySlots[position] = lastSlot;
    dirtyPositions[lastSlot] = position;
    dirtyPositions[slot] = INVALID_INDEX;
    dirtyCount = last;
  }

  function markDirtyBits(slot, bits) {
    if (!bits) return;
    const prev = world.dirtyMasks[slot];
    const next = prev | bits;
    if (prev === next) return;
    if (prev === 0) noteDirtySlot(slot);
    world.dirtyMasks[slot] = next;
  }

  function writeDirtyMask(slot, next) {
    const prev = world.dirtyMasks[slot];
    if (prev === next) return;
    if (prev === 0 && next !== 0) noteDirtySlot(slot);
    else if (prev !== 0 && next === 0) noteCleanSlot(slot);
    world.dirtyMasks[slot] = next;
  }

  function slotForHandle(handle) {
    if (!handle || !Number.isInteger(handle.slot)) return INVALID_INDEX;
    const slot = handle.slot;
    if (slot < 0 || slot >= world.capacity || world.alive[slot] !== 1
      || world.slotGenerations[slot] !== handle.generation
      || world.entityIds[slot] !== handle.entityId
      || world.sourceGenerations[slot] !== handle.sourceGeneration) {
      diagnostics.staleHandleRejects++;
      return INVALID_INDEX;
    }
    return slot;
  }

  function allocateRecord(record, entity = null) {
    ensureAlive();
    const entityId = sourceEntityId(record);
    if (entityId === 0) throw new TypeError('PresentationWorld allocation requires a positive entity ID');
    if (byId.has(entityId)) {
      diagnostics.duplicateIdRejects++;
      throw new Error(`PresentationWorld entity ${entityId} is already active`);
    }

    const slot = freeCount > 0 ? world.freeSlots[--freeCount] : nextSlot++;
    ensureCapacity(slot + 1);
    // Slot (re)use: the retained entry starts cleared for the new occupant.
    clearVisCacheEntry(slot);
    world.alive[slot] = 1;
    world.visible[slot] = 0;
    world.slotGenerations[slot] = nextGeneration(world.slotGenerations[slot]);
    world.sourceGenerations[slot] = sourceGeneration(record);
    world.spawnSequences[slot] = record.sequence || 0;
    world.occupantGenerations[slot] = entity?.occupantGeneration || 0;
    // Worker snapshots mirror the token on the entity but do not carry the
    // allocator cursor. Advance it on publication, independently of mesh builds.
    world.nextOccupantGeneration = Math.max(world.nextOccupantGeneration, world.occupantGenerations[slot] + 1);
    world.revisions[slot] = sourceRevision(record);
    world.visualRevisions[slot] = Number.isSafeInteger(record && record.visualRevision)
      ? record.visualRevision >>> 0
      : 0;
    world.entityIds[slot] = entityId;
    world.poseOffsets[slot] = 0;
    world.typeCodes[slot] = typeCode(record && record.entityType || entity && entity.type);
    world.flags[slot] = PRESENTATION_FLAGS.NONE;
    world.doomed[slot] = 0;
    writeDirtyMask(slot, PRESENTATION_DIRTY.ALL);
    // refreshMetadata only writes radii for a caller-minted visual radius now, so the
    // alloc path seeds entity.radius directly — with the same maxRadius bookkeeping
    // the minted-write path performs (a new row can only raise the bound).
    const allocRadius = Math.max(0, Number(entity && entity.radius) || 0);
    const allocPrevRadius = world.radii[slot];
    world.radii[slot] = allocRadius;
    if (allocRadius >= maxRadius) {
      maxRadius = allocRadius;
      maxRadiusDirty = false;
      diagnostics.maxRadius = maxRadius;
    } else if (allocPrevRadius === maxRadius) {
      maxRadiusDirty = true;
    }
    world.entityRefs[slot] = entity;
    world.boundEntityRefs[slot] = null;
    world.meshRefs[slot] = null;
    world.cellX[slot] = INVALID_CELL;
    world.cellZ[slot] = INVALID_CELL;
    world.cellPrev[slot] = INVALID_INDEX;
    world.cellNext[slot] = INVALID_INDEX;
    world.activePositions[slot] = INVALID_INDEX;
    world.specialPositions[slot] = INVALID_INDEX;
    writePoseValues(slot, record);
    refreshMetadata(slot, entity);
    addActive(slot);
    insertIntoGrid(slot);
    byId.set(entityId, slot);
    world.allocatedAt[slot] = ++diagnostics.allocations;
    world.pendingMeshBindings.add(slot);
    diagnostics.free = freeCount;
    if (typeNames[world.typeCodes[slot]] === 'asteroid') asteroidDirty = true;
    return handleForSlot(slot);
  }

  function allocateEntity(entity, generation = 0) {
    if (!entity || entity.alive === false) return null;
    const pos = entity.pos || EMPTY_OBJECT;
    const prevPos = entity.prevPos || pos;
    return allocateRecord({
      entityId: entity.id,
      generation,
      revision: 0,
      entityType: entity.type,
      x: pos.x,
      y: pos.y,
      z: pos.z,
      prevX: prevPos.x,
      prevY: prevPos.y,
      prevZ: prevPos.z,
      rot: entity.rot,
      bank: entity.bank,
      pitch: entity.pitch,
      prevRot: entity.prevRot,
      prevBank: entity.prevBank,
      prevPitch: entity.prevPitch,
      quat: entity.quat || null,
      visualRevision: entity.presentationVisualRevision,
    }, entity);
  }

  function handleForSlot(slot, target = null) {
    if (slot < 0 || slot >= world.capacity || world.alive[slot] !== 1) return null;
    const handle = target || {};
    handle.slot = slot;
    handle.generation = world.slotGenerations[slot];
    handle.entityId = world.entityIds[slot];
    handle.sourceGeneration = world.sourceGenerations[slot];
    return handle;
  }

  function handleForEntityId(entityId, target = null) {
    const slot = byId.get(entityId);
    return slot === undefined ? null : handleForSlot(slot, target);
  }

  function retireSlot(slot) {
    world.attitude.fill(0, slot * 4, slot * 4 + 4);
    const entityId = world.entityIds[slot];
    const wasAsteroid = typeNames[world.typeCodes[slot]] === 'asteroid';
    const retiredRadius = world.radii[slot];
    removeFromGrid(slot);
    setSpecialMembership(slot, false);
    removeActive(slot);
    if (maxRadius > 0 && retiredRadius === maxRadius) maxRadiusDirty = true;
    if (world.meshRefs[slot]) boundCount = Math.max(0, boundCount - 1);
    world.pendingMeshBindings.delete(slot);
    world.alive[slot] = 0;
    clearVisCacheEntry(slot);
    world.visible[slot] = 0;
    world.doomed[slot] = 0;
    writeDirtyMask(slot, PRESENTATION_DIRTY.NONE);
    world.entityRefs[slot] = null;
    world.boundEntityRefs[slot] = null;
    world.meshRefs[slot] = null;
    byId.delete(entityId);
    world.freeSlots[freeCount++] = slot;
    diagnostics.bound = boundCount;
    diagnostics.free = freeCount;
    diagnostics.retirements++;
    if (wasAsteroid) asteroidDirty = true;
  }

  function retire(entityId, generation = null) {
    ensureAlive();
    const slot = byId.get(entityId);
    if (slot === undefined) return false;
    if (generation !== null && world.sourceGenerations[slot] !== (generation >>> 0)) return false;
    retireSlot(slot);
    return true;
  }

  function assertRecordSlot(record) {
    const slot = byId.get(sourceEntityId(record));
    if (slot === undefined || world.alive[slot] !== 1
      || world.sourceGenerations[slot] !== sourceGeneration(record)) {
      throw new Error(`PresentationWorld record identity mismatch for entity ${sourceEntityId(record)}`);
    }
    const revision = sourceRevision(record);
    if (revision < world.revisions[slot]) {
      throw new Error(`PresentationWorld record revision moved backwards for entity ${sourceEntityId(record)}`);
    }
    return slot;
  }

  function applyTransform(record, entity = null) {
    ensureAlive();
    const slot = assertRecordSlot(record);
    const changed = writePoseValues(slot, record);
    refreshMetadata(slot, entity);
    world.revisions[slot] = sourceRevision(record);
    world.visualRevisions[slot] = Number.isSafeInteger(record && record.visualRevision)
      ? record.visualRevision >>> 0
      : world.visualRevisions[slot];
    if (changed) {
      markDirtyBits(slot, PRESENTATION_DIRTY.TRANSFORM);
      if (typeNames[world.typeCodes[slot]] === 'asteroid') asteroidDirty = true;
    }
    return slot;
  }

  function writeSharedPose(slot, x, y, z, rot, bank, pitch, qx = 0, qy = 0, qz = 0, qw = 0) {
    const turned = writeAttitude(slot, qx, qy, qz, qw);
    // A quaternion can turn in place. Keep sampling that pair and write
    // the final orientation once when consecutive endpoints agree again.
    const entry = world.visCache[slot];
    const lastTurn = entry.turning;
    entry.turning = turned;
    const changed = writePoseScalars(slot, x, y, z, world.x[slot], world.y[slot], world.z[slot],
      rot, bank, pitch, world.rot[slot], world.bank[slot], world.pitch[slot]) || turned || lastTurn;
    if (changed) {
      markDirtyBits(slot, PRESENTATION_DIRTY.TRANSFORM);
      if (typeNames[world.typeCodes[slot]] === 'asteroid') asteroidDirty = true;
    }
    return changed;
  }

  // One binding per local slot. RTB2 membership identifies the *ordered*
  // roster. Its offsets survive pose-only ticks, but not local slot reuse,
  // a different worker or an epoch change. No second retirement walk.
  let poseOwner, poseEpoch, poseMembership, poseAllocations;
  function applySharedPoseTable(snapshot, retireMissing = true, owner = null) {
    const { rows, count, overflow, journalEnd, omittedCount = 0, stride = POSE_ROW_STRIDE } = snapshot;
    const retire = retireMissing && !overflow;
    const offset = world.poseOffsets;
    if (!owner || !Number.isSafeInteger(snapshot.membership) || omittedCount
      || poseOwner !== owner || poseEpoch !== snapshot.epoch || poseMembership !== snapshot.membership
      || poseAllocations !== diagnostics.allocations) {
      offset.fill(0, 0, nextSlot);
      for (let i = 0, o = 0; i < count; i++, o += stride) {
        const slot = byId.get(rows[o + POSE_ROW.ID]);
        if (slot !== undefined) offset[slot] = o + 1;
      }
      // Legacy omissions contain just ID and occupant. They prove coverage,
      // never a transform. Negative offsets distinguish them from full rows.
      for (let i = 0, o = count * stride; i < omittedCount; i++, o += POSE_OMITTED_STRIDE) {
        const slot = byId.get(rows[o]);
        if (slot !== undefined) offset[slot] = -o - 1;
      }
      poseOwner = omittedCount ? null : owner;
      poseEpoch = snapshot.epoch;
      poseMembership = snapshot.membership;
      poseAllocations = diagnostics.allocations;
    }

    let applied = 0, hidden = 0;
    for (let s = 0; s < activeCount; s++) {
      const slot = world.activeSlots[s];
      const cell = offset[slot];
      const occupantGen = world.occupantGenerations[slot];
      if (cell > 0) {
        const o = cell - 1;
        const generation = rows[o + POSE_ROW.GENERATION] >>> 0;
        const occupant = rows[o + POSE_ROW.OCCUPANT];
        const sourceGen = world.sourceGenerations[slot];
        const exact = occupant > 0 && occupantGen > 0;
        // Journal rebuilds remint source generations. Exact life wins.
        const matches = exact ? occupant === occupantGen
          : generation === sourceGen || (sourceGen === 0 && occupantGen === occupant);
        if (matches && writeSharedPose(slot, rows[o + POSE_ROW.X], rows[o + POSE_ROW.Y],
          rows[o + POSE_ROW.Z], rows[o + POSE_ROW.ROT], rows[o + POSE_ROW.BANK], rows[o + POSE_ROW.PITCH],
          rows[o + POSE_ROW.QX], rows[o + POSE_ROW.QY], rows[o + POSE_ROW.QZ], rows[o + POSE_ROW.QW])) applied++;
        if (exact ? occupant <= occupantGen : generation <= sourceGen) continue;
      } else if (cell < 0 && !(occupantGen > 0 && rows[-cell] > occupantGen)) continue;
      if (!retire || world.doomed[slot] === 1) continue;
      const entity = world.entityRefs[slot];
      // The worker's first mobile pose can beat the field removal to the renderer.
      // Until the field hands off this ID it owns the already-drawn static body.
      if (entity?.fieldResident === true && entity.alive !== false && entity.liveEntityId == null) continue;
      if (cell === 0) {
        // Adventure dressing is published by its own table. The live pose
        // roster can omit those rows even when it covers their spawn sequence.
        if (entity?.dressingResident === true && entity.alive !== false) continue;
        // A structural spawn can reach the renderer ahead of the pose feed. Absence is
        // only evidence for lives already covered by this complete roster.
        const spawnSequence = world.spawnSequences[slot];
        if (!(spawnSequence > 0 && spawnSequence <= journalEnd)) continue;
      }
      world.doomed[slot] = 1;
      world.visible[slot] = 0;
      markDirtyBits(slot, PRESENTATION_DIRTY.VISIBILITY);
      hidden++;
    }
    if (hidden) diagnostics.tableRetiredHidden = (diagnostics.tableRetiredHidden | 0) + hidden;
    return applied;
  }

  function applyVisual(record, entity = null) {
    const slot = applyTransform(record, entity);
    world.visualRevisions[slot] = Number.isSafeInteger(record && record.visualRevision)
      ? record.visualRevision >>> 0
      : world.visualRevisions[slot];
    markDirtyBits(slot, PRESENTATION_DIRTY.VISUAL);
    return slot;
  }

  // A transport rebuild gives every SPAWN a new journal generation, even when
  // the authoritative body is the same. Keep its local pose identity only when
  // the original occupant token and live facade both still agree.
  function canRetainOccupant(entity) {
    const slot = byId.get(entity?.id);
    const life = entity?.occupantGeneration;
    return slot !== undefined && entity.alive !== false && Number.isSafeInteger(life) && life > 0
      && world.entityRefs[slot] === entity && world.occupantGenerations[slot] === life;
  }

  function rebuildRecord(record, entity) {
    const slot = byId.get(sourceEntityId(record));
    if (slot !== undefined && canRetainOccupant(entity)) {
      world.sourceGenerations[slot] = sourceGeneration(record);
      world.spawnSequences[slot] = record.sequence || 0;
      world.revisions[slot] = 0;
      world.visualRevisions[slot] = 0;
      applyVisual(record, entity);
      world.pendingMeshBindings.add(slot);
      return handleForSlot(slot);
    }
    // If this ID was present, reallocate its own slot so the next generation
    // cannot match that ID's older pose by accident in a different slot.
    if (slot !== undefined) retireSlot(slot);
    return allocateRecord(record, entity);
  }

  function retireUnpublishedRecords(publishedIds) {
    for (const [entityId, slot] of byId) {
      if (!publishedIds.has(entityId)) retireSlot(slot);
    }
  }

  function bindMesh(handle, mesh, entity = null, visualRadius = null) {
    ensureAlive();
    const slot = slotForHandle(handle);
    if (slot < 0 || !mesh) return false;
    const boundEntity = entity || world.entityRefs[slot] || null;
    if (world.meshRefs[slot] !== mesh || world.boundEntityRefs[slot] !== boundEntity) {
      if (!world.meshRefs[slot]) boundCount++;
      world.meshRefs[slot] = mesh;
      // A feed refresh can replace the current row while the mesh still has
      // its previous owner. An explicit bind also transfers a retained mesh.
      world.boundEntityRefs[slot] = boundEntity;
      cancelEntryMotion(slot);
      markDirtyBits(slot, PRESENTATION_DIRTY.BINDING | PRESENTATION_DIRTY.TRANSFORM
        | PRESENTATION_DIRTY.VISIBILITY);
      diagnostics.bound = boundCount;
    }
    if (world.doomed && world.doomed[slot] === 1) {
      // A bound mesh is the freshest liveness evidence on a live row — bind
      // clears the tombstone the way the feed stamps do, and the VISIBILITY
      // mark re-admits the row on the next query.
      world.doomed[slot] = 0;
      markDirtyBits(slot, PRESENTATION_DIRTY.VISIBILITY);
    }
    refreshMetadata(slot, entity, visualRadius);
    world.pendingMeshBindings.delete(slot);
    return true;
  }

  function unbindMesh(source, mesh = null) {
    ensureAlive();
    const slot = typeof source === 'object' ? slotForHandle(source) : byId.get(source);
    if (slot === undefined || slot < 0 || !world.meshRefs[slot]
      || mesh && world.meshRefs[slot] !== mesh) return false;
    world.meshRefs[slot] = null;
    world.boundEntityRefs[slot] = null;
    world.visible[slot] = 0;
    world.doomed[slot] = 0;
    markDirtyBits(slot, PRESENTATION_DIRTY.BINDING | PRESENTATION_DIRTY.VISIBILITY);
    boundCount = Math.max(0, boundCount - 1);
    diagnostics.bound = boundCount;
    return true;
  }

  function refreshVisibleEntity(slot, entity, visualRadius = null, reader = null) {
    if (slot < 0 || slot >= world.capacity || world.alive[slot] !== 1 || !entity) return false;
    // The table already placed this life in the culling grid. A late
    // facade must not overwrite that pair or run a second pose comparison.
    if (reader && reader === poseOwner && world.poseOffsets[slot] > 0 && world.entityRefs[slot] === entity) {
      return refreshMetadata(slot, entity, visualRadius);
    }
    // writePoseScalars and writeAttitude already compare before storing. A
    // separate preflight would resolve every moving transform and flag twice.
    const changed = writeEntityPose(slot, entity);
    refreshMetadata(slot, entity, visualRadius, !changed);
    if (changed) {
      markDirtyBits(slot, PRESENTATION_DIRTY.TRANSFORM);
      if (typeNames[world.typeCodes[slot]] === 'asteroid') asteroidDirty = true;
    }
    return changed;
  }

  function clear() {
    ensureAlive();
    maxRadius = 0;
    world.nextOccupantGeneration = 1;
    while (activeCount > 0) retireSlot(world.activeSlots[activeCount - 1]);
    gridColumns.clear();
    specialCount = 0;
    boundCount = 0;
    maxRadius = 0;
    maxRadiusDirty = false;
    asteroidDirty = true;
    diagnostics.active = 0;
    diagnostics.bound = 0;
    diagnostics.free = freeCount;
    diagnostics.maxRadius = 0;
    return true;
  }

  // Stepped twin — identical teardown, paced across presents. Capture the
  // exact row identity: an ID can be destroyed and reused while this walk is
  // suspended, so retiring by ID alone could kill the replacement occupant.
  function* clearSteps(sliceEvery = 256) {
    ensureAlive();
    const pendingRows = new Array(activeCount);
    for (let index = 0; index < activeCount; index++) {
      const slot = world.activeSlots[index];
      pendingRows[index] = {
        slot,
        entityId: world.entityIds[slot],
        generation: world.slotGenerations[slot],
      };
    }
    const every = Math.max(1, Math.floor(Number(sliceEvery) || 1));
    for (let index = 0; index < pendingRows.length; index++) {
      const { slot, entityId, generation } = pendingRows[index];
      if (world.alive[slot] === 1
          && world.slotGenerations[slot] === generation
          && world.entityIds[slot] === entityId
          && byId.get(entityId) === slot) {
        retireSlot(slot);
      }
      if (((index + 1) % every) === 0) yield;
    }
    if (activeCount === 0) {
      gridColumns.clear();
      specialCount = 0;
      boundCount = 0;
      maxRadius = 0;
      maxRadiusDirty = false;
      diagnostics.active = 0;
      diagnostics.bound = 0;
      diagnostics.maxRadius = 0;
    } else {
      // Rows minted while the clear was parked are outside its snapshot and retain their
      // grid/special/binding memberships. Recompute only the lazily-maintained radius bound.
      if (maxRadiusDirty) recomputeMaxRadius();
      diagnostics.active = activeCount;
      diagnostics.bound = boundCount;
      diagnostics.maxRadius = maxRadius;
    }
    asteroidDirty = true;
    diagnostics.free = freeCount;
    return true;
  }

  function rebuildFromEntities(entities, generationForEntity = null) {
    ensureAlive();
    if (!Array.isArray(entities)) throw new TypeError('PresentationWorld rebuild requires an entity array');
    clear();
    for (const entity of entities) {
      if (!entity || entity.alive === false) continue;
      const entityId = sourceEntityId(entity);
      if (entityId !== 0 && byId.has(entityId)) {
        diagnostics.duplicateIdRejects++;
        continue;
      }
      const generation = typeof generationForEntity === 'function'
        ? generationForEntity(entity)
        : 0;
      allocateEntity(entity, generation);
    }
    diagnostics.rebuilds++;
    return true;
  }

  // Diff-apply twin of rebuildFromEntities: the clear+realloc per call used to
  // retire every slot, re-mark every row DIRTY.ALL, and drop every mesh
  // binding — during a suspended stepped journal rebuild that whole-set churn
  // re-ran on every tick-advanced present. Retained ids keep their slot,
  // binding, and visible state and pay only compare-then-write (dirty marks
  // land where pose/metadata actually moved); absent ids retire; new ids
  // allocate. Bookkeeping stamps exactly what a fresh alloc would mint.
  function updateFromEntities(entities, generationForEntity = null, options = null) {
    return updateFromEntitiesSteps(entities, generationForEntity, options, Infinity).next().value;
  }

  function hideSlot(slot) {
    world.doomed[slot] = 1;
    if (world.visible[slot] === 1) {
      world.visible[slot] = 0;
      markDirtyBits(slot, PRESENTATION_DIRTY.VISIBILITY);
    }
  }

  function hideMissing(id, seq, protectBound) {
    const slot = byId.get(id);
    if (slot === undefined || !world.alive[slot] || world.lastSeenSeq[slot] === seq || world.doomed[slot]) return;
    const resident = world.entityRefs[slot];
    if (protectBound && resident && resident === world.boundEntityRefs[slot] && resident.alive !== false) return;
    hideSlot(slot);
  }

  // Row writes are atomic. During a partial publication, hide a departed body
  // before yielding, but keep any live row the producer hasn't reached yet.
  function* updateFromEntitiesSteps(entities, generationForEntity = null, options = null, yieldEvery = 256) {
    ensureAlive();
    if (!Array.isArray(entities)) throw new TypeError('PresentationWorld update requires an entity array');
    const retireSuppressed = options && options.retire === false;
    updateSeq = (updateSeq + 1) >>> 0;
    if (updateSeq === 0) {
      updateSeq = 1;
      world.lastSeenSeq.fill(0);
    }
    const seq = updateSeq;
    const every = Math.max(1, Math.floor(Number(yieldEvery) || 1));
    const paced = every !== Infinity;
    let remaining = every, seen = 0;
    let skippedIds = null;
    if (retireSuppressed && options.hiddenIds) {
      for (const id of options.hiddenIds) hideMissing(id, seq, true);
    }
    if (retireSuppressed && paced) {
      // Extend the mint-time doom to the classes the deferred sweeps would doom
      // anyway: a parked apply otherwise leaves dead residents and
      // _noMesh/projectile-ineligible rows drawing at their last pose for the
      // whole suspension span. Dead residents still retire in the deferred
      // sweep — only the tombstone lands eagerly.
      for (let s = 0; s < activeCount; s++) {
        const slot = world.activeSlots[s];
        const resident = world.entityRefs[slot];
        if (!resident || world.doomed[slot] === 1) continue;
        if (resident.alive === false
            || resident._noMesh === true
            || (resident.type === 'projectile' && projectileSkipsVisualFactoryMesh(resident))) {
          hideSlot(slot);
        }
      }
    }
    for (const entity of entities) {
      if (paced && --remaining === 0) { remaining = every; yield; }
      if (!entity || entity.alive === false) continue;
      const entityId = sourceEntityId(entity);
      if (entityId === 0) continue;
      if (entity._noMesh === true
          || (entity.type === 'projectile' && projectileSkipsVisualFactoryMesh(entity))) {
        if (retireSuppressed && byId.get(entityId) !== undefined) {
          (skippedIds || (skippedIds = [])).push(entityId);
        }
        continue;
      }
      const generation = typeof generationForEntity === 'function'
        ? generationForEntity(entity)
        : 0;
      const slot = byId.get(entityId);
      if (slot !== undefined && world.lastSeenSeq[slot] === seq) {
        diagnostics.duplicateIdRejects++;
        continue;
      }
      if (slot === undefined || world.alive[slot] !== 1) {
        // Growth can replace every column, including the sequence stamps.
        // Count births too so an append-only feed needs no absence sweep.
        const handle = allocateEntity(entity, generation);
        if (handle) { world.lastSeenSeq[handle.slot] = seq; seen++; }
        continue;
      }
      world.lastSeenSeq[slot] = seq;
      if (world.doomed[slot] === 1) {
        world.doomed[slot] = 0;
        if (!world.meshRefs[slot]) world.pendingMeshBindings.add(slot);
        if (world.visible[slot] === 0) markDirtyBits(slot, PRESENTATION_DIRTY.VISIBILITY);
      }
      seen += 1;
      const previousVisual = world.visualRevisions[slot];
      refreshVisibleEntity(slot, entity);
      world.sourceGenerations[slot] = generation >>> 0;
      world.revisions[slot] = 0;
      const nextVisual = Number.isSafeInteger(entity.presentationVisualRevision)
        ? entity.presentationVisualRevision >>> 0 : 0;
      world.visualRevisions[slot] = nextVisual;
      if (nextVisual !== previousVisual) {
        markDirtyBits(slot, PRESENTATION_DIRTY.VISUAL);
      }
    }
    if (retireSuppressed) {
      // A parked pass can receive new suppression ids while it sleeps.
      if (paced && options.hiddenIds) {
        for (const id of options.hiddenIds) {
          if (paced && --remaining === 0) { remaining = every; yield; }
          hideMissing(id, seq, true);
        }
      }
      if (skippedIds) {
        for (const id of skippedIds) {
          if (paced && --remaining === 0) { remaining = every; yield; }
          hideMissing(id, seq, false);
        }
      }
    }
    if (retireSuppressed) {
      const deadResidents = [];
      for (let s = 0; s < activeCount; s++) {
        if (paced && --remaining === 0) { remaining = every; yield; }
        const slot = world.activeSlots[s];
        if (world.lastSeenSeq[slot] === seq) continue;
        const resident = world.entityRefs[slot];
        if (!resident) continue;
        if (resident.alive === false) {
          // Retire precedes the doom skip — an eagerly-minted tombstone must not
          // shield the dead resident's slot from being freed.
          if (byId.get(world.entityIds[slot]) === slot) {
            deadResidents.push({ slot, gen: world.slotGenerations[slot], resident });
          }
          continue;
        }
        if (world.doomed[slot] === 1) continue;
        if (resident._noMesh === true
            || (resident.type === 'projectile' && projectileSkipsVisualFactoryMesh(resident))) {
          hideSlot(slot);
        }
      }
      // The collect swept under pacing; the retire burst it built must not run
      // atomic — hundreds of retireSlots inside one presented frame is the
      // hitch this generator exists to amortize. retireSlot is row-atomic, so
      // a mid-burst park leaves a consistent world.
      for (const { slot, gen, resident } of deadResidents) {
        if (paced && --remaining === 0) { remaining = every; yield; }
        // The burst is a suspension-window snapshot: a destroy+spawn pair may
        // have recycled the slot while this generator parked. Re-validate the
        // row is still the dead resident that was minted before retiring it.
        if (world.alive[slot] !== 1 || world.slotGenerations[slot] !== gen
            || world.entityRefs[slot] !== resident || resident.alive !== false) continue;
        retireSlot(slot);
      }
    }
    if (!retireSuppressed && seen !== byId.size) {
      const absent = [];
      for (let s = 0; s < activeCount; s++) {
        if (paced && --remaining === 0) { remaining = every; yield; }
        const slot = world.activeSlots[s];
        if (world.alive[slot] === 1 && world.lastSeenSeq[slot] !== seq
            && byId.get(world.entityIds[slot]) === slot) {
          absent.push(slot, world.slotGenerations[slot], world.sourceGenerations[slot]);
        }
      }
      // Same pacing the dead-resident burst got: a large absent set retires
      // rows one-by-one, so the burst must not run atomic at generator end.
      for (let i = 0; i < absent.length; i += 3) {
        if (paced && --remaining === 0) { remaining = every; yield; }
        // Same generation contract the journal DESTROY path uses: a same-id
        // resurrection minted while this burst parked must not be retired.
        const slot = absent[i];
        if (world.alive[slot] && world.slotGenerations[slot] === absent[i + 1]
            && world.sourceGenerations[slot] === absent[i + 2]) retireSlot(slot);
      }
    }
    diagnostics.rebuilds++;
    return true;
  }

  function collectColumnBounds(column, minCellZ, maxCellZ, target) {
    const span = maxCellZ - minCellZ + 1;
    if (span > column.size * 2) {
      for (const [cz, head] of column) {
        if (cz < minCellZ || cz > maxCellZ) continue;
        collectCellChain(head, target);
      }
      return;
    }
    for (let cz = minCellZ; cz <= maxCellZ; cz++) {
      const head = column.get(cz);
      if (head === undefined) continue;
      collectCellChain(head, target);
    }
  }

  // A legal chain never exceeds the slot capacity. The guard converts a corrupted chain (a cycle
  // would otherwise push until the target array overflows the VM limit, stalling the frame for
  // seconds) into a bounded walk plus a diagnostics count that gates can assert on.
  function collectCellChain(head, target) {
    let guard = world.capacity;
    for (let slot = head; slot >= 0; slot = world.cellNext[slot]) {
      if (--guard < 0) {
        diagnostics.chainGuardTrips++;
        return;
      }
      target.push(slot);
    }
  }

  function collectSpatialBounds(minX, maxX, minZ, maxZ, target) {
    if (!Array.isArray(target)) throw new TypeError('PresentationWorld candidate target must be an array');
    const minCellX = clampCellIndex(Math.floor(finite(minX) / cellSize));
    const maxCellX = clampCellIndex(Math.floor(finite(maxX) / cellSize));
    const minCellZ = clampCellIndex(Math.floor(finite(minZ) / cellSize));
    const maxCellZ = clampCellIndex(Math.floor(finite(maxZ) / cellSize));
    const span = maxCellX - minCellX + 1;
    if (span > gridColumns.size * 2) {
      for (const [cx, column] of gridColumns) {
        if (cx < minCellX || cx > maxCellX) continue;
        collectColumnBounds(column, minCellZ, maxCellZ, target);
      }
    } else {
      for (let cx = minCellX; cx <= maxCellX; cx++) {
        const column = gridColumns.get(cx);
        if (column) collectColumnBounds(column, minCellZ, maxCellZ, target);
      }
    }
    return target;
  }

  function collectSpecialSlots(target) {
    if (!Array.isArray(target)) throw new TypeError('PresentationWorld special target must be an array');
    for (let index = 0; index < specialCount; index++) target.push(world.specialSlots[index]);
    return target;
  }

  function setVisibility(slot, generation, value) {
    if (slot < 0 || slot >= world.capacity || world.alive[slot] !== 1
      || world.slotGenerations[slot] !== generation) return false;
    const next = value ? 1 : 0;
    if (world.visible[slot] !== next) {
      world.visible[slot] = next;
      markDirtyBits(slot, PRESENTATION_DIRTY.VISIBILITY);
    }
    return true;
  }

  function poseHasDelta(slot) {
    return world.prevX[slot] !== world.x[slot] || world.prevY[slot] !== world.y[slot]
      || world.prevZ[slot] !== world.z[slot] || world.prevRot[slot] !== world.rot[slot]
      || world.prevBank[slot] !== world.bank[slot] || world.prevPitch[slot] !== world.pitch[slot]
      || world.visCache[slot].turning;
  }

  function clearDirty(slot, mask = PRESENTATION_DIRTY.ALL) {
    if (slot < 0 || slot >= world.capacity || world.alive[slot] !== 1) return false;
    writeDirtyMask(slot, world.dirtyMasks[slot] & ~mask);
    return true;
  }

  function isType(slot, name) {
    return slot >= 0 && slot < world.capacity && typeNames[world.typeCodes[slot]] === name;
  }

  function consumeAsteroidDirty() {
    const value = asteroidDirty;
    asteroidDirty = false;
    return value;
  }

  function dispose() {
    if (disposed) return false;
    clear();
    disposed = true;
    return true;
  }

  ensureCapacity(initialCapacity);

  Object.defineProperty(world, 'dirtyCount', {
    get() { return dirtyCount; },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(world, 'dirtySlots', {
    get() { return dirtySlots; },
    enumerable: true,
    configurable: true,
  });

  return Object.assign(world, {
    allocateRecord,
    allocateEntity,
    retire,
    applyTransform,
    applyVisual,
    applySharedPoseTable,
    canRetainOccupant,
    rebuildRecord,
    retireUnpublishedRecords,
    bindMesh,
    unbindMesh,
    refreshVisibleEntity,
    handleForEntityId,
    handleForSlot,
    slotForHandle,
    getSlotForEntityId: (entityId) => byId.get(entityId) ?? INVALID_INDEX,
    liveSlotValues: () => byId.values(),
    isHandleValid: (handle) => slotForHandle(handle) >= 0,
    collectSpatialBounds,
    collectSpecialSlots,
    takeEntryMotion,
    setVisibility,
    poseHasDelta,
    clearDirty,
    isType,
    consumeAsteroidDirty,
    rebuildFromEntities,
    updateFromEntities,
    updateFromEntitiesSteps,
    clear,
    clearSteps,
    dispose,
    getTypeName: (slot) => typeNames[world.typeCodes[slot]] || '',
    getDiagnostics: () => diagnostics,
  });
}
