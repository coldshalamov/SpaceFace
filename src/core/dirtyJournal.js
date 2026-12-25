// Per-tick dirty bits for TABLE systems. Entity objects stay authoritative;
// systems that can skip a still body read this journal instead of the fat list.
// Generation skip: stale slots are ignored without clearing the whole bit array.
// Occupant skip: a recycled numeric id's new occupant replaces, not inherits, the bits.

export const DIRTY_JOURNAL_SCHEMA = 'spaceface.dirtyJournal.v2';

export const DIRTY = Object.freeze({
  MEMBERSHIP: 1 << 0,
  POSE: 1 << 1,
  COMBAT: 1 << 2,
  CARGO: 1 << 3,
});

function numericId(id) {
  const n = typeof id === 'number' ? id : Number(id);
  return Number.isInteger(n) && n >= 0 ? n : -1;
}

function growColumns(journal, minId) {
  const need = minId + 1;
  let next = journal.capacity || 0;
  // ensureDirtyJournal validated the two main columns. Only allocate or
  // repair on a capacity miss or an older journal without occupant stamps.
  if (need <= next && journal.entityGen.length >= next && journal.entityBits.length >= next
      && journal.entityOcc instanceof Uint32Array && journal.entityOcc.length >= next) return;
  if (need > next) {
    next = Math.max(64, next || 64);
    while (next < need) next *= 2;
  }
  // A journal copied or restored without entityOcc is repaired in place, never discarded:
  // marks already recorded in entityGen/entityBits this tick stay valid.
  const sized = (arr) => {
    if (arr instanceof Uint32Array && arr.length >= next) return arr;
    const out = new Uint32Array(next);
    if (arr instanceof Uint32Array) out.set(arr);
    return out;
  };
  journal.entityGen = sized(journal.entityGen);
  journal.entityBits = sized(journal.entityBits);
  journal.entityOcc = sized(journal.entityOcc);
  journal.capacity = next;
}

function growPacked(journal, need) {
  if (need <= journal.packedCapacity) return;
  let next = Math.max(32, journal.packedCapacity || 32);
  while (next < need) next *= 2;
  const ids = new Uint32Array(next);
  if (journal.ids) ids.set(journal.ids.subarray(0, journal.count));
  journal.ids = ids;
  journal.packedCapacity = next;
}

function createJournal() {
  return {
    schema: DIRTY_JOURNAL_SCHEMA,
    tick: -1,
    generation: 1,
    capacity: 0,
    packedCapacity: 0,
    count: 0,
    entityGen: new Uint32Array(0),
    entityBits: new Uint32Array(0),
    entityOcc: new Uint32Array(0),
    ids: new Uint32Array(0),
  };
}

export function ensureDirtyJournal(state) {
  if (!state || typeof state !== 'object') return null;
  let journal = state.dirtyJournal;
  if (journal && journal.schema === DIRTY_JOURNAL_SCHEMA
    && journal.entityBits instanceof Uint32Array
    && journal.entityGen instanceof Uint32Array
    && journal.ids instanceof Uint32Array) {
    return journal;
  }
  journal = createJournal();
  state.dirtyJournal = journal;
  return journal;
}

export function beginDirtyTick(state, tick) {
  const journal = ensureDirtyJournal(state);
  if (!journal) return null;
  // Validate restored columns once before the mover snapshot's batch of pose marks.
  growColumns(journal, -1);
  const t = tick | 0;
  if (journal.tick !== t) {
    journal.tick = t;
    let generation = (journal.generation + 1) >>> 0;
    if (generation === 0) generation = 1;
    journal.generation = generation;
    journal.count = 0;
  }
  return journal;
}

// The occupant token stamped on the body at spawn (entity.js stampOccupantGeneration), read
// without importing entity.js. Numeric ids recycle through freeIds: within one tick a new
// occupant reusing a dead predecessor's id must not inherit its dirty bits. 0 = unprovable
// (unstamped fixture body, staged-copy mark without an entities map, or id currently absent):
// those marks keep the plain OR behaviour.
function occupantOf(state, nid) {
  const entities = state && state.entities;
  const e = entities && typeof entities.get === 'function' ? entities.get(nid) : null;
  const occ = e ? e.occupantGeneration : null;
  return Number.isSafeInteger(occ) && occ > 0 ? occ : 0;
}

function firstMark(state, journal, id, bits) {
  journal.entityGen[id] = journal.generation;
  journal.entityOcc[id] = occupantOf(state, id);
  journal.entityBits[id] = bits;
  growPacked(journal, journal.count + 1);
  journal.ids[journal.count++] = id;
}

// Only during the mover snapshot immediately after beginDirtyTick. Repeated ids
// still use the full occupant replacement rules, even on the same tick.
export function markSnapshotPose(state, id) {
  const journal = state.dirtyJournal;
  if (Number.isInteger(id) && id >= 0 && id < journal.capacity && journal.entityGen[id] !== journal.generation) {
    firstMark(state, journal, id, DIRTY.POSE);
  } else markDirty(state, id, DIRTY.POSE);
}

export function markDirty(state, id, mask) {
  const nid = numericId(id);
  if (nid < 0) return;
  const journal = ensureDirtyJournal(state);
  if (!journal) return;
  const bits = mask | 0;
  if (!bits) return;
  growColumns(journal, nid);
  if (journal.entityGen[nid] !== journal.generation) return firstMark(state, journal, nid, bits);
  const occ = occupantOf(state, nid);
  const storedOcc = journal.entityOcc[nid];
  if (storedOcc !== 0 && occ !== 0 && occ !== storedOcc) {
    // A new occupant took this numeric id mid-tick: its first mark replaces the predecessor's
    // bits instead of OR-ing into them. The packed entry keeps its position, so the id still
    // appears exactly once in first-mark order.
    journal.entityOcc[nid] = occ;
    journal.entityBits[nid] = bits;
    return;
  }
  // Stored 0 is unproven, not a proven occupant: adopt a known incoming occupant and OR, so a
  // mapless first mark (stored 0) keeps its bits under the real-state mark that follows; an
  // incoming 0 likewise ORs and keeps the known stored occupant.
  if (storedOcc === 0 && occ !== 0) journal.entityOcc[nid] = occ;
  journal.entityBits[nid] |= bits;
}

export function isDirty(state, id, mask) {
  const journal = state && state.dirtyJournal;
  if (!journal || !(journal.entityBits instanceof Uint32Array)) return true;
  const nid = numericId(id);
  if (nid < 0 || nid >= journal.capacity) return false;
  if (journal.entityGen[nid] !== journal.generation) return false;
  return (journal.entityBits[nid] & (mask | 0)) !== 0;
}

/** Fail-open true when the journal is missing so TABLE scans still run. */
export function hasDirty(state, mask) {
  const journal = state && state.dirtyJournal;
  if (!journal || !(journal.ids instanceof Uint32Array)) return true;
  const want = mask | 0;
  const generation = journal.generation;
  const count = journal.count | 0;
  for (let i = 0; i < count; i++) {
    const id = journal.ids[i];
    if (journal.entityGen[id] !== generation) continue;
    if ((journal.entityBits[id] & want) !== 0) return true;
  }
  return false;
}

export function collectDirtyIds(state, mask, out = []) {
  const journal = state && state.dirtyJournal;
  if (!journal || !(journal.ids instanceof Uint32Array)) { out.length = 0; return out; }
  let written = 0;
  const want = mask | 0;
  const generation = journal.generation;
  const count = journal.count | 0;
  for (let i = 0; i < count; i++) {
    const id = journal.ids[i];
    if (journal.entityGen[id] !== generation) continue;
    if ((journal.entityBits[id] & want) !== 0) out[written++] = id;
  }
  out.length = written;
  return out;
}

export function dirtyCount(state) {
  const journal = state && state.dirtyJournal;
  return journal ? journal.count | 0 : 0;
}
